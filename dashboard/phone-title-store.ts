// The phone header's title pill, named by the page itself (decided 2026-12-14): a saved job's chat puts the job's name and
// how many changes aren't saved there, and takes it away when it closes. Every other page leaves it to the address.
import { useSyncExternalStore } from "react";

export interface PhoneTitleNow { title: string; sub: string }
let now: PhoneTitleNow | null = null;
const subs = new Set<() => void>();

export function setPhoneTitle(v: PhoneTitleNow | null): void {
  if (now?.title === v?.title && now?.sub === v?.sub) return;
  now = v;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const usePhoneTitleNow = (): PhoneTitleNow | null => useSyncExternalStore(subscribe, () => now, () => null);
