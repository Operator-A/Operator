-- Agent desk, slice 1 (docs/desk.md): "where it left off" is one more kind of memory line.
-- The agent writes it at the end of each run (or the owner edits it); its next run reads it first.
-- Additive: the check constraint gains 'left_off' and keeps every kind it had. Until this runs,
-- saving a left-off line fails and the run's summary says "Memory not updated"; nothing else changes.
alter table agent_memory drop constraint if exists agent_memory_grp_check;
alter table agent_memory add constraint agent_memory_grp_check
  check (grp = any (array['crew', 'department', 'standing_order', 'lesson', 'note', 'working', 'focus', 'left_off']));
-- A left-off note may be up to 1,200 characters (MAX_LEFT_OFF in core/desk-rules.ts); every other line keeps 280.
alter table agent_memory drop constraint if exists agent_memory_text_check;
alter table agent_memory add constraint agent_memory_text_check
  check (char_length(text) >= 1 and (char_length(text) <= 280 or (grp = 'left_off' and char_length(text) <= 1200)));
