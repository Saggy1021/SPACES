# SPACES v2 — Google Antigravity implementation handoff

Paste the content below into Antigravity's agent chat while the existing `spaces-v2` project folder is open. The bundled Stitch designs are the user's approved visual direction, not a working application.

---

## Role and objective

You are my senior full-stack engineer. Continue my existing Spaces v2 project. Build a secure, fast mobile-first personal/shared organiser for me, family and colleagues, using the exact visual direction in my Google Stitch export. I am not a developer: provide simple explanations, complete working source files, exact setup commands and a short acceptance checklist after each vertical slice.

**Do not start a new app or replace the backend. Do not convert this to a static website or AI Studio app.** Continue from the existing Next.js project. My approved stack is Next.js App Router + TypeScript, Supabase PostgreSQL/Auth, Vercel deployment, Google identity sign-in, and Google Drive file storage. INR is the initial default currency and Asia/Kolkata is the default timezone. Prioritise mobile accessibility, speed, reliability, privacy and low fixed cost.

## Files and initial inspection

Open the current project root (the folder containing package.json). Read these first:

- README.md and TEST-RESULTS.md
- package.json and package-lock.json
- app/page.tsx, app/actions.ts, app/space-form.tsx, app/layout.tsx, app/globals.css, app/manifest.ts
- app/auth/callback/route.ts, proxy.ts, lib/supabase/config.ts, lib/supabase/server.ts, lib/spaces.ts
- supabase/migrations/001_foundation.sql and tests/privacy.test.mjs
- stitch-designs/spaces_design_system.md
- Every stitch-designs/<screen-name>/code.html and its relative images directory.

If the design ZIP was manually extracted into an extra nested folder, locate spaces_design_system.md and resolve the root relative to it. Do not rename or delete the original references. Do not deploy those raw HTML files to the public directory.

The original completed Slice 1 is version 0.1.0. It already implements Google OAuth/PKCE integration, server session validation, automatically creates one private Personal Space, creates/edits shared spaces, and has database RLS with owner/admin/member/viewer permissions. The existing local PostgreSQL tests passed 12 privacy scenarios. Real Google login, hosted database and deployment must still be tested in my own accounts.

Check git status, inspect current changes, and make a reversible checkpoint before editing. Respect any existing local configuration or work. Do not overwrite my .env.local or delete data. If the current source is missing, ask me for the original Spaces-v2-Slice-1 ZIP; never recreate the secure foundation from ambiguous sample HTML. Use the lockfile and existing dependency versions; explain and seek approval before major upgrades or architectural changes.

Run `npm ci` if dependencies are not installed, then `npm test`, `npm run typecheck` and `npm run build` to establish the baseline. Report actual output and failures, rather than claiming success without running tests.

## Verified Stitch design inventory

There are 29 actual HTML screens and eight asset entries (four unique images plus repeated copies). The design-system markdown refers to component sticker sheets in components/, but that folder is NOT in the export. Derive shared components from the supplied HTML instead of assuming these files exist.

All 81 relative anchor links in the export point to nonexistent local filenames. The folder names use underscores and the files are named code.html, but the anchor targets use alternate hyphenated folders and PascalCase .html names. Recreate navigation using Next.js routes, Link, server actions, accessible menus and buttons. Do not copy these anchors literally. Most pages are visual mockups with placeholder people, transactions, amounts, dates, files and inactive button markup. The login anchor directly opens the fake dashboard; replace it with the existing real Google OAuth server action. The PIN screen must never provide a simulated unlock that exposes data.

### Screen/source to implementation map

Route paths below are suggestions. Use a coherent route structure with actual UUIDs, and keep existing OAuth callback and useful existing URLs compatible. Do not duplicate or expose demo-only routes. Implement in checkpoints; do not advertise unimplemented functionality as working.

| Exact Stitch folder under stitch-designs/ | Intended app screen / route | Slice |
|---|---|---|
| login | / — unauthenticated entry | 1 UI |
| all_spaces_3d_rooms | /spaces or authenticated / — user spaces, room dock, filters, quick actions | 1 UI |
| create_space | /spaces/new — presets and real creation form | 1 UI |
| space_overview | /spaces/[spaceId] — dynamically populated selected space | 1 UI; later live modules |
| space_settings | /spaces/[spaceId]/settings — real settings, role-sensitive | 1 UI; later lifecycle |
| account_google_drive | /account — real profile/sign-out; Drive section later | 1 UI / 3 |
| people_connections | /people or /spaces/[spaceId]/members — authorised relationship graph and equivalent accessible list | 2 and 6 |
| expenses | /spaces/[spaceId]/expenses | 2 |
| add_edit_expense | /spaces/[spaceId]/expenses/new and /expenses/[expenseId]/edit | 2; 7 and 9 |
| balances_settle_up | /spaces/[spaceId]/settle-up | 2 |
| copy_move_item | Shared transfer dialog/page taking verified source item and destination | 2–4 and 6 |
| files_locker | /spaces/[spaceId]/files | 3 |
| upload_file_details | /spaces/[spaceId]/files/upload and file detail view | 3 |
| notes_reminders | /spaces/[spaceId]/notes | 4 |
| add_edit_note_or_event | /spaces/[spaceId]/notes/new and /notes/[noteId]/edit | 4 |
| calendar | /spaces/[spaceId]/calendar | 4 |
| notifications | /notifications | 4 in-app; 5 background |
| app_notification_settings | /settings — notification, appearance and motion preferences | 5 and 14 |
| members_invite | /spaces/[spaceId]/members — member roles and invitations | 6 |
| accept_invitation | /invite/[token] — sign in, inspect and accept/decline validated invite | 6 |
| ai_receipt_scanner | /spaces/[spaceId]/expenses/scan | 7 |
| recurring_expenses | /spaces/[spaceId]/expenses/recurring | 8 |
| budgets_categories | /spaces/[spaceId]/budgets and category management | 10 |
| bulk_import | /spaces/[spaceId]/expenses/import | 11 |
| document_expiry_tracker | /spaces/[spaceId]/files/expiries | 12 |
| reports_analytics | /spaces/[spaceId]/reports | 13 |
| global_search | /search — authorised cross-space search | 13 |
| personal_space_lock | /personal/unlock — optional actual reauthentication gate; not a substitute for RLS | dedicated security slice (propose before enabling) |
| security_lock_settings | /settings/security — genuine security preferences and session controls | dedicated security slice (propose before enabling) |

Build missing screens and interaction states by following the shared design language: join by code, secure file preview/download, exact/percentage split editor, recurring schedule editor, edit/delete confirmation, bulk selection, invitations/revocation, mobile account/accessibility settings, token expiry/invalid states, signed-out/locked states, genuine error/loading/retry/empty screens, offline conflict resolution, confirmation before copying personal data, transfer progress/partial failure, account deletion and export only with safe lifecycle rules. Provide Help/Privacy/Terms only with accurate user-facing content; do not invent legal promises or placeholder links. Do not claim these supplemental screens have already been designed in Stitch.

## Approved visual direction

The design source of truth is the user's actual 29 Stitch HTML files and spaces_design_system.md. Preserve their distinctive dark-first Spatial Liquid Glass design, not the warm teal appearance of the old v1 interface. Reuse visual hierarchy, navigation and room assets rather than redesigning arbitrarily.

- Background obsidian #0B0E14 / #10131A; light text #E1E2EB; primary luminous cyan #57F1DB; secondary volt lime #9DDF2E; warning amber #FFD1AA. Use the remaining token palette from the design system.
- Typography: Wix Madefor Display for hierarchy, Instrument Sans for interface, Red Hat Mono for currency and dates; tabular numeral alignment. Use local/subset fonts where practical, appropriate fallbacks, and avoid third-party font calls from sensitive contexts.
- Frosted, translucent card surfaces with specular borders, 24px glass room cards, pill controls and floating bottom dock; respect safe areas, with sufficient scrolling clearance. Desktop must adapt to larger screens without stretching mobile cards awkwardly.
- 3D architectural room imagery, textured dark gradients and restrained animated cyan/lime particle fields. The export uses 2D canvas drawing for some spatial illusions; do NOT interpret that as a requirement to build a large WebGL engine. The visual treatment should not delay useful screen rendering.
- The actual root screen uses a dock labelled Spaces, Room, People; inside a room the overview uses Overview, Expenses, Calendar, Notes, Files tabs. Integrate one consistent navigation architecture: global Spaces, selected Room, People, global Search and Notifications, and account access. Room navigation must reference the selected authorised UUID. Create/New/Quick Add must expose only supported actions.
- Keep the People connection graph visually coherent but generate nodes only from membership-authorised data. Provide an equivalent keyboard/screen-reader-friendly list, even if the canvas is unavailable. No global user directory.
- Design for touch first: minimum 44px targets, semantic labels and visible focus rings, keyboard navigation, high contrast over glass, responsive text scaling, actionable validation messages and focus-managed modal sheets.
- Optimise canvas: only mount on screens that need it, cap pixel ratio, keep particle count modest, stop requestAnimationFrame and remove resize/pointer listeners on unmount, pause on hidden tabs, respect prefers-reduced-motion, and provide a motion/3D toggle. No decorative animation can block editing, navigation or authentication. Static gradient/image fallback for low power or reduced motion.
- Use the supplied images (four unique images with repeated copies); deduplicate and optimise them with appropriate sizes/compression while retaining the original references. Do not download unknown images or copy external websites.
- Introduce a reusable design-token layer and React components, such as AppShell, RoomCard, SpaceHeader, SpaceTabs, FloatingDock, GlassCard, Button, Chip, FormField, Dialog, ConfirmSheet, EmptyState, Toast, Money, FileCard and MotionCanvas. Extract these from supplied HTML, not from nonexistent sticker sheets.
- Raw reference HTML uses Tailwind CDN, per-page styling/scripts and external fonts. Convert to maintainable React/Next.js and bundled CSS or locally compiled Tailwind if justified. Never inject complete untrusted HTML/scripts, use dangerouslySetInnerHTML for arbitrary export content, load Tailwind CDN at runtime, or leave global copied scripts and duplicated page-level style blocks. Fix all anchors and button behavior. Do not render sample user names, sample balances, fake Drive connection, example currency figures or fake receipts as if real.
- Stitch sample money includes USD/JPY; use real space currency and default INR, and the existing server-supported currencies in Slice 1. Do not add JPY until correct minor-unit precision is implemented. Do not silently change the migration's validated colour values. Use a visual swatch-to-existing-allowed-colour mapping or propose a NEW migration if more colour values become necessary. Keep mock sample records out of production.

## Mandatory architecture and security constraints

The non-negotiable requirement is real privacy. Do not reduce any existing RLS or add a service-role bypass for convenience. Do not use UI-only filtering to secure any data.

### Identity and privacy

- Retain the existing server-side Supabase SSR/Google sign-in implementation and the trusted APP_URL callback. Use verified auth identity on protected pages and actions. No fallback anonymous identity, no "demo login", no client-only login shortcut.
- One automatically created Personal Space per account. Its name and personal kind remain protected. Only this account may access its contents. No joining, invitations, public links, additional members, sharing the entire Personal Space, or changing it into a shared space. A new signed-in user receives their OWN distinct Personal Space.
- Shared spaces start only visible to their owner. Invitation grants access to that space alone; never to any other space. All reads and writes are scoped by active membership, RLS and role. Never send other users' private data to the phone and then hide it. Re-check permissions at every protected operation.
- Preserve owner stored in spaces.owner_id, roles in space_members, shared-only composite FK, unique partial index for Personal Space, fixed search paths and narrow RPCs. Direct mutation grants remain revoked as provided. Extend via numbered migrations (002, 003, etc.), never edit/re-run an already applied migration. Keep automated privacy tests and add new ones for every table or RPC.
- Roles: owner controls settings, storage and members; admin may manage shared settings/members (cannot appoint owner/admin or change ownership), member creates/edits/deletes own content and views permitted shared records; viewer is read-only. Owner/admin can manage other members' records under the approved matrix. Convert mock "Editor" role into the actual authorised role (Member or Admin as explicitly selected), never introduce an uncontrolled role. Only real role labels in production.
- Verify invitation recipient's authenticated identity, bound email or appropriate join-code policy, expiry, one-time redemption, rate limiting, and revocation. No self-joining private spaces or self-promoting. Keep removed member identity for historical financial accounting and revoke subsequent reads/writes. Never expose private user data or membership from other spaces.
- The extra lock is optional defence for an existing authenticated account, not end-to-end encryption. Keep the original server membership check independent. Before implementing PIN/passkeys, propose a concrete server-backed reauthentication design with rate-limited attempts, securely stored verifier / WebAuthn challenge verification, short-lived unlock state and no locked-space data in responses, search or notifications. No hard-coded PIN, simulated biometric, localStorage-only PIN or fake session revocation. If it cannot be made secure, keep it unavailable until approved.
- Private pages and APIs must not be shared-cached, including Next route/data cache and PWA service workers. Do not cache private records offline until explicit authenticated per-user isolation, purge on logout/revocation, sync and device risks are tested. Preserve no-store behavior.
- Secrets stay in server-side deployment configuration. Never request passwords or API secrets in chat; never create invented values or put Google tokens/Supabase service or secret keys in exported HTML, source bundles, localStorage, client environment or logs. Give exact dashboard instructions for credentials and allowed callbacks. Google identity consent is separate from Drive consent. Do not request unnecessary OAuth scopes.
- No paid subscriptions, commercial hosting activation, API key creation or external deployment without my approval. Explain applicable free tiers and verify current provider limits before enabling a feature.

### File locker: Google Drive, per-space owner

Actual file contents are stored in each Space OWNER's authorised Google Drive, while Supabase stores file metadata and ID references. Even if a member uploads a receipt it is written to the owner's Drive for that space.

- A space owner connects Google Drive separately with the limited drive.file scope and appropriate offline consent. Store encrypted refresh credentials in server-only storage. No service account pretending to be consumer My Drive owner; request proper owner consent. No service/secret credentials to frontend or members.
- Space folders addressed by stable IDs under the owner's Spaces folder. Private default, never turn on anyone-with-link permissions. Member view/upload/download/delete permissions mediated by authenticated server endpoints; re-check membership and verify the requested file belongs to its asserted space. Provide direct Open Drive only when the owner/caller has legitimate direct access there, not as the default member delivery mechanism.
- Design for resumable/bounded uploads and downloads that fit the hosting environment's actual limits. No unlimited buffered proxy, no public links, no exposing owner refresh/access token or unvalidated arbitrary Drive ID. Validate sizes, MIME/content and names, prevent unsafe active-content inline previews, use safe download headers, bounded retries, cleanup on failure and rate limits. Test Drive disconnection, quota limit, external deletion and partial upload.
- An owner can manage their Google Drive outside Spaces, so warn if external folder sharing/connection changes may bypass app-level controls. Do not claim the app can revoke copies previously downloaded by another person.
- Avoid cross-owner transfer that merely changes space_id while leaving the source Drive ID. Use independent destination-owned copy and verify metadata and content/size (checksum when feasible) before completion. If both owners differ, use the correct authorised source and destination connections. Keep source unchanged for Copy; for Move delete only after verified destination copy and valid permission/financial rules. Handle retries idempotently, failures cleanly, and never lose originals. Disable ownership transfer and destructive space deletion until safe data/Drive lifecycle is designed.

### Copy and move workflow

This is a core feature, particularly Personal Space → shared space. Use the exact copy_move_item design as the baseline, but make default **Copy** not Move. Default attachments OFF when copying private records. Do not assume the destination from the design's hardcoded "Confirm Copy to Personal Space" text.

- User selects item(s) and an eligible destination with write permission. Validation includes source read permission, source delete permission for Move, destination create permission, currency compatibility, membership and file connection/size.
- Show name of item, source, destination, relevant access roles (members of destination, including future members), what fields and optional attachments will be shared; explicit privacy confirmation resets when destination/options change. Warn shared copies and downloaded data cannot be recalled by deleting the original.
- Copy creates an independent record with new identity; no exposed link/reference to original's private location or metadata. For expenses require payer, split members and currency/amount review; default private expense doesn't silently create debt. Never change INR to USD by relabelling. For shared expenses, block Move when it would rewrite settled or outstanding financial history unless an explicitly understood balancing flow exists.
- Record transfer status/idempotency result and safe audit information without leaking source-private information to destination members. For notes/reminders ask whether to copy scheduling/reminders; avoid duplicate notifications. Show progress, retry and safe cancellation; block double-click/replayed requests.
- Implement per-module with tests, not merely a button. Bulk operations come after safe individual transfers. In Slice 1 no expense/file/notes transfer is live yet.

### Expense accounting

- Store amounts in integer minor units; deterministic rounding shares summing to amount. Preserve original balance rule: net[payer] += amount; for each split participant net[participant] -= their share. Equal split first; exact/percent later. Record settlement as categorised payment with correct payer/payee adjustment and exclude Settlement from spending totals, budgets and category charts.
- Preserve largest-first greedy creditor/debtor matching and existing 0.5 major-unit tolerance unless I approve a change. Do not claim greedy is always mathematical minimum. Display user's balances across history vs selected-month spend distinctly. Use Intl.NumberFormat('en-IN') with the space currency. Freeze currency once transactions exist or require a properly approved migration. Different currency totals stay separate.
- Atomic writes for payer/splits/expense; unique idempotency and constraints; validate that participants are eligible and amounts positive, not NaN, within permitted range. Retain historical references if members leave; prevent invalid cross-space foreign references. Never use insecure spreadsheet formula exports; sanitise CSV values.
- AI reads receipt image after compression around 1600px, extracts title, merchant, amount, currency, date, category, notes. Treat AI output as untrusted structured data; validate, let user review, show currency mismatch, reject malformed/fake values; no auto-save. Manual entry remains free and usable. Use optional budget/rate-limited AI integration after approval; receipt processing must not expose secrets, over-share data or leave unnecessary images.

### Reminders and other modules

- Notes, reminders and events: date/time, reminder offset, weekly/monthly/yearly repeat; preserve original completion-based repeat semantics and fix month-end/leap-day behavior with an explicit tested recurrence rule. Show overdue/today/soon and calendar. Export .ics alarms with correct timezone and escaping; importing is not live sync.
- Use verified scheduler/background delivery for push/email, timezone-aware, idempotent with retries, preferences, privacy-safe notification content and membership recheck. Browser/OS support varies; no fake alerts or claims that background alerts always arrive.
- Recurring expenses: transactional idempotent generation, pause/resume, explicit start/end/frequency. Unequal splits (amounts/percentages) sum to total. Per-category budget alerts at 80/100%, not repeated spam. Bulk screenshot + CSV/PDF import reviewed and deduplicated, document expiry reminders, reports/global search filtered by access. Global search does not leak private items while extra lock is active.
- Keep manifest/installability and account sign-out functional; no sensitive data caching until full offline slice.

## Vertical slices and stop points

Work one verified slice at a time. **Only start Checkpoint A (Slice 1 UI integration) now.** The remainder is the approved roadmap, not permission to implement every module in one huge edit. Ask for approval to start the next slice after delivering the current one.

### Checkpoint A — Integrate the Stitch visual system into existing Slice 1

Deliver a working Next.js application with the new design and the same secure foundation:

1. Establish baseline build/typecheck/database tests. Review every reference and map real buttons/roles to current vs future capability. Explain missing dependencies / project setup, and proposed navigation, file changes and implementation.
2. Extract shared design tokens and reusable responsive components. Bundle CSS and assets. Use real Google login action, preserve callback and trusted env. Unconfigured state clearly tells me how to connect Supabase; do not fake a login.
3. Build All Spaces page with dynamic data from existing Supabase RLS. Personal Space shows a permanent lock badge representing account-only privacy; optional PIN/biometric screen NOT active yet. Show real Personal, Owned, Shared filters (no mock people, rooms, debts or percentages). Allow quick creation. Create form and presets persist actual name, approved icon/colour/currency/budget. Use existing tested RPCs.
4. Build space overview and settings from Stitch with real space data, no fake spending/transactions. Keep future feature tabs hidden or visibly marked as not available; no dead-end navigation that masquerades as a finished feature. Settings actions owner/admin only; no unimplemented archive/delete, invite, connect or sync operations. Account page real signed-in name/email and sign-out; Drive/notifications unavailable until respective slice. No force-enable PIN.
5. Keep existing privacy no-store and RLS guarantees. Do not change foundational migration just to fit a visual element. Ensure root links/URL guards remain correct. UI is data-driven, responsive dark-first, with reduced-motion fallback and no event listener leaks. Support desktop too.
6. Smoke-test using browser at 320, 390, 768 and 1440px widths, dark mode and reduced motion; inspect layout and all active controls, avoid horizontal overflow, ensure text and dock readable. Compare actual UI against references, without real personal data in screenshots. Without credentials, verify setup screen and separate test fixtures; document real OAuth/account tests as pending.
7. Run `npm test`, `npm run typecheck` and `npm run build`; fix errors. Do not delete or skip tests. Document which screens are actually complete, which are pending. Provide changed file list, exact local setup, screenshots or preview if available, and a small test checklist. Stop and ask me to verify/checkpoint before Slice 2.

### Subsequent roadmap (not authorised to implement yet)

- 2: Expenses, equal splits, settlements, spending/budget balance, filters, CSV, safe expense Copy/Move review and tests.
- 3: Separate owner Drive authorization, storage, receipt/doc uploads, previews/deletion, independent file Copy/Move and cross-owner transfer tests.
- 4: Notes/reminders/calendar and .ics, safe note transfers.
- 5: Real background push/email and preferences, in-app notifications.
- 6: Email/join invitations/roles/member revocation and authorised people graph; integration tests with two accounts.
- Dedicated lock checkpoint: propose optional real Personal Space reauthentication and implement after approval/security validation (always retain permanently private Personal Space rules).
- 7: AI screenshot/receipt scanning and review-before-save.
- 8: Recurring expenses.
- 9: Exact and percentage splits.
- 10: Category budgets and alerts, safe category lifecycle.
- 11: Multiple screenshots and CSV/PDF imports, duplicates.
- 12: Document expiry tracking.
- 13: Reports, analytics, monthly PDF export, global search.
- 14: Offline sync/conflict handling, bulk transfers, app preferences and performance refinements.

## Acceptance deliverables

At the end of EACH checkpoint give me:

- What works now, what is deliberately not implemented, relevant security limitations and actual test results.
- Files changed and how to revert/checkpoint.
- Full project files in the IDE with dependencies locked; no incomplete snippets in place of implementation.
- Numbered Supabase migrations only when needed, and exact safe setup/click instructions (do not ask me to share credentials).
- Exact commands and ten-minute phone-friendly test checklist. Provide any safe instructions for Vercel deployment, but DO NOT deploy on my behalf yet.
- Automated tests proving privacy: Account A Personal Space inaccessible to Account B, B's own Personal Space separate; no unauthorised role change, direct request by guessed UUID, revoked membership, cross-space IDs, file ID tampering, or locked-private search/notifications. An admin credential used only in isolated test fixture is not a substitute for tests as normal users. Report checks requiring actual hosted Supabase/Drive separately.
- Performance/accessibility checks and screenshots for implemented screens, plus explain any necessary deviations from Stitch's visuals.

Begin by inspecting the workspace, stating baseline test results, listing the Checkpoint A files you will change, and then perform Checkpoint A. Keep the next slice waiting until I approve it.

---
