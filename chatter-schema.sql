-- ============================================================
-- NoName Chatter — схема v3 (пространство ch_)
-- Порядок: таблицы → индексы → политики. Старые таблицы не трогаются.
-- ============================================================

-- ---------- таблицы ----------
create table if not exists public.ch_profiles (
  id           text primary key,
  display_name text not null,
  avatar_url   text,
  last_seen    timestamptz not null default now(),
  created_at   timestamptz not null default now()
);

create table if not exists public.ch_conversations (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('dm','group')),
  title      text,
  dm_key     text unique,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ch_members (
  conversation_id uuid not null references public.ch_conversations(id) on delete cascade,
  user_id         text not null,
  role            text not null default 'member',
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.ch_messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.ch_conversations(id) on delete cascade,
  sender_id       text not null,
  body            text not null,
  attachment_url  text,
  attachment_name text,
  created_at      timestamptz not null default now()
);

create table if not exists public.ch_reads (
  conversation_id   uuid not null references public.ch_conversations(id) on delete cascade,
  user_id           text not null,
  last_read_message bigint not null default 0,
  primary key (conversation_id, user_id)
);

-- ---------- индексы ----------
create index if not exists ch_messages_conv_idx   on public.ch_messages (conversation_id, id desc);
create index if not exists ch_messages_sender_idx on public.ch_messages (sender_id);
create index if not exists ch_members_user_idx    on public.ch_members (user_id);
create index if not exists ch_conv_dm_idx         on public.ch_conversations (dm_key);

-- ---------- RLS ----------
alter table public.ch_profiles      enable row level security;
alter table public.ch_conversations enable row level security;
alter table public.ch_members       enable row level security;
alter table public.ch_messages      enable row level security;
alter table public.ch_reads         enable row level security;

-- ---------- политики (пересоздаём безопасно) ----------
drop policy if exists ch_profiles_read   on public.ch_profiles;
drop policy if exists ch_profiles_insert on public.ch_profiles;
drop policy if exists ch_profiles_update on public.ch_profiles;
drop policy if exists ch_conv_read       on public.ch_conversations;
drop policy if exists ch_conv_insert     on public.ch_conversations;
drop policy if exists ch_members_read    on public.ch_members;
drop policy if exists ch_members_insert  on public.ch_members;
drop policy if exists ch_messages_read   on public.ch_messages;
drop policy if exists ch_messages_write  on public.ch_messages;
drop policy if exists ch_reads_read      on public.ch_reads;
drop policy if exists ch_reads_write     on public.ch_reads;
drop policy if exists ch_reads_update    on public.ch_reads;

create policy ch_profiles_read   on public.ch_profiles for select using (true);
create policy ch_profiles_insert on public.ch_profiles for insert with check (true);
create policy ch_profiles_update on public.ch_profiles for update using (true);

create policy ch_conv_read   on public.ch_conversations for select using (true);
create policy ch_conv_insert on public.ch_conversations for insert with check (true);

create policy ch_members_read   on public.ch_members for select using (true);
create policy ch_members_insert on public.ch_members for insert with check (true);

create policy ch_messages_read  on public.ch_messages for select using (true);
create policy ch_messages_write on public.ch_messages for insert with check (true);

create policy ch_reads_read   on public.ch_reads for select using (true);
create policy ch_reads_write  on public.ch_reads for insert with check (true);
create policy ch_reads_update on public.ch_reads for update using (true);

-- ---------- realtime для сообщений ----------
do $$
begin
  alter publication supabase_realtime add table public.ch_messages;
exception
  when duplicate_object then null;
  when others then null;
end $$;

-- ---------- проверка ----------
select 'ch_profiles' as table_name, count(*) as rows from public.ch_profiles
union all select 'ch_conversations', count(*) from public.ch_conversations
union all select 'ch_members', count(*) from public.ch_members
union all select 'ch_messages', count(*) from public.ch_messages;
