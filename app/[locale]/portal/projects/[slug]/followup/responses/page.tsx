import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackLink } from "@/components/portal/BackLink";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { listProjectFollowups, type FollowupRow } from "@/lib/portal/followup-queries";
import { measuresFor, parseReported, progress, reached } from "@/lib/portal/measures";
import { getProjectDetail } from "@/lib/portal/queries";

const avg = (values: (number | null)[]): string | null => {
  const nums = values.filter((v): v is number => v !== null);
  return nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : null;
};

/**
 * Owner only: every check-in, by problem, laid out like the follow-up template (scorecard, then the
 * friction log), so it can be copied straight into the follow-up document.
 */
export default async function FollowupResponsesPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const { supabase, isAdmin } = await requireUser(locale);
  if (!isAdmin) notFound();
  const project = await getProjectDetail(supabase, slug, { includeHidden: true });
  if (!project) notFound();

  const [rows, t, tp] = await Promise.all([
    listProjectFollowups(supabase, project.id),
    getTranslations("Followup"),
    getTranslations("Portal"),
  ]);
  const byProblem = new Map<string, FollowupRow[]>();
  for (const r of rows) byProblem.set(r.milestoneId, [...(byProblem.get(r.milestoneId) ?? []), r]);
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-4xl space-y-8 px-6">
        <BackLink fallbackHref={`/portal/projects/${slug}/followup`} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {t("backToList")}
        </BackLink>
        <SectionHeader as="h1" index="00" label={t("eyebrow")} title={t("respTitle")} description={t("respIntro")} />
        {rows.length === 0 && <p className="text-sm text-zinc-400">{t("respNone")}</p>}

        {project.milestones.map((m) => {
          const list = byProblem.get(m.id) ?? [];
          const stageCount = (s: string) => list.filter((r) => r.stage === s).length;
          const ease = avg(list.map((r) => r.ease));
          const sat = avg(list.map((r) => r.satisfaction));
          const hours = list.reduce((sum, r) => sum + (r.hoursSaved ?? 0), 0);
          const blockers = new Map<string, number>();
          for (const r of list) for (const b of r.texts.blockers) blockers.set(b, (blockers.get(b) ?? 0) + 1);
          // Each person's latest number per measure (rows are newest first), then the average of those.
          const defs = measuresFor(m.code);
          const measureRows = defs.map((d) => {
            const seen = new Set<string>();
            const values: number[] = [];
            for (const r of list) {
              if (seen.has(r.userId)) continue;
              const v = parseReported(r.measures, [d])[d.key];
              if (v !== undefined) {
                seen.add(r.userId);
                values.push(v);
              }
            }
            const current = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
            return { d, current, n: values.length, prog: current === null ? null : progress(d, current), ok: current === null ? null : reached(d, current) };
          });
          // Which tools worked or did not, what helped or got in the way, and the "out of 10" scores.
          const count = (lists: string[][]) => {
            const c = new Map<string, number>();
            for (const l of lists) for (const x of l) c.set(x, (c.get(x) ?? 0) + 1);
            return Array.from(c.entries()).sort((a, b) => b[1] - a[1]);
          };
          const worked = count(list.map((r) => r.tools.worked));
          const notWorked = count(list.map((r) => r.tools.notWorked));
          const others = list.map((r) => r.tools.other).filter(Boolean);
          const whyGood = count(list.map((r) => r.tools.whyGood));
          const whyBad = count(list.map((r) => r.tools.whyBad));
          const scores = list.map((r) => r.tools.score10).filter((v): v is number => v !== null);
          const trusts = count(list.map((r) => (r.tools.trust ? [r.tools.trust] : [])));
          const hasTools = worked.length + notWorked.length + others.length + whyGood.length + whyBad.length + scores.length + trusts.length > 0;
          const withData = measureRows.filter((r) => r.current !== null);
          return (
            <section key={m.id} className="space-y-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-5">
              <div className="space-y-1">
                <p className="text-xs text-zinc-400">
                  {m.code && <span className="mr-2 font-mono">{m.code}</span>}
                  {tp(`milestoneStatusOwner.${m.status}`)}
                </p>
                <h2 className="text-base font-semibold text-white">{m.title}</h2>
              </div>
              {list.length === 0 ? (
                <p className="text-sm text-zinc-500">{t("respNoneForProblem")}</p>
              ) : (
                <>
                  <p className="text-xs text-zinc-300">
                    {[
                      t("respCount", { n: list.length }),
                      t("respStageCounts", { using: stageCount("using"), testing: stageCount("testing"), not_started: stageCount("not_started") }),
                      ease && t("respAvgEase", { v: ease }),
                      sat && t("respAvgSat", { v: sat }),
                      hours > 0 && t("respHours", { v: hours.toFixed(1) }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {defs.length > 0 && (
                    <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
                      <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">
                        {t("respMeasures")}
                        {withData.length > 0 && ` · ${t("respReachedOf", { a: withData.filter((r) => r.ok).length, b: withData.length })}`}
                      </p>
                      {measureRows.map(({ d, current, n, prog, ok }) => (
                        <div key={d.key} className="space-y-1 border-t border-zinc-800 pt-2 first:border-t-0 first:pt-0">
                          <p className="text-sm text-zinc-200">{d.label}</p>
                          <p className="text-xs text-zinc-400">
                            {t("respBaseline")}: {d.baselineText} · {t("respTarget")}: {d.targetText}
                          </p>
                          {current === null ? (
                            <p className="text-xs text-zinc-600">—</p>
                          ) : (
                            <p className={`text-xs ${ok ? "text-emerald-400" : "text-amber-300"}`}>
                              {t("respReported")}: {Number.isInteger(current) ? current : current.toFixed(1)} {d.unit} ({t("respPeople", { n })})
                              {prog !== null && ` · ${Math.round(Math.min(Math.max(prog, 0), 9.99) * 100)}%`}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {hasTools && (
                    <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-xs text-zinc-300">
                      <p className="font-mono uppercase tracking-wider text-zinc-500">{t("respTools")}</p>
                      {worked.length > 0 && <p><span className="text-emerald-400">{t("respToolsWorked")}:</span> {worked.map(([k, c]) => `${k} (${c})`).join("; ")}</p>}
                      {notWorked.length > 0 && <p><span className="text-amber-300">{t("respToolsNotWorked")}:</span> {notWorked.map(([k, c]) => `${k} (${c})`).join("; ")}</p>}
                      {others.length > 0 && <p><span className="text-zinc-500">{t("respToolsOther")}:</span> {others.join("; ")}</p>}
                      {whyGood.length > 0 && <p><span className="text-zinc-500">{t("whyGood")}</span> {whyGood.map(([k, c]) => `${t(`whyGoodOptions.${k}` as "whyGoodOptions.faster")} (${c})`).join("; ")}</p>}
                      {whyBad.length > 0 && <p><span className="text-zinc-500">{t("whyBad")}</span> {whyBad.map(([k, c]) => `${t(`whyBadOptions.${k}` as "whyBadOptions.slow")} (${c})`).join("; ")}</p>}
                      {scores.length > 0 && <p><span className="text-zinc-500">{t("respScore10")}:</span> {(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)}/10 ({scores.length})</p>}
                      {trusts.length > 0 && <p><span className="text-zinc-500">{t("trust")}</span> {trusts.map(([k, c]) => `${t(`trustOptions.${k}` as "trustOptions.yes")} (${c})`).join("; ")}</p>}
                    </div>
                  )}
                  {blockers.size > 0 && (
                    <p className="text-xs text-zinc-400">
                      {t("respBlockers")}:{" "}
                      {Array.from(blockers.entries()).map(([b, c]) => `${t(`blockerOptions.${b}`)} (${c})`).join("; ")}
                    </p>
                  )}
                  <ul className="space-y-3">
                    {list.map((r) => (
                      <li key={r.id} className="space-y-1.5 border-t border-zinc-800 pt-3 text-sm text-zinc-300">
                        <p className="text-xs text-zinc-500">
                          {r.userName} · {t(`stage.${r.stage}.title`)} · {t("round", { n: r.round })} · {dateFmt.format(new Date(r.createdAt))}
                        </p>
                        <p className="text-xs text-zinc-400">
                          {[
                            r.usage && t(`usageOptions.${r.usage}`),
                            r.tools.worked.length > 0 && `${t("respToolsWorked")}: ${r.tools.worked.join(", ")}`,
                            r.tools.notWorked.length > 0 && `${t("respToolsNotWorked")}: ${r.tools.notWorked.join(", ")}`,
                            r.ease !== null && t("respAvgEase", { v: r.ease }),
                            r.satisfaction !== null && t("respAvgSat", { v: r.satisfaction }),
                            r.hoursSaved !== null && t("respHours", { v: r.hoursSaved }),
                            r.errorsLevel && `${t("errors")} ${t(`errorsOptions.${r.errorsLevel}`)}${r.errorsCount !== null ? ` (${r.errorsCount})` : ""}`,
                            defs.length > 0 && Object.keys(parseReported(r.measures, defs)).length > 0 && defs.map((d) => { const v = parseReported(r.measures, defs)[d.key]; return v === undefined ? null : `${d.label.split("?")[0].slice(0, 60)}: ${v} ${d.unit}`; }).filter(Boolean).join(" · "),
                            r.expectation && `${t("respExpectation")}: ${t(`expectationOptions.${r.expectation}`)}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {(
                          [
                            ["respWorkingLabel", r.texts.working],
                            ["respFrictionLabel", r.texts.friction],
                            ["respHelpLabel", r.texts.help],
                            ["respNoteLabel", r.texts.note],
                          ] as const
                        ).map(([label, value]) =>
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
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
