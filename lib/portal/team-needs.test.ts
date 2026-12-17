import { describe, expect, it } from "vitest";
import { hasAnyNeeds, needsInput, parseNeeds, readNeeds, storedNeeds } from "./team-needs";

const fields = (m: Record<string, string>) => ({ get: (n: string) => m[n] ?? "", all: (n: string) => (m[n] ? m[n].split(",") : []) });
const blank = { comfort: "", goals: "", gaps: [], gapNote: "", struggles: "", learn: [], learnNote: "", departmentId: "" };

describe("team needs", () => {
  it("stores nothing when nothing was answered", () => {
    const { get, all } = fields({});
    expect(readNeeds(get, all)).toBeNull();
    expect(hasAnyNeeds(needsInput.parse(blank))).toBe(false);
  });

  it("reads ticks, notes and the comfort score", () => {
    const { get, all } = fields({ needs_comfort: "3", needs_goals: "Menos tiempo en actas", needs_gaps: "prompts,no_time", needs_learn: "connect" });
    expect(readNeeds(get, all)).toMatchObject({ comfort: 3, goals: "Menos tiempo en actas", gaps: ["prompts", "no_time"], learn: ["connect"] });
  });

  it("rejects an out-of-range score and an unknown option", () => {
    expect(readNeeds(...Object.values(fields({ needs_comfort: "6" })) as [never, never])).toBeNull();
    expect(readNeeds(...Object.values(fields({ needs_gaps: "nope" })) as [never, never])).toBeNull();
  });

  it("round-trips and survives garbage", () => {
    const input = needsInput.parse({ ...blank, goals: "g", gaps: ["start", "start"], learn: ["verify"], struggles: "s" });
    expect(parseNeeds(storedNeeds(input))).toEqual({ goals: "g", gaps: ["start"], gapNote: "", struggles: "s", learn: ["verify"], learnNote: "" });
    expect(parseNeeds("not json").gaps).toEqual([]);
    expect(parseNeeds(JSON.stringify({ gaps: ["start", "zzz"] })).gaps).toEqual(["start"]);
  });
});
