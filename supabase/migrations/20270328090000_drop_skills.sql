-- Simpler menu slice 3 (docs/control-room.md, decided 2026-12-22): skills left the app in slice 2, and no code has read or
-- written these tables since. Destructive: the rows in them are deleted with the tables (one skill, switched on for one job
-- step's doer, when this was written). Nothing else in the database refers to them.

drop table if exists skill_suggestions;
drop table if exists agent_skills;
drop table if exists skill_versions;
drop table if exists skills;
