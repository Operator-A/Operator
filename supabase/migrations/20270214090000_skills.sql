-- Skills library, slice 1 (docs/skills.md, decided 2026-12-10): the business's library of skills, each a written way to
-- do a task (a title, when to use it and steps), versioned, switched on per agent by the owner. A skill is words: it
-- never grants a tool or an action, changes a cap or picks a recipient, URL, product or category. Caps live in code
-- (SKILL_CAPS in core/skill-rules.ts); the checks here only hold the shapes.
--
-- skills: one row per skill, `live` names the version agents use (Go back moves it). skill_versions: every version,
-- never edited after it is written. agent_skills: which agents use which skill, `enabled` false when switched off.
-- Additive: any how-to kept on a desk (agent_memory grp 'howto') becomes a skill switched on for its agent, and stops
-- loading as a how-to. Until this runs, the Skills page says skills aren't set up yet and runs load none.
create table skills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  title text not null check (char_length(title) between 1 and 60),
  live integer not null default 1 check (live >= 1),
  source text not null default 'own' check (source in ('own', 'builtin', 'community')),
  source_ref text check (source_ref is null or char_length(source_ref) <= 80),
  author text check (author is null or char_length(author) <= 80),
  created_by text not null check (char_length(created_by) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz
);
create unique index skills_title on skills (org_id, lower(title)) where removed_at is null;
alter table skills enable row level security;
create policy org_rows on skills for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table skill_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  skill_id uuid not null references skills(id) on delete cascade,
  version integer not null check (version >= 1),
  title text not null check (char_length(title) between 1 and 60),
  use_when text not null check (char_length(use_when) between 1 and 160),
  steps text not null check (char_length(steps) between 1 and 4000),
  uses text[] not null default '{}' check (cardinality(uses) <= 6),
  how text not null default 'owner' check (how in ('owner', 'agent', 'update', 'import', 'howto')),
  note text check (note is null or char_length(note) <= 120),
  made_by text not null check (char_length(made_by) between 1 and 200),
  created_at timestamptz not null default now(),
  unique (skill_id, version)
);
create index skill_versions_skill on skill_versions (org_id, skill_id, version);
alter table skill_versions enable row level security;
create policy org_rows on skill_versions for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table agent_skills (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  agent_id text not null check (agent_id ~ '^[a-z0-9_]{1,60}$'),
  skill_id uuid not null references skills(id) on delete cascade,
  enabled boolean not null default true,
  added_by text not null check (char_length(added_by) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, agent_id, skill_id)
);
create index agent_skills_agent on agent_skills (org_id, agent_id);
alter table agent_skills enable row level security;
create policy org_rows on agent_skills for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

-- kept how-tos become skills: the title on the first line, the steps after it (core/desk-rules.ts splitHowto, until slice 1
-- removed it). A title already in the library gets the agent's id after it; text past the caps is cut, never lost (the
-- how-to row stays, marked forgotten, in agent_memory and memory_events).
do $$
declare
  h record;
  t text;
  s text;
  sid uuid;
begin
  for h in select id, org_id, agent_id, text from agent_memory where grp = 'howto' and state = 'kept' order by created_at loop
    t := left(btrim(split_part(h.text, E'\n', 1)), 60);
    s := btrim(substr(h.text, length(split_part(h.text, E'\n', 1)) + 2));
    if t = '' then t := 'How-to'; end if;
    if s = '' then s := t; end if;
    if exists (select 1 from skills where org_id = h.org_id and lower(title) = lower(t) and removed_at is null) then
      t := left(t, 59 - length(h.agent_id)) || ' ' || h.agent_id;
    end if;
    insert into skills (org_id, title, created_by) values (h.org_id, t, 'how-to') returning id into sid;
    insert into skill_versions (org_id, skill_id, version, title, use_when, steps, how, note, made_by)
      values (h.org_id, sid, 1, t, left('When the task fits: ' || t, 160), left(s, 4000), 'howto', 'Moved from the Desk', 'how-to');
    insert into agent_skills (org_id, agent_id, skill_id, added_by) values (h.org_id, h.agent_id, sid, 'how-to');
    update agent_memory set state = 'forgotten' where id = h.id;
  end loop;
end $$;
