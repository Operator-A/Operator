import "server-only";
// What pictures cost, read from the old chain picture rows (chains slice 4; chains were removed in jobs slice 2), for the
// AI Gateway card on Connections. Picture steps come back as job steps (jobs slice 5).
import { db } from "@/core/db";

/** What pictures cost since a time, by model: for the AI Gateway card on Connections (conductor ticket 1). Sums in code. */
export async function imageSpend(since: number): Promise<{ model: string; usd: number; pictures: number }[]> {
  const { data, error } = await db().from("chain_images").select("model, cost_usd").gte("created_at", new Date(since).toISOString()).limit(5000);
  if (error) throw new Error(error.message);
  const by = new Map<string, { usd: number; pictures: number }>();
  for (const r of data ?? []) {
    const t = by.get(r.model as string) ?? { usd: 0, pictures: 0 };
    t.usd += Number(r.cost_usd) || 0; t.pictures += 1;
    by.set(r.model as string, t);
  }
  return [...by].map(([model, t]) => ({ model, usd: Math.round(t.usd * 1e4) / 1e4, pictures: t.pictures }));
}

/** Picture spend this month (UTC) and over the last 7 days, by model, for the AI Gateway card. */
export async function imageSpendNow(now = Date.now()): Promise<{ month: Awaited<ReturnType<typeof imageSpend>>; week: Awaited<ReturnType<typeof imageSpend>> }> {
  const m = new Date(now); m.setUTCDate(1); m.setUTCHours(0, 0, 0, 0);
  const [month, week] = await Promise.all([imageSpend(m.getTime()), imageSpend(now - 7 * 864e5)]);
  return { month, week };
}
