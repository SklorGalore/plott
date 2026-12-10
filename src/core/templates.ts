import { addDays, todayIso } from './dates';
import { DEFAULT_SETTINGS, type GanttProject } from './types';

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  create: () => GanttProject;
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'product-launch',
    name: 'Product Launch Roadmap',
    description: 'Cross-functional discovery, build, beta & launch phases with dependencies',
    create: () => {
      const t0 = todayIso();
      return {
        title: 'Horizon v2.0 Product Launch',
        subtitle: 'Design, Engineering & Go-to-Market Execution Plan',
        settings: { ...DEFAULT_SETTINGS },
        items: [
          {
            id: 'grp-discovery',
            type: 'group',
            name: 'Phase 1 · Discovery & Design',
            color: 'indigo',
            children: [
              {
                id: 'task-research',
                type: 'task',
                name: 'Customer interviews & synthesis',
                start: addDays(t0, -14),
                end: addDays(t0, -5),
                progress: 100,
                assignee: 'Maya',
              },
              {
                id: 'task-design',
                type: 'task',
                name: 'Design system & interactive prototypes',
                start: addDays(t0, -8),
                end: addDays(t0, 3),
                progress: 80,
                assignee: 'Liam',
                children: [
                  {
                    id: 'sub-wireframes',
                    type: 'task',
                    name: 'Core workflow wireframes',
                    start: addDays(t0, -8),
                    end: addDays(t0, -2),
                    progress: 100,
                    assignee: 'Liam',
                  },
                  {
                    id: 'sub-polish',
                    type: 'task',
                    name: 'High-fidelity tokens & review',
                    start: addDays(t0, -1),
                    end: addDays(t0, 3),
                    progress: 65,
                    assignee: 'Liam',
                    dependsOn: ['sub-wireframes'],
                  },
                ],
              },
              {
                id: 'ms-design-signoff',
                type: 'milestone',
                name: 'Design Freeze & RFC Sign-off',
                date: addDays(t0, 5),
                color: 'rose',
                dependsOn: ['sub-polish'],
              },
            ],
          },
          {
            id: 'grp-engineering',
            type: 'group',
            name: 'Phase 2 · Core Engineering',
            color: 'teal',
            children: [
              {
                id: 'task-api',
                type: 'task',
                name: 'Realtime sync engine & API schema',
                start: addDays(t0, -1),
                end: addDays(t0, 14),
                progress: 45,
                assignee: 'Alex',
              },
              {
                id: 'task-ui',
                type: 'task',
                name: 'Canvas editor & vector export pipeline',
                start: addDays(t0, 6),
                end: addDays(t0, 21),
                progress: 20,
                assignee: 'Priya',
                dependsOn: ['ms-design-signoff'],
              },
              {
                id: 'task-perf',
                type: 'task',
                name: 'Performance profiling & accessibility pass',
                start: addDays(t0, 16),
                end: addDays(t0, 24),
                progress: 0,
                assignee: 'Noah',
                dependsOn: ['task-api'],
              },
              {
                id: 'ms-beta',
                type: 'milestone',
                name: 'Private Beta Cut',
                date: addDays(t0, 26),
                color: 'amber',
                dependsOn: ['task-ui', 'task-perf'],
              },
            ],
          },
          {
            id: 'grp-launch',
            type: 'group',
            name: 'Phase 3 · Beta & Launch',
            color: 'violet',
            children: [
              {
                id: 'task-beta-cohort',
                type: 'task',
                name: 'Design partner rollout & telemetry',
                start: addDays(t0, 27),
                end: addDays(t0, 36),
                progress: 0,
                assignee: 'Maya',
                dependsOn: ['ms-beta'],
              },
              {
                id: 'task-gtm',
                type: 'task',
                name: 'Launch film, docs & announcement post',
                start: addDays(t0, 29),
                end: addDays(t0, 38),
                progress: 0,
                assignee: 'Elena',
              },
              {
                id: 'ms-ga',
                type: 'milestone',
                name: 'General Availability Launch',
                date: addDays(t0, 40),
                color: 'rose',
                dependsOn: ['task-beta-cohort', 'task-gtm'],
              },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'engineering-sprint',
    name: 'Engineering Delivery Cycle',
    description: 'Compact 4-week platform & infrastructure delivery schedule',
    create: () => {
      const t0 = todayIso();
      return {
        title: 'Cycle 14 · Infrastructure & Search',
        subtitle: '4-Week Engineering Delivery Schedule',
        settings: {
          ...DEFAULT_SETTINGS,
          palette: 'nordic',
          zoom: 'day',
          density: 'compact',
        },
        items: [
          {
            id: 'grp-search',
            type: 'group',
            name: 'Semantic Search v2',
            color: 'indigo',
            children: [
              {
                id: 's-1',
                type: 'task',
                name: 'Index pipeline migration',
                start: addDays(t0, -4),
                end: addDays(t0, 2),
                progress: 85,
                assignee: 'Sora',
              },
              {
                id: 's-2',
                type: 'task',
                name: 'Hybrid ranking eval suite',
                start: addDays(t0, 3),
                end: addDays(t0, 8),
                progress: 30,
                assignee: 'Devon',
                dependsOn: ['s-1'],
              },
              {
                id: 's-ms',
                type: 'milestone',
                name: 'Shadow Traffic Complete',
                date: addDays(t0, 10),
                color: 'rose',
                dependsOn: ['s-2'],
              },
            ],
          },
          {
            id: 'grp-observability',
            type: 'group',
            name: 'Observability & Reliability',
            color: 'emerald',
            children: [
              {
                id: 'o-1',
                type: 'task',
                name: 'OpenTelemetry collector upgrade',
                start: addDays(t0, -2),
                end: addDays(t0, 5),
                progress: 50,
                assignee: 'Sam',
              },
              {
                id: 'o-2',
                type: 'task',
                name: 'SLO burn-rate alerting & runbooks',
                start: addDays(t0, 6),
                end: addDays(t0, 13),
                progress: 0,
                assignee: 'Sam',
                dependsOn: ['o-1'],
              },
            ],
          },
        ],
      };
    },
  },
  {
    id: 'blank',
    name: 'Blank Project',
    description: 'Clean minimal canvas with a single starter phase',
    create: () => {
      const t0 = todayIso();
      return {
        title: 'Untitled Roadmap',
        subtitle: 'Add phases, tasks, and milestones to get started',
        settings: { ...DEFAULT_SETTINGS },
        items: [
          {
            id: 'grp-1',
            type: 'group',
            name: 'Phase 1',
            color: 'indigo',
            children: [
              {
                id: 'task-1',
                type: 'task',
                name: 'Kickoff & scoping',
                start: t0,
                end: addDays(t0, 6),
                progress: 25,
              },
              {
                id: 'ms-1',
                type: 'milestone',
                name: 'Milestone 1',
                date: addDays(t0, 8),
                color: 'rose',
                dependsOn: ['task-1'],
              },
            ],
          },
        ],
      };
    },
  },
];

export function createDefaultProject(): GanttProject {
  return PROJECT_TEMPLATES[0].create();
}
