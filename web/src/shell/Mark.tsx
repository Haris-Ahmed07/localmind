/** The app mark: an "LM" monogram. The L foot joins the M, and the M's centre dips like a signal trace. Pure SVG, so it follows the theme. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="var(--accent)" />
      <path d="M8 25V8l8 10.5L24 8v17M8 25h7" fill="none" stroke="var(--accent-fg)" strokeWidth="3" strokeLinejoin="miter" strokeLinecap="butt" />
    </svg>
  );
}
