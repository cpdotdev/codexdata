# Instructions for coding agents

- Read `README.md` and `CONTRIBUTING.md` first. Run `pnpm check` with Node 22 before proposing a
  change; CI runs exactly that.
- Generated files are never edited by hand. Regenerate them with the source change and commit
  both: `data/codex-features/registry.json` (`node scripts/extract-features.mjs`), `public/v1/**`
  (`pnpm build:static`, `pnpm build:compat`), `public/design.css` (`pnpm build:ui`).
- Files under `data/*/sources/` are verbatim `openai/codex` snapshots. Never modify them.
- Annotations and hook entries must be grounded in the client's rustdoc, its menu copy, official
  documentation or observed behavior. Write "unconfirmed" rather than guess. Never include real
  usernames, workspace paths or tokens in examples.
- `data/codex-compat/` is maintained by the Codex Pass team. Do not change it unless the task
  explicitly asks for it.
- UI, theme or docs-page changes: read `DESIGN.md` first.
- Tests: by default add none, also not for a bug fix; put the command output that proves the
  change in the pull request. A test with a reverse check (remove the fix, paste the failing test,
  restore) is required only when the change guards the schema or signature of a published data
  file, a generator of `public/v1/**`, the catalog sync, a permission boundary, or a compat
  verdict the client acts on.
  The five questions to answer first and the tests not to write: `CONTRIBUTING.md`, "Code changes
  and tests". Delete a test that breaks them; do not update it.
- Assume other agent sessions share the machine: at most 2 workers in your own scripts, no
  detached background job, stop what you started, delete build caches you created outside the
  repository. While iterating, run only the check for the files you touched (`pnpm validate`, one
  test file, `pnpm exec prettier --check <files>`). Run `pnpm check` (about 15 seconds) once,
  right before pushing. If a check fails twice for the same reason, stop and report it.
- Mark code kept only for an old client version, data shape, endpoint or migration with
  `COMPAT(<kebab-name>): revisit YYYY-MM-DD <reason>` (one name per shim; tag the generator, never
  JSON). `node scripts/list-compat.mjs` lists the tags; `pnpm validate` rejects a malformed one.
