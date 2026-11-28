# ATELIER 个人 AI 穿搭橱窗：项目复盘与全栈开发实施指南（优化版 v2）

> 本版基于原方案优化，重点补齐：R2 公私隔离、管理鉴权、异步任务可靠性、上传安全、公开字段脱敏、限流与迁移流程。目标仍是“个人自用零固定月租优先”，同时为未来对外开放预留最小改造面。

## 0. 版本变更摘要

相较初版，本版做了以下关键调整：

1. **R2 拆分为私密桶与公开桶**：真实形象照、淘宝商家图、抠图中间产物进入 `atelier-private`；仅公开橱窗成品图进入 `atelier-public`。
2. **管理接口统一鉴权**：管理后台与写接口置于 Cloudflare Access 后，Functions 校验 Access JWT；公开 `GET /api/outfits` 单独放行。
3. **生图任务改为可轮询、可补偿**：`POST /api/generate` 返回 `jobId`，新增 `GET /api/generation-jobs/:id`；Cron 定期清理/重试超时任务。
4. **上传安全加固**：限制大小、校验魔数、禁止 SVG、剥离 EXIF、UUID 文件名、前端压缩。
5. **公开响应严格脱敏**：公开接口不返回 `r2_key`、`avatar_id`、`garment_ids_json`、商家图链接、备注等字段。
6. **D1 迁移改用 migrations 流程**：使用 `wrangler d1 migrations create/apply`，避免长期直接 `execute --file`。
7. **为对外开放预留字段与抽象**：表内增加 `owner_id`，AI 调用封装为 `AIProvider`，便于后续替换商用 API。

---

## 1. 已完成的工作清单

1. **平台与合规评估**：微信小程序个人主体在“AI 人像换装/深度合成”和用户上传图片类目下审核严格，首发采用 Cloudflare 托管的响应式 Web / PWA，零审核阻塞，手机端可“添加到主屏幕”。
2. **零固定月租架构定型**：Cloudflare Pages + Pages Functions + R2 + D1；个人自用阶段不引入常驻服务器。
3. **AI 推理与反代路线验证**：个人自用采用 [yetone/magpie](https://github.com/yetone/magpie) 统一反代视觉理解与图像编辑接口，标准 OpenAI 兼容协议解耦。
4. **可交互前端原型交付**：`wardrobe_showcase.html` 已包含橱窗展示墙、自由搭配台、衣橱分类管理、真实形象库四大模块。

---

## 2. 系统架构与组件职责

核心原则：**前端不持有任何密钥；私密图不公开；写接口必须鉴权；公开接口最小字段返回。**

| 架构层级 | 选用组件 | 核心职责 | 成本与边界 |
| :--- | :--- | :--- | :--- |
| 前端界面 | Cloudflare Pages | 托管静态页面与交互逻辑，支持移动端 PWA | 免费额度充裕 |
| 后端 API | Pages Functions | 鉴权、D1 读写、R2 上传转存、拼装 Prompt 转发 Magpie | 隐藏网关地址与密钥 |
| 私密对象存储 | R2 `atelier-private` | 真实形象照、实拍单品、淘宝商家图、抠图中间产物 | 私有访问，经 Worker 鉴权代理 |
| 公开对象存储 | R2 `atelier-public` | 仅公开橱窗成品图 | 可绑定公开自定义域名，零出站流量费 |
| 关系数据库 | D1 (SQLite) | 形象、单品、成品、异步任务、幂等键 | 免费额度满足个人长期使用 |
| AI 反代中枢 | Magpie + Cloudflare Tunnel | `/v1/chat/completions` 自动打标；`/v1/images/edits` 多图换装 | 本地开机或轻量 VPS Docker 常驻 |
| 访问控制 | Cloudflare Access | 保护管理后台与写接口 | 个人使用免费 |

---

## 3. 安全与数据边界

### 3.1 R2 公私隔离

- `atelier-private`：不开启公共访问。前端预览私密图统一走 `GET /api/assets/:id`，由 Worker 校验管理员身份后从 R2 流式返回。
- `atelier-public`：仅存放已确认公开的成品图，可绑定公开域名。
- 公开橱窗只返回 `public_image_url`，不得返回私密桶 key 或原始商家图 URL。

### 3.2 管理鉴权

- 管理后台 `/admin` 与所有写接口放在 Cloudflare Access 之后。
- Functions 中间件校验 `Cf-Access-Jwt-Assertion`，校验 issuer / audience；建议 Secrets 增加 `ACCESS_TEAM_DOMAIN`、`ACCESS_AUD`。
- 公开只读接口：`GET /api/outfits` 放行，但只返回 `is_public = 1` 的脱敏字段。
- 个人自用可先以 Access 为主，不自行实现账号注册/找回密码。

### 3.3 Workers 访问 Magpie 隧道

Magpie 子域名建议再加一层 Cloudflare Access Service Token。Workers 请求时携带：

- `CF-Access-Client-Id`
- `CF-Access-Client-Secret`

两者放入 Pages Secrets，不得进入前端或 Git。

### 3.4 上传安全

- 限制单文件 8–10MB；前端压缩到最长边 1024–1536px。
- 校验文件魔数，不信任 `Content-Type`；禁止 SVG。
- 服务端剥离 EXIF（含 GPS）；文件名使用 UUID。
- 上传先写 R2，再写 D1；D1 写入失败时清理孤儿对象。

### 3.5 限流与成本保护

- 管理接口加 Cloudflare WAF Rate Limiting 或简单 D1 计数限流。
- 生成接口按日限制次数，例如环境变量 `DAILY_GENERATION_LIMIT=30`。
- 生成请求必须携带 `idempotencyKey`，防止重复点击造成多次扣费。
- Cloudflare 控制台设置用量告警。

---

## 4. 数据库 Schema 设计（D1）

建议使用 `wrangler d1 migrations` 管理，不再长期直接 `execute --file`。

```sql
-- migrations/0001_init.sql

CREATE TABLE IF NOT EXISTS avatars (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT 'local',
  name TEXT NOT NULL,
  note TEXT DEFAULT '',
  r2_key TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 应用层保证同一 owner 只有一个默认形象；SQLite 可用部分唯一索引
CREATE UNIQUE INDEX IF NOT EXISTS idx_avatars_one_default
  ON avatars (owner_id) WHERE is_default = 1;

CREATE TABLE IF NOT EXISTS garments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT 'local',
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('self', 'taobao')),
  category TEXT NOT NULL,
  color TEXT DEFAULT '',
  season TEXT DEFAULT '四季',
  tags_json TEXT DEFAULT '[]',
  note TEXT DEFAULT '',
  r2_key TEXT NOT NULL,
  cutout_r2_key TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_garments_filter
  ON garments (owner_id, source_type, category, season);

CREATE TABLE IF NOT EXISTS outfits (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT 'local',
  title TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  garment_ids_json TEXT NOT NULL,
  pose TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  scene_prompt TEXT NOT NULL,
  private_r2_key TEXT NOT NULL,
  public_r2_key TEXT DEFAULT '',
  public_image_url TEXT DEFAULT '',
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_outfits_public
  ON outfits (is_public, scene_id, created_at DESC);

CREATE TABLE IF NOT EXISTS generation_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT 'local',
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
  payload_json TEXT NOT NULL,
  outfit_id TEXT DEFAULT '',
  idempotency_key TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  provider_request_id TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  expires_at TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_idempotency
  ON generation_jobs (owner_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_jobs_status
  ON generation_jobs (status, updated_at);
```

---

## 5. 从零建立项目的完整开发流程

### 阶段 0：准备环境

```bash
node -v
npm -v
npx wrangler --version
```

### 阶段 1：部署 Magpie 反代网关与内网穿透

1. 安装并启动 Magpie：
   - 本地模式：在 macOS / Windows / Linux 运行 [yetone/magpie](https://github.com/yetone/magpie)。
   - 常驻模式：轻量 VPS 使用 `ghcr.io/yetone/magpie:latest` + Docker Compose。
2. 开启局域网共享并签发网关 Key，本地验证：

```bash
curl -X POST http://127.0.0.1:3425/v1/images/edits \
  -H "Authorization: Bearer <MAGPIE_GATEWAY_KEY>" \
  -F "image=@test.png" \
  -F "prompt=test"
```

3. 配置 Cloudflare Tunnel，将 `http://127.0.0.1:3425` 映射到 `https://magpie-gw.yourdomain.com`。
4. 为该子域名配置 Cloudflare Access Service Token，记录 `Client ID` 与 `Client Secret`。

### 阶段 2：初始化 Cloudflare 项目与存储资源

目录结构：

```text
atelier-wardrobe/
├── migrations/
│   └── 0001_init.sql
├── functions/
│   └── api/
│       ├── _middleware.ts
│       ├── assets.ts
│       ├── upload.ts
│       ├── autotag.ts
│       ├── garments.ts
│       ├── avatars.ts
│       ├── generate.ts
│       ├── generation-jobs.ts
│       └── outfits.ts
├── public/
│   └── index.html
├── src/
│   └── ai-provider.ts
└── wrangler.toml
```

初始化命令：

```bash
npx wrangler login

npx wrangler d1 create atelier-db
npx wrangler r2 bucket create atelier-private
npx wrangler r2 bucket create atelier-public

npx wrangler pages project create atelier-wardrobe

npx wrangler d1 migrations create atelier-db init
# 将建表 SQL 写入生成的 migrations/0001_init.sql
npx wrangler d1 migrations apply atelier-db --local
npx wrangler d1 migrations apply atelier-db --remote

npx wrangler pages secret put MAGPIE_BASE_URL
npx wrangler pages secret put MAGPIE_GATEWAY_KEY
npx wrangler pages secret put CF_ACCESS_CLIENT_ID
npx wrangler pages secret put CF_ACCESS_CLIENT_SECRET
npx wrangler pages secret put ACCESS_TEAM_DOMAIN
npx wrangler pages secret put ACCESS_AUD
npx wrangler pages secret put DAILY_GENERATION_LIMIT
```

`wrangler.toml` 示例：

```toml
name = "atelier-wardrobe"
compatibility_date = "2026-11-01"
pages_build_output_dir = "public"

[[d1_databases]]
binding = "DB"
database_name = "atelier-db"
database_id = "<替换为 database_id>"

[[r2_buckets]]
binding = "PRIVATE_BUCKET"
bucket_name = "atelier-private"

[[r2_buckets]]
binding = "PUBLIC_BUCKET"
bucket_name = "atelier-public"

[triggers]
crons = ["*/5 * * * *"]
```

### 阶段 3：实现核心后端接口

| 路由 | 方法 | 鉴权 | 核心逻辑 |
| :--- | :--- | :--- | :--- |
| `/api/upload` | POST | 管理员 | 校验大小/魔数/EXIF，写入 `PRIVATE_BUCKET`，写 D1 元数据，返回 `assetId` |
| `/api/assets/:id` | GET | 管理员 | 校验身份后从 `PRIVATE_BUCKET` 流式返回私密图 |
| `/api/autotag` | POST | 管理员 | 调用 `${MAGPIE_BASE_URL}/chat/completions`，严格输出 `{ name, category, color, season, tags }` |
| `/api/garments` | GET/POST/PATCH/DELETE | 管理员 | 读写 `garments`，支持来源、品类、季节、关键词筛选 |
| `/api/avatars` | GET/POST/PATCH/DELETE | 管理员 | 管理形象底图；设置默认时先清空同 owner 其他默认 |
| `/api/generate` | POST | 管理员 | 创建 `generation_jobs`，返回 `202 { jobId }`；`waitUntil` 异步执行 |
| `/api/generation-jobs/:id` | GET | 管理员 | 返回任务状态、`outfitId`、`publicImageUrl`、错误信息 |
| `/api/outfits` | GET | 公开只读 | 仅返回 `is_public=1` 的成品图、标题、场景、时间、基础品类 |
| `/api/outfits/:id` | PATCH/DELETE | 管理员 | 修改公开状态、删除成品 |

生图任务关键逻辑：

1. 校验 `idempotencyKey`；已存在则直接返回已有 `jobId`。
2. 创建 `pending` 任务，`POST /api/generate` 立即返回 `202`。
3. `waitUntil` 中将任务置为 `processing`，从 R2 读取形象图与单品图，拼装 `multipart/form-data` 调用 Magpie `/v1/images/edits`。
4. 成功后：成品图先写 `PRIVATE_BUCKET`；若需公开，复制/转存到 `PUBLIC_BUCKET` 并写 `public_image_url`；再写 `outfits`；最后更新 job 为 `succeeded`。
5. 失败：`attempts + 1`，未超过 `max_attempts` 时置回 `pending`，否则 `failed` 并记录 `error_message`。
6. Cron 每 5 分钟扫描 `processing` 超过 90 秒或 `pending` 超时的任务，进行重试或失败标记。

D1/R2 一致性：

- 先写 R2，再写 D1；D1 失败则删除刚上传对象。
- 生图成功先写 `outfits`，再更新 job；使用 D1 batch 降低不一致。
- 定期清理无 D1 引用的孤儿 R2 对象。

公开响应脱敏规则：

- 允许返回：`id`、`title`、`scene_id`、`public_image_url`、`created_at`、单品基础品类/颜色。
- 禁止返回：`r2_key`、`private_r2_key`、`avatar_id`、`garment_ids_json`、`note`、淘宝店铺备注、商家原图链接、`provider_request_id`。

缓存头：

- 私密图：`Cache-Control: private, no-store`。
- 公开成品图：`Cache-Control: public, max-age=86400, immutable`。

### 阶段 4：前端改造与部署

1. 将原型内存 `state` 替换为真实 `fetch`：
   - `/api/avatars`
   - `/api/garments`
   - `/api/autotag`
   - `/api/upload`
   - `/api/generate` + `/api/generation-jobs/:id` 轮询
   - `/api/outfits`
2. 生成按钮提交后禁用，携带 `idempotencyKey`，每 2 秒轮询任务状态。
3. 管理后台 `/admin` 配置 Cloudflare Access 邮箱一次性验证码登录。
4. 推送私有 GitHub 仓库，Cloudflare Pages 关联仓库自动构建；绑定自定义域名。

---

## 6. 隐私、版权与未来对外开放演进

- **淘宝商家图**：必须转存到私密 R2，仅限个人私密衣橱与 AI 试穿参考；公开橱窗只展示最终个人穿搭成品图。
- **开源试衣模型许可**：自托管模型如 IDM-VTON、CatVTON 等多为非商用许可；个人自用无风险，商业化必须核对许可或使用正规商用 API。
- **对外开放不能只换上游地址**，还需补齐：
  1. 数据表启用 `owner_id`，从单管理员模型扩展为用户模型；
  2. 用户登录、配额、积分、计费、限流；
  3. 上传与生成内容 NSFW/合规审核；
  4. 隐私政策、删除权、生成内容标识；
  5. 公开橱窗审核与举报；
  6. `AIProvider` 适配层，兼容不同商用 `images/edits` 参数差异；
  7. 将 `MAGPIE_BASE_URL` / `MAGPIE_GATEWAY_KEY` 替换为商用按量计费 API。

建议现在就把 Magpie 调用封装为 `src/ai-provider.ts`，定义：

```ts
export interface AIProvider {
  autotag(image: ArrayBuffer): Promise<{ name: string; category: string; color: string; season: string; tags: string[] }>;
  editImages(input: { avatar: ArrayBuffer; garments: ArrayBuffer[]; prompt: string }): Promise<ArrayBuffer>;
}
```

---

## 7. 里程碑建议

| 里程碑 | 目标 | 验收标准 |
| :--- | :--- | :--- |
| M0 本地骨架 | Pages + 本地 D1/R2 + Mock Magpie | 上传返回 assetId，私密图可经鉴权预览 |
| M1 衣橱闭环 | upload → autotag → garments | 可增删查、筛选、自动打标 |
| M2 形象与橱窗 | avatars、outfits | 默认形象唯一，公开/私有字段脱敏正确 |
| M3 生图任务 | generate + generation-jobs | 返回 jobId，轮询成功，幂等防重复 |
| M4 安全部署 | Access、Secrets、自定义域名、Git 自动部署 | 未登录无法调用写接口，公网可访问公开橱窗 |
| M5 观测备份 | 日志、失败率、D1 导出、R2 生命周期 | 任务失败可定位，数据可恢复 |

---

## 8. 上线前验收清单

- [ ] `atelier-private` 未开启公共访问。
- [ ] 公开接口不返回任何私密 key、备注、商家图链接。
- [ ] 所有写接口在 Cloudflare Access 后，Functions 校验 Access JWT。
- [ ] Magpie 隧道启用 Service Token，Workers 携带 `CF-Access-Client-Id/Secret`。
- [ ] 上传限制大小、校验魔数、禁止 SVG、剥离 EXIF。
- [ ] 生成接口有 `idempotencyKey` 与每日次数上限。
- [ ] `generation_jobs` 有超时补偿与最大重试次数。
- [ ] 默认形象同 owner 唯一。
- [ ] D1 使用 migrations 管理。
- [ ] 私密图 `no-store`，公开图可缓存。
- [ ] 已配置 Cloudflare 用量告警与 D1 导出备份。

---

## 9. 结论

个人自用阶段可按本指南直接落地：先完成 M0–M3，再补 M4 安全部署与 M5 观测备份。对外开放前，必须完成用户体系、计费限流、内容审核、隐私合规与 AI Provider 适配层，不能仅替换上游地址。