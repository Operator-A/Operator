import "server-only";
// Connections › AI models (connections at a glance slice 5, decided 2026-12-05): Claude, the AI Gateway, other
// models' keys and live events, each on its own page (/connections/ai/<kind>) in place of the cards that sat under
// the grid. Their content is as it was on the grid page.
import { Icon } from "@/dashboard/components/Icon";
import { ActionButton, ChoiceSwitch, KeyForm } from "@/dashboard/components/client";
import { claudeRemoveKey, claudeSaveKey, claudeSetVia, hookMakeAddress, hookRemove, hookSaveSecret, modelRemoveKey, modelSaveKey } from "@/dashboard/connectionActions";
import { EVENTS, SOURCES, hookPath } from "@/core/event-rules";
import { EVENT_START_WORDS, START_CAPS, outcomeChip } from "@/core/job-start-rules";
import { liveEventsView } from "@/dashboard/job-starts";
import { getTz } from "@/dashboard/data";
import Link from "next/link";
import { gatewayCredits, hookStates, mcpStatus } from "@/integrations/mcp";
import { imageSpendNow } from "@/core/image-step";
import { IMAGE_MODELS, imageModel } from "@/core/image-rules";
import { MODEL_LIST } from "@/integrations/models";
import { orgId } from "@/core/tenancy";
import { env } from "@/core/env";
import { headers } from "next/headers";
import { MODEL_PROVIDERS, PROVIDER_BY_ID } from "@/core/model-key-rules";
import { claudeState } from "@/dashboard/claude";
import { claudeReady } from "@/core/claude-key-rules";
import { ClaudeKey } from "@/dashboard/components/claudeKeyCard";
import { Mark } from "@/dashboard/components/mark";
import { markOfMaker, markOfServer } from "@/core/connection-marks";

/** The two keys Claude can run on when both are saved (decided 2026-11-25, to the approved mockup). */
const CLAUDE_VIA_OPTIONS = [
  { id: "gateway", title: "AI Gateway", sub: "Billed by Vercel" },
  { id: "own", title: "My own Claude key", sub: "Billed by Anthropic" },
] as const;

/** How agents think (card 162): the business's own Claude key (docs/tenancy.md, slice 8.1c); with an AI Gateway key, which of the two keys Claude runs on first. */
export async function ClaudeCard({ owner }: { owner: boolean }) {
  const state = await claudeState();
  const ok = claudeReady(state);
  // with a gateway key, the card is about which key Claude runs on; without one, it is the usual choice
  const both = !!state.gateway && state.ownKey && !state.ownKeyPaused;
  const via = both ? state.via ?? "gateway" : "gateway";
  const pill = !ok ? "Not set up" : state.gateway ? (via === "own" ? "Your own key" : "Through the gateway") : "Your own key";
  const forget = { title: "Forget the Claude key?", body: state.gateway ? "The key is forgotten here, and Claude runs on your AI Gateway key alone. Delete it in the Claude Console too if it shouldn’t work anywhere." : "The key is forgotten here. Delete it in the Claude Console too if it shouldn’t work anywhere.", confirmLabel: "Forget it", kind: "danger" as const };
  return (
    <div className="card" id="claude" style={{ gap: state.gateway ? 12 : 10 }}>
      <span className="row" style={{ gap: 8, justifyContent: "space-between" }}>
        <span className="row" style={{ gap: 10, fontSize: 15, fontWeight: 600 }}><Mark m={markOfMaker("claude")!} size="m" />Claude</span>
        <span className="pill sm" style={{ background: ok ? "var(--mint-soft)" : "var(--red-soft)", color: ok ? "var(--mint-ink)" : "var(--red-ink)" }}>{pill}</span>
      </span>
      {state.gateway ? <>
        {both && <ChoiceSwitch label="Claude runs on" value={via} options={CLAUDE_VIA_OPTIONS} act={claudeSetVia} disabled={!owner} />}
        <span className="ink2" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
          {!both ? (state.ownKeyPaused
            ? "Claude steps run on your AI Gateway key. Anthropic stopped accepting your saved Claude key: paste a new one to choose between the two."
            : "Claude steps run on your AI Gateway key. Save your own Claude key below to choose between the two.")
            : via === "own" ? "Claude steps run on your own Claude key, billed by Anthropic. If that key can’t answer, the run tries your AI Gateway key once. Pictures and other makers’ models still come through the gateway."
            : "Claude steps run on your AI Gateway key. If the gateway can’t answer, the run tries your own Claude key once."}
        </span>
        {!both && (owner
          ? <><KeyForm label="Claude API key" save={claudeSaveKey} placeholder="sk-ant-…" replace={state.ownKey} /><span className="sub">From the Claude Console, Settings › API keys.</span></>
          : <span className="sub">Ask an owner of this business to paste their Claude key.</span>)}
        {both && (
          <span className="row" style={{ gap: 8, justifyContent: "space-between", fontSize: 12.5, borderTop: "1px solid var(--bd)", paddingTop: 12 }}>
            <span className="ink2">Your own Claude key is saved.</span>
            {owner && <ActionButton className="btn outline sm" action={claudeRemoveKey} confirm={forget}>Forget the key</ActionButton>}
          </span>
        )}
      </> : <>
        <span className="ink2" style={{ fontSize: 12.5 }}>
          {ok ? "Every job step thinks with Claude on your own key, billed by Anthropic."
            : "Paste a Claude API key from the Claude Console (Settings > API keys). Until then steps can’t think, so runs stop with a note."}
        </span>
        <ClaudeKey state={state} owner={owner} />
        {owner && state.ownKey && <ActionButton className="btn outline sm" action={claudeRemoveKey} confirm={forget}>Forget the key</ActionButton>}
      </>}
    </div>
  );
}

/** The steps to make a gateway key, click by click (conductor ticket 1 mockup). */
const GATEWAY_STEPS = [
  <>Open <b>vercel.com</b> and sign in.</>,
  <>Pick your team, then <b>AI Gateway</b> in the left menu.</>,
  <>Open <b>API Keys</b> and press <b>Create key</b>.</>,
  <>Name it <b>OPERATOR</b>, and set a <b>monthly budget</b> (start with $50).</>,
  <>Press <b>Create</b>, copy the key, and paste it below.</>,
];

/**
 * The Vercel AI Gateway (conductor ticket 1, to the approved mockup): one key that reaches every maker's models, billed
 * by Vercel at each maker's own price. Picture models come through it now; text models, Claude included, next.
 */
export async function GatewayCard({ owner }: { owner: boolean }) {
  const p = PROVIDER_BY_ID.gateway;
  const st = await mcpStatus(p.vaultId);
  const on = !!st?.connected, paused = on && !!st?.paused;
  const [credits, { month, week }] = on && !paused
    ? await Promise.all([gatewayCredits(), imageSpendNow().catch(() => ({ month: [], week: [] }))])
    : [null, { month: [], week: [] }];
  const gw = (rows: { model: string; usd: number; pictures: number }[]) => rows.filter((r) => imageModel(r.model)?.provider === "gateway");
  const spent = gw(month).reduce((t, r) => t + r.usd, 0);
  const makers = new Map<string, { usd: number; pictures: number }>();
  for (const r of gw(week)) { const k = imageModel(r.model)!.maker, t = makers.get(k) ?? { usd: 0, pictures: 0 }; t.usd += r.usd; t.pictures += r.pictures; makers.set(k, t); }
  const pictures = IMAGE_MODELS.filter((m) => m.provider === "gateway").length;
  // Claude's models go through the gateway too, so they count as its text models
  const texts = MODEL_LIST.filter((m) => m.provider === "gateway" || m.provider === "anthropic").length;
  const usd = (v: number) => `$${v.toFixed(2)}`;
  const tile = (n: string, label: string, live: boolean) => (
    <div style={{ background: live ? "var(--mint-soft)" : "var(--soft)", borderRadius: 14, padding: "10px 12px", display: "flex", flexDirection: "column" }}>
      <b style={{ fontSize: 18 }}>{n}</b><span style={{ fontSize: 12, color: live ? "var(--mint-ink)" : "var(--ink2)" }}>{label}</span>
    </div>
  );
  return (
    <div className="card" id="gateway" style={{ gap: 12 }}>
      <span className="row" style={{ gap: 8, justifyContent: "space-between" }}>
        <span className="row" style={{ gap: 10, fontSize: 15, fontWeight: 600 }}><Mark m={markOfMaker("gateway")!} size="m" />AI Gateway</span>
        <span className="pill sm" style={{ background: paused ? "var(--yel-soft)" : on ? "var(--mint-soft)" : "var(--soft)", color: paused ? "var(--yel-ink)" : on ? "var(--mint-ink)" : "var(--ink2)" }}>{paused ? "Paused" : on ? "Connected" : "No key"}</span>
      </span>
      <span className="ink2" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
        {on
          ? "Claude, other makers’ text models and picture models all come through your Vercel AI Gateway key. Vercel bills you at each maker’s own price, with no markup on top."
          : "One key reaches every model OPERATOR offers through Vercel: Claude, other makers’ text models, and picture models. Vercel bills you at each maker’s own price, with no markup on top. Until a key is saved, gateway models can’t run, and Claude runs on your own key as before."}
      </span>
      {paused && st?.lastError && <span className="ink2" style={{ fontSize: 12.5 }}>{st.lastError}</span>}
      {on && !paused && <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
          {tile(String(pictures), "Pictures", true)}
          {tile(String(texts), "Text, Claude too", true)}
          {tile("Later", "Video, voice, transcribe", false)}
        </div>
        <div style={{ borderTop: "1px solid var(--bd)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="row" style={{ justifyContent: "space-between", fontSize: 13 }}><span className="ink2">Pictures this month</span><b>{usd(spent)}</b></span>
          <span className="ink2" style={{ fontSize: 12 }}>Each run’s cost is on Activity, as before.</span>
          <span className="row" style={{ justifyContent: "space-between", fontSize: 13 }}><span className="ink2">Credits left in Vercel</span><b>{credits ? usd(credits.balance) : "Couldn’t read"}</b></span>
          <span className="ink2" style={{ fontSize: 12 }}>You set the budget on the key in Vercel. When it runs out, steps stop and say so, and each job’s budget still applies on top.</span>
        </div>
        {makers.size > 0 && (
          <div style={{ borderTop: "1px solid var(--bd)", paddingTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>Last 7 days by maker</span>
            {[...makers].sort((a, b) => b[1].usd - a[1].usd).map(([k, t]) => (
              <span key={k} className="row" style={{ justifyContent: "space-between", fontSize: 12.5 }}><span>{k}</span><span className="ink2">{usd(t.usd)} · {t.pictures} picture{t.pictures === 1 ? "" : "s"}</span></span>
            ))}
          </div>
        )}
      </>}
      {owner
        ? <>
            {!on && <>
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 1.7 }}>{GATEWAY_STEPS.map((t, i) => <li key={i}>{t}</li>)}</ol>
              <span style={{ background: "var(--yel-soft)", color: "var(--yel-ink)", borderRadius: 14, padding: "10px 12px", fontSize: 12.5, lineHeight: 1.5 }}>Vercel asks for credits before the key works. Add some under <b>AI Gateway › Credits</b>.</span>
            </>}
            <KeyForm label="AI Gateway API key" save={modelSaveKey.bind(null, p.id)} placeholder={p.placeholder} replace={on} />
            {!on && <span className="sub">OPERATOR checks the key with one read-only call, then locks it in this business’s vault. It’s never shown again.</span>}
            {on && <ActionButton className="btn outline sm" action={modelRemoveKey.bind(null, p.id)} confirm={{ title: "Forget the AI Gateway key?", body: "The key is forgotten here, and Make an image steps on gateway models stop until a key is saved again. Delete it in Vercel too if it shouldn’t work anywhere.", confirmLabel: "Forget it", kind: "danger" }}>Forget the key</ActionButton>}
          </>
        : !on && <span className="sub">Ask an owner of this business to paste it.</span>}
    </div>
  );
}

/** The business's own keys for other model providers (docs/agent-setup.md, "Models across providers"). */
export async function ModelKeysCard({ owner }: { owner: boolean }) {
  const list = MODEL_PROVIDERS.filter((p) => !p.ownCard);
  const states = await Promise.all(list.map((p) => mcpStatus(p.vaultId)));
  return (
    <div className="card" id="models" style={{ gap: 10 }}>
      <span className="row" style={{ gap: 8, fontSize: 15, fontWeight: 600 }}><Icon name="cpu" size={15} />Other models</span>
      <span className="ink2" style={{ fontSize: 12.5 }}>Your own key for another AI provider, billed by that provider. With a key saved, its models show where a job step picks a model. Picking another model sends that step’s words and what earlier steps handed it to the provider, and web search stays Claude-only. A Runway key is used only for a job’s video steps.</span>
      {list.map((p, i) => {
        const st = states[i], on = !!st?.connected, paused = on && !!st?.paused;
        return (
          <div key={p.id} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid var(--bd)" }}>
            <span className="row" style={{ gap: 8, justifyContent: "space-between" }}>
              <span className="row" style={{ gap: 10, fontSize: 14, fontWeight: 600 }}>{markOfMaker(p.id) && <Mark m={markOfMaker(p.id)!} size="m" />}{p.name}</span>
              <span className="pill sm" style={{ background: paused ? "var(--yel-soft)" : on ? "var(--mint-soft)" : "var(--soft)", color: paused ? "var(--yel-ink)" : on ? "var(--mint-ink)" : "var(--ink2)" }}>{paused ? "Paused" : on ? "Key saved" : "No key"}</span>
            </span>
            {paused && st?.lastError && <span className="ink2" style={{ fontSize: 12.5 }}>{st.lastError}</span>}
            {owner
              ? <>
                  {!on && <span className="ink2" style={{ fontSize: 12.5 }}>Make a key at {p.where}, then paste it here.</span>}
                  <KeyForm label={`${p.name} API key`} save={modelSaveKey.bind(null, p.id)} placeholder={p.placeholder} replace={on} />
                  {on && <ActionButton className="btn outline sm" action={modelRemoveKey.bind(null, p.id)} confirm={{ title: `Forget the ${p.name} key?`, body: `The key is forgotten here. Delete it at ${p.name} too if it shouldn’t work anywhere.`, confirmLabel: "Forget it", kind: "danger" }}>Forget the key</ActionButton>}
                </>
              : !on && <span className="sub">Ask an owner of this business to paste it.</span>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Live events (docs/live-events.md; rewritten for jobs in job starts slice 1, the approved mockup "Live events"): each tool
 * listening or not, with its hook address and signing secret to set up; the jobs that start on events; and the last 20
 * events with what each did.
 */
export async function LiveEventsCard({ owner }: { owner: boolean }) {
  const [states, org, h, view, tz] = await Promise.all([hookStates().catch(() => []), orgId(), headers(), liveEventsView().catch(() => ({ jobs: [], events: [] })), getTz()]);
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const base = env.dashboardUrl ?? (host ? `https://${host}` : "");
  const at = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const TONE = { good: ["var(--mint-soft)", "var(--mint-ink)"], blue: ["#E4EEFB", "#2D5DA8"], warn: ["#FDF3EA", "#9A4413"], grey: ["var(--soft)", "var(--ink2)"] } as const;
  return (
    <div className="le" id="live-events">
      <span className="ink2 le-intro">A tool tells OPERATOR the moment something happens, so a job can start within seconds. OPERATOR checks each event’s signature, keeps only named fields for 30 days, and starts only jobs whose map you saved with that event, while the business is on, at most {START_CAPS.perHour} times an hour and {START_CAPS.perDay} a day per job.</span>
      <section className="card le-card" aria-label="Tools">
        <b className="le-h">Tools</b>
        {SOURCES.map((s) => {
          const st = states.find((x) => x.source === s.id), on = !!st?.connected, viaApp = !!st?.viaApp;
          const addr = st?.hook ? `${base}${hookPath(s.id, org, st.hook)}` : null;
          const sends = EVENTS.filter((e) => e.source === s.id).map((e) => EVENT_START_WORDS[e.type].name).join(", ");
          return (
            <div key={s.id} className="le-src">
              <div className="le-row">
                {markOfServer(s.server) && <Mark m={markOfServer(s.server)!} size="m" />}
                <span className="le-what"><b>{s.name}</b><span>{sends} · {viaApp ? "through OPERATOR’s Shopify app, no secret to paste" : on ? "signing secret saved" : st?.hook ? "hook address made; paste the signing secret to start" : "make the hook address, then paste the signing secret"}</span></span>
                <span className="pill sm" style={{ background: on ? "var(--mint-soft)" : "var(--soft)", color: on ? "var(--mint-ink)" : "var(--ink2)" }}>{on ? "Listening" : "Off"}</span>
              </div>
              {owner && !viaApp
                ? <details className="le-setup">
                    <summary>{on ? "Hook address and secret" : "Set up"}</summary>
                    <div className="le-setin">
                      {addr && <span style={{ fontSize: 12.5 }}>Hook address: <code style={{ wordBreak: "break-all" }}>{addr}</code></span>}
                      {!addr && <ActionButton className="btn sm" action={hookMakeAddress.bind(null, s.id)}>Make the hook address</ActionButton>}
                      {addr && <ol className="ink2" style={{ fontSize: 12.5, margin: 0, paddingLeft: 18 }}>{s.steps.map((t) => <li key={t}>{t}</li>)}</ol>}
                      {addr && s.command && <pre className="le-cmd">{s.command(addr)}</pre>}
                      <KeyForm label={`${s.name} signing secret`} save={hookSaveSecret.bind(null, s.id)} placeholder={s.placeholder} replace={on} />
                      {on && <ActionButton className="btn outline sm" action={hookRemove.bind(null, s.id)} confirm={{ title: `Stop ${s.name} live events?`, body: `The signing secret and the hook address are forgotten here, and events sent there are refused. Delete the webhook in ${s.name} too.`, confirmLabel: "Stop", kind: "danger" }}>Stop live events</ActionButton>}
                    </div>
                  </details>
                : viaApp ? <span className="sub">Order, payment, fulfillment and refund events come through OPERATOR’s Shopify app.</span>
                : !on && <span className="sub">Ask an owner of this business to set it up.</span>}
            </div>
          );
        })}
      </section>
      <section className="card le-card" aria-label="Jobs that start on their own">
        <div className="le-row"><b className="le-h" style={{ flex: 1 }}>Jobs that start on their own</b><span className="le-mut">Change these in each job’s map</span></div>
        {!view.jobs.length && <span className="le-mut le-pad">No job starts on an event yet. Open a job’s Edit map, and under When it starts turn on When something happens.</span>}
        {view.jobs.map((j) => (
          <div key={j.id} className="le-row le-line">
            <span className="le-what"><Link href={`/jobs/${j.id}`}>{j.title}</Link><span>{j.words}</span></span>
            <span className="le-mut">{j.today} in the last day</span>
          </div>
        ))}
      </section>
      <section className="card le-card" aria-label="Recent events">
        <div className="le-row"><b className="le-h" style={{ flex: 1 }}>Last 20 events</b><span className="le-lab">What it did</span></div>
        {!view.events.length && <span className="le-mut le-pad">No events yet.</span>}
        {view.events.map((e) => {
          const c = outcomeChip(e.outcome);
          return (
            <div key={e.id} className="le-row le-line">
              <span className="le-mut le-at">{at(e.at)}</span>
              <span className="le-what"><span className="le-ev">{e.label}</span>{e.outcome && <span>{e.outcome}</span>}</span>
              <span className="pill sm" style={{ background: TONE[c.tone][0], color: TONE[c.tone][1] }}>{c.word}</span>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** What each AI tile on the grid says: one short state word and whether it is ready. Read in one round. */
export async function aiTiles(): Promise<Record<"claude" | "gateway" | "models" | "events", { sub: string; on: boolean }>> {
  const others = MODEL_PROVIDERS.filter((p) => !p.ownCard);
  const [state, gw, keys, hooks] = await Promise.all([
    claudeState().catch(() => null),
    mcpStatus(PROVIDER_BY_ID.gateway.vaultId).catch(() => null),
    Promise.all(others.map((p) => mcpStatus(p.vaultId).catch(() => null))),
    hookStates().catch(() => []),
  ]);
  const ok = !!state && claudeReady(state);
  const claude = !state || !ok ? "Not set up" : state.gateway ? (state.via === "own" && state.ownKey && !state.ownKeyPaused ? "Your own key" : "Through the gateway") : "Your own key";
  const saved = others.filter((_, i) => keys[i]?.connected && !keys[i]?.paused).map((p) => p.name.replace(/ \(.*\)$/, ""));
  const listening = SOURCES.filter((s) => hooks.find((h) => h.source === s.id)?.connected).map((s) => s.name);
  return {
    claude: { sub: claude, on: ok },
    gateway: { sub: gw?.connected ? (gw.paused ? "Paused" : "Pictures and other models") : "No key", on: !!gw?.connected && !gw.paused },
    models: { sub: saved.length ? `${saved.join(", ")}: key saved` : `${others.map((p) => p.name.replace(/ \(.*\)$/, "")).join(", ")}: no key`, on: saved.length > 0 },
    events: { sub: listening.length ? `${listening.join(", ")} listening` : "Off", on: listening.length > 0 },
  };
}
