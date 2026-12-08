import { describe, expect, it } from "vitest";
import { measuresFor, parseReported, progress, reached, MEASURES } from "./measures";
import { toolKind, toolOptions } from "./tools";
import { askAboutProblem, readMeasureFields, cleanAnswers, defaultStage, fieldsFor, followupRowInput, hasAnyAnswer, nextRound, parseTexts, parseTools, teamSaidSection } from "./followup";

const base = {
  milestoneId: "11111111-1111-4111-8111-111111111111", stage: "using",
  usage: "", ease: "", hoursSaved: "", errorsLevel: "", errorsCount: "", satisfaction: "", expectation: "",
  working: "", friction: "", help: "", blockers: [], note: "", measures: {}, toolsWorked: [], toolsNotWorked: [], toolOther: "", whyGood: [], whyBad: [], score10: "", trust: "",
};

describe("followup", () => {
  it("starts the form from the problem's state", () => {
    expect(defaultStage("completed")).toBe("using");
    expect(defaultStage("in_progress")).toBe("testing");
    for (const s of ["pending", "waiting", "blocked"] as const) expect(defaultStage(s)).toBe("not_started");
  });

  it("asks fewer questions the less someone has used the tool", () => {
    expect(fieldsFor("testing").hoursSaved).toBe(false);
    expect(fieldsFor("testing").satisfaction).toBe(false);
    expect(fieldsFor("using").hoursSaved).toBe(true);
    expect(fieldsFor("not_started").ease).toBe(false);
    expect(fieldsFor("not_started").blockers).toBe(true);
  });

  it("accepts empty optional answers and rejects out-of-range ones", () => {
    expect(followupRowInput.safeParse(base).success).toBe(true);
    expect(followupRowInput.safeParse({ ...base, ease: "6" }).success).toBe(false);
    expect(followupRowInput.safeParse({ ...base, hoursSaved: "101" }).success).toBe(false);
    expect(followupRowInput.safeParse({ ...base, hoursSaved: "2,5" }).success).toBe(true);
    expect(followupRowInput.safeParse({ ...base, usage: "always" }).success).toBe(false);
  });

  it("drops answers that do not belong to the stage", () => {
    const parsed = followupRowInput.parse({ ...base, stage: "not_started", ease: "4", working: "x", blockers: ["no_time"], note: "hi" });
    const clean = cleanAnswers(parsed);
    expect(clean.ease).toBeNull();
    expect(clean.texts.working).toBe("");
    expect(clean.texts.blockers).toEqual(["no_time"]);
    expect(hasAnyAnswer(clean)).toBe(true);
  });

  it("does not accept an empty check-in for someone using or testing", () => {
    expect(hasAnyAnswer(cleanAnswers(followupRowInput.parse(base)))).toBe(false);
    expect(hasAnyAnswer(cleanAnswers(followupRowInput.parse({ ...base, stage: "testing", friction: "slow" })))).toBe(true);
  });

  it("reads stored texts defensively", () => {
    expect(parseTexts("not json").working).toBe("");
    expect(parseTexts(JSON.stringify({ working: "ok", blockers: ["no_time", "bogus"] })).blockers).toEqual(["no_time"]);
  });

  it("pulls the quoted section from a plan", () => {
    const plan = "### What the team said\n\n> *\"Todo manual\"*\n\nContext.\n\n### Recommendation\n\nDo x.";
    expect(teamSaidSection(plan)).toContain("Todo manual");
    expect(teamSaidSection(plan)).not.toContain("Do x");
    expect(teamSaidSection("### Cause\n\nx")).toBeNull();
    expect(teamSaidSection(null)).toBeNull();
  });

  it("numbers rounds per person and problem", () => {
    expect(nextRound([])).toBe(1);
    expect(nextRound([1, 2])).toBe(3);
  });

  it("does not ask about problems that are pending or blocked", () => {
    expect(askAboutProblem("pending")).toBe(false);
    expect(askAboutProblem("blocked")).toBe(false);
    for (const s of ["in_progress", "waiting", "completed"] as const) expect(askAboutProblem(s)).toBe(true);
  });

  it("reads measure fields for one problem only", () => {
    const get = (n: string) => ({ m_cycle_days: "1,5", m_other: "9", m_typos: "abc" })[n as "m_other"] ?? "";
    expect(readMeasureFields(get, ["cycle_days", "typos"])).toEqual({ cycle_days: 1.5 });
  });

  it("keeps measures only for stages that report numbers", () => {
    const m = { cycle_days: 1 };
    expect(cleanAnswers(followupRowInput.parse({ ...base, stage: "using", measures: m })).measures).toEqual(m);
    expect(cleanAnswers(followupRowInput.parse({ ...base, stage: "not_started", measures: m })).measures).toEqual({});
    expect(hasAnyAnswer(cleanAnswers(followupRowInput.parse({ ...base, stage: "testing", measures: m })))).toBe(true);
  });

  it("measures progress from the diagnosis baseline to the target", () => {
    const [days] = measuresFor("ct-2");
    expect(progress(days, 2.5)).toBe(0);
    expect(progress(days, 0.5)).toBe(1);
    expect(reached(days, 0.4)).toBe(true);
    expect(reached(days, 1)).toBe(false);
    const [typos] = measuresFor("CT-1").slice(1);
    expect(progress(typos, 3)).toBeNull(); // no numeric baseline in the diagnosis
    expect(measuresFor("NOPE")).toEqual([]);
  });

  it("drops reported values that are not numbers of this problem", () => {
    const ms = measuresFor("CT-2");
    expect(parseReported({ cycle_days: 1, bogus: 3 }, ms)).toEqual({ cycle_days: 1 });
    expect(parseReported({ cycle_days: "1" }, ms)).toEqual({});
    expect(parseReported(null, ms)).toEqual({});
  });

  it("defines well-formed measures", () => {
    for (const [code, list] of Object.entries(MEASURES)) {
      const keys = new Set<string>();
      for (const m of list) {
        expect(keys.has(m.key), `${code} ${m.key}`).toBe(false);
        keys.add(m.key);
        expect(m.ref).toMatch(/^P-\d\d$/);
        if (m.baseline !== null) expect(m.baseline !== m.target).toBe(true);
      }
    }
  });

  it("picks the kind of solution from how it was delivered", () => {
    expect(toolKind("Prompts")).toBe("prompts");
    expect(toolKind("Configuración")).toBe("custom");
    for (const d of ["Recomendación", "Herramienta primero", "Prueba de concepto", "Flujo de revisión + Herramientas especializadas", null]) expect(toolKind(d)).toBe("tools");
  });

  it("offers assistants for prompts, the recommended tools for suggestions, and nothing for custom builds", () => {
    expect(toolOptions("DW-2", "Prompts")).toContain("ChatGPT");
    expect(toolOptions("gp-2", "Recomendación")).toContain("Read AI");
    expect(toolOptions("CT-2", "Configuración")).toEqual([]);
    expect(toolOptions("XX-9", "Recomendación")).toEqual([]);
  });

  it("asks different questions per kind of solution", () => {
    expect(fieldsFor("testing", "custom").trust).toBe(true);
    expect(fieldsFor("testing", "prompts").trust).toBe(false);
    expect(fieldsFor("testing", "prompts").score10).toBe(true);
    expect(fieldsFor("testing", "tools").score10).toBe(false);
    expect(fieldsFor("testing", "tools").tools).toBe(true);
    expect(fieldsFor("not_started", "tools").tools).toBe(false);
  });

  it("keeps only tools from the problem's own list and only for stages that ask", () => {
    const input = followupRowInput.parse({ ...base, stage: "using", toolsWorked: ["Read AI", "Hacked"], toolsNotWorked: ["Otter.ai"], whyGood: ["faster"], score10: "8", trust: "yes" });
    const a = cleanAnswers(input, "tools", ["Read AI", "Otter.ai"]);
    expect(a.tools.worked).toEqual(["Read AI"]);
    expect(a.tools.notWorked).toEqual(["Otter.ai"]);
    expect(a.tools.score10).toBeNull(); // not asked for recommended tools
    expect(a.tools.trust).toBeNull();
    const custom = cleanAnswers(input, "custom", []);
    expect(custom.tools.score10).toBe(8);
    expect(custom.tools.trust).toBe("yes");
    const notStarted = cleanAnswers({ ...input, stage: "not_started" }, "tools", ["Read AI"]);
    expect(notStarted.tools.worked).toEqual([]);
  });

  it("counts tool answers as an answer", () => {
    const input = followupRowInput.parse({ ...base, stage: "testing", toolsWorked: ["Kling"] });
    expect(hasAnyAnswer(cleanAnswers(input, "tools", ["Kling"]))).toBe(true);
  });

  it("reads stored tools defensively", () => {
    expect(parseTools("{").worked).toEqual([]);
    const t = parseTools(JSON.stringify({ tools: { worked: ["a"], whyGood: ["faster", "bogus"], score10: 11, trust: "yes" } }));
    expect(t.whyGood).toEqual(["faster"]);
    expect(t.score10).toBeNull();
    expect(t.trust).toBe("yes");
  });
});
