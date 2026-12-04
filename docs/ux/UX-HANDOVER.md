# Virel UI/UX refinement: running record and handover

Shared record for any coding tool working on this project (Claude Code, Antigravity, Codex).
Every finding goes here, including bugs that will not be fixed in this project.
This file does not replace the canonical documents or `docs/handoffs/CURRENT.md`.

Started: 2026-12-04. Current phase: **consolidated UI/UX refinement implemented and pushed to `main` (`ed1cff1`) at the owner's request. Deployment not confirmed.** Last updated by: Claude Code, 2026-12-04.

**Start at section 15** for what is now implemented and what is still open. Sections 1 to 14 are the audit as it was before implementation; where they disagree with section 15, section 15 is newer.

**This repository is public.** Do not add credentials, customer content, company data or security details to this file.

## Rules for whoever picks this up

- Read `AGENTS.md`, `security-access.md`, `design.md`, `feature-checklist.md`, `CONTRIBUTING.md` first.
- UI/UX refinement only. No change to features, business logic, backend, AI behaviour, database, permissions, validation, defaults or workflow semantics.
- Class A = presentation only. Class B = behaviour-preserving UX. Class C = any functional impact: report only, never implement without the owner's approval. If unsure, treat as C.
- One coding tool edits this checkout at a time.
- The local app uses the live database. Do not create, change or delete records, and do not trigger paid AI actions.
- Do not create a test company without explicit authorisation.
- The owner authorised one consolidated refinement (Class A and B) on 2026-12-04; section 15 records it. Open items and every Class C item still need approval.

## Contents

1. Session log · 2. Readiness (UX-00) · 3. Tooling · 4. Bugs · 5. Issue register · 6. Journeys · 7. Copy cleanup · 8. Benchmarks · 9. Performance · 10. Functional Impact Register · 11. Roadmap and pilot · 12. Untested, test data and decisions · 13. Documentation discrepancies · 14. UX-01B results · 15. Implementation

## 1. Session log (what changed)

| Date | Tool | What happened |
|---|---|---|
| 2026-12-04 | Claude Code | UX-00 environment check. No code changes. |
| 2026-12-04 | Claude Code | UX-01 read-only audit. No application code changed, nothing committed, pushed or deployed. No record created, changed or deleted by the audit. |
| 2026-12-04 | Claude Code | Owner reviewed UX-01 and authorised UX-01B using the Avelune Collective workspace. Read-only audit of populated screens. No application code, record or setting changed; no AI call; nothing committed, pushed or deployed. Text typed into forms was never submitted. |
| 2026-12-04 | Claude Code | Consolidated UI/UX refinement implemented on `main` from base `5b774c3`. Committed as `ed1cff1` and pushed. No record created, changed or deleted; no AI call. See section 15. |

Things that did change on this machine:

| Change | Where | Note |
|---|---|---|
| This file | `docs/ux/UX-HANDOVER.md` | Committed and published to `main` on 2026-12-04 at the owner's request. |
| Preview server config | `.claude/launch.json` | Untracked machine config. **Never commit.** Starts the dev server with the AI key deliberately disabled. For normal use run `npm run dev` instead. |
| Chrome DevTools MCP 1.14.0 | user-level Claude config, outside the repo | `--no-usage-statistics --no-performance-crux --isolated`, update checks off. |
| Screenshots and Lighthouse reports | `qa-artifacts/2026-12-04-ux01/` | Gitignored. Local only. Screenshots 02 and 20 show company names: do not share externally. |
| Isolated build copy | temporary scratchpad folder outside the repo | Copy of committed HEAD used for build and performance. Disposable. |
| Local servers | ports 3000 and 3100 | Both stopped at the end of each audit. |
| UX-01B screenshots | `qa-artifacts/2026-12-04-ux01b/` | Gitignored, local only. Content text is masked, but the workspace name is visible. |
| Request timing log, DevTools check script | temporary scratchpad folder | Audit-only. The log holds method, path and duration; no headers, bodies or query strings. |

## 2. Readiness (updated UX-00)

| Item | State |
|---|---|
| Baseline commit | `67b01d1` on `main`, matching origin. It changes `wrangler.jsonc` only and appeared after UX-00. |
| Other editing agents | Antigravity app and an old dev server were closed. Antigravity IDE and Codex processes were idle; inactivity cannot be proven. |
| Uncommitted owner files | Preserved, untouched (see below). |
| Local `/login` 500 "Invalid URL" | Resolved. Cause: a stale dev server running while `node_modules` changed. No code or config change needed. |
| Production build | **Pass** for committed HEAD, in an isolated copy. The working tree was not built, because `npm run build` would regenerate a tracked file from an uncommitted writing guide. |
| Build warning | `src/middleware.ts` uses the deprecated "middleware" convention; Next 16 asks for "proxy". |
| Lint, type check | Pass (run during UX-00, before `67b01d1`; not re-run). |
| Tests | 651 of 652 pass (same run). The one failure is BUG-01. |
| Sign-in | Done manually by the owner. |

Unfinished work in the checkout (do not touch without the owner):

| File | State |
|---|---|
| `docs/content-resource-framework-type.md` | Uncommitted. A SQL preflight query appears to have been replaced by its pasted result. |
| `resources/craft/linkedin-writing-guide.md` | Uncommitted. New writing rules that affect generated posts. `npm run build` would copy them into the tracked `src/lib/ai/playbooks/bundled-playbooks.ts`. |
| `supabase/.temp/` | Untracked local CLI cache. Never stage. |
| `ui-reference/Virel Phase 1 Wireframes.dc (1).html` | Untracked duplicate-looking export. |

## 3. Tooling verification

| Tool | Status |
|---|---|
| Claude Desktop browser pane | Working. Used for all screen checks. |
| Chrome DevTools MCP 1.14.0 | **Server verified in UX-01B** by driving it directly over stdio: 33 tools, opened the local login page in an isolated headless browser, took a snapshot, read the console (empty). Its tools were still **not exposed inside the Claude Code desktop session**, so it was not used for the audit. |
| Lighthouse 13.7.0 | One-off `npx` run, error reporting off, no project dependency. Login page only. |
| Claude in Chrome | Not used. |
| Deferred | Frontend Design plugin, Playwright MCP, shadcn MCP, Stitch, Mobbin, Refero. |

## 4. Bugs and defects found (not fixed)

Evidence: **seen** = reproduced in the browser; **code** = read in source, not reproduced.

| ID | Priority | Evidence | Defect | Where |
|---|---|---|---|---|
| BUG-01 | High | test | Permanent company delete script fails | `supabase/admin-scripts/delete-company.sql` |
| BUG-02 | P1 data loss | seen | Switching Category in the entry form erases typed fields | `content-bank-entry-form.tsx` (`textField`, ~77 and 193-213) |
| BUG-03 | P1 data loss | seen (UX-01B) | File import silently cuts text at 30,000 characters | `content-bank-entry-form.tsx:65` |
| BUG-04 | P2 | seen (UX-01B) | Import overwrites raw notes without warning; `.MD`/`.TXT` rejected | `content-bank-entry-form.tsx:58-66` |
| BUG-05 | P2 | seen | Account Admin is told "You cannot run web research" while Run buttons are shown | `research-workbench.tsx:275-393` |
| BUG-06 | P2 | seen | "Write a prompt" button does nothing | `research-workbench.tsx:910` |
| BUG-07 | P3 | code | Calendar drafting notice is rendered twice | `calendar-drafting-panel.tsx` (~111 and ~171) |
| BUG-08 | P1 accessibility | seen | Cyan text on white, measured 1.7:1 | `text-brand-purple`, 12 uses in 4 files |
| BUG-09 | P2 accessibility | seen | Archive-prompt icon button has no accessible name | `prompt-manager-panel.tsx:446-454` |
| BUG-10 | P2 accessibility | seen | Every page has the document title "Virel" | `src/app/layout.tsx:22` |
| BUG-11 | P1 data loss | seen | Typed Create post fields are lost on leaving the page, including through the form's own "Content Bank" link | `standalone-post-form.tsx` |
| BUG-12 | P1 data loss | seen | Unsaved post edits are lost without warning on leaving the editor | `post-editor.tsx` |
| BUG-13 | P2 | code | Usage history "Open Calendar" omits the month, so another month's reservation opens the current month | `content-bank-panel.tsx:71` |
| BUG-14 | P2 | seen + code | Newsletter asks to confirm reuse of a **single-use** reserved entry; the database function would refuse it | `new-edition.tsx:42-44, 189-233` |

### BUG-01: permanent company delete script fails after the MCP OAuth tables

- **Failing test:** `tests/company-scripts-sql.test.ts`, "removes the company and everything under it, and leaves another company and the logins alone". Error: `operator does not exist: text = uuid`.
- **Likely root cause:** the script ends with a safety loop that compares every public table's `client_id` column with the company uuid. `supabase/migrations/20261204010000_mcp_oauth_tables.sql` added `mcp_oauth_clients.client_id text` (an OAuth app identifier, not a company).
- **Affected behaviour:** permanent deletion of a company by SQL script.
- **Potential production impact:** if that migration is applied in production, the script errors and the whole block rolls back, so a company cannot be deleted. No partial deletion is expected. Not verified against the real database.
- **Remediation:** make the safety loop consider only `client_id` columns of type uuid (or exclude the OAuth table by name), and check whether any MCP OAuth table holds company-scoped rows the script should also delete. Keep the safety net.
- **Status:** known baseline failure. Do not fix in the UI/UX project. Do not change or suppress the test.

### Detail for the others

- **BUG-02.** Reproduce: New entry, type a Primary takeaway, change Category to Lead Magnet, change it back. The takeaway is empty; raw notes survive. The fields are uncontrolled and unmount. A fix must keep typed values **without** changing which fields are saved for each category.
- **BUG-03.** `AGENTS.md` says required facts must never disappear silently. Choosing between rejecting and warning changes import behaviour (see FIR-07).
- **BUG-04.** The upload on Create post is also case-sensitive (`standalone-post-form.tsx`, `readFile`).
- **BUG-05.** The final `else` also catches the case where the prompt manager is shown instead of the old prompt card.
- **BUG-06.** The button focuses `#web-research-prompt`, which is not rendered when the prompt manager is.
- **BUG-08.** `--brand-purple` now resolves to `--cyan-500` (`globals.css:231`). Seen on "Add pillar", "Add reader group", "Add principle" in Settings. Files: `business-context-form.tsx` (9), `generate-month-plan-dialog.tsx` (1), `oauth/authorize` (2). The other three files were not seen on screen.
- **BUG-09.** Archiving there also uses `window.confirm`.
- **BUG-03 / BUG-04 reproduction (UX-01B).** A synthetic 35,000-character `.txt` was given to the entry form: 30,000 characters kept, the end lost, label said "Imported", no warning. A `.MD` file was rejected. A second file replaced the notes with no prompt. The form was cancelled; nothing was saved.
- **BUG-11 reproduction.** Type Topic and Instructions, follow the "Content Bank" link, go back: both are empty. Nothing was submitted.
- **BUG-12 reproduction.** Edit post, type, follow the "Posts" breadcrumb, go back: the text is the saved version again. No `beforeunload` or draft storage exists in `src/features/posts`. Save was never pressed.
- **BUG-13.** The calendar page already accepts `?month=`.
- **BUG-14.** "Use in newsletter" is offered in the Content Bank menu for reserved entries. The link preselects the entry, shows "I deliberately use this reusable entry again", and would enable "Draft edition" once ticked and named. `20261009131721_newsletter_editions.sql` (~line 138) raises `REUSE_REQUIRED` for non-reusable entries. The refusal was read from SQL, not executed. No data risk expected; the user hits a dead end.

## 5. Prioritised issue register

P1 = data loss, broken or inaccessible core action. P2 = real friction in a priority journey. P3 = consistency, copy, polish. Numbers in "Shot" refer to files in `qa-artifacts/2026-12-04-ux01/`.

### Content Bank (priority area)

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| CB-01 | P1 | B, approval | **Category filter is gone.** It existed until commit `0ee4724` (2026-10-12), which replaced it with type tabs; the commit message does not mention removing it. Nine categories, including Lead Magnet, cannot be filtered. `design.md` requires it. | history | 06 |
| CB-02 | P1 | B, approval | Readiness and Usage filters sit under "Advanced" below the list. This was a deliberate 2026-10-12 decision (`design.md`, task T3), so moving them reverses it. | seen | 06 |
| CB-03 | P2 | B | No sign that a filter is active, and the filtered-empty message mentions only search. | code | |
| CB-04 | P2 | B | Search, tab and filters reset after leaving the page. | code | |
| CB-05 | P2 | B | Title is not clickable; details, Edit, Add to Calendar and newsletter are all inside "...". | code | |
| CB-06 | P2 | B | Entry form opens above the list: six text areas, about 1159px tall (1385px for a resource) on an 800px screen. Save feedback appears only at the top. | seen | 07 |
| CB-07 | P3 | B | Archive uses `window.confirm`; Delete uses the app dialog. | code | |
| CB-08 | P3 | B | Row actions disappear silently while the editor is open. | code | |
| CB-09 | P3 | A | Lowercase option labels, per-row "unavailable" sentences, long import helper, "Resource" and "Lead Magnet" used for the same thing. | seen/code | 07 |

### Create post and source selection (priority area)

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| CP-01 | P1 | C (FIR-03) | A Content Bank source cannot be chosen on the form. The user must leave, and typed fields are lost. | seen/code | 05 |
| CP-02 | P2 | B | No warning before losing unsaved input. | code | |
| CP-03 | P2 | A | "Draft post" is far below the first screen (page 1377px on a phone). Required fields are not marked. | seen | 05 |
| CP-04 | P3 | A | "Source" heading and label duplicated; reuse badge and reuse notice repeat each other; filler hints; "(ColdIQ)" in labels. | code | 05 |

### Posts list and post review (priority area; code-read in UX-01, observed with data in section 14)

| ID | P | Class | Issue |
|---|---|---|---|
| PR-01 | P2 | A | Up to ten stacked advisory cards bury Proof and Risk notes. Reorder them; **QA flags must stay visible**, never in a disclosure. |
| PR-02 | P2 | B | No way to move to the next post after deciding. |
| PR-03 | P2 | B | The "approved" confirmation is probably lost on refresh (inferred; verify with data). |
| PR-04 | P2 | A/B | Rejected posts show a fully disabled decision bar with no reason; Request edits is disabled with no reason. |
| PR-05 | P3 | A | Raw JSON under "Source Context Used"; "ColdIQ n/13"; version shown twice; gradient avatar (Avelune forbids gradients); hand-styled Edit link. |
| PR-06 | P3 | B | Decision bar is sticky on phones only. |
| PR-07 | P2 | B | Posts: nested tabs, selected tab not in the URL, row title not a link. |
| PR-08 | P2 | C (FIR-02) | Posts has no search, sort or filter. |
| PR-09 | P3 | A | Several cyan primary buttons at once; heavy cards; "Content Idea Angle"; "Review Post" on published posts; "Needs Review" and "Review" both used. |

### Calendar

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| CA-01 | P2 | A | Empty month shows two "Generate month plan" buttons, a disabled Replan with no reason, and a legend for nothing. | seen | 08 |
| CA-02 | P2 | A | Legend explains 3 of 7 slot states. | code | |
| CA-03 | P2 | B | Drafting panel is far below the grid; a slot's dialog has no path to it. | code | |
| CA-04 | P2 | B | `design.md` asks for a list/calendar toggle; the list exists only below the `md` breakpoint. | code | |
| CA-05 | P3 | C (FIR-04) | Day cells are not clickable. | code | |
| CA-06 | P3 | A | "Slot N" labels, differently styled selects, jargon and long cost copy in dialogs. | seen/code | 09 |

### Research

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| RS-01 | P2 | A | Internal jargon: "Channel 3", "Tiers A/B/C", "Collector provenance", "8-part", "Three-Lens Scope", "workspace-default · v1 · Cat A/B/C". | seen | 11, 12, 14 |
| RS-02 | P3 | A | Own tab style, repeated description, two primary buttons, stale "select findings" text. | seen/code | 11 |
| RS-03 | P3 | A | On phones the tabs and the prompt's action row wrap awkwardly. | seen | 14 |
| RS-04 | P3 | B | The inline New prompt form does not close on Escape. | seen | 17 |

### Newsletter

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| NL-01 | P2 | B | "Add a ready Content Bank entry first" has no link; no source search. | seen/code | 10 |
| NL-02 | P3 | A | Button says "Draft edition" while the page says an outline is proposed first (verify behaviour before renaming). | code | 10 |
| NL-03 | P3 | A | "November edition" placeholder, one-option "Who it is for" group, name and action links duplicate, badge repeats status, non-standard empty state. | seen/code | 10 |

### Settings

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| ST-01 | P2 | B | One "Save setup" button at 1070px on an 800px screen, and no unsaved-changes warning. 56 fields, 7 visible on the first sub-tab. | seen | 13 |
| ST-02 | P3 | A | Two levels of tabs (3 + 6), names differ from `design.md`; on phones both wrap. | seen | 15 |
| ST-03 | P3 | A | "Step 7 Graphic Design Brief", "Owner-only", filler and repeated headings. | seen/code | 13 |

### Across the app

| ID | P | Class | Issue | Evidence | Shot |
|---|---|---|---|---|---|
| GL-01 | P2 | A | Legacy colour and surface classes: `brand-purple` 50 uses in 16 files; `bg-soft-white`/`border-border-grey` 170 uses in 44 files. | code | |
| GL-02 | P2 | A | Controls not shared: 28 native selects in 14 files with four separate class constants; 15 native checkboxes in 12 files; 7 hand-built dialogs. | code | |
| GL-03 | P2 | B | Segmented navigation declares `tablist` but has no arrow keys or tab panels. | code | |
| GL-04 | P3 | A | Page title appears twice on phones (top bar H2 above the H1), so heading order starts at H2; some pages jump H1 to H3; Change password has no H1. | seen | 14, 15 |
| GL-05 | P3 | A | Phone targets: primary actions are under the 44px that `design.md` section 13 asks for; the account menu button is 36px, under the 38px floor. | seen | 16 |
| GL-06 | P3 | A | No skip-to-content link. | seen | |
| GL-07 | P3 | A | Pill-shaped Sign In button against the 5px control spec; on phone Companies, "Log out" floats between heading and search. | seen | 01, 02 |

### What already works (keep it)

- No horizontal scrolling at 375px on Content Bank, Posts, Create post, Calendar, Newsletter, Research or Settings.
- Navigation drawer is a labelled dialog: focus moves in, Escape closes it, focus returns to the button.
- Keyboard focus is visibly marked; every form field on the measured screens has a label.
- Layout shift is zero and there is almost no main-thread blocking on measured pages.
- Loading and error files exist for most main routes. "Change password" in the account menu works.

## 6. Current and proposed journeys

"Proposed" is a recommendation only. Click counts for populated screens are not claimed, because no data was available.

| Journey | Today | Proposed | Class |
|---|---|---|---|
| Find a source | Open Content Bank, pick a type tab or search. For readiness or usage, scroll to the foot, open Advanced, choose, scroll back. Category cannot be filtered. | One bar above the list: search, Category, Usage, Readiness (same defaults), removable markers for active filters, kept in the URL. | B, approval |
| Create a post from a source | Content Bank, "Create post", form. Starting from Posts instead: Create post, follow the Content Bank link, find entry, "Create post", re-type anything already entered. | Short term (A/B): keep the route, make the link explicit and warn before losing input. Longer term (C): pick the entry inside the form. | B then C |
| Capture an entry | "New entry", long form at the top; changing category can erase text; Save far below. | Group optional fields, keep typed values, keep Save visible, show feedback beside it. | B |
| Review a post | Open from list, scroll past advisory cards to the decision, go back, find the next one. | Decision controls always reachable, Proof and Risk near the text, link to the next post waiting. | A/B |
| Plan and draft a month | "Generate month plan", dialog, grid, then scroll to the drafting panel. | One empty-state action; "Draft this" from a slot jumps to the panel with that slot ready (no automatic generation). | B |
| Run research | Read prompt manager, "Run" or "Run consolidated", read briefing, save finding. | Same steps, plain wording, one primary button, no false "cannot run" line. | A, bug |
| Complete setup | Scroll a long form to reach Save. | Sticky save bar with an unsaved-changes marker. | B |
| New newsletter edition | Choose sources, "Draft edition", confirm outline. | Same steps; link to Content Bank when empty; button wording that matches the step. | A/B |

## 7. Copy cleanup recommendations

Verify each against behaviour before changing. Internal names stay unchanged in code and data.

| Where | Current | Proposed |
|---|---|---|
| Create post | "Post template (ColdIQ)" / "Content goal (ColdIQ)" | "Post template" / "Content goal" |
| Create post foot | "Topic and takeaway start from the entry. Anything left blank or on Auto is chosen for you. For a lead magnet offer, select the approved resource in Content Bank." | "Blank and Auto fields are chosen for you." Move the lead magnet note next to Post template. |
| Post review | "Hook Options (ColdIQ)" / "ColdIQ n/13" | "Hook options" / "Checklist n/13" |
| Posts | Description "What needs you first: ..." | Remove; the section headings say it. |
| Posts | "Content Idea Angle" | "Angle" |
| Posts | "Review Post" (all statuses) | "Review" when awaiting review, otherwise "Open" |
| Research description | "Unified research inbox: runs Channel 3 curated monitoring (Tiers A/B/C) + Channel 1 live web research, and delivers deduplicated 8-part findings for your review." | "Findings from your saved prompts and sources, ready for your review." |
| Research sources | "Curated Sources (A/B/C)" / "Curated Source Monitoring (Channel 3 — Tiers A / B / C)" | "Sources" / "Monitored sources" |
| Research sources | "... merged into your unified briefings with true Collector provenance." | "Active sources are checked on every research run." |
| Research prompts | "Research Prompts & Three-Lens Scope" / "Run consolidated (1)" | "Research prompts" / "Run all (1)" |
| Month plan dialog | "Personal Brand OS · Monthly Strategist", "architect a clustered, ..." | Remove the product tagline; "plan the month". |
| Settings setup | "Step 7 Graphic Design Brief prompts" | "graphic design briefs" |
| Settings logs | "Owner-only operational view ..." | Say "account admins" (confirm who can see it). |
| Settings | "Manage your business & profile setup, team access, and activity logs." | Remove; the tabs say it. |
| Content Bank form | "Optional: upload a .md or .txt file (case study, private evidence, SOP, or notes) to populate this entry." | "Fill raw notes from a .md or .txt file." (state the limit and that it replaces the notes) |
| Content Bank filters | "draft", "ready", "unused" ... | Capitalised labels. |
| Newsletter | Placeholder "November edition"; button "Draft edition" | "e.g. Weekly edition"; "Plan outline" if that is what it does. |

## 8. Benchmarks

Basis: vendor documentation found by web search on 2026-12-04, read as search summaries. The products themselves were not opened or tested, and some pages are old.

| Pattern | Seen in | Virel today |
|---|---|---|
| Filters in a control above the list | [Attio](https://attio.com/help/reference/managing-your-data/views/create-and-manage-table-views), [Notion](https://www.notion.com/help/views-filters-and-sorts), [Linear](https://linear.app/docs/filters) | Under "Advanced" at the foot |
| Filters and tabs reflected in the URL | [Linear](https://linear.app/docs/filters), [Vercel guidelines](https://vercel.com/design/guidelines) | Mostly held in page state |
| Distinct "filtered to nothing" and "nothing yet" states, one primary action | [Vercel Geist](https://vercel.com/geist/empty-state) | One message for both in Content Bank; duplicate primaries in Calendar |
| Choose a related record without leaving the form | [Airtable](https://support.airtable.com/articles/3370222027-linking-records-in-airtable) | Must leave Create post |
| Drafts, approvals and sent in one tabbed view | [Buffer](https://support.buffer.com/article/861-how-to-use-the-all-channels-view-in-buffer) | Present, but nested tabs |
| Errors say what happened and what to do next | [Vercel Geist](https://vercel.com/geist/error) | Mostly met by the shared list error |

## 9. Performance baseline

Conditions: committed HEAD, `next start` on this PC, connected to the live Supabase project. **Not** the production host. Authenticated pages were measured in the browser pane (1280x800, browser cache in use); Lighthouse ran only on the signed-out login page.

**Build output:** 42 JS files, 1297 KB raw / 401 KB gzip; largest chunks (raw/gzip KB) 223/70, 129/34, 109/38. CSS 67/12 KB. Seven font files, about 93 KB.

**Lighthouse 13.7.0, `/login`:**

| Preset | Perf | A11y | Best practices | FCP | LCP | TBT | CLS | Weight |
|---|---|---|---|---|---|---|---|---|
| Mobile | 98 | 100 | 100 | 0.8s | 0.8s | 150ms | 0 | 237 KiB |
| Desktop | 100 | 100 | 100 | 0.2s | 0.2s | 10ms | 0 | 237 KiB |

Flagged: about 49 KiB unused JS, 14 KiB legacy JS, render-blocking CSS.

**Signed-in pages, two passes (milliseconds):**

| Page | TTFB 1 / 2 | FCP 1 / 2 | LCP 1 / 2 | JS sent (KB) | DOM nodes |
|---|---|---|---|---|---|
| Content Bank | 2086, 1019 / 1167 | 2312, 1108 / 1276 | 2396, 1392 / 1576 | 242 | 166 |
| Posts | 1069 / 1005 | 1172 / 1116 | 1172 / 1116 | 235 | 134 |
| Create post | 993 / 1028 | 1128 / 1120 | 1128 / 1120 | 233 | 174 |
| Calendar | 1256 / 1130 | 1336 / 1204 | 1336 / 1204 | 243 | 190 |
| Newsletter | 1771 / 968 | 1852 / 1060 | 2336 / 1444 | 242 | 124 |
| Research | 1111 / 956 | 1196 / 1084 | 1528 / 1400 | 249 | 191 |
| Settings | 1141 / 1070 | 1228 / 1164 | 1544 / 1164 | 248 | 735 |

(Content Bank was loaded twice in the first pass; 2086 was the first request after server start.)

**Reading:** the browser side is fine (CLS 0, long tasks at most 6ms). The wait is the server: about 1s before the first byte on pages with no data. The login page, with no database work, answers in 20ms.

**Cause (partly verified in UX-01B):** one Posts request made `auth/v1/user` 258ms, `profiles` 319ms, `auth/v1/user` 276ms, `profiles` 122ms, then `client_access` 186ms, all in sequence before the page's data queries. The first pair is the proxy (`src/lib/supabase/proxy.ts`), the second `getServerUser` (`src/lib/supabase/session.ts`). **Verified: the user and profile are looked up twice per request.** Link prefetches repeat both pairs. Latency is specific to this PC and the Supabase region; the production saving is **not measured**. Sequential Content Bank reads remain code-read only. See FIR-06. Diagnostic only: authentication code was not changed.

**Not measured:** INP, mobile performance on signed-in pages, the real production host.

## 10. Functional Impact Register (Class C, report only)

Nothing here is approved.

| ID | Current behaviour → proposal | Feature | Benefit | Technical impact | Risks | Alternative | Approval |
|---|---|---|---|---|---|---|---|
| FIR-01 | **Corrected in UX-01B.** Standalone Create post had "Post type" and "Funnel stage" controls; commit `faeb138` (2026-12-03) **removed** them and added "Content goal" and "Post template". The server still accepts `postType` and `funnelStage`, and otherwise derives them from the new fields. → decide: keep removed (and update `design.md`) or restore. | Post creation | Direct override of type and stage. | Form only; server already accepts both. | Two controls for one thing can contradict each other; changes generation inputs. | Show the derived values read-only. | Required |
| FIR-02 | Posts cannot be searched, sorted or filtered → add. | Posts | Faster retrieval. | New client or query logic. | Hidden items look missing. | Tabs in URL only. | Required |
| FIR-03 | Source must be chosen from Content Bank → searchable picker inside Create post (design in 14.4). | Source selection | No lost input, fewer page changes. | Loads entries with their eligibility into the page; holds the selection in form state. Submit payload and server checks unchanged. | Must show ineligible entries with the existing reason; a prefill rule is needed. | Warn before leaving; carry typed values. | Required |
| FIR-04 | Day cells inert → click a day to add an entry with that date. | Calendar | Quicker scheduling. | Changes the dialog's default date. | Accidental placement. | Keep "Add entry" only. | Required |
| FIR-05 | No reuse or lead magnet filter → add (`design.md` asks for both). | Content Bank | Find reusable material. | Client-side filter on loaded entries. | Low. | Restore Category only (CB-01 covers Lead Magnet). | Required |
| FIR-06 | Identity and access looked up repeatedly per request → cache per request, run independent reads together. | All signed-in pages | Likely large cut in the 1s server wait. | Touches authentication and access code. | Security-sensitive; needs access tests. | Profile first; leave as is. | Required |
| FIR-07 | Import truncates silently and overwrites → reject over-limit files, or warn and confirm. | Content Bank capture | No silent data loss. | Changes import behaviour. | Users with long files are blocked. | Show a visible "cut at 30,000" notice. | Required |
| FIR-08 | Six text areas to capture → one capture box with AI-organised suggestions (product spec section 2). | Content Bank capture | Much faster capture. | New AI step. This is a feature, outside this project. | Cost, accuracy. | Group optional fields (Class A). | Outside scope |
| FIR-09 | Month-plan entries show an internal `[month-plan:…]` tag in Raw notes → hide it. The tag is how re-approval avoids duplicates. | Content Bank, calendar planner | Readable notes. | Hiding on display only is presentation. Changing the edit form or stored text is functional. | Removing the stored tag can create duplicate briefs. | Collapse it under a "System reference" line. | Required if edit or storage changes |
| FIR-10 | Newsletter preselects an ineligible single-use entry and offers a reuse confirmation (BUG-14) → apply the same rule to preselection and say why. | Newsletter sources | No dead end. | Selection logic in `new-edition.tsx`. | Must match the database rule exactly. | Add the reason line only. | Required |
| FIR-11 | Leaving with unsaved text discards it (BUG-11, BUG-12) → warn before leaving. | Create post, post editor | No silent loss. | Client-side guard; no data change. | Adds a prompt to navigation. | Keep a local draft (more change, privacy considerations). | Required |
| FIR-12 | A reservation's holder is visible only after View details, then View usage history → show it on the row. | Content Bank | Explains why an entry is unavailable. | New usage data in the list query. | Slower list. | A "See what holds it" link that opens usage history (presentation only). | Required |

**Not in the register:** restoring the Category filter. Every entry already reaches the browser with its category (`queries.ts`), so it is a client-side screen control with no query, schema or rule change. Entries with no stored category appear as "Observation", as they did before.

## 11. Recommended roadmap and pilot (revised in UX-01B)

Each step needs the owner's approval before it starts.

**Priority order:** (1) silent data loss: BUG-02, 03, 11, 12; (2) dead ends and unexplained unavailability: CB-10, CP-05, NL-04, BUG-14; (3) decision safety on post review: PR-12, PR-13; (4) accessibility: BUG-08, 09, 10; (5) density, consistency and copy.

1. **UX-02, design direction:** settle section 12; agree one filter bar, one "unavailable and why" pattern, one unsaved-changes pattern, one status vocabulary.
2. **UX-03, pilot (Content Bank and Create post source selection):**
   - Filter bar above the list: search, Category (restored), Usage, Readiness, same defaults, active-filter markers, a filtered-empty message.
   - Entry rows and details: clear reason once, route to what holds a reservation, actions inside details (CB-10, CB-12, BUG-13).
   - Create post: source picker (FIR-03), unsaved-input warning (FIR-11), reason beside a disabled "Draft post" (CP-05), copy cleanup.
   - Approved bug fixes in the same files: BUG-02, BUG-04.
3. **UX-04, global cleanup:** BUG-08, BUG-10, GL-01 to GL-07, status labels (PR-10), copy in section 7.
4. **UX-05, modules:** **post review first** (PR-12, PR-13, PR-14, BUG-12), then Posts, Calendar, Newsletter, Research, Settings.
5. **UX-06, performance:** FIR-06 only if approved.
6. **UX-07, release validation:** lint, build, tests, keyboard and phone checks, manual walkthrough with test data.

Outside this project: BUG-01 (delete script). BUG-07 can travel with the Calendar work.

## 12. Untested workflows, test data and decisions

**Still not seen in a browser** (after UX-01B):

- An eligible Content Bank entry, so also Create post with a usable source, Add to Calendar with choices, and eligible newsletter sources.
- Trend reaction and Resource entries, including with and without CTA approval.
- Posts that are approved, rejected, published or need edits; publication recording.
- Newsletter outline, read, approved and published states.
- Calendar drafting in progress; replan; month plan preview.
- Drafting progress and failure states on Create post.
- Restricted Account User views; forced password change; no-access.
- Team access and activity logs (skipped on purpose: they show people's details).
- Screen reader; built-in OAuth consent screens; every AI generation.

The missing states need test data: see 14.5.

**Decisions for the owner:**

1. How to obtain the missing states (14.5), and what "use Avelune for making changes" covers: documents only, synthetic records, or application code.
2. Approve building: the Category filter restore and moving filters out of "Advanced" (CB-01, CB-02). Exploration was approved; implementation was not.
3. Approve the in-form source picker (FIR-03) with "prefill only blank fields".
4. Which bugs the UI project may fix: BUG-02, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14. (BUG-03 changes behaviour: FIR-07.)
5. Post type and Funnel stage: keep removed or restore (FIR-01).
6. Still open: production host (DOC-01); Avelune as the visual system (DOC-02); "Resource" or "Lead magnet".

## 13. Documentation discrepancies (recorded, not reconciled)

| ID | Discrepancy | Affects the audit? |
|---|---|---|
| DOC-01 | Hosting: `AGENTS.md`, `CONTRIBUTING.md` and the handoff say Railway. The repo now has Cloudflare Workers settings (`wrangler.jsonc`, `open-next.config.ts`) and commits `79c9cdb`, `67b01d1` configure them. | Yes: which deployment to measure for performance. |
| DOC-02 | Visual identity: the top of `design.md` adopts Avelune and says it wins; later sections and `feature-checklist.md` still require Roboto Flex and orange/purple. | Audit assumes Avelune, by the file's precedence rule. |
| DOC-03 | `docs/handoffs/CURRENT.md` does not cover the latest MCP server, Cloudflare and calendar commits. | No. Current code is the baseline. |
| DOC-04 | A 2026-10-09 note defers all testing; later sessions ran tests, and this project requires lint, build and regression tests per change. | No. The newer instruction is followed. |
| DOC-05 | Screen requirements not matching the app: Content Bank category/readiness/reuse and lead magnet filters, usage history before reuse, one capture box; Create post funnel stage and multiple supporting sources (the form offers one source); calendar list toggle; Settings tab names. | Yes: see CB-01, FIR-01, FIR-05, FIR-08, CA-04. |
| DOC-06 | `design.md` describes Research with one saved prompt and an "Advanced" block; the app now has a prompt manager and three tabs. | Yes: confirm which is intended before redesigning Research. |
| DOC-07 | `design.md` says phone widths were not verified in a real viewport. They were checked at 375px in this audit (see sections 5, 9 and 14). | No. |
| DOC-08 | `CURRENT.md` (2026-10-12 entry) says nothing was removed when Content Bank filters moved. The Category filter was removed (`0ee4724`). | Yes: CB-01. |
| DOC-09 | `design.md` lists Research "Save to Content Bank" as not built; the button exists on briefing findings. | No. |
| DOC-10 | `design.md` section on Create post lists post type and funnel stage as main controls; they were removed in `faeb138`. | Yes: FIR-01. |
| DOC-11 | `design.md` says the entry detail view offers Create post, Add to calendar and Use in newsletter; the detail view renders none of them. | Yes: CB-12. |

Reading limits: `CURRENT.md` was read to line 315 and from line 579; lines 316 to 578 were searched, not read. `IMPLEMENTATION-PLAN.md` by headings only; the product spec sections 2 to 7 on screens; `design.md` in parts.

## 14. UX-01B results: populated screens

### 14.1 Method and coverage

Owner-selected workspace: Avelune Collective, read-only. App: production build of committed `67b01d1` in an isolated copy, local port, **live database**, AI key deliberately disabled. Measured at 1280x800 and 375x812 where stated; some checks ran at the pane's own width.

Before browsing, page and query files were checked for writes (none). Afterwards the server log of Supabase requests showed only GET and HEAD, plus three POSTs that create temporary image links. No insert, update, delete or database function call was logged.

Data present: 12 Content Bank entries (all "Experience"; 11 reserved, 1 used; none eligible), 2 posts awaiting review, one month with 12 slots (1 drafted, 1 failed draft, the rest reserved), 4 research prompts with briefings, 1 newsletter edition stopped at "needs sources".

Covered: Content Bank, entry details and usage history, entry import; Posts (both tabs), post review, post edit; Create post (blank and ineligible source); Calendar, slot dialog, Add entry; Research list and one briefing; Newsletter list, edition, new edition; Settings business setup.

### 14.2 Separate records for the six defects the owner named

| Defect | Status | Verified | Not verified / suspected |
|---|---|---|---|
| Category switch erases form input (BUG-02) | **Verified** | Reproduced in the browser. | Cause (uncontrolled fields unmounting) is read from code. |
| Post instructions lost on navigation (BUG-11) | **Verified** | Topic and Instructions both empty after leaving and returning. | Cause: form state is local to the page (code). |
| Silent truncation of imported content (BUG-03) | **Verified** | 35,000 characters in, 30,000 kept, no warning. | Whether any stored entry was already cut: unknown. |
| Company deletion SQL incompatibility (BUG-01) | **Verified by failing test** | `operator does not exist: text = uuid`. | Root cause is likely, not proven; effect on the production database not tested. |
| Research permission message (BUG-05) | **Message verified** | "You cannot run web research" shown to an Account Admin beside Run buttons. | Suspected cause: catch-all branch in `web-research/research-workbench.tsx:~388`. Whether the server would allow a run was not tested (paid action). |
| Repeated authentication and user lookups | **Verified** | `auth.getUser` and `profiles` each twice per request (section 9). | The time a fix would save in production. |

**SEC-01:** a security matter outside UI scope was reported to the owner directly. Details are deliberately not written here. Do not run root-level setup scripts against the live project. Status 2026-12-04: code side committed (`f0c3d83`); the owner reports the manual follow-up complete (not independently checked).

### 14.3 New findings

Classes as in section 5. All "seen" on populated screens unless marked code.

| ID | P | Class | Finding |
|---|---|---|---|
| CB-10 | P1 | B | The list can be entirely unusable with no way forward: 0 of 12 rows offer "Create post". Each row repeats an "unavailable" sentence; none says what holds the reservation. |
| CB-11 | P2 | A/C (FIR-09) | Internal `[month-plan:…]` tag visible in Raw notes. |
| CB-12 | P2 | B | Entry details (about 515px) offer no Create post, Add to Calendar or newsletter action (code + seen). |
| CB-13 | P3 | C | Month-plan briefs appear as "Experience", like captured experiences. Reporting only. |
| CB-14 | P2 | A | Rows are 102 to 124px; "Advanced" starts near y=1397 at 1280x800 and y=2932 on a phone. Usage filter "unused" gives zero rows with a message about search only. Filters reset on reload. |
| CP-05 | P2 | A/B | With an ineligible source, every field stays editable. The reason is at y=374; the disabled "Draft post" is at y=976 on an 818px screen. |
| CP-06 | P3 | A | Post template list jumps C to E (D is hidden when it does not apply). |
| PR-10 | P2 | A | One state, five wordings: "Needs you", "Review · n", "Draft ready", "Review" badge, "Needs Review". |
| PR-11 | P2 | B | Two stacked tab rows; "All posts" cards are about 270px each; Delete shown on every card. Row titles in "Needs you" are truncated and not clickable. |
| PR-12 | **P1** | B | Post review at 1280x800 is 3654px. Approve, Request edits, Reject and Edit are at y≈1944; Risk Notes sit in the right column near y=2623, past the decision. |
| PR-13 | **P1** | B | Phone: page 6062px; sticky decision bar 207px of 812; Risk Notes at y=5099. A person can approve without reaching them. |
| PR-14 | P2 | A | Post editor box is 360px high for 1457px of text. |
| CA-07 | P2 | A | Calendar chips are 124px wide and cut titles after about 12 characters. |
| CA-08 | P2 | A | Drafting panel names slots "Slot N" with no date; its button is near y=1934. |
| CA-09 | P2 | B | A reserved slot's dialog offers only "Remove from calendar" and Close: no route to the entry. |
| NL-04 | **P1** | B | New edition: all 12 sources disabled, "Draft edition" disabled, status text such as "reserved · 0 prior uses" but no reason. |
| NL-05 | P3 | A | Failed-edition explanation uses "S01" and "ledger". |
| RS-05 | P2 | A | Each finding has eight action buttons plus batch queuing; "Save" beside "Save to Content Bank", "Reject" beside "Archive finding". Three findings make a 3350px page. |
| RS-06 | P3 | A | Briefing rows often titled only "Partial coverage"; internal finding IDs shown. |
| ST-04 | P2 | A | 1,500-character values shown in boxes about 82px high. |

Confirmed on data: CB-01, CB-02, CB-03, PR-01, PR-05, PR-06 (not sticky on desktop, as `design.md` line 22 describes), PR-07, CA-06.

Keep: Calendar "Add entry" explains clearly why nothing is available; reuse that pattern. No sideways scrolling on the phone screens checked.

### 14.4 Feasibility: category filter and in-form source selection

**Category filter:** restoring a screen control only. Apply it with the other filters (`matchingEntries` in `content-bank-panel.tsx`) so tab counts stay correct.

**Filter relocation:** presentation. Reverses the `design.md` task T3 decision, so update that file in the same change.

**Source picker:**
- Unchanged: the submit payload `{ mode: "content_bank", sourceId, sourceType }`, server eligibility checks, and reservation at submit (`standalone-brief-service.ts`).
- Reusable: `getContentBankEntries` and `contentBankOption` already compute eligibility and reason text.
- Constraint: `posts/new/page.tsx` keys the form by source, so a picker that only changes the URL rebuilds the form and discards typed text.
- Option A: navigate to the existing URL. Least code; loses typed text unless carried over.
- Option B (**recommended**): pass the entries to the form and hold the selection in form state. Keeps typed text. Prefill Topic and Takeaway only when blank (owner decision).
- Either way show ineligible entries with their reason. A list of eligible entries alone would be empty for Avelune, with no explanation.

### 14.5 Safe method for the remaining states (proposed, not set up)

| Option | Isolation | Setup | Limits and risks |
|---|---|---|---|
| 1. Existing tests (`tests/support/pg-harness.ts` in-memory database; `renderToStaticMarkup` tests) | Complete | None to run; a render script to view markup | Cannot serve the app: no layout, styling or interaction evidence. |
| 2. Temporary mock Supabase server outside the repo, with the isolated build pointed at it | Complete if the build has a local URL, a fake key, no service key and no AI key | Write the mock, rebuild the copy. No new dependency | Hand-made emulation: no row-level security, may differ from real queries. Label findings "mock". |
| 3. Separate real database | Separate project | Docker and Supabase CLI (neither installed), or a new hosted project (owner account) | Most faithful; most setup; keys to manage. |
| 4. A few synthetic entries in the Avelune workspace | **None: writes to the live database** | Explicit authorisation | Fastest and faithful for source selection. Creating entries calls no AI. Mark them "UXTEST"; archive afterwards (deletion is permanent). Does not produce post or newsletter states without AI spend. |

Recommendation: option 4 for the pilot only, if Avelune is a demonstration workspace; otherwise option 2. Generated states need stubbed AI or an approved spend.

### 14.6 Readiness for UX-02

Ready for design direction on Content Bank, Create post, post review, Posts and Calendar, from observed data. Not ready to finalise designs for eligible-source, resource, approved or published post, and newsletter reading states. UX-02 has not started and needs the owner's approval.

## 15. Implementation: consolidated refinement (2026-12-04)

Base `5b774c3`, directly on `main`, pushed as `ed1cff1`. Classes: A presentation only, B behaviour-preserving UX. No Class C change was made. No migration, dependency, environment variable, API, server action, RLS, prompt, model, validation rule or default changed.

### 15.1 Changes by module

| Module | Change | Class |
|---|---|---|
| Shell | "Skip to content" link. Phone header shows "Virel" and the company name instead of repeating the page title. Unique document titles. Tab rows move with arrow, Home and End keys. Breadcrumb headers keep the action beside the title on phones. Sign-in page uses the standard field and button shapes. | A/B |
| Content Bank | Category filter restored. Category, readiness and usage filters moved above the list (same default values) with a count and "Clear filters"; tab counts follow them. Separate "No matching entries" state. Row title opens details. Denser rows. Unavailability reason on one line with "See usage". Details offer Add to Calendar, Use in newsletter and Edit with the same eligibility rules. Internal month-plan marker hidden on display only. Archive confirms in the app dialog with the same message. | A/B |
| Create post | A Content Bank entry can be chosen on the form ("Content Bank entry" source), with search, eligible entries first and ineligible ones disabled with their existing reason. Typed text is kept; Topic and Takeaway are filled only when blank or untouched. Action bar sticky, with the reason beside a disabled button. Shorter helper copy; duplicate Source label removed. | B |
| Post review | Risk notes then Proof notes lead the side column. Decision bar sticky at every width with "Check risk and proof notes". Reason shown for disabled decision states. Raw JSON replaced with labelled rows. One status wording. Duplicate version removed. | A/B |
| Post editor | Text box grows with the text (up to 70% of the screen height). Save bar sticky. | A |
| Posts | Filler description removed. View and status tab kept in the URL. "All posts" is a dense list with linked titles. | A/B |
| Calendar | Legend includes the outcomes present. One "Generate month plan" on an empty month. Reason beside a disabled Replan. Two-line chips with full title on hover. "Draft posts" link to the drafting panel. Drafting slots named by date. Duplicate notice removed. | A/B |
| Newsletter | Reason shown when "Draft edition" is disabled and on single-use sources. Chosen-source count. Content Bank link in the empty state. Sticky action bar. Plain placeholder and group labels. | A/B |
| Research | Plain descriptions. "Research prompts". Findings jump list when there are more than two. Finding count on briefing rows. Clearer action helper text. Accessible archive button. | A/B |
| Settings | Sticky save bar with an "Unsaved changes" marker (it never claims anything was saved). Long text fields size to their content. Repeated headings and descriptions removed. | A/B |
| Forms | New shared `Select`. Cyan text on white replaced with the link colour. | A |
| Design record | "UX standards (2026-12-04 refinement)" added to `design.md`; the older Advanced-link, phone decision-bar and loading-state lines corrected. | n/a |

### 15.2 Findings: status now

| Status | IDs |
|---|---|
| Fixed | BUG-07, 08, 09, 10 · CB-01, 02, 03, 05, 07, 12 · CP-01, 05 · PR-01, 04, 06, 12, 14 · CA-02, 07, 08 · NL-04 · ST-04 · GL-06 |
| Partly | CB-09, 10, 11 (display only), 14 (filters still reset on reload) · CP-03 (required fields not marked), 04 ("(ColdIQ)" labels kept; existing tests assert them) · PR-05, 07, 09, 10, 11, 13 (notes are linked and reordered; approval is not gated) · CA-01, 03 (no path from a slot dialog), 06 · RS-01 (tab "Curated Sources (A/B/C)" and "Tiers" remain), 02, 05, 06 · NL-01 (link, no source search), 03 · ST-01 (no warning on leaving), 03 · GL-02, 03 (arrow keys, no tab panels), 04, 07 |
| Open, safe to do later | CB-04, 06, 08 · CP-02 (needs approval as FIR-11), 06 · PR-02, 03 · CA-04, 09 · RS-03 · NL-02, 05 · ST-02 · GL-01 (legacy class names), 05 (44px phone targets) |
| Left on purpose | RS-04: closing the New prompt form on Escape would discard typed input. |
| Not fixed: functional | BUG-01, 02, 03, 04, 05, 06, 11, 12, 13, 14 |

No "Overview" screen exists to refine: the route redirects to Posts.

### 15.3 Files

New: `src/components/ui/select.tsx`, `src/features/posts/generate/content-bank-picker.tsx`, `tests/create-post-source-picker.test.ts`.

Changed: `design.md`, `docs/ux/UX-HANDOVER.md`, `docs/handoffs/CURRENT.md`, and under `src/`:
- `app/`: `layout.tsx`, `login/page.tsx`, `no-access/page.tsx`, `clients/page.tsx`, `account/password/page.tsx`, `change-password/page.tsx`, `oauth/authorize/{page,consent-client}.tsx`
- `app/client/[client_id]/`: `calendar/{page,loading}.tsx`, `content-bank/page.tsx`, `newsletter/{page,loading}.tsx`, `posts/{page,loading}.tsx`, `posts/new/page.tsx`, `posts/[post_id]/{edit,review}/page.tsx`, `research/{page,loading}.tsx`, `settings/{page,loading}.tsx`
- `components/`: `app-shell/{app-shell,mobile-client-nav}.tsx`, `shared/destructive-confirm-dialog.tsx`, `ui/{page-header,segmented-navigation}.tsx`
- `features/`: `auth/login-form.tsx`, `calendar/{calendar-drafting-panel,calendar-view,generate-month-plan-dialog}.tsx`, `content-bank/{content-bank-panel.tsx,schemas.ts}`, `newsletter/{new-edition,newsletter-list}.tsx`, `posts/{posts-landing,posts-view}.tsx`, `posts/generate/{standalone-post-form.tsx,standalone-source.ts}`, `posts/review/{post-editor,post-review-actions}.tsx`, `research/web-research/{prompt-manager-panel,research-workbench}.tsx`, `setup/{business-context-form,business-context-section}.tsx`

Not part of this work and still uncommitted: `docs/content-resource-framework-type.md`, `resources/craft/linkedin-writing-guide.md`. Never stage `.claude/`, `supabase/.temp/` or the duplicate wireframe export.

### 15.4 Design decisions and things to know

- Filters above lists reverses the task T3 "Advanced" decision for Content Bank.
- Create post opened without an entry in the URL now reads the Content Bank once per view (not awaited, so the form is not delayed) and sends entry details to that page, the same data the Content Bank page already sends the same user. Submit payload, eligibility and reservation are unchanged. A load failure shows a message in the picker.
- The existing test for "points to Content Bank" now covers only the case where no picker is offered.
- The picker was checked in a browser only with ineligible entries. Choosing an eligible entry is covered by neither a browser check nor a new test.
- The phone decision bar on post review is 207px of an 812px screen, the same as before this work. Shortening it is a good next step.
- Tools: the Frontend Design plugin was offered for installation but not enabled; its published guidance was read instead. Lighthouse, Chrome DevTools MCP and new product or component-library benchmarking were not run in this phase (section 8 is the earlier benchmark). The existing components and tokens were reused; no dependency was added.
- A deliberate frontend performance change was not made, and performance was not re-measured. The server wait (section 9, FIR-06) is unchanged.

### 15.5 Validation

| Check | Result |
|---|---|
| `npm run lint` | Pass |
| `npx tsc --noEmit` | Pass |
| `npx vitest run` | 653 of 654 pass, 80 files. The one failure is BUG-01, the known baseline (before: 651 of 652; the 2 extra tests are new). No test was changed. |
| `npm run build` | Pass, on an isolated copy (the working tree would regenerate a tracked file from the uncommitted writing guide) |
| 1280x800 browser | Content Bank, Create post, post review, editor, Posts, Calendar, Newsletter new, Research, Settings checked; no console errors seen on the pages read |
| 375x812 browser | No horizontal scrolling on Content Bank, Create post, post review, editor, Posts, Calendar, Newsletter new, Research, Settings |
| Keyboard | Skip link is the first Tab stop; arrow keys move tab focus; Escape closes the archive dialog and returns focus; nothing was archived |
| State | Posts tab and status survive a reload and switching views; Settings "Unsaved changes" appears after typing; nothing was saved |
| Diff review | Complete for `src/`. It found two defects in this work, both fixed: the unsaved marker vanished after a failed save, and the Posts status tab could drift from the address |

Not verified: the "Not saved" marker after a failed save (it needs a real save attempt), Lighthouse or Core Web Vitals after the change, screen reader, restricted-user views, approved or published posts, eligible sources, newsletter outline and read screens, any AI generation, the deployed site.

Screenshots: `qa-artifacts/2026-12-04-refine/before/` and `after/` (gitignored, local only, content text masked).

### 15.6 Deferred functional recommendations

Each needs the owner's approval. Details are in sections 4 and 10.

| Item | Affects | Risk | Recommended |
|---|---|---|---|
| BUG-02 category switch erases input | Entry form | Must not change which fields are saved per category | Keep typed values in form state |
| BUG-03/04, FIR-07 silent truncation and overwrite on import | Content Bank capture | Changes import behaviour | Reject over-limit files; confirm before overwriting |
| BUG-11/12, FIR-11 unsaved text lost | Create post, editor, Settings | Adds a prompt to navigation | Warn before leaving |
| BUG-05/06 research message and dead button | Research | Touches permission messaging | Fix the final branch; point the button at the prompt manager |
| BUG-14, FIR-10 newsletter reuse offered for a single-use entry | Newsletter | Must match the database rule | Apply the same rule to preselection |
| BUG-13 usage link opens the wrong month | Content Bank | Low | Pass `?month=` |
| BUG-01 company delete script | Admin script | Permanent deletion | Compare only uuid `client_id` columns, keep the safety net |
| FIR-02 posts search and filters | Posts | Hidden items look missing | Client-side filter after approval |
| FIR-04 click a day to add | Calendar | Changes the default date | Optional |
| FIR-05 reuse and lead magnet filters | Content Bank | Low | Optional |
| FIR-06 repeated user and access lookups | All signed-in pages | Security-sensitive | Profile, then cache per request with access tests |
| FIR-01 Post type and Funnel stage | Create post | Changes generation inputs | Decide, then update `design.md` |
| PR-13 approving without reading notes | Post review | Changes approval workflow | Leave as is unless the owner wants a gate |
