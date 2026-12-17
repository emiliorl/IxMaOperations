import { describe, expect, it } from "vitest";
import { categoryOf, problemsForTool, sameTool, toolTiles } from "./tool-catalog";

describe("tool catalog", () => {
  it("matches a tool to a longer recommendation that contains it", () => {
    expect(sameTool("Firefly", "Photoshop / Firefly")).toBe(true);
    expect(sameTool("claude", " Claude ")).toBe(true);
    expect(sameTool("Make", "Makeup")).toBe(false);
    expect(sameTool("", "x")).toBe(false);
  });

  it("puts the tools the problems recommend first, without repeats or sentences", () => {
    const tiles = toolTiles([{ tools: ["Veras", "Photoshop / Firefly", "Prompt con ChatGPT, Claude o Gemini"] }, { tools: ["Veras"] }]);
    expect(tiles.slice(0, 2).map((t) => t.name)).toEqual(["Veras", "Photoshop / Firefly"]);
    expect(tiles.slice(0, 2).every((t) => t.fromProblems)).toBe(true);
    expect(tiles.filter((t) => t.name === "Veras")).toHaveLength(1);
    expect(tiles.some((t) => t.name.startsWith("Prompt con"))).toBe(false);
    // Firefly is already covered by "Photoshop / Firefly"
    expect(tiles.some((t) => t.name === "Firefly")).toBe(false);
    expect(tiles.some((t) => t.name === "Claude" && !t.fromProblems)).toBe(true);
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
});
