-- Scoreboard slice 2 (docs/scoreboard.md): "AI spend by agent" (the `spend` widget) gave way to the Scoreboard.
-- Saved department layouts that name `spend` read as `scoreboard` in code until 2027-01-07 (ALIASES in
-- core/widget-rules.ts); this rewrites them in place, keeping each widget's row, order and width (a third when it named
-- none), so nothing changes on the page and the alias can go. Run it again safely: it only touches rows that still
-- name `spend`.
update departments d
set overview = (
  select jsonb_agg(
    (select jsonb_agg(case when w.value->>'w' = 'spend'
                           then w.value || jsonb_build_object('w', 'scoreboard', 'span', coalesce(w.value->'span', '1'::jsonb))
                           else w.value end order by w.n)
     from jsonb_array_elements(r.value) with ordinality as w(value, n))
    order by r.n)
  from jsonb_array_elements(d.overview) with ordinality as r(value, n)
)
where jsonb_typeof(d.overview) = 'array'
  and d.overview::text like '%"w": "spend"%'
  and not d.overview::text like '%"w": "scoreboard"%';
