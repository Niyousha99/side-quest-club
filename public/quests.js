// Quest rules shared by the browser and the server. Dates are "YYYY-MM-DD" and
// times "HH:MM", both wall-clock, so "6 PM pilates" is 6 PM for everyone.

export const CATEGORIES = ['Fitness', 'Dance', 'Outdoors', 'Creative', 'Food', 'Social', 'Learning', 'Other'];

// Every check-in is worth the same, whatever the quest.
export const XP = 20;
export const LEVEL_XP = 50;

const utc = (date) => new Date(`${date}T00:00:00Z`);

export const addDays = (date, n) => new Date(utc(date).getTime() + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const weekday = (date) => utc(date).getUTCDay();

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(utc(s)) && addDays(s, 0) === s;
}

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatDate(date, options = { weekday: 'long', month: 'short', day: 'numeric' }) {
  return utc(date).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
}

export function formatTime(time) {
  const [h, m] = time.split(':');
  return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

export function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by)).toISOString().slice(0, 7);
}

// Every day in the weeks a month touches, Sunday first.
export function monthDays(month) {
  const first = `${month}-01`, start = addDays(first, -weekday(first));
  const weeks = Math.ceil(daysBetween(start, `${shiftMonth(month, 1)}-01`) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

// Names are typed by hand on each device, so "maya" and "Maya" are one player.
export const same = (a, b) => a.toLowerCase() === b.toLowerCase();
export const has = (names, name) => names.some((n) => same(n, name));

// Commas separate names in Notion, so they can't appear inside one.
export const cleanName = (s) => String(s ?? '').replace(/[\p{Cc},]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

// Squad quests belong to everyone; a solo quest belongs to its owner.
export const canEdit = (quest, player) => quest.type === 'squad' || !quest.owner || same(quest.owner, player);

// Joining a squad and checking in both add or remove one name:
// { action: 'join' | 'checkin', player, on, date (check-ins only) }.
const namesFor = (quest, { action, date }) => action === 'join' ? quest.players : quest.checkins[date] ?? [];

export const isApplied = (quest, change) => has(namesFor(quest, change), change.player) === change.on;

// The fields of `quest` that `change` alters, with their new values.
export function applyChange(quest, change) {
  const names = namesFor(quest, change).filter((n) => !same(n, change.player));
  if (change.on) names.push(change.player);
  if (change.action === 'join') return { players: names };
  const { [change.date]: _, ...checkins } = quest.checkins;
  return { checkins: names.length ? { ...checkins, [change.date]: names } : checkins };
}

export function occursOn(quest, date) {
  if (date === quest.date) return true;
  return quest.repeats === 'weekly' && date > quest.date && (!quest.until || date <= quest.until)
    && daysBetween(quest.date, date) % 7 === 0;
}

export function questsOn(quests, date) {
  return quests.filter((q) => occursOn(q, date)).sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
}

export const levelFor = (xp) => 1 + Math.floor(xp / LEVEL_XP);

export function leaderboard(quests) {
  const players = new Map();
  const add = (name, xp) => {
    const key = name.toLowerCase();
    const p = players.get(key) ?? { name, xp: 0 };
    p.xp += xp;
    players.set(key, p);
  };
  for (const q of quests) {
    if (!q.retired) q.players.forEach((name) => add(name, 0));
    for (const names of Object.values(q.checkins)) names.forEach((name) => add(name, XP));
  }
  return [...players.values()].sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name));
}
