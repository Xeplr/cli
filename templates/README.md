# __NAME__

An xeplr application, created by [`@xeplr/cli`](https://www.npmjs.com/package/@xeplr/cli).

```
__NAME__/
├─ api/        the API and the sign-in service          → api/README.md
├─ ui/         the React app                           → ui/README.md
├─ mobile/     the same app on a phone, drawn natively  → mobile/README.md
├─ BUILDING.md every step of building the app: what is a click, what needs a function
├─ CLAUDE.md   how to change this app — for Claude, and a good read for people
└─ .claude/    Claude Code's ui-builder agent and the guard that asks you before UI is drawn by hand
```

## Start it

Needs **PostgreSQL** and **Redis** running.

```bash
cd api && npm run start-auth     # sign-in           http://localhost:__AUTH_PORT__
cd api && npm run start-api      # the API           http://localhost:__API_PORT__
cd ui  && npm run dev            # the app           http://localhost:__UI_PORT__
```

Open http://localhost:__UI_PORT__ and sign in as `__ADMIN_EMAIL__`.

Flows (`@xeplr/workflow-api`) run **inside the API**, in a database of their
own that the API creates on first start — nothing else to start. Their clock,
`@xeplr/jobs` (schedules, Wait boxes running out, reminders), starts with them,
in a database of its own (`DB_JOBS`), also created on first start.

## Where each address goes

The browser only ever calls **paths** on the app's own address — never a port.
What serves each path is decided in ONE place per environment: Vite's dev proxy
locally (`ui/vite.config.js`, from `ui/.env`), nginx in production.

| path | served by | local (`ui/.env`) | production (nginx) |
|---|---|---|---|
| `/auth/api/…` | the sign-in service | `AUTH_URL` | `127.0.0.1:<AUTH_PORT>` |
| `/api/workflow/…` | flows — `@xeplr/workflow-api`, inside the API | `API_URL` | `127.0.0.1:<__PREFIX___PORT>` |
| `/api/…`, `/health`, `/whoami` | the API | `API_URL` | `127.0.0.1:<__PREFIX___PORT>` |

### Production — the Deploy workflow

**Deploy is one button:** GitHub → Actions → **Deploy** → Run workflow
(`.github/workflows/deploy.yml`). It builds a release (`scripts/bundle.sh`:
the committed `api/`, the built pages, `deploy/`), copies it to your server
over SSH and runs its `activate.sh` there, which installs it (`npm ci`),
switches the two services to it, checks they answer, and **puts the previous
release back** if they do not. **CI** (`.github/workflows/ci.yml`) checks every
push: no known vulnerability, the pages check, the UI builds.

Set these once in the repo (Settings → Secrets and variables → Actions):

| | name | |
|---|---|---|
| secret | `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` | the server, a login with passwordless sudo, its private key |
| secret | `DEPLOY_KNOWN_HOSTS` | optional — `ssh-keyscan <host>`; without it the host key is trusted on first sight |
| variable | `DEPLOY_PORT`, `DEPLOY_ROOT` | optional — SSH port (22), where releases live (`/data/__NAME__`) |
| variable | **`API_PORT`** | optional — the API's port, written into `production.env` as `__PREFIX___PORT` |
| variable | **`AUTH_PORT`** | optional — the sign-in service's port (`AUTH_PORT`) |

**The ports:** a port variable that is set is written into the server's env
file on every deploy. Not set: the server keeps the port its env file already
has, or — the first time — takes the **default**, the port this app was
generated with (API `__API_PORT__`, sign-in `__AUTH_PORT__`). Changing a port
later means changing the variable and deploying; update nginx to match.

The server needs Node 22+ for every user, Postgres and Redis. On it:

```
/data/__NAME__/shared/production.env   the settings, kept across releases (each release's api/production.env links here)
/data/__NAME__/shared/SETUP_CODE       the setup page's one-time code, while settings are missing
/data/__NAME__/shared/FIRST_LOGIN      the first Super Admin password
/data/__NAME__/shared/logs/            LOG_DIR
/data/__NAME__/shared/uploads/         UPLOAD_DIR — profile pictures (the app's files are under XEPLR_DATA_DIR)
/data/__NAME__/releases/<release>/     one folder per release (the newest 5 kept)
/data/__NAME__/current                 → the release serving; nginx serves current/ui
```

**Settings never fail a deploy** (`@xeplr/setup`, `api/setup.schema.js`).
The deploy fills in everything that can be generated or worked out — the
encryption key, the sign-in secret, the first Super Admin password (in
`shared/FIRST_LOGIN`, never printed), the encrypted database login (from
`DB_HOST` / `DB_PASSWORD`), the email links (from `SERVER_NAME`). What only a
person knows (the database server and password, the database names, the data
folder, the Super Admin's email, the domain) is asked on **the setup page**:
the first deploy ends with the API in setup mode — healthy, waiting — at
`https://<domain>/setup` (or `http://127.0.0.1:<API port>/setup` over an SSH
tunnel), behind the one-time code in `shared/SETUP_CODE` (read it on the
server; it is never printed). Saving writes `production.env`, the services
restart into it, and the API makes its databases. A release already serving
is never taken down for a setting a new release needs: nothing is switched,
and the deploy names what to fill in. The sign-in service waits meanwhile
instead of crash-looping.

Mail (`SMTP_*`) is a feature: missing, the app runs and only the Super Admin
can get in; `GET /setup/status` says what it needs.

**After setup**, the Super Admin changes settings on **App settings** (the
settings menu, top right; `@xeplr/ui-setup`). Generated values are never
changeable there; secrets show only *set*; every live check (the database
login) must pass; every change is recorded in `settings_audit` (names only,
never values); then both services restart into it.

nginx routes the paths (`deploy/nginx.conf.example` — copy it, set the
domain, and the ports if the variables changed them):

```nginx
server {
  server_name app.example.com;
  root /data/__NAME__/current/ui;

  location /auth/api/     { proxy_pass http://127.0.0.1:__AUTH_PORT__; }
  location /api/          { proxy_pass http://127.0.0.1:__API_PORT__; }
  location = /health      { proxy_pass http://127.0.0.1:__API_PORT__; }
  location = /whoami      { proxy_pass http://127.0.0.1:__API_PORT__; }
  location /setup         { proxy_pass http://127.0.0.1:__API_PORT__; }   # setup page + /setup/status
  location /              { try_files $uri /index.html; }   # the React app's own pages
}
```

Every one of these checks the same sign-in token, so one login covers them all.

**By hand, without GitHub:** `./scripts/bundle.sh`, copy the zip into
`<root>/releases/` on the server, unzip it there and run
`<release>/activate.sh [--api-port N] [--auth-port N]`.

## What is in it

- **Sign-in** — login, register, password reset, profile, and the admin screens for users, roles and permissions (`@xeplr/auth`, `@xeplr/ui-account`).
- **Tasks** — a sample built from screens: a list, and a form it opens on a page of its own, saved into an ordinary `tasks` table. The form is filled in over three steps and uses every control there is — text, a dropdown, radio buttons, a tick box, a date, a date and time, several tags at once, and a file.
- **App settings** — in the settings menu, for Super Admin: every setting the install runs with (its env file), changed in place; the app restarts into the change, and every change is recorded (`@xeplr/setup`, `@xeplr/ui-setup`). Before the first setup the API serves a setup page instead — see Production.
- **Connections** — in the settings menu, for admins: the systems this app reads from and writes to — a Google Sheet (upload the Google key file; it says which address to share each sheet with), a Shopify store, a database, another system's API, an S3 bucket. "Add a connection" asks *what* first, then only that type's fields; passwords and keys are stored encrypted and never shown again. A flow step or a job names a saved connection and gets its login only while it runs (`@xeplr/connections`, `@xeplr/ui-connections`).
- **Configure UI** — in the settings menu, for Super Admin: every form (make one, design it, publish it, add it to the side rail), every flow (screens one after another — each screen's events, and where it goes next) and the side rail itself (rename, reorder, hide).
- **Flows** — in the side rail: the journeys people can start, run by `@xeplr/workflow-api` inside the API.
- **A phone app** — `mobile/` (Expo): every form added to the menu, its list, add / edit, its buttons and the journeys, drawn natively from what the server holds — no screen code, nothing to change when a form is added (see `mobile/README.md`).
- **Functions** — `api/functions/`: your code, registered by event and picked by name in a screen's events or a flow step (see "Functions" below).

## Create a new UI

**[`BUILDING.md`](BUILDING.md) is the step-by-step guide** — masters, forms,
the menu, roles and flows by clicking; buttons, worked-out lists, rules and
emails as a function you write in `api/functions/` and then pick from a
dropdown in the designer; and what still needs a page written by hand.

- **Without code** — Configure UI → Forms → New form → design → Publish → Add to menu.
- **With Claude** — open Claude in this folder and give it (change the name and the fields):

  > Create a new UI for farming departments. One record is a farming department with: Name (required), Region (dropdown: North, South, East, West), Area in acres (number, at least 0), Started on (date), Notes (long text). Show Name, Region and Area in the list. Follow "Create a new UI" in CLAUDE.md.

__WF_README__
## Rules this app follows

| Rule | Why |
|---|---|
| Records live in **real tables**, one column per field — never JSON. | Reports stay plain SQL. |
| A **key** and a **label**, everywhere: code uses keys (form keys, menu keys); people read labels, renamed in Configure UI. | Renaming what people see never breaks code. |
| **`REDIS_PREFIX`** in `api/development.env` is required and unique to this app. | Apps sharing a Redis would otherwise serve each other's sessions and permissions. |
| Designing and publishing forms is **Super Admin only**. | Publishing changes database tables. |
| **App settings** is **Super Admin only** (a `system`-scope API); generated values (`ENCRYPTION_KEY`, `AUTH_JWT_SECRET`) are never changeable, secrets never shown, every change audited by name. | It changes the whole install, for every company on it. A new key would make every stored login unreadable. |
| A missing setting **never stops the deploy**: core missing → the setup page; a feature's (mail) → that feature off. | Nobody hand-writes the env file; nothing crash-loops. |
| Rules that must hold go in **server functions** (`api/functions/`), named in a screen's events; the browser only shapes what people see and send. | The browser is not a security boundary. |
| Every data address is under **`/api`**. | A page and a data path must never collide. |
| A screen is a **document**; a button is a **registered function and its parameters**; a page written by hand is **web only**, listed in `ui/pages.json` with the reason. | What is a document can be drawn anywhere — a phone app too. The pre-commit hook and Configure UI → Menu say which pages are not. |
| Claude builds UI only from screens: UI work goes to the **`ui-builder` agent**, and the **guard** (`.claude/settings.json`) asks you before Claude writes a page by hand, raw controls, a stylesheet or a web-only page. The pre-commit refuses a route nobody listed in `ui/pages.json`. | A rule written down is forgotten in a long task; a check on every write is not. |
| Every file the app keeps is under **`XEPLR_DATA_DIR`**, a folder per company. | One place to back up, and no company reads another's files. |

The full list, and where each piece lives, is in `CLAUDE.md`.
