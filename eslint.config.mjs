import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const MERCURY_MSG = "Our receipt-file server is reached only through integrations/mcp.ts (callWriteTool, core/gateway only).";
const MERCURY_PATHS = ["@/integrations/mercury-files-server", "./mercury-files-server", "../integrations/mercury-files-server"].map((name) => ({ name, message: MERCURY_MSG }));
const MERCURY_PATTERN = { group: ["**/mercury-files-server"], message: MERCURY_MSG };
const VAULT_MSG = "Sign-ins are opened only by integrations/mcp.ts (reads) and core/gateway (writes): nothing else imports the token vault.";
const VAULT_PATHS = ["@/core/vault", "../core/vault", "../../core/vault", "./vault", "../vault"].map((name) => ({ name, message: VAULT_MSG }));
const VAULT_PATTERN = { group: ["**/core/vault"], message: VAULT_MSG };
// Our own Notion server (slice 4): only it calls Notion's API, and only the MCP client reaches it.
const NAPI_MSG = "Notion's API is called only by our Notion MCP server (integrations/notion-server.ts). Use integrations/notion.ts.";
const NAPI = { paths: ["@/integrations/notion-api", "./notion-api", "../integrations/notion-api"].map((name) => ({ name, message: NAPI_MSG })), pattern: { group: ["**/notion-api"], message: NAPI_MSG } };
const NSRV_MSG = "Our Notion MCP server is reached only through integrations/mcp.ts (callLocalTool), which opens its key from the vault.";
const NSRV = { paths: ["@/integrations/notion-server", "./notion-server", "../integrations/notion-server"].map((name) => ({ name, message: NSRV_MSG })), pattern: { group: ["**/notion-server"], message: NSRV_MSG } };
// Our own Gmail server (slice 6): only it calls Gmail's API, and only the MCP client reaches it.
const GAPI_MSG = "Gmail's API is called only by our Gmail MCP server (integrations/gmail-server.ts). Use integrations/gmail-read.ts.";
const GAPI = { paths: ["@/integrations/gmail-api", "./gmail-api", "../integrations/gmail-api"].map((name) => ({ name, message: GAPI_MSG })), pattern: { group: ["**/gmail-api"], message: GAPI_MSG } };
const GSRV_MSG = "Our Gmail MCP server is reached only through integrations/mcp.ts, which opens the Google sign-in from the vault.";
const GSRV = { paths: ["@/integrations/gmail-server", "./gmail-server", "../integrations/gmail-server"].map((name) => ({ name, message: GSRV_MSG })), pattern: { group: ["**/gmail-server"], message: GSRV_MSG } };
// Our own Google Analytics server (card 152b): only it calls Analytics' APIs, and only the MCP client reaches it.
const G4API_MSG = "Google Analytics' APIs are called only by our GA4 MCP server (integrations/ga4-server.ts). Use integrations/ga4.ts.";
const G4API = { paths: ["@/integrations/ga4-api", "./ga4-api", "../integrations/ga4-api"].map((name) => ({ name, message: G4API_MSG })), pattern: { group: ["**/ga4-api"], message: G4API_MSG } };
const G4SRV_MSG = "Our GA4 MCP server is reached only through integrations/mcp.ts, which opens the Google sign-in from the vault.";
const G4SRV = { paths: ["@/integrations/ga4-server", "./ga4-server", "../integrations/ga4-server"].map((name) => ({ name, message: G4SRV_MSG })), pattern: { group: ["**/ga4-server"], message: G4SRV_MSG } };
// Our own Google Calendar server (card 251): only it calls Calendar's API, and only the MCP client reaches it.
const CAPI_MSG = "Google Calendar's API is called only by our Calendar MCP server (integrations/calendar-server.ts). Use integrations/calendar.ts.";
const CAPI = { paths: ["@/integrations/calendar-api", "./calendar-api", "../integrations/calendar-api"].map((name) => ({ name, message: CAPI_MSG })), pattern: { group: ["**/calendar-api"], message: CAPI_MSG } };
const CSRV_MSG = "Our Calendar MCP server is reached only through integrations/mcp.ts, which opens the Google sign-in from the vault.";
const CSRV = { paths: ["@/integrations/calendar-server", "./calendar-server", "../integrations/calendar-server"].map((name) => ({ name, message: CSRV_MSG })), pattern: { group: ["**/calendar-server"], message: CSRV_MSG } };
// Our own Mailchimp server (card 252): the only file that calls Mailchimp's API; only the MCP client reaches it.
const MSRV_MSG = "Our Mailchimp MCP server is reached only through integrations/mcp.ts, which opens its key from the vault. Use integrations/mailchimp.ts.";
const MSRV = { paths: ["@/integrations/mailchimp-server", "./mailchimp-server", "../integrations/mailchimp-server"].map((name) => ({ name, message: MSRV_MSG })), pattern: { group: ["**/mailchimp-server"], message: MSRV_MSG } };
// Our own WooCommerce server (card 254): the only file that calls a WooCommerce store; only the MCP client reaches it.
const WSRV_MSG = "Our WooCommerce MCP server is reached only through integrations/mcp.ts, which opens its key from the vault. Use integrations/woo.ts.";
const WSRV = { paths: ["@/integrations/woo-server", "./woo-server", "../integrations/woo-server"].map((name) => ({ name, message: WSRV_MSG })), pattern: { group: ["**/woo-server"], message: WSRV_MSG } };
// Our own HubSpot server (card 253): the only file that calls HubSpot's API; only the MCP client reaches it.
const HSRV_MSG = "Our HubSpot MCP server is reached only through integrations/mcp.ts, which opens its key from the vault. Use integrations/hubspot.ts.";
const HSRV = { paths: ["@/integrations/hubspot-server", "./hubspot-server", "../integrations/hubspot-server"].map((name) => ({ name, message: HSRV_MSG })), pattern: { group: ["**/hubspot-server"], message: HSRV_MSG } };
// Our own Apollo server (decided 2026-12-17): the only file that calls Apollo's API; only the MCP client reaches it.
const APSRV_MSG = "Our Apollo MCP server is reached only through integrations/mcp.ts, which opens its key from the vault. Use integrations/apollo.ts.";
const APSRV = { paths: ["@/integrations/apollo-server", "./apollo-server", "../integrations/apollo-server"].map((name) => ({ name, message: APSRV_MSG })), pattern: { group: ["**/apollo-server"], message: APSRV_MSG } };
// Our own GitHub server (engineering isolation slice 1): the only file that calls GitHub's API; only the MCP client reaches it.
const GHSRV_MSG = "Our GitHub MCP server is reached only through integrations/mcp.ts, which opens the app's installs from the vault. Use integrations/github.ts.";
const GHSRV = { paths: ["@/integrations/github-server", "./github-server", "../integrations/github-server"].map((name) => ({ name, message: GHSRV_MSG })), pattern: { group: ["**/github-server"], message: GHSRV_MSG } };
// Agents that run in Claude (live events slice 2): the only file that fires a Claude routine; only the MCP client reaches it.
const CRSRV_MSG = "The Claude routine fire is reached only through integrations/mcp.ts (fireRoutine), which opens the routine's token from the vault.";
const CRSRV = { paths: ["@/integrations/claude-routine", "./claude-routine", "../integrations/claude-routine"].map((name) => ({ name, message: CRSRV_MSG })), pattern: { group: ["**/claude-routine"], message: CRSRV_MSG } };
const BRSRV_MSG = "Our Browser server (docs/browser.md) is reached only through integrations/mcp.ts, which opens its key from the vault.";
const BRSRV = { paths: ["@/integrations/browser-server", "./browser-server", "../integrations/browser-server"].map((name) => ({ name, message: BRSRV_MSG })), pattern: { group: ["**/browser-server"], message: BRSRV_MSG } };
// Our own Meta Ads server (card 255): the only file that calls Meta's API; only the MCP client reaches it.
const MESRV_MSG = "Our Meta Ads MCP server is reached only through integrations/mcp.ts, which opens its sign-in from the vault. Use integrations/meta.ts.";
const MESRV = { paths: ["@/integrations/meta-server", "./meta-server", "../integrations/meta-server"].map((name) => ({ name, message: MESRV_MSG })), pattern: { group: ["**/meta-server"], message: MESRV_MSG } };
// Our own Shopify server (slice 7): only it calls Shopify's API, and only the MCP client reaches it.
const SAPI_MSG = "Shopify's API is called only by our Shopify MCP server (integrations/shopify-server.ts). Use integrations/shopify/*.";
const SAPI = { paths: ["@/integrations/shopify-api", "./shopify-api", "../integrations/shopify-api"].map((name) => ({ name, message: SAPI_MSG })), pattern: { group: ["**/shopify-api"], message: SAPI_MSG } };
const SSRV_MSG = "Our Shopify MCP server is reached only through integrations/mcp.ts (callLocalTool), which opens its key from the vault.";
const SSRV = { paths: ["@/integrations/shopify-server", "./shopify-server", "../integrations/shopify-server"].map((name) => ({ name, message: SSRV_MSG })), pattern: { group: ["**/shopify-server"], message: SSRV_MSG } };
// Our own Klaviyo campaign drafts server (card 159b): only it calls Klaviyo's REST API, and only the MCP client reaches it.
const KSRV_MSG = "Our Klaviyo campaign drafts server is reached only through integrations/mcp.ts (callWriteTool, from core/gateway), which opens its key from the vault.";
const KSRV = { paths: ["@/integrations/klaviyo-drafts-server", "./klaviyo-drafts-server", "../integrations/klaviyo-drafts-server"].map((name) => ({ name, message: KSRV_MSG })), pattern: { group: ["**/klaviyo-drafts-server"], message: KSRV_MSG } };
const STAPI_MSG = "A business's Stripe is called only by our Stripe MCP server (integrations/stripe-server.ts), reached through integrations/mcp.ts.";
const STAPI = { paths: ["@/integrations/stripe-api", "./stripe-api", "../integrations/stripe-api"].map((name) => ({ name, message: STAPI_MSG })), pattern: { group: ["**/integrations/stripe-api", "./stripe-api"], message: STAPI_MSG } };
const STSRV_MSG = "Our Stripe MCP server is reached only through integrations/mcp.ts, which opens its key from the vault.";
const STSRV = { paths: ["@/integrations/stripe-server", "./stripe-server", "../integrations/stripe-server"].map((name) => ({ name, message: STSRV_MSG })), pattern: { group: ["**/stripe-server"], message: STSRV_MSG } };
const QAPI_MSG = "A business's QuickBooks is called only by our QuickBooks MCP server (integrations/quickbooks-server.ts), reached through integrations/mcp.ts.";
const QAPI = { paths: ["@/integrations/quickbooks-api", "./quickbooks-api", "../integrations/quickbooks-api"].map((name) => ({ name, message: QAPI_MSG })), pattern: { group: ["**/integrations/quickbooks-api", "./quickbooks-api"], message: QAPI_MSG } };
const QSRV_MSG = "Our QuickBooks MCP server is reached only through integrations/mcp.ts, which opens its sign-in from the vault.";
const IGSRV_MSG = "Our Instagram MCP server is reached only through integrations/mcp.ts, which opens its sign-in from the vault. Use integrations/instagram.ts.";
const IGSRV = { paths: ["@/integrations/instagram-server", "./instagram-server", "../integrations/instagram-server"].map((name) => ({ name, message: IGSRV_MSG })), pattern: { group: ["**/instagram-server"], message: IGSRV_MSG } };
const TTSRV_MSG = "Our TikTok MCP server is reached only through integrations/mcp.ts, which opens its sign-in from the vault. Use integrations/tiktok.ts.";
const TTSRV = { paths: ["@/integrations/tiktok-server", "./tiktok-server", "../integrations/tiktok-server"].map((name) => ({ name, message: TTSRV_MSG })), pattern: { group: ["**/tiktok-server"], message: TTSRV_MSG } };
const SQAPI_MSG = "A business's Square is called only by our Square MCP server (integrations/square-server.ts), reached through integrations/mcp.ts.";
const SQAPI = { paths: ["@/integrations/square-api", "./square-api", "../integrations/square-api"].map((name) => ({ name, message: SQAPI_MSG })), pattern: { group: ["**/integrations/square-api", "./square-api"], message: SQAPI_MSG } };
const SQSRV_MSG = "Our Square MCP server is reached only through integrations/mcp.ts, which opens its sign-in from the vault.";
const SQSRV = { paths: ["@/integrations/square-server", "./square-server", "../integrations/square-server"].map((name) => ({ name, message: SQSRV_MSG })), pattern: { group: ["**/square-server"], message: SQSRV_MSG } };
const QSRV = { paths: ["@/integrations/quickbooks-server", "./quickbooks-server", "../integrations/quickbooks-server"].map((name) => ({ name, message: QSRV_MSG })), pattern: { group: ["**/quickbooks-server"], message: QSRV_MSG } };
// MCP write tools (slice 5b): only the gateway calls one, after an approver approves.
const MCPW_MSG = "Only core/gateway calls an MCP write tool, after an approver approves.";
const MCPW = { name: "@/integrations/mcp", importNames: ["callWriteTool"], message: MCPW_MSG };
// Custom-server tools (docs/custom-servers.md, slice 2): only the tool list for a run calls one.
const MCPC_MSG = "Only core/tools/custom.ts calls a custom server's tool: as a read tool granted for a run, or for a goal number.";
const MCPC = { name: "@/integrations/mcp", importNames: ["callCustomTool", "callCustomToolData", "callHostedTool"], message: MCPC_MSG };
const MEMORY_MSG = "Memory, the handbook, the desk, jobs, run recaps, run summaries, learning evidence and saved rules are notes, never authority: the gateway and integrations must not read them.";
const MEMORY_RULE = { name: "@/core/memory", message: MEMORY_MSG };
const MEMORY_PATTERN = { group: ["**/core/memory", "../memory", "./memory", "**/core/handbook", "**/core/handbook-rules", "../handbook", "../handbook-rules", "./handbook", "./handbook-rules", "**/core/desk", "**/core/desk-rules", "../desk", "../desk-rules", "./desk", "./desk-rules", "**/core/jobmaps", "**/core/jobmap-rules", "../jobmaps", "../jobmap-rules", "./jobmaps", "./jobmap-rules", "**/core/job-files", "**/core/job-file-rules", "../job-files", "../job-file-rules", "./job-files", "./job-file-rules", "**/core/job-desk", "**/core/job-desk-rules", "../job-desk", "../job-desk-rules", "./job-desk", "./job-desk-rules", "**/core/compare-rules", "../compare-rules", "./compare-rules", "**/core/video-rules", "../video-rules", "./video-rules", "**/core/job-catalog-rules", "../job-catalog-rules", "./job-catalog-rules", "**/core/jobs-catalog", "../jobs-catalog", "./jobs-catalog", "**/core/learning", "**/core/learning-rules", "../learning", "../learning-rules", "./learning", "./learning-rules", "**/core/lessons", "../lessons", "./lessons", "**/core/learning-effects", "../learning-effects", "./learning-effects", "**/core/recaps", "**/core/recap-rules", "**/core/run-summary", "**/core/run-summary-rules", "../run-summary", "../run-summary-rules", "./run-summary", "./run-summary-rules", "**/core/dept-reports", "**/core/dept-report-rules", "../dept-reports", "../dept-report-rules", "./dept-reports", "./dept-report-rules", "**/core/dept-goals", "**/core/dept-goal-rules", "../dept-goals", "../dept-goal-rules", "./dept-goals", "./dept-goal-rules", "**/core/report-todos", "**/core/report-todo-rules", "../report-todos", "../report-todo-rules", "./report-todos", "./report-todo-rules", "**/core/recap-layout-rules", "../recaps", "../recap-rules", "../recap-layout-rules", "./recaps", "./recap-rules", "./recap-layout-rules", "**/core/rule-pages", "**/core/rule-page-rules", "../rule-pages", "../rule-page-rules", "./rule-pages", "./rule-page-rules"], message: MEMORY_MSG };
const SPEC_MSG = "An agent spec is choices, never authority: the gateway and integrations must not read it.";
const SPEC_RULES = [{ name: "@/core/agent-spec", message: SPEC_MSG }, { name: "@/core/runner", message: SPEC_MSG }, { name: "@/core/playbook", message: SPEC_MSG }, { name: "@/core/built", message: SPEC_MSG }];
const SPEC_PATTERN = { group: ["**/core/agent-spec", "**/core/runner", "**/core/playbook", "**/core/built", "../agent-spec", "../runner", "../playbook", "../built"], message: SPEC_MSG };

// Vault slice 1 (decided 2026-12-21): only integrations/kms.ts calls the key service, and only the MCP client reaches it.
const KMSAPI_MSG = "The key service is called only by integrations/kms.ts, reached only through integrations/mcp.ts.";
const KMSAPI = { paths: ["@aws-sdk/client-kms", "@vercel/oidc-aws-credentials-provider"].map((name) => ({ name, message: KMSAPI_MSG })), pattern: { group: ["@aws-sdk/client-kms", "@vercel/oidc-aws-credentials-provider"], message: KMSAPI_MSG } };
const KMSRV_MSG = "The key service wrapper is reached only through integrations/mcp.ts, which opens business keys.";
const KMSRV = { paths: ["@/integrations/kms", "./kms", "../integrations/kms"].map((name) => ({ name, message: KMSRV_MSG })), pattern: { group: ["**/integrations/kms", "./kms"], message: KMSRV_MSG } };

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Hard rules: writes go through the tool gateway only (callWriteTool); only the MCP client and
  // the gateway open the token vault; each of our own servers is reached only through the MCP client.
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["core/gateway/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [...KMSAPI.paths, ...KMSRV.paths, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW, MCPC], patterns: [KMSAPI.pattern, KMSRV.pattern, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }],
    },
  },
  {
    files: ["core/tools/custom.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [...KMSAPI.paths, ...KMSRV.paths, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [KMSAPI.pattern, KMSRV.pattern, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }],
    },
  },
  // Hard rule: memory is notes, never authority. Nothing that decides access reads it.
  // The same goes for an agent's spec (core/agent-spec.ts and the engine): it picks from code's list and grants nothing.
  // (A later block replaces the rule for these files, so integrations/ repeats the Mercury rule.)
  {
    files: ["core/gateway/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...KMSAPI.paths, ...KMSRV.paths, MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths], patterns: [KMSAPI.pattern, KMSRV.pattern, MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  {
    files: ["integrations/**/*.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...KMSAPI.paths, ...KMSRV.paths, MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW, MCPC], patterns: [KMSAPI.pattern, KMSRV.pattern, MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Notion server is the one file that calls Notion's API.
  {
    files: ["integrations/notion-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Gmail server is the one file that calls Gmail's API.
  {
    files: ["integrations/gmail-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our GA4 server is the one file that calls Google Analytics' APIs.
  {
    files: ["integrations/ga4-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Calendar server is the one file that calls Google Calendar's API.
  {
    files: ["integrations/calendar-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Shopify server is the one file that calls Shopify's API.
  {
    files: ["integrations/shopify-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // integrations/kms.ts is the one file that calls the key service (AWS KMS through Vercel OIDC).
  {
    files: ["integrations/kms.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...VAULT_PATHS, MCPW, MCPC], patterns: [MEMORY_PATTERN, SPEC_PATTERN, VAULT_PATTERN] }] },
  },
  // The MCP client is the one integration that opens the vault; its test reads it too.
  {
    files: ["integrations/mcp.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...KMSAPI.paths, MEMORY_RULE, ...SPEC_RULES, ...NAPI.paths, ...GAPI.paths, ...G4API.paths, ...CAPI.paths, ...SAPI.paths, ...STAPI.paths, ...QAPI.paths, ...SQAPI.paths], patterns: [KMSAPI.pattern, MEMORY_PATTERN, SPEC_PATTERN, NAPI.pattern, GAPI.pattern, G4API.pattern, CAPI.pattern, SAPI.pattern, STAPI.pattern, QAPI.pattern, SQAPI.pattern] }] },
  },
  {
    files: ["scripts/check-mcp.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // check:apollo drives our Apollo server with a fake fetch.
  {
    files: ["scripts/check-apollo.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Stripe server is the one file that calls a business's Stripe.
  {
    files: ["integrations/stripe-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STSRV.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STSRV.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // The Stripe check runs our Stripe server on a fake fetch; it still may not import Stripe's API file.
  {
    files: ["scripts/check-stripe.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...QSRV.paths, ...SQSRV.paths, ...STAPI.paths, ...QAPI.paths, ...SQAPI.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, QSRV.pattern, SQSRV.pattern, STAPI.pattern, QAPI.pattern, SQAPI.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our QuickBooks server is the one file that calls a business's QuickBooks.
  {
    files: ["integrations/quickbooks-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, ...SQAPI.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, SQAPI.pattern] }] },
  },
  // The QuickBooks check runs our QuickBooks server on a fake fetch; it still may not import the QuickBooks API file.
  {
    files: ["scripts/check-quickbooks.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STSRV.paths, ...STAPI.paths, ...QAPI.paths, ...SQAPI.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STSRV.pattern, STAPI.pattern, QAPI.pattern, SQAPI.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Our Square server is the one file that calls a business's Square.
  {
    files: ["integrations/square-server.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [MEMORY_RULE, ...SPEC_RULES, ...MERCURY_PATHS, ...VAULT_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STAPI.paths, ...STSRV.paths, ...QSRV.paths, ...SQSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, ...QAPI.paths, MCPW], patterns: [MEMORY_PATTERN, SPEC_PATTERN, MERCURY_PATTERN, VAULT_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STAPI.pattern, STSRV.pattern, QSRV.pattern, SQSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, QAPI.pattern] }] },
  },
  // The Square check runs our Square server on a fake fetch; it still may not import the Square API file.
  {
    files: ["scripts/check-square.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STSRV.paths, ...STAPI.paths, ...QAPI.paths, ...SQAPI.paths, ...QSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...GHSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STSRV.pattern, STAPI.pattern, QAPI.pattern, SQAPI.pattern, QSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, GHSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // The GitHub check runs our GitHub server on a fake fetch.
  {
    files: ["scripts/check-github.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [...MERCURY_PATHS, ...NAPI.paths, ...NSRV.paths, ...GAPI.paths, ...G4API.paths, ...GSRV.paths, ...G4SRV.paths, ...CAPI.paths, ...CSRV.paths, ...SAPI.paths, ...SSRV.paths, ...KSRV.paths, ...STSRV.paths, ...STAPI.paths, ...QAPI.paths, ...SQAPI.paths, ...SQSRV.paths, ...QSRV.paths, ...MSRV.paths, ...WSRV.paths, ...HSRV.paths, ...APSRV.paths, ...MESRV.paths, ...IGSRV.paths, ...TTSRV.paths, ...CRSRV.paths, ...BRSRV.paths, MCPW], patterns: [MERCURY_PATTERN, NAPI.pattern, NSRV.pattern, GAPI.pattern, G4API.pattern, GSRV.pattern, G4SRV.pattern, CAPI.pattern, CSRV.pattern, SAPI.pattern, SSRV.pattern, KSRV.pattern, STSRV.pattern, STAPI.pattern, QAPI.pattern, SQAPI.pattern, SQSRV.pattern, QSRV.pattern, MSRV.pattern, WSRV.pattern, HSRV.pattern, APSRV.pattern, MESRV.pattern, IGSRV.pattern, TTSRV.pattern, CRSRV.pattern, BRSRV.pattern] }] },
  },
  // Tenancy (docs/tenancy.md): core/db.ts is the one file that makes a Supabase client, so every
  // query goes through the org-scoped db(). A separate rule, so it doesn't replace the import rules above.
  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    ignores: ["core/db.ts"],
    rules: {
      "no-restricted-syntax": ["error",
        { selector: "ImportDeclaration[source.value=/^@supabase/]", message: "Only core/db.ts makes a Supabase client: use db(), which scopes every query to the current org." },
        { selector: "ImportExpression[source.value=/^@supabase/]", message: "Only core/db.ts makes a Supabase client: use db(), which scopes every query to the current org." },
        { selector: "CallExpression[callee.name='require'][arguments.0.value=/^@supabase/]", message: "Only core/db.ts makes a Supabase client: use db(), which scopes every query to the current org." },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", ".schemas/**"]),
]);
