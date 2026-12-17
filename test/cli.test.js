var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var { PassThrough } = require('stream');

var generate = require('../lib/generate');
var questions = require('../lib/questions');
var encryptCmd = require('../lib/commands/encrypt');
var prompt = require('../lib/prompt');

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'xeplr-cli-test-'));
}

function answers(extra) {
  return Object.assign({
    name: 'demo',
    prefix: 'DEMO',
    ports: { ui: 19200, auth: 19201, api: 19202 },
    databases: { auth: 'demo_auth', api: 'demo_api', workflow: 'demo_workflow', jobs: 'demo_jobs', email: 'demo_email' },
    admin: { email: 'admin@demo.local', password: 'ChangeMe123' },
    secrets: { encryptionKey: 'k'.repeat(64), jwtSecret: 'j'.repeat(64) },
    connection: ''
  }, extra || {});
}

// ── placeholder substitution ────────────────────────────────────────────────

/**
 * A generated package.json depends on `name` at `^min` or newer, in the same
 * major — what a test means by "the version that has X". An exact string
 * broke every time a minimum was raised.
 */
function atLeast(pkgText, name, min) {
  var range = JSON.parse(pkgText).dependencies[name] || '';
  var m = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
  assert.ok(m, name + ' is a ^ range: "' + range + '"');
  var have = m.slice(1).map(Number);
  var need = min.split('.').map(Number);
  assert.equal(have[0], need[0], name + ' stays on major ' + need[0]);
  assert.ok(have[1] > need[1] || (have[1] === need[1] && have[2] >= need[2]), name + ' is at least ' + min + ': ' + range);
}

test('__PREFIX___PORT keeps the underscore that belongs to _PORT', function () {
  // A greedy match took `__PREFIX___` here, swallowing the underscore in
  // front of PORT and then complaining about a token nobody wrote.
  var out = generate.fill('__PREFIX___PORT=__API_PORT__', {
    __PREFIX__: 'DEMO', __API_PORT__: '19202'
  });
  assert.strictEqual(out, 'DEMO_PORT=19202');
});

test('a name that runs into the next word is still substituted', function () {
  assert.strictEqual(generate.fill('DB_API=__NAME___api', { __NAME__: 'demo' }), 'DB_API=demo_api');
});

test('an unknown placeholder fails loudly rather than shipping', function () {
  assert.throws(
    function () { generate.fill('x=__NOT_A_THING__', { __NAME__: 'demo' }); },
    /__NOT_A_THING__/,
    'a placeholder nothing fills must stop generation, not end up in the file'
  );
});

// ── generating a project ────────────────────────────────────────────────────

test('generates the whole project, and leaves no placeholder behind', function () {
  var dir = path.join(tmpdir(), 'demo');
  var result = generate.generate(answers(), dir);

  assert.ok(result.written.length >= 28, 'expected the full template set');

  var leftover = [];
  result.written.forEach(function (rel) {
    var full = path.join(dir, rel);
    if (/\.(svg|png)$/.test(rel)) return;
    var body = fs.readFileSync(full, 'utf8');
    var m = body.match(/__[A-Z][A-Z0-9_]*[A-Z0-9]__/);
    if (m) leftover.push(rel + ' → ' + m[0]);
  });
  assert.deepStrictEqual(leftover, [], 'every placeholder should be filled');
});

test('files npm and git both swallow are restored to their real names', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);

  // These ship as .tpl because a published package cannot carry a .gitignore
  // and must not carry a .env. They have to arrive under the real names.
  assert.ok(fs.existsSync(path.join(dir, 'api', 'development.env')), 'api/development.env');
  assert.ok(fs.existsSync(path.join(dir, 'api', '.gitignore')), 'api/.gitignore');
  assert.ok(fs.existsSync(path.join(dir, 'ui', '.env')), 'ui/.env');
  assert.ok(fs.existsSync(path.join(dir, 'ui', '.gitignore')), 'ui/.gitignore');
  assert.ok(!fs.existsSync(path.join(dir, 'api', 'development.env.tpl')), 'no .tpl left over');
});

test('bin/www stays executable', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var mode = fs.statSync(path.join(dir, 'api', 'bin', 'www')).mode;
  assert.ok(mode & 0o111, 'bin/www must keep its executable bit');
});

test('refuses to write into a folder that already has something in it', function () {
  var dir = path.join(tmpdir(), 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'something-of-mine.txt'), 'do not lose me');

  assert.throws(function () { generate.generate(answers(), dir); }, /already exists/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'something-of-mine.txt'), 'utf8'), 'do not lose me');
});

test('with no connection given, the settings are blank and say how to fix it', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers({ connection: '' }), dir);
  var env = fs.readFileSync(path.join(dir, 'api', 'development.env'), 'utf8');

  assert.match(env, /^DEMO_CONNECTION=$/m, 'left blank rather than guessed');
  assert.match(env, /^AUTH_DB_CONNECTION_INFO_ENCRYPTED=$/m);
  assert.match(env, /db:encrypt/, 'must name the command that fills it in');
});

test('the app gets a Redis prefix of its own, never the shared default', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var env = fs.readFileSync(path.join(dir, 'api', 'development.env'), 'utf8');

  assert.match(env, /^REDIS_PREFIX=demo:$/m);
});

test('with a connection given, both settings carry it', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers({ connection: 'ENCRYPTED-VALUE' }), dir);
  var env = fs.readFileSync(path.join(dir, 'api', 'development.env'), 'utf8');

  assert.match(env, /^DEMO_CONNECTION=ENCRYPTED-VALUE$/m);
  assert.match(env, /^AUTH_DB_CONNECTION_INFO_ENCRYPTED=ENCRYPTED-VALUE$/m);
});

// ── the encrypt command ─────────────────────────────────────────────────────

test('writeConnection updates every connection setting, not just the first', function () {
  var dir = tmpdir();
  var file = path.join(dir, 'development.env');
  fs.writeFileSync(file, [
    'DEMO_CONNECTION=old',
    'AUTH_DB_CONNECTION_INFO_ENCRYPTED=old',
    'DB_API=demo_api'
  ].join('\n'));

  var updated = encryptCmd.writeConnection(file, 'new');
  assert.deepStrictEqual(updated, ['DEMO_CONNECTION', 'AUTH_DB_CONNECTION_INFO_ENCRYPTED']);

  var body = fs.readFileSync(file, 'utf8');
  assert.match(body, /^DEMO_CONNECTION=new$/m);
  assert.match(body, /^AUTH_DB_CONNECTION_INFO_ENCRYPTED=new$/m);
  assert.match(body, /^DB_API=demo_api$/m, 'unrelated settings are left alone');
});

test('flags are parsed, and --password= means an empty password', function () {
  var f = encryptCmd.parseFlags(['--host', 'db.internal', '--port=5433', '--write']);
  assert.strictEqual(f.host, 'db.internal');
  assert.strictEqual(f.port, '5433');
  assert.strictEqual(f.write, '');

  // Some local installs really do have no password, and that must not turn
  // into a prompt in a script that cannot answer one.
  assert.ok('password' in encryptCmd.parseFlags(['--password=']));
  assert.strictEqual(encryptCmd.parseFlags(['--password=']).password, '');
});

// ── prompting ───────────────────────────────────────────────────────────────

test('piped answers all arrive, not just the first', async function () {
  // rl.question() registers a ONE-SHOT listener. Piped input emits every line
  // synchronously, so answers after the first used to land with nothing
  // listening and were dropped — the wizard died two questions in.
  var input = new PassThrough();
  var output = new PassThrough();
  output.resume();

  var session = prompt.createSession({ input: input, output: output });
  input.write('one\ntwo\nthree\n');

  assert.strictEqual(await session.ask('a?'), 'one');
  assert.strictEqual(await session.ask('b?'), 'two');
  assert.strictEqual(await session.ask('c?'), 'three');
  session.close();
});

test('an empty answer falls back to the default', async function () {
  var input = new PassThrough();
  var output = new PassThrough();
  output.resume();

  var session = prompt.createSession({ input: input, output: output });
  input.write('\n');
  assert.strictEqual(await session.ask('port?', { default: '5432' }), '5432');
  session.close();
});

test('a rejected answer is asked again', async function () {
  var input = new PassThrough();
  var output = new PassThrough();
  output.resume();

  var session = prompt.createSession({ input: input, output: output });
  input.write('nope\n1234\n');

  var value = await session.ask('number?', {
    validate: function (v) { return /^\d+$/.test(v) ? true : 'A number.'; }
  });
  assert.strictEqual(value, '1234', 'should have re-asked rather than accepting "nope"');
  session.close();
});

// ── naming ──────────────────────────────────────────────────────────────────

test('project names become legal env var prefixes', function () {
  assert.strictEqual(questions.envPrefix('yyan'), 'YYAN');
  assert.strictEqual(questions.envPrefix('my-app'), 'MY_APP');
});

test('a name that would break a folder, a package or a database is refused', function () {
  ['', 'My App', '9lives', 'has_underscore', 'trailing-'].forEach(function (bad) {
    assert.ok(!questions.NAME_RE.test(bad), JSON.stringify(bad) + ' should be refused');
  });
  ['yyan', 'my-app', 'a1'].forEach(function (good) {
    assert.ok(questions.NAME_RE.test(good), JSON.stringify(good) + ' should be allowed');
  });
});

test('every name the CLI allows gives database names @xeplr/db will create', function () {
  // NAME_RE allows dashes and refuses underscores; ensureDatabase refuses
  // dashes. So "x-doit" once gave x-doit_auth and set-up died with
  // "Unsafe database name".
  assert.deepStrictEqual(questions.databaseNames('x-doit'), { auth: 'x_doit_auth', api: 'x_doit_api', workflow: 'x_doit_workflow', jobs: 'x_doit_jobs', email: 'x_doit_email' });
  ['yyan', 'my-app', 'a1', 'smart-asset-management'].forEach(function (name) {
    var db = questions.databaseNames(name);
    assert.match(db.auth, questions.DB_NAME_RE, name + ' → ' + db.auth);
    assert.match(db.api, questions.DB_NAME_RE, name + ' → ' + db.api);
    assert.match(db.workflow, questions.DB_NAME_RE, name + ' → ' + db.workflow);
  });
});

test('the settings name the databases the CLI planned, not ones built from the raw name', function () {
  var dir = path.join(tmpdir(), 'my-app');
  generate.generate(answers({ name: 'my-app', prefix: 'MY_APP', databases: questions.databaseNames('my-app') }), dir);
  ['development.env', 'production.env.example'].forEach(function (file) {
    var env = fs.readFileSync(path.join(dir, 'api', file), 'utf8');
    assert.match(env, /^DB_API=my_app_api$/m, file);
    assert.match(env, /^AUTH_DB_NAME=my_app_auth$/m, file);
  });
});

test('the wizard plans the workflow database and the plan shows it', async function () {
  // Driven through a real session with piped answers, as `xeplr new` would be
  // when its input is not a terminal.
  var plan = require('../lib/plan');
  var input = new PassThrough();
  var output = new PassThrough();
  output.resume();
  var session = prompt.createSession({ input: input, output: output });
  input.write([
    '19300',              // port decade
    '',                   // admin email → default
    '',                   // admin password → default
    'y', 'company',       // multi-tenant, one level
    'y', '', '', '', 'pw' // database: host, port, user → defaults; password
  ].join('\n') + '\n');

  var a = await questions.collect(session, 'my-app');
  session.close();

  assert.deepStrictEqual(a.databases, { auth: 'my_app_auth', api: 'my_app_api', workflow: 'my_app_workflow', jobs: 'my_app_jobs', email: 'my_app_email' });
  assert.deepStrictEqual(a.ports, { ui: 19300, auth: 19301, api: 19302 });
  assert.strictEqual(a.admin.email, 'admin@my-app.local');
  assert.ok(a.connection, 'the connection is encrypted into one setting');

  var text = plan.describe(a);
  assert.match(text, /my_app_workflow\s+flows and their runs/);
  assert.match(text, /my_app_jobs\s+flows' schedules and timed work/);
  assert.match(text, /my_app_auth/);
});

// ── runs on Windows too ─────────────────────────────────────────────────────

test('no generated script uses a unix-only env prefix', function () {
  // `NODE_ENV=development node ...` is shell syntax that cmd.exe does not
  // have. It answers "'NODE_ENV' is not recognized as an internal or external
  // command" and the app never starts — on the very first thing a new user
  // types. Anything that needs a variable set must do it in code, or use a
  // cross-platform runner.
  ['api', 'ui'].forEach(function (part) {
    var pkg = require('../templates/' + part + '/package.json');
    Object.keys(pkg.scripts || {}).forEach(function (name) {
      assert.doesNotMatch(
        pkg.scripts[name],
        /(^|&&\s*)[A-Z_]+=/,
        part + ' script "' + name + '" sets an env var the unix way: ' + pkg.scripts[name]
      );
    });
  });
});

test('no generated script shells out to sh', function () {
  ['api', 'ui'].forEach(function (part) {
    var pkg = require('../templates/' + part + '/package.json');
    Object.keys(pkg.scripts || {}).forEach(function (name) {
      assert.doesNotMatch(pkg.scripts[name], /\bsh -c\b/,
        part + ' script "' + name + '" uses sh, which Windows does not have');
    });
  });
});

// ── setting the project up ──────────────────────────────────────────────────

var setup = require('../lib/setup');
var nextSteps = require('../lib/nextSteps');

test('set-up installs both halves, then creates the databases — only with a connection', async function () {
  var ran = [];
  var runner = function (args, cwd) { ran.push(path.basename(cwd) + ': npm ' + args.join(' ')); return Promise.resolve(0); };
  var withDb = await setup.run(answers({ connection: 'enc' }), '/tmp/demo', { runner: runner, log: function () {} });
  assert.deepStrictEqual(ran, ['api: npm install', 'ui: npm install', 'api: npm run setup']);
  assert.deepStrictEqual(withDb, { ok: true, databases: true });

  ran = [];
  var without = await setup.run(answers(), '/tmp/demo', { runner: runner, log: function () {} });
  assert.deepStrictEqual(ran, ['api: npm install', 'ui: npm install'], 'no connection, no database step');
  assert.strictEqual(without.databases, false);
});

test('set-up stops at the first failing step, and the next steps name it', async function () {
  var runner = function (args, cwd) { return Promise.resolve(path.basename(cwd) === 'ui' ? 1 : 0); };
  var result = await setup.run(answers({ connection: 'enc' }), '/tmp/demo', { runner: runner, log: function () {} });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.failed.label, 'Installing the UI packages');
  var text = nextSteps.describe(answers({ connection: 'enc' }), '/tmp/demo', result);
  assert.match(text, /SET-UP STOPPED at: Installing the UI packages/);
  assert.match(text, /demo[\\/]ui {2}&& {2}npm install/);
});

test('once set up, the next steps are only how to start it', function () {
  var text = nextSteps.describe(answers({ connection: 'enc' }), '/tmp/demo', { ok: true, databases: true });
  assert.doesNotMatch(text, /npm install|npm run setup|db:encrypt/);
  assert.match(text, /npm run start-auth/);
  assert.match(text, /npm run dev/);
});

// ── the sample: screens, not hand-written pages ─────────────────────────────

test('the task sample is factory screens, published on startup and guarded', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var screens = path.join(dir, 'api', 'screens');
  var edit = JSON.parse(fs.readFileSync(path.join(screens, 'task', 'task-edit.screen.json'), 'utf8'));
  var list = JSON.parse(fs.readFileSync(path.join(screens, 'task', 'task-list.screen.json'), 'utf8'));
  assert.strictEqual(edit.id, 'task_edit');
  assert.strictEqual(edit.source, 'tasks');
  assert.strictEqual(list.nodes[0].props.editScreen, 'task_edit');
  assert.ok(!fs.existsSync(path.join(dir, 'api', 'models', 'Task.js')), 'no hand-written model');
  assert.ok(!fs.existsSync(path.join(dir, 'api', 'migrations', '0001_tasks.sql')), 'the table comes from publishing, not a migration');

  var www = fs.readFileSync(path.join(dir, 'api', 'bin', 'www'), 'utf8');
  assert.match(www, /factory\.publishScreens\(screens\.documents\)/);
  assert.match(fs.readFileSync(path.join(dir, 'api', 'app.js'), 'utf8'), /factory\.router\(\{\s*access: true/);
  assert.match(fs.readFileSync(path.join(dir, 'api', 'development.env'), 'utf8'), /XEPLR_AUTH_MIGRATIONS=\.\/node_modules\/@xeplr\/factory\/migrations-auth,\.\/node_modules\/@xeplr\/workflow-api\/migrations-auth,\.\/node_modules\/@xeplr\/connections\/migrations-auth,\.\/node_modules\/@xeplr\/email\/migrations-auth,\.\/migrations-auth/);
  var uiPkg = JSON.parse(fs.readFileSync(path.join(dir, 'ui', 'package.json'), 'utf8'));
  ['@xeplr/ui-factory', '@xeplr/ui-canvas', '@xeplr/ui-table', '@tanstack/react-table'].forEach(function (dep) {
    assert.ok(uiPkg.dependencies[dep], 'ui depends on ' + dep);
  });
});

// ── tenancy ─────────────────────────────────────────────────────────────────

test('tenancy levels: every name derived once, and bad answers refused', function () {
  var levels = questions.tenancyLevels('Company, business unit');
  assert.deepStrictEqual(levels[1], { key: 'l2', label: 'Business unit', name: 'businessUnitId', header: 'x-business-unit-id', table: 'business_units' });
  assert.strictEqual(questions.tenancyLevels('category')[0].table, 'categories');
  assert.throws(function () { questions.tenancyLevels('a1'); }, /letters and spaces/);
  assert.throws(function () { questions.tenancyLevels('one, two, three, four, five'); }, /At most four/);
  assert.throws(function () { questions.tenancyLevels('company, company'); }, /different name/);
});

test('without tenancy the project has no trace of it', function () {
  var dir = path.join(tmpdir(), 'demo');
  var result = generate.generate(answers({ tenancy: [] }), dir);
  assert.ok(result.written.every(function (f) { return !/tenan|SelectScope|switch_menu/i.test(f); }), 'no tenancy files');
  result.written.forEach(function (rel) {
    if (/\.(svg|png)$/.test(rel)) return;
    assert.doesNotMatch(fs.readFileSync(path.join(dir, rel), 'utf8'), /registerMTs\(|mtMiddleware|ScopeGate|tenants\.memberGate|require\('\.\/routes\/tenants'\)/, rel);
  });
});

test('every app has flows, run by @xeplr/workflow-api inside the API, in a database of its own', function () {
  var dir = path.join(tmpdir(), 'demo');
  var result = generate.generate(answers({ tenancy: [] }), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };

  ['api/routes/flows.js', 'api/workflow.js', 'api/functions/index.js', 'ui/src/api/flows.js', 'ui/src/pages/Flows.jsx', 'ui/src/pages/FlowsHome.jsx', 'ui/src/pages/FlowDesigner.jsx', 'ui/src/pages/Journey.jsx'].forEach(function (rel) {
    assert.ok(result.written.indexOf(rel) !== -1, rel + ' is written');
  });
  // The free, public packages — workflow-api 2, actions 2 and factory 3 keep
  // every file in the company's own folder under XEPLR_DATA_DIR; factory 3.0.1
  // is where buttons and function-fed lists run. The paid designer
  // (@xeplr/ui-workflow) is not here.
  var apiPkg = read('api/package.json');
  // At least these, within the same major: a newer minimum is fine.
  atLeast(apiPkg, '@xeplr/factory', '3.0.2');
  atLeast(apiPkg, '@xeplr/actions', '2.2.0');
  assert.doesNotMatch(apiPkg, /"@xeplr\/workflow"/, 'not the old private package');
  assert.doesNotMatch(read('ui/package.json'), /ui-workflow/, 'not the paid designer');

  // ITS OWN DATABASE — a sub-product embedded in an app gets a store of its
  // own (DB_WORKFLOW), named by the library, never a share of the app's.
  var start = read('api/workflow.js');
  assert.match(start, /require\('@xeplr\/workflow-api'\)/);
  assert.match(start, /name: process\.env\.DB_WORKFLOW,/);
  assert.doesNotMatch(start, /DB_API/);
  assert.match(start, /connection: process\.env\.DEMO_CONNECTION,/);
  assert.match(start, /tenantTables: false,/);
  assert.match(start, /access: true,/);
  assert.match(read('api/env.required.js'), /require\('@xeplr\/workflow-api'\)\.embedRequiredEnv/);
  assert.match(read('api/development.env'), /\nDB_WORKFLOW=demo_workflow\n/);

  // ITS CLOCK — @xeplr/jobs, in a database of its own, never a timer of the
  // app's: a flow's schedules and its due work are jobs.
  atLeast(apiPkg, '@xeplr/workflow-api', '3.0.0');
  atLeast(apiPkg, '@xeplr/jobs', '3.1.0');
  atLeast(apiPkg, '@xeplr/workflow-engine', '5.0.0');
  assert.match(start, /require\('@xeplr\/jobs'\)/);
  assert.match(start, /engine\.jobActions\.forEach/);
  assert.match(start, /database: process\.env\.DB_JOBS,/);
  assert.match(start, /migrate: true,/);
  assert.match(start, /keepSchedule: jobs\.keepSchedule/);
  assert.match(start, /jobs\.startScheduler\(\)/);
  assert.doesNotMatch(start, /setInterval/);
  assert.match(read('api/env.required.js'), /require\('@xeplr\/jobs'\)\.requiredEnv/);
  assert.match(read('api/development.env'), /\nDB_JOBS=demo_jobs\n/);
  assert.match(read('README.md'), /DB_JOBS/);
  assert.match(read('CLAUDE.md'), /never add a timer of your own/);
  assert.match(read('api/development.env'), /XEPLR_AUTH_MIGRATIONS=\.\/node_modules\/@xeplr\/factory\/migrations-auth,\.\/node_modules\/@xeplr\/workflow-api\/migrations-auth,\.\/node_modules\/@xeplr\/connections\/migrations-auth,\.\/node_modules\/@xeplr\/email\/migrations-auth,\.\/migrations-auth/);

  // ONE WAY TO RUN IT: inside the API. No own-port mode, no second process.
  var www = read('api/bin/www');
  assert.match(www, /require\('\.\.\/routes\/flows'\)\.mount\(await require\('\.\.\/workflow'\)\(buildApp\.memberGate\)\)/);
  assert.doesNotMatch(www, /WORKFLOW_PORT/);
  assert.ok(result.written.indexOf('api/bin/workflow') === -1, 'no separate workflow process');
  assert.doesNotMatch(apiPkg, /start-workflow/);
  assert.match(read('api/routes/index.js'), /router\.use\('\/api\/workflow', require\('\.\/flows'\)\)/);
  assert.match(read('ui/src/api/flows.js'), /base: '\/api\/workflow'/);

  // FUNCTIONS, NOT HOOK FILES: the app's code is registered by event and
  // picked by name — before any screen that names one can be published.
  var fns = read('api/functions/index.js');
  assert.match(fns, /name: 'tidyTaskTitle',\s+event: 'beforeSave'/);
  assert.match(fns, /name: 'byPriority',\s+event: 'decide'/);
  assert.ok(www.indexOf("require('../functions')") !== -1 && www.indexOf("require('../functions')") < www.indexOf('publishScreens'), 'functions load before screens publish');
  assert.doesNotMatch(www, /hooks:/);
  assert.ok(result.written.every(function (f) { return !/\.hooks\.js$/.test(f); }), 'no hook files');
  assert.deepStrictEqual(JSON.parse(read('api/screens/task/task-edit.screen.json')).events, { beforeSave: 'tidyTaskTitle' });

  // THE FREE DESIGNER: @xeplr/ui-factory's FlowDesigner — each screen's
  // events and navigation — with the selected step and tab in the address.
  var designer = read('ui/src/pages/FlowDesigner.jsx');
  assert.match(designer, /import \{ FlowDesignerPage \} from '@xeplr\/ui-factory'/);
  assert.match(designer, /<FlowDesignerPage factory=\{factory\} flows=\{flows\} flowKey=\{flow\} urlKey="flow" \/>/);
  // The API validates a screen with @xeplr/ui-factory/model, so ITS copy must
  // never be older than the browser's.
  atLeast(apiPkg, '@xeplr/ui-factory', '1.8.6');
  atLeast(read('ui/package.json'), '@xeplr/ui-factory', '1.8.6');
  assert.match(read('ui/vite.config.js'), /host: '127\.0\.0\.1'/, 'reachable on 127.0.0.1, not ::1 alone');

  // The generated app must not carry a hand-rolled version of any of it. An
  // app is generated once and then lives its own life: glue copied into it
  // can never be fixed centrally, so a control type added to the factory
  // would never reach an app made last month. If this fails, the thing it is
  // testing belongs in a package.
  // MASTERS — the lists the rest of the app points at, gathered in the admin
  // section. Which forms are masters is the package's answer, not the app's:
  // grouping two screens into a form and reading the flag is identical
  // everywhere, so the page reads `masters` and does no grouping itself.
  assert.ok(result.written.indexOf('ui/src/pages/Masters.jsx') !== -1, 'the masters page is written');
  var mastersPage = read('ui/src/pages/Masters.jsx');
  assert.match(mastersPage, /useScreenSource\(factory/);
  assert.match(mastersPage, /\bmasters\b/);
  assert.doesNotMatch(mastersPage, /_edit|_list/, 'the app does not group screens into forms itself');
  assert.match(read('ui/src/pages/ConfigureUI.jsx'), /id: 'masters'/);

  var uiPages = result.written.filter(function (f) { return /^ui\/src\/pages\//.test(f); });
  assert.ok(uiPages.indexOf('ui/src/pages/ScreenEditor.jsx') === -1, 'the screen editor is not copied into the app');
  assert.doesNotMatch(designer, /inputNodes|loadScreen|listScreens|loadFlow/, 'the app does not load or derive anything itself');

  // A new flow is created through the flows API, keyed from its name.
  var flowsPage = read('ui/src/pages/Flows.jsx');
  assert.match(flowsPage, /flows\.createFlow\(\{ key: flowKey\(label\), name: label \}\)/);
  assert.doesNotMatch(flowsPage, /ui-workflow|saveWorkflow/);

  // No own-port mode left anywhere: one way to run it.
  var env = read('api/development.env');
  assert.doesNotMatch(env, /WORKFLOW_PORT|WORKFLOW_URL/);
  assert.doesNotMatch(read('ui/.env'), /WORKFLOW_URL/);
  assert.doesNotMatch(read('ui/vite.config.js'), /WORKFLOW_URL/);
  var prod = read('api/production.env.example');
  assert.doesNotMatch(prod, /WORKFLOW_PORT/);
  assert.match(prod, /^DB_WORKFLOW=demo_workflow$/m);
  assert.match(prod, /^DB_JOBS=demo_jobs$/m);
  assert.match(prod, /^ENCRYPTION_KEY=$/m, 'no secret in the example');
  assert.match(read('api/.gitignore'), /^development\.env$/m);
  assert.match(read('api/.gitignore'), /^production\.env$/m);
  assert.doesNotMatch(read('README.md'), /start-workflow|WORKFLOW_PORT|location \/api\/workflow\//);
  assert.doesNotMatch(read('api/routes/flows.js'), /fetch\(|WORKFLOW_PORT/, 'no forwarding to another server');

  // A tile on Home and in Configure UI.
  assert.match(read('ui/src/menu.jsx'), /\{ key: 'Flows', group: 'Automation', icon: ICONS\.flows, path: '\/flows'/);
  assert.match(read('ui/src/pages/ConfigureUI.jsx'), /\{ id: 'flows', label: 'Flows', Page: Flows \}/);
  assert.match(read('api/migrations-auth/0005_flows_menu.sql'), /'Flows', '', true, true/);

  // No tenancy forced, none invented.
  assert.ok(result.written.every(function (f) { return !/tenan|SelectScope/i.test(f); }), 'still no tenancy files');
  var readme = read('README.md');
  assert.match(readme, /## Flows[\s\S]*inside this API/);
  assert.match(readme, /none, like the rest of this app/);
  assert.doesNotMatch(read('README.md') + read('api/routes/flows.js'), /__[A-Z_]+__/, 'no token left behind');
});

test('in a multi-tenant app, flows follow its tenancy', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers({ tenancy: questions.tenancyLevels('company') }), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };
  assert.match(read('api/workflow.js'), /mtMembershipGate: memberGate/);
  assert.match(read('api/app.js'), /var memberGate = tenants\.memberGate;/);
  assert.match(read('README.md'), /flows and runs belong to the company chosen after signing in/);
});

test('with tenancy: levels registered on both sides, tables, picker first, membership checked', function () {
  var dir = path.join(tmpdir(), 'demo');
  var result = generate.generate(answers({ tenancy: questions.tenancyLevels('company, workspace') }), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };

  var api = JSON.stringify(require(path.join(dir, 'api', 'tenancy.js')).slots);
  assert.strictEqual(api, '{"l1":{"name":"companyId","header":"x-company-id"},"l2":{"name":"workspaceId","header":"x-workspace-id"}}');
  assert.match(read('ui/src/tenancy.js'), /"header": "x-workspace-id"/);
  assert.match(read('api/db/setup.js'), /registerMTs\(require\('\.\.\/tenancy'\)\.slots\)/);
  assert.match(read('ui/src/main.jsx'), /registerMTs\(tenancy\.slots\)/);
  assert.match(read('api/app.js'), /middleware: \[mtMiddleware\(\)\]/);
  assert.match(read('api/app.js'), /var memberGate = tenants\.memberGate;/);
  assert.match(read('api/migrations/0001_tenants.sql'), /CREATE TABLE IF NOT EXISTS "companies"[\s\S]*CREATE TABLE IF NOT EXISTS "workspaces"/);
  assert.match(read('ui/src/App.jsx'), /<ProtectedRoute><ScopeGate><Shell \/><\/ScopeGate><\/ProtectedRoute>/);
  assert.match(read('ui/src/menu.jsx'), /\{ key: 'Switch company', group: 'Settings', icon: ICONS\.switch, path: '\/select'/, 'the picker is a Home tile');
  assert.match(read('api/migrations-auth/0004_switch_menu.sql'), /'Switch company'/);
  // Nothing left unfilled, and the JS parses.
  result.written.forEach(function (rel) {
    if (/\.(svg|png)$/.test(rel)) return;
    assert.doesNotMatch(read(rel), /__[A-Z][A-Z0-9_]*[A-Z0-9]__/, rel);
  });
  require(path.join(dir, 'api', 'tenancy.js'));
});

test('forms: a Super Admin menu to list, make, design, publish and open them — enforced by the API', function () {
  var dir = path.join(tmpdir(), 'demo');
  var result = generate.generate(answers(), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };
  ['ui/src/pages/ConfigureUI.jsx', 'ui/src/pages/Forms.jsx', 'ui/src/pages/MenuSettings.jsx', 'ui/src/pages/FormDesigner.jsx', 'ui/src/pages/FormRecords.jsx', 'api/routes/access.js', 'api/migrations-auth/0003_configure_ui_menu.sql'].forEach(function (f) {
    assert.ok(result.written.indexOf(f) !== -1, f);
  });
  assert.ok(result.written.indexOf('ui/src/pages/Designer.jsx') === -1, 'the separate Designer page is gone');
  var app = read('api/app.js');
  assert.match(app, /var memberGate = access\.anyone;/);
  assert.match(app, /design: \[memberGate, access\.superAdminOnly\]/);
  var menu = read('api/migrations-auth/0003_configure_ui_menu.sql');
  assert.match(menu, /'Configure UI', '', false/, 'not public');
  assert.match(menu, /r\.name = 'Super Admin'/);
  var ui = read('ui/src/App.jsx');
  var places = read('ui/src/menu.jsx');
  assert.match(places, /\{ key: 'Configure UI', group: 'Settings', icon: ICONS\.sliders, path: '\/configure'/, 'a Home tile');
  assert.match(places, /SETTINGS_KEYS = \['Admin', 'Configure UI', 'Connections', 'App settings'\]/, 'and in the settings menu');
  assert.match(ui, /settingsOverrides = appMenu\(\)\.filter\(\(p\) => SETTINGS_KEYS\.includes\(p\.key\)\)/);
  assert.doesNotMatch(places, /key: 'Forms'/, 'not a place of its own');
  assert.match(ui, /path="\/configure\/forms\/:form\/design\/:part"/);
  assert.match(places, /\{ key: 'Tasks', group: 'Records', icon: ICONS\.tasks/, 'places by key, no label in code');
  assert.match(places, /k\.startsWith\(FORM_MENU_PREFIX\)/, 'forms added to the menu are Home tiles');
  var access = require(path.join(dir, 'api', 'routes', 'access.js'));
  var sent = null;
  var res = { status: function (c) { sent = c; return { send: function () {} }; } };
  access.superAdminOnly({ access: { roles: ['Creator'] } }, res, function () { sent = 'next'; });
  assert.strictEqual(sent, 403);
  access.superAdminOnly({ access: { roles: ['Super Admin'] } }, res, function () { sent = 'next'; });
  assert.strictEqual(sent, 'next');
});

test('front-end hooks: the task module holds them, every method calling super, and both screens use them', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var edit = fs.readFileSync(path.join(dir, 'ui/src/pages/EditTask.jsx'), 'utf8');
  assert.match(edit, /export class TaskHooks extends FactoryHooks/);
  assert.strictEqual((edit.match(/return super\./g) || []).length, 5, 'get, save, delete, step, actions all call super');
  var tasks = fs.readFileSync(path.join(dir, 'ui/src/pages/Tasks.jsx'), 'utf8');
  assert.match(tasks, /import \{ taskHooks \} from '\.\/EditTask\.jsx'/);
  assert.match(tasks, /hooks=\{taskHooks\}/);
});

test('the sample form uses every control, over steps, and opens on a page of its own', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var edit = JSON.parse(fs.readFileSync(path.join(dir, 'api/screens/task/task-edit.screen.json'), 'utf8'));
  var types = edit.nodes.map(function (n) { return n.type; });
  ['stepper', 'text', 'dropdown', 'radio', 'textarea', 'date', 'datetime', 'multiselect', 'checkbox', 'file'].forEach(function (t) {
    assert.ok(types.indexOf(t) !== -1, 'the task form has a ' + t);
  });
  var bar = edit.nodes.find(function (n) { return n.type === 'stepper'; });
  assert.strictEqual(bar.props.steps.length, 3);
  // Every field is on a step, and each step starts at the same height.
  var fields = edit.nodes.filter(function (n) { return n.props.name; });
  assert.ok(fields.every(function (n) { return n.step && n.step.of === bar.id; }), 'every field belongs to a step');
  assert.ok(fields.some(function (n) { return n.step.index === 2; }), 'the last step has a field');

  var file = fields.find(function (n) { return n.type === 'file'; });
  assert.match(file.props.accept, /\.pdf/);
  assert.ok(file.props.maxSize > 0);

  // The list sends Edit / New to a page, and the app knows where that is.
  var list = JSON.parse(fs.readFileSync(path.join(dir, 'api/screens/task/task-list.screen.json'), 'utf8'));
  assert.strictEqual(list.nodes[0].props.openIn, 'page');
  assert.match(fs.readFileSync(path.join(dir, 'ui/src/pages/Tasks.jsx'), 'utf8'), /onOpenRecord=/);
  var editPage = fs.readFileSync(path.join(dir, 'ui/src/pages/EditTask.jsx'), 'utf8');
  assert.match(editPage, /onDone=\{\(\) => navigate\('\/tasks'\)\}/);
  var app = fs.readFileSync(path.join(dir, 'ui/src/App.jsx'), 'utf8');
  assert.match(app, /path="\/tasks\/new"/);
  assert.match(app, /path="\/tasks\/:id"/);

  // Files: one data root, absolute and already there (the API refuses one
  // that is not), multer to receive uploads, and never committed.
  var env = fs.readFileSync(path.join(dir, 'api/development.env'), 'utf8');
  var root = (env.match(/^XEPLR_DATA_DIR=(.*)$/m) || [])[1];
  assert.ok(root && path.isAbsolute(root) && fs.statSync(root).isDirectory(), 'XEPLR_DATA_DIR is absolute and exists: ' + root);
  assert.strictEqual(root, path.join(path.resolve(dir), 'api', 'data'));
  assert.doesNotMatch(env, /FACTORY_FILES_DIR/);
  assert.match(fs.readFileSync(path.join(dir, 'api/env.required.js'), 'utf8'), /require\('@xeplr\/actions'\)\.requiredEnv/);
  // Sign-up refuses without these; a fresh app must ship them set.
  var signupEnv = fs.readFileSync(path.join(dir, 'api/development.env'), 'utf8');
  assert.match(signupEnv, /^AUTH_RESET_URL=http:\/\/localhost:\d+\/auth\/reset-password$/m);
  assert.match(signupEnv, /^AUTH_REGISTER_ROLES=Viewer$/m);
  var bootFile = fs.readFileSync(path.join(dir, 'api/bin/www'), 'utf8');
  assert.match(bootFile, /registerApplication\('demo'\)/);
  assert.doesNotMatch(bootFile, /filesDir/);
  assert.match(fs.readFileSync(path.join(dir, 'api/package.json'), 'utf8'), /"multer"/);
  assert.match(fs.readFileSync(path.join(dir, 'api/.gitignore'), 'utf8'), /^data\/$/m);
});

test('a new UI is described for Claude: CLAUDE.md with the recipe and the prompt, and the task model is wired in', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var md = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.match(md, /^# demo/);
  ['## Create a new UI', '.entity.json', '--no-pages', 'api/screens/index.js', 'Edit<Form>.jsx', 'appMenu()', 'migrate:auth', '.model.js', '.functions.js', 'api/functions/index.js', '### The prompt', 'factory.table('].forEach(function (s) {
    assert.ok(md.indexOf(s) !== -1, 'CLAUDE.md mentions ' + s);
  });
  var help = fs.readFileSync(path.join(dir, 'ui/src/pages/TasksHelp.jsx'), 'utf8');
  var prompt = /### The prompt\n\n> (.*)\n/.exec(md)[1].replace(/\*\*/g, '');
  assert.ok(help.indexOf(prompt) !== -1, 'the sample shows the same prompt as CLAUDE.md');
  var screens = fs.readFileSync(path.join(dir, 'api/screens/index.js'), 'utf8');
  assert.match(screens, /require\('\.\/task\/task\.model'\)/);
  assert.match(fs.readFileSync(path.join(dir, 'api/bin/www'), 'utf8'), /models: screens\.models/);
  assert.match(fs.readFileSync(path.join(dir, 'api/screens/task/task.model.js'), 'utf8'), /class TaskModel extends FactoryModel/);
});

test('every place lives in one menu (ui/src/menu.jsx): Home\'s tiles, the settings menu and Configure UI → Menu', function () {
  var plain = path.join(tmpdir(), 'demo');
  generate.generate(answers(), plain);
  var menu = fs.readFileSync(path.join(plain, 'ui/src/menu.jsx'), 'utf8');
  assert.match(menu, /export const FORM_MENU_PREFIX = 'form:'/);
  assert.match(menu, /export const APP_MENU_KEYS = appMenu\(\)\.map\(\(p\) => p\.key\)/);
  assert.match(menu, /GROUPS = \['Records', 'Automation', 'Settings'\]/);
  assert.deepEqual((menu.match(/\{ key: '[^']+'/g) || []).map(function (k) { return k.slice(8, -1); }),
    ['Home', 'Tasks', 'Email templates', 'Flows', 'Connections', 'Admin', 'Configure UI', 'App settings'], 'no company picker without companies');
  assert.ok(!fs.existsSync(path.join(plain, 'ui/src/menu.js')), 'the old key list is gone');
  assert.match(fs.readFileSync(path.join(plain, 'ui/src/pages/Home.jsx'), 'utf8'), /byGroup\(labelMenuItems\(appMenu\(\)\.concat\(formPlaces\(keys\)\), access\)\)/);
  assert.match(fs.readFileSync(path.join(plain, 'ui/src/pages/MenuSettings.jsx'), 'utf8'), /APP_MENU_KEYS\.includes\(name\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(plain, 'ui/src/App.jsx'), 'utf8'), /drawerItems=/, 'no side rail');

  var mt = path.join(tmpdir(), 'demo');
  generate.generate(answers({ tenancy: questions.tenancyLevels('company') }), mt);
  assert.match(fs.readFileSync(path.join(mt, 'ui/src/menu.jsx'), 'utf8'), /\{ key: 'Switch company', group: 'Settings'/);
});

test('a generated project reads like one: README at the root, in api and in ui', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var root = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
  assert.match(root, /^# demo\n/);
  assert.match(root, /sign in as `admin@demo\.local`/);
  assert.match(root, /REDIS_PREFIX/);
  assert.match(fs.readFileSync(path.join(dir, 'api/README.md'), 'utf8'), /npm run start-api/);
  assert.match(fs.readFileSync(path.join(dir, 'ui/README.md'), 'utf8'), /by key/);
});

test('an occupied folder is refused before any question is asked', function () {
  var dir = tmpdir();
  fs.writeFileSync(path.join(dir, 'keep.txt'), 'x');
  assert.strictEqual(generate.isOccupied(dir), true);
  assert.strictEqual(generate.isOccupied(path.join(dir, 'nope')), false);
  var run = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'xeplr.js'), 'new', path.basename(dir)], { cwd: path.dirname(dir), input: '', encoding: 'utf8' });
  assert.strictEqual(run.status, 1);
  assert.match(run.stderr, /already exists and is not empty/);
  assert.doesNotMatch(run.stdout, /Port decade/, 'no question was asked');
});

test('every page is listed: documents, or web only with the reason — and a commit says which', function () {
  var dir = path.join(tmpdir(), 'demo-pages');
  var result = generate.generate(answers(), dir);
  var pages = JSON.parse(fs.readFileSync(path.join(dir, 'ui/pages.json'), 'utf8'));
  var app = fs.readFileSync(path.join(dir, 'ui/src/App.jsx'), 'utf8');
  var routes = [];
  app.replace(/<Route\b[^>]*?\bpath="([^"]+)"[^>]*>/g, function (m, p) { if (p !== '*' && !/<Navigate/.test(m)) routes.push(p); });
  var listed = pages.documents.map(function (p) { return p.path; }).concat(pages.webOnly.map(function (p) { return p.path; }));
  assert.deepStrictEqual(routes.filter(function (r) { return listed.indexOf(r) === -1; }), [], 'every route of App.jsx is in pages.json');
  assert.ok(pages.webOnly.every(function (p) { return p.reason; }), 'every web-only page says why');
  assert.ok(pages.documents.some(function (p) { return p.path === '/tasks'; }), 'the sample is drawn from documents');
  // The hook fails a commit on a page nobody accounted for (a listed web-only
  // page stays a warning); npm install in ui/ points git at it.
  var hook = fs.readFileSync(path.join(dir, '.githooks/pre-commit'), 'utf8');
  assert.match(hook, /xeplr-factory pages ui --check \|\| exit 1/);
  assert.match(hook, /node_modules is missing/, 'says so when the check could not run');
  if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(dir, '.githooks/pre-commit')).mode & 0o100, 'the hook can run');
  assert.ok(result.written.indexOf(path.join('.githooks', 'pre-commit')) !== -1);
  var uiPkg = JSON.parse(fs.readFileSync(path.join(dir, 'ui/package.json'), 'utf8'));
  assert.match(uiPkg.scripts.prepare, /core\.hooksPath \.githooks/);
  assert.match(uiPkg.scripts.prepare, /\|\| true$/, 'a checkout that is not a git repo still installs');
  // Configure UI → Menu tags them.
  var menu = fs.readFileSync(path.join(dir, 'ui/src/pages/MenuSettings.jsx'), 'utf8');
  assert.match(menu, /webOnlyMenus\(pages\)/);
  assert.match(menu, /Web only/);
  // And Claude is told where the rules are.
  assert.match(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), /"Screens and buttons — the rules" section of `ui\/node_modules\/@xeplr\/ui-factory\/README\.md`/);
});

test('with tenancy, the company picker is listed as web only and the JSON stays valid', function () {
  var dir = path.join(tmpdir(), 'demo-pages-mt');
  var a = answers();
  a.tenancy = [{ key: 'l1', name: 'companyId', header: 'x-company-id', label: 'Company' }];
  generate.generate(a, dir);
  var pages = JSON.parse(fs.readFileSync(path.join(dir, 'ui/pages.json'), 'utf8'));
  assert.ok(pages.documents.some(function (p) { return p.path === '/select' && p.menu === 'Switch company'; }), 'the company picker is on the phone too');
  assert.ok(!pages.webOnly.some(function (p) { return p.path === '/select' || p.path === '/flows'; }), 'neither the picker nor the journeys are web only');
});

test('BUILDING.md maps every step — click or code — and names every function event where the designer picks it', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };
  var guide = read('BUILDING.md');
  assert.match(guide, /^# Building demo, step by step/);
  assert.doesNotMatch(guide, /__[A-Z_]+__/, 'no token left behind');
  // The events @xeplr/factory runs: the screen's own, a flow's, and its controls'.
  var events = ['beforeLoad', 'beforeSave', 'afterSave', 'beforeDelete', 'onError', 'decide',
    'button', 'buttonOptions', 'listRows', 'rowDetails', 'recordDetails', 'feedEntries', 'suggest'];
  events.forEach(function (e) {
    assert.ok(guide.indexOf('`' + e + '`') !== -1, 'BUILDING.md names ' + e);
    assert.ok(read('api/functions/index.js').indexOf(e) !== -1, 'api/functions/index.js names ' + e);
    assert.ok(read('README.md').indexOf('`' + e + '`') !== -1, 'README.md names ' + e);
  });
  ['**Click**', '**Code**', 'Runs', 'Rows from', 'Details from', 'Entries from', 'Suggestions from', 'Hover box from', 'webOnly'].forEach(function (s) {
    assert.ok(guide.indexOf(s) !== -1, 'BUILDING.md says ' + s);
  });
  assert.match(read('README.md'), /\[`BUILDING\.md`\]\(BUILDING\.md\)/);
  assert.match(read('CLAUDE.md'), /`BUILDING\.md` is the whole map for people/);
});

test('the form designer hands the builder both screens WITH their documents, so a list can offer the form\'s fields as columns', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var src = fs.readFileSync(path.join(dir, 'ui/src/pages/FormDesigner.jsx'), 'utf8');
  assert.match(src, /factory\.loadDraft\(form \+ p\.suffix\)/);
  assert.match(src, /document: documents\[p\.part\]/);
});

test('every app gets a phone app (mobile/) with its name filled in — a multi-tenant one with its company picker', function () {
  var dir = path.join(tmpdir(), 'demo');
  generate.generate(answers(), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };
  ['mobile/package.json', 'mobile/app.json', 'mobile/eas.json', 'mobile/metro.config.js', 'mobile/.gitignore', 'mobile/README.md',
   'mobile/src/lib/app.js', 'mobile/src/app/_layout.jsx', 'mobile/src/app/login.jsx', 'mobile/src/app/index.jsx',
   'mobile/src/app/forms/[form]/index.jsx', 'mobile/src/app/forms/[form]/[id].jsx', 'mobile/src/app/flows/index.jsx', 'mobile/src/app/journey/[flow].jsx'
  ].forEach(function (f) { assert.ok(fs.existsSync(path.join(dir, f)), f + ' is written'); });
  var app = JSON.parse(read('mobile/app.json')).expo;
  assert.equal(app.name, 'Demo');
  assert.equal(app.slug, 'demo');
  assert.equal(app.android.package, 'com.example.demo');
  assert.match(read('mobile/src/lib/app.js'), /APP_NAME = 'Demo'/);
  assert.match(read('mobile/src/app/_layout.jsx'), /prefix: 'demo'/);
  assert.match(read('mobile/src/lib/app.js'), /:\d+`/, 'the dev server is the web app\'s own port');
  var all = ['mobile/package.json', 'mobile/app.json', 'mobile/src/lib/app.js', 'mobile/src/app/_layout.jsx', 'mobile/README.md'].map(read).join('\n');
  assert.doesNotMatch(all, /__[A-Z_]+__/, 'no token left behind');
  // Screens are never written here: the phone draws what the server holds.
  assert.doesNotMatch(read('mobile/src/app/forms/[form]/index.jsx'), /screen=\{?['"]/);

  assert.ok(!fs.existsSync(path.join(dir, 'mobile/src/app/select.jsx')) && !/TENANCY|registerMTs|scopeChosen/.test(read('mobile/src/lib/app.js') + read('mobile/src/app/_layout.jsx') + read('mobile/src/app/index.jsx')), 'a plain app: no trace of tenancy on the phone either');

  var mt = path.join(tmpdir(), 'demo');
  generate.generate(answers({ tenancy: questions.tenancyLevels('company, workspace') }), mt);
  var mtRead = function (rel) { return fs.readFileSync(path.join(mt, rel), 'utf8'); };
  var levels = JSON.parse(/export const TENANCY = ([\s\S]*)\n?$/.exec(mtRead('mobile/src/lib/app.js'))[1]).levels;
  assert.deepStrictEqual(levels.map(function (l) { return l.key; }), ['l1', 'l2'], 'a multi-tenant app\'s phone app knows its levels');
  assert.match(mtRead('mobile/src/app/select.jsx'), /NativeScopePicker levels=\{TENANCY\.levels\}/);
  assert.match(mtRead('mobile/src/app/_layout.jsx'), /registerMTs\(TENANCY\.slots\)/);
  assert.match(mtRead('mobile/src/app/_layout.jsx'), /scopeChosen\(TENANCY\.levels\)/);
  assert.match(mtRead('mobile/src/app/index.jsx'), /Switch company/);
  assert.match(mtRead('ui/src/pages/SelectScope.jsx'), /useScopeChoice\(\{ levels: tenancy\.levels \}\)/, 'the web picker is the same logic, drawn');
  assert.match(mtRead('ui/src/pages/SelectScope.jsx'), /l\.items\.length === 1 && l\.value[\s\S]*if \(choice\.complete && only && !switching\.current\) go\(\)/, 'one company: the picker goes straight on, except when Switch brought them');
});

test('Claude Code in the app: the guard runs before every write, and UI work has its agent', function () {
  var dir = path.join(tmpdir(), 'demo-claude');
  var result = generate.generate(answers(), dir);
  var settings = JSON.parse(fs.readFileSync(path.join(dir, '.claude/settings.json'), 'utf8'));
  var pre = settings.hooks.PreToolUse;
  assert.strictEqual(pre.length, 1);
  assert.strictEqual(pre[0].matcher, 'Write|Edit|MultiEdit', 'every way Claude writes a file');
  assert.strictEqual(pre[0].hooks[0].type, 'command');
  assert.strictEqual(pre[0].hooks[0].command, 'node "$CLAUDE_PROJECT_DIR/ui/node_modules/@xeplr/ui-factory/bin/xeplr-factory.js" guard', 'the package\'s guard, from the app root wherever Claude was started');
  var uiPkg = JSON.parse(fs.readFileSync(path.join(dir, 'ui/package.json'), 'utf8'));
  assert.match(uiPkg.dependencies['@xeplr/ui-factory'], /^\^1\.(2[2-9]|[3-9]\d)\./, 'a ui-factory that has the guard and pages --check');
  var agent = fs.readFileSync(path.join(dir, '.claude/agents/ui-builder.md'), 'utf8');
  var front = /^---\n([\s\S]*?)\n---\n/.exec(agent);
  assert.ok(front, 'the agent starts with its frontmatter');
  assert.match(front[1], /^name: ui-builder$/m);
  assert.match(front[1], /^description: .*demo/m, 'names the app');
  assert.match(front[1], /^tools: /m);
  assert.doesNotMatch(agent, /__[A-Z]/, 'no token left');
  ['CLAUDE.md', 'ui/node_modules/@xeplr/ui-factory/README.md', 'AUTHORING.md', 'BUILDING.md', 'pages ui --check', 'validate'].forEach(function (s) { assert.ok(agent.indexOf(s) !== -1, 'the agent is told: ' + s); });
  assert.ok(result.written.indexOf(path.join('.claude', 'settings.json')) !== -1);
  var claude = fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8');
  assert.match(claude, /UI work goes to the `ui-builder` agent/);
  assert.match(claude, /\*\*The guard\*\*/);
});

test('the xeplr X by default, its logo going Home, and Home\'s places in order', function () {
  var dir = tmpdir();
  generate.generate(answers(), dir);
  var read = function (f) { return fs.readFileSync(path.join(dir, f), 'utf8'); };
  ['logo.png', 'logo-wide.png', 'favicon.png', 'apple-touch-icon.png'].forEach(function (f) {
    var bytes = fs.readFileSync(path.join(dir, 'ui', 'public', f));
    assert.equal(bytes.slice(0, 8).toString('hex'), '89504e470d0a1a0a', f + ' is copied as a PNG, byte for byte');
    assert.deepEqual(bytes, fs.readFileSync(path.join(__dirname, '..', 'templates', 'ui', 'public', f)), f + ' unchanged');
  });
  assert.ok(!fs.existsSync(path.join(dir, 'ui', 'public', 'logo.svg')), 'no sample logo left');
  assert.match(read('ui/index.html'), /<link rel="icon" type="image\/png" href="\/favicon.png" \/>/);
  assert.match(read('ui/src/App.jsx'), /logo="\/logo-wide.png"/, 'the lockup in the top bar');
  assert.match(read('ui/src/App.jsx'), /homePath="\/home"\s+onHome=\{\(\) => navigate\('\/home'\)\}/, 'the logo goes Home');
  assert.match(read('ui/src/menu.jsx'), /\{ key: 'Tasks', group: 'Records'/);
  assert.match(read('ui/src/menu.jsx'), /key, group: 'Records', icon: ICONS\.form/);
  var order = read('api/migrations-auth/0007_menu_order.sql');
  assert.match(order, /"sortOrder" = 10 WHERE name = 'Home'\s+AND "sortOrder" IS NULL/);
  assert.match(order, /"sortOrder" = 20 WHERE name = 'Tasks' AND "sortOrder" IS NULL/);
  assert.match(order, /"sortOrder" = 90 WHERE name = 'Flows' AND "sortOrder" IS NULL/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the app\'s own styles follow whichever theme a person picks: no fixed colours on buttons, focus or links', function () {
  var dir = tmpdir();
  generate.generate(answers(), dir);
  var css = fs.readFileSync(path.join(dir, 'ui/src/index.css'), 'utf8');
  assert.match(css, /\.app-btn \{[^}]*background: var\(--xeplr-accent,[^}]*color: var\(--xeplr-accent-text,/);
  assert.match(css, /outline: 2px solid var\(--xeplr-border-focus,/);
  assert.match(css, /\.main a:not\(\.app-btn\) \{ color: var\(--xeplr-accent\); \}/);
  assert.doesNotMatch(css.replace(/var\(--xeplr-[\w-]+, #[0-9a-f]+\)/gi, ''), /: *#6366f1/);
  assert.match(fs.readFileSync(path.join(dir, 'ui/package.json'), 'utf8'), /"@xeplr\/ui-account": "\^1\.15\.0"/);
});

test('Email templates: the store (its own database), its routes and permissions, the page and its designer, an example email', function () {
  var dir = tmpdir();
  generate.generate(answers(), dir);
  var read = function (f) { return fs.readFileSync(path.join(dir, f), 'utf8'); };
  assert.match(read('api/development.env'), /^EMAIL_DB_NAME=demo_email$/m);
  assert.match(read('api/development.env'), /^XEPLR_EMAIL_MIGRATIONS=\.\/migrations-email$/m);
  assert.match(read('api/production.env.example'), /^EMAIL_DB_NAME=demo_email$/m);
  assert.match(read('api/env.required.js'), /require\('@xeplr\/email'\)\.templatesRequiredEnv/);
  assert.match(read('api/setup.schema.js'), /'DB_JOBS', 'EMAIL_DB_NAME'\]/, 'asked with the other databases');
  assert.match(read('api/setup.schema.js'), /in order\.' \},\n    XEPLR_EMAIL_MIGRATIONS: \{ kind: 'derived'/, 'a setting of its own, filled by setup');
  assert.match(read('api/bin/www'), /initTemplates\(\{ connection: process\.env\.DEMO_CONNECTION, name: process\.env\.EMAIL_DB_NAME \}\)/);
  assert.match(read('api/app.js'), /'\/api\/email': require\('\.\/routes\/emailTemplates'\)\(memberGate\)/);
  assert.match(read('api/routes/emailTemplates.js'), /requireApi: requireApi/);
  assert.match(read('api/routes/emailTemplates.js'), /catalog: email\.templatesCatalog/);
  assert.match(read('api/migrations-email/app_email_0001_welcome.sql'), /'Welcome'/);
  assert.match(read('api/screens/index.js'), /email-template-list\.screen\.json/);
  assert.match(read('api/functions/index.js'), /email-template\.functions/);
  ['emailTemplateRows', 'emailTemplateOptions', 'copyEmailTemplate', 'removeEmailTemplate'].forEach(function (f) {
    assert.match(read('api/screens/email_template/email-template.functions.js'), new RegExp("name: '" + f + "'"));
  });
  assert.match(read('api/package.json'), /"@xeplr\/email": "\^1\.3\.0"/);
  assert.match(read('ui/src/App.jsx'), /path="\/email-templates\/:name" element=\{<EmailTemplate \/>\}/);
  var pages = JSON.parse(read('ui/pages.json'));
  assert.ok(pages.documents.some(function (p) { return p.path === '/email-templates' && p.screen === 'email_template_list'; }));
  assert.ok(pages.webOnly.some(function (p) { return p.path === '/email-templates/:name'; }), 'the designer is web only');
  assert.match(read('deploy/activate.sh'), /EMAIL_DB_NAME/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Home is tiles in groups, no side rail', function () {
  var dir = tmpdir();
  generate.generate(answers(), dir);
  var read = function (f) { return fs.readFileSync(path.join(dir, f), 'utf8'); };
  var home = JSON.parse(read('api/screens/home/home-board.screen.json'));
  assert.ok(home.nodes.some(function (n) { return n.type === 'tiles' && n.props.exclude.indexOf('Home') !== -1; }));
  assert.match(read('api/screens/index.js'), /home-board\.screen\.json/);
  assert.match(read('ui/src/pages/Home.jsx'), /loadScreen\('home_board'\)/);
  var pages = JSON.parse(read('ui/pages.json'));
  assert.ok(pages.documents.some(function (p) { return p.path === '/home' && p.screen === 'home_board'; }));
  assert.ok(!pages.webOnly.some(function (p) { return p.path === '/home'; }));
  assert.match(read('ui/src/index.css'), /--app-rail-width: 0px;/);
  assert.match(read('ui/package.json'), /"@xeplr\/ui-factory": "\^1\.41\.0"/);
  fs.rmSync(dir, { recursive: true, force: true });
});
