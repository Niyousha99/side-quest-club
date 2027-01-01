// The JSON API, written against web-standard Request/Response so the same code
// runs under Node (server.js) and Netlify (netlify/functions/api.mjs).
import { CATEGORIES, canEdit, cleanName, has, isDate, leaderboard, occursOn, same } from './public/quests.js';

class Oops extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

// Comparing digests keeps the check's timing independent of how much of the key matched.
async function keyMatches(given, expected) {
  const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0;
}

function text(value, max, label) {
  const s = String(value ?? '').trim();
  if (s.length > max) throw new Oops(400, `${label} is too long (${max} characters max).`);
  return s;
}

function whole(value, min, max, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Oops(400, `${label} should be between ${min} and ${max}.`);
  return n;
}

function readFields(body, old) {
  const name = text(body.name, 120, 'Quest name');
  if (!name || !isDate(body.date)) throw new Oops(400, 'Give it a name and a date!');
  const time = body.time ?? '';
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Oops(400, "That time doesn't look right.");
  const repeats = body.repeats === 'weekly' ? 'weekly' : 'once';
  const until = body.until ?? old?.until ?? '';
  return {
    name, time, repeats, date: body.date,
    type: body.type === 'squad' ? 'squad' : 'solo',
    category: CATEGORIES.includes(body.category) ? body.category : 'Other',
    until: repeats === 'weekly' && isDate(until) && until >= body.date ? until : '',
    length: whole(body.length, 1, 1440, 'Length'),
    where: text(body.where, 200, 'Where'),
    notes: text(body.notes, 1000, 'Notes'),
    uid: text(body.uid ?? old?.uid, 300, 'Calendar ID'),
  };
}

const toggled = (names, name, on) => {
  const others = names.filter((n) => !same(n, name));
  return on ? [...others, name] : others;
};

async function route(req, store) {
  const path = new URL(req.url).pathname;
  const match = /^\/api\/quests(?:\/([0-9a-f-]{32,36})(?:\/(join|checkin))?)?$/.exec(path);
  if (!match) throw new Oops(404, 'Nothing here.');
  const [, id, action] = match;
  if (req.method === 'GET' && !id) return { quests: await store.list() };

  // Insisting on JSON also stops other websites from posting plain forms at us.
  if (!req.headers.get('content-type')?.startsWith('application/json')) throw new Oops(415, 'Send JSON.');
  const raw = await req.text();
  if (raw.length > 16_384) throw new Oops(413, "That's too much text.");
  let body;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  if (!body || typeof body !== 'object') throw new Oops(400, 'Send JSON.');
  let player = cleanName(body.player);
  if (!player) throw new Oops(400, 'Pick a player name first.');

  if (!id) {
    if (req.method !== 'POST') throw new Oops(405, 'Not allowed.');
    const fields = readFields(body);
    return { quest: await store.create({ ...fields, owner: player, players: [player], checkins: {}, retired: false }) };
  }

  const quest = await store.get(id);
  if (!quest || quest.retired) throw new Oops(404, 'That quest is gone. Someone may have deleted it.');
  if (!canEdit(quest, player)) throw new Oops(403, `That's ${quest.owner}'s solo quest.`);
  // Keep one spelling per player within a quest.
  player = leaderboard([quest]).find((p) => same(p.name, player))?.name ?? player;

  let patch;
  if (action === 'join' && req.method === 'POST') {
    if (quest.type !== 'squad') throw new Oops(400, "That's a solo quest.");
    patch = { players: toggled(quest.players, player, body.on === true) };
  } else if (action === 'checkin' && req.method === 'POST') {
    const before = isDate(body.date) ? quest.checkins[body.date] ?? [] : null;
    const undoing = before && body.on !== true && has(before, player);
    if (!before || !(undoing || occursOn(quest, body.date))) throw new Oops(400, "That quest isn't on that day.");
    const checkins = { ...quest.checkins, [body.date]: toggled(before, player, body.on === true) };
    if (!checkins[body.date].length) delete checkins[body.date];
    patch = { checkins };
  } else if (!action && req.method === 'PUT') {
    patch = readFields(body, quest);
    patch.owner = quest.owner || player;
    if (patch.type === 'solo') patch.players = [patch.owner];
  } else if (!action && req.method === 'DELETE') {
    // XP comes from check-ins, so a quest somebody completed is hidden rather than removed.
    if (Object.keys(quest.checkins).length) return { quest: await store.update(id, { retired: true }) };
    await store.remove(id);
    return { removed: id };
  } else {
    throw new Oops(405, 'Not allowed.');
  }
  return { quest: await store.update(id, patch) };
}

// `open` lets requests through without a key. Only for a server nobody else can reach.
export async function handle(req, { store, clubKey, open = false }) {
  try {
    if (clubKey) {
      if (!await keyMatches(req.headers.get('x-club-key') ?? '', clubKey)) throw new Oops(401, 'You need the invite link.');
    } else if (!open) {
      throw new Oops(503, 'CLUB_KEY is not set on the server.');
    }
    return json(await route(req, store));
  } catch (err) {
    if (err instanceof Oops) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: "The quest log isn't answering. Try again in a minute." }, 502);
  }
}
