"use client";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2 } from "lucide-react";
import { submitFollowup, type FormState } from "@/app/[locale]/portal/actions";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import {
  BLOCKERS,
  ERROR_LEVELS,
  EXPECTATIONS,
  FOLLOWUP_STAGES,
  USAGE_LEVELS,
  fieldsFor,
  type FollowupStage,
} from "@/lib/portal/followup";
import type { Measure } from "@/lib/portal/measures";
import { Field } from "./Field";
import { MeasureInputs } from "./MeasureInputs";

const choice =
  "flex cursor-pointer items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3.5 text-sm text-zinc-200 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-900";
const pill =
  "cursor-pointer rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-2 text-sm text-zinc-300 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-100 has-[:checked]:text-zinc-900";

/** A row of options where exactly one can be picked (or none: they are all optional). */
function Pills({ name, options }: { name: string; options: { value: string; label: string }[] }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o.value} className={pill}>
          <input type="radio" name={name} value={o.value} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** 1 to 5, with a word at each end so nobody has to guess which way is good. */
function Scale({ name, low, high }: { name: string; low: string; high: string }) {
  return (
    <div className="space-y-1.5">
      <div role="radiogroup" className="flex gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={`${pill} flex h-10 w-12 items-center justify-center px-0`}>
            <input type="radio" name={name} value={n} className="sr-only" />
            {n}
          </label>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-zinc-500" style={{ maxWidth: "17rem" }}>
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  );
}

/**
 * The check-in form. The first question is where the person is (using it, still testing, not started);
 * the questions after it depend on that answer (see fieldsFor), so someone who has barely opened the
 * tool, or hasn't started, is never asked to score it. Questions that don't apply aren't rendered, so
 * they aren't sent either.
 */
export function FollowupForm({
  locale,
  projectSlug,
  milestoneId,
  initialStage,
  round,
  backHref,
  measures,
}: {
  locale: string;
  projectSlug: string;
  milestoneId: string;
  initialStage: FollowupStage;
  round: number;
  backHref: string;
  /** What the diagnosis recorded for this problem, to compare today's numbers with. */
  measures: Measure[];
}) {
  const t = useTranslations("Followup");
  const [state, action, pending] = useActionState<FormState, FormData>(submitFollowup, {});
  const [stage, setStage] = useState<FollowupStage>(initialStage);
  const f = fieldsFor(stage);
  let n = 1;
  const idx = () => String(n++).padStart(2, "0");

  if (state.ok) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-8 text-center space-y-4">
        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
        <h2 className="text-xl font-semibold text-white">{t("thanksTitle")}</h2>
        <p className="mx-auto max-w-md text-sm text-zinc-300">
          {stage === "using" ? t("thanksUsing") : stage === "testing" ? t("thanksTesting") : t("thanksNotStarted")}
        </p>
        <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
          {t("backToList")}
        </Link>
      </div>
    );
  }

  const opts = (keys: readonly string[], group: "usageOptions" | "errorsOptions") =>
    keys.map((k) => ({ value: k, label: t(`${group}.${k}` as "usageOptions.daily") }));

  // Sent by hand rather than as the form's `action`: React clears a form after its action runs, which
  // would wipe everything the person typed if the server answered with an error.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };

  const section = (title: string): ReactNode => (
    <h3 className="border-t border-zinc-800 pt-5 text-xs font-mono uppercase tracking-wider text-zinc-500">{title}</h3>
  );

  return (
    <form onSubmit={submit} className="space-y-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <input type="hidden" name="milestoneId" value={milestoneId} />

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-zinc-100">{t("stageQuestion")}</legend>
        <p className="text-xs text-zinc-500">{t("stageHelp")}</p>
        <div className="grid gap-2.5">
          {FOLLOWUP_STAGES.map((s) => (
            <label key={s} className={choice}>
              <input
                type="radio"
                name="stage"
                value={s}
                checked={stage === s}
                onChange={() => setStage(s)}
                className="mt-1"
              />
              <span>
                <span className="block font-medium text-zinc-100">{t(`stage.${s}.title`)}</span>
                <span className="block text-xs text-zinc-400">{t(`stage.${s}.hint`)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {(f.usage || f.ease || f.satisfaction || f.expectation) && section(t("sectionScore"))}

      {f.usage && (
        <Field index={idx()} label={t("usage")}>
          <Pills name="usage" options={opts(USAGE_LEVELS, "usageOptions")} />
        </Field>
      )}
      {f.ease && (
        <Field index={idx()} label={t("ease")}>
          <Scale name="ease" low={t("easyLow")} high={t("easyHigh")} />
        </Field>
      )}
      {f.hoursSaved && (
        <Field index={idx()} label={`${t("hoursSaved")} (${t("optional")})`} help={t("hoursSavedHelp")} htmlFor="f-hours">
          <div className="flex items-center gap-2">
            <Input id="f-hours" name="hoursSaved" inputMode="decimal" maxLength={5} className="w-24" />
            <span className="text-sm text-zinc-400">{t("hoursUnit")}</span>
          </div>
        </Field>
      )}
      {f.errors && (
        <Field index={idx()} label={t("errors")}>
          <div className="space-y-3">
            <Pills name="errorsLevel" options={opts(ERROR_LEVELS, "errorsOptions")} />
            <div className="flex items-center gap-2">
              <Input name="errorsCount" inputMode="numeric" maxLength={6} className="w-24" aria-label={t("errorsCount")} />
              <span className="text-xs text-zinc-500">{t("errorsCount")}</span>
            </div>
          </div>
        </Field>
      )}
      {f.satisfaction && (
        <Field index={idx()} label={t("satisfaction")}>
          <Scale name="satisfaction" low={t("satLow")} high={t("satHigh")} />
        </Field>
      )}
      {f.expectation && (
        <Field index={idx()} label={stage === "using" ? t("expectationUsing") : t("expectationTesting")}>
          <div role="radiogroup" className="grid gap-2">
            {EXPECTATIONS.map((e) => (
              <label key={e} className={choice}>
                <input type="radio" name="expectation" value={e} className="mt-1" />
                {t(`expectationOptions.${e}`)}
              </label>
            ))}
          </div>
        </Field>
      )}

      {f.measures && measures.length > 0 && <MeasureInputs measures={measures} />}

      {(f.working || f.friction || f.help) && section(t("sectionNotes"))}
      {f.working && (
        <Field index={idx()} label={t("working")} help={t("workingHelp")} htmlFor="f-working">
          <Textarea id="f-working" name="working" rows={3} maxLength={3000} />
        </Field>
      )}
      {f.friction && (
        <Field index={idx()} label={t("friction")} help={t("frictionHelp")} htmlFor="f-friction">
          <Textarea id="f-friction" name="friction" rows={3} maxLength={3000} />
        </Field>
      )}
      {f.help && (
        <Field index={idx()} label={t("help")} help={t("helpHelp")} htmlFor="f-help">
          <Textarea id="f-help" name="help" rows={3} maxLength={3000} />
        </Field>
      )}

      {f.blockers && (
        <>
          {section(t("sectionStart"))}
          <Field index={idx()} label={t("blockers")}>
            <div className="grid gap-2">
              {BLOCKERS.map((b) => (
                <label key={b} className={choice}>
                  <input type="checkbox" name="blockers" value={b} className="mt-1" />
                  {t(`blockerOptions.${b}`)}
                </label>
              ))}
            </div>
          </Field>
        </>
      )}
      {f.note && (
        <Field index={idx()} label={t("note")} help={t("noteHelp")} htmlFor="f-note">
          <Textarea id="f-note" name="note" rows={3} maxLength={3000} />
        </Field>
      )}

      {state.error && (
        <p role="alert" className="text-xs text-red-400">
          {state.error === "invalid"
            ? t("errorInvalid")
            : state.error === "denied"
              ? t("errorDenied")
              : state.error === "rate"
                ? t("errorRate")
                : t("errorGeneric")}
        </p>
      )}

      <div className="flex items-center gap-4 border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : t("send")}
        </Button>
        <span className="text-xs text-zinc-500">{t("round", { n: round })}</span>
      </div>
    </form>
  );
}
