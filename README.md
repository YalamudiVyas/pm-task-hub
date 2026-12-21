# PM Task Hub

A zero-setup, browser-only coordination workspace built for project managers who need clear visibility into **task dependencies, blockers, team workload balance, and structured handoffs**.

No backend, no database, and no build step required — all data persists in `localStorage` with one-click JSON export/import and GitHub Pages compatibility out of the box.

## Key Features

### 1. Task Dependencies & Blocker Tracking
- **Interactive Dependency Map** — Layered topological SVG graph that plots tasks by dependency stage. Click any node to trace its full upstream blocker chain (amber) and downstream unlock chain (teal). Double-click to inspect and edit links.
- **Cycle Protection** — DFS cycle detection blocks self-loops and circular dependencies (`A → B → A`) before they enter your schedule.
- **Automatic Gate States** — Every task is automatically classified as `Ready`, `Waiting`, `At Risk` (when waiting on an overdue/externally blocked upstream task or due soon), `Blocked` (explicit external blocker), or `Done`.
- **External Blocker Tracking** — Flag external approvals or vendor dependencies with who you are waiting on, the reason, and elapsed age in days.
- **Unlock Impact Ranking** — Surfaces highest-leverage bottlenecks ranked by how many downstream tasks they unblock directly or transitively.
- **One-Click Nudge Messages** — Copy a ready-to-paste Slack/email follow-up mentioning the blocker, owner, age, and impacted downstream tasks.

### 2. Team Assignments, Workload Balance & Handoffs
- **Live Capacity Bars** — Calculates allocated active hours against each teammate's editable weekly capacity (`Available`, `Balanced`, `Heavy`, `Overloaded`). Completed tasks automatically drop off active load.
- **Drag-and-Drop Rebalancing** — Drag any task card directly between teammates to shift load and update workload metrics immediately.
- **Structured Handoff Notes** — Track `From → To` ownership transitions with **What's Done / Context**, **Open Questions & Watchouts**, deliverable URL, status (`Pending Acceptance`, `Needs Info`, `Accepted`), and optional ownership reassignment.
- **Standup / Coordination Digest** — Copy a clean Markdown summary of top bottlenecks, workload alerts, and pending handoffs with one click.

### Everyday Polish
- Keyboard shortcuts: `N` new task, `H` log handoff, `/` search, `Esc` close modal/drawer
- Undo toasts on task deletions, dependency unlinks, blocker clears, and resets
- JSON Export / Import and Reset to Demo Workspace (`Q4 Checkout Redesign` sample data)
- Responsive layout across desktop, tablet, and mobile

## Running Locally

Because the app uses native ES modules with zero build step, serve the folder over HTTP:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## Running Tests

Unit tests cover cycle detection, transitive chain traversal, blocker gate classification, layered SVG layout ordering, workload calculations, and digest/nudge formatting using Node's built-in test runner:

```bash
node --test tests/graph.test.mjs
```

## Deploying to GitHub Pages

A workflow is included at `.github/workflows/pages.yml`. In your repository settings:
1. Go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or trigger **Deploy GitHub Pages** manually in the Actions tab).

## Project Structure

```text
pm-task-hub/
├── index.html                   # Semantic app shell, navigation, drawer, modals
├── styles.css                   # Warm alabaster design system & responsive layout
├── js/
│   ├── graph.js                 # Pure dependency graph, cycle check, workload & digest logic
│   ├── seed.js                  # Relative-dated Q4 Checkout Redesign demo workspace
│   ├── store.js                 # localStorage state store, undo snapshots & JSON import/export
│   ├── ui.js                    # Safe escaping, badges, dates & clipboard helpers
│   ├── drawer.js                # Task inspector with dependency editor & handoff notes
│   ├── app.js                   # Router, modals, keyboard shortcuts & event wiring
│   └── views/
│       ├── overview.js          # Coordination metrics, bottlenecks & snapshots
│       ├── dep-map.js           # Interactive layered SVG dependency graph
│       ├── tasks.js             # Filterable blocker/task matrix
│       ├── team.js              # Capacity bars & drag-and-drop reassignment
│       └── handoffs.js          # Structured handoff inbox
├── tests/
│   └── graph.test.mjs           # Built-in Node unit tests
└── .github/workflows/pages.yml  # GitHub Pages deployment workflow
```
