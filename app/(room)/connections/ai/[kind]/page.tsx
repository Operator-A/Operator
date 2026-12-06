import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { AI_KINDS, isAiKind, type AiKind } from "@/dashboard/ai-kinds";
import { ClaudeCard, GatewayCard, LiveEventsCard, ModelKeysCard } from "@/dashboard/components/aiCards";
import { SkelPane } from "@/dashboard/components/skeletons";

// Connections › AI models (connections at a glance slice 5, decided 2026-12-05): Claude, the AI Gateway, other
// models and live events each get a page of their own, opened from the tiles under the grid. The card reads its
// service, so it streams in behind a skeleton (docs/speed.md).
export default async function AiPage({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ kind }, sp, me] = await Promise.all([params, searchParams, requireSession()]);
  if (!isAiKind(kind)) notFound();
  const a = AI_KINDS.find((x) => x.kind === kind)!;
  const owner = me.role === "owner";
  return (
    <div className="cx">
      <Link href="/connections" className="cx-back"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>Connections</Link>
      <div className="cx-title"><h1 className="h1">{a.name}</h1><span className="muted">{a.line}</span></div>
      <Suspense fallback={<SkelPane />}><AiCard kind={kind} owner={owner} query={sp} /></Suspense>
    </div>
  );
}

/** The kind's card, as it was on the grid page. Each reads its service. */
function AiCard({ kind, owner, query }: { kind: AiKind; owner: boolean; query: Record<string, string | undefined> }) {
  if (kind === "claude") return <ClaudeCard owner={owner} query={query} />;
  if (kind === "gateway") return <GatewayCard owner={owner} />;
  if (kind === "models") return <ModelKeysCard owner={owner} />;
  return <LiveEventsCard owner={owner} />;
}
