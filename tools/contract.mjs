// Mutation generator — derives invalid + valid-boundary payload mutations
// from a JSON Schema. Mirrors the logic in
// data-service-api/tests/contract-runner.ts (kept in JS here so the
// data-schemas repo has zero TS toolchain).

export function stripId(schema) {
  const { $id, ...rest } = schema;
  return rest;
}

function setPath(obj, path, value) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    const next = cur[key];
    if (next == null || typeof next !== "object" || Array.isArray(next)) {
      cur[key] = {};
    }
    cur = cur[key];
  }
  cur[path[path.length - 1]] = value;
}

function deletePath(obj, path) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) {
    if (cur == null) return;
    cur = cur[path[i]];
  }
  if (cur) delete cur[path[path.length - 1]];
}

function invalidFormatSample(format) {
  switch (format) {
    case "email": return "not-an-email";
    case "uuid": return "00000000-0000-0000-0000";
    case "uri":
    case "url": return "not a uri at all";
    case "date-time": return "2026-13-99T99:99:99Z";
    case "date": return "2026-13-99";
    case "time": return "99:99:99";
    case "ipv4": return "999.999.999.999";
    case "ipv6": return "not::an::ipv6";
    default: return null;
  }
}

function wrongTypeValue(type) {
  switch (type) {
    case "string": return 12345;
    case "number":
    case "integer": return "not-a-number";
    case "boolean": return "maybe";
    case "array": return { not: "an-array" };
    case "object": return "not-an-object";
    default: return null;
  }
}

function notInEnum(values) {
  if (values.every((v) => typeof v === "string")) {
    const candidate = "__not_in_enum__";
    return values.includes(candidate) ? candidate + "_x" : candidate;
  }
  if (values.every((v) => typeof v === "number")) {
    return Math.max(...values) + 9999;
  }
  return "__not_in_enum__";
}

function joinPath(path) {
  return path.length === 0 ? "<root>" : path.join(".");
}

export function collectMutations(node, path, parentChainRequired, mutations, sampleItemFor) {
  if (node.type && node.type !== "object" && path.length > 0) {
    mutations.push({
      kind: "invalid",
      description: `"${joinPath(path)}" wrong type (expected ${node.type})`,
      apply: (p) => setPath(p, path, wrongTypeValue(node.type)),
    });
  }

  if (node.type === "object" && node.properties) {
    const required = node.required ?? [];
    for (const [key, child] of Object.entries(node.properties)) {
      const childPath = [...path, key];
      const childRequired = required.includes(key);
      if (childRequired && parentChainRequired) {
        mutations.push({
          kind: "invalid",
          description: `missing required "${joinPath(childPath)}"`,
          apply: (p) => deletePath(p, childPath),
        });
      }
      collectMutations(
        child,
        childPath,
        parentChainRequired && childRequired,
        mutations,
        sampleItemFor,
      );
    }
    if (node.additionalProperties === false && parentChainRequired) {
      mutations.push({
        kind: "invalid",
        description: `unexpected extra property at "${joinPath(path)}"`,
        apply: (p) => setPath(p, [...path, "__unexpected__"], "x"),
      });
    }
  }

  if (node.type === "string") {
    if (typeof node.minLength === "number" && node.minLength > 0) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" below minLength ${node.minLength}`,
        apply: (p) => setPath(p, path, "a".repeat(Math.max(0, node.minLength - 1))),
      });
    }
    if (typeof node.maxLength === "number") {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" above maxLength ${node.maxLength}`,
        apply: (p) => setPath(p, path, "a".repeat(node.maxLength + 1)),
      });
    }
    const badFormat = invalidFormatSample(node.format);
    if (badFormat !== null) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" invalid format ${node.format}`,
        apply: (p) => setPath(p, path, badFormat),
      });
    }
    if (node.pattern) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" violates pattern /${node.pattern}/`,
        apply: (p) => setPath(p, path, "!!!INVALID!!!"),
      });
    }
    if (Array.isArray(node.enum)) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" not in enum`,
        apply: (p) => setPath(p, path, notInEnum(node.enum)),
      });
      for (const value of node.enum) {
        mutations.push({
          kind: "valid",
          description: `"${joinPath(path)}" = ${JSON.stringify(value)}`,
          apply: (p) => setPath(p, path, value),
        });
      }
    }
  }

  if (node.type === "number" || node.type === "integer") {
    if (typeof node.minimum === "number") {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" below minimum ${node.minimum}`,
        apply: (p) => setPath(p, path, node.minimum - 1),
      });
      mutations.push({
        kind: "valid",
        description: `"${joinPath(path)}" at minimum ${node.minimum}`,
        apply: (p) => setPath(p, path, node.minimum),
      });
    }
    if (typeof node.maximum === "number") {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" above maximum ${node.maximum}`,
        apply: (p) => setPath(p, path, node.maximum + 1),
      });
      mutations.push({
        kind: "valid",
        description: `"${joinPath(path)}" at maximum ${node.maximum}`,
        apply: (p) => setPath(p, path, node.maximum),
      });
    }
    if (Array.isArray(node.enum)) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" not in enum`,
        apply: (p) => setPath(p, path, notInEnum(node.enum)),
      });
    }
  }

  if (node.type === "array") {
    if (typeof node.minItems === "number" && node.minItems > 0) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" below minItems ${node.minItems}`,
        apply: (p) => setPath(p, path, []),
      });
    }
    if (typeof node.maxItems === "number") {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" above maxItems ${node.maxItems}`,
        apply: (p) => {
          const sampleItem = node.items ? sampleItemFor(node.items) : "x";
          setPath(p, path, Array.from({ length: node.maxItems + 1 }, () => sampleItem));
        },
      });
    }
    if (node.uniqueItems) {
      mutations.push({
        kind: "invalid",
        description: `"${joinPath(path)}" violates uniqueItems`,
        apply: (p) => {
          const sampleItem = node.items ? sampleItemFor(node.items) : "x";
          setPath(p, path, [sampleItem, sampleItem]);
        },
      });
    }
  }
}
