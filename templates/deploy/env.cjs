#!/usr/bin/env node
//
// THE ENV FILE WORK activate.sh NEEDS, done with this app's own @xeplr/setup
// (api/node_modules), so the deploy fills the file exactly as the setup page
// would.
//
//   node env.cjs get     <env file> <NAME>
//   node env.cjs ports   <env file> <example> [api port] [auth port]
//   node env.cjs prepare <env file> <api dir>
//
// ports    THE PORTS COME FROM THE DEPLOY, OR STAY AS THEY ARE, OR TAKE THE
//          DEFAULT. A port given (the Deploy workflow's API_PORT / AUTH_PORT
//          variables) is written into the file. Not given: the file's own
//          value is kept (somebody may have changed it on purpose). The file
//          has none: the default — the port this app was generated with, as
//          api/production.env.example says. AUTH_URL follows AUTH_PORT: it
//          is where this server reaches the sign-in service.
//
// prepare  what can be generated or worked out (keys, the first Super Admin
//          password → FIRST_LOGIN beside the file, the encrypted database
//          login, the email links) written into the file where empty — the
//          same prepare() the setup page runs. LOG_DIR and UPLOAD_DIR (sign-
//          in's profile pictures), when empty or relative, become logs/ and
//          uploads/ beside the file: a relative one would be inside a
//          release, and gone with it. Exits 3 naming what only a
//          person knows: the API then asks for it on its setup page.
//
// Never prints a value that is a secret: names only.

var fs = require('fs');
var path = require('path');
var Module = require('module');

var API_PORT_KEY = '__PREFIX___PORT';

function fromApi(apiDir) {
  return Module.createRequire(path.join(path.resolve(apiDir), 'package.json'));
}

// The release's api/ is two levels below the bundle root, beside this file's deploy/.
var HERE_API = path.join(__dirname, '..', 'api');
var setup = fromApi(HERE_API)('@xeplr/setup');

function values(file) {
  return fs.existsSync(file) ? setup.envFile.readEnv(file).values : {};
}

function portOf(given, label) {
  var n = Number(given);
  if (!/^\d+$/.test(String(given)) || n < 1 || n > 65535) {
    console.error('env: ' + label + ' "' + given + '" is not a port (1–65535)');
    process.exit(2);
  }
  return String(n);
}

function ports(file, example, apiGiven, authGiven) {
  var have = values(file);
  var dflt = values(example);
  var set = {};
  [[API_PORT_KEY, apiGiven, 'API_PORT'], ['AUTH_PORT', authGiven, 'AUTH_PORT']].forEach(function(p) {
    var key = p[0], given = p[1], variable = p[2];
    var want, why;
    if (given) { want = portOf(given, variable); why = 'from the ' + variable + ' variable'; }
    else if (have[key]) { want = have[key]; why = have[key] === dflt[key] ? 'the default' : 'kept'; }
    else if (dflt[key]) { want = dflt[key]; why = 'the default'; }
    else { console.error('env: no ' + key + ' given, none in ' + file + ' and none in ' + example); process.exit(2); }
    if (want !== have[key]) set[key] = want;
    console.log('  ' + key + '=' + want + ' (' + why + ')');
  });
  var authPort = set.AUTH_PORT || have.AUTH_PORT;
  var authUrl = 'http://127.0.0.1:' + authPort;
  if (have.AUTH_URL !== authUrl) set.AUTH_URL = authUrl;
  if (set[API_PORT_KEY] && set[API_PORT_KEY] === authPort) { console.error('env: the API and sign-in cannot share port ' + authPort); process.exit(2); }
  if (Object.keys(set).length) setup.envFile.setValues(file, set);
}

async function prepare(file, apiDir) {
  var cfg = fromApi(apiDir)(path.join(path.resolve(apiDir), 'setup.schema.js'))
    .config(path.resolve(apiDir), Object.assign({}, process.env, values(file), { NODE_ENV: 'production' }));
  // Folders that would otherwise be relative — inside one release, or beside
  // them — and gone at the next switch: the app's logs, and sign-in's
  // profile pictures (@xeplr/auth reads UPLOAD_DIR, else ./uploads).
  [['LOG_DIR', 'logs'], ['UPLOAD_DIR', 'uploads']].forEach(function(pair) {
    var now = values(file)[pair[0]];
    if (now && path.isAbsolute(now)) return;
    var dir = path.join(path.dirname(path.resolve(file)), pair[1]);
    fs.mkdirSync(dir, { recursive: true });
    var set = {}; set[pair[0]] = dir;
    setup.envFile.setValues(file, set);
    console.log('  ' + pair[0] + ' -> ' + dir);
  });
  var out = await setup.prepare(file, cfg.schema);
  (out.filled || []).forEach(function(f) { console.log('  filled in ' + f); });
  fs.chmodSync(file, 0o600);
  var needed = (out.needed && out.needed.core) || [];
  if (needed.length) {
    console.log('\n  Asked on the setup page (only a person knows these):');
    needed.forEach(function(n) {
      var s = cfg.schema.settings ? cfg.schema.settings.find(function(x) { return x.name === n; }) : null;
      console.log('    - ' + n + (s && s.label ? ' (' + s.label + ')' : ''));
    });
    process.exit(3);
  }
}

var args = process.argv.slice(2);
var cmd = args[0];
if (cmd === 'get') {
  process.stdout.write(values(args[1])[args[2]] || '');
} else if (cmd === 'ports') {
  ports(args[1], args[2], args[3], args[4]);
} else if (cmd === 'prepare') {
  prepare(args[1], args[2]).catch(function(err) { console.error('env: ' + err.message); process.exit(1); });
} else {
  console.error('usage: env.cjs get|ports|prepare …');
  process.exit(2);
}
