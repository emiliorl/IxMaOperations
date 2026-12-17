"use client";

import { startTransition, useActionState, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Bot,
  Check,
  CheckCircle2,
  Clapperboard,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  PenTool,
  Plus,
  Sparkles,
  Table2,
  Workflow,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { submitTeamTools, type FormState } from "@/app/[locale]/portal/actions";
import { Button, buttonVariants } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Link } from "@/i18n/navigation";
import { CONNECTION_SUGGESTIONS, categoryOf, iconFor, problemsForTool, sameTool, toolTiles, type ToolCategory } from "@/lib/portal/tool-catalog";
import { GAP_OPTIONS, LEARN_OPTIONS } from "@/lib/portal/team-needs";
import type { NeedsRow } from "@/lib/portal/team-tools-queries";
import { STOP_REASONS, TOOL_KINDS, TOOL_PLANS, TOOL_STATES, TOOL_SUGGESTIONS, toolKey } from "@/lib/portal/team-tools";

export interface ToolTeam {
  id: string;
  name: string;
}
export interface ToolProblem {
  id: string;
  code: string | null;
  title: string;
  teamId: string | null;
  /** The tools the plan recommends for this problem. */
  tools: string[];
}

const chip =
  "cursor-pointer rounded-md border border-zinc-800 bg-zinc-900/40 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-600 has-[:checked]:border-zinc-300 has-[:checked]:bg-zinc-100 has-[:checked]:text-zinc-900";

const CATEGORY_ICON: Record<ToolCategory, LucideIcon> = {
  assistant: Bot,
  image: ImageIcon,
  video: Clapperboard,
  meetings: Mic,
  automation: Workflow,
  workspace: Table2,
  bim: PenTool,
  other: Wrench,
};
const STATE_ICON: Record<(typeof TOOL_STATES)[number], LucideIcon> = { using: CheckCircle2, connected: Link2, wish: Sparkles, former: History };

/** A coloured badge with the tool's initial and its category icon: easy to spot at a glance. */
const BADGE_COLORS = ["bg-sky-500/20 text-sky-300", "bg-violet-500/20 text-violet-300", "bg-emerald-500/20 text-emerald-300", "bg-amber-500/20 text-amber-300", "bg-rose-500/20 text-rose-300", "bg-teal-500/20 text-teal-300"];
function ToolBadge({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const Icon = CATEGORY_ICON[categoryOf(name)];
  const src = iconFor(name);
  const hash = Array.from(toolKey(name)).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const box = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size === "sm" ? 20 : 26} height={size === "sm" ? 20 : 26} className={`${box} shrink-0 rounded-lg bg-white/95 object-contain p-1`} aria-hidden />;
  }
  return (
    <span className={`relative flex shrink-0 items-center justify-center rounded-lg ${box} ${name.trim() ? BADGE_COLORS[hash % BADGE_COLORS.length] : "bg-zinc-800 text-zinc-500"}`} aria-hidden>
      {name.trim() ? <span className="text-sm font-semibold">{name.trim().charAt(0).toUpperCase()}</span> : <Icon className="h-4 w-4" />}
      {name.trim() && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-zinc-950 p-0.5">
          <Icon className="h-2.5 w-2.5" />
        </span>
      )}
    </span>
  );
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

interface CardData {
  n: number;
  name: string;
  /** Problems ticked from the start (when the card was made from a tile). */
  picked: string[];
}

/** One tool. The three things that matter come first; everything else sits under "more details". */
function ToolCard({
  card,
  teams,
  problems,
  onName,
  onRemove,
  removable,
}: {
  card: CardData;
  teams: ToolTeam[];
  problems: ToolProblem[];
  onName: (name: string) => void;
  onRemove: () => void;
  removable: boolean;
}) {
  const t = useTranslations("Tools");
  const n = card.n;
  const field = (name: string) => `${name}_${n}`;
  const [state, setState] = useState<(typeof TOOL_STATES)[number]>("using");
  const [connects, setConnects] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>(card.picked);
  const suggested = useMemo(() => problemsForTool(card.name, problems), [card.name, problems]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const connectionList = connects.split(",").map((x) => x.trim()).filter(Boolean);
  const hasConnection = (value: string) => connectionList.some((p) => p.toLowerCase() === value.toLowerCase());
  /** Tapping a suggestion adds it to the field; tapping it again takes it off. What was typed by hand stays. */
  const toggleConnection = (value: string) => setConnects((hasConnection(value) ? connectionList.filter((p) => p.toLowerCase() !== value.toLowerCase()) : [...connectionList, value]).join(", "));
  const former = state === "former";
  const connectLabel = state === "wish" ? t("connectsToWish") : t("connectsTo");

  return (
    <li className="space-y-5 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4 sm:p-5">
      <input type="hidden" name="rows" value={n} />
      <input type="hidden" name={field("state")} value={state} />
      {picked.map((id) => (
        <input key={id} type="hidden" name={field("problems")} value={id} />
      ))}

      <div className="flex items-center gap-3">
        <ToolBadge name={card.name} />
        <div className="min-w-0 flex-1">
          <Input
            name={field("name")}
            value={card.name}
            onChange={(e) => onName(e.target.value)}
            list="tool-suggestions"
            maxLength={120}
            placeholder={t("namePlaceholder")}
            autoComplete="off"
            aria-label={t("nameLabel")}
          />
        </div>
        {removable && (
          <button type="button" onClick={onRemove} aria-label={t("removeCard")} className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div role="radiogroup" aria-label={t("stateLabel")} className="grid gap-2 sm:grid-cols-2">
        {TOOL_STATES.map((s) => {
          const Icon = STATE_ICON[s];
          const on = state === s;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setState(s)}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${on ? "border-zinc-300 bg-zinc-100 text-zinc-900" : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-600"}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {t(`state.${s}`)}
            </button>
          );
        })}
      </div>

      <Q label={former ? t("useLabelFormer") : t("useLabel")}>
        <Textarea name={field("use")} rows={2} maxLength={1500} placeholder={t("usePlaceholder")} aria-label={t("useLabel")} />
      </Q>

      {former && (
        <Q label={t("whyStoppedLabel")} help={t("whyStoppedHelp")}>
          <div className="flex flex-wrap gap-2">
            {STOP_REASONS.map((r) => {
              const on = reasons.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setReasons((prev) => (on ? prev.filter((x) => x !== r) : [...prev, r]))}
                  className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition-colors ${on ? "border-amber-400/60 bg-amber-500/10 text-amber-200" : "border-zinc-800 text-zinc-300 hover:border-zinc-500"}`}
                >
                  {on && <Check className="h-3 w-3" />}
                  {t(`stopReason.${r}`)}
                </button>
              );
            })}
          </div>
          {reasons.map((r) => (
            <input key={r} type="hidden" name={field("stopReasons")} value={r} />
          ))}
          <Textarea name={field("stopNote")} rows={2} maxLength={1500} placeholder={t("whyStoppedPlaceholder")} aria-label={t("whyStoppedLabel")} />
        </Q>
      )}

      {!former && (
      <Q label={connectLabel} help={t("connectsHelp")}>
        <div className="flex flex-wrap gap-1.5">
          {CONNECTION_SUGGESTIONS.map((c) => {
            const on = hasConnection(c);
            const icon = iconFor(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleConnection(c)}
                aria-pressed={on}
                className={`flex items-center gap-1.5 rounded-full border py-1 pl-1.5 pr-2.5 text-[11px] transition-colors ${on ? "border-emerald-400/60 bg-emerald-500/10 text-emerald-200" : "border-zinc-800 text-zinc-400 hover:border-zinc-500 hover:text-zinc-100"}`}
              >
                {icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={icon} alt="" width={14} height={14} className="h-3.5 w-3.5 rounded-sm bg-white/95 object-contain" aria-hidden />
                ) : (
                  <span className="flex h-3.5 w-3.5 items-center justify-center rounded-sm bg-zinc-700 text-[9px] font-semibold text-zinc-200" aria-hidden>{c.charAt(0)}</span>
                )}
                {c}
                {on && <Check className="h-3 w-3" />}
              </button>
            );
          })}
        </div>
        <Input name={field("connectsTo")} value={connects} onChange={(e) => setConnects(e.target.value)} maxLength={300} placeholder={t("connectsPlaceholder")} aria-label={connectLabel} />
      </Q>
      )}

      {suggested.length > 0 && (
        <Q label={t("suggestedProblems")} help={t("suggestedProblemsHelp")}>
          <div className="flex flex-wrap gap-2">
            {suggested.map((p) => {
              const on = picked.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggle(p.id)}
                  aria-pressed={on}
                  title={p.title}
                  className={`flex max-w-full items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${on ? "border-emerald-400/60 bg-emerald-500/10 text-emerald-200" : "border-zinc-800 text-zinc-300 hover:border-zinc-500"}`}
                >
                  {on && <Check className="h-3 w-3 shrink-0" />}
                  <span className="truncate">{p.code ?? p.title}</span>
                </button>
              );
            })}
          </div>
        </Q>
      )}

      <details className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
        <summary className="cursor-pointer text-sm font-medium text-zinc-100">{t("moreDetails")}</summary>
        <div className="mt-4 space-y-5">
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
          {problems.length > 0 && (
            <Q label={t("problemsLabel")} help={t("problemsHelp")}>
              <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {problems.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-300">
                      <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} className="mt-0.5" />
                      <span>
                        {p.code && <span className="mr-1.5 font-mono text-zinc-400">{p.code}</span>}
                        {p.title}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </Q>
          )}
        </div>
      </details>
      {teams.length === 1 && <input type="hidden" name={field("department")} value={teams[0].id} />}
    </li>
  );
}

/** The team part: what they hope to achieve, where the team falls short, where this person struggles, what they want to learn. All optional. */
function NeedsSection({ teams, initial }: { teams: ToolTeam[]; initial: NeedsRow | null }) {
  const t = useTranslations("Tools");
  const [comfort, setComfort] = useState<string>(initial?.comfort ? String(initial.comfort) : "");
  const [gaps, setGaps] = useState<string[]>(initial?.gaps ?? []);
  const [learn, setLearn] = useState<string[]>(initial?.learn ?? []);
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
        <h2 className="text-sm font-semibold text-white">{t("needsTitle")}</h2>
        <p className="text-xs leading-relaxed text-zinc-500">{t("needsIntro")}</p>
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
        <Textarea name="needs_goals" rows={3} maxLength={2000} defaultValue={initial?.goals ?? ""} placeholder={t("goalsPlaceholder")} aria-label={t("goalsLabel")} />
      </Q>

      <Q label={t("gapsLabel")} help={t("gapsHelp")}>
        {ticks("needs_gaps", GAP_OPTIONS, gaps, setGaps, (o) => t(`gapOption.${o}`))}
        <Textarea name="needs_gapNote" rows={2} maxLength={2000} defaultValue={initial?.gapNote ?? ""} placeholder={t("gapNotePlaceholder")} aria-label={t("gapsLabel")} />
      </Q>

      <Q label={t("struggleLabel")} help={t("struggleHelp")}>
        <Textarea name="needs_struggles" rows={3} maxLength={2000} defaultValue={initial?.struggles ?? ""} aria-label={t("struggleLabel")} />
      </Q>

      <Q label={t("learnLabel")}>
        {ticks("needs_learn", LEARN_OPTIONS, learn, setLearn, (o) => t(`learnOption.${o}`))}
        <Textarea name="needs_learnNote" rows={2} maxLength={2000} defaultValue={initial?.learnNote ?? ""} placeholder={t("learnNotePlaceholder")} aria-label={t("learnLabel")} />
      </Q>

      {teams.length > 1 && (
        <Q label={t("teamLabel")}>
          <select name="needs_department" defaultValue={initial?.departmentId ?? ""} className="h-10 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100" aria-label={t("teamLabel")}>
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

export function ToolsForm({ locale, projectSlug, teams, problems, backHref, initialNeeds }: { locale: string; projectSlug: string; teams: ToolTeam[]; problems: ToolProblem[]; backHref: string; initialNeeds: NeedsRow | null }) {
  const t = useTranslations("Tools");
  const [state, action, pending] = useActionState<FormState, FormData>(submitTeamTools, {});
  const [cards, setCards] = useState<CardData[]>([{ n: 0, name: "", picked: [] }]);
  const next = useRef(1);
  const tiles = useMemo(() => toolTiles(problems), [problems]);

  const added = (name: string) => cards.some((c) => toolKey(c.name) === toolKey(name));
  /** A tile fills the first empty card, or opens a new one; the problems that recommend the tool are ticked for them. */
  const addTool = (name: string) => {
    if (added(name)) return;
    const picked = problemsForTool(name, problems).map((p) => p.id);
    setCards((prev) => {
      const empty = prev.findIndex((c) => c.name.trim() === "");
      if (empty >= 0) return prev.map((c, i) => (i === empty ? { ...c, name, picked } : c));
      return [...prev, { n: next.current++, name, picked }];
    });
  };
  /** Tapping a ticked tile takes the tool off again (its card goes; the last card is just emptied). */
  const removeTool = (name: string) =>
    setCards((prev) => {
      const rest = prev.filter((c) => toolKey(c.name) !== toolKey(name));
      return rest.length > 0 ? rest : [{ n: next.current++, name: "", picked: [] }];
    });
  const addBlank = () => setCards((prev) => [...prev, { n: next.current++, name: "", picked: [] }]);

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

  const tileGroups = [
    { key: "fromProblems", label: t("tilesFromProblems"), list: tiles.filter((x) => x.fromProblems) },
    { key: "common", label: t("tilesCommon"), list: tiles.filter((x) => !x.fromProblems) },
  ].filter((g) => g.list.length > 0);
  const filled = cards.filter((c) => c.name.trim()).length;

  return (
    <form onSubmit={submit} className="space-y-8">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="projectSlug" value={projectSlug} />
      <datalist id="tool-suggestions">
        {TOOL_SUGGESTIONS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      <NeedsSection teams={teams} initial={initialNeeds} />

      <h2 className="border-t border-zinc-800 pt-8 text-lg font-semibold text-white">{t("toolsSectionTitle")}</h2>
      <section className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/20 p-4 sm:p-5">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white">{t("tilesTitle")}</h3>
          <p className="text-xs text-zinc-500">{t("tilesHelp")}</p>
        </div>
        {tileGroups.map((g) => (
          <div key={g.key} className="space-y-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">{g.label}</p>
            <div className="flex flex-wrap gap-2">
              {g.list.map((tile) => {
                const on = added(tile.name);
                return (
                  <button
                    key={tile.name}
                    type="button"
                    onClick={() => (on ? removeTool(tile.name) : addTool(tile.name))}
                    aria-pressed={on}
                    title={on ? t("tileRemove") : undefined}
                    className={`flex items-center gap-2 rounded-lg border py-1.5 pl-1.5 pr-3 text-xs transition-colors ${on ? "border-emerald-400/50 bg-emerald-500/10 text-emerald-200" : "border-zinc-800 bg-zinc-900/40 text-zinc-200 hover:border-zinc-500"}`}
                  >
                    <ToolBadge name={tile.name} size="sm" />
                    {tile.name}
                    {on && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <button type="button" onClick={addBlank} className="flex items-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white">
          <Plus className="h-4 w-4" />
          {t("tileOther")}
        </button>
      </section>

      <ul className="space-y-4">
        {cards.map((card) => (
          <ToolCard
            key={card.n}
            card={card}
            teams={teams}
            problems={problems}
            removable={cards.length > 1}
            onName={(name) => setCards((prev) => prev.map((c) => (c.n === card.n ? { ...c, name } : c)))}
            onRemove={() => setCards((prev) => prev.filter((c) => c.n !== card.n))}
          />
        ))}
      </ul>
      <button
        type="button"
        onClick={addBlank}
        disabled={cards.length >= 20}
        className="inline-flex items-center gap-2 rounded-md border border-dashed border-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:border-zinc-500 hover:text-white disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        {t("addOther")}
      </button>

      {state.error && (
        <p role="alert" className="text-xs text-red-400">
          {state.error === "invalid" ? t("errorInvalid") : state.error === "denied" ? t("errorDenied") : state.error === "rate" ? t("errorRate") : t("errorGeneric")}
        </p>
      )}
      <div className="space-y-2 border-t border-zinc-800 pt-5">
        <Button type="submit" size="lg" disabled={pending} className="gap-2">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("sending") : filled > 1 ? t("sendMany", { n: filled }) : t("send")}
        </Button>
        <p className="text-xs text-zinc-500">{t("sendHelp")}</p>
      </div>
    </form>
  );
}
