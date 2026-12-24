import test from "node:test";
import assert from "node:assert/strict";
import {
  createThinkFilter,
  extractSseDataLines,
  parseOpenAiSseDelta,
  readOpenAiSseStream,
  shouldFallbackFromStream
} from "../js/ai-streaming.js";

test("createThinkFilter suppresses <think> blocks even when tags split across chunks", () => {
  const f = createThinkFilter();
  let out = "";
  out += f.push("Hello <th");
  out += f.push("ink>secret reasoning </thi");
  out += f.push("nk>world!");
  out += f.flush();

  assert.equal(out, "Hello world!");
  assert.equal(f.getText(), "Hello world!");
});

test("createThinkFilter handles unclosed <think> block at end of stream", () => {
  const f = createThinkFilter();
  let out = "";
  out += f.push("Start<think>internal draft");
  out += f.flush();
  assert.equal(out, "Start");
  assert.equal(f.getText(), "Start");
});

test("extractSseDataLines splits complete lines and preserves trailing partial line", () => {
  const parsed = extractSseDataLines(': keepalive\r\ndata: {"a":1}\r\n\r\ndata: {"a":2');
  assert.deepEqual(parsed.events, ['{"a":1}']);
  assert.equal(parsed.rest, 'data: {"a":2');
});

test("parseOpenAiSseDelta handles deltas, DONE, errors, and ignored reasoning chunks", () => {
  assert.deepEqual(parseOpenAiSseDelta("[DONE]"), { done: true, text: "", error: "" });
  assert.deepEqual(
    parseOpenAiSseDelta('{"choices":[{"delta":{"content":"Hi"}}]}'),
    { done: false, text: "Hi", error: "" }
  );
  assert.deepEqual(
    parseOpenAiSseDelta('{"choices":[{"delta":{"reasoning_content":"hmm"}}]}'),
    { done: false, text: "", error: "" }
  );
  const errEvt = parseOpenAiSseDelta('{"error":{"message":"boom"}}');
  assert.equal(errEvt.done, true);
  assert.equal(errEvt.error, "boom");
});

test("shouldFallbackFromStream only triggers for HTTP 400/422 mentioning stream", () => {
  assert.equal(shouldFallbackFromStream(400, "stream parameter is not supported"), true);
  assert.equal(shouldFallbackFromStream(422, "Unknown field: stream"), true);
  assert.equal(shouldFallbackFromStream(400, "reasoning_effort unknown"), false);
  assert.equal(shouldFallbackFromStream(500, "stream error"), false);
});

test("readOpenAiSseStream streams clean chunks progressively and strips <think>", async () => {
  const encoder = new TextEncoder();
  const parts = [
    'data: {"choices":[{"delta":{"content":"<thi"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"nk>plan</think>First "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"line."}}]}\n\ndata: [DONE]\n\n'
  ];
  const stream = new ReadableStream({
    start(controller) {
      for (const p of parts) controller.enqueue(encoder.encode(p));
      controller.close();
    }
  });
  const res = new Response(stream, {
    headers: { "content-type": "text/event-stream" }
  });
  const seen: string[] = [];
  const full = await readOpenAiSseStream(res, {
    onToken: (_delta, acc) => seen.push(acc)
  });

  assert.equal(full, "First line.");
  assert.deepEqual(seen, ["First ", "First line."]);
});

test("readOpenAiSseStream aborts cleanly with AbortError", async () => {
  const ac = new AbortController();
  const stream = new ReadableStream({
    pull() {
      ac.abort();
      return new Promise(() => {});
    }
  });
  const res = new Response(stream, {
    headers: { "content-type": "text/event-stream" }
  });
  await assert.rejects(
    readOpenAiSseStream(res, { signal: ac.signal }),
    (err: unknown) => err instanceof Error && err.name === "AbortError"
  );
});
