// The run's skill tool (docs/skills.md, skills library slice 1): opens the steps of one skill the owner switched on for
// this agent, by the short id the run's skill list shows. Built per run from the skills loaded before it started
// (core/built.ts), so it reads nothing new and can only open those. The desk group keeps it off Can do and out of
// playbooks: it comes with the run, never through a grant. Trusted: the owner wrote or kept every skill.
import { SKILL_TOOL, type RunSkill } from "@/core/skill-rules";
import type { ToolDef, ToolResult } from "@/core/tools/types";

export function skillReadTool(skills: readonly RunSkill[]): ToolDef {
  return {
    id: SKILL_TOOL, label: "Open a skill", detail: "Opens the steps of one of your skills, by its id from the skills list. Follow them when the task fits. A skill never lets you do more than your tools allow",
    kind: "read", group: "desk", trusted: true, needs: [], costUsd: 0,
    params: [{ name: "skill", type: "enum", options: skills.map((s) => s.short), description: "The skill's id, as the skills list shows it." }],
    run: async ({ skill }): Promise<ToolResult> => {
      const s = skills.find((k) => k.short === String(skill));
      if (!s) return { data: { note: "That isn't one of your skills." }, numbers: {} };
      return { data: { skill: s.short, title: s.title, when: s.when, steps: s.steps }, numbers: { skill_chars: s.steps.length } };
    },
  };
}
