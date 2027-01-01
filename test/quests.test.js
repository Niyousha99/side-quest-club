import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, applyChange, canEdit, cleanName, formatDate, formatTime, isApplied, isDate, leaderboard, levelFor, occursOn } from '../public/quests.js';

test('dates', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(formatDate('2027-01-04'), 'Monday, Jan 4');
  assert.ok(isDate('2028-02-29'));
  for (const bad of ['2027-02-29', '2027-13-01', '2027-1-1', '', null]) assert.ok(!isDate(bad));
  assert.equal(formatTime('00:05'), '12:05 AM');
  assert.equal(formatTime('12:00'), '12:00 PM');
});

test('weekly quests repeat from their start until their end', () => {
  const q = { date: '2027-01-04', repeats: 'weekly', until: '2027-01-18' };
  const on = (d) => occursOn(q, d);
  assert.deepEqual(['2026-12-28', '2027-01-04', '2027-01-05', '2027-01-11', '2027-01-18', '2027-01-25'].map(on),
    [false, true, false, true, true, false]);
});

test('weekly repeats survive daylight saving changes', () => {
  assert.ok(occursOn({ date: '2027-03-08', repeats: 'weekly', until: '' }, '2027-03-15'));
});

test('leaderboard sums check-ins, merges spellings and keeps XP from retired quests', () => {
  const quests = [
    { players: ['Maya', 'Jun'], checkins: { '2027-01-04': ['maya'], '2027-01-11': ['Maya'] }, retired: false },
    { xp: 500, players: ['Gone'], checkins: { '2027-01-01': ['Priya'] }, retired: true },
  ];
  assert.deepEqual(leaderboard(quests), [{ name: 'Maya', xp: 40 }, { name: 'Priya', xp: 20 }, { name: 'Jun', xp: 0 }]);
  assert.deepEqual([45, 50, 85].map(levelFor), [1, 2, 2]);
});

test('names and ownership', () => {
  assert.equal(cleanName('  Maya,\n J '), 'Maya J');
  assert.ok(canEdit({ type: 'solo', owner: 'Maya' }, 'maya'));
  assert.ok(!canEdit({ type: 'solo', owner: 'Maya' }, 'Jun'));
  assert.ok(canEdit({ type: 'squad', owner: 'Maya' }, 'Jun'));
});

test('joins and check-ins add or remove one name and nothing else', () => {
  const quest = { players: ['Maya'], checkins: { '2027-01-04': ['Maya', 'Jun'], '2027-01-11': ['Jun'] } };
  const day = { action: 'checkin', date: '2027-01-11' };
  assert.deepEqual(applyChange(quest, { ...day, player: 'Maya', on: true }).checkins['2027-01-11'], ['Jun', 'Maya']);
  assert.deepEqual(applyChange(quest, { ...day, player: 'jun', on: false }), { checkins: { '2027-01-04': ['Maya', 'Jun'] } });
  assert.deepEqual(applyChange(quest, { action: 'join', player: 'Jun', on: true }), { players: ['Maya', 'Jun'] });
  assert.ok(isApplied(quest, { ...day, player: 'jun', on: true }));
  assert.ok(!isApplied(quest, { ...day, player: 'Maya', on: true }));
  assert.ok(isApplied(quest, { action: 'join', player: 'Jun', on: false }));
});
