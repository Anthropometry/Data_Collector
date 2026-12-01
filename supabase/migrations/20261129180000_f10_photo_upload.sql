-- F10 Practice Set 2: photos chosen from the gallery (specs/F10-photo-upload.md).
-- A view now says where it came from: the in-app camera, or a photo chosen from the gallery during
-- the visit (checked and face-hidden on the phone exactly like the camera). Gallery photos have no
-- zoom and no tilt reading, and carry the photo's date: its own date ('file'), or, when the photo has
-- none (as after WhatsApp), the time it was chosen in the app ('chosen'; Ryan, 29 Nov).
-- The order rule is unchanged: a view still needs consent and finished measurements.

alter table public.views
  add column source text not null default 'camera' check (source in ('camera', 'upload')),
  add column photo_taken_at timestamptz,
  add column photo_date_source text check (photo_date_source is null or photo_date_source in ('file', 'chosen')),
  alter column zoom drop not null;

alter table public.views add constraint views_source_fields check (
  (source = 'camera' and zoom is not null and photo_taken_at is null and photo_date_source is null)
  or (source = 'upload' and photo_taken_at is not null and photo_date_source is not null)
);

grant update (source, photo_taken_at, photo_date_source) on public.views to authenticated;

-- A gallery photo with its own date must be from this visit: not before the participant's record was
-- started (consent), not in the future. Five minutes' slack for phone clocks.
create or replace function private.check_view_photo_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_started timestamptz;
begin
  if new.source <> 'upload' then
    return new;
  end if;
  if new.photo_taken_at > now() + interval '5 minutes' then
    raise exception 'view refused: the photo date is in the future' using errcode = 'check_violation';
  end if;
  if new.photo_date_source = 'file' then
    select p.created_at into v_started from public.participants p where p.id = new.participant_id;
    if v_started is not null and new.photo_taken_at < v_started - interval '5 minutes' then
      raise exception 'view refused: the photo was taken before the consent' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.check_view_photo_date() from public, anon, authenticated;
create trigger views_check_photo_date
  before insert or update on public.views
  for each row execute function private.check_view_photo_date();
