"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, Loader2, Plus, X } from "lucide-react";
import { submitTeamTools, type FormState } from "@/app/[locale]/portal/actions";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import { TOOL_KINDS, TOOL_PLANS, TOOL_STATES, TOOL_SUGGESTIONS } from "@/lib/portal/team-tools";

export interface ToolTeam {
  id: string;
  name: string;
}
export interface ToolProblem {
  id: string;
  code: string | null;
  title: string;
  teamId: string | null;
}

const chip =
  "cursor-pointer rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-100 has-[:checked]:text-zinc-900";

function Q({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-zinc-100">{label}</p>
      {help && <p className="text-[11px] leading-relaxed text-zinc-500">{help}</p>}
      {children}
    </div>
  );
}

function Radios({ name, options, defaultValue }: { name: string; options: { value: string; label: string }[]; defaultValue?: string }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o.value} className={chip}>
          <input type="radio" name={name} value={o.value} defaultChecked={o.value === defaultValue} className="sr-only" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/** One tool: what it is, where it stands, what it is for. Everything but the name is optional. */
function ToolCard({ n, teams, problems, onRemove, removable }: { n: number; teams: ToolTeam[]; problems: ToolProblem[]; onRemove: () => void; removable: boolean }) {
  const t = useTranslations("Tools");
  const [state, setState] = useState<string>("using");
  const field = (name: string) => `${name}_${n}`;
  const connectLabel = state === "wish" ? t("connectsToWish") : t("connectsTo");
  return (
    <li className="space-y-5 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4 sm:p-5">
      <input type="hidden" name="rows" value={n} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <label htmlFor={field("name")} className="text-sm font-medium text-zinc-100">
            {t("nameLabel")}
          </label>
          <Input id={field("name")} name={field("name")} list="tool-suggestions" maxLength={120} placeholder={t("namePlaceholder")} autoComplete="off" />
        </div>
        {removable && (
          <button type="button" onClick={onRemove} aria-label={t("removeCard")} className="mt-6 rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <Q label={t("stateLabel")}>
        <div role="radiogroup" className="flex flex-wrap gap-2" onChange={(e) => setState((e.target as HTMLInputElement).value)}>
          {TOOL_STATES.map((s) => (
            <label key={s} className={chip}>
              <input type="radio" name={field("state")} value={s} defaultChecked={s === "using"} className="sr-only" />
              {t(`state.${s}`)}
            </label>
          ))}
        </div>
      </Q>

      <Q label={t("useLabel")} help={t("useHelp")}>
        <Textarea name={field("use")} rows={3} maxLength={1500} aria-label={t("useLabel")} />
      </Q>

      <Q label={connectLabel} help={t("connectsHelp")}>
        <Input name={field("connectsTo")} maxLength={300} placeholder={t("connectsPlaceholder")} aria-label={connectLabel} />
      </Q>

      <Q label={t("kindLabel")}>
        <Radios name={field("kind")} defaultValue="app" options={TOOL_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))} />
      </Q>

      <Q label={t("linkLabel")} help={t("linkHelp")}>
        <Input name={field("link")} maxLength={500} inputMode="url" placeholder="https://" aria-label={t("linkLabel")} />
      </Q>

      <Q label={t("planLabel")}>
        <Radios name={field("plan")} options={TOOL_PLANS.map((p) => ({ value: p, label: t(`plan.${p}`) }))} />
      </Q>

      <Q label={t("expectationLabel")} help={t("expectationHelp")}>
        <Textarea name={field("expectation")} rows={2} maxLength={1500} aria-label={t("expectationLabel")} />
      </Q>

      {teams.length > 1 && (
        <Q label={t("teamLabel")}>
          <select name={field("department")} defaultValue="" className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100" aria-label={t("teamLabel")}>
            <option value="">{t("teamNone")}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </Q>
      )}
      {teams.length === 1 && <input type="hidden" name={field("department")} value={teams[0].id} />}

      {problems.length > 0 && (
        <details className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
          <summary className="cursor-pointer text-sm font-medium text-zinc-100">{t("problemsLabel")}</summary>
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">{t("problemsHelp")}</p>
          <ul className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
            {problems.map((p) => (
              <li key={p.id}>
                <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-300">
                  <input type="checkbox" name={field("problems")} value={p.id} className="mt-0.5" />
                  <span>
                    {p.code && <span className="mr-1.5 font-mono text-zinc-400">{p.code}</span>}
                    {p.title}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export function ToolsForm({ locale, projectSlug, teams, problems, backHref }: { locale: string; projectSlug: string; teams: ToolTeam[]; problems: ToolProblem[]; backHref: string }) {
  const t = useTranslations("Tools");
  const [state, action, pending] = useActionState<FormState, FormData>(submitTeamTools, {});
  const [cards, setCards] = useState<number[]>([0]);
  const next = useRef(1);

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
        <p className="mx-auto max-w-md text-sm text-zinc-300">{t("thanksBody")}</p>
        <Link href={backHref} className={buttonVariants({ variant: "outline" })}>
          {t("backToProject")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <datalist id="tool-suggestions">
        {TOOL_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <ul className="space-y-4">
        {cards.map((n) => (
          <ToolCard key={n} n={n} teams={teams} problems={problems} removable={cards.length > 1} onRemove={() => setCards((c) => c.filter((x) => x !== n))} />
        ))}
      </ul>
      <button
        type="button"
        onClick={() => setCards((c) => [...c, next.current++])}
        disabled={cards.length >= 20}
        className="inline-flex items-center gap-2 rounded-md border border-dashed border-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        {t("addAnother")}
      </button>

      {state.error && (
        <p role="alert" className="text-xs text-red-400">
          {state.error === "invalid" ? t("errorInvalid") : state.error === "denied" ? t("errorDenied") : state.error === "rate" ? t("errorRate") : t("errorGeneric")}
        </p>
      )}
      <div className="space-y-2 border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : t("send")}
        </Button>
        <p className="text-xs text-zinc-500">{t("sendHelp")}</p>
      </div>
    </form>
  );
}
