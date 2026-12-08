import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/portal/BackLink";
import { FollowupSheet, type SheetItem } from "@/components/portal/FollowupSheet";
import { buttonVariants } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
import { askAboutProblem } from "@/lib/portal/followup";
import { measuresFor } from "@/lib/portal/measures";
import { toolKind, toolOptions } from "@/lib/portal/tools";
import { listMyFollowups } from "@/lib/portal/followup-queries";
import { getProjectDetail } from "@/lib/portal/queries";

/**
 * The one link to send a team: every problem this person can see on the project, with what they have
 * already answered. Nothing here scores or ranks anyone; a problem still in progress is shown as
 * exactly that.
 */
export default async function FollowupListPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const { supabase, user, isAdmin } = await requireUser(locale);
  const project = await getProjectDetail(supabase, slug, { asClient: isAdmin });
  if (!project) notFound();

  const [mine, t, tp] = await Promise.all([
    listMyFollowups(supabase, project.id, user.id),
    getTranslations("Followup"),
    getTranslations("Portal"),
  ]);
  const rounds = new Map<string, number>();
  for (const f of mine) rounds.set(f.milestoneId, Math.max(rounds.get(f.milestoneId) ?? 0, f.round));

  // Problems nobody has started or that are blocked are not asked about; hidden ones never reach this list.
  const folderName = new Map(project.departments.map((d) => [d.id, d.name]));
  const items: SheetItem[] = project.milestones
    .filter((m) => askAboutProblem(m.status))
    .map((m) => ({
      id: m.id,
      code: m.code,
      title: m.title,
      status: m.status,
      statusLabel: tp(`milestoneStatus.${m.status}`),
      folder: m.departmentId ? (folderName.get(m.departmentId) ?? "—") : tp("deptProjectWide"),
      departmentId: m.departmentId,
      round: rounds.get(m.id) ?? null,
      measures: measuresFor(m.code),
      kind: toolKind(m.delivery),
      tools: toolOptions(m.code, m.delivery),
    }));

  return (
    <div className="py-10 md:py-14">
      <div className="container mx-auto max-w-3xl space-y-8 px-6">
        <BackLink fallbackHref={`/portal/projects/${slug}`} className="text-xs text-zinc-500 underline underline-offset-4 hover:text-zinc-200">
          {project.name}
        </BackLink>
        <SectionHeader as="h1" index="00" label={t("eyebrow")} title={t("listTitle")} description={t("listIntro")} />

        {isAdmin && (
          <Link href={`/portal/projects/${slug}/followup/responses`} className={buttonVariants({ variant: "outline" })}>
            {t("seeResponses")}
          </Link>
        )}

        {items.length === 0 ? <p className="text-sm text-zinc-400">{t("listEmpty")}</p> : <FollowupSheet locale={locale} projectSlug={slug} userId={user.id} scope="all" items={items} />}
      </div>
    </div>
  );
}
