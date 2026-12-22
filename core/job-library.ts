// The job library (docs/job-maps.md, jobs slice 4a, decided 2026-12-13): ready-made jobs built into OPERATOR. Each is
// words only: a map the owner opens in the editor as a new job, changes as they like and saves. Using one grants nothing:
// as with any job, only the owner's Save map gives a step its doer, its read tools and its one action, which starts at Ask
// me. Every map here is read through readMap like the editor's (check:job-library), names only tools in the catalog, and
// is written for any shop: no business names, no addresses, no links. Numbers come from tools worked out in code
// (calc_days_of_stock, weekly_numbers), never from a model. A changed job gets a new version.
import { BY_HAND } from "@/core/jobmap-rules";

export interface LibraryJob {
  id: string;
  version: number;
  department: string;
  title: string;
  /** One line for the library's card. */
  blurb: string;
  /** The job's why, as it lands in the editor. */
  why: string;
  budgetUsd: number;
  /** Raw steps in the editor's shape; read through readMap before anything shows or saves them. */
  steps: readonly Record<string, unknown>[];
}

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-6";
const VOICE = "First read the Handbook's voice sections (how the business sounds, who it serves) and write in that voice. If none is kept yet, write plainly and warmly.";

export const LIBRARY: readonly LibraryJob[] = [
  {
    id: "product_pages", version: 1, department: "Store", title: "Write product pages",
    blurb: "Finds thin product pages, writes new copy from your product facts, and proposes it in your store.",
    why: "Every product page needs a real description and search text. This finds the thin ones, writes new copy in your voice from the store's own facts, checks it, and proposes it as approval cards.",
    budgetUsd: 3,
    steps: [
      { key: "find_pages", kind: "model", model: HAIKU, shape: "list", title: "Find pages that need work", tools: ["shopify_product_copy"], waitsOn: [],
        doneWhen: "There is a list of at most 3 products, each with what is missing",
        instructions: "Read Product copy. Pick the active products whose description is only a sentence or two, or whose SEO title or SEO description is empty. List at most 3, the ones a customer is most likely to land on first. For each, one line: the product's exact title as the store shows it, a colon, then what is missing (short description, no SEO title, no SEO description). If none needs work, say NOT DONE: every product page already has full copy." },
      { key: "pick_how_many", kind: "you", ask: "pick", title: "Pick how many to write", options: ["Write all of them", "Only the first one"], waitsOn: ["find_pages"], doneWhen: "You picked" },
      { key: "write_copy", kind: "model", model: SONNET, shape: "text", title: "Write the new copy", tools: ["shopify_product_copy", "product_facts", "handbook"], waitsOn: ["find_pages", "pick_how_many"],
        doneWhen: "Every product picked has a new description, SEO title and SEO description",
        instructions: `Write new copy for the products in the list from step 1. If the owner picked Only the first one, write only the first product.\n\n${VOICE}\n\nFor each product write:\n- Description: two short paragraphs (what it is and why someone would want it, then how to use or enjoy it), then a short bullet list of key details. Plain text, no HTML, no links, no prices.\n- SEO title: at most 60 characters.\n- SEO description: at most 155 characters.\n\nFacts come only from that product's own Product copy row and Product facts, exactly as they appear there. Never add a number, origin, material, certification or award that isn't already in that product's data; the store refuses the card if you do.\n\nHand on, for each product: its exact title, then Description:, SEO title: and SEO description: with the text.` },
      { key: "check_copy", kind: "model", model: HAIKU, shape: "text", title: "Check the copy against the facts", tools: ["shopify_product_copy", "product_facts"], waitsOn: ["write_copy"],
        doneWhen: "Every draft is checked and anything not in the product's data is taken out",
        instructions: "Check each draft from step 3 against that product's own row in Product copy and Product facts. Take out any number, origin, material, certification word or claim that isn't in that product's data, and any link or price. Check the SEO title is at most 60 characters and the SEO description at most 155 (shorten if not). Keep the voice. Hand on the corrected drafts in the same shape (exact title, Description:, SEO title:, SEO description:), then one line per product saying what you changed, or Nothing changed." },
      { key: "propose_copy", kind: "action", model: SONNET, title: "Propose the new copy", tools: ["shopify_product_copy"], action: "shopify_copy", waitsOn: ["check_copy"],
        instructions: "Read Product copy, find each product from step 4 by its exact title, and stage Rewrite product copy once per product with its pick code, the checked description, SEO title and SEO description exactly as step 4 handed them on, and a one-line why for the owner. Stage nothing for a product you can't find; say which in your result." },
      { key: "read_copy", kind: "you", ask: "pick", title: "Read the new copy", options: ["Good enough to keep running", "Needs work"], waitsOn: ["propose_copy"], doneWhen: "You picked" },
    ],
  },
  {
    id: "restock_list", version: 1, department: "Store", title: "Weekly restock list",
    blurb: "Finds what runs out soon at the rate it sells, and writes the list for you to order from.",
    why: "Running out of a good seller costs sales. This finds the items that run out soonest, worked out in code from the last 30 days of orders, and writes a short list for you to order from. Nothing is bought: the list is for you.",
    budgetUsd: 1,
    steps: [
      { key: "find_low", kind: "model", model: HAIKU, shape: "list", title: "Find what runs out soon", tools: ["calc_days_of_stock", "shopify_stock_levels"], waitsOn: [],
        doneWhen: "There is a list of the items that run out within 30 days, or a line saying none do",
        instructions: "Use Days of stock left. List the items that run out within 30 days, soonest first, at most 15. For each, one line: the item's exact name, its stock now and its days left, copied exactly as the tool gives them. Never work a number out yourself. If nothing runs out within 30 days, say so in one line." },
      { key: "write_list", kind: "model", model: SONNET, shape: "text", title: "Write the restock list", tools: [], waitsOn: ["find_low"],
        doneWhen: "There is a short restock list in order of urgency",
        instructions: "Turn step 1's list into a short restock list for the owner: Order this week (runs out within 14 days) and Keep an eye on (15 to 30 days). One line per item with its name and days left as step 1 gave them. Don't suggest how many to order and don't add any number that isn't in step 1." },
      { key: "order", kind: "you", ask: "done", title: "Order what you need", waitsOn: ["write_list"], doneWhen: "You ticked done" },
    ],
  },
  {
    id: "weekly_numbers", version: 1, department: "Money", title: "Weekly numbers note",
    blurb: "Last week against the week before, worked out in code, in a five-line note.",
    why: "A quick look at how the week went without opening five tools. The numbers are worked out in code; the model only puts them in words.",
    budgetUsd: 1,
    steps: [
      { key: "write_note", kind: "model", model: HAIKU, shape: "text", title: "Write the week's note", tools: ["weekly_numbers"], waitsOn: [],
        doneWhen: "There is a note of at most five lines",
        instructions: "Read Week over week. Write at most five short lines: revenue, orders and average order against the week before, then the one change that stands out most. Copy every number exactly as the tool gives it; never work one out yourself. If there are no saved numbers yet, say NOT DONE: no saved numbers yet." },
      { key: "read_note", kind: "you", ask: "done", title: "Read it", waitsOn: ["write_note"], doneWhen: "You ticked done" },
    ],
  },
  {
    id: "weekly_email", version: 2, department: "Marketing", title: "Weekly email draft",
    blurb: "Suggests what to feature, writes the email in your voice, and drafts it in Klaviyo for you to send.",
    why: "A weekly email keeps people coming back. This suggests three things to feature from your store, you pick one, it writes the email in your voice, and drafts it in Klaviyo. You send it from Klaviyo yourself.",
    budgetUsd: 2,
    steps: [
      { key: "ideas", kind: "model", model: HAIKU, shape: "list", title: "Suggest what to feature", tools: ["shopify_product_copy", "weekly_numbers"], waitsOn: [],
        doneWhen: "There are three ideas, one line each",
        instructions: "Read Product copy and Week over week. Suggest three things to feature in this week's email, one a line starting with \"- \": the product's exact title and why it fits this week, in a few words. The owner picks one of these lines." },
      { key: "pick_idea", kind: "you", ask: "pick", title: "Pick one", options: [], from: "ideas", waitsOn: ["ideas"], doneWhen: "You picked" },
      { key: "write_email", kind: "model", model: SONNET, shape: "text", title: "Write the email", tools: ["shopify_product_copy", "product_facts", "handbook"], waitsOn: ["ideas", "pick_idea"],
        doneWhen: "There is a subject line, a preview line and a body of at most 150 words",
        instructions: `Write this week's email about the idea the owner picked in step 2.\n\n${VOICE}\n\nHand on: Subject: (at most 50 characters), Preview: (at most 90 characters), then the body, at most 150 words, plain text. Facts about the product come only from its Product copy row and Product facts; no prices, no discounts, no links.` },
      { key: "draft_in_klaviyo", kind: "action", model: SONNET, title: "Draft it in Klaviyo", tools: ["klaviyo_lists"], action: "klaviyo_campaign_draft", waitsOn: ["write_email"],
        instructions: "Read Email lists and stage Draft a Klaviyo campaign once, to the business's main list (the largest one), with the subject, preview and body exactly as step 3 handed them on, and a one-line why for the owner. If there is no list, stage nothing and say so." },
    ],
  },
  {
    id: "sort_expenses", version: 1, department: "Money", title: "Sort uncategorized expenses",
    blurb: "Suggests an account for each expense still in Uncategorized, as cards for you to OK in QuickBooks.",
    why: "Uncategorized expenses make the books wrong. This suggests one of your own expense accounts for each line still in Uncategorized Expense and proposes the move as cards. No amount is ever changed.",
    budgetUsd: 2,
    steps: [
      { key: "suggest", kind: "model", model: SONNET, shape: "list", title: "Suggest an account for each", tools: ["quickbooks_uncategorized", "quickbooks_expense_accounts"], waitsOn: [],
        doneWhen: "Each uncategorized line, at most 10, has a suggested account or Not sure",
        instructions: "Read Uncategorized expenses and QuickBooks expense accounts. For at most 10 lines, newest first, one line each: the line's pick code, payee and amount as the tool gives them, then the one expense account it most likely belongs to, by its exact name, or Not sure. Never invent an account." },
      { key: "propose_moves", kind: "action", model: SONNET, title: "Propose the moves", tools: ["quickbooks_uncategorized", "quickbooks_expense_accounts"], action: "quickbooks_categorize_expense", waitsOn: ["suggest"],
        instructions: "For each line in step 1 that has an account (skip Not sure), stage Categorize a QuickBooks expense once with that line's pick code and the account's pick code, and a one-line why for the owner." },
      { key: "check_books", kind: "you", ask: "done", title: "Look over the rest", waitsOn: ["propose_moves"], doneWhen: "You ticked done" },
    ],
  },
  {
    id: "unpaid_invoices", version: 1, department: "Money", title: "Unpaid invoices list",
    blurb: "Lists who owes you on Stripe, most overdue first, with a short note on each for your follow-up.",
    why: "Money owed is easy to lose track of. This lists open Stripe invoices, most overdue first, so you know who to chase. It sends nothing.",
    budgetUsd: 1,
    steps: [
      { key: "list_owed", kind: "model", model: HAIKU, shape: "text", title: "List who owes you", tools: ["stripe_open_invoices"], waitsOn: [],
        doneWhen: "There is a list of open invoices, most overdue first, or a line saying none are open",
        instructions: "Read Unpaid Stripe invoices. List them most overdue first, at most 15, one line each: customer, invoice number, amount still owed and days overdue, copied exactly as the tool gives them. Never work a number out yourself. If none are open, say so in one line." },
      { key: "follow_up", kind: "you", ask: "done", title: "Follow up", waitsOn: ["list_owed"], doneWhen: "You ticked done" },
    ],
  },
  {
    id: "ad_check", version: 1, department: "Marketing", title: "Weekly ad check",
    blurb: "Last week's Meta ads: spend and cost per result for each, with the ones that stand out.",
    why: "Ads that stop working keep spending. This reads last week's results for each ad and points out the ones that stand out, so you decide what to change. It changes nothing.",
    budgetUsd: 1,
    steps: [
      { key: "read_ads", kind: "model", model: HAIKU, shape: "text", title: "Read last week's ads", tools: ["meta_ad_accounts", "meta_ad_results"], waitsOn: [],
        doneWhen: "There is one line per ad and at most three that stand out",
        instructions: "Read Meta ad accounts, then Meta Ads results for each over the last 7 days. One line per ad: its name, spend and cost per result, copied exactly as the tool gives them. Then, at most three lines: the ads whose cost per result is much higher or lower than the rest. Never work a number out yourself." },
      { key: "decide", kind: "you", ask: "pick", title: "Decide", options: ["Keep them as they are", "I'll change some"], waitsOn: ["read_ads"], doneWhen: "You picked" },
    ],
  },
  {
    id: "find_contacts", version: 1, department: "Sales", title: "Find contacts at your leads",
    blurb: "Finds the right people to talk to at the businesses on your leads list, with Apollo, for you to look over.",
    why: "A lead with no named person is hard to reach. This looks up who works at each new lead in Apollo, by the titles that buy from you, and lists them for you to check. It sends nothing and spends no Apollo credits.",
    budgetUsd: 1,
    steps: [
      { key: "find_people", kind: "model", model: HAIKU, shape: "list", title: "Find people at new leads", tools: ["leads_list", "apollo_people"], waitsOn: [],
        doneWhen: "Each new lead with a website has a line of people, or a line saying Apollo had nobody",
        instructions: "Read the Leads list. For at most 10 new leads with a website, search Apollo people with the lead's website and the titles who would buy from the business (an owner, a manager or a buyer, as the Handbook describes its customers). One line per lead: the business, then up to three people with their pick code, name and title as Apollo gives them, and whether Apollo holds an email. If Apollo had nobody, say so. Never invent a person." },
      { key: "look_over", kind: "you", ask: "done", title: "Look over the people", waitsOn: ["find_people"], doneWhen: "You ticked done" },
    ],
  },
];

export const libraryJob = (id: string): LibraryJob | undefined => LIBRARY.find((j) => j.id === id);

/** A library job as the editor's raw map: a new job, by hand, nothing granted until the owner's Save map. */
export function libraryMap(j: LibraryJob) {
  return { title: j.title, why: j.why, department: j.department, budgetUsd: j.budgetUsd, start: BY_HAND, steps: j.steps.map((s) => ({ goesIn: "", comesOut: "", doneWhen: "", ...s })) };
}

/** Every tool a library job's steps name: reads and the actions they propose. */
export function libraryTools(j: LibraryJob): string[] {
  const out = new Set<string>();
  for (const s of j.steps) {
    for (const t of Array.isArray(s.tools) ? s.tools : []) if (typeof t === "string") out.add(t);
    if (typeof s.action === "string") out.add(s.action);
  }
  return [...out];
}
