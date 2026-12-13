// Hiring in a department's chat (docs/department-pages.md, slice 5): what a hire card shows and which of
// its buttons are live. Pure: no database, no network, so `npm run check:dept` can test it.
//
// A card comes from a hire waiting on the owner (a proposal the head filed) or from an agent seated in the
// department that has never been put on duty (made by a hire, or drafted from Claude through the Operator
// connector). Numbers on it come from code: the runs a month from the schedule, the cost from cost-rules.
import { dayWords, type Days } from "@/core/flow-rules";

/** "Weekdays at 08:00" or "Only when you ask". */
export const hireWhenWords = (days: Days | null | undefined, time: string | null | undefined): string =>
  days && time ? `${dayWords(days).replace(/^on /, "").replace(/^./, (c) => c.toUpperCase())} at ${time}` : "Only when you ask";
