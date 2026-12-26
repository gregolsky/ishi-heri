import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import manifest from '../public/manifest.webmanifest?raw';

const { existsSync, readdirSync, readFileSync } = (globalThis as any).process.getBuiltinModule('node:fs'); // as serveHttps.test.ts
const SITE = 'https://gregolsky.pl/ishi-heri/';
/** A PNG's width and height, from its header. */
const size = (file: string) => { const b = readFileSync(`public/${file}`); expect(b.toString('latin1', 1, 4), file).toBe('PNG'); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
const tag = (name: string) => page.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)">`))?.[1] ?? '';

describe('the card a chat shows for a link', () => {
  it('has every tag', () => {
    for (const t of ['title', 'description', 'type', 'url', 'site_name', 'locale', 'image', 'image:type', 'image:width', 'image:height', 'image:alt']) expect(tag(`og:${t}`), t).not.toBe('');
    expect(tag('twitter:card')).toBe('summary_large_image');
    expect(tag('og:description').length).toBeLessThanOrEqual(110);
  });
  it('gives whole addresses under the game\'s own', () => {
    expect(page).toContain(`<link rel="canonical" href="${SITE}">`);
    expect(tag('og:url')).toBe(SITE);
    expect(tag('og:image').startsWith(SITE)).toBe(true);
  });
  it('has a picture of the size it says, small enough for every chat', () => {
    const file = tag('og:image').slice(SITE.length);
    expect(size(file)).toBe(`${tag('og:image:width')}x${tag('og:image:height')}`);
    expect(readFileSync(`public/${file}`).length).toBeLessThan(300_000);
  });
});

it('every icon is there in the size stated, and none is left over', () => {
  const links = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]* sizes="(\S+)" href="\.\/(\S+)">/g)].map(m => [m[2]!, m[1]!]);
  const all = [...links, ...(JSON.parse(manifest) as { icons: { src: string; sizes: string }[] }).icons.map(i => [i.src.slice(2), i.sizes])];
  expect(all).toHaveLength(6);
  for (const [file, stated] of all) { expect(existsSync(`public/${file}`), file).toBe(true); expect(size(file!), file).toBe(stated); }
  expect(readdirSync('public').filter((f: string) => /icon/.test(f)).sort()).toEqual(all.map(([f]) => f).sort());
});
