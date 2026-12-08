import { describe, expect, it } from "vitest";
import { SOLUTION_GROUPS, groupById, groupForCode, groupScope, layoutEntries, parseGroupScope } from "./solution-groups";

const item = (id: string, code: string | null, departmentId: string | null = "d1") => ({ id, code, departmentId });

describe("solution groups", () => {
  it("never puts a problem in two groups", () => {
    const seen = new Set<string>();
    for (const g of SOLUTION_GROUPS) {
      expect(g.codes.length).toBeGreaterThan(1);
      for (const c of g.codes) {
        expect(seen.has(c), c).toBe(false);
        seen.add(c);
      }
    }
  });

  it("finds a group by code, ignoring case and spaces", () => {
    expect(groupForCode(" bim-6 ")?.id).toBe("common-code");
    expect(groupForCode("CT-4")?.id).toBe("sat-aspel");
    expect(groupForCode("CT-5")).toBeUndefined();
    expect(groupForCode(null)).toBeUndefined();
    expect(groupById("nope")).toBeUndefined();
  });

  it("shows a group once, at its first problem, with the problems the person can see", () => {
    const out = layoutEntries([item("a", "CON-1"), item("b", "CON-2"), item("c", "DW-1"), item("d", "CON-3"), item("e", "BIM-6", "bim")]);
    expect(out.map((e) => e.type)).toEqual(["single", "group", "single", "single"]);
    const group = out[1];
    expect(group.type === "group" && group.items.map((i) => i.id)).toEqual(["b", "d"]);
  });

  it("shows a group with a single visible problem as that problem", () => {
    const out = layoutEntries([item("a", "INT-4")]);
    expect(out).toEqual([{ type: "single", key: "a", item: item("a", "INT-4") }]);
  });

  it("never groups problems of different departments", () => {
    // BIM-6 (BIM) shares a solution with CON-2 and CON-3 (Construcción): each department is asked on its own.
    const out = layoutEntries([item("a", "BIM-6", "bim"), item("b", "CON-2", "con"), item("c", "CON-3", "con")]);
    expect(out.map((e) => e.type)).toEqual(["single", "group"]);
    const g = out[1];
    expect(g.type === "group" && g.items.map((i) => i.id)).toEqual(["b", "c"]);
    expect(g.type === "group" && g.departmentId).toBe("con");
    // The same pair split across two departments gives no group at all.
    expect(layoutEntries([item("x", "ARQ-1", "arq"), item("y", "ARQ-2", "int")]).map((e) => e.type)).toEqual(["single", "single"]);
  });

  it("groups ARQ-1 and ARQ-2 within Arquitectura", () => {
    const out = layoutEntries([item("a", "ARQ-1", "arq"), item("b", "ARQ-2", "arq")]);
    expect(out.map((e) => e.type)).toEqual(["group"]);
  });

  it("round-trips a group's scope with its department", () => {
    const scope = groupScope("arq-calculator", "11111111-1111-4111-8111-111111111111");
    expect(parseGroupScope(scope)?.departmentId).toBe("11111111-1111-4111-8111-111111111111");
    expect(parseGroupScope(groupScope("arq-calculator", null))?.departmentId).toBeNull();
    expect(parseGroupScope("nope~x")).toBeNull();
    expect(parseGroupScope("arq-calculator")).toBeNull();
  });
});
