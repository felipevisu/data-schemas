import { listArtifacts, fetchOk } from "./lib.mjs";

const REGISTRY_URL = process.env.REGISTRY_URL || "http://localhost:8081";
const API = `${REGISTRY_URL}/apis/registry/v3`;

async function ensureGroup(groupId) {
  const res = await fetch(`${API}/groups/${groupId}`);
  if (res.ok) return;

  await fetchOk(
    `${API}/groups`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId }),
    },
    [409],
  );
}

async function ensureArtifact(artifact) {
  const { groupId, artifactId, meta, versions } = artifact;
  const first = versions[0];

  const check = await fetch(`${API}/groups/${groupId}/artifacts/${artifactId}`);
  if (check.ok) return false;

  await fetchOk(`${API}/groups/${groupId}/artifacts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      artifactId,
      artifactType: "JSON",
      name: meta.name || artifactId,
      labels: meta.labels || {},
      firstVersion: {
        version: first.version,
        content: {
          content: JSON.stringify(first.content),
          contentType: "application/json",
        },
      },
    }),
  });

  console.log(`created ${groupId}/${artifactId} v${first.version}`);
  return true;
}

async function ensureCompatRule(groupId, artifactId, level) {
  if (!level) return;
  const res = await fetch(
    `${API}/groups/${groupId}/artifacts/${artifactId}/rules/COMPATIBILITY`,
  );

  const body = JSON.stringify({ ruleType: "COMPATIBILITY", config: level });
  const headers = { "Content-Type": "application/json" };

  if (res.ok) {
    await fetchOk(
      `${API}/groups/${groupId}/artifacts/${artifactId}/rules/COMPATIBILITY`,
      { method: "PUT", headers, body },
    );
  } else {
    await fetchOk(
      `${API}/groups/${groupId}/artifacts/${artifactId}/rules`,
      { method: "POST", headers, body },
      [409],
    );
  }
}

async function ensureVersion(groupId, artifactId, version, content) {
  const check = await fetch(
    `${API}/groups/${groupId}/artifacts/${artifactId}/versions/${version}`,
  );
  if (check.ok) {
    console.log(`exists ${groupId}/${artifactId} v${version}`);
    return false;
  }

  await fetchOk(`${API}/groups/${groupId}/artifacts/${artifactId}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      version,
      content: {
        content: JSON.stringify(content),
        contentType: "application/json",
      },
    }),
  });
  console.log(`created ${groupId}/${artifactId} v${version}`);
  return true;
}

async function main() {
  const artifacts = listArtifacts();
  console.log(`Publishing ${artifacts.length} artifact(s) to ${REGISTRY_URL}\n`);

  for (const a of artifacts) {
    await ensureGroup(a.groupId);
    const created = await ensureArtifact(a);
    await ensureCompatRule(a.groupId, a.artifactId, a.meta.compatibility);

    const skipFirst = created;
    for (let i = 0; i < a.versions.length; i++) {
      if (i === 0 && skipFirst) continue;
      const v = a.versions[i];
      await ensureVersion(a.groupId, a.artifactId, v.version, v.content);
    }
  }

  console.log("\nDone.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
