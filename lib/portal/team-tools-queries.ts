import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptLoose } from "@/lib/field-crypto";
import { parseNeeds, type NeedsDetails } from "./team-needs";
import { parseDetails, type ToolDetails, type ToolKindChoice, type ToolPlan, type ToolState } from "./team-tools";

/** Reads for the AI-tools form. Row-level security decides what comes back: a person gets their own, the owner gets all. */

export interface ToolRow extends ToolDetails {
  id: string;
  userId: string;
  userName: string;
  departmentId: string | null;
  state: ToolState;
  kind: ToolKindChoice;
  plan: ToolPlan;
  createdAt: string;
}

export async function listTeamTools(supabase: SupabaseClient, projectId: string, opts?: { userId?: string }): Promise<ToolRow[]> {
  let query = supabase
    .from("team_tools")
    .select("id,user_id,department_id,state,kind,plan,details,created_at,profiles!user_id(display_name)")
    .eq("project_id", projectId);
  if (opts?.userId) query = query.eq("user_id", opts.userId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(1000);
  if (error) {
    // Before the team-tools migration the table does not exist: the form still opens, with nothing listed.
    console.warn(`[portal] team tools unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((r) => {
    const profile = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
    return {
      ...parseDetails(decryptLoose(r.details as string | null)),
      id: r.id as string,
      userId: r.user_id as string,
      userName: decryptLoose((profile as { display_name?: string } | null)?.display_name) ?? "—",
      departmentId: (r.department_id as string | null) ?? null,
      state: r.state as ToolState,
      kind: r.kind as ToolKindChoice,
      plan: r.plan as ToolPlan,
      createdAt: r.created_at as string,
    };
  });
}

export interface NeedsRow extends NeedsDetails {
  id: string;
  userId: string;
  userName: string;
  departmentId: string | null;
  comfort: number | null;
  createdAt: string;
}

/** The team questions people answered. Row-level security: a person gets their own, the owner gets all. */
export async function listTeamNeeds(supabase: SupabaseClient, projectId: string, opts?: { userId?: string }): Promise<NeedsRow[]> {
  let query = supabase.from("team_needs").select("id,user_id,department_id,comfort,details,created_at,profiles!user_id(display_name)").eq("project_id", projectId);
  if (opts?.userId) query = query.eq("user_id", opts.userId);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(500);
  if (error) {
    // Before the team-needs migration the table does not exist: the form still opens.
    console.warn(`[portal] team needs unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((r) => {
    const profile = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
    return {
      ...parseNeeds(decryptLoose(r.details as string | null)),
      id: r.id as string,
      userId: r.user_id as string,
      userName: decryptLoose((profile as { display_name?: string } | null)?.display_name) ?? "—",
      departmentId: (r.department_id as string | null) ?? null,
      comfort: (r.comfort as number | null) ?? null,
      createdAt: r.created_at as string,
    };
  });
}
