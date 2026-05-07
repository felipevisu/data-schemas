import Ajv from "ajv";
import addFormats from "ajv-formats";
import { listArtifacts, fetchOk } from "./lib.mjs";

const REGISTRY_URL = process.env.REGISTRY_URL || "http://localhost:8081";
const API = `${REGISTRY_URL}/apis/registry/v3`;
const SKIP_COMPAT = process.env.SKIP_COMPAT === "1";

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);

function validateSyntax(artifacts) {
  const errors = [];
  for (const a of artifacts) {
    for (const v of a.versions) {
      try {
        ajv.compile(v.content);
      } catch (err) {
        errors.push(`${a.groupId}/${a.artifactId} v${v.version}: ${err.message}`);
      }
    }
  }
  return errors;
}

async function artifactExists(groupId, artifactId) {
  const res = await fetch(`${API}/groups/${groupId}/artifacts/${artifactId}`);
  return res.ok;
}

async function versionExists(groupId, artifactId, version) {
  const res = await fetch(
    `${API}/groups/${groupId}/artifacts/${artifactId}/versions/${version}`,
  );
  return res.ok;
}

async function dryRunVersion(groupId, artifactId, version, content) {
  const res = await fetch(
    `${API}/groups/${groupId}/artifacts/${artifactId}/versions?dryRun=true`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version,
        content: {
          content: JSON.stringify(content),
          contentType: "application/json",
        },
      }),
    },
  );
  if (res.ok) return { ok: true };
  const body = await res.text().catch(() => "");
  return { ok: false, status: res.status, body };
}

async function checkCompatibility(artifacts) {
  const errors = [];
  for (const a of artifacts) {
    if (!(await artifactExists(a.groupId, a.artifactId))) {
      console.log(`(skip compat) ${a.groupId}/${a.artifactId} not in registry yet`);
      continue;
    }
    for (const v of a.versions) {
      if (await versionExists(a.groupId, a.artifactId, v.version)) {
        continue;
      }
      const result = await dryRunVersion(a.groupId, a.artifactId, v.version, v.content);
      if (!result.ok) {
        errors.push(
          `${a.groupId}/${a.artifactId} v${v.version} fails compat: ${result.status} ${result.body}`,
        );
      } else {
        console.log(`OK compat ${a.groupId}/${a.artifactId} v${v.version}`);
      }
    }
  }
  return errors;
}

async function main() {
  const artifacts = listArtifacts();
  console.log(`Validating ${artifacts.length} artifact(s)...\n`);

  const syntaxErrors = validateSyntax(artifacts);
  if (syntaxErrors.length) {
    console.error("Syntax errors:");
    syntaxErrors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log("Syntax OK\n");

  if (SKIP_COMPAT) {
    console.log("SKIP_COMPAT=1 — skipping registry compat check");
    return;
  }

  const compatErrors = await checkCompatibility(artifacts);
  if (compatErrors.length) {
    console.error("\nCompatibility errors:");
    compatErrors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log("\nAll checks passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
