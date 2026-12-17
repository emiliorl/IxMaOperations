import { describe, expect, it } from "vitest";
import { cleanLink, parseDetails, readToolRows, storedDetails, toolEntryInput, toolKey } from "./team-tools";

const id = "11111111-1111-4111-8111-111111111111";
const fields = (m: Record<string, string>) => ({ get: (n: string) => m[n] ?? "", all: (n: string) => (m[n] ? m[n].split(",") : []) });

describe("team tools", () => {
  it("adds https to a bare address and rejects other schemes", () => {
    expect(cleanLink("claude.ai")).toBe("https://claude.ai/");
    expect(cleanLink("  ")).toBeNull();
    expect(cleanLink("javascript:alert(1)")).toBeNull();
  });

  it("skips cards with no tool name and reads the rest", () => {
    const { get, all } = fields({ name_0: "Claude", state_0: "connected", kind_0: "plugin", use_0: "Resumir actas", name_1: "  ", use_1: "x", name_2: "ChatGPT", problems_2: id });
    const rows = readToolRows(["0", "1", "2", "2", "x"], get, all);
    expect(rows.map((r) => r.name)).toEqual(["Claude", "ChatGPT"]);
    expect(rows[0]).toMatchObject({ state: "connected", kind: "plugin" });
    expect(rows[1].problemIds).toEqual([id]);
  });

  it("falls back to safe defaults for unknown choices but rejects a bad state", () => {
    const ok = toolEntryInput.safeParse({ name: "X", state: "using", kind: "zzz", plan: "zzz", link: "", use: "", connectsTo: "", expectation: "", stopReasons: [], stopNote: "", untapped: "", frequency: "", departmentId: "", problemIds: [] });
    expect(ok.success && ok.data.kind).toBe("app");
    expect(toolEntryInput.safeParse({ name: "X", state: "nope", link: "", use: "", connectsTo: "", expectation: "", stopReasons: [], stopNote: "", untapped: "", frequency: "", departmentId: "", problemIds: [] }).success).toBe(false);
  });

  it("round-trips stored details and survives garbage", () => {
    const entry = toolEntryInput.parse({ name: "Claude", state: "using", kind: "app", plan: "paid", link: "claude.ai", use: "u", connectsTo: "Drive", expectation: "e", stopReasons: [], stopNote: "", untapped: "", frequency: "", departmentId: "", problemIds: [id] });
    const back = parseDetails(storedDetails(entry, [id]));
    expect(back).toMatchObject({ name: "Claude", link: "https://claude.ai/", connectsTo: "Drive", problemIds: [id] });
    expect(parseDetails("not json").name).toBe("");
    expect(parseDetails(null).problemIds).toEqual([]);
  });

  it("keeps the reasons only for a tool that was dropped", () => {
    const base = { name: "D5", kind: "app", plan: "unknown", link: "", use: "renders", connectsTo: "", expectation: "", stopReasons: ["cost", "quality"], stopNote: "muy lento", untapped: "", frequency: "", departmentId: "", problemIds: [] };
    const former = parseDetails(storedDetails(toolEntryInput.parse({ ...base, state: "former" }), []));
    expect(former).toMatchObject({ stopReasons: ["cost", "quality"], stopNote: "muy lento" });
    const using = parseDetails(storedDetails(toolEntryInput.parse({ ...base, state: "using" }), []));
    expect(using.stopReasons).toEqual([]);
    expect(using.stopNote).toBe("");
    expect(toolEntryInput.safeParse({ ...base, state: "former", stopReasons: ["nope"] }).success).toBe(false);
    const { get, all } = fields({ name_0: "D5", state_0: "former", stopReasons_0: "cost,no_time", stopNote_0: "x" });
    expect(readToolRows(["0"], get, all)[0]).toMatchObject({ state: "former", stopReasons: ["cost", "no_time"] });
  });

  it("keeps what is not used to the full only for tools in use", () => {
    const base = { name: "Monday", kind: "app", plan: "unknown", link: "", use: "", connectsTo: "", expectation: "", stopReasons: [], stopNote: "", untapped: "Automatizaciones y tableros", departmentId: "", problemIds: [] };
    for (const state of ["using", "connected"]) expect(parseDetails(storedDetails(toolEntryInput.parse({ ...base, state }), [])).untapped).toBe("Automatizaciones y tableros");
    for (const state of ["wish", "former"]) expect(parseDetails(storedDetails(toolEntryInput.parse({ ...base, state }), [])).untapped).toBe("");
    const { get, all } = fields({ name_0: "Monday", untapped_0: "tableros" });
    expect(readToolRows(["0"], get, all)[0].untapped).toBe("tableros");
  });

  it("keeps how often a tool is used only for tools in use, and ignores unknown values", () => {
    const base = { name: "Claude", kind: "app", plan: "unknown", link: "", use: "", connectsTo: "", expectation: "", stopReasons: [], stopNote: "", untapped: "", frequency: "weekly", departmentId: "", problemIds: [] };
    expect(parseDetails(storedDetails(toolEntryInput.parse({ ...base, state: "using" }), [])).frequency).toBe("weekly");
    expect(parseDetails(storedDetails(toolEntryInput.parse({ ...base, state: "former" }), [])).frequency).toBe("");
    expect(toolEntryInput.parse({ ...base, state: "using", frequency: "zzz" }).frequency).toBe("");
    expect(parseDetails(JSON.stringify({ frequency: "zzz" })).frequency).toBe("");
  });

  it("groups the same tool however it is written", () => {
    expect(toolKey(" Claude  ")).toBe(toolKey("claude"));
  });
});
