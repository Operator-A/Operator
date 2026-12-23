import "server-only";
import type { ModelProvider } from "@/core/model-key-rules";
// Every model an agent may use, with its price and what it can do (docs/agent-setup.md, slice 3).
// Prices live here, in code, so cost lands in agent_runs the same way for every provider.
//
// A run reaches its model through one interface (integrations/llm.ts), which picks the client by
// provider: Claude on the business's own key, the others only on the business's own key for
// that provider (docs/agent-setup.md, "Models across providers"). Check a provider's price page on the
// day a model is added (the ones below: 2026-11-23; Claude Fable 5.2, Opus 5.6, Sonnet 5.6, GPT-6.3 Astra and the
// Gemini 4 models: 2026-12-22). Adding a model is a pull request on purpose: the
// Control Room can only pick from this list.

/** What a step can ask of a model. A step's menu names what it needs; only models with all of it are offered. */
export type Cap = "structured-output" | "anthropic-web-search" | "pdf" | "reasoning";

export interface ModelDef {
  id: string;
  label: string;
  /** What it's good for, in a few plain words, from its maker's own model page (read 2026-12-23). The thinking
   *  switcher shows it under the name, so keep it short enough to sit beside a cost on a phone. */
  good: string;
  /** Who serves it; integrations/llm.ts picks the client by this. */
  provider: "anthropic" | ModelProvider;
  /** $ per token. */
  in: number;
  out: number;
  /** $ per cached input token, for providers that price a cache read on their own (not as a share of `in`)
   *  and charge nothing extra to write one. Claude's cache rates are in integrations/anthropic.ts. */
  cacheIn?: number;
  caps: readonly Cap[];
}

const M = 1e-6;
const LIST: ModelDef[] = [
  { id: "claude-fable-5-2", label: "Claude Fable 5.2", good: "Deepest thinker, for the hardest work", provider: "anthropic", in: 8 * M, out: 40 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  { id: "claude-opus-5-6", label: "Claude Opus 5.6", good: "Smart all-rounder for most work", provider: "anthropic", in: 4 * M, out: 20 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", good: "Fast and smart for everyday work", provider: "anthropic", in: 2 * M, out: 10 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  // kept so saved steps and settings that name them still run
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", good: "Older Opus; Opus 5.6 replaces it", provider: "anthropic", in: 4 * M, out: 20 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", good: "Older Sonnet; Sonnet 5.6 replaces it", provider: "anthropic", in: 2 * M, out: 10 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  // prompts up to 100K tokens; every agent's prompt is a few thousand
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", good: "Fastest, for quick simple answers", provider: "anthropic", in: 0.1 * M, out: 0.5 * M, caps: ["structured-output", "anthropic-web-search", "pdf", "reasoning"] },
  // Other providers: no Claude web search (server tools run on Claude's side). A job's model step sends PDFs and
  // pictures only to the models in FILE_READERS (core/job-desk-rules.ts, picture references slice 3)
  // cache writes bill at $10 / MTok (30 minutes); the Responses API doesn't report them apart, so they count as plain input
  { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", good: "Top model, for the hardest work", provider: "openai", in: 8 * M, cacheIn: 0.4 * M, out: 40 * M, caps: ["structured-output", "reasoning"] },
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", good: "Everyday model for most work", provider: "openai", in: 2 * M, cacheIn: 0.1 * M, out: 10 * M, caps: ["structured-output", "reasoning"] },
  { id: "grok-4.7", label: "Grok 4.7", good: "Top model for most work", provider: "xai", in: 2 * M, cacheIn: 0.5 * M, out: 6 * M, caps: ["structured-output", "reasoning"] },
  { id: "grok-4.3", label: "Grok 4.3", good: "Fast, follows steps closely", provider: "xai", in: 1.25 * M, cacheIn: 0.2 * M, out: 2.5 * M, caps: ["structured-output", "reasoning"] },
  // no prompt-size tiers on the Gemini 4 models; from 2027-01-12 Google bills cache writes at 1.25x input (check then)
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon", good: "Top model, for the hardest work", provider: "google", in: 4 * M, cacheIn: 0.2 * M, out: 20 * M, caps: ["structured-output", "reasoning"] },
  { id: "gemini-4-neon", label: "Gemini 4 Neon", good: "Deep analysis, quicker than Carbon", provider: "google", in: 3 * M, cacheIn: 0.15 * M, out: 15 * M, caps: ["structured-output", "reasoning"] },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", good: "Fast, for everyday work", provider: "google", in: 1.5 * M, cacheIn: 0.075 * M, out: 7.5 * M, caps: ["structured-output", "reasoning"] },
  { id: "gemini-helium", label: "Gemini Helium", good: "Better than Hydrogen, same price", provider: "google", in: 1.5 * M, cacheIn: 0.075 * M, out: 7.5 * M, caps: ["structured-output", "reasoning"] },
  // prompts up to 200K tokens; preview models can be withdrawn by Google
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (preview)", good: "Older Pro; Google may withdraw it", provider: "google", in: 2 * M, cacheIn: 0.2 * M, out: 12 * M, caps: ["structured-output", "reasoning"] },
  // Google shuts it down 2027-05-07 (its deprecations page)
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", good: "Cheapest; Google ends it May 2027", provider: "google", in: 0.25 * M, cacheIn: 0.025 * M, out: 1.5 * M, caps: ["structured-output", "reasoning"] },
  // Through the AI Gateway (conductor ticket 1b), on the business's gateway key, billed by Vercel at each maker's own
  // price: prices from the gateway's model list on 2026-11-25, at the tier for prompts under 272K tokens (every agent's
  // prompt is a few thousand). Models whose price varies by the provider serving them aren't listed.
  { id: "openai/gpt-6.2-sol", label: "GPT-6.2 Sol", good: "Everyday model for most work", provider: "gateway", in: 2 * M, cacheIn: 0.1 * M, out: 10 * M, caps: ["structured-output", "reasoning"] },
  { id: "openai/gpt-6.2-astra", label: "GPT-6.2 Astra", good: "Top model, for the hardest work", provider: "gateway", in: 8 * M, cacheIn: 0.4 * M, out: 40 * M, caps: ["structured-output", "reasoning"] },
  { id: "google/gemini-4-neon", label: "Gemini 4 Neon", good: "Deep analysis, quicker than Carbon", provider: "gateway", in: 3 * M, cacheIn: 0.15 * M, out: 15 * M, caps: ["structured-output", "reasoning"] },
  { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen", good: "Fast, for everyday work", provider: "gateway", in: 1.5 * M, cacheIn: 0.075 * M, out: 7.5 * M, caps: ["structured-output", "reasoning"] },
];

export const MODEL_LIST: readonly ModelDef[] = LIST;
export const MODEL_BY_ID: Readonly<Record<string, ModelDef>> = Object.fromEntries(LIST.map((m) => [m.id, m]));
export const modelDef = (id: string): ModelDef | null => MODEL_BY_ID[id] ?? null;

/** Model ids that can do everything a step needs, in list order. */
export const modelsFor = (needs: readonly Cap[]): string[] => LIST.filter((m) => needs.every((c) => m.caps.includes(c))).map((m) => m.id);
