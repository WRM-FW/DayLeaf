# DayLeaf 架构设计

> 状态：Web 首期（Local-First）。Windows / Android 在 Web 测试通过后实施，
> iOS / macOS 在架构上预留，届时不重写核心逻辑。

## 1. 平台路线

| 平台 | 壳技术 | 本地存储 | 状态 |
|---|---|---|---|
| Web | Vite 静态站（GitHub Pages，未来可迁 Cloudflare Pages） | IndexedDB | 首期 |
| Android | Capacitor | SQLite | Web 通过后 |
| Windows | Tauri 2 | SQLite | Web 通过后 |
| iOS | Capacitor | SQLite | 预留 |
| macOS | Tauri 2 | SQLite | 预留 |

六个平台共用同一套 React + TypeScript UI 与业务层。差异只允许出现在
`src/platform/`（平台 Adapter）与 `src/data/` 的 Repository 实现里。

## 2. 分层

```
UI (src/ui, src/App.tsx)
  │ 只依赖领域模型与 Repository 接口
Domain (src/domain)
  │ DiaryEntry、366 日期索引、冲突判定、导入合并 —— 纯函数，可单测
Data (src/data)
  │ DiaryRepository 接口
  ├─ IndexedDbDiaryRepository   (Web)
  └─ SqliteDiaryRepository      (原生，接口已定，实现待原生期)
Sync (src/sync)
  │ Outbox 离线队列、SyncTransport 接口、增量拉取游标
  └─ SupabaseTransport          (待接入真实 Supabase 项目后启用)
Platform (src/platform)
  └─ PlatformAdapter 接口：文件导入导出、设备 ID、存储持久化申请
```

规则：UI 不直接访问 IndexedDB / SQLite / Supabase；同步层不直接改 UI 状态，
只通过 Repository 落盘后由 UI 重新读取。

## 3. 数据模型

日记以「日历日期」组织，不以时间戳组织：

- `diaryDate`: `YYYY-MM-DD`，用户所在时区的日历日期，创建时确定，之后不随
  时区变化漂移（跨时区旅行不会把日记挪到另一天）。
- `monthDay`: `MM-DD`（含 `02-29`），366 索引与往年同日的键。
- `year`: 整数，与 `monthDay` 组成「年份 + MM-DD」组织方式。
- `timezone`: 创建时的 IANA 时区名，仅作记录与审计。
- `createdAt` / `updatedAt`: UTC ISO 时间戳，用于排序与同步，不用于归日。
- `version`: 本地单调递增版本号；`baseVersion`: 最近一次与服务端一致的版本。
- `deletedAt`: 软删除墓碑。删除先写墓碑并同步，回收站可恢复；
  「彻底删除」保留最小墓碑记录（`purgedAt`），防止其他设备把已删日记同步回来。
- `deviceId`: 产生该版本的设备，冲突提示时展示来源。

2 月 29 日：366 索引恒含 `02-29`；非闰年日历不生成该日格子，
但往年同日在 2 月 28 日 / 3 月 1 日不自动混入 2 月 29 日的回忆，
避免日期语义污染。用户可在 366 索引中直接打开 `02-29` 查看所有闰年记录。

## 4. Local-First 与同步协议

本地数据库是运行数据源：所有读写先落本地，UI 立即响应；联网同步是后台过程。

每次本地变更在同一事务内写入 Outbox 一条操作：

```json
{ "opId": "uuid（幂等键）", "entryId": "...", "type": "upsert|delete",
  "baseVersion": 3, "version": 4, "payload": { "...": "完整条目快照" },
  "createdAt": "UTC ISO", "attempts": 0 }
```

- 幂等：服务端 `sync_operations(op_id)` 主键去重，重复提交返回已处理。
- 增量：客户端保存 `pullCursor`（服务端 `server_seq`），只拉游标之后的变化。
- 冲突检测：推送时若服务端版本 ≠ 操作的 `baseVersion`，判定冲突，
  **不静默覆盖**：服务端版本保留为正文，本地版本另存为「冲突副本」条目，
  UI 明确提示，用户手动取舍。判定逻辑见 `src/domain/conflict.ts`，有单测。
- 离线队列：断网时操作留在 Outbox，恢复联网后按序重试，指数退避。
- Realtime：Supabase Realtime 只作「有新变化」的通知信号，收到后走增量拉取，
  不直接以推送 payload 覆盖本地（避免乱序与丢失）。
- 数据恢复：回收站恢复、JSON 全量备份导出/导入、冲突副本、墓碑，
  四条恢复路径互不依赖。

后端分工（接入期实施，SQL 与 Worker 代码已随仓库提供）：

- Supabase：Auth（用户认证）、PostgreSQL（`diaries`、`sync_operations`、
  `attachments`，全部启用 RLS 且仅本人可读写）、Realtime 通知。
  迁移见 `supabase/migrations/0001_init.sql`。
- Cloudflare R2：图片、附件、备份文件。对象键含用户 ID 前缀。
- Cloudflare Workers：校验 Supabase JWT、检查文件归属、签发 R2 预签名
  上传/下载 URL。参考实现见 `workers/r2-gateway/`，密钥只放 Worker 环境变量，
  前端永远不接触 R2 密钥与 Supabase service_role key。
- Web 部署：首期 GitHub Pages；迁 Cloudflare Pages 时只需改部署目标，
  构建产物不变（`VITE_BASE_PATH` 控制子路径）。

## 5. 导入导出

- Markdown 导出：单篇 `.md`（YAML frontmatter 含 id/date/tags）或全部合并 `.md`。
- Markdown 导入：解析 frontmatter；无 frontmatter 时从文件名
  `YYYY-MM-DD*.md` 推断日期，再无则用导入当天。
- JSON 备份：全量条目（含墓碑）+ 元信息，是数据恢复的权威格式。
- 导入合并永不静默覆盖：同 ID 且内容不同 → 生成「导入冲突」副本保留两份。

## 6. 安全边界

- 前端只使用 Supabase anon/publishable key + 用户 JWT，RLS 兜底。
- Markdown 渲染经 DOMPurify 净化，防存储型 XSS（导入的 md 同样净化）。
- 仓库公开（GitHub Pages 免费部署要求），代码中不含任何密钥；
  日记数据只存在用户浏览器 IndexedDB 与其 Supabase 项目中。
- `.env*` 已 gitignore；示例见 `.env.example`。

## 7. 分阶段计划

1. **Web 首期（本次）**：本地完整功能 + 同步协议与后端代码就绪，GitHub Pages 部署。
2. 接入真实 Supabase 项目 + R2 + Worker，联调双向同步与冲突流程。
3. Windows（Tauri 2 + SQLite Repository）与 Android（Capacitor + SQLite）。
4. iOS / macOS：复用同一 UI 与业务层，仅新增壳与 Adapter。

## 8. UI 参考与国际化基础

UI 参考用户提供的 Nenrin 年轮日记截图（仅借鉴版式与气质，不使用其品牌、
图标与文案）：暖米纸底、墨色、朱红点缀、发丝线分隔、大号 `MM-DD` 日期、
年份胶囊、三栏布局（左：月历与统计；中：当日页；右：往年同日卡片）、
366 年轮环与月份热力格。DayLeaf 标识为自有叶形印章。

国际化：所有 UI 文案经 `src/i18n/` 字典与 `t()` 取用，组件内不硬编码文案；
日期、星期、月份、数字经 `Intl.DateTimeFormat` / `Intl.NumberFormat`
按 locale 格式化。首期只发布 `zh-CN`，新增语言只需加一份字典并注册 locale，
不改组件。日记正文与标题是用户数据，永不参与翻译。
