// Serves a built game folder over https on the home network, for co-op from a second computer (browsers allow the
// crypto co-op needs only on https or localhost). Serves that one folder and nothing else; no packages.
//   node tools/serve-https.mjs <build folder> <cert.pem> <key.pem> [port=8443] [address=0.0.0.0, every network]   Ctrl+C stops it.
// Make a self-signed certificate (keep it outside the build and the project):
//   openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=ugh2-lan -keyout key.pem -out cert.pem
import { createServer } from 'node:https';
import { readFileSync, statSync, createReadStream } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { pipeline } from 'node:stream';
import { extname, join, resolve, sep } from 'node:path';

const [root, cert, key, port = '8443', host = '0.0.0.0'] = process.argv.slice(2);
if (!root || !cert || !key) { console.error('usage: node tools/serve-https.mjs <build folder> <cert.pem> <key.pem> [port] [address]'); process.exit(2); }
const ROOT = resolve(root);
if (!statSync(join(ROOT, 'index.html'), { throwIfNoEntry: false })) { console.error(`${ROOT} has no index.html: give the build folder`); process.exit(2); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

/** The file a request names, inside ROOT only (no .. or absolute paths out of it), or null. */
export function fileFor(url, root = ROOT) {
  let path;
  try { path = decodeURIComponent(new URL(url, 'https://x').pathname); } catch { return null; }
  const file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
  if (file !== root && !file.startsWith(root + sep)) return null;
  try { return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null; } catch { return null; } // a NUL in the name, or one too long
}

createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (req, res) => {
  const file = req.method === 'GET' || req.method === 'HEAD' ? fileFor(req.url ?? '/') : null;
  if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
  if (req.method === 'HEAD') res.end(); else pipeline(createReadStream(file), res, () => {}); // an unreadable file or a visitor who hangs up ends this answer, not the server
}).listen(+port, host, function () {
  const { port } = this.address(); // asked for 0: the one it got
  const ips = host === '0.0.0.0' ? Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address) : [host];
  console.log(`serving ${ROOT}\n${host === '0.0.0.0' ? `  this computer:  https://localhost:${port}/\n` : ''}  open:  ${ips.map(ip => `https://${ip}:${port}/`).join('  ')}\nCtrl+C stops it.`);
});
