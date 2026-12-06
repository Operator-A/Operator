import { Suspense } from "react";
import { SkelPane } from "@/dashboard/components/skeletons";
import Link from "next/link";
import { HARD_RULES } from "@/dashboard/crew";
import { getCrewFloor, requireSession, type CrewFloor } from "@/dashboard/data";
import { BEHIND_THE_SCENES, CONNECTIONS, connHref, connOfId, isSetUp, usersOf, type Connection } from "@/dashboard/connections";
import { redirect } from "next/navigation";
import { Icon } from "@/dashboard/components/Icon";
import { LockList } from "@/dashboard/components/ui";
import { ActionButton, ChoiceSwitch, KeyForm } from "@/dashboard/components/client";
import { claudeRemoveKey, claudeSaveKey, claudeSetVia, hookRemove, hookSaveSecret, modelRemoveKey, modelSaveKey } from "@/dashboard/connectionActions";
import { SOURCES, hookPath } from "@/core/event-rules";
import { gatewayCredits, hookStates } from "@/integrations/mcp";
import { imageSpendNow } from "@/core/image-step";
import { IMAGE_MODELS, imageModel } from "@/core/image-rules";
import { MODEL_LIST } from "@/integrations/models";
import { orgId } from "@/core/tenancy";
import { env } from "@/core/env";
import { headers } from "next/headers";
import { MODEL_PROVIDERS, PROVIDER_BY_ID } from "@/core/model-key-rules";
import { claudeState } from "@/dashboard/claude";
import { claudeReady, inUse, pickedChoice } from "@/core/claude-choice-rules";
import { ClaudeChoice } from "@/dashboard/components/claudeChoice";
import { getCustomServer, listCustomServers, mcpLog, mcpStatus } from "@/integrations/mcp";
import { AddServerCard, CustomDetail, CustomTiles } from "@/dashboard/components/CustomServers";
import { ConnIcon } from "@/dashboard/components/connectionParts";
import { Mark } from "@/dashboard/components/mark";
import { markOfMaker, markOfServer } from "@/core/connection-marks";
import { serverOfToolId } from "@/core/custom-mcp-rules";
import { knownServer } from "@/core/connector-rules";
import { controlsOn } from "@/dashboard/session";

// a setup check (card 281) runs after its button answers, inside this request's time
export const maxDuration = 300;

// Every integration at a glance. A tile opens the connection's own page (/connections/<id>, connections at a
// glance slice 1): every tool it has, who has each, and its sign-ins. Custom servers still open beside the grid.

function Status({ c, f }: { c: Connection; f: CrewFloor }) {
  if (c.builtIn && !c.checks.length) return <span className="pill sm" style={{ background: "var(--soft)", color: "var(--ink2)" }}>Built in</span>;
  const ok = isSetUp(c, f.health);
  // not set up yet is setup to do, not a fault (card 189): grey, never red
  return <span className="pill sm" style={{ background: ok ? "var(--mint-soft)" : "var(--soft)", color: ok ? "var(--mint-ink)" : "var(--ink2)" }}><span className="dot" style={{ width: 6, height: 6, background: ok ? "var(--mint)" : "var(--mut)" }} />{ok ? (c.builtIn ? "Built in" : "Set up") : "Not set up"}</span>;
}

function Tile({ c, f }: { c: Connection; f: CrewFloor }) {
  const users = usersOf(c.id, f.grants).length;
  return (
    <Link href={connHref(c.id)} className="card" style={{ gap: 10, padding: 16, textDecoration: "none", color: "var(--ink)" }}>
      <span className="row" style={{ gap: 10 }}>
        <ConnIcon c={c} />
        <span style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1 }}><span style={{ fontSize: 15, fontWeight: 600 }}>{c.name}</span><span className="muted" style={{ fontSize: 12 }}>{c.sub}</span></span>
      </span>
      <span className="row" style={{ justifyContent: "space-between", gap: 8 }}><Status c={c} f={f} /><span className="muted" style={{ fontSize: 12 }}>{users ? `${users} agent${users === 1 ? "" : "s"}` : "Not used"}</span></span>
    </Link>
  );
}

export default async function Connections({ searchParams }: { searchParams: Promise<{ c?: string; s?: string; known?: string; problem?: string; connected?: string; claude?: string; credits?: string; credits_problem?: string }> }) {
  const sp = await searchParams;
  // an old link to a connection (?c=<connection or sign-in>) lands on its own page, keeping the note it carried
  const old = sp.c ? connOfId(sp.c) : null;
  if (old) {
    const q = new URLSearchParams();
    if (old.signIn || sp.problem || sp.connected) q.set("tab", "signins");
    if (sp.problem) q.set("problem", sp.problem.slice(0, 300));
    if (sp.connected) q.set("connected", sp.connected.slice(0, 20));
    redirect(`${connHref(old.id)}${q.size ? `?${q}` : ""}`);
  }
  // two rounds (card 302, docs/speed.md): the floor, the member and the servers together, then every status and log together.
  // A custom server (s=<id>) or the add form (s=new) opens beside the grid (until slice 3 gives it the same page).
  const [f, me, customs, custom] = await Promise.all([getCrewFloor(), requireSession(), listCustomServers(), sp.s && sp.s !== "new" ? getCustomServer(sp.s).catch(() => null) : null]);
  const adding = sp.s === "new";
  const [statusPairs, customLog] = await Promise.all([
    Promise.all(customs.map(async (c) => [c.id, await mcpStatus(c.id)] as const)),
    custom ? mcpLog(custom.id, 10) : [],
  ]);
  const customStatuses = Object.fromEntries(statusPairs);
  const note = sp.problem ? { ok: false, text: sp.problem.slice(0, 300) } : sp.connected && custom ? { ok: true, text: "Connected. Its tools are listed below, all off." } : null;
  const outside = CONNECTIONS.filter((c) => !c.builtIn);
  const ok = outside.filter((c) => isSetUp(c, f.health)).length;
  const grid = (list: Connection[]) => <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 12 }}>{list.map((c) => <Tile key={c.id} c={c} f={f} />)}</div>;
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <h1 className="h1">Connections</h1>
        <span style={{ fontSize: 13.5 }} className="muted">{ok} of {outside.length} set up. Tap one to see every tool it has and who has each. Looking for something else? <Link href="/connections/find">Find a tool</Link>.</span>
      </div>
      <div className="grid2" style={{ gridTemplateColumns: custom || adding ? "minmax(0,0.9fr) minmax(0,1.3fr)" : "minmax(0,1fr)" }}>
        <div className="stack">
          {grid(outside)}
          <span className="side-label" style={{ padding: "4px 2px 0" }}>Built in</span>
          {grid(CONNECTIONS.filter((c) => c.builtIn))}
          <span className="side-label" style={{ padding: "4px 2px 0" }}>Your servers</span>
          <CustomTiles servers={customs} statuses={customStatuses} sel={custom?.id ?? (adding ? "new" : null)} />
        </div>
        {custom && <div className="conn-detail"><CustomDetail tz={f.tz} c={custom} status={customStatuses[custom.id] ?? null} log={customLog} controls={controlsOn()} note={note} usedBy={Object.keys(f.grants).filter((a) => f.grants[a].some((t) => serverOfToolId(t) === custom.id)).map((a) => f.agents[a]?.name ?? a)} /></div>}
        {adding && <div className="conn-detail"><AddServerCard controls={controlsOn()} known={knownServer(sp.known)} /></div>}
      </div>
      <div className="card dark" style={{ gap: 10 }}>
        <span className="row" style={{ gap: 8, fontSize: 15, fontWeight: 600 }}><Icon name="lock" size={15} />Always on, for every agent</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", columnGap: 24 }}><LockList rules={HARD_RULES} dark /></div>
      </div>
      <Suspense fallback={<SkelPane />}><GatewayCard owner={me.role === "owner"} /></Suspense>
      <Suspense fallback={<SkelPane />}><ClaudeCard owner={me.role === "owner"} query={sp} /></Suspense>
      <Suspense fallback={<SkelPane />}><ModelKeysCard owner={me.role === "owner"} /></Suspense>
      <Suspense fallback={<SkelPane />}><LiveEventsCard owner={me.role === "owner"} /></Suspense>
      <div className="card" style={{ gap: 10 }}>
        <span className="card-t">Behind the scenes</span>
        {BEHIND_THE_SCENES.map((b) => (
          <div key={b.key} className="row rule" style={{ gap: 12, padding: "10px 0", alignItems: "flex-start" }}>
            <Icon name={b.icon} size={16} style={{ marginTop: 2, flex: "none" }} />
            <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}><span style={{ fontSize: 14, fontWeight: 600 }}>{b.name}</span><span className="ink2" style={{ fontSize: 12.5 }}>{f.health[b.key] ? b.about : b.setup}</span></span>
            <span className="pill sm" style={{ background: f.health[b.key] ? "var(--mint-soft)" : "var(--red-soft)", color: f.health[b.key] ? "var(--mint-ink)" : "var(--red-ink)" }}>{f.health[b.key] ? "Set up" : "Not set up"}</span>
          </div>
        ))}
      </div>
    </>
  );
}

/** The two keys Claude can run on when both are saved (decided 2026-11-25, to the approved mockup). */
const CLAUDE_VIA_OPTIONS = [
  { id: "gateway", title: "AI Gateway", sub: "Billed by Vercel" },
  { id: "own", title: "My own Claude key", sub: "Billed by Anthropic" },
] as const;

/** How agents think (card 162): the business's own Claude key (docs/tenancy.md, slice 8.1c), or on the cloud edition OPERATOR's hosted Claude on credits; with an AI Gateway key, which of the two keys Claude runs on first. */
async function ClaudeCard({ owner, query }: { owner: boolean; query: Readonly<Record<string, string | undefined>> }) {
  const state = await claudeState();
  const ok = claudeReady(state);
  const using = inUse(state);
  // with a gateway key, the card is about which key Claude runs on; without one, it is the usual choice
  const both = !!state.gateway && state.ownKey && !state.ownKeyPaused;
  const via = both ? state.via ?? "gateway" : "gateway";
  const pill = !ok ? "Not set up" : state.gateway ? (via === "own" ? "Your own key" : "Through the gateway") : using === "hosted" ? "On OPERATOR’s Claude" : "Your own key";
  const forget = { title: "Forget the Claude key?", body: state.gateway ? "The key is forgotten here, and Claude runs on your AI Gateway key alone. Delete it in the Claude Console too if it shouldn’t work anywhere." : state.edition === "cloud" ? "The key is forgotten here, and runs move to OPERATOR’s Claude on your credits. Delete it in the Claude Console too if it shouldn’t work anywhere." : "The key is forgotten here. Delete it in the Claude Console too if it shouldn’t work anywhere.", confirmLabel: "Forget it", kind: "danger" as const };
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
            ? "Claude agents and steps run on your AI Gateway key. Anthropic stopped accepting your saved Claude key: paste a new one to choose between the two."
            : "Claude agents and steps run on your AI Gateway key. Save your own Claude key below to choose between the two.")
            : via === "own" ? "Claude agents and steps run on your own Claude key, billed by Anthropic. If that key can’t answer, the run tries your AI Gateway key once. Pictures and other makers’ models still come through the gateway."
            : "Claude agents and steps run on your AI Gateway key. If the gateway can’t answer, the run tries your own Claude key once. Runs never fall back to credits."}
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
          {ok ? "Every agent thinks with Claude. A key of your own always comes first; without one, runs use OPERATOR’s Claude and are paid from credits."
            : state.edition === "cloud" ? "Agents can’t think yet, so runs stop with a note. Buy credits for OPERATOR’s Claude, or paste your own key." : "Paste a Claude API key from the Claude Console (Settings > API keys). Until then agents can’t think, so runs stop with a note."}
        </span>
        <ClaudeChoice state={state} picked={pickedChoice(state, query.claude)} owner={owner} back="connections" query={query} />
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
async function GatewayCard({ owner }: { owner: boolean }) {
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
          : "One key reaches every model OPERATOR offers through Vercel: Claude, other makers’ text models, and picture models. Vercel bills you at each maker’s own price, with no markup on top. Until a key is saved, gateway models can’t run, and Claude runs on your own key or credits as before."}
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
          <span className="ink2" style={{ fontSize: 12 }}>Each agent run’s cost is on Activity, as before.</span>
          <span className="row" style={{ justifyContent: "space-between", fontSize: 13 }}><span className="ink2">Credits left in Vercel</span><b>{credits ? usd(credits.balance) : "Couldn’t read"}</b></span>
          <span className="ink2" style={{ fontSize: 12 }}>You set the budget on the key in Vercel. When it runs out, steps stop and say so, and your agents’ daily budgets still apply on top.</span>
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
async function ModelKeysCard({ owner }: { owner: boolean }) {
  const list = MODEL_PROVIDERS.filter((p) => !p.ownCard);
  const states = await Promise.all(list.map((p) => mcpStatus(p.vaultId)));
  return (
    <div className="card" id="models" style={{ gap: 10 }}>
      <span className="row" style={{ gap: 8, fontSize: 15, fontWeight: 600 }}><Icon name="cpu" size={15} />Other models</span>
      <span className="ink2" style={{ fontSize: 12.5 }}>Your own key for another AI provider, billed by that provider. With a key saved, its models show under Runs on in an agent’s sheet. Picking another model sends that agent’s job, facts and memory to the provider, and web search stays Claude-only.</span>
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

/** Live events (docs/live-events.md, slice 1): each service's hook address and its signing secret. */
async function LiveEventsCard({ owner }: { owner: boolean }) {
  const [states, org, h] = await Promise.all([hookStates().catch(() => []), orgId(), headers()]);
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const base = env.dashboardUrl ?? (host ? `https://${host}` : "");
  return (
    <div className="card" id="live-events" style={{ gap: 10 }}>
      <span className="row" style={{ gap: 8, fontSize: 15, fontWeight: 600 }}><Icon name="inbox" size={15} />Live events</span>
      <span className="ink2" style={{ fontSize: 12.5 }}>A service tells OPERATOR the moment something happens, so a chain on the Crew canvas can start within seconds instead of at its next scheduled time. OPERATOR checks every event’s signature with the secret you paste here, keeps only its named fields for 30 days, and starts only chains you saved with that event as their start, while the org and the chain are on. A chain starts on events at most 10 times an hour and 50 a day; past that, one catch-up run follows.</span>
      {SOURCES.map((s) => {
        const st = states.find((x) => x.source === s.id), on = !!st?.connected;
        const addr = st?.hook ? `${base}${hookPath(s.id, org, st.hook)}` : null;
        return (
          <div key={s.id} style={{ display: "flex", flexDirection: "column", gap: 6, paddingTop: 8, borderTop: "1px solid var(--bd)" }}>
            <span className="row" style={{ gap: 8, justifyContent: "space-between" }}>
              <span className="row" style={{ gap: 10, fontSize: 14, fontWeight: 600 }}>{markOfServer(s.id) && <Mark m={markOfServer(s.id)!} size="m" />}{s.name}</span>
              <span className="pill sm" style={{ background: on ? "var(--mint-soft)" : "var(--soft)", color: on ? "var(--mint-ink)" : "var(--ink2)" }}>{on ? "Listening" : "Off"}</span>
            </span>
            {addr && <span style={{ fontSize: 12.5 }}>Hook address: <code style={{ wordBreak: "break-all" }}>{addr}</code></span>}
            {owner
              ? <>
                  {!on && <span className="ink2" style={{ fontSize: 12.5 }}>Paste the signing secret first and OPERATOR makes this business’s hook address. Then:</span>}
                  <ol className="ink2" style={{ fontSize: 12.5, margin: 0, paddingLeft: 18 }}>{s.steps.map((t) => <li key={t}>{t}</li>)}</ol>
                  <KeyForm label={`${s.name} signing secret`} save={hookSaveSecret.bind(null, s.id)} placeholder={s.placeholder} replace={on} />
                  {on && <ActionButton className="btn outline sm" action={hookRemove.bind(null, s.id)} confirm={{ title: `Stop ${s.name} live events?`, body: `The signing secret and the hook address are forgotten here, and events sent there are refused. Delete the webhook in ${s.name} too.`, confirmLabel: "Stop", kind: "danger" }}>Stop live events</ActionButton>}
                </>
              : !on && <span className="sub">Ask an owner of this business to set it up.</span>}
          </div>
        );
      })}
    </div>
  );
}
