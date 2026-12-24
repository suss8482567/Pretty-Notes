import test from "node:test";
import assert from "node:assert/strict";
import {
  computeNoteStats,
  DEFAULT_APPEARANCE,
  DEFAULT_NOTIFICATION_PREFS,
  deriveSnippet,
  formatRelativeTime,
  getMetaColorScheme,
  getNextColorSchemeToggle,
  getThemeBgColor,
  getToastDurationMs,
  normalizeAppearance,
  normalizeNotificationPrefs,
  resolveColorScheme
} from "../js/preferences.js";

test("normalizeAppearance falls back cleanly for invalid values", () => {
  const clean = normalizeAppearance({
    colorScheme: "sepia",
    palette: "contrast",
    editorFont: "serif",
    fontSize: 99,
    measure: "65ch",
    density: "spacious",
    motion: "reduced",
    transparency: "invalid",
    sidebarOpen: false
  });
  assert.deepEqual(clean, {
    colorScheme: "system",
    palette: "contrast",
    editorFont: "serif",
    previewFont: DEFAULT_APPEARANCE.previewFont,
    fontSize: DEFAULT_APPEARANCE.fontSize,
    measure: "65ch",
    density: "spacious",
    motion: "reduced",
    transparency: "system",
    sidebarOpen: false
  });
  assert.equal(normalizeAppearance({ transparency: "solid" }).transparency, "solid");
});

test("normalizeNotificationPrefs validates enums and booleans", () => {
  const clean = normalizeNotificationPrefs({
    toastsEnabled: false,
    position: "top-right",
    duration: "invalid",
    suppressInWriteMode: true,
    soundEnabled: "yes"
  });
  assert.deepEqual(clean, {
    toastsEnabled: false,
    position: "top-right",
    duration: DEFAULT_NOTIFICATION_PREFS.duration,
    suppressInWriteMode: true,
    soundEnabled: false
  });
});

test("color scheme resolution and quick toggle follow system-first logic", () => {
  assert.equal(resolveColorScheme("system", true), "dark");
  assert.equal(resolveColorScheme("system", false), "light");
  assert.equal(resolveColorScheme("light", true), "light");
  assert.equal(getMetaColorScheme("system"), "light dark");
  assert.equal(getMetaColorScheme("dark"), "dark");

  // Starting from system (light), toggling switches to explicit dark
  assert.equal(getNextColorSchemeToggle("system", false), "dark");
  // Even if OS later flips to dark, toggling from explicit dark reverts to system when OS is light, or switches to light when OS is dark
  assert.equal(getNextColorSchemeToggle("dark", false), "system");
  assert.equal(getNextColorSchemeToggle("dark", true), "light");
  assert.equal(getThemeBgColor("paper", "light"), "#f6f4ef");
  assert.equal(getThemeBgColor("contrast", "dark"), "#090b0f");
});

test("computeNoteStats and deriveSnippet measure prose accurately", () => {
  assert.deepEqual(computeNoteStats("   \n "), {
    words: 0,
    chars: 0,
    lines: 0,
    readingMinutes: 0,
    label: "0 words"
  });
  const stats = computeNoteStats("# Heading\nFirst sentence with six words here.");
  assert.equal(stats.words, 7);
  assert.equal(stats.lines, 2);
  assert.equal(stats.readingMinutes, 1);
  assert.equal(stats.label, "7 words · 1 min read");

  // Task checkbox toggle must never change word count
  const unchecked = computeNoteStats("- [ ] Finish study notes\n- [ ] Review table");
  const checked = computeNoteStats("- [x] Finish study notes\n- [ ] Review table");
  assert.equal(unchecked.words, checked.words);
  assert.equal(unchecked.words, 5);

  // Empty table dividers and pipes do not inflate word count
  const emptyTable = computeNoteStats("| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |");
  assert.equal(emptyTable.words, 4);

  // Standalone slash trigger does not count as a word
  assert.equal(computeNoteStats("/").words, 0);
  assert.equal(computeNoteStats("/tab").words, 0);

  // Mermaid fenced blocks do not inflate prose word counts
  assert.equal(computeNoteStats("```mermaid\npie showData\n  title Breakdown\n  \"A\" : 50\n```").words, 0);

  assert.equal(deriveSnippet("# Title\n- Second line item"), "Second line item");
  assert.equal(deriveSnippet("# Only Title"), "Empty body");
  assert.equal(deriveSnippet("# Table\n| A | B |\n| --- | --- |\n| 1 | 2 |"), "A · B");
  assert.equal(deriveSnippet("| Col 1 | Col 2 |\n| --- | --- |\n|  |  |"), "Empty body");
  assert.equal(deriveSnippet("/"), "Empty body");
});

test("formatRelativeTime and getToastDurationMs return predictable values", () => {
  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 10_000, now), "Just now");
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), "5m ago");
  assert.equal(formatRelativeTime(now - 3 * 3600_000, now), "3h ago");
  assert.equal(formatRelativeTime(now - 2 * 86400_000, now), "2d ago");

  assert.equal(getToastDurationMs("error", "short"), 0);
  assert.equal(getToastDurationMs("info", "persistent"), 0);
  assert.equal(getToastDurationMs("success", "short"), 2800);
  assert.equal(getToastDurationMs("warning", "standard"), 6500);
});
