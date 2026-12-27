#!/usr/bin/env node
// List the compatibility-code tags in this repository.
//
// A tag is a comment on code that exists only to support an old version, an old data or config
// shape, an old endpoint or a migration:
//
//   COMPAT(kebab-name): revisit YYYY-MM-DD short reason
//
// Every site of one shim carries the same name, so the whole shim can be found and removed
// together. JSON has no comments: tag the generator or the code that reads the field.
//
//   node scripts/list-compat.mjs          list the tags by name, earliest revisit date first;
//                                         a tag whose date has passed is marked OVERDUE
//   node scripts/list-compat.mjs --check  the same, and fail on a malformed tag (no name, no date)
//
// Being overdue is a report, never a failure. Not scanned: Markdown, data/, public/, vendor/
// (data, generated files and snapshots carry no tags) and this script.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIPPED = new Set([
  ".git",
  ".wrangler",
  "node_modules",
  "data",
  "public",
  "vendor",
  "pnpm-lock.yaml",
  "worker-configuration.d.ts",
  "scripts/list-compat.mjs",
]);
const CANDIDATE = /(?<![A-Za-z0-9_])COMPAT\s*[(:]/;
const TAG =
  /(?<![A-Za-z0-9_])COMPAT\(([a-z0-9]+(?:-[a-z0-9]+)*)\): revisit (\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?!\d)(.*)$/;

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--check")) {
  console.error("usage: node scripts/list-compat.mjs [--check]");
  process.exit(2);
}

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const name = relative(root, path).replaceAll("\\", "/");
    if (SKIPPED.has(name) || name.endsWith(".md")) continue;
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield name;
  }
}

const shims = new Map(); // name → [{ date, site, reason }]
const malformed = [];
for (const file of files(root)) {
  const text = readFileSync(join(root, file), "utf8");
  if (text.includes("\0")) continue; // binary
  text.split("\n").forEach((line, index) => {
    if (!CANDIDATE.test(line)) return;
    const site = `${file}:${index + 1}`;
    const tag = TAG.exec(line);
    if (!tag) {
      malformed.push(`  ${site}: ${line.trim()}`);
      return;
    }
    const reason = tag[3].replace(/^[\s:;,.-]+/, "").replace(/\s*(\*\/|-->)?\s*$/, "");
    shims.set(tag[1], [...(shims.get(tag[1]) ?? []), { date: tag[2], site, reason }]);
  });
}

const today = new Date().toISOString().slice(0, 10);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const groups = [...shims]
  .map(([name, sites]) => {
    sites.sort((a, b) => byText(a.date, b.date) || byText(a.site, b.site));
    return { name, sites, first: sites[0].date };
  })
  .sort((a, b) => byText(a.first, b.first) || byText(a.name, b.name));

if (groups.length === 0) {
  console.log("No COMPAT tags.");
} else {
  for (const { name, sites, first } of groups) {
    console.log(`\n${name}  revisit ${first}${first < today ? "  OVERDUE" : ""}`);
    for (const { date, site, reason } of sites) console.log(`  ${date}  ${site}  ${reason}`);
  }
  const siteCount = groups.reduce((sum, group) => sum + group.sites.length, 0);
  const overdue = groups.filter((group) => group.first < today).length;
  console.log(
    `\nshims: ${groups.length}, sites: ${siteCount}, overdue: ${overdue} (today ${today})`,
  );
}

if (malformed.length > 0) {
  console.error("\nMalformed COMPAT tags (write: COMPAT(kebab-name): revisit YYYY-MM-DD reason):");
  for (const line of malformed) console.error(line);
  if (args.includes("--check")) process.exit(1);
}
