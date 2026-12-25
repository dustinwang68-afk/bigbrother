import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url) {
  throw new Error(
    '缺少环境变量 VITE_SUPABASE_URL：请在 .env 文件中配置（参考 .env.example），并确认已重启 dev server。'
  );
}
if (!anonKey) {
  throw new Error(
    '缺少环境变量 VITE_SUPABASE_ANON_KEY：请在 .env 文件中配置（参考 .env.example）。' +
      '注意只能使用 anon/public key，绝不能使用 service_role key。'
  );
}

export const supabase: SupabaseClient = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
