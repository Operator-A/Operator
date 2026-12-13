# Hire, train and retire

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


Every agent has a stage the owner reads at a glance: **New hire**, **In training**, **On its own**, and **Retired**. Off duty stays what it was: a pause, not a stage. Decided 2026-12-07.

Only the owner's tap moves an agent up a stage. OPERATOR only moves it down (a cap breach) or suggests. A stage never
grants a tool or raises a level, and the safety floor (`docs/trust.md`) holds at every stage.

## Slice 1: stages, training and graduating

- **Data.** `agents.stage` (`new`, `training`, `own`, `retired`) and `agents.stage_at` (when it last moved, the start
  of its training count), migration `20270130090000_agent_stage.sql`. New agents start `new` (the column's default,
  so packs, the builder, hires and Claude's drafts all start there). The migration back-fills agents that already
  work (on duty, or any finished work run) as `own`, so nobody gets a pile of rating asks on day one. Until it is
  applied the agent page shows no stage and nothing is locked.
- **New hire to In training.** Putting an agent on duty (`setEnabled`, and the first run in setup, `startFirstJob`)
  moves a new hire to training (`core/lifecycle.ts` `startTraining`).
- **Training.** Each finished run shows the shared Rate row, **Good** or **Not this** (`react`, approver;
  `dashboard/components/rateRow.tsx`, docs/learning.md). Not this asks what it should do differently and saves it as a
  rule it follows from its next run (`core/reactions.ts`). The count (`streak` in `core/lifecycle-rules.ts`)
  is good runs in a row since training began, newest back: a Not this, a failed run or a turned-down draft in the run
  ends it; an unrated run neither counts nor breaks it. **5 good runs in a row** (`TRAINING_RUNS`) finish training.
  The page works it out from the runs it already reads (the last 32 days); the server reads it again on graduation.
- **Allow is locked** while an agent is a new hire or in training: `planUse` refuses it on Can do and Connections,
  and `setLevel` / `acceptOffer` in `core/trust.ts` refuse it as a backstop. Off and Ask me always work.
- **Let it run on its own.** When training is done the page shows a card; the owner's tap (`graduateAgent`, owner,
  logged as `graduate_agent`) moves it to `own`. Runs stop asking for a rating, and Allow opens on Can do. Nothing moves
  to Allow by itself; OPERATOR's 28-of-30 suggestions (`docs/trust.md`) apply from then on.
- **Skip training** (More menu or the Can do note; owner, after a confirm, `skip_training`): straight to `own`.
- **Back to training.** A cap breach (`onBreach` in `core/gateway/index.ts`) moves an agent on its own back to
  training at once, and every write it has on Allow goes back to Ask me (`backToTraining`). An approver can do the same
  from the More menu (`sendBackToTraining`, `send_back_to_training`). Moves land only from the stage they were read in,
  so two tabs never both move an agent.
- **Page.** `dashboard/components/agentLife.tsx`: the stage strip under the hero, the training card with five dots
  (a plain progress meter, not a chart), the finished-training card, and the rating on the run being asked about.
  On a phone the strip folds away and the training card shows its count and a bar of five.

## Slice 2: retire and rehire

No migration: it uses slice 1's `stage`. Nothing is deleted, ever: retire is the end of the road in OPERATOR.

- **Retire** (More menu, **Retire Ada…**; owner only, `retireAgent`). The confirm reads what changes when it opens
  (`retirePreview`, `retireLines`) and lists it with real names: it goes off duty, its seat opens (and who it was under),
  each chain that is on and has a step it runs turns off (the step is kept and the chain is off, so a chain never hands
  bad input along), its drafts waiting on an approver are dropped, and every Allow goes back to Ask me. An optional
  reason only the owner sees. On a phone the confirm is a sheet from the bottom.
- **What happens** (`core/lifecycle.ts` `retireNow`): `enabled = false`, stage Retired (only from the stage it was read
  in), `unseat`, a new flow version with those chains off (`chainsUsing`, `chainsOff`), pending approvals `expired` with
  reason `retired` and their actions too, Allow dropped through the gateway's own `demote` (which cancels anything in an
  undo window). It writes its own audit row, `retire_agent`, as the member, naming its department, seat and reason; the
  Retired list reads that row.
- **A head's retire proposal**, when the owner says yes, calls the same `retireNow` (`core/proposals.ts`); the old path
  that only set `enabled = false` is gone.
- **A retired agent** never runs: `withRun` refuses it for every trigger, Preview and interview included. It can't go on
  duty (`setEnabled` says to rehire first), isn't offered for a chain step, a seat on the chart or After another agent,
  and gets no hire card. Its page shows **Retired Dec 7** with Rehire, and its runs, versions, memory and scoreboard
  history stay.
- **Rehire** (owner only, `rehireAgent`, `rehire_agent`): from the department's Agents tab, a folded **Retired (n)** list
  (`retiredIn`), or the agent's page. It comes back as a New hire, still off duty: try it, then Put on duty, which starts
  its training again. Hire cards now follow the stage: a seated New hire with no approved playbook gets one.

Tests: `npm run check:lifecycle` (the streak, moves, the Allow lock, the migration, retire and rehire rules, wiring),
`check:tool-use`, `check:dept` (hire cards by stage), `check:audit`.

## Slice 3: stage chips, What needs you, retire suggestions

- **Stage chips** on every Scoreboard row (`stageChip`, Company and department Overviews): New hire, In training · 2 of 5
  (· ready, decide once it finished), On its own. It replaced the department board's Off duty chip.
- **What needs you** (`lifeNeeds`, `dashboard/components/teamNeeds.tsx`), above the Scoreboard from the same rows and the
  same read round: an agent that finished training (Decide), runs to rate (newest 3, then "and N more"; Rate opens its
  runs), then OPERATOR's retire suggestions (Look). Nothing shows when nothing needs you.
- **Retire suggestions** (`retireHint`, worked out in code): for an agent on its own or in training, one of: no work run
  in 30 days while on duty (and 30 days in its stage), its number red at every point for 30 days (`numberRed30`), or 6 of
  its last 10 decided drafts turned down. The agent page shows **Retire Ada?** with **Keep** and **Retire…** (the same
  confirm as slice 2). Keep (`keepAgent`, owner only, audited `keep_agent`) snoozes it 30 days in
  `agents.retire_snooze_until` (migration `20270131090000_retire_snooze.sql`, additive; until it is applied Keep says
  so and suggestions still show). OPERATOR never retires on its own: the hint is only words.
- **Claude** (`list_agents`, `get_agent`; read only): each agent's stage and, in training, its count (`stagesFor`,
  `stageForClaude`). `list_agents` leaves retired agents out unless `include_retired` is `yes`. No tool moves a stage.
- **Packs** install as New hires (the column's default; an install never puts an agent on duty).

Tests: `npm run check:lifecycle` (chips, hints and snooze, What needs you order, MCP wiring, Keep, the migration),
`check:scoreboard` (`numberRed30`, the chip replaced Off duty), `check:operator-mcp`, `check:audit`.
