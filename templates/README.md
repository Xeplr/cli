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

### Production

**Deploying is `deploy/`** — the same three scripts as Xeplr Analytics:
`deploy/bundle.sh` builds a zip, its `activate.sh` installs it on the server
beside the earlier releases, switches the services, health-checks and rolls
back if it does not come up. `.github/workflows/deploy.yml` runs both: a push
to `develop` deploys the dev copy, `main` deploys production from the Actions
tab. Each copy is a GitHub environment (`production`, `dev`) holding the same
names with its own values: the secrets `DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, and the variables `DEPLOY_ROOT`, `APP_URL`, `API_PORT`,
`AUTH_PORT`. The ports are written into the server's env file; unset, the file keeps its own, and a first deploy takes
`__API_PORT__` / `__AUTH_PORT__`. The whole list, the server's layout and doing
it by hand are in **[`deploy/README.md`](deploy/README.md)**.
`.github/workflows/ci.yml` checks every push: no known vulnerability, the
pages check, the UI build, the API's tests.

**Settings never fail a deploy** (`@xeplr/setup`, `api/setup.schema.js`).
The two services run from the units in `deploy/` (`api.service`,
`auth.service` — `Restart=always`, `NODE_ENV=production`). With no
`api/production.env` yet — or one missing something only a person knows —
the API does not exit: it serves **the setup page** on its own port
(`https://<domain>/setup`, or `http://127.0.0.1:__API_PORT__/setup`), behind a
one-time code written to `api/SETUP_CODE` (deployed by `deploy.yml`, the
run's summary shows it; it is never in a log). The page asks for the database
server and password, the database names, the data folder, the domain, and
the Super Admin's email and password — chosen there, so you sign in with
them straight after; everything else is generated or worked out — the
encryption key, the sign-in secret, the encrypted logins, the email links.
Saving writes `api/production.env`, the
services restart into it, and the API makes its databases. The sign-in
service waits meanwhile instead of crash-looping. The API's port
(`__PREFIX___PORT`) must be in the file (or the unit's environment) for the
page to be reachable: copy `api/production.env.example` as a start.
Deployed by `activate.sh`, the settings live in `<root>/shared/production.env`
(made from that example on the first deploy, with the data, log and upload
folders beside it), the setup code in `<root>/shared/SETUP_CODE`, and both outlive
every release.

Mail (`SMTP_*`) is a feature: missing, the app runs and only the Super Admin
can get in; `GET /setup/status` says what it needs.

**After setup**, the Super Admin changes settings on **App settings** (the
settings menu, top right; `@xeplr/ui-setup`). Generated values are never
changeable there; secrets show only *set*; every live check (the database
login) must pass; every change is recorded in `settings_audit` (names only,
never values); then both services restart into it.

nginx serves the built UI and routes the paths (`deploy/nginx.conf.example`
is the whole site, ready to copy):

```nginx
server {
  server_name app.example.com;
  root /srv/__NAME__/current/ui;

  location /auth/api/     { proxy_pass http://127.0.0.1:__AUTH_PORT__; }
  location /api/          { proxy_pass http://127.0.0.1:__API_PORT__; }
  location = /health      { proxy_pass http://127.0.0.1:__API_PORT__; }
  location = /whoami      { proxy_pass http://127.0.0.1:__API_PORT__; }
  location /setup         { proxy_pass http://127.0.0.1:__API_PORT__; }   # setup page + /setup/status
  location /              { try_files $uri /index.html; }   # the React app's own pages
}
```

Every one of these checks the same sign-in token, so one login covers them all.

## What is in it

- **Sign-in** — login, register, password reset, profile, and the admin screens for users, roles and permissions (`@xeplr/auth`, `@xeplr/ui-account`).
- **Tasks** — a sample built from screens: a list, and a form it opens on a page of its own, saved into an ordinary `tasks` table. The form is filled in over three steps and uses every control there is — text, a dropdown, radio buttons, a tick box, a date, a date and time, several tags at once, and a file.
- **App settings** — in the settings menu, for Super Admin: every setting the install runs with (its env file), changed in place; the app restarts into the change, and every change is recorded (`@xeplr/setup`, `@xeplr/ui-setup`). Before the first setup the API serves a setup page instead — see Production.
- **Connections** — in the settings menu, for admins: the systems this app reads from and writes to — a Google Sheet (upload the Google key file; it says which address to share each sheet with), a Shopify store, a database, another system's API, an S3 bucket. "Add a connection" asks *what* first, then only that type's fields; passwords and keys are stored encrypted and never shown again. A flow step or a job names a saved connection and gets its login only while it runs (`@xeplr/connections`, `@xeplr/ui-connections`).
- **Home** — a tile for every place a person may open, in groups (Records, Automation, Settings), each with a line on what it is for. There is **no side rail**: the logo in the top bar comes back to Home; the admin places are in the settings menu (top right) too. Places live in `ui/src/menu.jsx`; rename, reorder and hide them in Configure UI → Menu.
- **Email templates** — a tile on Home: what the app's emails say, designed in the **email designer** (an example "Welcome" to start from; **⋯ → Make a copy…** for another, **⋯ → Remove** for your own). With companies, each company's save is its own copy; the default stays everyone else's. Kept in `@xeplr/email`'s store, a database of its own (`EMAIL_DB_NAME`), made and migrated on first start.
- **Configure UI** — in the settings menu, for Super Admin: every form (make one, design it, publish it, add it to Home), every flow (screens one after another — each screen's events, and where it goes next) and the side rail itself (rename, reorder, hide).
- **Flows** — a tile on Home: the journeys people can start, run by `@xeplr/workflow-api` inside the API.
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
