import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { teammatePage } from "@/core/teammates";
import { TeammateView } from "@/dashboard/components/team";
import { atLeast } from "@/core/roles";
import { MODEL_LIST } from "@/integrations/models";

// A teammate's page (docs/job-maps.md, jobs slice 3b): how it works, its record, lessons and the jobs it works in.
const MODELS = MODEL_LIST.map((m) => ({ id: m.id, label: m.label }));
export default async function Teammate({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, requireSession()]);
  const t = await teammatePage(id);
  if (!t) notFound();
  return <TeammateView t={t} owner={atLeast(me.role, "owner")} models={MODELS} />;
}
