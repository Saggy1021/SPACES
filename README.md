# Spaces v2 — Slice 1 (v0.1.0)

Mobile-first foundation for a private and shared organiser. This is the complete project source for the approved first slice. It is not a deployed service and does not require a paid account, AI provider, Google Drive permission or service-role key.

## What is ready

- Google sign-in via Supabase Auth; cookie-based sessions, server-side verification, sign-out.
- A unique, permanently owner-only **Personal Space**, automatically created on the first successful signed-in app visit.
- Create and edit shared spaces with an emoji, colour, currency and monthly budget.
- Mobile navigation and one-tap space switching; desktop sidebar; automatic system dark mode.
- PostgreSQL row-level security (RLS) for every space and membership.
- Owner, admin, member and viewer role groundwork. Only owner/admin can edit settings; invited accounts cannot access a Personal Space.
- Home-screen manifest and icons. Browser installation depends on browser/platform; no offline data caching.

**Not yet included:** live invitations, member management UI, expenses, splitting, settlements, Google Drive authorisation/storage, item copy/move, notes, calendar, notifications, AI scanning, separate PIN/biometric lock, bulk transfers, space deletion or offline synchronisation. This release deliberately shows empty states rather than fake data. Do not start storing sensitive information until the subsequent feature-specific security tests pass.

## 1. Get the software

Use a Windows, Mac or Linux computer for the initial setup. Once deployed, you can use Spaces on your phone.

1. Install Node.js 24 LTS from https://nodejs.org/ (Node 22 or newer is required).
2. Download and unzip the project bundle. Open its `spaces-v2` folder in an editor such as VS Code (https://code.visualstudio.com/).
3. Open the editor's terminal in the project folder. Verify Node and install the exact locked dependencies.

```sh
node --version
npm --version
npm ci
```

Everything below is free to try within applicable provider limits. No API keys are invented or included. Do not send any keys, passwords or client secrets in chat.

## 2. Create the database (Supabase)

1. Visit https://supabase.com/dashboard and sign in. Create a **new** project (choose a free plan if suitable, a strong database password, and a region near you if available). Save the password privately.
2. In the new project's SQL Editor, choose New query. Open `supabase/migrations/001_foundation.sql` locally, copy its entire contents, paste into the SQL Editor, and click Run once.
3. Confirm the query completes without errors. The Table Editor should contain `spaces` and `space_members`. RLS is enabled on both. Do not disable it.
4. In the project's **Connect** dialog/API Keys settings, find the Project URL (for example `https://YOUR_PROJECT_REF.supabase.co`) and **publishable key** (typically starts with `sb_publishable_`). An older anon public key can also be used. The app must never use the secret or service-role key. If the dashboard offers a Data API enablement option, enable the Data API for the public schema; do not expose the private helper schema.

The migration is meant for a fresh project only. It uses a transaction so a failure rolls back. Do not run repeatedly or against an existing database without review.

## 3. Set up Google sign-in

The Google OAuth configuration can be done in your browser. The first sign-in requests identity (email/profile), **not Google Drive access**.

1. Go to https://console.cloud.google.com/ and create a Google Cloud project named "Spaces".
2. Open **Google Auth Platform** (or APIs & Services → OAuth consent screen). Set up Branding: app name Spaces, your support email, and developer contact email.
3. Select the Audience type appropriate for your accounts. For ordinary personal Gmail accounts choose **External**. If the app is in Testing mode add your own Google address and the second account you will test with under Test users (if required by the console). Do not request Drive scopes yet.
4. In Clients (or Credentials → Create credentials → OAuth client ID), create a **Web application** client named "Spaces Web".
5. Add your application's web origins if requested, beginning with `http://localhost:3000`. Add the exact Supabase callback in **Authorised redirect URIs**:
   
   ```
   https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback
   ```
   
   This callback belongs to Supabase, not the Next.js application or Vercel. Use the exact redirect URL displayed by your Supabase Google provider configuration.
6. Copy the Google Client ID and Client Secret into your **Supabase dashboard**, not into your local source code. In Supabase go to Authentication → Sign In / Providers → Google (dashboard labels may vary), enable Google, enter the client ID and secret, and save.
7. In Supabase Authentication → URL Configuration set Site URL to `http://localhost:3000` initially, and add this authorised Redirect URL:
   
   ```
   http://localhost:3000/auth/callback
   ```
   
   The browser signs in through Google, returns to Supabase's callback, and Supabase returns a one-time code to Spaces at this callback.
8. Keep email/password and other providers disabled if you want Google-only sign-in. Ensure new-user registration is allowed so your Google account can sign in and create its Personal Space. Turn off invitations from unauthorised users; membership is not automatically granted by registration.

Official instructions:
- Google sign-in: https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls
- Server sessions: https://supabase.com/docs/guides/auth/server-side/creating-a-client

## 4. Configure and start Spaces locally

In the project terminal create `.env.local` by copying the example:

**Mac/Linux (bash/zsh):**
```sh
cp .env.example .env.local
```

**Windows PowerShell:**
```powershell
Copy-Item .env.example .env.local
```

Open `.env.local` and replace the URL and publishable-key placeholders with the actual values from Step 2. Keep `APP_URL=http://localhost:3000` (no trailing slash). Example structure only:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
APP_URL=http://localhost:3000
```

Do not paste a Google Client Secret or a Supabase service-role key here. The environment file is excluded from Git. Keep it on your computer and set the corresponding environment variables in Vercel later.

Start:
```sh
npm run dev
```

Open **http://localhost:3000** in your computer's browser. Sign in with Google. The first authenticated page visit creates your Personal Space if it doesn't exist. Create Home or Family using New space. You can change the currency and budget in Settings. No member has been invited merely by creating a shared space.

If you see "Connect your database", the public URL or key is missing/invalid. Stop the dev server (Ctrl+C), fix `.env.local` and restart. If authentication fails, check both redirect URLs and that Google is enabled in Supabase and your test account is permitted.

## 5. Validate before deployment

```sh
npm run typecheck
npm test
npm run build
npm run start
```

Stop the development server before starting the production server on the same port. Visit http://localhost:3000 and test the production build.

The included tests use an embedded PostgreSQL engine (PGlite) with disposable synthetic users and an auth.uid() test substitute. They execute the actual migration and role checks. They do not contact or modify your real Supabase project. See `tests/privacy.test.mjs`.

### Manual acceptance checklist (two Google accounts)

Use two separate browser profiles or an incognito window.

- [ ] Sign in as Account A. Personal Space appears on the first visit.
- [ ] Reload/sign out and back in. Only one Personal Space exists.
- [ ] Create Family and Office. Edit their name, icon, colour, currency and budget, then reload; settings persist.
- [ ] Open Personal Space settings. Its name and icon are fixed; it has no invitation or sharing action.
- [ ] Sign out. The private data disappears and reloading the app shows sign-in only.
- [ ] Sign in as Account B. B has their own Personal Space and no A-owned spaces.
- [ ] Copy the URL of A's Personal Space and of A's Family space (e.g. /?space=...). Open each in B's browser: "Space unavailable". No information about either space should appear.
- [ ] Use the Supabase Table Editor to verify the two different owners and one personal record per owner. This admin interface is intentionally privileged; never share database admin access with members.
- [ ] Check both light and dark system settings on a phone, and that the space links fit the screen.
- [ ] Deploy before testing home-screen install on a phone (HTTPS). Test real Google sign-in there as well.

**Invitations are not implemented yet.** The automated tests add synthetic shared membership rows as a privileged setup fixture, then verify member, viewer, admin and revoked access. Do not manually insert real membership rows as an invitation workflow. The secure expiring invitation acceptance flow will be built later.

## 6. Publish to Vercel for mobile access

When the local tests pass:

1. Create a **private** GitHub repository called `spaces-v2` at https://github.com/new. Do not initialise it with a README if pushing the project using the commands below.
2. In the project terminal (replace URL with your actual remote):
   ```sh
   git init
   git add .
   git commit -m "Spaces v2 Slice 1"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/spaces-v2.git
   git push -u origin main
   ```
   Git may prompt you to authenticate and configure your name/email. Use its secure authentication prompts. Check that .env.local does not appear in the repository.
3. Visit https://vercel.com/ and import the private GitHub repository as a new project. Choose Next.js as framework, project root as the root directory, Node.js 24.x if available.
4. Before deployment, set these three **Production** environment variables using values from your own project:
   - NEXT_PUBLIC_SUPABASE_URL
   - NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
   - APP_URL = your exact stable Vercel production origin, e.g. `https://YOUR-SPACES-PROJECT.vercel.app` (no trailing slash).
   If you do not yet know the URL, deploy once to get your production domain, set APP_URL, then redeploy. Do not test sign-in until APP_URL is correct.
5. Deploy, open the generated URL. In Supabase Authentication → URL Configuration set the Site URL to that HTTPS origin and add `https://YOUR-SPACES-PROJECT.vercel.app/auth/callback` as a permitted redirect. Keep the localhost callback for development. Do not use a broad wildcard for production auth.
6. Add the HTTPS application origin in Google Auth Platform if required. The Google OAuth redirect URI remains the Supabase project's callback URL, not Vercel's.
7. Re-test sign-in and both user accounts, then open the same website on your phone.

On iPhone use Safari → Share → Add to Home Screen. On Android use Chrome's menu → Install app or Add to Home screen, depending on browser support. The manifest enables standalone presentation where supported. It is not an offline version; an internet connection is needed.

Vercel Hobby is free only for eligible personal/non-commercial usage. Check https://vercel.com/docs/plans/hobby before using Spaces for business. Supabase and Drive storage limits may change. No paid services or subscriptions were created by this delivery.

## 7. Architecture and privacy rules

### Implemented database

- `spaces`: ID, owner, personal or shared kind, name, icon, colour, currency, monthly budget in integer minor units, timezone, timestamps.
- `space_members`: shared-space ID, member ID, role (admin/member/viewer), status (active/removed), joined timestamp.

Owner is stored directly on the space rather than repeated in a membership row. This eliminates one source of ownership inconsistency. A composite foreign key prevents membership records for personal spaces. The unique partial index on owner_id prevents two Personal Spaces. Personal name/icon and kind cannot be changed by client users.

Database clients can only read via RLS. All direct mutations are revoked. The three narrow RPCs (`ensure_personal_space`, `create_space`, `update_space`) derive identity from auth.uid(), enforce ownership/role, validate constraints, and cannot grant memberships or change owner/kind. A private helper is used to avoid recursive RLS. Security-definer functions have a fixed empty search path and explicit execution grants. No admin key is used in the app.

Session cookies are HTTP-only and SameSite=Lax; the Supabase SSR proxy refreshes sessions. Server pages and actions verify identity through getUser; data requests are evaluated by RLS. No sensitive application content is cached by a service worker. No user-supplied redirect destination is accepted by the OAuth callback.

Personal privacy is enforced between app accounts. This is **not end-to-end encryption**, not a vault independent of the Google account, and not a guarantee against authorised infrastructure administrators. An optional extra PIN/passkey lock will require separate server-side design and testing.

### Next slices

2. Expenses, equal splitting, settlements, CSV and **Copy to Shared Space** with explicit confirmation, payer/share review and independent records.
3. Google Drive connector requesting limited drive.file consent only from each owner; encrypted server-side refresh credentials, private folders, membership-checked upload/download, copy/move with independent destination files and safe cross-owner transfers; no public links.
4. Notes, repeating reminders, calendar and .ics; verified copy/move.
5. Real email/web push.
6. Real invitations with one-time tokens, expiry, roles and revocation; no invitations to Personal Space, acceptance bound to intended account.
7. AI receipt extraction with review.
8–14. Recurring expenses, unequal splits, category budgets, imports, expiry alerts, charts/search and offline sync.

Copy is not changing a source item's space_id: it creates a distinct destination record with new ID and independent file copy, after source read + destination write checks and explicit confirmation. The original stays private. For a move, validate financial impact and delete the source only after verified destination creation. Destination members (including future members) can see copied content; downloaded copies cannot be recalled. Cross-owner Drive copies need the destination owner's connected Drive and server-side permission checks. These functions are not in Slice 1.

Other decisions: defaults INR and Asia/Kolkata. Currency changes are valid while there are no expense records, but Slice 2 must prevent relabelling historical amounts. The future secure Drive design and separate Personal Space lock must be validated before use. Space deletion is deferred until a safe lifecycle/cleanup procedure exists.

## 8. Project structure

```
spaces-v2/
  app/
    actions.ts                  Server sign-in/sign-out and settings actions
    auth/callback/route.ts      Google OAuth code exchange
    globals.css                 Original visual palette, responsive design
    layout.tsx                  App metadata and mobile viewport
    manifest.ts                 Home-screen app manifest
    page.tsx                    Authenticated overview, settings and account
    space-form.tsx              Create/edit forms
  lib/
    spaces.ts                   Currency/budget helpers and shared types
    supabase/config.ts          Environment validation
    supabase/server.ts          Cookie-based server client
  proxy.ts                      Session refresh and private cache headers
  public/                       Home-screen icons
  supabase/migrations/          Initial database/security migration
  tests/                        Automated PostgreSQL security tests
  .env.example                  Safe placeholders
  package.json                  Commands and exact dependency versions
  package-lock.json             Reproducible dependency lock
  next.config.ts                Application configuration
  tsconfig.json                 TypeScript configuration
```

## Support

When requesting help, share the exact error text, which step failed, and whether it was local or Vercel. Remove keys, tokens, emails and database credentials from screenshots. Save this project under version control after each slice. Do not replace the migration for an existing installation; add a new numbered migration.
