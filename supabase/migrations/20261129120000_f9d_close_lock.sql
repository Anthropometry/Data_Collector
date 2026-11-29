-- F9d Practice Set 2: Close and save locks the record (specs/F9-practice-set2.md "Show the participant").
-- After closed_at is set, the collector can no longer read or change the participant's measurements
-- or views, nor change the participant row. Admins and the Worker (no user: service role) are not
-- affected, so withdrawal and export keep working. shown_count / closed_at rules stay in
-- private.guard_show_close (F9b).

-- ---------------------------------------------------------------- reading: not after closing
drop policy measurements_read on public.measurements;
create policy measurements_read on public.measurements
  for select to authenticated
  using (
    (collector_id = auth.uid() and public.is_approved()
      and not exists (select 1 from public.participants p where p.id = participant_id and p.closed_at is not null))
    or public.is_admin()
  );

drop policy views_read on public.views;
create policy views_read on public.views
  for select to authenticated
  using (
    (collector_id = auth.uid() and public.is_approved()
      and not exists (select 1 from public.participants p where p.id = participant_id and p.closed_at is not null))
    or public.is_admin()
  );

-- ---------------------------------------------------------------- changing: not after closing
create or replace function private.lock_closed_measurement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and exists (select 1 from public.participants p where p.id = new.participant_id and p.closed_at is not null) then
    raise exception 'measurement refused: the record is closed' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function private.lock_closed_measurement() from public, anon, authenticated;
create trigger measurements_lock_closed
  before insert or update on public.measurements
  for each row execute function private.lock_closed_measurement();

create or replace function private.lock_closed_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.closed_at is not null and auth.uid() is not null and not public.is_admin() then
    raise exception 'change refused: the record is closed' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function private.lock_closed_participant() from public, anon, authenticated;
create trigger participants_lock_closed
  before update on public.participants
  for each row execute function private.lock_closed_participant();
