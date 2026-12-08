-- Agent desk, slice 3 (docs/desk.md, "Long runs"): an agent's run length, and the place a long run carries between hops.
-- agents.run_length is the owner's pick ({"length": "quick" | "long", "capUsd": 0.5 to 5}); none means Quick. A long run
-- keeps its place in agent_runs.state (the conversation so far, scrubbed, its steps and spend), counts its hops, and
-- stop_at is set when the owner presses Stop. The state is cleared when the run ends. The jobs table takes one more
-- kind, run_continue: the next hop of a long run, worked as its business through withRun. Additive only; until this
-- runs every agent stays Quick and the Run length part says it isn't set up yet.
alter table agents add column if not exists run_length jsonb;
alter table agents add constraint agents_run_length_check check (
  run_length is null or (
    jsonb_typeof(run_length) = 'object'
    and run_length->>'length' in ('quick', 'long')
    and jsonb_typeof(run_length->'capUsd') = 'number'
    and (run_length->>'capUsd')::numeric between 0.5 and 5
  )
);

alter table agent_runs add column if not exists state jsonb;
alter table agent_runs add column if not exists hops integer not null default 0 check (hops between 0 and 20);
alter table agent_runs add column if not exists stop_at timestamptz;

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue'));
