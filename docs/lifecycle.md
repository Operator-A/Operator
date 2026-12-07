# Hire, train and retire

Every agent has a stage the owner reads at a glance: **New hire**, **In training**, **On its own**, and (slice 2)
**Retired**. Off duty stays what it was: a pause, not a stage. Decided 2026-12-07.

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
- **Training.** Each finished work run (not a chat, try, approval, interview or setup run) asks **Good** or **Not
  quite** on the agent page (`react`, approver). Not quite asks what it should do differently and saves it as a
  standing order it follows from its next run (`core/reactions.ts`). The count (`streak` in `core/lifecycle-rules.ts`)
  is good runs in a row since training began, newest back: a Not quite, a failed run or a turned-down draft in the run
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

Tests: `npm run check:lifecycle` (the streak, moves, the Allow lock, the migration, wiring), `check:tool-use`.
