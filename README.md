# p-gantt

A local-first, editorial-grade web studio for creating presentation-ready Gantt charts — designed for **product roadmaps**, **engineering delivery schedules**, and **transmission & generation outage coordination**.

Built with **React 19**, **TypeScript**, **Tailwind CSS v4**, and a pure framework-free **SVG rendering engine** that guarantees pixel-exact parity between the interactive workspace and exported `.svg` / Retina `.png` files.

---

## Previews

### Transmission & Generation Outage Coordination (16:9 PowerPoint Slide Export · Sharp 90° Corners)
![90-Day Regional Transmission & Generation Outage Plan](docs/images/grid-outages-slide.svg)

### Product Launch Roadmap (Editorial Light & Nordic Dark)
![Product Launch Roadmap — Light Mode](docs/images/product-launch-light.svg)

![Product Launch Roadmap — Dark Mode](docs/images/product-launch-dark.svg)

---

## Features

- **Interactive Visual Studio**:
  - Hierarchical **Phases / Groups**, **Tasks**, recursive **Subtasks**, and **Diamond Milestones** with automatic group summary brackets and progress roll-ups.
  - Direct timeline manipulation: drag bars/milestones to reschedule (day-snapping with live date-range HUD), drag left/right edges to resize, and zoom across **Day**, **Week**, **Month**, and **Quarter** views.
  - 50-step **Undo / Redo** (`⌘Z` / `⌘⇧Z`) and automatic `localStorage` persistence — zero backend required.
- **Orthogonal Dependency Arrows**:
  - Finish-to-Start dependency links with smooth rounded-corner Manhattan routing that navigates around overlapping bars without cutting through them.
  - Cycle detection, automatic cleanup on delete, live drag re-routing, and **drag-to-connect** right-edge handles directly on the canvas.
- **Arbitrary Metadata Columns, Sorting & Filtering**:
  - Attach any custom key-value fields (`Voltage`, `MW`, `Status`, `WorkType`, `Zone`, `Recall`, `Ticket`, etc.) via the Inspector, YAML/JSON, or CSV import.
  - Toggle any metadata field as an aligned sidebar & export column, click any column header to **sort** (`asc` → `desc` → default, with smart numeric/unit parsing for `1150 MW`, `500 kV`, `24h`), and filter across search + multi-select facets.
- **Dynamic Value Coloring & Custom Hex Colors**:
  - 4 curated editorial palettes (**Editorial**, **Nordic**, **Monochrome Ink**, **Studio**) in **Light** and **Dark** modes, plus arbitrary **`#RRGGBB` custom hex colors** with automatic WCAG luminance contrast text and progress shading.
  - **Color by** any metadata field (e.g., `Status`, `Voltage`, `WorkType`, `Assignee`) with customizable per-value colors and automatic semantic legends in exports.
- **Full Lucide Icon & Emoji Charms**:
  - 24 instant-load curated charms (**Grid & Energy**, **Status**, **Ops**), searchable lazy-loaded access to **1,800+ Lucide icons** (`utility-pole`, `power-off`, `battery-charging`, `gauge`, etc.), and custom emoji/glyph support for both categories and metadata values.
- **PowerPoint 16:9, Report & Vector Exports**:
  - **PowerPoint 16:9 (`1600 × 900`)**: Auto-paginates large schedules into a multi-slide 16:9 deck with locked calendar axes & `Slide 1 / N` badges, or fits all rows cleanly onto 1 slide. Includes **Sharp corners (90°)** and **Timeline Bar Labels** (`Inside Only` / `Full` / `Hidden`) toggles.
  - **Report / Doc (`~1120px`)**, **Compact Banner (`~1280px`)**, and **Auto** presets.
  - Export crisp standalone **`.svg`**, **1x / 2x / 3x Retina `.png`**, or copy SVG straight to clipboard for PowerPoint / Figma / Keynote.
- **Portable YAML, JSON & CSV**:
  - Live-synced **YAML / JSON** drawer with Zod validation, plus an RFC-4180 **CSV importer** that auto-maps core columns and preserves every extra spreadsheet column as metadata.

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

Projects save and load cleanly as human-readable YAML or JSON (see `YAML / JSON` in the top bar):

```yaml
title: Spring Outage Coordination Schedule
subtitle: Transmission Clearances & Generation Maintenance
settings:
  theme: light
  palette: editorial
  zoom: week
  density: compact
  showWeekends: true
  showToday: true
  showDependencies: true
  showProgress: false
  visibleColumns:
    - Voltage
    - MW
    - Status
  colorByField: Status
  iconFieldMap:
    Status:
      Approved: check
      Pending ISO: clock
      Forced: flame
items:
  - id: grp-tx-north
    type: group
    name: North 345kV Corridor
    color: indigo
    icon: zap
    children:
      - id: tx-3401
        type: task
        name: Line 3401 Breaker & Relay Testing
        start: "2026-04-06"
        end: "2026-04-12"
        assignee: Substation Ops
        meta:
          Voltage: 345 kV
          MW: "—"
          Status: Approved
          Recall: 4h
      - id: ms-rts
        type: milestone
        name: North Corridor Return to Service
        date: "2026-04-14"
        dependsOn:
          - tx-3401
        meta:
          Voltage: 345 kV
          Status: Approved
```

### CSV Import

Click **Import CSV** in the top bar to upload or paste any `.csv` file (or try the included 40-outage 90-day example at [`examples/regional-grid-outages-40.csv`](examples/regional-grid-outages-40.csv)).

- **Core columns** (flexible case-insensitive aliases): `id`/`key`, `group`/`phase`/`section`/`parent`, `type`/`kind` (`task`, `milestone`, `group`), `name`/`title`/`task`, `start`/`start_date`, `end`/`due_date`, `date`, `progress`/`%`, `assignee`/`owner`, `color`/`hex` (palette token or `#RRGGBB`), `icon`/`charm`/`emoji`, `depends_on`/`blocked_by` (by ID or exact task name), `notes`.
- **Custom metadata columns**: Every unrecognized column (e.g., `Ticket`, `Voltage`, `MW`, `Status`, `WorkType`, `Zone`, `Recall`) is automatically imported into `item.meta` and surfaced as sortable, filterable, colorable columns.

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
│   └── templates.ts      # Starter templates (Product Launch, Outages, 40-Outage 90-Day)
├── store/
│   └── useGanttStore.ts  # React reducer store with undo/redo & localStorage sync
└── components/           # TopBar, FilterColorBar, TaskSidebar, TimelineCanvas,
                          # InspectorPanel, CodeDrawer, CsvImportModal, ExportModal
```

---

## License

[MIT](LICENSE)
