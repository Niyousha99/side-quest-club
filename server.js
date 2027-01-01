// Node server: static files from public/ plus the API. No packages needed.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { handle } from './api.js';
import { fileStore } from './file-store.js';
import { notionStore } from './notion.js';

const root = import.meta.dirname;
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));
const { NOTION_TOKEN, NOTION_DATA_SOURCE_ID, CLUB_KEY, PORT = '4321', HOST = '127.0.0.1', DATA_FILE } = process.env;

const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
if (!isLocal && !CLUB_KEY) {
  console.error(`HOST=${HOST} makes the board reachable by others, so CLUB_KEY must be set.`);
  process.exit(1);
}
if (Boolean(NOTION_TOKEN) !== Boolean(NOTION_DATA_SOURCE_ID)) {
  console.error('Set both NOTION_TOKEN and NOTION_DATA_SOURCE_ID, or neither.');
  process.exit(1);
}

const store = NOTION_TOKEN
  ? notionStore({ token: NOTION_TOKEN, dataSourceId: NOTION_DATA_SOURCE_ID })
  : fileStore(DATA_FILE || join(root, 'data', 'quests.json'));
const options = { store, clubKey: CLUB_KEY, open: isLocal };

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.txt': 'text/plain',
};
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

async function sendFile(path, res) {
  const name = path === '/' ? '/index.html' : path;
  // Plain names only, so a request can't climb out of public/.
  const type = /^(\/[a-z0-9][\w-]*)+\.\w+$/i.test(name) && TYPES[extname(name)];
  const body = type && await readFile(join(root, 'public', name)).catch(() => null);
  if (!body) return res.writeHead(404, HEADERS).end('Not found');
  res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Cache-Control': type === TYPES['.woff2'] ? 'max-age=604800' : 'no-cache' }).end(body);
}

async function readBody(req, limit = 65_536) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Changes read a quest and then write it back, so they run one at a time.
let queue = Promise.resolve();
const inTurn = (job) => (queue = queue.then(job, job));

async function sendApi(req, path, res) {
  const body = await readBody(req);
  if (!body) return res.writeHead(413, { ...HEADERS, Connection: 'close' }).end();
  const headers = {};
  for (const name of ['content-type', 'x-club-key']) if (req.headers[name]) headers[name] = req.headers[name];
  const request = new Request(`http://localhost${path}`, { method: req.method, headers, body: body.length ? body : undefined });
  const reply = await (req.method === 'GET' ? handle(request, options) : inTurn(() => handle(request, options)));
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
}

createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0];
    await (path.startsWith('/api/') ? sendApi(req, path, res) : sendFile(path, res));
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(400, HEADERS);
    res.end();
  }
}).listen(Number(PORT), HOST, () => {
  // Only show the key on a real terminal, never in a host's log files.
  const key = CLUB_KEY && process.stdout.isTTY ? `/#key=${encodeURIComponent(CLUB_KEY)}` : '';
  console.log(`Side Quest Club: http://${isLocal ? 'localhost' : HOST}:${PORT}${key}  (quests in ${NOTION_TOKEN ? 'Notion' : 'a local file'})`);
});
