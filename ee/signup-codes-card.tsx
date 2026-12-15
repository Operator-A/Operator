// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Settings > Shared brain, Sign-up codes: shown only in the admin business (ee/admin.ts), to its owners. Sign-up on the
// hosted app is by invitation; each code makes one business at /signup. A code is shown once; only its hash is kept.
import "server-only";
import { orgTz } from "@/core/tz";
import { requireSession } from "@/dashboard/data";
import { CODE_DAYS } from "./signup-rules";
import { createSignupCode, revokeSignupCode } from "./signup-actions";
import { listCodes } from "./signup";
import { adminOrgId } from "./admin";

export async function SignupCodesCard({ query }: { query: Readonly<Record<string, string | undefined>> }) {
  const me = await requireSession();
  if (me.orgId !== adminOrgId() || me.role !== "owner") return null;
  const [codes, tz] = await Promise.all([
    listCodes().then((rows) => ({ rows, problem: null as string | null }), (e: unknown) => ({ rows: [], problem: e instanceof Error ? e.message : String(e) })),
    orgTz(),
  ]);
  const when = (at: string) => new Date(at).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });
  const codeState = (c: { used_at: string | null; expires_at: string; open: boolean }) => (c.used_at ? `used ${when(c.used_at)}` : c.open ? `open until ${when(c.expires_at)}` : "ended");
  return (
    <div className="card set-card pad" id="signup-codes">
      <span className="card-t">Sign-up codes</span>
      <span className="sub">Sign-up is by invitation. Each code makes one business at /signup and works for {CODE_DAYS} days. A code is shown once.</span>
      {query.signup_problem && <span style={{ fontSize: 13, color: "var(--red-ink)" }}>{query.signup_problem.slice(0, 200)}</span>}
      {query.new_code && <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: 1 }}>New code: {query.new_code.slice(0, 20)}</span>}
      <form action={createSignupCode} className="row" style={{ gap: 8 }}>
        <input className="input" name="note" maxLength={120} placeholder="Who it’s for (only you see this)" style={{ flex: 1, minWidth: 0 }} />
        <button className="btn sm">Make a code</button>
      </form>
      {codes.problem && <span className="sub">{codes.problem}</span>}
      {codes.rows.map((c) => (
        <div key={c.id} className="row rule" style={{ justifyContent: "space-between", gap: 8, padding: "6px 0", fontSize: 13 }}>
          <span>{c.note || "No note"} <span className="muted">· {codeState(c)}</span></span>
          {c.open && <form action={revokeSignupCode}><input type="hidden" name="id" value={c.id} /><button className="btn ghost sm">End it</button></form>}
        </div>
      ))}
    </div>
  );
}
