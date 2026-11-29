# 为云端工作室建立管理员登录

线上工作室尚未配置管理员登录，访客橱窗不受影响。按下面步骤建好 Access 应用后，把结果告诉我，我会配置 Worker 并验证。

## 你会创建的服务

Cloudflare Access 会挡在 `/studio` 和 `/api/admin` 前面：未登录的访客会被要求先验证邮箱，验证通过后才进入自己的个人工作区。

## 操作步骤

1. 打开 [Cloudflare 控制台 · Access 应用](https://one.dash.cloudflare.com/070e1b63e79d07d7db64fc469fd4b62b/access/apps)（如显示的是新版菜单，对应「Zero Trust → Access → Applications」）。
2. 如果首次进入要求填写团队域名，按提示设置一个，例如 `learner`，得到类似 `https://learner.cloudflareaccess.com`。
3. 点击 **Add an application → Self-hosted**。
4. 应用名称填 `vitrine-studio`。在 Application domain 选择 `chuanda.dpdns.org`，路径填 `/studio`；再新增一条路径 `/api/admin`，保持同样的域名。
5. Session duration 保持默认 24 小时即可。「Public hostname」不要选 `*.workers.dev`，只用自定义域名。
6. 建一条 **Allow** 策略，Selector 选 **Emails**，值填你接收验证码的邮箱（也就是 Cloudflare 账号邮箱 `1011277958@qq.com` 即可）。如希望用 Google、GitHub 等账号登录，在 Settings → Authentication 里添加对应 Identity Provider。
7. 保存后回到应用列表，点进 `vitrine-studio`，在 **Overview** 页能看到 **Application Audience (AUD) Tag**，复制那串十六进制值。
8. 把下面三项发给我：团队域名（如 `learner`）、AUD Tag、登录用的邮箱。

## 我更省事的做法：给我一张 Access 令牌

如果你愿意，可以直接给我一个 **Account 级 Access 管理**的 API Token，我用官方 API 一次性建好应用和策略，省去手动点击：

1. 打开 [API Tokens](https://dash.cloudflare.com/profile/api-tokens)，点 **Create Custom Token**。
2. 权限选 **Account → Access: Apps and Policies → Edit**（若只想让我先看现状，选 Read）。
3. Account Resources 选择 `1011277958@qq.com's Account`。
4. 生成后把令牌发我，我只在本次会话使用，不写入仓库或日志。

拿到令牌后我会创建应用、配置策略、取回 AUD，再部署 Worker 并用浏览器验证。用完后你可以在同一页面吊销这个令牌。

## 我拿到后做什么

我会设置 `ACCESS_ISSUER`、`ACCESS_AUD`、`ADMIN_EMAIL` 三个运行时变量，重新部署 Worker，然后用内置浏览器验证：未登录访问 `/studio` 会被 Access 拦截，登录后能看到衣橱，`/api/admin` 接口同样受保护，访客橱窗保持公开。

云端生图按你的选择暂不接入。工作室会先支持整理衣橱、查看上传与作品；提交生成时会提示生成服务尚未配置，不会产生费用。等你准备好 HTTPS 图像网关再加回来。

## 说明

Access 是 Cloudflare Zero Trust 的免费层功能，个人使用不需要开通付费计划。应用建好后若发现路径写错，可以在应用里编辑，不影响已上线的 Worker。

本次核查记录：2026 年 11 月 29 日，`/studio` 返回 `503`（未配置登录），页面外壳正常显示「工作室尚未开放」，私有接口不读取任何数据。Cloudflare 的 API 通道可用（Wrangler 授权正常），但控制台网页经当前代理返回 `403`，所以网页端操作需要你在本机浏览器完成。

## 拿到令牌后的执行顺序

令牌准备好后执行下面两步，脚本都在 `drafts/ops/`，不会写入仓库。

```powershell
$env:CF_API_TOKEN='粘贴令牌'
node drafts/ops/access-apply.mjs --create     # 建应用、建 Allow 策略、输出 AUD
```

脚本会输出应用 ID、AUD 与受保护路径。确认 `self_hosted_domains` 同时包含 `/studio` 与 `/api/admin` 后再写入运行时变量：

```powershell
$env:ACCESS_ISSUER='https://<团队域名>.cloudflareaccess.com'
$env:ACCESS_AUD='上一步输出的 AUD'
node drafts/ops/access-secrets.mjs            # 写入三个 Worker Secrets
```

最后部署并验证：未登录访问 `/studio` 被 Access 重定向到登录页，登录后可读衣橱，`/api/admin` 同样受保护，访客首页保持公开。

注意：本地 `wrangler dev` 读取自定义环境变量时曾出现不生效（`LOCAL_STUDIO=1` 未被 Worker 看到），线上 Secret 通过 `wrangler secret put` 写入不受影响。若本地需要开放工作室，先用默认 `.dev.vars` 配合 `wrangler.studio.jsonc` 启动。
