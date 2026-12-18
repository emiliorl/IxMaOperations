"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { requestPasswordReset, type ResetRequestState } from "@/app/[locale]/portal/actions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Field } from "./Field";

export function ForgotPasswordForm({ locale }: { locale: string }) {
  const t = useTranslations("Portal");
  const [state, action, pending] = useActionState<ResetRequestState, FormData>(requestPasswordReset, {});

  return (
    <form action={action} className="rounded-lg border border-zinc-800/80 bg-zinc-900/30 overflow-hidden">
      <div className="p-5 sm:p-6 space-y-5">
        <input type="hidden" name="locale" value={locale} />
        <Field index="01" label={t("email")} htmlFor="forgot-email">
          <Input id="forgot-email" name="email" type="email" autoComplete="username" required />
        </Field>
        {state.sent && (
          <p role="status" className="text-xs text-emerald-400 leading-relaxed">{t("forgotSent")}</p>
        )}
        {state.error && (
          <p role="alert" className="text-xs text-red-400">
            {t(state.error === "rate" ? "forgotRate" : state.error === "unavailable" ? "forgotUnavailable" : "forgotInvalid")}
          </p>
        )}
      </div>
      <div className="border-t border-zinc-800 bg-zinc-900/40 px-5 py-4 sm:px-6">
        <Button type="submit" size="lg" disabled={pending} className="gap-2 w-full sm:w-auto">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />}
          {pending ? t("forgotSending") : t("forgotSend")}
        </Button>
      </div>
    </form>
  );
}
