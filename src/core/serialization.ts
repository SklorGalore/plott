import yaml from 'js-yaml';
import { validateProjectData, type ValidationResult } from './schema';
import type { GanttItem, GanttProject } from './types';

function cleanMeta(meta?: Record<string, string>): Record<string, string> | undefined {
  if (!meta) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k.trim() && v.trim()) out[k.trim()] = v.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function stripEmptyFields(item: GanttItem): Record<string, unknown> {
  const cleanedMeta = cleanMeta(item.meta);

  if (item.type === 'group') {
    const out: Record<string, unknown> = {
      id: item.id,
      type: item.type,
      name: item.name,
    };
    if (item.color) out.color = item.color;
    if (item.icon && item.icon.trim()) out.icon = item.icon.trim();
    if (cleanedMeta) out.meta = cleanedMeta;
    if (item.collapsed) out.collapsed = true;
    out.children = item.children.map(stripEmptyFields);
    return out;
  }

  if (item.type === 'task') {
    const out: Record<string, unknown> = {
      id: item.id,
      type: item.type,
      name: item.name,
      start: item.start,
      end: item.end,
    };
    if (typeof item.progress === 'number' && item.progress > 0) {
      out.progress = Math.round(item.progress);
    }
    if (item.color) out.color = item.color;
    if (item.icon && item.icon.trim()) out.icon = item.icon.trim();
    if (item.assignee && item.assignee.trim()) out.assignee = item.assignee.trim();
    if (item.notes && item.notes.trim()) out.notes = item.notes.trim();
    if (cleanedMeta) out.meta = cleanedMeta;
    if (item.dependsOn && item.dependsOn.length > 0) out.dependsOn = [...item.dependsOn];
    if (item.collapsed) out.collapsed = true;
    if (item.children && item.children.length > 0) {
      out.children = item.children.map(stripEmptyFields);
    }
    return out;
  }

  const out: Record<string, unknown> = {
    id: item.id,
    type: item.type,
    name: item.name,
    date: item.date,
  };
  if (item.color) out.color = item.color;
  if (item.icon && item.icon.trim()) out.icon = item.icon.trim();
  if (item.assignee && item.assignee.trim()) out.assignee = item.assignee.trim();
  if (item.notes && item.notes.trim()) out.notes = item.notes.trim();
  if (cleanedMeta) out.meta = cleanedMeta;
  if (item.dependsOn && item.dependsOn.length > 0) out.dependsOn = [...item.dependsOn];
  return out;
}

function toCleanSerializable(project: GanttProject): Record<string, unknown> {
  const out: Record<string, unknown> = {
    title: project.title,
  };
  if (project.subtitle && project.subtitle.trim()) {
    out.subtitle = project.subtitle.trim();
  }
  out.settings = { ...project.settings };
  out.items = project.items.map(stripEmptyFields);
  return out;
}

export function exportToYaml(project: GanttProject): string {
  return yaml.dump(toCleanSerializable(project), {
    indent: 2,
    lineWidth: 100,
    noRefs: true,
    quotingType: '"',
    forceQuotes: false,
  });
}

export function exportToJson(project: GanttProject): string {
  return JSON.stringify(toCleanSerializable(project), null, 2);
}

export function parseFromYaml(source: string): ValidationResult {
  try {
    const loaded = yaml.load(source, { schema: yaml.JSON_SCHEMA });
    if (!loaded || typeof loaded !== 'object') {
      return { ok: false, error: 'YAML document must define a project object.' };
    }
    return validateProjectData(loaded);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse YAML.',
    };
  }
}

export function parseFromJson(source: string): ValidationResult {
  try {
    const loaded = JSON.parse(source);
    return validateProjectData(loaded);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to parse JSON.',
    };
  }
}

export function parseProjectAuto(source: string, filename?: string): ValidationResult {
  const trimmed = source.trim();
  if (!trimmed) {
    return { ok: false, error: 'File is empty.' };
  }
  const lower = filename?.toLowerCase() ?? '';
  if (lower.endsWith('.json') || trimmed.startsWith('{')) {
    return parseFromJson(trimmed);
  }
  return parseFromYaml(trimmed);
}
