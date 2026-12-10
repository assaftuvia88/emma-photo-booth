-- =====================================================================
--  Digital Photo Booth & Event Album — iPad-native edition
--  supabase/schema.sql — the ONE database file of this project.
--
--  Supabase → SQL Editor → paste the whole file → Run.
--  Idempotent: safe to re-run at any time, and it upgrades every earlier
--  version of this schema in place (Sony/printer edition, the old
--  supabase/migrations file, a legacy booth_config.admin_pin column).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. booth_config  (single active row, id = 1)
-- ---------------------------------------------------------------------
create table if not exists public.booth_config (
  id                  int primary key default 1 check (id = 1),
  event_title         text    not null default 'יום הולדת שמח אמה!',
  event_subtitle      text    not null default '',
  layout_mode         text    not null default 'collage_2x2'
                      check (layout_mode in ('single','polaroid','strip_3','collage_2x2')),
  aspect_ratio        text    not null default '3:2'
                      check (aspect_ratio in ('3:2','2:3','4:5','1:1','9:16')),
  frame_style         text    not null default 'double_gold'
                      check (frame_style in ('none','clean_border','double_gold','confetti','custom_png')),
  custom_overlay_url  text,
  bg_color            text    not null default '#FDF4F8',
  accent_color        text    not null default '#D4AF37',
  banner_bg_color     text    not null default '#FFFCF5',
  text_color          text    not null default '#B98C1E',
  font_family         text    not null default 'Heebo'
                      check (font_family in ('Heebo','Rubik','Varela Round','Secular One')),
  font_size           int     not null default 56  check (font_size between 12 and 200),
  border_width        int     not null default 36  check (border_width between 0 and 300),
  photo_gap           int     not null default 24  check (photo_gap between 0 and 200),
  corner_radius       int     not null default 16  check (corner_radius between 0 and 300),
  prompts             jsonb   not null default
                      '["חייכו גדול! 😁","פרצוף מצחיק! 🤪","כולם מתחבקים! 🤗","פוזה של כוכבים! ⭐"]'::jsonb
                      check (jsonb_typeof(prompts) = 'array'),
  countdown_seconds   int     not null default 3  check (countdown_seconds between 1 and 10),
  auto_reset_seconds  int     not null default 25 check (auto_reset_seconds between 5 and 600),
  enable_gif          boolean not null default true,
  -- designs the guest may choose from at the booth (layout_mode = default / first)
  enabled_layouts     jsonb   not null default '["collage_2x2"]'::jsonb,
  -- per-design visual overrides: { "polaroid": { "aspect_ratio": "4:5", "bg_color": "#FAF7F0", ... }, ... }
  layout_templates    jsonb   not null default '{}'::jsonb,
  -- handwriting font used for blessings written on polaroids and in the album book
  blessing_font       text    not null default 'Gveret Levin',
  -- flip-book album cover: { style, title, subtitle, image_url, bg_color, text_color, accent_color, font_family, back_text }
  album_cover         jsonb   not null default '{}'::jsonb,
  updated_at          timestamptz not null default now()
);

-- If you ran the earlier (Sony + printer) version of this migration, upgrade it in place:
alter table public.booth_config add column if not exists countdown_seconds int not null default 3
  check (countdown_seconds between 1 and 10);
alter table public.booth_config drop column if exists print_mode;
alter table public.booth_config add column if not exists enabled_layouts  jsonb not null default '["collage_2x2"]'::jsonb;
alter table public.booth_config add column if not exists layout_templates jsonb not null default '{}'::jsonb;
alter table public.booth_config add column if not exists blessing_font    text  not null default 'Gveret Levin';
alter table public.booth_config add column if not exists album_cover      jsonb not null default '{}'::jsonb;

alter table public.booth_config drop constraint if exists booth_config_enabled_layouts_check;
alter table public.booth_config add constraint booth_config_enabled_layouts_check check (
  jsonb_typeof(enabled_layouts) = 'array' and jsonb_array_length(enabled_layouts) between 1 and 4
  and enabled_layouts <@ '["single","polaroid","strip_3","collage_2x2"]'::jsonb);
alter table public.booth_config drop constraint if exists booth_config_layout_templates_check;
alter table public.booth_config add constraint booth_config_layout_templates_check check (jsonb_typeof(layout_templates) = 'object');
alter table public.booth_config drop constraint if exists booth_config_album_cover_check;
alter table public.booth_config add constraint booth_config_album_cover_check check (jsonb_typeof(album_cover) = 'object');

-- SECURITY NOTE: the admin PIN lives in its own locked table, not in booth_config.
-- booth_config is readable with the public anon key and broadcast over Realtime,
-- so a PIN stored there would be visible to every guest.
create table if not exists public.booth_secrets (
  id         int primary key default 1 check (id = 1),
  admin_pin  text not null default '1234',
  updated_at timestamptz not null default now()
);

insert into public.booth_config  (id) values (1) on conflict (id) do nothing;
insert into public.booth_secrets (id) values (1) on conflict (id) do nothing;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;

-- Upgrade: very old installs kept the PIN in booth_config.admin_pin, which is public + broadcast
-- over Realtime. Move a customised value into booth_secrets (only while booth_secrets still holds
-- the default '1234', so a PIN changed later is never overwritten), then drop the public column.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'booth_config' and column_name = 'admin_pin') then
    execute $q$
      update public.booth_secrets s
         set admin_pin = c.admin_pin::text
        from public.booth_config c
       where s.id = 1 and c.id = 1 and s.admin_pin = '1234'
         and c.admin_pin is not null and c.admin_pin::text <> ''
    $q$;
    alter table public.booth_config drop column admin_pin;
  end if;
end $$;

drop trigger if exists trg_booth_config_touch on public.booth_config;
create trigger trg_booth_config_touch before update on public.booth_config
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_booth_secrets_touch on public.booth_secrets;
create trigger trg_booth_secrets_touch before update on public.booth_secrets
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 2. photo_sessions  (inserted by the iPad after its uploads finish)
-- ---------------------------------------------------------------------
create table if not exists public.photo_sessions (
  id               text primary key check (id ~ '^[A-Za-z0-9_-]{8}$'),
  final_image_url  text not null,
  gif_url          text,
  raw_photo_urls   jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(raw_photo_urls) = 'array' and jsonb_array_length(raw_photo_urls) <= 4),
  guest_message    text check (guest_message is null or char_length(guest_message) <= 280),
  -- which design the guest chose + a snapshot of its template (so /p can re-render a polaroid with the blessing)
  layout_mode      text check (layout_mode is null or layout_mode in ('single','polaroid','strip_3','collage_2x2')),
  template         jsonb,
  -- polaroid with the guest's blessing written on it (rendered in the browser)
  blessing_image_url text,
  created_at       timestamptz not null default now()
);

-- upgrade path from the earlier version
alter table public.photo_sessions drop column if exists print_requested;
alter table public.photo_sessions drop column if exists printed;
alter table public.photo_sessions drop column if exists status;
alter table public.photo_sessions drop column if exists expected_shots;
alter table public.photo_sessions add column if not exists layout_mode text
  check (layout_mode is null or layout_mode in ('single','polaroid','strip_3','collage_2x2'));
alter table public.photo_sessions add column if not exists template jsonb;
alter table public.photo_sessions add column if not exists blessing_image_url text;

create index if not exists photo_sessions_created_idx on public.photo_sessions (created_at desc);

-- template snapshot: null or a small JSON object (it is written by anon, so cap its size).
-- NOT VALID first so an odd legacy row can never break the upgrade; then validate when possible.
alter table public.photo_sessions drop constraint if exists photo_sessions_template_check;
alter table public.photo_sessions add constraint photo_sessions_template_check check (
  template is null or (jsonb_typeof(template) = 'object' and pg_column_size(template) < 16384)) not valid;
do $$
begin
  alter table public.photo_sessions validate constraint photo_sessions_template_check;
exception when check_violation then
  raise notice 'photo_sessions.template: legacy rows violate the size/type check; enforced for new rows only';
end $$;

-- ---------------------------------------------------------------------
-- URL helpers for the RLS policies below.
-- is_own_media(url, sid, file_re): true only for
--   https://<host>/storage/v1/object/public/booth-media/sessions/<sid>/<file matching file_re>
-- with an anchored regex (no LIKE wildcards, no query string, no other scheme/folder).
-- sid is validated first so it can never inject regex syntax.
-- The host is not pinned (SQL cannot know the project URL): accepted risk, see docs/ARCHITECTURE.md D5.
-- ---------------------------------------------------------------------
create or replace function public.is_own_media(url text, sid text, file_re text)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select coalesce(
    sid ~ '^[A-Za-z0-9_-]{8}$'
    and url ~ ('^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/storage/v1/object/public/booth-media/sessions/'
               || sid || '/(' || file_re || ')$'),
    false)
$$;

-- every element of raw_photo_urls must be a string URL of this session's own raw_[1-4].jpg
create or replace function public.own_raw_urls(urls jsonb, sid text)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select case
    when urls is null or jsonb_typeof(urls) <> 'array' then false
    else not exists (
      select 1 from jsonb_array_elements(urls) e
       where jsonb_typeof(e) <> 'string'
          or not public.is_own_media(e #>> '{}', sid, 'raw_[1-4]\.jpg'))
  end
$$;

-- ---------------------------------------------------------------------
-- 3. Row Level Security
--    anon (iPad + guests): SELECT config/sessions, INSERT sessions,
--    UPDATE only guest_message + blessing_image_url (which must point into the session's own folder).
--    service_role (Next.js /api/admin/* after PIN check): UPDATE config, DELETE sessions.
-- ---------------------------------------------------------------------
alter table public.booth_config   enable row level security;
alter table public.booth_secrets  enable row level security;
alter table public.photo_sessions enable row level security;

drop policy if exists "config readable by everyone" on public.booth_config;
create policy "config readable by everyone" on public.booth_config
  for select to anon, authenticated using (true);

drop policy if exists "sessions readable by everyone" on public.photo_sessions;
create policy "sessions readable by everyone" on public.photo_sessions
  for select to anon, authenticated using (true);

drop policy if exists "guests may add blessing / request print" on public.photo_sessions;
drop policy if exists "guests may add blessing" on public.photo_sessions;
create policy "guests may add blessing" on public.photo_sessions
  for update to anon, authenticated using (true)
  with check (
    blessing_image_url is null
    or public.is_own_media(blessing_image_url, id, 'blessing_[0-9]{10,14}\.jpg')
  );

-- the booth may only insert rows whose media all live in the row's own sessions/<id>/ folder
drop policy if exists "booth inserts sessions" on public.photo_sessions;
create policy "booth inserts sessions" on public.photo_sessions
  for insert to anon, authenticated
  with check (
    public.is_own_media(final_image_url, id, 'final\.jpg')
    and (gif_url is null or public.is_own_media(gif_url, id, 'anim\.gif'))
    and public.own_raw_urls(raw_photo_urls, id)
    and guest_message is null
    and blessing_image_url is null
    and (template is null or (jsonb_typeof(template) = 'object' and pg_column_size(template) < 16384))
  );

-- column-level privileges. Start from zero (Supabase's default privileges grant ALL, incl. TRUNCATE,
-- which RLS does not cover), then grant back exactly what the browser needs.
revoke all on public.booth_secrets  from anon, authenticated;
revoke all on public.booth_config   from anon, authenticated;
revoke all on public.photo_sessions from anon, authenticated;
grant  select on public.booth_config, public.photo_sessions to anon, authenticated;
grant  insert (id, final_image_url, gif_url, raw_photo_urls, layout_mode, template) on public.photo_sessions to anon, authenticated;
grant  update (guest_message, blessing_image_url) on public.photo_sessions to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Realtime (postgres_changes). The /remote → /booth trigger uses Realtime Broadcast,
--    which needs no table.
-- ---------------------------------------------------------------------
do $$
begin
  begin alter publication supabase_realtime add table public.booth_config;
  exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.photo_sessions;
  exception when duplicate_object then null; end;
end $$;

-- ---------------------------------------------------------------------
-- 5. Public Storage bucket `booth-media`
--    Read: public URLs. Write (anon): new files only, only these exact paths:
--      sessions/<8-char id>/final.jpg | anim.gif | raw_1..4.jpg | blessing_<unix ms>.jpg
--    No overwrite (no UPDATE policy) and no delete (admin deletes via service role).
--    Custom PNG overlays and album cover images are uploaded by /api/admin/upload (service role).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('booth-media', 'booth-media', true, 26214400,
        array['image/jpeg','image/png','image/gif'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "booth uploads session media" on storage.objects;
create policy "booth uploads session media" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'booth-media'
    and name ~ '^sessions/[A-Za-z0-9_-]{8}/(final\.jpg|anim\.gif|raw_[1-4]\.jpg|blessing_[0-9]{10,14}\.jpg)$'
  );

-- ---------------------------------------------------------------------
-- 6. Camera queue (guests scan a QR → join a line on their phone → when it is their turn
--    the phone becomes the shutter button → the result opens on their phone).
--    The line is decided ONLY by the SECURITY DEFINER functions below; each guest proves who
--    they are with a secret token that lives in a table nobody can read.
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists queue_enabled      boolean not null default false;
alter table public.booth_config add column if not exists queue_turn_seconds int     not null default 60;
alter table public.booth_config drop constraint if exists booth_config_queue_turn_check;
alter table public.booth_config add constraint booth_config_queue_turn_check check (queue_turn_seconds between 15 and 300);

create table if not exists public.booth_queue (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null default '' check (char_length(name) <= 40),
  status              text not null default 'waiting'
                      check (status in ('waiting','active','shooting','done','skipped','left')),
  layout_mode         text check (layout_mode is null or layout_mode in ('single','polaroid','strip_3','collage_2x2')),
  session_id          text references public.photo_sessions(id) on delete set null,
  created_at          timestamptz not null default now(),
  activated_at        timestamptz,
  turn_expires_at     timestamptz,
  shooting_started_at timestamptz,
  finished_at         timestamptz
);
create index if not exists booth_queue_status_idx on public.booth_queue (status, created_at);

create table if not exists public.booth_queue_tokens (
  entry_id uuid primary key references public.booth_queue(id) on delete cascade,
  token    uuid not null unique default gen_random_uuid()
);

alter table public.booth_queue        enable row level security;
alter table public.booth_queue_tokens enable row level security;
drop policy if exists "queue readable by everyone" on public.booth_queue;
create policy "queue readable by everyone" on public.booth_queue for select to anon, authenticated using (true);
revoke all on public.booth_queue        from anon, authenticated;
revoke all on public.booth_queue_tokens from anon, authenticated;
-- column-level SELECT only (= lib/queue.ts QUEUE_COLUMNS). Realtime postgres_changes drops every
-- column the role cannot select, so private columns (pending_message, §8) never leave the database.
grant  select (id, name, status, layout_mode, session_id, created_at, activated_at, turn_expires_at, shooting_started_at)
  on public.booth_queue to anon, authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.booth_queue;
  exception when duplicate_object then null; end;
end $$;

-- Advances the line. Called by every queue function (phones poll it, the booth heartbeats it),
-- so no cron is needed. Serialised with an advisory lock.
create or replace function public.queue_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean; v_turn int; v_grace int; v_last timestamptz; v_next uuid;
begin
  perform pg_advisory_xact_lock(724001);
  -- the next guest is called only after the tablet has shown the result for the full admin-set time
  select queue_enabled, queue_turn_seconds, auto_reset_seconds + 3
    into v_enabled, v_turn, v_grace from public.booth_config where id = 1;

  -- a turn nobody pressed, or a shoot the booth never reported back (offline) → free the camera
  update public.booth_queue set status = 'skipped', finished_at = now()
   where (status = 'active'   and turn_expires_at < now())
      or (status = 'shooting' and shooting_started_at < now() - interval '3 minutes');

  if exists (select 1 from public.booth_queue where status in ('active','shooting')) then return; end if;
  if not coalesce(v_enabled, false) then return; end if;

  -- leave the previous result (and its QR) on the iPad for a few seconds before calling the next guest
  select max(finished_at) into v_last from public.booth_queue where status = 'done';
  if v_last is not null and v_last > now() - make_interval(secs => coalesce(v_grace, 15)) then return; end if;

  select id into v_next from public.booth_queue where status = 'waiting' order by created_at limit 1;
  if v_next is null then return; end if;
  update public.booth_queue
     set status = 'active', activated_at = now(), turn_expires_at = now() + make_interval(secs => v_turn)
   where id = v_next;
end $$;

create or replace function public.queue_join(p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_token uuid;
begin
  if not coalesce((select queue_enabled from public.booth_config where id = 1), false) then
    raise exception 'queue_closed' using errcode = 'P0001';
  end if;
  if (select count(*) from public.booth_queue where status = 'waiting') >= 150 then
    raise exception 'queue_full' using errcode = 'P0001';
  end if;
  insert into public.booth_queue (name) values (left(btrim(coalesce(p_name, '')), 40)) returning id into v_entry;
  insert into public.booth_queue_tokens (entry_id) values (v_entry) returning token into v_token;
  perform public.queue_tick();
  return json_build_object('entry_id', v_entry, 'token', v_token);
end $$;

create or replace function public.queue_status(p_token uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_ahead int; v_busy boolean; v_current text;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found then return json_build_object('status', 'unknown'); end if;
  select count(*) into v_ahead from public.booth_queue where status = 'waiting' and created_at < e.created_at;
  select exists (select 1 from public.booth_queue where status in ('active','shooting') and id <> e.id) into v_busy;
  select name into v_current from public.booth_queue where status in ('active','shooting') order by activated_at desc limit 1;
  return json_build_object(
    'entry_id', e.id, 'status', e.status, 'name', e.name,
    'ahead', v_ahead + case when v_busy and e.status = 'waiting' then 1 else 0 end,
    'turn_expires_at', e.turn_expires_at, 'session_id', e.session_id,
    'current_name', v_current, 'server_now', now());
end $$;

create or replace function public.queue_leave(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.booth_queue q set status = 'left', finished_at = now()
    from public.booth_queue_tokens k
   where k.entry_id = q.id and k.token = p_token and q.status in ('waiting','active');
  perform public.queue_tick();
end $$;

-- the guest presses "shoot" on their phone. Only the holder of the active turn can do this;
-- the booth starts the session when it sees this row switch to 'shooting' over Realtime.
create or replace function public.queue_claim(p_token uuid, p_layout text) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_layouts jsonb; v_layout text;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found or e.status <> 'active' then
    raise exception 'not_your_turn' using errcode = 'P0001';
  end if;
  select enabled_layouts into v_layouts from public.booth_config where id = 1;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout else v_layouts ->> 0 end;
  update public.booth_queue set status = 'shooting', shooting_started_at = now(), layout_mode = v_layout
   where id = e.id;
  return json_build_object('entry_id', e.id, 'layout', v_layout);
end $$;

-- the booth reports that the session of this turn was saved; the guest's phone then opens it
create or replace function public.queue_finish(p_entry uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.booth_queue q set status = 'done', session_id = p_session, finished_at = now()
   where q.id = p_entry and q.status = 'shooting'
     and exists (select 1 from public.photo_sessions s
                  where s.id = p_session and s.created_at >= q.shooting_started_at - interval '5 seconds');
  perform public.queue_tick();
end $$;

revoke all on function public.queue_tick()                 from public;
revoke all on function public.queue_join(text)             from public;
revoke all on function public.queue_status(uuid)           from public;
revoke all on function public.queue_leave(uuid)            from public;
revoke all on function public.queue_claim(uuid, text)      from public;
revoke all on function public.queue_finish(uuid, text)     from public;
grant execute on function public.queue_tick()              to anon, authenticated;
grant execute on function public.queue_join(text)          to anon, authenticated;
grant execute on function public.queue_status(uuid)        to anon, authenticated;
grant execute on function public.queue_leave(uuid)         to anon, authenticated;
grant execute on function public.queue_claim(uuid, text)   to anon, authenticated;
grant execute on function public.queue_finish(uuid, text)  to anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. Birthday child's name + prompt bank + named queue entries
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists celebrant_name text not null default 'אמה';
alter table public.booth_config drop constraint if exists booth_config_celebrant_name_check;
alter table public.booth_config add constraint booth_config_celebrant_name_check check (char_length(celebrant_name) between 1 and 40);

-- prompts is now a BANK (each session draws different ones); upgrade the old fixed 4-prompt default
alter table public.booth_config alter column prompts set default '["חיוך הכי גדול שיש! 😁", "פרצוף מפחיד! 👻", "צוחקים בקול! 😂", "פרצוף מופתע! 😲", "כולם מתחבקים! 🤗", "פוזה של כוכבי קולנוע! 🌟", "פרצוף של אריה! 🦁", "נשיקה לאוויר! 😘", "עושים פרצוף עצוב 😢", "מצביעים על החוגגת! 👉", "ידיים למעלה, חוגגים! 🙌", "פרצוף מטורף! 🤪", "פוזה של דוגמנים 💃", "עושים לב עם הידיים 🫶", "פרצוף כועס! 😠", "כולם קופצים! 🦘", "מחזיקים עוגה דמיונית 🎂", "פרצוף של חתול 🐱", "לשון בחוץ! 😛", "עיניים עצומות... ופוקחים! 👀", "פוזה של גיבורי על 🦸", "סלפי של חברים הכי טובים 🤳", "מעמידים פנים שישנים 😴", "פרצוף של מדען מטורף 🧪", "כולם עושים V ✌️", "פרצוף מצחיק עם הלחיים 🐡", "פוזה של רוקנרול 🎸", "מחיאות כפיים לחוגגת! 👏", "מסתכלים למעלה, מופתעים ☝️", "פרצוף של בייבי 👶", "רוקדים! 🕺", "פוזה של מלכה ונסיכים 👑"]'::jsonb;
update public.booth_config set prompts = '["חיוך הכי גדול שיש! 😁", "פרצוף מפחיד! 👻", "צוחקים בקול! 😂", "פרצוף מופתע! 😲", "כולם מתחבקים! 🤗", "פוזה של כוכבי קולנוע! 🌟", "פרצוף של אריה! 🦁", "נשיקה לאוויר! 😘", "עושים פרצוף עצוב 😢", "מצביעים על החוגגת! 👉", "ידיים למעלה, חוגגים! 🙌", "פרצוף מטורף! 🤪", "פוזה של דוגמנים 💃", "עושים לב עם הידיים 🫶", "פרצוף כועס! 😠", "כולם קופצים! 🦘", "מחזיקים עוגה דמיונית 🎂", "פרצוף של חתול 🐱", "לשון בחוץ! 😛", "עיניים עצומות... ופוקחים! 👀", "פוזה של גיבורי על 🦸", "סלפי של חברים הכי טובים 🤳", "מעמידים פנים שישנים 😴", "פרצוף של מדען מטורף 🧪", "כולם עושים V ✌️", "פרצוף מצחיק עם הלחיים 🐡", "פוזה של רוקנרול 🎸", "מחיאות כפיים לחוגגת! 👏", "מסתכלים למעלה, מופתעים ☝️", "פרצוף של בייבי 👶", "רוקדים! 🕺", "פוזה של מלכה ונסיכים 👑"]'::jsonb
 where prompts = '["חייכו גדול! 😁","פרצוף מצחיק! 🤪","כולם מתחבקים! 🤗","פוזה של כוכבים! ⭐"]'::jsonb;
alter table public.booth_config drop constraint if exists booth_config_prompts_bank_check;
alter table public.booth_config add constraint booth_config_prompts_bank_check
  check (jsonb_array_length(prompts) between 1 and 80);

-- a name is required to join the line (so everyone sees who is before whom)
create or replace function public.queue_join(p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_token uuid; v_name text := left(btrim(coalesce(p_name, '')), 40);
begin
  if not coalesce((select queue_enabled from public.booth_config where id = 1), false) then
    raise exception 'queue_closed' using errcode = 'P0001';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = 'P0001';
  end if;
  if (select count(*) from public.booth_queue where status = 'waiting') >= 150 then
    raise exception 'queue_full' using errcode = 'P0001';
  end if;
  insert into public.booth_queue (name) values (v_name) returning id into v_entry;
  insert into public.booth_queue_tokens (entry_id) values (v_entry) returning token into v_token;
  perform public.queue_tick();
  return json_build_object('entry_id', v_entry, 'token', v_token);
end $$;
revoke all on function public.queue_join(text) from public;
grant execute on function public.queue_join(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 8. Circus edition: green screen (chroma key) + chosen backdrops, logo text,
--    marquee frame, and a phone-first queue (choose design + backdrop + blessing before the turn)
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists logo_text          text    not null default 'Emma''s Circus';
alter table public.booth_config add column if not exists chroma_enabled     boolean not null default false;
alter table public.booth_config add column if not exists chroma_key_color   text    not null default '#00B140';
alter table public.booth_config add column if not exists chroma_similarity  real    not null default 0.30;
alter table public.booth_config add column if not exists chroma_smoothness  real    not null default 0.10;
alter table public.booth_config add column if not exists chroma_spill       real    not null default 0.65;
alter table public.booth_config add column if not exists realism            real    not null default 0.60;
alter table public.booth_config add column if not exists backdrops          jsonb   not null default
  '[{"id":"bigtop","name":"בתוך האוהל הגדול","src":"builtin:bigtop"},
    {"id":"curtain","name":"הבמה עם הווילון","src":"builtin:curtain"},
    {"id":"nightfair","name":"יריד בלילה","src":"builtin:nightfair"},
    {"id":"spotlight","name":"זרקורים בזירה","src":"builtin:spotlight"},
    {"id":"poster","name":"פוסטר קרקס וינטג׳","src":"builtin:poster"}]'::jsonb;

alter table public.booth_config drop constraint if exists booth_config_logo_text_check;
alter table public.booth_config add constraint booth_config_logo_text_check check (char_length(logo_text) between 1 and 40);
alter table public.booth_config drop constraint if exists booth_config_chroma_check;
alter table public.booth_config add constraint booth_config_chroma_check check (
  chroma_key_color ~ '^#[0-9A-Fa-f]{6}$'
  and chroma_similarity between 0 and 1 and chroma_smoothness between 0 and 1
  and chroma_spill between 0 and 1 and realism between 0 and 1);
alter table public.booth_config drop constraint if exists booth_config_backdrops_check;
alter table public.booth_config add constraint booth_config_backdrops_check check (
  jsonb_typeof(backdrops) = 'array' and jsonb_array_length(backdrops) <= 24);

-- new built-in frame: marquee light bulbs
alter table public.booth_config drop constraint if exists booth_config_frame_style_check;
alter table public.booth_config add constraint booth_config_frame_style_check check (
  frame_style in ('none','clean_border','double_gold','confetti','custom_png','marquee'));

alter table public.booth_queue add column if not exists backdrop_id     text check (backdrop_id is null or char_length(backdrop_id) <= 60);
alter table public.booth_queue add column if not exists pending_message text check (pending_message is null or char_length(pending_message) <= 280);
-- backdrop_id is public (the iPad previews it); pending_message is a guest's PRIVATE blessing draft:
-- no anon SELECT, read back only by its owner (queue_status + token) and by the booth while shooting (§9).
grant select (backdrop_id) on public.booth_queue to anon, authenticated;

-- Text typed by guests: drop control characters (keeps \n when multiline) and bidi overrides /
-- isolates, which could visually re-order other guests' names in the RTL list; trim; cap the length.
create or replace function public.queue_clean_text(p text, p_max int, p_multiline boolean default false)
returns text language sql immutable parallel safe set search_path = '' as $$
  select left(btrim(regexp_replace(
           regexp_replace(coalesce(p, ''),
             case when p_multiline then '[\x01-\x09\x0B-\x1F\x7F\u200E\u200F\u202A-\u202E\u2066-\u2069]'
                  else '[\x01-\x1F\x7F\u200E\u200F\u202A-\u202E\u2066-\u2069]' end, '', 'g'),
           '\n{3,}', E'\n\n', 'g'), E' \n\t'), p_max)
$$;

-- a backdrop id the admin actually configured, else null
create or replace function public.queue_backdrop_ok(p_backdrop text)
returns text language sql stable set search_path = '' as $$
  select b ->> 'id' from public.booth_config c, jsonb_array_elements(c.backdrops) b
   where c.id = 1 and p_backdrop is not null and b ->> 'id' = p_backdrop limit 1
$$;

-- join with the chosen design + backdrop (the phone asks for them before joining)
drop function if exists public.queue_join(text);
create or replace function public.queue_join(p_name text, p_layout text default null, p_backdrop text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_token uuid; v_name text := public.queue_clean_text(p_name, 40);
        v_layouts jsonb; v_layout text;
begin
  -- same lock as queue_tick: the 150-cap check and the insert cannot race
  perform pg_advisory_xact_lock(724001);
  if not coalesce((select queue_enabled from public.booth_config where id = 1), false) then
    raise exception 'queue_closed' using errcode = 'P0001';
  end if;
  if v_name = '' then raise exception 'name_required' using errcode = 'P0001'; end if;
  if (select count(*) from public.booth_queue where status = 'waiting') >= 150 then
    raise exception 'queue_full' using errcode = 'P0001';
  end if;
  select enabled_layouts into v_layouts from public.booth_config where id = 1;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout else v_layouts ->> 0 end;
  insert into public.booth_queue (name, layout_mode, backdrop_id)
       values (v_name, v_layout, public.queue_backdrop_ok(p_backdrop))
    returning id into v_entry;
  insert into public.booth_queue_tokens (entry_id) values (v_entry) returning token into v_token;
  perform public.queue_tick();
  return json_build_object('entry_id', v_entry, 'token', v_token);
end $$;

-- change design / backdrop, or write the blessing while waiting (any field left null stays as is).
-- A call that changes nothing writes nothing, so it cannot flood Realtime subscribers.
create or replace function public.queue_update(p_token uuid, p_layout text default null, p_backdrop text default null, p_message text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_layouts jsonb; v_layout text; v_backdrop text; v_msg text;
begin
  select enabled_layouts into v_layouts from public.booth_config where id = 1;
  v_layout   := case when p_layout is not null and v_layouts ? p_layout then p_layout end;
  v_backdrop := public.queue_backdrop_ok(p_backdrop);
  v_msg      := nullif(public.queue_clean_text(p_message, 280, true), '');
  update public.booth_queue q set
      layout_mode     = coalesce(v_layout, q.layout_mode),
      backdrop_id     = coalesce(v_backdrop, q.backdrop_id),
      pending_message = case when p_message is null then q.pending_message else v_msg end
    from public.booth_queue_tokens k
   where k.entry_id = q.id and k.token = p_token and q.status in ('waiting','active')
     and (coalesce(v_layout, q.layout_mode), coalesce(v_backdrop, q.backdrop_id),
          case when p_message is null then q.pending_message else v_msg end)
         is distinct from (q.layout_mode, q.backdrop_id, q.pending_message);
end $$;

create or replace function public.queue_status(p_token uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_ahead int; v_busy boolean; v_current text;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found then return json_build_object('status', 'unknown'); end if;
  select count(*) into v_ahead from public.booth_queue where status = 'waiting' and created_at < e.created_at;
  select exists (select 1 from public.booth_queue where status in ('active','shooting') and id <> e.id) into v_busy;
  select name into v_current from public.booth_queue where status in ('active','shooting') order by activated_at desc limit 1;
  return json_build_object(
    'entry_id', e.id, 'status', e.status, 'name', e.name,
    'ahead', v_ahead + case when v_busy and e.status = 'waiting' then 1 else 0 end,
    'turn_expires_at', e.turn_expires_at, 'session_id', e.session_id,
    'current_name', v_current, 'server_now', now(),
    'layout_mode', e.layout_mode, 'backdrop_id', e.backdrop_id, 'pending_message', e.pending_message);
end $$;

-- the shutter: keeps the design chosen at join unless a new one is passed
create or replace function public.queue_claim(p_token uuid, p_layout text) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_layouts jsonb; v_layout text;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found or e.status <> 'active' then
    raise exception 'not_your_turn' using errcode = 'P0001';
  end if;
  select enabled_layouts into v_layouts from public.booth_config where id = 1;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout
                   when e.layout_mode is not null and v_layouts ? e.layout_mode then e.layout_mode
                   else v_layouts ->> 0 end;
  update public.booth_queue set status = 'shooting', shooting_started_at = now(), layout_mode = v_layout
   where id = e.id;
  return json_build_object('entry_id', e.id, 'layout', v_layout);
end $$;

-- finishing also carries the blessing written while waiting over to the photo
create or replace function public.queue_finish(p_entry uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_msg text;
begin
  update public.booth_queue q set status = 'done', session_id = p_session, finished_at = now()
   where q.id = p_entry and q.status = 'shooting'
     and exists (select 1 from public.photo_sessions s
                  where s.id = p_session and s.created_at >= q.shooting_started_at - interval '5 seconds')
  returning pending_message into v_msg;
  if v_msg is not null then
    update public.photo_sessions set guest_message = v_msg where id = p_session and guest_message is null;
  end if;
  perform public.queue_tick();
end $$;

revoke all on function public.queue_join(text, text, text)         from public;
revoke all on function public.queue_update(uuid, text, text, text) from public;
grant execute on function public.queue_join(text, text, text)         to anon, authenticated;
grant execute on function public.queue_update(uuid, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 9. Hardening: private blessing drafts, admin PIN throttle, queue indexes
-- ---------------------------------------------------------------------
-- The booth needs the guest's draft only to write it on the polaroid while shooting; by then it is
-- seconds from being public (queue_finish copies it to photo_sessions.guest_message).
create or replace function public.queue_shooting_message(p_entry uuid) returns text
language sql stable security definer set search_path = '' as $$
  select q.pending_message from public.booth_queue q
   where q.id = p_entry and q.status = 'shooting' and q.shooting_started_at > now() - interval '3 minutes'
$$;

-- Admin PIN attempts are counted in the database (shared by every serverless instance):
-- 10 wrong PINs within 10 minutes lock ALL PIN checks for 5 minutes (~2 guesses/min sustained).
alter table public.booth_secrets add column if not exists failed_attempts int not null default 0;
alter table public.booth_secrets add column if not exists failed_window_start timestamptz;
alter table public.booth_secrets add column if not exists locked_until timestamptz;

-- returns 'ok' | 'bad' | 'locked'. service_role only (called by lib/supabaseAdmin.ts#checkPin).
create or replace function public.admin_check_pin(p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare s public.booth_secrets;
begin
  select * into s from public.booth_secrets where id = 1 for update;
  if not found then raise exception 'booth_secrets row missing'; end if;
  if s.locked_until is not null and s.locked_until > now() then return 'locked'; end if;
  if p_pin is not null and p_pin = s.admin_pin then
    if s.failed_attempts <> 0 or s.locked_until is not null then
      update public.booth_secrets set failed_attempts = 0, failed_window_start = null, locked_until = null where id = 1;
    end if;
    return 'ok';
  end if;
  if s.failed_window_start is null or s.failed_window_start < now() - interval '10 minutes' then
    update public.booth_secrets set failed_attempts = 1, failed_window_start = now(), locked_until = null where id = 1;
  elsif s.failed_attempts + 1 >= 10 then
    update public.booth_secrets set failed_attempts = 0, failed_window_start = null,
           locked_until = now() + interval '5 minutes' where id = 1;
  else
    update public.booth_secrets set failed_attempts = s.failed_attempts + 1 where id = 1;
  end if;
  return 'bad';
end $$;

-- Supabase's default privileges grant EXECUTE on new functions to anon/authenticated directly,
-- so revoking from PUBLIC alone is not enough.
revoke all on function public.admin_check_pin(text)           from public, anon, authenticated;
revoke all on function public.queue_clean_text(text, int, boolean) from public, anon, authenticated;
revoke all on function public.queue_backdrop_ok(text)         from public, anon, authenticated;
revoke all on function public.queue_shooting_message(uuid)    from public;
grant execute on function public.queue_shooting_message(uuid) to anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.admin_check_pin(text) to service_role;
  end if;
end $$;

-- queue_tick: "last finished turn" and photo deletes (FK on delete set null) without full scans
create index if not exists booth_queue_done_idx    on public.booth_queue (finished_at desc) where status = 'done';
create index if not exists booth_queue_session_idx on public.booth_queue (session_id) where session_id is not null;

-- ---------------------------------------------------------------------
-- 10. Keyless admin: every admin action is a PIN-checked RPC, so the site needs only the public
--     (anon) key. Trade-off accepted for a family party: admin image uploads use an open folder
--     policy (files there are shown only after a PIN-checked config save points at them).
-- ---------------------------------------------------------------------
grant execute on function public.admin_check_pin(text) to anon, authenticated;

-- IMPORTANT: a wrong PIN must NOT raise. PostgREST runs each RPC in one transaction, so an
-- exception would roll back admin_check_pin's failed-attempt counter and allow unlimited guessing
-- straight against these RPCs with the public key. Instead they return {"error":"bad_pin"|"pin_locked"}
-- (the transaction commits, the counter sticks). Errors after a correct PIN may still raise.
-- older helper (raised exceptions, which rolled back the wrong-PIN counter): kept but unreachable
do $$ begin
  revoke all on function public.admin_require_pin(text) from public, anon, authenticated;
exception when undefined_function then null; end $$;
create or replace function public.admin_pin_error(p_pin text) returns json
language plpgsql security definer set search_path = '' as $$
declare v text := public.admin_check_pin(p_pin);
begin
  if v = 'ok' then return null; end if;
  return json_build_object('error', case when v = 'locked' then 'pin_locked' else 'bad_pin' end);
end $$;

-- patch = sanitised fields from /api/admin/config; only existing columns (not id/updated_at).
-- One UPDATE for the whole patch (one Realtime event, constraints checked on the final row).
-- Result: the new config row, or {"error": ...}.
create or replace function public.admin_update_config(p_pin text, p_patch jsonb, p_new_pin text default null)
returns json language plpgsql security definer set search_path = '' as $$
declare v_err json; v_set text;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  if p_patch is not null and jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad_patch' using errcode = 'P0001';
  end if;
  if p_new_pin is not null and p_new_pin !~ '^\d{4,12}$' then
    raise exception 'bad_new_pin' using errcode = 'P0001';
  end if;
  select string_agg(format('%1$I = r.%1$I', a.attname), ', ' order by a.attnum) into v_set
    from pg_attribute a
   where a.attrelid = 'public.booth_config'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('id', 'updated_at') and coalesce(p_patch, '{}'::jsonb) ? a.attname;
  if v_set is not null then
    execute format('update public.booth_config c set %s from jsonb_populate_record(null::public.booth_config, $1) r where c.id = 1', v_set)
      using p_patch;
  end if;
  if p_new_pin is not null then
    update public.booth_secrets set admin_pin = p_new_pin where id = 1;
  end if;
  return (select row_to_json(c) from public.booth_config c where c.id = 1);
end $$;

-- the return type changed (void → json): drop the older versions first
-- v1 (returned void, raised on a bad PIN → lockout counter rolled back): no longer reachable.
do $$ begin
  revoke all on function public.admin_queue_action(text, text)   from public, anon, authenticated;
exception when undefined_function then null; end $$;
do $$ begin
  revoke all on function public.admin_delete_session(text, text) from public, anon, authenticated;
exception when undefined_function then null; end $$;

create or replace function public.admin_queue_do(p_pin text, p_action text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_err json;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  if p_action = 'skip' then
    update public.booth_queue set status = 'skipped', finished_at = now() where status in ('active','shooting');
  elsif p_action = 'clear' then
    update public.booth_queue set status = 'left', finished_at = now() where status in ('waiting','active','shooting');
  else
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  perform public.queue_tick();
  return json_build_object('ok', true);
end $$;

-- removes the photo from the album (its files stay in Storage unless the server has the service key)
create or replace function public.admin_session_delete(p_pin text, p_id text) returns json
language plpgsql security definer set search_path = '' as $$
declare v_err json;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  delete from public.photo_sessions where id = p_id;
  return json_build_object('ok', true);
end $$;

revoke all on function public.admin_pin_error(text)                  from public, anon, authenticated;
revoke all on function public.admin_update_config(text, jsonb, text) from public;
revoke all on function public.admin_queue_do(text, text)             from public;
revoke all on function public.admin_session_delete(text, text)       from public;
grant execute on function public.admin_update_config(text, jsonb, text) to anon, authenticated;
grant execute on function public.admin_queue_do(text, text)             to anon, authenticated;
grant execute on function public.admin_session_delete(text, text)       to anon, authenticated;

-- admin image uploads (frames, album covers, green-screen backdrops) with the public key
drop policy if exists "admin uploads design images" on storage.objects;
create policy "admin uploads design images" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'booth-media'
              and name ~ '^(overlays/frame-[0-9]{10,16}\.png|covers/cover-[0-9]{10,16}\.(png|jpg)|backdrops/backdrop-[0-9]{10,16}\.(png|jpg))$');

-- ---------------------------------------------------------------------
-- 11. Screensaver choice (tablet idle screen) + the line under its logo
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists screensaver_style   text not null default 'circus';
alter table public.booth_config add column if not exists screensaver_tagline text not null default '✦ ברוכים הבאים לקרקס ✦';
alter table public.booth_config drop constraint if exists booth_config_screensaver_check;
alter table public.booth_config add constraint booth_config_screensaver_check check (
  screensaver_style in ('circus','balloons','night','slideshow','minimal') and char_length(screensaver_tagline) <= 80);

-- ---------------------------------------------------------------------
-- 12. Editable guest-facing texts (overrides only; web/lib/texts.ts holds the defaults)
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists texts jsonb not null default '{}'::jsonb;
alter table public.booth_config drop constraint if exists booth_config_texts_check;
alter table public.booth_config add constraint booth_config_texts_check check (
  jsonb_typeof(texts) = 'object' and pg_column_size(texts) < 32768);

-- ---------------------------------------------------------------------
-- 13. Uploaded event logo (replaces the text logo when set)
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists logo_image_url text;
drop policy if exists "admin uploads design images" on storage.objects;
create policy "admin uploads design images" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'booth-media'
              and name ~ '^(overlays/frame-[0-9]{10,16}\.png|covers/cover-[0-9]{10,16}\.(png|jpg)|backdrops/backdrop-[0-9]{10,16}\.(png|jpg)|logos/logo-[0-9]{10,16}\.(png|jpg))$');

-- ---------------------------------------------------------------------
-- 14. One booth per turn: a second open booth page (Safari tab + Home Screen app, another device)
--     must never shoot the same turn — that caused double countdowns and jumping instructions.
-- ---------------------------------------------------------------------
alter table public.booth_queue add column if not exists booth_id text;

create or replace function public.queue_lock_booth(p_entry uuid, p_booth text) returns boolean
language sql security definer set search_path = '' as $$
  with u as (
    update public.booth_queue set booth_id = left(p_booth, 40)
     where id = p_entry and status = 'shooting' and (booth_id is null or booth_id = left(p_booth, 40))
    returning 1)
  select exists (select 1 from u)
$$;
revoke all on function public.queue_lock_booth(uuid, text) from public;
grant execute on function public.queue_lock_booth(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 15. "Be at the booth" check: when a turn starts the tablet shows a picture (turn_code 0..7);
--     the phone offers 4 pictures and the shutter only works with the right one. Every miss → a new
--     picture (no eliminating 3 of 4); the 3rd miss of a turn forfeits it (status 'skipped'), so blind
--     guessing from afar fails ~42% of the time and costs the turn. Verified here, not in the browser.
--     Toggle: proximity_check. Accepted risk: queue_turn_code is callable by anyone who knows the
--     (public) entry id, so a guest with dev tools can still read the picture.
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists proximity_check boolean not null default true;
alter table public.booth_queue  add column if not exists turn_code   smallint;
alter table public.booth_queue  add column if not exists code_misses smallint not null default 0;

create or replace function public.queue_set_turn_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    new.turn_code := floor(random() * 8)::smallint;
    new.code_misses := 0;
  end if;
  return new;
end $$;
drop trigger if exists booth_queue_turn_code on public.booth_queue;
create trigger booth_queue_turn_code before insert or update of status on public.booth_queue
  for each row execute function public.queue_set_turn_code();

-- the tablet: which picture to show for the active turn
create or replace function public.queue_turn_code(p_entry uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select q.turn_code from public.booth_queue q where q.id = p_entry and q.status = 'active'
$$;

-- the phone: 4 pictures (the right one + 3 others), stable order for this turn; null = no check
create or replace function public.queue_turn_choices(p_token uuid) returns smallint[]
language sql stable security definer set search_path = '' as $$
  with e as (
    select q.id, q.turn_code from public.booth_queue q
      join public.booth_queue_tokens k on k.entry_id = q.id
     where k.token = p_token and q.status = 'active' and q.turn_code is not null
       and coalesce((select proximity_check from public.booth_config where id = 1), true)),
  others as (
    select c::smallint as c from e, generate_series(0, 7) c
     where c <> e.turn_code order by md5(e.id::text || c || e.turn_code) limit 3),
  pick as (select turn_code as c from e union all select c from others)
  select array_agg(p.c order by md5((select id::text from e) || p.c)) from pick p
$$;

drop function if exists public.queue_claim(uuid, text);
create or replace function public.queue_claim(p_token uuid, p_layout text default null, p_choice smallint default null)
returns json language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_layouts jsonb; v_layout text; v_check boolean;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token for update of q;
  if not found or e.status <> 'active' then
    raise exception 'not_your_turn' using errcode = 'P0001';
  end if;
  select coalesce(proximity_check, true), enabled_layouts into v_check, v_layouts from public.booth_config where id = 1;
  if v_check and e.turn_code is not null and p_choice is null then
    -- the phone did not send a picture (its choices failed to load): no penalty, ask it to reload them
    return json_build_object('error', 'wrong_code', 'reshuffled', true);
  end if;
  if v_check and e.turn_code is not null and p_choice <> e.turn_code then
    -- a miss is recorded (no exception, so the counter is kept): new picture every time; 3rd miss → turn lost
    if e.code_misses + 1 >= 3 then
      update public.booth_queue set status = 'skipped', finished_at = now(), code_misses = e.code_misses + 1 where id = e.id;
      perform public.queue_tick();
      return json_build_object('error', 'too_many_misses', 'reshuffled', false);
    end if;
    update public.booth_queue
       set turn_code = (e.turn_code + 1 + floor(random() * 7)::int) % 8, code_misses = e.code_misses + 1
     where id = e.id;
    return json_build_object('error', 'wrong_code', 'reshuffled', true);
  end if;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout
                   when e.layout_mode is not null and v_layouts ? e.layout_mode then e.layout_mode
                   else v_layouts ->> 0 end;
  update public.booth_queue set status = 'shooting', shooting_started_at = now(), layout_mode = v_layout
   where id = e.id;
  return json_build_object('entry_id', e.id, 'layout', v_layout);
end $$;

revoke all on function public.queue_set_turn_code()                from public, anon, authenticated;
revoke all on function public.queue_turn_code(uuid)                from public;
revoke all on function public.queue_turn_choices(uuid)             from public;
revoke all on function public.queue_claim(uuid, text, smallint)    from public;
grant execute on function public.queue_turn_code(uuid)             to anon, authenticated;
grant execute on function public.queue_turn_choices(uuid)          to anon, authenticated;
grant execute on function public.queue_claim(uuid, text, smallint) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 16. Check-in at the tablet (replaces §15's "pick on the phone"): when the turn starts the PHONE
--     shows one picture; the TABLET shows the guest's name + 2 pictures; tapping the matching one
--     on the tablet checks the guest in and only then the phone's shutter works.
--     1st miss → a new picture; 2nd miss → the turn passes to the next guest.
-- ---------------------------------------------------------------------
alter table public.booth_queue add column if not exists checked_in boolean not null default false;

create or replace function public.queue_set_turn_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and (tg_op = 'INSERT' or old.status is distinct from 'active') then
    new.turn_code := floor(random() * 8)::smallint;
    new.code_misses := 0;
    new.checked_in := false;
  end if;
  return new;
end $$;

-- phone (owner only, by token): the picture to look for + whether the tablet already checked us in
create or replace function public.queue_turn_pic(p_token uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('pic', q.turn_code, 'checked_in', q.checked_in)
    from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id
   where k.token = p_token and q.status = 'active'
     and coalesce((select proximity_check from public.booth_config where id = 1), true)
$$;

-- tablet: two pictures (the right one + one other), stable order for this picture
create or replace function public.queue_checkin_options(p_entry uuid) returns json
language sql stable security definer set search_path = '' as $$
  with e as (
    select q.id, q.turn_code, q.checked_in from public.booth_queue q
     where q.id = p_entry and q.status = 'active' and q.turn_code is not null),
  other as (
    select c::smallint as c from e, generate_series(0, 7) c
     where c <> e.turn_code order by md5(e.id::text || c || e.turn_code) limit 1),
  pick as (select turn_code as c from e union all select c from other)
  select json_build_object(
    'options', (select json_agg(p.c order by md5((select id::text || turn_code from e) || p.c)) from pick p),
    'checked_in', (select checked_in from e))
  where exists (select 1 from e)
$$;

-- tablet: the guest taps a picture
create or replace function public.queue_checkin(p_entry uuid, p_choice smallint) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue;
begin
  select q.* into e from public.booth_queue q where q.id = p_entry for update;
  if not found or e.status <> 'active' then return json_build_object('error', 'not_active'); end if;
  if e.checked_in or p_choice = e.turn_code then
    update public.booth_queue set checked_in = true where id = e.id;
    return json_build_object('ok', true);
  end if;
  if e.code_misses + 1 >= 2 then
    update public.booth_queue set status = 'skipped', finished_at = now(), code_misses = e.code_misses + 1 where id = e.id;
    perform public.queue_tick();
    return json_build_object('error', 'too_many_misses');
  end if;
  update public.booth_queue
     set turn_code = (e.turn_code + 1 + floor(random() * 7)::int) % 8, code_misses = e.code_misses + 1
   where id = e.id;
  return json_build_object('error', 'wrong_code');
end $$;

-- the phone's shutter works only after the tablet check-in (when the check is on)
create or replace function public.queue_claim(p_token uuid, p_layout text default null, p_choice smallint default null)
returns json language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_layouts jsonb; v_layout text; v_check boolean;
begin
  perform public.queue_tick();
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token for update of q;
  if not found or e.status <> 'active' then
    raise exception 'not_your_turn' using errcode = 'P0001';
  end if;
  select coalesce(proximity_check, true), enabled_layouts into v_check, v_layouts from public.booth_config where id = 1;
  if v_check and e.turn_code is not null and not e.checked_in then
    return json_build_object('error', 'not_checked_in');
  end if;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout
                   when e.layout_mode is not null and v_layouts ? e.layout_mode then e.layout_mode
                   else v_layouts ->> 0 end;
  update public.booth_queue set status = 'shooting', shooting_started_at = now(), layout_mode = v_layout
   where id = e.id;
  return json_build_object('entry_id', e.id, 'layout', v_layout);
end $$;

revoke all on function public.queue_turn_pic(uuid)                from public;
revoke all on function public.queue_checkin_options(uuid)         from public;
revoke all on function public.queue_checkin(uuid, smallint)       from public;
grant execute on function public.queue_turn_pic(uuid)             to anon, authenticated;
grant execute on function public.queue_checkin_options(uuid)      to anon, authenticated;
grant execute on function public.queue_checkin(uuid, smallint)    to anon, authenticated;

-- ---------------------------------------------------------------------
-- 17. Design extras: background image behind photos + text box, special photo cuts,
--     decorative blessing frames on the polaroid, more frame decorations
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists bg_image_url   text;
alter table public.booth_config add column if not exists photo_shape    text not null default 'rect';
alter table public.booth_config add column if not exists blessing_frame text not null default 'ticket';
alter table public.booth_config drop constraint if exists booth_config_frame_style_check;
alter table public.booth_config add constraint booth_config_frame_style_check check (
  frame_style in ('none','clean_border','double_gold','confetti','custom_png','marquee','stars','stripes','film'));
alter table public.booth_config drop constraint if exists booth_config_photo_shape_check;
alter table public.booth_config add constraint booth_config_photo_shape_check check (
  photo_shape in ('rect','arch','oval','heart','scallop','stamp','ticket'));
alter table public.booth_config drop constraint if exists booth_config_blessing_frame_check;
alter table public.booth_config add constraint booth_config_blessing_frame_check check (
  blessing_frame in ('none','ticket','scallop','ribbon','gold','hearts','stars'));

-- ---------------------------------------------------------------------
-- 18. Guest restyle: guests may pick their own frame / cut / blessing frame
--     (re-rendered image goes into blessing_image_url, same folder rule as before)
--     and their album page design. Toggle: booth_config.guest_restyle.
-- ---------------------------------------------------------------------
alter table public.booth_config   add column if not exists guest_restyle boolean not null default false;
alter table public.photo_sessions add column if not exists guest_style jsonb;
alter table public.photo_sessions add column if not exists album_style smallint;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'photo_sessions_guest_style_chk') then
    alter table public.photo_sessions add constraint photo_sessions_guest_style_chk
      check (guest_style is null or (jsonb_typeof(guest_style) = 'object' and pg_column_size(guest_style) < 1024));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'photo_sessions_album_style_chk') then
    alter table public.photo_sessions add constraint photo_sessions_album_style_chk
      check (album_style is null or album_style between 0 and 15);
  end if;
end $$;
grant update (guest_style, album_style) on public.photo_sessions to anon, authenticated;

-- ---------------------------------------------------------------------
-- 19. Branding: stamp the uploaded logo on every photo (admin toggle).
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists logo_on_photo boolean not null default true;

-- ---------------------------------------------------------------------
-- 20. Event concepts (themes): princess / jungle / space / ocean frames, screensavers, fonts
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists theme text not null default 'circus';
alter table public.booth_config drop constraint if exists booth_config_theme_check;
alter table public.booth_config add constraint booth_config_theme_check check (theme in ('circus','princess','jungle','space','ocean'));
alter table public.booth_config drop constraint if exists booth_config_frame_style_check;
alter table public.booth_config add constraint booth_config_frame_style_check check (
  frame_style in ('none','clean_border','double_gold','confetti','custom_png','marquee','stars','stripes','film','sparkles','leaves','planets','bubbles'));
alter table public.booth_config drop constraint if exists booth_config_screensaver_check;
alter table public.booth_config add constraint booth_config_screensaver_check check (
  screensaver_style in ('circus','balloons','night','slideshow','minimal','princess','jungle','space','ocean') and char_length(screensaver_tagline) <= 80);
alter table public.booth_config drop constraint if exists booth_config_font_family_check;
alter table public.booth_config add constraint booth_config_font_family_check check (
  font_family in ('Heebo','Rubik','Varela Round','Secular One','Suez One','Karantina','Frank Ruhl Libre'));

-- ---------------------------------------------------------------------
-- 21. Multiple events. booth_config holds one row per event (id + url slug); photo sessions and the queue
--     belong to an event. The first event (id 1, slug 'emma') keeps all existing data. One admin PIN for all.
--     Queue RPCs are scoped by the entry's event (token/entry based) or take p_event explicitly.
-- ---------------------------------------------------------------------
alter table public.booth_config drop constraint if exists booth_config_id_check;
create sequence if not exists public.booth_config_id_seq owned by public.booth_config.id;
do $$ begin perform setval('public.booth_config_id_seq', greatest(coalesce((select max(id) from public.booth_config), 1), 1)); end $$;
alter table public.booth_config alter column id set default nextval('public.booth_config_id_seq');
alter table public.booth_config add column if not exists slug text;
alter table public.booth_config add column if not exists archived boolean not null default false;
alter table public.booth_config add column if not exists created_at timestamptz not null default now();
update public.booth_config set slug = 'emma' where id = 1 and slug is null;
update public.booth_config set slug = 'event-' || id where slug is null;
alter table public.booth_config alter column slug set default 'emma'; -- only the first row (insert of id 1 above) relies on it
alter table public.booth_config alter column slug set not null;
create unique index if not exists booth_config_slug_key on public.booth_config (slug);
alter table public.booth_config drop constraint if exists booth_config_slug_check;
alter table public.booth_config add constraint booth_config_slug_check check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$');

alter table public.photo_sessions add column if not exists event_id int not null default 1 references public.booth_config (id);
alter table public.photo_sessions alter column event_id drop default;
create index if not exists photo_sessions_event_idx on public.photo_sessions (event_id, created_at desc);
alter table public.booth_queue add column if not exists event_id int not null default 1 references public.booth_config (id);
alter table public.booth_queue alter column event_id drop default;
create index if not exists booth_queue_event_idx on public.booth_queue (event_id, status, created_at);

grant insert (event_id) on public.photo_sessions to anon, authenticated;
grant select (event_id) on public.booth_queue to anon, authenticated;

-- ---- queue (per event) ----
create or replace function public.queue_backdrop_ok(p_event int, p_backdrop text) returns text
language sql stable set search_path = '' as $$
  select b ->> 'id' from public.booth_config c, jsonb_array_elements(c.backdrops) b
   where c.id = p_event and p_backdrop is not null and b ->> 'id' = p_backdrop limit 1
$$;

create or replace function public.queue_tick(p_event int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_enabled boolean; v_turn int; v_grace int; v_last timestamptz; v_next uuid;
begin
  perform pg_advisory_xact_lock(724001, p_event);
  select queue_enabled, queue_turn_seconds, auto_reset_seconds + 3
    into v_enabled, v_turn, v_grace from public.booth_config where id = p_event;
  if not found then return; end if;

  update public.booth_queue set status = 'skipped', finished_at = now()
   where event_id = p_event
     and ((status = 'active' and turn_expires_at < now())
       or (status = 'shooting' and shooting_started_at < now() - interval '3 minutes'));

  if exists (select 1 from public.booth_queue where event_id = p_event and status in ('active','shooting')) then return; end if;
  if not coalesce(v_enabled, false) then return; end if;

  select max(finished_at) into v_last from public.booth_queue where event_id = p_event and status = 'done';
  if v_last is not null and v_last > now() - make_interval(secs => coalesce(v_grace, 15)) then return; end if;

  select id into v_next from public.booth_queue where event_id = p_event and status = 'waiting' order by created_at limit 1;
  if v_next is null then return; end if;
  update public.booth_queue
     set status = 'active', activated_at = now(), turn_expires_at = now() + make_interval(secs => v_turn)
   where id = v_next;
end $$;

-- the old global tick (still callable): ticks every active event
create or replace function public.queue_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  for v in select id from public.booth_config where not archived loop perform public.queue_tick(v); end loop;
end $$;

create or replace function public.queue_join(p_event int, p_name text, p_layout text default null, p_backdrop text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_token uuid; v_name text := public.queue_clean_text(p_name, 40);
        v_layouts jsonb; v_layout text; v_enabled boolean;
begin
  perform pg_advisory_xact_lock(724001, p_event);
  select queue_enabled, enabled_layouts into v_enabled, v_layouts from public.booth_config where id = p_event and not archived;
  if not coalesce(v_enabled, false) then raise exception 'queue_closed' using errcode = 'P0001'; end if;
  if v_name = '' then raise exception 'name_required' using errcode = 'P0001'; end if;
  if (select count(*) from public.booth_queue where event_id = p_event and status = 'waiting') >= 150 then
    raise exception 'queue_full' using errcode = 'P0001';
  end if;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout else v_layouts ->> 0 end;
  insert into public.booth_queue (event_id, name, layout_mode, backdrop_id)
       values (p_event, v_name, v_layout, public.queue_backdrop_ok(p_event, p_backdrop))
    returning id into v_entry;
  insert into public.booth_queue_tokens (entry_id) values (v_entry) returning token into v_token;
  perform public.queue_tick(p_event);
  return json_build_object('entry_id', v_entry, 'token', v_token);
end $$;

create or replace function public.queue_status(p_token uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_ahead int; v_busy boolean; v_current text;
begin
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found then return json_build_object('status', 'unknown'); end if;
  perform public.queue_tick(e.event_id);
  select q.* into e from public.booth_queue q where q.id = e.id;
  select count(*) into v_ahead from public.booth_queue where event_id = e.event_id and status = 'waiting' and created_at < e.created_at;
  select exists (select 1 from public.booth_queue where event_id = e.event_id and status in ('active','shooting') and id <> e.id) into v_busy;
  select name into v_current from public.booth_queue where event_id = e.event_id and status in ('active','shooting') order by activated_at desc limit 1;
  return json_build_object(
    'entry_id', e.id, 'status', e.status, 'name', e.name, 'event_id', e.event_id,
    'ahead', v_ahead + case when v_busy and e.status = 'waiting' then 1 else 0 end,
    'turn_expires_at', e.turn_expires_at, 'session_id', e.session_id,
    'current_name', v_current, 'server_now', now(),
    'layout_mode', e.layout_mode, 'backdrop_id', e.backdrop_id, 'pending_message', e.pending_message);
end $$;

create or replace function public.queue_leave(p_token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_event int;
begin
  update public.booth_queue q set status = 'left', finished_at = now()
    from public.booth_queue_tokens k
   where k.entry_id = q.id and k.token = p_token and q.status in ('waiting','active')
  returning q.event_id into v_event;
  if v_event is not null then perform public.queue_tick(v_event); end if;
end $$;

create or replace function public.queue_update(p_token uuid, p_layout text default null, p_backdrop text default null, p_message text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_event int; v_layouts jsonb; v_layout text; v_backdrop text; v_msg text;
begin
  select q.event_id into v_event from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if v_event is null then return; end if;
  select enabled_layouts into v_layouts from public.booth_config where id = v_event;
  v_layout   := case when p_layout is not null and v_layouts ? p_layout then p_layout end;
  v_backdrop := public.queue_backdrop_ok(v_event, p_backdrop);
  v_msg      := nullif(public.queue_clean_text(p_message, 280, true), '');
  update public.booth_queue q set
      layout_mode     = coalesce(v_layout, q.layout_mode),
      backdrop_id     = coalesce(v_backdrop, q.backdrop_id),
      pending_message = case when p_message is null then q.pending_message else v_msg end
    from public.booth_queue_tokens k
   where k.entry_id = q.id and k.token = p_token and q.status in ('waiting','active')
     and (coalesce(v_layout, q.layout_mode), coalesce(v_backdrop, q.backdrop_id),
          case when p_message is null then q.pending_message else v_msg end)
         is distinct from (q.layout_mode, q.backdrop_id, q.pending_message);
end $$;

create or replace function public.queue_claim(p_token uuid, p_layout text default null, p_choice smallint default null)
returns json language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_layouts jsonb; v_layout text; v_check boolean; v_event int;
begin
  select q.event_id into v_event from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if v_event is not null then perform public.queue_tick(v_event); end if;
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token for update of q;
  if not found or e.status <> 'active' then
    raise exception 'not_your_turn' using errcode = 'P0001';
  end if;
  select coalesce(proximity_check, true), enabled_layouts into v_check, v_layouts from public.booth_config where id = e.event_id;
  if v_check and e.turn_code is not null and not e.checked_in then
    return json_build_object('error', 'not_checked_in');
  end if;
  v_layout := case when p_layout is not null and v_layouts ? p_layout then p_layout
                   when e.layout_mode is not null and v_layouts ? e.layout_mode then e.layout_mode
                   else v_layouts ->> 0 end;
  update public.booth_queue set status = 'shooting', shooting_started_at = now(), layout_mode = v_layout
   where id = e.id;
  return json_build_object('entry_id', e.id, 'layout', v_layout);
end $$;

create or replace function public.queue_finish(p_entry uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_msg text; v_event int;
begin
  update public.booth_queue q set status = 'done', session_id = p_session, finished_at = now()
   where q.id = p_entry and q.status = 'shooting'
     and exists (select 1 from public.photo_sessions s
                  where s.id = p_session and s.event_id = q.event_id and s.created_at >= q.shooting_started_at - interval '5 seconds')
  returning pending_message, event_id into v_msg, v_event;
  if v_msg is not null then
    update public.photo_sessions set guest_message = v_msg where id = p_session and guest_message is null;
  end if;
  if v_event is null then select event_id into v_event from public.booth_queue where id = p_entry; end if;
  if v_event is not null then perform public.queue_tick(v_event); end if;
end $$;

create or replace function public.queue_checkin(p_entry uuid, p_choice smallint) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue;
begin
  select q.* into e from public.booth_queue q where q.id = p_entry for update;
  if not found or e.status <> 'active' then return json_build_object('error', 'not_active'); end if;
  if e.checked_in or p_choice = e.turn_code then
    update public.booth_queue set checked_in = true where id = e.id;
    return json_build_object('ok', true);
  end if;
  if e.code_misses + 1 >= 2 then
    update public.booth_queue set status = 'skipped', finished_at = now(), code_misses = e.code_misses + 1 where id = e.id;
    perform public.queue_tick(e.event_id);
    return json_build_object('error', 'too_many_misses');
  end if;
  update public.booth_queue
     set turn_code = (e.turn_code + 1 + floor(random() * 7)::int) % 8, code_misses = e.code_misses + 1
   where id = e.id;
  return json_build_object('error', 'wrong_code');
end $$;

create or replace function public.queue_turn_choices(p_token uuid) returns smallint[]
language sql stable security definer set search_path = '' as $$
  with e as (
    select q.id, q.turn_code from public.booth_queue q
      join public.booth_queue_tokens k on k.entry_id = q.id
     where k.token = p_token and q.status = 'active' and q.turn_code is not null
       and coalesce((select proximity_check from public.booth_config c where c.id = q.event_id), true)),
  others as (
    select c::smallint as c from e, generate_series(0, 7) c
     where c <> e.turn_code order by md5(e.id::text || c || e.turn_code) limit 3),
  pick as (select turn_code as c from e union all select c from others)
  select array_agg(p.c order by md5((select id::text from e) || p.c)) from pick p
$$;

create or replace function public.queue_turn_pic(p_token uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object('pic', q.turn_code, 'checked_in', q.checked_in)
    from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id
   where k.token = p_token and q.status = 'active'
     and coalesce((select proximity_check from public.booth_config c where c.id = q.event_id), true)
$$;

revoke all on function public.queue_join(text, text, text) from anon, authenticated, public;
revoke all on function public.queue_backdrop_ok(int, text) from anon, authenticated, public;
grant execute on function public.queue_join(int, text, text, text) to anon, authenticated;
grant execute on function public.queue_tick(int) to anon, authenticated;

-- ---- admin (one PIN for every event) ----
create or replace function public.admin_update_config(p_pin text, p_patch jsonb, p_new_pin text, p_event int)
returns json language plpgsql security definer set search_path = '' as $$
declare v_err json; v_set text;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  if not exists (select 1 from public.booth_config where id = p_event) then
    raise exception 'no_event' using errcode = 'P0001';
  end if;
  if p_patch is not null and jsonb_typeof(p_patch) <> 'object' then
    raise exception 'bad_patch' using errcode = 'P0001';
  end if;
  if p_new_pin is not null and p_new_pin !~ '^\d{4,12}$' then
    raise exception 'bad_new_pin' using errcode = 'P0001';
  end if;
  select string_agg(format('%1$I = r.%1$I', a.attname), ', ' order by a.attnum) into v_set
    from pg_attribute a
   where a.attrelid = 'public.booth_config'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('id', 'updated_at', 'created_at') and coalesce(p_patch, '{}'::jsonb) ? a.attname;
  if v_set is not null then
    execute format('update public.booth_config c set %s from jsonb_populate_record(null::public.booth_config, $1) r where c.id = $2', v_set)
      using p_patch, p_event;
  end if;
  if p_new_pin is not null then
    update public.booth_secrets set admin_pin = p_new_pin where id = 1;
  end if;
  return (select row_to_json(c) from public.booth_config c where c.id = p_event);
end $$;

create or replace function public.admin_queue_do(p_pin text, p_action text, p_event int) returns json
language plpgsql security definer set search_path = '' as $$
declare v_err json;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  if p_action = 'skip' then
    update public.booth_queue set status = 'skipped', finished_at = now() where event_id = p_event and status in ('active','shooting');
  elsif p_action = 'clear' then
    update public.booth_queue set status = 'left', finished_at = now() where event_id = p_event and status in ('waiting','active','shooting');
  else
    raise exception 'bad_action' using errcode = 'P0001';
  end if;
  perform public.queue_tick(p_event);
  return json_build_object('ok', true);
end $$;

-- new event: a copy of an existing event's settings (design, texts, logo …) with its own name and link
create or replace function public.admin_event_create(p_pin text, p_name text, p_slug text, p_copy_from int) returns json
language plpgsql security definer set search_path = '' as $$
declare v_err json; v_cols text; v_src jsonb; v_id int; v_name text := btrim(coalesce(p_name, ''));
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  if v_name = '' or char_length(v_name) > 120 then raise exception 'bad_name' using errcode = 'P0001'; end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,39}$' then raise exception 'bad_slug' using errcode = 'P0001'; end if;
  if exists (select 1 from public.booth_config where slug = p_slug) then raise exception 'slug_taken' using errcode = 'P0001'; end if;
  select to_jsonb(c) into v_src from public.booth_config c where c.id = coalesce(p_copy_from, 1);
  if v_src is null then raise exception 'no_event' using errcode = 'P0001'; end if;
  v_src := v_src || jsonb_build_object('slug', p_slug, 'event_title', v_name, 'archived', false);
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = 'public.booth_config'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname not in ('id', 'updated_at', 'created_at');
  execute format('insert into public.booth_config (%1$s) select %1$s from jsonb_populate_record(null::public.booth_config, $1) returning id', v_cols)
    into v_id using v_src;
  return (select row_to_json(c) from public.booth_config c where c.id = v_id);
end $$;

create or replace function public.admin_event_archive(p_pin text, p_event int, p_archived boolean) returns json
language plpgsql security definer set search_path = '' as $$
declare v_err json;
begin
  v_err := public.admin_pin_error(p_pin);
  if v_err is not null then return v_err; end if;
  update public.booth_config set archived = coalesce(p_archived, true) where id = p_event;
  return json_build_object('ok', true);
end $$;

grant execute on function public.admin_update_config(text, jsonb, text, int) to anon, authenticated;
grant execute on function public.admin_queue_do(text, text, int) to anon, authenticated;
grant execute on function public.admin_event_create(text, text, text, int) to anon, authenticated;
grant execute on function public.admin_event_archive(text, int, boolean) to anon, authenticated;
revoke all on function public.admin_update_config(text, jsonb, text) from anon, authenticated, public;
revoke all on function public.admin_queue_do(text, text) from anon, authenticated, public;

-- sessions must name an existing event
drop policy if exists "booth inserts sessions" on public.photo_sessions;
create policy "booth inserts sessions" on public.photo_sessions
  for insert to anon, authenticated
  with check (
    public.is_own_media(final_image_url, id, 'final\.jpg')
    and (gif_url is null or public.is_own_media(gif_url, id, 'anim\.gif'))
    and public.own_raw_urls(raw_photo_urls, id)
    and guest_message is null
    and blessing_image_url is null
    and (template is null or (jsonb_typeof(template) = 'object' and pg_column_size(template) < 16384))
    and exists (select 1 from public.booth_config c where c.id = event_id and not c.archived)
  );

-- ---------------------------------------------------------------------
-- 22. Guests control their own photo: hide it from the album, or delete it.
--     The photo's link (sessions id, 8 random chars) is the key, like the blessing edit.
--     Deleting removes the album row; the files stay unlisted in Storage (admin ZIP / cleanup can remove them).
-- ---------------------------------------------------------------------
alter table public.photo_sessions add column if not exists hidden boolean not null default false;
grant update (hidden) on public.photo_sessions to anon, authenticated;

create or replace function public.guest_photo_delete(p_id text) returns boolean
language sql security definer set search_path = '' as $$
  with d as (delete from public.photo_sessions where id = p_id and p_id ~ '^[A-Za-z0-9_-]{8}$' returning 1)
  select exists (select 1 from d)
$$;
grant execute on function public.guest_photo_delete(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 23. Background without a green screen (AI person detection) and cardboard figures to pose with.
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists chroma_mode text not null default 'green';
alter table public.booth_config drop constraint if exists booth_config_chroma_mode_check;
alter table public.booth_config add constraint booth_config_chroma_mode_check check (chroma_mode in ('green','ai'));
alter table public.booth_config add column if not exists figures_enabled boolean not null default false;
alter table public.booth_config add column if not exists figures jsonb not null default
  '[{"id":"footballer","name":"כוכב הכדורגל","src":"builtin:footballer","side":"right","scale":1},
    {"id":"ringmaster","name":"מנהל הקרקס","src":"builtin:ringmaster","side":"right","scale":1}]'::jsonb;
alter table public.booth_config drop constraint if exists booth_config_figures_check;
alter table public.booth_config add constraint booth_config_figures_check check (jsonb_typeof(figures) = 'array' and pg_column_size(figures) < 8192);

-- the guest picks a figure on their phone ('' = none); validated against the event's list
alter table public.booth_queue add column if not exists figure_id text;
grant select (figure_id) on public.booth_queue to anon, authenticated;

create or replace function public.queue_set_figure(p_token uuid, p_figure text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_event int; v_ok text;
begin
  select q.event_id into v_event from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id
   where k.token = p_token and q.status in ('waiting','active');
  if v_event is null then return; end if;
  if coalesce(p_figure, '') = '' then v_ok := '';
  else
    select f ->> 'id' into v_ok from public.booth_config c, jsonb_array_elements(c.figures) f
     where c.id = v_event and f ->> 'id' = p_figure limit 1;
    if v_ok is null then return; end if;
  end if;
  update public.booth_queue q set figure_id = v_ok
    from public.booth_queue_tokens k where k.entry_id = q.id and k.token = p_token;
end $$;
grant execute on function public.queue_set_figure(uuid, text) to anon, authenticated;


-- the phone also needs the chosen figure
create or replace function public.queue_status(p_token uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_ahead int; v_busy boolean; v_current text;
begin
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found then return json_build_object('status', 'unknown'); end if;
  perform public.queue_tick(e.event_id);
  select q.* into e from public.booth_queue q where q.id = e.id;
  select count(*) into v_ahead from public.booth_queue where event_id = e.event_id and status = 'waiting' and created_at < e.created_at;
  select exists (select 1 from public.booth_queue where event_id = e.event_id and status in ('active','shooting') and id <> e.id) into v_busy;
  select name into v_current from public.booth_queue where event_id = e.event_id and status in ('active','shooting') order by activated_at desc limit 1;
  return json_build_object(
    'entry_id', e.id, 'status', e.status, 'name', e.name, 'event_id', e.event_id,
    'ahead', v_ahead + case when v_busy and e.status = 'waiting' then 1 else 0 end,
    'turn_expires_at', e.turn_expires_at, 'session_id', e.session_id,
    'current_name', v_current, 'server_now', now(),
    'layout_mode', e.layout_mode, 'backdrop_id', e.backdrop_id, 'pending_message', e.pending_message, 'figure_id', e.figure_id);
end $$;

-- ---------------------------------------------------------------------
-- 24. "Star" photos: a 5th photo type with templates (pose next to a star / you are the star).
-- ---------------------------------------------------------------------
alter table public.booth_config drop constraint if exists booth_config_layout_mode_check;
alter table public.booth_config add constraint booth_config_layout_mode_check
  check (layout_mode in ('single','polaroid','strip_3','collage_2x2','star'));
alter table public.booth_config drop constraint if exists booth_config_enabled_layouts_check;
alter table public.booth_config add constraint booth_config_enabled_layouts_check check (
  jsonb_typeof(enabled_layouts) = 'array' and jsonb_array_length(enabled_layouts) between 1 and 5
  and enabled_layouts <@ '["single","polaroid","strip_3","collage_2x2","star"]'::jsonb);
alter table public.photo_sessions drop constraint if exists photo_sessions_layout_mode_check;
alter table public.photo_sessions add constraint photo_sessions_layout_mode_check
  check (layout_mode is null or layout_mode in ('single','polaroid','strip_3','collage_2x2','star'));
alter table public.booth_queue drop constraint if exists booth_queue_layout_mode_check;
alter table public.booth_queue add constraint booth_queue_layout_mode_check
  check (layout_mode is null or layout_mode in ('single','polaroid','strip_3','collage_2x2','star'));

alter table public.booth_config add column if not exists star_templates jsonb not null default '[]'::jsonb;
alter table public.booth_config drop constraint if exists booth_config_star_templates_check;
alter table public.booth_config add constraint booth_config_star_templates_check
  check (jsonb_typeof(star_templates) = 'array' and pg_column_size(star_templates) < 32768);

alter table public.booth_queue add column if not exists star_id text;
grant select (star_id) on public.booth_queue to anon, authenticated;

create or replace function public.queue_set_star(p_token uuid, p_star text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_event int; v_ok text;
begin
  select q.event_id into v_event from public.booth_queue q join public.booth_queue_tokens k on k.entry_id = q.id
   where k.token = p_token and q.status in ('waiting','active');
  if v_event is null then return; end if;
  select t ->> 'id' into v_ok from public.booth_config c, jsonb_array_elements(c.star_templates) t
   where c.id = v_event and t ->> 'id' = p_star limit 1;
  if v_ok is null then return; end if;
  update public.booth_queue q set star_id = v_ok
    from public.booth_queue_tokens k where k.entry_id = q.id and k.token = p_token;
end $$;
grant execute on function public.queue_set_star(uuid, text) to anon, authenticated;


-- the phone also needs the chosen star template
create or replace function public.queue_status(p_token uuid) returns json
language plpgsql security definer set search_path = '' as $$
declare e public.booth_queue; v_ahead int; v_busy boolean; v_current text;
begin
  select q.* into e from public.booth_queue q
    join public.booth_queue_tokens k on k.entry_id = q.id where k.token = p_token;
  if not found then return json_build_object('status', 'unknown'); end if;
  perform public.queue_tick(e.event_id);
  select q.* into e from public.booth_queue q where q.id = e.id;
  select count(*) into v_ahead from public.booth_queue where event_id = e.event_id and status = 'waiting' and created_at < e.created_at;
  select exists (select 1 from public.booth_queue where event_id = e.event_id and status in ('active','shooting') and id <> e.id) into v_busy;
  select name into v_current from public.booth_queue where event_id = e.event_id and status in ('active','shooting') order by activated_at desc limit 1;
  return json_build_object(
    'entry_id', e.id, 'status', e.status, 'name', e.name, 'event_id', e.event_id,
    'ahead', v_ahead + case when v_busy and e.status = 'waiting' then 1 else 0 end,
    'turn_expires_at', e.turn_expires_at, 'session_id', e.session_id,
    'current_name', v_current, 'server_now', now(),
    'layout_mode', e.layout_mode, 'backdrop_id', e.backdrop_id, 'pending_message', e.pending_message, 'figure_id', e.figure_id, 'star_id', e.star_id);
end $$;

-- ---------------------------------------------------------------------
-- 25. Text printed on the photos, separate from the event title (e.g. a date or a short line).
--     null → falls back to event_title / event_subtitle; '' → no text.
-- ---------------------------------------------------------------------
alter table public.booth_config add column if not exists photo_title text;
alter table public.booth_config add column if not exists photo_subtitle text;
alter table public.booth_config drop constraint if exists booth_config_photo_text_check;
alter table public.booth_config add constraint booth_config_photo_text_check
  check (coalesce(char_length(photo_title), 0) <= 120 and coalesce(char_length(photo_subtitle), 0) <= 160);
