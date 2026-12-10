import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Search, X } from 'lucide-react';
import {
  ALL_LUCIDE_ICON_NAMES,
  CHARM_ICONS,
  getIconCacheVersion,
  getIconElementsSync,
  isLucideIconName,
  loadLucideIconElements,
  searchLucideIcons,
  subscribeIconCache,
  type CharmCategory,
} from '@/core/icons';

export function useIconCacheVersion(): number {
  return useSyncExternalStore(subscribeIconCache, getIconCacheVersion, getIconCacheVersion);
}

interface CharmIconProps {
  icon: string;
  size?: number;
  color?: string;
  className?: string;
}

/**
 * Renders any built-in charm, any of the 1,800+ Lucide icons (lazy-loaded & cached),
 * or a custom emoji/short glyph inside HTML/React UI chrome.
 */
export function CharmIcon({
  icon,
  size = 13,
  color = 'currentColor',
  className = '',
}: CharmIconProps) {
  // Subscribe to cache updates so lazy-loaded Lucide icons pop in immediately
  useIconCacheVersion();
  const elements = getIconElementsSync(icon);
  const isKnownLucide = !elements && isLucideIconName(icon);

  useEffect(() => {
    if (isKnownLucide) {
      void loadLucideIconElements(icon);
    }
  }, [icon, isKnownLucide]);

  if (elements) {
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
        dangerouslySetInnerHTML={{ __html: elements.join('') }}
      />
    );
  }

  if (isKnownLucide) {
    return (
      <span
        className={`inline-block rounded-full opacity-40 shrink-0 ${className}`}
        style={{
          width: Math.max(5, Math.round(size * 0.45)),
          height: Math.max(5, Math.round(size * 0.45)),
          backgroundColor: color === 'currentColor' ? 'currentColor' : color,
        }}
        aria-hidden="true"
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
 * Renders a built-in charm, lazy-loaded Lucide icon, or custom emoji directly inside an <svg>.
 */
export function SvgCharm({ icon, x, y, size = 12, color }: SvgCharmProps) {
  useIconCacheVersion();
  const elements = getIconElementsSync(icon);
  const isKnownLucide = !elements && isLucideIconName(icon);

  useEffect(() => {
    if (isKnownLucide) {
      void loadLucideIconElements(icon);
    }
  }, [icon, isKnownLucide]);

  if (elements) {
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
        dangerouslySetInnerHTML={{ __html: elements.join('') }}
      />
    );
  }

  if (isKnownLucide) {
    return (
      <circle
        cx={x + size / 2}
        cy={y + size / 2}
        r={size * 0.22}
        fill={color}
        opacity={0.5}
        className="pointer-events-none"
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
  { id: 'all', label: 'Curated' },
  { id: 'project', label: 'Project' },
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
  const [query, setQuery] = useState('');
  const [customGlyph, setCustomGlyph] = useState(
    value && !getIconElementsSync(value) && !isLucideIconName(value) ? value : '',
  );

  const searchResult = useMemo(() => {
    if (!query.trim()) return null;
    return searchLucideIcons(query, compact ? 24 : 36);
  }, [query, compact]);

  const curatedIcons = useMemo(
    () => (tab === 'all' ? CHARM_ICONS : CHARM_ICONS.filter((c) => c.category === tab)),
    [tab],
  );

  return (
    <div className="space-y-2">
      {/* Search all 1,800+ Lucide icons */}
      <div className="relative flex items-center">
        <Search className="w-3 h-3 absolute left-2 opacity-45 pointer-events-none" />
        <input
          type="text"
          aria-label="Search Lucide icons"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${ALL_LUCIDE_ICON_NAMES.length.toLocaleString()} Lucide icons…`}
          className={`w-full pl-6 pr-6 py-1 rounded-md border text-[11px] focus:outline-none ${
            isDark
              ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-400'
              : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
          }`}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear icon search"
            className="absolute right-1.5 opacity-55 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Category tabs (shown when not searching) */}
      {!searchResult && (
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
      )}

      {/* Icon grid: either Lucide search matches or curated charms */}
      {searchResult ? (
        <div className="space-y-1.5">
          {searchResult.matches.length === 0 ? (
            <p className="text-[11px] opacity-55 py-2 text-center">
              No Lucide icons match &ldquo;{query}&rdquo;
            </p>
          ) : (
            <>
              <div className="grid grid-cols-6 gap-1 max-h-40 overflow-y-auto pr-0.5">
                {searchResult.matches.map((name) => {
                  const active = value === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      title={name}
                      aria-label={`Lucide icon ${name}`}
                      onClick={() => onChange(active ? undefined : name)}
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
                      <CharmIcon icon={name} size={13} />
                    </button>
                  );
                })}
              </div>
              <div className="text-[10px] opacity-50 tabular-nums">
                Showing {searchResult.matches.length} of {searchResult.totalMatches} matches
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-6 gap-1">
          {curatedIcons.map((charm) => {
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
      )}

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
          placeholder="Or type emoji (🚀 ✅ 🎯)…"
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
