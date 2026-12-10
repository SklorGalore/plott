import { z } from 'zod';
import { epochDayToIso, isValidIsoDate, parseIsoToEpochDay } from './dates';
import { createItemId } from './tree';
import {
  DEFAULT_SETTINGS,
  isColorToken,
  normalizeHexColor,
  type GanttItem,
  type GanttProject,
  type ItemColor,
} from './types';

function coerceDateValue(val: unknown): unknown {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const epochDay = Math.floor(
      Date.UTC(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate()) / 86_400_000,
    );
    return epochDayToIso(epochDay);
  }
  return val;
}

const isoDateSchema = z.preprocess(
  coerceDateValue,
  z
    .string()
    .trim()
    .refine(isValidIsoDate, { message: 'Must be a valid ISO date (YYYY-MM-DD)' }),
);

const itemColorSchema = z
  .string()
  .trim()
  .transform((val, ctx): ItemColor => {
    const lower = val.toLowerCase();
    if (isColorToken(lower)) return lower;
    const hex = normalizeHexColor(val);
    if (hex) return hex;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid color "${val}". Use a palette token (e.g. indigo, teal) or hex color (#RRGGBB).`,
    });
    return z.NEVER;
  });

const metaValueSchema = z
  .union([z.string(), z.number(), z.boolean()])
  .transform((v) => String(v).trim());

const itemMetaSchema = z
  .record(z.string(), metaValueSchema)
  .optional()
  .transform((rec) => {
    if (!rec) return undefined;
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(rec)) {
      const key = k.trim();
      if (key && v !== '') cleaned[key] = v;
    }
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
  });

const dependsOnSchema = z.array(z.string().trim().min(1)).optional();

const settingsSchema = z
  .object({
    theme: z.enum(['light', 'dark']).optional(),
    palette: z.enum(['editorial', 'nordic', 'monochrome', 'studio']).optional(),
    zoom: z.enum(['day', 'week', 'month', 'quarter']).optional(),
    density: z.enum(['comfortable', 'compact']).optional(),
    showWeekends: z.boolean().optional(),
    showToday: z.boolean().optional(),
    showProgress: z.boolean().optional(),
    showAssignees: z.boolean().optional(),
    showDependencies: z.boolean().optional(),
    showLegend: z.boolean().optional(),
    visibleColumns: z.array(z.string().trim().min(1)).optional(),
    colorByField: z.string().trim().min(1).nullable().optional(),
    colorFieldMap: z.record(z.string(), z.record(z.string(), itemColorSchema)).optional(),
    iconFieldMap: z.record(z.string(), z.record(z.string(), z.string().trim().min(1))).optional(),
  })
  .optional()
  .transform((val) => ({
    ...DEFAULT_SETTINGS,
    ...(val ?? {}),
    visibleColumns: val?.visibleColumns ?? DEFAULT_SETTINGS.visibleColumns,
    colorByField: val?.colorByField ?? DEFAULT_SETTINGS.colorByField,
    colorFieldMap: val?.colorFieldMap ?? DEFAULT_SETTINGS.colorFieldMap,
    iconFieldMap: val?.iconFieldMap ?? DEFAULT_SETTINGS.iconFieldMap,
  }));

const rawMilestoneSchema = z.object({
  id: z.string().min(1).optional(),
  type: z.literal('milestone'),
  name: z.string().min(1, 'Milestone name is required'),
  date: isoDateSchema,
  color: itemColorSchema.optional(),
  icon: z.string().trim().min(1).optional(),
  assignee: z.string().optional(),
  notes: z.string().optional(),
  meta: itemMetaSchema,
  dependsOn: dependsOnSchema,
});

const rawItemSchema: z.ZodType<GanttItem> = z.lazy(() =>
  z
    .discriminatedUnion('type', [
      z.object({
        id: z.string().min(1).optional(),
        type: z.literal('group'),
        name: z.string().min(1, 'Group name is required'),
        color: itemColorSchema.optional(),
        icon: z.string().trim().min(1).optional(),
        meta: itemMetaSchema,
        collapsed: z.boolean().optional(),
        children: z.array(rawItemSchema).default([]),
      }),
      z.object({
        id: z.string().min(1).optional(),
        type: z.literal('task'),
        name: z.string().min(1, 'Task name is required'),
        start: isoDateSchema,
        end: isoDateSchema,
        progress: z.number().min(0).max(100).optional(),
        color: itemColorSchema.optional(),
        icon: z.string().trim().min(1).optional(),
        assignee: z.string().optional(),
        notes: z.string().optional(),
        meta: itemMetaSchema,
        dependsOn: dependsOnSchema,
        collapsed: z.boolean().optional(),
        children: z.array(rawItemSchema).optional(),
      }),
      rawMilestoneSchema,
    ])
    .superRefine((item, ctx) => {
      if (item.type === 'task') {
        const s = parseIsoToEpochDay(item.start);
        const e = parseIsoToEpochDay(item.end);
        if (s !== null && e !== null && e < s) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['end'],
            message: `End date (${item.end}) must be on or after start date (${item.start})`,
          });
        }
      }
    }),
) as unknown as z.ZodType<GanttItem>;

const rawProjectSchema = z.object({
  title: z.string().min(1, 'Project title is required'),
  subtitle: z.string().optional(),
  settings: settingsSchema,
  items: z.array(rawItemSchema).default([]),
});

function ensureUniqueIds(items: GanttItem[], seen: Set<string>): GanttItem[] {
  return items.map((item) => {
    let id = item.id && item.id.trim().length > 0 ? item.id.trim() : createItemId(item.type);
    while (seen.has(id)) {
      id = createItemId(item.type);
    }
    seen.add(id);

    if (item.type === 'group') {
      return {
        ...item,
        id,
        children: ensureUniqueIds(item.children ?? [], seen),
      };
    }
    if (item.type === 'task') {
      return {
        ...item,
        id,
        children: item.children ? ensureUniqueIds(item.children, seen) : undefined,
      };
    }
    return { ...item, id };
  });
}

export type ValidationResult =
  | { ok: true; project: GanttProject }
  | { ok: false; error: string };

export function validateProjectData(input: unknown): ValidationResult {
  const parsed = rawProjectSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const pathStr = first.path.length > 0 ? `${first.path.join('.')}: ` : '';
    return {
      ok: false,
      error: `${pathStr}${first.message}`,
    };
  }

  const seen = new Set<string>();
  const project: GanttProject = {
    title: parsed.data.title,
    subtitle: parsed.data.subtitle,
    settings: parsed.data.settings,
    items: ensureUniqueIds(parsed.data.items, seen),
  };

  return { ok: true, project };
}
