import "server-only";
// Verified Apollo work emails onto new leads (docs/apollo.md, Apollo slice 2, decided 2026-12-17). Code only: after a
// run that finished, for each new lead a model handed in with a person picked from an Apollo people search and no email
// from the lead's own pages, code looks up that person's work email (one Apollo credit) inside the caps, and keeps it
// only when Apollo marks it verified and it is at the lead's own website. The address is saved on the lead with
// email_source 'apollo'; a model never types it. A first email to it is still an approval card through the gateway,
// which reads the recipient from the lead row.
import { db } from "@/core/db";
import { apolloLookupsToday, loadCaps } from "@/core/gateway";
import { emailFitsLead, lookupsLeft } from "@/core/apollo-rules";
import { localReady } from "@/integrations/mcp";
import { apolloWorkEmail } from "@/integrations/apollo";

export interface ApolloAsk { leadId: string; domain: string; personId: string; contactName: string | null }
export interface ApolloAdded { email: string; contactName: string | null }
export interface ApolloOutcome { added: Map<string, ApolloAdded>; looked: number; none: number; offsite: number; capped: number; note: string | null }

const missingColumn = (m: string) => /apollo_checked_at|email_source/.test(m) && /column|schema cache/i.test(m);

export async function addApolloEmails(asks: ApolloAsk[], now = new Date()): Promise<ApolloOutcome> {
  const out: ApolloOutcome = { added: new Map(), looked: 0, none: 0, offsite: 0, capped: 0, note: null };
  if (!asks.length) return out;
  if (!(await localReady("apollo"))) return { ...out, capped: asks.length, note: "Apollo isn't connected, so no work emails were looked up" };
  let today: number;
  const caps = await loadCaps();
  try { today = await apolloLookupsToday(now); } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return { ...out, capped: asks.length, note: missingColumn(m) ? "Apollo lookups wait for the leads table update (20270316090000_lead_email_source.sql)" : `Apollo lookups skipped: ${m.slice(0, 160)}` };
  }
  const perRun = caps.max_apollo_emails_per_run.value, perDay = caps.max_apollo_emails_per_day.value;
  for (const [i, a] of asks.entries()) {
    if (lookupsLeft({ perRun, perDay, usedToday: today, usedThisRun: out.looked }) <= 0) { out.capped++; continue; }
    let got;
    try { got = await apolloWorkEmail(a.personId); } catch (e) {
      // the lookup didn't answer (not connected, paused, a key without the endpoint): stop, count no credit
      out.capped += asks.length - i;
      out.note = (e instanceof Error ? e.message : String(e)).slice(0, 200);
      break;
    }
    out.looked++;
    // the credit is counted on the lead it was spent for, whatever Apollo answered
    const spent = await db().from("wholesale_leads").update({ apollo_checked_at: now.toISOString() }).eq("id", a.leadId);
    if (spent.error) out.note = `Could not count an Apollo lookup: ${spent.error.message.slice(0, 160)}`;
    if (!got) { out.none++; continue; }
    if (!emailFitsLead(got.email, a.domain)) { out.offsite++; continue; }
    const contactName = a.contactName || got.name || null;
    // only a lead that still has no email takes the address (another run may have added one meanwhile)
    const { data, error } = await db().from("wholesale_leads").update({ email: got.email, email_source: "apollo", contact_name: contactName }).eq("id", a.leadId).is("email", null).select("id");
    if (error) out.note = `Could not save an Apollo email: ${error.message.slice(0, 160)}`;
    else if (data?.length) out.added.set(a.leadId, { email: got.email, contactName });
  }
  return out;
}

/** One line for the run's note. */
export const apolloLine = (o: ApolloOutcome) =>
  !o.looked && !o.capped && !o.note ? "" :
  `; Apollo: ${o.added.size} verified work email${o.added.size === 1 ? "" : "s"} added from ${o.looked} lookup${o.looked === 1 ? "" : "s"} (${o.looked} credit${o.looked === 1 ? "" : "s"})${o.none ? `, ${o.none} with none verified` : ""}${o.offsite ? `, ${o.offsite} not at the lead's own website` : ""}${o.capped ? `, ${o.capped} not looked up (cap or not connected)` : ""}${o.note ? `. ${o.note}` : ""}`;
