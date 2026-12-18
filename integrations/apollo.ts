import "server-only";
// Apollo (docs/apollo.md). Calls our own Apollo server through integrations/mcp.ts on the business's key.
import { callLocalTool, callMcpTool } from "./mcp";
import { EMAIL_TOOL, type ContactRow, type Paged, type PersonRow, type Seniority, type WorkEmail } from "@/core/apollo-rules";

export const apolloPeople = async (a: { domains: string[]; titles: string[]; seniorities: Seniority[]; locations: string[]; page: number }) =>
  (await callMcpTool("apollo", "apollo_people", a)) as Paged<PersonRow>;

export const apolloSavedContacts = async (a: { keywords: string; page: number }) =>
  (await callMcpTool("apollo", "apollo_saved_contacts", a)) as Paged<ContactRow>;

/**
 * One person's verified work email, or null when Apollo has none (one credit either way). A report tool: only code
 * calls it, after a run, inside the caps (report_leads in core/tools/catalog.ts); never offered to a model.
 */
export const apolloWorkEmail = async (id: string) => (await callLocalTool("apollo", EMAIL_TOOL, { id })) as WorkEmail | null;
