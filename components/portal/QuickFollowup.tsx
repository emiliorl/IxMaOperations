"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2 } from "lucide-react";
import { submitQuickFollowup, type FormState } from "@/app/[locale]/portal/actions";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import { FOLLOWUP_STAGES, type FollowupStage } from "@/lib/portal/followup";
import type { Measure } from "@/lib/portal/measures";
import { MeasureInputs } from "./MeasureInputs";
import { Pill } from "./Pills";

export interface QuickItem {
  id: string;
  code: string | null;
  title: string;
  status: string;
  statusLabel: string;
  folder: string;
  /** Latest round this person already sent, if any. */
  round: number | null;
  /** Stage suggested from the problem's state. */
  suggested: FollowupStage;
  /** What the diagnosis recorded for this problem. */
  measures: Measure[];
}

const pill =
  "cursor-pointer rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-100 has-[:checked]:text-zinc-900";

/**
 * One screen for every problem: pick where you are with each, optionally rate the ease and add a line.
 * Rows left alone are not sent. "Add detail" opens the full form for that problem.
 */
export function QuickFollowup({ locale, projectSlug, items }: { locale: string; projectSlug: string; items: QuickItem[] }) {
  const t = useTranslations("Followup");
  const [state, action, pending] = useActionState<FormState, FormData>(submitQuickFollowup, {});
  const [stages, setStages] = useState<Record<string, FollowupStage | undefined>>({});

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };

  if (state.ok) {
    return (
      <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
        <h2 className="text-xl font-semibold text-white">{t("thanksTitle")}</h2>
        <p className="mx-auto max-w-md text-sm text-zinc-300">{t("thanksQuick")}</p>
      </div>
    );
  }

  const folders = Array.from(new Set(items.map((i) => i.folder)));
  return (
    <form onSubmit={submit} className="space-y-8">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      {folders.map((folder) => (
        <section key={folder} className="space-y-3">
          <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{folder}</h2>
          <ul className="space-y-3">
            {items
              .filter((i) => i.folder === folder)
              .map((i) => {
                const stage = stages[i.id];
                return (
                  <li key={i.id} className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4">
                    <input type="hidden" name="ids" value={i.id} />
                    <div className="flex flex-wrap items-center gap-2">
                      {i.code && <span className="font-mono text-xs text-zinc-400">{i.code}</span>}
                      <Pill kind="milestone" value={i.status} label={i.statusLabel} />
                      {i.round && <span className="text-xs text-emerald-400">{t("sent", { n: i.round })}</span>}
                    </div>
                    <p className="break-words text-sm font-medium text-zinc-100">{i.title}</p>
                    <div role="radiogroup" className="flex flex-wrap gap-2">
                      {FOLLOWUP_STAGES.map((s) => (
                        <label key={s} className={pill}>
                          <input
                            type="radio"
                            name={`stage_${i.id}`}
                            value={s}
                            className="sr-only"
                            checked={stage === s}
                            onChange={() => setStages((prev) => ({ ...prev, [i.id]: s }))}
                          />
                          {t(`stageShort.${s}`)}
                        </label>
                      ))}
                    </div>
                    {(stage === "using" || stage === "testing") && <MeasureInputs measures={i.measures} suffix={`_${i.id}`} />}
                    {stage && stage !== "not_started" && (
                      <div className="space-y-1.5">
                        <p className="text-xs text-zinc-400">
                          {t("ease")} <span className="text-zinc-600">({t("optional")})</span>
                        </p>
                        <div role="radiogroup" className="flex items-center gap-2">
                          <span className="text-[11px] text-zinc-500">{t("easyLow")}</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <label key={n} className={`${pill} flex h-8 w-9 items-center justify-center px-0`}>
                              <input type="radio" name={`ease_${i.id}`} value={n} className="sr-only" />
                              {n}
                            </label>
                          ))}
                          <span className="text-[11px] text-zinc-500">{t("easyHigh")}</span>
                        </div>
                      </div>
                    )}
                    {stage && (
                      <Textarea
                        name={`comment_${i.id}`}
                        rows={2}
                        maxLength={3000}
                        placeholder={stage === "not_started" ? t("commentPlaceholderStart") : t("commentPlaceholder")}
                        aria-label={t("comment")}
                      />
                    )}
                    <Link
                      href={`/portal/projects/${projectSlug}/followup/${i.id}`}
                      className="inline-block text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200"
                    >
                      {t("addDetail")}
                    </Link>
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
      <div className="border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : t("sendQuick")}
        </Button>
        <p className="mt-2 text-xs text-zinc-500">{t("quickHelp")}</p>
      </div>
    </form>
  );
}
