import { useState } from 'react';
import { CHARM_ICONS, getCharmById, type CharmCategory } from '@/core/icons';

interface CharmIconProps {
  icon: string;
  size?: number;
  color?: string;
  className?: string;
}

/**
 * Renders either a built-in pure-vector charm or a custom emoji/short glyph
 * inside HTML/React UI chrome.
 */
export function CharmIcon({
  icon,
  size = 13,
  color = 'currentColor',
  className = '',
}: CharmIconProps) {
  const charm = getCharmById(icon);
  if (charm) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={2.15}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: charm.elements.join('') }}
      />
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center leading-none shrink-0 ${className}`}
      style={{ fontSize: Math.max(10, Math.round(size * 0.92)), width: size, height: size }}
      aria-hidden="true"
    >
      {icon.trim().slice(0, 4)}
    </span>
  );
}

interface SvgCharmProps {
  icon: string;
  x: number;
  y: number;
  size?: number;
  color: string;
}

/**
 * Renders a built-in charm or custom emoji directly inside an <svg> element
 * (used by TimelineCanvas for exact parity with renderStandaloneSvg).
 */
export function SvgCharm({ icon, x, y, size = 12, color }: SvgCharmProps) {
  const charm = getCharmById(icon);
  if (charm) {
    const scale = size / 24;
    return (
      <g
        transform={`translate(${x} ${y}) scale(${scale})`}
        fill="none"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none"
        dangerouslySetInnerHTML={{ __html: charm.elements.join('') }}
      />
    );
  }
  return (
    <text
      x={x + size / 2}
      y={y + size * 0.82}
      textAnchor="middle"
      fontSize={Math.max(9, Math.round(size * 0.92))}
      className="pointer-events-none"
    >
      {icon.trim().slice(0, 4)}
    </text>
  );
}

interface CharmPickerProps {
  value: string | undefined;
  onChange: (icon: string | undefined) => void;
  isDark: boolean;
  compact?: boolean;
}

const CATEGORY_TABS: { id: 'all' | CharmCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'grid', label: 'Grid' },
  { id: 'status', label: 'Status' },
  { id: 'ops', label: 'Ops' },
];

export function CharmPicker({
  value,
  onChange,
  isDark,
  compact = false,
}: CharmPickerProps) {
  const [tab, setTab] = useState<'all' | CharmCategory>('all');
  const [customGlyph, setCustomGlyph] = useState(
    value && !getCharmById(value) ? value : '',
  );

  const visibleIcons =
    tab === 'all' ? CHARM_ICONS : CHARM_ICONS.filter((c) => c.category === tab);

  return (
    <div className="space-y-2">
      {/* Category filter tabs */}
      <div className="flex items-center gap-1">
        {CATEGORY_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                active
                  ? isDark
                    ? 'bg-indigo-500/25 text-indigo-200'
                    : 'bg-indigo-50 text-indigo-700'
                  : isDark
                    ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.05]'
                    : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Icon grid */}
      <div className={`grid ${compact ? 'grid-cols-6' : 'grid-cols-6'} gap-1`}>
        {visibleIcons.map((charm) => {
          const active = value === charm.id;
          return (
            <button
              key={charm.id}
              type="button"
              title={charm.label}
              aria-label={`Charm ${charm.label}`}
              onClick={() => onChange(active ? undefined : charm.id)}
              className={`h-7 rounded-md flex items-center justify-center border transition-colors cursor-pointer ${
                active
                  ? isDark
                    ? 'border-indigo-400 bg-indigo-500/25 text-indigo-200'
                    : 'border-indigo-500 bg-indigo-50 text-indigo-700'
                  : isDark
                    ? 'border-[#252D3C] hover:bg-white/[0.06] text-zinc-300'
                    : 'border-zinc-200 hover:bg-zinc-100 text-zinc-700'
              }`}
            >
              <CharmIcon icon={charm.id} size={13} />
            </button>
          );
        })}
      </div>

      {/* Custom emoji / glyph input */}
      <div className="flex items-center gap-1.5 pt-1 border-t border-current/10">
        <input
          type="text"
          aria-label="Custom emoji or glyph charm"
          value={customGlyph}
          maxLength={4}
          onChange={(e) => {
            const v = e.target.value;
            setCustomGlyph(v);
            if (v.trim()) onChange(v.trim());
          }}
          placeholder="Or type emoji (⚡ 🏭)…"
          className={`flex-1 min-w-0 rounded-md border px-2 py-1 text-[11px] focus:outline-none ${
            isDark
              ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-400'
              : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
          }`}
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              setCustomGlyph('');
              onChange(undefined);
            }}
            className="text-[10.5px] text-indigo-500 hover:underline font-medium cursor-pointer shrink-0"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
