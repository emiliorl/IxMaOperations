import { describe, expect, it } from "vitest";
import {
  areaSummary,
  inFolder,
  matchesQuery,
  matchesTicketFilter,
  parseProjectTab,
  findMatches,
  nextPlanSort,
  parsePlanSort,
  parseSearch,
  parseTicketFilter,
  parseTicketSort,
  planSortParam,
  projectFilterHref,
  resolveFolderFilter,
  searchHit,
  snippet,
  sortProblems,
  sortTickets,
  ticketBucket,
  workspaceStats,
} from "./filters";
import { milestoneBreakdown, milestoneProgress } from "./progress";

const folders = new Set(["fin", "ops"]);

describe("which folder the project page shows", () => {
  it("'all' shows everything", () => {
    expect(resolveFolderFilter("all", folders, "fin")).toBeNull();
  });
  it("a folder the person can open is used", () => {
    expect(resolveFolderFilter("ops", folders, "fin")).toBe("ops");
  });
  it("nothing chosen falls back to the person's own folder", () => {
    expect(resolveFolderFilter(undefined, folders, "fin")).toBe("fin");
    expect(resolveFolderFilter(undefined, folders, null)).toBeNull();
  });
  it("an unknown or hidden folder id shows everything, not the default", () => {
    expect(resolveFolderFilter("hr", folders, "fin")).toBeNull();
    expect(resolveFolderFilter("", folders, "fin")).toBeNull();
  });
});

describe("what a folder view contains", () => {
  it("includes that folder and project-wide items, nothing else", () => {
    expect(inFolder("fin", "fin")).toBe(true);
    expect(inFolder("fin", null)).toBe(true);
    expect(inFolder("fin", "ops")).toBe(false);
    expect(inFolder(null, "ops")).toBe(true);
  });

  it("progress is computed from the folder's items, so the bar matches the list", () => {
    const items = [
      { departmentId: "fin", status: "completed" as const },
      { departmentId: "ops", status: "pending" as const },
      { departmentId: "ops", status: "pending" as const },
      { departmentId: null, status: "pending" as const },
    ];
    expect(milestoneProgress(items)).toEqual({ done: 1, total: 4, percent: 25 });
    expect(milestoneProgress(items.filter((i) => inFolder("fin", i.departmentId)))).toEqual({ done: 1, total: 2, percent: 50 });
  });
});

describe("ticket state tabs", () => {
  it("parses only known values", () => {
    expect(parseTicketFilter("open")).toBe("open");
    expect(parseTicketFilter("solved")).toBe("solved");
    expect(parseTicketFilter("review")).toBe("review");
    expect(parseTicketFilter("nonsense")).toBe("all");
    expect(parseTicketFilter(undefined)).toBe("all");
  });
  it("every status belongs to exactly one tab (so no ticket is counted twice)", () => {
    const tabs = ["open", "review", "solved"] as const;
    for (const status of ["open", "in_progress", "needs_review", "resolved", "closed"]) {
      expect(tabs.filter((tab) => matchesTicketFilter(status, tab))).toHaveLength(1);
      expect(matchesTicketFilter(status, "all")).toBe(true);
    }
  });
  it("'open' is work the owner still has to do; 'review' is waiting on the person; 'solved' is finished", () => {
    expect(["open", "in_progress"].map(ticketBucket)).toEqual(["open", "open"]);
    expect(ticketBucket("needs_review")).toBe("review");
    expect(["resolved", "closed"].map(ticketBucket)).toEqual(["solved", "solved"]);
    expect(matchesTicketFilter("needs_review", "open")).toBe(false);
    expect(matchesTicketFilter("needs_review", "review")).toBe(true);
  });
});

describe("filter links keep the other filter", () => {
  it("changing the ticket tab keeps the folder", () => {
    expect(projectFilterHref("acme", { dept: "fin", tickets: "open" }).query).toEqual({ dept: "fin", tickets: "open" });
  });
  it("changing the folder keeps the ticket tab", () => {
    expect(projectFilterHref("acme", { dept: "ops", tickets: "solved" }).query).toEqual({ dept: "ops", tickets: "solved" });
  });
  it("leaves out defaults so a clean URL stays clean", () => {
    expect(projectFilterHref("acme", {}).query).toEqual({});
    expect(projectFilterHref("acme", { tickets: "all" }).query).toEqual({});
    expect(projectFilterHref("acme", { dept: "all" }).query).toEqual({ dept: "all" });
  });
  it("carries the owner's client preview along, and only when it is on", () => {
    expect(projectFilterHref("acme", { dept: "fin", view: "clients" }).query).toEqual({ dept: "fin", view: "clients" });
    expect(projectFilterHref("acme", {}).query).toEqual({});
  });
  it("points at the project page", () => {
    expect(projectFilterHref("acme", {}).pathname).toBe("/portal/projects/acme");
  });
});

describe("workspace tabs and search", () => {
  it("parses only known tabs; nothing chosen is null so the page can pick a sensible one", () => {
    expect(parseProjectTab("tickets")).toBe("tickets");
    expect(parseProjectTab("team")).toBe("team");
    expect(parseProjectTab("onsite")).toBe("onsite");
    expect(parseProjectTab("nope")).toBeNull();
    expect(parseProjectTab(undefined)).toBeNull();
  });
  it("trims and caps what was searched", () => {
    expect(parseSearch("  invoice ")).toBe("invoice");
    expect(parseSearch(undefined)).toBe("");
    expect(parseSearch("x".repeat(200))).toHaveLength(80);
  });
  it("matches every word, ignoring case and accents", () => {
    expect(matchesQuery("facturacion", ["Automatización de Facturación"])).toBe(true);
    expect(matchesQuery("INVOICE auto", ["Invoice automation"])).toBe(true);
    expect(matchesQuery("invoice payroll", ["Invoice automation"])).toBe(false);
    expect(matchesQuery("", ["anything"])).toBe(true);
  });
  it("finds a ticket by its number, with or without the #", () => {
    expect(matchesQuery("#3", [3, "Login fails"])).toBe(true);
    expect(matchesQuery("3", [3, "Login fails"])).toBe(true);
    expect(matchesQuery("#4", [3, "Login fails"])).toBe(false);
  });
  it("skips empty fields", () => {
    expect(matchesQuery("dw-1", [null, undefined, "DW-1"])).toBe(true);
  });
  it("links carry the tab and the search along, and leave out the empty ones", () => {
    expect(projectFilterHref("acme", { dept: "fin", tab: "tickets", q: "login" }).query).toEqual({ dept: "fin", tab: "tickets", q: "login" });
    expect(projectFilterHref("acme", { tab: null, q: "" }).query).toEqual({});
  });
});

describe("ticket queue order", () => {
  const ticket = (id: string, status: string, priority: string, updatedAt: string, createdAt = "2026-10-01T00:00:00Z") => ({
    id,
    status,
    priority,
    createdAt,
    updatedAt,
  });
  const list = [
    ticket("old-open-low", "open", "low", "2026-10-02T00:00:00Z"),
    ticket("solved-fresh", "resolved", "critical", "2026-10-28T00:00:00Z"),
    ticket("new-open-medium", "in_progress", "medium", "2026-10-20T00:00:00Z"),
    ticket("old-open-critical", "needs_review", "critical", "2026-10-05T00:00:00Z", "2026-09-01T00:00:00Z"),
  ];
  const ids = (sort: Parameters<typeof sortTickets>[1]) => sortTickets(list, sort).map((t) => t.id);

  it("parses only known sorts", () => {
    expect(parseTicketSort("priority")).toBe("priority");
    expect(parseTicketSort("newest")).toBe("newest");
    expect(parseTicketSort("junk")).toBe("activity");
    expect(parseTicketSort(undefined)).toBe("activity");
  });
  it("activity: what still needs attention first, the most recently changed on top", () => {
    expect(ids("activity")).toEqual(["new-open-medium", "old-open-critical", "old-open-low", "solved-fresh"]);
  });
  it("priority: critical first among what needs attention; solved still last", () => {
    expect(ids("priority")).toEqual(["old-open-critical", "new-open-medium", "old-open-low", "solved-fresh"]);
  });
  it("newest: by when it was opened, solved or not", () => {
    expect(ids("newest").at(-1)).toBe("old-open-critical");
  });
  it("does not reorder the list it was given", () => {
    const before = list.map((t) => t.id);
    sortTickets(list, "priority");
    expect(list.map((t) => t.id)).toEqual(before);
  });
  it("links keep the sort and 'mine', and leave out the defaults", () => {
    expect(projectFilterHref("acme", { sort: "priority", mine: true }).query).toEqual({ sort: "priority", mine: "1" });
    expect(projectFilterHref("acme", { sort: "activity", mine: false }).query).toEqual({});
  });
});

describe("finding the words in a text", () => {
  it("marks the words as written, ignoring case and accents", () => {
    const text = "La Facturación mensual";
    const found = findMatches(text, "facturacion");
    expect(found).toEqual([[3, 14]]);
    expect(text.slice(found[0][0], found[0][1])).toBe("Facturación");
  });
  it("marks every word, and merges the ones that touch", () => {
    expect(findMatches("invoice automation", "auto invoice")).toEqual([
      [0, 7],
      [8, 12],
    ]);
    expect(findMatches("abcd", "ab bc")).toEqual([[0, 3]]);
  });
  it("finds nothing in an empty search or an empty text", () => {
    expect(findMatches("hello", "")).toEqual([]);
    expect(findMatches("", "hello")).toEqual([]);
    expect(findMatches("hello", "xyz")).toEqual([]);
  });
  it("works on text that has accents written as separate marks", () => {
    const text = "Facturacio\u0301n"; // o + combining accent
    const [[start, end]] = findMatches(text, "facturacion");
    expect(text.slice(start, end)).toBe(text);
  });
});

describe("a short piece around the match", () => {
  const long = "Lorem ipsum dolor sit amet, ".repeat(6) + "the invoice export fails on Fridays " + "consectetur adipiscing elit. ".repeat(6);
  it("is centred on the first match and marks where it was cut", () => {
    const piece = snippet(long, "invoice")!;
    expect(piece).toContain("invoice export fails");
    expect(piece.startsWith("…")).toBe(true);
    expect(piece.endsWith("…")).toBe(true);
    expect(piece.length).toBeLessThan(180);
  });
  it("keeps a short text whole, on one line", () => {
    expect(snippet("one\n  two invoice", "invoice")).toBe("one two invoice");
  });
  it("is null when nothing matches", () => {
    expect(snippet("nothing here", "invoice")).toBeNull();
  });
});

describe("how well a problem or ticket matches", () => {
  const ticket = {
    ids: [12, "#12"],
    title: "Invoice export fails",
    fields: ["Ana Morales"],
    extras: [
      { source: "description", text: "Every Friday the export to the bank stops halfway." },
      { source: "comment", text: "We tried again with the new certificate and it works." },
    ],
  };
  it("does not match when a word is nowhere", () => {
    expect(searchHit("invoice payroll", ticket)).toBeNull();
    expect(searchHit("", ticket)).toBeNull();
  });
  it("ranks the exact ID first, then the title, then other fields, then the long texts", () => {
    expect(searchHit("#12", ticket)?.score).toBe(4);
    expect(searchHit("12", ticket)?.score).toBe(4);
    expect(searchHit("invoice", ticket)?.score).toBe(3);
    expect(searchHit("morales", ticket)?.score).toBe(2);
    expect(searchHit("certificate", ticket)?.score).toBe(1);
  });
  it("says where it found it when the title does not show it", () => {
    expect(searchHit("certificate", ticket)?.extra).toEqual({ source: "comment", snippet: "We tried again with the new certificate and it works." });
    expect(searchHit("friday", ticket)?.extra?.source).toBe("description");
    expect(searchHit("invoice", ticket)?.extra).toBeNull();
  });
  it("finds a problem by its ID", () => {
    const problem = { ids: ["FIN-1"], title: "Invoice automation", fields: [], extras: [] };
    expect(searchHit("fin-1", problem)?.score).toBe(4);
    expect(searchHit("FIN-10", problem)).toBeNull();
  });
  it("words can come from different places", () => {
    expect(searchHit("invoice friday", ticket)?.score).toBe(1);
  });
});

describe("problems table order", () => {
  const problem = (id: string, code: string | null, status: string, priority: string, dueDate: string | null, departmentId: string | null = null) => ({
    id,
    code,
    title: `Problem ${id}`,
    status,
    priority,
    dueDate,
    departmentId,
  });
  const list = [
    problem("a", "FIN-10", "completed", "low", "2026-12-01", "fin"),
    problem("b", "FIN-2", "blocked", "high", null, "fin"),
    problem("c", null, "pending", "medium", "2026-11-01", "ops"),
    problem("d", "OPE-1", "in_progress", "high", "2026-11-15", "ops"),
  ];
  const context = { areaLabel: (id: string | null) => ({ fin: "Finance", ops: "Operations" })[id ?? ""] ?? "Project-wide", openTickets: (id: string) => ({ a: 0, b: 3, c: 1, d: 2 })[id] ?? 0 };
  const ids = (sort: string) => sortProblems(list, parsePlanSort(sort), context).map((p) => p.id);

  it("no sort keeps the plan order", () => {
    expect(ids("")).toEqual(["a", "b", "c", "d"]);
  });
  it("IDs sort like a person reads them (FIN-2 before FIN-10), with no ID last either way", () => {
    expect(ids("code")).toEqual(["b", "a", "d", "c"]);
    expect(ids("-code")).toEqual(["d", "a", "b", "c"]);
  });
  it("status puts what is stuck or in progress first", () => {
    expect(ids("status")).toEqual(["b", "d", "c", "a"]);
  });
  it("priority puts high first", () => {
    expect(ids("priority")).toEqual(["b", "d", "c", "a"]);
    expect(ids("-priority")).toEqual(["a", "c", "b", "d"]);
  });
  it("due date: soonest first, a problem with no date always last", () => {
    expect(ids("due")).toEqual(["c", "d", "a", "b"]);
    expect(ids("-due")).toEqual(["a", "d", "c", "b"]);
  });
  it("area and open tickets", () => {
    expect(ids("area")).toEqual(["a", "b", "c", "d"]);
    expect(ids("-tickets")).toEqual(["b", "d", "c", "a"]);
  });
  it("does not reorder the list it was given", () => {
    const before = list.map((p) => p.id);
    sortProblems(list, parsePlanSort("-code"), context);
    expect(list.map((p) => p.id)).toEqual(before);
  });
  it("clicking a heading goes ascending, then descending, then back to plan order", () => {
    const first = nextPlanSort(null, "status");
    expect(first).toEqual({ key: "status", desc: false });
    const second = nextPlanSort(first, "status");
    expect(second).toEqual({ key: "status", desc: true });
    expect(nextPlanSort(second, "status")).toBeNull();
    expect(nextPlanSort(second, "code")).toEqual({ key: "code", desc: false });
  });
  it("round-trips through the URL and ignores nonsense", () => {
    expect(planSortParam(parsePlanSort("-due"))).toBe("-due");
    expect(planSortParam(parsePlanSort("due"))).toBe("due");
    expect(parsePlanSort("nonsense")).toBeNull();
    expect(parsePlanSort(undefined)).toBeNull();
    expect(planSortParam(null)).toBeUndefined();
    expect(projectFilterHref("acme", { psort: "-due" }).query).toEqual({ psort: "-due" });
  });
});

describe("quick stats", () => {
  it("counts what is open, waiting on the person, solved and blocked", () => {
    const tickets = [{ status: "open" }, { status: "in_progress" }, { status: "needs_review" }, { status: "closed" }];
    expect(workspaceStats([{ status: "blocked" }, { status: "completed" }], tickets)).toEqual({ open: 2, review: 1, solved: 1, blocked: 1 });
    expect(workspaceStats([], [])).toEqual({ open: 0, review: 0, solved: 0, blocked: 0 });
  });
});

describe("what an area card shows", () => {
  const items = [
    { status: "completed", departmentId: null }, // project-wide: counts in every area
    { status: "completed", departmentId: "fin" },
    { status: "pending", departmentId: "fin" },
    { status: "in_progress", departmentId: "ops" },
  ];
  const tickets = [
    { status: "open", departmentId: "fin" },
    { status: "in_progress", departmentId: "fin" },
    { status: "needs_review", departmentId: "fin" },
    { status: "closed", departmentId: "fin" },
    { status: "open", departmentId: "ops" },
  ];

  it("summarises one area, with project-wide items included", () => {
    expect(areaSummary("fin", items, tickets)).toEqual({ done: 2, total: 3, percent: 67, open: 2, review: 1 });
    expect(areaSummary("ops", items, tickets)).toEqual({ done: 1, total: 2, percent: 50, open: 1, review: 0 });
  });
  it("'all areas' summarises everything", () => {
    expect(areaSummary(null, items, tickets)).toEqual({ done: 2, total: 4, percent: 50, open: 3, review: 1 });
  });
  it("an area with nothing in it is 0%, not a division error", () => {
    expect(areaSummary("hr", [], [])).toEqual({ done: 0, total: 0, percent: 0, open: 0, review: 0 });
  });
});

describe("plan status breakdown", () => {
  it("counts each status in a fixed order and leaves out the empty ones", () => {
    const list = [{ status: "pending" }, { status: "completed" }, { status: "pending" }, { status: "blocked" }] as { status: "pending" | "completed" | "blocked" }[];
    expect(milestoneBreakdown(list)).toEqual([
      { status: "completed", count: 1 },
      { status: "blocked", count: 1 },
      { status: "pending", count: 2 },
    ]);
    expect(milestoneBreakdown([])).toEqual([]);
  });

  it("includes waiting status in breakdown in fixed order", () => {
    const list = [
      { status: "waiting" },
      { status: "completed" },
      { status: "in_progress" },
      { status: "blocked" },
      { status: "pending" },
    ] as const;
    expect(milestoneBreakdown(list as never)).toEqual([
      { status: "completed", count: 1 },
      { status: "in_progress", count: 1 },
      { status: "waiting", count: 1 },
      { status: "blocked", count: 1 },
      { status: "pending", count: 1 },
    ]);
  });
});

describe("a ticket waiting for an answer", () => {
  it("counts as waiting on the person, not as the owner's open work", () => {
    expect(ticketBucket("needs_info")).toBe("review");
  });
});
