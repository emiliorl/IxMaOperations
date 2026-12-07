import { describe, expect, it } from "vitest";
import { askAboutProblem, cleanAnswers, quickRowInput, defaultStage, fieldsFor, followupInput, hasAnyAnswer, nextRound, parseTexts, teamSaidSection } from "./followup";

const base = {
  projectSlug: "domus", milestoneId: "11111111-1111-4111-8111-111111111111", stage: "using",
  usage: "", ease: "", hoursSaved: "", errorsLevel: "", errorsCount: "", satisfaction: "", expectation: "",
  working: "", friction: "", help: "", blockers: [], note: "",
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
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "testing", ease: "", comment: "ok" }).success).toBe(true);
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "", ease: "", comment: "" }).success).toBe(false);
    expect(quickRowInput.safeParse({ milestoneId: id, stage: "using", ease: "9", comment: "" }).success).toBe(false);
  });
});
