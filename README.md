# llm-eval-hub

面向 Coding Agent 与大模型的「从夯到拉」公开实测平台 —— 以可验证证据为核心，通过内置 Streamable HTTP MCP 闭环完成评测拉题、证据归档与五级榜单评审。

![Rust 2024](https://img.shields.io/badge/Rust-2024-000000?logo=rust)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000)
![SQLite](https://img.shields.io/badge/SQLite-Embedded-003B57?logo=sqlite)
![MCP](https://img.shields.io/badge/MCP-Streamable%20HTTP-2C2E33)

---

## 核心特性

- **评测主题与结构化验收**：自由创建评测主题，沉淀标准 Prompt、分类标签与带权重的结构化验收清单。
- **任意 Harness × LLM 实测归档**：在任意主题下添加评测实例，完整记录耗时、Input/Output/Cached/Total Token、预估成本、产物大小、执行轨迹、可在线浏览/下载的完整源码包，以及沙盒隔离的可交互 HTML 报告（`iframe` 无 `allow-same-origin`）。
- **「从夯到拉」分级榜与变更审计**：`夯 / 顶级 / 人上人 / NPC / 拉完了` 五级榜单 + `待评级` 池；管理员支持跨档拖拽排序、边缘自动滚动与裁判评语记录，并留存分级变更日志；社区成员可针对单条分级表达立场（同意评级 / 给高了 / 给低了）或参与主题综合讨论。
- **模型视角总览**：跨主题聚合各模型的历史实测表现、档位分布与关键遥测指标。
- **MCP 一键评测闭环**：内置 `rmcp` Streamable HTTP 服务（`/mcp`），复制实例链接发给 Claude Code、Codex、Cursor、Antigravity 等 Agent 即可自动拉题并回传全量证据。
- **游客即用 + 自动绑定**：免登录即可创建主题、生成实例链接、调整外观配置与发表评论；后续注册或登录账号时，自动将名下游客记录迁移至正式账号。
- **哑光石墨双主题与自定义强调色**：深色 / 浅色一键切换，支持 5 套 WCAG AA 预设强调色或自定义十六进制主题色。

---

## 技术栈

| 层级 | 技术选型 |
| --- | --- |
| **后端** | Rust (2024) · Poem 3 · SQLx 0.8（内置 SQLite WAL，零外部数据库依赖）· Tokio · Argon2id · `rmcp` |
| **前端** | React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · Lucide Icons |
| **部署** | 多阶段 Docker 镜像（非 root 运行 + 只读根文件系统 + 内置 `/api/health` 探针） |

---

## 快速开始

### 方式一：Docker 运行（推荐）

单容器开箱即用，SQLite 数据库与上传产物持久化至本地 `./data` 目录：

```bash
# 1. 构建镜像
docker build -t llm-eval-hub:latest .

# 2. 启动容器
mkdir -p data
docker run -d \
  --name llm-eval-hub \
  -p 8080:8080 \
  -v "$(pwd)/data:/data" \
  -e PUBLIC_BASE_URL=http://127.0.0.1:8080 \
  -e SEED_DEMO_DATA=true \
  -e SEED_ADMIN_PASSWORD=change-me-in-production \
  llm-eval-hub:latest
```

启动后访问 `http://127.0.0.1:8080`，MCP 接入点为 `http://127.0.0.1:8080/mcp`。

> [!IMPORTANT]
> 生产环境请务必设置强密码 `SEED_ADMIN_PASSWORD`，或将 `SEED_DEMO_DATA=false` 关闭演示数据。空白启动时，第一个注册的账号将自动成为管理员。

### 方式二：本地开发

**环境要求**：Rust 工具链（支持 Edition 2024，>= 1.85）与 Node.js 22+。

1. 按需复制环境变量模板：

```bash
cp .env.example .env
```

2. 启动后端（默认监听 `127.0.0.1:8080`，自动初始化 `./data/eval_hub.db`）：

```bash
cd backend
cargo run
```

3. 启动前端开发服务器（监听 `127.0.0.1:5173`，自动代理 `/api`、`/mcp`、`/report-files` 到后端）：

```bash
cd frontend
npm ci
npm run dev
```

---

## 生产部署（Docker Compose + Traefik）

仓库内置了面向反向代理的生产编排文件 [compose.server.yaml](./compose.server.yaml)（只读根文件系统、`cap_drop: ALL`、非 root `1000:1000`、自动 HTTPS 路由标签）。

1. 在目标服务器准备部署目录与 `.env`：

```bash
mkdir -p llm-eval-hub/data
cp compose.server.yaml llm-eval-hub/
```

```env
# llm-eval-hub/.env
APP_DOMAIN=eval.example.com
LLM_EVAL_HUB_IMAGE=llm-eval-hub:latest
COOKIE_SECURE=true
SEED_DEMO_DATA=false
ADMIN_USERNAMES=
RUST_LOG=info
```

2. 构建或导入镜像后启动：

```bash
cd llm-eval-hub
docker compose -f compose.server.yaml --env-file .env up -d
```

> [!TIP]
> 当服务位于反向代理之后时，请确保 `MCP_ALLOWED_HOST` 与对外访问域名一致（`compose.server.yaml` 已自动映射为 `APP_DOMAIN`），否则 `/mcp` 的 Origin/Host 校验会拒绝请求。

### GitHub Tag 自动发布到 Luty Server

在 `main` 上的提交推送 `vX.Y.Z` Tag 后，GitHub Actions 会构建并检查 Docker 镜像，把镜像附到 GitHub Release。带 `llm-eval-hub-deploy` 标签的 Linux x64 自托管 Runner 调用服务器上的部署命令。该命令核对最新发布镜像的校验和与 Tag 提交号，使用 `/srv/llm-eval-hub` 的 Compose 配置替换服务。本机健康检查通过后记录新镜像，最后由 GitHub 托管 Runner 核对公网 HTTPS 接口的版本。

首次接入时，在仓库的 **Settings → Actions → Runners → New self-hosted runner** 选择 Linux x64，为专用系统账号注册 Runner，添加 `llm-eval-hub-deploy` 标签。由服务器管理员将 [部署脚本](./deploy/apply-release.sh) 安装到 `/usr/local/sbin/llm-eval-hub-deploy`，文件归属 `root:root`，权限为 `0755`。通过 `visudo` 为 Runner 账号授予这条命令的非交互 sudo 权限。Runner 账号只需调用部署命令。

GitHub 的 `production` 环境允许发布 Tag 和 `main`。也可以从 `main` 手动运行工作流，填入最新的发布 Tag 来补跑部署。外部贡献者的工作流需要审核。

---

## MCP 集成

平台在 `/mcp` 提供 Streamable HTTP MCP 接口，同时支持 **个人 Bearer Token**（在界面「个人设置」中签发）与 **单实例提交令牌**（已自动嵌入复制出的实例链接 `?token=sub_...`）。

### 客户端配置示例（`mcp.json`）

```json
{
  "mcpServers": {
    "llm-eval-hub": {
      "type": "http",
      "url": "https://eval.example.com/mcp"
    }
  }
}
```

### 内置 MCP 工具

| 工具名 | 权限 | 说明 |
| --- | --- | --- |
| `list_topics` | 只读 | 按关键词或分类检索平台评测主题 |
| `get_topic` | 只读 | 获取主题完整 Prompt、验收标准与当前「从夯到拉」榜单 |
| `get_eval_task` | 只读 | 通过复制的实例链接或 UUID 拉取评测任务与提交规范 |
| `get_instance` | 只读 | 查看单个评测实例的遥测数据、评级、验收结果与源码文件列表 |
| `create_topic` | 写入 | 创建新的评测主题（标题、Prompt、简介、分类、标签与验收标准） |
| `create_eval_instance` | 写入 | 在指定主题下创建新的评测实例并返回提交令牌与 Agent 链接 |
| `submit_eval_result` | 写入 | 回传耗时、Token、执行轨迹、验收清单、源码包与自包含 HTML 报告 |
| `list_my_instances` | 个人令牌，只读 | 分页查看评测看板中自己的实例，包括待提交记录 |
| `list_my_topics` | 个人令牌，只读 | 分页查看自己创建的评测主题 |
| `update_eval_instance` | 实例创建者写入 | 修改实例资料、运行数据、验收结果及产物。将查询得到的 `updated_at` 传给 `expected_updated_at` |
| `update_topic` | 主题创建者或管理员写入 | 修改标题、简介、提示词、分类、标签和验收标准，建议传入 `expected_updated_at` |
| `update_instance_tier` | 管理员写入 | 调整评测实例的「从夯到拉」档位、排序与裁判评语（需管理员/创建者 Bearer Token） |

> [!NOTE]
> 单次 MCP 请求体上限为 32 MB；上传的源码与多文件 HTML 报告 ZIP 均经过 Zip Slip 与符号链接安全校验。

---

## 环境变量

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 监听地址（容器内默认为 `0.0.0.0`） |
| `PORT` | `8080` | 监听端口 |
| `DATA_DIR` | `./data` | SQLite 数据库（`eval_hub.db`）与轨迹/源码/报告存储目录 |
| `FRONTEND_DIR` | `../frontend/dist` | 前端静态构建产物目录（容器内为 `/app/dist`） |
| `PUBLIC_BASE_URL` | `http://127.0.0.1:5173` | 生成可分享 MCP 实例链接时使用的公开访问前缀 |
| `MCP_ALLOWED_HOST` | *(空)* | 反向代理场景下允许访问 `/mcp` 的 `Host` 域名 |
| `COOKIE_SECURE` | `false` | 是否为会话 Cookie 启用 `Secure` 标记（HTTPS 部署请设为 `true`） |
| `SEED_DEMO_DATA` | `true` | 数据库为空时是否写入内置演示数据（设为 `false` 空白启动） |
| `SEED_ADMIN_PASSWORD` | `admin123` | 演示模式下初始化 `admin` 账号的密码 |
| `SEED_DEMO_PASSWORD` | `demo1234` | 演示模式下初始化 `demo_eval` 账号的密码 |
| `ADMIN_USERNAMES` | *(空)* | 启动时自动提权为管理员的用户名列表（逗号分隔，不区分大小写） |
| `RUST_LOG` | `info` | 日志过滤级别（遵循 `tracing_subscriber::EnvFilter` 语法） |

---

## 项目结构

```text
llm-eval-hub/
├── backend/                # Rust (Poem 3 + SQLx SQLite + rmcp) 后端与 MCP 服务
│   ├── migrations/         # SQLite schema 迁移脚本
│   └── src/                # 路由、鉴权、实例归档、安全存储、MCP 工具与演示数据
├── frontend/               # React 19 + TypeScript + Vite 6 + Tailwind v4 前端
│   └── src/
│       ├── components/     # 分级榜、工作台、预览器、评论区与 MCP 引导弹窗
│       └── pages/          # 探索页、模型总览、实例详情、个人设置与管理后台
├── Dockerfile              # 多阶段生产镜像构建文件
├── compose.server.yaml     # 生产环境 Docker Compose + Traefik 编排文件
├── .env.example            # 环境变量配置模板
├── DESIGN.md               # 界面视觉与配色 Token 规范
└── PRODUCT.md              # 产品定位与能力边界说明
```
