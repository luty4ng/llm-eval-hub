import { useEffect, useRef, useState } from 'react';

interface InstancePreviewProps {
  reportUrl: string | null;
  title: string;
  pending: boolean;
}

const VIRTUAL_W = 960;
const VIRTUAL_H = 540;

export function InstancePreview({ reportUrl, title, pending }: InstancePreviewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || !reportUrl) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / VIRTUAL_W);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [reportUrl]);

  if (!reportUrl) {
    return (
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded border border-dashed border-line bg-bg text-[11px] text-ink-3">
        <span>{pending ? '待回传预览' : '暂无预览图'}</span>
      </div>
    );
  }

  return (
    <div
      ref={frameRef}
      className="relative aspect-[16/9] w-full overflow-hidden rounded border border-line bg-[#0B0C10]"
    >
      <iframe
        src={reportUrl}
        title={`${title} 报告预览`}
        sandbox="allow-scripts"
        loading="lazy"
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 border-0 origin-top-left"
        style={{
          width: `${VIRTUAL_W}px`,
          height: `${VIRTUAL_H}px`,
          transform: `scale(${scale})`,
        }}
      />
    </div>
  );
}
