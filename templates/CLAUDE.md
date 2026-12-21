# __NAME__

An xeplr app: `api/` (Node, @xeplr/base-apis, sign-in by @xeplr/auth) and `ui/` (React + Vite, @xeplr/ui-account).
Forms are **screens** made with @xeplr/ui-factory and served by @xeplr/factory. The sample is **Tasks**.

Read `api/node_modules/@xeplr/ui-factory/AUTHORING.md` for what screens, functions, front-end hooks and models mean. This file says where they go in **this** app.

**Before changing any screen or button, read the "Screens and buttons — the rules" section of `ui/node_modules/@xeplr/ui-factory/README.md` and follow it.** In short: a screen is a document; a button is a registered function and its parameters; a page written by hand is web only, listed in `ui/pages.json` with the reason — and before writing one, say so and ask whether to add the missing control to the factory instead.

**UI work goes to the `ui-builder` agent** (`.claude/agents/ui-builder.md`): hand it the request in the person's words. It reads these rules first, builds only from screens, and comes back with a question instead of drawing anything by hand.

**The guard** (`.claude/settings.json`, run by Claude Code before every file written) stops and asks the person when a change draws UI by hand: a page or component in `ui/src` or `mobile/src` without `@xeplr/ui-factory`, raw controls (`<input>`, `<button>`, `<table>`, `XeplrTable`…; `TextInput`, `Pressable`… on the phone), a new stylesheet, or a new `webOnly` entry in `ui/pages.json`. That question is the rule working — explain what the factory lacks and let the person decide; never get around it. The logic is `xeplr-factory guard` in `@xeplr/ui-factory`, so updating that package updates the guard.

**`BUILDING.md` is the whole map for people:** every step of building this app, which ones are clicks in Configure UI and which need a function in `api/`, every function event and where the designer picks it. Keep it true when you change what the app can do.

## Create a new UI

A new UI is a **form**: a list, and an add / edit form it opens — on a page of its own (like Tasks) or in a popup — saved in its own table. Use the singular for `<form>` (`farming_department`), the plural for the page (`FarmingDepartments`).

Create every file below — the front-end hooks and the model run the defaults (`super`) until the request needs more, and the server functions file registers nothing until it does.

1. **The spec** — `api/screens/<form>/<form>.entity.json`: the name and the fields in reading order. Copy `api/screens/task/task.entity.json`; the format is "The entity spec" in AUTHORING.md. A dropdown on another form's table needs that form to exist first. **Use the ready-made fields** for email, phone, website, LinkedIn, age, date of birth, gender, country, amount, percentage, yes/no and postal code — `"type": "email"` and so on ("Choosing controls" in AUTHORING.md): they bring the keyboard, format check and options with them, so don't write those by hand.
2. **Screens + server files** — from `api/`:
   ```sh
   npx xeplr-factory screens screens/<form>/<form>.entity.json -o screens/<form> --no-pages
   npx xeplr-factory validate screens/<form>/<form>-edit.screen.json
   npx xeplr-factory validate screens/<form>/<form>-list.screen.json
   ```
   Writes `<form>-list.screen.json`, `<form>-edit.screen.json`, `<form>.functions.js` (server functions, none registered yet), `<form>.model.js` (server model).
3. **Register them** in `api/screens/index.js`: both screens in `documents` (edit before list), `require('./<form>/<form>.model')` in `models`; and in `api/functions/index.js`, `require('../screens/<form>/<form>.functions')`.
4. **The form's page, with the front-end hooks** — `ui/src/pages/Edit<Form>.jsx`: copy `EditTask.jsx`; rename `TaskHooks` → `<Form>Hooks`, `taskHooks` → `<form>Hooks`, `'task_edit'` → `'<form>_edit'`. Keep every method calling `super`.
5. **The list's page** — `ui/src/pages/<Forms>.jsx`: copy `Tasks.jsx`; load `'<form>_list'`, import `<form>Hooks` from `./Edit<Form>.jsx`, drop `TasksHelp`.
6. **Route and Home tile** — `ui/src/App.jsx`: import the list page, add `<Route path="/<forms>" element={<Forms />} />` next to `/tasks`; then in `ui/src/menu.jsx` `appMenu()` an entry `{ key: '<Forms>', group: 'Records', icon, path: '/<forms>', description }` — by **key**, in its **group** (`GROUPS`: Records, Automation, Settings), with an **icon** and a one-line **description** (what the Home tile says). There is NO side rail: Home's tiles are the way to every place (`pages/Home.jsx`, screen `home_board`), and the top bar's logo goes back to Home (`NavPage homePath`). Never write the label in code.
7. **The menu row** — `api/migrations-auth/000N_<forms>_menu.sql` (next free number): copy `0002_tasks_menu.sql`, its `name` being the **key** spelled exactly as in `menu.jsx` `appMenu()` — an unknown key is dropped silently. Set `label` only if it should read differently, and `"sortOrder"` for its place in the rail (`0007_menu_order.sql`: Home 10, Tasks 20, Flows 90; only where it IS NULL, so an order chosen in Configure UI → Menu stays); people can rename and reorder it later in Configure UI → Menu. Then, in `api/`: `npm run migrate:auth`, and restart the sign-in service.
8. **Restart the API.** It publishes screens that were never published — creating the table — and logs `[api] published screens: <form>_edit, <form>_list`.
9. **Check** — open the page, New, fill in the form and press **Save**; it goes back to the list and the row is in the table.

Then change only what the request asks for:

| the request says… | change |
|---|---|
| a field, label, rule, dropdown, layout, colour | the screen JSON → validate → publish in Configure UI → Forms (or, never published yet, restart the API) |
| a button that does something to a record — set a status, confirm, approve | a **Buttons** control in the screen JSON naming a server function (`event: 'button'`, with an `inputSchema` — `options` for the values allowed) and its `params`; the function in `<form>.functions.js`. Several buttons that differ only by a value are ONE function |
| a list whose rows are worked out, a search box, filter chips with counts, KPI cards, a date range | a list with `rowsFrom` naming a server function (`event: 'listRows'`) that returns `{ rows, counts, kpis }` — it writes the text the list shows |
| a hover box on a list cell | the column's `details` naming a `rowDetails` function |
| what is known about a record (its products, contact, delivery) | a `details` control whose `detailsFrom` names a `recordDetails` function |
| comments and history on a record | a `feed` control whose `entriesFrom` names a `feedEntries` function |
| suggestions as someone types | an `autocomplete` field whose `suggestFrom` names a `suggest` function |
| a checklist inside a button's popup | an `ask.fields` entry of `type: "checklist"` whose `optionsFrom` names a `buttonOptions` function |
| hide / filter rows on screen, fill in a value before saving, check something before Next moves on | front-end hooks — `ui/src/pages/Edit<Form>.jsx` (`get`, `save`, `delete`, `step`). Browser only: say so if it matters on a phone |
| must / only if / check against / email when / only managers see | a server function — registered in `api/screens/<form>/<form>.functions.js` with its `event`, then named in `<form>-edit.screen.json`'s `events` (or picked in the form designer → Server rules). Register before naming: a screen naming an unregistered function is refused at publish |
| store as / convert / comma-separated ↔ array / work out X from Y | server model — `api/screens/<form>/<form>.model.js` |
| a query in your own server code | `factory.table('<forms table>')` — this company, active rows, the model applied |

**Without code:** Super Admin can also make a form in **Configure UI → Forms** (settings menu, top right): New form (label + key) → design → Publish → Add to menu. It gets no page, functions or model files; add them with the steps above when it needs them.

### The controls a field can be

`text` (default), `textarea`, `number`, `date`, `datetime`, `checkbox`, `dropdown`, `radio`, `multiselect`, `file`, plus `stepper` and `label`. A screen can also hold controls that are not fields — `autocomplete`, `list`, `buttons`, `details`, `feed`, `table`, `subform`, `tiles` — see "Controls" in the ui-factory README. The sample uses every field type — read `api/screens/task/task.entity.json` for how each is written. Three are worth knowing about:

- **`multiselect`** — several ids in ONE text column, comma separated, and an array in your code. An option's id may not contain a comma.
- **`file`** — the column holds the **path**, never the file. Say which extensions (`"accept": ".pdf,.docx"`) and how large (`"maxSize": 10`, in MB); the API enforces both, by extension, and keeps the file in the company's own folder under `XEPLR_DATA_DIR` (`screens/<table>/`). Uploading needs `multer` in `api/` (already in package.json).
- **`stepper`** — a journey across the top. Every other field says which step it is on (`"step": "Planning"`), and one without a `step` shows on every step. `step(ctx)` in the front-end hooks runs before each move: return `false` to stay, a step's key to go there, `ctx.disable(['planning'])` to rule steps out (struck through on the bar, passed over by Next and Back) and `ctx.enable()` to bring them back.

**A list opens its form on a page or in a popup** — `"openIn": "page"` in the entity spec, or Configure UI → Forms → the list. A page needs `onOpenRecord` on the list's page (where to navigate) and `onDone` on the form's page (where Save and Cancel go back to): `Tasks.jsx` and `EditTask.jsx` show both, with routes `/tasks/new` and `/tasks/:id` in `App.jsx`.

__WF_CLAUDE__
**Email templates** (README "Email templates"): what an email says is a template in `@xeplr/email`'s store (`EMAIL_DB_NAME`), designed in **Email templates** (`ui/src/pages/EmailTemplates.jsx` → `EmailTemplate.jsx`, ui-factory `EmailDesignerPage`), never HTML in code. Starting emails ship in `api/migrations-email/` (insert-if-absent, filenames `app_email_000N_*`). Send one from code with `email.renderTemplate(name, values, { mtId1, strict: false })`, then `@xeplr/actions` `sendEmail`. A form picks one with a dropdown `data: { source: "function", function: "emailTemplateOptions" }`. Routes `api/routes/emailTemplates.js`.

**Keys and labels.** A form's key names its screens and table and never changes once published; its label is the screens' name. A menu item's key (`menus.name`) is what `menu.jsx` `appMenu()` matches; its label is what the rail shows, renamed in Configure UI → Menu. Code only ever uses keys.

### The prompt

> Create a new UI for **farming departments**. One record is a farming department with: **Name** (required), **Region** (dropdown: North, South, East, West), **Area in acres** (number, at least 0), **Started on** (date), **Certifications** (choose several: Organic, Fair trade, Rainforest), **Inspection at** (date and time), **Licence** (file: .pdf or .jpg), **Notes** (long text). Show Name, Region and Area in the list. Follow "Create a new UI" in CLAUDE.md.

Replace the bold parts. Add behaviour in the same message if you want it — "a Mark active button on each row", "Region is required when Area is over 100", "store tags as an array".

## Rules

- **Records live in real tables, one column per field — never JSON.** A screen's design is the only JSON, in the `factory_screens` table.
- **Never rename a field that is already a column** — it would drop the column and its data. Add a new field instead.
- A published screen's design lives in the **database**. An edited `.screen.json` reaches it on restart only while nobody has published or drafted that screen in Configure UI (`[api] updated screens from their files`); once someone has, publish the change there.
- Every data address is under `/api` (a page and a data path must never collide). New routes go in `api/routes/index.js`, and `ui/vite.config.js` must proxy their prefix.
- Designing and publishing are **Super Admin only** (`api/routes/access.js`); every other route checks the permission catalog.
- **Saved connections are `@xeplr/connections`' (Settings → Connections), never a table or env var of this app's.** A step or job takes a `connectionInfoId`; `resolveConnection` (in `workflow.js`) gives it the login. A new kind of system is a connection TYPE added with `require('@xeplr/connections').configure({ add: [type] })` in `bin/www` — its fields draw the form with no UI code.
- **Settings never fail a deploy** (`api/setup.schema.js`, `@xeplr/setup`). A new required setting goes in `api/env.required.js` AND gets its description in `setup.schema.js` (`generated`, `derived`, `where: 'database'|'path'`, `secret`, or a feature list when the app can run without it) — never a `process.env.X || 'default'`. Core missing → the API serves `/setup`; **App settings** (`/settings/app`, `api/routes/appSettings.js`) changes them later, Super Admin only, audited in `settings_audit` (names only). Never print or log a secret, the setup code or the first password.
- **Deploying is `deploy/`** (`deploy/README.md`): `bundle.sh` zips the built UI + the API's git-tracked files + its lockfile; on the server `activate.sh` keeps one `<root>/shared/production.env` across releases, installs (`install.sh`: `npm ci`, renders `deploy/*.service`), switches `<instance>-api` / `-auth`, health-checks (`/setup/status`, `/auth/api/me` → 401) and rolls back. `.github/workflows/deploy.yml`: develop → dev copy, main → production by button; the deploy job runs in GitHub environment `production` or `dev`, each with the same names (`DEPLOY_HOST`/`DEPLOY_USER`/`DEPLOY_SSH_KEY`, `DEPLOY_ROOT`, `APP_URL`, `API_PORT`/`AUTH_PORT`) and its own values; ports → `activate.sh --api-port/--auth-port` → `shared/production.env` (unset: the file's own; first deploy: the generated port, +10 for dev). `UPLOAD_DIR` is always `<root>/shared/uploads`. `.github/workflows/ci.yml`: audit, pages check, UI build, API tests. Settings are never a deploy step: the API migrates and makes its databases on boot, and asks on `/setup`. A file the API must keep across releases goes under `XEPLR_DATA_DIR`, never in `api/`. Keep `api/package-lock.json` committed — the server installs from it.
- Every new API route: its `apis` row (name + group) and role mappings in a new `api/migrations-auth/000N_*.sql`, same change. Super Admin alone only for `scope 'system'` rows (like `0006_app_settings.sql`).
- The browser is not a security boundary: anything that must hold goes in a server function, named in the screen's events.
- Hooks and models are **methods** calling `super` — never arrow-function properties.
- `authFetch` returns the parsed body, not a Response.
- **Colours come from the theme.** Each person picks one of eight themes in the settings menu, light ones included, so a hand-written style uses `var(--xeplr-*)` (`--xeplr-accent`, `--xeplr-accent-text`, `--xeplr-text-primary`, `--xeplr-bg-secondary`, `--xeplr-border-primary`…), never a fixed colour — one would be unreadable in half the themes.
- **Every page works on a phone.** Forms and lists from the designer stack themselves below 640px; a page written by hand puts its phone rules in the `@media (max-width: 640px)` block at the bottom of `ui/src/index.css` — inputs 16px or larger, buttons 44px tall, tables scrolling inside their own box, no fixed width wider than the screen. Do not design a second, phone-only screen.
- **Every page is in `ui/pages.json`:** under `documents` when it is drawn from screens, under `webOnly` with the reason when it is written by hand. The pre-commit hook (`.githooks/pre-commit`, installed by `npm install` in `ui/`) runs `xeplr-factory pages ui --check`: a listed web-only page is a warning; a route not listed, a listed page no route has any more, or a web-only page with no reason fails the commit. Configure UI → Menu tags web-only items "Web only", so nobody is surprised that a page is missing from a phone app.
- **Every file the app keeps is under `XEPLR_DATA_DIR`**, in the company's own folder — never a folder of your own choosing, never a relative path.
- Sign-up needs email and `AUTH_REGISTER_ROLES` (the role a new account gets, in `api/development.env`); without either, registration is refused on purpose — never work around it by activating accounts or granting roles in SQL. An admin can activate an account from the User Roles screen.
