import { describe, expect, it } from 'vitest';
import {
  exportToJson,
  exportToYaml,
  parseFromJson,
  parseFromYaml,
  parseProjectAuto,
} from '@/core/serialization';
import { createDefaultProject } from '@/core/templates';

describe('serialization (YAML & JSON)', () => {
  it('round-trips a full project cleanly through YAML and JSON', () => {
    const project = createDefaultProject();

    const yamlText = exportToYaml(project);
    const fromYaml = parseFromYaml(yamlText);
    expect(fromYaml.ok).toBe(true);
    if (fromYaml.ok) {
      expect(fromYaml.project.title).toBe(project.title);
      expect(fromYaml.project.items).toHaveLength(project.items.length);
      expect(fromYaml.project.settings).toEqual(project.settings);
    }

    const jsonText = exportToJson(project);
    const fromJson = parseFromJson(jsonText);
    expect(fromJson.ok).toBe(true);
    if (fromJson.ok) {
      expect(fromJson.project.title).toBe(project.title);
      expect(fromJson.project.items).toHaveLength(project.items.length);
    }
  });

  it('auto-generates unique IDs for hand-written minimal YAML', () => {
    const minimalYaml = `
title: Minimal Launch
items:
  - type: group
    name: Build
    children:
      - type: task
        name: Ship MVP
        start: 2026-05-01
        end: 2026-05-10
      - type: milestone
        name: Go Live
        date: 2026-05-12
`;
    const res = parseProjectAuto(minimalYaml, 'roadmap.yaml');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.project.items[0].id).toBeTruthy();
      expect(res.project.settings.theme).toBe('light');
    }
  });

  it('rejects tasks where end date precedes start date', () => {
    const badYaml = `
title: Bad Dates
items:
  - type: task
    name: Backwards Task
    start: 2026-05-15
    end: 2026-05-10
`;
    const res = parseFromYaml(badYaml);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('End date');
    }
  });
});
