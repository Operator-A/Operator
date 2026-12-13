// Department colours (decided 2026-12-13: departments are only labels now, with no pages). Pure: no database,
// no network.

/** Each department's colour, by its place in the list. */
export const DEPT_HUES = ["#AEB8FF", "#FFC9B8", "#BFEFDD", "#F5D98A", "#F6B8C9"] as const;
export const deptHue = (index: number) => DEPT_HUES[((index % DEPT_HUES.length) + DEPT_HUES.length) % DEPT_HUES.length];
