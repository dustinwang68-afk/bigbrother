-- ============================================================================
-- Big Brother Simulator — Supabase schema
--
-- 实现说明（与早前规划的区别）：
-- 早前的架构/建表规划设想把 houseguests / relationships / alliances / week_state /
-- votes / jury 拆成多张规范化表。实际把游戏核心引擎（weekFlow.ts）写出来后，
-- 发现整季状态（选手、关系、联盟、每周记录、陪审团）是一个互相强关联、
-- 整体读写的聚合对象（Season），前端状态树也是把它当成一个整体在管理。
-- 所以这里改为更务实的做法：云端只用一张 seasons 表，用 jsonb 列存完整的
-- Season 快照，顶层冗余出 name/status/current_week 三列方便列表查询和排序。
-- 这样 outbox 的同步逻辑也简化成"整份 Season upsert"，不需要处理多表级联事务。
-- 如果后续要做"多人实时协作编辑同一赛季的不同字段"，再拆分规范化表更合适。
-- ============================================================================

create extension if not exists "uuid-ossp";

create table if not exists public.seasons (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  status text not null default 'setup' check (status in ('setup', 'in_progress', 'completed')),
  current_week integer not null default 0,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists seasons_user_id_idx on public.seasons (user_id);
create index if not exists seasons_updated_at_idx on public.seasons (updated_at);

-- updated_at 由客户端在 Season.updatedAt 里维护并随 upsert 一起写入，
-- 这里不额外加触发器强制刷新，避免和客户端的 LWW 冲突判断逻辑打架。

alter table public.seasons enable row level security;

drop policy if exists "seasons_owner_all" on public.seasons;
create policy "seasons_owner_all"
  on public.seasons
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
