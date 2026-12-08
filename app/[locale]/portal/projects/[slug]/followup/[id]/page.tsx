import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BackLink } from "@/components/portal/BackLink";
import { FollowupSheet } from "@/components/portal/FollowupSheet";
import { Markdown } from "@/components/portal/Markdown";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { askAboutProblem, teamSaidSection } from "@/lib/portal/followup";
import { listMyFollowups } from "@/lib/portal/followup-queries";
import { measuresFor } from "@/lib/portal/measures";
import { getProblem, getProjectShell } from "@/lib/portal/queries";
import { toolKind, toolOptions } from "@/lib/portal/tools";

/**
 * One problem's check-in (a direct link to a single problem). It opens with what the person told us at the
 * start and what we proposed, so the questions can be answered against the original expectation.
 */
export default async function FollowupProblemPage(props: { params: Promise<{ locale: string; slug: string; id: string }> }) {
  const { locale, slug, id } = await props.params;
  setRequestLocale(locale);
  const { supabase, user, isAdmin } = await requireUser(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const project = await getProjectShell(supabase, slug);
  if (!project) notFound();

  const [problem, mine, t, tp] = await Promise.all([
    getProblem(supabase, project.id, id, { asClient: isAdmin }),
    listMyFollowups(supabase, project.id, user.id),
    getTranslations("Followup"),
    getTranslations("Portal"),
  ]);
  if (!problem || !askAboutProblem(problem.status)) notFound();

  const said = teamSaidSection(problem.solution);
  const round = Math.max(0, ...mine.filter((f) => f.milestoneId === id).map((f) => f.round));
  const listHref = `/portal/projects/${slug}/followup`;
  const folder = project.departments.find((d) => d.id === problem.departmentId)?.name ?? tp("deptProjectWide");

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-2xl space-y-8 px-6">
        <BackLink fallbackHref={listHref} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {t("backToList")}
        </BackLink>
        <SectionHeader as="h1" index={problem.code ?? "00"} label={t("formTitle")} title={problem.title} description={t("formIntro")} />

        <div className="space-y-4 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-5">
          <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{said ? t("startedWith") : t("startedWithNone")}</h2>
          {said && <Markdown>{said}</Markdown>}
          {problem.summary && (
            <div className="space-y-1.5 border-t border-zinc-800 pt-4">
              <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("weProposed")}</h2>
              <p className="text-sm leading-relaxed text-zinc-300">{problem.summary}</p>
            </div>
          )}
        </div>

        <FollowupSheet
          locale={locale}
          projectSlug={slug}
          userId={user.id}
          scope={id}
          backHref={listHref}
          items={[
            {
              id,
              code: problem.code,
              title: problem.title,
              status: problem.status,
              statusLabel: tp(`milestoneStatus.${problem.status}`),
              folder,
              departmentId: problem.departmentId,
              round: round || null,
              measures: measuresFor(problem.code),
              kind: toolKind(problem.delivery),
              tools: toolOptions(problem.code, problem.delivery),
            },
          ]}
        />
      </div>
    </div>
  );
}
