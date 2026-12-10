import {
  isColorToken,
  normalizeHexColor,
  type ColorToken,
  type ItemColor,
  type PaletteId,
  type ThemeMode,
} from './types';

export interface ColorSwatch {
  label: string;
  bar: string;
  progress: string;
  border: string;
  textOnBar: string;
  softBg: string;
  softText: string;
  summaryFill: string;
}

export interface PaletteDefinition {
  id: PaletteId;
  name: string;
  description: string;
  colors: Record<ColorToken, ColorSwatch>;
}

export interface ThemeTokens {
  mode: ThemeMode;
  canvasBg: string;
  cardBg: string;
  cardBorder: string;
  headerBg: string;
  sidebarBg: string;
  rowAltBg: string;
  rowHoverBg: string;
  rowSelectedBg: string;
  weekendBg: string;
  gridLine: string;
  gridMajorLine: string;
  divider: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  todayLine: string;
  todayBadgeBg: string;
  todayBadgeText: string;
  milestoneHalo: string;
  dependencyLine: string;
  dependencyLineActive: string;
}

export const THEME_TOKENS: Record<ThemeMode, ThemeTokens> = {
  light: {
    mode: 'light',
    canvasBg: '#F6F7F9',
    cardBg: '#FFFFFF',
    cardBorder: '#E5E7EB',
    headerBg: '#FAFBFD',
    sidebarBg: '#FFFFFF',
    rowAltBg: '#FAFBFD',
    rowHoverBg: '#F3F4F8',
    rowSelectedBg: '#EEF2FF',
    weekendBg: '#F5F6F9',
    gridLine: '#EEF0F4',
    gridMajorLine: '#E2E6EE',
    divider: '#E5E7EB',
    textPrimary: '#111827',
    textSecondary: '#4B5563',
    textMuted: '#8B95A5',
    todayLine: '#E11D48',
    todayBadgeBg: '#FFE4E6',
    todayBadgeText: '#BE123C',
    milestoneHalo: '#FFFFFF',
    dependencyLine: '#94A3B8',
    dependencyLineActive: '#4F46E5',
  },
  dark: {
    mode: 'dark',
    canvasBg: '#090B0E',
    cardBg: '#0F1218',
    cardBorder: '#1F2530',
    headerBg: '#131720',
    sidebarBg: '#0F1218',
    rowAltBg: '#12161E',
    rowHoverBg: '#171C26',
    rowSelectedBg: '#1C2338',
    weekendBg: '#141821',
    gridLine: '#1A202B',
    gridMajorLine: '#252D3C',
    divider: '#1F2530',
    textPrimary: '#F3F4F6',
    textSecondary: '#A8B1C2',
    textMuted: '#697386',
    todayLine: '#FB7185',
    todayBadgeBg: '#4C1D2A',
    todayBadgeText: '#FDA4AF',
    milestoneHalo: '#0F1218',
    dependencyLine: '#526075',
    dependencyLineActive: '#818CF8',
  },
};

const EDITORIAL_LIGHT: Record<ColorToken, ColorSwatch> = {
  indigo: {
    label: 'Indigo',
    bar: '#6366F1',
    progress: '#4338CA',
    border: '#4F46E5',
    textOnBar: '#FFFFFF',
    softBg: '#EEF2FF',
    softText: '#3730A3',
    summaryFill: '#4F46E5',
  },
  teal: {
    label: 'Teal',
    bar: '#0D9488',
    progress: '#0F766E',
    border: '#0F766E',
    textOnBar: '#FFFFFF',
    softBg: '#F0FDFA',
    softText: '#115E59',
    summaryFill: '#0F766E',
  },
  amber: {
    label: 'Amber',
    bar: '#D97706',
    progress: '#B45309',
    border: '#B45309',
    textOnBar: '#FFFFFF',
    softBg: '#FFFBEB',
    softText: '#92400E',
    summaryFill: '#B45309',
  },
  rose: {
    label: 'Rose',
    bar: '#E11D48',
    progress: '#BE123C',
    border: '#BE123C',
    textOnBar: '#FFFFFF',
    softBg: '#FFF1F2',
    softText: '#9F1239',
    summaryFill: '#BE123C',
  },
  violet: {
    label: 'Violet',
    bar: '#7C3AED',
    progress: '#6D28D9',
    border: '#6D28D9',
    textOnBar: '#FFFFFF',
    softBg: '#F5F3FF',
    softText: '#5B21B6',
    summaryFill: '#6D28D9',
  },
  emerald: {
    label: 'Emerald',
    bar: '#059669',
    progress: '#047857',
    border: '#047857',
    textOnBar: '#FFFFFF',
    softBg: '#ECFDF5',
    softText: '#065F46',
    summaryFill: '#047857',
  },
  coral: {
    label: 'Coral',
    bar: '#EA580C',
    progress: '#C2410C',
    border: '#C2410C',
    textOnBar: '#FFFFFF',
    softBg: '#FFF7ED',
    softText: '#9A3412',
    summaryFill: '#C2410C',
  },
  slate: {
    label: 'Slate',
    bar: '#475569',
    progress: '#334155',
    border: '#334155',
    textOnBar: '#FFFFFF',
    softBg: '#F1F5F9',
    softText: '#1E293B',
    summaryFill: '#334155',
  },
};

const NORDIC_COLORS: Record<ColorToken, ColorSwatch> = {
  indigo: {
    label: 'Fjord',
    bar: '#3B6E8C',
    progress: '#2B536B',
    border: '#2B536B',
    textOnBar: '#FFFFFF',
    softBg: '#EDF4F8',
    softText: '#234559',
    summaryFill: '#2B536B',
  },
  teal: {
    label: 'Pine',
    bar: '#3D7A6E',
    progress: '#2D5E55',
    border: '#2D5E55',
    textOnBar: '#FFFFFF',
    softBg: '#EDF6F4',
    softText: '#234C44',
    summaryFill: '#2D5E55',
  },
  amber: {
    label: 'Ochre',
    bar: '#C98A3A',
    progress: '#A66F28',
    border: '#A66F28',
    textOnBar: '#FFFFFF',
    softBg: '#FAF3E8',
    softText: '#7D531C',
    summaryFill: '#A66F28',
  },
  rose: {
    label: 'Berry',
    bar: '#B84A5E',
    progress: '#943748',
    border: '#943748',
    textOnBar: '#FFFFFF',
    softBg: '#F9ECEF',
    softText: '#782B3A',
    summaryFill: '#943748',
  },
  violet: {
    label: 'Plum',
    bar: '#6D597A',
    progress: '#544360',
    border: '#544360',
    textOnBar: '#FFFFFF',
    softBg: '#F2EFF5',
    softText: '#43354D',
    summaryFill: '#544360',
  },
  emerald: {
    label: 'Sage',
    bar: '#5E8C6A',
    progress: '#476E51',
    border: '#476E51',
    textOnBar: '#FFFFFF',
    softBg: '#EFF6F1',
    softText: '#385740',
    summaryFill: '#476E51',
  },
  coral: {
    label: 'Terracotta',
    bar: '#C86D51',
    progress: '#A5533A',
    border: '#A5533A',
    textOnBar: '#FFFFFF',
    softBg: '#FAF0EC',
    softText: '#82402C',
    summaryFill: '#A5533A',
  },
  slate: {
    label: 'Granite',
    bar: '#64748B',
    progress: '#475569',
    border: '#475569',
    textOnBar: '#FFFFFF',
    softBg: '#F1F5F9',
    softText: '#334155',
    summaryFill: '#475569',
  },
};

const MONOCHROME_COLORS: Record<ColorToken, ColorSwatch> = {
  indigo: {
    label: 'Obsidian',
    bar: '#27272A',
    progress: '#18181B',
    border: '#18181B',
    textOnBar: '#FFFFFF',
    softBg: '#F4F4F5',
    softText: '#18181B',
    summaryFill: '#18181B',
  },
  teal: {
    label: 'Graphite',
    bar: '#3F3F46',
    progress: '#27272A',
    border: '#27272A',
    textOnBar: '#FFFFFF',
    softBg: '#F4F4F5',
    softText: '#27272A',
    summaryFill: '#27272A',
  },
  amber: {
    label: 'Stone',
    bar: '#57534E',
    progress: '#44403C',
    border: '#44403C',
    textOnBar: '#FFFFFF',
    softBg: '#F5F5F4',
    softText: '#292524',
    summaryFill: '#44403C',
  },
  rose: {
    label: 'Crimson Accent',
    bar: '#E11D48',
    progress: '#BE123C',
    border: '#BE123C',
    textOnBar: '#FFFFFF',
    softBg: '#FFF1F2',
    softText: '#9F1239',
    summaryFill: '#BE123C',
  },
  violet: {
    label: 'Pewter',
    bar: '#52525B',
    progress: '#3F3F46',
    border: '#3F3F46',
    textOnBar: '#FFFFFF',
    softBg: '#F4F4F5',
    softText: '#3F3F46',
    summaryFill: '#3F3F46',
  },
  emerald: {
    label: 'Ash',
    bar: '#71717A',
    progress: '#52525B',
    border: '#52525B',
    textOnBar: '#FFFFFF',
    softBg: '#F4F4F5',
    softText: '#3F3F46',
    summaryFill: '#52525B',
  },
  coral: {
    label: 'Warm Gray',
    bar: '#78716C',
    progress: '#57534E',
    border: '#57534E',
    textOnBar: '#FFFFFF',
    softBg: '#F5F5F4',
    softText: '#44403C',
    summaryFill: '#57534E',
  },
  slate: {
    label: 'Steel',
    bar: '#64748B',
    progress: '#475569',
    border: '#475569',
    textOnBar: '#FFFFFF',
    softBg: '#F1F5F9',
    softText: '#334155',
    summaryFill: '#475569',
  },
};

const STUDIO_COLORS: Record<ColorToken, ColorSwatch> = {
  indigo: {
    label: 'Electric Blue',
    bar: '#2563EB',
    progress: '#1D4ED8',
    border: '#1D4ED8',
    textOnBar: '#FFFFFF',
    softBg: '#EFF6FF',
    softText: '#1E40AF',
    summaryFill: '#1D4ED8',
  },
  teal: {
    label: 'Cyan',
    bar: '#0891B2',
    progress: '#0E7490',
    border: '#0E7490',
    textOnBar: '#FFFFFF',
    softBg: '#ECFEFF',
    softText: '#155E75',
    summaryFill: '#0E7490',
  },
  amber: {
    label: 'Gold',
    bar: '#EAB308',
    progress: '#CA8A04',
    border: '#CA8A04',
    textOnBar: '#111827',
    softBg: '#FEFCE8',
    softText: '#854D0E',
    summaryFill: '#CA8A04',
  },
  rose: {
    label: 'Magenta',
    bar: '#EC4899',
    progress: '#DB2777',
    border: '#DB2777',
    textOnBar: '#FFFFFF',
    softBg: '#FDF2F8',
    softText: '#9D174D',
    summaryFill: '#DB2777',
  },
  violet: {
    label: 'Iris',
    bar: '#8B5CF6',
    progress: '#7C3AED',
    border: '#7C3AED',
    textOnBar: '#FFFFFF',
    softBg: '#F5F3FF',
    softText: '#5B21B6',
    summaryFill: '#7C3AED',
  },
  emerald: {
    label: 'Mint',
    bar: '#10B981',
    progress: '#059669',
    border: '#059669',
    textOnBar: '#FFFFFF',
    softBg: '#ECFDF5',
    softText: '#065F46',
    summaryFill: '#059669',
  },
  coral: {
    label: 'Tangerine',
    bar: '#F97316',
    progress: '#EA580C',
    border: '#EA580C',
    textOnBar: '#FFFFFF',
    softBg: '#FFF7ED',
    softText: '#9A3412',
    summaryFill: '#EA580C',
  },
  slate: {
    label: 'Cool Slate',
    bar: '#475569',
    progress: '#334155',
    border: '#334155',
    textOnBar: '#FFFFFF',
    softBg: '#F1F5F9',
    softText: '#1E293B',
    summaryFill: '#334155',
  },
};

export const PALETTES: Record<PaletteId, PaletteDefinition> = {
  editorial: {
    id: 'editorial',
    name: 'Editorial',
    description: 'Balanced, refined tones inspired by Linear & Stripe',
    colors: EDITORIAL_LIGHT,
  },
  nordic: {
    id: 'nordic',
    name: 'Nordic',
    description: 'Calm, desaturated fjord, sage & terracotta hues',
    colors: NORDIC_COLORS,
  },
  monochrome: {
    id: 'monochrome',
    name: 'Monochrome Ink',
    description: 'Architectural charcoal & slate with crimson milestones',
    colors: MONOCHROME_COLORS,
  },
  studio: {
    id: 'studio',
    name: 'Studio',
    description: 'Crisp, high-contrast hues built for keynote slides',
    colors: STUDIO_COLORS,
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  ratio: number,
): [number, number, number] {
  return [
    a[0] + (b[0] - a[0]) * ratio,
    a[1] + (b[1] - a[1]) * ratio,
    a[2] + (b[2] - a[2]) * ratio,
  ];
}

/**
 * WCAG 2.1 relative luminance for automatic readable bar text contrast.
 */
export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Derive a complete, editorial-grade swatch from any arbitrary custom hex color.
 */
export function deriveSwatchFromHex(rawHex: string, mode: ThemeMode): ColorSwatch {
  const normalized = normalizeHexColor(rawHex) ?? '#6366F1';
  const rgb = hexToRgb(normalized);
  const lum = getRelativeLuminance(normalized);

  // Darken for progress/border; if color is already very dark, lighten slightly instead
  const isVeryDark = lum < 0.05;
  const progressRgb = isVeryDark
    ? mixRgb(rgb, [255, 255, 255], 0.22)
    : mixRgb(rgb, [0, 0, 0], 0.22);
  const borderRgb = isVeryDark
    ? mixRgb(rgb, [255, 255, 255], 0.16)
    : mixRgb(rgb, [0, 0, 0], 0.18);
  const summaryRgb = isVeryDark
    ? mixRgb(rgb, [255, 255, 255], 0.18)
    : mixRgb(rgb, [0, 0, 0], 0.14);

  const softBgRgb =
    mode === 'light'
      ? mixRgb(rgb, [255, 255, 255], 0.88)
      : mixRgb(rgb, [15, 18, 24], 0.78);
  const softTextRgb =
    mode === 'light'
      ? mixRgb(rgb, [0, 0, 0], 0.32)
      : mixRgb(rgb, [255, 255, 255], 0.72);

  // Choose black or white text with better WCAG contrast ratio
  const whiteContrast = (1.05) / (lum + 0.05);
  const darkContrast = (lum + 0.05) / (0.05);
  const textOnBar = darkContrast > whiteContrast && lum > 0.36 ? '#111827' : '#FFFFFF';

  return {
    label: normalized,
    bar: normalized,
    progress: rgbToHex(...progressRgb),
    border: rgbToHex(...borderRgb),
    textOnBar,
    softBg: rgbToHex(...softBgRgb),
    softText: rgbToHex(...softTextRgb),
    summaryFill: rgbToHex(...summaryRgb),
  };
}

export function getSwatch(
  paletteId: PaletteId,
  color: ItemColor,
  mode: ThemeMode,
): ColorSwatch {
  if (!isColorToken(color)) {
    return deriveSwatchFromHex(color, mode);
  }

  const base = PALETTES[paletteId].colors[color];
  if (mode === 'light') return base;
  // In dark mode, lift dark monochrome bars slightly so they stand out cleanly against obsidian
  if (paletteId === 'monochrome' && color !== 'rose') {
    const lifted: Record<ColorToken, { bar: string; progress: string }> = {
      indigo: { bar: '#A1A1AA', progress: '#D4D4D8' },
      teal: { bar: '#71717A', progress: '#A1A1AA' },
      amber: { bar: '#A8A29E', progress: '#D6D3D1' },
      rose: { bar: base.bar, progress: base.progress },
      violet: { bar: '#8B8B94', progress: '#B4B4BC' },
      emerald: { bar: '#64748B', progress: '#94A3B8' },
      coral: { bar: '#78716C', progress: '#A8A29E' },
      slate: { bar: '#94A3B8', progress: '#CBD5E1' },
    };
    return {
      ...base,
      bar: lifted[color].bar,
      progress: lifted[color].progress,
      border: lifted[color].progress,
      textOnBar: '#090B0E',
      softBg: '#1F242E',
      softText: '#E4E4E7',
      summaryFill: lifted[color].progress,
    };
  }
  return {
    ...base,
    softBg: '#1C2230',
    softText: '#E5E7EB',
  };
}
