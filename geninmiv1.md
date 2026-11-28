# ATELIER 个人 AI 穿搭橱窗：项目复盘与全栈开发实施指南

本文档汇总了截至目前已完成的方案评估与前端原型交付内容，并给出基于 **Cloudflare 免费全栈 + [yetone/magpie](https://github.com/yetone/magpie) 反代网关** 的完整工程搭建手册，涵盖架构设计、数据库建表、接口规范、部署流程及未来对外开放的平滑演进路径。

## 1. 已完成的工作清单

在进入正式后端开发之前，已完成以下四项核心决策与原型验证：

1. **平台与合规评估**：对比了微信小程序与 Cloudflare 独立站方案。鉴于微信小程序个人主体在“AI 人像换装/深度合成”与用户上传图片类目下面临严格审核与资质门槛，确定**首发采用 Cloudflare 托管的响应式 Web / PWA**，零审核阻塞且手机端可“添加到主屏幕”近似原生 App 使用。
2. **零固定月租技术架构定型**：采用 [Cloudflare Pages](https://www.cloudflare.com/products/pages/)（前端）、[Cloudflare Workers](https://www.cloudflare.com/plans/developer-platform/) / Pages Functions（后端接口）、[Cloudflare R2](https://www.cloudflare.com/products/r2/)（图片存储，免流量费，见 [R2 定价](https://developers.cloudflare.com/r2/pricing/)）和 Cloudflare D1（SQLite 元数据存储）。
3. **AI 推理与反代路线验证**：梳理了开源虚拟试衣生态（如 [IDM-VTON](https://github.com/yisol/IDM-VTON)、[ComfyUI-IDM-VTON](https://github.com/TemryL/ComfyUI-IDM-VTON)、[Awesome-Try-On-Models](https://github.com/Zheng-Chong/Awesome-Try-On-Models)）、免费云端算力（[Hugging Face Spaces ZeroGPU](https://huggingface.co/docs/hub/zh/spaces-zerogpu) 与 [Kolors Virtual Try-On Space](https://huggingface.co/spaces/Kwai-Kolors/Kolors-Virtual-Try-On)），并最终确定个人自用阶段采用 **[yetone/magpie](https://github.com/yetone/magpie)**（同类于 [cc-switch](https://github.com/farion1231/cc-switch) 的多供应商网关）统一反代视觉理解与图像编辑接口。
4. **可交互前端原型交付（`wardrobe_showcase.html`）**：已构建完整的单文件浏览器原型，包含四大模块：
   - **橱窗展示墙**：支持按场景筛选、点击查看单品溯源、一键复用搭配，以及“个人管理视角 / 访客公开视角”切换（公开视角隐藏私密穿搭与淘宝备注）。
   - **自由搭配台**：支持切换真实形象底图、多选衣橱单品、选择姿势与拍摄场景、模拟多阶段生图，并内置实时生成的 Magpie `/v1/images/edits` 请求 JSON 检查器。
   - **衣橱分类管理**：支持本地上传实拍图与淘宝商家图、一键模拟 AI 视觉自动打标，以及按来源、品类、季节和关键词筛选分流。
   - **真实形象库**：支持上传多张标准全身照、设置默认底图并一键带入搭配台。

## 2. 系统架构与组件职责

个人自用阶段的核心原则是**“全静态/无服务器托管 + 密钥绝不进前端 + 标准 OpenAI 兼容协议解耦”**。

| 架构层级 | 选用组件 | 核心职责 | 成本与边界 |
| :--- | :--- | :--- | :--- |
| **前端界面** | [Cloudflare Pages](https://www.cloudflare.com/products/pages/) | 托管静态页面与交互逻辑，支持移动端 PWA | 免费额度充裕 |
| **后端 API** | [Cloudflare Workers](https://www.cloudflare.com/plans/developer-platform/) / Pages Functions | 鉴权、读写 D1、图片上传转存 R2、拼装 Prompt 转发 Magpie | 隐藏所有网关地址与密钥 |
| **对象存储** | [Cloudflare R2](https://www.cloudflare.com/products/r2/) | 存储真实形象照、实拍单品、淘宝商家图、穿搭成品图 | 标准存储含免费额度，**零出站流量费**（[R2 定价](https://developers.cloudflare.com/r2/pricing/)） |
| **关系数据库** | Cloudflare D1 (SQLite) | 存储形象记录、衣服分类标签、橱窗成品与异步任务状态 | 免费额度满足个人长期使用 |
| **AI 反代中枢** | [yetone/magpie](https://github.com/yetone/magpie) + Cloudflare Tunnel | 暴露 `/v1/chat/completions`（自动打标）与 `/v1/images/edits`（多图换装生图） | 复用自有订阅或中转 Key，需本地开机或轻量 VPS Docker 常驻 |
| **访问控制** | Cloudflare Access (Zero Trust) | 保护管理后台与写接口，防止公网盗刷反代额度 | 个人使用免费 |

## 3. 数据库 Schema 设计（Cloudflare D1）

建议在项目根目录新建 `migrations/0001_init.sql`，使用 4 张核心表即可支撑全部业务与异步生图状态追踪：

```sql
-- 1. 个人真实形象底图库
CREATE TABLE IF NOT EXISTS avatars (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT DEFAULT '',
  r2_key TEXT NOT NULL,
  image_url TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. 衣橱单品库（自有实拍 + 淘宝商家图统一分流）
CREATE TABLE IF NOT EXISTS garments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('self', 'taobao')),
  category TEXT NOT NULL,          -- 上衣 / 外套 / 下装 / 连衣裙 / 鞋包
  color TEXT DEFAULT '',
  season TEXT DEFAULT '四季',       -- 春秋 / 夏季 / 冬季 / 四季
  tags_json TEXT DEFAULT '[]',     -- AI 自动识别的风格与材质标签
  note TEXT DEFAULT '',            -- 尺码、价格、淘宝店铺备注（公开页严格屏蔽）
  r2_key TEXT NOT NULL,
  image_url TEXT NOT NULL,
  cutout_r2_key TEXT DEFAULT '',   -- 可选：白底抠图后的 R2 路径
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_garments_filter
  ON garments (source_type, category, season);

-- 3. 穿搭橱窗成品库
CREATE TABLE IF NOT EXISTS outfits (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  garment_ids_json TEXT NOT NULL,  -- JSON 数组，记录关联的单品 ID
  pose TEXT NOT NULL,
  scene_id TEXT NOT NULL,
  scene_prompt TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  image_url TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0, -- 0=仅自己可见，1=公开橱窗可见
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_outfits_public
  ON outfits (is_public, scene_id, created_at DESC);

-- 4. 异步生图任务表（防止生图耗时 20-45 秒触发请求超时）
CREATE TABLE IF NOT EXISTS generation_jobs (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
  payload_json TEXT NOT NULL,
  outfit_id TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

## 4. 从零建立项目的完整开发流程

### 第一阶段：部署 Magpie 反代网关与内网穿透

1. **安装并启动 Magpie**：
   - **本地电脑模式**：在 macOS / Windows / Linux 安装运行 [yetone/magpie](https://github.com/yetone/magpie)，在面板中配置好用于图像分类的视觉模型（如 Gemini Flash / GPT-4.1-mini）和用于多图参考生图的图像编辑模型（如 `openai/gpt-image-1` 或火山方舟 Seedream）。
   - **服务器常驻模式（推荐）**：在轻量云主机上使用官方镜像 `ghcr.io/yetone/magpie:latest`（参考 [Magpie 官方文档](https://github.com/yetone/magpie/blob/main/docs/reference.md)）通过 Docker Compose 24 小时运行。
2. **开启局域网共享并签发网关 Key**：
   - 在 Magpie 中打开「设置 → 在局域网共享」（默认监听 `3425` 端口）并新建一个专用网关 Key（参考 [Magpie Issue #545](https://github.com/yetone/magpie/issues/545)）。
   - 本地验证接口连通性：使用 `Authorization: Bearer <MAGPIE_GATEWAY_KEY>` 向 `http://127.0.0.1:3425/v1/images/edits` 发起测试请求。
3. **配置 Cloudflare Tunnel**：
   - 在运行 Magpie 的机器上安装 `cloudflared`，创建一条 Tunnel 将本地 `http://127.0.0.1:3425` 映射到自定义私有子域名（例如 `https://magpie-gw.yourdomain.com`）。
   - 建议在 Cloudflare Zero Trust 中为该子域名加一层 Service Token 校验，确保只有你的 Workers 才能访问此隧道。

### 第二阶段：初始化 Cloudflare 项目与存储资源

推荐使用 Vite + React（或直接沿用已交付的轻量单页架构）配合 Cloudflare Pages Functions，目录结构保持扁平清晰：

```text
atelier-wardrobe/
├── migrations/
│   └── 0001_init.sql          # D1 建表脚本
├── functions/
│   └── api/
│       ├── _middleware.ts     # 统一鉴权与错误处理
│       ├── upload.ts          # 图片上传并写入 R2
│       ├── autotag.ts         # 调用 Magpie 视觉模型自动分类打标
│       ├── garments.ts        # 衣橱增删改查
│       ├── avatars.ts         # 真实形象库增删改查
│       ├── generate.ts        # 提交生图任务 / 调用 Magpie /v1/images/edits
│       └── outfits.ts         # 橱窗成品列表（区分公开与私有字段）
├── public/
│   └── index.html             # 前端页面（可基于已生成的原型改造）
└── wrangler.toml              # Cloudflare R2 / D1 绑定配置
```

依次执行以下 CLI 命令完成资源初始化：

```bash
# 1. 登录 Cloudflare 并创建 D1 数据库与 R2 存储桶
npx wrangler login
npx wrangler d1 create atelier-db
npx wrangler r2 bucket create atelier-assets

# 2. 执行建表迁移（本地与远程）
npx wrangler d1 execute atelier-db --local --file=./migrations/0001_init.sql
npx wrangler d1 execute atelier-db --remote --file=./migrations/0001_init.sql

# 3. 写入后端机密变量（绝不写入前端代码或 Git 仓库）
npx wrangler pages secret put MAGPIE_BASE_URL
npx wrangler pages secret put MAGPIE_GATEWAY_KEY
npx wrangler pages secret put ADMIN_PASSWORD
```

`wrangler.toml` 核心绑定示例：

```toml
name = "atelier-wardrobe"
compatibility_date = "2026-11-01"
pages_build_output_dir = "public"

[[d1_databases]]
binding = "DB"
database_name = "atelier-db"
database_id = "<替换为创建时返回的 database_id>"

[[r2_buckets]]
binding = "ASSETS_BUCKET"
bucket_name = "atelier-assets"
```

### 第三阶段：实现核心后端接口（Pages Functions）

下表列出必须实现的 6 个核心接口与权限边界：

| 路由 | 方法 | 鉴权要求 | 核心逻辑 |
| :--- | :--- | :--- | :--- |
| `/api/upload` | `POST` | 仅管理员 | 接收前端上传的图片（含淘宝商家图），生成 UUID 路径存入 R2，返回持久化访问 URL（彻底规避淘宝外链防盗链与失效问题） |
| `/api/autotag` | `POST` | 仅管理员 | 将刚上传的图片转发至 `${MAGPIE_BASE_URL}/chat/completions`，要求视觉模型严格输出 `{ name, category, color, season, tags }` JSON |
| `/api/garments` | `GET` / `POST` / `DELETE` | 仅管理员 | 读写 `garments` 表，支持按 `source_type`、`category`、`season` 和关键词分流查询 |
| `/api/avatars` | `GET` / `POST` / `PATCH` / `DELETE` | 仅管理员 | 管理个人真实形象底图并切换 `is_default` 标记 |
| `/api/generate` | `POST` | 仅管理员 | 从 R2 读取选中的形象图 + 多件单品图，拼装 `multipart/form-data` 调用 `${MAGPIE_BASE_URL}/images/edits`，拿到生成图后转存 R2 并写入 `outfits` 表 |
| `/api/outfits` | `GET` / `PATCH` / `DELETE` | `GET` 可公开，写操作仅管理员 | 公开访问时**仅返回 `is_public = 1` 的成品图与基础单品品类**，严格过滤 `garments.note` 等私有备注与原始商家图链接 |

**工程防超时要点**：
- 图像编辑模型单次推理通常耗时 15–45 秒。建议在 `/api/generate` 中使用 `context.waitUntil()` 异步执行生图并更新 `generation_jobs` 状态表，前端每 2 秒轮询 `/api/generate?jobId=xxx`，避免长连接超时或用户重复点击造成多次扣费/触发风控。

### 第四阶段：前端改造、安全加固与部署上线

1. **将原型接入真实接口**：把 `wardrobe_showcase.html` 中现有的内存 `state` 和模拟定时函数，替换为对 `/api/avatars`、`/api/garments`、`/api/autotag`、`/api/generate` 和 `/api/outfits` 的真实 `fetch` 调用。
2. **后台访问保护**：在 Cloudflare Zero Trust 中为 `/admin` 路径或整个管理域名配置 **Cloudflare Access**（邮箱一次性验证码登录），无需自己写复杂的账号注册与找回密码系统。
3. **关联 Git 自动部署**：将代码推送至私有 GitHub 仓库，在 Cloudflare Pages 控制台关联该仓库，每次 `git push` 自动构建上线，绑定自定义域名即可在手机与电脑端随时访问。

## 5. 隐私、版权与未来对外开放演进

- **淘宝商家图与版权边界**：所有淘宝商品图务必下载转存到自己的 R2 存储桶中，且仅限在个人私密衣橱与 AI 试穿参考中使用；公开橱窗只展示最终生成的个人穿搭成品图，避免直接对外分发商家原图引发版权问题。
- **开源试衣模型的商用许可注意**：如果后续希望将部分推理切换为自托管开源模型（如 [IDM-VTON](https://github.com/yisol/IDM-VTON)、CatVTON 等），需提前核对协议——社区调研显示多数开源试衣模型为非商用许可（见 [开源试衣模型许可对比](https://fashiolabs.com/blog/open-source-virtual-try-on-compared)），仅自用无风险，商业化对外开放时必须选用明确允许商用的权重或正规 API。
- **平滑过渡到对外开放（零业务代码重写）**：
  1. **替换 AI 上游**：个人订阅反代不可用于公网多用户并发（易触发风控封号）。对外开放时，只需把 Workers Secrets 中的 `MAGPIE_BASE_URL` 和 `MAGPIE_GATEWAY_KEY` 替换为正规按量计费的商用 API，例如 [fal.ai 虚拟试衣 API](https://fal.ai/explore/virtual-try-on-apis)（如 [FASHN v1.5](https://fal.ai/models/fal-ai/fashn/tryon/v1.5) 约 $0.075/次、[FASHN v1.6](https://fal.ai/models/fal-ai/fashn/tryon/v1.6) 或 Kling Kolors v1.5 约 $0.07/次）或官方图像编辑 API。
  2. **补齐商业化防护**：接入用户登录系统（如 Clerk / Supabase Auth）、生图积分/次数限流，以及上传图片与生成结果的 NSFW 内容安全审核。
