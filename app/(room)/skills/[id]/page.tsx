import { notFound } from "next/navigation";
import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { skillView, toolChoices } from "@/dashboard/skills";
import { NewSkill, SkillPage } from "@/dashboard/components/skills";
import { goBackSkillAt, newSkill, saveSkill, setSkillOn, takeSkillUpdate } from "@/dashboard/skillActions";
import { atLeast } from "@/core/roles";

// One skill (docs/skills.md, skills library slice 1): its steps, Uses, the agents with it, how it's going and its versions.
// /skills/new is the same page, empty, for a new one. Every tap is the owner's (dashboard/skillActions.ts).
export default async function Skill({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [r, tz, me] = await Promise.all([getRoster(), getTz(), requireSession()]);
  const owner = atLeast(me.role, "owner");
  if (id === "new") return <NewSkill choices={toolChoices()} owner={owner} create={owner ? newSkill : null} />;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const v = await skillView({ byId: r.byId, chart: r.chart, now: r.now, grants: r.grants, tz }, id, me.email);
  if (v === "missing") return <div className="dp sk"><section className="sk-card sk-empty">Skills aren’t set up yet: the database needs its skills tables.</section></div>;
  if (!v) notFound();
  return <SkillPage v={v} owner={owner} act={owner ? { save: saveSkill.bind(null, id), back: goBackSkillAt.bind(null, id), on: setSkillOn, take: takeSkillUpdate.bind(null, id) } : null} />;
}
