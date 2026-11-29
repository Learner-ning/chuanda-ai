# 橱窗吧 · 个人穿搭橱窗

个人工作室使用一张人物图和一张衣物图创作穿搭作品。照片和生成结果进入私有衣橱，管理员可以发布作品、编辑标题和标签，也可以撤回发布。访客在首页按场景与标签浏览。

## 公网入口

访客首页已上线至 [chuanda.dpdns.org](https://chuanda.dpdns.org/)。生产 D1 已完成迁移；公开列表随管理员发布作品更新。当前生产配置仅启用访客功能。工作室在本机可用，云端启用还需 R2、管理员 Access 和可从 Worker 访问的 HTTPS 图像网关。

[生产配置](./wrangler.jsonc)用于默认 Workers Builds。[完整工作室配置](./wrangler.studio.jsonc)用于本地开发；云端条件齐备后，将其中 R2、队列和定时任务绑定合入生产配置，再启用云端工作室。

## 在本机打开

使用 Node.js 22.13 或更新版本。在新工作目录执行 `npm ci`，随后执行 `npm run dev`。本项目所在机器已使用 D 盘共享依赖，可直接执行后者。打开终端输出的本地地址，首页是访客橱窗，`/studio` 是工作室。开发服务器仅监听本机回环地址，启动时会应用 D1 迁移。

本地生图由 Magpie 提供。在根目录的 `.dev.vars` 中设置以下两项，模型填写本机 `magpie tools generate_image` 列出的已启用模型。该文件由 Git 忽略。

```dotenv
MAGPIE_BASE_URL=http://127.0.0.1:3425
MAGPIE_MODEL=codex/gpt-image-2
```

1. 在工作室的衣橱中分别添加人物形象和衣物，可填写品类、颜色、季节和标签。
2. 选择人物和衣物，填写场景与姿势，提交生成。任务可以在离开页面后继续执行。
3. 在作品中预览结果并选择发布。访客只能读取已发布作品；撤回后原公开图片地址也会失效。

## 目录导航

| 位置 | 内容 |
| --- | --- |
| [web](./web/) | React 与 TypeScript 界面、手机布局、品牌封面和上传压缩 |
| [worker.mjs](./worker.mjs)、[server](./server/) | Worker 入口、Access 管理员验证、衣橱、生成任务、橱窗和 Magpie 适配器 |
| [migrations](./migrations/) | D1 结构与版本化迁移 |
| [tests](./tests/) | 随版本交付的自动化回归用例 |
| [设计方案](./docs/design/) | [开发思路](./docs/design/开发思路.md)与[技术路线对比](./docs/design/技术路线对比.md) |
| [早期研究](./docs/research/)、[阶段任务](./docs/tasks/) | 原始方案草案和工程任务书 |
| [运维与验收](./docs/operations/) | 云端部署、恢复与模型效果记录 |
| `.local/state/` | 个人本地衣橱的持久数据，受 Git 忽略，备份时应包含整个目录 |
| `drafts/` | 可复建的验收素材、测试库、日志与阶段工具下载包，受 Git 忽略 |

## 验证与上线

`npm test` 运行回归测试。`npm run build` 检查前端类型并生成静态资源。`npm run check:deploy` 检查 Worker 打包及 Cloudflare 绑定。云端须先配置 D1、R2、队列、管理员 Access 应用和可达的 Magpie 网关，再将产品版本部署到生产。详细步骤见[部署与恢复](./docs/operations/deployment.md)和[模型验收记录](./docs/operations/model-acceptance.md)。
