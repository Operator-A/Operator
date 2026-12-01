"use client";
// The Packs page's Tasks filter (docs/tasks.md, task-first onboarding slice 5): the same task list as Pick your tasks on
// /start, a card per task in its department. Add installs it (pickTask, the owner only) and opens the new agent's
// sheet; a task already here links to its agent; Ask for it puts a task coming soon on the build list (askTask). Each
// card's Uses row and Needs chip show each connection's mark (connection icons, dashboard/components/mark.tsx).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { shelfChip, type Shelf, type ShelfRow } from "@/core/add-task-rules";
import { Mark } from "./mark";

type Act = (id: string) => Promise<{ ok: boolean; text: string; href?: string }>;

function Row({ r, owner, pick, ask }: { r: ShelfRow; owner: boolean; pick: Act; ask: Act }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, start] = useTransition();
  const chip = shelfChip(r);
  const go = (act: Act, after?: () => void) => start(async () => {
    try { const x = await act(r.id); if (x.ok && x.href) router.push(x.href); else { setMsg(x.text); if (x.ok) after?.(); } } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
  });
  return (
    <div className="pm-card pm-task">
      <b>{r.title}</b>
      <p>{r.back}</p>
      {r.tools.length > 0 && (
        <div className="pm-uses"><span>Uses</span>{r.tools.map((t) => <span key={t.name} className={`pm-use${t.connected ? "" : " off"}`}>{t.mark && <Mark m={t.mark} size="s" />}{t.name}</span>)}</div>
      )}
      <div className="pk-meta"><span className={`pk-tag${chip.tone ? ` ${chip.tone}` : ""}`}>{r.state.kind === "add" && r.needs.length > 0 && r.tools.filter((t) => !t.connected).map((t) => t.mark && <Mark key={t.name} m={t.mark} size="s" />)}{chip.text}</span></div>
      <div className="pm-foot">
        <span role="status">{msg ?? (r.state.kind === "have" ? `${r.state.name} does this` : r.state.kind === "add" && r.needs.length ? "It waits until you connect it" : "")}</span>
        {r.state.kind === "have" ? (r.state.href ? <Link href={r.state.href} className="dp-btn">Open</Link> : null)
          : r.state.kind === "soon" ? (owner && <button type="button" className="dp-btn" disabled={busy || asked} onClick={() => go(ask, () => setAsked(true))}>{asked ? "Asked" : busy ? "Asking…" : "Ask for it"}</button>)
            : owner ? <button type="button" className="dp-btn dark" disabled={busy} onClick={() => go(pick)}>{busy ? "Adding…" : "Add"}</button>
              : <span className="muted">The owner adds tasks</span>}
      </div>
    </div>
  );
}

/** Not on the list yet: tasks no department can do today, each one tap from the build list. */
function Later({ items, owner, ask }: { items: Shelf["soon"]; owner: boolean; ask: Act }) {
  const [said, setSaid] = useState<Record<string, string>>({});
  const [busy, start] = useTransition();
  if (!items.length) return null;
  return (
    <div className="pm-later">
      <b>Coming soon</b>
      <div className="pm-row">
        {items.map((t) => (
          <button key={t.id} type="button" className="pm-chip" disabled={!owner || busy || !!said[t.id]} title={owner ? "Ask for it: it goes on our build list" : undefined}
            onClick={() => start(async () => { try { const x = await ask(t.id); setSaid((s) => ({ ...s, [t.id]: x.ok ? "Asked" : x.text })); } catch { setSaid((s) => ({ ...s, [t.id]: "Try again" })); } })}>
            {t.title}{said[t.id] ? ` · ${said[t.id]}` : ""}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TaskShelf({ shelf, owner, pick, ask }: { shelf: Shelf; owner: boolean; pick: Act; ask: Act }) {
  return (
    <div className="pm-tasks">
      <span className="muted pm-tasks-lede">Chores an agent can take off your hands. Each one becomes an agent in its department, off duty until you approve its playbook.</span>
      {shelf.groups.map((g) => (
        <section key={g.key} className="pm-tg" aria-label={g.name}>
          <div className="pm-tg-h"><b>{g.name}</b><span>{g.about}</span></div>
          <div className="pm-grid">{g.rows.map((r) => <Row key={r.id} r={r} owner={owner} pick={pick} ask={ask} />)}</div>
        </section>
      ))}
      <Later items={shelf.soon} owner={owner} ask={ask} />
    </div>
  );
}
