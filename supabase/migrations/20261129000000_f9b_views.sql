-- F9b Practice Set 2: views (outline mask + face-hidden photo per view), adults only,
-- "Show the participant" counter and Close and save.
-- Ashesi University student research project. Spec: specs/F9-practice-set2.md (approved 28 Nov 2026).
-- NOT APPLIED until Ryan approves `supabase db push`. Earlier migrations are not edited.
-- Images never enter the database: masks and photos live in the private R2 bucket (Worker).
-- The old `photos` table is left as it is here; the F9 camera pull request retires it.

-- ================================================================ adults only
-- Every new participant must be an adult (the under-18 path is not in Set 2). A trigger, like the
-- other participant checks; rows from before stay as they are. age_group can't be changed later.
create or replace function private.set2_adults_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.age_group <> 'adult' then
    raise exception 'participant refused: Practice Set 2 is for adults only' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function private.set2_adults_only() from public, anon, authenticated;
create trigger participants_set2_adults_only
  before insert or update of age_group on public.participants
  for each row execute function private.set2_adults_only();

-- ================================================================ views (records only; images live in R2)

-- Body points: only these names, each {x, y} in pixels. No face points (eyes, nose, ears, mouth).
create or replace function private.valid_body_points(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
     and length(p::text) <= 2000
     and not exists (
       select 1 from jsonb_each(p) e
       where e.key not in ('left_shoulder', 'right_shoulder', 'left_hip', 'right_hip',
                           'left_knee', 'right_knee', 'left_ankle', 'right_ankle',
                           'left_heel', 'right_heel')
          or jsonb_typeof(e.value) <> 'object'
          or (select count(*) from jsonb_object_keys(e.value)) <> 2
          or jsonb_typeof(e.value -> 'x') <> 'number'
          or jsonb_typeof(e.value -> 'y') <> 'number'
     );
$$;
revoke execute on function private.valid_body_points(jsonb) from public, anon, authenticated;

-- A4 points: none (No A4 sheet) or exactly the two ends of the sheet's front edge, inside the frame.
create or replace function private.valid_a4_points(p jsonb, p_width int, p_height int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) in (0, 2)
     and not exists (
       select 1 from jsonb_array_elements(p) e
       where jsonb_typeof(e) <> 'object'
          or (select count(*) from jsonb_object_keys(e)) <> 2
          or jsonb_typeof(e -> 'x') <> 'number'
          or jsonb_typeof(e -> 'y') <> 'number'
          or (e ->> 'x')::numeric < 0 or (e ->> 'x')::numeric > p_width
          or (e ->> 'y')::numeric < 0 or (e ->> 'y')::numeric > p_height
     );
$$;
revoke execute on function private.valid_a4_points(jsonb, int, int) from public, anon, authenticated;

create table public.views (
  id              uuid primary key default gen_random_uuid(),
  participant_id  uuid not null references public.participants (id) on delete cascade,
  collector_id    uuid not null default auth.uid() references public.collectors (id),
  view            text not null check (view in ('front', 'side', 'back')),
  width           int not null check (width between 100 and 8000),
  height          int not null check (height between 100 and 8000),
  mask_bytes      int not null check (mask_bytes between 1 and 1048576),
  photo_bytes     int not null check (photo_bytes between 1 and 4194304),
  body_points     jsonb not null,  -- checked in private.check_view()
  a4_points       jsonb not null default '[]'::jsonb check (jsonb_typeof(a4_points) = 'array'),  -- points checked in private.check_view()
  a4_side         text check (a4_side is null or a4_side in ('long', 'short')),
  pitch           numeric(4, 1) check (pitch is null or pitch between -90 and 90),
  roll            numeric(4, 1) check (roll is null or roll between -90 and 90),
  zoom            numeric(2, 1) not null default 1 check (zoom between 1 and 4),
  tool            text not null check (length(tool) between 1 and 60),
  tool_version    text not null check (length(tool_version) between 1 and 40),
  -- Crop box and timings of the mask tool (spec: "every mask records…"); small, no image data.
  mask_meta       jsonb not null default '{}'::jsonb
                  check (jsonb_typeof(mask_meta) = 'object' and length(mask_meta::text) <= 1000),
  head_outline_ok boolean not null,
  faces_detected  int not null check (faces_detected between 0 and 20),
  phone_model     text check (phone_model is null or length(phone_model) <= 80),
  taken_at        timestamptz not null,
  updated_at      timestamptz not null default now(),
  unique (participant_id, view),
  -- A sheet's side is said only when its edge was tapped; "No A4 sheet" has neither.
  constraint views_a4_side check ((jsonb_array_length(a4_points) = 2) = (a4_side is not null))
);
create index views_collector_idx on public.views (collector_id);

-- Views only for an adult, consented participant with finished measurements (every view has its
-- tape values), never after Close and save, and participant and view never change.
create or replace function private.check_view()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p public.participants;
begin
  select * into v_p from public.participants p where p.id = new.participant_id;
  if v_p.id is null then
    raise exception 'view refused: no such participant' using errcode = 'check_violation';
  end if;
  if v_p.status = 'rejected' then
    raise exception 'view refused: participant rejected' using errcode = 'check_violation';
  end if;
  if v_p.age_group <> 'adult' then
    raise exception 'view refused: adults only' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.consents c where c.participant_id = v_p.id) then
    raise exception 'view refused: no consent' using errcode = 'check_violation';
  end if;
  if v_p.measurements_done_at is null then
    raise exception 'view refused: finish the measurements first' using errcode = 'check_violation';
  end if;
  -- Shape checks here (not as table checks): the checking functions stay private to the database.
  if not private.valid_body_points(new.body_points) then
    raise exception 'view refused: body_points must be shoulders, hips, knees, ankles or heels as {x, y}, no face points'
      using errcode = 'check_violation';
  end if;
  if not private.valid_a4_points(new.a4_points, new.width, new.height) then
    raise exception 'view refused: views_a4_valid: none, or the two ends of the A4 edge inside the frame'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if new.participant_id <> old.participant_id or new.view <> old.view then
      raise exception 'view refused: participant and view are fixed' using errcode = 'check_violation';
    end if;
    if v_p.closed_at is not null then
      raise exception 'view refused: the record is closed' using errcode = 'check_violation';
    end if;
  end if;
  new.collector_id := v_p.collector_id;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function private.check_view() from public, anon, authenticated;
create trigger views_check
  before insert or update on public.views
  for each row execute function private.check_view();

revoke all on public.views from anon, authenticated;
grant select, insert on public.views to authenticated;
grant update (width, height, mask_bytes, photo_bytes, body_points, a4_points, a4_side, pitch, roll, zoom,
              tool, tool_version, mask_meta, head_outline_ok, faces_detected, phone_model, taken_at)
  on public.views to authenticated;
alter table public.views enable row level security;

-- Rows hold no image. Images are never readable by collectors: the Worker has no read route.
create policy views_read on public.views
  for select to authenticated
  using ((collector_id = auth.uid() and public.is_approved()) or public.is_admin());
create policy views_insert_own on public.views
  for insert to authenticated
  with check (
    public.is_approved()
    and exists (select 1 from public.participants p where p.id = participant_id and p.collector_id = auth.uid())
  );
create policy views_update_own on public.views
  for update to authenticated
  using (collector_id = auth.uid() and public.is_approved())
  with check (collector_id = auth.uid() and public.is_approved());

-- ================================================================ Show the participant; Close and save
alter table public.participants
  add column shown_count smallint not null default 0 check (shown_count between 0 and 2),
  add column closed_at timestamptz;
grant update (shown_count, closed_at) on public.participants to authenticated;

-- shown_count only goes up, one at a time, at most 2, never after closing; closed_at is set once,
-- only with all three views, and never cleared.
create or replace function private.guard_show_close()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.shown_count is distinct from old.shown_count then
    if old.closed_at is not null then
      raise exception 'show refused: the record is closed' using errcode = 'check_violation';
    end if;
    if new.shown_count < old.shown_count then
      raise exception 'show refused: the count never goes down' using errcode = 'check_violation';
    end if;
    if new.shown_count > old.shown_count + 1 then
      raise exception 'show refused: one opening at a time' using errcode = 'check_violation';
    end if;
  end if;
  if old.closed_at is not null and new.closed_at is distinct from old.closed_at then
    raise exception 'close refused: the record is already closed' using errcode = 'check_violation';
  end if;
  if new.closed_at is not null and old.closed_at is null then
    if (select count(*) from public.views v where v.participant_id = new.id) < 3 then
      raise exception 'close refused: front, side and back are needed' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_show_close() from public, anon, authenticated;
create trigger participants_guard_show_close
  before update of shown_count, closed_at on public.participants
  for each row execute function private.guard_show_close();

-- ---------------------------------------------------------------- the collector's own list: + views
drop function public.my_participants(boolean);
create function public.my_participants(p_practice boolean)
returns table (
  id uuid, practice_no int, age_group text, status text, receipt_code text,
  created_at timestamptz, has_consent boolean, sex text, age_range text, measured boolean, intimate_ok boolean,
  weight_ok boolean, photos_done boolean, views_done int, shown_count smallint, closed boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.practice_no, p.age_group, p.status, p.receipt_code, p.created_at,
         exists (select 1 from public.consents c where c.participant_id = p.id),
         p.sex, p.age_range, p.measurements_done_at is not null, p.intimate_ok, p.weight_ok,
         p.photos_done_at is not null,
         (select count(*)::int from public.views v where v.participant_id = p.id),
         p.shown_count, p.closed_at is not null
  from public.participants p
  where p.collector_id = auth.uid() and public.is_approved() and p.is_practice = p_practice
  order by p.created_at desc;
$$;
revoke execute on function public.my_participants(boolean) from public, anon;
grant execute on function public.my_participants(boolean) to authenticated;

-- ---------------------------------------------------------------- exports: include the new columns
drop view public.real_participants;
create view public.real_participants
with (security_invoker = true) as
  select * from public.participants where not is_practice;
revoke all on public.real_participants from anon, authenticated;
grant select on public.real_participants to authenticated;
