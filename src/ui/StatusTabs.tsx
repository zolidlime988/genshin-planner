import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export function StatusTabs({ active, label, children }: { active: string; label: string; children: ReactNode }) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const [pillStyle, setPillStyle] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const container = tabsRef.current;
    if (!container) return;
    const measure = () => {
      const activeButton = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!activeButton || activeButton.offsetWidth === 0) return;
      setPillStyle({
        x: activeButton.offsetLeft,
        y: activeButton.offsetTop,
        w: activeButton.offsetWidth,
        h: activeButton.offsetHeight,
      });
    };
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    for (const button of container.querySelectorAll("button")) observer.observe(button);
    return () => observer.disconnect();
  }, [active]);

  const tabBarStyle: CSSProperties | undefined = pillStyle
    ? ({
      "--tab-pill-x": `${pillStyle.x}px`,
      "--tab-pill-y": `${pillStyle.y}px`,
      "--tab-pill-w": `${pillStyle.w}px`,
      "--tab-pill-h": `${pillStyle.h}px`,
    } as CSSProperties)
    : undefined;

  return <div ref={tabsRef} className={`status-tabs${pillStyle ? " has-pill" : ""}`}
    style={tabBarStyle} role="group" aria-label={label}>
    {children}
  </div>;
}

export function StatusPanel({ index, children }: { index: number; children: ReactNode }) {
  const [motion, setMotion] = useState({ current: index, slide: "none" });
  if (motion.current !== index) {
    setMotion({ current: index, slide: index > motion.current ? "from-right" : "from-left" });
  }
  return <div className="status-tab-stage">
    <div key={index} className="status-tab-panel" data-slide={motion.slide}>{children}</div>
  </div>;
}
