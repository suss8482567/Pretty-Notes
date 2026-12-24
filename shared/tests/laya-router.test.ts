import test from "node:test";
import assert from "node:assert/strict";
import {
  CLASSIFIER_ID,
  CLASSIFIER_LABEL,
  LFM3_OTHER_LANGUAGE_OPTION,
  LFM3_SUPPORTED_LANGUAGES
} from "../js/ai-constants.js";
import { buildAutoRoutingQuestions, pickAutoModel } from "../js/ai-runtime.js";
import { createLayaEncoder, createLayaRunner, deriveQuestionInstruction, softmax } from "../js/laya-router.js";

function createFakeTokenizer() {
  const vocab = new Map<string, number>([
    ["<bos>", 1],
    ["<eos>", 2],
    ["<mask>", 3],
    ["<pad>", 0],
    [" ", 4]
  ]);
  let nextId = 10;
  const idFor = (token: string) => {
    if (!vocab.has(token)) vocab.set(token, nextId++);
    return vocab.get(token)!;
  };

  const fn = (text: string) => {
    const pieces = text === " " ? [" "] : text.split(/\s+/).filter(Boolean);
    const ids = pieces.map(p => idFor(p));
    return {
      input_ids: {
        data: BigInt64Array.from(ids, BigInt)
      }
    };
  };
  fn.config = {
    cls_token: "<bos>",
    sep_token: "<eos>",
    mask_token: "<mask>",
    pad_token: "<pad>"
  };
  return { fn, vocab };
}

class FakeTensor {
  type: string;
  data: unknown;
  dims: number[];
  constructor(type: string, data: unknown, dims: number[]) {
    this.type = type;
    this.data = data;
    this.dims = dims;
  }
  to() {
    return this;
  }
}

test("CLASSIFIER_ID points to onnx-community/laya-multilingual-ONNX", () => {
  assert.equal(CLASSIFIER_ID, "onnx-community/laya-multilingual-ONNX");
  assert.equal(CLASSIFIER_LABEL, "Laya Multilingual Router");
});

test("createLayaEncoder builds mmBERT sequences, escapes <mask>, and collates batches", () => {
  const { fn: tokenizer, vocab } = createFakeTokenizer();
  const encoder = createLayaEncoder({
    tokenizer,
    config: {
      laya: {
        max_len: 128,
        head_max_len: 64,
        split_words: true,
        temperature: [1, 1, 1]
      }
    }
  });

  const batch = encoder.collate("Hello <mask> world", [
    { type: "choice", instructions: "What kind of note?", options: ["code", "prose"] },
    { type: "noul", instructions: "Is urgent?" }
  ]);

  assert.equal(batch.batch, 2);
  assert.equal(batch.maxMarkers, 2);
  assert.deepEqual(Array.from(batch.qtype, Number), [0, 2]);
  assert.deepEqual(Array.from(batch.markerMask), [1, 1, 1, 1]);

  // Every marker position must point directly to a <mask> token ID (3).
  const maskId = vocab.get("<mask>")!;
  for (let row = 0; row < batch.batch; row++) {
    for (let col = 0; col < 2; col++) {
      const pos = Number(batch.markerPos[row * batch.maxMarkers + col]);
      assert.equal(Number(batch.inputIds[row * batch.seqLen + pos]), maskId);
    }
  }

  // Raw <mask> inside state text must be replaced before encoding so it cannot forge a marker.
  const row0Ids = Array.from(batch.inputIds.slice(0, batch.seqLen), Number);
  const maskCountInRow0 = row0Ids.filter(id => id === maskId).length;
  assert.equal(maskCountInRow0, 2);
});

test("createLayaRunner supports batched decide() and zero-shot compatible clf()", async () => {
  const { fn: tokenizer } = createFakeTokenizer();
  let capturedFeed: Record<string, FakeTensor> | null = null;

  const model = async (feed: Record<string, FakeTensor>) => {
    capturedFeed = feed;
    const [batch, maxMarkers] = feed.marker_pos.dims;
    const out = new Float32Array(batch * maxMarkers);
    // Row 0: option 1 wins; Row 1: option 0 wins
    out[0 * maxMarkers + 0] = -1.0;
    out[0 * maxMarkers + 1] = 2.0;
    if (batch > 1) {
      out[1 * maxMarkers + 0] = 3.0;
      out[1 * maxMarkers + 1] = 0.0;
    }
    return { logits: new FakeTensor("float32", out, [batch, maxMarkers]) };
  };

  const clf = createLayaRunner({
    model,
    tokenizer,
    config: { laya: { max_len: 256, head_max_len: 128, split_words: true, temperature: [1, 1, 1] } },
    Tensor: FakeTensor
  });

  const multi = await clf.decide("Sample note body", [
    { type: "choice", instructions: "Language?", options: ["ro", "en"] },
    { type: "choice", instructions: "Type?", options: ["code", "memo", "prose"] }
  ]);

  assert.ok(capturedFeed);
  assert.equal(capturedFeed!.input_ids.dims[0], 2);
  assert.equal(multi[0].labels[0], "en");
  assert.equal(multi[1].labels[0], "code");

  const compat = await clf("Sample edit", ["typo", "meaning change"], {
    hypothesis_template: "This edit is {}."
  });
  assert.equal(compat.labels[0], "meaning change");
  assert.ok(Math.abs(compat.scores[0] + compat.scores[1] - 1) < 1e-6);
  assert.equal(deriveQuestionInstruction({ hypothesis_template: "This edit is {}." }), "Which description best fits this edit?");
  assert.deepEqual(softmax([0, 0]), [0.5, 0.5]);
});

test("Auto routing batches language, tricky (noul), and task questions and routes non-tricky notes to qwen08b", () => {
  const { langOptions, taskLabels, questions } = buildAutoRoutingQuestions();
  assert.equal(LFM3_SUPPORTED_LANGUAGES.length, 16);
  assert.equal(langOptions.length, 17);
  assert.deepEqual(langOptions.slice(0, 16), LFM3_SUPPORTED_LANGUAGES);
  assert.equal(langOptions[16], LFM3_OTHER_LANGUAGE_OPTION);
  assert.equal(questions.length, 3);

  const [langQ, trickyQ] = questions;
  assert.equal(langQ.instructions, "Respond: what language is this?");
  assert.deepEqual(langQ.options, langOptions);
  assert.equal(trickyQ.type, "noul");
  assert.equal(trickyQ.instructions, "Is this document tricky?");
  assert.ok(trickyQ.descriptions?.true && trickyQ.descriptions?.false);

  const simplePick = pickAutoModel({
    text: "Buy milk and eggs tomorrow",
    langRes: { labels: ["English", "Other"], scores: [0.95, 0.05] },
    trickyRes: { labels: ["false", "true"], scores: [0.9, 0.1] },
    taskRes: { labels: [taskLabels[2]], scores: [0.85] },
    taskLabels
  });
  assert.equal(simplePick.isTricky, false);
  assert.equal(simplePick.key, "qwen08b");

  const prosePick = pickAutoModel({
    text: "Long detailed note in Thai.",
    langRes: { labels: ["Thai", "Other"], scores: [0.9, 0.1] },
    trickyRes: { labels: ["true", "false"], scores: [0.85, 0.15] },
    taskRes: { labels: [taskLabels[1]], scores: [0.85] },
    taskLabels
  });
  assert.equal(prosePick.isTricky, true);
  assert.equal(prosePick.supportsLFM3, true);
  assert.equal(prosePick.detectedLanguage, "Thai");
  assert.equal(prosePick.key, "lfm3");

  const otherPick = pickAutoModel({
    text: "Long detailed note in Romanian.",
    langRes: { labels: ["Other", "French"], scores: [0.8, 0.2] },
    trickyRes: { labels: ["true", "false"], scores: [0.8, 0.2] },
    taskRes: { labels: [taskLabels[1]], scores: [0.85] },
    taskLabels
  });
  assert.equal(otherPick.isTricky, true);
  assert.equal(otherPick.supportsLFM3, false);
  assert.equal(otherPick.detectedLanguage, "Other");
  assert.equal(otherPick.key, "qwen2b");
});

