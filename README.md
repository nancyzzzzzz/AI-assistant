# 自然小问号 V1.4｜腾讯云 EdgeOne Pages Blob 版

独立项目，保留 V1.3 学生界面、24 人固定分组和教师数据导出。改用与原设计思维平台相同的 Cloud Functions + Express + EdgeOne Blob SDK（0.0.16）架构。无需 KV 申请、绑定或独立服务器。默认 Blob 命名空间 `nature-question`，对象前缀 `nature-question/v1/`，强一致性读取。没有临时文件存储回退，存储失败时明确报错。

## 1. GitHub 与构建设置

1. 先备份已有数据。将 ZIP 内全部文件上传到自然小问号自己的私有 GitHub 仓库根目录，不要上传到原设计思维平台仓库。**删除旧版 `functions/` 目录**（特别是 `functions/api/[[default]].js`），保留新版 `cloud-functions/express/[[default]].js`、`lib/`、`public/`、`tests/` 等。若上传采用覆盖方式，旧版文件不会自动删除，需在 GitHub 手动删除旧文件。不要删除任何线上存储空间。
2. EdgeOne Pages 中继续使用现有项目及 GitHub 关联；生产分支保持实际默认分支。
3. 框架预设 Other / 其他；根目录 `./`；安装命令 `npm install`（本次必须安装依赖）；构建命令 `npm run build`；输出目录 `public`。Node.js 20（`edgeone.json` 已指定 20.18.0），Cloud Functions 超时配置 90 秒。前端请求使用同域 `/express/api/...`，不需要配置外部后端域名。

## 2. 环境变量（已有的保留）

| Key | Value |
|---|---|
| AI_MODE | coze |
| COZE_BASE | https://api.coze.cn |
| COZE_TOKEN | 共用个人访问令牌（允许访问两个已发布的智能体） |
| COZE_BOT_A | 对照组智能体 ID |
| COZE_BOT_B | 实验组智能体 ID |
| ADMIN_PASSWORD | 自己设置强随机教师后台密码 |
| BLOB_STORE_NAME | nature-question（可选，未填时自动使用该名称） |
| SESSION_SECRET | 可选；独立强随机会话签名密钥，不填则使用 ADMIN_PASSWORD |

不需要 PORT、DB_PATH、ALLOWED_ORIGINS。若用不同 Token，分别填写 AI_TOKEN_A、AI_TOKEN_B；同一个 Token 不用填这两项。若有不同组工作流则设置 AI_MODE_A/B=workflow、WORKFLOW_URL_A/B，并配置相应 Token；接口入参需和实际工作流一致。可兼容 OpenAI 接口（AI_MODE_A/B=openai、OPENAI_URL_A/B、OPENAI_MODEL_A/B）。`AI_MODE=mock` 仅供模拟流程测试，正式课堂必须改回 coze。不要把密钥写进源码、GitHub 或 public/config.js。变量设置在当前部署使用的环境（生产或预览）中，修改后重新部署。

## 3. Blob 存储（不用 KV）

`BLOB_STORE_NAME=nature-question` 可选；默认使用此独立命名空间。EdgeOne Cloud Functions 内的 Blob SDK 会使用运行环境的部署凭据，无需自行申请 KV，也不必添加 Blob Token 或绑定变量。官方文档说明部署后触发请求即可创建命名空间和对象。不要使用原设计思维项目的命名空间。若平台账号或项目实际未提供 Blob 服务权限，则需检查腾讯云控制台或联系平台支持，代码无法绕过权限。

官方文档：https://pages.edgeone.ai/zh/document/blob-storage

## 4. 部署后自检

访问实际站点域名 + `/express/api/health`：应得到 JSON，version=1.4.0、storageType=blob、ok=true、storage=ready、adminConfigured=true、mode=live；普通智能体模式下 cozeConfigured=true 仅代表配置存在，不代表令牌有效。若 404 或返回 HTML，检查构建日志是否识别 cloud-functions 目录、仓库根目录是否正确、是否为新部署。若 storage=blob_unavailable，检查 Cloud Functions 和 Blob 服务是否正常。若 roster 可打开但无法登录，检查 Blob 和 ADMIN_PASSWORD。health 中 classCodeRequired 应为 false。

学生端 `/` 直接下拉选择姓名，无课堂口令；封面右上角「教师后台」跳转 `/admin.html`，仍需教师密码；`/express/api/roster` GET 返回姓名和编号（不显示分组）。建议使用正式稳定域名，而非短期预览地址。

正式使用前：用授权的测试学生验证两组 W、D 真正回复且三段总结能够解锁，检查后台导出。在教师后台点击“测试 A”或“测试 B”，分别模拟两组；可选择重置测试账号。测试记录独立存储，正式名单与导出均不包含测试账号。课堂后导出 CSV 和 JSON，并核对导出记录。

## 5. 任务规则（保持不变）

- 对照组（12人）：W 研究问题 → D 实验设计。
- 实验组（12人）：K 我已经知道什么 → W 我想知道什么 → D 我打算怎么找答案 → L 我学到了什么。
- K、L 仅学生自主填写，无 AI 或总结栏，后端也拒绝 AI 调用。W/D 先提交独立想法，固定在左侧；中间自由对话；右侧仅检测本任务 AI 回复中的完整“过去：…、现在：…、将来：…”（兼容未来）后解锁，由学生自己填，不自动代填。全部完成后进入下一任务。
- 两组智能体人设保持独立。建议两组人设都要求仅在需要总结时按三项独立字段输出，不输出空模板。三段式识别为文本格式检测，并非科学正确性判断。
- 教师后台保留逐人任务进度、原始答案、逐轮对话、总结来源、学生总结、草稿及完成时间；导出 CSV（UTF-8 BOM）和 JSON。

## 6. 数据安全与局限

每名学生有独立 Blob 主记录；草稿单独存储，提交及对话按版本记录并写入独立备份键 `nature_v11_backup_...`，可在教师后台查看历史快照及手动恢复（先备份现有记录；恢复前让学生退出）。客户端写入携带版本与最近确认的快照键，主记录落后时优先读取该快照；如果快照还不可见则拒绝写入，避免从已知旧版本继续。保存 AI 用户消息后再调用 Coze，失败记录保留；相同请求编号且已完成的回复不会再次调用。AI 请求总时限默认 25 秒，可通过 AI_TIMEOUT_MS 调整（1000–45000 毫秒）；如果上游已经接受请求但回复超时，手动重试仍可能在 Coze 产生额外调用，不是全局 exactly-once。当前浏览器标签页的 sessionStorage 保留草稿与待重试请求，刷新仍可恢复；关闭标签页后不保证本地草稿仍在。读取接口遇网络或同步错误会自动重试一次；提交及 AI 请求不盲目自动重发。Blob 使用强一致性读取，避免默认缓存导致的读旧记录，但不提供此项目所需的跨对象事务；版本检查及备份不能彻底消除同时写入的覆盖风险。课堂中每名学生使用一台设备、一页浏览器，不要重复选同一姓名同时写入；发生同步提示请稍后重试或重新登录，避免连续重复提交；课后备份导出。如需要严格跨设备并发或强一致性，应另用事务型云数据库。

只选姓名的方式不能验证学生本人身份；取消共享课堂口令后，知道网址的人可能查看名单、冒名登录并访问或修改学生记录。正式使用前应在部署侧配置仅授权班级可访问的访问控制；仅私有仓库或不公开网址不能替代身份验证。项目涉及未成年人姓名与自由输入，使用私有仓库、限制站点访问范围，谨慎分享链接和导出数据。正式课堂应先征得必要授权；不要将姓名或个人敏感信息输入智能体。Coze 请求使用编号（而非姓名）作为 user_id，但自由输入可能含个人信息。教师后台应设置强密码，使用 HTTPS。不要向公众开放学生名单。

## 7. 验证范围

`npm run build` 已通过（含 6 项自动化综合测试），测试通过实际 Blob 适配器和模拟 Blob SDK、模拟 Coze HTTP 请求覆盖两组任务、K/L 无 AI、原始答案锁定、总结解锁、权限、备份分页、数据恢复、导出、两组 Bot 路由、封面入口及 AI 超时。当前运行环境无法访问 npm registry（DNS EAI_AGAIN），因此未能安装真实 npm 依赖或启动实际 Express 服务；已完成入口文件语法检查，未进行腾讯云线上部署或真实 Blob/Coze 联调。腾讯云安装命令不可留空，部署后必须进行自检。健康接口会写入并读取一个固定、不含学生信息的探针对象，以验证 Blob 基本可用性；不代表全部功能已经线上验证。

## 8. 从 V1.3 升级

删除旧 `functions/` 路由，上传新版完整源码；移除 `CLASS_CODE`（如有），无需 `NATURE_KV` 绑定，不要删除旧数据。此前在 KV 或 SQLite 中产生的数据不会自动迁移到 Blob，若有实际学习记录，请先导出备份并在正式课堂前迁移。新版本的 Blob 命名空间与前缀固定，后续升级请保持不变。备份分页与恢复仍保留；避免同一学生使用多台设备同时写入。学生仅姓名选择登录，因此部署侧访问控制及数据保密仍不可忽略。
