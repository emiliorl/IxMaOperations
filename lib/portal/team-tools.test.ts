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
    const ok = toolEntryInput.safeParse({ name: "X", state: "using", kind: "zzz", plan: "zzz", link: "", use: "", connectsTo: "", expectation: "", departmentId: "", problemIds: [] });
    expect(ok.success && ok.data.kind).toBe("app");
    expect(toolEntryInput.safeParse({ name: "X", state: "nope", link: "", use: "", connectsTo: "", expectation: "", departmentId: "", problemIds: [] }).success).toBe(false);
  });

  it("round-trips stored details and survives garbage", () => {
    const entry = toolEntryInput.parse({ name: "Claude", state: "using", kind: "app", plan: "paid", link: "claude.ai", use: "u", connectsTo: "Drive", expectation: "e", departmentId: "", problemIds: [id] });
    const back = parseDetails(storedDetails(entry, [id]));
    expect(back).toMatchObject({ name: "Claude", link: "https://claude.ai/", connectsTo: "Drive", problemIds: [id] });
    expect(parseDetails("not json").name).toBe("");
    expect(parseDetails(null).problemIds).toEqual([]);
  });

  it("groups the same tool however it is written", () => {
    expect(toolKey(" Claude  ")).toBe(toolKey("claude"));
  });
});
