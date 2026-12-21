import "server-only";
// Every secret and setting the agents read, in one place. Only what agents need:
// no storefront tokens live here.
const v = (k: string) => process.env[k]?.trim() || undefined;

export const env = {
  // Vercel Cron sends this as a bearer token; manual runs use the same header.
  cronSecret: v("CRON_SECRET"),
  // Vercel's Protection Bypass for Automation (a system variable Vercel adds once it is turned on in
  // Deployment Protection). The scheduler's kicks to /api/jobs send it, so Vercel Authentication
  // lets them through. Blank (self-host, or not turned on) = not sent.
  vercelBypass: v("VERCEL_AUTOMATION_BYPASS_SECRET"),

  // The first owner (docs/tenancy.md, slice 2): while the org has no members, this address becomes
  // its owner on first sign-in. After that, owners add people on Settings > People.
  ownerEmail: v("OPERATOR_OWNER_EMAIL")?.toLowerCase(),

  // The Supabase project (service role, server only; every table has RLS, docs/tenancy.md)
  supabaseUrl: v("SUPABASE_URL"),
  supabaseServiceKey: v("SUPABASE_SERVICE_ROLE_KEY"),
  // The database lock (docs/tenancy.md, slice 2b): our ES256 private key (JWK), imported into
  // Supabase as its signing key, signs a short-lived token per org; tables are read with it and the
  // publishable key. Both blank = tables use the service role, as before.
  supabaseSigningKey: v("SUPABASE_SIGNING_KEY"),
  supabasePublishableKey: v("SUPABASE_PUBLISHABLE_KEY"),

  // The token vault (core/vault.ts): seals MCP sign-ins. A key of its own, never made from another
  // secret. To change it, move the current value to MCP_SECRET_KEY_OLD and put a new one here.
  mcpSecretKey: v("MCP_SECRET_KEY"),
  mcpSecretKeyOld: v("MCP_SECRET_KEY_OLD"),
  // The key service (docs/tenancy.md, "The key service", decided 2026-12-21): with both set, each org's data key is
  // wrapped by this AWS KMS key instead of MCP_SECRET_KEY. Ids, not secrets: the app signs in to AWS with the
  // function's own short-lived Vercel OIDC token, and the role's trust rule lets only production in.
  kmsKeyArn: v("OPERATOR_KMS_KEY_ARN"),
  awsRoleArn: v("AWS_ROLE_ARN"),

  // Shopify Admin API version for our own Shopify server. Each business's store, client id and key
  // are its own (Settings and Connections).
  shopifyApiVersion: v("SHOPIFY_API_VERSION") || "2026-07",
  // OPERATOR's own Shopify app (one-click Shopify connect, slice 1): the client id and secret sign a store in on
  // Shopify's own permission page and check Shopify's signatures. Each store's tokens live in the token vault;
  // these stay here only. SHOPIFY_APP_PUBLIC=1 shows Connect with Shopify to everyone, once Shopify approves the app.
  shopifyAppClientId: v("SHOPIFY_APP_CLIENT_ID"),
  shopifyAppSecret: v("SHOPIFY_APP_SECRET"),
  shopifyAppPublic: v("SHOPIFY_APP_PUBLIC") === "1",

  // The Build Board database. A yes on a new-tool proposal adds a card in Up next. Blank = no card.
  notionBuildBoardDb: v("NOTION_BUILD_BOARD_DB_ID"),

  // the business's own Google OAuth client (a Web application client), for the two Gmail sign-ins made
  // with Connect on Connections (docs/mcp-everywhere.md, slice 6). The sign-ins themselves live in the
  // token vault; the secret stays here and is never put in the vault, a cookie or the browser.
  gmailClientId: v("GMAIL_CLIENT_ID"),
  gmailClientSecret: v("GMAIL_CLIENT_SECRET"),

  // the app's Intuit OAuth client (card 241), for the QuickBooks sign-in made with Connect on Connections.
  // Like Google's, the sign-in lives in the token vault and the secret stays here. QUICKBOOKS_SANDBOX=1
  // points our server at Intuit's test companies, while the app is on its development keys.
  quickbooksClientId: v("QUICKBOOKS_CLIENT_ID"),
  quickbooksClientSecret: v("QUICKBOOKS_CLIENT_SECRET"),
  quickbooksSandbox: v("QUICKBOOKS_SANDBOX") === "1",
  // the app's Square application (card 242), for the Square sign-in made with Connect on Connections.
  // The sign-in lives in the token vault and the secret stays here. SQUARE_SANDBOX=1 points the sign-in
  // and our server at Square's sandbox, for test accounts.
  squareClientId: v("SQUARE_CLIENT_ID"),
  squareClientSecret: v("SQUARE_CLIENT_SECRET"),
  squareSandbox: v("SQUARE_SANDBOX") === "1",
  // OPERATOR's own GitHub App (engineering isolation slice 1, docs/engineering.md), read only: pull requests,
  // checks, issues and metadata. The client id and secret sign a person in once at Connect, to list the
  // App's installations they can reach; the App id and private key mint one-hour read tokens per call.
  // The installs themselves live in the token vault; these stay here only.
  githubAppId: v("GITHUB_APP_ID"),
  githubAppSlug: v("GITHUB_APP_SLUG"),
  githubAppClientId: v("GITHUB_APP_CLIENT_ID"),
  githubAppClientSecret: v("GITHUB_APP_CLIENT_SECRET"),
  githubAppPrivateKey: v("GITHUB_APP_PRIVATE_KEY"),
  // OPERATOR's own Meta app (Facebook Login), for the two Meta Ads sign-ins made with Connect on
  // Connections (card 255). The sign-ins live in the token vault; the secret stays here only.
  metaAppId: v("META_APP_ID"),
  metaAppSecret: v("META_APP_SECRET"),
  // Facebook Login for Business asks for permissions by a configuration made on the app, not a scope:
  // one with ads_read (the agents' sign-in), one with ads_management (the gateway's). Not secret.
  metaConfigRead: v("META_CONFIG_READ"),
  metaConfigPauses: v("META_CONFIG_PAUSES"),
  // The Instagram product of OPERATOR's Meta app (Business Login for Instagram, Instagram and TikTok slice 1): its own
  // app id and secret, shown under Instagram, API setup with Instagram login. The sign-ins live in the token vault.
  instagramAppId: v("INSTAGRAM_APP_ID"),
  instagramAppSecret: v("INSTAGRAM_APP_SECRET"),
  // OPERATOR's TikTok developer app (Login Kit, Instagram and TikTok slice 1). TikTok calls the id a client key.
  tiktokClientKey: v("TIKTOK_CLIENT_KEY"),
  tiktokClientSecret: v("TIKTOK_CLIENT_SECRET"),

  // OPERATOR's own Telegram bot (channels, docs/channels.md): one bot for every business on this deployment. The token
  // calls Telegram's Bot API (only integrations/telegram.ts reads it); the secret is the one Telegram sends back on every
  // update (setWebhook's secret_token), checked in constant time. The username is not secret: it builds t.me links.
  telegramToken: v("TELEGRAM_BOT_TOKEN"),
  telegramSecret: v("TELEGRAM_WEBHOOK_SECRET"),
  telegramBot: v("TELEGRAM_BOT_USERNAME"),

  // Email to the owner only (morning brief, alerts) through Resend. Each business picks its owner
  // email on Settings (core/settings.ts).
  // BRIEF_FROM is a sender on a domain verified in Resend. Blank = no email.
  resendKey: v("RESEND_API_KEY"),
  briefFrom: v("BRIEF_FROM"),
  // Where the Control Room lives, for links in the brief. Defaults to the Vercel production URL.
  dashboardUrl: (v("DASHBOARD_URL") || (v("VERCEL_PROJECT_PRODUCTION_URL") ? `https://${v("VERCEL_PROJECT_PRODUCTION_URL")}` : "")).replace(/\/+$/, "") || undefined,
};
