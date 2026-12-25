# @xeplr/cli

Creates a working xeplr application — an API, sign-in, and a UI — from a few
questions, installs it, and sets up its databases.

```bash
npx @xeplr/cli@latest new myapp
```

`@latest` makes npx fetch the newest version rather than one it cached earlier.

## What you get

```
myapp/
├─ api/     backend, sign-in, your data
└─ ui/      React frontend
```

Already working, with nothing to wire up:

- **Sign-in** — login, register, forgot and reset password, activation,
  profile, change password, and the admin screens for users, roles and
  permissions. You write none of them.
- **A guarded API** — every address needs a valid token. An address you want
  open is named explicitly; there is no way to leave the whole thing public by
  forgetting.
- **A sample built with the screen designer** — a task list whose New and Edit
  open the task form on a page of its own, filled in over three steps and saving
  as you type into an ordinary `tasks` table. It uses every control there is:
  text, dropdown, radio buttons, tick box, date, date and time, a multi-select
  and a file upload. Neither the list nor the form is written by hand: both are
  screens ([`@xeplr/ui-factory`](https://www.npmjs.com/package/@xeplr/ui-factory)),
  published when the API first starts.
- **Home: a tile for every place**, in groups (Records, Automation, Settings),
  each with a line on what it is for. There is no side rail: the logo in the
  top bar goes back to Home. Places live in `ui/src/menu.jsx`.
- **Email templates**: what the app's emails say, designed in the email
  designer — an example "Welcome" to start from, **Make a copy…** for another;
  with companies, each company's save is its own copy. A store of its own
  (`EMAIL_DB_NAME`, `@xeplr/email`), made on first start.
- **Configure UI** for Super Admin, in the settings menu (top right), and a
  tile on Home:
  - **Forms**: every UI in the app. New form (a **label** people see and a
    **key** that names its table), design its form and its list, publish (which
    creates or changes its table), open it, **add it to the menu** (a tile on Home) — no
    code, no Claude needed.
  - **Menu**: rename, reorder and hide Home's places.

  Nobody else sees it, and the API refuses everyone else.
- **Settings that never fail a deploy** ([`@xeplr/setup`](https://www.npmjs.com/package/@xeplr/setup)) —
  `api/setup.schema.js` describes every setting `api/env.required.js` lists.
  On a server with no settings yet the API does not exit: it serves a **setup
  page** on its own port (`/setup`, behind a one-time code in `api/SETUP_CODE`,
  never in a log — a deploy's run summary shows it), asks only what a person
  knows (database server and password, database names, data folder, domain,
  the Super Admin's email and password), generates or works out the rest
  (keys, the encrypted logins, email links), and restarts into the app, which makes its
  databases. The sign-in service waits meanwhile. Mail is a feature: missing,
  the app runs without it. `deploy/api.service` and `deploy/auth.service` are
  systemd units with `Restart=always`.
- **A deployer, the same as Xeplr Analytics'** — `deploy/bundle.sh` zips the
  built UI and the API (its lockfile included); on the server the zip's
  `activate.sh` keeps one `shared/production.env` across releases, `npm ci`s,
  switches the services, health-checks and rolls back to the previous release
  if the new one does not come up. `.github/workflows/deploy.yml` does both: a
  push to `develop` deploys a dev copy, `main` deploys production from a
  button. It needs three GitHub secrets — `DEPLOY_HOST`, `DEPLOY_USER` (with
  passwordless sudo), `DEPLOY_SSH_KEY` — and no settings: the first deploy is
  the setup page. Each copy is a GitHub environment (`production`, `dev`)
  with the same names and its own values — server, folder, ports
  (`API_PORT` / `AUTH_PORT`, written into the server's env file; unset, the file keeps its own, else the generated
  port). Everything is in the app's `deploy/README.md`.
- **CI** — `.github/workflows/ci.yml`: on every push, no known vulnerability,
  the pages check, the UI build, the API's tests.
- **App settings** for Super Admin, in the settings menu — the install's
  settings seen and changed in place ([`@xeplr/ui-setup`](https://www.npmjs.com/package/@xeplr/ui-setup)
  on `/api/app-settings`): secrets shown only as *set*, generated keys never
  changeable, the database login tried before saving, every change recorded in
  `settings_audit` (names only), then both services restart into it. A
  `system`-scope API mapped to Super Admin alone (`migrations-auth/0006`).
- **Flows, in every app** — your forms one after another. Designed in
  Configure UI → Flows: for each screen, the app's functions that run around
  its records (its events) and where the journey goes once it is saved — a
  screen, a function that decides, or the end. Walked at `/journey/<key>`, and
  resumable. Run by `@xeplr/workflow-api` **inside the API**, in a database of
  its own (`<name>_workflow`, created on first start) — nothing extra to start.
  Its clock is `@xeplr/jobs`, started with it in a database of its own
  (`<name>_jobs`): schedules and timed work (a Wait box running out, a
  reminder) run as jobs. It follows the app's tenancy (none, or the levels you chose) and never creates
  companies or workspaces of its own. Approvals (another person's turn) are not
  part of it.
- **A phone app** — `mobile/` (Expo): the same app drawn natively on Android and iOS — every form added to the menu, its list, add / edit, its buttons and the journeys — with no screen code of its own: it draws what the server holds (`@xeplr/ui-factory/native`, `@xeplr/ui-account/native`). Try it with Expo Go, build an APK with `npm run build:apk`. An app whose data is split by company asks for the company first, on the phone as on the web.
- **Functions** — `api/functions/`: the app's own code, registered with
  `@xeplr/actions` by the event it is for (`beforeSave`, `afterSave`, …,
  `decide`) and picked by name in a screen's events or a flow step. Two to start
  from: `tidyTaskTitle` (Tasks' `beforeSave`) and `byPriority` (a `decide`).
- **Multi-tenancy, if you ask for it** — companies (or companies and
  workspaces, up to four levels). Every row is stamped with the one it was made
  in, every read sees only its rows, membership is checked on every request,
  and choosing one is the first screen after signing in.
- **A welcome screen** that checks it can reach everything and tells you which
  files to change first.
- **`BUILDING.md`** — every step of building the app, click or code (see below).
- **READMEs** at the project root and in `api/` and `ui/`: how to start it,
  every command, where things live, and the rules the app follows.
- **A `CLAUDE.md`** that tells Claude how to create a new UI in this app — the
  screens, the page with its front-end hooks, the server hooks and model, the
  route and menu entry — and a ready prompt (also shown beside the sample):

  > Create a new UI for farming departments. One record is a farming department
  > with: Name (required), Region (dropdown: North, South, East, West), Area in
  > acres (number, at least 0), Started on (date), Certifications (choose several:
  > Organic, Fair trade, Rainforest), Inspection at (date and time), Licence
  > (file: .pdf or .jpg), Notes (long text). Show Name, Region and Area in the
  > list. Follow "Create a new UI" in CLAUDE.md.

## Rules the generated app follows

These are architecture decisions, not defaults to tune — each one exists because the alternative failed quietly.

| Rule | Where | Why |
|---|---|---|
| **Records live in real tables, one column per field — never JSON.** | `@xeplr/factory` | `select * from tasks` and plain-SQL reports must work. Only a screen's *design* is JSON (the `factory_screens` table). |
| **A key and a label, everywhere.** A form's key (`farming_department`) names its screens and table and never changes once published; its label is renamed any time. A menu item's key (`menus.name`, used by `drawerItems` / `settingsOverrides` in `ui/src/App.jsx` and `ui/src/menu.js`) is what code matches; its label is what the rail shows. | `@xeplr/auth`, `@xeplr/ui-account` | Code must never break because someone renamed something people read. No label is written in code. |
| **`REDIS_PREFIX` is required and unique per app** (`api/development.env`, set to `<name>:`). | `@xeplr/auth`, `@xeplr/utils` | Two apps on one Redis under the shared default serve each other's sessions, menus and API permissions. Sign-in refuses to start without it, or with `xeplr:`. |
| **Designing, new forms and publishing are Super Admin only.** | `api/routes/access.js`, `@xeplr/auth` menu routes | Publishing changes database tables. Every other screen route checks the permission catalog. |
| **The browser is not a security boundary.** Front-end hooks (`ui/src/pages/Edit<Form>.jsx`) shape what people see and send; anything that must hold goes in server hooks (`api/screens/<form>/<form>.hooks.js`); data shape in the model (`<form>.model.js`). | `@xeplr/ui-factory`, `@xeplr/factory` | |
| **Anything every app would write identically lives in a package, not in the generated app.** A generated app is a starting point that then lives its own life — glue copied into it can never be fixed centrally, so an app made last month keeps that copy forever. When the flow designer needed this app's forms, its functions and its flows, the wiring went into `@xeplr/ui-factory` (`FlowDesignerPage`) and the generated page passes its two API clients. | `@xeplr/ui-factory` | A fix or a new control type has to reach apps that already exist, and it cannot reach code that was copied into them. `test/cli.test.js` fails if the glue reappears in the generated app. |
| **Every page works on a phone.** The top bar is the same on a phone, Home's tiles go two to a row, forms from the designer go one field per row, and tables scroll sideways inside their own box with their row buttons pinned on screen. | `@xeplr/ui-account`, `@xeplr/ui-factory`, `@xeplr/ui-table`, `ui/src/index.css` | One design serves both. A phone-only copy of a screen drifts from the real one, and a scaled-down desktop form is text too small to read in boxes too small to tap. |
| **A screen is a document; a button is a registered function and its parameters; a page written by hand is web only.** Every route is listed in `ui/pages.json` — `documents`, or `webOnly` with the reason. | `@xeplr/ui-factory` (`xeplr-factory pages`), `.githooks/pre-commit`, Configure UI → Menu | What is a document can be drawn by anything that reads it — a phone app too. A hand-written page is allowed, but never a secret: every commit warns about it, refuses a route nobody listed, and the menu tags it. |
| **Claude builds UI only from screens.** UI work goes to the app's `ui-builder` agent; before Claude writes a page by hand, raw controls, a stylesheet or a web-only page, Claude Code stops and asks the person. | `.claude/agents/ui-builder.md`, `.claude/settings.json` → `xeplr-factory guard` (`@xeplr/ui-factory`) | A rule written in CLAUDE.md is read once and forgotten in a long task; the guard runs on every write, and updates with the package. |
| **Every file the app keeps is under `XEPLR_DATA_DIR`** — absolute, a folder per company. | `@xeplr/actions`, `@xeplr/factory`, `api/development.env` | One folder to back up, and no company reads another's files. A relative or missing folder is refused rather than read as empty. |
| **Every data address is under `/api`.** | `api/routes`, `ui/vite.config.js` | A page path and a data path must never collide. |
| **No guessed database names or connections.** | `api/development.env` | A wrong-but-present value starts cleanly and reads as empty data. |
| **A missing setting never stops a deploy.** Core missing → the setup page; a feature's (mail) → that feature off; set but unreadable (a login this key cannot decrypt) → the setup page asks again. | `api/setup.schema.js`, `@xeplr/setup`, `@xeplr/base-apis` | Nobody hand-writes a production env file, and nothing crash-loops waiting for one. |
| **App settings is Super Admin only, and audited.** | `api/routes/appSettings.js`, `migrations-auth/0006` | It rewrites the whole install for every company on it; a company admin's rights end at their company. |
| **Email is checked at start, never fatal.** The sign-in banner shows `email ✓ …` or `✗ NOT WORKING — reason`. | `@xeplr/auth` | Sign-in works without email; activation, invite and reset links cannot be sent until `EMAIL_PROVIDER` is set. |

## Before you start

- **Node.js** 18 or later
- **PostgreSQL** and **Redis**, running. Redis keeps sign-in sessions.

`xeplr new` looks for both on this computer first (ports 5432 and 6379). If
one is missing, it shows the commands and, if you say yes, installs and starts
it:

| Computer | What it runs |
|---|---|
| macOS with Homebrew | `brew install postgresql@16` / `redis`, then `brew services start` for each. The app signs in as your own user, with no password. |
| Linux with apt (Debian, Ubuntu) | `sudo apt-get install -y postgresql` / `redis-server`, then `sudo systemctl enable --now` for each. sudo asks for your password. The `postgres` user is given a generated password (sent to `psql` on stdin, never on a command line), and the app uses it. |
| Linux with dnf, Windows, or no package manager | The commands are **printed, not run**. On dnf, Postgres's login rules need editing by hand. On Windows, Redis has no build, so it runs in Docker or WSL. |

When it installs Postgres, the database questions are skipped, because the
login is already known. When answers are piped (no terminal), it only says
what is missing and installs nothing. `--no-services` skips the check. A
database on another server is yours to give in the questions; only this
computer is checked.

Without Redis, login appears to work and then every request is refused as
"Invalid or expired token". The sign-in service checks for it at startup and
refuses to start rather than let you meet that message.

Works on macOS, Linux and Windows. Nothing it generates depends on a unix
shell.

## Then

The installer has already run `npm install` in both halves and — when you gave
the database connection — `npm run setup`, which creates both databases, the
sign-in tables and the permissions. Start it:

```bash
cd myapp/api && npm run start-auth   # sign-in
cd myapp/api && npm run start-api    # your API — publishes the sample screens on first start
cd myapp/ui  && npm run dev          # the app
```

Open the UI and sign in with the account you named. As Super Admin you will
see **Configure UI** in the settings menu, top right.

**Use a new project name for a new app.** The name decides the database names
(`<name>_auth`, `<name>_api`); an existing database is kept as it is, with its
accounts — the super admin you enter is created only in a fresh one.

Dashes in the name become underscores in the database names: `my-app` gets
`my_app_auth` and `my_app_api`. `@xeplr/db` creates only plain identifiers
(letters, digits, `_`) because `CREATE DATABASE` cannot take its name as a
parameter, and the project name itself cannot hold `_` (it is also a folder and
a package name).

`xeplr new myapp --no-install` only writes the files; then run `npm install` in
`api` and `ui`, and `npm run setup` in `api`, yourself. If set-up stops part
way (Postgres not running, say), the installer says which step and the command
to run again.

## Building the app — what is a click, what is code

Every generated project has a **`BUILDING.md`** at its root: every step of
growing it into a full application, each marked as a **click** in Configure UI
or **code**.

- **Clicks** — masters, forms and their lists (publishing creates the tables),
  Home's places, users and roles, flows.
- **Code, then a click** — everything a screen *does*: buttons, lists worked out
  from several tables (with chips, KPI cards and a date range), a record's
  details and comments, suggestions as you type, rules on save, emails after.
  Each is a function in `api/functions/`, registered with `@xeplr/actions`
  under the event it is for; the designer then offers it in a dropdown in the
  right place (a button's **Runs**, a list's **Rows from**, …). The guide lists
  all thirteen events, where each is picked, what it gets and returns, with a
  recipe for the common ones.
- **Still a page written by hand** — a screen that is not a form and its list
  (a record's own view, a Home with tiles), a record on its own page, fields
  that show or hide as another changes, charts, approvals, addresses of your
  own. Each is named, with what to write.

## Creating a new UI

Two ways, both in the running app's project:

- **No code** — Configure UI → Forms → New form → design → Publish → Add to menu.
- **With Claude** — open Claude in the project folder and give it this (it is
  also beside the sample, with a Copy button):

  > Create a new UI for farming departments. One record is a farming department
  > with: Name (required), Region (dropdown: North, South, East, West), Area in
  > acres (number, at least 0), Started on (date), Certifications (choose several:
  > Organic, Fair trade, Rainforest), Inspection at (date and time), Licence
  > (file: .pdf or .jpg), Notes (long text). Show Name, Region and Area in the
  > list. Follow "Create a new UI" in CLAUDE.md.

  Claude follows `CLAUDE.md`: the screens and server functions and model
  (`npx xeplr-factory screens … --no-pages`), the page with its front-end hooks,
  the route, the side-rail item and its menu row. Then restart the sign-in
  service and the API — the API publishes the new screens and creates the table.

## Commands in a generated project

| Where | Command | Does |
|---|---|---|
| `api/` | `npm run setup` | create both databases, the sign-in tables, permissions and menus |
| `api/` | `npm run start-auth` | the sign-in service |
| `api/` | `npm run start-api` | the API — runs migrations and publishes never-published screens on start |
| `api/` | `npm run migrate:auth` | apply new `migrations-auth/*.sql` (e.g. a new menu row) |
| `api/` | `npm run db:encrypt` | redo the encrypted database connection |
| `api/` | `npx xeplr-factory screens screens/<form>/<form>.entity.json -o screens/<form> --no-pages` | a form's screens, server functions and model from its spec |
| `api/` | `npx xeplr-factory validate <screen>.json` | check a screen document |
| `ui/` | `npm run dev` | the app |
| the project | `./deploy/bundle.sh` | a deployable zip in `dist/` — see `deploy/README.md` |

## Changing the database connection later

A password rotates, the database moves, or the first answer was wrong. From
the project's `api` folder:

```bash
npm run db:encrypt
```

It reads the encryption key out of your settings, asks for the database
details, and rewrites every connection setting for you.

The same thing without a project to run it in — before `npm install`, or from
any other folder — is `npx @xeplr/cli encrypt`. It asks for the key too, and
prints the result rather than writing it.

## If you skip the connection question

The setting is left **blank**, with `npx @xeplr/cli encrypt` written directly
above it in `api/development.env`.

That is deliberate. Host, port, user and password are encrypted together into a
single string, and a guessed value would start cleanly, migrate, serve traffic,
and read as *empty data* rather than as an error — the most expensive way for
this to go wrong. Until you fill it in, the API serves its setup page
(`http://127.0.0.1:<api port>/setup`, the code in `api/SETUP_CODE`) and the
sign-in service waits — or fill it from the terminal with `npm run db:encrypt`.

The same rule applies to every database name and storage path in a xeplr app:
no defaults, ever.

## Questions it asks

| | |
|---|---|
| Project name | the folder, and the database prefix |
| Port decade | three consecutive ports — ui, sign-in, api |
| Super admin email | the account you sign in with |
| Super admin password | its password |
| Multi-tenant? | no — or the levels, outermost first: `company`, `company, workspace` |
| Database connection | host, port, user, password — or skip, and fill it in later |

Encryption keys and signing secrets are **generated, never asked**.

**Flows, inside the API.** `@xeplr/workflow-api` is a dependency of `api/`,
and `bin/www` starts it with `registerWorkflow` after the screens — in a
database of its own (`DB_WORKFLOW`, `<name>_workflow`: a sub-product embedded in
an app keeps its tables apart, and creates the database on first start), with
`tenantTables: false` so it follows the app's tenancy rather than creating
`companies` / `workspaces`, and `access: true` so each flows route checks the
caller's permissions, which its `migrations-auth` grants (loaded through
`XEPLR_AUTH_MIGRATIONS`). Its clock is `@xeplr/jobs` (`api/workflow.js`): the
engine runs no timer, so `workflow.js` registers the engine's `jobActions`,
starts jobs in their own database (`DB_JOBS`, `<name>_jobs`, from jobs'
`requiredEnv`, `init({ migrate: true })`), passes `keepSchedule`, `startJob` and
`finishJob` (`jobs.finishHandedOff`: a run tells its job how it ended, so a
schedule "since the last successful run" counts its period only on success)
to `registerWorkflow`, and starts the jobs scheduler. The app has no jobs
screens; the jobs only run. The designer is `@xeplr/ui-factory`'s
`FlowDesignerPage`; the paid canvas designer (X-Flow) is not part of a
generated app.

## Licence

MIT
