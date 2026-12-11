// THE DEPLOYER a generated app carries — deploy/bundle.sh, install.sh,
// activate.sh, logs.sh, the units, the nginx example, its README and the
// GitHub workflow. Files only: every script must parse, be executable, and
// have no template token left; the units keep the @@…@@ names install.sh
// fills on the server. A real deploy needs a server (systemd, sudo).
var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var generate = require('../lib/generate');

function app() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xeplr-cli-deploy-'));
  generate.generate({
    name: 'rental-desk', prefix: 'RENTAL_DESK',
    ports: { ui: 19200, auth: 19201, api: 19202 },
    databases: { auth: 'rd_auth', api: 'rd_api', workflow: 'rd_workflow', jobs: 'rd_jobs' },
    admin: { email: 'admin@rd.local', password: 'ChangeMe123' },
    secrets: { encryptionKey: 'k'.repeat(64), jwtSecret: 'j'.repeat(64) },
    connection: ''
  }, dir);
  return dir;
}

var SCRIPTS = ['bundle.sh', 'install.sh', 'activate.sh', 'logs.sh'];

test('every deploy script is written, executable, and parses', function () {
  var dir = app();
  SCRIPTS.forEach(function (name) {
    var file = path.join(dir, 'deploy', name);
    assert.ok(fs.existsSync(file), name + ' is generated');
    if (process.platform !== 'win32') {
      assert.ok(fs.statSync(file).mode & 0o100, name + ' is executable');
      var r = cp.spawnSync('bash', ['-n', file], { encoding: 'utf8' });
      if (r.error && r.error.code === 'ENOENT') return;   // no bash on this machine
      assert.strictEqual(r.status, 0, name + ' does not parse: ' + r.stderr);
    }
  });
});

test('the deploy files name this app, and leave no template token behind', function () {
  var dir = app();
  var files = SCRIPTS.map(function (s) { return 'deploy/' + s; })
    .concat(['deploy/api.service', 'deploy/auth.service', 'deploy/nginx.conf.example', 'deploy/README.md', '.github/workflows/deploy.yml']);
  files.forEach(function (rel) {
    var body = fs.readFileSync(path.join(dir, rel), 'utf8');
    assert.doesNotMatch(body, /__[A-Z][A-Z0-9_]*[A-Z0-9]__/, rel + ' has an unfilled token');
    assert.match(body, /rental-desk/, rel + ' names the app');
  });
  var activate = fs.readFileSync(path.join(dir, 'deploy/activate.sh'), 'utf8');
  assert.match(activate, /^APP="rental-desk"$/m);
  assert.match(activate, /^PORT_KEY="RENTAL_DESK_PORT"$/m);
  var nginx = fs.readFileSync(path.join(dir, 'deploy/nginx.conf.example'), 'utf8');
  assert.match(nginx, /root \/srv\/rental-desk\/current\/ui;/);
  assert.match(nginx, /location \/auth\/api\/ \{ proxy_pass http:\/\/127\.0\.0\.1:19201; \}/);
  assert.match(nginx, /location \/setup +\{ proxy_pass http:\/\/127\.0\.0\.1:19202; \}/);
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /^dist\/$/m, 'the bundles stay out of git');
});

test('the units are rendered on the server, per release and instance', function () {
  var dir = app();
  ['api', 'auth'].forEach(function (svc) {
    var unit = fs.readFileSync(path.join(dir, 'deploy', svc + '.service'), 'utf8');
    assert.match(unit, /^WorkingDirectory=@@BUNDLE_DIR@@\/api$/m);
    assert.match(unit, /^User=@@USER@@$/m);
    assert.match(unit, /^SyslogIdentifier=@@INSTANCE@@-/m);
  });
  var install = fs.readFileSync(path.join(dir, 'deploy/install.sh'), 'utf8');
  ['@@BUNDLE_DIR@@', '@@USER@@', '@@INSTANCE@@'].forEach(function (t) { assert.ok(install.indexOf(t) >= 0, 'install.sh fills ' + t); });
  assert.match(install, /npm ci --omit=dev/, 'installs exactly the lockfile');
});

test('activate.sh keeps the settings across releases and never fails a deploy on a setting', function () {
  var dir = app();
  var activate = fs.readFileSync(path.join(dir, 'deploy/activate.sh'), 'utf8');
  assert.match(activate, /ENV_SHARED="\$SHARED\/production\.env"/);
  assert.match(activate, /cp "\$HERE\/api\/production\.env\.example" "\$ENV_SHARED"/);
  assert.match(activate, /\/setup\/status/, 'health reads the setup status');
  assert.match(activate, /\/auth\/api\/me/, 'and asks sign-in');
  assert.match(activate, /rollback /, 'rolls back');
  assert.match(activate, /PREVIOUS_RUNNING/, 'never switches a running app into setup mode');
  // The app writes its settings there too, so a change outlives the release.
  var schema = fs.readFileSync(path.join(dir, 'api/setup.schema.js'), 'utf8');
  assert.match(schema, /alsoWrite: underActivate \? \[path\.join\(shared, 'production\.env'\)\] : \[\]/);
  assert.match(schema, /codeFile: path\.join\(underActivate \? shared : apiDir, 'SETUP_CODE'\)/);
  assert.match(fs.readFileSync(path.join(dir, 'api/routes/appSettings.js'), 'utf8'), /alsoWrite: opts\.envFile \? \[\] : cfg\.alsoWrite/);
});

test('the bundle carries no secret and installs from the lockfile', function () {
  var dir = app();
  var bundle = fs.readFileSync(path.join(dir, 'deploy/bundle.sh'), 'utf8');
  assert.match(bundle, /git ls-files -z --cached --others --exclude-standard -- api/, 'only what git would keep');
  assert.match(bundle, /-name SETUP_CODE -o -name FIRST_LOGIN/);
  assert.match(bundle, /api\/package-lock\.json/);
  var ignore = fs.readFileSync(path.join(dir, 'api/.gitignore'), 'utf8');
  ['production.env', 'SETUP_CODE', 'FIRST_LOGIN', 'node_modules/'].forEach(function (f) { assert.ok(ignore.indexOf(f) >= 0, 'api/.gitignore keeps out ' + f); });
});

test('the workflow: develop deploys the dev copy, main by button, secrets checked before copying', function () {
  var dir = app();
  var wf = fs.readFileSync(path.join(dir, '.github/workflows/deploy.yml'), 'utf8');
  assert.match(wf, /branches: \[develop\]/);
  assert.match(wf, /workflow_dispatch:/);
  assert.match(wf, /instance=rental-desk-dev/);
  assert.match(wf, /DEPLOY_ROOT=\/srv\/rental-desk-dev; else DEPLOY_ROOT=\/srv\/rental-desk; fi/, 'the folder defaults by copy');
  ['DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_SSH_KEY'].forEach(function (s) { assert.match(wf, new RegExp('secrets\\.' + s)); });
  assert.match(wf, /\.\/deploy\/bundle\.sh/);
  assert.match(wf, /activate\.sh' --instance/);
  ['README.md', 'CLAUDE.md', 'api/README.md'].forEach(function (doc) {
    assert.match(fs.readFileSync(path.join(dir, doc), 'utf8'), /deploy\//, doc + ' points at deploy/');
  });
});

test('nothing to fetch from the server: the code is in the run summary, the password is chosen', function () {
  var dir = app();
  var wf = fs.readFileSync(path.join(dir, '.github/workflows/deploy.yml'), 'utf8');
  assert.match(wf, /cat '\$DEPLOY_ROOT\/shared\/SETUP_CODE'/, 'the deploy reads the code');
  assert.match(wf, />> "\$GITHUB_STEP_SUMMARY"/, 'into the summary');
  assert.doesNotMatch(wf, /echo "\$code"|echo \$code/, 'never into the log');
  assert.match(wf, /vars\.APP_URL/);
  var schema = fs.readFileSync(path.join(dir, 'api/setup.schema.js'), 'utf8');
  assert.match(schema, /AUTH_SUPER_ADMIN_PASSWORD: \{ secret: true, label: 'Super Admin password'/, 'asked on the page');
  assert.doesNotMatch(schema, /generate: 'password'|FIRST_LOGIN/, 'never generated into a file');
});

test('ports: the repository variables win, else the env file keeps its own, else the generated port', function () {
  var dir = app();
  var wf = fs.readFileSync(path.join(dir, '.github/workflows/deploy.yml'), 'utf8');
  // One set of names; each copy's values come from its GitHub environment.
  assert.match(wf, /^    environment: \$\{\{ needs\.bundle\.outputs\.target \}\}$/m, 'the deploy job runs in production or dev');
  assert.match(wf, /API_PORT: \$\{\{ vars\.API_PORT \}\}/);
  assert.match(wf, /AUTH_PORT: \$\{\{ vars\.AUTH_PORT \}\}/);
  assert.doesNotMatch(wf, /_DEV_PORT|APP_DEV_URL|DEPLOY_DEV_ROOT/, 'no per-copy names');
  assert.match(wf, /a port is a number from 1 to 65535/, 'checked before anything is copied');
  // The bundle job has no environment, so it cannot read one's secrets: checked in the deploy job.
  var bundleJob = wf.slice(wf.indexOf('  bundle:'), wf.indexOf('  deploy:'));
  assert.doesNotMatch(bundleJob, /secrets\.|vars\.(API|AUTH)_PORT/);
  assert.match(wf, /\$\{API_PORT:\+ --api-port '\$API_PORT'\}\$\{AUTH_PORT:\+ --auth-port '\$AUTH_PORT'\}/, 'passed only when set');
  assert.match(wf, /activate\.sh' --instance '\$INSTANCE'\$PORTS/);

  var activate = fs.readFileSync(path.join(dir, 'deploy/activate.sh'), 'utf8');
  assert.match(activate, /--api-port\) GIVEN_API_PORT=/);
  assert.match(activate, /--auth-port\) GIVEN_AUTH_PORT=/);
  assert.match(activate, /set_port "\$PORT_KEY" "\$GIVEN_API_PORT"/);
  assert.match(activate, /set_port AUTH_PORT "\$GIVEN_AUTH_PORT"/);
  assert.match(activate, /\(kept\)/, 'unset: the file keeps its own');
  assert.match(activate, /dflt="\$\(\(dflt \+ 10\)\)"/, 'a second instance, 10 above');
  assert.match(activate, /setenv "\$ENV_SHARED" AUTH_URL "\$AUTH_URL_WANT"/, 'AUTH_URL follows AUTH_PORT');
  assert.match(activate, /production\.env\.before-deploy" "\$ENV_SHARED"/, 'a roll back restores the file');
  assert.match(activate, /setenv "\$ENV_SHARED" UPLOAD_DIR "\$SHARED\/uploads"/, 'uploads outlive the release');

  var ci = fs.readFileSync(path.join(dir, '.github/workflows/ci.yml'), 'utf8');
  assert.doesNotMatch(ci, /__[A-Z][A-Z0-9_]*[A-Z0-9]__/);
  assert.match(ci, /npm audit --prefix api --audit-level=low/);
  assert.match(ci, /xeplr-factory pages ui --check/);
});

