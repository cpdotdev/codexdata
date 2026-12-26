import assert from "node:assert/strict";
import { test } from "node:test";
import { flagChangeRows } from "./flag-changes.mjs";

const flags = (entries) => new Map(Object.entries(entries));
const off = { stage: "UnderDevelopment", default_enabled: false };
const on = { stage: "Stable", default_enabled: true };
const expr = (default_expr) => ({ stage: "Stable", default_enabled: null, default_expr });

test("reports the stage and the default when both change", () => {
  assert.deepEqual(flagChangeRows(flags({ a: off }), flags({ a: on })), [
    "- `a`: UnderDevelopment → Stable; default false → true",
  ]);
});

test("reports a change of only the stage or only the default", () => {
  assert.deepEqual(
    flagChangeRows(
      flags({ a: off, b: off }),
      flags({ a: { ...off, stage: "Stable" }, b: { ...off, default_enabled: true } }),
    ),
    ["- `a`: UnderDevelopment → Stable", "- `b`: default false → true"],
  );
});

test("shows and compares default expressions", () => {
  assert.deepEqual(
    flagChangeRows(
      flags({ a: on, b: expr("cfg!(windows)"), c: expr("cfg!(windows)") }),
      flags({ a: expr("cfg!(windows)"), b: expr("!cfg!(windows)"), c: expr("cfg!(windows)") }),
    ),
    ["- `a`: default true → cfg!(windows)", "- `b`: default cfg!(windows) → !cfg!(windows)"],
  );
});

test("lists added and delisted flags and skips unchanged ones", () => {
  assert.deepEqual(flagChangeRows(flags({ a: on, b: on }), flags({ a: on, c: off })), [
    "- added `c` (UnderDevelopment, default false)",
    "- delisted `b`",
  ]);
});
