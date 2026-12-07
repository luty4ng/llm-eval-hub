interface InfoTipProps {
  text: string;
  align?: 'center' | 'left' | 'right';
}

export function InfoTip({ text, align = 'center' }: InfoTipProps) {
  const posCls =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span className="group relative inline-flex shrink-0 items-center align-middle">
      <button
        type="button"
        aria-label={text}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-line bg-bg font-mono-num text-[10px] font-semibold leading-none text-ink-3 transition-colors hover:border-line-strong hover:text-ink"
      >
        ?
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none invisible absolute bottom-full z-30 mb-1.5 w-56 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-left text-[11px] font-normal leading-4 text-ink-2 opacity-0 shadow-lg transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100 ${posCls}`}
      >
        {text}
      </span>
    </span>
  );
}
