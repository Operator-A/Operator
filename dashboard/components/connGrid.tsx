// The Connections grid (connections at a glance slice 5, decided 2026-12-05), to the approved mockup's grid board:
// each tile shows its mark, one line, a status dot, ability chips (reads, asks first, hands you) and the agents that
// use it; AI models sit in a row of small tiles below. A tile opens its own page. No reading here: the page passes data.
import Link from "next/link";
import type { ReactNode } from "react";
import type { CrewFloor } from "@/dashboard/data";
import { Avatar } from "@/dashboard/components/ui";
import { Mark } from "@/dashboard/components/mark";
import type { MarkData } from "@/core/connection-marks";

const EYE = "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6";
const HAND = "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0";
const OFF = "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M5.6 5.6l12.8 12.8";
const Svg = ({ d, size = 12 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export function Legend() {
  return (
    <div className="cg-legend">
      <span className="k-read"><Svg d={EYE} size={14} />Reads: looks only</span>
      <span className="k-ask"><Svg d={HAND} size={14} />Asks you first: an approval card</span>
      <span className="k-off"><Svg d={OFF} size={14} />Never: no code for it</span>
    </div>
  );
}

export interface TileView { href: string; name: string; sub: string; icon: ReactNode; on: boolean; state: string; reads?: number; asks?: number; hands?: number; users?: string[]; used?: string }

export function Tile({ t, f }: { t: TileView; f: CrewFloor }) {
  const users = t.users ?? [];
  return (
    <Link href={t.href} className="cg-tile">
      <span className="cg-top">
        {t.icon}
        <span className="cg-name"><b>{t.name}</b><span>{t.sub}</span></span>
        <i className={`cg-dot ${t.on ? "on" : ""}`} title={t.state} aria-label={t.state} />
      </span>
      {(!!t.reads || !!t.asks || !!t.hands) && (
        <span className="cg-chips">
          {!!t.reads && <span className="c-read"><Svg d={EYE} />{t.reads} read{t.reads === 1 ? "" : "s"}</span>}
          {!!t.asks && <span className="c-ask"><Svg d={HAND} />{t.asks} asks first</span>}
          {!!t.hands && <span className="c-hand">{t.hands} hands you</span>}
        </span>
      )}
      <span className="cg-foot">
        {users.length > 0 && <span className="cg-avs">{users.slice(0, 4).map((id) => (f.byId[id] ? <Avatar key={id} a={f.byId[id]} size={22} /> : null))}</span>}
        <span>{t.used ?? (users.length ? `${users.length} agent${users.length === 1 ? "" : "s"}` : t.on ? "No agent yet" : "Not set up")}</span>
      </span>
    </Link>
  );
}

export function SmallTile({ href, name, sub, on, icon }: { href: string; name: string; sub: string; on: boolean; icon: ReactNode }) {
  return (
    <Link href={href} className="cg-tile cg-small">
      {icon}
      <span className="cg-name"><b>{name}</b><span>{sub}</span></span>
      <i className={`cg-dot ${on ? "on" : ""}`} aria-label={on ? "Set up" : "Not set up"} />
    </Link>
  );
}

export const MarkIcon = ({ m }: { m: MarkData | null; letter?: string }) => (m ? <Mark m={m} size="l" /> : null);
export const LetterIcon = ({ text }: { text: string }) => <span className="cg-letter">{text}</span>;

/** Connections' two tabs (decided 2026-12-14, to the approved mockup): the tools grid and the Claude tasks a job step can start. */
export function ConnTabs({ on, tools, tasks }: { on: "tools" | "tasks"; tools?: number; tasks?: number }) {
  return (
    <nav className="cg-tabs" aria-label="Connections">
      <Link href="/connections" className={on === "tools" ? "on" : ""} aria-current={on === "tools" ? "page" : undefined}>Tools{tools != null ? ` · ${tools}` : ""}</Link>
      <Link href="/connections/claude-tasks" className={on === "tasks" ? "on" : ""} aria-current={on === "tasks" ? "page" : undefined}>Claude tasks{tasks != null ? ` · ${tasks}` : ""}</Link>
    </nav>
  );
}
