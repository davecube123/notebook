// Tally: plain counters. Tap + to count. Each counter shows today, this week, this month
// or all time (your choice) and keeps a count per day, so past days can be fixed.
import { list, get, save, remove, uid, settings } from '../db.js';
import { esc, today, addDays, parseDay, fmtDay, haptic } from '../util.js';
import { icon } from '../icons.js';
import { rerender } from '../router.js';
import { sheet, toast, confirmDialog, emojiPicker } from '../ui.js';

const PERIODS = [['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']];
const PERIOD_LABEL = { day: 'today', week: 'this week', month: 'this month', all: 'all time' };
const SUGGESTED = [['💧', 'Glasses of water', 'day'], ['☕', 'Coffees', 'day'], ['💪', 'Push-ups', 'day'], ['📖', 'Books read', 'all'], ['🚭', 'Cravings resisted', 'week'], ['🙏', 'Thank-yous said', 'week']];

export const tallies = () => list('tallies').sort((a, b) => (a.order ?? a.created) - (b.order ?? b.created));
const weekStart = (day = today()) => addDays(day, -((parseDay(day).getDay() - (settings().weekStart ?? 1) + 7) % 7));
const sumFrom = (t, from) => Object.entries(t.days || {}).reduce((s, [d, n]) => s + (!from || d >= from ? n : 0), 0);
export function countOf(t, period = t.period) {
  const d = today();
  if (period === 'day') return t.days?.[d] || 0;
  if (period === 'week') return sumFrom(t, weekStart(d));
  if (period === 'month') return sumFrom(t, d.slice(0, 8) + '01');
  return sumFrom(t, null);
}

export function bump(id, by = 1, day = today()) {
  const t = get('tallies', id);
  if (!t) return;
  const cur = t.days?.[day] || 0;
  const n = Math.max(0, cur + by);
  if (n === cur) return;
  const days = { ...(t.days || {}) };
  if (n) days[day] = n; else delete days[day];
  save('tallies', { ...t, days, updated: Date.now() });
  haptic(by > 0 ? 8 : [4, 20, 4]);
}

function counter(t) {
  return `<div class="card tl-card" data-tally="${t.id}">
    <button class="tl-head" data-tally-open="${t.id}"><span class="tl-emoji">${esc(t.emoji || '•')}</span><span class="tl-name">${esc(t.name)}</span></button>
    <button class="tl-count" data-tally-bump="${t.id}" aria-label="Add one to ${esc(t.name)}"><b>${countOf(t)}</b><span>${PERIOD_LABEL[t.period] || ''}</span></button>
    <div class="tl-btns"><button class="tl-minus" data-tally-minus="${t.id}" aria-label="Take one off" ${t.days?.[today()] ? '' : 'disabled'}>−</button><button class="tl-plus" data-tally-bump="${t.id}" aria-label="Add one">${icon('plus')}</button></div>
  </div>`;
}

export function renderTally(main) {
  const ts = tallies();
  main.innerHTML = `<div class="page tl-page">
    <header class="page-head"><div class="page-title-row"><h1>Tally</h1><button class="icon-btn" data-tally-new aria-label="New tally">${icon('plus')}</button></div></header>
    ${ts.length ? `<div class="tl-grid">${ts.map(counter).join('')}</div>
      <p class="muted small tl-hint">Tap the number or + to count. Tap a name for its history, to fix a past day, or to change it.</p>`
      : `<div class="card pad tl-empty"><p>Count anything: glasses of water, push-ups, books, times you held back. Tap to add one.</p>
        <div class="chip-row wrap">${SUGGESTED.map((s, i) => `<button class="chip" data-tally-sug="${i}">${s[0]} ${esc(s[1])}</button>`).join('')}</div></div>`}
    <button class="btn primary block" data-tally-new>${icon('plus')}New tally</button>
  </div>`;
  bindTally(main.querySelector('.page'));
}

// Card on the Today page (only when there are tallies)
export function tallyTodayCard() {
  const ts = tallies();
  if (!ts.length) return `<a class="card pad tl-today tl-today-empty" href="#/tally"><span class="tl-ic">${icon('tally')}</span><span class="grow"><b>Tally</b><span class="muted small">Count something: water, push-ups, books…</span></span>${icon('chevR')}</a>`;
  return `<div class="card pad tl-today">
    <div class="card-head"><h3>${icon('tally')}Tally</h3><a class="link small" href="#/tally">All</a></div>
    ${ts.map(t => `<div class="tl-row" data-tally="${t.id}"><button class="tl-row-name" data-tally-open="${t.id}"><span class="tl-emoji">${esc(t.emoji || '•')}</span><span>${esc(t.name)}</span></button>
      <span class="tl-row-n"><b>${countOf(t)}</b> <span class="muted small">${PERIOD_LABEL[t.period]}</span></span>
      <button class="tl-plus sm" data-tally-bump="${t.id}" aria-label="Add one to ${esc(t.name)}">${icon('plus')}</button></div>`).join('')}
  </div>`;
}

// Counting updates the number in place (no full redraw), so fast taps feel instant.
function refresh(root, id) {
  const t = get('tallies', id);
  root.querySelectorAll(`[data-tally="${id}"]`).forEach(el => {
    const b = el.querySelector('.tl-count b, .tl-row-n b');
    if (b) { b.textContent = countOf(t); b.classList.remove('tl-pop'); void b.offsetWidth; b.classList.add('tl-pop'); }
    const m = el.querySelector('.tl-minus'); if (m) m.disabled = !t.days?.[today()];
  });
}

export function bindTally(root) {
  root.addEventListener('click', e => {
    const up = e.target.closest('[data-tally-bump]');
    if (up) { bump(up.dataset.tallyBump, 1); refresh(root, up.dataset.tallyBump); return; }
    const dn = e.target.closest('[data-tally-minus]');
    if (dn) { bump(dn.dataset.tallyMinus, -1); refresh(root, dn.dataset.tallyMinus); return; }
    const op = e.target.closest('[data-tally-open]');
    if (op) { tallySheet(op.dataset.tallyOpen); return; }
    if (e.target.closest('[data-tally-new]')) { editSheet(null); return; }
    const sg = e.target.closest('[data-tally-sug]');
    if (sg) { const [emoji, name, period] = SUGGESTED[+sg.dataset.tallySug]; create({ emoji, name, period }); toast(`Added “${name}”`); rerender(); }
  });
}

function create({ emoji, name, period }) {
  const t = { id: uid(), emoji, name, period, days: {}, created: Date.now(), order: Date.now() };
  save('tallies', t);
  return t;
}

// History + fixing past days
function tallySheet(id) {
  sheet({
    title: get('tallies', id)?.name || 'Tally',
    onClose: () => rerender(),
    render(body, close) {
      const draw = () => {
        const t = get('tallies', id);
        if (!t) return close();
        const days = Array.from({ length: 14 }, (_, i) => addDays(today(), -i));
        const max = Math.max(1, ...days.map(d => t.days?.[d] || 0));
        body.innerHTML = `<div class="tl-sheet">
          <div class="tl-stats">${PERIODS.map(([k, l]) => `<div class="${k === t.period ? 'on' : ''}"><b>${countOf(t, k)}</b><span>${l}</span></div>`).join('')}</div>
          <div class="tl-bars" aria-hidden="true">${[...days].reverse().map(d => `<i style="height:${Math.round((t.days?.[d] || 0) / max * 100)}%" title="${fmtDay(d)}: ${t.days?.[d] || 0}"></i>`).join('')}</div>
          <span class="tl-label">Last 7 days</span>
          <div class="card list-card">${days.slice(0, 7).map(d => `<div class="list-row tl-day"><span class="grow">${d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : fmtDay(d)}</span>
            <button class="tl-step" data-step="-1" data-day="${d}" aria-label="One less" ${t.days?.[d] ? '' : 'disabled'}>−</button><b class="tl-day-n">${t.days?.[d] || 0}</b><button class="tl-step" data-step="1" data-day="${d}" aria-label="One more">+</button></div>`).join('')}</div>
          <div class="row-end"><button class="btn ghost danger" data-del>Delete</button><button class="btn ghost" data-edit>Edit</button></div>
        </div>`;
      };
      draw();
      body.addEventListener('click', async e => {
        const st = e.target.closest('[data-step]');
        if (st) { bump(id, +st.dataset.step, st.dataset.day); draw(); return; }
        if (e.target.closest('[data-edit]')) { close(); setTimeout(() => editSheet(id), 200); return; }
        if (e.target.closest('[data-del]')) {
          const t = get('tallies', id);
          if (!await confirmDialog(`Delete “${t.name}” and all its counts?`)) return;
          remove('tallies', id); close();
          toast('Deleted', { action: 'Undo', onAction: () => { save('tallies', t); rerender(); } });
        }
      });
    },
  });
}

function editSheet(id) {
  const t = id ? get('tallies', id) : null;
  let emoji = t?.emoji || '🔢', period = t?.period || 'day';
  sheet({
    title: t ? 'Edit tally' : 'New tally',
    render(body, close) {
      body.innerHTML = `<form class="stack">
        <div class="emoji-field"><button type="button" class="emoji-big" data-emoji-toggle>${esc(emoji)}</button>
          <label class="field grow"><span>What are you counting?</span><input class="input" name="name" value="${esc(t?.name || '')}" placeholder="e.g. Glasses of water" maxlength="60" required autocomplete="off"></label></div>
        <div class="emoji-wrap" hidden>${emojiPicker(emoji)}</div>
        <div class="field"><span>Show the count for</span><div class="seg mini tl-period" role="radiogroup" aria-label="Show the count for">${PERIODS.map(([k, l]) => `<button type="button" role="radio" data-period="${k}">${l}</button>`).join('')}</div></div>
        ${t ? '' : `<div><div class="muted small" style="margin-bottom:6px">Or pick one</div><div class="chip-row wrap">${SUGGESTED.map((s, i) => `<button type="button" class="chip" data-sug="${i}">${s[0]} ${esc(s[1])}</button>`).join('')}</div></div>`}
        <div class="row-end"><button type="button" class="btn ghost" data-cancel>Cancel</button><button class="btn primary">${t ? 'Save' : 'Add tally'}</button></div>
      </form>`;
      const f = body.querySelector('form');
      const draw = () => body.querySelectorAll('[data-period]').forEach(b => { const on = b.dataset.period === period; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      draw();
      setTimeout(() => f.name.focus(), 60);
      body.addEventListener('click', e => {
        if (e.target.closest('[data-cancel]')) return close();
        if (e.target.closest('[data-emoji-toggle]')) { const w = body.querySelector('.emoji-wrap'); w.hidden = !w.hidden; return; }
        const em = e.target.closest('[data-emoji]');
        if (em) { emoji = em.dataset.emoji; body.querySelector('.emoji-big').textContent = emoji; body.querySelectorAll('.emoji-opt').forEach(o => o.classList.toggle('sel', o === em)); body.querySelector('.emoji-wrap').hidden = true; return; }
        const p = e.target.closest('[data-period]');
        if (p) { period = p.dataset.period; draw(); return; }
        const sg = e.target.closest('[data-sug]');
        if (sg) { const s = SUGGESTED[+sg.dataset.sug]; emoji = s[0]; f.name.value = s[1]; period = s[2]; body.querySelector('.emoji-big').textContent = emoji; draw(); }
      });
      f.onsubmit = e => {
        e.preventDefault();
        const name = f.name.value.trim();
        if (!name) return;
        if (t) save('tallies', { ...get('tallies', id), name, emoji, period, updated: Date.now() });
        else create({ name, emoji, period });
        close(); rerender();
      };
    },
  });
}
