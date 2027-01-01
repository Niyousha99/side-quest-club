import {
  LEVEL_XP, XP, addDays, applyChange, canEdit, cleanName, formatDate, formatTime, has, isApplied, leaderboard, levelFor,
  localDate, monthDays, questsOn, same, shiftMonth, weekday,
} from './quests.js';
import { fromICS, googleLink, isOwnUid, outlookLink, toICS } from './calendar.js';
import { createPickers } from './pickers.js';
import { html, icon, justClosed, popUp, show } from './ui.js';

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

// ---------- views ----------

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const activeQuests = () => state.quests.filter((q) => !q.retired);

const emoji = (type) => html`<span aria-hidden="true">${{ solo: '💃', squad: '👯' }[type]} </span>`;

// A player's colour comes from their name, so it is the same everywhere and for everyone.
const tint = (name) => `tint${[...name.toLowerCase()].reduce((sum, c) => sum + c.codePointAt(), 0) % 6}`;
const nameTag = (name, done) => html`<span class="name ${tint(name)} ${done && 'done'}">${name}${
  done && html`<span aria-hidden="true"> ✓</span><span class="sr">, checked in</span>`}</span>`;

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
      <p class="meta"><span class="tag ${q.type}">${emoji(q.type)}${q.type}</span> ${meta}</p>
      ${q.notes && html`<p class="notes">${q.notes}</p>`}
      <ul class="people" aria-label="Players">${people.map((n) => html`<li>${nameTag(n, has(checked, n))}</li>`)}</ul>
      <div class="actions">
        ${mine && button('checkin', done ? 'Checked in' : 'Check in', done ? 'green' : 'pink')}
        ${q.type === 'squad' && (has(q.players, state.player) ? button('leave', 'Leave quest') : button('join', 'Join quest'))}
        ${button('menu', 'Add to calendar')}
        ${mine && [button('edit', 'Edit'), button('delete', 'Delete')]}
      </div>
    </div>
  </article>`;
}

const dayHeading = (date, count = 0) => html`<h2 class="day">${formatDate(date)}${count > 1 && ` · ${count} quests`}</h2>`;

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
      ${filter('all', html`All<span class="desktop">&nbsp;quests</span>`)}${filter('solo', html`${emoji('solo')}Solo`)}${filter('squad', html`${emoji('squad')}Squad`)}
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
  const selected = questsOn(quests, state.day);
  const cell = (date) => {
    const inMonth = date.startsWith(state.month);
    const list = questsOn(quests, date);
    return html`<button class="cell ${!inMonth && 'outside'} ${date === localDate() && 'today'}" data-act="day" data-date="${date}"
      aria-pressed="${date === state.day}" aria-label="${formatDate(date)}${list.length > 0 && `, ${plural(list.length, 'quest')}`}">
      <span class="num">${+date.slice(8)}${list.length > 1 && html`<small class="desktop">+${list.length - 1}</small>`}</span>
      ${list.length > 0 && html`<span class="event desktop ${list[0].type}">${list[0].name}</span>
        <span class="dots phone">${list.slice(0, 3).map((q) => html`<i class="dot ${q.type}"></i>`)}</span>`}</button>`;
  };
  return html`
    <div class="month">
      <button class="btn" data-act="month" data-by="-1" aria-label="Previous month">‹</button>
      <h2>${formatDate(`${state.month}-01`, { month: 'long', year: 'numeric' })}</h2>
      <button class="btn" data-act="month" data-by="1" aria-label="Next month">›</button>
    </div>
    <div class="grid">
      ${[...'SMTWTFS'].map((d) => html`<b aria-hidden="true">${d}</b>`)}
      ${monthDays(state.month).map(cell)}
    </div>
    <div class="day-row">${dayHeading(state.day, selected.length)}<p class="legend"><i class="dot solo"></i> ${emoji('solo')}solo <i class="dot squad"></i> ${emoji('squad')}squad</p></div>
    ${selected.length ? selected.map((q) => card(q, state.day)) : freeDay(quests)}`;
}

function freeDay(quests) {
  const next = Array.from({ length: 60 }, (_, i) => addDays(state.day, i + 1)).find((date) => questsOn(quests, date).length);
  return html`<p class="empty small">Nothing planned. Free day!</p>
    ${next && html`<p class="next"><button class="btn" data-act="day" data-date="${next}">
      Next up: ${questsOn(quests, next)[0].name}, ${formatDate(next, { weekday: 'short', month: 'short', day: 'numeric' })}</button></p>`}`;
}

function squadView() {
  const quests = activeQuests();
  const squads = quests.filter((q) => q.type === 'squad').length;
  const players = leaderboard(state.quests);
  const top = players[0]?.xp || 1;
  return html`
    <section class="panel">
      <h2>Squad leaderboard</h2>
      <ul class="rules">
        <li><b class="pink">+${XP} XP</b> Tap Check in when you do a quest. Solo and squad quests both count.</li>
        <li><b class="blue">LV up</b> Every ${LEVEL_XP} XP takes you up a level.</li>
        <li><b class="purple">★</b> The most XP takes first place. The bars show how close everyone else is.</li>
      </ul>
      <p>On the board now: ${plural(squads, 'squad quest')} and ${plural(quests.length - squads, 'solo quest')}.</p>
    </section>
    ${players.length ? html`<ol class="ranks">${players.map((p, i) => html`<li class="panel">
      <b class="rank">${i === 0 && p.xp > 0 ? html`<span aria-label="1">★</span>` : i + 1}</b>
      <div><h3>${nameTag(p.name)}${same(p.name, state.player) && ' (you)'}</h3>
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

// Join and Leave are the same button to someone tabbing through.
const focusKey = (el) => el?.dataset?.act && ['act', 'id', 'date', 'key', 'by'].map((k) => el.dataset[k]).join('|').replace(/^leave/, 'join');

function render(focused = main.contains(document.activeElement) && focusKey(document.activeElement)) {
  $('#tabs').innerHTML = show(Object.entries(TABS).map(([key, label]) =>
    html`<button data-act="tab" data-key="${key}" aria-current="${state.tab === key ? 'page' : 'false'}">${label}</button>`));
  $('#player').textContent = state.player ? `Player: ${state.player}` : 'Pick a name';
  $('#player').className = state.player && tint(state.player);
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
      body: body && JSON.stringify({ player: state.player, ...body }),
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
    settle(quests);
    state.quests = quests;
    state.status = 'ready';
  } catch (err) {
    if (err.status === 401) state.status = 'locked';
    else if (state.status === 'ready') return; // keep showing what we have
    else Object.assign(state, { status: 'error', error: err.message });
  } finally {
    checkSoon();
  }
  const next = JSON.stringify([state.status, state.quests, localDate()]);
  if (next === shown || document.activeElement?.tagName === 'TEXTAREA') return;
  shown = next;
  render();
}

// Notion can't merge saves: when two friends check in to a quest at the same moment, the
// later save wipes out the earlier one. So each join or check-in is remembered here until a
// look at the board, late enough for any overlapping save to have landed, shows it stuck.
const SETTLE_MS = 4000, MAX_RESENDS = 6, GIVE_UP_MS = 864e5;
let unsettled = JSON.parse(localStorage.getItem('unsettled') ?? '[]'); // survives closing the page
let settleTimer;

const sameTarget = (a, b) => ['id', 'action', 'date', 'player'].every((k) => a[k] === b[k]);
const saveUnsettled = () => localStorage.setItem('unsettled', JSON.stringify(unsettled));
const forget = (change) => { unsettled = unsettled.filter((c) => c !== change); saveUnsettled(); };

function checkSoon() {
  clearTimeout(settleTimer);
  // The random part keeps friends who collided once from colliding again.
  if (unsettled.length) settleTimer = setTimeout(refresh, SETTLE_MS + Math.random() * 3000);
}

async function send(change) {
  const { id, action, player, date, on } = change;
  change.sentAt = Date.now();
  const result = await api('POST', `/${id}/${action}`, { player, date, on });
  change.sentAt = Date.now();
  saveUnsettled();
  checkSoon();
  return result;
}

async function sendChange(tap) {
  const change = { ...tap, firstAt: Date.now(), resends: 0 };
  // Recorded before sending, so the latest tap wins even if an older re-send is still on its way.
  unsettled = [...unsettled.filter((c) => !sameTarget(c, change)), change];
  try { return await send(change); } catch (err) { forget(change); throw err; }
}

// Compare a fresh copy of the board with what we sent. Anything missing is sent again,
// and shown as done meanwhile so the button doesn't flicker.
function settle(quests) {
  for (const change of unsettled) { // forget() replaces the list, so this loop is safe
    const quest = quests.find((q) => q.id === change.id && !q.retired);
    const applied = quest && isApplied(quest, change);
    const landed = Date.now() - change.sentAt >= SETTLE_MS;
    if (!quest || (applied && landed)) { forget(change); continue; }
    if (applied) continue;
    if (landed && (change.resends >= MAX_RESENDS || Date.now() - change.firstAt > GIVE_UP_MS)) {
      forget(change);
      toast(`"${quest.name}" didn't save. Please try again.`);
      continue;
    }
    Object.assign(quest, applyChange(quest, change));
    if (!landed) continue;
    change.resends++;
    send(change).then(keep, (err) => { if (err.status >= 400 && err.status < 500) forget(change); });
  }
}

function keep({ quest, removed }) {
  edits++;
  state.quests = state.quests.filter((q) => q.id !== (quest?.id ?? removed));
  if (quest) state.quests.push(quest);
}

// Run one change with its button disabled, then redraw.
async function change(button, job) {
  const focused = document.activeElement === button && focusKey(button); // disabling drops the focus
  button.disabled = true;
  try {
    keep(await job());
    render(focused || undefined);
    return true;
  } catch (err) {
    toast(err.message);
    if (err.status === 404) refresh();
    return false;
  } finally {
    button.disabled = false;
    if (focused) button.focus({ preventScroll: true }); // does nothing once redrawn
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
const pickers = createPickers(form);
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
  pickers.refresh();
  questDialog.showModal();
}

// Step to the next quarter hour. Any other length can still be typed.
const lengthInput = $('#length');
function stepLength(by) {
  const now = +lengthInput.value || 0;
  const next = (by > 0 ? Math.floor(now / 15) : Math.ceil(now / 15)) * 15 + by * 15;
  lengthInput.value = Math.min(1440, Math.max(next, Math.min(now || 15, 15)));
}
lengthInput.addEventListener('keydown', (e) => {
  const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
  if (by) { e.preventDefault(); stepLength(by); }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fields = Object.fromEntries(new FormData(form));
  if (!fields.name.trim() || !fields.date) { form.elements.namedItem('name').focus(); return toast('Give it a name and a date!'); }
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

let menuButton = null;
function openMenu(button, quest, date) {
  if (justClosed(button)) return;
  menuButton = button;
  menu.innerHTML = show([['Google Calendar', googleLink(quest, date)], ['Outlook Calendar', outlookLink(quest, date)]]
    .map(([label, href]) => html`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`));
  popUp(menu, button);
  menu.querySelector('a').focus({ preventScroll: true });
}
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
  retry: () => { state.status = 'loading'; shown = ''; render(); refresh(); },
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
  day(el) {
    state.day = el.dataset.date;
    state.month = state.day.slice(0, 7);
    render();
    main.querySelector('.card, .empty').scrollIntoView({ block: 'nearest' });
  },
  month(el) {
    state.month = shiftMonth(state.month, +el.dataset.by);
    render();
  },
  menu: (el, q) => openMenu(el, q, el.dataset.date),
  edit: (_, q) => withPlayer(() => openQuest(q)),
  join: (el, q) => withPlayer(() => change(el, () => sendChange({ id: q.id, action: 'join', player: state.player, on: true }))),
  leave: (el, q) => change(el, () => sendChange({ id: q.id, action: 'join', player: state.player, on: false })),
  checkin: (el, q) => withPlayer(async () => {
    const { date } = el.dataset;
    const on = !has(q.checkins[date] ?? [], state.player);
    if (await change(el, () => sendChange({ id: q.id, action: 'checkin', player: state.player, date, on }))) {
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
  pick: (el) => pickers.open(el),
  length: (el) => stepLength(+el.dataset.by),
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
