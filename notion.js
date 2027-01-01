// Quest storage in a Notion data source: one row per quest, over plain fetch.
//
// Check-ins are text on the quest's row rather than rows of their own: free
// Notion workspaces cap how many blocks (rows) you can ever create, while edits
// to existing rows are unlimited.
import { CATEGORIES, cleanName, isDate } from './public/quests.js';

const option = (name) => ({ name });
export const SCHEMA = {
  Name: { title: {} },
  Type: { select: { options: ['Solo', 'Squad'].map(option) } },
  Category: { select: { options: CATEGORIES.map(option) } },
  Repeats: { select: { options: ['Just once', 'Every week'].map(option) } },
  Date: { date: {} },
  Time: { rich_text: {} },
  Until: { date: {} },
  'Length (min)': { number: {} },
  Where: { rich_text: {} },
  Notes: { rich_text: {} },
  Owner: { rich_text: {} },
  Players: { multi_select: { options: [] } },
  'Check-ins': { rich_text: {} },
  'Calendar ID': { rich_text: {} },
  Retired: { checkbox: {} },
};

export async function notion(token, method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://api.notion.com/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2026-03-11', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return res.json();
    const wait = Number(res.headers.get('retry-after') ?? 1);
    if (res.status === 429 && attempt < 2 && wait <= 5) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    const detail = await res.json().catch(() => ({}));
    throw Object.assign(new Error(`Notion ${res.status} on ${method} ${path}: ${detail.code ?? ''} ${detail.message ?? ''}`), { status: res.status });
  }
}

// ---------- quest -> row ----------

// Notion allows 2000 characters per text item; 900 code points always fit.
const richText = (s) => (s.match(/[\s\S]{1,900}/gu) ?? []).map((content) => ({ text: { content } }));
const text = (s) => ({ rich_text: richText(s) });
const date = (s) => ({ date: s ? { start: s } : null });
const writeCheckins = (c) => Object.keys(c).sort().map((d) => `${d}: ${c[d].join(', ')}`).join('\n');

const WRITE = {
  name: (v) => ['Name', { title: richText(v) }],
  type: (v) => ['Type', { select: option(v === 'squad' ? 'Squad' : 'Solo') }],
  category: (v) => ['Category', { select: option(v) }],
  repeats: (v) => ['Repeats', { select: option(v === 'weekly' ? 'Every week' : 'Just once') }],
  date: (v) => ['Date', date(v)],
  time: (v) => ['Time', text(v)],
  until: (v) => ['Until', date(v)],
  length: (v) => ['Length (min)', { number: v }],
  where: (v) => ['Where', text(v)],
  notes: (v) => ['Notes', text(v)],
  owner: (v) => ['Owner', text(v)],
  players: (v) => ['Players', { multi_select: v.map(option) }],
  checkins: (v) => ['Check-ins', text(writeCheckins(v))],
  uid: (v) => ['Calendar ID', text(v)],
  retired: (v) => ['Retired', { checkbox: v }],
};

const toProperties = (fields) => Object.fromEntries(Object.entries(fields).map(([key, value]) => WRITE[key](value)));

// ---------- row -> quest ----------

const names = (list) => list.map(cleanName).filter(Boolean);

function readCheckins(s) {
  const out = {};
  for (const line of s.split('\n')) {
    const [, day, who] = /^\s*(\d{4}-\d\d-\d\d)\s*:(.*)$/.exec(line) ?? [];
    if (isDate(day) && names(who.split(',')).length) out[day] = names(who.split(','));
  }
  return out;
}

// Lenient on purpose: rows typed straight into Notion may leave most columns empty.
function toQuest(page) {
  const p = page.properties;
  const str = (key) => (p[key]?.rich_text ?? p[key]?.title ?? []).map((t) => t.plain_text).join('');
  const start = p.Date?.date?.start ?? '';
  const time = str('Time').trim() || start.slice(11, 16);
  const owner = cleanName(str('Owner'));
  const players = names((p.Players?.multi_select ?? []).map((o) => o.name));
  return {
    id: page.id,
    name: str('Name'),
    type: p.Type?.select?.name === 'Squad' ? 'squad' : 'solo',
    category: p.Category?.select?.name ?? 'Other',
    repeats: p.Repeats?.select?.name === 'Every week' ? 'weekly' : 'once',
    date: start.slice(0, 10),
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '',
    until: p.Until?.date?.start?.slice(0, 10) ?? '',
    length: p['Length (min)']?.number ?? 60,
    where: str('Where'),
    notes: str('Notes'),
    owner,
    players: players.length || !owner ? players : [owner],
    checkins: readCheckins(str('Check-ins')),
    uid: str('Calendar ID'),
    retired: p.Retired?.checkbox ?? false,
  };
}

// ---------- store ----------

export function notionStore({ token, dataSourceId }) {
  const call = (...args) => notion(token, ...args);
  const bare = (id) => String(id).replaceAll('-', '');
  return {
    async list() {
      const quests = [];
      let cursor;
      do {
        const page = await call('POST', `data_sources/${dataSourceId}/query`, { page_size: 100, start_cursor: cursor });
        quests.push(...page.results.map(toQuest));
        cursor = page.has_more ? page.next_cursor : null;
      } while (cursor);
      return quests.filter((q) => q.name && isDate(q.date));
    },
    async get(id) {
      let page;
      try { page = await call('GET', `pages/${id}`); } catch (err) {
        if (err.status === 404) return null;
        throw err;
      }
      // The token may reach other pages in the workspace; the app must not.
      if (page.in_trash || bare(page.parent?.data_source_id) !== bare(dataSourceId)) return null;
      return toQuest(page);
    },
    create: async (quest) => toQuest(await call('POST', 'pages', {
      parent: { type: 'data_source_id', data_source_id: dataSourceId }, properties: toProperties(quest),
    })),
    update: async (id, patch) => toQuest(await call('PATCH', `pages/${id}`, { properties: toProperties(patch) })),
    remove: (id) => call('PATCH', `pages/${id}`, { in_trash: true }),
  };
}
