-- OPERATOR's Shopify app webhooks (one-click Shopify connect, slice 2, docs/shopify-connect.md).
-- Two database functions, both on the service role only (an org's own token can't call them):
--   org_for_shop(shop): which business a store's app webhook belongs to. Returns only an org id, and only when
--     exactly one business has the store connected through OPERATOR's Shopify app; like allOrgIds, it reads no row.
--   shopify_redact(org, ids, apply): one business's records that mention a Shopify customer or their orders, counted
--     per table, and with apply, those ids replaced by "[redacted]" (Shopify's customers/redact). Only that org's
--     rows; the ids must be Shopify numeric ids. JSON stays JSON: strings and numbers are rewritten one by one.
-- No table is added. The jobs table takes one more kind, shopify_privacy: a privacy request worked as its business.

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy'));

create or replace function org_for_shop(p_shop text)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare found uuid[];
begin
  if p_shop is null or p_shop !~ '^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$' then return null; end if;
  select array_agg(org_id) into found from mcp_connections
    where id = 'shopify' and settings->>'via' = 'app' and settings->>'shop' = p_shop;
  if found is null or array_length(found, 1) <> 1 then return null; end if;
  return found[1];
end $$;

revoke all on function org_for_shop(text) from public;
revoke all on function org_for_shop(text) from anon, authenticated;
grant execute on function org_for_shop(text) to service_role;

-- one JSON value with the pattern replaced in every string, and a number that is one of the ids replaced whole
create or replace function shopify_redact_json(j jsonb, pat text)
returns jsonb
language plpgsql immutable set search_path = public
as $$
declare k text; v jsonb; acc jsonb;
begin
  if j is null then return null; end if;
  case jsonb_typeof(j)
    when 'object' then
      acc := '{}'::jsonb;
      for k, v in select * from jsonb_each(j) loop acc := acc || jsonb_build_object(k, shopify_redact_json(v, pat)); end loop;
      return acc;
    when 'array' then
      acc := '[]'::jsonb;
      for v in select * from jsonb_array_elements(j) loop acc := acc || jsonb_build_array(shopify_redact_json(v, pat)); end loop;
      return acc;
    when 'string' then return to_jsonb(regexp_replace(j #>> '{}', pat, '[redacted]', 'g'));
    when 'number' then
      if (j #>> '{}') ~ ('^' || pat || '$') then return to_jsonb('[redacted]'::text); end if;
      return j;
    else return j;
  end case;
end $$;

revoke all on function shopify_redact_json(jsonb, text) from public;
revoke all on function shopify_redact_json(jsonb, text) from anon, authenticated;
grant execute on function shopify_redact_json(jsonb, text) to service_role;

create or replace function shopify_redact(p_org uuid, p_ids text[], p_apply boolean)
returns table (tbl text, n bigint)
language plpgsql volatile security definer set search_path = public
as $$
declare pat text; t text; c bigint;
begin
  if p_org is null or p_ids is null or array_length(p_ids, 1) is null or array_length(p_ids, 1) > 260 then
    raise exception 'shopify_redact needs an org and 1 to 260 ids';
  end if;
  if exists (select 1 from unnest(p_ids) x where x !~ '^[1-9][0-9]{5,19}$') then
    raise exception 'shopify_redact takes Shopify numeric ids only';
  end if;
  pat := '(gid://shopify/(Customer|Order)/)?\m(' || array_to_string(p_ids, '|') || ')\M';

  -- approval cards
  select count(*) into c from approvals where org_id = p_org
    and concat_ws(' ', title, reasoning, preview::text, edit_diff::text) ~ pat;
  if p_apply and c > 0 then
    update approvals set title = regexp_replace(title, pat, '[redacted]', 'g'), reasoning = regexp_replace(reasoning, pat, '[redacted]', 'g'),
      preview = shopify_redact_json(preview, pat), edit_diff = shopify_redact_json(edit_diff, pat)
      where org_id = p_org and concat_ws(' ', title, reasoning, preview::text, edit_diff::text) ~ pat;
  end if;
  tbl := 'approvals'; n := c; return next;

  -- store actions behind the cards
  select count(*) into c from agent_actions where org_id = p_org
    and concat_ws(' ', target, reason, args_json::text, diff_json::text, undo_json::text, result_json::text) ~ pat;
  if p_apply and c > 0 then
    update agent_actions set target = regexp_replace(target, pat, '[redacted]', 'g'), reason = regexp_replace(reason, pat, '[redacted]', 'g'),
      args_json = shopify_redact_json(args_json, pat), diff_json = shopify_redact_json(diff_json, pat),
      undo_json = shopify_redact_json(undo_json, pat), result_json = shopify_redact_json(result_json, pat)
      where org_id = p_org and concat_ws(' ', target, reason, args_json::text, diff_json::text, undo_json::text, result_json::text) ~ pat;
  end if;
  tbl := 'agent_actions'; n := c; return next;

  -- run summaries and errors
  select count(*) into c from agent_runs where org_id = p_org and concat_ws(' ', summary, error) ~ pat;
  if p_apply and c > 0 then
    update agent_runs set summary = regexp_replace(summary, pat, '[redacted]', 'g'), error = regexp_replace(error, pat, '[redacted]', 'g')
      where org_id = p_org and concat_ws(' ', summary, error) ~ pat;
  end if;
  tbl := 'agent_runs'; n := c; return next;

  -- each step inside a run: the tool's input and what it read
  select count(*) into c from run_steps where org_id = p_org and concat_ws(' ', input::text, output) ~ pat;
  if p_apply and c > 0 then
    update run_steps set input = shopify_redact_json(input, pat), output = regexp_replace(output, pat, '[redacted]', 'g')
      where org_id = p_org and concat_ws(' ', input::text, output) ~ pat;
  end if;
  tbl := 'run_steps'; n := c; return next;

  -- agent outputs
  select count(*) into c from agent_outputs where org_id = p_org and concat_ws(' ', summary, numbers::text) ~ pat;
  if p_apply and c > 0 then
    update agent_outputs set summary = regexp_replace(summary, pat, '[redacted]', 'g'), numbers = shopify_redact_json(numbers, pat)
      where org_id = p_org and concat_ws(' ', summary, numbers::text) ~ pat;
  end if;
  tbl := 'agent_outputs'; n := c; return next;

  -- live events from Shopify
  select count(*) into c from inbound_events where org_id = p_org and source = 'shopify' and facts::text ~ pat;
  if p_apply and c > 0 then
    update inbound_events set facts = shopify_redact_json(facts, pat)
      where org_id = p_org and source = 'shopify' and facts::text ~ pat;
  end if;
  tbl := 'inbound_events'; n := c; return next;
end $$;

revoke all on function shopify_redact(uuid, text[], boolean) from public;
revoke all on function shopify_redact(uuid, text[], boolean) from anon, authenticated;
grant execute on function shopify_redact(uuid, text[], boolean) to service_role;
