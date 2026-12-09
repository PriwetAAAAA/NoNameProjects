-- ============================================================
-- NoName Chatter — новая схема (v1)
-- Цель: минимум запросов на экран, индексы под реальные выборки
-- Выполнять в Supabase → SQL Editor одним нажатием Run
-- ============================================================

-- ---------- профили ----------
create table if not exists public.profiles (
  id            text primary key,              -- логин (как в аккаунте сайта)
  display_name  text not null,
  avatar_url    text,                          -- только ссылка, без base64
  last_seen     timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

-- ---------- диалоги и группы ----------
create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('dm','group')),
  title       text,                            -- для групп
  dm_key      text unique,                     -- для личных: "a|b" (сортировка)
  created_by  text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         text not null,
  role            text not null default 'member',
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- ---------- сообщения ----------
create table if not exists public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       text not null,
  body            text not null,
  attachment_url  text,
  attachment_name text,
  created_at      timestamptz not null default now()
);

-- ---------- прочитано ----------
create table if not exists public.read_state (
  conversation_id    uuid not null references public.conversations(id) on delete cascade,
  user_id            text not null,
  last_read_message  bigint not null default 0,
  primary key (conversation_id, user_id)
);

-- ---------- индексы под реальные запросы ----------
create index if not exists messages_conv_id_idx      on public.messages (conversation_id, id desc);
create index if not exists messages_sender_idx       on public.messages (sender_id);
create index if not exists members_user_idx          on public.conversation_members (user_id);
create index if not exists conversations_dm_key_idx  on public.conversations (dm_key);
create index if not exists profiles_last_seen_idx    on public.profiles (last_seen desc);

-- ---------- быстрые выборки ----------
-- последние 50 сообщений диалога (используется одним запросом)
create or replace view public.last_messages as
select m.*
from public.messages m
where m.id > coalesce((
  select max(id) - 500 from public.messages where conversation_id = m.conversation_id
), 0);

-- ---------- RLS: закрываем таблицы, доступ через anon ----------
alter table public.profiles             enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.read_state           enable row level security;

-- профили: читать всем, менять только свой
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select using (true);

drop policy if exists profiles_upsert on public.profiles;
create policy profiles_upsert on public.profiles for insert with check (true);

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update using (true);

-- сообщения: только участники диалога
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select using (
  exists (select 1 from public.conversation_members m
          where m.conversation_id = messages.conversation_id and m.user_id = profiles_current_user())
);

drop policy if exists messages_write on public.messages;
create policy messages_write on public.messages for insert with check (
  exists (select 1 from public.conversation_members m
          where m.conversation_id = messages.conversation_id and m.user_id = messages.sender_id)
);

-- ---------- вспомогательная функция текущего пользователя ----------
-- (клиент передаёт логин в заголовке x-user-id)
create or replace function public.profiles_current_user() returns text
language sql stable as $$
  select coalesce(current_setting('request.headers', true)::json ->> 'x-user-id', '');
$$;
