// The sections of Settings (docs/settings.md): one page each under /settings, in menu order. Shared brain
// shows only on a deployment that hosts many businesses (core/admin-org.ts). Pure, so check:settings-sections
// can read it.

export interface SectionLink { slug: string; label: string; hint: string }

/** Core sections. "" is /settings itself. Each has its own folder under app/(room)/settings. */
export const CORE_SECTIONS: readonly SectionLink[] = [
  { slug: "", label: "General", hint: "Time zone, theme, you" },
  { slug: "business", label: "Business", hint: "What agents know and where things go" },
  { slug: "schedule", label: "Schedule", hint: "Org switch, your org’s day, chains" },
  { slug: "people", label: "People", hint: "Who signs in, and their role" },
  { slug: "channels", label: "Channels", hint: "Your cards in Telegram" },
  { slug: "apps", label: "Connected apps", hint: "Claude and other apps that read OPERATOR" },
  { slug: "limits", label: "Limits", hint: "Caps, vendors, no-email list" },
  { slug: "system", label: "System", hint: "Database and token vault" },
];

/** Shared brain, with the playbook and sign-up codes: only where an admin business is set (hostsManyBusinesses). */
export const BRAIN_SECTION: SectionLink = { slug: "brain", label: "Shared brain", hint: "What OPERATOR learns" };

/** Always last in the menu. */
export const LAST_SECTIONS: readonly SectionLink[] = [{ slug: "audit", label: "Audit log", hint: "Who did what" }];

/** Old anchors on the one long page, and the section each now lives on. */
export const OLD_ANCHORS: Readonly<Record<string, string>> = { brain: "brain", playbook: "brain" };

export const sectionHref = (slug: string) => (slug ? `/settings/${slug}` : "/settings");

/** The whole menu: core, then Shared brain where many businesses are hosted, then the audit log. */
export function sectionMenu(manyBusinesses: boolean): SectionLink[] {
  return [...CORE_SECTIONS, ...(manyBusinesses ? [BRAIN_SECTION] : []), ...LAST_SECTIONS];
}
