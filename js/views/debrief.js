// Debrief: learn from what happens, then check you applied it.
// A debrief is an After-Action Review (what was meant to happen, what happened, why the
// difference, what to keep); its lesson becomes an if-then plan (implementation intention)
// that the app asks about later, until it is applied five times in a row and counts as learned.
// A monthly life review rates the areas of life and picks one to focus on.
import { list, get, save, remove, uid, settings, setSettings } from '../db.js';
import { esc, today, addDays, fmtDay, fmtLongDay, fmtMonth, parseDay, haptic } from '../util.js';
import { icon } from '../icons.js';
import { navigate, rerender } from '../router.js';
import { sheet, toast, menu, confirmDialog, promptDialog } from '../ui.js';
import { addWeekTodo } from './onething.js';
import { habitSheet } from './habits.js';

export const DEFAULT_AREAS = ['Health', 'Work', 'Money', 'Love', 'Friends', 'Growth', 'Fun', 'Home'];
const COLORS = ['#30d158', '#0a84ff', '#ffd60a', '#ff375f', '#ff9f0a', '#bf5af2', '#64d2ff', '#ac8e68', '#5e5ce6', '#ff6482'];
export const areas = () => (settings().debriefAreas?.length ? settings().debriefAreas : DEFAULT_AREAS);
const colorOf = a => COLORS[Math.max(0, areas().indexOf(a)) % COLORS.length];
const dot = a => `<i class="db-dot" style="background:${colorOf(a)}"></i>`;
const QUESTIONS = [
  ['planned', 'What was meant to happen?', 'The plan, or what you expected'],
  ['actual', 'What actually happened?', 'Just the facts'],
  ['why', 'Why the difference?', 'Causes, not blame'],
  ['keep', 'What went well, to keep doing?', 'Worth repeating'],
];
const ASK = [[3, 'In 3 days'], [7, 'In a week'], [14, 'In 2 weeks']];
const LEARN_AFTER = 5;

// ---------- lessons ----------
export const lessonLine = l => (l.if && l.then ? `If ${l.if}, then ${l.then}` : l.then || l.learned || '');
const checksOf = l => l.checks || [];
const appliedOf = l => checksOf(l).filter(c => c.result === 'yes').length;
const streakOf = l => { let n = 0; for (const c of [...checksOf(l)].reverse()) { if (c.result !== 'yes') break; n++; } return n; };
export const dueLessons = (day = today()) => list('lessons').filter(l => l.status === 'practising' && l.nextAsk && l.nextAsk <= day).sort((a, b) => a.nextAsk.localeCompare(b.nextAsk));
const monthKey = (day = today()) => day.slice(0, 7);
export const reviewDue = () => !get('reviews', monthKey());
const lastReview = () => list('reviews').sort((a, b) => b.id.localeCompare(a.id))[0] || null;

export function answerLesson(id, result, { after = rerender } = {}) {
  const l = get('lessons', id);
  if (!l) return;
  const checks = [...checksOf(l), { date: today(), result }];
  const next = { ...l, checks, nextAsk: addDays(today(), 7), updated: Date.now() };
  const learned = streakOf(next) >= LEARN_AFTER;
  if (learned) Object.assign(next, { status: 'learned', learnedAt: today(), nextAsk: null });
  save('lessons', next); haptic(result === 'yes' ? [10, 30, 14] : 8); after();
  const twoNo = checks.length >= 2 && checks.slice(-2).every(c => c.result === 'no');
  if (learned) toast(`Learned: applied ${LEARN_AFTER} times in a row. It won’t ask again.`);
  else if (twoNo) toast('Not yet, twice. Is the plan too big? Rewrite it smaller.', { action: 'Rewrite', onAction: () => lessonSheet(id, after), ms: 7000 });
  else toast(result === 'yes' ? 'Applied. Asking again in a week.' : result === 'partly' ? 'Partly counts. Asking again in a week.' : 'Noted. Asking again in a week.', { action: 'Add a note', onAction: async () => { const v = await promptDialog('How did it go?', { multiline: true, placeholder: 'What helped, or what got in the way' }); if (v?.trim()) { const x = get('lessons', id); const cs = [...x.checks]; cs[cs.length - 1] = { ...cs.at(-1), note: v.trim() }; save('lessons', { ...x, checks: cs }); after(); } } });
}

const checkStrip = l => `<span class="db-strip" aria-label="${appliedOf(l)} of ${checksOf(l).length} applied">${checksOf(l).slice(-8).map(c => `<i class="${c.result}"></i>`).join('')}${Array.from({ length: Math.max(0, LEARN_AFTER - checksOf(l).slice(-8).length) }, () => '<i></i>').join('')}</span>`;

function checkCard(l, { compact = false } = {}) {
  const d = l.debriefId && get('debriefs', l.debriefId);
  return `<div class="card pad db-check">
    <div class="db-from">${dot(l.area)}<span>${esc(l.area || '')}${d ? ` · from “${esc(d.title)}”, ${fmtDay(d.date, { month: 'short', day: 'numeric' })}` : ''}</span></div>
    <p class="db-plan ${compact ? 'sm' : ''}">${esc(lessonLine(l))}</p>
    <p class="muted small">Did you apply it since ${checksOf(l).length ? 'you last checked in' : 'you wrote it'}?</p>
    <div class="db-answers">
      <button class="db-ans yes" data-lesson-ans="${l.id}" data-res="yes">Yes</button>
      <button class="db-ans" data-lesson-ans="${l.id}" data-res="partly">Partly</button>
      <button class="db-ans" data-lesson-ans="${l.id}" data-res="no">Not yet</button>
    </div>
    ${checksOf(l).length ? `<div class="db-so-far">${checkStrip(l)}<span class="muted small">Applied ${appliedOf(l)} of ${checksOf(l).length}</span></div>` : ''}
  </div>`;
}

// Card on the Today page: the first lesson due, a due review, a way in
export function debriefTodayCard() {
  const due = dueLessons(), rev = reviewDue() && list('debriefs').length + list('reviews').length > 0;
  return `<div class="card pad db-today">
    <div class="card-head"><h3>${icon('brain')}Debrief</h3><a class="link small" href="#/debrief">Open</a></div>
    ${due.length ? `<div class="db-today-check">
      <span class="db-from">${dot(due[0].area)}<span>Check back${due.length > 1 ? ` · 1 of ${due.length}` : ''}</span></span>
      <p class="db-plan sm">${esc(lessonLine(due[0]))}</p>
      <div class="db-answers"><button class="db-ans yes" data-lesson-ans="${due[0].id}" data-res="yes">Applied</button><button class="db-ans" data-lesson-ans="${due[0].id}" data-res="partly">Partly</button><button class="db-ans" data-lesson-ans="${due[0].id}" data-res="no">Not yet</button></div>
    </div>` : ''}
    ${rev ? `<a class="db-due-row" href="#/debrief/review">${icon('calendar')}<span><b>${fmtMonth(...ymOf())} life review</b> is due</span>${icon('chevR')}</a>` : ''}
    <a class="db-new-row" href="#/debrief/new">${icon('plus')}Debrief something that happened</a>
  </div>`;
}
const ymOf = (day = today()) => { const d = parseDay(day); return [d.getFullYear(), d.getMonth()]; };

export function bindDebriefCard(root, after = rerender) {
  root.addEventListener('click', e => {
    const a = e.target.closest('[data-lesson-ans]');
    if (a) answerLesson(a.dataset.lessonAns, a.dataset.res, { after });
  });
}

// ---------- pages ----------
const ui = { draft: null, step: 1, area: '' };
const newDraft = () => ({ title: '', area: '', rating: 0, planned: '', actual: '', why: '', keep: '', learned: '', if: '', then: '', ask: 7, todo: false, habit: false });

export function renderDebrief(main, params = {}) {
  const id = params.id;
  if (id === 'new') return newPage(main);
  if (id === 'lessons') return lessonsPage(main);
  if (id === 'review') return reviewPage(main);
  if (id) return detailPage(main, id);
  return homePage(main);
}

function homePage(main) {
  const due = dueLessons(), rv = lastReview();
  const recent = list('debriefs').sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created).slice(0, 12);
  const nLessons = list('lessons').length;
  main.innerHTML = `<div class="page db-page">
    <header class="page-head"><div class="page-title-row"><h1>Debrief</h1>${nLessons ? `<a class="link" href="#/debrief/lessons">Lessons</a>` : ''}</div>
      <p class="muted">${fmtLongDay(today())}</p></header>
    ${!recent.length && !nLessons ? `<div class="card pad db-intro"><p>Look back at something that happened, find the lesson, and turn it into a plan for next time. The app then checks back until the lesson has stuck.</p>
      <p class="muted small">Structured debriefs (what was meant to happen, what did, why, what next) improve later performance by about 20–25% (Tannenbaum &amp; Cerasoli, 2013, meta-analysis). Writing the lesson as “If…, then…” makes you more likely to act on it (Gollwitzer &amp; Sheeran, 2006).</p></div>` : ''}
    ${reviewDue() ? `<a class="card pad db-due" href="#/debrief/review"><span class="db-due-ic">${icon('calendar')}</span><span class="grow"><b>${fmtMonth(...ymOf())} life review</b><span class="muted small">Rate ${areas().length} areas of your life, pick one focus · 3 min</span></span><span class="link">Start</span></a>` : ''}
    ${due.length ? `<h3 class="group-label">Check back</h3>${due.map(l => checkCard(l)).join('')}` : ''}
    ${rv ? `<h3 class="group-label db-row-label"><span>Life areas</span><a class="link small" href="#/debrief/review">${rv.focus ? `Focus: ${esc(rv.focus)}` : 'Review'}</a></h3>
      <div class="card pad db-areas">${areas().map(a => { const v = rv.ratings?.[a]; return `<div class="db-area"><span class="db-bar"><i style="height:${(v || 0) * 10}%;background:${colorOf(a)}"></i></span><span>${esc(a)} <b>${v ?? '–'}</b></span></div>`; }).join('')}</div>` : ''}
    ${recent.length ? `<h3 class="group-label">Recent</h3><div class="card list-card">${recent.map(d => `<a class="list-row db-recent" href="#/debrief/${d.id}">${dot(d.area)}<div class="grow"><div>${esc(d.title || 'Debrief')}</div><div class="muted small">${fmtDay(d.date)}${d.area ? ' · ' + esc(d.area) : ''}${d.rating ? ` · went ${d.rating}/5` : ''}${d.lessonId ? ' · 1 lesson' : ''}</div></div>${icon('chevR')}</a>`).join('')}</div>` : ''}
    <a class="btn primary block db-cta" href="#/debrief/new">${icon('plus')}Debrief something</a>
  </div>`;
  bindDebriefCard(main.querySelector('.page'));
}

function newPage(main) {
  if (!ui.draft) { ui.draft = newDraft(); ui.step = 1; }
  const d = ui.draft;
  const step1 = `
    <label class="db-label" for="db-title">What are you debriefing?</label>
    <input class="input db-title" id="db-title" name="title" value="${esc(d.title)}" placeholder="The client pitch, Sunday’s argument, my week…" maxlength="120" autocomplete="off">
    <div class="chip-row wrap db-area-pick">${areas().map(a => `<button type="button" class="chip ${d.area === a ? 'on' : ''}" data-db-area="${esc(a)}">${dot(a)}${esc(a)}</button>`).join('')}</div>
    <span class="db-label">How did it go?</span>
    <div class="db-rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" class="${d.rating === n ? 'on' : ''}" data-db-rate="${n}" aria-pressed="${d.rating === n}">${n}<small>${n === 1 ? 'Bad' : n === 3 ? 'OK' : n === 5 ? 'Great' : ''}</small></button>`).join('')}</div>
    ${QUESTIONS.map(([k, q, ph], i) => `<label class="card pad db-q"><span class="db-q-h">${i + 1} · ${q}</span><textarea class="db-ta" name="${k}" rows="2" placeholder="${ph}">${esc(d[k])}</textarea></label>`).join('')}
    <button class="btn primary block" data-db-next>Next: the lesson</button>`;
  const step2 = `
    <label class="db-label" for="db-learned">What did you learn?</label>
    <textarea class="input db-ta" id="db-learned" name="learned" rows="2" placeholder="One line">${esc(d.learned)}</textarea>
    <span class="db-label">Next time</span>
    <div class="card db-ifthen">
      <label><b>If</b><input class="input" name="if" value="${esc(d.if)}" placeholder="I’m presenting" maxlength="140" autocomplete="off"></label>
      <label><b>then</b><input class="input" name="then" value="${esc(d.then)}" placeholder="I rehearse the first 2 minutes out loud the night before" maxlength="160" autocomplete="off"></label>
    </div>
    <p class="muted small db-why">Name the moment, then the one thing you’ll do in it. “If…, then…” plans make follow-through markedly more likely than a good intention alone (Gollwitzer &amp; Sheeran, 2006, 94 studies).</p>
    <span class="db-label">Make it stick</span>
    <div class="card list-card db-stick">
      <div class="list-row"><span class="grow"><span>Ask me if I applied it</span><span class="muted small">Until it’s applied ${LEARN_AFTER} times in a row</span></span>
        <select class="input db-ask" name="ask" aria-label="When to ask">${ASK.map(([n, l]) => `<option value="${n}" ${d.ask === n ? 'selected' : ''}>${l}</option>`).join('')}<option value="0" ${d.ask === 0 ? 'selected' : ''}>Don’t ask</option></select></div>
      <label class="list-row"><span class="grow"><span>Add a to-do for this week</span><span class="muted small">Do the “then” part this week</span></span><input type="checkbox" class="switch" name="todo" ${d.todo ? 'checked' : ''}></label>
      <label class="list-row"><span class="grow"><span>Make it a habit</span><span class="muted small">For something you do on a rhythm</span></span><input type="checkbox" class="switch" name="habit" ${d.habit ? 'checked' : ''}></label>
    </div>
    <button class="btn primary block" data-db-save>Save debrief</button>
    <button class="link small db-skip" data-db-save data-no-lesson>Save without a lesson</button>`;
  main.innerHTML = `<div class="page db-page db-form">
    <header class="db-bar-head"><button class="link" data-db-back>${ui.step === 1 ? 'Cancel' : 'Back'}</button><b>${ui.step === 1 ? 'Debrief' : 'The lesson'}</b><span class="muted small">${ui.step} of 2</span></header>
    <form data-db-form onsubmit="return false">${ui.step === 1 ? step1 : step2}</form>
  </div>`;
  const form = main.querySelector('[data-db-form]');
  const grab = () => {
    for (const el of form.elements) {
      if (!el.name) continue;
      d[el.name] = el.type === 'checkbox' ? el.checked : el.name === 'ask' ? +el.value : el.value;
    }
  };
  form.querySelectorAll('textarea').forEach(t => { const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }; fit(); t.addEventListener('input', fit); });
  form.addEventListener('input', grab);
  form.addEventListener('change', grab);
  main.querySelector('.page').addEventListener('click', e => {
    const ar = e.target.closest('[data-db-area]');
    if (ar) { grab(); d.area = d.area === ar.dataset.dbArea ? '' : ar.dataset.dbArea; newPage(main); return; }
    const rt = e.target.closest('[data-db-rate]');
    if (rt) { grab(); d.rating = d.rating === +rt.dataset.dbRate ? 0 : +rt.dataset.dbRate; newPage(main); return; }
    if (e.target.closest('[data-db-back]')) { grab(); if (ui.step === 2) { ui.step = 1; newPage(main); } else { ui.draft = null; navigate('#/debrief'); } return; }
    if (e.target.closest('[data-db-next]')) {
      grab();
      if (!d.title.trim()) { toast('Name what you’re debriefing'); form.title.focus(); return; }
      ui.step = 2; newPage(main); main.scrollTop = 0; scrollTo(0, 0); return;
    }
    const sv = e.target.closest('[data-db-save]');
    if (sv) { grab(); saveDebrief(!!sv.dataset.noLesson); }
  });
  if (ui.step === 1 && !d.title) setTimeout(() => form.title?.focus(), 50);
}

function saveDebrief(noLesson) {
  const d = ui.draft, now = Date.now();
  const deb = { id: uid(), date: today(), title: d.title.trim(), area: d.area, rating: d.rating || null, planned: d.planned.trim(), actual: d.actual.trim(), why: d.why.trim(), keep: d.keep.trim(), created: now, updated: now };
  const hasLesson = !noLesson && (d.learned.trim() || d.then.trim());
  if (hasLesson) {
    const l = { id: uid(), debriefId: deb.id, area: d.area, learned: d.learned.trim(), if: d.if.trim(), then: d.then.trim(), status: 'practising', checks: [], nextAsk: d.ask ? addDays(today(), d.ask) : null, created: today(), updated: now };
    save('lessons', l); deb.lessonId = l.id;
    if (d.todo) addWeekTodo(d.then.trim() || d.learned.trim());
  }
  save('debriefs', deb);
  const habit = hasLesson && d.habit;
  ui.draft = null; ui.step = 1;
  navigate('#/debrief');
  toast(hasLesson ? (d.ask ? `Saved. I’ll ask ${ASK.find(a => a[0] === d.ask)[1].toLowerCase()} whether you applied it.` : 'Saved with its lesson.') : 'Debrief saved');
  if (habit) setTimeout(() => habitSheet(null, rerender, { name: d.then.trim() || d.learned.trim(), cue: d.if.trim() ? `If ${d.if.trim()}` : '' }), 250);
}

function detailPage(main, id) {
  const d = get('debriefs', id);
  if (!d) { navigate('#/debrief', { replace: true }); return; }
  const l = d.lessonId && get('lessons', d.lessonId);
  main.innerHTML = `<div class="page db-page">
    <header class="db-bar-head"><a class="link" href="#/debrief">${icon('back')}Debrief</a><span></span><button class="icon-btn" data-db-more aria-label="More">${icon('more')}</button></header>
    <h1 class="db-detail-title">${esc(d.title || 'Debrief')}</h1>
    <p class="muted">${fmtLongDay(d.date)}${d.area ? ` · ${dot(d.area)}${esc(d.area)}` : ''}${d.rating ? ` · went ${d.rating}/5` : ''}</p>
    ${QUESTIONS.filter(([k]) => d[k]).map(([k, q]) => `<div class="card pad db-q"><span class="db-q-h">${q}</span><p>${esc(d[k]).replace(/\n/g, '<br>')}</p></div>`).join('')}
    ${l ? `<h3 class="group-label">The lesson</h3><button class="card pad db-lesson-card" data-lesson-open="${l.id}">
      ${l.learned ? `<p>${esc(l.learned)}</p>` : ''}${l.then ? `<p class="db-plan sm">${esc(lessonLine(l))}</p>` : ''}
      <span class="db-so-far">${checkStrip(l)}<span class="muted small">${l.status === 'learned' ? 'Learned' : `Applied ${appliedOf(l)} of ${checksOf(l).length}${l.nextAsk ? ` · asking ${fmtDay(l.nextAsk)}` : ''}`}</span></span></button>` : ''}
  </div>`;
  main.querySelector('.page').addEventListener('click', e => {
    const lo = e.target.closest('[data-lesson-open]'); if (lo) { lessonSheet(lo.dataset.lessonOpen); return; }
    const m = e.target.closest('[data-db-more]');
    if (m) menu(m, [{ label: 'Delete debrief', icon: 'trash', danger: true, action: async () => {
      if (!await confirmDialog(l ? 'Delete this debrief? Its lesson stays in Lessons.' : 'Delete this debrief?')) return;
      if (l) save('lessons', { ...l, debriefId: null });
      remove('debriefs', id); navigate('#/debrief'); toast('Deleted');
    } }]);
  });
}

function lessonsPage(main) {
  const all = list('lessons');
  const filt = ui.area && areas().includes(ui.area) ? all.filter(l => l.area === ui.area) : all;
  const checks = all.flatMap(checksOf);
  const rate = checks.length ? Math.round(100 * checks.reduce((s, c) => s + (c.result === 'yes' ? 1 : c.result === 'partly' ? 0.5 : 0), 0) / checks.length) : null;
  const group = (title, xs) => xs.length ? `<h3 class="group-label">${title}</h3><div class="card list-card">${xs.map(l => `<button class="list-row db-lesson-row" data-lesson-open="${l.id}"><span class="grow"><span>${esc(lessonLine(l))}</span>
      <span class="small db-lesson-meta">${l.area ? `${dot(l.area)}<b>${esc(l.area)}</b>` : ''}<span class="muted">${l.status === 'learned' ? `${LEARN_AFTER} in a row · ${fmtDay(l.learnedAt || l.created, { month: 'short', year: 'numeric' })}` : `applied ${appliedOf(l)} of ${checksOf(l).length}${l.nextAsk ? ` · ask ${l.nextAsk <= today() ? 'now' : fmtDay(l.nextAsk, { weekday: 'short' })}` : ''}`}</span></span></span></button>`).join('')}</div>` : '';
  const usedAreas = areas().filter(a => all.some(l => l.area === a));
  main.innerHTML = `<div class="page db-page">
    <header class="db-bar-head"><a class="link" href="#/debrief">${icon('back')}Debrief</a><span></span><span></span></header>
    <h1 class="db-detail-title">Lessons</h1>
    <div class="db-stats">
      <div class="card pad"><b class="c-accent">${all.filter(l => l.status === 'practising').length}</b><span>Practising</span></div>
      <div class="card pad"><b class="c-good">${all.filter(l => l.status === 'learned').length}</b><span>Learned</span></div>
      <div class="card pad"><b>${rate === null ? '–' : rate + '%'}</b><span>Applied</span></div>
    </div>
    ${usedAreas.length > 1 ? `<div class="chip-row wrap db-filter"><button class="chip ${!ui.area ? 'on' : ''}" data-db-filter="">All</button>${usedAreas.map(a => `<button class="chip ${ui.area === a ? 'on' : ''}" data-db-filter="${esc(a)}">${esc(a)}</button>`).join('')}</div>` : ''}
    ${group('Practising', filt.filter(l => l.status === 'practising').sort((a, b) => (a.nextAsk || '9').localeCompare(b.nextAsk || '9')))}
    ${group('Learned', filt.filter(l => l.status === 'learned').sort((a, b) => (b.learnedAt || '').localeCompare(a.learnedAt || '')))}
    ${group('Set aside', filt.filter(l => l.status === 'archived'))}
    ${!all.length ? '<p class="muted">Lessons from your debriefs collect here.</p>' : ''}
  </div>`;
  main.querySelector('.page').addEventListener('click', e => {
    const f = e.target.closest('[data-db-filter]'); if (f) { ui.area = f.dataset.dbFilter; lessonsPage(main); return; }
    const lo = e.target.closest('[data-lesson-open]'); if (lo) lessonSheet(lo.dataset.lessonOpen, () => lessonsPage(main));
  });
}

export function lessonSheet(id, after = rerender) {
  const l = get('lessons', id);
  if (!l) return;
  sheet({
    title: 'Lesson',
    onClose: () => after(),
    render(body, close) {
      const x = get('lessons', id);
      body.innerHTML = `<form class="db-lesson-form" data-lesson-form>
        <label class="field"><span>What you learned</span><textarea class="input" name="learned" rows="2">${esc(x.learned || '')}</textarea></label>
        <label class="field"><span>If</span><input class="input" name="if" value="${esc(x.if || '')}" maxlength="140"></label>
        <label class="field"><span>then</span><input class="input" name="then" value="${esc(x.then || '')}" maxlength="160"></label>
        ${checksOf(x).length ? `<div class="db-history"><span class="db-label">Check-ins</span>${[...checksOf(x)].reverse().slice(0, 8).map(c => `<div class="db-hist-row"><i class="db-res ${c.result}"></i><span>${fmtDay(c.date)} · ${c.result === 'yes' ? 'applied' : c.result === 'partly' ? 'partly' : 'not yet'}${c.note ? ` · ${esc(c.note)}` : ''}</span></div>`).join('')}</div>` : ''}
        <div class="row-end"><button type="button" class="btn ghost" data-lesson-menu>${icon('more')}</button><button class="btn primary">Save</button></div>
      </form>`;
      const f = body.querySelector('form');
      f.onsubmit = e => { e.preventDefault(); save('lessons', { ...get('lessons', id), learned: f.learned.value.trim(), if: f.if.value.trim(), then: f.then.value.trim(), updated: Date.now() }); close(); toast('Lesson saved'); };
      body.querySelector('[data-lesson-menu]').onclick = ev => {
        const y = get('lessons', id);
        menu(ev.currentTarget, [
          y.status === 'practising' ? { label: 'Check in now', icon: 'check', action: () => { save('lessons', { ...y, nextAsk: today() }); close(); toast('It’s in Check back'); } } : null,
          y.status !== 'learned' ? { label: 'Mark as learned', icon: 'trophy', action: () => { save('lessons', { ...y, status: 'learned', learnedAt: today(), nextAsk: null }); close(); } } : { label: 'Practise again', icon: 'restore', action: () => { save('lessons', { ...y, status: 'practising', nextAsk: addDays(today(), 7) }); close(); } },
          y.status !== 'archived' ? { label: 'Set aside', icon: 'archive', action: () => { save('lessons', { ...y, status: 'archived', nextAsk: null }); close(); } } : null,
          '-',
          { label: 'Delete lesson', icon: 'trash', danger: true, action: async () => { if (await confirmDialog('Delete this lesson and its check-ins?')) { const d = y.debriefId && get('debriefs', y.debriefId); if (d) save('debriefs', { ...d, lessonId: null }); remove('lessons', id); close(); } } },
        ]);
      };
    },
  });
}

function reviewPage(main) {
  const key = monthKey(), cur = get('reviews', key);
  const prev = list('reviews').filter(r => r.id < key).sort((a, b) => b.id.localeCompare(a.id))[0];
  const vals = { ...(prev?.ratings || {}), ...(cur?.ratings || {}) };
  const touched = new Set(Object.keys(cur?.ratings || {}));
  let focus = cur?.focus || '';
  const draw = () => {
    const low = [...areas()].filter(a => vals[a]).sort((a, b) => vals[a] - vals[b]).slice(0, 3);
    main.innerHTML = `<div class="page db-page">
      <header class="db-bar-head"><a class="link" href="#/debrief">${icon('back')}Debrief</a><b>${fmtMonth(...ymOf())} review</b><button class="link small" data-db-areas>Edit areas</button></header>
      <p class="muted">How satisfied are you with each area, 1–10?${prev ? ` The mark shows ${fmtMonth(...ymOf(prev.id + '-01'))}.` : ''}</p>
      <div class="card pad db-rate-list">${areas().map(a => { const v = vals[a], p = prev?.ratings?.[a], diff = touched.has(a) && p ? v - p : 0; return `<label class="db-rate-row">
        <span class="db-rate-name">${dot(a)}${esc(a)}</span>
        <span class="db-range">${p ? `<i class="db-prev" style="left:calc(${(p - 1) / 9 * 100}% - 1px)" aria-hidden="true"></i>` : ''}<input type="range" min="1" max="10" step="1" value="${v || 5}" data-db-range="${esc(a)}" class="${touched.has(a) ? '' : 'unset'}" aria-label="${esc(a)}"></span>
        <b class="db-rate-v">${touched.has(a) ? v : '–'}</b><em class="db-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff ? (diff > 0 ? '+' : '−') + Math.abs(diff) : ''}</em></label>`; }).join('')}</div>
      <h3 class="group-label">One area to focus on this month</h3>
      <div class="chip-row wrap">${(low.length ? [...low, ...areas().filter(a => !low.includes(a))] : areas()).map(a => `<button class="chip ${focus === a ? 'on' : ''}" data-db-focus="${esc(a)}">${esc(a)}</button>`).join('')}</div>
      ${focus ? `<label class="card pad db-q"><span class="db-q-h">What would make ${esc(focus)} a ${Math.min(10, (vals[focus] || 5) + 2)}?</span><textarea class="db-ta" name="focusNote" rows="2" placeholder="One or two concrete changes">${esc(cur?.focusNote || ui.focusNote || '')}</textarea></label>` : ''}
      <button class="btn primary block db-cta" data-db-review-save>Save review</button>
    </div>`;
    main.querySelector('[name=focusNote]')?.addEventListener('input', e => { ui.focusNote = e.target.value; });
  };
  draw();
  main.oninput = e => {
    const r = e.target.closest('[data-db-range]');
    if (!r) return;
    const a = r.dataset.dbRange; vals[a] = +r.value; touched.add(a); r.classList.remove('unset');
    const row = r.closest('.db-rate-row'), p = prev?.ratings?.[a], diff = p ? vals[a] - p : 0;
    row.querySelector('.db-rate-v').textContent = vals[a];
    const dEl = row.querySelector('.db-diff'); dEl.textContent = diff ? (diff > 0 ? '+' : '−') + Math.abs(diff) : ''; dEl.className = `db-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`;
  };
  main.onclick = async e => {
    const fc = e.target.closest('[data-db-focus]');
    if (fc) { focus = focus === fc.dataset.dbFocus ? '' : fc.dataset.dbFocus; draw(); return; }
    if (e.target.closest('[data-db-areas]')) {
      const v = await promptDialog('Life areas', { value: areas().join(', '), placeholder: 'Comma-separated', ok: 'Save' });
      if (v === null) return;
      const xs = [...new Set(v.split(',').map(s => s.trim()).filter(Boolean))].slice(0, 12);
      if (xs.length) { setSettings({ debriefAreas: xs }); draw(); }
      return;
    }
    if (e.target.closest('[data-db-review-save]')) {
      if (!touched.size) { toast('Rate at least one area'); return; }
      const ratings = Object.fromEntries([...touched].filter(a => areas().includes(a)).map(a => [a, vals[a]]));
      const note = main.querySelector('[name=focusNote]')?.value.trim() || '';
      save('reviews', { id: key, date: today(), ratings, focus, focusNote: focus ? note : '', updated: Date.now() });
      ui.focusNote = '';
      navigate('#/debrief'); toast(focus ? `Saved. Focus this month: ${focus}` : 'Review saved');
    }
  };
  return () => { main.oninput = main.onclick = null; };
}
