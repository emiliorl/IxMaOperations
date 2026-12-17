import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/portal/BackLink";
import { ConfirmButton } from "@/components/portal/ConfirmButton";
import { ToolsForm, type ToolProblem, type ToolTeam } from "@/components/portal/ToolsForm";
import { buttonVariants } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { getProjectDetail } from "@/lib/portal/queries";
import { recommendedFor } from "@/lib/portal/tool-catalog";
import { listTeamNeeds, listTeamTools } from "@/lib/portal/team-tools-queries";
import { removeTeamTool } from "@/app/[locale]/portal/actions";

/** The AI-tools form: which tools the person's team uses, has connected, or would like to connect. Linking a tool to a problem is optional. */
export default async function ToolsPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const { supabase, user, isAdmin } = await requireUser(locale);
  const project = await getProjectDetail(supabase, slug, { asClient: isAdmin });
  if (!project) notFound();

  const [mine, myNeeds, t] = await Promise.all([listTeamTools(supabase, project.id, { userId: user.id }), listTeamNeeds(supabase, project.id, { userId: user.id }), getTranslations("Tools")]);

  // Teams the person can open = the folders of the problems they can see (the owner sees every folder of the project).
  const folderName = new Map(project.departments.map((d) => [d.id, d.name]));
  const teamIds = isAdmin ? project.departments.map((d) => d.id) : Array.from(new Set(project.milestones.map((m) => m.departmentId).filter((id): id is string => Boolean(id))));
  const teams: ToolTeam[] = teamIds.map((id) => ({ id, name: folderName.get(id) ?? "—" })).sort((a, b) => a.name.localeCompare(b.name));
  const problems: ToolProblem[] = project.milestones.map((m) => ({ id: m.id, code: m.code, title: m.title, teamId: m.departmentId, tools: recommendedFor(m.code) }));
  const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-3xl space-y-8 px-6">
        <BackLink fallbackHref={`/portal/projects/${slug}`} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {project.name}
        </BackLink>
        <SectionHeader as="h1" index="00" label={t("eyebrow")} title={t("title")} description={t("intro")} />

        {isAdmin && (
          <Link href={`/portal/projects/${slug}/tools/responses`} className={buttonVariants({ variant: "outline" })}>
            {t("seeResponses")}
          </Link>
        )}

        <ToolsForm locale={locale} projectSlug={slug} teams={teams} problems={problems} backHref={`/portal/projects/${slug}`} initialNeeds={myNeeds[0] ?? null} />

        {mine.length > 0 && (
          <section className="space-y-3 border-t border-zinc-800 pt-8">
            <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("mineTitle")}</h2>
            <ul className="space-y-2">
              {mine.map((row) => (
                <li key={row.id} className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/30 p-3 text-sm">
                  <div className="min-w-0 space-y-0.5">
                    <p className="break-words font-medium text-zinc-100">{row.name}</p>
                    <p className="text-xs text-zinc-400">
                      {[t(`state.${row.state}`), t(`kind.${row.kind}`), row.departmentId && folderName.get(row.departmentId), dateFmt.format(new Date(row.createdAt))].filter(Boolean).join(" · ")}
                    </p>
                    {row.use && <p className="break-words text-xs text-zinc-500">{row.use}</p>}
                  </div>
                  <form action={removeTeamTool}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="projectSlug" value={slug} />
                    <input type="hidden" name="toolId" value={row.id} />
                    <ConfirmButton confirmText={t("removeConfirm")} className="shrink-0 text-xs text-zinc-500 underline underline-offset-4 hover:text-red-300">
                      {t("remove")}
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
            <p className="text-xs text-zinc-500">{t("mineHelp")}</p>
          </section>
        )}
      </div>
    </div>
  );
}
