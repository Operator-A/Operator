"use client";
// A hosted server's other tools on a connection's Tools tab (connections at a glance slice 4b, decided 2026-12-05), to
// the approved mockup's Mercury board: the Off list, five shown and "Show all N". The owner may turn on a tool the
// server says only reads; it then shows under Read-only tools, and a job's step may pick it. Others see the list only.
import { useState, useTransition } from "react";
import { hostedToolUse } from "@/dashboard/connectionActions";
import type { OffTool } from "@/core/hosted-tool-rules";

const OFF = "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M5.6 5.6l12.8 12.8";
const SHOWN = 5;

export function OffList({ server, tools, canSet }: { server: string; tools: OffTool[]; canSet: boolean }) {
  const [all, setAll] = useState(false);
  const [busy, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const shown = all ? tools : tools.slice(0, SHOWN);
  const turnOn = (name: string) => start(async () => setNote(await hostedToolUse(server, name, true)));
  return (
    <div className="cx-list">
      {shown.map((t) => (
        <div key={t.name} className="cx-offrow">
          <span className="cx-name"><b>{t.label}</b><code>{t.name}</code></span>
          <span className="cx-line" title={t.line}>{t.line}</span>
          <span className="cx-state t-off"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={OFF} /></svg>Off</span>
          <span className="cx-offact">
            {t.why ? <small title={t.why}>{/changes things/.test(t.why) ? "Changes things" : "Can’t be turned on"}</small>
              : canSet ? <button type="button" disabled={busy} onClick={() => turnOn(t.name)}>Turn on</button>
                : <small>Only reads</small>}
          </span>
        </div>
      ))}
      {note && <p role="status" className={`cx-offnote ${note.ok ? "ok" : "no"}`}>{note.text}</p>}
      {tools.length > SHOWN && <button type="button" className="cx-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${tools.length}`}</button>}
    </div>
  );
}

/** "Turn off" on an extra tool's row, for the owner: the tool goes back to the Off list and job steps that read it lose it. */
export function TurnOff({ server, tool }: { server: string; tool: string }) {
  const [busy, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="cx-detail">
      One of this server’s own tools that you turned on. It only reads.{" "}
      <button type="button" className="cx-link" disabled={busy} onClick={() => start(async () => { const r = await hostedToolUse(server, tool, false); setNote(r.ok ? null : r.text); })}>Turn off</button>
      {note && <> {note}</>}
    </span>
  );
}
