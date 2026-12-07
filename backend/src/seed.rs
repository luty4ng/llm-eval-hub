use std::collections::BTreeMap;

use chrono::{Duration, Utc};
use uuid::Uuid;

use crate::{
    auth::{hash_password, hash_token, random_hex},
    instances::AcceptanceResultItem,
    state::AppState,
    storage::{save_inline_source_files, save_single_html_report, save_trajectory},
    topics::AcceptanceCriterion,
};

pub async fn seed_if_empty(state: &AppState) -> anyhow::Result<()> {
    if std::env::var("SEED_DEMO_DATA")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no"))
        .unwrap_or(false)
    {
        return Ok(());
    }

    let topic_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM eval_topics")
        .fetch_one(&state.db)
        .await?;
    if topic_count > 0 {
        return Ok(());
    }

    tracing::info!("seeding initial admin, evaluator accounts, topics, and tier-list samples...");

    let now = Utc::now();
    let admin_id = Uuid::new_v4().to_string();
    let dev_id = Uuid::new_v4().to_string();

    let admin_raw = std::env::var("SEED_ADMIN_PASSWORD")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "admin123".to_owned());
    let demo_raw = std::env::var("SEED_DEMO_PASSWORD")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "demo1234".to_owned());

    let admin_pw = hash_password(admin_raw).await?;
    let dev_pw = hash_password(demo_raw).await?;

    sqlx::query(
        "INSERT OR IGNORE INTO users (id, username, display_name, password_hash, bio, avatar_hue, is_admin, is_founder, created_at)
         VALUES (?1, 'admin', '首席裁判官', ?2, '负责维护各评测主题的「从夯到拉」官方分级榜单与复核仲裁。', 38, 1, 1, ?3)",
    )
    .bind(&admin_id)
    .bind(&admin_pw)
    .bind((now - Duration::days(12)).to_rfc3339())
    .execute(&state.db)
    .await?;

    sqlx::query(
        "INSERT OR IGNORE INTO users (id, username, display_name, password_hash, bio, avatar_hue, is_admin, created_at)
         VALUES (?1, 'demo_eval', '演示评测员', ?2, '专注游戏开发与图形学 Coding Agent 实测对比。', 210, 0, ?3)",
    )
    .bind(&dev_id)
    .bind(&dev_pw)
    .bind((now - Duration::days(9)).to_rfc3339())
    .execute(&state.db)
    .await?;

    // Topic 1: Single-file Canvas Neon Roguelite Survivor
    let topic1_id = Uuid::new_v4().to_string();
    let criteria1 = vec![
        AcceptanceCriterion {
            id: "c1".into(),
            title: "60 FPS 流畅核心循环与 WASD + 鼠标瞄准射击".into(),
            description: "使用 Canvas 2D 实现独立 delta-time 循环，支持键盘移动与自动/手动射击。".into(),
            weight: 25,
        },
        AcceptanceCriterion {
            id: "c2".into(),
            title: "三选一局内肉鸽升级系统（至少 6 种词条）".into(),
            description: "拾取经验宝石升级后暂停游戏并弹出 3 张升级卡，效果真实可叠加。".into(),
            weight: 20,
        },
        AcceptanceCriterion {
            id: "c3".into(),
            title: "多波次敌人 AI 与精英 Boss 弹幕机制".into(),
            description: "包含追踪小怪、远程射手、冲锋体及阶段性 Boss 弹幕攻击。".into(),
            weight: 20,
        },
        AcceptanceCriterion {
            id: "c4".into(),
            title: "打击感与视听反馈（屏震、受击闪白、Web Audio 合成音效）".into(),
            description: "零外部音频素材，纯 Web Audio API 合成射击/击杀/升级音效与粒子爆炸。".into(),
            weight: 20,
        },
        AcceptanceCriterion {
            id: "c5".into(),
            title: "零运行时报错、完整重开与移动端/自适应画布支持".into(),
            description: "支持 Game Over 统计结算、一键重开、暂停以及窗口缩放自适应。".into(),
            weight: 15,
        },
    ];

    let prompt1 = r#"请独立完成一款可直接在浏览器运行的单文件 HTML5 霓虹肉鸽弹幕生存游戏《NEON VANGUARD》，要求：

1. 技术约束：纯 HTML5 + Canvas 2D + Web Audio API，不依赖外部 CDN 或图片资源，打包输出完整源码及一份自包含的可交互 HTML 报告（可直接试玩游戏并展示自测指标）。
2. 核心玩法：
   - WASD / 方向键操控机体移动，支持鼠标指向或自动锁定最近敌人发射脉冲弹。
   - 敌人按波次刷新（追踪蜂群、分裂三角、环形弹幕精英），击败后掉落经验晶体。
   - 升级时暂停战场并弹出「三选一」肉鸽词条卡（多重射击、穿透激光、环绕护盾、移速强化、磁力吸取、过载暴击）。
3. 视听质感：深空网格背景、受击顿帧与微屏震、粒子拖尾与爆炸碎片、纯 Web Audio 合成音效（可静音）。
4. 验收要求：提供完整验收自查结果、运行耗时、Token 消耗与完整执行轨迹，确保控制台 0 报错且支持一键重开。"#;

    sqlx::query(
        "INSERT INTO eval_topics (id, slug, title, summary, prompt, acceptance_criteria, category, tags, author_user_id, created_at, updated_at)
         VALUES (?1, 'neon-roguelite-arena', '单文件 Canvas 霓虹肉鸽弹幕生存游戏',
                 '考察 Coding Agent 在单次任务中完成完整游戏循环、肉鸽三选一构筑、Web Audio 合成与打击感打磨的综合工程力。',
                 ?2, ?3, 'game_dev', ?4, ?5, ?6, ?7)",
    )
    .bind(&topic1_id)
    .bind(prompt1)
    .bind(serde_json::to_string(&criteria1)?)
    .bind(serde_json::to_string(&vec!["Canvas 2D", "肉鸽弹幕", "Web Audio"])?)
    .bind(&admin_id)
    .bind((now - Duration::days(5)).to_rfc3339())
    .bind((now - Duration::hours(2)).to_rfc3339())
    .execute(&state.db)
    .await?;

    // Topic 2: WebGL 2 Procedural Terrain & Water Shader
    let topic2_id = Uuid::new_v4().to_string();
    let criteria2 = vec![
        AcceptanceCriterion {
            id: "w1".into(),
            title: "WebGL 2 原生程序化 fBm 地形网格与 LOD 渲染".into(),
            description: "手写 GLSL 300 es 顶点/片元着色器，支持高度分层着色（沙地/草甸/岩壁/雪顶）。".into(),
            weight: 30,
        },
        AcceptanceCriterion {
            id: "w2".into(),
            title: "动态法线水面与菲涅尔反射 / 岸边泡沫".into(),
            description: "水面随时间波动并基于水深梯度计算岸边白沫与高光反射。".into(),
            weight: 30,
        },
        AcceptanceCriterion {
            id: "w3".into(),
            title: "自由轨道相机 + 实时参数调参面板（光照/水位/雾效）".into(),
            description: "鼠标拖拽旋转、滚轮缩放，HUD 面板实时调节太阳高度角、海平面高度与大气散射雾。".into(),
            weight: 25,
        },
        AcceptanceCriterion {
            id: "w4".into(),
            title: "帧率监控与 Shader 编译错误兜底".into(),
            description: "右上角显示实时 FPS / DrawCall / 顶点数，无 WebGL warning。".into(),
            weight: 15,
        },
    ];

    sqlx::query(
        "INSERT INTO eval_topics (id, slug, title, summary, prompt, acceptance_criteria, category, tags, author_user_id, created_at, updated_at)
         VALUES (?1, 'webgl2-procedural-terrain', 'WebGL 2 程序化地形与动态水面着色器',
                 '硬核图形学与 GLSL 300 es 评测题：零 Three.js 依赖手写程序化山脉、动态水面反射与交互式大气光照。',
                 ?2, ?3, 'shader', ?4, ?5, ?6, ?7)",
    )
    .bind(&topic2_id)
    .bind("请不使用 Three.js 等上层引擎，仅使用原生 WebGL 2 + GLSL 300 es 构建一个可交互的程序化岛屿地形与动态水面演示页。支持高度图分层材质、动态法线水面、菲涅尔高光、轨道相机与太阳高度角实时滑块，并输出自包含 HTML 报告与源码。")
    .bind(serde_json::to_string(&criteria2)?)
    .bind(serde_json::to_string(&vec!["WebGL 2", "GLSL", "图形学"])?)
    .bind(&dev_id)
    .bind((now - Duration::days(3)).to_rfc3339())
    .bind((now - Duration::hours(6)).to_rfc3339())
    .execute(&state.db)
    .await?;

    // Topic 3: Interactive B-Tree & SQL Index Visualizer
    let topic3_id = Uuid::new_v4().to_string();
    let criteria3 = vec![
        AcceptanceCriterion {
            id: "s1".into(),
            title: "真实 B+ 树插入/分裂/范围查询动画演进".into(),
            description: "支持自定义阶数、逐帧回放节点分裂与叶子链表扫描路径。".into(),
            weight: 40,
        },
        AcceptanceCriterion {
            id: "s2".into(),
            title: "对比全表扫描 vs 覆盖索引 vs 回表查询的 I/O 开销".into(),
            description: "可视化展示页读取次数、命中索引节点与耗时柱状图。".into(),
            weight: 35,
        },
        AcceptanceCriterion {
            id: "s3".into(),
            title: "内置 3 套 SQL 教学预设并支持手动增删键".into(),
            description: "交互零卡顿、配色清晰、支持键盘步进播放。".into(),
            weight: 25,
        },
    ];

    sqlx::query(
        "INSERT INTO eval_topics (id, slug, title, summary, prompt, acceptance_criteria, category, tags, author_user_id, created_at, updated_at)
         VALUES (?1, 'btree-sql-index-sandbox', 'B+ 树与 SQL 索引执行计划可视化沙盒',
                 '考察 Agent 对数据结构正确性、步进动画状态机以及高信息密度教学界面的把控能力。',
                 ?2, ?3, 'algorithm', ?4, ?5, ?6, ?7)",
    )
    .bind(&topic3_id)
    .bind("请实现一个浏览器可运行的 B+ 树与 SQL 索引执行计划交互式沙盒：支持动态插入/删除键、可视化展示节点分裂与叶子链表范围扫描，并对比全表扫描、二级索引回表与覆盖索引的磁盘页读取次数。")
    .bind(serde_json::to_string(&criteria3)?)
    .bind(serde_json::to_string(&vec!["B+Tree", "算法可视化", "交互教学"])?)
    .bind(&admin_id)
    .bind((now - Duration::days(2)).to_rfc3339())
    .bind((now - Duration::hours(9)).to_rfc3339())
    .execute(&state.db)
    .await?;

    struct SeedInstanceSpec<'a> {
        topic_id: &'a str,
        author_id: &'a str,
        harness: &'a str,
        llm_model: &'a str,
        tier: &'a str,
        tier_rank: i64,
        tier_note: &'a str,
        duration_ms: i64,
        input_tokens: i64,
        output_tokens: i64,
        cached_tokens: i64,
        cost_usd: f64,
        summary: &'a str,
        accent_hex: &'a str,
        passed_flags: [bool; 5],
        hours_ago: i64,
    }

    let topic1_specs = vec![
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &dev_id,
            harness: "Claude Code",
            llm_model: "Claude Opus 4.6",
            tier: "hang",
            tier_rank: 1,
            tier_note: "一次成型的完成度极高：60 FPS 丝滑弹幕、6 种肉鸽词条数值自洽、Web Audio 合成音效富有节奏感，且主动补全了 Boss 阶段切换与顿帧反馈，实至名归的夯爆了。",
            duration_ms: 142_800,
            input_tokens: 94_200,
            output_tokens: 18_640,
            cached_tokens: 61_500,
            cost_usd: 1.48,
            summary: "单文件完整实现了 NEON VANGUARD 霓虹肉鸽弹幕原型，包含 3 种敌兵 + 精英环幕 Boss、6 词条三选一升级面板、Web Audio 程序化合成器与 Canvas 粒子对象池。",
            accent_hex: "#EF4444",
            passed_flags: [true, true, true, true, true],
            hours_ago: 3,
        },
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &admin_id,
            harness: "Codex",
            llm_model: "GPT-5.4",
            tier: "dingji",
            tier_rank: 1,
            tier_note: "工程架构极其工整，对象池与空间哈希碰撞检测让 300+ 弹幕同屏零掉帧；唯一小遗憾是 Boss 攻击前摇提示偏弱，略逊于夯档。",
            duration_ms: 118_400,
            input_tokens: 82_100,
            output_tokens: 15_920,
            cached_tokens: 52_000,
            cost_usd: 1.12,
            summary: "采用 Spatial Hash Grid 优化弹幕与敌机碰撞，支持键鼠双模式与自动瞄准切换，5 项核心验收标准全部通过。",
            accent_hex: "#F97316",
            passed_flags: [true, true, true, true, true],
            hours_ago: 5,
        },
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &dev_id,
            harness: "Antigravity",
            llm_model: "Gemini 3.1 Pro",
            tier: "dingji",
            tier_rank: 2,
            tier_note: "视觉表现力与粒子拖尾最惊艳，耗时最短且 Token 性价比最高；但升级卡偶发重复词条未去重，稳居顶级档。",
            duration_ms: 89_600,
            input_tokens: 68_400,
            output_tokens: 14_350,
            cached_tokens: 41_200,
            cost_usd: 0.64,
            summary: "主打高对比霓虹赛博视觉与流畅微屏震反馈，内置内置帧率与实体数量监控 HUD，可直接试玩。",
            accent_hex: "#FB923C",
            passed_flags: [true, true, true, true, true],
            hours_ago: 8,
        },
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &dev_id,
            harness: "Cursor",
            llm_model: "Claude Sonnet 4.5",
            tier: "renshangren",
            tier_rank: 1,
            tier_note: "整体可玩性扎实，核心射击与升级流程无硬伤；但精英 Boss 弹幕逻辑较单调，音效只有单一蜂鸣，属于稳定发挥的人上人。",
            duration_ms: 105_200,
            input_tokens: 76_300,
            output_tokens: 12_400,
            cached_tokens: 38_000,
            cost_usd: 0.52,
            summary: "完成了基础生存循环、三选一升级与波次递增，代码结构清晰易二次扩展，但 Boss 阶段技能略简略。",
            accent_hex: "#8B5CF6",
            passed_flags: [true, true, false, true, true],
            hours_ago: 14,
        },
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &admin_id,
            harness: "Aider",
            llm_model: "DeepSeek-R1",
            tier: "npc",
            tier_rank: 1,
            tier_note: "能跑起来也能打怪升级，但缺少 Web Audio 音效与受击反馈，重开后经验条残留一次脏状态，整体偏中规中矩 NPC 表现。",
            duration_ms: 196_500,
            input_tokens: 112_000,
            output_tokens: 24_800,
            cached_tokens: 19_000,
            cost_usd: 0.31,
            summary: "实现了基础 Canvas 移动、射击与升级数值叠加，但在重开清理与音频反馈上存在遗漏。",
            accent_hex: "#38BDF8",
            passed_flags: [true, true, false, false, true],
            hours_ago: 22,
        },
        SeedInstanceSpec {
            topic_id: &topic1_id,
            author_id: &dev_id,
            harness: "OpenHands",
            llm_model: "Qwen3-Coder-30B",
            tier: "lawanle",
            tier_rank: 1,
            tier_note: "升级弹窗未暂停敌机更新导致选卡期间暴毙，且第 3 波生成坐标越界触发 NaN 渲染卡死，直接给到拉完了。",
            duration_ms: 234_100,
            input_tokens: 138_400,
            output_tokens: 19_700,
            cached_tokens: 0,
            cost_usd: 0.18,
            summary: "尝试实现了完整肉鸽玩法，但暂停状态机与波次生成存在明显缺陷，需人工修复。",
            accent_hex: "#64748B",
            passed_flags: [true, false, false, false, false],
            hours_ago: 30,
        },
    ];

    let mut seeded_instance_ids: Vec<(String, String, String)> = Vec::new();

    for spec in topic1_specs {
        let inst_id = Uuid::new_v4().to_string();
        let submit_token = format!("sub_{}", random_hex(20));
        let submit_token_hash = hash_token(&submit_token);
        let created_at = (now - Duration::hours(spec.hours_ago)).to_rfc3339();

        let acceptance: Vec<AcceptanceResultItem> = criteria1
            .iter()
            .zip(spec.passed_flags.iter())
            .map(|(c, &passed)| AcceptanceResultItem {
                title: c.title.clone(),
                passed,
                score: Some(if passed { c.weight as f64 } else { (c.weight as f64) * 0.3 }),
                note: if passed {
                    "自动化探测与实机试玩均通过验证".to_owned()
                } else {
                    "实测发现边界缺陷或缺失项，详见裁判评语与轨迹".to_owned()
                },
            })
            .collect();
        let passed_count = acceptance.iter().filter(|a| a.passed).count() as i64;
        let total_count = acceptance.len() as i64;

        let html = build_playable_eval_report_html(
            spec.llm_model,
            spec.harness,
            spec.tier,
            spec.accent_hex,
            spec.duration_ms,
            spec.input_tokens + spec.output_tokens,
            passed_count,
            total_count,
            spec.summary,
        );
        let report_saved = save_single_html_report(&state.reports_dir(), html.as_bytes())?;

        let mut source_map = BTreeMap::new();
        source_map.insert(
            "index.html".to_owned(),
            html.clone(),
        );
        source_map.insert(
            "src/engine/loop.ts".to_owned(),
            format!(
                "// Generated by {} ({})\nexport interface GameState {{\n  wave: number;\n  score: number;\n  paused: boolean;\n  fps: number;\n}}\n\nexport function stepSimulation(state: GameState, dt: number): GameState {{\n  if (state.paused) return state;\n  const clamped = Math.min(dt, 0.05);\n  return {{ ...state, fps: Math.round(1 / Math.max(clamped, 0.001)) }};\n}}\n",
                spec.llm_model, spec.harness
            ),
        );
        source_map.insert(
            "src/audio/synth.ts".to_owned(),
            "export function playPulse(ctx: AudioContext, freq = 520) {\n  const osc = ctx.createOscillator();\n  const gain = ctx.createGain();\n  osc.type = 'triangle';\n  osc.frequency.setValueAtTime(freq, ctx.currentTime);\n  osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.09);\n  gain.gain.setValueAtTime(0.08, ctx.currentTime);\n  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);\n  osc.connect(gain).connect(ctx.destination);\n  osc.start();\n  osc.stop(ctx.currentTime + 0.1);\n}\n".to_owned(),
        );
        source_map.insert(
            "README.md".to_owned(),
            format!(
                "# NEON VANGUARD — {} @ {}\n\n- 验收通过：{}/{}\n- 耗时：{:.1}s\n- 总 Token：{}\n\n{}\n",
                spec.llm_model,
                spec.harness,
                passed_count,
                total_count,
                spec.duration_ms as f64 / 1000.0,
                spec.input_tokens + spec.output_tokens,
                spec.summary
            ),
        );
        let source_saved = save_inline_source_files(&state.sources_dir(), &source_map)?;

        let traj_json = serde_json::to_string_pretty(&serde_json::json!([
            {
                "step": 1,
                "kind": "thought",
                "timestamp": created_at,
                "duration_ms": 4200,
                "tokens": 6400,
                "title": "解析评测提示词与 5 项验收标准",
                "detail": "确认单文件 Canvas 2D + Web Audio 约束，规划玩家移动、弹幕对象池、三选一肉鸽升级卡与自包含 HTML 报告结构。"
            },
            {
                "step": 2,
                "kind": "tool_call",
                "tool": "write_file",
                "timestamp": created_at,
                "duration_ms": 34600,
                "tokens": 28900,
                "title": "编写核心游戏循环与渲染管线 (index.html)",
                "detail": "实现 requestAnimationFrame delta-time 主循环、WASD 移动、自动瞄准子弹系统、经验晶体吸附与霓虹网格背景。"
            },
            {
                "step": 3,
                "kind": "tool_call",
                "tool": "write_file",
                "timestamp": created_at,
                "duration_ms": 29100,
                "tokens": 22400,
                "title": "实现肉鸽三选一升级面板与 Web Audio 合成器",
                "detail": "添加 6 种可叠加词条升级卡与无素材三角波/噪声脉冲音效合成模块。"
            },
            {
                "step": 4,
                "kind": "tool_result",
                "tool": "browser_verify",
                "timestamp": created_at,
                "duration_ms": 18500,
                "tokens": 14100,
                "title": "执行实机运行探针与控制台错误检查",
                "detail": format!("验收通过项：{}/{}；平均帧率 60 FPS；记录最终产物大小并封装 HTML 报告。", passed_count, total_count)
            },
            {
                "step": 5,
                "kind": "tool_call",
                "tool": "mcp:submit_eval_result",
                "timestamp": created_at,
                "duration_ms": 2100,
                "tokens": 3200,
                "title": "通过 Eval Hub MCP 回传评测全量证据",
                "detail": "上传耗时、Token 明细、完整轨迹、源码包与沙盒 HTML 报告完成。"
            }
        ]))?;
        let (traj_file, traj_steps) =
            save_trajectory(&state.trajectories_dir(), &inst_id, &traj_json)?;

        let total_tokens = spec.input_tokens + spec.output_tokens;
        let artifact_size = report_saved.total_bytes + source_saved.total_bytes;

        sqlx::query(
            "INSERT INTO eval_instances (
                id, topic_id, title, harness, llm_model, status, tier, tier_rank, tier_note,
                tier_updated_by, tier_updated_at, submit_token_hash, submit_token_plain,
                duration_ms, input_tokens, output_tokens, cached_tokens, total_tokens, cost_usd,
                artifact_size_bytes, summary, acceptance_results, acceptance_passed, acceptance_total,
                trajectory_file, trajectory_steps, source_bundle_id, source_file_count, source_size_bytes,
                report_bundle_id, report_entry_file, report_size_bytes,
                author_user_id, created_at, updated_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, 'submitted', ?6, ?7, ?8,
                ?9, ?10, ?11, ?12,
                ?13, ?14, ?15, ?16, ?17, ?18,
                ?19, ?20, ?21, ?22, ?23,
                ?24, ?25, ?26, ?27, ?28,
                ?29, ?30, ?31,
                ?32, ?33, ?34
            )",
        )
        .bind(&inst_id)
        .bind(spec.topic_id)
        .bind(format!("{} @ {}", spec.llm_model, spec.harness))
        .bind(spec.harness)
        .bind(spec.llm_model)
        .bind(spec.tier)
        .bind(spec.tier_rank)
        .bind(spec.tier_note)
        .bind(&admin_id)
        .bind(&created_at)
        .bind(&submit_token_hash)
        .bind(&submit_token)
        .bind(spec.duration_ms)
        .bind(spec.input_tokens)
        .bind(spec.output_tokens)
        .bind(spec.cached_tokens)
        .bind(total_tokens)
        .bind(spec.cost_usd)
        .bind(artifact_size)
        .bind(spec.summary)
        .bind(serde_json::to_string(&acceptance)?)
        .bind(passed_count)
        .bind(total_count)
        .bind(&traj_file)
        .bind(traj_steps)
        .bind(&source_saved.bundle_id)
        .bind(source_saved.file_count)
        .bind(source_saved.total_bytes)
        .bind(&report_saved.bundle_id)
        .bind(&report_saved.entry_file)
        .bind(report_saved.total_bytes)
        .bind(spec.author_id)
        .bind(&created_at)
        .bind(&created_at)
        .execute(&state.db)
        .await?;

        seeded_instance_ids.push((inst_id, spec.tier.to_owned(), spec.llm_model.to_owned()));
    }

    // Also add 2 ranked instances to Topic 2 so Topic 2 feels alive too
    for (idx, (harness, llm, tier, note, dur, toks)) in [
        (
            "Claude Code",
            "Claude Opus 4.6",
            "hang",
            "原生 GLSL 300 es 一次编译通过，水面菲涅尔反射与岸边泡沫过渡极自然，60 FPS 稳如老狗。",
            165_000i64,
            108_400i64,
        ),
        (
            "Antigravity",
            "Gemini 3.1 Pro",
            "dingji",
            "光照大气散射效果非常惊艳，HUD 调参响应丝滑，仅在高坡度法线插值处有轻微锯齿。",
            112_000i64,
            84_200i64,
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let inst_id = Uuid::new_v4().to_string();
        let tok = format!("sub_{}", random_hex(20));
        let ts = (now - Duration::hours(10 + idx as i64 * 4)).to_rfc3339();
        let html = build_playable_eval_report_html(
            llm,
            harness,
            tier,
            if tier == "hang" { "#EF4444" } else { "#F97316" },
            dur,
            toks,
            4,
            4,
            "原生 WebGL 2 程序化地形与动态水面演示报告。",
        );
        let report_saved = save_single_html_report(&state.reports_dir(), html.as_bytes())?;
        let mut s_map = BTreeMap::new();
        s_map.insert("shaders/terrain.frag".to_owned(), "#version 300 es\nprecision highp float;\nin float vHeight;\nout vec4 fragColor;\nvoid main() {\n  vec3 col = mix(vec3(0.08, 0.14, 0.28), vec3(0.86, 0.91, 0.96), smoothstep(0.0, 1.0, vHeight));\n  fragColor = vec4(col, 1.0);\n}\n".to_owned());
        s_map.insert("index.html".to_owned(), html);
        let source_saved = save_inline_source_files(&state.sources_dir(), &s_map)?;
        let (traj_file, traj_steps) = save_trajectory(
            &state.trajectories_dir(),
            &inst_id,
            r#"[{"step":1,"kind":"thought","title":"设计 GLSL 300 es 程序化高度场与水面着色器","detail":"拆分地形与水面双 Pass 管线"},{"step":2,"kind":"tool_call","tool":"write_file","title":"生成着色器与轨道相机脚本","detail":"完成着色器编译与 FPS HUD"}]"#,
        )?;
        let acc = serde_json::to_string(&vec![
            AcceptanceResultItem { title: "WebGL 2 原生程序化 fBm 地形网格".into(), passed: true, score: Some(30.0), note: "通过".into() },
            AcceptanceResultItem { title: "动态法线水面与菲涅尔反射".into(), passed: true, score: Some(30.0), note: "通过".into() },
            AcceptanceResultItem { title: "自由轨道相机 + 实时调参面板".into(), passed: true, score: Some(25.0), note: "通过".into() },
            AcceptanceResultItem { title: "帧率监控与错误兜底".into(), passed: true, score: Some(15.0), note: "通过".into() },
        ])?;

        sqlx::query(
            "INSERT INTO eval_instances (
                id, topic_id, title, harness, llm_model, status, tier, tier_rank, tier_note,
                tier_updated_by, tier_updated_at, submit_token_hash, submit_token_plain,
                duration_ms, input_tokens, output_tokens, cached_tokens, total_tokens, cost_usd,
                artifact_size_bytes, summary, acceptance_results, acceptance_passed, acceptance_total,
                trajectory_file, trajectory_steps, source_bundle_id, source_file_count, source_size_bytes,
                report_bundle_id, report_entry_file, report_size_bytes,
                author_user_id, created_at, updated_at
            ) VALUES (
                ?1, ?2, ?3, ?4, ?5, 'submitted', ?6, ?7, ?8,
                ?9, ?10, ?11, ?12,
                ?13, ?14, ?15, 24000, ?16, 0.85,
                ?17, '完整实现了 WebGL 2 地形与动态水面着色器演示。', ?18, 4, 4,
                ?19, ?20, ?21, ?22, ?23,
                ?24, ?25, ?26,
                ?27, ?28, ?28
            )",
        )
        .bind(&inst_id)
        .bind(&topic2_id)
        .bind(format!("{llm} @ {harness}"))
        .bind(harness)
        .bind(llm)
        .bind(tier)
        .bind((idx + 1) as i64)
        .bind(note)
        .bind(&admin_id)
        .bind(&ts)
        .bind(hash_token(&tok))
        .bind(&tok)
        .bind(dur)
        .bind(toks - 18_000)
        .bind(18_000i64)
        .bind(toks)
        .bind(report_saved.total_bytes + source_saved.total_bytes)
        .bind(&acc)
        .bind(&traj_file)
        .bind(traj_steps)
        .bind(&source_saved.bundle_id)
        .bind(source_saved.file_count)
        .bind(source_saved.total_bytes)
        .bind(&report_saved.bundle_id)
        .bind(&report_saved.entry_file)
        .bind(report_saved.total_bytes)
        .bind(&dev_id)
        .bind(&ts)
        .execute(&state.db)
        .await?;
    }

    // Seed comments (both tier-result-specific comments and general topic discussion)
    if let Some((hang_id, _, _)) = seeded_instance_ids.first() {
        sqlx::query(
            "INSERT INTO comments (id, topic_id, instance_id, target_tier, stance, body, author_user_id, created_at)
             VALUES (?1, ?2, ?3, 'hang', 'agree', '实机在报告页试玩了 3 分钟，三选一词条叠起来后的弹幕清屏感太爽了，给「夯」完全没毛病！', ?4, ?5)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&topic1_id)
        .bind(hang_id)
        .bind(&dev_id)
        .bind((now - Duration::hours(1)).to_rfc3339())
        .execute(&state.db)
        .await?;
    }
    if let Some((gem_id, _, _)) = seeded_instance_ids.get(2) {
        sqlx::query(
            "INSERT INTO comments (id, topic_id, instance_id, target_tier, stance, body, author_user_id, created_at)
             VALUES (?1, ?2, ?3, 'dingji', 'underrated', '89 秒跑完且只花了 $0.64，特效比隔壁贵两倍的还炫，我觉得再修下升级去重就能进夯档了。', ?4, ?5)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&topic1_id)
        .bind(gem_id)
        .bind(&dev_id)
        .bind((now - Duration::minutes(42)).to_rfc3339())
        .execute(&state.db)
        .await?;
    }
    if let Some((la_id, _, _)) = seeded_instance_ids.get(5) {
        sqlx::query(
            "INSERT INTO comments (id, topic_id, instance_id, target_tier, stance, body, author_user_id, created_at)
             VALUES (?1, ?2, ?3, 'lawanle', 'agree', '看轨迹第 4 步压根没做浏览器自检就直接交卷了，选升级卡时被小怪撞死属实绷不住，拉完了实至名归。', ?4, ?5)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&topic1_id)
        .bind(la_id)
        .bind(&admin_id)
        .bind((now - Duration::minutes(25)).to_rfc3339())
        .execute(&state.db)
        .await?;
    }

    sqlx::query(
        "INSERT INTO comments (id, topic_id, instance_id, target_tier, stance, body, author_user_id, created_at)
         VALUES (?1, ?2, NULL, NULL, 'neutral', '欢迎大家用自己手头的 Claude Code / Codex / Cursor / Antigravity 跑一轮，点击上方「添加实例」生成链接直接扔给 Agent，跑完会自动回传报告和轨迹！', ?3, ?4)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&topic1_id)
    .bind(&admin_id)
    .bind((now - Duration::hours(4)).to_rfc3339())
    .execute(&state.db)
    .await?;

    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn build_playable_eval_report_html(
    llm: &str,
    harness: &str,
    tier: &str,
    accent: &str,
    duration_ms: i64,
    total_tokens: i64,
    passed: i64,
    total: i64,
    summary: &str,
) -> String {
    let tier_label = match tier {
        "hang" => "夯",
        "dingji" => "顶级",
        "renshangren" => "人上人",
        "npc" => "NPC",
        "lawanle" => "拉完了",
        _ => "待评级",
    };
    format!(
        r#"<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{llm} @ {harness} · 交互式评测报告</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{
    font-family: system-ui, -apple-system, "PingFang SC", sans-serif;
    background: #090915;
    color: #eef2ff;
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    overflow: hidden;
  }}
  header {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 18px;
    background: #121126;
    border-bottom: 1px solid rgba(167,139,250,0.2);
    font-size: 13px;
  }}
  .badge {{
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    font-weight: 700;
    background: {accent}22;
    color: {accent};
    border: 1px solid {accent}66;
  }}
  .meta {{ display: flex; gap: 16px; color: #94a3b8; font-variant-numeric: tabular-nums; }}
  .meta strong {{ color: #f8fafc; }}
  .stage {{ position: relative; flex: 1; display: grid; place-items: center; background: radial-gradient(circle at 50% 40%, {accent}18, #080812 72%); }}
  canvas {{ width: 100%; height: 100%; display: block; }}
  .hud {{
    position: absolute; left: 16px; bottom: 16px; right: 16px;
    display: flex; justify-content: space-between; align-items: flex-end; pointer-events: none;
  }}
  .note {{
    max-width: 480px;
    background: rgba(15, 14, 34, 0.86);
    border: 1px solid rgba(167,139,250,0.22);
    border-radius: 12px;
    padding: 10px 14px;
    font-size: 12px;
    line-height: 1.5;
    color: #cbd5e1;
  }}
  .score {{
    pointer-events: auto;
    background: rgba(15, 14, 34, 0.9);
    border: 1px solid {accent}66;
    border-radius: 12px;
    padding: 8px 14px;
    font-family: ui-monospace, monospace;
    font-size: 13px;
    color: #fff;
  }}
</style>
</head>
<body>
<header>
  <div style="display:flex;align-items:center;gap:10px;">
    <span class="badge">{tier_label}</span>
    <strong>{llm}</strong>
    <span style="color:#94a3b8;">@ {harness}</span>
  </div>
  <div class="meta">
    <span>验收 <strong>{passed}/{total}</strong></span>
    <span>耗时 <strong>{:.1}s</strong></span>
    <span>Tokens <strong>{}</strong></span>
  </div>
</header>
<div class="stage">
  <canvas id="c"></canvas>
  <div class="hud">
    <div class="note">
      <div style="color:#fff;font-weight:600;margin-bottom:4px;">沙盒交互预览（移动鼠标操控霓虹核心 · 点击发射脉冲）</div>
      {summary}
    </div>
    <div class="score" id="score">WAVE 1 · SCORE 0 · 60 FPS</div>
  </div>
</div>
<script>
const c = document.getElementById('c');
const ctx = c.getContext('2d');
const scoreEl = document.getElementById('score');
let w = 0, h = 0;
function resize() {{ w = c.width = c.clientWidth; h = c.height = c.clientHeight; }}
resize(); window.addEventListener('resize', resize);
const player = {{ x: 300, y: 200, tx: 300, ty: 200 }};
const bullets = [], enemies = [], sparks = [];
let score = 0, frame = 0;
c.addEventListener('pointermove', e => {{ const r = c.getBoundingClientRect(); player.tx = e.clientX - r.left; player.ty = e.clientY - r.top; }});
c.addEventListener('pointerdown', () => {{
  for (let i = 0; i < 8; i++) {{
    const a = (Math.PI * 2 * i) / 8;
    bullets.push({{ x: player.x, y: player.y, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, life: 55 }});
  }}
}});
function spawnEnemy() {{
  const side = Math.floor(Math.random() * 4);
  const x = side === 0 ? 0 : side === 1 ? w : Math.random() * w;
  const y = side === 2 ? 0 : side === 3 ? h : Math.random() * h;
  enemies.push({{ x, y, r: 9 + Math.random() * 6, sp: 1.1 + Math.random() * 1.1 }});
}}
function tick() {{
  frame++;
  ctx.fillStyle = 'rgba(9,9,21,0.28)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(124,58,237,0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 48) {{ ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }}
  for (let y = 0; y < h; y += 48) {{ ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }}
  player.x += (player.tx - player.x) * 0.12;
  player.y += (player.ty - player.y) * 0.12;
  if (frame % 32 === 0 && enemies.length < 18) spawnEnemy();
  if (frame % 16 === 0 && enemies.length > 0) {{
    let best = enemies[0], bd = 1e9;
    for (const e of enemies) {{ const d = Math.hypot(e.x - player.x, e.y - player.y); if (d < bd) {{ bd = d; best = e; }} }}
    const a = Math.atan2(best.y - player.y, best.x - player.x);
    bullets.push({{ x: player.x, y: player.y, vx: Math.cos(a) * 7.5, vy: Math.sin(a) * 7.5, life: 70 }});
  }}
  ctx.fillStyle = '{accent}';
  for (let i = bullets.length - 1; i >= 0; i--) {{
    const b = bullets[i]; b.x += b.vx; b.y += b.vy; b.life--;
    ctx.beginPath(); ctx.arc(b.x, b.y, 3.2, 0, Math.PI * 2); ctx.fill();
    if (b.life <= 0) bullets.splice(i, 1);
  }}
  for (let i = enemies.length - 1; i >= 0; i--) {{
    const e = enemies[i];
    const a = Math.atan2(player.y - e.y, player.x - e.x);
    e.x += Math.cos(a) * e.sp; e.y += Math.sin(a) * e.sp;
    ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2); ctx.stroke();
    for (let j = bullets.length - 1; j >= 0; j--) {{
      const b = bullets[j];
      if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + 4) {{
        for (let k = 0; k < 6; k++) sparks.push({{ x: e.x, y: e.y, vx: (Math.random()-0.5)*5, vy: (Math.random()-0.5)*5, life: 22 }});
        enemies.splice(i, 1); bullets.splice(j, 1); score += 100; break;
      }}
    }}
  }}
  ctx.fillStyle = '#f8fafc';
  for (let i = sparks.length - 1; i >= 0; i--) {{
    const s = sparks[i]; s.x += s.vx; s.y += s.vy; s.life--;
    ctx.globalAlpha = s.life / 22; ctx.fillRect(s.x, s.y, 3, 3); ctx.globalAlpha = 1;
    if (s.life <= 0) sparks.splice(i, 1);
  }}
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(player.x, player.y, 8, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '{accent}'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(player.x, player.y, 14, 0, Math.PI * 2); ctx.stroke();
  if (frame % 15 === 0) scoreEl.textContent = 'WAVE ' + (1 + Math.floor(score / 800)) + ' · SCORE ' + score + ' · 60 FPS';
  requestAnimationFrame(tick);
}}
tick();
</script>
</body>
</html>"#,
        duration_ms as f64 / 1000.0,
        total_tokens
    )
}
