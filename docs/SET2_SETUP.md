# Practice Set 2: one-time setup (Ryan only)

Anthro Collect is a student research project at Ashesi University. This is the order for setting up
GitHub, Supabase and Cloudflare for **Data_Collector** (Practice Set 2, `specs/F9-practice-set2.md`).
Everything is free tier. Claude Code never sees a secret: type them yourself into the dashboards
or the terminal, never into a chat.

Names used everywhere:

| Thing | Name |
| --- | --- |
| GitHub repository | `Anthropometry/Data_Collector` |
| Supabase project | `axnhevrcbdsaycvsaskt` (`https://axnhevrcbdsaycvsaskt.supabase.co`) |
| Cloudflare Worker | `data-collector` (live at `https://data-collector.<your-subdomain>.workers.dev`) |
| R2 buckets | `data-collector-photos`, `data-collector-signatures` |

**Order matters.** Main still carries the main app's Worker name until the settings pull request
(step D1) is merged. Don't add the Cloudflare secrets to GitHub before then.

## A. GitHub (do first)

1. **Production gate.** Data_Collector → Settings → **Environments** → `production` (create it if it
   isn't there) →
   - **Required reviewers:** tick, add yourself → Save protection rules;
   - **Deployment branches and tags:** *Selected branches* → add `main`.
2. **Protect main.** Settings → **Branches** (or Rules → Rulesets) → add a rule for `main`:
   - require a pull request before merging;
   - require status checks to pass → choose **ci** (it appears after the first pull request runs);
   - block force pushes.
3. **Variables.** Settings → Secrets and variables → **Actions** → **Variables** tab →
   New repository variable:
   - `VITE_SUPABASE_URL` = `https://axnhevrcbdsaycvsaskt.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = from B1
   - `VITE_TURNSTILE_SITE_KEY` = from C3

## B. Supabase

1. **Publishable key.** Supabase → project → Project Settings → **API Keys** → copy the
   **publishable** key (`sb_publishable_…`). It is public by design: put it in the GitHub variable (A3)
   and send it to Claude for `wrangler.jsonc`. **Never** copy the *secret* key (`sb_secret_…`)
   anywhere except your own `.env.admin` (E2).
2. **Database tables and rules (migrations).** Say "approve db push for Set 2" in chat first (policy
   §7). Then in a terminal, in the `Data_Collector` folder:
   ```powershell
   npx supabase link --project-ref axnhevrcbdsaycvsaskt
   ```
   ```powershell
   npx supabase db push
   ```
   Type the **database password** yourself when asked. It applies all migrations (row-level
   security included). Expect "Finished supabase db push".
3. **Auth settings.** Authentication → Sign In / Providers → **Email**:
   enabled **on**; **Confirm email off**; **Allow new users to sign up on**; minimum password length 6.
   (Collectors never see email: the app turns the phone number into a hidden login id.)
4. **Invite-code hook.** Authentication → **Auth Hooks** → Add hook → **Before User Created** →
   type **Postgres** → schema `public`, function `hook_before_user_created` → Save.
5. **Login-guard secret** (PIN lockout). SQL editor → run the snippet in `docs/ADMIN.md`
   ("Without a script"). Copy the value it returns; you'll paste it into Cloudflare in D3.
   Then clear the query from the SQL editor history.

## C. Cloudflare

1. **R2 buckets.** Cloudflare → **R2 Object Storage** → Create bucket → `data-collector-photos`;
   again → `data-collector-signatures`. Location: Automatic. Keep both **private** (no public
   access, no custom domain).
2. **API token for GitHub deploys.** Cloudflare → My Profile → **API Tokens** → Create Token →
   template **Edit Cloudflare Workers** → Account resources: your account only → Continue → Create.
   Copy the token (shown once). Also copy your **Account ID** (Workers & Pages → right-hand side).
   Keep both for D2. Use a **new** token for Set 2, not the main app's, so you can revoke one without
   breaking the other.
3. **Turnstile (CAPTCHA).** Cloudflare → **Turnstile** → Add widget:
   - name `Data Collector`; mode **Managed**;
   - hostnames: your `workers.dev` subdomain (for example `patience-sombang.workers.dev`, which covers
     the live app and pull-request previews) and `localhost`.
   Put the **site key** in the GitHub variable `VITE_TURNSTILE_SITE_KEY` (A3). Keep the **secret
   key** for D4.

## D. First deploy

1. **Merge the settings pull request** (Worker `data-collector`, Set 2 buckets, Set 2 Supabase URL
   and publishable key). Say "merge it" in chat, or merge on GitHub yourself.
2. **Now add the secrets.** GitHub → Settings → Secrets and variables → Actions → **Secrets** →
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (from C2). Then Actions → **deploy** →
   Re-run (or merge the next pull request) → **Review deployments** → approve `production`.
   The run ends with "Live: https://data-collector.…workers.dev". Open `/api/health`: `{"ok":true}`.
3. **Worker secret.** Cloudflare → Workers & Pages → `data-collector` → Settings → Variables and
   Secrets → Add → type **Secret**, name `LOGIN_GUARD_SECRET`, value from B5 → Deploy.
4. **CAPTCHA on.** Supabase → Authentication → **Bot and abuse protection** → Enable CAPTCHA →
   provider **Turnstile** → paste the Turnstile **secret key** (C3) → Save.
5. **Make yourself admin.** Follow "Make yourself the first admin" in `docs/ADMIN.md`, on the
   Set 2 Supabase project and the Set 2 app link.
6. **Phone check.** Open the Set 2 link on Android (Chrome) and iPhone (Safari) → Join with your code
   → Add to Home Screen → open it in airplane mode.

## E. Research export (later, on your laptop only)

1. Cloudflare → R2 → **Manage R2 API Tokens** → Create API token → **Object Read only**, buckets
   `data-collector-photos` (and `data-collector-signatures` only if you ever need it) → copy the
   keys (shown once).
2. In a data folder **outside OneDrive and outside the project** (for example `C:\set2-data`), a file
   `.env.admin` with `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`, typed by you. See "Research export" in `docs/ADMIN.md`.

## Checklist

- [x] A1 production gate · [x] A2 main protected · [x] A3 three variables
- [x] B1 publishable key sent · [x] B2 migrations pushed · [x] B3 auth settings · [x] B4 hook · [ ] B5 guard secret made
- [x] C1 two buckets · [x] C2 API token + account ID · [x] C3 Turnstile widget
- [x] D1 settings PR merged · [x] D2 secrets + first deploy, health OK · [ ] D3 Worker secret · [x] D4 CAPTCHA on · [x] D5 admin · [ ] D6 phone check
