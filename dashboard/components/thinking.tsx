"use client";
// The thinking model switcher (docs/thinking-model.md, the approved mockup, decided 2026-12-21): one sheet for the whole
// frame, opened from the phone pill, the Overview's Thinking chip, the chip under the job chat box, or "change" under an
// answer. A bottom sheet on a phone (swipe down or tap the dim to close), a popover by what opened it on a wide screen.
// Only an owner can change it; anyone else sees it read-only. Costs come worked out from the server.
import { createContext, useCallback, useContext, useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { EFFORTS, type Effort } from "@/core/thinking-rules";
import type { ThinkingView } from "@/dashboard/thinking-view";
import { thinkingSet } from "@/dashboard/thinkingActions";
import { useSwipeDown } from "@/dashboard/components/sheetTouch";

interface Anchor { top: number; bottom: number; left: number; right: number }
interface Ctx { view: ThinkingView; open: (from?: HTMLElement | null) => void }
const ThinkingCtx = createContext<Ctx | null>(null);
const PHONE = "(max-width: 720px)";

const SPARK = <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" /></svg>;
const CHEV = <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;
const CHECK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const CLOSE = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;

const rowOf = (v: ThinkingView, id: string | null) => v.groups.flatMap((g) => g.rows).find((r) => r.id === id) ?? null;
const effortLabel = (e: Effort) => EFFORTS.find((x) => x.id === e)?.label ?? "Balanced";

/** The provider for the whole frame: holds the view (with the owner's pick shown at once) and draws the one sheet. */
export function ThinkingRoot({ view: v0, children }: { view: ThinkingView; children: ReactNode }) {
  // the owner's pick shows at once and the server's next frame replaces it; a refused save falls back by itself
  const [view, setView] = useOptimistic(v0);
  const [at, setAt] = useState<Anchor | null | false>(false);
  const open = useCallback((from?: HTMLElement | null) => {
    const r = from?.getBoundingClientRect();
    setAt(r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null);
  }, []);
  const ctx = useMemo(() => ({ view, open }), [view, open]);
  return (
    <ThinkingCtx.Provider value={ctx}>
      {children}
      {at !== false && <Sheet view={view} setView={setView} at={at} close={() => setAt(false)} />}
    </ThinkingCtx.Provider>
  );
}

function Sheet({ view, setView, at, close }: { view: ThinkingView; setView: (v: ThinkingView) => void; at: Anchor | null; close: () => void }) {
  const [busy, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const swipe = useSwipeDown<HTMLElement>({ onClose: close, media: PHONE });
  const first = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    first.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [close]);
  const cur = rowOf(view, view.model);
  const save = (model: string | null, effort: Effort) => {
    if (!view.canEdit || !model) return;
    setNote(null);
    start(async () => {
      setView({ ...view, model, picked: model, effort });
      const res = await thinkingSet(model, effort).catch((e: unknown) => ({ ok: false, text: e instanceof Error ? e.message : String(e) }));
      if (!res.ok) setNote(res.text);
    });
  };
  // a wide screen: by what opened it, below it in the top half of the window and above it in the bottom half
  const place = at ? (at.top > window.innerHeight / 2
    ? { bottom: Math.max(12, window.innerHeight - at.top + 8), left: Math.max(12, Math.min(at.left, window.innerWidth - 412)) }
    : { top: at.bottom + 8, left: Math.max(12, Math.min(at.right - 400, window.innerWidth - 412)) }) : undefined;
  return (
    <>
      <button type="button" className="tk-dim" aria-label="Close" onClick={close} />
      <section ref={swipe} className={`tk-sheet${at ? " anchored" : ""}`} style={place} role="dialog" aria-modal="true" aria-label="How OPERATOR thinks" aria-busy={busy}>
        <span className="tk-grab" aria-hidden="true" />
        <div className="tk-top">
          <div className="tk-hd">
            <div><h2>How OPERATOR thinks</h2><span>{view.canEdit ? "For the whole business, from the next reply" : "For the whole business. Only an owner can change it."}</span></div>
            <button type="button" className="tk-x" aria-label="Close" onClick={close}>{CLOSE}</button>
          </div>
          <div className="tk-seg" role="group" aria-label="Effort">
            {EFFORTS.map((e, i) => (
              <button key={e.id} ref={i === 0 ? first : undefined} type="button" aria-pressed={view.effort === e.id} disabled={!view.canEdit} onClick={() => save(view.model, e.id)}>{e.label}</button>
            ))}
          </div>
          <span className="tk-line">{EFFORTS.find((e) => e.id === view.effort)?.line}{cur && <> <b>{cur.cost[view.effort]} a reply</b> on {cur.short}.</>}</span>
          {note && <span className="tk-note" role="alert">{note}</span>}
        </div>
        <div className="tk-list">
          {view.groups.map((g) => (
            <div key={g.maker} className="tk-group">
              <div className="tk-mk"><span>{g.maker}</span>{!g.keyed && <a href={g.href} className="tk-add">Add key</a>}</div>
              {g.rows.map((r) => {
                const on = r.id === view.model;
                return (
                  <button key={r.id} type="button" className={`tk-row${on ? " on" : ""}`} aria-pressed={on} disabled={!g.keyed || !view.canEdit} onClick={() => save(r.id, view.effort)}>
                    <span><b>{r.label}</b><span>{g.keyed ? `${r.files} · ${r.cost[view.effort]}` : `Needs a ${g.maker} key`}</span></span>
                    {on && <i className="tk-on" aria-hidden="true">{CHECK}</i>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="tk-foot">
          <span>Used for job chats, Ask about a run, unsticking steps and the Handbook interview. Job steps keep the model they name.</span>
          <button type="button" className="tk-done" onClick={close}>Done</button>
        </div>
      </section>
    </>
  );
}

/** The model and effort as words, for a pill or chip; null outside the frame. */
export function useThinking(): { short: string; label: string; effort: string; cost: string; open: (from?: HTMLElement | null) => void } | null {
  const ctx = useContext(ThinkingCtx);
  if (!ctx) return null;
  const r = rowOf(ctx.view, ctx.view.model);
  return { short: r?.short ?? "Add an AI key", label: r?.label ?? "No model ready", effort: effortLabel(ctx.view.effort), cost: r ? `${r.cost[ctx.view.effort]} a reply` : "", open: ctx.open };
}

/** The pill's second line on the pages that show it: "✦ Sonnet 5.5 · Balanced ⌄". */
export function ThinkingLine() {
  const t = useThinking();
  if (!t) return null;
  return <span className="tk-pl">{SPARK}{t.short} · {t.effort}{CHEV}</span>;
}

/** The chip: in the Overview's header (wide screens) or under the job chat box with the cost of a reply. */
export function ThinkingChip({ where }: { where: "head" | "box" }) {
  const t = useThinking();
  if (!t) return null;
  if (where === "head") {
    return (
      <button type="button" className="tk-chip head" aria-haspopup="dialog" onClick={(e) => t.open(e.currentTarget)}>
        {SPARK}<span className="tk-mut">Thinking</span><b>{t.label}</b><span className="tk-mut">· {t.effort}</span>{CHEV}
      </button>
    );
  }
  return (
    <span className="tk-boxrow">
      <button type="button" className="tk-chip box" aria-haspopup="dialog" onClick={(e) => t.open(e.currentTarget)}>{SPARK}{t.short} · {t.effort}{CHEV}</button>
      {t.cost && <span className="tk-mut">{t.cost}</span>}
    </span>
  );
}

/** "change" beside a line that names the model that answered. */
export function ThinkingChange() {
  const t = useThinking();
  if (!t) return null;
  return <button type="button" className="tk-change" onClick={(e) => t.open(e.currentTarget)}>change</button>;
}
