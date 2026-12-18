"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { hasLocale } from "next-intl";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { blindIndex, decryptLoose, encryptField, encryptOptional } from "@/lib/field-crypto";
import { requireUser } from "@/lib/portal/auth";
import { prepareFiles, type FileProblem } from "@/lib/portal/attachments";
import { alertOwner, notifyTicketPerson } from "@/lib/portal/notify-send";
import { parseLanguage } from "@/lib/portal/preferences";
import { DEFAULT_AVAILABILITY } from "@/lib/availability-config";
import { localDate } from "@/lib/tz";
import { askAboutProblem, cleanAnswers, followupRowInput, hasAnyAnswer, readMeasureFields, storedFeedback } from "@/lib/portal/followup";
import { parseGroupScope } from "@/lib/portal/solution-groups";
import { toolKind, toolOptions } from "@/lib/portal/tools";
import { readToolRows, storedDetails } from "@/lib/portal/team-tools";
import { readNeeds, storedNeeds } from "@/lib/portal/team-needs";
import { measuresFor } from "@/lib/portal/measures";
import { isActiveTicket } from "@/lib/portal/plan";
import { validateNewPassword } from "@/lib/portal/password";
import { createPortalAccount, inviteLinkFor, sendInviteEmailFor, sendPasswordResetEmail } from "@/lib/portal/people";
import { saveAttachments } from "@/lib/portal/save-attachments";
import { putProjectFile, projectFilePath, removeProjectFile } from "@/lib/portal/storage";
import { sanitizeFileName } from "@/lib/portal/attachments";
import { serializeResources } from "@/lib/portal/plan";
import { resolveTicketFolder, resolveTicketTitle } from "@/lib/portal/ticket-title";
import { canRemoveFactor, normalizeCode, ownerTwoStepRequired, verifiedTotpCount } from "@/lib/portal/mfa";
import { isOfficeDay, officeDaysFromForm } from "@/lib/portal/office-days";
import { getOfficeWeekdays } from "@/lib/portal/queries";
import { cancelProjectMeeting } from "@/lib/portal/project-meetings";
import {
  cancelMeetingInput,
  commentInput,
  companyAccessInput,
  confirmFixedInput,
  loginInput,
  memberAccessInput,
  milestoneStatusInput,
  onsitePresenceInput,
  onsiteVisitInput,
  removeOnsiteVisitInput,
  removeCompanyAccessInput,
  removeMemberInput,
  resetRequestInput,
  removeSharedFileInput,
  problemEditInput,
  sharedFileInput,
  reopenTicketInput,
  settingsInput,
  ticketInput,
  ticketStatusInput,
  twoStepCodeInput,
  twoStepConfirmInput,
  twoStepRemoveInput,
} from "@/lib/portal/schemas";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { OUTGOING_URL } from "@/lib/site-url";
import { createSupabaseServer, supabaseConfigured } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase-admin";

/**
 * Every portal write goes through here, on the SIGNED-IN USER's Supabase
 * client, so row-level security is the authority (an action can ask for
 * something the database will refuse, and the database wins). Each action
 * re-verifies the user itself, validates input with zod, and never trusts a
 * value from the browser — including the locale and the project slug, which
 * are re-checked before being used in a redirect.
 */

export type ActionError =
  | "invalid"
  | "rate"
  | "unavailable"
  | "denied"
  | "closed"
  | "generic"
  | "files_too_many"
  | "files_too_big"
  | "files_bad_type";
export interface FormState {
  error?: ActionError;
  /** The change was saved (status forms use this to refresh the page's data). */
  ok?: boolean;
}

const RLS_VIOLATION = "42501";
const FOREIGN_KEY_VIOLATION = "23503";
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;

const pickLocale = (value: FormDataEntryValue | null) =>
  typeof value === "string" && hasLocale(routing.locales, value) ? value : routing.defaultLocale;
const text = (formData: FormData, key: string) => {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
};

/** The non-empty files a form submitted (an untouched file input sends one empty, nameless file). */
function uploadedFiles(formData: FormData): File[] {
  return formData.getAll("files").filter((value): value is File => typeof value !== "string" && value.size > 0);
}

const fileError = (problem: FileProblem): ActionError =>
  problem === "too_many" ? "files_too_many" : problem === "too_big" ? "files_too_big" : "files_bad_type";

function classify(error: { code?: string }): ActionError {
  if (error.code === RLS_VIOLATION) return "denied";
  if (error.code === FOREIGN_KEY_VIOLATION) return "invalid";
  return "generic";
}

// ---------------------------------------------------------------- sign in/out

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const parsed = loginInput.safeParse({ email: text(formData, "email"), password: text(formData, "password") });
  if (!parsed.success) return { error: "invalid" };
  if (!supabaseConfigured()) return { error: "unavailable" };

  // Throttle by network address AND by account, so guessing one person's
  // password can't be spread across many addresses. Fails closed in production.
  const ip = clientIpFromHeaders(await headers());
  const [byIp, byEmail] = await Promise.all([
    checkRateLimit("portal-login", ip, 10, 600, { failClosed: true }),
    checkRateLimit("portal-login-email", parsed.data.email.toLowerCase(), 8, 900, { failClosed: true }),
  ]);
  if (!byIp.allowed || !byEmail.allowed) return { error: "rate" };

  const supabase = await createSupabaseServer();
  const { data: signedIn, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // The same message for "no such user" and "wrong password": no account enumeration.
    return { error: error.status && error.status >= 500 ? "unavailable" : "invalid" };
  }
  // Open the portal in the language the person chose (Settings, or the menu); before they have, in the one they signed in with.
  const { data: mine } = await supabase.from("profiles").select("locale").eq("id", signedIn.user.id).maybeSingle();
  redirect({ href: "/portal", locale: parseLanguage((mine as { locale?: string } | null)?.locale) ?? locale });
  return {};
}

export interface ResetRequestState {
  error?: "invalid" | "rate" | "unavailable";
  /** The request was accepted. Shown whether or not the address has an account. */
  sent?: boolean;
}

/** "Forgot password": emails a one-time reset link. The answer never reveals whether the address has an account. */
export async function requestPasswordReset(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  const locale = pickLocale(formData.get("locale"));
  const parsed = resetRequestInput.safeParse({ email: text(formData, "email") });
  if (!parsed.success) return { error: "invalid" };
  if (!supabaseConfigured()) return { error: "unavailable" };

  const ip = clientIpFromHeaders(await headers());
  const [byIp, byEmail] = await Promise.all([
    checkRateLimit("portal-reset", ip, 5, 3600, { failClosed: true }),
    checkRateLimit("portal-reset-email", parsed.data.email.toLowerCase(), 3, 3600, { failClosed: true }),
  ]);
  if (!byIp.allowed || !byEmail.allowed) return { error: "rate" };

  try {
    await sendPasswordResetEmail(parsed.data.email, locale);
  } catch (e) {
    console.error("[reset] could not send:", e instanceof Error ? e.message : e);
  }
  return { sent: true };
}

export async function signOut(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  if (supabaseConfigured()) {
    const supabase = await createSupabaseServer();
    await supabase.auth.signOut();
  }
  redirect({ href: "/portal/login", locale });
}

// ------------------------------------------------------- two-step verification

export interface TwoStepState {
  error?: "invalid" | "rate" | "generic";
  /** After the setup was started: what to show so the person can add the app (a QR code and the same thing as text). */
  setup?: { factorId: string; qr: string; secret: string };
}

/**
 * Trying a code is the one thing here that can be guessed (a million possibilities), so it is limited per
 * ACCOUNT, not per address, and fails closed in production. Supabase limits it too; this is ours.
 */
async function codeAttemptAllowed(userId: string): Promise<boolean> {
  return (await checkRateLimit("portal-2fa-code", userId, 10, 900, { failClosed: true })).allowed;
}

/**
 * Start adding an authenticator app: makes a new one on the account and returns the QR code and the secret to
 * type in by hand. It does nothing until a code from the app is confirmed. Half-finished earlier attempts are
 * removed first: they protect nothing, and would otherwise pile up.
 */
export async function startTwoStepSetup(_prev: TwoStepState, formData: FormData): Promise<TwoStepState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale, { allowTwoStep: true });
  if (!(await checkRateLimit("portal-2fa-setup", user.id, 10, 3600, { failClosed: true })).allowed) return { error: "rate" };

  const { data: existing } = await supabase.auth.mfa.listFactors();
  for (const factor of existing?.all ?? []) {
    if (factor.factor_type === "totp" && factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }
  const label = `IxMa ${new Date().toISOString().slice(0, 16).replace("T", " ")} ${randomBytes(2).toString("hex")}`;
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: label, issuer: "IxMa Operations" });
  if (error || !data) return { error: "generic" };
  return { setup: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

/** Finish adding it: the first code the app shows proves the person really has it. Then the session counts as verified. */
export async function confirmTwoStepSetup(_prev: TwoStepState, formData: FormData): Promise<TwoStepState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale, { allowTwoStep: true });
  const parsed = twoStepConfirmInput.safeParse({ factorId: text(formData, "factorId"), code: normalizeCode(text(formData, "code")) });
  if (!parsed.success) return { error: "invalid" };
  if (!(await codeAttemptAllowed(user.id))) return { error: "rate" };

  const { error } = await supabase.auth.mfa.challengeAndVerify(parsed.data);
  if (error) return { error: "invalid" };
  redirect({ href: { pathname: "/portal/two-step", query: { result: "on" } }, locale });
  return {};
}

/** Sign-in, second step: a code from any of the person's authenticator apps. The same message whatever went wrong. */
export async function verifyTwoStep(_prev: TwoStepState, formData: FormData): Promise<TwoStepState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale, { allowTwoStep: true });
  const parsed = twoStepCodeInput.safeParse({ code: normalizeCode(text(formData, "code")) });
  if (!parsed.success) return { error: "invalid" };
  if (!(await codeAttemptAllowed(user.id))) return { error: "rate" };

  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const factor of factors?.totp ?? []) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data.code });
    if (!error) {
      redirect({ href: "/portal", locale });
      return {};
    }
  }
  return { error: "invalid" };
}

/**
 * Remove one authenticator app. Supabase itself only allows it from a session that entered a code, and the owner
 * cannot remove their last one while two-step is required of them (it would only send them straight back to set it up).
 */
export async function removeTwoStepFactor(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user, isAdmin } = await requireUser(locale, { allowTwoStep: true });
  const back = (result: "removed" | "keep" | "error"): never =>
    redirect({ href: { pathname: "/portal/two-step", query: { result } }, locale });
  const parsed = twoStepRemoveInput.safeParse({ factorId: text(formData, "factorId") });
  if (!parsed.success) return back("error");
  if (!(await checkRateLimit("portal-2fa-setup", user.id, 10, 3600, { failClosed: true })).allowed) return back("error");

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const mine = factors?.totp ?? [];
  if (!mine.some((factor) => factor.id === parsed.data.factorId)) return back("error");
  if (!canRemoveFactor({ isAdmin, ownerRequired: ownerTwoStepRequired(process.env.PORTAL_REQUIRE_OWNER_2FA), verifiedFactors: verifiedTotpCount(mine) })) return back("keep");

  const { error } = await supabase.auth.mfa.unenroll({ factorId: parsed.data.factorId });
  return back(error ? "error" : "removed");
}

// -------------------------------------------------------------------- tickets

export async function createTicket(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user, isAdmin } = await requireUser(locale);

  const parsed = ticketInput.safeParse({
    projectSlug: text(formData, "projectSlug"),
    departmentId: text(formData, "departmentId"),
    milestoneId: text(formData, "milestoneId"),
    title: text(formData, "title"),
    description: text(formData, "description"),
    category: text(formData, "category"),
    priority: text(formData, "priority"),
    environment: text(formData, "environment"),
    affectedUrl: text(formData, "affectedUrl"),
  });
  if (!parsed.success || !SLUG.test(parsed.data.projectSlug)) return { error: "invalid" };
  const input = parsed.data;

  // Check the files BEFORE creating anything, so a rejected file doesn't cost the person their ticket.
  const files = await prepareFiles(uploadedFiles(formData));
  if (!files.ok) return { error: fileError(files.error) };

  const { data: project } = await supabase.from("projects").select("id,name").eq("slug", input.projectSlug).maybeSingle();
  if (!project) return { error: "denied" }; // hidden projects look the same as missing ones

  // A ticket can be tied to a plan item (a problem from the diagnosis). It then
  // lands in that item's folder and, if no title was typed, is named after it —
  // that is what makes reporting a problem a couple of clicks instead of typing.
  let planItem: { id: string; title: string; department_id: string | null } | null = null;
  if (input.milestoneId) {
    const { data } = await supabase
      .from("project_milestones")
      .select("id,title,department_id")
      .eq("id", input.milestoneId)
      .eq("project_id", project.id)
      .maybeSingle();
    if (!data) return { error: "invalid" }; // not on this project, or not visible to this person
    planItem = data;
  }
  const title = resolveTicketTitle(input.title, planItem ? decryptLoose(planItem.title) : null);
  if (!title.ok) return { error: "invalid" };

  const { data: ticket, error } = await supabase
    .from("tickets")
    .insert({
      project_id: project.id,
      department_id: resolveTicketFolder(planItem?.department_id, input.departmentId),
      milestone_id: planItem?.id ?? null,
      created_by: user.id,
      // Text is encrypted before it reaches the database; only the app holds the key.
      title: encryptField(title.title),
      description: encryptField(input.description),
      category: input.category,
      priority: input.priority,
      environment: input.environment,
      affected_url: encryptOptional(input.affectedUrl),
    })
    .select("id,ticket_number")
    .single();
  if (error || !ticket) return { error: error ? classify(error) : "generic" };

  const failedFiles = await saveAttachments({ supabase, userId: user.id, ticketId: ticket.id, files: files.files });

  // Only a high or critical ticket interrupts the owner; the rest waits for the morning digest (lib/portal/notify.ts).
  if (!isAdmin) {
    await alertOwner({
      event: { kind: "opened", priority: input.priority },
      project: { name: decryptLoose(project.name) ?? "", slug: input.projectSlug },
      subject: `New ${input.priority} ticket #${ticket.ticket_number} — ${title.title}`,
      lines: [
        `${user.email} opened ticket #${ticket.ticket_number} in "${decryptLoose(project.name)}".`,
        "",
        `Priority: ${input.priority} · Type: ${input.category} · Environment: ${input.environment}`,
        files.files.length > 0 ? `Files attached: ${files.files.length - failedFiles}` : "",
        "",
        input.description,
        "",
        `${OUTGOING_URL}/portal/tickets/${ticket.id}`,
      ],
    });
  }
  redirect({
    href: failedFiles > 0 ? { pathname: `/portal/tickets/${ticket.id}`, query: { files: "failed" } } : `/portal/tickets/${ticket.id}`,
    locale,
  });
  return {};
}

export async function addComment(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user, isAdmin } = await requireUser(locale);

  const parsed = commentInput.safeParse({
    ticketId: text(formData, "ticketId"),
    message: text(formData, "message"),
    internal: formData.get("internal") === "on",
  });
  if (!parsed.success) return { error: "invalid" };
  const input = parsed.data;
  const internal = input.internal && isAdmin; // only the owner can write internal notes (the database enforces it too)

  const files = await prepareFiles(uploadedFiles(formData));
  if (!files.ok) return { error: fileError(files.error) };
  if (internal && files.files.length > 0) return { error: "invalid" }; // internal notes carry no files

  // A resolved or closed ticket takes no more messages until it is reopened (the owner may still leave a note).
  if (!isAdmin) {
    const { data: current } = await supabase.from("tickets").select("status").eq("id", input.ticketId).maybeSingle();
    if (current && !isActiveTicket(current.status)) return { error: "closed" };
  }

  const { data: comment, error } = await supabase
    .from("ticket_comments")
    .insert({
      ticket_id: input.ticketId,
      author_id: user.id,
      message: encryptField(input.message),
      is_internal: internal,
    })
    .select("id")
    .single();
  if (error || !comment) return { error: error ? classify(error) : "generic" };

  const failedFiles = await saveAttachments({
    supabase,
    userId: user.id,
    ticketId: input.ticketId,
    commentId: comment.id,
    files: files.files,
  });

  // A client's comment is in the owner's morning digest; the owner's own reply tells the person who opened the ticket.
  if (isAdmin && !internal) await notifyTicketPerson({ ticketId: input.ticketId, kind: "owner_replied", actorId: user.id });
  redirect({
    href: failedFiles > 0 ? { pathname: `/portal/tickets/${input.ticketId}`, query: { files: "failed" } } : `/portal/tickets/${input.ticketId}`,
    locale,
  });
  return {};
}

/**
 * Reopen a ticket: either "still broken" (the owner marked it fixed, "Needs your
 * review", and the person found it is not) or a person coming back to a resolved
 * or closed ticket. The ticket goes back to "open" through the reopen_ticket()
 * database function — the only way a non-owner can change a status, and it can
 * only do this one move for people who may write in the ticket's folder. Their
 * note is saved right after, as an ordinary comment, so the owner sees why (it
 * can't come first: a closed ticket takes no comments). The status change lands
 * in the project log automatically.
 */
export async function reopenTicket(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user, isAdmin } = await requireUser(locale);

  const parsed = reopenTicketInput.safeParse({ ticketId: text(formData, "ticketId"), message: text(formData, "message") });
  if (!parsed.success) return { error: "invalid" };
  const input = parsed.data;

  const files = await prepareFiles(uploadedFiles(formData));
  if (!files.ok) return { error: fileError(files.error) };

  // Only a ticket that is waiting for review, resolved or closed can be reopened (the database insists too).
  const { data: ticket } = await supabase
    .from("tickets")
    .select("ticket_number,title,status,projects(name,slug)")
    .eq("id", input.ticketId)
    .maybeSingle();
  if (!ticket) return { error: "denied" };
  if (ticket.status === "open" || ticket.status === "in_progress" || ticket.status === "needs_info") return { error: "invalid" };

  const { data: reopened, error: reopenError } = await supabase.rpc("reopen_ticket", { p_ticket: input.ticketId });
  if (reopenError) return { error: "generic" };
  if (reopened !== true) return { error: "denied" };

  const { data: comment, error } = await supabase
    .from("ticket_comments")
    .insert({ ticket_id: input.ticketId, author_id: user.id, message: encryptField(input.message), is_internal: false })
    .select("id")
    .single();
  // The ticket is open now, so the person can simply add the message as a normal comment.
  if (error || !comment) return { error: error ? classify(error) : "generic" };

  const failedFiles = await saveAttachments({ supabase, userId: user.id, ticketId: input.ticketId, commentId: comment.id, files: files.files });

  if (!isAdmin) {
    const backAfterClosing = ticket.status !== "needs_review";
    const project = (Array.isArray(ticket.projects) ? ticket.projects[0] : ticket.projects) as { name: string; slug: string } | null;
    await alertOwner({
      event: { kind: "reopened" },
      project: { name: decryptLoose(project?.name) ?? "", slug: project?.slug ?? "" },
      subject: `Ticket #${ticket.ticket_number} ${backAfterClosing ? "was reopened" : "is still broken"}`,
      lines: [
        backAfterClosing
          ? `${user.email} reopened "${decryptLoose(ticket.title) ?? "a ticket"}":`
          : `${user.email} says "${decryptLoose(ticket.title) ?? "a ticket"}" is still not fixed, and reopened it:`,
        "",
        input.message,
        files.files.length > 0 ? `\nFiles attached: ${files.files.length - failedFiles}` : "",
        "",
        `${OUTGOING_URL}/portal/tickets/${input.ticketId}`,
      ],
    });
  }
  redirect({
    href: failedFiles > 0 ? { pathname: `/portal/tickets/${input.ticketId}`, query: { files: "failed" } } : `/portal/tickets/${input.ticketId}`,
    locale,
  });
  return {};
}

/**
 * "It works": the owner marked a ticket as fixed and the person checked it.
 * Closes the ticket through the confirm_ticket_fixed() database function — like
 * reopen_ticket(), the one narrow way a non-owner can change a status, limited
 * to this single move for people who may write in the ticket's folder. The
 * change lands in the project log automatically.
 */
export async function confirmTicketFixed(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase } = await requireUser(locale);

  const parsed = confirmFixedInput.safeParse({ ticketId: text(formData, "ticketId") });
  if (!parsed.success) return { error: "invalid" };
  const { ticketId } = parsed.data;

  const { data: ticket } = await supabase.from("tickets").select("status").eq("id", ticketId).maybeSingle();
  if (!ticket) return { error: "denied" };
  if (ticket.status !== "needs_review") return { error: "invalid" };

  const { data: closed, error } = await supabase.rpc("confirm_ticket_fixed", { p_ticket: ticketId });
  if (error) return { error: "generic" };
  if (closed !== true) return { error: "denied" };

  // No email: it is good news and goes into the owner's morning digest.
  redirect({ href: `/portal/tickets/${ticketId}`, locale });
  return {};
}

/**
 * Settings: my name, language, time zone and which e-mails I want. Only the
 * person's own profile row can be changed (the database enforces it, and only
 * these columns). The notification switches are left alone when the form did not
 * show them (the owner's alerts are set up elsewhere).
 */
export async function saveSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const uiLocale = pickLocale(formData.get("uiLocale"));
  const { supabase, user } = await requireUser(uiLocale);

  const parsed = settingsInput.safeParse({
    displayName: text(formData, "displayName"),
    timezone: text(formData, "timezone"),
    language: text(formData, "language"),
    notifyEmail: formData.get("notifyEmail") === "on",
    notifyFixReady: formData.get("notifyFixReady") === "on",
    notifyReplies: formData.get("notifyReplies") === "on",
  });
  if (!parsed.success) return { error: "invalid" };
  const input = parsed.data;

  const { data, error } = await supabase
    .from("profiles")
    .update({
      display_name: encryptField(input.displayName),
      timezone: input.timezone,
      locale: input.language,
      ...(formData.get("notificationsShown") === "1"
        ? { notify_email: input.notifyEmail, notify_fix_ready: input.notifyFixReady, notify_replies: input.notifyReplies }
        : {}),
    })
    .eq("id", user.id)
    .select("id");
  if (error) return { error: classify(error) };
  if (!data || data.length === 0) return { error: "denied" };
  return { ok: true };
}

// ---------------------------------------------------------------- owner only

/**
 * Both status actions tell the screen what happened. Row-level security lets
 * only the owner update these rows; for anyone else the update succeeds with
 * ZERO rows changed, so "no row came back" is reported as a refusal instead of
 * pretending it worked.
 */
export async function updateTicketStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale);
  const parsed = ticketStatusInput.safeParse({ ticketId: text(formData, "ticketId"), status: text(formData, "status") });
  if (!parsed.success) return { error: "invalid" };

  const { data: before } = await supabase.from("tickets").select("status").eq("id", parsed.data.ticketId).maybeSingle();
  const { data, error } = await supabase.from("tickets").update({ status: parsed.data.status }).eq("id", parsed.data.ticketId).select("id");
  if (error) return { error: classify(error) };
  if (!data || data.length === 0) return { error: "denied" };

  // "Fixed — please check": the one status change the person has to act on, so they get an email (once, not on a re-save).
  if (parsed.data.status === "needs_review" && before?.status !== "needs_review") {
    await notifyTicketPerson({ ticketId: parsed.data.ticketId, kind: "fix_ready", actorId: user.id });
  }
  if (parsed.data.status === "needs_info" && before?.status !== "needs_info") {
    await notifyTicketPerson({ ticketId: parsed.data.ticketId, kind: "needs_info", actorId: user.id });
  }
  return { ok: true };
}

export async function updateMilestoneStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase } = await requireUser(locale);
  const parsed = milestoneStatusInput.safeParse({
    milestoneId: text(formData, "milestoneId"),
    status: text(formData, "status"),
    waitingFor: text(formData, "waitingFor"),
  });
  if (!parsed.success) return { error: "invalid" };

  const updateData: Record<string, unknown> = {
    status: parsed.data.status,
    completed_at: parsed.data.status === "completed" ? new Date().toISOString() : null,
    waiting_for: parsed.data.status === "waiting" ? encryptOptional(parsed.data.waitingFor || null) : null,
  };

  const { data, error } = await supabase
    .from("project_milestones")
    .update(updateData)
    .eq("id", parsed.data.milestoneId)
    .select("id");
  if (error) return { error: classify(error) };
  if (!data || data.length === 0) return { error: "denied" };
  return { ok: true };
}

// ------------------------------------------------- owner: when I'm at a client's office

/** Back to the project's On-site tab with a one-word result the page turns into a message. */
function backToOnsite(locale: string, slug: string, result: "saved" | "error" | "closed"): never {
  return redirect({ href: { pathname: `/portal/projects/${slug}`, query: { tab: "onsite", visit: result } }, locale });
}

/**
 * Owner: announce a day at a project's office (date and hours). One per project and
 * day: announcing it again changes the hours. The database refuses anyone else, and
 * it also opens in-person times on that day at /book.
 */
export async function saveOnSiteVisit(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const safeSlug = SLUG.test(slug) ? slug : "";
  const parsed = onsiteVisitInput.safeParse({ projectSlug: slug, date: text(formData, "date"), start: text(formData, "start"), end: text(formData, "end") });
  // Not in the past, by the owner's own calendar.
  if (!isAdmin || !parsed.success || parsed.data.date < localDate(Date.now(), DEFAULT_AVAILABILITY.hostTimezone)) {
    return backToOnsite(locale, safeSlug, "error");
  }
  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (!project) return backToOnsite(locale, slug, "error");
  // Not on a day the client's office is closed (their home-office days): there would be nobody to visit.
  if (!isOfficeDay(parsed.data.date, await getOfficeWeekdays(supabase, project.id))) return backToOnsite(locale, slug, "closed");
  const { error } = await supabase
    .from("onsite_visits")
    .upsert(
      { project_id: project.id, visit_date: parsed.data.date, start_time: parsed.data.start, end_time: parsed.data.end },
      { onConflict: "project_id,visit_date" }
    );
  return backToOnsite(locale, slug, error ? "error" : "saved");
}

/** Owner: take an announced day off the project. */
export async function removeOnSiteVisit(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const safeSlug = SLUG.test(slug) ? slug : "";
  const parsed = removeOnsiteVisitInput.safeParse({ projectSlug: slug, visitId: text(formData, "visitId") });
  if (!isAdmin || !parsed.success) return backToOnsite(locale, safeSlug, "error");
  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (!project) return backToOnsite(locale, slug, "error");
  const { error } = await supabase.from("onsite_visits").delete().eq("id", parsed.data.visitId).eq("project_id", project.id);
  return backToOnsite(locale, slug, error ? "error" : "saved");
}

/**
 * Owner: which weekdays this client's office is open for visits (Monday to Friday offered; none ticked = online
 * only). In-person times and on-site days only exist on these, so a client that works from home on Fridays is
 * simply not offered a Friday visit. Only the owner can change it: the database refuses anyone else.
 */
export async function setOfficeDays(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const safeSlug = SLUG.test(slug) ? slug : "";
  if (!isAdmin || !SLUG.test(slug)) return backToOnsite(locale, safeSlug, "error");
  const { data, error } = await supabase
    .from("projects")
    .update({ office_weekdays: officeDaysFromForm(formData.getAll("day")) })
    .eq("slug", slug)
    .select("id");
  return backToOnsite(locale, slug, error || !data?.length ? "error" : "saved");
}

/** Owner: show or hide the on-site schedule for this project's people. Hidden, it also stops listing days from booked meetings. */
export async function setOnSitePresence(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const safeSlug = SLUG.test(slug) ? slug : "";
  const parsed = onsitePresenceInput.safeParse({ projectSlug: slug, enabled: formData.get("enabled") === "yes" });
  if (!isAdmin || !parsed.success) return backToOnsite(locale, safeSlug, "error");
  const { data, error } = await supabase.from("projects").update({ show_onsite_presence: parsed.data.enabled }).eq("slug", slug).select("id");
  return backToOnsite(locale, slug, error || !data?.length ? "error" : "saved");
}

// ------------------------------------------------- cancel a booked meeting

/** Back to the project's Meetings tab with a one-word result the page turns into a message. */
function backToMeetings(locale: string, slug: string, result: "cancelled" | "error"): never {
  return redirect({ href: { pathname: `/portal/projects/${slug}`, query: { tab: "onsite", meeting: result } }, locale });
}

/**
 * Cancel a booked meeting of a project: the person who booked it, or the owner. Who may is decided
 * in lib/portal/project-meetings.ts, not by the form: the project is looked up as the signed-in
 * person (a project they can't open is refused), and the meeting must belong to that project and
 * to them. The calendar event is removed (its guests are told) and the time is freed here.
 */
export async function cancelMeeting(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const safeSlug = SLUG.test(slug) ? slug : "";
  const parsed = cancelMeetingInput.safeParse({ projectSlug: slug, meetingId: text(formData, "meetingId") });
  if (!parsed.success) return backToMeetings(locale, safeSlug, "error");
  const { data: project } = await supabase.from("projects").select("id,name").eq("slug", slug).maybeSingle();
  if (!project) return backToMeetings(locale, slug, "error");
  const result = await cancelProjectMeeting({
    meetingId: parsed.data.meetingId,
    projectId: project.id,
    projectName: decryptLoose(project.name) ?? "",
    viewer: { id: user.id, email: user.email ?? "", isAdmin },
  });
  return backToMeetings(locale, slug, result);
}

// ------------------------------------------------- owner: who can see what

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Back to the project page with a one-word result the page turns into a message. */
function backToAccess(locale: string, slug: string, result: "saved" | "error"): never {
  return redirect({ href: { pathname: `/portal/projects/${slug}`, query: { tab: "team", access: result } }, locale });
}

/**
 * The person an owner action refers to: by id (an existing row), or by email.
 * If the email has no login yet AND a name was given, the login is created
 * (random unknown password + "must choose your own" flag) — the owner then
 * sends them an invite link. Only ever called after the caller is verified as
 * the owner.
 */
async function resolvePerson(supabase: Supabase, userId: string, email: string, displayName: string): Promise<string | null> {
  if (userId) return userId;
  const { data } = await supabase.from("profiles").select("id").eq("email_hash", blindIndex(email)).maybeSingle();
  if (data?.id) return data.id;
  if (!displayName.trim()) return null;
  return createPortalAccount({ email, displayName });
}

/**
 * Owner: set which folders a person can open on a project (one, several, or
 * all) and their role. Adds them to the project if they weren't on it. The
 * folder list is replaced wholesale; if the second step failed the person
 * would end up with fewer folders, never more.
 */
export async function saveMemberAccess(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const parsed = memberAccessInput.safeParse({
    projectSlug: slug,
    userId: text(formData, "userId"),
    email: text(formData, "email"),
    displayName: text(formData, "displayName"),
    role: text(formData, "role"),
    allDepartments: formData.get("allDepartments") === "on",
    departmentIds: formData.getAll("departmentId").filter((v): v is string => typeof v === "string"),
    canViewCosts: formData.get("canViewCosts") === "on",
    // Only the edit drawer sends this marker; the "add person" form leaves the item list alone.
    milestoneIds:
      formData.get("itemsListed") === "1"
        ? formData.getAll("milestoneId").filter((v): v is string => typeof v === "string")
        : null,
  });
  if (!isAdmin || !parsed.success || !SLUG.test(slug)) return backToAccess(locale, SLUG.test(slug) ? slug : "", "error");
  const input = parsed.data;

  const { data: project } = await supabase.from("projects").select("id").eq("slug", input.projectSlug).maybeSingle();
  const userId = await resolvePerson(supabase, input.userId, input.email, input.displayName);
  if (!project || !userId) return backToAccess(locale, slug, "error");

  const member = await supabase
    .from("project_members")
    .upsert({
      project_id: project.id,
      user_id: userId,
      role: input.role,
      all_departments: input.allDepartments,
      can_view_costs: input.canViewCosts,
    });
  if (member.error) return backToAccess(locale, slug, "error");

  if (formData.get("sendInviteNow") === "on") {
    await sendInviteEmailFor({ userId, locale });
  }

  const cleared = await supabase.from("project_member_departments").delete().eq("project_id", project.id).eq("user_id", userId);
  if (cleared.error) return backToAccess(locale, slug, "error");
  if (!input.allDepartments && input.departmentIds.length > 0) {
    const granted = await supabase
      .from("project_member_departments")
      .insert(input.departmentIds.map((department_id) => ({ project_id: project.id, user_id: userId, department_id })));
    if (granted.error) return backToAccess(locale, slug, "error");
  }

  // Single plan items shared with this person (replaced wholesale, like the folders). Only items of THIS project count.
  if (input.milestoneIds) {
    const cleared = await supabase.from("project_member_milestones").delete().eq("project_id", project.id).eq("user_id", userId);
    if (cleared.error) return backToAccess(locale, slug, "error");
    if (input.milestoneIds.length > 0) {
      const { data: items } = await supabase.from("project_milestones").select("id").eq("project_id", project.id).in("id", input.milestoneIds);
      if (items?.length) {
        const shared = await supabase
          .from("project_member_milestones")
          .insert(items.map((i) => ({ project_id: project.id, user_id: userId, milestone_id: i.id })));
        if (shared.error) return backToAccess(locale, slug, "error");
      }
    }
  }
  return backToAccess(locale, slug, "saved");
}

/** Owner: take a person off a project (their folder grants go with them). */
export async function removeMemberAccess(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const parsed = removeMemberInput.safeParse({ projectSlug: slug, userId: text(formData, "userId") });
  if (!isAdmin || !parsed.success) return backToAccess(locale, SLUG.test(slug) ? slug : "", "error");

  const { data: project } = await supabase.from("projects").select("id").eq("slug", parsed.data.projectSlug).maybeSingle();
  if (!project) return backToAccess(locale, slug, "error");
  const removed = await supabase.from("project_members").delete().eq("project_id", project.id).eq("user_id", parsed.data.userId);
  return backToAccess(locale, slug, removed.error ? "error" : "saved");
}

/** Owner: grant or change company-wide access (CEO / CFO ...). */
export async function saveCompanyAccess(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const parsed = companyAccessInput.safeParse({
    projectSlug: slug,
    organizationId: text(formData, "organizationId"),
    userId: text(formData, "userId"),
    email: text(formData, "email"),
    displayName: text(formData, "displayName"),
    level: text(formData, "level"),
    canViewCosts: formData.get("canViewCosts") === "on",
  });
  if (!isAdmin || !parsed.success) return backToAccess(locale, SLUG.test(slug) ? slug : "", "error");
  const input = parsed.data;

  const userId = await resolvePerson(supabase, input.userId, input.email, input.displayName);
  if (!userId) return backToAccess(locale, slug, "error");
  const saved = await supabase
    .from("organization_members")
    .upsert({
      organization_id: input.organizationId,
      user_id: userId,
      access_level: input.level,
      can_view_costs: input.canViewCosts,
    });
  if (!saved.error && formData.get("sendInviteNow") === "on") {
    await sendInviteEmailFor({ userId, locale });
  }
  return backToAccess(locale, slug, saved.error ? "error" : "saved");
}

/** Owner: revoke company-wide access. */
export async function removeCompanyAccess(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const parsed = removeCompanyAccessInput.safeParse({
    projectSlug: slug,
    organizationId: text(formData, "organizationId"),
    userId: text(formData, "userId"),
  });
  if (!isAdmin || !parsed.success) return backToAccess(locale, SLUG.test(slug) ? slug : "", "error");
  const removed = await supabase
    .from("organization_members")
    .delete()
    .eq("organization_id", parsed.data.organizationId)
    .eq("user_id", parsed.data.userId);
  return backToAccess(locale, slug, removed.error ? "error" : "saved");
}

// ---------------------------------------------- choosing a password / invites

export interface PasswordState {
  error?: "too_short" | "mismatch" | "weak" | "rate" | "generic";
}

/**
 * Lets the signed-in person choose their own password. Also the page a new
 * person is forced onto until they do: accounts created by the owner start
 * with a flag (app_metadata.must_change_password) that sends them here from
 * everywhere else in the portal. The flag is cleared with the owner-only key
 * because people cannot edit app_metadata themselves.
 */
export async function setPassword(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale, { allowPasswordChange: true });

  const problem = validateNewPassword(text(formData, "password"), text(formData, "confirm"), user.email ?? "");
  if (problem) return { error: problem === "too_short" ? "too_short" : problem === "mismatch" ? "mismatch" : "weak" };

  const limit = await checkRateLimit("portal-password", user.id, 10, 3600, { failClosed: true });
  if (!limit.allowed) return { error: "rate" };

  const { error } = await supabase.auth.updateUser({ password: text(formData, "password") });
  if (error) return { error: "generic" };

  await supabaseAdmin().auth.admin.updateUserById(user.id, { app_metadata: { must_change_password: false } });
  redirect({ href: "/portal", locale });
  return {};
}

export interface InviteState {
  link?: string;
  error?: boolean;
}

export interface SendInviteState {
  ok?: boolean;
  error?: "denied" | "invalid" | "no_email" | "link_failed" | "send_failed";
}

/** Owner: sends an invitation email directly to the person's email address with their setup link. */
export async function sendInviteEmailAction(_prev: SendInviteState, formData: FormData): Promise<SendInviteState> {
  const locale = pickLocale(formData.get("locale"));
  const { isAdmin } = await requireUser(locale);
  if (!isAdmin) return { error: "denied" };
  const userId = text(formData, "userId");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return { error: "invalid" };
  const result = await sendInviteEmailFor({ userId, locale });
  if (!result.ok) return { error: (result.error as SendInviteState["error"]) || "send_failed" };
  return { ok: true };
}

/** Owner: a fresh one-time link that lets this person sign in and choose a password. */
export async function createInvite(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const locale = pickLocale(formData.get("locale"));
  const { isAdmin } = await requireUser(locale);
  const userId = text(formData, "userId");
  if (!isAdmin || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return { error: true };
  const link = await inviteLinkFor(userId, locale);
  return link ? { link } : { error: true };
}

// ------------------------------------------------ owner: files and problem text

/** Most a portal upload may carry: Vercel caps a request near 4.5 MB. Bigger files go through scripts/portal-admin.mjs. */
const MAX_SHARED_FILE_BYTES = 4 * 1024 * 1024;

/**
 * Owner: share a file with a project, a team, or one problem. The row is written on the
 * owner's own client (the database refuses anyone else), then the encrypted bytes are stored.
 * If storing fails, the row is removed again.
 */
export async function addSharedFile(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  if (!isAdmin) return { error: "denied" };
  const parsed = sharedFileInput.safeParse({
    projectSlug: text(formData, "projectSlug"),
    milestoneId: text(formData, "milestoneId"),
    departmentId: text(formData, "departmentId"),
    label: text(formData, "label"),
  });
  const file = uploadedFiles(formData)[0];
  if (!parsed.success || !file) return { error: "invalid" };
  if (file.size > MAX_SHARED_FILE_BYTES) return { error: "files_too_big" };

  const { data: project } = await supabase.from("projects").select("id").eq("slug", parsed.data.projectSlug).maybeSingle();
  if (!project) return { error: "invalid" };

  // A file for a problem takes that problem's team, so the same people see both.
  let departmentId = parsed.data.departmentId || null;
  const milestoneId = parsed.data.milestoneId || null;
  if (milestoneId) {
    const { data: problem } = await supabase.from("project_milestones").select("department_id").eq("id", milestoneId).eq("project_id", project.id).maybeSingle();
    if (!problem) return { error: "invalid" };
    departmentId = problem.department_id;
  }

  const name = sanitizeFileName(file.name);
  const { data: row, error } = await supabase
    .from("project_files")
    .insert({
      project_id: project.id,
      department_id: departmentId,
      milestone_id: milestoneId,
      file_name: encryptField(name),
      mime_type: encryptField("application/octet-stream"),
      label: encryptOptional(parsed.data.label || null),
      size_bytes: file.size,
    })
    .select("id")
    .single();
  if (error || !row) return { error: error ? classify(error) : "generic" };

  const stored = await putProjectFile(projectFilePath(project.id, row.id), Buffer.from(await file.arrayBuffer()));
  if (!stored) {
    await supabase.from("project_files").delete().eq("id", row.id);
    return { error: "generic" };
  }
  return { ok: true };
}

/** Owner: stop sharing a file (row and stored bytes). */
export async function removeSharedFile(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  const parsed = removeSharedFileInput.safeParse({
    projectSlug: text(formData, "projectSlug"),
    fileId: text(formData, "fileId"),
    returnTo: text(formData, "returnTo"),
  });
  if (!parsed.success) return redirect({ href: "/portal", locale });
  const slug = parsed.data.projectSlug;
  const back = parsed.data.returnTo ? `/portal/projects/${slug}/problems/${parsed.data.returnTo}` : `/portal/projects/${slug}`;
  if (!isAdmin) return redirect({ href: back, locale });
  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (project) {
    const { data: removed } = await supabase.from("project_files").delete().eq("id", parsed.data.fileId).eq("project_id", project.id).select("id");
    if (removed?.length) await removeProjectFile(projectFilePath(project.id, parsed.data.fileId));
  }
  return redirect({ href: back, locale });
}

/** Owner: edit a problem's title, summary, delivery, priority, action plan and links. Text is encrypted before it is stored. */
export async function updateProblem(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, isAdmin } = await requireUser(locale);
  if (!isAdmin) return { error: "denied" };
  const parsed = problemEditInput.safeParse({
    projectSlug: text(formData, "projectSlug"),
    milestoneId: text(formData, "milestoneId"),
    title: text(formData, "title"),
    summary: text(formData, "summary"),
    delivery: text(formData, "delivery"),
    priority: text(formData, "priority"),
    status: text(formData, "status") || undefined,
    waitingFor: text(formData, "waitingFor") || undefined,
    solution: text(formData, "solution"),
    links: text(formData, "links"),
  });
  if (!parsed.success) return { error: "invalid" };
  const input = parsed.data;

  // One link per line: "Label | https://..." or just the address.
  const links = input.links
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const bar = line.lastIndexOf("|");
      return bar < 0 ? { url: line } : { label: line.slice(0, bar), url: line.slice(bar + 1).trim() };
    });
  const resources = links.length ? serializeResources(links) : null;
  if (links.length && !resources) return { error: "invalid" };

  const { data: project } = await supabase.from("projects").select("id").eq("slug", input.projectSlug).maybeSingle();
  if (!project) return { error: "invalid" };

  const updateData: Record<string, unknown> = {
    title: encryptField(input.title),
    summary: encryptOptional(input.summary || null),
    delivery: encryptOptional(input.delivery || null),
    priority: input.priority,
    solution: encryptOptional(input.solution.replace(/\r\n/g, "\n").trim() || null),
    resources: encryptOptional(resources),
  };
  if (input.status) {
    updateData.status = input.status;
    updateData.completed_at = input.status === "completed" ? new Date().toISOString() : null;
    updateData.waiting_for = input.status === "waiting" ? encryptOptional(input.waitingFor || null) : null;
  }

  const { data, error } = await supabase
    .from("project_milestones")
    .update(updateData)
    .eq("id", input.milestoneId)
    .eq("project_id", project.id)
    .select("id");
  if (error) return { error: classify(error) };
  return data?.length ? { ok: true } : { error: "denied" };
}

// ---------------------------------------------------------------- follow-up check-ins

/**
 * The follow-up check-in: one submit for every problem the person answered. Each row is a stage plus what
 * that stage and that kind of solution asks (see lib/portal/followup.ts), with fields named `<field>_<id>`.
 * Rows where no stage was picked are skipped; each answered row is saved as its own check-in (a new round,
 * nothing is edited or deleted). The text, numbers and tool answers are encrypted like the rest of the
 * portal's content, and row-level security makes sure the problem is one the person can see.
 */
export async function submitFollowups(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale);

  const slug = text(formData, "projectSlug");
  if (!SLUG.test(slug)) return { error: "invalid" };
  const uuid = /^[0-9a-f-]{36}$/i;
  const strings = (name: string) => formData.getAll(name).filter((v): v is string => typeof v === "string");
  const singleIds = strings("ids").filter((id) => uuid.test(id));
  // A card that covers several problems with one solution: shared answers under the group's id, plus a number
  // and a comment per problem. Only problems that really belong to that group are taken.
  const groups = Array.from(new Set(strings("groups")))
    .flatMap((scope) => {
      const parsed = parseGroupScope(scope);
      return parsed ? [{ scope, ...parsed, memberIds: strings(`gm_${scope}`).filter((id) => uuid.test(id)).slice(0, 20) }] : [];
    });
  const ids = Array.from(new Set([...singleIds, ...groups.flatMap((g) => g.memberIds)])).slice(0, 100);
  if (ids.length === 0) return { error: "invalid" };

  const limit = await checkRateLimit("portal-followup", user.id, 20, 3600);
  if (!limit.allowed) return { error: "rate" };

  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (!project) return { error: "denied" };
  // Only problems this person can see come back; anything else is dropped.
  const { data: items } = await supabase
    .from("project_milestones")
    .select("id,department_id,status,code,delivery")
    .eq("project_id", project.id)
    .in("id", ids);
  const visible = new Map((items ?? []).map((i) => [i.id as string, i]));

  /** Reads one problem's answers. `shared` names the group card they come from (their fields are named after the group). */
  const read = (id: string, shared: { gid: string; kind: ReturnType<typeof toolKind>; tools: string[] } | null) => {
    const item = visible.get(id);
    if (!item || !askAboutProblem(item.status as never)) return null;
    const code = decryptLoose(item.code);
    const delivery = decryptLoose(item.delivery);
    const scope = shared?.gid ?? id;
    const get = (name: string) => text(formData, `${name}_${scope}`);
    const all = (name: string) => strings(`${name}_${scope}`);
    const memberComment = shared ? text(formData, `comment_${id}`).trim() : "";
    const parsed = followupRowInput.safeParse({
      milestoneId: id,
      stage: get("stage"),
      usage: get("usage"),
      ease: get("ease"),
      hoursSaved: get("hoursSaved"),
      errorsLevel: get("errorsLevel"),
      errorsCount: get("errorsCount"),
      satisfaction: get("satisfaction"),
      expectation: get("expectation"),
      working: get("working"),
      friction: get("friction"),
      help: get("help"),
      blockers: all("blockers"),
      note: [get("note").trim(), memberComment].filter(Boolean).join(" · ").slice(0, 3000),
      // Numbers are always about one problem, so they are named after it, even inside a group card.
      measures: readMeasureFields((name) => text(formData, `${name}_${id}`), measuresFor(code).map((m) => m.key)),
      toolsWorked: all("toolsWorked"),
      toolsNotWorked: all("toolsNotWorked"),
      toolOther: get("toolOther"),
      whyGood: all("whyGood"),
      whyBad: all("whyBad"),
      score10: get("score10"),
      trust: get("trust"),
    });
    if (!parsed.success) return null;
    const kind = shared?.kind ?? toolKind(delivery);
    const answers = cleanAnswers(parsed.data, kind, shared?.tools ?? toolOptions(code, delivery));
    return hasAnyAnswer(answers) ? { item, id, answers, group: shared?.gid ?? null } : null;
  };

  const rows = [
    ...singleIds.map((id) => read(id, null)),
    ...groups.flatMap(({ scope, group, departmentId, memberIds }) => {
      // Only problems of this group AND of the card's own department: a group never reaches across departments.
      const members = memberIds.filter((id) => {
        const m = visible.get(id);
        return m && group.codes.includes((decryptLoose(m.code) ?? "").trim().toUpperCase()) && (m.department_id ?? null) === departmentId;
      });
      if (members.length === 0) return [];
      // The group's questions follow its first problem, as the card showed them.
      const first = visible.get(members[0]);
      const kind = toolKind(decryptLoose(first?.delivery));
      const tools = Array.from(new Set(members.flatMap((id) => toolOptions(decryptLoose(visible.get(id)?.code), decryptLoose(visible.get(id)?.delivery)))));
      return members.map((id) => read(id, { gid: scope, kind, tools }));
    }),
  ].filter((r): r is NonNullable<typeof r> => r !== null);
  if (rows.length === 0) return { error: "invalid" };

  const { data: previous } = await supabase
    .from("problem_followups")
    .select("milestone_id,round")
    .eq("user_id", user.id)
    .in("milestone_id", rows.map((r) => r.id));
  const lastRound = new Map<string, number>();
  for (const p of previous ?? []) lastRound.set(p.milestone_id as string, Math.max(lastRound.get(p.milestone_id as string) ?? 0, p.round as number));

  const { error } = await supabase.from("problem_followups").insert(
    rows.map(({ item, id, answers, group }) => ({
      project_id: project.id,
      milestone_id: id,
      department_id: item.department_id,
      user_id: user.id,
      round: (lastRound.get(id) ?? 0) + 1,
      stage: answers.stage,
      usage: answers.usage,
      ease: answers.ease,
      hours_saved: answers.hoursSaved,
      errors_level: answers.errorsLevel,
      errors_count: answers.errorsCount,
      satisfaction: answers.satisfaction,
      expectation: answers.expectation,
      feedback: encryptField(storedFeedback(answers, group)),
    }))
  );
  if (error) return { error: classify(error) };
  return { ok: true };
}

// ---------------------------------------------------------------- AI tools each team uses

/**
 * The "AI tools" form: one submit for every tool the person listed (a card per tool, fields named `<field>_<n>`,
 * `rows` lists the n). Cards without a tool name are skipped. Linking a tool to problems is optional, and only
 * problems the person can see are kept. The details are encrypted; row-level security makes sure the team
 * folder is one the person can open.
 */
export async function submitTeamTools(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  if (!SLUG.test(slug)) return { error: "invalid" };

  const strings = (name: string) => formData.getAll(name).filter((v): v is string => typeof v === "string");
  const entries = readToolRows(strings("rows"), (name) => text(formData, name), strings);
  if (entries.length === 0) return { error: "invalid" };

  const limit = await checkRateLimit("portal-team-tools", user.id, 20, 3600);
  if (!limit.allowed) return { error: "rate" };

  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (!project) return { error: "denied" };

  // Only problems this person can see come back; anything else is dropped from the link.
  const wanted = Array.from(new Set(entries.flatMap((e) => e.problemIds)));
  const visible = new Set<string>();
  if (wanted.length > 0) {
    const { data: items } = await supabase.from("project_milestones").select("id").eq("project_id", project.id).in("id", wanted);
    for (const i of items ?? []) visible.add(i.id as string);
  }

  const { error } = await supabase.from("team_tools").insert(
    entries.map((e) => ({
      project_id: project.id,
      department_id: e.departmentId || null,
      user_id: user.id,
      state: e.state,
      kind: e.kind,
      plan: e.plan,
      details: encryptField(storedDetails(e, e.problemIds.filter((id) => visible.has(id)))),
    }))
  );
  if (error) return { error: classify(error) };
  return { ok: true };
}

/**
 * The training questions: what the person hopes to achieve, where they see their team's gaps, where they struggle and
 * what they want to learn. One answer per person and team: sending again replaces the earlier one. The text is
 * encrypted; row-level security makes sure the team folder is one the person can open.
 */
export async function submitTeamNeeds(_prev: FormState, formData: FormData): Promise<FormState> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase, user } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  if (!SLUG.test(slug)) return { error: "invalid" };
  const needs = readNeeds((name) => text(formData, name), (name) => formData.getAll(name).filter((v): v is string => typeof v === "string"));
  if (!needs) return { error: "invalid" };

  const limit = await checkRateLimit("portal-team-needs", user.id, 20, 3600);
  if (!limit.allowed) return { error: "rate" };
  const { data: project } = await supabase.from("projects").select("id").eq("slug", slug).maybeSingle();
  if (!project) return { error: "denied" };

  const old = supabase.from("team_needs").delete().eq("project_id", project.id).eq("user_id", user.id);
  await (needs.departmentId ? old.eq("department_id", needs.departmentId) : old.is("department_id", null));
  const { error } = await supabase.from("team_needs").insert({
    project_id: project.id,
    department_id: needs.departmentId || null,
    user_id: user.id,
    comfort: needs.comfort === "" ? null : needs.comfort,
    details: encryptField(storedNeeds(needs)),
  });
  if (error) return { error: classify(error) };
  return { ok: true };
}

/** Removes one tool the person listed (the owner can remove any). To change an entry, remove it and add it again. */
export async function removeTeamTool(formData: FormData): Promise<void> {
  const locale = pickLocale(formData.get("locale"));
  const { supabase } = await requireUser(locale);
  const slug = text(formData, "projectSlug");
  const id = text(formData, "toolId");
  const back = SLUG.test(slug) ? `/portal/projects/${slug}/tools` : "/portal";
  if (/^[0-9a-f-]{36}$/i.test(id)) await supabase.from("team_tools").delete().eq("id", id);
  return redirect({ href: back, locale });
}
