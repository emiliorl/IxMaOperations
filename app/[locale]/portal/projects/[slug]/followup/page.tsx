import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { BackLink } from "@/components/portal/BackLink";
import { Pill } from "@/components/portal/Pills";
import { buttonVariants } from "@/components/ui/Button";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { requireUser } from "@/lib/portal/auth";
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

  const folderName = new Map(project.departments.map((d) => [d.id, d.name]));
  const groups = new Map<string, typeof project.milestones>();
  for (const m of project.milestones) {
    const key = m.departmentId ? (folderName.get(m.departmentId) ?? "—") : tp("deptProjectWide");
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }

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

        {project.milestones.length === 0 && <p className="text-sm text-zinc-400">{t("listEmpty")}</p>}

        {Array.from(groups.entries()).map(([folder, items]) => (
          <section key={folder} className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-zinc-500">{folder}</h2>
            <ul className="space-y-2.5">
              {items.map((m) => {
                const round = rounds.get(m.id);
                return (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/30 p-4">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {m.code && <span className="font-mono text-xs text-zinc-400">{m.code}</span>}
                        <Pill kind="milestone" value={m.status} label={tp(`milestoneStatus.${m.status}`)} />
                        <span className={`text-xs ${round ? "text-emerald-400" : "text-zinc-500"}`}>
                          {round ? t("sent", { n: round }) : t("notSent")}
                        </span>
                      </div>
                      <p className="break-words text-sm font-medium text-zinc-100">{m.title}</p>
                    </div>
                    <Link
                      href={`/portal/projects/${slug}/followup/${m.id}`}
                      className={buttonVariants({ variant: round ? "outline" : "default", size: "sm" })}
                    >
                      {round ? t("giveAgain") : t("giveFeedback")}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
