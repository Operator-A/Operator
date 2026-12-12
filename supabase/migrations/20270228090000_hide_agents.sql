-- Jobs slice 2, part 3 (docs/job-maps.md, decided 2026-12-12: "remove all of the agents ... starting from a clean slate";
-- the owner picked "Hide them, keep history"). Every agent that isn't a job step's hidden doer (id s_...) is hidden and
-- taken off duty, so nothing runs it; its runs, cards, lessons and desk stay. hidden_at records when, so it can be undone:
--   update agents set shown = true, enabled = <as before> where hidden_at is not null;
alter table agents add column hidden_at timestamptz;
alter table agents add column was_enabled boolean;
update agents set was_enabled = enabled, enabled = false, shown = false, hidden_at = now()
  where id not like 's\_%' escape '\' and hidden_at is null;
