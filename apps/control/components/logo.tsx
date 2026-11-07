/** The Yantra mark: a gated square with a diamond and a center point. */
export function YantraMark({ size = 26, light = true }: { size?: number; light?: boolean }) {
  const ink = light ? "#F5F6F8" : "#111418";
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path d="M8 8H40V16H60V8H92V40H84V60H92V92H60V84H40V92H8V60H16V40H8Z" fill="none" stroke={ink} strokeWidth="8" />
      <path d="M50 28L72 50L50 72L28 50Z" fill="none" stroke={light ? "#5FB89A" : "#1E5B4A"} strokeWidth="8" />
      <circle cx="50" cy="50" r="7" fill={ink} />
    </svg>
  );
}

export function YantraWordmark({ light = true }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <YantraMark light={light} />
      <span className={`text-base font-medium tracking-[0.32em] ${light ? "text-[#F5F6F8]" : "text-ink"}`}>YANTRA</span>
    </span>
  );
}
