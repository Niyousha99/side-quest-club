// Calendar links, .ics export and .ics import.
import { addDays, localDate, weekday } from './quests.js';

const compact = (date, time) => date.replaceAll('-', '') + (time ? `T${time.replace(':', '')}00` : '');

function endOf(date, time, minutes) {
  const d = new Date(`${date}T${time}:00Z`);
  const end = new Date(d.getTime() + minutes * 6e4).toISOString();
  return [end.slice(0, 10), end.slice(11, 16)];
}

const dateRange = (q, date) => q.time
  ? [compact(date, q.time), compact(...endOf(date, q.time, q.length))]
  : [compact(date), compact(addDays(date, 1))];

// Outlook shows a literal "+" where URLSearchParams encodes a space.
const query = (params) => String(params).replaceAll('+', '%20');

const rrule = (q) => q.repeats === 'weekly'
  ? `FREQ=WEEKLY${q.until ? `;UNTIL=${compact(q.until, q.time && '23:59')}` : ''}`
  : '';

export function googleLink(q, date) {
  const params = new URLSearchParams({
    action: 'TEMPLATE', text: q.name, dates: dateRange(q, date).join('/'),
    location: q.where, details: q.notes, ctz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (q.repeats === 'weekly') params.set('recur', `RRULE:${rrule(q)}`);
  return `https://calendar.google.com/calendar/render?${query(params)}`;
}

// Outlook's link format has no way to pass a repeat.
export function outlookLink(q, date) {
  const params = new URLSearchParams({
    path: '/calendar/action/compose', rru: 'addevent', subject: q.name, location: q.where, body: q.notes,
  });
  if (q.time) {
    const start = new Date(`${date}T${q.time}:00`);
    params.set('startdt', start.toISOString());
    params.set('enddt', new Date(start.getTime() + q.length * 6e4).toISOString());
  } else {
    params.set('startdt', date);
    params.set('enddt', addDays(date, 1));
    params.set('allday', 'true');
  }
  return `https://outlook.live.com/calendar/0/deeplink/compose?${query(params)}`;
}

// ---------- export ----------

const UID_SUFFIX = '@side-quest-club';
const escapeText = (s) => s.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

// Lines may hold at most 75 bytes; longer ones continue after a leading space.
function fold(line) {
  const bytes = new TextEncoder();
  let out = '', size = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    if (size + n > 74) { out += '\r\n '; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

export function toICS(quests, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Side Quest Club//EN'];
  for (const q of quests) {
    const [start, end] = dateRange(q, q.date);
    const type = q.time ? '' : ';VALUE=DATE';
    lines.push('BEGIN:VEVENT', `UID:${q.id}${UID_SUFFIX}`, `DTSTAMP:${stamp}`,
      `DTSTART${type}:${start}`, `DTEND${type}:${end}`, `SUMMARY:${escapeText(q.name)}`);
    if (q.where) lines.push(`LOCATION:${escapeText(q.where)}`);
    if (q.notes) lines.push(`DESCRIPTION:${escapeText(q.notes)}`);
    if (q.repeats === 'weekly') lines.push(`RRULE:${rrule(q)}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n');
}

// ---------- import ----------

const unescapeText = (s = '') => s.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c)).trim();

function parseEvents(ics) {
  const events = [];
  const open = [];
  let event;
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const m = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^";:]*))*):(.*)$/.exec(line.trimEnd());
    if (!m) continue;
    const [, rawName, rawParams, value] = m;
    const name = rawName.toUpperCase();
    if (name === 'BEGIN') {
      open.push(value.toUpperCase());
      if (open.at(-1) === 'VEVENT') event = {};
    } else if (name === 'END') {
      if (open.pop() === 'VEVENT' && event) { events.push(event); event = null; }
    } else if (event && open.at(-1) === 'VEVENT') { // not a nested VALARM
      const params = Object.fromEntries([...rawParams.matchAll(/;([\w-]+)=("[^"]*"|[^";:]*)/g)]
        .map(([, k, v]) => [k.toUpperCase(), v.replaceAll('"', '')]));
      event[name] = { value, params };
    }
  }
  return events;
}

// The instant at which clocks in `zone` show the wall time `utcMs` spells out.
function instantIn(zone, utcMs) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
  const shown = (ms) => {
    const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, +x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  let guess = utcMs;
  for (let i = 0; i < 2; i++) guess += utcMs - shown(guess);
  return new Date(guess);
}

function parseWhen({ value, params }) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z)?)?$/.exec(value);
  if (!m) return null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : '', zone: m[6] ? 'UTC' : params.TZID };
}

// Move a calendar's wall time onto this device's clock.
function toDevice({ date, time, zone }) {
  if (!time) return { date, time, at: new Date(`${date}T00:00`) };
  let at = new Date(`${date}T${time}`);
  if (zone) {
    try { at = instantIn(zone, Date.parse(`${date}T${time}Z`)); } catch { /* unknown zone name: keep the wall time */ }
  }
  return { date: localDate(at), time: at.toTimeString().slice(0, 5), at };
}

function minutesLong(event, start) {
  const end = event.DTEND && parseWhen(event.DTEND);
  if (end) return Math.round((toDevice(end).at - toDevice(start).at) / 6e4);
  const d = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(event.DURATION?.value ?? '');
  return d ? (d[1] ?? 0) * 1440 + (d[2] ?? 0) * 60 + +(d[3] ?? 0) : 60;
}

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

// Turn calendar text into quest fields. Plain weekly repeats are kept (one quest
// per weekday); any other repeat becomes a single quest on its first date.
// Descriptions are left out because they often hold meeting links and the board is shared.
// Returns { quests, skipped }, where skipped counts events already over by `since`.
export function fromICS(ics, since) {
  const quests = [];
  let skipped = 0;
  for (const event of parseEvents(ics)) {
    const start = event.DTSTART && parseWhen(event.DTSTART);
    if (!start || event.STATUS?.value === 'CANCELLED' || event['RECURRENCE-ID']) { skipped++; continue; }

    const rule = Object.fromEntries((event.RRULE?.value ?? '').toUpperCase().split(';').map((p) => p.split('=')));
    const weekly = rule.FREQ === 'WEEKLY' && (rule.INTERVAL ?? '1') === '1';
    const base = {
      name: unescapeText(event.SUMMARY?.value).slice(0, 120) || 'Untitled event',
      where: unescapeText(event.LOCATION?.value).slice(0, 200),
      length: Math.min(1440, Math.max(1, minutesLong(event, start))),
      repeats: weekly ? 'weekly' : 'once',
    };
    const uid = (event.UID?.value ?? '').slice(0, 280);

    const offsets = weekly && rule.BYDAY
      ? rule.BYDAY.split(',').map((d) => DAYS.indexOf(d)).filter((d) => d >= 0)
        .map((d) => (d - weekday(start.date) + 7) % 7).sort((a, b) => a - b)
      : [0];
    const starts = (offsets.length ? offsets : [0]).map((n) => toDevice({ ...start, date: addDays(start.date, n) }));

    let until = '';
    if (weekly && rule.UNTIL) {
      const end = parseWhen({ value: rule.UNTIL, params: {} });
      if (end) until = toDevice(end).date;
    } else if (weekly && +rule.COUNT > 0) {
      const last = rule.COUNT - 1;
      until = addDays(starts[last % starts.length].date, 7 * Math.floor(last / starts.length));
    }

    let kept = 0;
    starts.forEach(({ date, time }, i) => {
      const lastDate = weekly ? until || '9999-12-31' : date;
      if (lastDate < since || lastDate < date) return;
      kept++;
      quests.push({ ...base, date, time, until, uid: uid && starts.length > 1 ? `${uid}#${i}` : uid });
    });
    if (!kept) skipped++;
  }
  return { quests, skipped };
}

export const isOwnUid = (uid) => uid.endsWith(UID_SUFFIX);
