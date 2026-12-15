// Settings › Channels (docs/channels.md, slice 1): each approver links their own Telegram chat, and their new Approve and
// Answer cards come there with an Open in OPERATOR button. One read round: the member, their link and the zone.
import { atLeast } from "@/core/roles";
import { channelState } from "@/core/channels";
import { Channels } from "@/dashboard/components/channels";
import { SectionHead } from "@/dashboard/components/settingsHead";
import { channelConnect, channelQuiet, channelStatus, channelTest, channelUnlink, channelWant } from "@/dashboard/channelActions";
import { getTz, requireSession } from "@/dashboard/data";

const ACTS = { connect: channelConnect, status: channelStatus, unlink: channelUnlink, want: channelWant, quiet: channelQuiet, test: channelTest };

/** "Central Time" for America/Chicago; the zone's own name when the browser has no word for it. */
function zoneWords(tz: string): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longGeneric" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    return part?.value ?? tz;
  } catch { return tz; }
}

export default async function ChannelsPage() {
  const me = await requireSession();
  const approver = atLeast(me.role, "approver");
  const [tz, state] = approver ? await Promise.all([getTz(), channelState(me.id).catch(() => null)]) : ["UTC", null];
  return (
    <>
      <SectionHead title="Channels" sub="Your cards to approve and your job steps waiting on you, where you are. Each person links their own chat." />
      {!approver ? (
        <div className="card set-card pad"><span className="sub">Channels are for people who decide cards. Ask an owner to make you an approver.</span></div>
      ) : !state ? (
        <div className="card set-card pad"><span className="sub">Channels can’t be read right now. Try again in a minute.</span></div>
      ) : (
        <Channels initial={state} zone={zoneWords(tz)} acts={ACTS} />
      )}
    </>
  );
}
