import "server-only";
// Apollo, reads (docs/apollo.md). Calls our own Apollo server through integrations/mcp.ts on the business's key.
import { callMcpTool } from "./mcp";
import type { ContactRow, Paged, PersonRow, Seniority } from "@/core/apollo-rules";

export const apolloPeople = async (a: { domains: string[]; titles: string[]; seniorities: Seniority[]; locations: string[]; page: number }) =>
  (await callMcpTool("apollo", "apollo_people", a)) as Paged<PersonRow>;

export const apolloSavedContacts = async (a: { keywords: string; page: number }) =>
  (await callMcpTool("apollo", "apollo_saved_contacts", a)) as Paged<ContactRow>;
