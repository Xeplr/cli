// lib/services: PostgreSQL and Redis on this computer — found, or installed and
// started with a yes. Nothing here installs anything: the commands go to a
// stand-in runner, the ports to a stand-in probe (and one real socket test).
var test = require('node:test');
var assert = require('node:assert');
var net = require('net');
var { PassThrough } = require('stream');
var services = require('../lib/services');
var questions = require('../lib/questions');
var prompt = require('../lib/prompt');
var { decrypt } = require('@xeplr/utils/isomorphic/crypto');

/** A session whose answers are given up front; what it says is kept. */
function sessionOf(answers) {
  var said = [];
  var asked = [];
  return {
    said: said, asked: asked,
    say: function (t) { said.push(t); },
    confirm: async function (q, def) { asked.push(q); var a = answers.shift(); return a === undefined ? def : a; }
  };
}

/** Ports down until a command has "started" them. */
function machine(platform, tools, down) {
  var up = { 5432: down.indexOf('postgres') < 0, 6379: down.indexOf('redis') < 0 };
  var ran = [];
  return {
    ran: ran,
    options: {
      interactive: true, platform: platform, tries: 2, stepMs: 5, username: 'vikas', secret: function () { return 'abc123' },
      has: function (c) { return tools.indexOf(c) >= 0; },
      probe: async function (port) { return up[port]; },
      run: async function (argv, opts) {
        ran.push({ argv: argv.join(' '), input: opts && opts.input });
        if (/start .*postgresql|enable --now postgresql/.test(argv.join(' '))) up[5432] = true;
        if (/start redis|enable --now redis/.test(argv.join(' '))) up[6379] = true;
        return 0;
      }
    }
  };
}

test('planFor: Homebrew and apt are run after a yes; dnf, Windows and nothing are only printed', function () {
  var on = function (list) { return function (c) { return list.indexOf(c) >= 0; }; };
  var brew = services.planFor({ platform: 'darwin', has: on(['brew']) });
  assert.strictEqual(brew.auto, true);
  assert.deepStrictEqual(brew.postgres, [['brew', 'install', 'postgresql@16'], ['brew', 'services', 'start', 'postgresql@16']]);
  var apt = services.planFor({ platform: 'linux', has: on(['apt-get', 'dnf']) });
  assert.strictEqual(apt.manager, 'apt');
  assert.strictEqual(apt.auto, true);
  assert.ok(apt.redis.some(function (c) { return c.join(' ') === 'sudo apt-get install -y redis-server'; }));
  var dnf = services.planFor({ platform: 'linux', has: on(['dnf']) });
  assert.strictEqual(dnf.auto, false);
  assert.match(dnf.note, /pg_hba\.conf/);
  var win = services.planFor({ platform: 'win32', has: on([]) });
  assert.strictEqual(win.auto, false);
  assert.match(win.note, /no Windows build/);
  assert.strictEqual(services.planFor({ platform: 'darwin', has: on([]) }).auto, false);
  assert.match(services.planFor({ platform: 'darwin', has: on([]) }).note, /brew\.sh/);
  assert.strictEqual(services.planFor({ platform: 'freebsd', has: on([]) }).manager, null);
});

test('both running: nothing asked, nothing run', async function () {
  var m = machine('darwin', ['brew'], []);
  var s = sessionOf([]);
  var state = await services.prepare(s, m.options);
  assert.deepStrictEqual(state, { postgres: 'running', redis: 'running' });
  assert.strictEqual(s.asked.length, 0);
  assert.strictEqual(m.ran.length, 0);
});

test('macOS, both missing, yes: brew installs and starts both; the login is this user with no password', async function () {
  var m = machine('darwin', ['brew'], ['postgres', 'redis']);
  var s = sessionOf([true]);
  var state = await services.prepare(s, m.options);
  assert.deepStrictEqual(m.ran.map(function (r) { return r.argv; }), [
    'brew install postgresql@16', 'brew services start postgresql@16', 'brew install redis', 'brew services start redis']);
  assert.strictEqual(state.postgres, 'installed');
  assert.strictEqual(state.redis, 'installed');
  assert.deepStrictEqual(state.login, { host: 'localhost', port: 5432, user: 'vikas', password: '' });
  assert.match(s.said[0], /PostgreSQL and Redis are not running/);
});

test('Linux apt, Postgres missing: installed, then the postgres user gets a password on stdin, never in argv', async function () {
  var m = machine('linux', ['apt-get'], ['postgres']);
  var state = await services.prepare(sessionOf([true]), m.options);
  var last = m.ran[m.ran.length - 1];
  assert.strictEqual(last.argv, 'sudo -u postgres psql -v ON_ERROR_STOP=1 -q');
  assert.strictEqual(last.input, "ALTER USER postgres PASSWORD 'abc123';\n");
  assert.ok(m.ran.every(function (r) { return r.argv.indexOf('abc123') < 0; }));
  assert.deepStrictEqual(state.login, { host: 'localhost', port: 5432, user: 'postgres', password: 'abc123' });
  assert.strictEqual(state.redis, 'running');
});

test('Linux apt, the password cannot be set: no login, so the questions ask as before', async function () {
  var m = machine('linux', ['apt-get'], ['postgres']);
  var run = m.options.run;
  m.options.run = async function (argv, opts) { return argv[2] === 'postgres' ? 1 : run(argv, opts); };
  var state = await services.prepare(sessionOf([true]), m.options);
  assert.strictEqual(state.postgres, 'installed');
  assert.strictEqual(state.login, null);
});

test('piped answers: says what is missing and the commands, installs nothing', async function () {
  var m = machine('darwin', ['brew'], ['redis']);
  m.options.interactive = false;
  var s = sessionOf([]);
  var state = await services.prepare(s, m.options);
  assert.strictEqual(m.ran.length, 0);
  assert.strictEqual(s.asked.length, 0);
  assert.strictEqual(state.redis, 'missing');
  assert.match(s.said.join('\n'), /brew install redis/);
  assert.match(s.said.join('\n'), /nothing is installed without a person/);
});

test('Windows: the commands are printed with the reason, never run', async function () {
  var m = machine('win32', [], ['postgres', 'redis']);
  var s = sessionOf([]);
  await services.prepare(s, m.options);
  assert.strictEqual(m.ran.length, 0);
  assert.match(s.said.join('\n'), /winget install -e --id PostgreSQL\.PostgreSQL\.16/);
  assert.match(s.said.join('\n'), /no Windows build/);
});

test('no: nothing run, and it says what needs them', async function () {
  var m = machine('darwin', ['brew'], ['postgres']);
  var s = sessionOf([false]);
  var state = await services.prepare(s, m.options);
  assert.strictEqual(m.ran.length, 0);
  assert.strictEqual(state.postgres, 'missing');
  assert.match(s.said.join('\n'), /npm run setup needs PostgreSQL/);
});

test('a failed command, or installed but not answering: said, left missing, the other still installed', async function () {
  var m = machine('darwin', ['brew'], ['postgres', 'redis']);
  var run = m.options.run;
  m.options.run = async function (argv, opts) { return argv.join(' ') === 'brew install postgresql@16' ? 1 : run(argv, opts); };
  var s = sessionOf([true]);
  var state = await services.prepare(s, m.options);
  assert.strictEqual(state.postgres, 'missing');
  assert.strictEqual(state.redis, 'installed');
  assert.strictEqual(state.login, undefined);
  assert.match(s.said.join('\n'), /PostgreSQL: `brew install postgresql@16` failed/);

  var quiet = machine('darwin', ['brew'], ['redis']);
  quiet.options.run = async function () { return 0; };   // "installs", never comes up
  var s2 = sessionOf([true]);
  var st2 = await services.prepare(s2, quiet.options);
  assert.strictEqual(st2.redis, 'missing');
  assert.match(s2.said.join('\n'), /installed but is not answering on port 6379/);
});

test('reachable: a real listening port answers, a closed one does not', async function () {
  var server = net.createServer(function (c) { c.end(); });
  await new Promise(function (r) { server.listen(0, '127.0.0.1', r); });
  var port = server.address().port;
  assert.strictEqual(await services.reachable(port), true);
  await new Promise(function (r) { server.close(r); });
  assert.strictEqual(await services.reachable(port), false);
});

test('collect with the installed login: no database questions, the connection is that login', async function () {
  var input = new PassThrough();
  var output = new PassThrough();
  output.resume();
  var session = prompt.createSession({ input: input, output: output });
  input.write(['19300', '', '', 'n'].join('\n') + '\n');   // decade, admin email, password, no tenancy — nothing about the database
  var a = await questions.collect(session, 'my-app', { login: { host: 'localhost', port: 5432, user: 'postgres', password: 'abc123' } });
  session.close();
  var key = a.secrets.encryptionKey;
  var login = JSON.parse(await decrypt(a.connection, key));
  assert.deepStrictEqual(login, { host: 'localhost', port: 5432, user: 'postgres', password: 'abc123' });
});
