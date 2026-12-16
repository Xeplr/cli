// A GENERATED APP, BOOTED FOR REAL: npm install, then its API with no
// settings (setup mode: the page, the code, 503 elsewhere), the setup page
// filled in over HTTP (exit 75, the env file complete), the API again (its
// database made and migrated), the sign-in service, a Super Admin sign-in,
// and App settings: read, a change saved and audited, both services exiting 75.
//
// Real Postgres and Redis, and the network for npm install — so it runs only
// when asked:  XEPLR_CLI_BOOT=1 PG_USER=vikasbhandari npm test
// Every database it makes has its own random name and is dropped at the end.
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');
var cp = require('child_process');
var generate = require('../lib/generate');

var ON = process.env.XEPLR_CLI_BOOT === '1';
var PG = { host: process.env.PG_HOST || 'localhost', port: process.env.PG_PORT || '5432', user: process.env.PG_USER || os.userInfo().username, password: process.env.PG_PASSWORD || '' };

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function until(what, fn, ms) {
  var end = Date.now() + (ms || 60000);
  var last;
  while (Date.now() < end) {
    try { var v = await fn(); if (v) return v; } catch (err) { last = err; }
    await sleep(300);
  }
  throw new Error('timed out waiting for ' + what + (last ? ': ' + last.message : ''));
}

function start(apiDir, file, logs) {
  var child = cp.spawn(process.execPath, [file], { cwd: apiDir, env: Object.assign({}, process.env, { NODE_ENV: 'production' }), stdio: ['ignore', 'pipe', 'pipe'] });
  child.out = '';
  child.stdout.on('data', function (d) { child.out += d; });
  child.stderr.on('data', function (d) { child.out += d; });
  child.exited = new Promise(function (r) { child.on('exit', function (code) { r(code); }); });
  logs.push(child);
  return child;
}

async function json(url, opts) {
  var res = await fetch(url, opts);
  var text = await res.text();
  var body; try { body = JSON.parse(text); } catch (_) { body = text; }
  return { status: res.status, body: body };
}

function post(url, body, token) {
  var headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  return json(url, { method: 'POST', headers: headers, body: JSON.stringify(body) });
}

test('a generated app: setup mode → setup page → running app → Connections → App settings', { skip: !ON && 'set XEPLR_CLI_BOOT=1 (needs npm, Postgres, Redis)', timeout: 600000 }, async function () {
  var tag = 'xcb_' + crypto.randomBytes(3).toString('hex');
  var base = 30000 + Math.floor(Math.random() * 20000);
  var ports = { ui: base, auth: base + 1, api: base + 2 };
  var dbs = { auth: tag + '_auth', api: tag + '_api', workflow: tag + '_workflow', jobs: tag + '_jobs', email: tag + '_email' };
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xeplr-cli-boot-'));
  generate.generate({
    name: tag, prefix: tag.toUpperCase(), ports: ports, databases: dbs,
    admin: { email: 'admin@' + tag + '.local', password: 'unused' },
    secrets: { encryptionKey: 'k'.repeat(64), jwtSecret: 'j'.repeat(64) }, connection: ''
  }, dir);
  var apiDir = path.join(dir, 'api');
  cp.execSync('npm install --omit=dev --no-audit --no-fund --loglevel=error', { cwd: apiDir, stdio: 'inherit' });

  var envFile = path.join(apiDir, 'production.env');
  var P = tag.toUpperCase();
  // What a person leaves on a new server: the port, nothing else.
  fs.writeFileSync(envFile, P + '_PORT=' + ports.api + '\n');
  var procs = [];
  var api = 'http://127.0.0.1:' + ports.api;
  var pg = require(require.resolve('pg', { paths: [apiDir] }));
  try {
    // ── 1. setup mode ──
    var a1 = start(apiDir, 'bin/www', procs);
    await until('setup mode', function () { return /SETUP MODE/.test(a1.out); });
    var page = await fetch(api + '/setup');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<html/i);
    assert.equal((await json(api + '/api/app-settings')).status, 503, 'nothing else answers');
    var st = await json(api + '/setup/status');
    assert.equal(st.body.mode, 'setup');
    assert.ok(st.body.core.indexOf('DB_HOST') > -1 || st.body.core.length > 0);
    var code = fs.readFileSync(path.join(apiDir, 'SETUP_CODE'), 'utf8').trim();
    assert.ok(a1.out.indexOf(code) === -1, 'the code is never printed');
    var unlocked = await post(api + '/setup/unlock', { code: code });
    assert.equal(unlocked.status, 200, JSON.stringify(unlocked.body));
    var asked = unlocked.body.fields.map(function (f) { return f.name; });
    var answers = {
      DB_HOST: PG.host, DB_PORT: PG.port, DB_USER: PG.user, DB_PASSWORD: PG.password,
      DB_API: dbs.api, AUTH_DB_NAME: dbs.auth, DB_WORKFLOW: dbs.workflow, DB_JOBS: dbs.jobs, EMAIL_DB_NAME: dbs.email,
      XEPLR_DATA_DIR: path.join(apiDir, 'data'), AUTH_SUPER_ADMIN_EMAIL: 'admin@' + tag + '.local',
      AUTH_SUPER_ADMIN_PASSWORD: 'Chosen-on-the-page-1',
      SERVER_NAME: tag + '.local', AUTH_PORT: String(ports.auth)
    };
    var values = {};
    asked.forEach(function (n) { if (n in answers) values[n] = answers[n]; });
    var saved = await post(api + '/setup/save', { code: code, values: values });
    assert.equal(saved.status, 200, JSON.stringify(saved.body) + '\nasked: ' + asked.join(', '));
    assert.equal(await a1.exited, 75, 'exit 75: the service manager restarts it as the app');
    var env = fs.readFileSync(envFile, 'utf8');
    ['ENCRYPTION_KEY', 'AUTH_JWT_SECRET', P + '_CONNECTION', 'AUTH_DB_CONNECTION_INFO_ENCRYPTED', 'AUTH_URL', 'AUTH_RESET_URL', 'REDIS_PREFIX', 'XEPLR_AUTH_MIGRATIONS'].forEach(function (n) {
      assert.match(env, new RegExp('^' + n + '=.+', 'm'), n + ' was worked out');
    });
    assert.ok(!fs.existsSync(path.join(apiDir, 'SETUP_CODE')), 'the code is gone');
    // The password was chosen on the page: nothing to read off the server.
    assert.ok(asked.indexOf('AUTH_SUPER_ADMIN_PASSWORD') > -1, 'the setup page asks for the password');
    var password = answers.AUTH_SUPER_ADMIN_PASSWORD;

    // ── 2. the running app ──
    var a2 = start(apiDir, 'bin/www', procs);
    var au = start(apiDir, 'bin/auth.js', procs);
    await until('the API', async function () { return (await fetch(api + '/health')).status === 200; }, 120000).catch(function (e) { throw new Error(e.message + '\n' + a2.out); });
    assert.equal((await json(api + '/setup/status')).body.mode, 'running');
    assert.equal((await json(api + '/api/app-settings')).status, 401, 'signed in only');
    var authUrl = 'http://127.0.0.1:' + ports.auth;
    var login = await until('sign-in', async function () {
      var r = await post(authUrl + '/auth/api/login', { email: 'admin@' + tag + '.local', password: password });
      return r.status === 200 ? r : null;
    }, 120000).catch(function (e) { throw new Error(e.message + '\n' + au.out); });
    var b = login.body || {};
    var token = b.accessToken || (b.data && b.data.accessToken) || (b.dataArray && b.dataArray[0] && b.dataArray[0].accessToken);
    assert.ok(token, 'a token: ' + JSON.stringify(b).slice(0, 300));

    var view = await json(api + '/api/app-settings', { headers: { authorization: 'Bearer ' + token } });
    assert.equal(view.status, 200, JSON.stringify(view.body));
    assert.deepEqual(view.body.groups.map(function (g) { return g.key; }), ['core', 'email']);
    var key = view.body.settings.find(function (s) { return s.name === 'ENCRYPTION_KEY'; });
    assert.equal(key.editable, false);
    assert.ok(!('value' in key), 'a secret has no value on the screen');
    // Settings → Connections: the Super Admin is granted it by @xeplr/connections'
    // migrations-auth (loaded by XEPLR_AUTH_MIGRATIONS), the table is migrated,
    // and a Google Sheets key is saved sealed — never sent back.
    var auth = { headers: { authorization: 'Bearer ' + token } };
    var types = await json(api + '/api/connections/types', auth);
    assert.equal(types.status, 200, JSON.stringify(types.body));
    assert.ok(types.body.dataArray.some(function (t) { return t.name === 'google_sheets' && t.label === 'Google Sheets'; }));
    var pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    var keyFile = { type: 'service_account', client_email: 'reader@' + tag + '.iam.gserviceaccount.com', private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) };
    var added = await post(api + '/api/connections', { label: 'Sales sheets', connectionType: 'google_sheets', values: { key: JSON.stringify(keyFile) } }, token);
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.equal(added.body.hint, 'Share each sheet with ' + keyFile.client_email + ' (Viewer is enough).');
    var one = await json(api + '/api/connections/' + added.body.id, auth);
    assert.deepEqual(one.body.secretsSet, ['key']);
    assert.ok(JSON.stringify(one.body).indexOf('PRIVATE KEY') === -1, 'the key never comes back');

    // EMAIL TEMPLATES: the store made and migrated at boot, the example email
    // there, through the routes the page uses (each with its own permission)
    // and the list's own function; a copy made from it with its row button.
    var mails = await json(api + '/api/email/email-templates', auth);
    assert.equal(mails.status, 200, JSON.stringify(mails.body));
    assert.deepEqual(mails.body.dataArray.map(function (t) { return t.name; }), ['Welcome']);
    var listed = await json(api + '/api/factory/rows/email_template_list', auth);
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    var welcome = listed.body.dataArray[0].rows.find(function (r) { return r.name === 'Welcome'; });
    assert.equal(welcome.link, '/email-templates/Welcome');
    var copied = await post(api + '/api/factory/buttons/email_template_list/copyEmail', { id: welcome.id, values: { newName: 'Order shipped' } }, token);
    assert.equal(copied.status, 200, JSON.stringify(copied.body));
    var after = await json(api + '/api/email/email-templates', auth);
    assert.deepEqual(after.body.dataArray.map(function (t) { return t.name; }).sort(), ['Order shipped', 'Welcome']);
    // HOME: its tiles screen published at boot.
    var home = await json(api + '/api/factory/screens/home_board', auth);
    assert.equal(home.status, 200, JSON.stringify(home.body).slice(0, 300));

    var check = await post(api + '/api/app-settings/check', { values: { SMTP_FROM: 'nope@example.com' } }, token);
    assert.equal(check.status, 200);
    assert.ok(check.body.problems.length, 'the example address is refused');
    var change = await post(api + '/api/app-settings', { values: { SMTP_HOST: 'mail.' + tag + '.local' } }, token);
    assert.equal(change.status, 200, JSON.stringify(change.body));
    assert.equal(await a2.exited, 75, 'the API restarts into it');
    assert.equal(await au.exited, 75, 'the sign-in service restarts too');
    assert.match(fs.readFileSync(envFile, 'utf8'), new RegExp('^SMTP_HOST=mail\\.' + tag + '\\.local$', 'm'));

    var c = new pg.Client({ host: PG.host, port: Number(PG.port), user: PG.user, password: PG.password, database: dbs.api });
    await c.connect();
    var rows = (await c.query('SELECT "userEmail", names FROM settings_audit')).rows;
    await c.end();
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0].names, ['SMTP_HOST']);
    assert.equal(rows[0].userEmail, 'admin@' + tag + '.local');
  } finally {
    procs.forEach(function (p) { if (p.exitCode === null) p.kill('SIGKILL'); });
    await sleep(500);
    var admin = new pg.Client({ host: PG.host, port: Number(PG.port), user: PG.user, password: PG.password, database: 'postgres' });
    await admin.connect();
    for (var k of Object.keys(dbs)) await admin.query('DROP DATABASE IF EXISTS "' + dbs[k] + '" WITH (FORCE)');
    await admin.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
