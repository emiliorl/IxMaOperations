import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackLink } from "@/components/portal/BackLink";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { getProjectDetail } from "@/lib/portal/queries";
import { toolKey, TOOL_STATES } from "@/lib/portal/team-tools";
import { GAP_OPTIONS, LEARN_OPTIONS } from "@/lib/portal/team-needs";
import { listTeamNeeds, listTeamTools, type NeedsRow, type ToolRow } from "@/lib/portal/team-tools-queries";

/**
 * Owner only: every tool people listed, first by tool (who uses it, what is connected, what they want to
 * connect, what they expect), then by team, so the talk with each team can start from what they said.
 */
export default async function ToolsResponsesPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const { supabase, isAdmin } = await requireUser(locale);
  if (!isAdmin) notFound();
  const project = await getProjectDetail(supabase, slug, { includeHidden: true });
  if (!project) notFound();

  const [rows, needs, t] = await Promise.all([listTeamTools(supabase, project.id), listTeamNeeds(supabase, project.id), getTranslations("Tools")]);
  const folderName = new Map(project.departments.map((d) => [d.id, d.name]));
  const problemLabel = new Map(project.milestones.map((m) => [m.id, m.code ?? m.title]));
  const teamOf = (r: ToolRow) => (r.departmentId ? (folderName.get(r.departmentId) ?? "—") : t("noTeam"));
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const byTool = new Map<string, ToolRow[]>();
  for (const r of rows) byTool.set(toolKey(r.name), [...(byTool.get(toolKey(r.name)) ?? []), r]);
  const tools = Array.from(byTool.values()).sort((a, b) => b.length - a.length);
  const needsTeam = (r: NeedsRow) => (r.departmentId ? (folderName.get(r.departmentId) ?? "—") : t("noTeam"));
  const teams = Array.from(new Set([...rows.map(teamOf), ...needs.map(needsTeam)])).sort((a, b) => a.localeCompare(b));
  const unique = (list: string[]) => Array.from(new Set(list.map((s) => s.trim()).filter(Boolean)));

  const entry = (r: ToolRow, showTool: boolean) => (
    <li key={r.id} className="space-y-1 border-t border-zinc-800 pt-3 text-sm text-zinc-300 first:border-t-0 first:pt-0">
      <p className="text-xs text-zinc-500">
        {[showTool ? r.name : teamOf(r), r.userName, t(`state.${r.state}`), t(`kind.${r.kind}`), t(`plan.${r.plan}`), dateFmt.format(new Date(r.createdAt))].filter(Boolean).join(" · ")}
      </p>
      {r.use && <p className="whitespace-pre-wrap break-words"><span className="text-zinc-500">{t("useLabelShort")}: </span>{r.use}</p>}
      {r.state === "former" && (r.stopReasons.length > 0 || r.stopNote) && (
        <p className="whitespace-pre-wrap break-words text-amber-200/90">
          <span className="text-zinc-500">{t("whyStoppedShort")}: </span>
          {[...r.stopReasons.map((x) => t(`stopReason.${x}`)), r.stopNote].filter(Boolean).join("; ")}
        </p>
      )}
      {r.connectsTo && <p className="break-words"><span className="text-zinc-500">{r.state === "wish" ? t("connectsToWishShort") : t("connectsToShort")}: </span>{r.connectsTo}</p>}
      {r.untapped && <p className="whitespace-pre-wrap break-words"><span className="text-zinc-500">{t("untappedShort")}: </span>{r.untapped}</p>}
      {r.expectation && <p className="whitespace-pre-wrap break-words"><span className="text-zinc-500">{t("expectationShort")}: </span>{r.expectation}</p>}
      {r.link && (
        <p className="break-all text-xs">
          <a href={r.link} target="_blank" rel="noopener noreferrer" className="text-zinc-400 underline underline-offset-4 hover:text-zinc-100">{r.link}</a>
        </p>
      )}
      {r.problemIds.length > 0 && (
        <p className="text-xs text-zinc-400"><span className="text-zinc-500">{t("problemsShort")}: </span>{r.problemIds.map((id) => problemLabel.get(id) ?? "—").join(", ")}</p>
      )}
    </li>
  );

  /** What a team's people said about expectations, gaps and what to learn: counts first, then each person's words. */
  const needsBlock = (list: NeedsRow[]) => {
    if (list.length === 0) return null;
    const count = (pick: (r: NeedsRow) => string[], options: readonly string[]) =>
      options.map((o) => [o, list.filter((r) => pick(r).includes(o)).length] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const gaps = count((r) => r.gaps, GAP_OPTIONS);
    const learn = count((r) => r.learn, LEARN_OPTIONS);
    const scores = list.map((r) => r.comfort).filter((v): v is number => v !== null);
    const line = (label: string, items: readonly (readonly [string, number])[], key: "gapOption" | "learnOption") =>
      items.length > 0 && (
        <p className="text-xs text-zinc-300">
          <span className="text-zinc-500">{label}: </span>
          {items.map(([o, n]) => `${t(`${key}.${o}` as "gapOption.start")} (${n})`).join("; ")}
        </p>
      );
    return (
      <div className="space-y-2 rounded-lg border border-sky-900/50 bg-sky-950/20 p-3">
        <p className="text-xs font-mono uppercase tracking-wider text-sky-300/80">
          {[t("respNeedsTitle"), t("respAnswers", { n: list.length }), scores.length > 0 && t("respComfortAvg", { v: (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) })].filter(Boolean).join(" · ")}
        </p>
        {line(t("respGaps"), gaps, "gapOption")}
        {line(t("respLearn"), learn, "learnOption")}
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.id} className="space-y-1 border-t border-zinc-800 pt-2 text-sm text-zinc-300 first:border-t-0 first:pt-0">
              <p className="text-xs text-zinc-500">{[r.userName, r.comfort !== null && `${t("comfortShort")} ${r.comfort}/5`, dateFmt.format(new Date(r.createdAt))].filter(Boolean).join(" · ")}</p>
              {([["respGoals", r.goals], ["respGapNote", r.gapNote], ["respStruggles", r.struggles], ["respLearnNote", r.learnNote]] as const).map(([label, value]) =>
                value ? (
                  <p key={label} className="whitespace-pre-wrap break-words">
                    <span className="text-zinc-500">{t(label)}: </span>
                    {value}
                  </p>
                ) : null
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-4xl space-y-10 px-6">
        <BackLink fallbackHref={`/portal/projects/${slug}/tools`} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {t("backToForm")}
        </BackLink>
        <SectionHeader as="h1" index="00" label={t("eyebrow")} title={t("respTitle")} description={t("respIntro")} />
        {rows.length === 0 && needs.length === 0 && <p className="text-sm text-zinc-400">{t("respNone")}</p>}

        {tools.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("respByTool")}</h2>
            {tools.map((list) => {
              const count = (s: string) => list.filter((r) => r.state === s).length;
              const where = unique(list.map(teamOf));
              const connections = unique(list.map((r) => r.connectsTo));
              return (
                <div key={toolKey(list[0].name)} className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-5">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-white">{list[0].name}</h3>
                    <p className="text-xs text-zinc-300">
                      {[t("respPeople", { n: unique(list.map((r) => r.userId)).length }), ...TOOL_STATES.filter((s) => count(s) > 0).map((s) => `${t(`state.${s}`)}: ${count(s)}`), where.join(", ")].join(" · ")}
                    </p>
                    {connections.length > 0 && <p className="text-xs text-zinc-400"><span className="text-zinc-500">{t("respConnections")}: </span>{connections.join("; ")}</p>}
                  </div>
                  <ul className="space-y-3">{list.map((r) => entry(r, false))}</ul>
                </div>
              );
            })}
          </section>
        )}

        {teams.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("respByTeam")}</h2>
            {teams.map((team) => (
              <div key={team} className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-5">
                <h3 className="text-base font-semibold text-white">{team}</h3>
                {needsBlock(needs.filter((r) => needsTeam(r) === team))}
                <ul className="space-y-3">{rows.filter((r) => teamOf(r) === team).map((r) => entry(r, true))}</ul>
              </div>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
