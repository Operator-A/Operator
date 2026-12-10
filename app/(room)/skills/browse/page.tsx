import { requireSession } from "@/dashboard/data";
import { browseView } from "@/dashboard/skills";
import { SkillsBrowse } from "@/dashboard/components/skills";
import { addCatalogSkill, importSkillMd } from "@/dashboard/skillActions";
import { atLeast } from "@/core/roles";

// Browse more (docs/skills.md, skills library slice 3): built-in skills that ship with OPERATOR and community skills from
// Operator-A/packs, each added to the library on for no one, and Import a SKILL.md (words only). One read round: the
// session, then the library and the community catalog together (read at most once an hour). Owner only to add.
export default async function BrowseSkills() {
  const [me, v] = await Promise.all([requireSession(), browseView()]);
  const owner = atLeast(me.role, "owner");
  return <SkillsBrowse v={v} owner={owner} act={owner ? { add: addCatalogSkill, imp: importSkillMd } : null} />;
}
