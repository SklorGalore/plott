import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Maximize2,
  Minimize2,
  Palette,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { CharmIcon, CharmPicker } from '@/components/CharmIcon';
import { getSwatch, PALETTES } from '@/core/themes';
import {
  COLOR_TOKENS,
  normalizeHexColor,
  type ColorToken,
  type ItemColor,
  type PaletteId,
  type ThemeMode,
} from '@/core/types';

export const MAX_INLINE_COLOR_CHIPS = 6;
export const INLINE_CHIPS_WHEN_OVERFLOW = 5;
export const COLOR_LIST_PAGE_SIZE = 100;

export type ColorMenuState = 'none' | 'single' | 'dropdown' | 'modal';

interface ColorValueEditorProps {
  field: string;
  value: string;
  assignedColor: ItemColor;
  assignedIcon?: string;
  hasColorOverride: boolean;
  palette: PaletteId;
  theme: ThemeMode;
  isDark: boolean;
  onSetColor: (color: ItemColor | null) => void;
  onSetIcon: (icon: string | null) => void;
  onOpenAll?: () => void;
  totalCount?: number;
}

function ColorValueEditor({
  value,
  assignedColor,
  assignedIcon,
  hasColorOverride,
  palette,
  theme,
  isDark,
  onSetColor,
  onSetIcon,
  onOpenAll,
  totalCount,
}: ColorValueEditorProps) {
  const sw = getSwatch(palette, assignedColor, theme);
  const [hexDraft, setHexDraft] = useState(sw.bar);

  useEffect(() => {
    setHexDraft(sw.bar);
  }, [sw.bar, value]);

  const handleHexChange = (raw: string) => {
    setHexDraft(raw);
    const normalized = normalizeHexColor(raw);
    if (normalized) {
      onSetColor(normalized);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          {assignedIcon ? (
            <CharmIcon icon={assignedIcon} size={12} color={sw.bar} />
          ) : (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: sw.bar }}
            />
          )}
          <span className="font-semibold truncate" title={value}>
            {value}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasColorOverride && (
            <button
              type="button"
              onClick={() => onSetColor(null)}
              className="text-[10px] text-indigo-500 hover:underline cursor-pointer"
            >
              Reset color
            </button>
          )}
          {onOpenAll && totalCount !== undefined && totalCount > 1 && (
            <button
              type="button"
              onClick={onOpenAll}
              className="text-[10px] opacity-65 hover:opacity-100 hover:underline cursor-pointer"
              title={`Manage all ${totalCount.toLocaleString()} values`}
            >
              All ({totalCount.toLocaleString()})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {COLOR_TOKENS.map((tok: ColorToken) => {
          const tokenSw = getSwatch(palette, tok, theme);
          const active = assignedColor === tok;
          return (
            <button
              key={tok}
              type="button"
              title={PALETTES[palette].colors[tok].label}
              aria-label={`Set ${value} color to ${PALETTES[palette].colors[tok].label}`}
              onClick={() => onSetColor(tok)}
              className={`h-6 rounded-md border cursor-pointer transition-transform ${
                active
                  ? isDark
                    ? 'border-white scale-105 ring-1 ring-white/40'
                    : 'border-zinc-900 scale-105 ring-1 ring-zinc-900/20'
                  : 'border-transparent hover:scale-105'
              }`}
              style={{ backgroundColor: tokenSw.bar }}
            />
          );
        })}
      </div>

      <div className="flex items-center gap-2 pt-1 border-t border-current/10">
        <input
          type="color"
          aria-label={`Custom color for ${value}`}
          value={normalizeHexColor(sw.bar) ?? '#6366F1'}
          onChange={(e) => {
            const hex = normalizeHexColor(e.target.value);
            if (hex) {
              onSetColor(hex);
            }
          }}
          className="w-6 h-6 rounded cursor-pointer border-0 p-0 bg-transparent shrink-0"
        />
        <input
          type="text"
          aria-label={`Custom hex code for ${value}`}
          value={hexDraft}
          onChange={(e) => handleHexChange(e.target.value)}
          onBlur={() => setHexDraft(sw.bar)}
          spellCheck={false}
          maxLength={7}
          className={`w-24 px-1.5 py-0.5 rounded border text-[11px] font-mono-code focus:outline-none ${
            isDark
              ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 focus:border-indigo-400'
              : 'bg-white border-zinc-200 text-zinc-900 focus:border-indigo-500'
          }`}
        />
      </div>

      <div className="pt-2 border-t border-current/10 space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wider opacity-55">
          Category Charm / Icon
        </div>
        <CharmPicker
          value={assignedIcon}
          onChange={(nextIcon) => onSetIcon(nextIcon ?? null)}
          isDark={isDark}
          compact
        />
      </div>
    </div>
  );
}

interface ColorByManagerProps {
  field: string;
  values: string[];
  colorByMapping: Record<string, ItemColor>;
  colorOverrides: Record<string, ItemColor>;
  iconOverrides: Record<string, string>;
  palette: PaletteId;
  theme: ThemeMode;
  isDark: boolean;
  popoverCls: string;
  activeBtnCls: string;
  menuState: ColorMenuState;
  onMenuStateChange: (next: ColorMenuState) => void;
  onSetFieldValueColor: (field: string, value: string, color: ItemColor | null) => void;
  onSetFieldValueIcon: (field: string, value: string, icon: string | null) => void;
  onClearFieldOverrides: (field: string) => void;
}

export function ColorByManager({
  field,
  values,
  colorByMapping,
  colorOverrides,
  iconOverrides,
  palette,
  theme,
  isDark,
  popoverCls,
  activeBtnCls,
  menuState,
  onMenuStateChange,
  onSetFieldValueColor,
  onSetFieldValueIcon,
  onClearFieldOverrides,
}: ColorByManagerProps) {
  const [selectedValue, setSelectedValue] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyCustomized, setOnlyCustomized] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(COLOR_LIST_PAGE_SIZE);

  // Reset local browser state when switching Color-by field
  useEffect(() => {
    setSelectedValue(null);
    setSearchQuery('');
    setOnlyCustomized(false);
    setVisibleLimit(COLOR_LIST_PAGE_SIZE);
  }, [field]);

  // Reset pagination when search or filter changes
  useEffect(() => {
    setVisibleLimit(COLOR_LIST_PAGE_SIZE);
  }, [searchQuery, onlyCustomized]);

  // Escape closes any open color popover or pop-out modal
  useEffect(() => {
    if (menuState === 'none') return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onMenuStateChange('none');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuState, onMenuStateChange]);

  const hasOverflow = values.length > MAX_INLINE_COLOR_CHIPS;
  const inlineValues = hasOverflow ? values.slice(0, INLINE_CHIPS_WHEN_OVERFLOW) : values;
  const hiddenCount = hasOverflow ? values.length - INLINE_CHIPS_WHEN_OVERFLOW : 0;

  const customCount = useMemo(() => {
    let count = 0;
    for (const val of values) {
      if (colorOverrides[val] || iconOverrides[val]) count += 1;
    }
    return count;
  }, [values, colorOverrides, iconOverrides]);

  // Turn off customized-only filter automatically if all overrides are cleared
  useEffect(() => {
    if (customCount === 0 && onlyCustomized) {
      setOnlyCustomized(false);
    }
  }, [customCount, onlyCustomized]);

  const filteredValues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return values.filter((val) => {
      if (onlyCustomized && !colorOverrides[val] && !iconOverrides[val]) {
        return false;
      }
      if (q && !val.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [values, searchQuery, onlyCustomized, colorOverrides, iconOverrides]);

  const shownValues = filteredValues.slice(0, visibleLimit);
  const remainingCount = filteredValues.length - shownValues.length;

  const activeManagerValue =
    selectedValue && values.includes(selectedValue)
      ? selectedValue
      : (filteredValues[0] ?? values[0] ?? null);

  const openManager = (targetMode: 'dropdown' | 'modal', initialVal?: string) => {
    const pick =
      initialVal ??
      (selectedValue && values.includes(selectedValue)
        ? selectedValue
        : hasOverflow
          ? values[INLINE_CHIPS_WHEN_OVERFLOW]
          : values[0]) ??
      null;
    setSelectedValue(pick);
    onMenuStateChange(targetMode);
  };

  const renderManagerContent = (isModal: boolean) => {
    const editorVal = activeManagerValue;
    const assigned = editorVal ? (colorByMapping[editorVal] ?? 'slate') : 'slate';
    const assignedIcon = editorVal ? iconOverrides[editorVal] : undefined;
    const hasOverride = editorVal ? Boolean(colorOverrides[editorVal]) : false;

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Manager Header */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b ${
            isDark ? 'border-[#252D3C]' : 'border-zinc-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Palette className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="text-xs font-semibold truncate">{field} Colors</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium tabular-nums ${
                isDark ? 'bg-white/[0.07] text-zinc-300' : 'bg-zinc-100 text-zinc-600'
              }`}
            >
              {values.length.toLocaleString()} {values.length === 1 ? 'value' : 'values'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {customCount > 0 && (
              <button
                type="button"
                onClick={() => onClearFieldOverrides(field)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-medium text-indigo-500 hover:bg-indigo-500/10 cursor-pointer transition-colors"
                title={`Reset all custom colors and charms for ${field}`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset all ({customCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onMenuStateChange(isModal ? 'dropdown' : 'modal')}
              aria-label={isModal ? 'Dock color manager' : 'Pop out color manager'}
              title={isModal ? 'Dock back to toolbar dropdown' : 'Pop out into larger window'}
              className={`p-1 rounded-md cursor-pointer transition-colors ${
                isDark
                  ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              {isModal ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => onMenuStateChange('none')}
              aria-label="Close color manager"
              title="Close (Esc)"
              className={`p-1 rounded-md cursor-pointer transition-colors ${
                isDark
                  ? 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08]'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Two-pane Master-Detail Body */}
        <div
          className={`flex flex-col sm:flex-row flex-1 min-h-0 ${
            isModal ? 'overflow-hidden' : 'max-h-[420px]'
          }`}
        >
          {/* Left Pane: Searchable & Paginated Value List */}
          <div
            className={`flex flex-col min-h-0 border-b sm:border-b-0 sm:border-r ${
              isDark ? 'border-[#252D3C]' : 'border-zinc-200'
            } ${isModal ? 'sm:flex-1 min-w-0' : 'sm:w-56 shrink-0'}`}
          >
            {/* Search & Customized Filter */}
            <div className="p-2.5 space-y-2 shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 absolute left-2.5 opacity-45 pointer-events-none" />
                <input
                  type="text"
                  aria-label={`Search ${field} color values`}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${values.length.toLocaleString()} values…`}
                  className={`w-full pl-7 pr-6 py-1 rounded-lg border text-xs focus:outline-none ${
                    isDark
                      ? 'bg-[#090B0E] border-[#252D3C] text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-400'
                      : 'bg-white border-zinc-200 text-zinc-900 placeholder:text-zinc-400 focus:border-indigo-500'
                  }`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear color value search"
                    className="absolute right-2 opacity-55 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {customCount > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setOnlyCustomized(false)}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                      !onlyCustomized
                        ? activeBtnCls
                        : isDark
                          ? 'text-zinc-400 hover:bg-white/[0.06]'
                          : 'text-zinc-600 hover:bg-zinc-100'
                    }`}
                  >
                    All ({values.length.toLocaleString()})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyCustomized(true)}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                      onlyCustomized
                        ? activeBtnCls
                        : isDark
                          ? 'text-zinc-400 hover:bg-white/[0.06]'
                          : 'text-zinc-600 hover:bg-zinc-100'
                    }`}
                  >
                    Customized ({customCount})
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Values */}
            <div
              className={`flex-1 overflow-y-auto px-2 pb-2 ${
                isModal ? 'grid grid-cols-1 md:grid-cols-2 gap-1 content-start' : 'space-y-0.5 max-h-72 sm:max-h-none'
              }`}
            >
              {shownValues.length === 0 ? (
                <p className="text-[11px] opacity-55 px-2 py-4 text-center col-span-full">
                  No values match &ldquo;{searchQuery}&rdquo;.
                </p>
              ) : (
                shownValues.map((val) => {
                  const valColor = colorByMapping[val] ?? 'slate';
                  const valIcon = iconOverrides[val];
                  const valSw = getSwatch(palette, valColor, theme);
                  const isSelected = editorVal === val;
                  const isCustom = Boolean(colorOverrides[val] || iconOverrides[val]);

                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setSelectedValue(val)}
                      title={val}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs cursor-pointer transition-colors text-left ${
                        isSelected
                          ? isDark
                            ? 'bg-indigo-500/20 text-indigo-100 font-semibold ring-1 ring-indigo-400/40'
                            : 'bg-indigo-50 text-indigo-800 font-semibold ring-1 ring-indigo-300'
                          : isDark
                            ? 'hover:bg-white/[0.06] text-zinc-200'
                            : 'hover:bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {valIcon ? (
                          <CharmIcon icon={valIcon} size={12} color={valSw.bar} />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: valSw.bar }}
                          />
                        )}
                        <span className="truncate">{val}</span>
                      </span>

                      <span className="flex items-center gap-1.5 shrink-0">
                        {isModal && (
                          <span className="text-[10px] font-mono-code opacity-50">
                            {valSw.bar}
                          </span>
                        )}
                        {isCustom && (
                          <span
                            className={`px-1 py-0.2 rounded text-[9px] font-semibold uppercase tracking-wide ${
                              isDark
                                ? 'bg-indigo-500/25 text-indigo-200'
                                : 'bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            Custom
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}

              {remainingCount > 0 && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + COLOR_LIST_PAGE_SIZE)}
                  className={`w-full col-span-full mt-1 py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    isDark
                      ? 'border-[#252D3C] bg-white/[0.03] hover:bg-white/[0.07] text-zinc-300'
                      : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700'
                  }`}
                >
                  Show {Math.min(COLOR_LIST_PAGE_SIZE, remainingCount)} more (
                  {remainingCount.toLocaleString()} left)
                </button>
              )}
            </div>
          </div>

          {/* Right Pane: Selected Value Color & Charm Editor */}
          <div
            className={`p-3.5 overflow-y-auto shrink-0 ${
              isModal ? 'sm:w-72' : 'sm:w-64'
            }`}
          >
            {editorVal ? (
              <ColorValueEditor
                field={field}
                value={editorVal}
                assignedColor={assigned}
                assignedIcon={assignedIcon}
                hasColorOverride={hasOverride}
                palette={palette}
                theme={theme}
                isDark={isDark}
                onSetColor={(nextColor) => onSetFieldValueColor(field, editorVal, nextColor)}
                onSetIcon={(nextIcon) => onSetFieldValueIcon(field, editorVal, nextIcon)}
              />
            ) : (
              <p className="text-xs opacity-55 py-6 text-center">
                Select a value to customize its color and charm.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-1 relative">
      {inlineValues.map((val) => {
        const assigned = colorByMapping[val] ?? 'slate';
        const assignedIcon = iconOverrides[val];
        const sw = getSwatch(palette, assigned, theme);
        const isEditingThis = menuState === 'single' && selectedValue === val;
        return (
          <div key={val} className="relative">
            <button
              type="button"
              onClick={() => {
                if (isEditingThis) {
                  onMenuStateChange('none');
                  setSelectedValue(null);
                } else {
                  setSelectedValue(val);
                  onMenuStateChange('single');
                }
              }}
              title={`Click to customize color & charm for "${val}"`}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer transition-all ${
                isEditingThis
                  ? 'ring-2 ring-indigo-500/60 border-indigo-400'
                  : isDark
                    ? 'border-[#252D3C] bg-[#0F1218] hover:bg-white/[0.06] text-zinc-200'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700'
              }`}
            >
              {assignedIcon ? (
                <CharmIcon icon={assignedIcon} size={11} color={sw.bar} />
              ) : (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: sw.bar }}
                />
              )}
              <span className="max-w-24 truncate">{val}</span>
            </button>

            {isEditingThis && (
              <div
                className={`absolute right-0 mt-1.5 w-64 rounded-xl border p-3 z-50 ${popoverCls}`}
              >
                <ColorValueEditor
                  field={field}
                  value={val}
                  assignedColor={assigned}
                  assignedIcon={assignedIcon}
                  hasColorOverride={Boolean(colorOverrides[val])}
                  palette={palette}
                  theme={theme}
                  isDark={isDark}
                  onSetColor={(nextColor) => onSetFieldValueColor(field, val, nextColor)}
                  onSetIcon={(nextIcon) => onSetFieldValueIcon(field, val, nextIcon)}
                  onOpenAll={() => openManager('dropdown', val)}
                  totalCount={values.length}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Overflow "+N more" trigger (or subtle pop-out manager button when <= 6 values) */}
      <div className="relative">
        {hasOverflow ? (
          <button
            type="button"
            onClick={() => {
              if (menuState === 'dropdown' || menuState === 'modal') {
                onMenuStateChange('none');
              } else {
                openManager('dropdown');
              }
            }}
            aria-label={`Show all ${values.length} ${field} colors`}
            title={`View and customize all ${values.length.toLocaleString()} ${field} values`}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer transition-colors tabular-nums ${
              menuState === 'dropdown' || menuState === 'modal'
                ? activeBtnCls
                : isDark
                  ? 'border-[#252D3C] bg-[#0F1218] hover:bg-white/[0.06] text-zinc-200'
                  : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700'
            }`}
          >
            <span>+{hiddenCount.toLocaleString()} more</span>
            <ChevronDown className="w-3 h-3 opacity-65" />
          </button>
        ) : (
          values.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (menuState === 'dropdown' || menuState === 'modal') {
                  onMenuStateChange('none');
                } else {
                  openManager('dropdown');
                }
              }}
              aria-label={`Manage all ${field} colors`}
              title={`Open color manager for all ${values.length} ${field} values`}
              className={`inline-flex items-center justify-center p-1 rounded-full border cursor-pointer transition-colors ${
                menuState === 'dropdown' || menuState === 'modal'
                  ? activeBtnCls
                  : isDark
                    ? 'border-[#252D3C] bg-[#0F1218] hover:bg-white/[0.06] text-zinc-300'
                    : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-600'
              }`}
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          )
        )}

        {/* Anchored Dropdown Manager */}
        {menuState === 'dropdown' && (
          <div
            role="region"
            aria-label={`${field} color manager`}
            className={`absolute right-0 mt-1.5 w-[520px] max-w-[calc(100vw-2rem)] rounded-xl border z-50 overflow-hidden ${popoverCls}`}
          >
            {renderManagerContent(false)}
          </div>
        )}
      </div>

      {/* Pop-out Modal Window (portaled to document.body to escape toolbar stacking context) */}
      {menuState === 'modal' &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                onMenuStateChange('none');
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`${field} color manager`}
              className={`w-full max-w-3xl h-[min(78vh,640px)] rounded-2xl border overflow-hidden flex flex-col ${popoverCls}`}
            >
              {renderManagerContent(true)}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
