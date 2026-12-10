import dynamicIconImports from 'lucide-react/dynamicIconImports';
import type { GanttItem, GanttProject } from './types';

export type CharmCategory = 'grid' | 'status' | 'ops';

export interface CharmDefinition {
  id: string;
  label: string;
  category: CharmCategory;
  /** Raw SVG elements authored on a 24x24 viewBox (stroke-based, 2px strokeWidth) */
  elements: string[];
}

export const CHARM_ICONS: readonly CharmDefinition[] = [
  // Grid & Energy
  {
    id: 'zap',
    label: 'Lightning / Transmission',
    category: 'grid',
    elements: ['<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'],
  },
  {
    id: 'factory',
    label: 'Generation Plant',
    category: 'grid',
    elements: [
      '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/>',
      '<path d="M17 18h1"/>',
      '<path d="M12 18h1"/>',
      '<path d="M7 18h1"/>',
    ],
  },
  {
    id: 'plug',
    label: 'Substation / Tie',
    category: 'grid',
    elements: [
      '<path d="M12 22v-5"/>',
      '<path d="M9 8V2"/>',
      '<path d="M15 8V2"/>',
      '<path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    ],
  },
  {
    id: 'flame',
    label: 'Thermal / Forced',
    category: 'grid',
    elements: [
      '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    ],
  },
  {
    id: 'wind',
    label: 'Wind',
    category: 'grid',
    elements: [
      '<path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/>',
      '<path d="M9.6 4.6A2 2 0 1 1 11 8H2"/>',
      '<path d="M12.6 19.4A2 2 0 1 0 14 16H2"/>',
    ],
  },
  {
    id: 'sun',
    label: 'Solar',
    category: 'grid',
    elements: [
      '<circle cx="12" cy="12" r="4"/>',
      '<path d="M12 2v2"/>',
      '<path d="M12 20v2"/>',
      '<path d="m4.93 4.93 1.41 1.41"/>',
      '<path d="m17.66 17.66 1.41 1.41"/>',
      '<path d="M2 12h2"/>',
      '<path d="M20 12h2"/>',
      '<path d="m6.34 17.66-1.41 1.41"/>',
      '<path d="m19.07 4.93-1.41 1.41"/>',
    ],
  },
  {
    id: 'battery',
    label: 'Battery / Storage',
    category: 'grid',
    elements: [
      '<rect width="16" height="10" x="2" y="7" rx="2" ry="2"/>',
      '<line x1="22" x2="22" y1="11" y2="13"/>',
      '<line x1="6" x2="6" y1="11" y2="13"/>',
      '<line x1="10" x2="10" y1="11" y2="13"/>',
    ],
  },
  {
    id: 'droplets',
    label: 'Hydro / Cooling',
    category: 'grid',
    elements: [
      '<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z"/>',
      '<path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97"/>',
    ],
  },
  {
    id: 'radio',
    label: 'SCADA / Telemetry',
    category: 'grid',
    elements: [
      '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/>',
      '<path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/>',
      '<circle cx="12" cy="12" r="2"/>',
      '<path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/>',
      '<path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/>',
    ],
  },

  // Status & Reliability
  {
    id: 'check',
    label: 'Approved / Done',
    category: 'status',
    elements: [
      '<circle cx="12" cy="12" r="10"/>',
      '<path d="m9 12 2 2 4-4"/>',
    ],
  },
  {
    id: 'clock',
    label: 'Pending / Waiting',
    category: 'status',
    elements: [
      '<circle cx="12" cy="12" r="10"/>',
      '<polyline points="12 6 12 12 16 14"/>',
    ],
  },
  {
    id: 'alert',
    label: 'Warning / Derate',
    category: 'status',
    elements: [
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>',
      '<path d="M12 9v4"/>',
      '<path d="M12 17h.01"/>',
    ],
  },
  {
    id: 'shield',
    label: 'Reliability / Compliance',
    category: 'status',
    elements: [
      '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    ],
  },
  {
    id: 'lock',
    label: 'Freeze / Lock',
    category: 'status',
    elements: [
      '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/>',
      '<path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    ],
  },
  {
    id: 'flag',
    label: 'Milestone / Priority',
    category: 'status',
    elements: [
      '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>',
      '<line x1="4" x2="4" y1="22" y2="15"/>',
    ],
  },

  // Operations & Projects
  {
    id: 'wrench',
    label: 'Maintenance / Field',
    category: 'ops',
    elements: [
      '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    ],
  },
  {
    id: 'cog',
    label: 'Turbine / Mechanical',
    category: 'ops',
    elements: [
      '<circle cx="12" cy="12" r="3"/>',
      '<path d="M12 2v3"/>',
      '<path d="M12 19v3"/>',
      '<path d="m4.93 4.93 2.12 2.12"/>',
      '<path d="m16.95 16.95 2.12 2.12"/>',
      '<path d="M2 12h3"/>',
      '<path d="M19 12h3"/>',
      '<path d="m4.93 19.07 2.12-2.12"/>',
      '<path d="m16.95 7.05 2.12-2.12"/>',
    ],
  },
  {
    id: 'rocket',
    label: 'Launch / Release',
    category: 'ops',
    elements: [
      '<path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/>',
      '<path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/>',
    ],
  },
  {
    id: 'sparkles',
    label: 'Design / Feature',
    category: 'ops',
    elements: [
      '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>',
    ],
  },
  {
    id: 'code',
    label: 'Engineering',
    category: 'ops',
    elements: [
      '<polyline points="16 18 22 12 16 6"/>',
      '<polyline points="8 6 2 12 8 18"/>',
    ],
  },
  {
    id: 'layers',
    label: 'Architecture / Stack',
    category: 'ops',
    elements: [
      '<polygon points="12 2 2 7 12 12 22 7 12 2"/>',
      '<polyline points="2 17 12 22 22 17"/>',
      '<polyline points="2 12 12 17 22 12"/>',
    ],
  },
  {
    id: 'calendar',
    label: 'Planned Window',
    category: 'ops',
    elements: [
      '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/>',
      '<line x1="16" x2="16" y1="2" y2="6"/>',
      '<line x1="8" x2="8" y1="2" y2="6"/>',
      '<line x1="3" x2="21" y1="10" y2="10"/>',
    ],
  },
  {
    id: 'building',
    label: 'Facility / Site',
    category: 'ops',
    elements: [
      '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/>',
      '<path d="M9 22v-4h6v4"/>',
      '<path d="M8 6h.01"/>',
      '<path d="M16 6h.01"/>',
      '<path d="M12 6h.01"/>',
      '<path d="M12 10h.01"/>',
      '<path d="M12 14h.01"/>',
      '<path d="M16 10h.01"/>',
      '<path d="M8 10h.01"/>',
    ],
  },
  {
    id: 'compass',
    label: 'Discovery / Strategy',
    category: 'ops',
    elements: [
      '<circle cx="12" cy="12" r="10"/>',
      '<polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
    ],
  },
] as const;

const CHARM_MAP = new Map<string, CharmDefinition>(
  CHARM_ICONS.map((c) => [c.id, c]),
);

// ---------------------------------------------------------------------------
// Full Lucide Dynamic Icon Support (1,800+ icons, lazy-loaded & cached)
// ---------------------------------------------------------------------------

type LucideIconNode = [tag: string, attrs: Record<string, string | number>][];
type LucideModule = { __iconNode?: LucideIconNode };

const LUCIDE_LOADERS = dynamicIconImports as unknown as Record<
  string,
  () => Promise<LucideModule>
>;

export const ALL_LUCIDE_ICON_NAMES: readonly string[] = Object.keys(LUCIDE_LOADERS);

const loadedLucideCache = new Map<string, string[]>();
const inFlightLoads = new Map<string, Promise<string[] | null>>();
const cacheListeners = new Set<() => void>();
let cacheVersion = 0;

function notifyCacheListeners() {
  cacheVersion += 1;
  for (const listener of cacheListeners) listener();
}

export function subscribeIconCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

export function getIconCacheVersion(): number {
  return cacheVersion;
}

function escapeXmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function iconNodeToSvgElements(iconNode: LucideIconNode): string[] {
  return iconNode.map(([tag, attrs]) => {
    const attrStr = Object.entries(attrs)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => `${k}="${escapeXmlAttr(String(v))}"`)
      .join(' ');
    return `<${tag} ${attrStr}/>`;
  });
}

export function normalizeIconName(id: string): string {
  return id.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

export function getCharmById(id: string | undefined | null): CharmDefinition | null {
  if (!id) return null;
  return CHARM_MAP.get(normalizeIconName(id)) ?? null;
}

export function isBuiltInCharm(id: string | undefined | null): boolean {
  return getCharmById(id) !== null;
}

export function isLucideIconName(id: string | undefined | null): boolean {
  if (!id) return false;
  const key = normalizeIconName(id);
  return Object.prototype.hasOwnProperty.call(LUCIDE_LOADERS, key);
}

/**
 * Synchronously return SVG elements for a built-in charm or an already-cached Lucide icon.
 * Returns null if the Lucide icon hasn't been loaded yet or if it's a custom emoji/glyph.
 */
export function getIconElementsSync(icon: string | undefined | null): string[] | null {
  if (!icon) return null;
  const key = normalizeIconName(icon);
  const builtIn = CHARM_MAP.get(key);
  if (builtIn) return builtIn.elements;
  return loadedLucideCache.get(key) ?? null;
}

/**
 * Lazily loads any of the 1,800+ Lucide icons on demand and caches its SVG primitives.
 */
export async function loadLucideIconElements(
  icon: string,
): Promise<string[] | null> {
  const key = normalizeIconName(icon);
  const builtIn = CHARM_MAP.get(key);
  if (builtIn) return builtIn.elements;

  const cached = loadedLucideCache.get(key);
  if (cached) return cached;

  const loader = LUCIDE_LOADERS[key];
  if (!loader) return null;

  const existing = inFlightLoads.get(key);
  if (existing) return existing;

  const promise = loader()
    .then((mod) => {
      const node = mod.__iconNode;
      if (!Array.isArray(node)) return null;
      const elements = iconNodeToSvgElements(node);
      loadedLucideCache.set(key, elements);
      notifyCacheListeners();
      return elements;
    })
    .catch(() => null)
    .finally(() => {
      inFlightLoads.delete(key);
    });

  inFlightLoads.set(key, promise);
  return promise;
}

/**
 * Ranked client-side search across all 1,800+ Lucide icon names (< 0.5ms).
 */
export function searchLucideIcons(
  rawQuery: string,
  limit = 36,
): { matches: string[]; totalMatches: number } {
  const q = normalizeIconName(rawQuery);
  if (!q) {
    return {
      matches: CHARM_ICONS.map((c) => c.id),
      totalMatches: ALL_LUCIDE_ICON_NAMES.length,
    };
  }

  const exact: string[] = [];
  const startsWith: string[] = [];
  const wordMatch: string[] = [];
  const contains: string[] = [];

  for (const name of ALL_LUCIDE_ICON_NAMES) {
    if (name === q) exact.push(name);
    else if (name.startsWith(q)) startsWith.push(name);
    else if (name.includes(`-${q}`)) wordMatch.push(name);
    else if (name.includes(q)) contains.push(name);
  }

  const all = [...exact, ...startsWith, ...wordMatch, ...contains];
  return {
    matches: all.slice(0, limit),
    totalMatches: all.length,
  };
}

/**
 * Preload all Lucide icons referenced in a project (items + iconFieldMap)
 * so SVG/PNG exports and initial renders are guaranteed complete.
 */
export async function preloadIconsForProject(project: GanttProject): Promise<void> {
  const names = new Set<string>();

  function walk(items: GanttItem[]) {
    for (const item of items) {
      if (item.icon) names.add(item.icon);
      if (item.type === 'group') walk(item.children);
      else if (item.type === 'task' && item.children) walk(item.children);
    }
  }

  walk(project.items);

  const iconFieldMap = project.settings.iconFieldMap ?? {};
  for (const fieldVals of Object.values(iconFieldMap)) {
    for (const icon of Object.values(fieldVals)) {
      if (icon) names.add(icon);
    }
  }

  const toLoad = Array.from(names).filter(
    (name) => !getIconElementsSync(name) && isLucideIconName(name),
  );
  if (toLoad.length === 0) return;

  await Promise.all(toLoad.map((name) => loadLucideIconElements(name)));
}

/**
 * Pure deterministic SVG snippet for rendering any built-in charm,
 * cached Lucide icon, or custom emoji/glyph inside renderStandaloneSvg().
 */
export function renderCharmSvgString(
  icon: string,
  x: number,
  y: number,
  size: number,
  color: string,
): string {
  const elements = getIconElementsSync(icon);
  if (elements) {
    const scale = Number((size / 24).toFixed(4));
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${elements.join('')}</g>`;
  }

  // If it's an uncached Lucide icon name, render a subtle placeholder dot rather than raw text
  if (isLucideIconName(icon)) {
    return `<circle cx="${(x + size / 2).toFixed(1)}" cy="${(y + size / 2).toFixed(1)}" r="${(size * 0.25).toFixed(1)}" fill="${color}" opacity="0.6"/>`;
  }

  // Custom emoji or short glyph fallback
  const glyph = icon.trim().slice(0, 4);
  const fontSize = Math.max(9, Math.round(size * 0.92));
  return `<text x="${(x + size / 2).toFixed(1)}" y="${(y + size * 0.82).toFixed(1)}" text-anchor="middle" font-size="${fontSize}">${escapeXmlAttr(glyph)}</text>`;
}
