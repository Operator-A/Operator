import { notFound } from "next/navigation";
import { getTz } from "@/dashboard/data";
import { loadHandbookRows } from "@/core/handbook";
import { POLICY_IDS, VOICE_IDS, draftsOf, keptOf, keptRowsOf } from "@/core/handbook-rules";
import { ChapterPane } from "@/dashboard/components/handbookChapter";

// A Handbook chapter page (handbook slice 1): Policies (five short forms) or Voice (the brand book's six sections, which
// were Company > Brand). One read of the handbook's live rows.

const CH = {
  policies: { title: "Policies", ids: POLICY_IDS, about: "How the business works: shipping, returns and refunds, discounts, selling to other businesses and customer care. Every agent reads the kept ones; they never change a cap." },
  voice: { title: "Voice", ids: VOICE_IDS, about: "Your brand book: why you exist, who you serve, your story, how you sound, what you talk about and how you look. Every agent reads the kept sections on each run." },
} as const;

export default async function ChapterPage({ params }: { params: Promise<{ chapter: string }> }) {
  const { chapter } = await params;
  if (chapter !== "policies" && chapter !== "voice") notFound();
  const c = CH[chapter];
  const [rows, tz] = await Promise.all([loadHandbookRows(), getTz()]);
  return <ChapterPane title={c.title} about={c.about} ids={c.ids} kept={keptOf(rows)} drafts={draftsOf(rows)} keptRows={keptRowsOf(rows)} tz={tz} />;
}
