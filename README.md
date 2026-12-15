# Gym tracker

A web app for logging gym workouts and seeing progress over time: a built-in stopwatch,
structured sets (weight x reps, pre-filled from last time), a technique checklist and photos per
exercise, a calendar of training days and streaks, each lift's progression of targets (sets, reps,
then weight), drop sets, climbing grades, and how the routine has evolved. Years of training history logged in a WhatsApp chat are imported with their real
dates.

Designed phone first (that's where workouts get logged), and laid out as a dashboard on
computers, where visitors can open it as a guest and explore a private, temporary copy of the
real training log. The look ("Iron & Ember": ink black, bone and blood red, condensed poster type,
film grain) was designed in Lovable and lives in Tailwind token remaps in `frontend/src/index.css`.

Built in stages alongside its sibling project, the
[pantry app](https://github.com/smvanegasp/pantry-mgmt-app), and shares its architecture.
**Status:** live at **https://gym.sergiovanegas.com** with the full imported history (stages 0-9:
logging, history, progress, a desktop dashboard, guest demos, a stats-led welcome page, AWS,
in-app feedback, Peloton screenshots; stage 10a brings the redesign and the streak on Train). The full plan is in [docs/BACKLOG.md](docs/BACKLOG.md).

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, Phosphor icons; charts in plain SVG |
| Backend | Python 3.12, FastAPI, boto3 (managed with uv) |
| Data | DynamoDB, single table, partitioned by space (owner log or guest sandbox) |
| Local dev | Docker Compose: API, DynamoDB Local, Vite dev server |
| Hosting | AWS: CloudFront, S3, API Gateway, Lambda (same Docker image), DynamoDB, SSM, CloudWatch alarms |
| Infra | Terraform (`infra/`, remote state in S3) |
| CI/CD | GitHub Actions: tests, build, Docker build, secret scan; deploy on merge via OIDC |

## How changes ship

```mermaid
flowchart LR
  A[Branch per stage] --> B[docker compose up]
  B --> C[Phone test via ngrok]
  C --> D[Pull request]
  D --> E[CI: pytest, vitest, build, docker, gitleaks]
  E --> F[Merge to main]
  F --> G[Deploy workflow: Lambda image + frontend to S3/CloudFront]
```

The deploy workflow stays off until the AWS stack exists (repository variable `DEPLOY_ENABLED`).
It authenticates to AWS with GitHub OIDC, so no AWS keys are stored in GitHub.

## Run locally

Requires Docker Desktop. Host ports are chosen so this stack can run next to the pantry app's.

```sh
docker compose up -d --build     # app: http://localhost:5180   API docs: http://localhost:8090/api/docs
```

Test on a phone through a tunnel: `ngrok http 5180`.

## Tests

```sh
cd backend && uv run pytest -q          # moto: in-memory AWS, no real calls
cd frontend && npm test && npm run build
```

## Security and privacy

- Public repo: secrets, `.env` files, Terraform state and `*.tfvars` are git-ignored, and CI runs
  gitleaks on every push and pull request.
- The raw WhatsApp export stays in a git-ignored `private/` folder. Only the import code is in
  the repo; parsed workouts are written straight to the database.
- Visitors get a **private 24-hour copy** of the log (a "sandbox" in the same table, its rows
  expiring with DynamoDB TTL); the space comes only from a signed httpOnly cookie, so a guest can't
  reach the owner's data. The owner logs in with a 6-digit passcode (scrypt hash; three wrong tries
  pause login on that network). Demo creation, guest photo uploads and feedback are rate-limited.
  Before signing in, the welcome page reads a public summary with only training days and current
  targets, and the yearly recaps (this year to date, updated every quarter): totals only (days, hours, sets, lbs, the most-done exercises,
  targets), never notes, photos or workouts.
- In-app feedback (from the owner or guests) is stored outside every sandbox, read only by the
  owner, and never copied into the repo.
- On AWS, secrets live in SSM Parameter Store (SecureString) and the API only accepts requests
  that come through CloudFront.
- Two optional AI features on Groq, off without `GROQ_API_KEY`; guest demos get them too, capped
  per demo and per day: when a note is
  written on an exercise, the API sends that note and the exercise's current cues to gpt-oss-120b,
  which suggests adding or rewording a cue (the owner accepts or ignores it; nothing changes on its
  own); and a Peloton class summary screenshot is sent to qwen/qwen3.8-27b, which returns the class
  stats as JSON (each field validated, the rest dropped).

## Repo map

```
backend/        FastAPI app (app/, incl. the WhatsApp importer) and pytest suite (tests/)
frontend/       React app (src/pages, src/components, src/lib)
scripts/        deploy helpers, WhatsApp import CLI
.github/        CI, deploy and Dependabot
docs/           backlog and plan
AGENTS.md       working guide for coding agents (context, rules, status)
```
