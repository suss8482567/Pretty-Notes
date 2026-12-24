import test from "node:test";
import assert from "node:assert/strict";
import { getSlashCommandContext } from "../js/rich-editing.js";
import {
  SLASH_COMMANDS,
  filterSlashCommands,
  groupSlashCommands,
  stripSlashQuery,
  formatTodayDate,
  getSlashInsertionSnippet
} from "../js/slash-commands.js";

test("getSlashCommandContext matches line starts, list prefixes, and inline triggers, ignores URLs and fractions", () => {
  assert.deepEqual(getSlashCommandContext("/", 1), {
    start: 0,
    end: 1,
    query: "",
    hasListPrefix: false,
    inline: false
  });
  assert.deepEqual(getSlashCommandContext("  /tbl", 6), {
    start: 2,
    end: 6,
    query: "tbl",
    hasListPrefix: false,
    inline: false
  });
  assert.deepEqual(getSlashCommandContext("- /flow", 7), {
    start: 2,
    end: 7,
    query: "flow",
    hasListPrefix: true,
    inline: false
  });
  assert.equal(getSlashCommandContext("https://example.com/path", 24), null);
  assert.equal(getSlashCommandContext("Score 12/18", 11), null);
  assert.deepEqual(getSlashCommandContext("word /tab", 9), {
    start: 5,
    end: 9,
    query: "tab",
    hasListPrefix: false,
    inline: true
  });
  assert.equal(getSlashCommandContext("word /tab", 9, 9, { allowInline: false }), null);
  assert.equal(getSlashCommandContext("/tab", 1, 3), null);
});

test("filterSlashCommands supports aliases, fuzzy queries, and empty-context ordering", () => {
  const all = filterSlashCommands("");
  assert.equal(all.length, SLASH_COMMANDS.length);

  assert.equal(filterSlashCommands("todo")[0].id, "task");
  assert.equal(filterSlashCommands("cb")[0].id, "task");
  assert.equal(filterSlashCommands("chk")[0].id, "task");
  assert.equal(filterSlashCommands("tbl")[0].id, "table");
  assert.equal(filterSlashCommands("grid")[0].id, "table");
  assert.equal(filterSlashCommands("mm")[0].id, "mindmap");
  assert.equal(filterSlashCommands("flow")[0].id, "flowchart");
  assert.equal(filterSlashCommands("hr")[0].id, "divider");
  assert.equal(filterSlashCommands("pie")[0].id, "chart");
  assert.equal(filterSlashCommands("tpl")[0].id, "templates");
  assert.equal(filterSlashCommands("date")[0].id, "date");
  assert.equal(filterSlashCommands("pretty")[0].id, "ai-pretty");

  // Subsequence fuzzy match
  const fuzzy = filterSlashCommands("flwc");
  assert.ok(fuzzy.some(item => item.id === "flowchart"));

  // AI availability hint
  const noAi = filterSlashCommands("pretty", { aiAvailable: false });
  assert.equal(noAi[0].hint, "Setup");
  assert.equal("aiNeedsSetup" in noAi[0] ? noAi[0].aiNeedsSetup : false, true);
});

test("groupSlashCommands preserves group order and omits empty groups", () => {
  const allGroups = groupSlashCommands(filterSlashCommands(""));
  assert.deepEqual(
    allGroups.map(g => g.id),
    ["structure", "visual", "ai"]
  );

  const tableOnly = groupSlashCommands(filterSlashCommands("tbl"));
  assert.equal(tableOnly.length, 1);
  assert.equal(tableOnly[0].id, "visual");
  assert.equal(tableOnly[0].items[0].id, "table");
});

test("stripSlashQuery removes only the active slash token", () => {
  const text = "First line\n/tab";
  const ctx = getSlashCommandContext(text, text.length);
  assert.equal(stripSlashQuery(text, ctx), "First line\n");

  const listed = "- /mm";
  const listCtx = getSlashCommandContext(listed, listed.length);
  assert.equal(stripSlashQuery(listed, listCtx), "- ");
});

test("formatTodayDate and insertion snippets return usable content", () => {
  const date = new Date(2026, 11, 18);
  const formatted = formatTodayDate(date);
  assert.ok(formatted.includes("2026"));

  const code = getSlashInsertionSnippet("code");
  assert.ok(code);
  assert.equal(code.text, "```\n\n```");
  assert.equal(code.caretOffset, 4);

  const flowchart = getSlashInsertionSnippet("flowchart");
  assert.ok(flowchart);
  assert.ok(flowchart.text.includes("flowchart TD"));
  assert.equal(flowchart.blockKind, "mermaid");

  const todaySnippet = getSlashInsertionSnippet("date", { today: formatted });
  assert.ok(todaySnippet);
  assert.equal(todaySnippet.text, formatted);
});
