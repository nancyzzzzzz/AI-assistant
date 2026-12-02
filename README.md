# 自然小问号 · 蚯蚓探究平台

独立的新项目，不覆盖原设计思维平台。学生端 + Node.js API 后端 + SQLite 持久化数据库 + 教师后台。无需 npm 安装依赖，需 Node.js 22.13+。两组固定姓名由后端 `server/model.mjs` 管理，学生只选择姓名，不选组；同名学生可恢复上次进度。

## 任务设计

- 对照组（12人）：任务1 我的研究问题 → 任务2 实验设计。
- 实验组（12人）：K 我已经知道什么 → W 我想知道什么 → D 我打算怎么找答案 → L 我学到了什么。
- K、L 只填写、提交，不出现 AI，不调用 AI 接口。W、D 两组均先独立填写，提交后原稿固定在左侧，中间自由对话，右侧为三项总结。只有服务端检测到本任务 AI 回复中依次出现带非空实质内容的“过去：”“现在：”“将来：”（也兼容“未来：”）才解锁总结；不从学生消息检测，不自动代填。三项填写完成并提交，下一任务才解锁。所有门槛均在后端校验，不仅是界面控制。
- 总结识别是格式规则，不代表对科学内容或真实性的判断；AI 需按约定格式输出。未提供实际两组智能体配置和人设，所以保留两组独立的接入配置，平台不会自行给两组设定新的教学干预。
- 两组均可从当前进度继续；教师导出保留原始答案、时间、逐轮对话、总结解锁来源消息、学生总结、草稿及完成情况。

## 本地运行

1. 安装 Node.js 22.13 或更新版本（推荐 Node 22 LTS 最新补丁）。在解压目录打开终端，复制 `.env.example` 为 `.env`（Windows PowerShell: `Copy-Item .env.example .env`；macOS/Linux: `cp .env.example .env`）。
2. 修改 `.env`：设置自己的 `ADMIN_PASSWORD`。仅体验流程时设置 `AI_MODE=mock`，此模式下输入“请总结”可触发模拟总结，**不用于正式教学**。
3. 执行 `npm start`。学生端 `http://localhost:3000/`，教师后台 `http://localhost:3000/admin`。测试 `npm test`。
4. 正式使用前将 `AI_MODE` 改成 `coze`，并填入实际密钥及两组智能体 ID。请使用与智能体发布渠道相匹配的 API 域名。所有密钥都在服务端，禁止写入 public/config.js。

## 接入自己的 Coze 智能体或工作流

智能体方式：`COZE_TOKEN`、`COZE_BOT_A`（对照）、`COZE_BOT_B`（实验）。若不同 Token，分别填写 `AI_TOKEN_A`、`AI_TOKEN_B`。采用 Coze 非流式 chat 接口、轮询状态、获取 assistant answer。对话上下文通过后端传入，独立按学生和任务保存。

工作流方式：设置 `AI_MODE_A=workflow` 和/或 `AI_MODE_B=workflow`、对应 `WORKFLOW_URL_A/B`，以及对应 token。适配器发送 `student_id, task_stage, task_context, user_query, conversation_context, initial_answer`；若现有工作流入参或返回结构不同，需要修改 `server/ai.mjs` 中 workflow 分支。支持常见文本返回字段，如 `answer`、`output`、`content`、`data`。兼容 OpenAI chat completions 的接口可设置 `AI_MODE_A/B=openai`、`OPENAI_URL_A/B`、`OPENAI_MODEL_A/B`、`AI_TOKEN_A/B`；可选 `AI_INSTRUCTIONS_A/B`。

请在两组原有智能体提示词中加统一的输出协议（不改变各组既定教学设计）：

> 需要总结本任务时，按三个独立字段依次输出“过去：具体内容”“现在：具体内容”“将来：具体内容”。三个字段都应有实际内容。尚未形成总结时不要输出空模板。使用适合小学生的中文，避免伤害动物，引导观察后将蚯蚓放回适宜环境。

已实现接口适配，但没有你的真实 Token、Bot ID 或工作流地址，因此未完成真实 Coze 联调。正式上课前务必分别用两组账号验证一次。

## 部署（GitHub + 腾讯云）

建议使用一个新建的**私有** GitHub 仓库，避免将未成年人姓名与学习数据公开。上传源代码，不上传 `.env` 或 `data`。

推荐同域部署：将项目部署到支持长期运行 Node.js 22 的服务器/容器（如腾讯云轻量应用服务器/CVM），运行 `npm start` 或使用 Dockerfile，端口 3000，反向代理 HTTPS。配置持久磁盘保存 `data/`。可以直接打开学生端及 `/admin`，无需配置跨域。Docker 容器务必把 `/app/data` 挂载到持久卷，后端设置真实环境变量。

如果继续用 EdgeOne Pages：Pages 只发布 `public/` 目录（静态前端，不运行本项目的 SQLite Node 后端）。修改 `public/config.js` 的 `NATURE_API_BASE` 为单独部署的 HTTPS 后端域名，并在后端设置 `ALLOWED_ORIGINS` 为实际 Pages 域名。教师页面用 `/admin.html`。**不能只把整个 zip 当作静态网页上传并期待后端正常存储。** 若改用云函数，须先改造 API 入口和持久数据库；本版不假定已有服务器或数据库权限。

## 教师后台和数据管理

`/admin` 输入 `ADMIN_PASSWORD` 后查看学生进度及逐任务详情，下载任务 CSV、完整对话 CSV、完整 JSON。CSV 带 UTF-8 BOM，Excel 可直接打开。数据库默认 `data/nature.sqlite`，重启仍保留数据。停服后备份整个 data 目录；运行中建议使用 SQLite 正规备份流程。不要删除数据目录或在不同实例之间使用各自的本地库。单实例部署，不建议直接横向扩展。

仅姓名登录便于低龄学生使用，但不能验证真实身份，学生可能选错姓名、访问别人的记录；不宜在公网无保护开放。可启用共享课堂口令 `CLASS_CODE` 并限制访问范围；共享口令仍不能防止班内冒名。教师密码须强随机且使用 HTTPS，勿公开学生名单、导出文件或数据库。AI 请求以匿名编号传递，但学生自由输入可能含个人信息，需遵循学校数据保护要求。没有自动向外部服务发送姓名。
