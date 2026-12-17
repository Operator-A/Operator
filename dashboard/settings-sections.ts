// The sections of Settings (docs/settings.md): one page each under /settings, in menu order. Shared brain
// shows only on a deployment that hosts many businesses (core/admin-org.ts); Businesses only to the admin business's owners. Pure, so check:settings-sections
// can read it.

export interface SectionLink { slug: string; label: string; hint: string }

/** Core sections. "" is /settings itself. Each has its own folder under app/(room)/settings. */
export const CORE_SECTIONS: readonly SectionLink[] = [
  { slug: "", label: "General", hint: "Time zone, theme, you, the org switch" },
  { slug: "business", label: "Business", hint: "What job steps know and where alerts go" },
  { slug: "people", label: "People", hint: "Who signs in, and their role" },
  { slug: "channels", label: "Channels", hint: "Your cards in Telegram" },
  { slug: "apps", label: "Connected apps", hint: "Claude and other apps that read OPERATOR" },
  { slug: "limits", label: "Limits", hint: "Caps and the no-email list" },
  { slug: "system", label: "System", hint: "Database and token vault" },
];

/** Shared brain, with the playbook and sign-up codes: only where an admin business is set (hostsManyBusinesses). */
export const BRAIN_SECTION: SectionLink = { slug: "brain", label: "Shared brain", hint: "What OPERATOR learns" };

/** Businesses: every business on the deployment, only for owners of the admin business (remove a business, decided 2026-12-16). */
export const BUSINESSES_SECTION: SectionLink = { slug: "businesses", label: "Businesses", hint: "Every business on this OPERATOR" };

/** Always last in the menu. */
export const LAST_SECTIONS: readonly SectionLink[] = [{ slug: "audit", label: "Audit log", hint: "Who did what" }];

/** Old anchors on the one long page, and the section each now lives on. */
export const OLD_ANCHORS: Readonly<Record<string, string>> = { brain: "brain", playbook: "brain" };

export const sectionHref = (slug: string) => (slug ? `/settings/${slug}` : "/settings");

/** The whole menu: core, then Shared brain where many businesses are hosted, Businesses for the admin business's owners, then the audit log. */
export function sectionMenu(manyBusinesses: boolean, adminOwner = false): SectionLink[] {
  return [...CORE_SECTIONS, ...(manyBusinesses ? [BRAIN_SECTION] : []), ...(manyBusinesses && adminOwner ? [BUSINESSES_SECTION] : []), ...LAST_SECTIONS];
}
