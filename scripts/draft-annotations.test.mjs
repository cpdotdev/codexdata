import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const KEY = "test-key";
const ANSWER = {
  annotations: [
    { key: "demo_flag", changed: true, title: "演示开关", summary: "启用演示功能。", note: "" },
  ],
};
const completion = (content) => ({
  status: 200,
  body: { choices: [{ finish_reason: "stop", message: { role: "assistant", content } }] },
});

/** Draft one flag in a throwaway tree against a fake DeepSeek API that gives `replies` in turn. */
async function draft(replies, env = { DEEPSEEK_API_KEY: KEY }) {
  const root = mkdtempSync(join(tmpdir(), "draft-annotations-"));
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    const reply = replies[Math.min(requests.length, replies.length) - 1];
    res.writeHead(reply.status, { "content-type": "application/json" });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const features = join(root, "data", "codex-features");
    mkdirSync(join(root, "scripts"));
    mkdirSync(join(features, "annotations"), { recursive: true });
    symlinkSync(join(repo, "node_modules"), join(root, "node_modules"));
    const script = join(root, "scripts", "draft-annotations.mjs");
    copyFileSync(join(repo, "scripts", "draft-annotations.mjs"), script);
    copyFileSync(
      join(repo, "data", "codex-features", "annotations.schema.json"),
      join(features, "annotations.schema.json"),
    );
    writeFileSync(
      join(features, "tags.json"),
      JSON.stringify({
        verified_tags: ["rust-v1.0.0"],
        latest: "rust-v1.0.0",
        snapshot_aliases: {},
        registry: "registry.json",
      }),
    );
    const flag = { key: "demo_flag", stage: "stable", default_enabled: true, doc: "Demo." };
    writeFileSync(
      join(features, "registry.json"),
      JSON.stringify({ tags: { "rust-v1.0.0": { flags: [flag] } }, history: {} }),
    );
    const { DEEPSEEK_API_KEY: _key, DEEPSEEK_MODEL: _model, ...inherited } = process.env;
    const child = spawn(process.execPath, [script, "--cli", "deepseek"], {
      env: {
        ...inherited,
        DEEPSEEK_BASE_URL: `http://127.0.0.1:${server.address().port}`,
        ...env,
      },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const status = await new Promise((resolve) => child.on("close", resolve));
    const file = join(features, "annotations", "demo_flag.json");
    const written = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    return { status, output, requests, written };
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

test("deepseek drafts an annotation in JSON mode", async () => {
  // GitHub passes an unset variable as an empty string: the default model still applies.
  const result = await draft([completion(JSON.stringify(ANSWER))], {
    DEEPSEEK_API_KEY: KEY,
    DEEPSEEK_MODEL: "",
  });
  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.written, {
    key: "demo_flag",
    i18n: { zh: { title: "演示开关", summary: "启用演示功能。" } },
  });
  const [request] = result.requests;
  assert.equal(request.url, "/chat/completions");
  assert.equal(request.auth, `Bearer ${KEY}`);
  assert.equal(request.body.model, "deepseek-v4-pro");
  assert.deepEqual(request.body.response_format, { type: "json_object" });
  assert.match(request.body.messages[0].content, /demo_flag/);
});

test("deepseek retries a blank reply", async () => {
  const result = await draft([completion("  "), completion(JSON.stringify(ANSWER))]);
  assert.equal(result.status, 0, result.output);
  assert.equal(result.requests.length, 2);
  assert.ok(result.written);
});

test("deepseek does not retry a rejected key, and never prints it", async () => {
  const result = await draft([{ status: 401, body: { error: { message: "invalid key" } } }]);
  assert.equal(result.status, 1);
  assert.equal(result.requests.length, 1);
  assert.match(result.output, /HTTP 401/);
  assert.ok(!result.output.includes(KEY));
  assert.equal(result.written, null);
});

test("deepseek writes nothing for a reply of the wrong shape or without a key", async () => {
  const wrong = await draft([completion('{"annotations":[{"key":"demo_flag"}]}')]);
  assert.equal(wrong.status, 1);
  assert.match(wrong.output, /fails the output schema/);
  assert.equal(wrong.written, null);
  const noKey = await draft([completion("{}")], { DEEPSEEK_API_KEY: "" });
  assert.equal(noKey.status, 1);
  assert.match(noKey.output, /DEEPSEEK_API_KEY is not set/);
  assert.equal(noKey.requests.length, 0);
});
