interface SceneSwatchProps {
  color1?: string;
  color2?: string;
  sizeClass?: string;
}

/**
 * Crisp single-color or hard-split diagonal dual-color badge for Scene buttons.
 */
export function SceneSwatch({ color1, color2, sizeClass = 'h-4 w-4' }: SceneSwatchProps) {
  const c1 = color1 || '#52525b';
  if (!color2) {
    return (
      <span
        className={`${sizeClass} rounded-sm border border-[rgba(255,255,255,0.2)] shrink-0`}
        style={{ backgroundColor: c1 }}
      />
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`${sizeClass} rounded-sm border border-[rgba(255,255,255,0.2)] shrink-0 overflow-hidden`}
    >
      <polygon points="0,0 16,0 0,16" fill={c1} />
      <polygon points="16,0 16,16 0,16" fill={color2} />
    </svg>
  );
}
