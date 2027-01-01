import {
  CATEGORIES, XP, addDays, canEdit, cleanName, formatDate, formatTime, has, leaderboard, levelFor, localDate, questsOn, same, weekday,
} from './quests.js';
import { fromICS, googleLink, isOwnUid, outlookLink, toICS } from './calendar.js';

const $ = (selector) => document.querySelector(selector);
const main = $('#main'), startDialog = $('#start'), questDialog = $('#quest'), menu = $('#menu'), toastBox = $('#toast');

const TABS = { board: 'Quest Board', calendar: 'Calendar', squad: 'Squad', sync: 'Sync' };

const state = {
  tab: 'board', filter: 'all', past: false,
  day: localDate(), month: localDate().slice(0, 7),
  quests: [], status: 'loading', error: '',
  player: localStorage.getItem('player') ?? '',
  importText: '',
};

// ---------- templates: every value is escaped unless it is itself html`` ----------

class Html { constructor(s) { this.s = s; } }
const show = (v) => v instanceof Html ? v.s
  : Array.isArray(v) ? v.map(show).join('')
  : v == null || v === false ? ''
  : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt()};`);
const html = (strings, ...values) => new Html(String.raw({ raw: strings }, ...values.map(show)));

// Pixel icons, one character per pixel.
const ICONS = {
  Fitness: ['##...##', '#######', '#######', '#######', '##...##'],
  Dance: ['...####', '...####', '...#..#', '...#...', '.###...', '####...', '####...', '.##....'],
  Outdoors: ['...#...', '..###..', '.#####.', '#######', '#######', '#######'],
  Creative: ['.....##', '....###', '...###.', '.####..', '.###...', '##.#...', '#......'],
  Food: ['#.#.#..', '.#.#.#.', '.......', '#######', '#######', '.#####.', '..###..'],
  Social: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  Learning: ['###.###', '#.###.#', '#..#..#', '#..#..#', '###.###', '..###..'],
  Other: ['...#...', '...#...', '.#####.', '..###..', '.##.##.', '.#...#.'],
};
const icon = (category) => {
  const rows = ICONS[category] ?? ICONS.Other;
  const path = rows.flatMap((row, y) => [...row].map((c, x) => c === '#' ? `M${x} ${y}h1v1h-1z` : '')).join('');
  const top = (7 - rows.length) / 2;
  return html`<svg class="icon ${category.toLowerCase()}" viewBox="-3 ${-3 - top} 13 13" aria-hidden="true"><path d="${path}"/></svg>`;
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const activeQuests = () => state.quests.filter((q) => !q.retired);

// ---------- views ----------

function avatar(name, done) {
  const tint = [...name.toLowerCase()].reduce((sum, c) => sum + c.codePointAt(), 0) % 4;
  return html`<li class="tint${tint} ${done && 'done'}" title="${name}${done && ' (checked in)'}">
    <span aria-hidden="true">${[...name][0].toUpperCase()}</span><span class="sr">${name}${done && ', checked in'}</span></li>`;
}

function card(q, date) {
  const checked = q.checkins[date] ?? [];
  const done = has(checked, state.player);
  const mine = canEdit(q, state.player);
  const people = [...q.players, ...checked.filter((n) => !has(q.players, n))];
  const meta = [
    q.time ? formatTime(q.time) : 'All day',
    q.time && `${q.length} min`,
    q.where,
    q.repeats === 'weekly' && (q.until ? `weekly until ${formatDate(q.until, { month: 'short', day: 'numeric' })}` : 'weekly'),
    `+${XP} XP`,
  ].filter(Boolean).join(' · ');
  const button = (act, label, cls) => html`<button class="btn ${cls}" data-act="${act}" data-id="${q.id}" data-date="${date}">${label}</button>`;
  return html`<article class="card ${done && 'done'}">
    ${icon(q.category)}
    <div>
      <h3>${q.name}</h3>
      <p class="meta"><span class="tag ${q.type}">${q.type}</span> ${meta}</p>
      ${q.notes && html`<p class="notes">${q.notes}</p>`}
      <ul class="people" aria-label="Players">${people.map((n) => avatar(n, has(checked, n)))}</ul>
      <div class="actions">
        ${mine && button('checkin', done ? 'Checked in' : 'Check in', done ? 'green' : 'pink')}
        ${q.type === 'squad' && (has(q.players, state.player) ? button('leave', 'Leave squad') : button('join', 'Join squad'))}
        ${button('menu', 'Add to calendar')}
        ${mine && [button('edit', 'Edit'), button('delete', 'Delete')]}
      </div>
    </div>
  </article>`;
}

const dayHeading = (date) => html`<h2 class="day">${formatDate(date)}</h2>`;

function boardView() {
  const quests = activeQuests().filter((q) => state.filter === 'all' || q.type === state.filter);
  const today = localDate();
  const dates = state.past
    ? Array.from({ length: 7 }, (_, i) => addDays(today, -1 - i))
    : Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const days = dates.map((date) => [date, questsOn(quests, date)]).filter(([, list]) => list.length);
  const filter = (key, label) => html`<button class="pill" data-act="filter" data-key="${key}" aria-pressed="${state.filter === key}">${label}</button>`;
  return html`
    <div class="toolbar">
      ${filter('all', html`All<span class="desktop">&nbsp;quests</span>`)}${filter('solo', 'Solo')}${filter('squad', 'Squad')}
      <span class="push">
        <button class="pill" data-act="past" aria-pressed="${state.past}">Last 7 days</button>
        <button class="btn pink" data-act="new">+ New quest</button>
      </span>
    </div>
    ${days.map(([date, list]) => html`<section>${dayHeading(date)}${list.map((q) => card(q, date))}</section>`)}
    ${!days.length && (state.past
      ? html`<p class="empty">No quests in the last 7 days.</p>`
      : html`<p class="empty">No quests in the next two weeks.<br>Hit + New quest to start one!</p>`)}`;
}

function calendarView() {
  const quests = activeQuests();
  const first = `${state.month}-01`;
  const start = addDays(first, -weekday(first));
  const selected = questsOn(quests, state.day);
  const cell = (date) => {
    const inMonth = date.startsWith(state.month);
    const list = inMonth ? questsOn(quests, date) : [];
    return html`<button class="cell ${!inMonth && 'outside'} ${date === localDate() && 'today'}" data-act="day" data-date="${date}"
      aria-pressed="${date === state.day}" aria-label="${formatDate(date)}${list.length > 0 && `, ${plural(list.length, 'quest')}`}">
      ${+date.slice(8)}<span>${list.slice(0, 4).map((q) => html`<i class="dot ${q.type}"></i>`)}</span></button>`;
  };
  return html`
    <div class="month">
      <button class="btn" data-act="month" data-by="-1" aria-label="Previous month">‹</button>
      <h2>${formatDate(first, { month: 'long', year: 'numeric' })}</h2>
      <button class="btn" data-act="month" data-by="1" aria-label="Next month">›</button>
    </div>
    <div class="grid">
      ${[...'SMTWTFS'].map((d) => html`<b aria-hidden="true">${d}</b>`)}
      ${Array.from({ length: 42 }, (_, i) => cell(addDays(start, i)))}
    </div>
    <p class="legend"><i class="dot solo"></i> solo <i class="dot squad"></i> squad</p>
    ${dayHeading(state.day)}
    ${selected.length ? selected.map((q) => card(q, state.day)) : html`<p class="empty small">Nothing planned. Free day!</p>`}`;
}

function squadView() {
  const quests = activeQuests();
  const players = leaderboard(state.quests);
  const top = players[0]?.xp || 1;
  return html`
    <section class="panel">
      <h2>Squad leaderboard</h2>
      <p>Every check-in earns ${XP} XP. ${plural(quests.length, 'quest')} on the board,
        ${quests.filter((q) => q.type === 'squad').length} of them squad quests.</p>
    </section>
    ${players.length ? html`<ol class="ranks">${players.map((p, i) => html`<li class="panel">
      <b class="rank">${i === 0 && p.xp > 0 ? html`<span aria-label="1">★</span>` : i + 1}</b>
      <div><h3>${p.name}${same(p.name, state.player) && ' (you)'}</h3>
        <progress max="${top}" value="${p.xp}" aria-label="XP compared with first place"></progress></div>
      <p class="score">LV ${levelFor(p.xp)}<br>${p.xp} XP</p>
    </li>`)}</ol>` : html`<p class="empty">No players yet.</p>`}`;
}

function syncView() {
  return html`
    <section class="panel">
      <h2>Add to your calendar</h2>
      <p>On any quest, tap Add to calendar to open it in Google Calendar or Outlook with the time and place filled in.
        Google gets the weekly repeat too; in Outlook, set the repeat yourself. Calendar apps will ask you to confirm each one.</p>
    </section>
    <section class="panel">
      <h2 id="export-title">Export everything (.ics)</h2>
      <p>Copy this text into a file ending in .ics, then import it into Apple Calendar, Google Calendar or Outlook.</p>
      <textarea id="export" readonly rows="4" aria-labelledby="export-title">${toICS(activeQuests())}</textarea>
      <button class="btn" data-act="select-all">Select all</button>
    </section>
    <section class="panel">
      <h2 id="import-title">Import from your calendar</h2>
      <p>Export an .ics file from your calendar, open it in a text editor and paste the contents here. Events become solo quests
        your friends can see (weekly repeats are kept). Past events and event descriptions are left out.</p>
      <textarea id="import" rows="4" placeholder="BEGIN:VCALENDAR..." spellcheck="false" aria-labelledby="import-title">${state.importText}</textarea>
      <button class="btn pink" data-act="import">Import events</button>
    </section>
    <section class="panel">
      <h2>Live two-way sync</h2>
      <p>Automatic background syncing with a calendar account isn't built in yet. Import and export keep you close:
        re-import after your calendar changes.</p>
    </section>`;
}

const VIEWS = { board: boardView, calendar: calendarView, squad: squadView, sync: syncView };

const focusKey = (el) => el?.dataset?.act && ['act', 'id', 'date', 'key', 'by'].map((k) => el.dataset[k]).join('|');

function render() {
  const focused = main.contains(document.activeElement) && focusKey(document.activeElement);
  $('#tabs').innerHTML = show(Object.entries(TABS).map(([key, label]) =>
    html`<button data-act="tab" data-key="${key}" aria-current="${state.tab === key ? 'page' : 'false'}">${label}</button>`));
  $('#player').innerHTML = show(state.player ? html`<span class="desktop">Player:&nbsp;</span>${state.player}` : 'Pick a name');
  $('#lcd').textContent = state.player || 'Player 1';
  main.innerHTML = show(state.status === 'ready' ? VIEWS[state.tab]() : html`<p class="empty">${{
    loading: 'Loading quests...',
    locked: 'This board is invite-only. Open the invite link your friend sent you.',
    error: state.error,
  }[state.status]}</p>${state.status === 'error' && html`<p class="empty small"><button class="btn pink" data-act="retry">Try again</button></p>`}`);
  if (focused) [...main.querySelectorAll('[data-act]')].find((el) => focusKey(el) === focused)?.focus({ preventScroll: true });
}

function goTo(tab) {
  state.tab = tab;
  render();
  main.scrollTop = 0;
}

// ---------- toast ----------

let toastTimer;
function toast(message) {
  toastBox.textContent = message;
  if (toastBox.matches(':popover-open')) toastBox.hidePopover(); // reopening lifts it above any dialog
  toastBox.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.hidePopover(), 4000);
}

// ---------- server ----------

// The key lives after the # of the invite link, which browsers never send to servers.
function clubKey() {
  const key = new URLSearchParams(location.hash.slice(1)).get('key');
  if (key) localStorage.setItem('key', key);
  return localStorage.getItem('key') ?? '';
}

async function api(method, path = '', body) {
  let res;
  try {
    res = await fetch(`/api/quests${path}`, {
      method,
      headers: { 'X-Club-Key': clubKey(), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify({ ...body, player: state.player }),
    });
  } catch {
    throw new Error("Can't reach the club. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  throw Object.assign(new Error(data.error ?? 'Something went wrong. Try again.'), { status: res.status });
}

let edits = 0; // bumped by every change, so a slow refresh can't bring back older data
let shown = '';
async function refresh() {
  const before = edits;
  try {
    const { quests } = await api('GET');
    if (before !== edits) return;
    state.quests = quests;
    state.status = 'ready';
  } catch (err) {
    if (err.status === 401) state.status = 'locked';
    else if (state.status === 'ready') return; // keep showing what we have
    else Object.assign(state, { status: 'error', error: err.message });
  }
  const next = JSON.stringify([state.status, state.quests, localDate()]);
  if (next === shown || document.activeElement?.tagName === 'TEXTAREA') return;
  shown = next;
  render();
}

function keep({ quest, removed }) {
  edits++;
  state.quests = state.quests.filter((q) => q.id !== (quest?.id ?? removed));
  if (quest) state.quests.push(quest);
}

// Run one change with its button disabled, then redraw.
async function change(button, job) {
  button.disabled = true;
  try {
    keep(await job());
    render();
    return true;
  } catch (err) {
    toast(err.message);
    if (err.status === 404) refresh();
    return false;
  } finally {
    button.disabled = false;
  }
}

// ---------- player name ----------

let afterNaming;
function withPlayer(next) {
  if (state.status !== 'ready') return;
  if (state.player) return next();
  afterNaming = next;
  openStart();
}

function openStart() {
  startDialog.querySelector('input').value = state.player;
  startDialog.showModal();
}

startDialog.addEventListener('submit', (e) => {
  const name = cleanName(new FormData(e.target).get('player'));
  if (!name) {
    e.preventDefault();
    e.target.elements.player.focus();
    return toast('Pick a name to play!');
  }
  // Adopt the spelling the club already uses for this player.
  state.player = leaderboard(state.quests).find((p) => same(p.name, name))?.name ?? name;
  localStorage.setItem('player', state.player);
  render();
  const next = afterNaming;
  if (next) setTimeout(next);
});
startDialog.addEventListener('close', () => { afterNaming = null; });

// ---------- quest form ----------

const form = questDialog.querySelector('form');
form.elements.category.innerHTML = show(CATEGORIES.map((c) => html`<option>${c}</option>`));
let editing = null;

function openQuest(quest) {
  editing = quest ?? null;
  $('#quest-title').textContent = quest ? 'Edit quest' : 'New quest';
  const values = quest ?? {
    name: '', type: state.filter === 'squad' && state.tab === 'board' ? 'squad' : 'solo', category: 'Fitness', repeats: 'once',
    date: state.tab === 'calendar' ? state.day : localDate(), time: '18:00', length: 60, where: '', notes: '',
  };
  for (const field of ['name', 'type', 'category', 'repeats', 'date', 'time', 'length', 'where', 'notes']) {
    form.elements.namedItem(field).value = values[field]; // elements.length is a count, not our field
  }
  questDialog.showModal();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fields = Object.fromEntries(new FormData(form));
  const missing = ['name', 'date'].find((f) => !fields[f].trim());
  if (missing) { form.elements[missing].focus(); return toast('Give it a name and a date!'); }
  const target = editing;
  const saved = await change(form.querySelector('.pink'), () =>
    target ? api('PUT', `/${target.id}`, fields) : api('POST', '', fields));
  if (!saved) return;
  questDialog.close();
  toast(target ? 'Quest updated!' : 'Quest added to the board!');
});

// B stays pressable while a dialog covers the page: a click on the backdrop over B closes it.
for (const dialog of [startDialog, questDialog]) {
  dialog.addEventListener('click', (e) => {
    const b = $('#b').getBoundingClientRect();
    const overB = e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
    if (e.target === dialog && overB) dialog.close();
  });
}

// ---------- add-to-calendar menu ----------

let menuButton = null, menuClosedAt = 0;
function openMenu(button, quest, date) {
  // Pressing the same button again has already light-dismissed the menu; leave it shut.
  if (button === menuButton && performance.now() - menuClosedAt < 300) return;
  menuButton = button;
  menu.innerHTML = show([['Google Calendar', googleLink(quest, date)], ['Outlook Calendar', outlookLink(quest, date)]]
    .map(([label, href]) => html`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`));
  menu.showPopover();
  const at = button.getBoundingClientRect(), size = menu.getBoundingClientRect();
  const below = at.bottom + size.height + 8 < innerHeight;
  menu.style.top = `${below ? at.bottom + 2 : at.top - size.height - 4}px`;
  menu.style.left = `${Math.max(8, Math.min(at.left, innerWidth - size.width - 12))}px`;
  menu.querySelector('a').focus({ preventScroll: true });
}
menu.addEventListener('beforetoggle', (e) => { if (e.newState === 'closed') menuClosedAt = performance.now(); });
menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.hidePopover(); });
main.addEventListener('scroll', () => { if (menu.matches(':popover-open')) menu.hidePopover(); });

// ---------- import ----------

const IMPORT_LIMIT = 50;
const plannedAt = (q) => [q.name.toLowerCase(), q.date, q.time].join('|');

async function importEvents(button) {
  const { quests: events, skipped: past } = fromICS(state.importText, localDate());
  if (!events.length) return toast(past ? 'Nothing new: those events are in the past.' : 'No calendar events found in that text.');
  button.disabled = true;
  let added = 0, updated = 0, skipped = past, failure;
  for (const event of events) {
    const board = activeQuests();
    const known = event.uid && board.find((q) => q.uid === event.uid && q.owner && same(q.owner, state.player));
    try {
      if (known) {
        const changed = ['name', 'where', 'length', 'repeats', 'date', 'time', 'until'].some((k) => known[k] !== event[k]);
        if (!changed) { skipped++; continue; }
        keep(await api('PUT', `/${known.id}`, { ...known, ...event }));
        updated++;
      } else if (isOwnUid(event.uid) || board.some((q) => plannedAt(q) === plannedAt(event) && canEdit(q, state.player))) {
        skipped++;
      } else if (added >= IMPORT_LIMIT) {
        failure = `Stopped at ${IMPORT_LIMIT} new quests. Import again for more.`;
        break;
      } else {
        keep(await api('POST', '', { ...event, type: 'solo', category: 'Other', notes: '' }));
        added++;
      }
    } catch (err) { failure = err.message; break; }
    toast(`Importing... ${added + updated} done`);
  }
  if (!failure) state.importText = '';
  render();
  toast([`${plural(added, 'event')} imported to your board`, updated && `${updated} updated`, skipped && `${skipped} skipped`, failure]
    .filter(Boolean).join(' · '));
}

// ---------- actions ----------

let armed = '', armedTimer; // id of the quest whose Delete was tapped once

const ACTIONS = {
  tab: (el) => goTo(el.dataset.key),
  filter: (el) => { state.filter = el.dataset.key; render(); },
  past: () => { state.past = !state.past; render(); main.scrollTop = 0; },
  new: () => withPlayer(() => openQuest()),
  rename: () => state.status === 'ready' && openStart(),
  retry: () => { state.status = 'loading'; render(); refresh(); },
  close() {
    const dialog = $('dialog[open]');
    if (dialog) dialog.close();
    else if (menu.matches(':popover-open')) menu.hidePopover();
  },
  step(el) {
    const by = +el.dataset.by;
    if (el.dataset.axis === 'y') return main.scrollBy({ top: by * main.clientHeight * 0.7 });
    const keys = Object.keys(TABS);
    goTo(keys[(keys.indexOf(state.tab) + by + keys.length) % keys.length]);
  },
  day(el) { state.day = el.dataset.date; state.month = state.day.slice(0, 7); render(); },
  month(el) {
    const [y, m] = state.month.split('-').map(Number);
    state.month = new Date(Date.UTC(y, m - 1 + +el.dataset.by)).toISOString().slice(0, 7);
    render();
  },
  menu: (el, q) => openMenu(el, q, el.dataset.date),
  edit: (_, q) => withPlayer(() => openQuest(q)),
  join: (el, q) => withPlayer(() => change(el, () => api('POST', `/${q.id}/join`, { on: true }))),
  leave: (el, q) => change(el, () => api('POST', `/${q.id}/join`, { on: false })),
  checkin: (el, q) => withPlayer(async () => {
    const { date } = el.dataset;
    const on = !has(q.checkins[date] ?? [], state.player);
    if (await change(el, () => api('POST', `/${q.id}/checkin`, { date, on }))) {
      toast(on ? `Quest complete! +${XP} XP` : 'Check-in undone');
    }
  }),
  delete: (el, q) => withPlayer(async () => {
    clearTimeout(armedTimer);
    if (armed !== q.id) {
      armed = q.id;
      armedTimer = setTimeout(() => { armed = ''; }, 4000);
      return toast(`Tap delete again to remove "${q.name}"`);
    }
    armed = '';
    if (await change(el, () => api('DELETE', `/${q.id}`, {}))) toast(`"${q.name}" removed`);
  }),
  'select-all': () => $('#export').select(),
  import: (el) => withPlayer(() => importEvents(el)),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const quest = el.dataset.id && state.quests.find((q) => q.id === el.dataset.id);
  if (el.dataset.id && !quest) return;
  ACTIONS[el.dataset.act](el, quest);
});

document.addEventListener('input', (e) => { if (e.target.id === 'import') state.importText = e.target.value; });

document.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || $('dialog[open]') || e.target.closest('input, textarea, select')) return;
  ACTIONS.step({ dataset: { by, axis: 'x' } });
});

// ---------- start ----------

const tick = () => { $('#clock').textContent = formatTime(new Date().toTimeString().slice(0, 5)); };
tick();
setInterval(tick, 5000);
setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
addEventListener('hashchange', refresh);

render();
await refresh();
if (state.status === 'ready' && !state.player) openStart();
