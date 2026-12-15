-- ee/ folded into the open-source app (decided 2026-12-15): the sign-up codes and OPERATOR's playbook lessons lose
-- their ee_ names. Nothing is dropped and no row changes; each table keeps its columns, row level security and
-- org_rows policy, which follow the table through a rename.
alter table ee_signup_codes rename to signup_codes;
alter table ee_playbook_lessons rename to playbook_lessons;
