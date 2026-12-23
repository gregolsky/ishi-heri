import { afterAll, beforeAll, expect, it } from 'vitest';

/** The home-network server, run for real on this computer only. Node's own modules by getBuiltinModule: the project has no Node types. */
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const node = (name: string): Any => (globalThis as Any).process.getBuiltinModule(name);
const { spawn, execFileSync } = node('node:child_process'), fs = node('node:fs'), https = node('node:https'), { tmpdir } = node('node:os');

let dir = '', child: Any, port = 0;
const get = (path: string) => new Promise<number>((done, fail) => {
  https.get({ host: '127.0.0.1', port, path, rejectUnauthorized: false }, (r: Any) => { r.on('error', () => {}); r.resume(); done(r.statusCode); }).on('error', fail);
});

beforeAll(async () => {
  dir = fs.mkdtempSync(`${tmpdir()}/ugh2-https-`);
  fs.writeFileSync(`${dir}/index.html`, 'hello');
  fs.writeFileSync(`${dir}/locked.js`, 'x'); fs.chmodSync(`${dir}/locked.js`, 0);
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test', '-keyout', `${dir}/k.pem`, '-out', `${dir}/c.pem`], { stdio: 'ignore' });
  child = spawn('node', ['tools/serve-https.mjs', dir, `${dir}/c.pem`, `${dir}/k.pem`, '0', '127.0.0.1']);
  port = await new Promise<number>((done, fail) => {
    child.stdout.on('data', (d: Any) => { const m = /127\.0\.0\.1:(\d+)/.exec(String(d)); if (m) done(+m[1]!); });
    child.on('exit', () => fail(new Error('the server did not start')));
  });
}, 20_000);
afterAll(() => { child?.kill(); if (dir) fs.rmSync(dir, { recursive: true }); });

it('bug: one bad request stopped the server for everyone', async () => {
  expect(await get('/')).toBe(200);
  expect(await get('/a%00b')).toBe(404);
  expect(await get(`/${'a'.repeat(5000)}`)).toBe(404);
  expect(await get('/%zz')).toBe(404);
  expect(await get('/../../etc/passwd')).toBe(404);
  await get('/locked.js').catch(() => {}); // it cannot be read: the answer is cut off
  expect(await get('/')).toBe(200);
  expect(child.exitCode).toBeNull();
});
