-- Hire, train and retire slice 1 (docs/lifecycle.md): each agent's stage.
-- stage: new (made, not yet put on duty), training (on duty, each run asks Good or Not quite), own (runs on its own:
-- Allow may be picked on Can do), retired (slice 2). stage_at: when it last moved, the start of its training count.
-- Only the owner's tap moves an agent up (Put on duty, Let it run on its own, Skip training); OPERATOR only moves it
-- back to training on a cap breach. The stage never grants a tool or raises a level, and the safety floor holds at
-- every stage. Additive: until it is applied, the agent page shows no stage and Allow works as before.
alter table agents add column if not exists stage text not null default 'new';
alter table agents add column if not exists stage_at timestamptz not null default now();
alter table agents drop constraint if exists agents_stage_check;
alter table agents add constraint agents_stage_check check (stage in ('new', 'training', 'own', 'retired'));

-- Agents that already work keep working as they do (decided 2026-12-07): on duty, or any finished work run, is On its
-- own, so nobody gets a pile of rating asks on day one. The rest have never worked and start as a New hire.
update agents a set stage = 'own', stage_at = now()
where a.enabled
   or exists (
     select 1 from agent_runs r
     where r.org_id = a.org_id and r.agent_id = a.id and r.status = 'ok'
       and r.trigger not in ('chat', 'preview', 'approval', 'interview', 'setup')
   );
