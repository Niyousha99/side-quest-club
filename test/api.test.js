import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handle } from '../api.js';
import { fileStore } from '../file-store.js';
import { notionStore, SCHEMA } from '../notion.js';
import netlify, { config } from '../netlify/functions/api.mjs';

const DATA_SOURCE = '11111111-2222-3333-4444-555555555555';
const pilates = { name: 'Pilates', type: 'squad', category: 'Fitness', repeats: 'weekly', date: '2027-01-04', time: '18:00', length: '55', where: 'Studio', notes: '' };

// A tiny Notion: stores pages, and rejects properties or values the real schema would.
function fakeNotion() {
  const pages = new Map();
  const calls = [];
  const check = (properties) => {
    for (const [key, value] of Object.entries(properties)) {
      const type = Object.keys(SCHEMA[key] ?? {})[0];
      assert.ok(type && type in value, `bad property ${key}`);
      for (const t of value.rich_text ?? value.title ?? []) assert.ok(t.text.content.length <= 2000);
    }
  };
  const stored = (properties) => Object.fromEntries(Object.entries(properties).map(([k, v]) => {
    const list = v.rich_text ?? v.title;
    return [k, list ? { [v.title ? 'title' : 'rich_text']: list.map((t) => ({ plain_text: t.text.content })) } : v];
  }));
  const fetch = async (url, { method, headers, body }) => {
    const path = new URL(url).pathname.replace('/v1/', '');
    const data = body && JSON.parse(body);
    calls.push(`${method} ${path}`);
    assert.equal(headers.Authorization, 'Bearer secret');
    assert.equal(headers['Notion-Version'], '2026-03-11');
    if (path === `data_sources/${DATA_SOURCE}/query`) {
      const live = [...pages.values()].filter((p) => !p.in_trash);
      const at = Number(data.start_cursor ?? 0);
      return Response.json({ results: live.slice(at, at + 1), has_more: at + 1 < live.length, next_cursor: String(at + 1) });
    }
    if (path === 'pages') {
      check(data.properties);
      const page = { id: crypto.randomUUID(), parent: data.parent, in_trash: false, properties: stored(data.properties) };
      pages.set(page.id, page);
      return Response.json(page);
    }
    const page = pages.get(path.split('/')[1]);
    if (!page) return Response.json({ code: 'object_not_found' }, { status: 404 });
    if (method === 'PATCH') {
      check(data.properties ?? {});
      Object.assign(page.properties, stored(data.properties ?? {}));
      if ('in_trash' in data) page.in_trash = data.in_trash;
    }
    return Response.json(page);
  };
  return { fetch, pages, calls };
}

const client = (store, options = { open: true }) => async (method, path, body, headers = {}) => {
  const res = await handle(new Request(`http://x/api/quests${path}`, {
    method, headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body),
  }), { store, ...options });
  return { status: res.status, ...await res.json() };
};

async function playThrough(store) {
  const call = client(store);
  const { quest } = await call('POST', '', { ...pilates, player: 'Maya' });
  assert.deepEqual([quest.owner, quest.players, quest.length], ['Maya', ['Maya'], 55]);
  const path = `/${quest.id}`;

  assert.ok(!('xp' in (await call('PUT', path, { ...pilates, xp: 500, player: 'Maya' })).quest), 'nobody sets their own XP');
  assert.deepEqual((await call('POST', `${path}/join`, { player: 'Jun', on: true })).quest.players, ['Maya', 'Jun']);
  await call('POST', `${path}/checkin`, { player: 'maya', date: '2027-01-11', on: true });
  const both = await call('POST', `${path}/checkin`, { player: 'Jun', date: '2027-01-11', on: true });
  assert.deepEqual(both.quest.checkins, { '2027-01-11': ['Maya', 'Jun'] });
  assert.equal((await call('POST', `${path}/checkin`, { player: 'Jun', date: '2027-01-12', on: true })).status, 400);
  assert.deepEqual((await call('POST', `${path}/join`, { player: 'Jun', on: false })).quest.players, ['Maya']);

  const edited = await call('PUT', path, { ...pilates, name: 'Hot pilates', time: '', type: 'solo', player: 'Jun' });
  assert.deepEqual([edited.quest.name, edited.quest.time, edited.quest.players], ['Hot pilates', '', ['Maya']]);
  assert.deepEqual(edited.quest.checkins, { '2027-01-11': ['Maya', 'Jun'] });
  assert.equal((await call('DELETE', path, { player: 'Jun' })).status, 403);

  // Completed quests are hidden so the XP stays; untouched ones really go.
  assert.equal((await call('DELETE', path, { player: 'Maya' })).quest.retired, true);
  assert.equal((await call('PUT', path, { ...pilates, player: 'Maya' })).status, 404);
  const other = (await call('POST', '', { ...pilates, player: 'Jun' })).quest;
  assert.equal((await call('GET', '')).quests.length, 2);
  assert.equal((await call('DELETE', `/${other.id}`, { player: 'Maya' })).removed, other.id);
  assert.deepEqual((await call('GET', '')).quests.map((q) => q.id), [quest.id]);
}

test('a quest’s life in a local file', async () => {
  await playThrough(fileStore(join(await mkdtemp(join(tmpdir(), 'sqc-')), 'quests.json')));
});

test('a quest’s life in Notion', async (t) => {
  const fake = fakeNotion();
  t.mock.method(globalThis, 'fetch', fake.fetch);
  await playThrough(notionStore({ token: 'secret', dataSourceId: DATA_SOURCE }));
  assert.equal(fake.calls.filter((c) => c === 'POST pages').length, 2, 'only new quests create rows');
});

test('Notion pages outside the quest database are off limits', async (t) => {
  const fake = fakeNotion();
  t.mock.method(globalThis, 'fetch', fake.fetch);
  const id = crypto.randomUUID();
  fake.pages.set(id, { id, parent: { type: 'page_id', page_id: 'x' }, properties: {} });
  const call = client(notionStore({ token: 'secret', dataSourceId: DATA_SOURCE }));
  assert.equal((await call('DELETE', `/${id}`, { player: 'Maya' })).status, 404);
});

test('rows typed straight into Notion work', async (t) => {
  const fake = fakeNotion();
  t.mock.method(globalThis, 'fetch', fake.fetch);
  const row = (id, properties) => fake.pages.set(id, { id, properties });
  row('a', { Name: { title: [{ plain_text: 'Brunch' }] }, Date: { date: { start: '2027-01-10T11:00:00.000-07:00' } } });
  row('b', { Name: { title: [] }, Date: { date: null } });
  const quests = await notionStore({ token: 'secret', dataSourceId: DATA_SOURCE }).list();
  assert.equal(quests.length, 1);
  assert.deepEqual([quests[0].date, quests[0].time, quests[0].length], ['2027-01-10', '11:00', 60]);
});

test('Notion failures stay vague for players', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'token secret is bad' }, { status: 401 }));
  t.mock.method(console, 'error', () => {});
  const res = await client(notionStore({ token: 'secret', dataSourceId: DATA_SOURCE }))('GET', '');
  assert.equal(res.status, 502);
  assert.ok(!res.error.includes('secret'));
});

test('the invite key', async () => {
  const store = { list: async () => [] };
  const locked = client(store, { clubKey: 'sparkle' });
  assert.equal((await locked('GET', '')).status, 401);
  assert.equal((await locked('GET', '', undefined, { 'x-club-key': 'sparkl' })).status, 401);
  assert.equal((await locked('GET', '', undefined, { 'x-club-key': 'sparkle' })).status, 200);
  assert.equal((await client(store, {})('GET', '')).status, 503, 'no key configured means closed, not open');
});

test('the Netlify function serves the API and needs the key', async (t) => {
  const fake = fakeNotion();
  t.mock.method(globalThis, 'fetch', fake.fetch);
  const env = { NOTION_TOKEN: 'secret', NOTION_DATA_SOURCE_ID: DATA_SOURCE, CLUB_KEY: 'sparkle' };
  const before = { ...process.env };
  t.after(() => { process.env = before; });
  const get = (key) => netlify(new Request('https://x.netlify.app/api/quests', { headers: { 'x-club-key': key } }));

  assert.equal(config.path, '/api/*');
  delete process.env.CLUB_KEY;
  assert.equal((await get('')).status, 503);
  Object.assign(process.env, env);
  assert.equal((await get('wrong')).status, 401);
  assert.deepEqual(await (await get('sparkle')).json(), { quests: [] });
});

test('bad input is refused', async () => {
  const call = client({});
  const status = async (changes) => (await call('POST', '', { ...pilates, player: 'Maya', ...changes })).status;
  for (const bad of [{ name: ' ' }, { date: '2027-02-30' }, { time: '25:00' }, { length: 0 }, { player: ' , ' }, { notes: 'x'.repeat(1001) }]) {
    assert.equal(await status(bad), 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '', pilates, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('GET', '/../secrets')).status, 404);
});
