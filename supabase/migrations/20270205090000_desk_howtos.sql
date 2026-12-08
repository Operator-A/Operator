-- Agent desk, slice 4 (docs/desk.md): how-tos are one more kind of memory line, step lists an agent follows every time.
-- The owner's load at once; one the agent suggests waits for the owner's Keep. At most 8 per agent (HOWTO_CAP in
-- core/desk-rules.ts), each up to 1,500 characters, title and steps together (MAX_HOWTO).
-- Additive: the check constraints gain 'howto' and keep every kind and length they had. Until this runs, adding a
-- how-to fails with the database's message and a run's suggestion is noted as not saved; nothing else changes.
alter table agent_memory drop constraint if exists agent_memory_grp_check;
alter table agent_memory add constraint agent_memory_grp_check
  check (grp = any (array['crew', 'department', 'standing_order', 'lesson', 'note', 'working', 'focus', 'left_off', 'howto']));
alter table agent_memory drop constraint if exists agent_memory_text_check;
alter table agent_memory add constraint agent_memory_text_check
  check (char_length(text) >= 1 and (char_length(text) <= 280 or (grp = 'left_off' and char_length(text) <= 1200) or (grp = 'howto' and char_length(text) <= 1500)));
