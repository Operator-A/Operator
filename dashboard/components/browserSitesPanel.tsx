"use client";
// The Sites tab's controls (docs/browser.md, agents browse the web slice 2), to the approved mockup's Sites board and
// sign-in sheet. A tap shows at once and the server action revalidates (docs/speed.md). The sign-in sheet frames the
// live browser Browserbase serves; the owner signs in there themselves, and OPERATOR never sees what they type.
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { siteAdd, siteCanSend, siteForget, sitePicks, siteReach, siteSignInCancel, siteSignInSave, siteSignInStart } from "@/dashboard/browserSiteActions";

type Reach = "any" | "only";
export interface SiteRowView { host: string; signed: string; tone: "ok" | "bad" | "plain"; agents: string; act: "Sign in" | "Sign in again" | "Forget"; picks: string[]; forms: "Yes" | "No"; canSend: boolean }
type Note = { ok: boolean; text: string } | null;
type Sheet = null | { step: "ask"; host: string } | { step: "live"; host: string; live: string; until: number; opened: boolean };

export function SitesPanel({ reach, lines, rows, looks, canSet, connected }: { reach: Reach; lines: Record<Reach, string>; rows: SiteRowView[]; looks: { id: string; name: string }[]; canSet: boolean; connected: boolean }) {
  const [busy, start] = useTransition();
  const [shownReach, setReachNow] = useOptimistic(reach, (_: Reach, r: Reach) => r);
  const [note, setNote] = useState<Note>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [forget, setForget] = useState<string | null>(null);

  const pickReach = (r: Reach) => start(async () => { setReachNow(r); setNote(await siteReach(r)); });
  const signIn = (host: string, isNew: boolean) => start(async () => {
    if (isNew) { const a = await siteAdd(host); if (!a.ok || !a.host) { setNote(a); return; } host = a.host; }
    const r = await siteSignInStart(host);
    if (!r.ok || !r.live) { setNote(r); setSheet(null); return; }
    setNote(null);
    setSheet({ step: "live", host, live: r.live, until: Date.now() + (r.minutes ?? 10) * 60_000, opened: r.opened !== false });
  });
  const addOnly = (host: string) => start(async () => { const a = await siteAdd(host); setNote(a); if (a.ok) setSheet(null); });
  const save = (host: string) => start(async () => { const r = await siteSignInSave(host); setNote(r); if (r.ok) setSheet(null); });
  const cancel = (host: string) => start(async () => { const r = await siteSignInCancel(host); setSheet(null); if (!r.ok) setNote(r); });
  const doForget = (host: string, remove: boolean) => start(async () => { setForget(null); setNote(await siteForget(host, remove)); });

  return (
    <section aria-label="Sites" className="wsb">
      <div className="wsb-reach">
        <span className="wsb-rl"><b>Where agents may look</b><span>{lines[shownReach]}</span></span>
        <span role="group" aria-label="Where agents may look" className="wsb-seg">
          <button type="button" aria-pressed={shownReach === "any"} disabled={!canSet || busy || !connected} onClick={() => shownReach !== "any" && pickReach("any")}>Any public site</button>
          <button type="button" aria-pressed={shownReach === "only"} disabled={!canSet || busy || !connected} onClick={() => shownReach !== "only" && pickReach("only")}>Only these sites</button>
        </span>
      </div>
      {rows.length > 0 && (
        <div className="wsb-table" role="table" aria-label="Sites">
          <div className="wsb-tr wsb-th" role="row"><span role="columnheader">Site</span><span role="columnheader">Signed in</span><span role="columnheader">Agents with the sign-in</span><span role="columnheader">Can send forms</span><span role="columnheader" aria-label="Action" /></div>
          {rows.map((s) => (
            <SiteRow key={s.host} s={s} looks={looks} canSet={canSet && connected} busy={busy}
              onAct={() => (s.act === "Forget" ? setForget(s.host) : signIn(s.host, false))}
              onRemove={() => doForget(s.host, true)} onForget={() => setForget(s.host)} onNote={setNote} />
          ))}
        </div>
      )}
      {!rows.length && <span className="wsb-empty">No sites yet. Agents look at any public site signed out. Add a site to sign in to it, or to keep agents to a short list.</span>}
      {forget && (
        <div className="cx-confirm" role="alert">
          <span>Forget the sign-in for {forget}? It is deleted at Browserbase, and agents open the site signed out.</span>
          <button type="button" className="cx-btn dark" disabled={busy} onClick={() => doForget(forget, false)}>Forget</button>
          <button type="button" className="cx-btn" disabled={busy} onClick={() => setForget(null)}>Cancel</button>
        </div>
      )}
      <div className="wsb-foot">
        {canSet && <button type="button" className="wsb-go" disabled={busy || !connected} onClick={() => setSheet({ step: "ask", host: "" })}>Sign in to a site</button>}
        <span>{connected ? "You sign in yourself in a live browser. OPERATOR never sees the password. Use a separate account where you can." : "Paste your Browserbase key on the Sign-ins tab first."}</span>
      </div>
      {note && <span className={`cx-note${note.ok ? "" : " bad"}`} role="status">{note.text}</span>}
      {sheet && (
        <div className="wsb-scrim">
          {sheet.step === "ask" ? (
            <form role="dialog" aria-label="Sign in to a site" className="wsb-sheet" onSubmit={(e) => { e.preventDefault(); signIn(sheet.host, true); }}>
              <h2>Sign in to a site</h2>
              <label className="wsb-field">Site address<input autoFocus value={sheet.host} placeholder="shop.example.com" onChange={(e) => setSheet({ step: "ask", host: e.target.value })} /></label>
              <span className="wsb-help">A live browser opens on the site. Sign in as you normally would, then tap Save sign-in. OPERATOR keeps only the browser’s saved session, sealed in your vault.</span>
              <span className="wsb-btns">
                <button type="button" className="cx-btn" disabled={busy} onClick={() => setSheet(null)}>Cancel</button>
                <button type="button" className="cx-btn" disabled={busy || !sheet.host.trim()} onClick={() => addOnly(sheet.host)}>Just add the site</button>
                <button type="submit" className="wsb-go" disabled={busy || !sheet.host.trim()}>{busy ? "Opening…" : "Open the live browser"}</button>
              </span>
            </form>
          ) : (
            <div role="dialog" aria-label={`Sign in to ${sheet.host}`} className="wsb-sheet wide">
              <div className="wsb-sh"><h2>Sign in to {sheet.host}</h2><Countdown until={sheet.until} /></div>
              <iframe className="wsb-live" src={sheet.live} title={`Live browser on ${sheet.host}`} sandbox="allow-same-origin allow-scripts" allow="clipboard-read; clipboard-write" referrerPolicy="no-referrer" />
              <span className="wsb-help">{sheet.opened ? "" : `Type ${sheet.host} in the bar at the top of the browser first. `}Sign in as you normally would, then tap Save sign-in. OPERATOR keeps only the browser’s saved session, sealed in your vault. Give it to agents next.</span>
              <span className="wsb-btns">
                <button type="button" className="cx-btn" disabled={busy} onClick={() => cancel(sheet.host)}>Cancel</button>
                <button type="button" className="wsb-go" disabled={busy} onClick={() => save(sheet.host)}>{busy ? "Saving…" : "Save sign-in"}</button>
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function SiteRow({ s, looks, canSet, busy, onAct, onRemove, onForget, onNote }: { s: SiteRowView; looks: { id: string; name: string }[]; canSet: boolean; busy: boolean; onAct: () => void; onRemove: () => void; onForget: () => void; onNote: (n: Note) => void }) {
  const [pending, start] = useTransition();
  const [picks, setPicksNow] = useOptimistic(s.picks, (_: string[], p: string[]) => p);
  const [canSend, setCanSendNow] = useOptimistic(s.canSend, (_: boolean, v: boolean) => v);
  const toggle = (id: string) => start(async () => {
    const next = picks.includes(id) ? picks.filter((x) => x !== id) : [...picks, id];
    setPicksNow(next);
    onNote(await sitePicks(s.host, next));
  });
  const flipSend = () => start(async () => { const v = !canSend; setCanSendNow(v); onNote(await siteCanSend(s.host, v)); });
  return (
    <details className="wsb-row" role="row">
      <summary className="wsb-tr">
        <b role="cell">{s.host}</b>
        <span role="cell" className={`wsb-signed t-${s.tone}`}>{s.signed}</span>
        <span role="cell">{s.agents}</span>
        <span role="cell" className={canSend ? "wsb-yes" : undefined}>{canSend ? "Yes" : "No"}</span>
        <span role="cell">{canSet && <button type="button" className="cx-btn" disabled={busy || pending} onClick={(e) => { e.preventDefault(); onAct(); }}>{s.act}</button>}</span>
      </summary>
      <div className="wsb-open">
        {s.tone !== "plain" ? <>
          <span className="cx-k">Agents who open it signed in</span>
          {looks.length ? (
            <div className="wsb-picks">
              {looks.map((a) => <button key={a.id} type="button" aria-pressed={picks.includes(a.id)} disabled={!canSet || pending} onClick={() => toggle(a.id)}>{a.name}</button>)}
            </div>
          ) : <span className="cx-detail">No agent has Look at web pages yet. Give it on the Tools tab first.</span>}
          <span className="cx-detail">Everyone else opens {s.host} signed out. Signed in, the browser still only reads, and stays on this site.</span>
        </> : <span className="cx-detail">Not signed in: agents open it signed out. With Only these sites, it is one of the sites they may look at.</span>}
        <span className="cx-k">Forms</span>
        <label className="wsb-send">
          <input type="checkbox" role="switch" checked={canSend} disabled={!canSet || pending} onChange={flipSend} />
          <span><b>Can send forms</b> Agents you give Fill and send a form may stage a form on {s.host}. Each one waits for your approval, at most 10 a day, never a card, payment, password or terms field.</span>
        </label>
        {canSet && s.tone === "plain" && <button type="button" className="cx-btn" disabled={busy || pending} onClick={onRemove}>Remove site</button>}
        {canSet && s.tone === "bad" && <button type="button" className="cx-btn" disabled={busy || pending} onClick={onForget}>Forget the sign-in</button>}
      </div>
    </details>
  );
}

/** The live browser's time left, ticking only inside the sheet. */
function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.round((until - now) / 1000));
  return <span className="wsb-clock">{left ? `Live browser · closes in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "The live browser closed. Cancel and start again."}</span>;
}
