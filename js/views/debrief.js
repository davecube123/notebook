// Debrief: one page. Write what happened and an if-then plan for next time; the app asks
// a week later whether you did it, and after 3 "Did it"s in a row the plan counts as learned.
// If-then plans (implementation intentions) make follow-through more likely (Gollwitzer & Sheeran, 2006).
import { list, get, save, remove, uid, settings } from '../db.js';
import { esc, today, addDays, fmtDay, parseDay, haptic } from '../util.js';
import { icon } from '../icons.js';
import { navigate, rerender } from '../router.js';
import { toast, confirmDialog } from '../ui.js';
import { addWeekTodo } from './onething.js';

export const DEFAULT_AREAS = ['Health', 'Work', 'Money', 'Love', 'Friends', 'Growth', 'Fun', 'Home'];
const COLORS = ['#30d158', '#0a84ff', '#ffd60a', '#ff375f', '#ff9f0a', '#bf5af2', '#64d2ff', '#ac8e68', '#5e5ce6', '#ff6482'];
export const areas = () => (settings().debriefAreas?.length ? settings().debriefAreas : DEFAULT_AREAS);
const colorOf = a => COLORS[Math.max(0, areas().indexOf(a)) % COLORS.length];
const dot = a => (a ? `<i class="db-dot" style="background:${colorOf(a)}"></i>` : '');
const LEARN_AFTER = 3;
const ASK_EVERY = 7;

// ---------- data ----------
// Older debriefs had a title and four answers; fold them into one text the first time they are read.
function migrate() {
  for (const d of list('debriefs')) {
    if (typeof d.text === 'string') continue;
    const text = [d.title, d.actual, d.why, d.keep].map(s => (s || '').trim()).filter(Boolean).join('\n');
    save('debriefs', { ...d, text, goal: (d.planned || '').trim() });
  }
  for (const l of list('lessons')) if (!l.then && l.learned) save('lessons', { ...l, then: l.learned });
}

// Title = first line; with a single paragraph, its first sentence.
function split(text = '') {
  const t = text.trim();
  const nl = t.indexOf('\n');
  if (nl > 0) return [t.slice(0, nl).trim(), t.slice(nl + 1).trim()];
  const m = t.match(/^(.{8,120}?[.!?])\s+(.+)$/s);
  return m ? [m[1], m[2]] : [t, ''];
}

export const lessonLine = l => (l.if && l.then ? `If ${l.if}, then ${l.then}` : l.then || l.learned || '');
const lessonHtml = l => (l.if && l.then ? `<b>If</b> ${esc(l.if)}, <b>then</b> ${esc(l.then)}` : esc(l.then || l.learned || ''));
const checksOf = l => l.checks || [];
const streakOf = l => { let n = 0; for (const c of [...checksOf(l)].reverse()) { if (c.result !== 'yes') break; n++; } return n; };
export const dueLessons = (day = today()) => list('lessons').filter(l => l.status === 'practising' && l.nextAsk && l.nextAsk <= day).sort((a, b) => a.nextAsk.localeCompare(b.nextAsk));

export function answerLesson(id, result, { after = rerender } = {}) {
  const l = get('lessons', id);
  if (!l) return;
  const checks = [...checksOf(l), { date: today(), result }];
  const next = { ...l, checks, nextAsk: addDays(today(), ASK_EVERY), updated: Date.now() };
  const n = streakOf(next);
  if (n >= LEARN_AFTER) Object.assign(next, { status: 'learned', learnedAt: today(), nextAsk: null });
  save('lessons', next); haptic(result === 'yes' ? [10, 30, 14] : 8); after();
  const twoNo = checks.length >= 2 && checks.slice(-2).every(c => c.result === 'no');
  if (next.status === 'learned') toast(`Learned: ${LEARN_AFTER} times in a row. It won’t ask again.`);
  else if (result === 'yes') toast(`Nice. ${n} of ${LEARN_AFTER} in a row.`);
  else if (twoNo && l.debriefId) toast('Not yet, twice. Make the “then” smaller?', { action: 'Edit', ms: 7000, onAction: () => { ui.open = ui.editing = l.debriefId; navigate('#/debrief/' + l.debriefId); } });
  else toast('Noted. Asking again in a week.');
}

function progress(l) {
  const n = streakOf(l), learned = l.status === 'learned';
  const dots = `<span class="db-dots">${Array.from({ length: LEARN_AFTER }, (_, i) => `<i class="${learned || i < n ? 'on' : ''}"></i>`).join('')}</span>`;
  const when = !l.nextAsk ? '' : l.nextAsk <= today() ? 'asking today' : `asking ${fmtDay(l.nextAsk, { weekday: 'short' })}`;
  const status = learned ? `Learned · did it ${LEARN_AFTER} in a row` : l.status === 'archived' ? 'Set aside'
    : !checksOf(l).length ? when.replace(/^a/, 'A') : `Did it ${n} of ${LEARN_AFTER}${when ? ' · ' + when : ''}`;
  return `<span class="db-prog">${dots}${status}</span>`;
}

const answerBtns = l => `<div class="db-answers"><button class="db-ans yes" data-lesson-ans="${l.id}" data-res="yes">Did it</button><button class="db-ans" data-lesson-ans="${l.id}" data-res="no">Not yet</button></div>`;

// Card on the Today page
export function debriefTodayCard() {
  const due = dueLessons();
  return `<div class="card pad db-today">
    <div class="card-head"><h3>${icon('brain')}Debrief</h3><a class="link small" href="#/debrief">Open</a></div>
    ${due.length ? `<div class="db-today-check"><span class="muted small">Did you do it?${due.length > 1 ? ` · 1 of ${due.length}` : ''}</span><p class="db-q">${lessonHtml(due[0])}</p>${answerBtns(due[0])}</div>` : ''}
    <a class="db-new-row" href="#/debrief">${icon('plus')}Debrief something that happened</a>
  </div>`;
}

export function bindDebriefCard(root, after = rerender) {
  root.addEventListener('click', e => {
    const a = e.target.closest('[data-lesson-ans]');
    if (a) answerLesson(a.dataset.lessonAns, a.dataset.res, { after });
  });
}

// ---------- page ----------
const blank = () => ({ goal: '', text: '', if: '', then: '', area: '' });
const ui = { draft: blank(), active: false, open: null, editing: null };

function composer(d, { edit = null } = {}) {
  const on = edit || ui.active || d.goal || d.text || d.if || d.then;
  return `<div class="card db-compose ${on ? 'active' : ''}" data-compose="${edit || ''}">
    <label class="db-want-in"><b>Wanted</b><textarea class="db-fit" name="goal" rows="1" placeholder="what you meant to happen" maxlength="300" aria-label="What you wanted to happen">${esc(d.goal || '')}</textarea></label>
    <textarea class="db-what db-fit" name="text" rows="1" placeholder="What actually happened?" aria-label="What actually happened">${esc(d.text)}</textarea>
    <div class="db-ift">
      <label><b>If</b><input name="if" value="${esc(d.if)}" placeholder="the moment…" maxlength="140" autocomplete="off" aria-label="If"></label>
      <label><b>then</b><input name="then" value="${esc(d.then)}" placeholder="I’ll…" maxlength="160" autocomplete="off" aria-label="then"></label>
    </div>
    <div class="db-extra">
      <div class="db-areas">${areas().map(a => `<button type="button" class="chip ${d.area === a ? 'on' : ''}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div>
      <div class="db-save-row">${edit ? `<button type="button" class="link small" data-edit-cancel>Cancel</button>` : `<span class="muted small">I’ll ask in a week if you did it</span>`}<button type="button" class="btn primary sm" data-compose-save>Save</button></div>
    </div>
  </div>`;
}

const shortDate = day => fmtDay(day, parseDay(day).getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
const textHtml = s => esc(s).replace(/\n/g, '<br>');

function card(d) {
  const l = d.lessonId && get('lessons', d.lessonId);
  if (ui.editing === d.id) return composer({ goal: d.goal || '', text: d.text || '', if: l?.if || '', then: l?.then || '', area: d.area || '' }, { edit: d.id });
  const open = ui.open === d.id;
  const [title, rest] = split(d.text);
  return `<article class="card db-card ${open ? 'open' : ''}" data-db-card="${d.id}">
    <div class="db-card-h"><span class="db-card-t">${esc(title || 'Debrief')}</span><span class="db-meta">${dot(d.area)}${d.area ? esc(d.area) + ' · ' : ''}${shortDate(d.date)}</span></div>
    ${d.goal ? `<p class="db-want"><b>Wanted</b><span>${textHtml(d.goal)}</span></p>` : ''}
    ${rest ? `<p class="db-snip">${textHtml(rest)}</p>` : ''}
    ${l ? `<p class="db-plan">${lessonHtml(l)}</p>${progress(l)}` : ''}
    ${open ? `<div class="db-actions">
      <button class="link small" data-db-edit="${d.id}">Edit</button>
      ${l?.then ? `<button class="link small" data-db-week="${d.id}">Add to this week</button>` : '<span></span>'}
      <button class="link small danger" data-db-del="${d.id}">Delete</button></div>` : ''}
  </article>`;
}

export function renderDebrief(main, params = {}) {
  migrate();
  if (params.id && get('debriefs', params.id)) ui.open = params.id;
  const due = dueLessons();
  const past = list('debriefs').sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  main.innerHTML = `<div class="page db-page">
    <header class="page-head"><p class="db-date">${fmtDay(today(), { weekday: 'long', month: 'short', day: 'numeric' })}</p><div class="page-title-row"><h1>Debrief</h1></div></header>
    ${composer(ui.draft)}
    ${due.length ? `<h3 class="group-label">Did you do it?</h3>${due.map(l => { const d = l.debriefId && get('debriefs', l.debriefId); return `<div class="card db-check"><p class="db-q">${lessonHtml(l)}</p>${d ? `<span class="muted small">From “${esc(split(d.text)[0])}” · ${shortDate(d.date)}</span>` : ''}${answerBtns(l)}</div>`; }).join('')}` : ''}
    ${past.length ? `<h3 class="group-label">Past debriefs · ${past.length}</h3>${past.map(card).join('')}`
      : `<p class="muted small db-empty">Write what you wanted to happen, what actually happened, then what you’ll do next time, as “If…, then…”. A week later the app asks whether you did it; ${LEARN_AFTER} times in a row and it counts as learned.</p>`}
  </div>`;
  const page = main.querySelector('.page');
  page.querySelectorAll('.db-fit').forEach(fit);
  bindDebriefCard(page);
  page.addEventListener('input', e => {
    if (e.target.matches('.db-fit')) fit(e.target);
    const box = e.target.closest('[data-compose=""]');
    if (box && e.target.name) ui.draft[e.target.name] = e.target.value;
  });
  page.addEventListener('focusin', e => {
    const box = e.target.closest('[data-compose=""]');
    if (box && !box.classList.contains('active')) { box.classList.add('active'); ui.active = true; }
  });
  page.addEventListener('click', e => {
    const ar = e.target.closest('[data-area]');
    if (ar) {
      const box = ar.closest('[data-compose]'), on = !ar.classList.contains('on');
      box.querySelectorAll('[data-area]').forEach(c => c.classList.remove('on'));
      ar.classList.toggle('on', on);
      if (!box.dataset.compose) ui.draft.area = on ? ar.dataset.area : '';
      return;
    }
    const sv = e.target.closest('[data-compose-save]');
    if (sv) { saveFrom(sv.closest('[data-compose]')); return; }
    if (e.target.closest('[data-edit-cancel]')) { ui.editing = null; rerender(); return; }
    const ed = e.target.closest('[data-db-edit]');
    if (ed) { ui.editing = ed.dataset.dbEdit; rerender(); return; }
    const wk = e.target.closest('[data-db-week]');
    if (wk) { const l = get('lessons', get('debriefs', wk.dataset.dbWeek)?.lessonId); if (l?.then) { addWeekTodo(l.then); toast('Added to this week’s to-dos'); } return; }
    const del = e.target.closest('[data-db-del]');
    if (del) { delDebrief(del.dataset.dbDel); return; }
    const c = e.target.closest('[data-db-card]');
    if (c && !e.target.closest('button, a')) { ui.open = ui.open === c.dataset.dbCard ? null : c.dataset.dbCard; rerender(); }
  });
  if (ui.editing || params.id) requestAnimationFrame(() => {
    const el = page.querySelector(ui.editing ? `[data-compose="${ui.editing}"]` : `[data-db-card="${params.id}"]`);
    el?.scrollIntoView({ block: 'center' });
    if (ui.editing) { const t = el?.querySelector('.db-what'); t?.focus(); }
  });
}

function fit(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }

function saveFrom(box) {
  const editId = box.dataset.compose;
  const v = n => box.querySelector(`[name="${n}"]`).value.trim();
  const goal = v('goal'), text = v('text'), iff = v('if'), then = v('then');
  const area = box.querySelector('[data-area].on')?.dataset.area || '';
  if (!text) { toast('Write what happened first'); box.querySelector('.db-what').focus(); return; }
  const now = Date.now();
  const d = editId ? { ...get('debriefs', editId) } : { id: uid(), date: today(), created: now };
  Object.assign(d, { goal, text, area, updated: now });
  let l = d.lessonId && get('lessons', d.lessonId);
  if (then) {
    if (l) {
      const changed = l.if !== iff || l.then !== then;
      l = { ...l, if: iff, then, area, updated: now };
      // a rewritten plan starts its count again
      if (changed && l.status !== 'learned') Object.assign(l, { checks: [], status: 'practising', nextAsk: addDays(today(), ASK_EVERY) });
    } else l = { id: uid(), debriefId: d.id, area, if: iff, then, status: 'practising', checks: [], nextAsk: addDays(today(), ASK_EVERY), created: today(), updated: now };
    save('lessons', l); d.lessonId = l.id;
  } else if (l) { remove('lessons', l.id); d.lessonId = null; }
  save('debriefs', d);
  if (editId) { ui.editing = null; ui.open = editId; toast('Saved'); }
  else { ui.draft = blank(); ui.active = false; toast(then ? 'Saved. I’ll ask in a week if you did it.' : 'Saved'); }
  haptic(10);
  if (location.hash !== '#/debrief') navigate('#/debrief'); else rerender();
}

async function delDebrief(id) {
  const d = get('debriefs', id);
  if (!d || !await confirmDialog('Delete this debrief and its if–then plan?')) return;
  const l = d.lessonId && get('lessons', d.lessonId);
  remove('debriefs', id); if (l) remove('lessons', l.id);
  if (ui.open === id) ui.open = null;
  if (location.hash !== '#/debrief') navigate('#/debrief'); else rerender();
  toast('Deleted', { action: 'Undo', onAction: () => { save('debriefs', d); if (l) save('lessons', l); rerender(); } });
}
