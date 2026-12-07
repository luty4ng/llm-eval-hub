# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Rust (2024 edition) + Poem 3 + SQLx 0.8 (embedded SQLite for zero-dependency local startup) + Tokio + Argon2id + rmcp (Streamable HTTP MCP) backend; React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Lucide icons frontend — aligned with `BUPT-GMC-4399/games-hub`.

## Users

- **AI / Game-Dev Evaluators & Benchmark Authors**: Create evaluation topics with exact prompts and acceptance criteria, inspect submissions across any harness and LLM, and maintain authoritative "从夯到拉" tier rankings (admins).
- **Developers & Agent Operators (including first-time guests)**: Pick a topic, create an evaluation instance without signing up first, copy the instance link into their own coding agent (Claude Code, Codex, Cursor, Antigravity, Aider, etc.) via MCP to execute the task and upload telemetry/artifacts back automatically, and bind their guest creations to an account later.
- **Community Reviewers**: Inspect live sandboxed HTML reports, browse complete source code and step-by-step agent trajectories, compare token/latency efficiency, comment on specific tier placements, and debate in topic discussions.

## Product Purpose

Provide a transparent, evidence-first LLM & Agent evaluation community structured around the expressive Chinese "从夯到拉" (夯 / 顶级 / 人上人 / NPC / 拉完了) tier-ranking format. Instead of opaque leaderboard numbers, every ranked card links directly to reproducible proof: prompt, duration, token breakdown, full trajectory, artifact size, browsable source code, acceptance checklist, and a live sandboxed HTML report.

## Positioning

Combines community tier-list clarity ("从夯到拉") with frictionless MCP agent-native submission ("复制实例链接 → Agent 一键拉取任务并回传全量证据") and guest-first onboarding ("游客即用，后续绑定账号").

## Operating Context

- Desktop-first engineering review workstation (wide tier board, split source/trajectory/HTML report inspector) with clean mobile responsiveness for browsing tier rankings and reading comments.
- Sandboxed HTML report playback (`iframe` without `allow-same-origin`) and strict ZIP extraction safety (Zip Slip & symlink rejection, size/file-count caps).
- Streamable HTTP MCP endpoint at `/mcp` accepting both personal Bearer tokens and per-instance submit tokens embedded in copied links.

## Capabilities and Constraints

- Topics: title, slug, prompt, summary, category, tags, default acceptance criteria.
- Instances: arbitrary harness + LLM model, status (`pending` / `submitted`), duration, input/output/cached/total tokens, cost, artifact size, full trajectory, complete browsable/downloadable source code, structured acceptance checklist, sandboxed HTML report.
- Tier list ("从夯到拉"): 5 tiers (`hang` 夯, `dingji` 顶级, `renshangren` 人上人, `npc` NPC, `lawanle` 拉完了) + `unranked` 待评级. Adjusted by admins (drag-and-drop & quick tier selector + referee note).
- Comments: any user (including guests) can comment directly on a specific tier placement (instance grading verdict) as well as in the general topic discussion; plus quick stance tags (同意 / 虚高 / 虚低) on tier comments.
- Guest identity: automatic HttpOnly guest session cookie (`ge_guest`) allowing immediate topic/instance creation and commenting; seamlessly binds all guest records to a real account upon registration or login.

## Brand Commitments

- Inherits the visual DNA of `BUPT-GMC-4399/games-hub`: deep cosmic indigo dark surfaces (`#0B0B19`, `#141326`, `#1A1832`), violet primary (`#7C3AED` / `#A78BFA`), rose accent (`#F43F5E`), crisp tabular monospace numbers for telemetry, elevated with distinctive high-contrast tier stamps for "从夯到拉".

## Product Principles

1. **Evidence over claims**: Every tier badge opens straight into verifiable HTML reports, source files, acceptance checklists, and execution trajectories.
2. **Zero-friction entry**: Guests can create topics, spawn MCP task links, and join tier debates immediately; account binding happens seamlessly when they choose.
3. **Agent-native loop**: Copying an instance link is enough for any MCP-enabled agent to pull the prompt, run the work, and upload complete telemetry & artifacts.
4. **High-signal density**: Telemetry (duration, tokens, artifact size, pass rate) uses tabular numerals and scannable hierarchy without card-soup clutter.
