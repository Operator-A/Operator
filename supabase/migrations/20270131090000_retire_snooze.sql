-- Hire, train and retire, slice 3 (docs/lifecycle.md): OPERATOR may suggest retiring an agent (no work in 30 days while
-- on duty, its number red at every reading for 30 days, or 6 of its last 10 drafts turned down). The owner's Keep snoozes
-- that suggestion for 30 days; this is when the snooze ends. Additive: until it is applied, Keep says so and the
-- suggestion simply shows again. OPERATOR never retires an agent by itself.
alter table agents add column if not exists retire_snooze_until timestamptz;
