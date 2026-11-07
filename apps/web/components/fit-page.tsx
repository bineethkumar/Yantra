"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Shows a printed page (816px = 8.5in at 96dpi) at its real proportions,
 * scaled down to fit the panel instead of squeezing the layout.
 */
export function FitPage({ children, width = 816, maxScale = 1 }: { children: ReactNode; width?: number; maxScale?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const measure = () => {
      const w = outer.current?.clientWidth ?? width;
      const s = Math.min(maxScale, w / width);
      setScale(s);
      setHeight((inner.current?.offsetHeight ?? 0) * s);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [width, maxScale]);
  return (
    <div ref={outer} className="w-full" style={{ height, maxWidth: width * maxScale }}>
      <div ref={inner} className="origin-top-left shadow-[0_8px_30px_rgba(17,20,24,.18)] print:!transform-none print:shadow-none" style={{ width, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
