import { RECOMMENDED_TOOLS } from "./tools";
import { toolKey } from "./team-tools";

/**
 * The tools offered as one-tap tiles on the AI-tools form: a short list of common ones, plus every tool the plan
 * already recommends for the problems the person can see. Pure; no I/O.
 */

export type ToolCategory = "assistant" | "image" | "video" | "meetings" | "automation" | "workspace" | "bim" | "other";

export interface CatalogTool {
  name: string;
  category: ToolCategory;
}

const COMMON: CatalogTool[] = [
  { name: "Claude", category: "assistant" },
  { name: "ChatGPT", category: "assistant" },
  { name: "Gemini", category: "assistant" },
  { name: "Copilot", category: "assistant" },
  { name: "Perplexity", category: "assistant" },
  { name: "NotebookLM", category: "assistant" },
  { name: "Midjourney", category: "image" },
  { name: "Firefly", category: "image" },
  { name: "Canva", category: "image" },
  { name: "Read AI", category: "meetings" },
  { name: "Monday", category: "workspace" },
  { name: "Google Drive", category: "workspace" },
  { name: "Google Docs", category: "workspace" },
  { name: "Google Sheets", category: "workspace" },
  { name: "Google Slides", category: "workspace" },
  { name: "Notion AI", category: "workspace" },
];

/** Category of tools the plan names, so each gets a fitting icon. Anything unlisted is "other". */
const KNOWN: Record<string, ToolCategory> = {
  veras: "image", "lookx ai": "image", "krea ai": "image", "magnific ai": "image", comfyui: "image", firefly: "image", midjourney: "image",
  kling: "video", runway: "video",
  "read ai": "meetings", "otter.ai": "meetings", "google meet": "meetings",
  revit: "bim", "google calendar": "workspace", gmail: "workspace",
};

/**
 * What the plan's recommendations mean as tools people can actually tick. Internal tools (BlueprintQA, the shared master sheet,
 * the client's WBS template) are not tools a team uses on its own: where they live in Google Sheets they count as Google Sheets,
 * and the rest is left out. A variant of a tool ("Midjourney optimizado") is that tool. Anything the table doesn't know and that
 * has no icon is a description ("Regla centinela en Meta Ads"), not a tool, and gets no tile.
 */
const ALIASES: Record<string, string[]> = {
  "midjourney optimizado": ["Midjourney"],
  "photoshop / firefly": ["Firefly"],
  "hoja maestra compartida": ["Google Sheets"],
  "hoja maestra sincronizada con revit": ["Google Sheets", "Revit"],
  "plantilla wbs del cliente": ["Google Sheets"],
  "canva vinculado a la hoja": ["Canva"],
  "blueprintqa mcp": [],
  "prompt con chatgpt, claude o gemini": ["ChatGPT", "Claude", "Gemini"],
  "google workspace (meet / gemini)": ["Google Meet", "Gemini"],
  "agenda de citas de google calendar": ["Google Calendar"],
};

export const categoryOf = (name: string): ToolCategory => KNOWN[toolKey(name)] ?? COMMON.find((c) => toolKey(c.name) === toolKey(name))?.category ?? "other";

/** App icons shipped in /public/tool-icons (no outside requests). The first name that matches a tool's words wins. */
const ICONS: [string, string][] = [
  ["claude", "claude"], ["chatgpt", "chatgpt"], ["gemini", "gemini"], ["copilot", "copilot"], ["perplexity", "perplexity"], ["notebooklm", "notebooklm"],
  ["midjourney", "midjourney"], ["firefly", "firefly"], ["canva", "canva"], ["read ai", "read-ai"],
  ["monday", "monday"], ["notion", "notion"], ["veras", "veras"], ["lookx", "lookx"], ["krea", "krea"], ["magnific", "magnific"], ["comfyui", "comfyui"],
  ["kling", "kling"], ["runway", "runway"], ["otter.ai", "otter"], ["google drive", "google-drive"], ["google docs", "google-docs"], ["google slides", "google-slides"], ["google meet", "google-meet"], ["gmail", "gmail"], ["google calendar", "google-calendar"],
  ["google sheets", "google-sheets"], ["slack", "slack"], ["revit", "revit"], ["whatsapp", "whatsapp"],
];

/** The icon file for a tool, or null (the form then shows a coloured initial). Uses whole words, so "Makeup" is not "Make". */
export function iconFor(name: string): string | null {
  const w = words(name);
  const hit = ICONS.find(([key]) => containsWords(w, words(key)));
  return hit ? `/tool-icons/${hit[1]}.png` : null;
}

const words = (name: string) => toolKey(name).split(/[^a-z0-9.]+/).filter(Boolean);
const containsWords = (all: string[], part: string[]) => part.length > 0 && all.some((_, i) => part.every((w, j) => all[i + j] === w));

/** Does this problem's recommended tool refer to the tool the person named? Whole words only: "Photoshop / Firefly" matches "Firefly", "Makeup" does not match "Make". */
export function sameTool(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  return containsWords(x, y) || containsWords(y, x);
}

/** One plan recommendation as the tools it stands for (none for internal tools and for plain descriptions). */
export function canonicalTools(name: string): string[] {
  const alias = ALIASES[toolKey(name)];
  if (alias) return alias;
  return iconFor(name) || KNOWN[toolKey(name)] ? [name] : [];
}

/** The plan's recommended tools for one problem code, as tools people can tick. */
export const recommendedFor = (code: string | null | undefined): string[] =>
  Array.from(new Set((RECOMMENDED_TOOLS[(code ?? "").trim().toUpperCase()] ?? []).flatMap(canonicalTools)));

/** Problems (by id) whose recommended tools include this tool. */
export function problemsForTool<P extends { id: string; tools: string[] }>(name: string, problems: P[]): P[] {
  return problems.filter((p) => p.tools.some((t) => sameTool(t, name)));
}

export interface ToolTile extends CatalogTool {
  /** True when one of the person's own problems recommends it. */
  fromProblems: boolean;
}

/** Tiles to show: first the tools their problems recommend, then the common ones (no repeats). */
export function toolTiles(problems: { tools: string[] }[]): ToolTile[] {
  const seen = new Set<string>();
  const out: ToolTile[] = [];
  const add = (tool: CatalogTool, fromProblems: boolean) => {
    const key = toolKey(tool.name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...tool, fromProblems });
  };
  for (const name of problems.flatMap((p) => p.tools)) add({ name, category: categoryOf(name) }, true);
  for (const tool of COMMON) {
    // A common tool a problem also recommends is shown once, under "your problems".
    const hit = out.find((o) => sameTool(o.name, tool.name) && o.fromProblems);
    if (!hit) add(tool, false);
  }
  return out;
}

/** Things tools are commonly connected to; one tap adds it to the "connected to" field. */
export const CONNECTION_SUGGESTIONS = ["Google Drive", "Google Docs", "Google Slides", "Google Sheets", "Gmail", "Google Calendar", "Monday", "Slack", "Excel", "Revit", "WhatsApp"] as const;
