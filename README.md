# plott

A local-first, editorial-grade web studio for creating beautiful, presentation-ready Gantt charts.

Built with **React 19**, **TypeScript**, **Tailwind CSS v4**, and a pure framework-free **SVG rendering engine** that guarantees pixel-exact parity between the interactive workspace and exported `.svg` / Retina `.png` files.

---

## Previews

### Editorial Light & Dark Modes
![Product Launch Roadmap — Light Mode](docs/images/product-launch-light.svg)

![Product Launch Roadmap — Dark Mode](docs/images/product-launch-dark.svg)

### Dense Schedules & PowerPoint 16:9 Multi-Slide Export
Supports arbitrary metadata columns, column sorting, multi-field filtering, value-based coloring, Lucide icon charms, and auto-paginated `1600 × 900` slides with sharp 90° corners:

![16:9 PowerPoint Multi-Slide Export Example](docs/images/grid-outages-slide.svg)

---

## Features

- **Interactive Visual Studio**:
  - Hierarchical **Phases / Groups**, **Tasks**, recursive **Subtasks**, and **Diamond Milestones** with automatic group summary brackets and progress roll-ups.
  - Direct timeline manipulation: drag bars and milestones to reschedule (day-snapping with a live date-range HUD), drag left/right edges to resize, and zoom across **Day**, **Week**, **Month**, and **Quarter** views.
  - 50-step **Undo / Redo** (`⌘Z` / `⌘⇧Z`) and automatic `localStorage` persistence — zero backend required.
- **Orthogonal Dependency Arrows**:
  - Finish-to-Start dependency connectors with smooth rounded-corner orthogonal routing that navigates cleanly around overlapping bars.
  - Cycle detection, automatic cleanup on delete, live drag re-routing, and **drag-to-connect** right-edge handles directly on the canvas.
- **Custom Metadata Columns, Sorting & Filtering**:
  - Attach any key-value fields (`Status`, `Priority`, `Team`, `Budget`, `Region`, etc.) via the Inspector, YAML/JSON, or CSV import.
  - Display any field as an aligned sidebar & export column, click column headers to **sort** (`asc` → `desc` → default, with smart numeric/unit parsing), and filter with live search + multi-select facets.
- **Editorial Themes, Value Coloring & Custom Hex**:
  - 4 curated palettes (**Editorial**, **Nordic**, **Monochrome Ink**, **Studio**) in **Light** and **Dark** modes, plus arbitrary **`#RRGGBB` custom hex colors** with automatic WCAG luminance contrast text and progress shading.
  - **Color by** any metadata field (or `Assignee`) with per-value color overrides and automatic semantic legends in exports.
- **Full Lucide Icon & Emoji Charms**:
  - 24 instant-load curated icons, searchable lazy-loaded access to **1,800+ Lucide icons**, and custom emoji/glyph support for both categories and metadata values — all rendered as crisp vectors in SVG/PNG exports.
- **PowerPoint 16:9, Report & Vector Exports**:
  - **PowerPoint 16:9 (`1600 × 900`)**: Auto-paginates large schedules into a multi-slide 16:9 deck with locked calendar axes & `Slide 1 / N` badges, or fits all rows cleanly onto 1 slide. Includes **Sharp corners (90°)** and **Timeline Bar Labels** (`Inside Only` / `Full` / `Hidden`) toggles.
  - **Report / Doc (`~1120px`)**, **Compact Banner (`~1280px`)**, and **Auto** presets.
  - Export standalone **`.svg`**, **1x / 2x / 3x Retina `.png`**, or copy SVG straight to clipboard for PowerPoint, Keynote, or Figma.
- **Portable YAML, JSON & CSV**:
  - Live-synced **YAML / JSON** editor with Zod validation, plus an RFC-4180 **CSV importer** that auto-maps core columns and preserves every extra spreadsheet column as metadata.

---

## Quick Start

Requires **Node.js ≥ 20** and **pnpm**.

```bash
# Install dependencies
pnpm install

# Start the local development server
pnpm dev
```

### Scripts

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Start Vite dev server with HMR |
| `pnpm build` | Typecheck (`tsc --noEmit`) and build production bundle to `dist/` |
| `pnpm preview` | Preview the production build locally |
| `pnpm typecheck` | Run strict TypeScript typecheck |
| `pnpm test` | Run Vitest unit & UI integration tests |
| `pnpm test:watch` | Run Vitest in watch mode |

---

## Portable Data Formats

### YAML / JSON Schema

Projects save and load cleanly as human-readable YAML or JSON (click **YAML / JSON** in the top bar):

```yaml
title: Horizon v2.0 Product Launch
subtitle: Design, Engineering & Go-to-Market Execution Plan
settings:
  theme: light
  palette: editorial
  zoom: week
  density: comfortable
  showWeekends: true
  showToday: true
  showDependencies: true
  showProgress: true
  visibleColumns:
    - Status
    - Priority
  colorByField: Status
  iconFieldMap:
    Status:
      Done: check
      In Progress: clock
      At Risk: alert
items:
  - id: grp-discovery
    type: group
    name: Phase 1 · Discovery & Design
    color: indigo
    icon: compass
    children:
      - id: task-research
        type: task
        name: Customer interviews & synthesis
        start: "2026-04-06"
        end: "2026-04-15"
        progress: 100
        assignee: Maya
        meta:
          Status: Done
          Priority: P0
      - id: ms-design-freeze
        type: milestone
        name: Design Freeze & RFC Sign-off
        date: "2026-04-18"
        color: rose
        dependsOn:
          - task-research
        meta:
          Status: In Progress
          Priority: P0
```

### CSV Import

Click **Import CSV** in the top bar to upload or paste any `.csv` file (a 40-row multi-column sample is included at [`examples/regional-grid-outages-40.csv`](examples/regional-grid-outages-40.csv)).

- **Core columns** (flexible case-insensitive aliases): `id`/`key`, `group`/`phase`/`section`/`parent`, `type`/`kind` (`task`, `milestone`, `group`), `name`/`title`/`task`, `start`/`start_date`, `end`/`due_date`, `date`, `progress`/`%`, `assignee`/`owner`, `color`/`hex` (palette token or `#RRGGBB`), `icon`/`charm`/`emoji`, `depends_on`/`blocked_by` (by ID or exact task name), `notes`.
- **Custom metadata columns**: Every unrecognized column (e.g., `Status`, `Priority`, `Team`, `Budget`, `Region`) is automatically captured into `item.meta` and surfaced as sortable, filterable, colorable columns.

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘Z` / `Ctrl+Z` | Undo |
| `⌘⇧Z` / `Ctrl+Shift+Z` | Redo |
| `Double-click` row | Inline rename in sidebar |
| `Backspace` / `Delete` | Delete selected item |
| `Escape` | Close active modal/drawer or clear selection |

---

## Architecture

Chart layout, date arithmetic, metadata filtering/sorting, and SVG rendering live in pure, framework-free TypeScript modules under `src/core/`, shared by both the React UI and the deterministic SVG/PNG exporter:

```text
src/
├── core/
│   ├── types.ts          # Data model, settings, filter/sort & export types
│   ├── dates.ts          # Timezone-safe UTC epoch-day math & multi-tier axis ticks
│   ├── tree.ts           # Immutable tree ops, roll-ups & cycle-safe dependencies
│   ├── metadata.ts       # Metadata discovery, filtering, smart sorting & value colors
│   ├── icons.ts          # 24 curated charms + lazy 1,800+ Lucide SVG loader & cache
│   ├── themes.ts         # Light/Dark tokens, 4 palettes & WCAG hex color derivation
│   ├── layout.ts         # Deterministic geometry & orthogonal dependency edge routing
│   ├── renderSvg.ts      # Standalone SVG renderer (16:9 multi-slide, report, compact)
│   ├── export.ts         # SVG download, clipboard copy & 1x/2x/3x PNG rasterizer
│   ├── schema.ts         # Recursive Zod validation
│   ├── serialization.ts  # Clean YAML & JSON import/export
│   ├── csv.ts            # RFC-4180 CSV importer with automatic custom column capture
│   └── templates.ts      # Starter templates (Product Launch, Engineering Cycle, Grid Outages, Blank)
├── store/
│   └── useGanttStore.ts  # React reducer store with undo/redo & localStorage sync
└── components/           # TopBar, FilterColorBar, TaskSidebar, TimelineCanvas,
                          # InspectorPanel, CodeDrawer, CsvImportModal, ExportModal
```

---

## License

[MIT](LICENSE)
