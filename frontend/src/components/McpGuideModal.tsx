import { useEffect, useRef, useState } from 'react';
import { InfoTip } from './InfoTip';

interface McpGuideModalProps {
  onClose: () => void;
  onOpenSettings?: () => void;
}

type ClientTab = 'generic' | 'codex' | 'antigravity' | 'pi' | 'dsh';

export function McpGuideModal({ onClose, onOpenSettings }: McpGuideModalProps) {
  const [tab, setTab] = useState<ClientTab>('generic');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const isLocalDev =
    window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  const mcpUrl = `${window.location.origin}/mcp`;
  const localDirectUrl =
    isLocalDev && window.location.port !== '8080' ? 'http://127.0.0.1:8080/mcp' : null;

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
    generic: {
      label: '通用',
      title: 'mcp.json (Streamable HTTP)',
      code: JSON.stringify(
        {
          mcpServers: {
            'llm-eval-hub': {
              type: 'http',
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
    },
    codex: {
      label: 'Codex',
      title: '~/.codex/config.toml',
      code: `[mcp_servers.llm-eval-hub]\nurl = "${mcpUrl}"`,
    },
    antigravity: {
      label: 'Antigravity',
      title: 'mcp_config.json',
      code: JSON.stringify(
        {
          mcpServers: {
            'llm-eval-hub': {
              serverUrl: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
    },
    pi: {
      label: 'Pi',
      title: '~/.pi/agent/mcp.json',
      code: JSON.stringify(
        {
          mcpServers: {
            'llm-eval-hub': {
              type: 'http',
              url: mcpUrl,
            },
          },
        },
        null,
        2,
      ),
    },
    dsh: {
      label: 'DSH',
      title: 'cordis.patch.yml',
      code: `- insert:
  - id: mcp-llm-eval-hub
    name: '@deepseek-ai/dsh-mcp-client'
    config:
      serverName: llm-eval-hub
      transport: streamable-http
      url: ${mcpUrl}`,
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
          aria-label="关闭 MCP 配置"
          className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-bg text-sm font-bold text-ink-2 hover:border-line-strong hover:text-ink"
        >
          ×
        </button>

        <div className="flex items-center gap-2 pr-12">
          <h2 id="mcp-guide-title" className="text-lg font-bold text-ink">
            MCP
          </h2>
          <InfoTip text="复制实例链接可以拉题和回传产物。配置个人令牌后，也可以查看评测看板、编辑主题和实例。" align="left" />
        </div>

        {/* Endpoint Box */}
        <div className="mt-4 rounded-md border border-line bg-bg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-3">Streamable HTTP</span>
            <button
              type="button"
              onClick={() => copy('url', mcpUrl)}
              className="min-h-8 rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:border-line-strong hover:bg-subtle"
            >
              {copiedKey === 'url' ? '已复制' : '复制地址'}
            </button>
          </div>
          <code className="mt-1.5 block font-mono-num text-sm font-semibold text-ink">
            {mcpUrl}
          </code>
          {localDirectUrl && (
            <div className="mt-1 text-[11px] text-ink-3">
              本地直连：<code className="font-mono-num text-ink-2">{localDirectUrl}</code>
            </div>
          )}
        </div>

        {/* Client Config Switcher */}
        <div className="mt-4">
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
                {copiedKey === tab ? '已复制' : '复制'}
              </button>
            </div>
            <pre className="overflow-x-auto rounded border border-line bg-surface p-3 font-mono-num text-xs leading-5 text-ink">
              <code>{snippets[tab].code}</code>
            </pre>
          </div>
        </div>

        {onOpenSettings && (
          <div className="mt-4 flex items-center justify-end border-t border-line pt-3 text-xs">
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
