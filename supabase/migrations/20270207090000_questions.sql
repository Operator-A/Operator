-- Answer cards (docs/inbox.md, inbox slice 2): an agent asks the owner a question with 2 to 5 options and a default.
-- A question is a row here, written by code after the run that asked it finished (core/questions.ts), within the caps
-- in core/question-rules.ts. An approver's pick (or the default once it expires) goes to the agent's desk as data and
-- starts one follow-up run of that agent through withRun (job kind answer). An answer is never an approval.
-- The Can do row "Ask you questions" is stored in trust_levels as the tool ask_owner: no row is Allow (where it
-- starts), 'off' is Off. Additive only; until this runs, agents aren't offered the question tool and the Inbox shows no
-- Answer cards.
create table questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  agent_id text not null check (agent_id ~ '^[a-z0-9_]{1,60}$'),
  run_id uuid,
  question text not null check (char_length(question) between 1 and 200),
  why text check (why is null or char_length(why) <= 400),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  default_choice smallint not null check (default_choice between 0 and 4),
  state text not null default 'open' check (state in ('open', 'answered', 'expired', 'withdrawn')),
  choice smallint check (choice is null or choice between 0 and 4),
  answered_by text check (answered_by is null or char_length(answered_by) <= 200),
  reask_of uuid references questions(id) on delete set null,
  follow_run uuid,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index questions_open on questions (org_id, state, expires_at) where state = 'open';
create index questions_agent on questions (org_id, agent_id, created_at);
alter table questions enable row level security;
create policy org_rows on questions for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

alter table trust_levels drop constraint trust_levels_level_check;
alter table trust_levels add constraint trust_levels_level_check check (level in ('draft', 'act_undo', 'act') or (tool in ('hand_out_work', 'ask_owner') and level = 'off'));

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff', 'answer'));
