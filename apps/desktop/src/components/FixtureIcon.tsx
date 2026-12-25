import type { ReactNode } from 'react';
import type { FixtureCategory } from '../types';

export type FixtureIconId =
  | 'wash'
  | 'par-can'
  | 'par-rgbw'
  | 'moving-beam'
  | 'moving-wash'
  | 'moving-spot'
  | 'bar-led'
  | 'strobe'
  | 'blinder'
  | 'follow-spot'
  | 'laser'
  | 'fog'
  | 'dimmer'
  | 'generic';

export interface FixtureIconOption {
  id: FixtureIconId;
  label: string;
  title: string;
}

export const FIXTURE_ICON_OPTIONS: FixtureIconOption[] = [
  { id: 'wash', label: '面光燈', title: '劇場面光 / Fresnel 柔光燈（含擋光葉片）' },
  { id: 'par-can', label: 'Par 單色', title: '傳統圓筒 Par 燈（單一光源）' },
  { id: 'par-rgbw', label: 'RGBW Par', title: '多珠 LED RGBW 彩光燈' },
  { id: 'moving-beam', label: '搖頭 Beam', title: '搖頭光束燈（窄光柱）' },
  { id: 'moving-wash', label: '搖頭 Wash', title: '搖頭染色燈（寬扇面）' },
  { id: 'moving-spot', label: '搖頭 Spot', title: '搖頭圖案燈（中角光束）' },
  { id: 'bar-led', label: 'LED 條燈', title: '橫向多格 LED 條燈 / 洗牆燈' },
  { id: 'strobe', label: '頻閃燈', title: '矩形燈箱頻閃燈（Strobe）' },
  { id: 'blinder', label: '盲光燈', title: '四眼觀眾盲光燈（Blinder）' },
  { id: 'follow-spot', label: '聚光燈', title: '長筒聚光燈 / 追光燈（Profile）' },
  { id: 'laser', label: '雷射燈', title: '雷射掃描效果燈（Laser）' },
  { id: 'fog', label: '煙霧機', title: '煙機 / 薄霧機（Fog / Haze）' },
  { id: 'dimmer', label: '調光器', title: '調光矽箱 / 通用控制通道（Dimmer）' },
  { id: 'generic', label: '通用', title: '一般燈具 / 其他設備' },
];

const VALID_IDS = new Set<string>(FIXTURE_ICON_OPTIONS.map((o) => o.id));

/** Backward compatibility for v0.7/earlier icon IDs saved in existing files. */
const LEGACY_ICON_ALIASES: Record<string, FixtureIconId> = {
  sun: 'wash',
  'circle-dot': 'par-rgbw',
  flashlight: 'moving-beam',
  compass: 'moving-wash',
  focus: 'follow-spot',
  zap: 'strobe',
  bar: 'bar-led',
  sliders: 'dimmer',
  wind: 'fog',
  cloud: 'fog',
  fan: 'blinder',
  lightbulb: 'generic',
};

const CATEGORY_DEFAULT_ICON: Record<FixtureCategory, FixtureIconId> = {
  wash: 'wash',
  par: 'par-rgbw',
  'moving-head': 'moving-beam',
  strobe: 'strobe',
  dimmer: 'dimmer',
  other: 'generic',
};

export function resolveFixtureIconId(
  patchedIcon?: string | null,
  defIcon?: string | null,
  category?: FixtureCategory,
): FixtureIconId {
  for (const raw of [patchedIcon, defIcon]) {
    if (!raw) continue;
    if (VALID_IDS.has(raw)) return raw as FixtureIconId;
    if (LEGACY_ICON_ALIASES[raw]) return LEGACY_ICON_ALIASES[raw];
  }
  return CATEGORY_DEFAULT_ICON[category ?? 'other'];
}

/**
 * Hand-drawn monochrome stage-lighting hardware silhouettes (24x24).
 * Designed to stay unmistakable at 16–24 px without relying on color decoration or emoji.
 */
function renderSilhouette(id: FixtureIconId): ReactNode {
  switch (id) {
    case 'wash':
      // Fresnel / theatrical wash lamp with open barn doors and wide soft fan beam
      return (
        <>
          <path d="M4 13V8h8v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" fill="currentColor" fillOpacity="0.22" />
          <path d="M6 15v5M10 15v5M4.5 20h7" />
          <path d="M12 8l3.5-2.5v11L12 13.5" fill="currentColor" fillOpacity="0.12" />
          <path d="M15.5 5.5L21 3M15.5 9.5L22 8.5M15.5 13L22 14M15.5 16.5L21 19.5" />
          <path d="M15.5 6.5v9" strokeWidth="2" />
        </>
      );

    case 'par-can':
      // Classic short-barrel single-lens Par can on a U-bracket yoke
      return (
        <>
          <path d="M3.5 19.5h7M7 19.5v-3.5" />
          <path d="M4 10.5l-0.5 2.5a3 3 0 0 0 3 3h1a3 3 0 0 0 3-3" />
          <path d="M5 6.5l8.5-2.2 2.3 9.2L7.3 15.7Z" fill="currentColor" fillOpacity="0.22" />
          <ellipse cx="14.7" cy="9" rx="1.6" ry="4.7" transform="rotate(-14 14.7 9)" fill="currentColor" fillOpacity="0.4" />
          <path d="M17.5 6.8l3.5-1.3M18.2 9.4l3.8-0.3M17.8 12l3.4 1.2" />
        </>
      );

    case 'par-rgbw':
      // Round LED Par face with 1+6 multi-emitter diode array and yoke bracket
      return (
        <>
          <path d="M3.5 13v2.5A8.5 8.5 0 0 0 12 21a8.5 8.5 0 0 0 8.5-5.5V13" />
          <path d="M8.5 21.5h7" />
          <circle cx="12" cy="10.5" r="7" fill="currentColor" fillOpacity="0.16" />
          <circle cx="12" cy="10.5" r="1.45" fill="currentColor" stroke="none" />
          <circle cx="12" cy="6.6" r="1.25" fill="currentColor" stroke="none" />
          <circle cx="15.4" cy="8.55" r="1.25" fill="currentColor" stroke="none" />
          <circle cx="15.4" cy="12.45" r="1.25" fill="currentColor" stroke="none" />
          <circle cx="12" cy="14.4" r="1.25" fill="currentColor" stroke="none" />
          <circle cx="8.6" cy="12.45" r="1.25" fill="currentColor" stroke="none" />
          <circle cx="8.6" cy="8.55" r="1.25" fill="currentColor" stroke="none" />
        </>
      );

    case 'moving-beam':
      // Moving head base + dual-arm yoke + long cylindrical head + razor-narrow beam shaft
      return (
        <>
          <rect x="2.5" y="17.5" width="9" height="4" rx="1" fill="currentColor" fillOpacity="0.28" />
          <path d="M5 19.5h2.5" />
          <path d="M4.2 17.5V12.5a1.5 1.5 0 0 1 1.5-1.5M9.8 17.5V12.5a1.5 1.5 0 0 0-1.5-1.5" />
          <path d="M5.2 13.8l7.2-5.4 2.2 2.9-7.2 5.4Z" fill="currentColor" fillOpacity="0.34" />
          <path d="M13.3 9.7L21.5 3.5l1.2 1.6-8.2 6.2Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1" />
        </>
      );

    case 'moving-wash':
      // Moving head base + yoke + wide stubby multi-lens wash head + broad diverging fan beam
      return (
        <>
          <rect x="2.5" y="17.5" width="9" height="4" rx="1" fill="currentColor" fillOpacity="0.28" />
          <path d="M5 19.5h2.5" />
          <path d="M4 17.5V12.8M10 17.5V12.8" />
          <path d="M4.2 13.2L8.8 9.2l4.4 4.8-4.6 4Z" fill="currentColor" fillOpacity="0.3" />
          <path d="M10.5 10.6L19.5 2.5l3 8-9.8 2.4Z" fill="currentColor" fillOpacity="0.18" />
          <path d="M11.6 10.2l3.8-1M12.6 12l4.2-0.2" strokeWidth="1" opacity="0.7" />
        </>
      );

    case 'moving-spot':
      // Moving head base + yoke + tapered spot barrel + medium cone containing a sharp gobo dot
      return (
        <>
          <rect x="2.5" y="17.5" width="9" height="4" rx="1" fill="currentColor" fillOpacity="0.28" />
          <path d="M4.3 17.5V12.6M9.7 17.5V12.6" />
          <path d="M4.5 14.2L10.8 8.4l2.8 3L7.3 17.2Z" fill="currentColor" fillOpacity="0.32" />
          <path d="M12.2 9.8L20 2l2.5 5.4-8.8 4.4Z" fill="currentColor" fillOpacity="0.14" />
          <path d="M17.5 6.8l2.2-1.2M18.6 5.2l0.1 2.4" strokeWidth="1.2" />
        </>
      );

    case 'bar-led':
      // Horizontal multi-cell LED pixel bar / batten
      return (
        <>
          <rect x="2" y="11" width="20" height="7" rx="1.2" fill="currentColor" fillOpacity="0.2" />
          <rect x="4" y="12.8" width="2.8" height="3.4" rx="0.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
          <rect x="8.2" y="12.8" width="2.8" height="3.4" rx="0.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
          <rect x="12.4" y="12.8" width="2.8" height="3.4" rx="0.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
          <rect x="16.6" y="12.8" width="2.8" height="3.4" rx="0.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
          <path d="M5 18v2.5M19 18v2.5M3.5 20.5h3M17.5 20.5h3" />
          <path d="M5.4 9V6.5M9.6 9V6M13.8 9V6M18 9V6.5" />
        </>
      );

    case 'strobe':
      // Wide rectangular strobe cabinet with bright horizontal flash tube and burst spikes
      return (
        <>
          <rect x="2.5" y="7.5" width="19" height="9" rx="1.5" fill="currentColor" fillOpacity="0.2" />
          <rect x="5" y="10.6" width="14" height="2.8" rx="0.8" fill="currentColor" stroke="none" />
          <path d="M12 2.5v3M6.2 3.8l1.6 2.2M17.8 3.8l-1.6 2.2" />
          <path d="M12 18.5v3M6.2 20.2l1.6-2.2M17.8 20.2l-1.6-2.2" />
        </>
      );

    case 'blinder':
      // Classic 4-lite (2x2) audience blinder matrix
      return (
        <>
          <rect x="3" y="3" width="18" height="18" rx="2" fill="currentColor" fillOpacity="0.16" />
          <path d="M12 3v18M3 12h18" />
          <circle cx="7.5" cy="7.5" r="2.7" fill="currentColor" fillOpacity="0.48" />
          <circle cx="16.5" cy="7.5" r="2.7" fill="currentColor" fillOpacity="0.48" />
          <circle cx="7.5" cy="16.5" r="2.7" fill="currentColor" fillOpacity="0.48" />
          <circle cx="16.5" cy="16.5" r="2.7" fill="currentColor" fillOpacity="0.48" />
        </>
      );

    case 'follow-spot':
      // Long-barrel theatrical profile / follow-spot on a tripod stand
      return (
        <>
          <path d="M3 11.5l10.5-3.2 1.8 5.8-10.5 3.2Z" fill="currentColor" fillOpacity="0.26" />
          <path d="M14.4 9.2l7-2.2v6.6l-6.1-0.9Z" fill="currentColor" fillOpacity="0.12" />
          <path d="M2 13.5l-0.8 0.3" strokeWidth="2" />
          <path d="M8.5 16l-2.5 5.5M8.5 16l2.5 5.5M8.5 16v5.5" />
          <circle cx="8.5" cy="15.5" r="1" fill="currentColor" stroke="none" />
        </>
      );

    case 'laser':
      // Compact laser projector box emitting crisp fan of straight beam lines
      return (
        <>
          <rect x="2" y="9" width="7.5" height="6.5" rx="1" fill="currentColor" fillOpacity="0.28" />
          <circle cx="9.5" cy="12.25" r="1" fill="currentColor" stroke="none" />
          <path d="M10.5 12.25L21 5.5M10.5 12.25H21.5M10.5 12.25L21 19" strokeWidth="1.35" />
          <circle cx="21" cy="5.5" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="21.5" cy="12.25" r="0.9" fill="currentColor" stroke="none" />
          <circle cx="21" cy="19" r="0.9" fill="currentColor" stroke="none" />
        </>
      );

    case 'fog':
      // Fog / haze machine body with nozzle and layered plume cloud
      return (
        <>
          <rect x="2" y="12.5" width="9" height="6.5" rx="1" fill="currentColor" fillOpacity="0.26" />
          <path d="M4 12.5V10.5h4.5v2" />
          <path d="M11 15h1.5" strokeWidth="2" />
          <path
            d="M14 14.5a2.2 2.2 0 0 1 2.2-2.2 2.8 2.8 0 0 1 5.1 0.8 2 2 0 0 1-0.6 3.9H14.8a1.9 1.9 0 0 1-0.8-2.5Z"
            fill="currentColor"
            fillOpacity="0.18"
          />
          <path d="M14.5 9.2c1.2-1.2 3.2-1.2 4.4 0" strokeWidth="1.2" opacity="0.7" />
        </>
      );

    case 'dimmer':
      // Compact 2-channel vertical dimmer pack / fader box
      return (
        <>
          <rect x="4" y="3.5" width="16" height="17" rx="2" fill="currentColor" fillOpacity="0.14" />
          <path d="M9 7.5v9M15 7.5v9" />
          <rect x="7" y="9.5" width="4" height="2.4" rx="0.5" fill="currentColor" stroke="none" />
          <rect x="13" y="13" width="4" height="2.4" rx="0.5" fill="currentColor" stroke="none" />
        </>
      );

    case 'generic':
    default:
      // Simple theatrical bulb / generic output channel
      return (
        <>
          <path
            d="M12 3.5a5.5 5.5 0 0 0-3.3 9.9c0.6 0.5 0.9 1.2 0.9 1.9v0.7h4.8v-0.7c0-0.7 0.3-1.4 0.9-1.9A5.5 5.5 0 0 0 12 3.5Z"
            fill="currentColor"
            fillOpacity="0.2"
          />
          <path d="M9.6 18.2h4.8M10.4 20.5h3.2" />
          <path d="M10.2 10.5l1.8 1.5 1.8-1.5" strokeWidth="1.2" />
        </>
      );
  }
}

interface FixtureIconProps {
  icon?: string | null;
  defIcon?: string | null;
  category?: FixtureCategory;
  size?: number;
  className?: string;
}

export function FixtureIcon({
  icon,
  defIcon,
  category,
  size = 18,
  className = '',
}: FixtureIconProps) {
  const resolved = resolveFixtureIconId(icon, defIcon, category);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {renderSilhouette(resolved)}
    </svg>
  );
}

interface FixtureIconPickerProps {
  value?: string | null;
  fallbackCategory?: FixtureCategory;
  allowInherit?: boolean;
  compact?: boolean;
  onChange: (next?: string) => void;
}

/**
 * Labeled monochrome stage-fixture silhouette picker so operators can identify
 * Par / RGBW / Moving Beam / Moving Wash / Strobe / Fog at a single glance.
 */
export function FixtureIconPicker({
  value,
  fallbackCategory = 'other',
  allowInherit = false,
  compact = false,
  onChange,
}: FixtureIconPickerProps) {
  const normalizedValue = value
    ? VALID_IDS.has(value)
      ? value
      : LEGACY_ICON_ALIASES[value]
    : undefined;
  const effective = normalizedValue || (allowInherit ? undefined : CATEGORY_DEFAULT_ICON[fallbackCategory]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className={`grid gap-1.5 ${compact ? 'grid-cols-4 sm:grid-cols-5' : 'grid-cols-4 sm:grid-cols-5 xl:grid-cols-7'}`}>
        {FIXTURE_ICON_OPTIONS.map((opt) => {
          const active = effective === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.title}
              aria-label={opt.label}
              aria-pressed={active}
              onClick={() => onChange(opt.id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                  : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#a1a1a6] hover:text-[#ededed] hover:border-[rgba(237,237,237,0.2)]'
              }`}
            >
              <FixtureIcon icon={opt.id} size={compact ? 18 : 22} />
              <span className="text-[10px] leading-tight whitespace-nowrap">{opt.label}</span>
            </button>
          );
        })}
      </div>
      {allowInherit && value ? (
        <button
          type="button"
          onClick={() => onChange(undefined)}
          className="self-start text-[11px] text-[#85858b] hover:text-[#ededed] cursor-pointer"
        >
          重設為跟隨燈庫預設圖示
        </button>
      ) : null}
    </div>
  );
}
