import {
  CircleDot,
  Cloud,
  Compass,
  Fan,
  Flashlight,
  Focus,
  Lightbulb,
  RectangleHorizontal,
  SlidersHorizontal,
  Sun,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { FixtureCategory } from '../types';

export type FixtureIconId =
  | 'sun'
  | 'circle-dot'
  | 'flashlight'
  | 'compass'
  | 'focus'
  | 'zap'
  | 'bar'
  | 'sliders'
  | 'wind'
  | 'cloud'
  | 'fan'
  | 'lightbulb';

export interface FixtureIconOption {
  id: FixtureIconId;
  label: string;
  Icon: LucideIcon;
}

export const FIXTURE_ICON_OPTIONS: FixtureIconOption[] = [
  { id: 'sun', label: '面光燈', Icon: Sun },
  { id: 'circle-dot', label: 'Par 彩燈', Icon: CircleDot },
  { id: 'flashlight', label: '光束 Beam', Icon: Flashlight },
  { id: 'compass', label: '搖頭燈', Icon: Compass },
  { id: 'focus', label: '聚光燈', Icon: Focus },
  { id: 'zap', label: '頻閃燈', Icon: Zap },
  { id: 'bar', label: 'LED 條燈', Icon: RectangleHorizontal },
  { id: 'sliders', label: '調光器', Icon: SlidersHorizontal },
  { id: 'wind', label: '煙機', Icon: Wind },
  { id: 'cloud', label: '薄霧機', Icon: Cloud },
  { id: 'fan', label: '效果風扇', Icon: Fan },
  { id: 'lightbulb', label: '通用燈具', Icon: Lightbulb },
];

const ICON_MAP = new Map<string, LucideIcon>(FIXTURE_ICON_OPTIONS.map((o) => [o.id, o.Icon]));

const CATEGORY_DEFAULT_ICON: Record<FixtureCategory, FixtureIconId> = {
  wash: 'sun',
  par: 'circle-dot',
  'moving-head': 'flashlight',
  strobe: 'zap',
  dimmer: 'sliders',
  other: 'lightbulb',
};

export function resolveFixtureIconId(
  patchedIcon?: string | null,
  defIcon?: string | null,
  category?: FixtureCategory,
): FixtureIconId {
  if (patchedIcon && ICON_MAP.has(patchedIcon)) return patchedIcon as FixtureIconId;
  if (defIcon && ICON_MAP.has(defIcon)) return defIcon as FixtureIconId;
  return CATEGORY_DEFAULT_ICON[category ?? 'other'];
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
  size = 16,
  className = '',
}: FixtureIconProps) {
  const resolved = resolveFixtureIconId(icon, defIcon, category);
  const Icon = ICON_MAP.get(resolved) ?? Lightbulb;
  return <Icon size={size} strokeWidth={1.5} className={className} aria-hidden="true" />;
}

interface FixtureIconPickerProps {
  value?: string | null;
  fallbackCategory?: FixtureCategory;
  allowInherit?: boolean;
  onChange: (next?: string) => void;
}

/**
 * Monochrome line-icon selector strictly matching console visual tokens (no emoji).
 */
export function FixtureIconPicker({
  value,
  fallbackCategory = 'other',
  allowInherit = false,
  onChange,
}: FixtureIconPickerProps) {
  const effective = value || (allowInherit ? undefined : CATEGORY_DEFAULT_ICON[fallbackCategory]);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-6 gap-1.5">
        {FIXTURE_ICON_OPTIONS.map((opt) => {
          const active = effective === opt.id;
          const Icon = opt.Icon;
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.label}
              aria-label={opt.label}
              aria-pressed={active}
              onClick={() => onChange(opt.id)}
              className={`h-8 rounded-md border flex items-center justify-center cursor-pointer transition-colors ${
                active
                  ? 'bg-[rgba(217,146,46,0.18)] border-[#d9922e] text-[#ededed]'
                  : 'bg-[#141415] border-[rgba(237,237,237,0.08)] text-[#85858b] hover:text-[#ededed] hover:border-[rgba(237,237,237,0.2)]'
              }`}
            >
              <Icon size={15} strokeWidth={1.5} />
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
