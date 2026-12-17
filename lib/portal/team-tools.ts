import { z } from "zod";

/**
 * The "AI tools" form: which tools a team uses, which are already connected to something, and which they would
 * like to connect. Each entry is one tool, optionally tied to the problems it helps with. Pure; no I/O.
 */

/** Uses it today / already connected to something / would like to connect or try it / used to use it and stopped. */
export const TOOL_STATES = ["using", "connected", "wish", "former"] as const;
export type ToolState = (typeof TOOL_STATES)[number];
/** An app on its own, a plugin or connector for another app, or anything else. */
export const TOOL_KINDS = ["app", "plugin", "other"] as const;
export type ToolKindChoice = (typeof TOOL_KINDS)[number];
/** Why a team stopped using a tool: a few quick reasons, plus a free note. */
export const STOP_REASONS = ["cost", "not_working", "found_better", "quality", "no_time", "team_change"] as const;
export type StopReason = (typeof STOP_REASONS)[number];
/** How often someone uses a tool they use. */
export const FREQUENCIES = ["daily", "weekly", "rarely"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const TOOL_PLANS = ["free", "paid", "unknown"] as const;
export type ToolPlan = (typeof TOOL_PLANS)[number];

/** Suggestions for the name field; anyone can type something else. */
export const TOOL_SUGGESTIONS = ["Claude", "ChatGPT", "Gemini", "Copilot", "Midjourney", "Firefly", "Canva", "Notion AI", "Monday AI", "NotebookLM", "Perplexity"] as const;

export const MAX_TOOLS_PER_SEND = 20;
export const MAX_PROBLEMS_PER_TOOL = 40;

const clip = (max: number) => z.string().trim().max(max);

/** A link is optional; when given it must be a web address (https:// is added when someone types just "claude.ai"). */
export function cleanLink(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString().slice(0, 500) : null;
  } catch {
    return null;
  }
}

export const toolEntryInput = z.object({
  name: clip(120).min(1),
  state: z.enum(TOOL_STATES),
  kind: z.enum(TOOL_KINDS).catch("app"),
  plan: z.enum(TOOL_PLANS).catch("unknown"),
  link: clip(500),
  use: clip(1500),
  connectsTo: clip(300),
  expectation: clip(1500),
  stopReasons: z.array(z.enum(STOP_REASONS)).max(STOP_REASONS.length),
  stopNote: clip(1500),
  untapped: clip(1500),
  frequency: z.union([z.enum(FREQUENCIES), z.literal("")]).catch(""),
  departmentId: z.union([z.string().uuid(), z.literal("")]),
  problemIds: z.array(z.string().uuid()).max(MAX_PROBLEMS_PER_TOOL),
});
export type ToolEntryInput = z.infer<typeof toolEntryInput>;

export interface ToolDetails {
  name: string;
  link: string | null;
  use: string;
  connectsTo: string;
  expectation: string;
  stopReasons: StopReason[];
  stopNote: string;
  /** What they feel they do not get the most out of (only asked of tools they use). */
  untapped: string;
  /** How often they use it (only asked of tools they use); empty = not said. */
  frequency: Frequency | "";
  problemIds: string[];
}

/** What is stored (encrypted) for one entry. `problemIds` only keeps ids the caller already checked. */
export function storedDetails(entry: ToolEntryInput, problemIds: string[]): string {
  const details: ToolDetails = {
    name: entry.name,
    link: cleanLink(entry.link),
    use: entry.use,
    connectsTo: entry.connectsTo,
    expectation: entry.expectation,
    // Only a tool that was dropped carries a reason.
    stopReasons: entry.state === "former" ? Array.from(new Set(entry.stopReasons)) : [],
    stopNote: entry.state === "former" ? entry.stopNote : "",
    untapped: entry.state === "using" || entry.state === "connected" ? entry.untapped : "",
    frequency: entry.state === "using" || entry.state === "connected" ? entry.frequency : "",
    problemIds,
  };
  return JSON.stringify(details);
}

/** Reads stored details back; anything unreadable gives an empty entry rather than an error. */
export function parseDetails(raw: string | null): ToolDetails {
  const empty: ToolDetails = { name: "", link: null, use: "", connectsTo: "", expectation: "", stopReasons: [], stopNote: "", untapped: "", frequency: "", problemIds: [] };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Partial<ToolDetails>;
    const str = (x: unknown) => (typeof x === "string" ? x : "");
    return {
      name: str(v.name),
      link: typeof v.link === "string" && v.link ? v.link : null,
      use: str(v.use),
      connectsTo: str(v.connectsTo),
      expectation: str(v.expectation),
      stopReasons: Array.isArray(v.stopReasons) ? v.stopReasons.filter((x): x is StopReason => (STOP_REASONS as readonly unknown[]).includes(x)) : [],
      stopNote: str(v.stopNote),
      untapped: str(v.untapped),
      frequency: (FREQUENCIES as readonly unknown[]).includes(v.frequency) ? (v.frequency as Frequency) : "",
      problemIds: Array.isArray(v.problemIds) ? v.problemIds.filter((x): x is string => typeof x === "string") : [],
    };
  } catch {
    return empty;
  }
}

/** Fields are named `<field>_<n>`; `rows` lists the n of every card on the form. */
export function readToolRows(rows: string[], get: (name: string) => string, all: (name: string) => string[]): ToolEntryInput[] {
  const seen = new Set<string>();
  const out: ToolEntryInput[] = [];
  for (const n of rows.slice(0, MAX_TOOLS_PER_SEND)) {
    if (!/^\d{1,3}$/.test(n) || seen.has(n)) continue;
    seen.add(n);
    // A card with no tool name is an empty card, not an error.
    if (!get(`name_${n}`).trim()) continue;
    const parsed = toolEntryInput.safeParse({
      name: get(`name_${n}`),
      state: get(`state_${n}`) || "using",
      kind: get(`kind_${n}`),
      plan: get(`plan_${n}`),
      link: get(`link_${n}`),
      use: get(`use_${n}`),
      connectsTo: get(`connectsTo_${n}`),
      expectation: get(`expectation_${n}`),
      stopReasons: all(`stopReasons_${n}`),
      stopNote: get(`stopNote_${n}`),
      untapped: get(`untapped_${n}`),
      frequency: get(`frequency_${n}`),
      departmentId: get(`department_${n}`),
      problemIds: all(`problems_${n}`),
    });
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Same tool written differently ("claude", "Claude ") counts once in the owner's summary. */
export const toolKey = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, " ");
