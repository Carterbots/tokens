"use client";

import { useMemo, useState } from "react";
import type { TokenContributionData } from "@/lib/types";
import { DataInput } from "@/components/DataInput";
import { Panel } from "@/components/ui/primitives";
import { PageHeader } from "@/components/layout/PageHeader";
import { useLocale, useT } from "@/components/layout/LocaleProvider";
import { ProfileView } from "@/components/profile/ProfileView";
import { ProfileToday } from "@/components/profile/ProfileToday";
import {
  ProfileContributionGraph,
  ProfileHabits,
  ProfileModels,
  ProfileUsageChart,
  TokenBreakdown,
} from "@/components/profile";

type Period = "all" | "month" | "week";

function periodStart(period: Period): string | null {
  if (period === "all") return null;
  const now = new Date();
  const start =
    period === "month"
      ? new Date(now.getFullYear(), now.getMonth(), 1)
      : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return start.toISOString().slice(0, 10);
}

export default function LocalClient() {
  const t = useT();
  const locale = useLocale();
  const [data, setData] = useState<TokenContributionData | null>(null);
  const [period, setPeriod] = useState<Period>("all");

  const contributions = useMemo(() => {
    if (!data) return [];
    const start = periodStart(period);
    return start ? data.contributions.filter((c) => c.date >= start) : data.contributions;
  }, [data, period]);

  const stats = useMemo(() => {
    const sum = (pick: (c: (typeof contributions)[number]) => number) =>
      contributions.reduce((acc, c) => acc + pick(c), 0);
    return {
      totalTokens: sum((c) => c.totals.tokens),
      totalCost: sum((c) => c.totals.cost),
      inputTokens: sum((c) => c.tokenBreakdown.input),
      outputTokens: sum((c) => c.tokenBreakdown.output),
      cacheReadTokens: sum((c) => c.tokenBreakdown.cacheRead),
      cacheWriteTokens: sum((c) => c.tokenBreakdown.cacheWrite),
      reasoningTokens: sum((c) => c.tokenBreakdown.reasoning),
      submissionCount: sum((c) => c.clients.length),
      activeDays: contributions.filter((c) => c.totals.tokens > 0).length,
      sessionCount: sum((c) => c.totals.messages),
    };
  }, [contributions]);

  const models = useMemo(() => {
    const byModel = new Map<string, { name: string; tokens: number; cost: number }>();
    for (const day of contributions) {
      for (const client of day.clients) {
        const entry = byModel.get(client.modelId) || { name: client.modelId, tokens: 0, cost: 0 };
        entry.tokens +=
          client.tokens.input +
          client.tokens.output +
          client.tokens.cacheRead +
          client.tokens.cacheWrite +
          client.tokens.reasoning;
        entry.cost += client.cost;
        byModel.set(client.modelId, entry);
      }
    }
    return [...byModel.values()].sort((a, b) => b.tokens - a.tokens);
  }, [contributions]);

  if (!data) {
    return (
      <main id="main-content" className="bg-background px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-[820px]">
          <PageHeader title={t("settings.local.title")} description={t("settings.local.description")} />
          <DataInput onDataLoaded={setData} />
        </div>
      </main>
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const yesterdayIso = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const byDate = new Map(data.contributions.map((c) => [c.date, c]));

  return (
    <>
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-6 sm:px-6">
        <Panel className="p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-muted-foreground">{t("settings.local.dataLoaded")}</span>
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {t("settings.local.dateRange", {
                start: data.meta.dateRange.start,
                end: data.meta.dateRange.end,
              })}
            </span>
            <span className="text-border">|</span>
            <span className="font-mono tabular-nums font-semibold text-primary">
              {t("settings.local.costTotal", {
                cost: `$${data.summary.totalCost.toLocaleString(locale, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`,
              })}
            </span>
            <span className="text-border">|</span>
            <span className="text-muted-foreground">
              {t("settings.local.activeDays", { count: data.summary.activeDays })}
            </span>
            <button
              onClick={() => setData(null)}
              className="ml-auto inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition hover:border-foreground/20 hover:bg-muted"
            >
              {t("settings.local.loadDifferent")}
            </button>
          </div>
        </Panel>
      </div>

      {/* After import, show the same user panel as a public profile. */}
      <ProfileView
        user={{
          username: "Carterbots",
          displayName: "Carterbots",
          avatarUrl: null,
          createdAt: data.meta.dateRange.start || new Date().toISOString(),
          rank: null,
        }}
        stats={stats}
        updatedAt={data.meta.dateRange.end || null}
        clients={data.summary.clients}
        models={models}
        hasBackfill
        period={period}
        onPeriodChange={setPeriod}
        onEmbedClick={() => {
          void navigator.clipboard?.writeText(
            `<iframe src="${window.location.href}" width="820" height="600" frameborder="0"></iframe>`,
          );
        }}
        activity={
          contributions.length > 0 ? (
            <ProfileContributionGraph contributions={contributions} />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {t("profile.activity.empty")}
            </p>
          )
        }
        today={
          <ProfileToday
            day={byDate.get(todayIso) ?? null}
            yesterday={byDate.get(yesterdayIso) ?? null}
          />
        }
        usageChart={
          contributions.length > 0 ? (
            <ProfileUsageChart contributions={contributions} />
          ) : undefined
        }
        habits={
          contributions.length > 0 ? <ProfileHabits contributions={contributions} /> : undefined
        }
        breakdown={<TokenBreakdown stats={stats} />}
        modelsSection={
          <ProfileModels
            models={models.map((m) => m.name)}
            modelUsage={models.map((m) => ({
              model: m.name,
              tokens: m.tokens,
              cost: m.cost,
              percentage: stats.totalCost ? (m.cost / stats.totalCost) * 100 : 0,
            }))}
          />
        }
      />
    </>
  );
}
