# llm-eval-hub · 从夯到拉 LLM 能力评测平台

面向 Coding Agent 与大模型的「从夯到拉」公开评测平台，参考 [BUPT-GMC-4399/games-hub](https://github.com/BUPT-GMC-4399/games-hub) 的全栈技术栈与工程结构构建。

## 核心能力

- **评测主题**：创建包含标题、标准提示词（Prompt）与结构化验收标准的评测主题。
- **任意 Harness + LLM 实例**：在任意主题下自由添加评测实例，完整沉淀运行耗时、Input/Output/Cached/Total Token、预估成本、完整执行轨迹、产物大小、可在线浏览/下载的完整源码、结构化验收清单与沙盒可交互 HTML 报告。
- **从夯到拉分级榜**：`夯 / 顶级 / 人上人 / NPC / 拉完了` 五级榜单 + `待评级` 池；管理员可直接在榜单上拖拽卡片跨档位调整或同档排序，也可弹窗填写裁判评语；任意用户可针对具体分级结果选择立场（同意评级 / 给高了 / 给低了）发表评论，并参与主题综合评论区。
- **MCP 一键评测闭环**：内置 `rmcp` Streamable HTTP MCP 服务（`/mcp`）。复制平台生成的实例链接发给 Claude Code / Codex / Cursor / Antigravity 等 Agent，即可调用 `get_eval_task` 拉题并调用 `submit_eval_result` 自动回传全量证据。
- **游客即用 + 自动绑定**：游客免登录即可创建主题、添加实例、获取 MCP 链接、配置界面外观并发表评论；后续注册或登录账号时，自动将名下所有游客记录迁移绑定到正式账号。
- **克制视觉与个性化配置**：采用哑光石墨深色与极简浅色双主题一键切换，支持在「个人配置」中选择预设强调色（哑光琥珀 / 克制钴蓝 / 松石青 / 哑光赭红 / 纯灰墨）或自定义十六进制主题色（自动适配 WCAG 对比度）。

## 技术栈

- **后端**：Rust (2024) · Poem 3 · SQLx 0.8（内置 SQLite 零外部依赖启动）· Tokio · Argon2id · rmcp (Streamable HTTP)
- **前端**：React 19 · TypeScript · Vite 6 · Tailwind CSS v4

## 本地启动

1. 按需复制 `.env.example` 为 `.env`（生产部署请务必修改 `SEED_ADMIN_PASSWORD` 或设置 `SEED_DEMO_DATA=false`）。

2. 启动后端（默认初始化 `./data/eval_hub.db` 与演示数据，本地默认管理员账号 `admin` / `admin123`）：

```bash
cd backend
cargo run
```

3. 启动前端开发服务：

```bash
cd frontend
npm install
npm run dev
```

4. MCP 接入地址：`http://127.0.0.1:8080/mcp`
