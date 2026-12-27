import { describe, expect, it } from 'vitest';
import { inviteLink, roomInvited, shareLink } from '../src/app/invite';
import { Progress, PROGRESS_KEY } from '../src/app/progress';
import { AfterLevel } from '../src/app/afterLevel';
import { PurseStore } from '../src/app/purse';
import { LEVELS } from '../src/level/levels';
import { newRoomCode } from '../src/net/roomCode';
import { HostSession } from '../src/net/session';
import { T } from './helpers';

const box = (text: string | null = null) => { const kept = new Map<string, string>(text === null ? [] : [[PROGRESS_KEY, text]]); return { kept, storage: () => ({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }) }; };

describe('the invite link', () => {
  it('is this page\'s own address with the code after #, and leads back to it', () => {
    expect(inviteLink('3JRTA8', { origin: 'https://gregolsky.pl', pathname: '/ishi-heri/' })).toBe('https://gregolsky.pl/ishi-heri/#join=3JRTA8');
    for (let i = 0; i < 50; i++) { const code = newRoomCode(); expect(roomInvited(new URL(inviteLink(code, { origin: 'https://a.b', pathname: '/' })).hash)).toBe(code); }
    expect(roomInvited('#join=3jrta8')).toBe('3JRTA8');
  });
  it('gives nothing but a room code, whatever stands around it', () => {
    for (const h of ['', '#', '#join', '#join=', '#3JRTA8', '#JOIN3JRTA8', '#join=3JRTA', '#join=3JRTA88', '#join=ABC10O', '#join=<img src=x onerror=alert(1)>', '#join=%33JRTA8', '#join=javascript:alert(1)', '#x&join=3JRTA8', `#join=${'A'.repeat(1e6)}`, '#join=\u{1D400}BCDEF', '#join= 3JRTA8']) expect(roomInvited(h), h.slice(0, 40)).toBeNull();
    for (const h of ['#join=3JRTA8.', '#join=3JRTA8&host=evil', '#join=3JRTA8"><script>', '#join=3JRTA8/../..', `#join=3JRTA8&${'x'.repeat(1e6)}`]) expect(roomInvited(h), h.slice(0, 40)).toBe('3JRTA8');
  });
});

describe('sharing it', () => {
  const no = (name: string) => async () => { throw Object.assign(new Error(), { name }); };
  it('asks the phone; closing its sheet is no error and copies nothing', async () => {
    const got: unknown[] = [], clipboard = { writeText: async (t: string) => { got.push(t); } };
    expect(await shareLink('u', { share: async d => { got.push(d.url); }, clipboard }, true)).toBe('sent'); expect(got).toEqual(['u']);
    for (const why of ['AbortError', 'InvalidStateError']) expect(await shareLink('u', { share: no(why), clipboard }, true)).toBe('cancelled');
    expect(got).toHaveLength(1);
  });
  it('copies on a computer, or where sharing is refused; else the link has to be shown', async () => {
    const clipboard = { writeText: async () => {} };
    expect(await shareLink('u', { share: async () => {}, clipboard }, false)).toBe('copied'); expect(await shareLink('u', { clipboard }, true)).toBe('copied'); expect(await shareLink('u', { share: no('NotAllowedError'), clipboard }, true)).toBe('copied');
    expect(await shareLink('u', { clipboard: { writeText: no('NotAllowedError') } }, false)).toBe('refused'); expect(await shareLink('u', { share: no('NotAllowedError') }, true)).toBe('refused'); expect(await shareLink('u', {}, false)).toBe('refused');
  });
});

describe('the furthest level reached', () => {
  const LAST = LEVELS.length - 1;
  it('goes up with a cleared level, never down, and stays on the last', () => {
    const b = box(), p = new Progress(b.storage); expect(p.reached).toBe(0);
    p.cleared(4); expect(p.reached).toBe(5); p.cleared(0); expect(p.reached).toBe(5); expect(new Progress(b.storage).reached).toBe(5);
    p.cleared(LAST); expect(p.reached).toBe(LAST);
  });
  it('damaged, foreign or refused storage is a fresh start, never a crash', () => {
    for (const t of ['', '{', 'null', '7', '[]', '{"v":2,"reached":5}', '{"v":1}', '{"v":1,"reached":"5"}', '{"v":1,"reached":-1}', '{"v":1,"reached":2.5}', '{"v":1,"reached":1e999}', '{"v":1,"reached":null}']) expect(new Progress(box(t).storage).reached, t).toBe(0);
    expect(new Progress(box('{"v":1,"reached":999}').storage).reached).toBe(LAST);
    const p = new Progress(() => { throw new Error('refused'); }); expect(p.reached).toBe(0); p.cleared(2); expect(p.reached).toBe(3);
  });
  it('a level counts once it is cleared, not when it is failed or only begun', () => {
    for (const lost of [false, true]) {
      const got: number[] = [], session = new HostSession(LEVELS.slice(), 'hero-b', T, undefined, 6), after = new AfterLevel(session, new PurseStore(box().storage), LEVELS.length, () => {}, () => {}, undefined, undefined, { careers: [], open: () => { throw new Error(); }, cleared: l => got.push(l) });
      after.update(0.1); expect(got).toEqual([]);
      session.world.done = true; if (lost) session.world.failing = 1;
      after.update(0.1); after.update(0.1); expect(got).toEqual(lost ? [] : [6]);
    }
  });
});
