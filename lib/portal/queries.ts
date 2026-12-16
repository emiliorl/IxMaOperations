import type { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { decryptLoose } from "@/lib/field-crypto";
import { missingColumn } from "@/lib/missing-column";
import { INLINE_TYPES } from "./attachments";
import { normalizeOfficeDays } from "./office-days";
import type { LogEvent } from "./log";
import { ticketBucket } from "./filters";
import { parseResources, type ProblemPriority, type ResourceLink } from "./plan";
import { notificationPreferencesFrom, parseLanguage, timeZoneOrDefault, type NotificationPreferences, type Language } from "./preferences";
import { milestoneProgress } from "./progress";
import type {
  MilestoneStatus,
  ProjectStatus,
  TicketCategory,
  TicketEnvironment,
  TicketPriority,
  TicketStatus,
} from "./constants";

/**
 * Read queries for the portal. They run on the SIGNED-IN USER's client, so
 * Postgres row-level security returns only what that person may see — these
 * functions deliberately do no access filtering of their own. A row the user
 * can't see simply isn't returned (a hidden project, folder or ticket looks
 * identical to one that doesn't exist, so nothing leaks through error
 * messages). In particular, `departments` below is the list of FOLDERS the
 * viewer can open, not every department on the project.
 */

export type OrgAccessLevel = "view" | "full";

export interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
  status: ProjectStatus;
  organization: string | null;
  /** Plan progress, counted over what the viewer can see (the database limits it to their areas). */
  progress: { done: number; total: number; percent: number };
  /** Tickets still being worked on / waiting for the viewer to check the fix. */
  open: number;
  review: number;
}

export interface Department {
  id: string;
  name: string;
}

export interface Milestone {
  id: string;
  title: string;
  description: string | null;
  status: MilestoneStatus;
  departmentId: string | null;
  dueDate: string | null;
  sortOrder: number;
  /** "DW-1". Null until the problem-details migration is applied, or if the item has none. */
  code: string | null;
  priority: ProblemPriority;
  /** How it is delivered, e.g. "Recommendation" / "Prompts". */
  delivery: string | null;
  /** One-line proposed solution. */
  summary: string | null;
  /** What is pending when status is waiting (access, templates, etc.). */
  waitingFor: string | null;
}

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: "lead" | "member";
  /** Has every folder of the project. */
  allDepartments: boolean;
  /** Folders granted to this person that the viewer is allowed to see. */
  departmentIds: string[];
  /** Login tracking: whether the person has ever signed in / set their password. */
  hasLoggedIn?: boolean;
  lastSignInAt?: string | null;
}

export interface TicketSummary {
  id: string;
  number: number;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  departmentId: string | null;
  /** The plan item (problem) this ticket is about, if any. */
  milestoneId: string | null;
  createdAt: string;
  /** Last change to the ticket (status, priority…), so a list can show what moved most recently. */
  updatedAt: string;
  /** Who opened it. Null when unknown or when the viewer isn't allowed to see the name. */
  createdByName: string | null;
  /** Who opened it, so a person can filter to their own tickets. */
  createdById: string | null;
}

export interface ProjectDetail {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  /** Markdown overview of the engagement (context, tools, timeline). Never holds costs. */
  overview: string | null;
  status: ProjectStatus;
  organization: string | null;
  stagingUrl: string | null;
  productionUrl: string | null;
  officeLabel: string | null;
  officeAddress: string | null;
  /** The owner's switch: does this project show when the owner is on-site? */
  showOnsite: boolean;
  /** The folders the viewer can open. */
  departments: Department[];
  milestones: Milestone[];
  team: TeamMember[];
  tickets: TicketSummary[];
}

/** Decrypts a text column; a missing value becomes an empty string. */
const plain = (value: string | null | undefined): string => decryptLoose(value) ?? "";
/** Same, but keeps "no value" as null. */
const plainOrNull = (value: string | null | undefined): string | null => decryptLoose(value);

// PostgREST types an embedded to-one relation as an object or an array
// depending on the client's generics; normalise either shape.
function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export const HIDDEN_PROBLEM_CODES = new Set(["GP-5", "ARQ-5", "RH-5"]);

export function isHiddenProblemCode(code: string | null | undefined): boolean {
  return Boolean(code && HIDDEN_PROBLEM_CODES.has(code.trim().toUpperCase()));
}

/**
 * Plan items flagged `is_hidden` in the database. Row-level security already hides
 * them from everyone but the owner; the owner's "view as client" preview needs the
 * same filter applied here, because the owner's reads are not restricted.
 */
async function flaggedMilestoneIds(supabase: SupabaseClient, projectId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from("project_milestones")
    .select("id")
    .eq("project_id", projectId)
    .eq("is_hidden", true);
  if (error) {
    console.warn(`[portal] hidden plan items unavailable: ${error.message}`);
    return new Set();
  }
  return new Set((data ?? []).map((row) => row.id as string));
}

export async function listProjects(
  supabase: SupabaseClient,
  opts?: { includeHidden?: boolean }
): Promise<ProjectSummary[]> {
  // One query per table for ALL projects (not one per project). Row-level
  // security limits each to what this person may see, so the numbers on a card
  // are the numbers they would find inside the project.
  const [projects, plan, tickets] = await Promise.all([
    supabase.from("projects").select("id,name,slug,status,organizations(name)"),
    supabase.from("project_milestones").select("project_id,status,code"),
    supabase.from("tickets").select("project_id,status"),
  ]);
  if (projects.error) throw new Error(`Failed to load projects: ${projects.error.message}`);
  // The counts are a convenience: if they can't be read, show the cards without them.
  if (plan.error) console.warn(`[portal] plan progress unavailable: ${plan.error.message}`);
  if (tickets.error) console.warn(`[portal] ticket counts unavailable: ${tickets.error.message}`);

  const includeHidden = opts?.includeHidden ?? false;
  const planByProject = new Map<string, { status: MilestoneStatus }[]>();
  for (const row of plan.error ? [] : (plan.data ?? [])) {
    if (!includeHidden && isHiddenProblemCode(plainOrNull((row as { code?: string | null }).code))) continue;
    planByProject.set(row.project_id, [...(planByProject.get(row.project_id) ?? []), { status: row.status }]);
  }
  const ticketsByProject = new Map<string, { open: number; review: number }>();
  for (const row of tickets.error ? [] : (tickets.data ?? [])) {
    const entry = ticketsByProject.get(row.project_id) ?? { open: 0, review: 0 };
    const bucket = ticketBucket(row.status);
    if (bucket === "open") entry.open++;
    if (bucket === "review") entry.review++;
    ticketsByProject.set(row.project_id, entry);
  }

  return (projects.data ?? [])
    .map((row) => ({
      id: row.id,
      name: plain(row.name),
      slug: row.slug,
      status: row.status,
      organization: plainOrNull(one<{ name: string }>(row.organizations as never)?.name),
      progress: milestoneProgress(planByProject.get(row.id) ?? []),
      open: ticketsByProject.get(row.id)?.open ?? 0,
      review: ticketsByProject.get(row.id)?.review ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Just enough of a project for pages that don't show its plan, tickets or team. */
export interface ProjectShell {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  /** The folders the viewer can open. */
  departments: Department[];
}

/** One request: the project row plus the folders the viewer can open (row-level security applies to both). */
export async function getProjectShell(supabase: SupabaseClient, slug: string): Promise<ProjectShell | null> {
  const { data: project, error } = await supabase
    .from("projects")
    .select("id,organization_id,name,slug,project_departments(departments(id,name))")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`Failed to load project: ${error.message}`);
  if (!project) return null;
  return {
    id: project.id,
    organizationId: project.organization_id,
    name: plain(project.name),
    slug: project.slug,
    departments: ((project.project_departments ?? []) as { departments: unknown }[])
      .map((row) => one<Department>(row.departments as never))
      .filter((d): d is Department => d !== null)
      .map((d) => ({ id: d.id, name: plain(d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * The weekdays (0 = Sunday ... 6 = Saturday) this project's office is open for visits. Monday to Friday when
 * nothing is stored or the office-days migration hasn't been applied yet, so nothing breaks before it is.
 */
export async function getOfficeWeekdays(supabase: SupabaseClient, projectId: string): Promise<number[]> {
  const { data, error } = await supabase.from("projects").select("office_weekdays").eq("id", projectId).maybeSingle();
  if (error) {
    if (!missingColumn(error.message)) console.warn(`[portal] office days unavailable: ${error.message}`);
    return normalizeOfficeDays(undefined);
  }
  return normalizeOfficeDays((data as { office_weekdays?: unknown } | null)?.office_weekdays);
}

/**
 * The general information of each team (area) of a project, by area id. Apart from the
 * problems: who the team is, what it works with, the suggested calendar. The database
 * returns only the areas the viewer can open. Empty (not an error) before the area-info
 * migration is applied, so the page still loads.
 */
export async function listAreaInfo(supabase: SupabaseClient, projectId: string): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("project_departments").select("department_id,overview").eq("project_id", projectId);
  if (error) {
    console.warn(`[portal] area information unavailable: ${error.message}`);
    return new Map();
  }
  const info = new Map<string, string>();
  for (const row of (data ?? []) as { department_id: string; overview: string | null }[]) {
    const text = plainOrNull(row.overview);
    if (text) info.set(row.department_id, text);
  }
  return info;
}

/** A project row with everything the project page shows, as one request returns it. */
interface ProjectDetailRow {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description: string | null;
  overview?: string | null;
  status: ProjectStatus;
  staging_url: string | null;
  production_url: string | null;
  office_label: string | null;
  office_address: string | null;
  show_onsite_presence?: boolean | null;
  organizations: unknown;
  project_departments: { departments: unknown }[] | null;
  project_milestones:
    | {
        id: string;
        title: string;
        description: string | null;
        status: MilestoneStatus;
        department_id: string | null;
        due_date: string | null;
        sort_order: number;
        code?: string | null;
        priority?: ProblemPriority;
        delivery?: string | null;
        summary?: string | null;
        waiting_for?: string | null;
      }[]
    | null;
  project_members:
    | {
        user_id: string;
        role: "lead" | "member";
        all_departments: boolean;
        profiles: unknown;
        project_member_departments: { department_id: string }[] | null;
      }[]
    | null;
  tickets:
    | {
        id: string;
        ticket_number: number;
        title: string;
        status: TicketStatus;
        priority: TicketPriority;
        category: TicketCategory;
        department_id: string | null;
        milestone_id: string | null;
        created_at: string;
        updated_at: string;
        created_by: string | null;
        profiles: unknown;
      }[]
    | null;
}

/**
 * Tickets loaded with a project, newest first. The counts, the queue and the
 * progress on the project page all come from these, so the page says so when a
 * project ever reaches the limit (see the tickets tab).
 */
export const PROJECT_TICKET_LIMIT = 1000;

const PROJECT_CORE =
  "id,organization_id,name,slug,description,status,staging_url,production_url,office_label,office_address,show_onsite_presence,organizations(name)," +
  "project_departments(departments(id,name))," +
  "project_members(user_id,role,all_departments,profiles(display_name,email),project_member_departments(department_id))," +
  "tickets(id,ticket_number,title,status,priority,category,department_id,milestone_id,created_at,updated_at,created_by,profiles!created_by(display_name))";

/**
 * Everything for the project page in ONE request: the project, its folders,
 * plan items, team (with their folders) and tickets (with who opened them) are
 * embedded through the foreign keys. Row-level security applies to every
 * embedded table exactly as it would to a separate query.
 */
export async function getProjectDetail(
  supabase: SupabaseClient,
  slug: string,
  opts?: { includeHidden?: boolean; asClient?: boolean }
): Promise<ProjectDetail | null> {
  const run = (extended: boolean, withWaiting = true) => {
    let milestoneCols = "id,title,description,status,department_id,due_date,sort_order";
    if (extended) {
      milestoneCols += ",code,priority,delivery,summary" + (withWaiting ? ",waiting_for" : "");
    }
    return supabase
      .from("projects")
      .select(
        PROJECT_CORE +
          (extended ? ",overview" : "") +
          `,project_milestones(${milestoneCols})`
      )
      .eq("slug", slug)
      .order("sort_order", { referencedTable: "project_milestones" })
      .order("due_date", { referencedTable: "project_milestones", nullsFirst: false })
      .order("created_at", { referencedTable: "tickets", ascending: false })
      .limit(PROJECT_TICKET_LIMIT, { referencedTable: "tickets" })
      .maybeSingle();
  };

  let { data, error } = await run(true, true);
  if (error) {
    // If waiting_for column hasn't been migrated yet, retry with the existing problem-details columns
    ({ data, error } = await run(true, false));
  }
  // Before the problem-details migration the newer columns don't exist: the rest of the page still loads.
  if (error) {
    console.warn(`[portal] plan-item details unavailable: ${error.message}`);
    ({ data, error } = await run(false, false));
  }
  if (error) throw new Error(`Failed to load project: ${error.message}`);
  const project = data as unknown as ProjectDetailRow | null;
  if (!project) return null;
  const flagged = opts?.asClient ? await flaggedMilestoneIds(supabase, project.id) : new Set<string>();

  return {
    id: project.id,
    organizationId: project.organization_id,
    name: plain(project.name),
    slug: project.slug,
    description: plainOrNull(project.description),
    overview: plainOrNull(project.overview),
    status: project.status,
    organization: plainOrNull(one<{ name: string }>(project.organizations as never)?.name),
    stagingUrl: plainOrNull(project.staging_url),
    productionUrl: plainOrNull(project.production_url),
    officeLabel: plainOrNull(project.office_label),
    officeAddress: plainOrNull(project.office_address),
    showOnsite: project.show_onsite_presence ?? true,
    departments: (project.project_departments ?? [])
      .map((row) => one<Department>(row.departments as never))
      .filter((d): d is Department => d !== null)
      .map((d) => ({ id: d.id, name: plain(d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    milestones: (project.project_milestones ?? [])
      .map((m) => ({
        id: m.id,
        title: plain(m.title),
        description: plainOrNull(m.description),
        status: m.status,
        departmentId: m.department_id,
        dueDate: m.due_date,
        sortOrder: m.sort_order,
        code: plainOrNull(m.code),
        priority: m.priority ?? "medium",
        delivery: plainOrNull(m.delivery),
        summary: plainOrNull(m.summary),
        waitingFor: plainOrNull(m.waiting_for),
      }))
      .filter((m) => ((opts?.includeHidden ?? false) || !isHiddenProblemCode(m.code)) && !flagged.has(m.id)),
    team: (project.project_members ?? []).map((m) => {
      const profile = one<{ display_name: string; email?: string }>(m.profiles as never);
      return {
        userId: m.user_id,
        name: plainOrNull(profile?.display_name) ?? "—",
        email: plainOrNull(profile?.email) ?? "",
        role: m.role,
        allDepartments: m.all_departments,
        departmentIds: (m.project_member_departments ?? []).map((row) => row.department_id),
      };
    }),
    tickets: (project.tickets ?? []).map((t) => ({
      id: t.id,
      number: t.ticket_number,
      title: plain(t.title),
      status: t.status,
      priority: t.priority,
      category: t.category,
      departmentId: t.department_id,
      milestoneId: t.milestone_id,
      createdAt: t.created_at,
      updatedAt: t.updated_at ?? t.created_at,
      createdByName: plainOrNull(one<{ display_name: string }>(t.profiles as never)?.display_name),
      createdById: t.created_by,
    })),
  };
}

/**
 * The time zone the person chose, for showing dates and times. Cached for the
 * request, so every part of a page that needs it asks the database once. A missing
 * or broken value is the default zone, never an error.
 */
export const getMyTimeZone = cache(async (supabase: SupabaseClient, userId: string): Promise<string> => {
  const { data } = await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle();
  return timeZoneOrDefault((data as { timezone?: string } | null)?.timezone);
});

export interface MyPreferences extends NotificationPreferences {
  timeZone: string;
  language: Language | null;
}

/**
 * Everything on the Settings page. The newer columns come from migrations that may
 * not have been run yet; then those settings simply show their defaults.
 */
export async function getMyPreferences(supabase: SupabaseClient, userId: string): Promise<MyPreferences> {
  const columns = [
    "timezone,locale,notify_email,notify_fix_ready,notify_replies",
    "timezone,notify_email",
    "timezone",
  ];
  for (const select of columns) {
    const { data, error } = await supabase.from("profiles").select(select).eq("id", userId).maybeSingle();
    if (error) continue;
    const row = data as unknown as { timezone?: string; locale?: string | null } | null;
    return {
      timeZone: timeZoneOrDefault(row?.timezone),
      language: parseLanguage(row?.locale),
      ...notificationPreferencesFrom(data as never),
    };
  }
  return { timeZone: timeZoneOrDefault(null), language: null, ...notificationPreferencesFrom(null) };
}

/** The longer texts a search also looks in, by ticket / problem id. Each is labelled with where it came from. */
export interface SearchText {
  tickets: Map<string, { source: string; text: string }[]>;
  problems: Map<string, { source: string; text: string }[]>;
}

const SEARCH_TICKET_LIMIT = 500;
const SEARCH_COMMENTS_PER_TICKET = 20;

/**
 * Descriptions and comments of the project's tickets and the action plan of its
 * problems. Read only when someone searches (they are long and encrypted, so the
 * project page does not carry them). Row-level security applies as always: a
 * person only gets the text of what they may open, and a client never gets the
 * owner's internal notes.
 */
export async function getSearchText(supabase: SupabaseClient, projectId: string): Promise<SearchText> {
  const [tickets, problems] = await Promise.all([
    supabase
      .from("tickets")
      .select("id,description,ticket_comments(message)")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(SEARCH_TICKET_LIMIT)
      .limit(SEARCH_COMMENTS_PER_TICKET, { referencedTable: "ticket_comments" }),
    // Own query so a database without the problem-details migration still searches the rest.
    supabase.from("project_milestones").select("id,solution").eq("project_id", projectId),
  ]);
  if (tickets.error) console.warn(`[portal] ticket text unavailable for search: ${tickets.error.message}`);
  if (problems.error) console.warn(`[portal] action plans unavailable for search: ${problems.error.message}`);

  const result: SearchText = { tickets: new Map(), problems: new Map() };
  for (const row of (tickets.data ?? []) as unknown as { id: string; description: string | null; ticket_comments: { message: string }[] | null }[]) {
    const texts: { source: string; text: string }[] = [];
    const description = plainOrNull(row.description);
    if (description) texts.push({ source: "description", text: description });
    for (const comment of row.ticket_comments ?? []) {
      const message = plainOrNull(comment.message);
      if (message) texts.push({ source: "comment", text: message });
    }
    result.tickets.set(row.id, texts);
  }
  for (const row of (problems.data ?? []) as unknown as { id: string; solution?: string | null }[]) {
    const solution = plainOrNull(row.solution);
    if (solution) result.problems.set(row.id, [{ source: "plan", text: solution }]);
  }
  return result;
}

export interface ProjectAccess {
  /** Directly on this project's team. */
  isMember: boolean;
  /** Their role on the team, or null if they are not directly on it. */
  role: "lead" | "member" | null;
  allDepartments: boolean;
  departmentIds: string[];
  /** Company-wide access held by the viewer for this project's company, if any. */
  orgLevel: OrgAccessLevel | null;
}

/**
 * What the viewer's own access to a project looks like. Used only to decide
 * what to SHOW (hide "New ticket" from a view-only executive, lock a folder
 * picker). It is never the security check — the database refuses a forbidden
 * write regardless of what the page showed.
 */
export async function getProjectAccess(
  supabase: SupabaseClient,
  userId: string,
  projectId: string,
  organizationId: string
): Promise<ProjectAccess> {
  const [member, folders, org] = await Promise.all([
    supabase.from("project_members").select("role,all_departments").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
    supabase.from("project_member_departments").select("department_id").eq("project_id", projectId).eq("user_id", userId),
    supabase.from("organization_members").select("access_level").eq("organization_id", organizationId).eq("user_id", userId).maybeSingle(),
  ]);
  return {
    isMember: Boolean(member.data),
    role: (member.data?.role as "lead" | "member" | undefined) ?? null,
    allDepartments: Boolean(member.data?.all_departments),
    departmentIds: (folders.data ?? []).map((row) => row.department_id),
    orgLevel: (org.data?.access_level as OrgAccessLevel | undefined) ?? null,
  };
}

/**
 * Who may open the project log and the activity feeds: the owner, company-wide
 * executives and team leads. Regular members see their own tickets and
 * deliverables, not an audit trail of everyone's activity. The database applies
 * the same rule to the events themselves (project_events_read); this only
 * decides whether to OFFER the page.
 */
export function canViewProjectLog(access: ProjectAccess, isAdmin: boolean): boolean {
  return isAdmin || access.orgLevel !== null || access.role === "lead";
}

/** Can this person open tickets / comment in the given folder (null = project-wide)? */
export function canWriteIn(access: ProjectAccess, isAdmin: boolean, departmentId: string | null): boolean {
  if (isAdmin || access.orgLevel === "full") return true;
  if (!access.isMember) return false;
  return departmentId === null || access.allDepartments || access.departmentIds.includes(departmentId);
}

/** The folders a person may open tickets in (project-wide is always allowed to members). */
export function writableDepartments(access: ProjectAccess, isAdmin: boolean, folders: Department[]): Department[] {
  if (isAdmin || access.orgLevel === "full" || access.allDepartments) return folders;
  return folders.filter((d) => access.departmentIds.includes(d.id));
}

export function canOpenTickets(access: ProjectAccess, isAdmin: boolean): boolean {
  return isAdmin || access.orgLevel === "full" || access.isMember;
}

export interface AttachmentInfo {
  id: string;
  /** null = attached to the ticket itself; otherwise the comment it belongs to. */
  commentId: string | null;
  name: string;
  mime: string;
  size: number;
  /** Safe to display as a thumbnail (never SVG). */
  isImage: boolean;
}

export interface TicketComment {
  id: string;
  message: string;
  internal: boolean;
  authorName: string;
  createdAt: string;
}

export interface TicketDetail {
  id: string;
  number: number;
  title: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  category: TicketCategory;
  environment: TicketEnvironment;
  affectedUrl: string | null;
  departmentId: string | null;
  departmentName: string | null;
  /** Title of the plan item this ticket is about, if any. */
  planItem: string | null;
  planItemId: string | null;
  planItemCode: string | null;
  attachments: AttachmentInfo[];
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
  project: { id: string; organizationId: string; name: string; slug: string; showOnsite: boolean };
  comments: TicketComment[];
}

export async function getTicketDetail(supabase: SupabaseClient, id: string): Promise<TicketDetail | null> {
  const { data: ticket, error } = await supabase
    .from("tickets")
    .select(
      "id,ticket_number,title,description,status,priority,category,environment,affected_url,department_id,milestone_id,created_at,updated_at,created_by,projects(id,organization_id,name,slug,show_onsite_presence)"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load ticket: ${error.message}`);
  if (!ticket) return null;

  const [comments, department, author, planItem, files, planCode] = await Promise.all([
    supabase
      .from("ticket_comments")
      .select("id,message,is_internal,created_at,profiles(display_name)")
      .eq("ticket_id", ticket.id)
      .order("created_at"),
    ticket.department_id
      ? supabase.from("departments").select("name").eq("id", ticket.department_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ticket.created_by
      ? supabase.from("profiles").select("display_name").eq("id", ticket.created_by).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    ticket.milestone_id
      ? supabase.from("project_milestones").select("title").eq("id", ticket.milestone_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("ticket_attachments")
      .select("id,comment_id,file_name,mime_type,size_bytes")
      .eq("ticket_id", ticket.id)
      .order("created_at"),
    // Separate from the title so it still works before the problem-details migration.
    ticket.milestone_id
      ? supabase.from("project_milestones").select("code").eq("id", ticket.milestone_id).maybeSingle()
      : Promise.resolve({ data: null as { code: string | null } | null, error: null }),
  ]);
  if (comments.error) throw new Error(`Failed to load comments: ${comments.error.message}`);
  // A problem loading files must not take the whole ticket down: log it, show the ticket without them.
  if (files.error) console.error(`[portal] could not load attachments for ticket ${ticket.id}: ${files.error.message}`);

  const project = one<{ id: string; organization_id: string; name: string; slug: string; show_onsite_presence?: boolean | null }>(ticket.projects as never);
  if (!project) return null;

  return {
    id: ticket.id,
    number: ticket.ticket_number,
    title: plain(ticket.title),
    description: plain(ticket.description),
    status: ticket.status,
    priority: ticket.priority,
    category: ticket.category,
    environment: ticket.environment,
    affectedUrl: plainOrNull(ticket.affected_url),
    departmentId: ticket.department_id,
    departmentName: plainOrNull((department.data as { name: string } | null)?.name),
    createdAt: ticket.created_at,
    updatedAt: ticket.updated_at ?? ticket.created_at,
    createdByName: plainOrNull((author.data as { display_name: string } | null)?.display_name),
    planItem: plainOrNull((planItem.data as { title: string } | null)?.title),
    planItemId: ticket.milestone_id,
    planItemCode: plainOrNull(planCode.data?.code),
    attachments: (files.data ?? []).map((row) => {
      const mime = plain(row.mime_type);
      return {
        id: row.id,
        commentId: row.comment_id,
        name: plain(row.file_name) || "file",
        mime,
        size: row.size_bytes,
        isImage: INLINE_TYPES.has(mime),
      };
    }),
    project: {
      id: project.id,
      organizationId: project.organization_id,
      name: plain(project.name),
      slug: project.slug,
      showOnsite: project.show_onsite_presence ?? true,
    },
    comments: (comments.data ?? []).map((c) => ({
      id: c.id,
      message: plain(c.message),
      internal: c.is_internal,
      authorName: plainOrNull(one<{ display_name: string }>(c.profiles as never)?.display_name) ?? "—",
      createdAt: c.created_at,
    })),
  };
}

// ---------------------------------------------------------------- owner view

export interface CompanyAccessEntry {
  userId: string;
  name: string;
  email: string;
  level: OrgAccessLevel;
  /** The extra "can see costs" switch (people with level "full" always can). */
  canViewCosts: boolean;
  /** Login tracking: whether the person has ever signed in / set their password. */
  hasLoggedIn?: boolean;
  lastSignInAt?: string | null;
}

/** Owner view: who has been given the "can see costs" switch on this project. */
export async function listProjectCostFlags(supabase: SupabaseClient, projectId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("project_members")
    .select("user_id")
    .eq("project_id", projectId)
    .eq("can_view_costs", true);
  if (error) {
    console.warn(`[portal] cost access unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((row) => row.user_id as string);
}

/** Owner: the single plan items shared with each person (userId -> milestone ids). Empty until the item-access migration is applied. */
export async function listMemberItemGrants(supabase: SupabaseClient, projectId: string): Promise<Record<string, string[]>> {
  const { data, error } = await supabase.from("project_member_milestones").select("user_id,milestone_id").eq("project_id", projectId);
  if (error) {
    console.warn(`[portal] item access unavailable: ${error.message}`);
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const row of data ?? []) (out[row.user_id as string] ??= []).push(row.milestone_id as string);
  return out;
}

/** Everyone with company-wide access to a company. Only the owner can read these rows. */
export async function listCompanyAccess(supabase: SupabaseClient, organizationId: string): Promise<CompanyAccessEntry[]> {
  const [{ data, error }, flagged] = await Promise.all([
    supabase.from("organization_members").select("user_id,access_level,profiles(display_name,email)").eq("organization_id", organizationId),
    // Separate so the screen still loads before the problem-details migration.
    supabase.from("organization_members").select("user_id").eq("organization_id", organizationId).eq("can_view_costs", true),
  ]);
  if (error) throw new Error(`Failed to load company access: ${error.message}`);
  const costUsers = new Set((flagged.error ? [] : (flagged.data ?? [])).map((row) => row.user_id as string));
  return (data ?? [])
    .map((row) => {
      const profile = one<{ display_name: string; email: string }>(row.profiles as never);
      return {
        userId: row.user_id,
        name: plainOrNull(profile?.display_name) ?? "—",
        email: plain(profile?.email),
        level: row.access_level as OrgAccessLevel,
        canViewCosts: costUsers.has(row.user_id),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------- problems

export interface ProblemDetail {
  id: string;
  title: string;
  description: string | null;
  status: MilestoneStatus;
  departmentId: string | null;
  dueDate: string | null;
  code: string | null;
  priority: ProblemPriority;
  delivery: string | null;
  summary: string | null;
  waitingFor: string | null;
  /** The action plan, Markdown. */
  solution: string | null;
  resources: ResourceLink[];
  /**
   * Cost information. Null whenever the database didn't hand it over — either
   * there is none, or this viewer isn't allowed to see costs (the two look
   * the same on purpose).
   */
  cost: string | null;
  tickets: TicketSummary[];
}

export async function getProblem(
  supabase: SupabaseClient,
  projectId: string,
  milestoneId: string,
  opts?: { includeHidden?: boolean; asClient?: boolean }
): Promise<ProblemDetail | null> {
  // All four only need the ids we already have, so they run together. If the
  // item turns out not to exist (or isn't visible), the rest is simply discarded.
  const [itemResult, details, cost, tickets] = await Promise.all([
    supabase
      .from("project_milestones")
      .select("id,title,description,status,department_id,due_date")
      .eq("id", milestoneId)
      .eq("project_id", projectId)
      .maybeSingle(),
    // Own query so a database without the problem-details migration still serves the item.
    (async () => {
      const full = await supabase
        .from("project_milestones")
        .select("code,priority,delivery,summary,solution,resources,waiting_for")
        .eq("id", milestoneId)
        .eq("project_id", projectId)
        .maybeSingle();
      if (!full.error) return full;
      return supabase
        .from("project_milestones")
        .select("code,priority,delivery,summary,solution,resources")
        .eq("id", milestoneId)
        .eq("project_id", projectId)
        .maybeSingle();
    })(),
    supabase.from("problem_costs").select("cost_note").eq("milestone_id", milestoneId).maybeSingle(),
    supabase
      .from("tickets")
      .select("id,ticket_number,title,status,priority,category,department_id,milestone_id,created_at,updated_at,created_by,profiles!created_by(display_name)")
      .eq("project_id", projectId)
      .eq("milestone_id", milestoneId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  if (itemResult.error) throw new Error(`Failed to load plan item: ${itemResult.error.message}`);
  const item = itemResult.data;
  if (!item) return null;
  if (tickets.error) throw new Error(`Failed to load tickets: ${tickets.error.message}`);
  if (details.error) console.warn(`[portal] plan-item details unavailable: ${details.error.message}`);
  if (cost.error) console.warn(`[portal] costs unavailable: ${cost.error.message}`);

  const extra = (details.data ?? null) as {
    code: string | null;
    priority: ProblemPriority;
    delivery: string | null;
    summary: string | null;
    solution: string | null;
    resources: string | null;
    waiting_for?: string | null;
  } | null;
  const code = plainOrNull(extra?.code);
  if (!(opts?.includeHidden ?? false) && isHiddenProblemCode(code)) return null;
  if (opts?.asClient && (await flaggedMilestoneIds(supabase, projectId)).has(milestoneId)) return null;

  return {
    id: item.id,
    title: plain(item.title),
    description: plainOrNull(item.description),
    status: item.status,
    departmentId: item.department_id,
    dueDate: item.due_date,
    code: plainOrNull(extra?.code),
    priority: extra?.priority ?? "medium",
    delivery: plainOrNull(extra?.delivery),
    summary: plainOrNull(extra?.summary),
    waitingFor: plainOrNull(extra?.waiting_for),
    solution: plainOrNull(extra?.solution),
    resources: parseResources(plainOrNull(extra?.resources)),
    cost: plainOrNull((cost.data as { cost_note: string } | null)?.cost_note),
    tickets: (tickets.data ?? []).map((t) => ({
      id: t.id,
      number: t.ticket_number,
      title: plain(t.title),
      status: t.status,
      priority: t.priority,
      category: t.category,
      departmentId: t.department_id,
      milestoneId: t.milestone_id,
      createdAt: t.created_at,
      updatedAt: t.updated_at ?? t.created_at,
      createdByName: plainOrNull(one<{ display_name: string }>(t.profiles as never)?.display_name),
      createdById: t.created_by,
    })),
  };
}

// ------------------------------------------------------------------------ log

export interface LogEntry extends LogEvent {
  departmentId: string | null;
  ticketNumber: number | null;
  ticketTitle: string | null;
  problemCode: string | null;
  problemTitle: string | null;
  /** Null when the viewer can't see who did it. */
  actorName: string | null;
}

/**
 * Newest-first events for a project, optionally limited to [from, to) (epoch
 * ms). Row-level security already limits them to the viewer's folders. The
 * titles come from the tickets / plan items, which are fetched separately so
 * the log itself never holds readable text.
 */
export async function getProjectEvents(
  supabase: SupabaseClient,
  projectId: string,
  range: { from: number; to: number } | null,
  limit = 500,
  /** Narrow in the database (not after the fact) so a busy project can't push an item's own history past the limit. */
  only: { milestoneId?: string; ticketId?: string; excludeKind?: LogEvent["kind"] } = {}
): Promise<LogEntry[]> {
  // The ticket, plan item and person behind each event come along in the same
  // request (embedded through the foreign keys), so there are no follow-up
  // lookups and no long id lists in the URL. Row-level security applies to the
  // embedded rows too: anything the viewer can't see comes back as null.
  const run = (itemColumns: string, withOwner: boolean) => {
    let query = supabase
      .from("project_events")
      .select(
        `id,kind,ticket_id,milestone_id,department_id,from_status,to_status,actor_id,created_at${withOwner ? ",by_owner" : ""},tickets(ticket_number,title),project_milestones(${itemColumns}),profiles(display_name)`
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (only.milestoneId) query = query.eq("milestone_id", only.milestoneId);
    if (only.ticketId) query = query.eq("ticket_id", only.ticketId);
    if (only.excludeKind) query = query.neq("kind", only.excludeKind);
    if (range) query = query.gte("created_at", new Date(range.from).toISOString()).lt("created_at", new Date(range.to).toISOString());
    return query;
  };

  // A database that hasn't had the newer migrations yet lacks `code` (problem details)
  // and/or `by_owner` (leader logs): fall back to what it has instead of failing.
  let data: unknown[] | null = null;
  let error: { message: string } | null = null;
  for (const [itemColumns, withOwner] of [["title,code", true], ["title", true], ["title,code", false], ["title", false]] as const) {
    ({ data, error } = await run(itemColumns, withOwner));
    if (!error) break;
  }
  if (error) {
    // Before the log migration the table doesn't exist: show an empty log rather than an error page.
    console.warn(`[portal] project log unavailable: ${error.message}`);
    return [];
  }
  // The column list is built at runtime, so the client can't infer the row type.
  const rows = (data ?? []) as unknown as {
    id: string;
    kind: LogEvent["kind"];
    ticket_id: string | null;
    milestone_id: string | null;
    department_id: string | null;
    from_status: LogEvent["fromStatus"];
    to_status: LogEvent["toStatus"];
    actor_id: string | null;
    created_at: string;
    by_owner?: boolean;
    tickets: unknown;
    project_milestones: unknown;
    profiles: unknown;
  }[];

  return rows.map((r) => {
    const ticket = one<{ ticket_number: number; title: string }>(r.tickets as never);
    const item = one<{ title: string; code?: string | null }>(r.project_milestones as never);
    const actor = one<{ display_name: string }>(r.profiles as never);
    return {
      id: r.id,
      kind: r.kind,
      ticketId: r.ticket_id,
      milestoneId: r.milestone_id,
      departmentId: r.department_id,
      fromStatus: r.from_status,
      toStatus: r.to_status,
      actorId: r.actor_id,
      createdAt: r.created_at,
      byOwner: r.by_owner === true,
      ticketNumber: ticket ? ticket.ticket_number : null,
      ticketTitle: ticket ? plain(ticket.title) : null,
      problemCode: plainOrNull(item?.code),
      problemTitle: item ? plain(item.title) : null,
      actorName: plainOrNull(actor?.display_name),
    };
  });
}

/**
 * Plan items that have a cost note, for the small "Cost" marker on the plan. Only
 * the ids are read (never the note itself), and the database returns rows only to
 * people allowed to see costs, so for everyone else this is simply empty.
 */
export async function listCostMilestoneIds(supabase: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await supabase.from("problem_costs").select("milestone_id");
  if (error) {
    // Before the problem-details migration the table doesn't exist: no markers, no error page.
    console.warn(`[portal] costs unavailable: ${error.message}`);
    return new Set();
  }
  return new Set((data ?? []).map((row) => row.milestone_id as string));
}

export interface SharedFile {
  id: string;
  name: string;
  label: string | null;
  sizeBytes: number;
  departmentId: string | null;
}

/**
 * Shared downloads (installers, deliverables) this person may see. Row-level
 * security decides: project-wide files reach every member, team files only
 * people with that team's folder. `milestoneId` = files for one problem;
 * null = project and team files that aren't tied to a problem.
 * Returns [] if the files migration hasn't been run yet.
 */
export async function listSharedFiles(supabase: SupabaseClient, projectId: string, milestoneId: string | null): Promise<SharedFile[]> {
  let query = supabase.from("project_files").select("id,file_name,label,size_bytes,department_id").eq("project_id", projectId);
  query = milestoneId ? query.eq("milestone_id", milestoneId) : query.is("milestone_id", null);
  const { data, error } = await query.order("created_at", { ascending: true }).limit(100);
  if (error) {
    console.warn(`[portal] shared files unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((f) => ({
    id: f.id,
    name: decryptLoose(f.file_name) ?? "file",
    label: decryptLoose(f.label),
    sizeBytes: Number(f.size_bytes),
    departmentId: f.department_id,
  }));
}
