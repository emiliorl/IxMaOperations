import { z } from "zod";

/**
 * The team part of the AI-tools form: what a person hopes to achieve, where they see their team's gaps, where they
 * struggle and what they want to learn. Every team member answers it; the owner reads it per team to plan the session.
 * Pure; no I/O.
 */

/** Where a team falls short, as quick ticks. */
export const GAP_OPTIONS = ["start", "which_tool", "prompts", "no_time", "no_access", "privacy", "no_shared_way", "trust"] as const;
export type GapOption = (typeof GAP_OPTIONS)[number];
/** What a person would like the session to cover. */
export const LEARN_OPTIONS = ["start", "prompts", "choose", "connect", "automate", "verify", "privacy", "team"] as const;
export type LearnOption = (typeof LEARN_OPTIONS)[number];

const clip = (max: number) => z.string().trim().max(max);

export const needsInput = z.object({
  comfort: z.union([z.literal(""), z.coerce.number().int().min(1).max(5)]),
  goals: clip(2000),
  gaps: z.array(z.enum(GAP_OPTIONS)).max(GAP_OPTIONS.length),
  gapNote: clip(2000),
  struggles: clip(2000),
  learn: z.array(z.enum(LEARN_OPTIONS)).max(LEARN_OPTIONS.length),
  learnNote: clip(2000),
  departmentId: z.union([z.string().uuid(), z.literal("")]),
});
export type NeedsInput = z.infer<typeof needsInput>;

export interface NeedsDetails {
  goals: string;
  gaps: GapOption[];
  gapNote: string;
  struggles: string;
  learn: LearnOption[];
  learnNote: string;
}

/** Nothing answered at all: the form does not store an empty row. */
export function hasAnyNeeds(n: NeedsInput): boolean {
  return n.comfort !== "" || Boolean(n.goals || n.gapNote || n.struggles || n.learnNote) || n.gaps.length > 0 || n.learn.length > 0;
}

export function storedNeeds(n: NeedsInput): string {
  const details: NeedsDetails = {
    goals: n.goals,
    gaps: Array.from(new Set(n.gaps)),
    gapNote: n.gapNote,
    struggles: n.struggles,
    learn: Array.from(new Set(n.learn)),
    learnNote: n.learnNote,
  };
  return JSON.stringify(details);
}

export function parseNeeds(raw: string | null): NeedsDetails {
  const empty: NeedsDetails = { goals: "", gaps: [], gapNote: "", struggles: "", learn: [], learnNote: "" };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Partial<NeedsDetails>;
    const str = (x: unknown) => (typeof x === "string" ? x : "");
    const pick = <T extends string>(list: unknown, allowed: readonly T[]): T[] =>
      Array.isArray(list) ? list.filter((x): x is T => (allowed as readonly unknown[]).includes(x)) : [];
    return {
      goals: str(v.goals),
      gaps: pick(v.gaps, GAP_OPTIONS),
      gapNote: str(v.gapNote),
      struggles: str(v.struggles),
      learn: pick(v.learn, LEARN_OPTIONS),
      learnNote: str(v.learnNote),
    };
  } catch {
    return empty;
  }
}

/** Reads the team questions from the form (`needs_<field>` names). Returns null when nothing was answered or the answers are invalid. */
export function readNeeds(get: (name: string) => string, all: (name: string) => string[]): NeedsInput | null {
  const parsed = needsInput.safeParse({
    comfort: get("needs_comfort"),
    goals: get("needs_goals"),
    gaps: all("needs_gaps"),
    gapNote: get("needs_gapNote"),
    struggles: get("needs_struggles"),
    learn: all("needs_learn"),
    learnNote: get("needs_learnNote"),
    departmentId: get("needs_department"),
  });
  return parsed.success && hasAnyNeeds(parsed.data) ? parsed.data : null;
}
