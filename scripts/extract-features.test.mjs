import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "extract-features.mjs");

/** Run a copy of the extractor in a throwaway tree holding one flag with this `default_enabled`. */
function extract(defaultEnabled) {
  const root = mkdtempSync(join(tmpdir(), "extract-features-"));
  try {
    const features = join(root, "data", "codex-features");
    mkdirSync(join(root, "scripts"));
    mkdirSync(join(features, "sources", "rust-v1.0.0"), { recursive: true });
    copyFileSync(script, join(root, "scripts", "extract-features.mjs"));
    writeFileSync(
      join(features, "tags.json"),
      JSON.stringify({
        verified_tags: ["rust-v1.0.0"],
        snapshot_aliases: {},
        source_files: [],
        registry: "registry.json",
      }),
    );
    writeFileSync(join(features, "sources", "legacy.rs"), "");
    writeFileSync(
      join(features, "sources", "rust-v1.0.0", "lib.rs"),
      `pub enum Feature {
    /// Fetch Statsig decisions for this harness.
    StatsigGates,
}

pub const FEATURES: &[FeatureSpec] = &[
    FeatureSpec {
        id: Feature::StatsigGates,
        audience: Audience::General,
        key: "statsig_gates",
        stage: Stage::Stable,
        // CI shares one binary across tests.
        default_enabled: ${defaultEnabled},
    },
];
`,
    );
    const run = spawnSync(process.execPath, [join(root, "scripts", "extract-features.mjs")], {
      encoding: "utf8",
    });
    if (run.status !== 0) return { error: run.stderr };
    const registry = JSON.parse(readFileSync(join(features, "registry.json"), "utf8"));
    return { flag: registry.tags["rust-v1.0.0"].flags[0] };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("literal defaults become booleans without default_expr", () => {
  for (const value of [true, false]) {
    const { flag } = extract(String(value));
    assert.equal(flag.default_enabled, value);
    assert.equal("default_expr" in flag, false);
  }
});

test("a one-line expression is kept in default_expr", () => {
  const { flag } = extract("cfg!(windows)");
  assert.equal(flag.default_enabled, null);
  assert.equal(flag.default_expr, "cfg!(windows)");
});

test("a multi-line match (rust-v0.180.0 statsig_gates) is kept on one line", () => {
  const { flag } = extract(`match option_env!("CODEX_BUNDLED_STATSIG_CLIENT_KEY") {
            Some(key) => !matches!(key.as_bytes(), b"" | b"client-launch-fixture"),
            None => false,
        }`);
  assert.equal(flag.default_enabled, null);
  assert.equal(
    flag.default_expr,
    'match option_env!("CODEX_BUNDLED_STATSIG_CLIENT_KEY") { Some(key) => !matches!(key.as_bytes(), b"" | b"client-launch-fixture"), None => false, }',
  );
});

test("an unknown default shape still aborts", () => {
  const { error } = extract("{\n            compute()\n        }");
  assert.match(error, /FeatureSpec block is missing fields: id: Feature::StatsigGates/);
});
