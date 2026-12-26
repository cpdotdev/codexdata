#!/usr/bin/env node
// Validate data/codex-schema: the schema itself compiles; every tag in tags.json has a source
// snapshot; the bundled models.json in each snapshot (the catalog built into the Codex binary) must
// pass the schema.
// Also validate data/codex-features: source snapshots are complete; registry.json matches the
// extractor output (determinism); annotations/ pass the schema file by file, filename matches key,
// key exists in the registry.
// Node ≥ 22, same validator as the Worker (@cfworker/json-schema) so both sides agree on what
// "valid" means.

import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Validator } from "@cfworker/json-schema";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const schemaDir = join(root, "data", "codex-schema");

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

let failures = 0;
function fail(message) {
  failures += 1;
  console.error(`✗ ${message}`);
}
function ok(message) {
  console.log(`✓ ${message}`);
}

const tags = readJson(join(schemaDir, "tags.json"));
const schemaPath = join(schemaDir, tags.schema);
const schema = readJson(schemaPath);
const validator = new Validator(schema, "2020-12", false);
ok(`schema compiled: ${tags.schema}`);

if (!tags.verified_tags.includes(tags.latest))
  fail(`latest tag ${tags.latest} not in verified_tags`);

const schemaAliases = tags.snapshot_aliases ?? {};
for (const [alias, target] of Object.entries(schemaAliases)) {
  if (
    !tags.verified_tags.includes(alias) ||
    !tags.verified_tags.includes(target) ||
    target in schemaAliases
  )
    fail(`snapshot alias ${alias} -> ${target} references an unverified or aliased tag`);
}
// Snapshot file names are the source paths below codex-rs/protocol/src/ (submodules keep their
// openai_models/ directory). Every snapshot has the root files; the latest one has every
// source file (older snapshots predate vendoring the submodules).
const localName = (file) => file.replace(/^codex-rs\/protocol\/src\//, "");
const rootFiles = tags.source_files.map(localName).filter((name) => !name.includes("/"));
const latestSchemaSnapshot = schemaAliases[tags.latest] ?? tags.latest;
for (const tag of tags.verified_tags) {
  const dir = join(schemaDir, "sources", tag);
  if (!(tag in schemaAliases)) {
    const required = tag === latestSchemaSnapshot ? tags.source_files.map(localName) : rootFiles;
    for (const name of required)
      if (!existsSync(join(dir, name))) fail(`${tag}: missing source snapshot ${name}`);
  }
  const bundled = join(dir, "models.json");
  if (existsSync(bundled)) {
    const result = validator.validate(readJson(bundled));
    if (result.valid)
      ok(`${tag}/models.json validates (${readJson(bundled).models.length} models)`);
    else {
      const first = result.errors
        .slice()
        .sort((a, b) => b.instanceLocation.length - a.instanceLocation.length)[0];
      fail(`${tag}/models.json rejected: ${first.instanceLocation} ${first.error}`);
    }
  }
}

// Negative cases: a misspelling in any closed enum, a wrong JSON type or a duplicated alias must be
// rejected (otherwise the schema degrades into an existence check).
const sample = readJson(join(schemaDir, "sources", latestSchemaSnapshot, "models.json")).models[0];
const turnBudget = { instructions: "x", deadline_template: "x", budget_seconds: 3600 };
const withTurnBudget = (budget) => ({
  ...sample,
  model_messages: { ...sample.model_messages, persistent_turn_budget: budget },
});
const withMessages = (messages) => ({
  ...sample,
  model_messages: { ...sample.model_messages, ...messages },
});
const negatives = {
  "shell_type typo": { ...sample, shell_type: "shell" },
  "empty effort": { ...sample, supported_reasoning_levels: [{ effort: "", description: "x" }] },
  "no prompt": { ...sample, base_instructions: undefined, model_messages: null },
  "access programs without cyber": { ...sample, available_access_programs: {} },
  "persistent cost budget without prices": {
    ...sample,
    model_messages: { ...sample.model_messages, persistent_cost_budget: { initial_budget: 1 } },
  },
  "null guardian other_tools": { ...sample, guardian: { other_tools: null } },
  "skill_catalog_layout typo": { ...sample, skill_catalog_layout: "description" },
  "persistent turn budget without instructions": withTurnBudget({
    ...turnBudget,
    instructions: undefined,
  }),
  "persistent turn budget without deadline_template": withTurnBudget({
    ...turnBudget,
    deadline_template: undefined,
  }),
  "persistent turn budget without budget_seconds": withTurnBudget({
    ...turnBudget,
    budget_seconds: undefined,
  }),
  "plugins as a string": withMessages({ plugins: "x" }),
  "numeric plugins.generic.intro": withMessages({ plugins: { generic: { intro: 1 } } }),
  "numeric plugins.selected.apps": withMessages({ plugins: { selected: { apps: 1 } } }),
  "numeric plugins.recommendations.intro": withMessages({
    plugins: { recommendations: { intro: 1 } },
  }),
  "tools.history.list_items as a string": withMessages({ tools: { history: { list_items: "x" } } }),
  "numeric tools.notes.namespace_description": withMessages({
    tools: { notes: { namespace_description: 1 } },
  }),
  "tools.context_management.new_context as a string": withMessages({
    tools: { context_management: { new_context: "x" } },
  }),
  "numeric permissions.approved_prefixes": withMessages({ permissions: { approved_prefixes: 1 } }),
  "numeric permissions.writable_root": withMessages({ permissions: { writable_root: 1 } }),
  "numeric permissions.writable_roots": withMessages({ permissions: { writable_roots: 1 } }),
  "numeric permissions.approved_command_prefix_saved": withMessages({
    permissions: { approved_command_prefix_saved: 1 },
  }),
  "numeric permissions.omitted_paths": withMessages({ permissions: { omitted_paths: 1 } }),
  "numeric permissions.denied_reads": withMessages({ permissions: { denied_reads: 1 } }),
  "numeric approvals.request_permissions": withMessages({ approvals: { request_permissions: 1 } }),
  "numeric approvals.request_permissions_tool": withMessages({
    approvals: { request_permissions_tool: 1 },
  }),
  "numeric approvals.auto_review_suffix": withMessages({ approvals: { auto_review_suffix: 1 } }),
  "approvals.request_permissions under both spellings": withMessages({
    approvals: { request_permissions: "x", request_permissions_tool: null },
  }),
  "approvals.granular as a string": withMessages({ approvals: { granular: "x" } }),
  "numeric approvals.granular.intro": withMessages({ approvals: { granular: { intro: 1 } } }),
  "numeric approvals.granular.prompted_categories": withMessages({
    approvals: { granular: { prompted_categories: 1 } },
  }),
  "numeric approvals.granular.rejected_categories": withMessages({
    approvals: { granular: { rejected_categories: 1 } },
  }),
  "numeric tools.incremental_tools.exec_tools_update_hint": withMessages({
    tools: { incremental_tools: { exec_tools_update_hint: 1 } },
  }),
  "numeric tools.incremental_tools.exec_tools_removed_definitions_header": withMessages({
    tools: { incremental_tools: { exec_tools_removed_definitions_header: 1 } },
  }),
};
for (const [label, model] of Object.entries(negatives)) {
  const result = validator.validate({ models: [JSON.parse(JSON.stringify(model))] });
  if (result.valid) fail(`negative case accepted: ${label}`);
  else ok(`negative case rejected: ${label}`);
}

// Positive cases: values the client tolerates must pass, or the Worker would block a catalog the
// client accepts. deserialize_optional_rfc3339_timestamp turns anything unparsable into None.
const withRetirementAt = (retirement_at) => ({
  ...sample,
  upgrade: { model: "x", migration_markdown: "x", retirement_at },
});
const positives = {
  "RFC 3339 upgrade.retirement_at": withRetirementAt("2026-12-31T00:00:00Z"),
  "null upgrade.retirement_at": withRetirementAt(null),
  "unparsable upgrade.retirement_at": withRetirementAt("soon"),
  "numeric upgrade.retirement_at": withRetirementAt(1798675200),
  "object upgrade.retirement_at": withRetirementAt({ at: "soon" }),
  // The duplicated-alias rule must not reject either spelling on its own.
  "null approvals": withMessages({ approvals: null }),
  "approvals.request_permissions": withMessages({ approvals: { request_permissions: "x" } }),
  "approvals.request_permissions_tool alias": withMessages({
    approvals: { request_permissions_tool: "x", auto_review_suffix: null, granular: {} },
  }),
};
for (const [label, model] of Object.entries(positives)) {
  const result = validator.validate({ models: [model] });
  if (result.valid) ok(`positive case accepted: ${label}`);
  else fail(`positive case rejected: ${label}`);
}

// ── data/codex-features ──────────────────────────────────────────────────────
const featuresDir = join(root, "data", "codex-features");
const ftags = readJson(join(featuresDir, "tags.json"));

if (!ftags.verified_tags.includes(ftags.latest))
  fail(`features: latest tag ${ftags.latest} not in verified_tags`);
for (const [alias, target] of Object.entries(ftags.snapshot_aliases)) {
  if (!ftags.verified_tags.includes(alias) || !ftags.verified_tags.includes(target))
    fail(`features: snapshot alias ${alias} -> ${target} references unverified tag`);
}
if (!existsSync(join(featuresDir, "sources", "legacy.rs")))
  fail("features: missing source snapshot sources/legacy.rs");
for (const tag of ftags.verified_tags) {
  if (tag in ftags.snapshot_aliases) continue; // byte-identical to its snapshot tag, not stored separately
  if (!existsSync(join(featuresDir, "sources", tag, "lib.rs")))
    fail(`features: missing source snapshot sources/${tag}/lib.rs`);
}

// registry.json must match the extractor's output for the source snapshots byte for byte (guards
// against hand edits and drift).
const extract = spawnSync(
  process.execPath,
  [join(root, "scripts", "extract-features.mjs"), "--check"],
  { encoding: "utf8" },
);
if (extract.status === 0) ok("features: registry.json matches extractor output");
else fail(`features: registry.json out of date\n${extract.stderr || extract.stdout}`.trim());

// The static dataset artifacts under public/ (features / schema / _headers) must likewise match the
// data sources.
const staticBuild = spawnSync(
  process.execPath,
  [join(root, "scripts", "build-static.mjs"), "--check"],
  { encoding: "utf8" },
);
if (staticBuild.status === 0) ok("static: public/ dataset artifacts match build output");
else
  fail(`static: public/ artifacts out of date\n${staticBuild.stderr || staticBuild.stdout}`.trim());

const registry = readJson(join(featuresDir, ftags.registry));
// Human annotations: one file per flag (annotations/<key>.json). Validate file by file: valid JSON,
// passes the schema, key matches the filename, key exists in the registry (guards against typos).
const annotationsSchema = readJson(join(featuresDir, "annotations.schema.json"));
const annValidator = new Validator(annotationsSchema, "2020-12", false);
const knownKeys = new Set(Object.keys(registry.history));
const annDir = join(featuresDir, ftags.annotations);
const annotations = {};
let annBad = 0;
for (const name of readdirSync(annDir).sort()) {
  const reject = (message) => {
    fail(`features: annotations/${name}: ${message}`);
    annBad += 1;
  };
  if (!name.endsWith(".json")) {
    reject("not a .json file");
    continue;
  }
  let entry;
  try {
    entry = readJson(join(annDir, name));
  } catch (error) {
    reject(`not valid JSON: ${error.message}`);
    continue;
  }
  const result = annValidator.validate(entry);
  if (!result.valid) {
    const first = result.errors
      .slice()
      .sort((a, b) => b.instanceLocation.length - a.instanceLocation.length)[0];
    reject(`schema rejected: ${first.instanceLocation} ${first.error}`);
    continue;
  }
  if (`${entry.key}.json` !== name) {
    reject(`key \`${entry.key}\` does not match the filename`);
    continue;
  }
  if (!knownKeys.has(entry.key)) {
    reject(`flag \`${entry.key}\` does not exist in the registry (typo?)`);
    continue;
  }
  annotations[entry.key] = entry;
}
if (annBad === 0)
  ok(
    `features: ${Object.keys(annotations).length} annotation files validate (schema + filename + registry key)`,
  );

const latestSnapshot = ftags.snapshot_aliases[ftags.latest] ?? ftags.latest;
const latestFlags = registry.tags[latestSnapshot].flags;
const missingZh = latestFlags.filter((flag) => !annotations[flag.key]?.i18n?.zh).map((f) => f.key);
// A new tag may introduce flags whose annotations are still missing: warn but do not fail (gaps are
// normal; the UI degrades them to "not annotated").
if (missingZh.length > 0)
  console.log(
    `⚠ features: ${missingZh.length} flag(s) at ${ftags.latest} lack a zh annotation: ${missingZh.join(", ")}`,
  );
else
  ok(`features: every flag at ${ftags.latest} has a zh annotation (${latestFlags.length} flags)`);

if (failures > 0) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
