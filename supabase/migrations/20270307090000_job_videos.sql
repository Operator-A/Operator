-- Jobs slice 5c (docs/job-maps.md, decided 2026-12-13): a video step keeps its clip as a job file. This lets job_files
-- hold an MP4 (kind 'video', mime 'video/mp4') beside pictures and PDFs; nothing else changes, and no row is touched.
-- Additive: it only widens two checks. Until it is applied, a video step stops with "the change isn't applied yet" after
-- Runway makes the clip, and every other step runs as before.
alter table job_files drop constraint if exists job_files_kind_check;
alter table job_files add constraint job_files_kind_check check (kind in ('picture', 'file', 'video'));
alter table job_files drop constraint if exists job_files_mime_check;
alter table job_files add constraint job_files_mime_check check (mime in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4'));
