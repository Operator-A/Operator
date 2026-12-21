// The key service's settings, checked in code (docs/tenancy.md, "The key service", decided 2026-12-21). Pure, so
// `npm run check:mcp` tests it. OPERATOR_KMS_KEY_ARN and AWS_ROLE_ARN are ids, not secrets: the app reaches AWS
// with its own short-lived Vercel OIDC token, and AWS lets only the role's trusted environment in.
import { createHash } from "node:crypto";

/** What the two settings say, once both are well formed. */
export interface KmsSetup { keyArn: string; roleArn: string; region: string; account: string; keyId: string }

const KEY_ARN = /^arn:aws(?:-[a-z]+)*:kms:([a-z]{2}(?:-[a-z]+)+-\d):(\d{12}):key\/([0-9a-f-]{36}|mrk-[0-9a-f]{32})$/;
const ROLE_ARN = /^arn:aws(?:-[a-z]+)*:iam::(\d{12}):role\/[\w+=,.@\/-]{1,512}$/;

/**
 * Reads the two settings: null with a problem when either is missing or not well formed. The region comes from the
 * key's own ARN, never AWS_REGION, which Vercel sets to wherever the function happens to run. An alias ARN is refused:
 * an alias can be pointed at another key.
 */
export function readKmsSetup(keyArn: string | undefined, roleArn: string | undefined): { setup: KmsSetup | null; problem: string | null } {
  if (!keyArn && !roleArn) return { setup: null, problem: null };
  if (!keyArn || !roleArn) return { setup: null, problem: `${keyArn ? "AWS_ROLE_ARN" : "OPERATOR_KMS_KEY_ARN"} isn't set, so the key service is off.` };
  const k = KEY_ARN.exec(keyArn);
  if (!k) return { setup: null, problem: "OPERATOR_KMS_KEY_ARN must be a KMS key's ARN (arn:aws:kms:<region>:<account>:key/<id>), not an alias, so the key service is off." };
  const r = ROLE_ARN.exec(roleArn);
  if (!r) return { setup: null, problem: "AWS_ROLE_ARN must be an IAM role's ARN (arn:aws:iam::<account>:role/<name>), so the key service is off." };
  if (r[1] !== k[2]) return { setup: null, problem: "OPERATOR_KMS_KEY_ARN and AWS_ROLE_ARN are in different AWS accounts, so the key service is off." };
  return { setup: { keyArn, roleArn, region: k[1], account: k[2], keyId: k[3] }, problem: null };
}

/** The short id the key service's wrapper carries: made from the key's ARN, saying nothing about it. */
export const kmsKeyTag = (keyArn: string) => createHash("sha256").update(keyArn).digest("base64url").slice(0, 8);

/** The encryption context every data key is wrapped and unwrapped with: AWS refuses to unlock it for any other org, and logs the org. */
export const kmsContext = (orgId: string): Record<string, string> => ({ operator_org: orgId, use: "org-data-key" });

/** AWS errors that mean "not this key or not this org": the value can't be opened, but the service answered. */
export const KMS_NOT_OURS: readonly string[] = ["InvalidCiphertextException", "IncorrectKeyException"];

/** The words shown when the key service didn't answer. Never AWS's own message, which can name the account. */
export function kmsDownText(errorName: string): string {
  const why = errorName === "AccessDeniedException" || /WebIdentity|ExpiredToken|InvalidIdentityToken/.test(errorName) ? "refused this app's sign-in"
    : errorName === "DisabledException" || errorName === "KMSInvalidStateException" ? "says the key is turned off"
    : "didn't answer";
  return `The key service ${why}, so saved keys can't be opened right now. Nothing was sent.`;
}

/** Who wraps an org's data key, from its org_keys.wrap_key_id: shown on Settings › System. */
export function wrappedBy(wrapKeyId: string | null): "kms" | "env" | "none" {
  if (!wrapKeyId) return "none";
  return wrapKeyId.startsWith("kms:") ? "kms" : "env";
}

/** Who locks an org's data key, as Settings › System shows it. Never a key. */
export interface VaultLock {
  by: "kms" | "env" | "none";
  kmsOn: boolean;
  kmsProblem: string | null;
  /** The key service's region, from its key's ARN. */
  region: string | null;
  /** Moved onto the key service, and MCP_SECRET_KEY still has the value that locked it before: give it a new one. */
  oldEnvStillSet: boolean;
  envKeySet: boolean;
}
export type VaultTone = "good" | "warn" | "bad";

/** What the Key vault card says for one lock state: its pill, its line and the words under it. */
export function vaultWords(v: VaultLock, missing: string): { tone: VaultTone; pill: string; title: string; about: string } {
  if (!v.envKeySet && !v.kmsOn) return { tone: "bad", pill: "Not set up", title: "Nothing can be connected yet", about: missing };
  if (v.kmsOn && v.by === "env") return { tone: "warn", pill: "Moving", title: "Moving to AWS key service", about: "This business’s key is still locked by MCP_SECRET_KEY. It moves on the scheduler’s next round, within 15 minutes." };
  if (v.kmsOn) return { tone: "good", pill: "Safe from a settings leak", title: "Locked by AWS key service", about: "This business’s key is unlocked only by the live app, and AWS keeps its own record of each unlock. A copied Vercel setting or database backup opens nothing." };
  return { tone: "warn", pill: "Open to a settings leak", title: "Locked by a Vercel setting", about: `MCP_SECRET_KEY in Vercel unlocks this business’s key, so anyone who can read Vercel’s settings can open every saved key. Set up the key service (docs/tenancy.md, “The key service”) to close this.${v.kmsProblem ? ` ${v.kmsProblem}` : ""}` };
}
