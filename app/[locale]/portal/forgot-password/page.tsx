import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect, Link } from "@/i18n/navigation";
import { ForgotPasswordForm } from "@/components/portal/ForgotPasswordForm";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { currentUser } from "@/lib/portal/auth";
import { supabaseConfigured } from "@/lib/supabase/server";

export default async function PortalForgotPasswordPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  if (!supabaseConfigured()) notFound();
  if (await currentUser()) redirect({ href: "/portal", locale });

  const t = await getTranslations("Portal");
  return (
    <div className="py-16 md:py-24">
      <div className="container mx-auto px-6 max-w-lg space-y-8">
        <SectionHeader as="h1" index="00" label={t("eyebrow")} title={t("forgotTitle")} description={t("forgotDescription")} />
        <ForgotPasswordForm locale={locale} />
        <Link href="/portal/login" className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-4">
          {t("backToSignIn")}
        </Link>
      </div>
    </div>
  );
}
