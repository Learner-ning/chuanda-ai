# 部署与恢复

## 2026 年 12 月 21 日 · 衣帽间模拟版

北京时间 13:15，`chuanda-ai` 已将 100% 流量切到 `0b48429f-87cc-4b64-a6e5-35ec9a0c6934`，标签 `wardrobe-mock-20261221`。上个版本为 `50e7508e-c41b-47d7-8db4-d6f12a9928b1`。此次由本地 Wrangler 4.169.0 直接发布，使用单独构建的静态资源目录。入口为 `index-DerkIToU.js`，试穿页为 `TryOn-DXrDkeFa.js`。

生产 D1 只新增 `0005_tryon.sql`，未改动原表。`TRYON_MODE` 在生产配置中固定为 `mock`。仅配置试穿口令 Secret，未配置 OpenRouter 密钥。后续发布请保留已有 Secret。若需要恢复前一版 Worker，可保留本次新增表，避免覆盖后续用户数据。旧版本使用电脑端服务，恢复后不包含上传兼容修复。

已在线验证 375px 布局、12 件作品、禁用原生 `randomUUID` 后上传 JPEG、三件试穿、错误口令拒绝、刷新后记录保留和手动试搭。未登录的管理员请求跳转至 Access。合成测试图产生 1 条模拟成功记录，生图费用为 0，服务器未保存图片。未做付费生成或真实手机冷启动计时。

## 环境

浏览器请求进入同一 Worker。Worker 从 Access 获取管理员的稳定身份标识，以 D1 保存素材和作品信息，以两个独立的 R2 桶保存私有素材和发布副本。两个桶均保持私有。Worker 对每次图片访问检查当前发布状态。队列消息只传 `jobId`；定时任务每五分钟补送未投递任务、核对已存结果并回收失去引用的图片。

## 首次云端配置

在目标 Cloudflare 账户使用 Wrangler `4.169.0`。先通过 `npx --yes wrangler@4.169.0 whoami` 核对账户。个人数据使用独立的正式库和桶，预览或演练另建专用资源。

### 界面改版发布（2026 年 12 月 6 日）

衣橱与试穿间改为以照片为主的界面：首页用封面介绍衣橱，单品相册直接点选进入编辑；试穿间点缩略图即更新搭配预览，保存按钮位于页面标题旁；手机端把「衣橱」「试穿间」「我的搭配」固定在底部。改动合并到 `main` 与 `feature/personal-showcase`（提交 `f06b443`），随后用 `npx --yes wrangler@4.169.0 deploy --config wrangler.jsonc` 发布，版本 `a7a06ce9-1fab-49ba-9dfc-d2ec4b547dc9`。

发布后核对：`/health` 返回 200；首页返回新构建资源（`index-MjsbttNl.js`、`index-DBPl-YDB.css`）；`/showcase` 与 `/api/showcase` 返回 200；未登录访问 `/studio` 与 `/api/admin/library` 仍 302 到 Access 登录页，`kid` 与应用 AUD 一致；访客打开 `/` 自动回落到公开橱窗。线上橱窗桌面与手机截图见 `drafts/browser/live-showcase.png`、`live-showcase-mobile.png`。生产库暂无已发布作品，因此档案显示 0 件。

### 当前进度（2026 年 11 月 29 日）

已完成：账号 OAuth 授权；D1 `chuanda-wardrobe`（`5c4bc081-c339-4ce8-abeb-32570db3a238`）已建并应用三项迁移；R2 `chuanda-private-images`、`chuanda-published-images` 已建，保持无自定义域名与公共开发地址；队列 `chuanda-generation` 已建并绑定生产者与消费者；Worker `chuanda-ai` 已绑定自定义域名 `chuanda.dpdns.org`；`main` 分支已同步。账号中原有 R2 桶 `chuanda` 未改动。

管理员登录已启用：Zero Trust 团队域名 `late-sound-24e4.cloudflareaccess.com`，Access 应用 `vitrine-studio`（`c701622f-0a1f-4183-b3ef-8c3758c4b356`）覆盖 `chuanda.dpdns.org/studio` 与 `/api/admin`，允许策略只放行 `1011277958@qq.com`，会话 24 小时。AUD 与团队域名写入 [生产配置](../../wrangler.jsonc) 的 `vars`，部署版本 `d03e5145`。

验证结果：未登录访问 `/studio` 与 `/api/admin/library` 均 302 跳转到 Access 登录页（`kid` 与应用 AUD 一致），浏览器打开显示「Log in to vitrine-studio」并可选择 Cloudflare 身份登录；访客首页与 `/api/showcase` 保持 `200`。Worker 侧用生产 AUD 实测：正确签名放行，其他邮箱、缺 email、错误 audience、错误 issuer、过期令牌、外部私钥签名全部拒绝。


1. 创建 D1 数据库 `chuanda-wardrobe`，将 Cloudflare 返回的 `database_id` 填入 `wrangler.jsonc` 的 `DB` 条目。若有同名资源，先核实归属。创建 `chuanda-private-images`、`chuanda-published-images` 两个 R2 桶，关闭桶公共访问。创建队列 `chuanda-generation`。资源名与绑定见仓库根配置。
2. 在准备上线的版本执行 `npx --yes wrangler@4.169.0 d1 migrations apply DB --remote`，核对数据库名及迁移状态。保留原有 Worker 域名设置。
3. 在 Cloudflare Access 用一个 self-hosted 应用同时保护同一主机的 `/studio` 与 `/api/admin`，含子路径，Allow 策略只允许管理员邮箱。记录同一个应用的 AUD。在 Worker 配置中设 `ACCESS_ISSUER=https://<团队>.cloudflareaccess.com`、`ACCESS_AUD`、`ADMIN_EMAIL`。如使用 Dashboard 配置这三个值，可使用 Worker Secrets，避免随下次 Wrangler 部署丢失。生产禁用 `LOCAL_STUDIO`。
4. 准备 Worker 可访问的 HTTPS Magpie 网关，检查其图像 MCP 端点和所选模型。生成一个仅可使用所需图像工具的网关键，允许 `generate_image` 和 `generation_result`。使用 `wrangler secret put MAGPIE_API_KEY` 存入运行时 Secret。配置 `MAGPIE_BASE_URL` 和 `MAGPIE_MODEL` 为运行时变量或 Secrets。首先用自有或合成素材验证连通性和授权范围，再处理肖像。终端和构建日志只输出状态及版本。
5. 在 GitHub Workers Builds 选择正确仓库和生产分支 `main`，根目录用仓库根。Wrangler 的 build 配置执行 `npm run build`，Builds 中额外的 build command 可留空。部署命令建议固定为 `npx --yes wrangler@4.169.0 deploy`。生产发布前执行 `npm ci`、`npm test`、`npm run check:deploy`。
6. 上线后核对构建记录中的提交和活动版本。访客浏览首页、`/health` 和公开列表，未授权用户访问管理端应被 Access 拦截。用管理员上传测试图片，生成一次并发布，再撤回，验证原公开图片地址返回 404。

参考 [Access JWT 验证](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)、[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)、[D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)、[R2 绑定](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) 与 [Magpie 配置参考](https://github.com/yetone/magpie/blob/main/docs/reference.md)。

## 费用、隐私与运行观察

首版默认每位管理员每 UTC 日 20 次、每分钟 5 次、同时排队或执行 3 次，可通过 `DAILY_JOB_LIMIT`、`MINUTE_JOB_LIMIT`、`ACTIVE_JOB_LIMIT` 调整。建议试运行初期下调日额度。生成图像前只会向配置的模型网关传递所选素材与场景、姿势。已开始的上游请求即使取消，也可能产生费用。网关超时后任务终止；人工核对 Magpie 记录后再决定是否重新生成。

监测 D1 中按 `status`、`model` 聚合的任务数，使用 `finished_at - started_at` 观察耗时；结合 Magpie 的模型用量或供应商账单核算成本。设置 Cloudflare 的用量通知，跟踪 Queue backlog、Worker CPU 时间和错误率。真实图片解码与重编码耗用 CPU，上线前按实际图片尺寸压测并核对所选 Workers 计划的限额。公开作品可被访客下载，撤回会关闭站点后续访问。

## 备份与恢复演练

2026 年 11 月 29 日已在本机完成一次恢复演练。停止写入后，将含 D1 和 R2 的验收数据复制到独立目录，从该副本启动 Worker。两类素材和私有作品均可读取，恢复作品的 90,834 字节与原件逐字节相同。在副本上重新发布后能读取公开副本，撤回后原地址返回 404。

- **本机**：停止开发服务，将项目下整个 `.local/state/` 复制到受控备份位置，保存 D1 与两个 R2 桶的同一份快照。恢复时选择新的空目录承载副本，在该副本上用 `wrangler dev --local --persist-to <副本目录>` 验证素材、作品和图片。库表、对象 key、图片须作为一个整体恢复。
- **云端**：安排维护窗口，暂停生成、上传、发布和队列写入，等待运行任务结束。在一致的时间点执行 `wrangler d1 export DB --remote --output <受控备份路径>`，同时用具有只读权限的 R2 S3 工具备份两个桶，保留完整对象键与校验信息。备份含私人数据，应加密并限权。保存 D1 Time Travel 时间点以备快速恢复。
- **恢复**：在隔离的新 D1 与两个新私有桶中恢复。导入 D1 导出文件时选择已核对的演练数据库，从备份按原键写回对象；绑定演练 Worker。抽检衣物、私有作品和公开副本，验证撤回后旧链接失效。待检查通过，再由管理员确认切换资源。防止两个环境同时消费生产队列或重复调用模型。
