# Anthro Collect, Practice Set 2 (Data_Collector) — start here

**This repository is Practice Set 2** (`specs/F9-practice-set2.md`, approved by Ryan 28 Nov 2026): a
separate copy of Anthro Collect with its own Worker (`data-collector`), R2 buckets
(`data-collector-photos`, `data-collector-signatures`) and Supabase project (`axnhevrcbdsaycvsaskt`).
Adults only; BodyM pose front, side and back; an on-phone outline mask and a face-hidden photo per
view. The main app lives in `Anthropometry/AnthropometryDC` and is never changed from here.

Anthro Collect is a **student research project at Ashesi University**: a free-to-run field app
that lets tailors and field agents in Ghana record consent, tape measurements and face-blurred
photos for about 900 participants. Every screen, README and message frames the
work this way. Exception (Ryan, 24 Nov 2026): the consent text read to participants says
"a student research project" and does not name Ashesi University, because tailors and other
collectors read it aloud.

## Every session

1. Read [POLICY.md](POLICY.md). Its rules override convenience; when one blocks a task, stop and ask Ryan.
2. Read [docs/ROADMAP.md](docs/ROADMAP.md) and the last 5 entries in [DISCUSSION.md](DISCUSSION.md).
3. State the current milestone, the next task and any open questions.
4. For a feature, read its `specs/F#-*.md`. No spec marked **approved** → write it from
   [specs/_TEMPLATE.md](specs/_TEMPLATE.md) and stop.

**Branches and pull requests only.** Never push to `main`; never merge without Ryan's "merge it".

## Fixed decisions (changed only by Ryan, via DISCUSSION.md)

- **Login:** phone number + 6-digit PIN. **No email anywhere** — no email field, login, recovery
  or participant email. In code the phone becomes a hidden, email-shaped login id
  (`233XXXXXXXXX@phone.anthro-collect.invalid`, see `src/lib/phone.ts`) that is never shown and
  never mailed. Collectors **self sign up with an invite code** and can do nothing until
  **Ryan approves** them (see `specs/F1-login.md`).
- **Sharing:** PWA link for Android (Chrome) and iPhone (Safari), Add to Home Screen.
  No app store, no APK.
- **Stack:** see [docs/TECH_STACK.md](docs/TECH_STACK.md). One PWA, one Cloudflare Worker
  (static app + `/api/*` → private R2), one Supabase project (Auth + Postgres with RLS).

## Docs

[docs/MISSION.md](docs/MISSION.md) · [docs/TECH_STACK.md](docs/TECH_STACK.md) ·
[docs/ROADMAP.md](docs/ROADMAP.md) · [docs/SECURITY.md](docs/SECURITY.md) ·
[docs/TESTING.md](docs/TESTING.md) · [docs/EXPORT_FORMAT.md](docs/EXPORT_FORMAT.md) (research export, versioned) · [docs/ADMIN.md](docs/ADMIN.md) (Ryan's dashboard and SQL steps) · full plan [docs/NORTH_ANCHOR.md](docs/NORTH_ANCHOR.md)

## Commands

- `npm run dev` — Vite dev server (app only)
- `npm run lint` · `npm run typecheck`
- `npm test` — all tests (app logic, Worker, database rules on in-memory PGlite)
- `npm run test:coverage` — tests with the 80% coverage gate
- `npm run build` — typecheck + build the PWA into `dist/`
- `npm run preview:worker` — build, then run app + `/api` with `wrangler dev`
- `npm run check:worker` — `wrangler deploy --dry-run`

## Reporting

End each task in the [pull request template](.github/pull_request_template.md) order: what changed;
tests added and passing; security checks done; what Ryan needs to decide; phone test script.
