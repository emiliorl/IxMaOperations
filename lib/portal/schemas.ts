import { z } from "zod";
import {
  MILESTONE_STATUSES,
  TICKET_CATEGORIES,
  TICKET_ENVIRONMENTS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "./constants";
import { TWO_STEP_CODE } from "./mfa";
import { LANGUAGES, isValidTimeZone } from "./preferences";

/** Server-side validation for portal form submissions (the browser is never trusted). */
const uuidOrEmpty = z.union([z.string().uuid(), z.literal("")]);

export const settingsInput = z.object({
  displayName: z.string().trim().min(1).max(120),
  timezone: z.string().trim().refine(isValidTimeZone),
  language: z.enum(LANGUAGES),
  notifyEmail: z.boolean(),
  notifyFixReady: z.boolean(),
  notifyReplies: z.boolean(),
});

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** An on-site day: the project, the owner's local date, and the hours at the office. */
export const onsiteVisitInput = z
  .object({
    projectSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`))),
    start: clock,
    end: clock,
  })
  .refine((value) => value.end > value.start);

export const removeOnsiteVisitInput = z.object({
  projectSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/),
  visitId: z.string().uuid(),
});

/** Cancelling a booked meeting: the project it is on, and which one. */
export const cancelMeetingInput = z.object({
  projectSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/),
  meetingId: z.string().uuid(),
});

export const onsitePresenceInput = z.object({
  projectSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/),
  enabled: z.boolean(),
});

export const resetRequestInput = z.object({ email: z.string().trim().email().max(254) });

export const loginInput = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});

export const ticketInput = z.object({
  projectSlug: z.string().trim().min(1).max(120),
  /** "" = project-wide ticket. */
  departmentId: uuidOrEmpty,
  milestoneId: uuidOrEmpty,
  // May be empty when the ticket is tied to a plan item (it is named after the item);
  // lib/portal/ticket-title.ts decides, because it needs to know about the item.
  title: z.string().trim().max(200),
  description: z.string().trim().min(1).max(5000),
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  environment: z.enum(TICKET_ENVIRONMENTS),
  affectedUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https?:\/\//i.test(v), "Use a full http(s) address."),
});

export const commentInput = z.object({
  ticketId: z.string().uuid(),
  message: z.string().trim().min(1).max(5000),
  internal: z.boolean(),
});

/** "Still broken": a note is required, so the owner always knows what is still wrong. */
export const reopenTicketInput = z.object({
  ticketId: z.string().uuid(),
  message: z.string().trim().min(3).max(5000),
});

/** "It works": no note needed, just which ticket. */
export const confirmFixedInput = z.object({ ticketId: z.string().uuid() });

export const ticketStatusInput = z.object({
  ticketId: z.string().uuid(),
  status: z.enum(TICKET_STATUSES),
});

export const milestoneStatusInput = z.object({
  milestoneId: z.string().uuid(),
  status: z.enum(MILESTONE_STATUSES),
  waitingFor: z.string().max(2000).optional().nullable(),
});

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === "" || z.string().email().safeParse(v).success, "Invalid email.");

/** Owner: give someone folders on a project. Identify the person by id (existing row) or email (new). */
export const memberAccessInput = z
  .object({
    projectSlug: z.string().trim().regex(SLUG),
    userId: uuidOrEmpty,
    email: optionalEmail,
    /** Only used when the email has no login yet; the account is created with this name. */
    displayName: z.string().trim().max(120),
    role: z.enum(["lead", "member"]),
    allDepartments: z.boolean(),
    departmentIds: z.array(z.string().uuid()).max(100),
    /** Lets this person see the cost information too (full-access people always can). */
    canViewCosts: z.boolean(),
    /** Single plan items shared with this person without opening their folder (null = leave the list as it is). */
    milestoneIds: z.array(z.string().uuid()).max(200).nullable().default(null),
  })
  .refine((v) => v.userId !== "" || v.email !== "", "Choose a person.");

export const removeMemberInput = z.object({
  projectSlug: z.string().trim().regex(SLUG),
  userId: z.string().uuid(),
});

/** Owner: company-wide access (CEO / CFO ...). */
export const companyAccessInput = z
  .object({
    projectSlug: z.string().trim().regex(SLUG),
    organizationId: z.string().uuid(),
    userId: uuidOrEmpty,
    email: optionalEmail,
    displayName: z.string().trim().max(120),
    level: z.enum(["view", "full"]),
    canViewCosts: z.boolean(),
  })
  .refine((v) => v.userId !== "" || v.email !== "", "Choose a person.");

export const removeCompanyAccessInput = z.object({
  projectSlug: z.string().trim().regex(SLUG),
  organizationId: z.string().uuid(),
  userId: z.string().uuid(),
});

export type TicketInput = z.infer<typeof ticketInput>;

/** The 6-digit code from the authenticator app (already stripped of spaces and dashes). */
export const twoStepCodeInput = z.object({ code: z.string().regex(TWO_STEP_CODE) });

/** Finishing the setup: which pending authenticator app, and the first code it shows. */
export const twoStepConfirmInput = z.object({ factorId: z.string().uuid(), code: z.string().regex(TWO_STEP_CODE) });

export const twoStepRemoveInput = z.object({ factorId: z.string().uuid() });

const slugField = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);

/** Owner: share a file with a project, a team, or one problem (the file's team then follows the problem). */
export const sharedFileInput = z.object({
  projectSlug: slugField,
  milestoneId: uuidOrEmpty,
  departmentId: uuidOrEmpty,
  label: z.string().trim().max(120),
});

export const removeSharedFileInput = z.object({
  projectSlug: slugField,
  fileId: z.string().uuid(),
  returnTo: uuidOrEmpty, // the problem page to come back to, if any
});

/** Owner: edit a problem's text. Limits match scripts/plan-import.mjs. */
export const problemEditInput = z.object({
  projectSlug: slugField,
  milestoneId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().max(2000),
  delivery: z.string().trim().max(120),
  priority: z.enum(["high", "medium", "low"]),
  status: z.enum(MILESTONE_STATUSES).optional(),
  waitingFor: z.string().trim().max(2000).optional(),
  solution: z.string().max(100_000),
  links: z.string().max(10_000),
});
