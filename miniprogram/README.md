# DayLeaf 微信小程序

原生小程序（WXML / WXSS / TypeScript），与 Web 版共用 Supabase 项目与同步协议：
Local-First 本地存储、离线队列、增量同步、冲突保留副本、366 日期索引、往年同日、全文搜索、回收站。

## 导入开发者工具

1. 微信开发者工具 → 导入项目 → 选择本目录（或解压 zip 覆盖到你的工作区后选择该目录）。
2. AppID 用你自己的；覆盖文件时保留你工作区 `project.config.json` 里的 `appid`
   （本仓库的 `touristappid` 只是占位）。
3. 开发调试期：详情 → 本地设置 → 勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」，
   否则 `wx.request` 到 Supabase 会被域名校验拦截（`project.config.json` 已设 `urlCheck: false`）。
4. 「我的」页用 Web 版同一邮箱账号登录，即可双向同步。

## 正式发布前必须处理：request 合法域名

小程序正式版的 request 域名必须在小程序后台配置，且域名需完成 ICP 备案。
`*.supabase.co` 无法备案到你名下，所以正式发布需要一个已备案的自有域名做反向代理
（转发到 Supabase REST/Auth），再把 `utils/config.js` 的 `SUPABASE_URL` 换成该域名，
并在后台把该域名加入 request 合法域名。真机预览（开发版/体验版）不受此限，
关掉域名校验即可测。

## 结构

- `pages/index` 今天：按日查看/编辑、自动保存、往年同日
- `pages/year` 366 索引：12 个月热力格，恒含 02-29
- `pages/search` 全文搜索（标题/正文/标签/日期）
- `pages/me` 登录、同步、JSON 备份导出、回收站
- `utils/store.js` 本地存储与离线队列；`utils/sync.js` Supabase REST 同步
