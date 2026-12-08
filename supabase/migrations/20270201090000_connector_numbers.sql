-- Goals from connector numbers slice 1 (docs/custom-servers.md, docs/company-mode.md).
-- mcp_custom_servers.seen: every plain number code found in each turned-on tool's reply, by tool
-- ({"<tool>": {"at": iso, "numbers": [{"field", "value"}]}}). Code fills it (integrations/mcp.ts sampleCustomNumbers,
-- pins only, no model) when a tool is turned on, on Refresh numbers and once a day; each number can back a goal.
-- goals.metric: what a goal on one of those numbers keeps about it (server, tool, field, label, unit, shape), so it
-- still shows its name if the tool stops listing the number. Both shape-checked in code (core/goal-number-rules.ts).
-- Additive: until it is applied, servers read no numbers (only ones marked by hand before) and goals keep no metric.
alter table mcp_custom_servers add column if not exists seen jsonb not null default '{}'::jsonb;
alter table mcp_custom_servers drop constraint if exists mcp_custom_servers_seen_check;
alter table mcp_custom_servers add constraint mcp_custom_servers_seen_check
  check (jsonb_typeof(seen) = 'object' and octet_length(seen::text) <= 60000);
alter table goals add column if not exists metric jsonb;
alter table goals drop constraint if exists goals_metric_check;
alter table goals add constraint goals_metric_check
  check (metric is null or (jsonb_typeof(metric) = 'object' and octet_length(metric::text) <= 1000));
