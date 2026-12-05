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
