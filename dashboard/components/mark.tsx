// A connection's mark next to its name (connection icons epic; core/connection-marks.ts picks it). No hooks and no
// imports of the marks table, so a server page or a client component can draw one from plain MarkData. Sizes, to the
// approved mockup: "l" a 40 px tile where the connection is the subject, "m" a 28 px tile on a row that belongs to one
// connection, "s" 14 px with no tile inside chips, pills, buttons and sentences. The name always sits next to it, so the
// mark itself is hidden from screen readers.
import type { MarkData } from "@/core/connection-marks";

export type MarkSize = "l" | "m" | "s";

const Plug = () => (
  <span className="cmk-plug"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22v-5" /><path d="M9 8V2" /><path d="M15 8V2" /><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" /></svg></span>
);

export function Mark({ m, size = "m", className }: { m: MarkData; size?: MarkSize; className?: string }) {
  const cls = ["cmk", size];
  const style: Record<string, string | number> = {};
  if (m.kind === "glyph" && m.tile) { cls.push("own"); style["--mk-bg"] = m.tile.bg; style["--mk-fg"] = m.tile.fg; }
  if (m.kind === "letter") { cls.push("lt"); if (m.hue != null) { cls.push("hue"); style["--h"] = m.hue; } }
  if (className) cls.push(className);
  return (
    <span className={cls.join(" ")} style={style as React.CSSProperties} aria-hidden="true" data-mark={m.name}>
      {m.kind === "glyph"
        ? <svg viewBox="0 0 24 24" style={m.color && !m.tile ? { fill: m.color } : undefined}><path d={m.path} /></svg>
        : <b>{m.letter}</b>}
      {m.custom && size !== "s" && <Plug />}
    </span>
  );
}

/** A mark, or the line-icon tile it replaces when the thing has no product (Email to you, The web, built-in tools). */
export function MarkOr({ m, size = "m", fallback }: { m: MarkData | null; size?: MarkSize; fallback: React.ReactNode }) {
  return m ? <Mark m={m} size={size} /> : <>{fallback}</>;
}

/** A small mark at the front of a chip, or nothing when the thing has no product. */
export function ChipMark({ m }: { m: MarkData | null | undefined }) {
  return m ? <Mark m={m} size="s" className="chip-mk" /> : null;
}
