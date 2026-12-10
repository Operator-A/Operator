import { notFound } from "next/navigation";
import { addDeskLine, deskFileRemove, setRunLength, stopLongRun, deskUploadDone, deskUploadStart, editLeftOff, graduateAgent, keepAgent, react, rehireAgent, retireAgent, retirePreview, sendBackToTraining, skipTraining, approvePlaybookNow, saveSummary, setAgentNumber, setAgentToolUse, discardLessonLine, deskSince, followAgent, forgetMemoryLine, keepLessonAt, goBack, goLive, realRun, routineRemove, routineSave, saveSpec, setCodeWork, setAgentTime, setBuiltBudget, setEnabled, setRunsOn, tryBuilt } from "@/dashboard/actions";
import { agentPage } from "@/dashboard/agentPage";
import { getTz, requireSession } from "@/dashboard/data";
import { orgPlaceAgent } from "@/dashboard/orgActions";
import { setHandOut } from "@/dashboard/handoffActions";
import { setAskYou } from "@/dashboard/questionActions";
import { discardSkillSuggestion, keepSkillSuggestion, lessonToSkill, setSkillOn } from "@/dashboard/skillActions";
import { controlsOn } from "@/dashboard/session";
import { atLeast } from "@/core/roles";
import { deptHue, exportHref as exportPageHref, tabHref } from "@/dashboard/dept-rules";
import { companyHref } from "@/dashboard/company-rules";
import { INBOX_HREF } from "@/dashboard/inbox-rules";
import { readFill } from "@/dashboard/handoff-rules";
import { readPart, readTab } from "@/dashboard/agent-page-rules";
import { AgentPage } from "@/dashboard/components/agentPage";

// An agent's own page (docs/department-pages.md, "Pages instead of drawers" slice 1): its lasting address, wherever
// it sits, in place of the sheet that opened over a department or Company. It reads the agent in one round and binds
// the same server actions the sheet used, so every check stays where it was. ?change=<part> opens one part of How it
// works in place; ?at=&days= (a head's "Give it a time") opens When it runs with that schedule filled in. Old ?edit
// links still land here. ?tab=score opens its Scoreboard (scoreboard slice 1), ?tab=desk its Desk (agent desk slice 1), ?tab=skills its Skills (skills library slice 1).
export default async function Agent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ change?: string; at?: string; days?: string; tab?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[a-z0-9_]{1,60}$/.test(id)) notFound();
  const [d, me, tz] = await Promise.all([agentPage(id), requireSession(), getTz()]);
  if (!d) notFound();
  // where it sits: its department and that department's Agents tab, else Company's Departments
  const home = d.deptId && d.deptName ? { label: d.deptName, href: tabHref(d.deptId, "overview") } : { label: "Today", href: companyHref("departments") };
  const agents = d.deptId ? { label: "Agents", href: tabHref(d.deptId, "agents") } : null;
  // Export as a pack on its own page (pages instead of drawers slice 4): the owner, from an agent in a department
  const exportHref = me.role === "owner" && d.deptId && d.spec ? exportPageHref(d.deptId, id) : null;
  return (
    <AgentPage key={id} d={d} tz={tz} now={d.now} controls={controlsOn()} part={readPart(sp.change)} fill={readFill(sp.at, sp.days)} tab={readTab(sp.tab)} exportHref={exportHref}
      crumbs={agents ? [home, agents] : [home]} back={agents ?? home} reviewHref={d.deptId ? tabHref(d.deptId, "approvals") : INBOX_HREF}
      hue={d.deptIndex != null && d.deptIndex >= 0 ? deptHue(d.deptIndex) : "var(--acc)"}
      act={{
        duty: setEnabled.bind(null, id), run: realRun.bind(null, id), time: setAgentTime.bind(null, id), budget: setBuiltBudget.bind(null, id),
        save: saveSpec.bind(null, id), tryIt: tryBuilt.bind(null, id), goLive: goLive.bind(null, id), forget: forgetMemoryLine, keep: atLeast(me.role, "approver") ? keepLessonAt : null, discard: atLeast(me.role, "approver") ? discardLessonLine : null, owner: me.role === "owner", since: deskSince.bind(null, id),
        deskAdd: me.role === "owner" ? addDeskLine.bind(null, id) : null, deskLeftOff: me.role === "owner" ? editLeftOff.bind(null, id) : null,
        deskFileStart: me.role === "owner" ? deskUploadStart.bind(null, id) : null, deskFileDone: me.role === "owner" ? deskUploadDone.bind(null, id) : null, deskFileRemove: me.role === "owner" ? deskFileRemove.bind(null, id) : null,
        skillOn: me.role === "owner" ? setSkillOn.bind(null, id) : null, skillKeep: me.role === "owner" ? keepSkillSuggestion : null, lessonToSkill: me.role === "owner" ? lessonToSkill : null, skillDiscard: me.role === "owner" ? discardSkillSuggestion : null, goBack: goBack.bind(null, id),
        runLength: me.role === "owner" ? setRunLength.bind(null, id) : null, stopRun: me.role === "owner" ? stopLongRun.bind(null, id) : null,
        routineSave: routineSave.bind(null, id), routineRemove: routineRemove.bind(null, id), code: atLeast(me.role, "approver") ? setCodeWork.bind(null, id) : null, runsOn: setRunsOn.bind(null, id), place: orgPlaceAgent.bind(null, id), follow: followAgent.bind(null, id),
        playbook: atLeast(me.role, "approver") ? approvePlaybookNow.bind(null, id) : null,
        summary: me.role === "owner" ? saveSummary.bind(null, id) : null,
        use: me.role === "owner" ? setAgentToolUse.bind(null, id) : null,
        handOut: me.role === "owner" ? setHandOut.bind(null, id) : null,
        askYou: me.role === "owner" ? setAskYou.bind(null, id) : null,
        number: me.role === "owner" ? setAgentNumber.bind(null, id) : null,
        rate: atLeast(me.role, "approver") ? react.bind(null, id) : null,
        graduate: me.role === "owner" ? graduateAgent.bind(null, id) : null,
        skip: me.role === "owner" ? skipTraining.bind(null, id) : null,
        back: atLeast(me.role, "approver") ? sendBackToTraining.bind(null, id) : null,
        retirePreview: me.role === "owner" ? retirePreview.bind(null, id) : null,
        retire: me.role === "owner" ? retireAgent.bind(null, id) : null,
        rehire: me.role === "owner" ? rehireAgent.bind(null, id) : null,
        keepOn: me.role === "owner" ? keepAgent.bind(null, id) : null,
      }} />
  );
}
