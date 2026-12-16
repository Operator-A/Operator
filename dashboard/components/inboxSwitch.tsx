"use client";
// Opening and leaving cards in the Inbox without a trip to the server (docs/inbox.md, "Approving is quick"). The page
// draws the open card of every row it lists up front (up to PANES_MAX); a tap on a row only changes the address
// (history.pushState, which the Next router keeps in step with useSearchParams) and shows that card. When a card is
// decided its button fades it (dimCard in client.tsx), which tells this frame: the next card in the list opens at once,
// the decided row leaves the list, and the server's answer redraws the page behind it. If the server refuses, the card
// comes back with its message. A card that just opened ignores taps for a moment, so a second tap meant for the card
// that left never lands on the next one.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

/** How long a card that just slid in ignores taps (a double tap on Approve must not approve the next card). */
export const FRESH_MS = 450;

interface Ctx { visible: string | null; decided: ReadonlySet<string>; fresh: boolean }
const SwitchCtx = createContext<Ctx>({ visible: null, decided: new Set(), fresh: false });

/**
 * The Inbox's frame. `order` is the rows whose cards are drawn (list order); `hrefs` each row's address; `fallback` the
 * row the server opened when the address names none (the first, on a wide screen).
 */
export function InboxSwitch({ className, order, hrefs, base, fallback, children }: { className: string; order: string[]; hrefs: Record<string, string>; base: string; fallback: string | null; children: React.ReactNode }) {
  const sp = useSearchParams();
  const asked = sp.get("open");
  const [gone, setDecided] = useState<ReadonlySet<string>>(() => new Set());
  const [fresh, setFresh] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inOrder = new Set(order);
  // decided here and still listed (the server's answer leaves a decided row out for good)
  const decided: ReadonlySet<string> = new Set([...gone].filter((x) => inOrder.has(x)));
  const visible = asked ? (inOrder.has(asked) && !decided.has(asked) ? asked : null) : (fallback && !decided.has(fallback) ? fallback : order.find((x) => !decided.has(x)) ?? null);
  const go = (id: string | null) => window.history.pushState(null, "", id ? hrefs[id] ?? base : base);
  const freshen = () => {
    setFresh(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFresh(false), FRESH_MS);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // rows: the open one marked, decided ones out of the list (the server's answer then leaves them out for good)
  useEffect(() => {
    root.current?.querySelectorAll<HTMLElement>("a[data-row]").forEach((a) => {
      const id = a.dataset.row ?? "";
      const on = id === visible;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
      a.style.display = decided.has(id) ? "none" : "";
    });
  });

  // a tap on a row whose card is drawn, or on Back to the list, only changes the address
  const onClickCapture = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-row], a[data-back]");
    if (!a) return;
    if (a.dataset.back !== undefined) { e.preventDefault(); go(null); return; }
    const id = a.dataset.row ?? "";
    if (!inOrder.has(id)) return; // not drawn here: the server opens it
    e.preventDefault();
    go(id);
  };

  // a card's decision started (its button faded it) or was refused (it came back)
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const on = (ev: Event) => {
      const pane = (ev.target as HTMLElement).closest<HTMLElement>("[data-pane]");
      const id = pane?.dataset.pane;
      if (!id) return;
      const phase = (ev as CustomEvent<{ phase: string }>).detail?.phase;
      if (phase === "start") {
        const left = order.filter((x) => x !== id && !decided.has(x));
        const at = order.indexOf(id);
        const next = left.find((x) => order.indexOf(x) > at) ?? [...left].reverse().find((x) => order.indexOf(x) < at) ?? null;
        setDecided((d) => new Set(d).add(id));
        if (next) freshen();
        go(next);
      } else if (phase === "undo") {
        setDecided((d) => { const n = new Set(d); n.delete(id); return n; });
        if (inOrder.has(id)) go(id);
      }
    };
    el.addEventListener("dimcard", on);
    return () => el.removeEventListener("dimcard", on);
  });

  return (
    <div ref={root} className={className} data-picked={asked ? "1" : "0"} onClickCapture={onClickCapture}>
      <SwitchCtx.Provider value={{ visible, decided, fresh }}>{children}</SwitchCtx.Provider>
    </div>
  );
}

/** The open card's place: every drawn card, only the visible one shown; `empty` when none is (all decided, or nothing asked). */
export function InboxPanes({ panes, order, empty, other }: { panes: Record<string, React.ReactNode>; order: string[]; empty: React.ReactNode; other: React.ReactNode }) {
  const { visible, fresh } = useContext(SwitchCtx);
  const sp = useSearchParams();
  const asked = sp.get("open");
  // asked for a card this page didn't draw (a link, or one decided elsewhere): the server's own answer for that address
  const shown = visible ?? null;
  return (
    <>
      {order.map((id) => (
        <div key={id} data-pane={id} data-dim-card hidden={id !== shown} style={id === shown ? { display: "contents", pointerEvents: fresh ? "none" : undefined } : undefined}>{panes[id]}</div>
      ))}
      {!shown && (asked && !order.includes(asked) ? other : empty)}
    </>
  );
}
