import { z } from "zod";
import type { MilestoneStatus } from "./constants";

/**
 * The post-implementation check-in (template 03). The form changes with where the person is,
 * so nobody is asked to score a tool they have barely opened, or to explain why they have not
 * started: see `fieldsFor`. Pure; no I/O.
 */

export const FOLLOWUP_STAGES = ["using", "testing", "not_started"] as const;
export type FollowupStage = (typeof FOLLOWUP_STAGES)[number];

export const USAGE_LEVELS = ["daily", "several_week", "weekly", "rarely", "not_used"] as const;
export const ERROR_LEVELS = ["none", "slight", "moderate", "significant"] as const;
export const EXPECTATIONS = ["met", "partly", "not_yet"] as const;
/** Reasons for not having started. Shown as plain options, never as blame. */
export const BLOCKERS = ["no_time", "need_training", "no_access", "not_clear", "waiting_us", "not_for_me"] as const;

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
}

const NONE: StageFields = {
  usage: false, ease: false, hoursSaved: false, errors: false, satisfaction: false,
  expectation: false, working: false, friction: false, help: false, blockers: false, note: false, measures: false,
};

/** Problems the follow-up asks about: not ones nobody has started on our side (pending) or that are stuck (blocked). */
export const FOLLOWUP_HIDDEN_STATUSES: readonly MilestoneStatus[] = ["pending", "blocked"];
export const askAboutProblem = (status: MilestoneStatus): boolean => !FOLLOWUP_HIDDEN_STATUSES.includes(status);

/** Which questions each stage sees. "testing" leaves out the numbers that only mean something after some weeks. */
export function fieldsFor(stage: FollowupStage): StageFields {
  switch (stage) {
    case "using":
      return { ...NONE, usage: true, ease: true, hoursSaved: true, errors: true, satisfaction: true, expectation: true, working: true, friction: true, help: true, note: true, measures: true };
    case "testing":
      return { ...NONE, usage: true, ease: true, expectation: true, working: true, friction: true, help: true, note: true, measures: true };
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
const longText = z.string().trim().max(3000);
const reportedValues = z.record(z.string().max(40), z.number().finite().min(0).max(1_000_000));

export const followupInput = z.object({
  projectSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/),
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
  /** measure key -> the value the person reports today (only keys of this problem's measures are kept by the server). */
  measures: reportedValues,
});
export type FollowupInput = z.infer<typeof followupInput>;

/** One row of the quick check-in: a stage, an optional ease score and an optional comment. */
export const quickRowInput = z.object({
  milestoneId: z.string().uuid(),
  stage: z.enum(FOLLOWUP_STAGES),
  ease: optionalScale,
  comment: longText,
  measures: reportedValues,
});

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
}

/** Keeps only the answers the person's stage asks for (a stale value from a hidden field never gets stored). */
export function cleanAnswers(input: FollowupInput): FollowupAnswers {
  const f = fieldsFor(input.stage);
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
  };
}

/** A check-in with nothing in it says nothing; "not started" counts as an answer by itself. */
export function hasAnyAnswer(a: FollowupAnswers): boolean {
  if (a.stage === "not_started") return true;
  if (Object.keys(a.measures).length > 0) return true;
  const t = a.texts;
  return [a.usage, a.ease, a.hoursSaved, a.errorsLevel, a.errorsCount, a.satisfaction, a.expectation].some((v) => v !== null) ||
    [t.working, t.friction, t.help].some((v) => v.length > 0);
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

/**
 * "What you told us at the start": the section a problem's plan opens with when it quotes the team
 * ("### What the team said"), up to the next heading. Null when the plan has no such section.
 */
export function teamSaidSection(solution: string | null | undefined): string | null {
  if (!solution) return null;
  const match = /^#{2,4}\s*What the team said\s*$/im.exec(solution);
  if (!match) return null;
  const rest = solution.slice(match.index + match[0].length);
  const next = /^#{1,4}\s/m.exec(rest);
  const body = (next ? rest.slice(0, next.index) : rest).trim();
  return body ? body.slice(0, 1500) : null;
}

/** The next round number for a person's check-ins on one problem. */
export const nextRound = (previousRounds: number[]): number => (previousRounds.length ? Math.max(...previousRounds) + 1 : 1);

/** The stored JSON: the texts and the reported measures together (all of it is encrypted before it is saved). */
export const storedFeedback = (a: FollowupAnswers): string => JSON.stringify({ ...a.texts, measures: a.measures });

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
