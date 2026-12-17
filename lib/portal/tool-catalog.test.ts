import { describe, expect, it } from "vitest";
import { canonicalTools, categoryOf, iconFor, problemsForTool, recommendedFor, sameTool, toolTiles } from "./tool-catalog";

describe("tool catalog", () => {
  it("matches a tool to a longer recommendation that contains it", () => {
    expect(sameTool("Firefly", "Photoshop / Firefly")).toBe(true);
    expect(sameTool("claude", " Claude ")).toBe(true);
    expect(sameTool("Veras", "Verasco")).toBe(false);
    expect(sameTool("", "x")).toBe(false);
  });

  it("puts the tools the problems recommend first, without repeats", () => {
    const tiles = toolTiles([{ tools: ["Veras", "Firefly"] }, { tools: ["Veras", "Claude"] }]);
    expect(tiles.slice(0, 3).map((t) => t.name)).toEqual(["Veras", "Firefly", "Claude"]);
    expect(tiles.slice(0, 3).every((t) => t.fromProblems)).toBe(true);
    expect(tiles.filter((t) => t.name === "Veras")).toHaveLength(1);
    expect(tiles.filter((t) => t.name === "Claude")).toHaveLength(1);
    expect(tiles.some((t) => t.name === "ChatGPT" && !t.fromProblems)).toBe(true);
    for (const n of ["Google Docs", "Google Slides", "Google Sheets", "Google Drive", "Monday"]) expect(tiles.some((t) => t.name === n), n).toBe(true);
  });

  it("turns plan recommendations into real tools and leaves out internal ones", () => {
    expect(canonicalTools("Midjourney optimizado")).toEqual(["Midjourney"]);
    expect(canonicalTools("Hoja maestra compartida")).toEqual(["Google Sheets"]);
    expect(canonicalTools("Plantilla WBS del cliente")).toEqual(["Google Sheets"]);
    expect(canonicalTools("Hoja maestra sincronizada con Revit")).toEqual(["Google Sheets", "Revit"]);
    expect(canonicalTools("BlueprintQA MCP")).toEqual([]);
    expect(canonicalTools("Código de rubro común")).toEqual([]);
    expect(canonicalTools("Veras")).toEqual(["Veras"]);
    expect(recommendedFor("BIM-3")).toEqual(["ChatGPT", "Claude", "Gemini"]);
    expect(recommendedFor("BIM-6")).toEqual(["Google Sheets"]);
    expect(recommendedFor("DW-4")).not.toContain("Midjourney optimizado");
    expect(recommendedFor("DW-4")).toContain("Midjourney");
  });

  it("suggests the problems that recommend a tool", () => {
    const problems = [{ id: "a", tools: ["Kling", "Runway"] }, { id: "b", tools: ["Veras"] }];
    expect(problemsForTool("kling", problems).map((p) => p.id)).toEqual(["a"]);
    expect(problemsForTool("Claude", problems)).toEqual([]);
  });

  it("gives every tool a category", () => {
    expect(categoryOf("Kling")).toBe("video");
    expect(categoryOf("Claude")).toBe("assistant");
    expect(categoryOf("Algo raro")).toBe("other");
  });

  it("finds an icon by whole words and every icon file exists", async () => {
    const fs = await import("node:fs");
    expect(iconFor("Photoshop / Firefly")).toBe("/tool-icons/firefly.png");
    expect(iconFor("Veras Pro")).not.toBeNull();expect(iconFor("Verasco")).toBeNull();
    expect(iconFor("Algo raro")).toBeNull();
    for (const name of ["Claude", "ChatGPT", "Gemini", "Copilot", "Perplexity", "NotebookLM", "Midjourney", "Firefly", "Canva", "Read AI", "Monday", "Notion AI", "Veras", "LookX AI", "Krea AI", "Magnific AI", "ComfyUI", "Kling", "Runway", "Otter.ai", "Google Drive", "Gmail", "Google Calendar", "Google Sheets", "Google Docs", "Google Slides", "Google Meet", "Slack", "Revit", "WhatsApp"]) {
      const src = iconFor(name);
      expect(src, name).not.toBeNull();
      expect(fs.existsSync(`public${src}`), name).toBe(true);
    }
  });
});
