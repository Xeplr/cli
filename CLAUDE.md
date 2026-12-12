# @xeplr/cli — map

`xeplr new <name>` asks a few questions and writes a whole xeplr app (api/ + ui/ + mobile/, sign-in,
factory forms, flows on workflow + jobs) from `templates/` (+ `templates-tenancy/` when tenancy is on);
`xeplr encrypt` redoes the DB connection string. It writes once into an empty folder and never updates
an existing app, so a template change reaches only apps generated after it.

## Where things are
- `bin/xeplr.js` — `main()`: `new` (collect → `plan.describe` → confirm → `generate` → `setup.run` → `nextSteps.describe`), `encrypt`, help
- `lib/questions.js` — `collect()`, `envPrefix()`, `databaseNames()` (api/auth/workflow/jobs DB names), `tenancyLevels()`, `secret()`, `NAME_RE`/`DB_NAME_RE`
- `lib/generate/index.js` — `substitutions()` (every `__TOKEN__`), `flowsSubstitutions()` (`__WF_README__`, `__WF_CLAUDE__` text), `tenancySubstitutions()` (`__MT_*__`, empty when off), `fill()` (unknown token throws; a line that is only an empty token is dropped), `generate()` (overlay tenancy files, `RENAME`, chmod `www` + pre-commit + `deploy/*.sh`, makes absolute `api/data` = `__DATA_DIR__`), `isOccupied()`
- `lib/setup.js` — `steps()`/`run()`: npm install api + ui, then `npm run setup` only with a connection; `lib/plan.js`, `lib/nextSteps.js` — the printed plan and next steps; `lib/prompt.js` — `createSession()` (piped answers work)
- `lib/commands/encrypt.js` — `run()`, `parseFlags()`, `findEnvFile()`, `writeConnection()` (every connection setting)

## Templates → generated app
- Docs the app carries: `templates/README.md`, `templates/CLAUDE.md` (the app's own map + "Create a new UI" recipe), `templates/BUILDING.md` (click vs code, every function event), `templates/api/README.md`, `templates/ui/README.md`, `templates/mobile/README.md`, `templates/api/migrations/README.md` — change them with the features they describe
- `api/setup.schema.js` — `@xeplr/setup` schema from `env.required.js` (generated keys, the Super Admin's email + password asked, encrypted logins from `DB_HOST`…, links from `SERVER_NAME`, `email` feature), `config(apiDir)`
- `api/bin/www` — boot: `checkEnv({ setup })` + `setup.verify` → setup mode (`app.setupMode`) | `ensureDatabaseFor(DB_API)`, `registerApplication('__NAME__')`, factory + app migrations, `db/setup`, `factory.init` + `publishScreens(screens.documents)`, `workflow.js`, `app()`
- `api/workflow.js` — `jobs.init({migrate:true, defaultActions:false, onFinish: engine.jobFinished})` with `engine.jobActions`, `registerWorkflow({tenantTables:false, access:true, startJob, keepSchedule: jobs.keepSchedule})`, `jobs.startScheduler()`
- `api/bin/auth.js` — sign-in entry: `waitForSetup`, `restartOnChange` (production), `ensureDatabaseFor(AUTH_DB_NAME)`, `@xeplr/auth` `boot()`
- `api/routes/appSettings.js` (`/api/app-settings`, `settingsRouter` with `alsoWrite`, `requireApi` + Super Admin, audit → `settings_audit` from `api/migrations/0002`), `deploy/api.service` + `deploy/auth.service` (`Restart=always`; `@@BUNDLE_DIR@@`/`@@USER@@`/`@@INSTANCE@@` filled on the server by `install.sh` — `@@…@@` because `fill()` throws on an unknown `__X__`)
- The deployer, Xeplr Analytics' minus its BI-only parts: `deploy/bundle.sh` (tests → UI build → the api's git files + lockfile → `dist/<name>-<stamp>-<sha>.zip`), `deploy/install.sh` (`npm ci`, renders the units), `deploy/activate.sh` (`<root>/releases|shared|current`, one `shared/production.env` made from `production.env.example` with `shared/data` + `shared/logs` + `shared/uploads` (`UPLOAD_DIR`, made absolute every deploy); `set_port()`: `--api-port`/`--auth-port` win and are written, else the file's value, else the example's +10 for a second instance; `AUTH_URL` follows `AUTH_PORT`; `production.env.before-deploy` restored on roll back (a second `--instance` gets `_<suffix>` database names, its own Redis prefix, ports +10), clash check against other `*-api` units, switch, health = `/setup/status` running + `/auth/api/me` 401 or setup mode + auth active, roll back, never switch a running app into setup mode, `<instance>-logs`, keep 5), `deploy/logs.sh`, `deploy/nginx.conf.example`, `deploy/README.md` (also the bundle's README); `.github/workflows/deploy.yml` (`bundle` job: Target from the branch, develop → `dev`, main → `production` by button, then builds; `deploy` job runs in that GitHub environment — one set of names (`DEPLOY_HOST`/`DEPLOY_USER`/`DEPLOY_SSH_KEY`, `DEPLOY_ROOT`, `APP_URL`, `API_PORT`/`AUTH_PORT`), its own values; its Settings step checks secrets and ports before copying; an environment's variables are readable only in a job that names it); `.github/workflows/ci.yml` (audit, pages check, UI build, API tests); root `gitignore.tpl` (`dist/`). `api/setup.schema.js` `config()` returns `alsoWrite` + `codeFile` in `<root>/shared` when run from `<root>/releases/<bundle>/api`
- `api/app.js` (createApp with `setup`, `setupMode()`, `/api/app-settings`, `/api/connections` (`@xeplr/connections` router + catalog; its migrations in `bin/www` `extDir`, its resolver in `workflow.js`, page `ui/src/pages/Connections.jsx` at `/settings/connections`), `/api` → `factory.router`, member gate), `api/routes/index.js` (`/health`, `/whoami`, `/api/workflow`), `api/routes/flows.js` (`mount()` of the workflow router), `api/routes/access.js` (design/publish = Super Admin only)
- `api/screens/index.js` (`documents`, `models`), `api/screens/task/*` (sample entity, screens, model), `api/functions/index.js` (registered app functions), `api/models/index.js`, `api/db/setup.js`, `api/env.required.js`, `api/development.env.tpl`, `api/production.env.example`, `api/package.json`
- `api/migrations-auth/0001_home_menu`, `0002_tasks_menu`, `0003_configure_ui_menu`, `0005_flows_menu`, `0006_app_settings` (system-scope apis + menu, Super Admin only), `0007_menu_order` (rail order, only where `sortOrder` IS NULL) (0004 is tenancy's `0004_switch_menu`)
- `ui/public/` — the xeplr X: `logo.png`, `logo-wide.png` (lockup), `favicon.png`, `apple-touch-icon.png` (linked from `ui/index.html`); copied byte for byte (`isBinary`)
- `ui/src/App.jsx` (`/settings/app` = `@xeplr/ui-setup` `AppSettingsPage`; routes `/home`, `/tasks`, `/forms/:form`, `/configure…`, `/flows`, `/journey/:flow`; `drawerItems`, each with a `group` — Records / Automation, Home none), `ui/src/menu.js` (menu keys, one place), `ui/src/main.jsx`, `ui/src/api/factory.js`, `ui/src/api/flows.js`, `ui/src/pages/*` (Tasks/EditTask sample, ConfigureUI, Forms, FormDesigner, FormRecords, Masters, MenuSettings, Flows, FlowsHome, FlowDesigner, Journey, Home), `ui/pages.json`, `ui/vite.config.js` (every API prefix proxied)
- `mobile/` — Expo app: `src/lib/app.js`, `src/app/_layout.jsx`, `login`, `index`, `forms/[form]`, `flows`, `journey/[flow]`
- `.githooks/pre-commit` — `xeplr-factory pages ui --check`: fails on an unlisted route, a stale entry, a web-only page with no reason; a listed web-only page is a warning
- `.claude/settings.json` — Claude Code PreToolUse hook → `xeplr-factory guard` (in `@xeplr/ui-factory`, `src/uiGuard.js`): asks the person before UI is drawn by hand; `.claude/agents/ui-builder.md` — the app's UI agent (reads CLAUDE.md/BUILDING.md/ui-factory rules, builds only from screens, asks instead of hand-drawing)
- `templates-tenancy/` — `api/tenancy.js`, `api/routes/tenants.js` (`/api/tenants/l1`, `memberGate`), `api/migrations/0001_tenants.sql`, `api/migrations-auth/0004_switch_menu.sql`, `ui/src/tenancy.js`, `ui/src/pages/SelectScope.*`, `mobile/src/app/select.jsx`
- Renamed on write (`RENAME`): `development.env.tpl` → `development.env`, `dotenv.tpl` → `.env`, `gitignore.tpl` → `.gitignore` (npm will not pack the real names)

## Flow
`xeplr new demo` → `questions.collect()` → `generate(answers, target)`: walk `templates/` (+ `templates-tenancy/` overlay, same path replaces) → `fill(body, substitutions())` → write → `setup.run()` → `npm run setup` (create DBs, auth migrations).

## To change X, edit Y
- A new question / derived name → `lib/questions.js` → `collect()`, then the token in `substitutions()`
- A new placeholder → `lib/generate/index.js` → `substitutions()` (an unfilled one throws in `fill()`)
- Code only a multi-tenant app has → `templates-tenancy/` file or an `__MT_*__` token in `tenancySubstitutions()` (must expand to `''` when off)
- Generated boot order → `templates/api/bin/www`; workflow/jobs wiring → `templates/api/workflow.js`
- A new generated route → its template + `templates/api/migrations-auth/000N_*.sql` (and `ui/vite.config.js` prefix)
- A new side-rail item → `templates/ui/src/menu.js` + `App.jsx` `drawerItems` + a `menus` row (same key exactly)
- What a generated app tells Claude → `templates/CLAUDE.md` (+ `__WF_CLAUDE__` in `flowsSubstitutions()`); its UI agent → `templates/.claude/agents/ui-builder.md`; what the guard asks about → `@xeplr/ui-factory` `src/uiGuard.js` (not here)
- Install / setup steps → `lib/setup.js` → `steps()`
- How a generated app deploys → `templates/deploy/*` + `templates/.github/workflows/deploy.yml` (and `deploy/README.md`); a new `.sh` in `deploy/` is made executable by `generate()`

## Rules and traps
- Generated code is CommonJS + `var` (api); the CLI refuses an occupied folder before asking anything.
- No defaults for DB names, ports or data dir in generated code — all in `env.required.js`; `api/data` is written absolute.
- Generated scripts must not use unix-only env prefixes or shell out to `sh` (tests check).
- Every template feature change updates the template READMEs/CLAUDE.md/BUILDING.md in the same change (workspace rule).
- Flows' clock is `@xeplr/jobs` started in `workflow.js`; templates never add their own timers.
- A new required setting in the template → `env.required.js` AND its description in `setup.schema.js`; the setup page / App settings must be able to give it a value (never a code default).

## Test
- `npm test` (`node --test test/*.test.js`) — `test/cli.test.js` generates real projects into temp dirs and checks tokens, renames, tenancy on/off, flows wiring, menus, pages.json, BUILDING.md, mobile; `test/settings.test.js` the setup/App settings wiring; `test/deploy.test.js` the deployer (scripts parse with `bash -n` and are executable, no token left, units keep their `@@…@@`, the workflow's branches and secrets). No DB or network.
- `XEPLR_CLI_BOOT=1 PG_USER=<you> npm test` adds `test/boot.test.js`: generates an app, `npm install`s its api, boots setup mode, fills the setup page over HTTP (exit 75), boots API + sign-in (real Postgres + Redis), signs in as Super Admin, reads/checks/saves App settings (both exit 75, `settings_audit` row), drops its databases. Skipped otherwise (needs network).
