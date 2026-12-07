"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/Input";
import type { Measure } from "@/lib/portal/measures";

/**
 * "Against what you told us": for each measure of the problem, the starting point and the target from the
 * diagnosis next to a number box for today's value. `suffix` keeps names unique when several problems share
 * one form (the quick check-in). All answers are optional.
 */
export function MeasureInputs({ measures, suffix = "" }: { measures: Measure[]; suffix?: string }) {
  const t = useTranslations("Followup");
  if (measures.length === 0) return null;
  return (
    <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3.5">
      <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">{t("measuresTitle")}</p>
      {measures.map((m) => {
        const id = `m-${m.key}${suffix}`;
        return (
          <div key={m.key} className="space-y-1.5">
            <label htmlFor={id} className="block text-sm text-zinc-100">
              {m.label}
            </label>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              {t("measureStart")}: {m.baselineText} · {t("measureTarget")}: {m.targetText}
            </p>
            <div className="flex items-center gap-2">
              <Input id={id} name={`m_${m.key}${suffix}`} inputMode="decimal" maxLength={9} className="w-28" placeholder={t("measureToday")} />
              <span className="text-sm text-zinc-400">{m.unit}</span>
            </div>
          </div>
        );
      })}
      <p className="text-[11px] text-zinc-500">{t("measuresHelp")}</p>
    </div>
  );
}
