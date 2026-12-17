import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/portal/BackLink";
import { TrainingForm, type TrainingTeam } from "@/components/portal/TrainingForm";
import { buttonVariants } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { getProjectDetail } from "@/lib/portal/queries";
import { listTeamNeeds } from "@/lib/portal/team-tools-queries";

/** The training questions: what the person hopes to achieve, where their team falls short, where they struggle and what they want to learn. */
export default async function TrainingPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const { supabase, user, isAdmin } = await requireUser(locale);
  const project = await getProjectDetail(supabase, slug, { asClient: isAdmin });
  if (!project) notFound();

  const [mine, t] = await Promise.all([listTeamNeeds(supabase, project.id, { userId: user.id }), getTranslations("Tools")]);

  // Teams the person can open = the folders of the problems they can see (the owner sees every folder of the project).
  const folderName = new Map(project.departments.map((d) => [d.id, d.name]));
  const teamIds = isAdmin ? project.departments.map((d) => d.id) : Array.from(new Set(project.milestones.map((m) => m.departmentId).filter((id): id is string => Boolean(id))));
  const teams: TrainingTeam[] = teamIds.map((id) => ({ id, name: folderName.get(id) ?? "—" })).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-3xl space-y-8 px-6">
        <BackLink fallbackHref={`/portal/projects/${slug}`} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {project.name}
        </BackLink>
        <SectionHeader as="h1" index="00" label={t("trainingEyebrow")} title={t("trainingTitle")} description={t("trainingIntro")} />
        {isAdmin && (
          <Link href={`/portal/projects/${slug}/tools/responses`} className={buttonVariants({ variant: "outline" })}>
            {t("seeResponses")}
          </Link>
        )}
        <TrainingForm locale={locale} projectSlug={slug} userId={user.id} teams={teams} initial={mine[0] ?? null} backHref={`/portal/projects/${slug}`} toolsHref={`/portal/projects/${slug}/tools`} />
      </div>
    </div>
  );
}
