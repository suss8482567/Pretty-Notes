import type { LayaClassifier } from "../ai/laya-router.ts";
import { LAYOUTS } from "./config.ts";
import type { LayoutConfig } from "./config.ts";
import { mapSectionsToBoxes, parseLayoutDocument } from "./model.ts";

export interface LayoutSuggestion {
  layoutId: string;
  name: string;
  score: number;
  ruleScore: number;
  layaScore: number | null;
  matchedBoxes: string[];
  reason: string;
}

export interface SuggestLayoutResult {
  best: LayoutSuggestion | null;
  candidates: LayoutSuggestion[];
  usedLaya: boolean;
}

const GENERIC_BOX_IDS = new Set(["header", "title", "date", "notes", "other"]);

const LAYOUT_KEYWORD_SIGNALS: Record<string, readonly string[]> = {
  science: [
    "experiment",
    "hypothesis",
    "equation",
    "formula",
    "methods",
    "procedure",
    "biology",
    "chemistry",
    "physics",
    "observation",
    "observations",
    "photosynthesis",
    "molecule"
  ],
  "math-lecture": [
    "theorem",
    "lemma",
    "corollary",
    "proof",
    "definition",
    "definitions",
    "homework",
    "derivative",
    "integral",
    "worked example",
    "algebra",
    "calculus"
  ],
  language: [
    "vocabulary",
    "vocab",
    "grammar",
    "conjugation",
    "pronunciation",
    "translation",
    "glossary",
    "idiom",
    "verb",
    "noun",
    "sentences"
  ],
  history: [
    "timeline",
    "chronology",
    "century",
    "treaty",
    "empire",
    "revolution",
    "causes",
    "effects",
    "legacy",
    "historical",
    "key figures"
  ],
  "project-brief": [
    "milestone",
    "milestones",
    "roadmap",
    "deliverable",
    "scope",
    "stakeholder",
    "objective",
    "decisions",
    "project brief",
    "sprint"
  ],
  "daily-log": [
    "attendees",
    "participants",
    "agenda",
    "standup",
    "meeting",
    "action items",
    "follow-ups",
    "highlights",
    "daily log"
  ]
};

function countKeywordHits(lowerText: string, keywords: readonly string[]): string[] {
  const hits: string[] = [];
  for (const kw of keywords) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "i");
    if (re.test(lowerText)) hits.push(kw);
    if (hits.length >= 4) break;
  }
  return hits;
}

function formatSuggestionReason(
  matchedBoxes: readonly string[],
  keywordHits: readonly string[],
  usedLaya: boolean
): string {
  const specific = matchedBoxes.filter(name => !["Header", "Title", "Date", "Notes"].includes(name));
  const boxList = specific.length ? specific : matchedBoxes;
  if (boxList.length) {
    return `Matched ${boxList.slice(0, 3).join(", ")}`;
  }
  if (keywordHits.length) {
    return `Matches ${keywordHits.slice(0, 2).join(", ")}`;
  }
  return usedLaya ? "Best match by note topic" : "Closest layout structure";
}

export function scoreLayoutsByRules(
  markdown: string,
  layouts: readonly LayoutConfig[] = LAYOUTS
): LayoutSuggestion[] {
  const text = String(markdown || "");
  const trimmed = text.trim();
  if (!trimmed) {
    return layouts.map(layout => ({
      layoutId: layout.id,
      name: layout.name,
      score: 0,
      ruleScore: 0,
      layaScore: null,
      matchedBoxes: [],
      reason: ""
    }));
  }

  const doc = parseLayoutDocument(text);
  const lower = trimmed.toLowerCase();
  const hasCourse = doc.sections.some(s => s.kind === "topline" && s.ruleLabel === "course");

  const rawResults = layouts.map(layout => {
    const mapping = mapSectionsToBoxes(doc, layout);
    const matchedBoxes: string[] = [];
    let ruleScore = 0;

    for (const box of mapping.boxes) {
      if (box.id === mapping.fallbackId || box.match?.fallback || !box.sections.length) continue;
      matchedBoxes.push(box.name);
      const isGeneric = GENERIC_BOX_IDS.has(box.id);
      const perSection = isGeneric ? 0.65 : 2.8;
      ruleScore += box.sections.length * perSection;
    }

    if (hasCourse && ["science", "math-lecture", "language", "history"].includes(layout.id)) {
      ruleScore += 0.8;
    }

    const kwHits = countKeywordHits(lower, LAYOUT_KEYWORD_SIGNALS[layout.id] ?? []);
    ruleScore += Math.min(2.1, kwHits.length * 0.7);

    const normalized = Math.min(1, ruleScore / 7.5);
    return {
      layoutId: layout.id,
      name: layout.name,
      score: Number(normalized.toFixed(4)),
      ruleScore: Number(ruleScore.toFixed(4)),
      layaScore: null,
      matchedBoxes,
      reason: formatSuggestionReason(matchedBoxes, kwHits, false)
    };
  });

  rawResults.sort((a, b) => b.ruleScore - a.ruleScore || b.matchedBoxes.length - a.matchedBoxes.length);
  return rawResults;
}

export async function suggestLayoutForNote(
  markdown: string,
  classifier: Pick<LayaClassifier, never> | ((text: string, labels: readonly string[], opts?: { question?: string; hypothesis_template?: string; descriptions?: Record<string, string> }) => Promise<{ labels: string[]; scores: number[] }>) | null,
  layouts: readonly LayoutConfig[] = LAYOUTS
): Promise<SuggestLayoutResult> {
  const ruleCandidates = scoreLayoutsByRules(markdown, layouts);
  if (!String(markdown || "").trim()) {
    return { best: null, candidates: ruleCandidates, usedLaya: false };
  }

  let layaScores: Map<string, number> | null = null;
  if (classifier && typeof classifier === "function") {
    try {
      const names = layouts.map(l => l.name);
      const descriptions = Object.fromEntries(layouts.map(l => [l.name, l.description]));
      const out = await classifier(String(markdown).slice(0, 1800), names, {
        question: "Which subject layout best fits this note?",
        hypothesis_template: "This note belongs in the {} layout.",
        descriptions
      });
      if (Array.isArray(out?.labels) && Array.isArray(out?.scores)) {
        layaScores = new Map<string, number>();
        out.labels.forEach((lbl: string, idx: number) => {
          const hit = layouts.find(l => l.name.toLowerCase() === String(lbl || "").trim().toLowerCase());
          if (hit) layaScores!.set(hit.id, Number(out.scores[idx]) || 0);
        });
      }
    } catch {
      layaScores = null;
    }
  }

  if (!layaScores || !layaScores.size) {
    const top = ruleCandidates[0];
    const best = top && top.ruleScore >= 1.2 ? top : null;
    return { best, candidates: ruleCandidates, usedLaya: false };
  }

  const blended = ruleCandidates
    .map(cand => {
      const laya = layaScores!.get(cand.layoutId) ?? 0;
      const ruleBoost = Math.min(0.45, cand.ruleScore * 0.07);
      const combined = Math.min(1, laya * 0.72 + ruleBoost);
      return {
        ...cand,
        layaScore: Number(laya.toFixed(4)),
        score: Number(combined.toFixed(4)),
        reason: cand.matchedBoxes.length
          ? cand.reason
          : laya >= 0.25
            ? "Best match by note topic"
            : cand.reason
      };
    })
    .sort((a, b) => b.score - a.score || b.ruleScore - a.ruleScore);

  const top = blended[0] ?? null;
  return {
    best: top && (top.score >= 0.2 || top.ruleScore >= 1.2) ? top : null,
    candidates: blended,
    usedLaya: true
  };
}
