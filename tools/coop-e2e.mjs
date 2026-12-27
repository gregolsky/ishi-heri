// Two-browser co-op test: two headless Chromium processes driven over CDP, host + guest over Trystero (needs internet).
// Usage: npm run e2e:coop   (artifacts in .e2e/)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, '.e2e');
const CHROMIUM = process.env.CHROMIUM ?? '/usr/sbin/chromium';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now();
const log = msg => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${msg}`);

const freePort = () => new Promise((res, rej) => {
  const s = createServer().once('error', rej).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
});
const portFree = port => new Promise(res => { const s = createServer().once('error', () => res(false)).listen(port, '127.0.0.1', () => s.close(() => res(true))); });

async function waitFor(what, fn, ms = 15000, every = 200) {
  const end = Date.now() + ms;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch { /* not ready yet */ }
    if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(every);
  }
}

const procs = [], dirs = [];
function cleanup() {
  for (const p of procs) { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ } }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  procs.length = 0; dirs.length = 0;
}
process.on('SIGINT', () => { cleanup(); process.exit(130); });
process.on('SIGTERM', () => { cleanup(); process.exit(143); });

/** Minimal CDP client over Node's built-in WebSocket. */
class Page {
  constructor(name, ws) {
    this.name = name; this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.rej(new Error(`${m.error.message}`)) : p.res(m.result); return; }
      if (m.method === 'Runtime.exceptionThrown') this.errors.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(m.params.type))
        this.errors.push(`console.${m.params.type}: ${m.params.args.map(a => a.value ?? a.description).join(' ')}`);
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') this.errors.push(`log: ${m.params.entry.text} ${m.params.entry.url ?? ''}`.trim());
    });
  }
  static async open(name, debugPort) {
    const target = await waitFor(`${name} DevTools`, async () =>
      (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find(t => t.type === 'page'));
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const page = new Page(name, ws);
    await Promise.all(['Runtime.enable', 'Log.enable', 'Page.enable'].map(m => page.send(m)));
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // keep "focused" so blur never clears held keys
    return page;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`${this.name} eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  }
  key(type, code) {
    const vk = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27 }[code];
    return this.send('Input.dispatchKeyEvent', { type, code, key: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  /** Taps keys one after another, as a player would in the menu. */
  async press(...codes) { for (const c of codes) { await this.key('keyDown', c); await this.key('keyUp', c); } }
  /** Goes down the title menu to an item, wherever it stands, and takes it. */
  async choose(label) {
    for (let i = 0; i < 12 && !(await this.eval(`document.getElementById('menu-say').textContent`)).startsWith(label); i++) await this.press('ArrowDown');
    await this.press('Enter');
  }
  async screenshot(file) { writeFileSync(file, Buffer.from((await this.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
  copters() { return this.eval(`window.__ugh ? window.__ugh.world().copters.map(c => ({ id: c.id, x: Math.round(c.x), y: Math.round(c.y), dead: +c.dead.toFixed(2) })) : []`); }
}

async function launchChromium(name) {
  const port = await freePort(), dir = mkdtempSync(join(tmpdir(), `ugh-e2e-${name}-`));
  dirs.push(dir);
  const p = spawn(CHROMIUM, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run',
    '--no-default-browser-check',
    // Two browsers on one machine find each other's hidden ".local" addresses only if its multicast loops back, which is not ours to test.
    '--disable-features=WebRtcHideLocalIpsWithMdns', '--window-size=1280,760', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { detached: true, stdio: 'ignore' });
  procs.push(p);
  return Page.open(name, port);
}

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const byId = (list, id) => list.find(c => c.id === id);
const fmt = c => (c ? `${c.x},${c.y}` : 'none');
const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);

async function main() {
  mkdirSync(OUT, { recursive: true });
  const vitePort = (await portFree(5317)) ? 5317 : await freePort();
  // --bypass-lock: a dev server the user has open must not block the test
  procs.push(spawn('npx', ['vite', '--port', String(vitePort), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, detached: true, stdio: 'ignore' }));
  const url = `http://127.0.0.1:${vitePort}/?e2e`;
  await waitFor('vite', async () => (await fetch(url)).ok, 30000);
  log(`vite on ${vitePort}`);

  const [A, B] = await Promise.all([launchChromium('host'), launchChromium('guest')]);
  await Promise.all([A.send('Page.navigate', { url }), B.send('Page.navigate', { url })]);
  await Promise.all([A, B].map(p => waitFor(`${p.name} menu`, () => p.eval(`document.readyState === 'complete' && document.getElementById('loading').hidden`))));
  log('both title menus loaded');

  // The menu is drawn on the canvas, so it is driven by keys: A invites as hero-b from level 1, B follows the link as heroine-b.
  await A.choose('Online co-op'); await A.press('Enter', 'Enter', 'Enter');
  const code = await waitFor('room code', async () => (await A.eval(`document.getElementById('code-banner').textContent`)).match(/[A-Z0-9]{6}/)?.[0]);
  log(`room code ${code}`);
  await B.send('Page.navigate', { url: `${url}#join=${code}` }); // the page is open already: it hears of the link by hashchange
  await waitFor('the pilots', () => B.eval(`document.getElementById('menu-say').textContent.startsWith('Join a friend') && location.hash === ''`));
  await B.press('ArrowRight', 'ArrowRight', 'Enter');

  const connected = await waitFor('two copters on both sides', async () =>
    (await A.copters()).length === 2 && (await B.copters()).length === 2 && (await B.eval(`window.__ugh.ownId()`)) === 1, 30000, 250)
    .then(() => true, () => false);
  log(connected ? 'connected' : 'not connected after 30 s');
  check('both connected', connected, `A sees ${(await A.copters()).length} copters, B sees ${(await B.copters()).length}`);
  if (!connected) return;
  // both draw the level's baked terrain PNG (not the debug boxes of a missing one)
  const PNG = `document.getElementById('loading').hidden && performance.getEntriesByType('resource').some(e => e.name.includes('/terrain/') && e.name.endsWith('.png') && !e.name.endsWith('-fringe.png') && e.responseStatus === 200)`;
  const drawn = await waitFor('terrain PNG on both', async () => (await Promise.all([A, B].map(p => p.eval(PNG)))).every(Boolean) || null, 15000).catch(() => false);
  check('terrain: the baked PNG loaded and drawn on host and guest', drawn === true, drawn === true ? 'png on both' : 'a terrain PNG missing or the loading screen still up');
  const pilots = (await A.eval(`window.__ugh.world().copters.map(c => c.pilot).join(',')`));
  check('the pilots chosen in each menu fly', pilots === 'hero-b,heroine-b', pilots);
  const intro = () => Promise.all([A, B].map(p => p.eval(`window.__ugh.intro()`)));
  const [ia, ib] = await intro();
  if (ia > 0) await A.screenshot(join(OUT, 'title-card.png'));
  const cardsGone = await waitFor('both title cards gone', async () => (await intro()).every(v => v === 0), 10000).then(() => true, () => false);
  check('both see the level title card, then it goes', ia > 0 && ib >= 0 && cardsGone, `card left on A ${ia.toFixed(2)} s, B ${ib.toFixed(2)} s`);
  await sleep(500);

  const [a0, b0] = await Promise.all([A.copters(), B.copters()]);
  log(`before: A ${JSON.stringify(a0)}  B ${JSON.stringify(b0)}`);
  await Promise.all([A.key('keyDown', 'ArrowUp'), A.key('keyDown', 'ArrowRight'), B.key('keyDown', 'ArrowUp'), B.key('keyDown', 'ArrowLeft')]);
  await sleep(2000);
  const [a1, b1] = await Promise.all([A.copters(), B.copters()]);
  await Promise.all([A.key('keyUp', 'ArrowUp'), A.key('keyUp', 'ArrowRight'), B.key('keyUp', 'ArrowUp'), B.key('keyUp', 'ArrowLeft')]);
  log(`after 2 s held: A ${JSON.stringify(a1)}  B ${JSON.stringify(b1)}`);

  const h0 = byId(a0, 0), h1 = byId(a1, 0), g0 = byId(b0, 1), g1 = byId(b1, 1);
  check('host copter moved up and right on A', h1.x > h0.x && h1.y < h0.y, `${fmt(h0)} -> ${fmt(h1)}`);
  check('guest copter moved up and left on B', g1.x < g0.x && g1.y < g0.y, `${fmt(g0)} -> ${fmt(g1)}`);

  await sleep(500);
  const [a2, b2] = await Promise.all([A.copters(), B.copters()]);
  log(`settled 0.5 s: A ${JSON.stringify(a2)}  B ${JSON.stringify(b2)}`);
  const dg = dist(byId(a2, 1), byId(b2, 1)), dh = dist(byId(b2, 0), byId(a2, 0));
  check('A sees the guest copter where B has it (<= 40 px)', dg <= 40, `A ${fmt(byId(a2, 1))} vs B ${fmt(byId(b2, 1))}, ${dg.toFixed(1)} px`);
  check('B sees the host copter where A has it (<= 40 px)', dh <= 40, `B ${fmt(byId(b2, 0))} vs A ${fmt(byId(a2, 0))}, ${dh.toFixed(1)} px`);

  await sleep(1500);
  await Promise.all([A.screenshot(join(OUT, 'host.png')), B.screenshot(join(OUT, 'guest.png'))]);
  for (let i = 0; i < 6; i++, await sleep(500)) { // trailing samples: shows crash/respawn reaching the other side
    const [af, bf] = await Promise.all([A.copters(), B.copters()]);
    log(`later: A ${JSON.stringify(af)}  B ${JSON.stringify(bf)}`);
  }
  log('screenshots in .e2e/host.png and .e2e/guest.png');

  // A hard landing of the guest's: once on its own screen, once in the host's count.
  const hard = () => A.eval(`window.__ugh.world().stats.pilots.find(p => p.id === 1).hardLandings`), before = await hard();
  await B.eval(`(() => { const w = window.__ugh.world(), c = w.copters.find(k => k.id === 1), cave = w.level.caves[0], T = w.T;
    Object.assign(c, { x: cave.x + cave.w / 3, y: cave.floor - T.copter.h / 2 - 3, vx: 0, vy: (T.softLanding + T.crashSpeed) / 2, ang: 0, dead: 0, ground: false }); })()`);
  await sleep(1500);
  check('a hard landing counts once', await hard() === before + 1, `${before} -> ${await hard()}`);

  // Between levels: clear the level on the host, then both go through results and workshop by keys.
  // 700 ms after each key: the workshop ignores keys for its first half second (DEAF).
  const names = () => Promise.all([A, B].map(p => p.eval(`window.__ugh.world().level.name`))), leaveShop = async p => { for (const k of ['Enter', 'Enter', 'Escape', 'Enter']) { await p.press(k); await sleep(700); } };
  const [first] = await names();
  await A.eval(`window.__ugh.world().done = true`);
  await waitFor('the guest to see the level cleared', () => B.eval(`window.__ugh.world().done`));
  await sleep(2000);
  await leaveShop(A);
  await sleep(1000);
  const held = await names();
  await leaveShop(B);
  const flewOn = await waitFor('the next level on both', async () => (await names()).every(n => n !== first), 10000).then(() => true, () => false);
  check('the next level waits for both pilots to leave the workshop, then starts for both', held.every(n => n === first) && flewOn, `${held} -> ${await names()}`);

  // The guest reloads and joins the same room again, by its code; then the host leaves, and the guest is told and goes back to the title.
  const joinRoom = async p => {
    await waitFor(`${p.name} menu`, () => p.eval(`document.readyState === 'complete' && !window.__ugh && document.getElementById('loading').hidden`));
    await p.choose('Online co-op'); await p.press('ArrowDown', 'Enter', 'ArrowRight', 'Enter');
    await waitFor('join box', () => p.eval(`!document.getElementById('join-box').hidden`));
    await p.eval(`document.getElementById('code').value = ${JSON.stringify(code)}; document.getElementById('join').click()`);
  };
  const level = (await names())[0];
  await B.send('Page.reload'); await sleep(500);
  await joinRoom(B);
  const back = await waitFor('the guest back in the room', async () => (await B.copters()).length === 2 && (await A.copters()).length === 2 && (await names()).every(n => n === level), 40000, 250).then(() => true, () => false);
  check('a guest who reloads gets back into the same level', back, `A ${JSON.stringify(await A.copters())}, B ${JSON.stringify(await B.copters())}`);

  await A.send('Page.navigate', { url: 'about:blank' });
  const told = await waitFor('the guest to be told', () => B.eval(`document.getElementById('menu-say').textContent.startsWith('The host has left')`), 30000).then(() => true, () => false);
  await B.screenshot(join(OUT, 'host-left.png'));
  await B.press('Enter');
  const home = await waitFor('the title menu', () => B.eval(`document.readyState === 'complete' && !window.__ugh`), 10000).then(() => true, () => false);
  check('when the host leaves, the guest is told, and Enter goes back to the title', told && home, `told ${told}, title ${home}`);

  await sleep(300); // let late errors arrive
  const errs = [...A.errors.map(e => `host  ${e}`), ...B.errors.map(e => `guest ${e}`)];
  // Not the game's fault: no favicon in the dev server, and some public Nostr relays are down at any moment.
  const benign = e => /favicon\.ico|WebSocket connection to 'wss:\/\/[^']+' failed/.test(e);
  const real = errs.filter(e => !benign(e));
  check('no page exceptions or console errors', real.length === 0, `${real.length} real, ${errs.length - real.length} ignored (favicon, dead relays)`);
  for (const e of errs) console.log(`      ${benign(e) ? 'ignored' : 'ERROR  '} ${e}`);
}

try {
  await main();
} catch (e) {
  results.push(false);
  console.log(`FAIL  script error: ${e.stack ?? e}`);
} finally {
  cleanup();
}
log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(results.length && results.every(Boolean) ? 0 : 1);
