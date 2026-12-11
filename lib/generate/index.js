var fs = require('fs');
var path = require('path');

// Files run directly (besides bin/www): the pre-commit hook, the deployer's scripts.
var EXECUTABLE = [path.join('.githooks', 'pre-commit'), path.join('scripts', 'bundle.sh'), path.join('deploy', 'activate.sh')];

var TEMPLATES = path.join(__dirname, '..', '..', 'templates');

// Files that exist ONLY in a multi-tenant app — the company tables, the picker,
// the membership check. Laid over templates/ when tenancy is on; a file here
// with the same path as one there replaces it.
var TENANCY_TEMPLATES = path.join(__dirname, '..', '..', 'templates-tenancy');

// Files whose names cannot ship as-is. `.env` and `.gitignore` are both
// swallowed on the way here — npm refuses to pack a .gitignore, and an .env in
// a published package is a mistake waiting to happen — so they travel under a
// safe name and are restored on the way out.
var RENAME = {
  'development.env.tpl': 'development.env',
  'dotenv.tpl': '.env',
  'gitignore.tpl': '.gitignore'
};

// Everything the templates can refer to. One table, so a placeholder that is
// never filled shows up as a missing key rather than as the literal
// __SOMETHING__ in a generated file.
function substitutions(answers) {
  return Object.assign({
    __NAME__: answers.name,
    // The phone app (mobile/): "rental-desk" shows as "Rental Desk", and is
    // com.example.rentaldesk until the owner gives it an id of their own.
    __TITLE__: titleOf(answers.name),
    __APP_ID__: 'com.example.' + answers.name.replace(/[^a-z0-9]/g, ''),
    __APP_SCHEME__: answers.name.replace(/[^a-z0-9]/g, ''),
    __DB_API__: answers.databases.api,
    __DB_AUTH__: answers.databases.auth,
    __DB_WORKFLOW__: answers.databases.workflow,
    __DB_JOBS__: answers.databases.jobs,
    __PREFIX__: answers.prefix,
    __UI_PORT__: String(answers.ports.ui),
    __AUTH_PORT__: String(answers.ports.auth),
    __API_PORT__: String(answers.ports.api),
    __ENCRYPTION_KEY__: answers.secrets.encryptionKey,
    __JWT_SECRET__: answers.secrets.jwtSecret,
    __ADMIN_EMAIL__: answers.admin.email,
    __ADMIN_PASSWORD__: answers.admin.password,
    __DB_CONNECTION__: answers.connection || '',
    __CONNECTION_NOTE__: connectionNote(answers)
  }, tenancySubstitutions(answers.tenancy || []), flowsSubstitutions(answers));
}

/**
 * FLOWS ARE IN EVERY APP, and so is what runs them: @xeplr/workflow, started
 * INSIDE the API (bin/www → registerWorkflow) in the app's own database. There
 * is no Workflow server to run, no port, no setting and nothing to connect, so
 * nothing here depends on an answer — these tokens only carry text.
 */
function flowsSubstitutions(answers) {
  return {
    __WF_README__: flowsReadme(answers),
    __WF_CLAUDE__: [
      '**Flows** — forms one after another, run by `@xeplr/workflow-api` INSIDE this API (bin/www starts it, workflow.js) in a database of its own (`DB_WORKFLOW`). Design them in Configure UI → Flows, never in code: a flow is data, reached through `/api/workflow/flows`, and walked at `/journey/<key>`. After a step, a flow goes to a screen, lets one of the app\'s `decide` functions choose, or finishes. Workflow follows this app\'s tenancy — it never creates companies or workspaces of its own. Its clock is `@xeplr/jobs`, started in the same place, in a database of its own (`DB_JOBS`): a flow\'s timed work — a Wait box running out, a reminder, a scheduled start — is a job; never add a timer of your own.',
      '',
      '**Functions** — the code around a form\'s records lives in `api/functions/`, registered with `@xeplr/actions` under the event it is for, and is picked BY NAME: the screen\'s own events (`beforeLoad`, `beforeSave`, `afterSave`, `beforeDelete`, `onError`) in its `events` or the form designer\'s **Server rules** (nothing selected); a flow step\'s `decide`; and its controls\' — `button` (a button\'s `action`), `buttonOptions` (a popup checklist\'s `optionsFrom`), `listRows` (a list\'s `rowsFrom`), `rowDetails` (a column\'s `details`), `recordDetails` (`detailsFrom`), `feedEntries` (`entriesFrom`), `suggest` (`suggestFrom`). There are no SERVER hook files — the browser\'s front-end hooks are the page\'s (`Edit<Form>.jsx`). A screen naming a function nobody registered is refused at publish. The full table, with what each gets and returns and where the designer picks it, is in `BUILDING.md`.',
      ''
    ].join('\n')
  };
}

/**
 * The code a multi-tenant app has and a plain one does not.
 *
 * Every token exists in both, so a template can use it unconditionally: in a
 * plain app each expands to nothing, and a line holding only that token is
 * removed rather than left blank (see fill).
 */
function tenancySubstitutions(levels) {
  var on = levels.length > 0;
  var slots = {};
  levels.forEach(function (l) { slots[l.key] = { name: l.name, header: l.header }; });
  var first = levels[0];
  return {
    __MT_TENANCY_JSON__: JSON.stringify({ levels: levels, slots: slots }, null, 2),
    __MT_LEVEL_NAMES__: levels.map(function (l) { return l.label.toLowerCase(); }).join(' → '),
    __MT_SWITCH_NAME__: on ? 'Switch ' + first.label.toLowerCase() : '',
    __MT_TABLES_SQL__: levels.map(tenantTableSql).join('\n'),

    // api/db/setup.js
    __MT_DB_REGISTER__: on ? [
      '',
      '// TENANCY — the levels data belongs to (' + levels.map(function (l) { return l.label.toLowerCase(); }).join(', ') + '), from tenancy.js.',
      '// The UI registers the same ones, so its requests carry the same headers.',
      "require('@xeplr/db').registerMTs(require('../tenancy').slots);"
    ].join('\n') : '',

    // api/app.js
    __MT_APP_REQUIRE__: on ? [
      "var { mtMiddleware } = require('@xeplr/db');",
      "var tenants = require('./routes/tenants');"
    ].join('\n') : '',
    __MT_APP_MIDDLEWARE__: on ? [
      '    // Puts the request\'s ' + levels.map(function (l) { return l.header; }).join(' / ') + ' on every query: rows are',
      '    // stamped with it on insert, and only its rows are read.',
      '    middleware: [mtMiddleware()],'
    ].join('\n') : '',
    __MT_APP_ROUTES__: on ? [
      '      // The ' + levels.map(function (l) { return l.table; }).join(' / ') + ' the picker lists and adds to.',
      "      '/api/tenants': tenants.router,"
    ].join('\n') : '',
    __MT_MEMBER_GATE__: on ? 'tenants.memberGate' : 'access.anyone',
    __MT_MEMBER_NOUN__: on ? levels.map(function (l) { return l.label.toLowerCase(); }).join(' and ') : 'data (no tenancy: nothing to check)',

    // ui/src/main.jsx
    __MT_UI_IMPORTS__: on ? [
      "import { registerMTs } from '@xeplr/ui-account'",
      "import { tenancy } from './tenancy.js'"
    ].join('\n') : '',
    __MT_UI_REGISTER__: on ? [
      '',
      '// TENANCY — the same levels as the API. authFetch then sends the chosen',
      '// ' + levels.map(function (l) { return l.label.toLowerCase(); }).join(' and ') + ' on every request.',
      'registerMTs(tenancy.slots)'
    ].join('\n') : '',

    // ui/src/App.jsx
    __MT_APP_UI_IMPORTS__: on ? "import SelectScope, { ScopeGate } from './pages/SelectScope.jsx'" : '',
    // ui/pages.json: the company picker is on the phone too (NativeScopePicker), as a page of its own.
    __MT_PAGES_SELECT__: on ? ',\n    { "path": "/select", "menu": "Switch ' + first.label.toLowerCase() + '", "screen": "the ' + levels.map(function (l) { return l.label.toLowerCase(); }).join(' and ') + ' picker — NativeScopePicker on a phone" }' : '',
    // mobile/: the same levels on the phone, the picker first, Switch on the menu.
    __MT_MOBILE_TENANCY__: on ? [
      '',
      '/**',
      ' * Who the data belongs to — the same levels as the API and the website. The',
      ' * first page after signing in is choosing them (app/select.jsx), and every',
      ' * request carries the choice.',
      ' */',
      'export const TENANCY = ' + JSON.stringify({ levels: levels, slots: slots }, null, 2)
    ].join('\n') : '',
    __MT_MOBILE_IMPORTS__: on ? "import { registerMTs, scopeChosen } from '@xeplr/ui-account/native'\nimport { TENANCY } from '../lib/app.js'" : '',
    __MT_MOBILE_GATE__: on ? "  // The company first (once — the choice is remembered).\n  if (signedIn && !scopeChosen(TENANCY.levels) && segments[0] !== 'select') return <Redirect href=\"/select\" />" : '',
    __MT_MOBILE_REGISTER__: on ? '        registerMTs(TENANCY.slots)' : '',
    __MT_MOBILE_SWITCH__: on ? "            <View style={{ marginBottom: 10 }}><Btn label=\"" + 'Switch ' + first.label.toLowerCase() + "\" onPress={() => router.push('/select')} /></View>" : '',
    __MT_MENU_KEY__: on ? "  'Switch " + first.label.toLowerCase() + "'," : '',
    __MT_DRAWER_ITEM__: on ? "    { key: 'Switch " + first.label.toLowerCase() + "', icon: SwitchIcon, clickHandler: () => navigate('/select') }," : '',
    __MT_SWITCH_ICON__: on ? [
      'const SwitchIcon = (',
      '  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"',
      '       strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">',
      '    <path d="M17 1l4 4-4 4" /><path d="M3 11V9a4 4 0 0 1 4-4h14" />',
      '    <path d="M7 23l-4-4 4-4" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />',
      '  </svg>',
      ')',
      ''
    ].join('\n') : '',
    __MT_SELECT_ROUTE__: on ? [
      '      {/* Picking the ' + levels.map(function (l) { return l.label.toLowerCase(); }).join(' and ') + ' — signed in, but outside the gate below. */}',
      '      <Route element={<ProtectedRoute><Shell /></ProtectedRoute>}>',
      '        <Route path="/select" element={<SelectScope />} />',
      '      </Route>',
      ''
    ].join('\n') : '',
    __MT_GATE_OPEN__: on ? '<ScopeGate>' : '',
    __MT_GATE_CLOSE__: on ? '</ScopeGate>' : ''
  };
}

/** "rental-desk" → "Rental Desk". */
function titleOf(name) {
  return String(name).split(/[-_]+/).filter(Boolean).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
}

/** The README's Flows section. */
function flowsReadme(answers) {
  var tenancy = answers.tenancy || [];
  return [
    '## Flows',
    '',
    'Your forms, one after another. Design one in **Configure UI → Flows**: pick the screens, and for each one say what runs around its records (its **events**) and where the journey goes once it is saved — a screen, a **function that decides**, or the end. Publish it, and people start it from **Flows** in the side rail (or at `/journey/<key>`). The run id joins the address once it starts, so a journey can be reloaded, left, or handed to someone else and opened on the step it is on.',
    '',
    'Flows are run by **`@xeplr/workflow-api`**, **inside this API** — `bin/www` starts it after the screens. Nothing else to start:',
    '',
    '| | |',
    '|---|---|',
    '| **Database** | its own, `DB_WORKFLOW` (`' + answers.databases.workflow + '`), beside this app\'s — a sub-product embedded in an app keeps its tables apart. Created and migrated the first time the API starts. Each screen still saves into its own table in `DB_API`. |',
    '| **Tenancy** | ' + (tenancy.length
      ? 'this app\'s — flows and runs belong to the ' + tenancy.map(function (l) { return l.label.toLowerCase(); }).join(' and ') + ' chosen after signing in, checked by the same membership gate as everything else.'
      : 'none, like the rest of this app — flows belong to the whole app.') + ' Workflow never creates companies or workspaces of its own. |',
    '| **Permissions** | each route checks the caller\'s (`List flows`, `Start flow run`, `Publish flow`…), granted by `@xeplr/workflow-api`\'s `migrations-auth`, which `XEPLR_AUTH_MIGRATIONS` loads. |',
    '| **Its clock** | `@xeplr/jobs`, started with it, in a database of its own, `DB_JOBS` (`' + answers.databases.jobs + '`), created and migrated on first start. Workflow runs no timer: a flow on a schedule is a job, and everything that falls due with time — a Wait box running out, a reminder or an escalation, a run whose process died — is one system job, every minute. There are no jobs screens in this app; the jobs only run. |',
    '',
    '## Functions — your code, picked by name',
    '',
    'Code around a form\'s records — a check on save, an email after, a list narrowed to the user\'s own — is a **function** in `api/functions/`, registered with `@xeplr/actions` under the **event** it is for. A screen names it in its `events`; a flow step names a `decide` function to choose where to go next. The designer shows each event only the functions written for it, with what they are handed and return; the code stays in `api/functions/` and runs on the server.',
    '',
    '| event | runs | return |',
    '|---|---|---|',
    '| `beforeLoad` | before records are read | nothing, or a narrower `ctx.query` |',
    '| `beforeSave` | before a record is written | the values to save; `ctx.reject(message, { field })` refuses |',
    '| `afterSave` | once it is saved | (ignored) |',
    '| `beforeDelete` | before a delete | nothing; `ctx.reject` refuses |',
    '| `onError` | when load / save / delete failed | (ignored) |',
    '| `decide` | a flow step is done | the next step\'s key |',
    '',
    'A screen\'s **controls** name functions too, each picked from a dropdown in the designer:',
    '',
    '| event | named by | return |',
    '|---|---|---|',
    '| `button` | a button\'s **Runs** (Actions → Buttons) | `{ message }` |',
    '| `buttonOptions` | a checklist in a button\'s popup | the entries to tick |',
    '| `listRows` | a list\'s **Rows from** | `{ rows, counts, kpis }` |',
    '| `rowDetails` | a list column\'s **Hover box from** | the hover box\'s lines |',
    '| `recordDetails` | a Details control\'s **Details from** | `{ sections }` |',
    '| `feedEntries` | a Comments & history control\'s **Entries from** | the comments and events |',
    '| `suggest` | an Autocomplete field\'s **Suggestions from** | the suggestions |',
    '',
    'Every step of building the app — which are clicks, which need a function, and a recipe for each — is in **`BUILDING.md`**.',
    '',
    '`api/functions/index.js` registers two to start from: `tidyTaskTitle` (Tasks\' `beforeSave`) and `byPriority` (a `decide`). A screen that names a function nobody registered is refused when it is published, by name.',
    ''
  ].join('\n');
}

/** One level's own table: what the picker lists. Its parents' ids in mtIdN. */
function tenantTableSql(level, i) {
  var parents = i === 0 ? 'none — the outermost level' : i === 1 ? 'mtId1 holds the one above' : 'mtId1–mtId' + i + ' hold the ones above';
  return [
    '-- ' + level.label + ' (' + level.key + ', header ' + level.header + ') — parents: ' + parents + '.',
    'CREATE TABLE IF NOT EXISTS "' + level.table + '" (',
    '  "id"                  varchar(25) PRIMARY KEY,',
    '  "name"                varchar(200) NOT NULL,',
    '  "isActive"            boolean DEFAULT true,',
    '  "mtId1"               varchar(25),',
    '  "mtId2"               varchar(25),',
    '  "mtId3"               varchar(25),',
    '  "mtId4"               varchar(25),',
    '  "recordCreatedDate"   timestamptz DEFAULT now(),',
    '  "recordModifiedDate"  timestamptz DEFAULT now(),',
    '  "recordCreatedBy"     varchar(25),',
    '  "recordModifiedBy"    varchar(25)',
    ');',
    ''
  ].join('\n');
}

/**
 * The comment above the connection setting.
 *
 * Two different situations, and a reader in the second one needs a command
 * rather than an explanation of why the line is empty.
 */
function connectionNote(answers) {
  if (answers.connection) {
    return [
      '# ── Where the databases are ──',
      '# Host, port, user and password, encrypted together from what you told',
      '# the installer. One value is enough because everything needed is inside',
      '# it. Both settings use the same server.',
      '#',
      '# CHANGED? From the api folder, this replaces both lines for you:',
      '#',
      '#   npm run db:encrypt'
    ].join('\n');
  }
  return [
    '# ═══════════════════════════════════════════════════════════════════════',
    '#  FILL THESE IN BEFORE STARTING ANYTHING',
    '#',
    '#  From the api folder, after `npm install`, this fills both lines in:',
    '#',
    '#    npm run db:encrypt',
    '#',
    '#  Before installing, or from anywhere else:',
    '#',
    '#    npx @xeplr/cli encrypt',
    '#',
    '#  Blank on purpose. A guessed database location starts cleanly, migrates,',
    '#  serves traffic, and reads as EMPTY DATA rather than as an error — so',
    '#  nothing is guessed. Until these are filled in the app refuses to start',
    '#  and names them.',
    '# ═══════════════════════════════════════════════════════════════════════'
  ].join('\n');
}

function fill(body, subs) {
  // A line holding nothing but a token that expands to nothing goes entirely —
  // the plain app's files read as if the tenancy lines were never there.
  body = body.replace(/^[ \t]*(__[A-Z][A-Z0-9_]*[A-Z0-9]__)[ \t]*\r?\n/gm, function (line, token) {
    return subs[token] === '' ? '' : line;
  });
  // The inner name must START and END with a letter or digit.
  //
  // Without that, a greedy match on `__PREFIX___PORT` takes `__PREFIX___` —
  // swallowing the underscore that belongs to `_PORT` — and then complains
  // about a token nobody wrote. Anchoring both ends makes `__PREFIX__` the
  // only possible match, leaving `_PORT` alone.
  return body.replace(/__([A-Z][A-Z0-9_]*[A-Z0-9])__/g, function (token) {
    // An unknown placeholder is a bug in the templates, and leaving it in the
    // generated file would be found much later by somebody who did not write
    // it. Fail here, naming the token.
    if (!(token in subs)) throw new Error('Template refers to ' + token + ', which nothing fills in');
    return subs[token];
  });
}

function isBinary(file) {
  return /\.(png|jpe?g|gif|ico|woff2?|ttf)$/i.test(file);
}

function walk(dir) {
  var out = [];
  fs.readdirSync(dir).forEach(function (entry) {
    var full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) return out.push.apply(out, walk(full));
    out.push(full);
  });
  return out;
}

/**
 * Write the project.
 *
 * REFUSES TO OVERWRITE. Generating into a folder that already has something in
 * it is how somebody loses work they had not committed, and the check is one
 * line.
 *
 * @param {object} answers  from lib/questions.js
 * @param {string} target   absolute path of the folder to create
 * @returns {{ written: string[] }}
 */
function generate(answers, target) {
  if (isOccupied(target)) {
    throw new Error(target + ' already exists and is not empty.');
  }

  var subs = substitutions(answers);
  // WHERE THE APP'S FILES LIVE — absolute, because a relative one would read
  // different data depending on where the API was started. Made now: the API
  // refuses a folder that does not exist rather than reading it as empty.
  var dataDir = path.join(path.resolve(target), 'api', 'data');
  subs.__DATA_DIR__ = dataDir;
  var written = [];

  var sources = {};
  walk(TEMPLATES).forEach(function (src) { sources[path.relative(TEMPLATES, src)] = src; });
  if (answers.tenancy && answers.tenancy.length) {
    walk(TENANCY_TEMPLATES).forEach(function (src) { sources[path.relative(TENANCY_TEMPLATES, src)] = src; });
  }

  Object.keys(sources).forEach(function (rel) {
    var src = sources[rel];

    var dir = path.dirname(rel);
    var base = path.basename(rel);
    var outName = RENAME[base] || base;
    var dest = path.join(target, dir, outName);

    fs.mkdirSync(path.dirname(dest), { recursive: true });

    if (isBinary(src)) {
      fs.copyFileSync(src, dest);
    } else {
      fs.writeFileSync(dest, fill(fs.readFileSync(src, 'utf8'), subs));
    }

    // bin/www, the pre-commit hook and the deployer's scripts are executed
    // directly, so they have to keep the bit that says so.
    //
    // Wrapped because this is a unix idea. Windows has no executable bit —
    // chmod there only touches the read-only flag — and a filesystem that
    // refuses it entirely must not take the whole generation down over a
    // permission that platform does not use.
    if (outName === 'www' || EXECUTABLE.indexOf(rel) !== -1) {
      try { fs.chmodSync(dest, 0o755); } catch (err) { /* not a unix filesystem */ }
    }

    written.push(path.join(dir, outName));
  });

  fs.mkdirSync(dataDir, { recursive: true });
  return { written: written.sort() };
}

/** A folder that exists and has something in it — generating there could overwrite work. */
function isOccupied(target) {
  return fs.existsSync(target) && fs.readdirSync(target).length > 0;
}

module.exports = { isOccupied: isOccupied, generate: generate, substitutions: substitutions, fill: fill };
