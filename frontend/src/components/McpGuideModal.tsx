import { useEffect, useRef, useState } from 'react';

interface McpGuideModalProps {
  onClose: () => void;
  onOpenSettings?: () => void;
}

type ClientTab = 'claude' | 'codex' | 'cursor' | 'antigravity';

export function McpGuideModal({ onClose, onOpenSettings }: McpGuideModalProps) {
  const [tab, setTab] = useState<ClientTab>('claude');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const directBackendUrl = 'http://127.0.0.1:8080/mcp';
  const sameOriginUrl = `${window.location.origin}/mcp`;

  useEffect(() => {
    const d = dialogRef.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  function dismiss() {
    dialogRef.current?.close();
    onClose();
  }

  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    });
  }

  const snippets: Record<ClientTab, { label: string; title: string; code: string }> = {
    claude: {
      label: 'Claude Code',
      title: '终端命令注册 Streamable HTTP MCP',
      code: `claude mcp add --transport http llm-eval-hub ${directBackendUrl}`,
    },
    codex: {
      label: 'Codex CLI',
      title: '~/.codex/config.toml',
      code: `[mcp_servers.llm-eval-hub]\nurl = "${directBackendUrl}"`,
    },
    cursor: {
      label: 'Cursor',
      title: '.cursor/mcp.json',
      code: JSON.stringify(
        {
          mcpServers: {
            'llm-eval-hub': {
              url: directBackendUrl,
            },
          },
        },
        null,
        2,
      ),
    },
    antigravity: {
      label: 'Antigravity',
      title: 'mcp_config.json',
      code: JSON.stringify(
        {
          mcpServers: {
            'llm-eval-hub': {
              serverUrl: directBackendUrl,
            },
          },
        },
        null,
        2,
      ),
    },
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="mcp-guide-title"
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-md border border-line-strong bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div className="relative p-5 sm:p-6">
        <button
          type="button"
          onClick={dismiss}
          aria-label="关闭 MCP 指南"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
        >
          ×
        </button>

        <div className="pr-12">
          <h2 id="mcp-guide-title" className="text-lg font-bold text-ink">
            MCP 接入与一键回传流程
          </h2>
          <p className="mt-1 text-xs leading-5 text-ink-3">
            配置完成后，复制任意实例链接贴进你的 Agent 对话框，Agent 即可拉取标准提示词并在完成后自动回传耗时、Token、轨迹、源码和 HTML 报告。
          </p>
        </div>

        {/* Endpoint Box */}
        <div className="mt-4 rounded-md border border-line bg-bg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-3">Streamable HTTP 服务地址</span>
            <button
              type="button"
              onClick={() => copy('url', directBackendUrl)}
              className="min-h-8 rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:border-line-strong hover:bg-subtle"
            >
              {copiedKey === 'url' ? '已复制地址' : '复制地址'}
            </button>
          </div>
          <code className="mt-1.5 block font-mono-num text-sm font-semibold text-ink">
            {directBackendUrl}
          </code>
          {sameOriginUrl !== directBackendUrl && (
            <div className="mt-1 text-[11px] text-ink-3">
              前端同源代理地址：<code className="font-mono-num text-ink-2">{sameOriginUrl}</code>
            </div>
          )}
        </div>

        {/* Client Config Switcher */}
        <div className="mt-5">
          <div className="flex flex-wrap gap-1 border-b border-line pb-2">
            {(Object.keys(snippets) as ClientTab[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                onClick={() => setTab(k)}
                className={`min-h-9 rounded-md px-3 text-xs font-semibold transition-colors ${
                  tab === k
                    ? 'bg-accent-soft text-accent-soft-ink'
                    : 'text-ink-2 hover:bg-subtle hover:text-ink'
                }`}
              >
                {snippets[k].label}
              </button>
            ))}
          </div>

          <div className="mt-3 rounded-md border border-line bg-bg p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="font-mono-num text-xs text-ink-3">{snippets[tab].title}</span>
              <button
                type="button"
                onClick={() => copy(tab, snippets[tab].code)}
                className="min-h-8 rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:border-line-strong hover:bg-subtle"
              >
                {copiedKey === tab ? '已复制' : '复制片段'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded border border-line bg-surface p-3 font-mono-num text-xs leading-5 text-ink">
              <code>{snippets[tab].code}</code>
            </pre>
          </div>
        </div>

        {/* Tools Ledger */}
        <div className="mt-5 rounded-md border border-line bg-bg p-4">
          <div className="text-xs font-bold text-ink">平台已暴露的 6 个 MCP 工具</div>
          <dl className="mt-2.5 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-mono-num font-bold text-accent-soft-ink">get_eval_task</dt>
              <dd className="text-ink-3">解析实例链接，拉取提示词与验收清单</dd>
            </div>
            <div>
              <dt className="font-mono-num font-bold text-accent-soft-ink">submit_eval_result</dt>
              <dd className="text-ink-3">上传耗时、Token、轨迹、源码和 HTML 报告</dd>
            </div>
            <div>
              <dt className="font-mono-num font-bold text-ink">list_topics</dt>
              <dd className="text-ink-3">检索公开评测主题列表</dd>
            </div>
            <div>
              <dt className="font-mono-num font-bold text-ink">get_topic</dt>
              <dd className="text-ink-3">读取主题提示词与当前从夯到拉榜单</dd>
            </div>
            <div>
              <dt className="font-mono-num font-bold text-ink">create_eval_instance</dt>
              <dd className="text-ink-3">在 Agent 内直接新建评测实例</dd>
            </div>
            <div>
              <dt className="font-mono-num font-bold text-ink">get_instance</dt>
              <dd className="text-ink-3">读取指定实例的全量指标与源码目录</dd>
            </div>
          </dl>
        </div>

        {onOpenSettings && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3.5 text-xs text-ink-3">
            <span>游客使用带 ?token= 的实例链接无需令牌。若需长期绑定个人账号：</span>
            <button
              type="button"
              onClick={() => {
                dismiss();
                onOpenSettings();
              }}
              className="font-semibold text-accent-soft-ink hover:underline"
            >
              管理个人 MCP 令牌
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
