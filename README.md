# Big Brother Simulator

本地优先（离线可玩）的 Big Brother 美版游戏模拟器 PWA。前端 React + Vite + TypeScript，
游戏核心逻辑（HOH/提名/Veto/投票/陪审团的 AI 决策）完全在浏览器端运行，Supabase 只做
登录态管理和跨设备数据同步，不写任何自建后端。

## 本地开发

要求 Node.js 18 及以上。

```bash
npm install
cp .env.example .env
# 编辑 .env，填入 VITE_SUPABASE_URL 和 VITE_SUPABASE_ANON_KEY（见下方"Supabase 建表"）
npm run dev
```

不登录也能直接试玩（本地模式，数据只存在当前设备的浏览器里）；登录后数据会同步到 Supabase。

## Supabase 建表

1. 在 [supabase.com](https://supabase.com) 新建一个项目。
2. 打开项目的 SQL Editor，粘贴并执行 `supabase/schema.sql` 的全部内容。
3. 打开 Table Editor，确认 `seasons` 表存在，且表详情页里 "Row Level Security" 显示为已启用
   （`schema.sql` 里已经 `enable row level security` 并建好了策略，这一步只是确认）。
4. （可选）在 Authentication → Providers 里确认 Email 登录方式已开启（默认就是开启的）。

## RLS 验证

按 `supabase/rls_verification.sql` 文件里的步骤，在 SQL Editor 里跑一遍，验证"用户只能看到自己的赛季"。
也可以做前端集成验证：注册两个测试账号，分别创建赛季，交叉登录确认看不到对方的数据。

## 环境变量配置

在 Supabase 项目的 Settings → API 页面可以找到：

- `VITE_SUPABASE_URL`：项目的 Project URL
- `VITE_SUPABASE_ANON_KEY`：`anon` `public` 这一个 key

**绝对不要**把 `service_role` key 填进 `.env` 或任何前端代码里——那个 key 会绕过 RLS，
一旦打包进前端产物就等于把数据库完全暴露给所有人。

## 构建与预览

```bash
npm run build
npm run preview
```

`npm run build` 会先跑 `tsc -b` 类型检查，再用 Vite 打包，产物在 `dist/` 目录，
其中包含 PWA 所需的 `manifest.webmanifest` 和 Service Worker 文件。

## 测试

```bash
npm run test
```

覆盖游戏核心引擎（`src/game/weekFlow.ts`）和 AI 决策模块（`src/game/ai/*`）的单元测试，
不涉及 UI、不需要网络。

## 部署（Vercel / Netlify 二选一）

两个平台都提供了配置文件（`vercel.json` / `netlify.toml`），里面已经配置好 SPA 的路由
重写规则（因为用了 `react-router-dom` 的 `BrowserRouter`，直接刷新 `/seasons/xxx` 这种
子路径需要服务端把请求重写回 `index.html`，否则会 404）。

部署前，记得在平台的项目设置里把 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` 配置成
环境变量（构建时会被 Vite 读取并打包进产物，所以必须在构建前配置好，而不是部署后再加）。

- **Vercel**：导入 Git 仓库后会自动识别 Vite 项目；在项目设置的 Environment Variables 里
  添加上述两个变量即可。
- **Netlify**：同样导入仓库后自动识别；环境变量在 Site settings → Environment variables 里配置。

## PWA 安装与验证

- **桌面 Chrome**：访问部署后的地址，地址栏会出现安装图标，点击后以独立窗口打开。
- **iOS Safari**：iOS 不支持 Chrome 式的"安装"提示，只能通过 Safari 的分享菜单 →
  "添加到主屏幕"。添加后桌面图标点开才是完整的 standalone PWA 体验（全屏、无地址栏）；
  直接在 Safari 标签页里访问不会有完整的离线能力。

## 已知限制

1. **Supabase 免费项目闲置会自动暂停**：长时间没有请求后项目会被 Supabase 暂停，需要到
   控制台手动恢复。如果长期离线使用后第一次联网同步失败，先去控制台确认项目状态。
2. **iOS 对后台同步支持有限**：iOS Safari/PWA 没有真正的 Background Sync API，`outbox`
   的自动联网同步依赖用户主动打开/切回应用来触发，不是纯后台静默同步。
3. **IndexedDB 容量与清理策略**：尤其 Safari 对 PWA 本地存储有驱逐风险（长期不使用可能
   被清空），建议定期登录同步作为备份。
4. **游戏规则校验只在前端做**：Supabase 这一侧只用 RLS 保证"谁能读写自己的数据行"，
   不校验"这一行内容是否符合 Big Brother 的游戏规则"（比如一周只能提名 2 人）。这类
   校验全部在 `src/game/weekFlow.ts` 里完成，写入 Supabase 前已经是校验过的结果。
5. **当前只有上帝视角**：所有信息（包括投票明细）对登录用户完全可见，没有做"按角色隐藏
   部分信息"的多人对战视角。

## 测试清单

发布前过一遍 `docs/TESTING_CHECKLIST.md`。
