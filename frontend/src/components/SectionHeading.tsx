import { useState, type ReactNode } from "react";

interface SectionHeadingProps {
  title: string;
  subtitle?: string;
  guideTitle?: string;
  guideItems: string[];
  badge?: ReactNode;
  icon?: ReactNode;
  size?: "lg" | "md" | "sm";
}

/**
 * Clean section/page heading with a clickable small rotating triangle (▸ / ▾)
 * right beside the title that smoothly expands an interactive help guide.
 */
export function SectionHeading({
  title,
  subtitle,
  guideTitle,
  guideItems,
  badge,
  icon,
  size = "md",
}: SectionHeadingProps) {
  const [open, setOpen] = useState(false);

  const titleClass =
    size === "lg"
      ? "text-lg font-bold tracking-tight"
      : size === "sm"
        ? "text-xs font-semibold uppercase tracking-wider"
        : "text-sm font-semibold tracking-tight";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {icon && <span className="shrink-0">{icon}</span>}
        <h2 className={titleClass}>{title}</h2>

        {/* Clickable small triangle guide trigger */}
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label={`Toggle guide for ${title}`}
          title="Click for quick guide"
          className={`group inline-flex h-5 w-5 items-center justify-center rounded-md border transition-all duration-200 ${
            open
              ? "border-sky-400/60 bg-sky-500/25 text-sky-300 shadow-sm shadow-sky-500/20"
              : "border-white/15 bg-white/5 text-slate-300 hover:border-sky-400/50 hover:bg-sky-500/15 hover:text-sky-300"
          }`}
        >
          <svg
            viewBox="0 0 12 12"
            className={`h-2.5 w-2.5 fill-current transition-transform duration-200 ${
              open ? "rotate-90" : "rotate-0"
            }`}
            aria-hidden="true"
          >
            <path d="M3.2 1.8 L9.8 6 L3.2 10.2 Z" />
          </svg>
        </button>

        {badge && <span className="shrink-0">{badge}</span>}
      </div>

      {subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}

      {open && (
        <div className="animate-guide-in rounded-2xl border border-sky-400/30 bg-sky-950/45 px-3.5 py-2.5 text-xs text-slate-200 shadow-lg backdrop-blur-md">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold text-sky-300">
              {guideTitle ?? `Guide: ${title}`}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] text-slate-400 transition hover:text-white"
            >
              Close
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-200/90">
            {guideItems.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
