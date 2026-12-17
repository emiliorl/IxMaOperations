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
  { name: "Zapier", category: "automation" },
  { name: "Make", category: "automation" },
  { name: "Monday", category: "workspace" },
  { name: "Notion AI", category: "workspace" },
];

/** Category of tools the plan names, so each gets a fitting icon. Anything unlisted is "other". */
const KNOWN: Record<string, ToolCategory> = {
  veras: "image", "lookx ai": "image", "krea ai": "image", "magnific ai": "image", comfyui: "image", "photoshop / firefly": "image", "midjourney optimizado": "image", midjourney: "image",
  kling: "video", runway: "video",
  "read ai": "meetings", "otter.ai": "meetings", "google workspace (meet / gemini)": "meetings",
  "blueprintqa mcp": "bim", "plantilla wbs del cliente": "bim", "hoja maestra compartida": "workspace",
};

export const categoryOf = (name: string): ToolCategory => KNOWN[toolKey(name)] ?? COMMON.find((c) => toolKey(c.name) === toolKey(name))?.category ?? "other";

/** A plan recommendation like "Prompt con ChatGPT, Claude o Gemini" is a sentence, not a tool; only short names become tiles. */
const looksLikeToolName = (name: string) => name.length <= 28 && name.split(/\s+/).length <= 4;

const words = (name: string) => toolKey(name).split(/[^a-z0-9.]+/).filter(Boolean);
const containsWords = (all: string[], part: string[]) => part.length > 0 && all.some((_, i) => part.every((w, j) => all[i + j] === w));

/** Does this problem's recommended tool refer to the tool the person named? Whole words only: "Photoshop / Firefly" matches "Firefly", "Makeup" does not match "Make". */
export function sameTool(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  return containsWords(x, y) || containsWords(y, x);
}

/** The plan's recommended tools for one problem code. */
export const recommendedFor = (code: string | null | undefined): string[] => RECOMMENDED_TOOLS[(code ?? "").trim().toUpperCase()] ?? [];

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
  for (const name of problems.flatMap((p) => p.tools)) if (looksLikeToolName(name)) add({ name, category: categoryOf(name) }, true);
  for (const tool of COMMON) {
    // A common tool a problem also recommends is shown once, under "your problems".
    const hit = out.find((o) => sameTool(o.name, tool.name) && o.fromProblems);
    if (!hit) add(tool, false);
  }
  return out;
}

/** Things tools are commonly connected to; one tap adds it to the "connected to" field. */
export const CONNECTION_SUGGESTIONS = ["Google Drive", "Gmail", "Google Calendar", "Google Sheets", "Monday", "Slack", "Excel", "Revit", "WhatsApp"] as const;
