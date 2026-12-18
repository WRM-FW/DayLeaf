# DayLeaf 🍃

本地优先的个人日记：**366 个日期，一生的日记。**

每一天是一个日期位置（`MM-DD`），来年的今天写进同一个日期，
往年同日自然成为回忆。日记先保存在本机，离线可用；数据可随时
导出为 Markdown 或 JSON 备份，不被任何应用锁死。

## 当前状态

- ✅ Web 版（React + TypeScript + Vite，IndexedDB 本地存储）
  - 日记创建 / 编辑 / 删除（回收站恢复）/ Markdown 编辑与预览 / 自动保存
  - 366 日期索引（年轮环 + 月份热力格，含 2 月 29 日）
  - 往年同日回忆、日历导航、全文搜索
  - Markdown / JSON 导入导出（导入永不静默覆盖，冲突保留副本）
  - 离线队列（Outbox）与同步协议就绪，界面文案走 i18n 字典（首期中文）
- ⏳ 云同步接入：Supabase（Auth + PostgreSQL + Realtime）+ Cloudflare R2
  + Workers 预签名网关，SQL 迁移与 Worker 代码已在仓库中
- ⏳ Windows（Tauri 2 + SQLite）/ Android（Capacitor + SQLite），Web 测试通过后实施
- 🔭 iOS / macOS：架构已预留（统一 Repository + 平台 Adapter），不重写核心逻辑

架构与同步协议见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 开发

```bash
npm install
npm run dev      # 本地开发
npm test         # 单元测试（日期/366/冲突/导入/搜索）
npm run build    # 生产构建（GitHub Pages 需 VITE_BASE_PATH=/DayLeaf/）
```

## 数据与隐私

日记数据只存在你的浏览器 IndexedDB（及未来你自己的 Supabase 项目）中，
不经过开发者服务器。仓库不含任何密钥；`.env` 已 gitignore。
请定期在「数据与同步」页导出 JSON 备份。

## 部署

推送 `main` 后 GitHub Actions 自动构建并部署到 GitHub Pages。
未来迁 Cloudflare Pages 只需改部署目标与 `VITE_BASE_PATH=/`。
