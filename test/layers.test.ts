import { describe, expect, it } from 'vitest';

/** Which folder of src may import which: the game's rules know nothing of the screen, the network or the browser. */
const MAY: Record<string, string[]> = { core: ['core'], level: ['core', 'level'], net: ['core', 'net', 'trystero'], app: ['core', 'level', 'net', 'app', 'vendor'] };

const sources = import.meta.glob<string>(['../src/**/*.{ts,mjs}', '!../src/vendor/**', '!**/*.d.*'], { eager: true, query: '?raw', import: 'default' });
const files = Object.keys(sources).map(f => f.replace('../src/', ''));
const read = (f: string) => sources[`../src/${f}`]!.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');
/** The folder an import points into: core, level, app..., or outside src: tools, levels, or a package's name. */
const target = (f: string, to: string) => !to.startsWith('.') ? to : new URL(to, `file:///src/${f}`).pathname.replace(/^\/src\//, '').split('/')[0] || 'outside src';
const imports = (f: string) => [...read(f).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].map(m => target(f, m[1]!));

describe('layers', () => {
  it('each folder imports only what it may', () => {
    expect(files.length).toBeGreaterThan(40);
    const bad = files.filter(f => f.includes('/')).flatMap(f => imports(f).filter(t => !MAY[f.split('/')[0]!]?.includes(t)).map(t => `${f} imports ${t}`));
    expect(bad).toEqual([]);
  });
  it('the rules use no clock, chance or browser of their own, so host and guest agree and tests can run them', () => {
    const outside = /\b(document|window|localStorage|performance|Date)\b|Math\.random|\bcrypto\b/;
    expect(files.filter(f => /^(core|level)\//.test(f) && outside.test(read(f)))).toEqual([]);
  });
});
