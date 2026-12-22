# Turtil Ops & Release Hub

A browser-only release, QA, P0, sales coordination, and daily school usage hub tailored for **Vyas Y at Turtil** — deployed directly on GitHub Pages with zero backend setup.

Live app: **[https://yalamudivyas.github.io/pm-task-hub/](https://yalamudivyas.github.io/pm-task-hub/)**

## Built-In Turtil Rules & Workflows
- **Strict Binary Status**: `Done` or `Not Done` only across Tasks, Requirements, and Sales.
- **2-Hour P0 SLA Timer**: Live ticking elapsed/remaining timer on every open P0 (global top banner + dashboard + table + inspector). Automatically flags **`ESCALATE > 2h`** with a one-click **`Report to Sathwik`** button.
- **One-Page Requirement Design Gate**: Enforces `1-Page Req Ready → Venu Approved (Teams) → Tag @Kumar @Ananya in Product Internal chat → Priority Status`. Auto-flags designs started before a 1-page requirement exists.
- **Sales Onboarding Blocker Auto-Flag**: Whenever Sales gives an onboarding date and a requested feature is `No` or `Partial`, the row is auto-flagged as a Sales Onboarding Blocker with one-click **`Make P0`**.
- **Per-Client Daily School Usage (All 7 Apps & 5 USPs)**: Tracks every school per client across `Expertz Web`, `Expertz App`, `Parentz`, `Driverz`, `Onboarding Agent`, `Nexus`, and `Turtil Intelligence`, plus the 5 USPs (`Admissions`, `Institution Desk`, `Analytics`, `Content / Branding Page`, `Onboarding Agent`).
- **Fixed IST Routine Checkpoints**: `9:30 AM`, `11:30 AM`, `1:30 PM`, `4:00 PM`, and `6:00 PM` IST checklist (auto-resets each day) plus one-click **`.ics` recurring calendar reminder download** (Mon–Sat).
- **One-Click Exports**: Full **Report to Sathwik** copy (daily per-client/all-schools + P0s + blockers), **Morning Brief** copy, **CSV export** on every sheet (for Google Sheets), **Bulk Paste** task importer, and JSON backup/restore.

## 5 Sheets / Views (+ Dashboard)
1. **Dashboard** — KPIs, live P0 queue, 5-USP adoption bars, 5 IST checkpoints, and approval/sales action queue
2. **Tasks & P0 Log** — Grouped by `Onboarding Agent P0`, `Clients & Sales`, `Driverz / Transport`, `Requirements & Design`, and `QA & Bugs`
3. **Req & Design Gate** — Visual approval stepper + `@Kumar @Ananya` Teams message generator
4. **Sales & Blockers** — Onboarding dates, supported? check, auto-flags & `Make P0`
5. **School Usage** — Client-grouped matrix of all schools, 7 apps, 5 USPs, stale-today flags, and daily health
6. **Deps & Team** — Interactive SVG dependency map (cycle protection) + editable stakeholder/dev roster (`Venu`, `Sathwik`, `Kumar`, `Ananya`, Sales, Design, Devs)

## Running Tests & Locally
```bash
node --test tests/*.test.mjs
python3 -m http.server 8080
```
