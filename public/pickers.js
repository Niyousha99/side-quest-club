// The quest form's own dropdowns, date picker and time picker. Each is a button that
// shows a value, a hidden field that holds it, and a shared popover to choose from.
import {
  CATEGORIES, addDays, daysBetween, formatDate, formatTime, localDate, monthDays, shiftMonth,
} from './quests.js';
import { html, icon, justClosed, popUp, show } from './ui.js';

const LISTS = {
  category: CATEGORIES.map((c) => [c, c]),
  repeats: [['once', 'Just once'], ['weekly', 'Every week']],
};
const pad = (n) => String(n).padStart(2, '0');

function shortDate(date) {
  const near = Math.abs(daysBetween(localDate(), date)) < 180;
  return formatDate(date, near
    ? { weekday: 'short', month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

export function createPickers(form) {
  const options = form.querySelector('#options'), chooser = form.querySelector('#chooser');
  const buttonFor = (name) => form.querySelector(`#${name}-button`);
  const field = (name) => form.elements.namedItem(name);
  let button = null; // whose popover is open, or was last

  function label(name) {
    const { value } = field(name);
    const [picture, text] = {
      date: () => ['calendar', shortDate(value)],
      time: () => ['clock', value ? formatTime(value) : 'All day'],
    }[name]?.() ?? [value, LISTS[name].find(([v]) => v === value)?.[1] ?? value];
    buttonFor(name).innerHTML = show(html`${icon(picture)}<span>${text}</span>`);
  }

  function set(name, value) {
    field(name).value = value;
    label(name);
  }

  function open(pressed) {
    if (justClosed(pressed)) return;
    button = pressed;
    const name = button.dataset.key, list = name in LISTS, box = list ? options : chooser;
    box.setAttribute('aria-label', button.labels[0].textContent);
    button.setAttribute('aria-expanded', 'true');
    if (list) openList(name);
    else openChooser(name);
  }

  for (const box of [options, chooser]) {
    box.addEventListener('beforetoggle', (e) => {
      if (e.newState === 'open') return;
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-activedescendant');
    });
    form.parentElement.addEventListener('scroll', () => { if (box.matches(':popover-open')) box.hidePopover(); });
  }

  // ---------- lists: focus stays on the button while one option is highlighted ----------

  let typed = '', typedAt = 0;
  const active = () => options.querySelector('.active');

  function highlight(option) {
    active()?.classList.remove('active');
    option.classList.add('active');
    option.scrollIntoView({ block: 'nearest' });
    button.setAttribute('aria-activedescendant', option.id);
  }

  function openList(name) {
    options.innerHTML = show(LISTS[name].map(([v, text], i) => html`
      <li role="option" id="option-${i}" data-value="${v}" aria-selected="${v === field(name).value}">${icon(v)}<span>${text}</span>${icon('heart')}</li>`));
    options.style.width = `${button.offsetWidth}px`;
    popUp(options, button);
    button.focus({ preventScroll: true }); // Safari doesn't focus buttons on click
    highlight(options.querySelector('[aria-selected=true]') ?? options.firstElementChild);
  }

  function pick(option) {
    set(button.dataset.key, option.dataset.value);
    options.hidePopover();
  }

  options.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps focus on the button
  options.addEventListener('pointermove', (e) => {
    const option = e.target.closest('[role=option]');
    if (option && option !== active()) highlight(option);
  });
  options.addEventListener('click', (e) => {
    const option = e.target.closest('[role=option]');
    if (option) pick(option);
  });

  function listKey(e, pressed) {
    const letter = e.key.length === 1 && e.key !== ' ';
    if (!options.matches(':popover-open')) {
      if (!letter && !['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) return;
      open(pressed);
      if (!letter) return e.preventDefault();
    }
    const list = [...options.children], at = list.indexOf(active());
    const moves = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 };
    if (e.key in moves) highlight(list[Math.max(0, Math.min(moves[e.key], list.length - 1))]);
    else if (e.key === 'Enter' || e.key === ' ') pick(active());
    else if (e.key === 'Escape') options.hidePopover(); // and leave the form open
    else if (e.key === 'Tab') return pick(active());
    else if (letter) {
      typed = (e.timeStamp - typedAt < 700 ? typed : '') + e.key.toLowerCase();
      typedAt = e.timeStamp;
      const match = list.find((o) => o.textContent.trim().toLowerCase().startsWith(typed));
      if (match) highlight(match);
    } else return;
    e.preventDefault();
  }

  // ---------- date and time: focus moves into the popover ----------

  let month = '', cursor = ''; // the month on show, and the day the keyboard is on

  // `reachable` is the one key in its group that Tab stops at; arrows move to the others.
  const key = (action, value, text, { pressed, reachable = true, cls, name } = {}) => html`<button type="button"
    class="${cls}" data-do="${action}" data-value="${value}" aria-label="${name}"
    aria-pressed="${pressed ?? null}" tabindex="${reachable ? 0 : -1}">${text}</button>`;

  function dateView() {
    const { value } = field('date');
    return html`
      <div class="chooser-top">
        ${key('month', -1, '‹', { cls: 'btn', name: 'Previous month' })}
        <h3 aria-live="polite">${formatDate(`${month}-01`, { month: 'long', year: 'numeric' })}</h3>
        ${key('month', 1, '›', { cls: 'btn', name: 'Next month' })}
      </div>
      <div class="keys days">
        ${[...'SMTWTFS'].map((d) => html`<b aria-hidden="true">${d}</b>`)}
        ${monthDays(month).map((date) => key('date', date, +date.slice(8), {
          pressed: date === value, reachable: date === cursor, name: formatDate(date),
          cls: `${date.startsWith(month) ? '' : 'outside'} ${date === localDate() ? 'today' : ''}`,
        }))}
      </div>
      <div class="chooser-end">${key('date', localDate(), 'Today', { cls: 'btn' })}</div>`;
  }

  const clock = () => (field('time').value || '18:00').split(':').map(Number);

  function timeView() {
    const { value } = field('time'), [h, m] = clock();
    const group = (action, name, choices, chosen, text) => html`
      <p class="keys-label" aria-hidden="true">${name}</p>
      <div class="keys times" role="group" aria-label="${name}">${choices.map((n, i) => key(action, n, text(n), {
        pressed: value !== '' && n === chosen,
        reachable: choices.includes(chosen) ? n === chosen : i === 0,
      }))}</div>`;
    return html`
      <div class="chooser-top">
        <output class="readout">${value ? formatTime(value) : 'All day'}</output>
        ${['AM', 'PM'].map((half, i) => key('half', i, half, { cls: 'btn', pressed: value !== '' && (h >= 12) === Boolean(i) }))}
      </div>
      ${group('hour', 'Hour', Array.from({ length: 12 }, (_, i) => i + 1), h % 12 || 12, String)}
      ${group('minute', 'Minutes', Array.from({ length: 12 }, (_, i) => i * 5), m, pad)}
      <div class="chooser-end">${key('allday', '', 'All day', { cls: 'btn' })}${key('done', '', 'Done', { cls: 'btn pink' })}</div>`;
  }

  // Redraw, then put focus back on the key it was on.
  function draw(action, value) {
    chooser.innerHTML = show(button.dataset.key === 'date' ? dateView() : timeView());
    chooser.querySelector(`[data-do="${action}"][data-value="${value}"]`)?.focus({ preventScroll: true });
  }

  function openChooser(name) {
    cursor = field('date').value || localDate();
    month = cursor.slice(0, 7);
    draw();
    popUp(chooser, button);
    chooser.querySelector(name === 'date' ? '.days [tabindex="0"]' : '[data-do=hour][tabindex="0"]').focus({ preventScroll: true });
  }

  function goTo(date) {
    cursor = date;
    month = date.slice(0, 7);
    draw('date', date);
  }

  const DO = {
    date(value) { set('date', value); chooser.hidePopover(); },
    month(by) {
      month = shiftMonth(month, +by);
      cursor = `${month}-01`;
      draw('month', by);
    },
    hour(n) { const [h, m] = clock(); set('time', `${pad((n % 12) + (h >= 12 ? 12 : 0))}:${pad(m)}`); draw('hour', n); },
    minute(n) { set('time', `${pad(clock()[0])}:${pad(n)}`); draw('minute', n); },
    half(pm) { const [h, m] = clock(); set('time', `${pad((h % 12) + pm * 12)}:${pad(m)}`); draw('half', pm); },
    allday() { set('time', ''); chooser.hidePopover(); },
    done() { chooser.hidePopover(); },
  };

  chooser.addEventListener('click', (e) => {
    const pressed = e.target.closest('[data-do]');
    if (pressed) DO[pressed.dataset.do](pressed.dataset.value);
  });

  function chooserKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); return chooser.hidePopover(); } // and leave the form open
    const keys = e.target.closest('.keys');
    if (!keys) return;
    const isDate = keys.matches('.days'), row = isDate ? 7 : 6;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -row, ArrowDown: row }[e.key];
    if (isDate && ['PageUp', 'PageDown'].includes(e.key)) goTo(`${shiftMonth(cursor.slice(0, 7), e.key === 'PageUp' ? -1 : 1)}-01`);
    else if (!by) return;
    else if (isDate) goTo(addDays(e.target.dataset.value, by));
    else {
      const all = [...keys.children];
      all[(all.indexOf(e.target) + by + all.length) % all.length].focus();
    }
    e.preventDefault();
  }

  form.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (chooser.contains(e.target)) return chooserKey(e);
    const pressed = e.target.closest('.picker');
    if (!pressed) return;
    if (pressed.dataset.key in LISTS) listKey(e, pressed);
    else if (e.key === 'ArrowDown') { e.preventDefault(); open(pressed); }
  });

  return { open, refresh: () => ['category', 'repeats', 'date', 'time'].forEach(label) };
}
