process.env.TZ = 'America/Phoenix'; // UTC-7 all year
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromICS, googleLink, outlookLink, toICS } from '../public/calendar.js';

const quest = {
  id: 'abc', name: 'Pilates, hot; fun', date: '2027-01-04', time: '23:30', length: 55, repeats: 'weekly', until: '',
  where: 'Studio Bloom', notes: 'Grip socks!\nWater',
};
const vevent = (...lines) => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Yoga flow', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const SINCE = '2027-01-01';
const read = (...lines) => fromICS(vevent(...lines), SINCE);
const when = ({ quests }) => quests.map((q) => [q.date, q.time, q.repeats, q.until]);

test('links carry time, place and repeat', () => {
  const google = new URL(googleLink(quest, '2027-01-11')).searchParams;
  assert.equal(google.get('dates'), '20270111T233000/20270112T002500');
  assert.equal(google.get('recur'), 'RRULE:FREQ=WEEKLY');
  const outlook = new URL(outlookLink(quest, '2027-01-11'));
  assert.equal(outlook.searchParams.get('startdt'), '2027-01-12T06:30:00.000Z');
  assert.ok(!outlook.search.includes('+'));
});

test('export escapes, folds and comes back unchanged', () => {
  const ics = toICS([{ ...quest, name: `${quest.name} ${'é'.repeat(60)}` }, { ...quest, time: '', repeats: 'once' }]);
  assert.ok(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75));
  assert.match(ics, /SUMMARY:Pilates\\, hot\\; fun/);
  assert.match(ics, /DESCRIPTION:Grip socks!\\nWater/);
  const { quests } = fromICS(ics, SINCE);
  assert.equal(quests[0].name, `${quest.name} ${'é'.repeat(60)}`);
  assert.deepEqual([quests[0].time, quests[0].length, quests[0].repeats], ['23:30', 55, 'weekly']);
  assert.deepEqual([quests[1].date, quests[1].time], ['2027-01-04', '']);
});

test('times land on this device’s clock', () => {
  assert.deepEqual(when(read('DTSTART:20270107T170000')), [['2027-01-07', '17:00', 'once', '']]);
  assert.deepEqual(when(read('DTSTART:20270108T003000Z')), [['2027-01-07', '17:30', 'once', '']]);
  assert.deepEqual(when(read('DTSTART;TZID=America/New_York:20270107T190000')), [['2027-01-07', '17:00', 'once', '']]);
  assert.deepEqual(when(read('DTSTART;TZID=Made/Up:20270107T170000')), [['2027-01-07', '17:00', 'once', '']]);
});

test('weekly rules keep their days and their end', () => {
  assert.deepEqual(when(read('DTSTART:20270105T180000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=3')),
    [['2027-01-05', '18:00', 'weekly', '2027-01-12'], ['2027-01-07', '18:00', 'weekly', '2027-01-12']]);
  assert.deepEqual(when(read('DTSTART:20200106T180000', 'RRULE:FREQ=WEEKLY')), [['2020-01-06', '18:00', 'weekly', '']]);
});

test('finished, cancelled and unsupported repeats', () => {
  assert.deepEqual(read('DTSTART:20200106T180000', 'RRULE:FREQ=WEEKLY;UNTIL=20200301T000000Z'), { quests: [], skipped: 1 });
  assert.deepEqual(read('DTSTART:20261225T180000'), { quests: [], skipped: 1 });
  assert.deepEqual(read('DTSTART:20270107T180000', 'STATUS:CANCELLED'), { quests: [], skipped: 1 });
  assert.equal(when(read('DTSTART:20270107T180000', 'RRULE:FREQ=WEEKLY;INTERVAL=2'))[0][2], 'once');
});

test('reminders and descriptions stay out', () => {
  const { quests: [q] } = read('DTSTART:20270107T180000', 'DURATION:PT1H30M', 'DESCRIPTION:https://meet.example/secret',
    'BEGIN:VALARM', 'SUMMARY:Ping', 'DURATION:PT5M', 'END:VALARM');
  assert.equal(q.name, 'Yoga flow');
  assert.equal(q.length, 90);
  assert.ok(!JSON.stringify(q).includes('secret'));
});

test('nonsense is not an event', () => {
  assert.deepEqual(fromICS('hello\nthere: BEGIN:VEVENT', SINCE), { quests: [], skipped: 0 });
});

test('a booby-trapped line cannot freeze the page', () => {
  const start = performance.now();
  fromICS(`BEGIN:VEVENT\nX${';a="b"'.repeat(40)}\nEND:VEVENT`, SINCE);
  assert.ok(performance.now() - start < 1000);
});
