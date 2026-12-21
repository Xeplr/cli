// PostgreSQL and Redis on this computer: found, started, or installed.
//
// A new app needs both running before its first start: Postgres for its
// databases, Redis for sign-in sessions. Without this, the first sign of a
// missing one was `npm run setup` failing, or sign-in refusing to start.
//
// Only what is on THIS computer (localhost) is looked at. A database on
// another server is the person's to give in the questions that follow.
//
// What it will run, and only after asking:
//   macOS   Homebrew: brew install postgresql@16 / redis, brew services start
//   Linux   apt (Debian, Ubuntu): sudo apt-get install postgresql / redis-server,
//           systemctl enable --now; then the postgres user gets a generated
//           password, so the app can sign in over TCP (apt leaves it with none)
//   other   (Windows, dnf, no package manager) the commands are PRINTED, never
//           run: Redis has no Windows build, and dnf's Postgres needs its
//           login rules edited by hand.
// Piped answers (no terminal) never install anything: a script that runs
// `xeplr new` is not consenting to sudo. It says what is missing and goes on.
var net = require('net');
var os = require('os');
var crypto = require('crypto');
var { spawn, spawnSync } = require('child_process');

var PG_PORT = 5432;
var REDIS_PORT = 6379;

/** Something answers on host:port within timeoutMs. */
function reachable(port, options) {
  options = options || {};
  return new Promise(function (resolve) {
    var socket = net.connect({ host: options.host || '127.0.0.1', port: port });
    var done = function (ok) { socket.destroy(); resolve(ok); };
    socket.setTimeout(options.timeoutMs || 1500, function () { done(false); });
    socket.once('connect', function () { done(true); });
    socket.once('error', function () { done(false); });
  });
}

/** A command exists on PATH. */
function has(command) {
  var r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [command], { stdio: 'ignore' });
  return r.status === 0;
}

/**
 * How each service gets onto this computer: which manager, the commands to
 * run (each an argv list), and whether we may run them. Pure, for tests.
 *
 * @param env.platform  process.platform
 * @param env.has       (command) → boolean
 * @returns {{ manager, auto, postgres: string[][], redis: string[][] }}
 */
function planFor(env) {
  var p = env.platform;
  var on = env.has;
  if (p === 'darwin' && on('brew')) {
    return {
      manager: 'Homebrew', auto: true,
      postgres: [['brew', 'install', 'postgresql@16'], ['brew', 'services', 'start', 'postgresql@16']],
      redis: [['brew', 'install', 'redis'], ['brew', 'services', 'start', 'redis']]
    };
  }
  if (p === 'linux' && on('apt-get')) {
    return {
      manager: 'apt', auto: true,
      postgres: [['sudo', 'apt-get', 'update'], ['sudo', 'apt-get', 'install', '-y', 'postgresql'], ['sudo', 'systemctl', 'enable', '--now', 'postgresql']],
      redis: [['sudo', 'apt-get', 'install', '-y', 'redis-server'], ['sudo', 'systemctl', 'enable', '--now', 'redis-server']]
    };
  }
  if (p === 'linux' && on('dnf')) {
    return {
      manager: 'dnf', auto: false,
      postgres: [['sudo', 'dnf', 'install', '-y', 'postgresql-server'], ['sudo', 'postgresql-setup', '--initdb'], ['sudo', 'systemctl', 'enable', '--now', 'postgresql']],
      redis: [['sudo', 'dnf', 'install', '-y', 'redis'], ['sudo', 'systemctl', 'enable', '--now', 'redis']],
      note: 'Then allow password sign-in for 127.0.0.1 in pg_hba.conf (md5 or scram-sha-256) and give the postgres user a password.'
    };
  }
  if (p === 'win32') {
    return {
      manager: 'winget', auto: false,
      postgres: [['winget', 'install', '-e', '--id', 'PostgreSQL.PostgreSQL.16']],
      redis: [['docker', 'run', '-d', '--name', 'redis', '-p', '6379:6379', '--restart', 'unless-stopped', 'redis']],
      note: 'Redis has no Windows build: run it in Docker (above) or in WSL (sudo apt-get install redis-server).'
    };
  }
  if (p === 'darwin') {
    return { manager: null, auto: false, postgres: [], redis: [], note: 'Install Homebrew (https://brew.sh), then run xeplr new again — or install PostgreSQL and Redis your own way.' };
  }
  return { manager: null, auto: false, postgres: [], redis: [], note: 'Install PostgreSQL and Redis with your package manager and start them.' };
}

function shown(argv) { return argv.join(' '); }

/** Runs one command, its output on the terminal (sudo can ask for a password). */
function runCommand(argv, options) {
  options = options || {};
  return new Promise(function (resolve) {
    var child = spawn(argv[0], argv.slice(1), { stdio: options.input ? ['pipe', 'inherit', 'inherit'] : 'inherit' });
    child.on('error', function () { resolve(1); });
    child.on('exit', function (code) { resolve(code === null ? 1 : code); });
    if (options.input) child.stdin.end(options.input);
  });
}

async function waitFor(port, probe, tries, options) {
  for (var i = 0; i < (tries || 30); i++) {
    if (await probe(port)) return true;
    // Not unref()ed: this wait is what keeps the process alive (30 s at most).
    await new Promise(function (r) { setTimeout(r, options && options.stepMs !== undefined ? options.stepMs : 1000); });
  }
  return false;
}

/**
 * Checks both, and with the person's yes installs and starts what is missing.
 *
 * @param session       the prompt session (confirm, say)
 * @param options.interactive  a terminal is attached (else nothing installs)
 * @param options.platform, options.has, options.probe, options.run, options.username,
 *        options.secret  — for tests
 * @returns {Promise<{ postgres: 'running'|'installed'|'missing', redis: same,
 *          login?: { host, port, user, password } }>}
 *          login: the Postgres just installed — the questions need not ask.
 */
async function prepare(session, options) {
  options = options || {};
  var probe = options.probe || reachable;
  var run = options.run || runCommand;
  var plan = planFor({ platform: options.platform || process.platform, has: options.has || has });
  var state = {
    postgres: (await probe(PG_PORT)) ? 'running' : 'missing',
    redis: (await probe(REDIS_PORT)) ? 'running' : 'missing'
  };
  var missing = ['postgres', 'redis'].filter(function (s) { return state[s] === 'missing'; });
  if (!missing.length) return state;

  var names = { postgres: 'PostgreSQL', redis: 'Redis' };
  session.say('\n  ' + missing.map(function (s) { return names[s]; }).join(' and ') + (missing.length > 1 ? ' are' : ' is') +
    ' not running on this computer (' + missing.map(function (s) { return s === 'postgres' ? 'port ' + PG_PORT : 'port ' + REDIS_PORT; }).join(', ') + ').');

  var commands = [];
  missing.forEach(function (s) { commands = commands.concat(plan[s]); });
  if (!plan.auto || !options.interactive) {
    if (commands.length) session.say('  To install and start ' + (missing.length > 1 ? 'them' : 'it') + ':\n' + commands.map(function (c) { return '    ' + shown(c); }).join('\n'));
    if (plan.note) session.say('  ' + plan.note);
    if (plan.auto && !options.interactive) session.say('  (Not installed: answers are piped, so nothing is installed without a person to say yes.)');
    return state;
  }

  session.say('  With ' + plan.manager + ' this runs:\n' + commands.map(function (c) { return '    ' + shown(c); }).join('\n'));
  var go = await session.confirm('  Install and start ' + (missing.length > 1 ? 'them' : 'it') + ' now?', true);
  if (!go) {
    session.say('  Skipped. Start them before the app: npm run setup needs PostgreSQL, sign-in needs Redis.');
    return state;
  }

  for (var i = 0; i < missing.length; i++) {
    var service = missing[i];
    var port = service === 'postgres' ? PG_PORT : REDIS_PORT;
    var failed = null;
    for (var c = 0; c < plan[service].length && !failed; c++) {
      if (await run(plan[service][c]) !== 0) failed = plan[service][c];
    }
    if (failed) {
      session.say('  ✗ ' + names[service] + ': `' + shown(failed) + '` failed. Install it by hand, then run npm run setup.');
      continue;
    }
    if (!(await waitFor(port, probe, options.tries, options))) {
      session.say('  ✗ ' + names[service] + ' was installed but is not answering on port ' + port + ' yet.');
      continue;
    }
    state[service] = 'installed';
    session.say('  ✓ ' + names[service] + ' installed and running.');
  }

  if (state.postgres === 'installed') state.login = await loginFor(plan, run, options);
  return state;
}

/**
 * How the app signs in to the Postgres just installed.
 *   Homebrew: the superuser is this computer's user, no password (trust on localhost).
 *   apt: the postgres user has no password and TCP wants one — give it one, generated,
 *        sent on stdin (never on a command line, where `ps` shows it).
 */
async function loginFor(plan, run, options) {
  if (plan.manager === 'Homebrew') {
    return { host: 'localhost', port: PG_PORT, user: options.username || os.userInfo().username, password: '' };
  }
  var password = (options.secret || function () { return crypto.randomBytes(18).toString('hex'); })();
  var code = await run(['sudo', '-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-q'], { input: "ALTER USER postgres PASSWORD '" + password + "';\n" });
  if (code !== 0) return null;
  return { host: 'localhost', port: PG_PORT, user: 'postgres', password: password };
}

module.exports = { prepare: prepare, planFor: planFor, reachable: reachable, PG_PORT: PG_PORT, REDIS_PORT: REDIS_PORT };
