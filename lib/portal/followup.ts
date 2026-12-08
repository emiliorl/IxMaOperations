import { z } from "zod";
import type { MilestoneStatus } from "./constants";
import { toolKind, type ToolKind } from "./tools";

/**
 * The post-implementation check-in (template 03). Each problem's questions depend on two things:
 * where the person is (using it, still testing, not started: see `fieldsFor`) and how the solution
 * was delivered (prompts, recommended tools, or something custom: see tools.ts). Nobody is asked to
 * score a tool they have barely opened, or to explain why they have not started. Pure; no I/O.
 */

export const FOLLOWUP_STAGES = ["using", "testing", "not_started"] as const;
export type FollowupStage = (typeof FOLLOWUP_STAGES)[number];

export const USAGE_LEVELS = ["daily", "several_week", "weekly", "rarely", "not_used"] as const;
export const ERROR_LEVELS = ["none", "slight", "moderate", "significant"] as const;
export const EXPECTATIONS = ["met", "partly", "not_yet"] as const;
/** Reasons for not having started. Shown as plain options, never as blame. */
export const BLOCKERS = ["no_time", "need_training", "no_access", "not_clear", "waiting_us", "not_for_me"] as const;
/** What made a tool, prompt or build work for someone, and what got in the way. */
export const WHY_GOOD = ["faster", "more_accurate", "easier", "fits_workflow", "better_quality", "reliable", "saves_cost"] as const;
export const WHY_BAD = ["slow", "inaccurate", "hard", "no_fit", "poor_quality", "unreliable", "costly", "no_access"] as const;
/** For something custom that is still being tested: would they rely on it for real work? */
export const TRUST_LEVELS = ["yes", "with_review", "no"] as const;

/** Problems the follow-up asks about: not ones nobody has started on our side (pending) or that are stuck (blocked). */
export const FOLLOWUP_HIDDEN_STATUSES: readonly MilestoneStatus[] = ["pending", "blocked"];
export const askAboutProblem = (status: MilestoneStatus): boolean => !FOLLOWUP_HIDDEN_STATUSES.includes(status);

/**
 * Where the form starts, from the state of the problem. The person can always change it: a
 * problem marked "in progress" may be one they have used daily for a month.
 */
export function defaultStage(status: MilestoneStatus): FollowupStage {
  if (status === "completed") return "using";
  if (status === "in_progress") return "testing";
  return "not_started";
}

export interface StageFields {
  usage: boolean;
  ease: boolean;
  hoursSaved: boolean;
  errors: boolean;
  satisfaction: boolean;
  expectation: boolean;
  working: boolean;
  friction: boolean;
  help: boolean;
  blockers: boolean;
  note: boolean;
  /** The numbers the diagnosis recorded (see measures.ts): what is it today? */
  measures: boolean;
  /** Which tools worked or didn't, and why. */
  tools: boolean;
  /** "Out of 10 results, how many were right / usable?" (prompts and custom builds). */
  score10: boolean;
  /** "Would you rely on it for real work?" (custom builds). */
  trust: boolean;
}

const NONE: StageFields = {
  usage: false, ease: false, hoursSaved: false, errors: false, satisfaction: false,
  expectation: false, working: false, friction: false, help: false, blockers: false, note: false,
  measures: false, tools: false, score10: false, trust: false,
};

/** Which questions each stage and kind of solution sees. "testing" leaves out the numbers that only mean something after some weeks. */
export function fieldsFor(stage: FollowupStage, kind: ToolKind = "tools"): StageFields {
  const experience = { tools: true, score10: kind !== "tools", trust: kind === "custom" };
  switch (stage) {
    case "using":
      return { ...NONE, ...experience, usage: true, ease: true, hoursSaved: true, errors: true, satisfaction: true, expectation: true, working: true, friction: true, help: true, note: true, measures: true };
    case "testing":
      return { ...NONE, ...experience, usage: true, ease: true, expectation: true, working: true, friction: true, help: true, note: true, measures: true };
    case "not_started":
      return { ...NONE, blockers: true, note: true };
  }
}

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.union([z.enum(values), z.literal("")]).transform((v) => (v === "" ? null : v));
const optionalScale = z
  .union([z.coerce.number().int().min(1).max(5), z.literal("")])
  .transform((v) => (v === "" ? null : v));
const optionalCount = (max: number, decimals: boolean) =>
  z
    .union([z.string().trim().regex(decimals ? /^\d{1,3}([.,]\d)?$/ : /^\d{1,6}$/), z.literal("")])
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .refine((v) => v === null || v <= max);
const optionalScore10 = z
  .union([z.coerce.number().int().min(0).max(10), z.literal("")])
  .transform((v) => (v === "" ? null : v));
const longText = z.string().trim().max(3000);
const reportedValues = z.record(z.string().max(40), z.number().finite().min(0).max(1_000_000));
const toolNames = z.array(z.string().trim().min(1).max(80)).max(20);

/** One problem's check-in as submitted (the problem itself is identified by `milestoneId`). */
export const followupRowInput = z.object({
  milestoneId: z.string().uuid(),
  stage: z.enum(FOLLOWUP_STAGES),
  usage: optionalEnum(USAGE_LEVELS),
  ease: optionalScale,
  hoursSaved: optionalCount(100, true),
  errorsLevel: optionalEnum(ERROR_LEVELS),
  errorsCount: optionalCount(100000, false),
  satisfaction: optionalScale,
  expectation: optionalEnum(EXPECTATIONS),
  working: longText,
  friction: longText,
  help: longText,
  blockers: z.array(z.enum(BLOCKERS)).max(BLOCKERS.length),
  note: longText,
  /** measure key -> the value the person reports today (the server keeps only this problem's measures). */
  measures: reportedValues,
  /** Tools (from this problem's list) that worked / did not work. The server keeps only names on that list. */
  toolsWorked: toolNames,
  toolsNotWorked: toolNames,
  toolOther: z.string().trim().max(200),
  whyGood: z.array(z.enum(WHY_GOOD)).max(WHY_GOOD.length),
  whyBad: z.array(z.enum(WHY_BAD)).max(WHY_BAD.length),
  score10: optionalScore10,
  trust: optionalEnum(TRUST_LEVELS),
});
export type FollowupInput = z.infer<typeof followupRowInput>;

export interface ToolsAnswers {
  worked: string[];
  notWorked: string[];
  other: string;
  whyGood: string[];
  whyBad: string[];
  score10: number | null;
  trust: (typeof TRUST_LEVELS)[number] | null;
}

/** What is stored for one check-in once the answers that do not belong to its stage are dropped. */
export interface FollowupAnswers {
  stage: FollowupStage;
  usage: (typeof USAGE_LEVELS)[number] | null;
  ease: number | null;
  hoursSaved: number | null;
  errorsLevel: (typeof ERROR_LEVELS)[number] | null;
  errorsCount: number | null;
  satisfaction: number | null;
  expectation: (typeof EXPECTATIONS)[number] | null;
  texts: { working: string; friction: string; help: string; note: string; blockers: string[] };
  /** What the person reports for each measure of the problem. */
  measures: Record<string, number>;
  tools: ToolsAnswers;
}

/**
 * Keeps only the answers the person's stage and the problem's kind ask for (a stale value from a hidden field
 * never gets stored), and only tool names that are on the problem's list.
 */
export function cleanAnswers(input: FollowupInput, kind: ToolKind = "tools", allowedTools: string[] = []): FollowupAnswers {
  const f = fieldsFor(input.stage, kind);
  const allowed = new Set(allowedTools);
  const pick = (names: string[]) => (f.tools ? Array.from(new Set(names.filter((n) => allowed.has(n)))) : []);
  return {
    stage: input.stage,
    usage: f.usage ? input.usage : null,
    ease: f.ease ? input.ease : null,
    hoursSaved: f.hoursSaved ? input.hoursSaved : null,
    errorsLevel: f.errors ? input.errorsLevel : null,
    errorsCount: f.errors ? input.errorsCount : null,
    satisfaction: f.satisfaction ? input.satisfaction : null,
    expectation: f.expectation ? input.expectation : null,
    texts: {
      working: f.working ? input.working : "",
      friction: f.friction ? input.friction : "",
      help: f.help ? input.help : "",
      note: f.note ? input.note : "",
      blockers: f.blockers ? input.blockers : [],
    },
    measures: f.measures ? input.measures : {},
    tools: {
      worked: pick(input.toolsWorked),
      notWorked: pick(input.toolsNotWorked),
      other: f.tools ? input.toolOther : "",
      whyGood: f.tools ? input.whyGood : [],
      whyBad: f.tools ? input.whyBad : [],
      score10: f.score10 ? input.score10 : null,
      trust: f.trust ? input.trust : null,
    },
  };
}

/** A check-in with nothing in it says nothing; "not started" counts as an answer by itself. */
export function hasAnyAnswer(a: FollowupAnswers): boolean {
  if (a.stage === "not_started") return true;
  if (Object.keys(a.measures).length > 0) return true;
  const t = a.texts;
  const x = a.tools;
  return (
    [a.usage, a.ease, a.hoursSaved, a.errorsLevel, a.errorsCount, a.satisfaction, a.expectation, x.score10, x.trust].some((v) => v !== null) ||
    [t.working, t.friction, t.help, x.other].some((v) => v.length > 0) ||
    [x.worked, x.notWorked, x.whyGood, x.whyBad].some((l) => l.length > 0)
  );
}

/** Reads the encrypted JSON back; anything malformed becomes empty texts. */
export function parseTexts(raw: string | null | undefined): FollowupAnswers["texts"] {
  const empty = { working: "", friction: "", help: "", note: "", blockers: [] as string[] };
  if (!raw) return empty;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 3000) : "");
    return {
      working: s(data.working),
      friction: s(data.friction),
      help: s(data.help),
      note: s(data.note),
      blockers: Array.isArray(data.blockers) ? data.blockers.filter((b): b is string => (BLOCKERS as readonly string[]).includes(b as string)) : [],
    };
  } catch {
    return empty;
  }
}

/** The tools part of a stored JSON value; anything malformed becomes empty. */
export function parseTools(raw: string | null | undefined): ToolsAnswers {
  const empty: ToolsAnswers = { worked: [], notWorked: [], other: "", whyGood: [], whyBad: [], score10: null, trust: null };
  if (!raw) return empty;
  try {
    const t = (JSON.parse(raw) as { tools?: Record<string, unknown> }).tools;
    if (!t || typeof t !== "object") return empty;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : []);
    const inList = <T extends readonly string[]>(v: unknown, list: T) => strings(v).filter((x) => (list as readonly string[]).includes(x));
    return {
      worked: strings(t.worked),
      notWorked: strings(t.notWorked),
      other: typeof t.other === "string" ? t.other.slice(0, 200) : "",
      whyGood: inList(t.whyGood, WHY_GOOD),
      whyBad: inList(t.whyBad, WHY_BAD),
      score10: typeof t.score10 === "number" && t.score10 >= 0 && t.score10 <= 10 ? t.score10 : null,
      trust: (TRUST_LEVELS as readonly unknown[]).includes(t.trust) ? (t.trust as ToolsAnswers["trust"]) : null,
    };
  } catch {
    return empty;
  }
}

/**
 * "What you told us at the start": the section a problem's plan opens with when it quotes the team
 * ("### What the team said"), up to the next heading. Null when the plan has no such section.
 */
export function teamSaidSection(solution: string | null | undefined): string | null {
  if (!solution) return null;
  const match = /^#{2,4}\s*(What the team said|Lo que (dijo|nos contó|contó) el equipo)\s*$/im.exec(solution);
  if (!match) return null;
  const rest = solution.slice(match.index + match[0].length);
  const next = /^#{1,4}\s/m.exec(rest);
  const body = (next ? rest.slice(0, next.index) : rest).trim();
  return body ? body.slice(0, 1500) : null;
}

/** The next round number for a person's check-ins on one problem. */
export const nextRound = (previousRounds: number[]): number => (previousRounds.length ? Math.max(...previousRounds) + 1 : 1);

/** The stored JSON: texts, reported measures and the tools answers together (all of it is encrypted before it is saved). */
export const storedFeedback = (a: FollowupAnswers, group: string | null = null): string =>
  JSON.stringify({ ...a.texts, measures: a.measures, tools: a.tools, group });

/** The reported measures inside a stored JSON value (the caller filters them against the problem's measures). */
export function storedMeasures(raw: string | null | undefined): unknown {
  if (!raw) return {};
  try {
    return (JSON.parse(raw) as { measures?: unknown }).measures ?? {};
  } catch {
    return {};
  }
}

/** Reads the `m_<key>` fields of a form into reported values, for the measures this problem has. Empty or non-numeric answers are left out. */
export function readMeasureFields(get: (name: string) => string, keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of keys) {
    const raw = get(`m_${key}`).trim().replace(",", ".");
    if (/^\d{1,6}(\.\d{1,2})?$/.test(raw)) out[key] = Number(raw);
  }
  return out;
}

export { toolKind };
