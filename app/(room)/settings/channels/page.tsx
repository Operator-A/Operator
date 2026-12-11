// Settings › Channels (docs/channels.md, slice 1): each approver links their own Telegram chat, and their new Approve and
// Answer cards come there with an Open in OPERATOR button. One read round: the member, their link, the zone and the chart.
import { atLeast } from "@/core/roles";
import { channelState } from "@/core/channels";
import { agentNames } from "@/core/org";
import { companySeat } from "@/core/org-rules";
import { Channels } from "@/dashboard/components/channels";
import { SectionHead } from "@/dashboard/components/settingsHead";
import { channelConnect, channelQuiet, channelStatus, channelTest, channelUnlink, channelWant } from "@/dashboard/channelActions";
import { getTz, orgChartOnce, requireSession } from "@/dashboard/data";

const ACTS = { connect: channelConnect, status: channelStatus, unlink: channelUnlink, want: channelWant, quiet: channelQuiet, test: channelTest };

/** "Central Time" for America/Chicago; the zone's own name when the browser has no word for it. */
function zoneWords(tz: string): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    return part?.value ?? tz;
  } catch { return tz; }
}

async function chiefName(): Promise<string> {
  const org = await orgChartOnce().catch(() => null);
  const seat = org ? companySeat(org) : null;
  if (seat?.holder !== "agent" || !seat.agentId) return "your chief of staff";
  return (await agentNames([seat.agentId]).catch(() => ({} as Record<string, string>)))[seat.agentId] ?? "your chief of staff";
}

export default async function ChannelsPage() {
  const me = await requireSession();
  const approver = atLeast(me.role, "approver");
  const [tz, state, chief] = approver ? await Promise.all([getTz(), channelState(me.id).catch(() => null), chiefName()]) : ["UTC", null, ""];
  return (
    <>
      <SectionHead title="Channels" sub="Your cards to approve and your agents’ questions, where you are. Each person links their own chat." />
      {!approver ? (
        <div className="card set-card pad"><span className="sub">Channels are for people who decide cards. Ask an owner to make you an approver.</span></div>
      ) : !state ? (
        <div className="card set-card pad"><span className="sub">Channels can’t be read right now. Try again in a minute.</span></div>
      ) : (
        <Channels initial={state} zone={zoneWords(tz)} chief={chief} acts={ACTS} />
      )}
    </>
  );
}
