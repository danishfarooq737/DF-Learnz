# DF Learn — Dynamic Social Accounts (NOTES)

Delivered 7 Dec 2026. Changed files only — copy each file over the same
path in `C:\Users\pc\Desktop\LLM` (the DF Learn project), then follow the
`.env` + redirect-URI steps below. This is the merged final delivery —
one ZIP (`DF-Learn-Final.zip`) containing this dynamic-accounts build
plus the improved seed courses below. Nothing was deployed
or pushed to GitHub.

## LinkedIn removed (7 Dec 2026, on the user's instruction)

LinkedIn was taken out of this production setup completely: no LinkedIn
OAuth connect, no LinkedIn publisher, no `LINKEDIN_*` env vars, no
LinkedIn card in the Social Publisher page, and no LinkedIn mention in
the privacy policy / terms pages. Facebook, Instagram and TikTok are
unchanged and fully working. Files changed by the removal (in this same
folder, plus the working copy): `backend/src/config/env.ts`,
`backend/src/services/social/socialOAuth.ts`,
`backend/src/services/social/socialPublishers.ts`,
`backend/src/modules/social-publisher/socialAccount.model.ts`,
`backend/src/modules/social-publisher/socialAccount.service.ts`,
`backend/src/modules/social-publisher/socialPost.model.ts`,
`backend/src/modules/social-publisher/socialPublisher.validators.ts`,
`backend/src/modules/social-publisher/socialPublisher.service.ts`,
`backend/src/tests/socialPublisher.test.ts`,
`backend/src/tests/socialAccounts.test.ts`,
`backend/src/tests/freeFeatures.integration.test.ts`,
`frontend/src/types/api.ts`,
`frontend/src/pages/SocialPublisherPage.tsx`,
`frontend/src/pages/PrivacyPage.tsx`, `frontend/src/pages/TermsPage.tsx`,
`frontend/src/lib/i18n/translations.ts`,
`frontend/src/tests/socialPublisher.test.tsx`,
`frontend/src/tests/privacy.test.tsx`, `frontend/src/tests/terms.test.tsx`,
and this NOTES.md. Re-adding LinkedIn later means restoring the OAuth
provider + env vars + publisher class + UI card — about half a day's
work including tests.

## What this build does

The Social Publisher no longer depends on hardcoded accounts. An admin
connects their own TikTok, Facebook or Instagram account with
that platform's sign-in (OAuth), and publishing uses ONLY the selected
connected account. Tokens are stored encrypted in MongoDB, never in the
frontend, never in logs. The admin's profile picture comes from the
connected account and updates when the account is switched.

- One active account per (admin, platform). Several accounts per platform
  can be connected; the active one is the publishing account.
- The legacy `.env` tokens (META_PAGE_ACCESS_TOKEN, TIKTOK_ACCESS_TOKEN)
  stay as a FALLBACK only while no connected
  account exists for a platform. Connected accounts always take
  precedence. Nothing that worked before breaks.
- On connect, the admin's profile picture is set from the connected
  account's avatar ONLY when the admin has no avatar yet. The
  "Use as profile picture" button on any account sets it explicitly.
- The header avatar now shows the admin's picture (`user.avatarUrl`)
  when one is set, and falls back to initials otherwise.
- Tokens refresh automatically: a 6-hour interval refreshes TikTok
  tokens (~24h life) and Meta long-lived tokens (60 days) before they
  expire. A failed refresh marks the account `expired` in the list
  instead of deleting it.

## Files changed

### Backend — new

| File | What it does |
| --- | --- |
| `backend/src/services/social/tokenEncryption.ts` | AES-256-GCM encrypt/decrypt for stored tokens (Node built-in crypto). Key from `SOCIAL_TOKEN_ENCRYPTION_KEY`. Fails closed with a 503 naming the variable when the key is missing or malformed. Stored format `v1.<iv>.<tag>.<ciphertext>` (base64url). |
| `backend/src/services/social/socialOAuth.ts` | Platform OAuth client: authorisation URL builders, signed state tokens (30-min JWT), code exchange, profile + Pages fetch, token revocation. Scopes: Meta `public_profile, pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, business_management` (`email` deliberately NOT requested — Facebook Login for Business rejects it; `business_management` is required so Pages administered through a Business Portfolio are visible). TikTok `user.info.basic, video.upload` (NOT `video.publish` — see limits) + PKCE on every connect (S256 `code_challenge`, hex SHA256; the verifier rides inside the signed state — required when the app also has a Desktop configuration, seen 7 Dec 2026). Page lookup: `/me/accounts` first, then the portfolio's `owned_pages` + `client_pages` behind `/me/businesses`, then the admin-supplied Page ID hint (`fetchMetaPageById`). Meta uses ONE redirect URI for Facebook + Instagram — the callback reads the platform from the signed state, not the route (Instagram connects failed as "expired or was tampered with" before this fix, 7 Dec 2026). |
| `backend/src/services/social/socialTokenRefreshScheduler.ts` | 6-hour refresh interval, started in `server.ts`, unref'd, never runs in tests. |
| `backend/src/modules/social-publisher/socialAccount.model.ts` | `SocialAccount` Mongoose model + public view (never includes tokens). Partial unique index enforces one active account per (owner, platform). |
| `backend/src/modules/social-publisher/socialAccount.repository.ts` | Data access: list, active lookup, upsert (deactivates other active accounts first), delete, refresh candidates. |
| `backend/src/modules/social-publisher/socialAccount.service.ts` | Business logic: connect URL, OAuth callback (Meta long-lived exchange + Page pick + Page token, TikTok), list/select/disconnect/use-as-profile-picture/switch Page, refresh, legacy-env migration, publish-config resolution (account first, env fallback). |
| `backend/src/modules/social-publisher/socialAccount.controller.ts` | HTTP handlers. The callback always redirects to the frontend publisher page (`?connected=<platform>` or `?connect_error=...`) — never a JSON error page. |
| `backend/src/modules/social-publisher/socialAccount.routes.ts` | Routes under `/api/v1/social/accounts` (see API below). |
| `backend/src/modules/social-publisher/socialAccount.validators.ts` | Zod schemas for params/query/body. |

### Backend — modified

| File | What changed |
| --- | --- |
| `backend/src/config/env.ts` | 7 new optional vars (below). All optional at boot; each connect flow fails closed naming the missing one. LinkedIn vars (`LINKEDIN_*`) removed 7 Dec 2026. |
| `backend/src/modules/social-publisher/socialPublisher.service.ts` | `publishPost` now resolves credentials per platform from the admin's active connected account (decrypted at call time), falling back to the legacy `.env` token. `getSocialPublisherConfig` is now async and per-admin. Test-injected `publisherConfig` still wins (existing tests unchanged). |
| `backend/src/modules/social-publisher/socialPublisher.controller.ts` | `/config` handler passes the admin id to the service. |
| `backend/src/services/social/socialPublishers.ts` | LinkedIn publisher class + config removed (LinkedIn removed 7 Dec 2026); platforms are Instagram / Facebook / TikTok only. Comment: TikTok refresh now exists for connected accounts. |
| `backend/src/modules/social-publisher/socialPost.model.ts` | Platform enum is now Instagram / Facebook / TikTok only (LinkedIn removed 7 Dec 2026). |
| `backend/src/modules/social-publisher/socialPublisher.validators.ts` | `SOCIAL_PLATFORM_NAMES` without LinkedIn; publish validation uses the updated `SOCIAL_PLATFORMS` (LinkedIn removed 7 Dec 2026). |
| `backend/src/tests/socialPublisher.test.ts` | LinkedIn publish test + LinkedIn mock handlers removed; config expectation without LinkedIn (LinkedIn removed 7 Dec 2026). |
| `backend/src/tests/freeFeatures.integration.test.ts` | Config expectation + publish platforms without LinkedIn (LinkedIn removed 7 Dec 2026). |
| `backend/src/app.ts` | Mounts `socialAccountRoutes` at `/api/v1/social/accounts`. |
| `backend/src/server.ts` | Starts/stops the token refresh scheduler. |
| `backend/src/tests/setup.ts` | Test-only dummy encryption key (NOT a secret, test process only). |

### Backend — new tests

| File | Coverage |
| --- | --- |
| `backend/src/tests/tokenEncryption.test.ts` | Round-trip, random IV, tampered payload, unknown version, missing/malformed key (503), wrong key, base64 key. 8 tests. |
| `backend/src/tests/socialAccounts.test.ts` | State sign/verify + tamper, connect URLs + fail-closed, full TikTok + Meta callback flows with mocked fetch (incl. avatar adoption), invalid state / platform error redirects, select/disconnect/use-as-picture, cross-admin 404, TikTok refresh + rotate, refresh failure → expired, publish with a connected account's token, config booleans, env migration import + skip. 21 tests. |

### Frontend — new / modified

| File | What changed |
| --- | --- |
| `frontend/src/pages/TermsPage.tsx` | NEW. Public `/terms` page, same layout as the privacy page. Covers the service, accounts, acceptable use, content published via connected accounts (admin is responsible for what they post), IP, certificates, availability/liability, termination, changes, governing law (Pakistan / Islamabad courts), contact email. |
| `frontend/src/pages/PrivacyPage.tsx` | Extended Social Publisher section: what TikTok Login Kit / Facebook Login shares (name, avatar, platform user ID), posting permissions, AES-256-GCM encrypted token storage, disconnect + data-deletion request (email). Rights section now mentions disconnecting + deleting connected-account data. |
| `frontend/src/app/router.tsx` | Public `/terms` route next to `/privacy`. |
| `frontend/src/layouts/AuthLayout.tsx` | Footer now links Privacy Policy · Terms of Service. |
| `frontend/src/layouts/AppLayout.tsx` | Header user chip shows `user.avatarUrl` when set, initials otherwise. |
| `frontend/src/pages/SocialPublisherPage.tsx` | New Connected Accounts card: per-platform account list (avatar, name, Page name, status badge), radio to select the publishing account, Connect / Disconnect / Use as profile picture buttons, Refresh tokens button. Handles `?connected=` / `?connect_error=` from the OAuth callback. |
| `frontend/src/services/social.service.ts` | New account functions: list, connect URL, select, disconnect, use-as-profile-picture, refresh, migrate-env. |
| `frontend/src/types/api.ts` | New `SocialAccount` type (no tokens). |
| `frontend/src/lib/i18n/translations.ts` | 16 new `social.accounts*` keys, English + Urdu. |
| `frontend/src/tests/socialPublisher.test.tsx` | Mock extended with the new service functions; render wrapped in MemoryRouter; 6 new accounts tests (list, select, disconnect, avatar, connect URL, callback notice). |
| `frontend/src/tests/privacy.test.tsx` | Email count updated (3 mentions now); asserts the encrypted-storage + disconnect sentences. |
| `frontend/src/tests/terms.test.tsx` | NEW. 3 tests mirroring the privacy test pattern. |

## New API (all admin-only except the callback)

Base: `/api/v1/social/accounts`

| Method + path | What it does |
| --- | --- |
| `GET /` | List connected accounts (no tokens). |
| `GET /connect/:platform` | Returns `{ authUrl }` — the frontend navigates there. Optional `?page_id=` hints the Meta Page to pick. |
| `GET /callback/:platform` | Public redirect target from the platform. Validates the signed state, finishes the connect, redirects to `/admin/social-publisher?connected=<platform>` or `?connect_error=<message>`. |
| `PATCH /:accountId/select` | Make it the publishing account for its platform. |
| `PATCH /:accountId/page` | Meta only. Body `{ pageId }` — switches Page (+ linked IG account), re-derives the Page token. |
| `DELETE /:accountId` | Revokes the token at the platform (best-effort) and deletes the row. |
| `POST /:accountId/use-as-profile-picture` | Sets the admin's `avatarUrl` from the account. |
| `POST /refresh` | Refreshes tokens close to expiry. Returns `{ summary: { refreshed, expired, skipped } }`. |
| `POST /migrate-env` | Imports legacy `.env` tokens as connected accounts (below). Returns `{ migration: { imported, skipped } }`. |

## .env — new lines (backend/.env)

Add these to `backend/.env`. Values are NOT included here — fill them
from the developer portals. Never paste tokens in chat; put them straight
in `.env`.

```env
# Encrypts stored social account tokens (REQUIRED before connecting any account).
# Generate a fresh one with:
#   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# 64 hex characters. Keep it safe — changing it later makes every stored
# token undecryptable (accounts must then be reconnected).
SOCIAL_TOKEN_ENCRYPTION_KEY=

# Meta app "DF Learns" (Settings -> Basic). Redirect URIs must match exactly.
META_APP_ID=
META_APP_SECRET=
META_REDIRECT_URI=http://localhost:5000/api/v1/social/accounts/callback/facebook

# TikTok app "DF Learnz" (sandbox + production). Redirect URI must match exactly.
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=
TIKTOK_REDIRECT_URI=http://localhost:5000/api/v1/social/accounts/callback/tiktok
```

Existing lines stay as they are. The legacy tokens
(`META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`,
`META_INSTAGRAM_BUSINESS_ACCOUNT_ID`, `TIKTOK_ACCESS_TOKEN`)
keep working as the
fallback until each platform has a connected account.

## Redirect URIs to register

Local development (backend on `http://localhost:5000`):

| Portal | Redirect URI(s) to register |
| --- | --- |
| Meta app "DF Learns" — Facebook Login → Valid OAuth Redirect URIs | `http://localhost:5000/api/v1/social/accounts/callback/facebook` and `http://localhost:5000/api/v1/social/accounts/callback/instagram` |
| TikTok app "DF Learnz" — Login Kit → Redirect URI (sandbox AND production) | `http://localhost:5000/api/v1/social/accounts/callback/tiktok` |

The URI in the portal must match the `*_REDIRECT_URI` value in `.env`
character for character, or the platform refuses the login.

**Production:** after the backend is deployed to Render, register the
same paths on the live backend URL instead, e.g.
`https://<render-backend>.onrender.com/api/v1/social/accounts/callback/facebook`
(and `/instagram`, `/tiktok`), and set the three
`*_REDIRECT_URI` values in Render's Environment to those live URLs.
Local `localhost` URIs stop working for live users once you switch the
env values — keep both sets registered in each portal if you still test
locally.

## TikTok developer portal URLs

After the frontend is deployed to Vercel, use the LIVE URLs in the
TikTok app settings (and in Meta app settings):

- Privacy Policy URL: `https://<app>.vercel.app/privacy`
- Terms of Service URL: `https://<app>.vercel.app/terms`
- Website URL: `https://<app>.vercel.app`

`<app>` is the Vercel project name (e.g. `df-learns-xxx` — the exact
host shown in the Vercel dashboard after deploy).

**These URLs only work after the frontend is deployed.** Until then, the
interim URL `https://df-portfolio.onrender.com` stays in the TikTok app
settings (Website URL, Terms URL, Privacy URL) and in the Meta
app settings. Replace it with the live Vercel URLs right after deploy —
the `/privacy` and `/terms` pages are public routes, so the portals can
reach them without sign-in.

## Migration steps (existing .env tokens)

You already have a Meta Page token and a TikTok token in `.env`. Two
ways to bring them into the new system (do it AFTER setting
`SOCIAL_TOKEN_ENCRYPTION_KEY` and restarting the backend):

**Option A — one-click (recommended):** in the Social Publisher page,
the accounts section has the import action, or call
`POST /api/v1/social/accounts/migrate-env` as admin. It imports each
`.env` token as a connected account (Meta: keyed by Page id; TikTok:
profile fetched from TikTok). Platforms
with no env token, or with an active account already, are skipped.

**Option B — reconnect via OAuth:** click Connect on each platform and
sign in. This is the better long-term path: OAuth accounts get token
refresh, migrated env tokens do not (their expiry is unknown, so they
are never auto-refreshed). If you reconnect a platform, disconnect the
old migrated row afterwards to avoid duplicates.

## How to test

Backend (in `backend/`): `npm test` — full suite.
Frontend (in `frontend/`): `npm test` — full suite; `npx tsc -b` for types.

Manual connect flow (needs the developer-portal values + your sign-in;
live OAuth was NOT tested here):

1. Set the `.env` lines above, register the redirect URIs, restart the
   backend (`npm run build`, then `npm start`).
2. Open the Social Publisher page → Connected accounts → Connect on
   TikTok → sign in with rajuu773 → you return to the page with
   "Account connected" and the account row shows its avatar + name.
3. Select account: connect a second TikTok account and click its radio —
   the publishing account switches (only one active per platform).
4. Profile picture: click "Use as profile picture" on an account — the
   header avatar changes immediately.
5. Publish: compose a post, publish to TikTok — it goes to the SELECTED
   account only (MEDIA_UPLOAD = draft in that account's TikTok app inbox).
6. Refresh: `POST /api/v1/social/accounts/refresh` — returns the summary;
   a TikTok token expiring within 6 hours is refreshed and the refresh
   token rotates.
7. Disconnect: Disconnect on an account — the row disappears and the
   token is revoked at the platform where supported.

## Verification done here (7 Dec 2026)

- Backend typecheck `tsc -p tsconfig.build.json --noEmit`: clean.
- Backend suite `npm test`: **33 files, 390 tests, all passed**
  (incl. 8 new encryption tests + 21 new accounts tests).
- Frontend suite `npm test`: **16 files, 101 tests, all passed**
  (incl. 6 new accounts tests + 3 new terms tests + updated privacy tests).
- Frontend typecheck `npx tsc -b`: clean.
- Boot smoke check (real app booted with `tsx`, no MongoDB, no platform
  calls): accounts list + connect return 401 without auth; callback with
  a bad state redirects 302 to
  `/admin/social-publisher?connect_error=...`. `/health/ready` returns
  503 by design when MongoDB is not connected.
- Tests found and fixed 4 real bugs during this build: (1) callback
  validation rejected platform error redirects (no code/state on error);
  (2) upsert/select hit the one-active-account unique index; (3) route
  tests needed the OAuth client values in env; (4) frontend accounts
  test needed a Router wrapper.

## Honest limits (what this build does NOT change)

- **Meta App Review:** your own account connects in development mode
  right away. Before OTHER (non-app-role) users can connect, Meta must
  approve the permissions (`pages_manage_posts`,
  `instagram_content_publish`, …) — free, needs review with a screencast
  and the live privacy/terms URLs above.
- **TikTok production access:** the app is in sandbox. Production
  posting to real users needs TikTok's production-access approval
  (free, needs review). `video.publish` (DIRECT_POST — one-click live
  publishing) needs a separate approval; until then posts land as
  **drafts in the creator's TikTok app inbox** (MEDIA_UPLOAD), which the
  creator posts from the app.
- **Instagram:** posting needs a Business/Creator account linked to a
  Facebook Page. Personal Instagram accounts cannot post via the API.
- **Live OAuth was NOT tested** against Meta/TikTok here — it
  needs your developer-app credentials in `.env` and your own sign-in
  in the browser. The flows are covered by mocked-fetch tests instead.
- **Encryption key loss:** if `SOCIAL_TOKEN_ENCRYPTION_KEY` is lost or
  changed, every stored token becomes undecryptable and each account
  must be reconnected. Back the key up with the rest of the server
  secrets (never in chat, never in git).

---

# DF Learn — Seed Courses Improvement

Changed file only: `backend/src/scripts/seed.ts` (copy it over the same path in
`C:\Users\pc\Desktop\LLM`, then restart the backend — no other file changed).

## What changed

### Helpers (same file, top of the course section)
- `TEXT_LESSON(section, title, body)` and `VIDEO_LESSON(section, title, videoUrl)`
  now take a **section** as the first argument. Previously every lesson was
  hardcoded to section `'Getting Started'`.
- The placeholder video URL (`watch?v=dQw4w9WgXcQ`, a Rick Astley video) is
  gone — every video lesson now has a real tutorial URL (see below).

### Section flow (every course)
`Getting Started` → `Core Concepts` → `Hands-On Practice`. Lessons run in
logical order: intro → concept → practice.

### Per course (titles, categories, instructors, difficulty and publish flags unchanged)
- **React for Beginners** (4 lessons, unchanged count) — Welcome to React /
  Components and Props / Your First Component (video) / State and Hooks.
  Count stays 4 on purpose: two seeded enrollments mark all 4 lessons
  complete, so 5 lessons would have broken the "3 completed enrollments /
  3 certificates" seed counts.
- **Node.js API Development** (4 → 5 lessons) — added `Error Handling`
  (Hands-On Practice).
- **Python for Data Science** (4 lessons, unchanged count) — same reason as
  React: one seeded enrollment marks all 4 lessons complete.
- **UI Design Fundamentals** (4 → 5 lessons) — added `From Wireframe to
  Mockup` (Hands-On Practice).
- **TypeScript in Practice** (4 → 5 lessons) — added `Utility Types in
  Action` (Hands-On Practice).
- **Flutter Mobile Apps** (4 → 5 lessons) — added `Navigation Between
  Screens` (Hands-On Practice).
- **Advanced React Patterns** (draft, 2 → 3 lessons) — added `Performance
  Audit` (Hands-On Practice); now spans 2 sections.
- **Business Analytics Basics** (draft, 2 → 3 lessons) — added `Reading
  Trends` (Core Concepts); now spans 2 sections.

### One-line rule
Every text lesson body is exactly **one sentence** — all previous
two-sentence bodies were rewritten. (The Node.js body contains the name
"Node.js", which is one sentence despite the extra dot.)

### Nothing else touched
Users, categories, quizzes, enrollments, certificates and all counts are
unchanged: 14 users, 5 categories, 8 courses, 6 published, 2 draft,
12 enrollments, 3 completed enrollments, 3 certificates, 4 quizzes,
4 attempts — all verified by the seed test.

## Video URLs used (all verified via web search, used verbatim)

| Course | Lesson | URL | Source |
|---|---|---|---|
| React for Beginners | Your First Component | https://www.youtube.com/watch?v=SqcY0GlETPk | Programming with Mosh, "React Tutorial for Beginners" |
| Node.js API Development | Routing Basics | https://www.youtube.com/watch?v=bkHGJH3tu2c | "Node.js and Express Full Course for Beginners" |
| Python for Data Science | Plotting Your First Chart | https://www.youtube.com/watch?v=mLs61qDi_ys | "Pandas Full Course: Basic to Advanced" (Simple Code Hub) |
| UI Design Fundamentals | Figma Walkthrough | https://www.youtube.com/embed/D56hs0Twfco | freeCodeCamp, "How to Use Figma to Design Websites" (embed URL — the lesson player accepts watch and embed YouTube URLs, verified in `frontend/src/lib/video.ts`) |
| TypeScript in Practice | Strict Mode Explained | https://www.youtube.com/watch?v=gieEQFIfgYc | Dave Gray, "TypeScript Full Course for Beginners" (8-hour course) |
| Flutter Mobile Apps | Your First Screen | https://www.youtube.com/watch?v=O-HUz50BqR8 | "Your First Flutter App & Hot Reload Explained, Step by Step" (CodeCraft Mobile) |

All six URLs are `youtube.com` hosts, which are on the backend video-host
allowlist (`backend/src/modules/curriculum/lesson.model.ts`).

## Verification (real runs, 7 Dec 2026)
- Backend typecheck (`npm run typecheck`): **1 pre-existing error, NOT in
  this file** — `src/tests/socialAccounts.test.ts(456,51): 'input' is declared
  but its value is never read` (from the earlier dynamic social accounts
  build; that file was not touched here). `seed.ts` itself is type-clean.
- Seed test (`npx vitest run src/tests/seed.test.ts`): **3 passed / 3** —
  documented data set, double-seed refusal, and clean reseed with reset.
  All asserted counts hold.

---

## Fixes applied while merging (7 Dec 2026)

- **Typecheck fix — `backend/src/tests/socialAccounts.test.ts`:** the pre-existing error `src/tests/socialAccounts.test.ts(456,51): 'input' is declared but its value is never read` is fixed. The mock fetch in the Facebook publish test now captures the request URLs in `seenUrls` and the test asserts `seenUrls` equals `['https://graph.facebook.com/v19.0/page-9/photos']`. The backend typecheck (`npx tsc --noEmit -p tsconfig.json`, tests included) is now fully clean. (This also corrects the "Verification" note in the seed-courses section above, which still lists that error as outstanding — it is not; it was fixed during this merge.)
- **Analytics test — `backend/src/tests/analytics.test.ts`:** updated for the improved seed — the Node.js API Development course now has 5 lessons (was 4), so the "partial lesson completion" test expects 5 lessons with the 5th at 0 completions. No production code changed.
