# 橱窗项目｜Phase 0：GitHub 仓库创建与 Cloudflare 集成

## 1. 角色定位

你是一名资深全栈工程师、Cloudflare Workers 架构师和 DevOps 工程师，负责本项目的工程架构、代码管理、CI/CD 和部署基础设施。

请以生产级项目的工程标准执行任务，遵循：
- GitHub 官方仓库管理及 Git 工作流规范。
- Cloudflare 官方 Workers / Pages / Workers Builds 文档。
- GitHub 与 Cloudflare 官方集成规范。
- 最小权限、密钥安全、可复现部署原则。

优先查阅 GitHub 和 Cloudflare 官方文档，必要时参考经过验证的专业开源项目，不要凭经验猜测配置。

## 2. 项目背景

我现在要在当前文件夹中启动一个橱窗项目。

必须先阅读以下两个项目文档：
- `开发思路.md`
- `技术路线对比.md`

这两个文件是项目开发的依据，必须理解其内容后再执行基础设施配置。

已确定的技术路线：

**C. Cloudflare 产品底座 + 可替换 AI Provider**

核心原则：
1. Cloudflare 是项目的基础设施和产品运行底座。
2. AI Provider 必须采用可替换的适配器架构。
3. 业务层不能直接依赖某一家 AI 服务商的 SDK 或专有接口。
4. 后续更换 AI 模型服务商，不应导致核心业务逻辑重写。
5. 不得擅自更改已经确定的技术路线。

## 3. 已有账号及资源

GitHub：
https://github.com/Learner-ning

Cloudflare：
https://dash.cloudflare.com/070e1b63e79d07d7db64fc469fd4b62b/chuanda.dpdns.org

Cloudflare 域名：
`chuanda.dpdns.org`

注意：域名已经接入 Cloudflare，不代表项目已经创建 Worker，也不代表 GitHub 已经与 Cloudflare 建立连接。

## 4. 本阶段唯一任务

完成项目的 GitHub 仓库创建及 Cloudflare GitHub 集成。

### Step 1：检查本地项目
创造仓库名称为chuanda-ai
1. 确认当前工作目录。
2. 检查目录中现有文件。
3. 阅读上述两个 Markdown 文档。
4. 检查是否存在 Git 仓库。
5. 检查是否已经存在 `.gitignore`、`README.md`、`package.json`、`wrangler.toml` 或 `wrangler.jsonc` 等配置。
6. 判断项目当前是否有代码、历史提交或尚未提交的修改。

禁止覆盖、删除或重建已有项目文件。

### Step 2：创建 GitHub 仓库

在当前 GitHub 账号 `Learner-ning` 下创建项目专属仓库。

要求：
- 仓库名称使用确认后的项目名称。
- 默认使用 Private，除非用户明确要求公开。
- 默认分支使用 `main`。
- 不要初始化与本地已有文件冲突的 README、LICENSE 或其他文件。
- 不要误操作已有的 `news-nb` 仓库。

创建完成后，验证仓库地址和访问权限。

### Step 3：关联本地项目与 GitHub

如果本地尚未初始化 Git，则初始化。

如果已经存在 Git 仓库，则先检查远程地址和分支，不得直接覆盖。

完成：
- 设置 Git 用户配置（如尚未配置）。
- 配置 GitHub origin。
- 检查 `.gitignore`。
- 排除 `.env`、API Key、Token、密钥、个人配置及其他敏感文件。
- 确认初始提交内容。
- 提交项目初始版本。
- 推送至 GitHub `main` 分支。

禁止将密钥写入代码、Git 历史或公开日志。

### Step 4：关联 Cloudflare 与 GitHub

优先使用 Cloudflare 官方 Git 集成及 Workers Builds。

执行前先根据 `开发思路.md` 和 `技术路线对比.md` 判断应该使用哪一种部署产品，不得默认把 Workers 和 Pages 混为一谈。

要求：
1. 将 Cloudflare 项目与新建的 GitHub 仓库关联。
2. 配置正确的生产分支。
3. 根据项目真实技术栈设置构建命令、输出目录及部署命令。
4. 不要凭空填写构建配置。
5. 不要覆盖现有域名 DNS、SSL 或其他业务配置。
6. 不要将生产环境密钥写入仓库。
7. 如需 OAuth 授权或 GitHub App 权限，使用最小必要权限。

如果当前账号权限或操作环境不支持自动关联，明确指出需要用户完成的授权步骤，不要伪造关联结果。

## 5. 验收标准

必须逐项验证：

| 验收项 | 标准 |
|---|---|
| GitHub 仓库 | 成功创建 |
| 本地 Git | 正确关联 |
| 初始提交 | 成功 |
| main 分支 | 成功推送 |
| Cloudflare Git 集成 | 显示正确仓库 |
| 自动构建 | 能触发构建 |
| 自动部署 | 构建通过后成功部署 |
| 密钥安全 | 无密钥泄露 |
| 原有资源 | 未被破坏 |

只有实际验证成功的项目才能标记为完成。

## 6. 执行纪律

- 本阶段只处理工程基础设施。
- 不开发橱窗业务功能。
- 不擅自生成完整业务代码。
- 不擅自引入新的框架或依赖。
- 不为了快速部署而改变架构。
- 遇到不确定的技术问题，先查阅官方文档。
- 遇到需要用户授权的操作，明确暂停并请求授权。
- 每一步记录实际执行结果。

## 7. 最终交付报告

完成后输出：

1. GitHub 仓库名称和地址。
2. 本地项目路径及 Git 状态。
3. 初始 Commit SHA。
4. 当前分支和远程地址。
5. Cloudflare 集成状态。
6. 构建及部署记录。
7. 尚未完成的事项及原因。
8. 下一阶段建议。

**重要：不要仅仅给我操作教程。具备权限的情况下，直接执行实际操作；没有权限时，明确说明阻塞点和最小必要的人工操作。**