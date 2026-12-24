const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

/**
 * Finds the longest suffix of `text` that is a proper prefix of `tag`.
 * Used to hold back partial `<think>` or `</think>` markers across stream chunks.
 */
function partialTagSuffixLength(text, tag) {
  const maxLen = Math.min(text.length, tag.length - 1);
  for (let len = maxLen; len > 0; len--) {
    if (text.endsWith(tag.slice(0, len))) return len;
  }
  return 0;
}

/**
 * Creates a stateful filter that strips `<think>...</think>` blocks from
 * streamed model output without flashing partial tags or reasoning text.
 */
export function createThinkFilter() {
  let pending = "";
  let inThink = false;
  let emitted = "";

  const processPending = (flush = false) => {
    let added = "";
    while (pending.length) {
      if (inThink) {
        const closeIdx = pending.indexOf(THINK_CLOSE);
        if (closeIdx >= 0) {
          pending = pending.slice(closeIdx + THINK_CLOSE.length);
          inThink = false;
          continue;
        }
        if (flush) {
          pending = "";
          break;
        }
        const hold = partialTagSuffixLength(pending, THINK_CLOSE);
        pending = hold > 0 ? pending.slice(pending.length - hold) : "";
        break;
      } else {
        const openIdx = pending.indexOf(THINK_OPEN);
        if (openIdx >= 0) {
          added += pending.slice(0, openIdx);
          pending = pending.slice(openIdx + THINK_OPEN.length);
          inThink = true;
          continue;
        }
        if (flush) {
          added += pending;
          pending = "";
          break;
        }
        const hold = partialTagSuffixLength(pending, THINK_OPEN);
        const safeEnd = pending.length - hold;
        if (safeEnd > 0) {
          added += pending.slice(0, safeEnd);
          pending = pending.slice(safeEnd);
        }
        break;
      }
    }
    if (added) emitted += added;
    return added;
  };

  return {
    push(chunk) {
      if (!chunk) return "";
      pending += String(chunk);
      return processPending(false);
    },
    flush() {
      return processPending(true);
    },
    getText() {
      return emitted;
    },
    reset() {
      pending = "";
      inThink = false;
      emitted = "";
    }
  };
}

/**
 * Extracts complete SSE `data:` payloads from a rolling UTF-8 text buffer.
 * Handles `\r\n` and `\n` line endings and keeps incomplete trailing lines in `rest`.
 */
export function extractSseDataLines(buffer) {
  const normalized = String(buffer || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const rest = lines.pop() ?? "";
  const events = [];
  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("data:")) {
      events.push(line.slice(5).trimStart());
    }
  }
  return { events, rest };
}

/**
 * Parses a single OpenAI-compatible SSE `data:` line payload.
 */
export function parseOpenAiSseDelta(dataLine) {
  const trimmed = String(dataLine || "").trim();
  if (!trimmed) return { done: false, text: "", error: "" };
  if (trimmed === "[DONE]") return { done: true, text: "", error: "" };
  try {
    const json = JSON.parse(trimmed);
    if (json?.error) {
      const msg = typeof json.error === "string"
        ? json.error
        : (json.error.message || JSON.stringify(json.error));
      return { done: true, text: "", error: msg };
    }
    const delta = json?.choices?.[0]?.delta?.content;
    if (typeof delta === "string") {
      return { done: false, text: delta, error: "" };
    }
    const msgContent = json?.choices?.[0]?.message?.content;
    if (typeof msgContent === "string") {
      return { done: false, text: msgContent, error: "" };
    }
    return { done: false, text: "", error: "" };
  } catch {
    return { done: false, text: "", error: "" };
  }
}

/**
 * Detects whether an HTTP 400/422 error indicates that the provider rejects `stream: true`.
 */
export function shouldFallbackFromStream(status, bodyText) {
  if (status !== 400 && status !== 422) return false;
  const lower = String(bodyText || "").toLowerCase();
  return lower.includes("stream");
}

/**
 * Reads an OpenAI-compatible SSE `Response` stream, strips `<think>` blocks incrementally,
 * invokes `onToken(delta, accumulated)` for each clean chunk, and returns the final text.
 */
export async function readOpenAiSseStream(res, { onToken = null, signal = null } = {}) {
  const reader = res?.body?.getReader?.();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8");
  const filter = createThinkFilter();
  let buffer = "";
  let done = false;

  const abortReader = () => {
    try {
      reader.cancel().catch(() => {});
    } catch {
      // Ignore cancel errors on closed stream.
    }
  };
  if (signal?.aborted) {
    abortReader();
    throw new DOMException("Cancelled.", "AbortError");
  }
  signal?.addEventListener?.("abort", abortReader, { once: true });

  const emit = rawText => {
    if (!rawText) return;
    const clean = filter.push(rawText);
    if (clean && typeof onToken === "function") {
      onToken(clean, filter.getText());
    }
  };

  try {
    while (!done) {
      if (signal?.aborted) {
        abortReader();
        throw new DOMException("Cancelled.", "AbortError");
      }
      const { value, done: streamDone } = await reader.read();
      if (signal?.aborted) {
        abortReader();
        throw new DOMException("Cancelled.", "AbortError");
      }
      if (streamDone) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = extractSseDataLines(buffer);
      buffer = parsed.rest;
      for (const dataLine of parsed.events) {
        const evt = parseOpenAiSseDelta(dataLine);
        if (evt.error) throw new Error(evt.error);
        if (evt.text) emit(evt.text);
        if (evt.done) {
          done = true;
          break;
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      const tail = extractSseDataLines(`${buffer}\n`);
      for (const dataLine of tail.events) {
        const evt = parseOpenAiSseDelta(dataLine);
        if (evt.error) throw new Error(evt.error);
        if (evt.text) emit(evt.text);
      }
    }

    const flushed = filter.flush();
    if (flushed && typeof onToken === "function") {
      onToken(flushed, filter.getText());
    }
    return filter.getText();
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      throw new DOMException("Cancelled.", "AbortError");
    }
    throw err;
  } finally {
    signal?.removeEventListener?.("abort", abortReader);
    try {
      reader.releaseLock?.();
    } catch {
      // Ignore already released reader.
    }
  }
}
