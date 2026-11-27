-- Google Calendar two-way sync (google/CalendarSync.gs calls these every 10 minutes).
-- The script proves itself with a secret key kept in app_secrets ('gcal_bridge_token').

insert into app_secrets(name, value) values ('gcal_bridge_token', encode(gen_random_bytes(24), 'hex')) on conflict (name) do nothing;

create or replace function gcal_check(token text) returns uuid language plpgsql security definer stable set search_path = public as $$
declare h uuid;
begin
  if token is null or not exists (select 1 from app_secrets where name = 'gcal_bridge_token' and value = token) then
    raise exception 'Wrong calendar key';
  end if;
  select id into h from households order by created_at limit 1;
  return h;
end $$;

-- Google -> app: events from the person's own Google calendars (same 'gcal-<id>' ids the morning check-in used).
create or replace function gcal_in(token text, range_start date, range_end date, events jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare h uuid := gcal_check(token); now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; n int;
begin
  insert into items (id, household_id, kind, data, updated_at, deleted)
  select 'gcal-' || (e->>'gid'), h, 'event',
    jsonb_build_object('id', 'gcal-' || (e->>'gid'), 'title', e->>'title', 'date', e->>'date', 'time', coalesce(e->>'time', ''),
      'endTime', coalesce(e->>'end', ''), 'who', coalesce(e->>'who', 'yaru'), 'notes', coalesce(e->>'notes', ''),
      'source', 'google', 'calendar', e->>'calendar', 'repeats', coalesce((e->>'repeats')::boolean, false)),
    now_ms, false
  from jsonb_array_elements(events) e
  on conflict (id) do update set data = excluded.data, updated_at = excluded.updated_at, deleted = false
    where (items.data is distinct from excluded.data or items.deleted)
      and not (items.data ? 'googleEdit'); -- an app edit waiting to go to Google wins
  get diagnostics n = row_count;
  update items set deleted = true, updated_at = now_ms
  where kind = 'event' and id like 'gcal-%' and not deleted
    and (data->>'date') >= range_start::text and (data->>'date') < range_end::text
    and id not in (select 'gcal-' || (e->>'gid') from jsonb_array_elements(events) e);
  return n;
end $$;

-- App -> Google: app events, open to-dos with a due date, and Google events edited/deleted in the app.
create or replace function gcal_out(token text)
returns jsonb language plpgsql security definer stable set search_path = public as $$
begin
  perform gcal_check(token);
  return coalesce((select jsonb_agg(data || jsonb_build_object('kind', kind, 'updated_at', updated_at))
    from items
    where not deleted and (
         (kind = 'event' and coalesce(data->>'source', '') <> 'google' and coalesce(data->>'date', '') <> '')
      or (kind = 'task' and coalesce((data->>'done')::boolean, false) = false and coalesce(data->>'due', '') <> '')
      or (kind = 'event' and data->>'source' = 'google' and data ? 'googleEdit'))), '[]'::jsonb);
end $$;

-- Google -> app for things the app made (moved/renamed/deleted in Google), and clearing 'googleEdit' once Google has it.
create or replace function gcal_back(token text, changes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c jsonb; ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint; stamps jsonb := '{}'::jsonb;
begin
  perform gcal_check(token);
  for c in select * from jsonb_array_elements(changes) loop
    if c->>'op' = 'delete' then
      update items set deleted = true, updated_at = ms where id = c->>'id' and kind = 'event';
    elsif c->>'op' = 'clear' then
      update items set data = data - 'googleEdit', updated_at = ms where id = c->>'id';
    elsif c->>'op' = 'set' then
      update items set data = data || (c->'set'), updated_at = ms where id = c->>'id' and kind in ('event', 'task') and not deleted;
    end if;
    stamps := stamps || jsonb_build_object(c->>'id', ms);
  end loop;
  return stamps;
end $$;

revoke execute on function gcal_check(text), gcal_in(text, date, date, jsonb), gcal_out(text), gcal_back(text, jsonb) from public, anon, authenticated;
grant execute on function gcal_in(text, date, date, jsonb), gcal_out(text), gcal_back(text, jsonb) to anon;
