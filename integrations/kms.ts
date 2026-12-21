import "server-only";
// The key service (docs/tenancy.md, "The key service", decided 2026-12-21): the only file that calls AWS KMS, and
// only integrations/mcp.ts reaches it (lint). It wraps and unwraps each org's data key, never a sign-in itself.
// No AWS secret is kept anywhere: the function's own short-lived Vercel OIDC token is traded for one-hour AWS
// credentials for AWS_ROLE_ARN, whose trust rule lets only this project's production in. Every call names the org
// as encryption context, so AWS refuses a data key under any other org and logs which org each unlock was for.
import { DecryptCommand, EncryptCommand, KMSClient } from "@aws-sdk/client-kms";
import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider";
import { env } from "@/core/env";
import { KMS_NOT_OURS, kmsContext, kmsDownText, kmsKeyTag, readKmsSetup, type KmsSetup } from "@/core/kms-rules";

/** The key service's settings, or why it is off. Read on every call: settings change only on a redeploy. */
export const kmsSetup = (): { setup: KmsSetup | null; problem: string | null } => readKmsSetup(env.kmsKeyArn, env.awsRoleArn);

/** What core/vault.ts's kmsWrapper takes (its KeyService). Spelled here: only integrations/mcp.ts imports the vault. */
export interface KmsKeyService { id: string; encrypt(plain: Buffer, orgId: string): Promise<Buffer>; decrypt(blob: Buffer, orgId: string): Promise<Buffer | null> }

let client: { arn: string; kms: KMSClient } | null = null;
function kmsClient(s: KmsSetup): KMSClient {
  if (client?.arn === s.keyArn) return client.kms;
  const kms = new KMSClient({
    region: s.region,
    maxAttempts: 2,
    credentials: awsCredentialsProvider({ roleArn: s.roleArn, roleSessionName: "operator-vault", clientConfig: { region: s.region } }),
  });
  client = { arn: s.keyArn, kms };
  return kms;
}

const nameOf = (e: unknown) => (e && typeof e === "object" && "name" in e && typeof e.name === "string" ? e.name : "Error");

/** The key service, or null when it isn't set up (then MCP_SECRET_KEY wraps data keys, as before). */
export function keyService(): KmsKeyService | null {
  const { setup } = kmsSetup();
  if (!setup) return null;
  return {
    id: kmsKeyTag(setup.keyArn),
    async encrypt(plain, orgId) {
      try {
        const out = await kmsClient(setup).send(new EncryptCommand({ KeyId: setup.keyArn, Plaintext: plain, EncryptionContext: kmsContext(orgId) }));
        if (!out.CiphertextBlob?.length) throw Object.assign(new Error("empty"), { name: "EmptyCiphertext" });
        return Buffer.from(out.CiphertextBlob);
      } catch (e) {
        console.error("[kms] encrypt", nameOf(e));
        throw new Error(kmsDownText(nameOf(e)));
      }
    },
    async decrypt(blob, orgId) {
      try {
        const out = await kmsClient(setup).send(new DecryptCommand({ KeyId: setup.keyArn, CiphertextBlob: blob, EncryptionContext: kmsContext(orgId) }));
        return out.Plaintext ? Buffer.from(out.Plaintext) : null;
      } catch (e) {
        const name = nameOf(e);
        if (KMS_NOT_OURS.includes(name)) return null;
        console.error("[kms] decrypt", name);
        throw new Error(kmsDownText(name));
      }
    },
  };
}
