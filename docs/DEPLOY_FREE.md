# Deploying Talentra for free (no card)

A step-by-step guide to an always-on public copy of Talentra using free plans only. Anyone with access to the GitHub repository can follow it; it does not depend on any particular laptop.

| Part | Service | Free-plan points to know (check them when you sign up; they change) |
|---|---|---|
| Website | **Vercel** (Hobby) | Builds from GitHub. The Hobby plan is for non-commercial use. |
| Database and uploaded files | **Supabase** (Free) | 500 MB database, 1 GB file storage. Pauses after a week with no activity. |
| API, background worker, Redis | **Hugging Face Space** (Docker, CPU basic, **private**) | 16 GB memory. Sleeps after about 48 hours without visits; its disk resets on restart. |
| Staying awake | **GitHub Actions** (`keep-awake` workflow) | Visits the API every 12 hours, which also keeps Supabase active. |

What doesn't work on this setup: the hackathon database explorer (that database is 14 GB), and email or SMS (no provider is set up).

## Secrets: where each one lives

Never commit secrets or paste them into chat. Each value goes only into the service that needs it.

| Secret | How to make it | Goes into |
|---|---|---|
| `SESSION_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` | Vercel |
| `INTERNAL_SERVICE_TOKEN` | same command | Hugging Face Space |
| `DEMO_PASSWORD` | your choice, 10+ characters with upper, lower and digit | only when seeding (step 3) |
| `ADMIN_PASSWORD` | your choice, 12+ characters, different from the demo password | only when seeding (step 3) |
| Supabase database password | shown once when you create the project | Space, Vercel (inside the connection URL), seeding |
| Supabase secret key | Supabase → Project Settings → API Keys → *secret* key | Space only |
| Hugging Face token (Write) | huggingface.co → Settings → Access Tokens | GitHub secret `HF_TOKEN` |
| Hugging Face token (Read) | same page, a second token | Vercel `BACKEND_AUTH_TOKEN` |
| Google OAuth client ID and secret (optional) | Google Cloud Console, see below | Vercel `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

## 1. Supabase

1. Create a project named `talentra`, region **Mumbai (ap-south-1)**. Save the database password in your password manager.
2. Project Settings → Database → **Connection string**. Note two strings:
   - **Session pooler** (port 5432), used by the API and for migrations;
   - **Transaction pooler** (port 6543), used by the website on Vercel.
3. Nothing else: the API creates its private `uploads` bucket the first time someone uploads a file.

## 2. Build the database (from any computer with the repo)

In a terminal in the repository, with the session-pooler string, run these with your values filled in (PowerShell shown):

```powershell
$env:DATABASE_URL = "postgresql://postgres.<ref>:<db-password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require"
npm install
npm run db:migrate
```

## 3. Load the demo data (optional)

```powershell
$env:DEMO_PASSWORD = "<visitor password>"
$env:ADMIN_PASSWORD = "<your admin password>"
npm run db:seed
```

Visitors use `DEMO_PASSWORD` with the candidate, employer, recruiter, consultant and placement-officer demo accounts. Only you know `ADMIN_PASSWORD`, which opens `admin@demo.talentra.test` and `superadmin@demo.talentra.test`. Close the terminal afterwards so the values don't linger.

## 4. Hugging Face Space (API, worker, Redis)

1. New Space → name `talentra-api` → SDK **Docker** → template **Blank** → hardware **CPU basic (free)** → visibility **Private**.
2. Space → Settings → **Variables and secrets**. Add as **secrets**:

   | Name | Value |
   |---|---|
   | `POSTGRES_USER` | `postgres.<ref>` (from the session-pooler string) |
   | `POSTGRES_PASSWORD` | the database password |
   | `POSTGRES_DB` | `postgres` |
   | `DB_HOST` | `aws-0-ap-south-1.pooler.supabase.com` (from the session-pooler string) |
   | `INTERNAL_SERVICE_TOKEN` | generated above |
   | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `SUPABASE_SERVICE_KEY` | the Supabase secret key |
   | `APP_URL` | your Vercel address, e.g. `https://talentra.vercel.app` (fill in after step 6) |

   Optional, for real AI answers: `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `GEMINI_MODEL`. A Google AI Studio key has a free tier. Leave `AI_ALLOW_PERSONAL_DATA_TO_PROVIDERS` at `false` (already set in the image) until consent and provider terms are settled under the DPDP Act, 2023.

## 5. GitHub (sends the API to the Space, keeps things awake)

Repository → Settings → Secrets and variables → Actions:

- **Secret** `HF_TOKEN`: the Hugging Face **Write** token.
- **Variable** `HF_SPACE`: `<your-hf-name>/talentra-api`.
- **Variable** `HF_SPACE_URL`: `https://<your-hf-name>-talentra-api.hf.space`.

Then Actions → **deploy-space** → *Run workflow*. The Space builds for about 10–15 minutes the first time (it downloads PyTorch and two small models). After that, every change to `backend/` on `master` redeploys automatically. Run **keep-awake** once by hand to check that it reports HTTP 200.

## 6. Vercel (website)

1. Add New → Project → import `shreya28/talentra`. The framework is detected as Next.js; keep the default build settings.
2. Environment variables, **before the first deploy** (the API address is read at build time):

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the **transaction pooler** string (port 6543), with `?sslmode=require` |
   | `SESSION_SECRET` | generated above |
   | `APP_URL` | the address Vercel gives the project, e.g. `https://talentra.vercel.app` |
   | `BACKEND_URL` | `https://<your-hf-name>-talentra-api.hf.space` |
   | `BACKEND_AUTH_TOKEN` | the Hugging Face **Read** token |

3. Deploy. If the address differs from what you put in `APP_URL`, correct `APP_URL` in both Vercel and the Space, then redeploy both.

## 7. Check it

- Open the site, sign in as a demo candidate, and upload a resume. After a minute, its parsed skills should appear.
- Sign in as `admin@demo.talentra.test` with your admin password → AI operations should show the worker online.
- Vercel and the Space each keep logs: Vercel → Deployments → Logs; Space → Logs.

## Optional: Google sign-in

"Continue with Google" appears on the sign-in and register pages once both Google settings are present. Google Cloud's OAuth setup is free and doesn't need a card.

1. [console.cloud.google.com](https://console.cloud.google.com) → create a project, e.g. `talentra`.
2. **Google Auth Platform → Branding**: app name *Talentra*, your support email, and the Vercel address as the home page. **Audience**: *External*. While the app is in *Testing*, only the Google accounts you add as test users can sign in; choose **Publish app** when anyone should be able to. Talentra asks only for the basic `openid`, `email` and `profile` scopes, which don't need Google's review.
3. **Clients → Create client → Web application**. Under **Authorised redirect URIs** add:
   - `https://<your-vercel-address>/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (for your own computer)
4. Copy the client ID and secret into Vercel as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and into your own `.env` for local use), then redeploy.

How it behaves:

- **New people** use *Sign up with Google* on the register page. They still pick candidate or employer and accept the terms; Google provides their name and verified email. Such accounts have no password.
- **Existing accounts** link Google once from **Settings → Sign-in methods** while signed in. Talentra never links a Google account just because the email matches, because it doesn't verify emails itself: someone could otherwise register another person's email with their own password and inherit their Google sign-ins.
- A linked Google account can be unlinked from Settings, unless it's the account's only way to sign in.
- If the redirect address doesn't exactly match `APP_URL` + `/api/auth/google/callback`, Google shows *redirect_uri_mismatch*: check `APP_URL` and the URIs from step 3.

## If something fails

- **"self-signed certificate in certificate chain"** from the website or migrations: newer versions of the Postgres driver check the server certificate strictly. Download Supabase's CA certificate (Project Settings → Database → SSL) and add `&sslrootcert=<path>` locally. On Vercel, `?sslmode=no-verify` still encrypts the connection but skips the identity check, so use it only if the certificate route doesn't work.
- **API pages show errors:** look at the Space logs. A missing secret names itself at start-up.
- **Uploads fail:** check `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` in the Space.

## Changing things later

Merge to `master`. Vercel redeploys the website by itself, and the `deploy-space` workflow redeploys the API. For database changes, run `npm run db:migrate` against Supabase (step 2) before or with the deploy.
