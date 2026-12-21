// Who is opening a saved key right now (docs/tenancy.md, "Key use", vault hardening slice 2, decided 2026-12-21): a run, an
// approved card, a live event, the scheduler, or (when nothing says) a Control Room page. Set around the work by withRun,
// the gateway's write call, a hook's signature check and the scheduler; read when integrations/mcp.ts opens a key. Words
// only: it never decides what may be opened.
import { AsyncLocalStorage } from "node:async_hooks";
import type { UseBy } from "@/core/vault-use-rules";

const store = new AsyncLocalStorage<UseBy>();

/** Runs `fn` as work of `by`: every saved key it opens is counted as used by it. */
export const withUseBy = <T>(by: UseBy, fn: () => T): T => store.run(by, fn);

/** Who the current work is: the one set by withUseBy, else a Control Room page. */
export const openerNow = (): UseBy => store.getStore() ?? { kind: "page" };
