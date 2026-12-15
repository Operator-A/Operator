// How people can support OPERATOR, which is free and charges nobody (decided 2026-12-15): a GitHub star and
// a tip page. These two links are the only place they live; the sidebar (under Settings), Settings > General
// and the README show them.
// Plain links out: nothing is paid, kept or tracked inside OPERATOR. This is the one file allowed to say
// "coffee" in core (check:business), since it's the tip site's own name.

export type SupportLink = { key: "star" | "tip"; label: string; href: string; icon: string };

export const SUPPORT_LINKS: readonly SupportLink[] = [
  { key: "star", label: "Star on GitHub", href: "https://github.com/Operator-A/Operator", icon: "star" },
  { key: "tip", label: "Buy me a coffee", href: "https://buymeacoffee.com/operatorintelligence", icon: "coffee" },
] as const;

export const SUPPORT_LINE = "OPERATOR is free and open source. If it helps, a star or a coffee keeps it going.";
