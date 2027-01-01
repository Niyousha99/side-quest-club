// Small building blocks shared by the page and its pickers.

// ---------- templates: every value is escaped unless it is itself html`` ----------

class Html { constructor(s) { this.s = s; } }
export const show = (v) => v instanceof Html ? v.s
  : Array.isArray(v) ? v.map(show).join('')
  : v == null || v === false ? ''
  : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt()};`);
export const html = (strings, ...values) => new Html(String.raw({ raw: strings }, ...values.map(show)));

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
  once: ['..##...', '.###...', '..##...', '..##...', '..##...', '.####..'],
  weekly: ['.####.#', '#....##', '#...###', '#......', '#.....#', '.#####.'],
  calendar: ['.#...#.', '#######', '#.....#', '#.#.#.#', '#.....#', '#######'],
  clock: ['.#####.', '#..#..#', '#..#..#', '#..##.#', '#.....#', '.#####.'],
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
};
export const icon = (category) => {
  const rows = ICONS[category] ?? ICONS.Other;
  const path = rows.flatMap((row, y) => [...row].map((c, x) => c === '#' ? `M${x} ${y}h1v1h-1z` : '')).join('');
  const top = (7 - rows.length) / 2;
  return html`<svg class="icon ${category.toLowerCase()}" viewBox="-3 ${-3 - top} 13 13" aria-hidden="true"><path d="${path}"/></svg>`;
};

// ---------- popovers ----------

const owners = new Map(); // popover -> the button that opened it

// Open a popover just below a button, or above it when there's no room.
export function popUp(box, button) {
  owners.set(box, button);
  box.showPopover();
  const at = button.getBoundingClientRect(), size = box.getBoundingClientRect();
  const below = at.bottom + size.height + 8 < innerHeight;
  box.style.top = `${below ? at.bottom + 2 : Math.max(8, at.top - size.height - 4)}px`;
  box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - size.width - 12))}px`;
}

// Pressing the button of an open popover should close it, but the browser has already closed
// it by the time the click arrives. So note whether it was open as the press began.
let openAtPress = null;
document.addEventListener('pointerdown', (e) => {
  const button = e.target.closest('button');
  openAtPress = [...owners].some(([box, owner]) => owner === button && box.matches(':popover-open')) ? button : null;
}, true);

export function justClosed(button) {
  const closed = button === openAtPress;
  openAtPress = null;
  return closed;
}
