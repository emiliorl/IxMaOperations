"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2 } from "lucide-react";
import { submitFollowups, type FormState } from "@/app/[locale]/portal/actions";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import {
  BLOCKERS,
  ERROR_LEVELS,
  EXPECTATIONS,
  FOLLOWUP_STAGES,
  TRUST_LEVELS,
  USAGE_LEVELS,
  WHY_BAD,
  WHY_GOOD,
  fieldsFor,
  type FollowupStage,
} from "@/lib/portal/followup";
import type { Measure } from "@/lib/portal/measures";
import { layoutEntries } from "@/lib/portal/solution-groups";
import { type ToolKind } from "@/lib/portal/tools";
import { MeasureInputs } from "./MeasureInputs";
import { Pill } from "./Pills";

export interface SheetItem {
  id: string;
  code: string | null;
  title: string;
  status: string;
  statusLabel: string;
  folder: string;
  /** The department the problem belongs to (null = whole project). Problems are only grouped within one department. */
  departmentId: string | null;
  /** Latest round this person already sent, if any. */
  round: number | null;
  /** What the diagnosis recorded for this problem. */
  measures: Measure[];
  /** How it was delivered: prompts, recommended tools, or something custom. */
  kind: ToolKind;
  /** The tools this person can tick as worked / did not work. */
  tools: string[];
}

const chip =
  "cursor-pointer rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-100 has-[:checked]:text-zinc-900";
const choice =
  "flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-sm text-zinc-200 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-900";

function Q({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-zinc-100">{label}</p>
      {help && <p className="text-[11px] leading-relaxed text-zinc-500">{help}</p>}
      {children}
    </div>
  );
}

function Radios({ name, options }: { name: string; options: { value: string; label: string }[] }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o.value} className={chip}>
          <input type="radio" name={name} value={o.value} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function Checks({ name, options }: { name: string; options: { value: string; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o.value} className={chip}>
          <input type="checkbox" name={name} value={o.value} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function Numbers({ name, from, to, low, high }: { name: string; from: number; to: number; low?: string; high?: string }) {
  const values = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {low && <span className="text-[11px] text-zinc-500">{low}</span>}
      <div role="radiogroup" className="flex flex-wrap gap-1.5">
        {values.map((n) => (
          <label key={n} className={`${chip} flex h-8 min-w-9 items-center justify-center px-2`}>
            <input type="radio" name={name} value={n} className="sr-only" />
            {n}
          </label>
        ))}
      </div>
      {high && <span className="text-[11px] text-zinc-500">{high}</span>}
    </div>
  );
}

const DRAFT_DAYS = 30;
const SKIP_NAMES = /^(locale|projectSlug|ids|groups|gm_.*)$/;

type TFn = ReturnType<typeof useTranslations<"Followup">>;

/**
 * The questions for one card: what the stage and the kind of solution ask. `scope` names the fields (a
 * problem's id, or a group's id), so one form can hold many cards. Used by single problems and by groups.
 */
function AnswerFields({
  t,
  scope,
  stage,
  kind,
  tools,
  measures,
}: {
  t: TFn;
  scope: string;
  stage: FollowupStage;
  kind: ToolKind;
  tools: string[];
  /** Numbers for a single problem. A group card asks them per problem instead. */
  measures?: { measures: Measure[]; suffix: string };
}) {
  const f = fieldsFor(stage, kind);
  const n = (field: string) => `${field}_${scope}`;
  const o = (keys: readonly string[], group: string) => keys.map((k) => ({ value: k, label: t(`${group}.${k}` as "usageOptions.daily") }));
  const toolOptions = tools.map((x) => ({ value: x, label: x }));
  return (
    <div className="space-y-5 border-t border-zinc-800 pt-4">
      {f.usage && (
        <Q label={t("usage")}>
          <Radios name={n("usage")} options={o(USAGE_LEVELS, "usageOptions")} />
        </Q>
      )}
      {f.ease && (
        <Q label={t("ease")}>
          <Numbers name={n("ease")} from={1} to={5} low={t("easyLow")} high={t("easyHigh")} />
        </Q>
      )}
      {f.satisfaction && (
        <Q label={t("satisfaction")}>
          <Numbers name={n("satisfaction")} from={1} to={5} low={t("satLow")} high={t("satHigh")} />
        </Q>
      )}
      {f.expectation && (
        <Q label={stage === "using" ? t("expectationUsing") : t("expectationTesting")}>
          <div role="radiogroup" className="grid gap-2">
            {EXPECTATIONS.map((e) => (
              <label key={e} className={choice}>
                <input type="radio" name={n("expectation")} value={e} className="mt-0.5" />
                {t(`expectationOptions.${e}`)}
              </label>
            ))}
          </div>
        </Q>
      )}

      {f.measures && measures && measures.measures.length > 0 && <MeasureInputs measures={measures.measures} suffix={measures.suffix} />}

      {f.hoursSaved && (
        <Q label={`${t("hoursSaved")} (${t("optional")})`} help={t("hoursSavedHelp")}>
          <div className="flex items-center gap-2">
            <Input name={n("hoursSaved")} inputMode="decimal" maxLength={5} className="w-24" aria-label={t("hoursSaved")} />
            <span className="text-sm text-zinc-400">{t("hoursUnit")}</span>
          </div>
        </Q>
      )}
      {f.errors && (
        <Q label={t("errors")}>
          <Radios name={n("errorsLevel")} options={o(ERROR_LEVELS, "errorsOptions")} />
          <div className="mt-2 flex items-center gap-2">
            <Input name={n("errorsCount")} inputMode="numeric" maxLength={6} className="w-24" aria-label={t("errorsCount")} />
            <span className="text-xs text-zinc-500">{t("errorsCount")}</span>
          </div>
        </Q>
      )}

      {f.tools && (
        <div className="space-y-5 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3.5">
          <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t(`toolsTitle.${kind}`)}</p>
          {toolOptions.length > 0 && (
            <>
              <Q label={t(`toolsWorked.${kind}`)}>
                <Checks name={n("toolsWorked")} options={toolOptions} />
              </Q>
              <Q label={t(`toolsNotWorked.${kind}`)}>
                <Checks name={n("toolsNotWorked")} options={toolOptions} />
              </Q>
            </>
          )}
          {kind !== "custom" && (
            <Q label={t("toolOther")}>
              <Input name={n("toolOther")} maxLength={200} aria-label={t("toolOther")} />
            </Q>
          )}
          {f.score10 && (
            <Q label={t(`score10.${kind === "custom" ? "custom" : "prompts"}`)}>
              <Numbers name={n("score10")} from={0} to={10} />
            </Q>
          )}
          {f.trust && (
            <Q label={t("trust")}>
              <Radios name={n("trust")} options={o(TRUST_LEVELS, "trustOptions")} />
            </Q>
          )}
          <Q label={t("whyGood")}>
            <Checks name={n("whyGood")} options={o(WHY_GOOD, "whyGoodOptions")} />
          </Q>
          <Q label={t("whyBad")}>
            <Checks name={n("whyBad")} options={o(WHY_BAD, "whyBadOptions")} />
          </Q>
        </div>
      )}

      {f.working && (
        <Q label={t("working")} help={t("workingHelp")}>
          <Textarea name={n("working")} rows={2} maxLength={3000} aria-label={t("working")} />
        </Q>
      )}
      {f.friction && (
        <Q label={t("friction")} help={t("frictionHelp")}>
          <Textarea name={n("friction")} rows={2} maxLength={3000} aria-label={t("friction")} />
        </Q>
      )}
      {f.help && (
        <Q label={t("help")} help={t("helpHelp")}>
          <Textarea name={n("help")} rows={2} maxLength={3000} aria-label={t("help")} />
        </Q>
      )}

      {f.blockers && (
        <Q label={t("blockers")}>
          <div className="grid gap-2">
            {BLOCKERS.map((b) => (
              <label key={b} className={choice}>
                <input type="checkbox" name={n("blockers")} value={b} className="mt-0.5" />
                {t(`blockerOptions.${b}`)}
              </label>
            ))}
          </div>
        </Q>
      )}
      {f.note && (
        <Q label={t("note")} help={stage === "not_started" ? t("noteHelp") : undefined}>
          <Textarea name={n("note")} rows={2} maxLength={3000} aria-label={t("note")} />
        </Q>
      )}
    </div>
  );
}

function StagePicker({ t, scope, stage, onPick }: { t: TFn; scope: string; stage: FollowupStage | undefined; onPick: (s: FollowupStage) => void }) {
  return (
    <Q label={t("stageQuestion")}>
      <div role="radiogroup" className="flex flex-wrap gap-2">
        {FOLLOWUP_STAGES.map((s) => (
          <label key={s} className={chip}>
            <input type="radio" name={`stage_${scope}`} value={s} className="sr-only" checked={stage === s} onChange={() => onPick(s)} />
            {t(`stageShort.${s}`)}
          </label>
        ))}
      </div>
      {stage && <p className="text-[11px] text-zinc-500">{t(`stage.${stage}.hint`)}</p>}
    </Q>
  );
}

/**
 * The follow-up check-in, one card per problem on a single screen (problems that share one solution share a
 * card). Picking where you are (using it, trying it out, not started) opens the questions right there, adapted
 * to the stage and to how the solution was delivered. Cards left alone are not sent. Whatever is typed is kept
 * on this device as it is typed (see the draft code), so leaving and coming back loses nothing.
 */
export function FollowupSheet({
  locale,
  projectSlug,
  userId,
  scope,
  items,
  backHref,
}: {
  locale: string;
  projectSlug: string;
  /** The signed-in person, so a draft on a shared computer is never shown to someone else. */
  userId: string;
  /** What this sheet covers ("all", or one problem's id): drafts are kept per scope. */
  scope: string;
  items: SheetItem[];
  backHref?: string;
}) {
  const t = useTranslations("Followup");
  const [state, action, pending] = useActionState<FormState, FormData>(submitFollowups, {});
  const [stages, setStages] = useState<Record<string, FollowupStage | undefined>>({});
  const [draftSaved, setDraftSaved] = useState(false);
  const [restored, setRestored] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const draft = useRef<Map<string, string[]>>(new Map());
  const timer = useRef<number | undefined>(undefined);
  const key = `portal-followup-draft:${userId}:${projectSlug}:${scope}`;
  const entries = useMemo(() => layoutEntries(items), [items]);

  // Bring back a draft: the chosen stages first (they decide which fields exist), the fields after (see apply).
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const saved = JSON.parse(raw) as { at: number; entries: [string, string[]][] };
      if (!saved || Date.now() - saved.at > DRAFT_DAYS * 86_400_000) {
        window.localStorage.removeItem(key);
        return;
      }
      draft.current = new Map(saved.entries);
      const picked: Record<string, FollowupStage | undefined> = {};
      for (const [name, values] of saved.entries) {
        if (name.startsWith("stage_") && (FOLLOWUP_STAGES as readonly string[]).includes(values[0])) picked[name.slice(6)] = values[0] as FollowupStage;
      }
      setStages(picked);
      setRestored(true);
      setDraftSaved(true);
    } catch {
      // Storage blocked or damaged: the form simply starts empty.
    }
  }, [key]);

  // Put saved values into the fields that exist now. Runs again when a card opens, so its fields get theirs.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    draft.current.forEach((values, name) => {
      if (name.startsWith("stage_")) return;
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(`[name="${CSS.escape(name)}"]`).forEach((el) => {
        if (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox")) el.checked = values.includes(el.value);
        else el.value = values[0] ?? "";
      });
    });
  }, [stages, restored]);

  // The draft is cleared once the answers are really sent.
  useEffect(() => {
    if (!state.ok) return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // nothing to clear
    }
  }, [state.ok, key]);

  const snapshot = () => {
    const form = formRef.current;
    if (!form) return;
    const next = new Map<string, string[]>();
    new FormData(form).forEach((value, name) => {
      if (typeof value !== "string" || value === "" || SKIP_NAMES.test(name)) return;
      next.set(name, [...(next.get(name) ?? []), value]);
    });
    draft.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        if (next.size === 0) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify({ at: Date.now(), entries: Array.from(next.entries()) }));
        setDraftSaved(next.size > 0);
      } catch {
        // Storage full or blocked: typing still works, it just is not kept.
      }
    }, 400);
  };

  const clearDraft = () => {
    window.clearTimeout(timer.current);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // nothing to clear
    }
    draft.current = new Map();
    formRef.current?.reset();
    setStages({});
    setDraftSaved(false);
  };

  // Sent by hand rather than as the form's `action`: React clears a form after its action runs, which would
  // wipe everything the person typed if the server answered with an error.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };

  if (state.ok) {
    return (
      <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
        <h2 className="text-xl font-semibold text-white">{t("thanksTitle")}</h2>
        <p className="mx-auto max-w-md text-sm text-zinc-300">{t("thanksQuick")}</p>
        {backHref && (
          <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
            {t("backToList")}
          </Link>
        )}
      </div>
    );
  }

  const pick = (k: string) => (s: FollowupStage) => setStages((prev) => ({ ...prev, [k]: s }));
  const folderOf = (e: (typeof entries)[number]) => (e.type === "single" ? e.item.folder : e.items[0].folder);
  const folders = Array.from(new Set(entries.map(folderOf)));

  return (
    <form ref={formRef} onSubmit={submit} onChange={snapshot} className="space-y-8">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      {restored && <p className="rounded-md border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">{t("draftRestored")}</p>}
      {folders.map((folder) => (
        <section key={folder} className="space-y-3">
          {folders.length > 1 && <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{folder}</h2>}
          <ul className="space-y-4">
            {entries
              .filter((e) => folderOf(e) === folder)
              .map((e) => {
                const stage = stages[e.key];
                if (e.type === "single") {
                  const i = e.item;
                  return (
                    <li key={e.key} className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4 sm:p-5">
                      <input type="hidden" name="ids" value={i.id} />
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {i.code && <span className="font-mono text-xs text-zinc-400">{i.code}</span>}
                          <Pill kind="milestone" value={i.status} label={i.statusLabel} />
                          <span className="text-xs text-zinc-500">{t(`kind.${i.kind}`)}</span>
                          {i.round && <span className="text-xs text-emerald-400">{t("sent", { n: i.round })}</span>}
                        </div>
                        <p className="break-words text-sm font-medium text-zinc-100">{i.title}</p>
                      </div>
                      <StagePicker t={t} scope={i.id} stage={stage} onPick={pick(e.key)} />
                      {stage && <AnswerFields t={t} scope={i.id} stage={stage} kind={i.kind} tools={i.tools} measures={{ measures: i.measures, suffix: `_${i.id}` }} />}
                    </li>
                  );
                }
                // One solution that answers several problems: talk about it once, then add per problem what differs.
                const first = e.items[0];
                const tools = Array.from(new Set(e.items.flatMap((m) => m.tools)));
                return (
                  <li key={e.key} className="space-y-4 rounded-xl border border-zinc-700 bg-zinc-900/40 p-4 sm:p-5">
                    <input type="hidden" name="groups" value={e.key} />
                    {e.items.map((m) => (
                      <input key={m.id} type="hidden" name={`gm_${e.key}`} value={m.id} />
                    ))}
                    <div className="space-y-2">
                      <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("groupBadge")}</p>
                      <p className="break-words text-sm font-semibold text-zinc-100">{e.group.title}</p>
                      <ul className="space-y-1">
                        {e.items.map((m) => (
                          <li key={m.id} className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
                            {m.code && <span className="font-mono text-zinc-400">{m.code}</span>}
                            <span>{m.title}</span>
                            <Pill kind="milestone" value={m.status} label={m.statusLabel} />
                            {m.round && <span className="text-emerald-400">{t("sent", { n: m.round })}</span>}
                          </li>
                        ))}
                      </ul>
                      <p className="text-[11px] text-zinc-500">{t("groupIntro")}</p>
                    </div>
                    <StagePicker t={t} scope={e.key} stage={stage} onPick={pick(e.key)} />
                    {stage && (
                      <>
                        <AnswerFields t={t} scope={e.key} stage={stage} kind={first.kind} tools={tools} />
                        {(stage === "using" || stage === "testing") && e.items.some((m) => m.measures.length > 0) && (
                          <div className="space-y-4 border-t border-zinc-800 pt-4">
                            <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("groupPerProblem")}</p>
                            {e.items.map((m) => (
                              <div key={m.id} className="space-y-2">
                                <p className="text-sm font-medium text-zinc-100">
                                  {m.code && <span className="mr-2 font-mono text-xs text-zinc-400">{m.code}</span>}
                                  {m.title}
                                </p>
                                <MeasureInputs measures={m.measures} suffix={`_${m.id}`} />
                              </div>
                            ))}
                          </div>
                        )}
                        <div className="space-y-3 border-t border-zinc-800 pt-4">
                          {e.items.map((m) => (
                            <Q key={m.id} label={`${m.code ?? m.title}: ${t("groupComment")}`}>
                              <Textarea name={`comment_${m.id}`} rows={2} maxLength={1500} aria-label={`${m.code ?? m.title} ${t("groupComment")}`} />
                            </Q>
                          ))}
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
          </ul>
        </section>
      ))}

      {state.error && (
        <p role="alert" className="text-xs text-red-400">
          {state.error === "invalid"
            ? t("errorQuickInvalid")
            : state.error === "denied"
              ? t("errorDenied")
              : state.error === "rate"
                ? t("errorRate")
                : t("errorGeneric")}
        </p>
      )}
      <div className="space-y-2 border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : t("sendQuick")}
        </Button>
        <p className="text-xs text-zinc-500">{t("quickHelp")}</p>
        {draftSaved && (
          <p className="text-xs text-zinc-500">
            {t("draftSaved")}{" "}
            <button type="button" onClick={clearDraft} className="underline underline-offset-4 hover:text-zinc-200">
              {t("draftClear")}
            </button>
          </p>
        )}
      </div>
    </form>
  );
}
