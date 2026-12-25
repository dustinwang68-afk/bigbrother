-- ============================================================================
-- RLS 验证脚本（在 Supabase SQL Editor 中执行）
--
-- 思路：模拟两个不同的已登录用户，分别插入各自的 season，
-- 然后切换身份查询，确认互相看不到对方的数据。
-- Supabase 提供 auth.uid() 依赖 JWT 的 request context，在 SQL Editor 里
-- 可以用 `set local role` + `set local request.jwt.claims` 来模拟。
-- ============================================================================

-- 0. 准备：假设你已经通过前端注册了两个测试账号，这里用占位 UUID，
--    实际验证时请替换成 auth.users 表里两个真实用户的 id。
-- select id, email from auth.users limit 5; -- 先查出两个真实用户 id

-- 1. 以"超级管理员"身份（SQL Editor 默认是 service_role，天然绕过 RLS）
--    分别为两个用户插入一条测试数据，模拟"各自创建了一个赛季"
insert into public.seasons (id, user_id, name, status, current_week, data, updated_at)
values (
  '00000000-0000-0000-0000-000000000001',
  '<替换成用户A的id>',
  '用户A的赛季',
  'setup',
  0,
  '{"id":"00000000-0000-0000-0000-000000000001","name":"用户A的赛季"}'::jsonb,
  now()
);

insert into public.seasons (id, user_id, name, status, current_week, data, updated_at)
values (
  '00000000-0000-0000-0000-000000000002',
  '<替换成用户B的id>',
  '用户B的赛季',
  'setup',
  0,
  '{"id":"00000000-0000-0000-0000-000000000002","name":"用户B的赛季"}'::jsonb,
  now()
);

-- 2. 模拟以用户 A 的身份查询（切换到 authenticated 角色 + 伪造 JWT claims）
set local role authenticated;
set local request.jwt.claims = '{"sub": "<替换成用户A的id>", "role": "authenticated"}';

select id, name, user_id from public.seasons;
-- 期望：只看到"用户A的赛季"这一行，看不到用户B的

-- 3. 切换到用户 B 身份
set local request.jwt.claims = '{"sub": "<替换成用户B的id>", "role": "authenticated"}';

select id, name, user_id from public.seasons;
-- 期望：只看到"用户B的赛季"这一行

-- 4. 验证"伪造 user_id 写入"会被拒绝：用户 A 身份下，尝试插入一条
--    user_id 写成用户 B 的数据，WITH CHECK 应当拒绝
set local request.jwt.claims = '{"sub": "<替换成用户A的id>", "role": "authenticated"}';

insert into public.seasons (id, user_id, name, status, current_week, data, updated_at)
values (
  '00000000-0000-0000-0000-000000000099',
  '<替换成用户B的id>', -- 故意伪造成别人的 user_id
  '伪造的赛季',
  'setup',
  0,
  '{}'::jsonb,
  now()
);
-- 期望：报错（new row violates row-level security policy）

-- 5. 清理测试数据（用回 service_role / 默认角色）
reset role;
delete from public.seasons where id in (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000099'
);
