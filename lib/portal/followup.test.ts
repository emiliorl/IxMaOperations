import { describe, expect, it } from "vitest";
import { measuresFor, parseReported, progress, reached, MEASURES } from "./measures";
import { askAboutProblem, readMeasureFields, cleanAnswers, quickRowInput, defaultStage, fieldsFor, followupInput, hasAnyAnswer, nextRound, parseTexts, teamSaidSection } from "./followup";

const base = {
  projectSlug: "domus", milestoneId: "11111111-1111-4111-8111-111111111111", stage: "using",
  usage: "", ease: "", hoursSaved: "", errorsLevel: "", errorsCount: "", satisfaction: "", expectation: "",
  working: "", friction: "", help: "", blockers: [], note: "", measures: {},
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
    expect(followupInput.safeParse(base).success).toBe(true);
    expect(followupInput.safeParse({ ...base, ease: "6" }).success).toBe(false);
    expect(followupInput.safeParse({ ...base, hoursSaved: "101" }).success).toBe(false);
    expect(followupInput.safeParse({ ...base, hoursSaved: "2,5" }).success).toBe(true);
    expect(followupInput.safeParse({ ...base, usage: "always" }).success).toBe(false);
  });

  it("drops answers that do not belong to the stage", () => {
    const parsed = followupInput.parse({ ...base, stage: "not_started", ease: "4", working: "x", blockers: ["no_time"], note: "hi" });
    const clean = cleanAnswers(parsed);
    expect(clean.ease).toBeNull();
    expect(clean.texts.working).toBe("");
    expect(clean.texts.blockers).toEqual(["no_time"]);
    expect(hasAnyAnswer(clean)).toBe(true);
  });

  it("does not accept an empty check-in for someone using or testing", () => {
    expect(hasAnyAnswer(cleanAnswers(followupInput.parse(base)))).toBe(false);
    expect(hasAnyAnswer(cleanAnswers(followupInput.parse({ ...base, stage: "testing", friction: "slow" })))).toBe(true);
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

  it("validates a quick row", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "testing", ease: "", comment: "ok", measures: {} }).success).toBe(true);
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "", ease: "", comment: "", measures: {} }).success).toBe(false);
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "using", ease: "9", comment: "", measures: {} }).success).toBe(false);
  });

  it("reads measure fields for one problem only", () => {
    const get = (n: string) => ({ m_cycle_days: "1,5", m_other: "9", m_typos: "abc" })[n as "m_other"] ?? "";
    expect(readMeasureFields(get, ["cycle_days", "typos"])).toEqual({ cycle_days: 1.5 });
  });

  it("keeps measures only for stages that report numbers", () => {
    const m = { cycle_days: 1 };
    expect(cleanAnswers(followupInput.parse({ ...base, stage: "using", measures: m })).measures).toEqual(m);
    expect(cleanAnswers(followupInput.parse({ ...base, stage: "not_started", measures: m })).measures).toEqual({});
    expect(hasAnyAnswer(cleanAnswers(followupInput.parse({ ...base, stage: "testing", measures: m })))).toBe(true);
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
});
