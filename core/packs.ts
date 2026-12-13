// The one pack OPERATOR still installs (docs/setup.md): setup's Chief of Staff, a data file in packs/. Department and agent
// packs left with the agents (decided 2026-12-13); community skills are read by core/skills-catalog.ts. check:packs checks
// the file. Nothing else in the app reads packs/.
import { packProblems, type DepartmentPack } from "@/core/pack-rules";
import { OPERATOR_VERSION } from "@/core/version";
import chiefOfStaff from "@/packs/chief-of-staff.json";

const problems = packProblems(chiefOfStaff, OPERATOR_VERSION);
if (problems.length) throw new Error(`packs/chief-of-staff.json is malformed: ${problems.join("; ")}`);

/** Setup's Chief of Staff: the company seat's agent, off duty, for the store snapshot and the brand interview. */
export const SETUP_PACK: DepartmentPack = chiefOfStaff as DepartmentPack;
