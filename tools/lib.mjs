import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

export const SCHEMAS_ROOT = new URL("../schemas/", import.meta.url).pathname;

export function listArtifacts(root = SCHEMAS_ROOT) {
  const artifacts = [];
  for (const groupId of readdirSync(root)) {
    const groupPath = join(root, groupId);
    if (!statSync(groupPath).isDirectory()) continue;

    for (const artifactId of readdirSync(groupPath)) {
      const artifactPath = join(groupPath, artifactId);
      if (!statSync(artifactPath).isDirectory()) continue;

      const metaPath = join(artifactPath, "_meta.json");
      if (!existsSync(metaPath)) {
        throw new Error(
          `Missing _meta.json for ${groupId}/${artifactId} at ${metaPath}`,
        );
      }
      const meta = JSON.parse(readFileSync(metaPath, "utf-8"));

      const versions = readdirSync(artifactPath)
        .filter((f) => /^v\d+\.json$/.test(f))
        .map((f) => ({
          version: f.replace(/^v/, "").replace(/\.json$/, ""),
          path: join(artifactPath, f),
          content: JSON.parse(readFileSync(join(artifactPath, f), "utf-8")),
        }))
        .sort((a, b) => Number(a.version) - Number(b.version));

      artifacts.push({ groupId, artifactId, meta, versions });
    }
  }
  return artifacts;
}

export async function fetchOk(url, opts = {}, allow = []) {
  const res = await fetch(url, opts);
  if (res.ok || allow.includes(res.status)) return res;
  const body = await res.text().catch(() => "");
  throw new Error(`${opts.method || "GET"} ${url} -> ${res.status} ${res.statusText} ${body}`);
}
