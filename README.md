# chuanda-ai

个人 AI 穿搭橱窗采用 Cloudflare Workers 承载网站与 API。业务层通过可替换的 AI Provider 接口调用模型。当前阶段仅包含部署验收用的 Worker，`GET /health` 返回 `{"status":"ok"}`。

## Workers Builds 配置

| 设置 | 值 |
| --- | --- |
| GitHub 仓库 | `Learner-ning/chuanda-ai` |
| Worker 名称 | `chuanda-ai` |
| 生产分支 | `main` |
| 项目根目录 | 仓库根目录 |
| 构建命令 | 留空，当前入口为原生 JavaScript 模块 |
| 部署命令 | `npx --yes wrangler@4.169.0 deploy` |

Wrangler 从 `wrangler.jsonc` 读取入口。当前项目无需填写静态输出目录。首次验收使用 Cloudflare 为此 Worker 分配的 `workers.dev` 地址。

本地检查部署包可运行 `npx --yes wrangler@4.169.0 deploy --dry-run --outdir drafts/worker-bundle`。云端验收时，在 Worker 的构建历史中核对 `main` 提交 SHA 和成功状态，在部署记录中确认对应版本已激活，再访问该部署的 `/health`。
