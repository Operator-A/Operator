import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { libraryView } from "@/dashboard/skills";
import { SkillsLibrary } from "@/dashboard/components/skills";
import { discardSkillSuggestion, keepSkillSuggestion } from "@/dashboard/skillActions";
import { readFilter } from "@/core/skill-rules";
import { atLeast } from "@/core/roles";

// Skills (docs/skills.md, skills library slice 1): the business's library, each skill with who has it on and its uses over
// 30 days. Two read rounds: the roster, time zone and session, then the library in one parallel round (core/skills.ts).
// The chip is in the address (?show=own), so Back works.
export default async function Skills({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [r, tz, me, sp] = await Promise.all([getRoster(), getTz(), requireSession(), searchParams]);
  const v = await libraryView({ byId: r.byId, chart: r.chart, now: r.now, grants: r.grants, tz });
  return <SkillsLibrary v={v} filter={readFilter(sp.show)} owner={atLeast(me.role, "owner")} act={atLeast(me.role, "owner") ? { keep: keepSkillSuggestion, discard: discardSkillSuggestion } : null} />;
}
