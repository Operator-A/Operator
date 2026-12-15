// The admin business (card 135): the one business whose owners make sign-up codes and write OPERATOR's
// playbook. Which business it is, is one setting in the deployment, OPERATOR_ADMIN_ORG_ID (an org id, not a
// secret). Unset or not an id: nobody makes codes and sign-up is closed. No business is the admin by being first.
// Since ee/ was folded into the open-source app (decided 2026-12-15) this setting is also the one switch for a
// deployment that hosts many businesses: sign-up, the shared brain and the playbook are on only with it.
// No secret here, so it has no server-only guard (core/controls.ts, which scripts read, imports it).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The admin business's id, or null when sign-up is closed on this deployment. */
export function adminOrgId(): string | null {
  const v = process.env.OPERATOR_ADMIN_ORG_ID?.trim().toLowerCase() ?? "";
  return UUID.test(v) ? v : null;
}

/**
 * A deployment that hosts many businesses (an admin business is set): /signup, sign-up from a Shopify install,
 * Settings > Shared brain, the daily shared-brain snapshot and agents' "what has worked" are on. A self-hosted
 * install for one business leaves OPERATOR_ADMIN_ORG_ID unset and has none of them.
 */
export const hostsManyBusinesses = () => adminOrgId() !== null;

export const SIGNUP_CLOSED = "Sign-up is closed on this deployment for now.";
