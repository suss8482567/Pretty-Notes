/**
 * Pure Markdown list continuation, indentation, line prefix toggling,
 * and slash-command context detection. Zero DOM dependencies.
 */

const RE_TASK_LINE = /^([ \t]*)([-*+])[ \t]+\[([ xX])\](?:[ \t]+(.*))?$/;
const RE_BULLET_LINE = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const RE_ORDERED_LINE = /^([ \t]*)(\d+)([.)])[ \t]+(.*)$/;
const RE_MARKER_PREFIX =
  /^([ \t]*)(?:([-*+])[ \t]+\[([ xX])\][ \t]*|([-*+])[ \t]+|(\d+)([.)])[ \t]+|(#{1,6})[ \t]+|>[ \t]?)/;
const RE_UNIX_PATH_ROOT = /^(?:usr|etc|var|opt|bin|tmp|home|mnt|proc|sys|dev|srv|lib)$/i;

export interface EditResult {
  handled?: boolean;
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export type LinePrefixKind = "bullet" | "task" | "numbered" | "h1" | "h2" | "h3" | "quote";

export interface SlashCommandContext {
  start: number;
  end: number;
  query: string;
  hasListPrefix: boolean;
  inline: boolean;
}

function outdentOneLevel(indent: string): string {
  if (!indent) return "";
  if (indent.endsWith("\t")) return indent.slice(0, -1);
  if (indent.endsWith("  ")) return indent.slice(0, -2);
  return indent.slice(0, -1);
}

export function handleListEnter(
  value: string,
  selStart: number,
  selEnd = selStart
): Required<EditResult> {
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  const beforeCursor = text.slice(lineStart, selStart);
  const nextNl = text.indexOf("\n", selEnd);
  const lineEnd = nextNl === -1 ? text.length : nextNl;
  const afterCursorOnLine = text.slice(selEnd, lineEnd);

  let kind: "task" | "bullet" | "ordered";
  let indent = "";
  let bullet = "-";
  let delim = ".";
  let num = 1;
  let contentBefore = "";

  let m = beforeCursor.match(RE_TASK_LINE);
  if (m) {
    kind = "task";
    indent = m[1];
    bullet = m[2];
    contentBefore = m[4] ?? "";
  } else if ((m = beforeCursor.match(RE_BULLET_LINE))) {
    kind = "bullet";
    indent = m[1];
    bullet = m[2];
    contentBefore = m[3] ?? "";
  } else if ((m = beforeCursor.match(RE_ORDERED_LINE))) {
    kind = "ordered";
    indent = m[1];
    num = Number(m[2]);
    delim = m[3];
    contentBefore = m[4] ?? "";
  } else {
    return { handled: false, value: text, selectionStart: selStart, selectionEnd: selEnd };
  }

  const isEmptyItem = contentBefore.trim() === "" && afterCursorOnLine.trim() === "";
  if (isEmptyItem) {
    if (indent.length > 0) {
      const nextIndent = outdentOneLevel(indent);
      const nextMarker =
        kind === "task"
          ? `${nextIndent}${bullet} [ ] `
          : kind === "bullet"
            ? `${nextIndent}${bullet} `
            : `${nextIndent}${num}${delim} `;
      const pos = lineStart + nextMarker.length;
      return {
        handled: true,
        value: text.slice(0, lineStart) + nextMarker + text.slice(lineEnd),
        selectionStart: pos,
        selectionEnd: pos
      };
    }
    return {
      handled: true,
      value: text.slice(0, lineStart) + text.slice(lineEnd),
      selectionStart: lineStart,
      selectionEnd: lineStart
    };
  }

  const nextMarker =
    kind === "task"
      ? `${indent}${bullet} [ ] `
      : kind === "bullet"
        ? `${indent}${bullet} `
        : `${indent}${num + 1}${delim} `;
  const insert = `\n${nextMarker}`;
  const pos = selStart + insert.length;
  return {
    handled: true,
    value: text.slice(0, selStart) + insert + text.slice(selEnd),
    selectionStart: pos,
    selectionEnd: pos
  };
}

export function handleListBackspace(
  value: string,
  selStart: number,
  selEnd = selStart
): Required<EditResult> {
  if (selStart !== selEnd || selStart <= 0) {
    return { handled: false, value: value || "", selectionStart: selStart, selectionEnd: selEnd };
  }
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", selStart - 1) + 1;
  const beforeCursor = text.slice(lineStart, selStart);

  const m = beforeCursor.match(/^([ \t]*)((?:[-*+][ \t]+\[[ xX]\][ \t]|[-*+][ \t]|\d+[.)][ \t]))$/);
  if (!m) {
    return { handled: false, value: text, selectionStart: selStart, selectionEnd: selEnd };
  }
  const indent = m[1];
  const marker = m[2];
  if (indent.length > 0) {
    const nextIndent = outdentOneLevel(indent);
    const pos = lineStart + nextIndent.length + marker.length;
    return {
      handled: true,
      value: text.slice(0, lineStart) + nextIndent + marker + text.slice(selStart),
      selectionStart: pos,
      selectionEnd: pos
    };
  }
  return {
    handled: true,
    value: text.slice(0, lineStart) + text.slice(selStart),
    selectionStart: lineStart,
    selectionEnd: lineStart
  };
}

function getSelectedLineRange(text: string, selStart: number, selEnd: number) {
  const startLine = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  const effectiveEnd = selEnd > selStart && text[selEnd - 1] === "\n" ? selEnd - 1 : selEnd;
  const nextNl = text.indexOf("\n", effectiveEnd);
  return { startLine, endPos: nextNl === -1 ? text.length : nextNl };
}

export function indentLines(
  value: string,
  selStart: number,
  selEnd = selStart,
  delta = 2
): EditResult {
  const text = value || "";
  const { startLine, endPos } = getSelectedLineRange(text, selStart, selEnd);
  const lines = text.split("\n");
  let offset = 0;
  let nextStart = selStart;
  let nextEnd = selEnd;
  const out: string[] = [];

  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    if (lineEnd < startLine || lineStart > endPos) {
      out.push(line);
      offset = lineEnd + 1;
      continue;
    }

    if (delta > 0) {
      const pad = " ".repeat(delta);
      out.push(pad + line);
      if (selStart >= lineStart) nextStart += pad.length;
      if (selEnd >= lineStart) nextEnd += pad.length;
    } else {
      let removeCount = 0;
      if (line.startsWith("\t")) removeCount = 1;
      else {
        while (removeCount < Math.abs(delta) && line[removeCount] === " ") removeCount++;
      }
      out.push(line.slice(removeCount));
      if (removeCount > 0) {
        if (selStart > lineStart) nextStart -= Math.min(removeCount, selStart - lineStart);
        if (selEnd > lineStart) nextEnd -= Math.min(removeCount, selEnd - lineStart);
      }
    }
    offset = lineEnd + 1;
  }

  return {
    value: out.join("\n"),
    selectionStart: Math.max(0, nextStart),
    selectionEnd: Math.max(0, nextEnd)
  };
}

function classifyLine(line: string): { indent: string; kind: LinePrefixKind | "plain"; prefixLen: number } {
  const m = line.match(RE_MARKER_PREFIX);
  if (!m) return { indent: (line.match(/^[ \t]*/) || [""])[0], kind: "plain", prefixLen: 0 };
  const indent = m[1] || "";
  const prefixLen = m[0].length;
  if (m[2]) return { indent, kind: "task", prefixLen };
  if (m[4]) return { indent, kind: "bullet", prefixLen };
  if (m[5]) return { indent, kind: "numbered", prefixLen };
  if (m[7]) return { indent, kind: m[7].length === 1 ? "h1" : m[7].length === 2 ? "h2" : "h3", prefixLen };
  return { indent, kind: "quote", prefixLen };
}

export function toggleLinePrefix(
  value: string,
  selStart: number,
  selEnd = selStart,
  targetKind: LinePrefixKind
): EditResult {
  const text = value || "";
  const { startLine, endPos } = getSelectedLineRange(text, selStart, selEnd);
  const lines = text.split("\n");

  const affected: Array<{ idx: number; lineStart: number; lineEnd: number }> = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const lineStart = offset;
    const lineEnd = lineStart + lines[i].length;
    if (lineEnd >= startLine && lineStart <= endPos) {
      affected.push({ idx: i, lineStart, lineEnd });
    }
    offset = lineEnd + 1;
  }

  const nonEmptyInfos = affected
    .filter(({ idx }) => lines[idx].trim() !== "" || affected.length === 1)
    .map(({ idx }) => classifyLine(lines[idx]));
  const allAlreadyTarget = nonEmptyInfos.length > 0 && nonEmptyInfos.every(info => info.kind === targetKind);

  let nextStart = selStart;
  let nextEnd = selEnd;
  let runningDelta = 0;
  let orderCounter = 1;

  const updated = lines.map((line, i) => {
    const hit = affected.find(a => a.idx === i);
    if (!hit) return line;
    if (affected.length > 1 && line.trim() === "") return line;

    const info = classifyLine(line);
    const body = info.prefixLen > 0 ? line.slice(info.prefixLen) : line.slice(info.indent.length);
    let nextLine: string;
    if (allAlreadyTarget) {
      nextLine =
        targetKind === "h1" || targetKind === "h2" || targetKind === "h3" || targetKind === "quote"
          ? body
          : `${info.indent}${body}`;
    } else if (targetKind === "bullet") nextLine = `${info.indent}- ${body}`;
    else if (targetKind === "task") nextLine = `${info.indent}- [ ] ${body}`;
    else if (targetKind === "numbered") nextLine = `${info.indent}${orderCounter++}. ${body}`;
    else if (targetKind === "h1") nextLine = `# ${body}`;
    else if (targetKind === "h2") nextLine = `## ${body}`;
    else if (targetKind === "h3") nextLine = `### ${body}`;
    else nextLine = `> ${body}`;

    const diff = nextLine.length - line.length;
    const oldPrefixLen = line.length - body.length;
    const nextPrefixLen = nextLine.length - body.length;

    if (selStart >= hit.lineStart && selStart <= hit.lineEnd) {
      nextStart =
        selStart - hit.lineStart <= oldPrefixLen
          ? hit.lineStart + runningDelta + nextPrefixLen
          : nextStart + runningDelta + diff;
    } else if (selStart > hit.lineEnd) {
      nextStart += diff;
    }

    if (selEnd >= hit.lineStart && selEnd <= hit.lineEnd) {
      nextEnd =
        selEnd - hit.lineStart <= oldPrefixLen
          ? hit.lineStart + runningDelta + nextPrefixLen
          : nextEnd + runningDelta + diff;
    } else if (selEnd > hit.lineEnd) {
      nextEnd += diff;
    }

    runningDelta += diff;
    return nextLine;
  });

  return {
    value: updated.join("\n"),
    selectionStart: Math.max(0, nextStart),
    selectionEnd: Math.max(0, nextEnd)
  };
}

export function hasUnclosedCodeSpan(textBeforeCursor: string): boolean {
  const s = String(textBeforeCursor || "");
  let ticks = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && i + 1 < s.length) {
      i++;
      continue;
    }
    if (s[i] === "`") ticks++;
  }
  return ticks % 2 === 1;
}

export function getSlashCommandContext(
  value: string,
  selStart: number,
  selEnd = selStart,
  { allowInline = true, inCodeSpan = false }: { allowInline?: boolean; inCodeSpan?: boolean } = {}
): SlashCommandContext | null {
  if (selStart !== selEnd || inCodeSpan) return null;
  const text = value || "";
  const lineStart = text.lastIndexOf("\n", Math.max(0, selStart - 1)) + 1;
  const beforeCursor = text.slice(lineStart, selStart);
  if (hasUnclosedCodeSpan(beforeCursor)) return null;

  const startMatch = beforeCursor.match(
    /^([ \t]*(?:(?:[-*+][ \t]+\[[ xX]\][ \t]|[-*+][ \t]|\d+[.)][ \t]))?)(\/([a-z0-9_-]*))$/i
  );
  if (startMatch) {
    const prefixLen = startMatch[1].length;
    const query = (startMatch[3] || "").toLowerCase();
    if ((query && RE_UNIX_PATH_ROOT.test(query)) || /^\d+$/.test(query)) return null;
    return {
      start: lineStart + prefixLen,
      end: selStart,
      query,
      hasListPrefix: prefixLen > 0 && startMatch[1].trim().length > 0,
      inline: false
    };
  }

  if (!allowInline) return null;
  const inlineMatch = beforeCursor.match(/^(.*\s)(\/([a-z0-9_-]*))$/i);
  if (!inlineMatch) return null;

  const beforeSlash = inlineMatch[1];
  if (beforeSlash && !/\s/.test(beforeSlash[beforeSlash.length - 1])) return null;

  const query = (inlineMatch[3] || "").toLowerCase();
  if ((query && RE_UNIX_PATH_ROOT.test(query)) || /^\d+$/.test(query)) return null;

  return {
    start: lineStart + beforeSlash.length,
    end: selStart,
    query,
    hasListPrefix: false,
    inline: true
  };
}
