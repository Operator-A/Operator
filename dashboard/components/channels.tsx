"use client";
// Settings › Channels (docs/channels.md, slice 1), ported from the approved mockup: Connect Telegram (a one-time link
// and a QR code for a phone), then what comes to the chat, quiet hours, Send a test and Unlink. While it waits for
// Start it asks the server every few seconds, for 10 minutes at most, and only this card changes.
import { useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import type { ChannelState } from "@/core/channels";
import { CHANNEL_CAPS, WANT_KEYS, WANT_WORDS, hourWords, type WantKey } from "@/core/channel-words";
import { Toast } from "./client";
import { Select } from "@/dashboard/components/select";

export interface ChannelActs {
  connect: () => Promise<ActionResult & { url?: string; qr?: string; expiresAt?: string }>;
  status: () => Promise<ChannelState | null>;
  unlink: () => Promise<ActionResult>;
  want: (key: string, on: boolean) => Promise<ActionResult>;
  quiet: (from: number, to: number) => Promise<ActionResult>;
  test: () => Promise<ActionResult>;
}

const POLL_MS = 4000;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

const TelegramMark = () => (
  <span aria-hidden="true" className="chn-mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M21 4 3 11l6 2 2 6 3-4 5 4z" /><path d="m9 13 8-6" /></svg></span>
);

export function Channels({ initial, zone, chief, acts }: { initial: ChannelState; zone: string; chief: string; acts: ChannelActs }) {
  const [state, setState] = useState(initial);
  const [wait, setWait] = useState<{ url: string; qr: string; until: number } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const link = state.link;

  const run = (f: () => Promise<ActionResult>, then?: (r: ActionResult) => void) => start(async () => {
    let r: ActionResult;
    try { r = await f(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r); then?.(r);
  });

  // waiting for Start: ask every few seconds until the chat is linked or the link runs out
  useEffect(() => {
    if (!wait) return;
    let live = true;
    const h = setInterval(async () => {
      if (Date.now() > wait.until) { setWait(null); setToast({ ok: false, text: "The link ran out. Press Connect Telegram again." }); return; }
      const s = await acts.status().catch(() => null);
      if (live && s?.link) { setState(s); setWait(null); setToast({ ok: true, text: "Telegram linked. A welcome message is in your chat." }); }
    }, POLL_MS);
    return () => { live = false; clearInterval(h); };
  }, [wait, acts]);

  const connect = () => run(acts.connect, (r) => {
    const x = r as Awaited<ReturnType<ChannelActs["connect"]>>;
    if (!x.ok || !x.url || !x.qr) return;
    setToast(null);
    setWait({ url: x.url, qr: x.qr, until: x.expiresAt ? Date.parse(x.expiresAt) : Date.now() + CHANNEL_CAPS.codeMinutes * 6e4 });
    window.open(x.url, "_blank", "noopener");
  });

  const flip = (k: WantKey) => {
    if (!link) return;
    const next = !link.wants[k];
    setState((s) => (s.link ? { ...s, link: { ...s.link, wants: { ...s.link.wants, [k]: next } } } : s));
    run(() => acts.want(k, next), (r) => { if (!r.ok) setState((s) => (s.link ? { ...s, link: { ...s.link, wants: { ...s.link.wants, [k]: !next } } } : s)); });
  };
  const quiet = (from: number, to: number) => {
    setState((s) => (s.link ? { ...s, link: { ...s.link, quietFrom: from, quietTo: to } } : s));
    run(() => acts.quiet(from, to));
  };
  const who = link?.handle ? `@${link.handle}` : "your chat";

  return (
    <div className="chn">
      <section aria-label="Telegram" className="chn-card">
        <div className="chn-top">
          <TelegramMark />
          <span className="chn-top-t">
            <b>Telegram</b>
            <span>Your cards to approve and your agents’ questions, on your phone. Only you get them.</span>
          </span>
          {link && <span className="chn-linked">Linked{link.handle ? ` · @${link.handle}` : ""}</span>}
        </div>

        {!link && !wait && (
          <div className="chn-soft">
            <span className="chn-soft-t">{state.problem ?? <>Connect opens the OPERATOR bot in Telegram. Tap <b>Start</b> there and this page links your chat.</>}</span>
            <button type="button" className="chn-btn dark" disabled={busy || !state.ready || !!state.problem} onClick={connect}>Connect Telegram</button>
          </div>
        )}

        {!link && wait && (
          <div className="chn-soft chn-wait">
            {/* the QR code is drawn on our server from our own link (qrcode), never from anything a person typed */}
            <div role="img" aria-label="QR code to open the bot on your phone" className="chn-qr" dangerouslySetInnerHTML={{ __html: wait.qr }} />
            <span className="chn-wait-t">
              <b>Waiting for you in Telegram…</b>
              <span>Telegram should open in a new tab; if it didn’t, press Open Telegram. On your phone, scan the code instead. Tap <b>Start</b> in the chat with <b>OPERATOR</b>. This link works once, for {CHANNEL_CAPS.codeMinutes} minutes.</span>
              <span className="chn-row">
                <a className="chn-btn dark sm" href={wait.url} target="_blank" rel="noopener noreferrer">Open Telegram</a>
                <button type="button" className="chn-btn sm" onClick={() => setWait(null)}>Cancel</button>
              </span>
            </span>
          </div>
        )}

        {link && (
          <div className="chn-set">
            <span className="chn-label">What comes to Telegram</span>
            {WANT_KEYS.map((k) => {
              const w = WANT_WORDS[k], on = !w.later && link.wants[k];
              return (
                <div key={k} className={"chn-line" + (w.later ? " later" : "")}>
                  <span className="chn-line-t"><b>{w.name}</b><span>{w.later ? `${w.line} Comes later.` : w.line}</span></span>
                  <button type="button" role="switch" aria-checked={on} aria-label={w.name} className={"chn-sw" + (on ? " on" : "")} disabled={busy || !!w.later} onClick={() => flip(k)}><span /></button>
                </div>
              );
            })}
            <span className="chn-label" style={{ marginTop: 6 }}>Quiet hours</span>
            <div className="chn-line chn-quiet">
              <label htmlFor="chn-from">From</label>
              <Select id="chn-from" size="sm" title="Quiet from" value={String(link.quietFrom)} disabled={busy} onChange={(v) => quiet(Number(v), link.quietTo)} options={HOURS.map((h) => ({ value: String(h), label: hourWords(h) }))} />
              <label htmlFor="chn-to">to</label>
              <Select id="chn-to" size="sm" title="Quiet until" value={String(link.quietTo)} disabled={busy} onChange={(v) => quiet(link.quietFrom, Number(v))} options={HOURS.map((h) => ({ value: String(h), label: hourWords(h) }))} />
              <span className="chn-quiet-t">{link.quietFrom === link.quietTo ? `${zone}. No quiet hours: cards come any time.` : `${zone}. Cards that come in then arrive in one message at ${hourWords(link.quietTo)}.`}</span>
            </div>
            <div className="chn-row chn-foot">
              <span className="chn-foot-t">At most one message every 15 minutes and {CHANNEL_CAPS.perDay} a day. Sent today: {state.sentToday}.</span>
              <button type="button" className="chn-btn sm" disabled={busy} onClick={() => run(acts.test, (r) => { if (r.ok) setState((s) => ({ ...s, sentToday: s.sentToday + 1 })); })}>Send a test</button>
              <button type="button" className="chn-btn sm red" disabled={busy} onClick={() => setConfirm(true)}>Unlink</button>
            </div>
          </div>
        )}
      </section>

      <section aria-label="How cards work" className="chn-card chn-how">
        <span><b>Open in OPERATOR</b><span>Every card comes with an Open button. You decide it here, as always.</span></span>
        <span><b>Buttons come next</b><span>Approve in Telegram for cards you could approve all at once in the Inbox. Money, refunds, discounts, stock, shipping and first emails always need a look here.</span></span>
        <span><b>Typing is never a yes</b><span>Only a button decides a card. Talking to {chief}, your chief of staff, from Telegram comes later.</span></span>
      </section>

      <section aria-label="Other channels" className="chn-other">
        <span><b>WhatsApp</b> Later</span>
        <span><b>Texts (SMS)</b> On hold</span>
      </section>

      {confirm && (
        <div className="modal-bg" onClick={busy ? undefined : () => setConfirm(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Unlink Telegram" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Unlink Telegram?</h3>
            <p style={{ fontSize: 13.5, lineHeight: 1.5, color: "var(--ink2)", margin: 0 }}>OPERATOR stops sending to {who}. Your cards stay in the Inbox.</p>
            <div className="chn-row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="chn-btn" disabled={busy} onClick={() => setConfirm(false)}>Keep it</button>
              <button type="button" className="chn-btn danger" disabled={busy} onClick={() => run(acts.unlink, (r) => { setConfirm(false); if (r.ok) setState((s) => ({ ...s, link: null, sentToday: 0 })); })}>{busy ? "Working…" : "Unlink"}</button>
            </div>
          </div>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </div>
  );
}
