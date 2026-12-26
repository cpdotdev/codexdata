// Markdown rows describing how the feature flags changed between two tags, for the
// sync-codex-tags.mjs summary.

/** The default as a reader sees it: true/false, or the Rust expression when it is not a literal. */
const defaultOf = (flag) => flag.default_enabled ?? flag.default_expr;

/** `before` and `after` map flag key → registry flag. */
export function flagChangeRows(before, after) {
  const rows = [];
  for (const [key, flag] of after) {
    const old = before.get(key);
    if (!old) {
      rows.push(`- added \`${key}\` (${flag.stage}, default ${defaultOf(flag)})`);
      continue;
    }
    const changes = [];
    if (old.stage !== flag.stage) changes.push(`${old.stage} → ${flag.stage}`);
    if (defaultOf(old) !== defaultOf(flag))
      changes.push(`default ${defaultOf(old)} → ${defaultOf(flag)}`);
    if (changes.length > 0) rows.push(`- \`${key}\`: ${changes.join("; ")}`);
  }
  for (const key of before.keys()) if (!after.has(key)) rows.push(`- delisted \`${key}\``);
  return rows;
}
