// SETTINGS NEVER FAIL A DEPLOY — what a generated app carries for it: the
// schema, setup mode in bin/www, the sign-in service waiting and restarting,
// the App settings route behind a Super Admin-only system API, its audit
// table, the page in the UI, and the systemd units. Files only; the real boot
// is test/boot.test.js.
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var generate = require('../lib/generate');

function app(extra) {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xeplr-cli-settings-'));
  generate.generate(Object.assign({
    name: 'demo', prefix: 'DEMO',
    ports: { ui: 19200, auth: 19201, api: 19202 },
    databases: { auth: 'demo_auth', api: 'demo_api', workflow: 'demo_workflow', jobs: 'demo_jobs' },
    admin: { email: 'admin@demo.local', password: 'ChangeMe123' },
    secrets: { encryptionKey: 'k'.repeat(64), jwtSecret: 'j'.repeat(64) },
    connection: ''
  }, extra || {}), dir);
  var read = function (rel) { return fs.readFileSync(path.join(dir, rel), 'utf8'); };
  read.dir = dir;
  return read;
}

test('the API boots into setup mode instead of exiting on a missing setting', function () {
  var read = app();
  var www = read('api/bin/www');
  assert.match(www, /require\('\.\.\/setup\.schema\.js'\)\.config/);
  assert.match(www, /checkEnv\(require\('\.\.\/env\.required\.js'\), \{ appName: 'api', setup: setupConfig\.schema \}\)/);
  assert.match(www, /setup\.verify\(/, 'a set-but-unreadable login is setup mode too');
  assert.match(www, /require\('\.\.\/app'\)\.setupMode\(setupConfig, invalid\)/);
  assert.match(www, /ensureDatabaseFor\(resolved, process\.env\.DB_API\)/);
  assert.doesNotMatch(www, /No database connection/, 'no exit on a blank connection any more');
  var schema = read('api/setup.schema.js');
  assert.match(schema, /CONNECTIONS = \['DEMO_CONNECTION', 'AUTH_DB_CONNECTION_INFO_ENCRYPTED'\]/);
  assert.match(schema, /DEMO_PORT: \{ label: 'API port'/);
  assert.match(schema, /return 'demo:';/);
  assert.match(schema, /where: 'database'/);
  assert.match(schema, /XEPLR_DATA_DIR: \{ where: 'path'/);
  assert.match(schema, /lists\.email = SMTP/);
  assert.doesNotMatch(schema, /process\.env\.[A-Z_]+ \|\|/, 'nothing defaulted from process.env');
  var appJs = read('api/app.js');
  assert.match(appJs, /setup: opts\.setup,/);
  assert.match(appJs, /'\/api\/app-settings': appSettings\(opts\.setup\)/);
});

test('the sign-in service waits for setup and restarts on a changed setting', function () {
  var read = app();
  var auth = read('api/bin/auth.js');
  assert.match(auth, /setup\.waitForSetup\(setupConfig\.schema, process\.env/);
  assert.match(auth, /setup\.restartOnChange\(\{ envFile: setupConfig\.envFile, schema: setupConfig\.schema, appName: 'auth' \}\)/);
  assert.match(auth, /ensureDatabaseFor\(process\.env\.AUTH_DB_CONNECTION_INFO_ENCRYPTED, process\.env\.AUTH_DB_NAME\)/);
  var pkg = JSON.parse(read('api/package.json'));
  assert.equal(pkg.scripts['start-auth'], 'node ./bin/auth.js');
  assert.ok(pkg.dependencies['@xeplr/setup'], '@xeplr/setup is a dependency');
  assert.match(pkg.dependencies['@xeplr/base-apis'], /^\^3\.([3-9]|\d\d)\./, 'route catalogs need base-apis 3.3');
  assert.match(read('api/.gitignore'), /SETUP_CODE\nFIRST_LOGIN/);
});

test('App settings: Super Admin only, a system API with its menu row, audited, mounted in the UI', function () {
  var read = app();
  var route = read('api/routes/appSettings.js');
  var mig = read('api/migrations-auth/0006_app_settings.sql');
  var API = { view: 'View app settings', check: 'Check app settings', save: 'Save app settings' };
  Object.keys(API).forEach(function (k) {
    assert.ok(route.indexOf("'" + API[k] + "'") > -1, 'route checks ' + API[k]);
    assert.ok(mig.indexOf("('" + API[k] + "', 'settings:app')") > -1, API[k] + ' has its apis row');
  });
  assert.match(route, /requireApi\(API\.save\), access\.superAdminOnly, handler/);
  assert.match(route, /knex\('settings_audit'\)\.insert/);
  assert.match(mig, /'system', true, false, true/);
  assert.match(mig, /r\.name = 'Super Admin'/);
  assert.doesNotMatch(mig, /CompanyAdmin/, 'a company admin never reaches the install\'s settings');
  assert.match(mig, /WHERE NOT EXISTS \(SELECT 1 FROM "menus" WHERE name = 'App settings'\)/);
  assert.match(read('api/migrations/0002_settings_audit.sql'), /CREATE TABLE IF NOT EXISTS "settings_audit"/);

  var appJsx = read('ui/src/App.jsx');
  assert.match(appJsx, /\{ key: 'App settings', path: '\/settings\/app' \}/);
  assert.match(appJsx, /<AppSettingsPage base="\/api\/app-settings" fetch=\{authFetch\} statusUrl="\/setup\/status" \/>/);
  assert.match(read('ui/src/menu.js'), /'App settings'/);
  assert.match(read('ui/vite.config.js'), /'\/setup',/);
  assert.ok(JSON.parse(read('ui/package.json')).dependencies['@xeplr/ui-setup']);
  var pages = JSON.parse(read('ui/pages.json'));
  assert.ok(pages.webOnly.some(function (p) { return p.path === '/settings/app' && p.menu === 'App settings' && p.reason; }));
});

test('deploy units restart the services, which is how a saved setting takes effect', function () {
  var read = app();
  ['api', 'auth'].forEach(function (svc) {
    var unit = read('deploy/' + svc + '.service');
    assert.match(unit, /^Restart=always$/m);
    assert.match(unit, /^Environment=NODE_ENV=production$/m);
    // Rendered by deploy/activate.sh with the release, its user and its Node.
    assert.match(unit, new RegExp('ExecStart=@NODE@ bin/' + (svc === 'api' ? 'www' : 'auth\\.js')));
    assert.match(unit, /^WorkingDirectory=@RELEASE@\/api$/m);
    assert.match(unit, /demo-/);
  });
  ['README.md', 'api/README.md', 'ui/README.md', 'CLAUDE.md', 'BUILDING.md'].forEach(function (doc) {
    assert.match(read(doc), /App settings/, doc + ' documents App settings');
  });
  assert.match(read('README.md'), /SETUP_CODE/);
});

test('Connections: one store for every app (@xeplr/connections) — migrated, mounted with its catalog, used by flows and jobs, a page in Settings', function () {
  var read = app();
  var www = read('api/bin/www');
  assert.match(www, /extDir: \[require\('@xeplr\/connections'\)\.migrationsDir, path\.join\(__dirname, '\.\.', 'migrations'\)\]/, 'its table before the app\'s own migrations');
  assert.match(www, /require\('@xeplr\/connections'\)\.configure\(\);/);
  var wf = read('api/workflow.js');
  assert.equal((wf.match(/resolveConnection: resolveConnection,/g) || []).length, 2, 'jobs and the workflow engine both resolve saved connections');
  var appJs = read('api/app.js');
  assert.match(appJs, /'\/api\/connections': \{\s*router: \[memberGate, require\('@xeplr\/connections'\)\.router\(\{ requireApi: require\('@xeplr\/base-apis'\)\.requireApi \}\)\],\s*catalog: require\('@xeplr\/connections'\)\.catalog/);
  assert.match(read('api/env.required.js'), /\.\.\.require\('@xeplr\/connections'\)\.requiredEnv/);
  ['api/development.env', 'api/production.env.example', 'api/setup.schema.js'].forEach(function (f) {
    assert.match(read(f), /\.\/node_modules\/@xeplr\/connections\/migrations-auth/, f + ' loads its permissions');
  });
  assert.ok(JSON.parse(read('api/package.json')).dependencies['@xeplr/connections']);

  var appJsx = read('ui/src/App.jsx');
  assert.match(appJsx, /\{ key: 'Connections', path: '\/settings\/connections' \}/);
  assert.match(appJsx, /<Route path="\/settings\/connections" element=\{<Connections \/>\} \/>/);
  assert.match(read('ui/src/pages/Connections.jsx'), /createConnectionsApi\(\{ fetch: authFetch, base: '\/api\/connections' \}\)/);
  // The menu key is the menus row's name in @xeplr/connections' migrations-auth: exactly 'Connections'.
  assert.match(read('ui/src/menu.js'), /'Connections',/);
  assert.ok(JSON.parse(read('ui/package.json')).dependencies['@xeplr/ui-connections']);
  var pages = JSON.parse(read('ui/pages.json'));
  assert.ok(pages.webOnly.some(function (p) { return p.path === '/settings/connections' && p.menu === 'Connections' && p.reason; }));
});

test('every generated app has the deployer: Deploy workflow, release script, activate.sh', function () {
  var read = app();
  var deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /^on:\n  workflow_dispatch:/m, 'deploy is run by hand');
  ['DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_SSH_KEY'].forEach(function (s) { assert.match(deploy, new RegExp('secrets\\.' + s)); });
  // The ports: from the API_PORT / AUTH_PORT variables when set, passed only then.
  assert.match(deploy, /API_PORT: \$\{\{ vars\.API_PORT \}\}/);
  assert.match(deploy, /AUTH_PORT: \$\{\{ vars\.AUTH_PORT \}\}/);
  assert.match(deploy, /--api-port \$API_PORT/);
  assert.match(deploy, /--auth-port \$AUTH_PORT/);
  assert.match(deploy, /default 19201/, 'the default sign-in port is the generated one');
  assert.match(read('.github/workflows/ci.yml'), /pages ui --check/);
  // …and with no variable the default is the generated port, from the example env.
  var example = read('api/production.env.example');
  assert.match(example, /^DEMO_PORT=19202$/m);
  assert.match(example, /^AUTH_PORT=19201$/m);
  var activate = read('deploy/activate.sh');
  assert.match(activate, /^APP="demo"$/m);
  assert.match(activate, /^API_PORT_KEY="DEMO_PORT"$/m);
  assert.match(activate, /--api-port\)/);
  assert.match(read('deploy/env.cjs'), /var API_PORT_KEY = 'DEMO_PORT';/);
  assert.match(read('.gitignore'), /^dist\/$/m);
  assert.match(read('deploy/nginx.conf.example'), /root \/data\/demo\/current\/ui;/);
  assert.match(read('scripts/bundle.sh'), /git archive --format=tar HEAD api deploy/);
});

test('the deployer\'s scripts are executable and parse', function () {
  var dir = app().dir;
  var cp = require('child_process');
  ['scripts/bundle.sh', 'deploy/activate.sh'].forEach(function (f) {
    var file = path.join(dir, f);
    if (process.platform !== 'win32') assert.ok(fs.statSync(file).mode & 0o100, f + ' is executable');
    cp.execFileSync('bash', ['-n', file]);
  });
  cp.execFileSync(process.execPath, ['--check', path.join(dir, 'deploy/env.cjs')]);
});
