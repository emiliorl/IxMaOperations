"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Check, CheckCircle2, Loader2 } from "lucide-react";
import { submitTeamNeeds, type FormState } from "@/app/[locale]/portal/actions";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import { GAP_OPTIONS, LEARN_OPTIONS } from "@/lib/portal/team-needs";
import type { NeedsRow } from "@/lib/portal/team-tools-queries";
import { clearDraft, readDraft, useFormDraft, type Draft } from "./useFormDraft";

export interface TrainingTeam {
  id: string;
  name: string;
}

function Q({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-zinc-100">{label}</p>
      {help && <p className="text-[11px] leading-relaxed text-zinc-500">{help}</p>}
      {children}
    </div>
  );
}

/** The team part: what they hope to achieve, where the team falls short, where this person struggles, what they want to learn. All optional. */
function NeedsFields({ teams, initial, draft }: { teams: TrainingTeam[]; initial: NeedsRow | null; draft: Draft | null }) {
  const t = useTranslations("Tools");
  /** A saved draft (newer than what was sent) wins over the answer already on file. */
  const text = (name: string, saved: string | undefined) => (draft ? (draft[name]?.[0] ?? "") : (saved ?? ""));
  const [comfort, setComfort] = useState<string>(() => (draft ? (draft.needs_comfort?.[0] ?? "") : initial?.comfort ? String(initial.comfort) : ""));
  const [gaps, setGaps] = useState<string[]>(() => (draft ? (draft.needs_gaps ?? []) : (initial?.gaps ?? [])));
  const [learn, setLearn] = useState<string[]>(() => (draft ? (draft.needs_learn ?? []) : (initial?.learn ?? [])));
  const flip = (set: (f: (p: string[]) => string[]) => void, value: string) => set((p) => (p.includes(value) ? p.filter((x) => x !== value) : [...p, value]));
  const ticks = (name: string, options: readonly string[], list: string[], set: (f: (p: string[]) => string[]) => void, label: (o: string) => string) => (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = list.includes(o);
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => flip(set, o)}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition-colors ${on ? "border-sky-400/60 bg-sky-500/10 text-sky-200" : "border-zinc-800 text-zinc-300 hover:border-zinc-500"}`}
          >
            {on && <Check className="h-3 w-3" />}
            {label(o)}
          </button>
        );
      })}
      {list.map((o) => (
        <input key={o} type="hidden" name={name} value={o} />
      ))}
    </div>
  );
  return (
    <section className="space-y-5 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4 sm:p-5">
      <div className="space-y-1">
        {initial && <p className="text-xs text-emerald-400">{t("needsReplace")}</p>}
      </div>

      <Q label={t("comfortLabel")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-zinc-500">{t("comfortLow")}</span>
          <div role="radiogroup" aria-label={t("comfortLabel")} className="flex gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={comfort === String(n)}
                onClick={() => setComfort((c) => (c === String(n) ? "" : String(n)))}
                className={`flex h-9 w-9 items-center justify-center rounded-md border text-sm transition-colors ${comfort === String(n) ? "border-zinc-300 bg-zinc-100 text-zinc-900" : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-600"}`}
              >
                {n}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-zinc-500">{t("comfortHigh")}</span>
        </div>
        <input type="hidden" name="needs_comfort" value={comfort} />
      </Q>

      <Q label={t("goalsLabel")} help={t("goalsHelp")}>
        <Textarea name="needs_goals" rows={3} maxLength={2000} defaultValue={text("needs_goals", initial?.goals)} placeholder={t("goalsPlaceholder")} aria-label={t("goalsLabel")} />
      </Q>

      <Q label={t("gapsLabel")} help={t("gapsHelp")}>
        {ticks("needs_gaps", GAP_OPTIONS, gaps, setGaps, (o) => t(`gapOption.${o}`))}
        <Textarea name="needs_gapNote" rows={2} maxLength={2000} defaultValue={text("needs_gapNote", initial?.gapNote)} placeholder={t("gapNotePlaceholder")} aria-label={t("gapsLabel")} />
      </Q>

      <Q label={t("struggleLabel")} help={t("struggleHelp")}>
        <Textarea name="needs_struggles" rows={3} maxLength={2000} defaultValue={text("needs_struggles", initial?.struggles)} aria-label={t("struggleLabel")} />
      </Q>

      <Q label={t("learnLabel")}>
        {ticks("needs_learn", LEARN_OPTIONS, learn, setLearn, (o) => t(`learnOption.${o}`))}
        <Textarea name="needs_learnNote" rows={2} maxLength={2000} defaultValue={text("needs_learnNote", initial?.learnNote)} placeholder={t("learnNotePlaceholder")} aria-label={t("learnLabel")} />
      </Q>

      {teams.length > 1 && (
        <Q label={t("teamLabel")}>
          <select name="needs_department" defaultValue={draft ? (draft.needs_department?.[0] ?? "") : (initial?.departmentId ?? "")} className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100" aria-label={t("teamLabel")}>
            <option value="">{t("teamNone")}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </Q>
      )}
      {teams.length === 1 && <input type="hidden" name="needs_department" value={teams[0].id} />}
    </section>
  );
}

export function TrainingForm({ locale, projectSlug, userId, teams, initial, backHref, toolsHref }: { locale: string; projectSlug: string; userId: string; teams: TrainingTeam[]; initial: NeedsRow | null; backHref: string; toolsHref: string }) {
  const t = useTranslations("Tools");
  const [state, action, pending] = useActionState<FormState, FormData>(submitTeamNeeds, {});
  const formRef = useRef<HTMLFormElement>(null);
  const draftKey = `training-draft:${projectSlug}:${userId}`;
  const [draft, setDraft] = useState<{ id: number; values: Draft | null }>({ id: 0, values: null });
  useFormDraft(draftKey, formRef, !state.ok);
  // Bring back what the person had typed before a refresh or a closed tab.
  useEffect(() => {
    const saved = readDraft(draftKey);
    if (saved) setDraft({ id: 1, values: saved });
  }, [draftKey]);
  useEffect(() => {
    if (state.ok) clearDraft(draftKey);
  }, [state.ok, draftKey]);
  const startOver = () => {
    clearDraft(draftKey);
    setDraft((d) => ({ id: d.id + 1, values: null }));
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
        <p className="mx-auto max-w-md text-sm text-zinc-300">{t("trainingThanks")}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link href={toolsHref} className={buttonVariants({})}>
            {t("goToTools")} →
          </Link>
          <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
            {t("backToProject")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      {draft.values && (
        <p className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-900/60 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
          {t("draftRestored")}
          <button type="button" onClick={startOver} className="underline underline-offset-4 hover:text-emerald-100">
            {t("draftClear")}
          </button>
        </p>
      )}
      <NeedsFields key={draft.id} teams={teams} initial={initial} draft={draft.values} />
      {state.error && (
        <p role="alert" className="text-xs text-red-400">
          {state.error === "invalid" ? t("errorNeedsInvalid") : state.error === "denied" ? t("errorDenied") : state.error === "rate" ? t("errorRate") : t("errorGeneric")}
        </p>
      )}
      <div className="space-y-2 border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : t("send")}
        </Button>
        <p className="text-xs text-zinc-500">{t("trainingSendHelp")}</p>
      </div>
    </form>
  );
}
