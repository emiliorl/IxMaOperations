import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptLoose } from "@/lib/field-crypto";
import { parseTexts, parseTools, storedMeasures, type FollowupAnswers, type FollowupStage } from "./followup";

/** Reads for the follow-up check-ins. Row-level security decides what comes back: a person gets their own, the owner gets all. */

export interface MyFollowup {
  milestoneId: string;
  round: number;
  stage: FollowupStage;
  createdAt: string;
}

/** What this person has already sent on a project (so the list can say "answered" and the next round is clear). */
export async function listMyFollowups(supabase: SupabaseClient, projectId: string, userId: string): Promise<MyFollowup[]> {
  const { data, error } = await supabase
    .from("problem_followups")
    .select("milestone_id,round,stage,created_at")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    // Before the follow-up migration the table does not exist: the list still opens, with nothing answered.
    console.warn(`[portal] follow-ups unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((r) => ({
    milestoneId: r.milestone_id as string,
    round: r.round as number,
    stage: r.stage as FollowupStage,
    createdAt: r.created_at as string,
  }));
}

export interface FollowupRow extends Omit<FollowupAnswers, "texts" | "measures" | "tools"> {
  /** Raw reported values; filter with parseReported against the problem's measures before using. */
  measures: unknown;
  tools: FollowupAnswers["tools"];
  id: string;
  milestoneId: string;
  userId: string;
  userName: string;
  round: number;
  createdAt: string;
  texts: FollowupAnswers["texts"];
}

/** Every check-in on a project, newest first. Only the owner's session receives rows from other people. */
export async function listProjectFollowups(supabase: SupabaseClient, projectId: string): Promise<FollowupRow[]> {
  const { data, error } = await supabase
    .from("problem_followups")
    .select(
      "id,milestone_id,user_id,round,stage,usage,ease,hours_saved,errors_level,errors_count,satisfaction,expectation,feedback,created_at,profiles!user_id(display_name)"
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) {
    console.warn(`[portal] follow-ups unavailable: ${error.message}`);
    return [];
  }
  return (data ?? []).map((r) => {
    const profile = Array.isArray(r.profiles) ? r.profiles[0] : r.profiles;
    return {
      id: r.id as string,
      milestoneId: r.milestone_id as string,
      userId: r.user_id as string,
      userName: decryptLoose((profile as { display_name?: string } | null)?.display_name) ?? "—",
      round: r.round as number,
      createdAt: r.created_at as string,
      stage: r.stage as FollowupStage,
      usage: r.usage as FollowupAnswers["usage"],
      ease: r.ease as number | null,
      hoursSaved: r.hours_saved === null ? null : Number(r.hours_saved),
      errorsLevel: r.errors_level as FollowupAnswers["errorsLevel"],
      errorsCount: r.errors_count as number | null,
      satisfaction: r.satisfaction as number | null,
      expectation: r.expectation as FollowupAnswers["expectation"],
      texts: parseTexts(decryptLoose(r.feedback as string | null)),
      measures: storedMeasures(decryptLoose(r.feedback as string | null)),
      tools: parseTools(decryptLoose(r.feedback as string | null)),
    };
  });
}
