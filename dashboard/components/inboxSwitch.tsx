"use client";
// Opening, deciding and moving on in the Inbox without a trip to the server (docs/inbox.md, "Approving is quick" and
// "One by one"). The page draws the open card of every row it lists up front (up to PANES_MAX); a tap on a row only
// changes the address (history.pushState, which the Next router keeps in step with useSearchParams) and shows that card.
// When a card is decided its button fades it (dimCard in client.tsx), which tells this frame: the next alike card opens
// at once, the decided row moves to "Just decided" with what became of it (Writing…, In Mercury, Rejected, Retry), and
// the server's answer redraws the page behind it. If the server refuses, the card comes back with its message. When the
// last of a run of alike cards is decided, the frame says how they ended and offers the next card in the Inbox. A card
// that just opened ignores taps for a moment, so a second tap meant for the card that left never lands on the next one.
// What became of a card is read with writeStatus, which only reads, while one is still being written.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Modal } from "@/dashboard/components/client";
import type { ActionResult } from "@/dashboard/actions";
import { writeStatus } from "@/dashboard/inboxActions";
import { batchLine, serviceOf, settling, writeTag, type WriteState } from "@/dashboard/inbox-rules";

/** How long a card that just slid in ignores taps (a double tap on Approve must not approve the next card). */
export const FRESH_MS = 450;
/** How often the page asks what became of cards still being written, and for how long after each was decided. */
export const POLL_MS = 1800;
export const POLL_FOR_MS = 150_000;

/** What the frame knows of a drawn card: its approval (if it is one), its run of alike cards, its title. */
export interface PaneMeta { ref: string | null; batch: string | null; tool: string | null; title: string; fold: boolean }
type Act = (id: string) => Promise<ActionResult>;
type Like = (ids: string[]) => Promise<ActionResult>;
interface Toast { ok: boolean; text: string; retry?: string }

interface Ctx {
  visible: string | null; fresh: boolean; done: string | null; order: string[]; log: string[];
  meta: (id: string) => PaneMeta | undefined; st: Record<string, WriteState>; open: (id: string | null) => void;
  isDecided: (id: string) => boolean; retry: (id: string) => void; others: (id: string) => string[]; foldOthers: (id: string) => void; like: boolean;
}
const SwitchCtx = createContext<Ctx>({
  visible: null, fresh: false, done: null, order: [], log: [], meta: () => undefined, st: {}, open: () => {}, isDecided: () => false,
  retry: () => {}, others: () => [], foldOthers: () => {}, like: false,
});

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

/**
 * The Inbox's frame. `order` is the rows whose cards are drawn (list order); `hrefs` each row's address; `fallback` the
 * row the server opened when the address names none (the first, on a wide screen); `meta` each drawn card's approval and
 * run; `writesOff` the reason nothing is written yet, if any; `retryAct` and `likeAct` the Inbox's own Retry and
 * Approve all like this (null for a member who can't decide).
 */
export function InboxSwitch({ className, order, hrefs, base, fallback, meta, writesOff, retryAct, likeAct, children }: {
  className: string; order: string[]; hrefs: Record<string, string>; base: string; fallback: string | null; meta: Record<string, PaneMeta>;
  writesOff: boolean; retryAct: Act | null; likeAct: Like | null; children: React.ReactNode;
}) {
  const sp = useSearchParams();
  const asked = sp.get("open");
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [fresh, setFresh] = useState(false);
  // this visit's decisions, newest first, with what the frame knew of each card (the server's redraw drops their rows)
  const [log, setLog] = useState<string[]>([]);
  const [seen, setSeen] = useState<Record<string, PaneMeta>>({});
  const [st, setSt] = useState<Record<string, WriteState>>({});
  const [at, setAt] = useState<Record<string, number>>({});
  const [acts, setActs] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef(0);
  const inOrder = new Set(order);
  const m = (id: string): PaneMeta | undefined => meta[id] ?? seen[id];
  const isDecided = (id: string) => gone.has(id);
  const visible = done ? null : asked ? (inOrder.has(asked) && !gone.has(asked) ? asked : null) : (fallback && !gone.has(fallback) ? fallback : order.find((x) => !gone.has(x)) ?? null);
  const push = (id: string | null) => window.history.pushState(null, "", id ? hrefs[id] ?? base : base);
  const open = (id: string | null) => { setDone(null); push(id); };
  const freshen = () => {
    setFresh(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFresh(false), FRESH_MS);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  /** The undecided cards alike to this one (same agent and kind of action), in list order, without it. */
  const others = (id: string) => { const b = m(id)?.batch; return b ? order.filter((x) => x !== id && !gone.has(x) && meta[x]?.batch === b) : []; };

  const remember = (ids: string[], how: string) => {
    const now = Date.now();
    lastTap.current = now;
    const tracked = ids.filter((x) => m(x)?.ref);
    setGone((d) => { const n = new Set(d); ids.forEach((x) => n.add(x)); return n; });
    if (!tracked.length) return;
    const state: WriteState = how === "reject" ? "rejected" : how === "approve" ? (writesOff ? "held" : "writing") : "saving";
    setLog((l) => [...tracked.filter((x) => !l.includes(x)).reverse(), ...l]);
    setSeen((s) => ({ ...s, ...Object.fromEntries(tracked.map((x) => [x, m(x)!])) }));
    setSt((s) => ({ ...s, ...Object.fromEntries(tracked.map((x) => [x, state])) }));
    setAt((s) => ({ ...s, ...Object.fromEntries(tracked.map((x) => [x, now])) }));
    const tool = m(tracked[0])?.tool;
    if (how === "reject") setToast({ ok: true, text: "Rejected. Nothing is written" });
    else if (how === "approve") setToast({ ok: true, text: writesOff ? "Approved. It’s written once writes are back on" : `Approved. Writing ${tracked.length > 1 ? `${tracked.length} ` : "it "}to ${serviceOf(tool)}` });
  };
  const forget = (ids: string[]) => {
    setGone((d) => { const n = new Set(d); ids.forEach((x) => n.delete(x)); return n; });
    setLog((l) => l.filter((x) => !ids.includes(x)));
    setToast(null);
  };

  // rows: the open one marked, decided ones out of the list (they're under Just decided; the server's answer leaves them out for good)
  useEffect(() => {
    root.current?.querySelectorAll<HTMLElement>("a[data-row]").forEach((a) => {
      const id = a.dataset.row ?? "";
      const on = id === visible;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      a.style.display = gone.has(id) ? "none" : "";
    });
  });

  // a tap on a row whose card is drawn, or on Back to the list, only changes the address
  const onClickCapture = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-row], a[data-back]");
    if (!a) return;
    if (a.dataset.back !== undefined) { e.preventDefault(); open(null); return; }
    const id = a.dataset.row ?? "";
    if (!inOrder.has(id)) return; // not drawn here: the server opens it
    e.preventDefault();
    open(id);
  };

  // a card's decision started (its button faded it) or was refused (it came back)
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const on = (ev: Event) => {
      const pane = (ev.target as HTMLElement).closest<HTMLElement>("[data-pane]");
      const id = pane?.dataset.pane;
      if (!id) return;
      const d = (ev as CustomEvent<{ phase: string; how?: string }>).detail;
      if (d?.phase === "start") {
        const left = order.filter((x) => x !== id && !gone.has(x));
        const at = order.indexOf(id);
        const after = (xs: string[]) => xs.find((x) => order.indexOf(x) > at) ?? [...xs].reverse().find((x) => order.indexOf(x) < at) ?? null;
        const b = m(id)?.batch ?? null;
        const alike = b ? left.filter((x) => meta[x]?.batch === b) : [];
        const runOf = b ? order.filter((x) => meta[x]?.batch === b).length + log.filter((x) => !inOrder.has(x) && m(x)?.batch === b).length : 0;
        remember([id], d.how ?? "");
        // the next alike card; at the end of a run of alike cards, how they ended; else the next card in the list
        const next = alike.length ? after(alike) : runOf >= 2 ? null : after(left);
        if (!next && runOf >= 2 && m(id)?.ref) { setDone(b); push(null); return; }
        if (next) freshen();
        push(next);
      } else if (d?.phase === "undo") {
        forget([id]);
        setDone(null);
        if (inOrder.has(id)) push(id);
      }
    };
    el.addEventListener("dimcard", on);
    return () => el.removeEventListener("dimcard", on);
  });

  // what became of cards still being written: asked again every POLL_MS, for at most POLL_FOR_MS after each was decided
  useEffect(() => {
    const now = Date.now();
    const ids = log.filter((x) => settling(st[x]) && m(x)?.ref && now - (at[x] ?? 0) < POLL_FOR_MS);
    if (!ids.length) return;
    let live = true;
    const h = setTimeout(async () => {
      // not while a tap is on its way (the router sends one server action at a time)
      if (Date.now() - lastTap.current < 1200) { setAt((a) => ({ ...a })); return; }
      const byRef = Object.fromEntries(ids.map((x) => [m(x)!.ref!, x]));
      const res = await writeStatus(Object.keys(byRef)).catch(() => null);
      if (!live || !res?.ok) { if (live) setAt((a) => ({ ...a })); return; }
      const next: Record<string, WriteState> = {}, ids2: Record<string, string> = {};
      let failed: { id: string; reason: string | null } | null = null;
      for (const r of res.rows) {
        const id = byRef[r.id];
        if (!id) continue;
        // a card the server hasn't answered for yet still reads as pending: keep what the tap said
        if (r.state !== "pending") next[id] = r.state;
        if (r.actionId) ids2[id] = r.actionId;
        if (r.state === "failed" && st[id] !== "failed") failed = { id, reason: r.reason };
      }
      setActs((a) => ({ ...a, ...ids2 }));
      setSt((s) => ({ ...s, ...next }));
      setAt((a) => ({ ...a }));
      if (failed) setToast({ ok: false, text: `${m(failed.id)?.title ?? "A change"} didn’t go through${failed.reason ? `: ${failed.reason}` : ""}`, retry: failed.id });
    }, POLL_MS);
    return () => { live = false; clearTimeout(h); };
  }, [log, st, at]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (id: string) => {
    const a = acts[id];
    if (!retryAct || !a) { setToast({ ok: false, text: "Retry it from History and levels, under the list." }); return; }
    setSt((s) => ({ ...s, [id]: "writing" }));
    setAt((s) => ({ ...s, [id]: Date.now() }));
    setToast({ ok: true, text: `Writing it to ${serviceOf(m(id)?.tool)} again` });
    retryAct(a).then((r) => { if (!r.ok) { setSt((s) => ({ ...s, [id]: "failed" })); setToast({ ok: false, text: r.text, retry: id }); } })
      .catch(() => { setSt((s) => ({ ...s, [id]: "failed" })); });
  };

  // Approve the other N like this: one tap for the rest of the run (the same action as the folded row's Approve all)
  const foldOthers = (id: string) => {
    const ids = others(id);
    const refs = ids.map((x) => meta[x]?.ref).filter((x): x is string => !!x);
    if (!likeAct || !refs.length) return;
    remember(ids, "approve");
    likeAct(refs).then((r) => { if (!r.ok) { forget(ids); setToast({ ok: false, text: r.text }); } })
      .catch((e) => { forget(ids); setToast({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." }); });
  };

  // keys on a wide screen: A approves, R rejects, ← → (or J K) move between cards; never while typing or a box is open
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector(".modal-bg")) return;
      if (!window.matchMedia("(min-width: 861px)").matches) return;
      const k = e.key.toLowerCase();
      const pane = visible ? root.current?.querySelector<HTMLElement>(`[data-pane="${CSS.escape(visible)}"]`) : null;
      if ((k === "a" || k === "r") && pane && !fresh) {
        const b = pane.querySelector(`kbd[data-k="${k}"]`)?.closest("button");
        if (b && !b.disabled) { e.preventDefault(); b.click(); }
        return;
      }
      const dir = k === "arrowright" || k === "j" ? 1 : k === "arrowleft" || k === "k" ? -1 : 0;
      if (!dir || !visible) return;
      const left = order.filter((x) => !gone.has(x));
      const i = left.indexOf(visible);
      const to = left[i + dir];
      if (to) { e.preventDefault(); open(to); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const ctx: Ctx = { visible, fresh, done, order, log, meta: m, st, open, isDecided, retry, others, foldOthers, like: !!likeAct };
  return (
    <div ref={root} className={className} data-picked={asked || done ? "1" : "0"} onClickCapture={onClickCapture}>
      <SwitchCtx.Provider value={ctx}>{children}</SwitchCtx.Provider>
      {toast && <FrameToast t={toast} onDone={() => setToast(null)} onRetry={toast.retry ? () => retry(toast.retry!) : null} />}
    </div>
  );
}

function FrameToast({ t, onDone, onRetry }: { t: Toast; onDone: () => void; onRetry: (() => void) | null }) {
  useEffect(() => { const h = setTimeout(onDone, onRetry ? 12_000 : 4_000); return () => clearTimeout(h); }, [t, onDone, onRetry]);
  return (
    <div className="toast ibx-toast" role="status">
      <span className="dot" style={{ background: t.ok ? "var(--mint)" : "var(--red)" }} /><span>{t.text}</span>
      {onRetry && <button type="button" className="ibx-toast-go" onClick={() => { onDone(); onRetry(); }}>Retry</button>}
    </div>
  );
}

/** "n of N" over the open card while it is one of a run of alike cards, with ‹ › to the one before and after. */
function Progress() {
  const { visible, order, log, meta, isDecided, open } = useContext(SwitchCtx);
  const b = visible ? meta(visible)?.batch : null;
  if (!visible || !b) return null;
  const listed = order.filter((x) => meta(x)?.batch === b);
  const decided = log.filter((x) => meta(x)?.batch === b);
  const total = new Set([...listed, ...decided]).size;
  if (total < 2) return null;
  const n = decided.length;
  const left = listed.filter((x) => !isDecided(x));
  const i = left.indexOf(visible);
  const prev = left[i - 1] ?? null, next = left[i + 1] ?? null;
  return (
    <div className="ibx-prog">
      <span className="ibx-prog-n">{Math.min(n + 1, total)} of {total}</span>
      <span className="ibx-prog-bar" aria-hidden="true"><span style={{ width: `${Math.round((n / total) * 100)}%` }} /></span>
      <button type="button" className="ibx-prog-go" aria-label="Previous card" disabled={!prev} onClick={() => prev && open(prev)}>‹</button>
      <button type="button" className="ibx-prog-go" aria-label="Next card" disabled={!next} onClick={() => next && open(next)}>›</button>
    </div>
  );
}

/** Every drawn card's chip line under it: "Approve the other N like this…" (alike cards that may fold) and, on a phone, Skip. */
export function OtherLike({ id, tool, where }: { id: string; tool: string; where: "bar" | "line" }) {
  const { others, foldOthers, like, open, order, isDecided, meta } = useContext(SwitchCtx);
  const [ask, setAsk] = useState(false);
  const rest = others(id);
  const fold = like && !!meta(id)?.fold && rest.length > 0;
  const skipTo = rest[0] ?? order.find((x) => x !== id && !isDecided(x) && order.indexOf(x) > order.indexOf(id)) ?? null;
  const inner = <>
    {fold && <button type="button" className="ibx-like" onClick={() => setAsk(true)}>Approve the other {rest.length} like this…</button>}
    <span className="ibx-sp" />
    {where === "line" && skipTo && <button type="button" className="ibx-skip" onClick={() => open(skipTo)}>Skip</button>}
  </>;
  if (!fold && (where === "bar" || !skipTo)) return where === "bar" ? <span className="ibx-sp" /> : null;
  return (
    <>
      {where === "line" ? <div className="ibx-likeline">{inner}</div> : <span className="ibx-likebar">{inner}</span>}
      {ask && <Modal c={{ title: `Approve the other ${rest.length}?`, body: `Same agent, same kind of action (${tool}). Each is checked again right before it is written, exactly as when you approve it alone. This card stays open.`, confirmLabel: `Approve ${rest.length}`, kind: "dark" }}
        busy={false} onCancel={() => setAsk(false)} onGo={() => { setAsk(false); foldOthers(id); }} />}
    </>
  );
}

/** This visit's decisions with what became of each; a failed one's chip is its Retry. `max` keeps the newest few (the phone's card). */
export function InboxDecided({ className, max }: { className: string; max?: number }) {
  const { log, meta, st, retry } = useContext(SwitchCtx);
  if (!log.length) return null;
  const rows = max ? log.slice(0, max) : log;
  return (
    <div className={className} aria-label="Just decided">
      <h5>Just decided</h5>
      {rows.map((id) => {
        const p = meta(id), s = st[id] ?? "saving";
        return (
          <div key={id} className="ibx-dec">
            <span className="ibx-dec-t">{p?.title ?? "A card"}</span>
            {s === "failed" ? <button type="button" className={`ibx-st ${s}`} onClick={() => retry(id)}>{writeTag(s, p?.tool)}</button>
              : <span className={`ibx-st ${s}`}>{writeTag(s, p?.tool)}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** When a run of alike cards is all decided: how they ended, and the next card in the Inbox. */
function RunDone() {
  const { done, order, log, meta, st, isDecided, open } = useContext(SwitchCtx);
  if (!done) return null;
  const ids = [...new Set([...log.filter((x) => meta(x)?.batch === done), ...order.filter((x) => meta(x)?.batch === done)])];
  const tool = meta(ids[0] ?? "")?.tool ?? null;
  const next = order.find((x) => !isDecided(x) && meta(x)?.batch !== done) ?? null;
  return (
    <div className="ibx-done">
      <span className="ibx-done-ic" aria-hidden="true">✓</span>
      <h2>All {ids.length} decided</h2>
      <p>{batchLine(ids.map((x) => st[x] ?? "saving"), tool)}</p>
      {next ? <button type="button" className="ibx-btn dark" onClick={() => open(next)}>Next in your Inbox: {meta(next)?.title ?? "the next card"}</button>
        : <span className="ibx-note">Nothing else waits on you.</span>}
    </div>
  );
}

/** The open card's place: every drawn card, only the visible one shown; `empty` when none is (all decided, or nothing asked). */
export function InboxPanes({ panes, order, empty, other }: { panes: Record<string, React.ReactNode>; order: string[]; empty: React.ReactNode; other: React.ReactNode }) {
  const { visible, fresh, done } = useContext(SwitchCtx);
  const sp = useSearchParams();
  const asked = sp.get("open");
  const shown = visible ?? null;
  return (
    <>
      <Progress />
      {order.map((id) => (
        <div key={id} data-pane={id} data-dim-card hidden={id !== shown} style={id === shown ? { display: "contents", pointerEvents: fresh ? "none" : undefined } : undefined}>{panes[id]}</div>
      ))}
      {done ? <RunDone /> : !shown && (asked && !order.includes(asked) ? other : empty)}
      <InboxDecided className="ibx-decided ph" max={3} />
    </>
  );
}
