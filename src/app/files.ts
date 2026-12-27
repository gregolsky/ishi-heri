/** What a file becomes: a picture (.png or .webp), decoded and ready to draw, or data (.json). */
export type Loaded = ImageBitmap | object;
/** `failed`: one cannot be had and none is still on its way; `progress`: the share of the bytes that are here, 0 to 1. */
export interface State { ready: boolean; failed: boolean; progress: number }

/** The waits before a file is asked for again (then it counts as failed), and how long a download may stand still (ms). */
export const TRY = { waits: [500, 1500], stall: 15000 };
/** What a file whose size is not known yet counts for (bytes). */
const GUESS = 300_000;

/** Downloads a file whole, telling how much of it is here; gives up on one that stands still. */
async function download(url: string, stop: AbortSignal, came: (got: number, size: number) => void): Promise<Blob> {
  const own = new AbortController(), off = () => own.abort();
  let timer = setTimeout(off, TRY.stall);
  stop.addEventListener('abort', off);
  try {
    const r = await fetch(url, { signal: own.signal });
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    // the length of a file sent compressed is not that of what comes out
    const size = r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length')) || 0, chunks: Uint8Array<ArrayBuffer>[] = [], reader = r.body.getReader();
    for (let got = 0; ;) {
      const { done, value } = await reader.read();
      if (done) return new Blob(chunks);
      clearTimeout(timer); timer = setTimeout(off, TRY.stall);
      chunks.push(value); came(got += value.length, size);
    }
  } finally { clearTimeout(timer); stop.removeEventListener('abort', off); }
}
const decode = async (url: string, blob: Blob): Promise<Loaded> => url.endsWith('.json') ? JSON.parse(await blob.text()) as object : createImageBitmap(blob);
const free = (v: Loaded) => { if ('close' in v) (v as ImageBitmap).close(); };

interface Held { value?: Loaded; failed: boolean; got: number; size: number; stop: AbortController }

/**
 * The game's pictures: each is asked for before it is needed and held, decoded, until `keep` lets it go. Nothing is
 * drawn from a file that is not here: main.ts waits on `state`.
 */
export class Files {
  private held = new Map<string, Held>();
  constructor(private fetched = download, private made = decode, private rest = (ms: number) => new Promise<void>(r => setTimeout(r, ms))) {}

  /** Asks for the files not asked for yet. */
  load(urls: readonly string[]) { for (const u of urls) if (!this.held.has(u)) void this.bring(u); }
  /** Asks again for those that failed. */
  retry(urls: readonly string[]) { for (const u of urls) if (this.held.get(u)?.failed) this.held.delete(u); this.load(urls); }

  private async bring(url: string) {
    const f: Held = { failed: false, got: 0, size: 0, stop: new AbortController() }, gone = () => f.stop.signal.aborted;
    this.held.set(url, f);
    for (let n = 0; !gone(); n++) {
      try {
        const value = await this.made(url, await this.fetched(url, f.stop.signal, (got, size) => { f.got = Math.max(f.got, got); f.size = size; }));
        if (gone()) free(value); else f.value = value;
        return;
      } catch (e) {
        const wait = TRY.waits[n];
        if (gone()) return;
        if (wait === undefined) { console.warn('not loaded:', url, e); f.failed = true; return; }
        await this.rest(wait);
      }
    }
  }

  /** A picture, if it is here. */
  picture(url: string) { return (this.held.get(url)?.value as ImageBitmap | undefined) ?? null; }
  json<T>(url: string) { return (this.held.get(url)?.value as T | undefined) ?? null; }

  state(urls: readonly string[]): State {
    const fs = urls.map(u => this.held.get(u));
    let got = 0, all = 0;
    for (const f of fs) { const size = f?.size || Math.max(GUESS, f?.got ?? 0); all += size; got += f?.value ? size : Math.min(size, f?.got ?? 0); }
    return { ready: fs.every(f => f?.value), failed: fs.some(f => f?.failed) && fs.every(f => f?.failed || f?.value), progress: all ? got / all : 1 };
  }

  /** Lets go of everything else, and stops what is still on its way: a level's pictures take up to about 38 MB decoded (back, rock and fringe, 12 MB each), a race course's about 51 (rock and fringe). */
  keep(urls: readonly string[]) {
    const kept = new Set(urls);
    for (const [u, f] of this.held) if (!kept.has(u)) { f.stop.abort(); if (f.value) free(f.value); this.held.delete(u); }
  }
}

/** The one store everything draws from. */
export const files = new Files();
