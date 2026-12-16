// The business's own Claude key (card 162): setup's first step (Your AI key), the handbook step while it is missing, and Connections > Claude.
// OPERATOR sells no Claude of its own (decided 2026-12-15), so this is the one way in besides the AI Gateway key.
// Server component; the form saves through claudeSaveKey, owner only.
import type { ClaudeState } from "@/core/claude-key-rules";
import { KeyForm } from "@/dashboard/components/client";
import { claudeSaveKey } from "@/dashboard/connectionActions";

export function ClaudeKey({ state, owner }: { state: ClaudeState; owner: boolean }) {
  return (
    <div className="card stack" style={{ gap: 10, background: "var(--soft)" }}>
      <span style={{ fontSize: 14 }}>
        {state.ownKey
          ? (state.ownKeyPaused ? "Anthropic stopped accepting the saved key. Paste a new one." : "Your own key is saved in the vault. Anthropic bills it directly; spend also shows in the run log.")
          : "Make a key in the Claude Console (Settings, then API keys) and paste it here. It is locked in the vault and never shown again."}
      </span>
      {owner ? <KeyForm label="Claude API key" save={claudeSaveKey} placeholder="sk-ant-…" replace={state.ownKey} /> : <span className="sub">Ask an owner of this business to paste it.</span>}
    </div>
  );
}
