export const QTYPES = { choice: 0, score: 1, noul: 2 };
export const QTYPE_NAMES = ["choice", "score", "noul"];
export const MAX_OPTION_TOKENS = 48;
export const TEMPERATURE_MIN = 0.5;
export const TEMPERATURE_MAX = 5;

export const NOUL_DEFAULTS = {
  false: "no, the statement does not hold",
  true: "yes, the statement holds"
};

export function clampTemperature(value) {
  const t = typeof value === "number" && Number.isFinite(value) ? value : 1;
  return Math.min(TEMPERATURE_MAX, Math.max(TEMPERATURE_MIN, t));
}

export function tempBucket(qtype, count) {
  const size = count <= 2 ? "2" : count <= 5 ? "3-5" : count <= 10 ? "6-10" : "11+";
  return `${QTYPE_NAMES[qtype]}:${size}`;
}

export function softmax(logits) {
  if (!logits.length) return [];
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Array(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const v = Math.exp(logits[i] - max);
    exps[i] = v;
    sum += v;
  }
  if (!sum || !Number.isFinite(sum)) {
    const uniform = 1 / logits.length;
    return logits.map(() => uniform);
  }
  return exps.map(v => v / sum);
}

export function resolveOptionTexts(question) {
  const type = question.type || "choice";
  if (type === "noul") {
    return [
      `false: ${question.descriptions?.false || NOUL_DEFAULTS.false}`,
      `true: ${question.descriptions?.true || NOUL_DEFAULTS.true}`
    ];
  }
  const options = Array.isArray(question.options) ? question.options : [];
  if (type === "score") {
    return options.map((level, index) => `level ${index}: ${level}`);
  }
  const descriptions = question.descriptions || {};
  return options.map(opt => (descriptions[opt] ? `${opt}: ${descriptions[opt]}` : opt));
}

export function deriveQuestionInstruction(opts = {}) {
  if (typeof opts.question === "string" && opts.question.trim()) {
    return opts.question.trim();
  }
  const tpl = typeof opts.hypothesis_template === "string" ? opts.hypothesis_template.trim() : "";
  if (!tpl) return "Which option best describes this text?";
  if (tpl === "This note is {}.") return "Which description best fits this note?";
  if (tpl === "This edit is {}.") return "Which description best fits this edit?";
  if (tpl === "This note is about {}.") return "Which topic or template best matches this note?";
  return tpl.replace("{}", "___");
}

function num(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function createLayaEncoder({ tokenizer, config }) {
  const section = config?.laya && typeof config.laya === "object" ? config.laya : {};
  const headLength = num(section.head_max_len, 192);
  const maxLength = num(section.max_len, 1024);
  const maxOptionTokens = num(section.max_option_tokens, MAX_OPTION_TOKENS);
  const splitWords = section.split_words === true;

  const perTypeTemp = Array.isArray(section.temperature)
    ? section.temperature.map(clampTemperature)
    : [1, 1, 1];
  const byOptionsTemp = {};
  if (section.temperature_by_options && typeof section.temperature_by_options === "object") {
    for (const [k, v] of Object.entries(section.temperature_by_options)) {
      byOptionsTemp[k] = clampTemperature(v);
    }
  }

  const raw = text => {
    const out = tokenizer(text, { add_special_tokens: false });
    return Array.from(out.input_ids.data, Number);
  };

  const single = text => {
    const ids = raw(text);
    if (ids.length !== 1) {
      throw new Error(`Laya tokenizer does not recognize marker token "${text}".`);
    }
    return ids[0];
  };

  const tokCfg = tokenizer.config || {};
  const maskText = tokCfg.mask_token ?? "[MASK]";
  const special = {
    cls: single(tokCfg.cls_token ?? "[CLS]"),
    sep: single(tokCfg.sep_token ?? "[SEP]"),
    mask: single(maskText),
    pad: single(tokCfg.pad_token ?? "[PAD]"),
    maskText,
    space: raw(" ")[0]
  };

  // mmBERT's Metaspace tokenizer merges space runs differently in JS vs Rust;
  // encoding word-by-word preserves exact token parity with laya.common.build_sequence.
  const encode = input => {
    const text = String(input ?? "").split(special.maskText).join(" ");
    if (text === "") return [];
    if (!splitWords) return raw(text);
    const spaced = text.startsWith(" ") ? text : ` ${text}`;
    const ids = [];
    for (const piece of spaced.split(/(?= )/)) {
      const word = piece.slice(1);
      if (word === "") {
        ids.push(special.space);
      } else {
        ids.push(...raw(word));
      }
    }
    return ids;
  };

  const buildSequence = (question, stateIds) => {
    const type = question.type || "choice";
    const qtype = QTYPES[type] ?? QTYPES.choice;
    const optionStrings = resolveOptionTexts(question);

    let options = optionStrings.map(text => [
      special.mask,
      ...encode(` ${text}`).slice(0, maxOptionTokens)
    ]);

    const optionTokenCount = () => options.reduce((sum, opt) => sum + opt.length, 0);
    let budget = headLength - optionTokenCount();
    if (budget < 16 && options.length > 0) {
      const perOption = Math.max(4, Math.floor((headLength - 16) / options.length));
      options = options.map(opt => opt.slice(0, perOption));
      budget = headLength - optionTokenCount();
    }

    const head = encode(`${type} question: ${question.instructions}`).slice(0, Math.max(8, budget));
    let ids = [special.cls, ...head, special.sep];
    let markers = [];
    for (const opt of options) {
      markers.push(ids.length);
      ids.push(...opt);
    }
    ids.push(special.sep);

    const room = Math.max(0, maxLength - ids.length - 1);
    const keptState = stateIds.slice(0, room);
    ids = [...ids, ...keptState, special.sep].slice(0, maxLength);
    markers = markers.filter(pos => pos < maxLength);

    if (markers.length < options.length) {
      throw new Error(`"${question.instructions}" and its options exceed Laya's ${maxLength}-token context.`);
    }

    return {
      ids,
      markers,
      qtype,
      optionLabels: type === "noul" ? ["false", "true"] : [...(question.options || [])]
    };
  };

  const collate = (stateText, questions) => {
    const stateIds = encode(stateText);
    const items = questions.map(q => buildSequence(q, stateIds));
    const batch = items.length;
    const seqLen = Math.max(1, ...items.map(it => it.ids.length));
    const maxMarkers = Math.max(1, ...items.map(it => it.markers.length));

    const inputIds = new BigInt64Array(batch * seqLen).fill(BigInt(special.pad));
    const attentionMask = new BigInt64Array(batch * seqLen);
    const markerPos = new BigInt64Array(batch * maxMarkers);
    const markerMask = new Uint8Array(batch * maxMarkers);
    const qtype = new BigInt64Array(batch);

    items.forEach((item, row) => {
      item.ids.forEach((id, col) => {
        inputIds[row * seqLen + col] = BigInt(id);
        attentionMask[row * seqLen + col] = 1n;
      });
      item.markers.forEach((pos, col) => {
        markerPos[row * maxMarkers + col] = BigInt(pos);
        markerMask[row * maxMarkers + col] = 1;
      });
      qtype[row] = BigInt(item.qtype);
    });

    return {
      items,
      batch,
      seqLen,
      maxMarkers,
      inputIds,
      attentionMask,
      markerPos,
      markerMask,
      qtype
    };
  };

  const decode = (items, values, maxMarkers) =>
    items.map((item, row) => {
      const k = item.markers.length;
      const t = byOptionsTemp[tempBucket(item.qtype, k)] ?? perTypeTemp[item.qtype] ?? 1;
      const scaled = [];
      for (let i = 0; i < k; i++) {
        scaled.push(values[row * maxMarkers + i] / t);
      }
      const probs = softmax(scaled);
      const ranked = item.optionLabels
        .map((label, idx) => ({ label, score: probs[idx] ?? 0 }))
        .sort((a, b) => b.score - a.score);
      return {
        labels: ranked.map(r => r.label),
        scores: ranked.map(r => r.score),
        probabilities: Object.fromEntries(item.optionLabels.map((lbl, idx) => [lbl, probs[idx] ?? 0]))
      };
    });

  return {
    headLength,
    maxLength,
    special,
    encode,
    buildSequence,
    collate,
    decode
  };
}

export function createLayaRunner({ model, tokenizer, config, Tensor }) {
  const encoder = createLayaEncoder({ tokenizer, config });
  let queue = Promise.resolve();

  const runBatch = async (stateText, questions) => {
    const task = async () => {
      const c = encoder.collate(stateText, questions);
      const { logits } = await model({
        input_ids: new Tensor("int64", c.inputIds, [c.batch, c.seqLen]),
        attention_mask: new Tensor("int64", c.attentionMask, [c.batch, c.seqLen]),
        marker_pos: new Tensor("int64", c.markerPos, [c.batch, c.maxMarkers]),
        marker_mask: new Tensor("bool", c.markerMask, [c.batch, c.maxMarkers]),
        qtype: new Tensor("int64", c.qtype, [c.batch])
      });
      const floatTensor = typeof logits.to === "function" ? logits.to("float32") : logits;
      const values = Array.from(floatTensor.data, Number);
      return encoder.decode(c.items, values, c.maxMarkers);
    };
    const next = queue.then(task, task);
    queue = next.catch(() => {});
    return next;
  };

  const classify = async (text, labels, opts = {}) => {
    const options = Array.isArray(labels) ? labels : [];
    if (!options.length) return { labels: [], scores: [] };
    if (options.length === 1) return { labels: [options[0]], scores: [1] };
    const [res] = await runBatch(text, [
      {
        type: opts.type || "choice",
        instructions: deriveQuestionInstruction(opts),
        options,
        descriptions: opts.descriptions
      }
    ]);
    return { labels: res.labels, scores: res.scores };
  };

  classify.decide = (stateText, questions) => runBatch(stateText, questions);
  classify.dispose = () => model.dispose?.();
  return classify;
}
