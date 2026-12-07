-- Handbook slice 3 (docs/handbook.md): one How we work page per department. A department's page is a handbook_sections
-- row with section 'dept' and the department's id (departments.id is text, so the column slice 1 added becomes text).
-- One kept version per section per department: the one-kept index now counts the department.
alter table handbook_sections alter column department_id type text using department_id::text;
alter table handbook_sections drop constraint if exists handbook_sections_section_check;
alter table handbook_sections add constraint handbook_sections_section_check check (section in (
  'about', 'why', 'who', 'story', 'voice', 'topics', 'look', 'shipping', 'returns', 'discounts', 'bulk', 'care', 'dept'
));
alter table handbook_sections add constraint handbook_sections_dept_check check ((section = 'dept') = (department_id is not null));
drop index if exists handbook_sections_one_kept;
create unique index handbook_sections_one_kept on handbook_sections (org_id, section, coalesce(department_id, '')) where state = 'kept';
