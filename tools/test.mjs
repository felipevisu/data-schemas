import { z } from "zod";
import { jsonSchemaToZod } from "json-schema-to-zod";
import { JSONSchemaFaker } from "json-schema-faker";
import { listArtifacts } from "./lib.mjs";
import { collectMutations, stripId } from "./contract.mjs";

JSONSchemaFaker.option({
  alwaysFakeOptionals: false,
  failOnInvalidTypes: false,
  failOnInvalidFormat: false,
  useDefaultValue: false,
  fillProperties: false,
});

const VALID_SAMPLES = 5;

function buildZod(jsonSchema) {
  const expr = jsonSchemaToZod(jsonSchema);
  return new Function("z", `return ${expr};`)(z);
}

function fakerSample(schema) {
  return JSONSchemaFaker.generate(schema);
}

function fullFakerSample(schema) {
  JSONSchemaFaker.option({ alwaysFakeOptionals: true });
  try {
    return JSONSchemaFaker.generate(schema);
  } finally {
    JSONSchemaFaker.option({ alwaysFakeOptionals: false });
  }
}

function runForVersion(groupId, artifactId, version, jsonSchema) {
  const failures = [];
  const schema = stripId(jsonSchema);
  const zodSchema = buildZod(schema);

  for (let i = 0; i < VALID_SAMPLES; i++) {
    let sample;
    try {
      sample = fakerSample(schema);
    } catch (err) {
      failures.push(`faker sample #${i + 1} generation failed: ${err.message}`);
      continue;
    }
    const r = zodSchema.safeParse(sample);
    if (!r.success) {
      failures.push(
        `faker sample #${i + 1} rejected: ${JSON.stringify(r.error.issues)} | payload: ${JSON.stringify(sample)}`,
      );
    }
  }

  const mutations = [];
  collectMutations(schema, [], true, mutations, fakerSample);

  const invalid = mutations.filter((m) => m.kind === "invalid");
  for (const m of invalid) {
    let sample;
    try {
      sample = fakerSample(schema);
    } catch (err) {
      failures.push(`mutation '${m.description}' base sample failed: ${err.message}`);
      continue;
    }
    m.apply(sample);
    const r = zodSchema.safeParse(sample);
    if (r.success) {
      failures.push(`invalid mutation accepted: ${m.description}`);
    }
  }

  const validMuts = mutations.filter((m) => m.kind === "valid");
  for (const m of validMuts) {
    let sample;
    try {
      sample = fullFakerSample(schema);
    } catch (err) {
      failures.push(`valid mutation '${m.description}' base sample failed: ${err.message}`);
      continue;
    }
    m.apply(sample);
    const r = zodSchema.safeParse(sample);
    if (!r.success) {
      failures.push(
        `valid mutation rejected: ${m.description} | issues: ${JSON.stringify(r.error.issues)}`,
      );
    }
  }

  return {
    samples: VALID_SAMPLES,
    invalidCount: invalid.length,
    validCount: validMuts.length,
    failures,
  };
}

async function main() {
  const artifacts = listArtifacts();
  console.log(`Contract-testing ${artifacts.length} artifact(s)...\n`);

  let totalFailures = 0;
  let totalChecks = 0;

  for (const a of artifacts) {
    for (const v of a.versions) {
      const label = `${a.groupId}/${a.artifactId} v${v.version}`;
      const result = runForVersion(a.groupId, a.artifactId, v.version, v.content);

      const checks = result.samples + result.invalidCount + result.validCount;
      totalChecks += checks;

      if (result.failures.length === 0) {
        console.log(
          `OK  ${label}: ${result.samples} samples + ${result.invalidCount} invalid + ${result.validCount} valid mutations`,
        );
      } else {
        totalFailures += result.failures.length;
        console.error(`FAIL ${label} (${result.failures.length} issue(s)):`);
        result.failures.forEach((f) => console.error(`     - ${f}`));
      }
    }
  }

  console.log(`\n${totalChecks} total checks, ${totalFailures} failure(s).`);
  if (totalFailures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
