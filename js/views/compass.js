// Compass: where I'm heading, who I'm becoming, and one Big Thing per season.
// Steered once a week (what does the situation call for now?) instead of fixed daily habits.
// - The Big Thing is set with WOOP: wish, outcome, obstacle, plan (Oettingen).
// - Weekly moves go on This week's to-dos, so they show up wherever the week does.
// - Shiny new ideas are parked in Later instead of chased or fought.
// - No streaks: when the Big Thing goes quiet, Today shows the smallest next step,
//   and the app tracks how quickly you come back.
import { list, get, save, remove, uid } from '../db.js';
import { esc, today, addDays, daysBetween, ymd, fmtDay, haptic } from '../util.js';
import { icon } from '../icons.js';
import { navigate, rerender } from '../router.js';
import { sheet, toast, menu, confirmDialog, promptDialog } from '../ui.js';
import { weekOf, weekTodos, addWeekTodo, toggleWeekTodo, editWeekTodo } from './onething.js';

const QUIET = 5; // days without progress before Today offers a comeback
const DEFAULT_VISION = 'Create something valuable that I’m proud of and that feels exhilarating to do. Make it grow and sell it, with a team of beautiful and talented people. Earn from it without it taking most of my time. Be a leader who inspires. Keep enough time to study my interests, travel the world and experience more.';
const DEFAULT_IDS = ['A leader who inspires', 'A builder who contributes to the world', 'A reliable friend and partner', 'Someone who knows how to care', 'Self-reliant'];
const ID_COLORS = ['#ff9f0a', '#bf5af2', '#0a84ff', '#ff375f', '#30d158', '#64d2ff', '#ffd60a', '#ac8e68'];

// ---------- data ----------
export const direction = () => get('compass', 'main');
const identities = () => direction()?.identities || [];
const idName = id => identities().find(i => i.id === id)?.name || '';
const idColor = id => ID_COLORS[Math.max(0, identities().findIndex(i => i.id === id)) % ID_COLORS.length];
export const activeSeason = () => list('seasons').find(s => s.status === 'active') || null;
const weekNo = s => Math.max(1, Math.floor(daysBetween(s.start, today()) / 7) + 1);
const movesOf = (s, wk = weekOf()) => weekTodos(wk).filter(t => t.compass === s.id);
// Steering on the weekend plans the coming week; otherwise the current one.
const steerWeek = () => { const wk = weekOf(); return daysBetween(wk, today()) >= 5 ? addDays(wk, 7) : wk; };
const steerDue = s => !s.steers?.[steerWeek()] && !movesOf(s, steerWeek()).length;
const parked = () => list('later').filter(l => l.status === 'parked').sort((a, b) => b.created - a.created);
const quests = () => list('later').filter(l => l.status === 'quest');

function activity(s) {
  const days = new Set([s.createdDay || s.start, ...(s.activity || []), ...Object.values(s.steers || {}).map(x => x.date)]);
  for (const w of list('weeks')) for (const t of w.todos || []) if (t.compass === s.id && t.done && t.doneAt) days.add(ymd(new Date(t.doneAt)));
  return [...days].filter(Boolean).sort();
}
const quietDays = s => { const a = activity(s); return daysBetween(a.at(-1), today()); };
// Gaps of QUIET+ days between two bits of progress: each one is a comeback.
function comebacks(s) {
  const a = activity(s), out = [];
  for (let i = 1; i < a.length; i++) { const g = daysBetween(a[i - 1], a[i]); if (g >= QUIET) out.push(g); }
  return out;
}
const nextStepOf = s => s.nextStep || movesOf(s).find(m => !m.done)?.text || 'Open Compass and pick one small move';
function touch(s) { const x = get('seasons', s.id); save('seasons', { ...x, activity: [...new Set([...(x.activity || []), today()])] }); }

const planLine = s => (s.planIf && s.planThen ? `<b>If</b> ${esc(s.planIf)}, <b>then</b> ${esc(s.planThen)}` : '');
const weekBar = s => `<div class="cp-weeks" aria-label="Week ${weekNo(s)} of ${s.weeks}">${Array.from({ length: s.weeks }, (_, i) => `<i class="${i + 1 < weekNo(s) ? 'on' : i + 1 === weekNo(s) ? 'now' : ''}"></i>`).join('')}</div>`;
const servesLine = s => (s.serves || []).filter(idName).map(id => `<span style="color:${idColor(id)}">${esc(short(idName(id)))}</span>`).join(' · ');
const short = n => n.replace(/^(a|an|someone who|someone)\s+/i, '').replace(/^./, c => c.toUpperCase());

function comebackBlock(s) {
  const q = quietDays(s), past = comebacks(s);
  return `<div class="cp-back">
    <span class="cp-back-k">Pick it back up · quiet for ${q} days</span>
    <p>Smallest next step: <b>${esc(nextStepOf(s))}</b>.${new Date().getDay() === 1 ? ' A Monday is a good place to restart.' : ''}</p>
    <div class="cp-back-btns"><button class="btn primary sm" data-cp-back-done>I did it</button><button class="btn ghost sm" data-cp-back-step>Change step</button></div>
    ${past.length ? `<span class="muted small">Past comebacks: ${past.slice(-3).map(g => `${g} days`).join(', then ')}.${past.length > 1 && past.at(-1) < past.at(-2) ? ' Getting faster.' : ''}</span>` : ''}
  </div>`;
}

// ---------- Today card ----------
export function compassTodayCard() {
  const d = direction(), s = activeSeason();
  let body;
  if (!d) body = `<p class="muted small cp-t-intro">Where you’re heading, who you’re becoming, and one Big Thing per season, steered once a week.</p><a class="btn primary sm" href="#/compass/setup">Set your direction</a>`;
  else if (!s) body = `<a class="cp-t-row" href="#/compass/season">${icon('plus')}Set this season’s Big Thing</a>`;
  else if (quietDays(s) >= QUIET) body = comebackBlock(s);
  else {
    const mv = movesOf(s), done = mv.filter(m => m.done).length;
    body = `<a class="cp-t-big" href="#/compass"><span class="cp-t-title">${esc(s.title)}</span><span class="muted small">Week ${weekNo(s)} of ${s.weeks}${mv.length ? ` · ${done} of ${mv.length} moves done` : ''}</span></a>
      ${steerDue(s) ? `<a class="btn primary sm cp-t-steer" href="#/compass/steer">Steer this week · 5 min</a>` : ''}`;
  }
  return `<div class="card pad cp-today">
    <div class="card-head"><h3>${icon('compass')}Compass</h3>${d ? '<a class="link small" href="#/compass">Open</a>' : ''}</div>
    ${body}
    ${d ? `<div class="cp-t-quick"><button data-cp-park>✨ Park in Later${parked().length ? ` <span class="muted">${parked().length}</span>` : ''}</button><button data-cp-ev>${icon('plus')}Who I was today</button></div>` : ''}
  </div>`;
}

export function bindCompass(root, after = rerender) {
  root.addEventListener('click', async e => {
    if (e.target.closest('[data-cp-park]')) { park(after); return; }
    if (e.target.closest('[data-cp-ev]')) { evidenceSheet(null, after); return; }
    const s = activeSeason();
    if (s && e.target.closest('[data-cp-back-done]')) {
      const q = quietDays(s); touch(s); haptic([10, 30, 14]); after();
      toast(`Welcome back, after ${q} days.`); return;
    }
    if (s && e.target.closest('[data-cp-back-step]')) {
      const v = await promptDialog('Smallest next step', { value: s.nextStep || '', placeholder: 'Something you could do in 20 minutes', ok: 'Save' });
      if (v !== null) { save('seasons', { ...get('seasons', s.id), nextStep: v.trim() }); after(); }
      return;
    }
    const mv = e.target.closest('[data-cp-move]');
    if (mv) { toggleWeekTodo(mv.dataset.wk, mv.dataset.cpMove); haptic(8); after(); return; }
    const qd = e.target.closest('[data-cp-quest]');
    if (qd) { const l = get('later', qd.dataset.cpQuest); save('later', { ...l, status: 'done', doneAt: today() }); toast('Side quest done'); after(); }
  });
}

async function park(after = rerender) {
  const v = await promptDialog('Park it in Later', { placeholder: 'An idea, a place, a thing to learn…', ok: 'Park', multiline: true });
  if (!v?.trim()) return;
  save('later', { id: uid(), text: v.trim(), status: 'parked', created: Date.now() });
  toast('Parked. It’ll be there at your next steer.'); after();
}

function evidenceSheet(ev, after = rerender) {
  const ids = identities();
  let pick = ev?.identityId || '';
  sheet({
    title: ev ? 'Edit' : 'Who I was today',
    render(body, close) {
      body.innerHTML = `<form class="stack">
        <p class="muted small" style="margin:0">A moment you acted like the person you’re becoming.</p>
        <div class="chip-row wrap">${ids.map(i => `<button type="button" class="chip ${pick === i.id ? 'on' : ''}" data-pick="${i.id}">${esc(short(i.name))}</button>`).join('')}</div>
        <textarea class="input" name="text" rows="3" maxlength="300" placeholder="e.g. Stayed until Sam’s move was done">${esc(ev?.text || '')}</textarea>
        <div class="row-end">${ev ? '<button type="button" class="btn ghost danger" data-del>Delete</button>' : '<button type="button" class="btn ghost" data-cancel>Cancel</button>'}<button class="btn primary">Save</button></div>
      </form>`;
      const f = body.querySelector('form');
      setTimeout(() => f.text.focus(), 60);
      body.addEventListener('click', async e => {
        const p = e.target.closest('[data-pick]');
        if (p) { pick = pick === p.dataset.pick ? '' : p.dataset.pick; body.querySelectorAll('[data-pick]').forEach(c => c.classList.toggle('on', c.dataset.pick === pick)); return; }
        if (e.target.closest('[data-cancel]')) close();
        if (e.target.closest('[data-del]') && await confirmDialog('Delete this moment?')) { remove('evidence', ev.id); close(); after(); }
      });
      f.onsubmit = e => {
        e.preventDefault();
        const text = f.text.value.trim();
        if (!text) return;
        save('evidence', { id: ev?.id || uid(), date: ev?.date || today(), created: ev?.created || Date.now(), identityId: pick, text });
        close(); after(); if (!ev) toast('Noted');
      };
    },
  });
}

// ---------- pages ----------
export function renderCompass(main, params = {}) {
  if (params.id === 'setup') return setupPage(main);
  if (params.id === 'season') return seasonPage(main, activeSeason());
  if (params.id === 'new-season') return seasonPage(main, null);
  if (params.id === 'steer') return steerPage(main);
  return homePage(main);
}

function homePage(main) {
  const d = direction();
  if (!d) { navigate('#/compass/setup', { replace: true }); return; }
  const s = activeSeason();
  const evs = list('evidence').sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created).slice(0, 12);
  const past = list('seasons').filter(x => x.status !== 'active').sort((a, b) => (b.endedAt || '').localeCompare(a.endedAt || ''));
  const mv = s ? movesOf(s) : [];
  const qs = quests();
  main.innerHTML = `<div class="page cp-page">
    <header class="page-head"><p class="cp-eyebrow">${s ? `Season ${list('seasons').filter(x => x.created <= s.created).length} · week ${weekNo(s)} of ${s.weeks}` : 'No season running'}</p>
      <div class="page-title-row"><h1>Compass</h1><button class="icon-btn" data-cp-more aria-label="More">${icon('more')}</button></div></header>
    <a class="card cp-vision" href="#/compass/setup"><span class="cp-k">Where I’m heading</span><p>${esc(d.vision).replace(/\n/g, '<br>')}</p></a>
    ${identities().length ? `<div class="cp-ids">${identities().map(i => `<span class="cp-id"><i style="background:${idColor(i.id)}"></i>${esc(i.name)}</span>`).join('')}</div>` : ''}

    <h3 class="group-label cp-label"><span>This season’s Big Thing</span>${s ? '<a class="link small" href="#/compass/season">Edit</a>' : ''}</h3>
    ${s ? `<div class="card cp-big">
      ${servesLine(s) ? `<span class="cp-serves">${servesLine(s)}</span>` : ''}
      <span class="cp-title">${esc(s.title)}</span>
      ${planLine(s) ? `<p class="cp-plan">${planLine(s)}</p>` : ''}
      ${weekBar(s)}
      <span class="muted small">Week ${weekNo(s)} of ${s.weeks}${s.finish ? ` · Finish line: ${esc(s.finish)}` : ''}</span>
    </div>` : `<a class="card pad cp-empty" href="#/compass/new-season"><b>Set this season’s Big Thing</b><span class="muted small">One project, about 12 weeks, that moves you toward where you’re heading.</span></a>`}

    ${s && quietDays(s) >= QUIET ? `<div class="card cp-back-card">${comebackBlock(s)}</div>` : ''}

    ${s ? `<h3 class="group-label cp-label"><span>This week’s moves</span><a class="link small" href="#/compass/steer">Steer</a></h3>
    ${mv.length || qs.length ? `<div class="card cp-moves">${mv.map(m => `<button class="cp-move ${m.done ? 'done' : ''}" data-cp-move="${m.id}" data-wk="${weekOf()}" role="checkbox" aria-checked="${m.done}"><i class="cp-ck">${icon('check')}</i><span>${esc(m.text)}</span></button>`).join('')}
      ${qs.map(l => `<button class="cp-move" data-cp-quest="${l.id}"><i class="cp-ck quest">✨</i><span><em>Side quest</em> ${esc(l.text)}</span></button>`).join('')}</div>`
      : `<a class="btn primary block cp-steer-btn" href="#/compass/steer">Steer this week · 5 min</a>`}` : ''}

    <h3 class="group-label cp-label"><span>✨ Later</span><button class="link small" data-cp-park>Park</button></h3>
    <div class="card cp-later">${parked().length ? parked().map(l => `<button class="cp-later-row" data-later="${l.id}"><span>${esc(l.text)}</span><span class="muted small">${fmtDay(ymd(new Date(l.created)), { month: 'short', day: 'numeric' })}</span></button>`).join('')
      : '<p class="muted small cp-pad">When something shiny shows up, park it here instead of chasing it. At your weekly steer you can take one as a side quest.</p>'}</div>

    <h3 class="group-label cp-label"><span>Who I’m becoming</span><button class="link small" data-cp-ev>Add</button></h3>
    <div class="card cp-evs">${evs.length ? evs.map(v => `<button class="cp-ev" data-ev="${v.id}">${v.identityId && idName(v.identityId) ? `<b style="color:${idColor(v.identityId)}">${esc(short(idName(v.identityId)))}</b>` : ''}<span>${esc(v.text)}</span><span class="muted small">${fmtDay(v.date, { month: 'short', day: 'numeric' })}</span></button>`).join('')
      : '<p class="muted small cp-pad">Note the moments you acted like the person you’re becoming. Small ones count most.</p>'}</div>

    ${s && comebacks(s).length ? `<p class="muted small cp-foot">Comebacks this season: ${comebacks(s).map(g => `${g} days`).join(', ')}. What matters is coming back, not never drifting.</p>` : ''}
    ${past.length ? `<h3 class="group-label">Past seasons</h3><div class="card list-card">${past.map(x => `<div class="list-row"><span class="grow"><span>${esc(x.title)}</span><span class="muted small">${x.status === 'done' ? 'Finished' : 'Let go'} · ${fmtDay(x.endedAt || x.start, { month: 'short', year: 'numeric' })}</span></span></div>`).join('')}</div>` : ''}
  </div>`;
  const page = main.querySelector('.page');
  bindCompass(page);
  page.addEventListener('click', e => {
    const lt = e.target.closest('[data-later]');
    if (lt) {
      const l = get('later', lt.dataset.later);
      menu(lt, [
        s ? { label: 'Take as this week’s side quest', icon: 'sparkle', action: () => { save('later', { ...l, status: 'quest', week: steerWeek() }); rerender(); } } : null,
        { label: 'Edit', icon: 'edit', action: async () => { const v = await promptDialog('Later', { value: l.text, multiline: true, ok: 'Save' }); if (v?.trim()) { save('later', { ...l, text: v.trim() }); rerender(); } } },
        { label: 'Done it', icon: 'check', action: () => { save('later', { ...l, status: 'done', doneAt: today() }); rerender(); } },
        { label: 'Let it go', icon: 'trash', danger: true, action: () => { remove('later', l.id); rerender(); toast('Let go', { action: 'Undo', onAction: () => { save('later', l); rerender(); } }); } },
      ]);
      return;
    }
    const ev = e.target.closest('[data-ev]');
    if (ev) { evidenceSheet(get('evidence', ev.dataset.ev)); return; }
    const more = e.target.closest('[data-cp-more]');
    if (more) menu(more, [
      { label: 'Edit direction', icon: 'edit', action: () => navigate('#/compass/setup') },
      s ? { label: 'Finish this season', icon: 'trophy', action: () => endSeason(s, 'done') } : { label: 'Start a season', icon: 'plus', action: () => navigate('#/compass/new-season') },
      s ? { label: 'Let this season go', icon: 'archive', action: () => endSeason(s, 'dropped') } : null,
    ]);
  });
}

async function endSeason(s, status) {
  if (!await confirmDialog(status === 'done' ? `Finish “${s.title}”? Then set the next Big Thing.` : `Let “${s.title}” go? That’s allowed: seasons can change.`, { ok: status === 'done' ? 'Finish' : 'Let go', danger: status !== 'done', title: status === 'done' ? 'Finish the season' : 'Let it go' })) return;
  save('seasons', { ...s, status, endedAt: today() });
  if (status === 'done') toast('Season finished. Well done.');
  navigate('#/compass/new-season');
}

function setupPage(main) {
  const d = direction();
  const st = { vision: d?.vision ?? DEFAULT_VISION, ids: (d?.identities || DEFAULT_IDS.map(name => ({ id: uid(), name }))).map(i => ({ ...i })) };
  const draw = () => {
    main.innerHTML = `<div class="page cp-page cp-form">
      <header class="cp-bar"><button class="link" data-cancel>${d ? 'Cancel' : 'Later'}</button><b>Direction</b><button class="link" data-save><b>Save</b></button></header>
      <span class="cp-flabel">Where I’m heading</span>
      <div class="card cp-field"><textarea class="cp-ta" name="vision" rows="4" placeholder="The life and work you’re building, in your own words">${esc(st.vision)}</textarea></div>
      <span class="cp-flabel">Who I’m becoming</span>
      <div class="card cp-field cp-idlist">${st.ids.map((i, n) => `<div class="cp-idrow"><i style="background:${ID_COLORS[n % ID_COLORS.length]}"></i><input class="cp-in" data-id-in="${n}" value="${esc(i.name)}" maxlength="60" placeholder="e.g. A reliable friend"><button class="icon-btn sm" data-id-del="${n}" aria-label="Remove">${icon('x')}</button></div>`).join('')}
        <button class="cp-add" data-id-add>${icon('plus')}Add</button></div>
      <p class="muted small cp-note">Goals that come from your own values are kept up far longer than ones you feel you should have (Sheldon &amp; Elliot, 1999). Keep these in your own words.</p>
    </div>`;
    fitAll(main);
  };
  draw();
  main.oninput = e => {
    if (e.target.name === 'vision') { st.vision = e.target.value; fit(e.target); }
    if (e.target.dataset.idIn) st.ids[+e.target.dataset.idIn].name = e.target.value;
  };
  main.onclick = e => {
    if (e.target.closest('[data-id-add]')) { st.ids.push({ id: uid(), name: '' }); draw(); main.querySelector(`[data-id-in="${st.ids.length - 1}"]`).focus(); return; }
    const del = e.target.closest('[data-id-del]'); if (del) { st.ids.splice(+del.dataset.idDel, 1); draw(); return; }
    if (e.target.closest('[data-cancel]')) { navigate(d ? '#/compass' : '#/today'); return; }
    if (e.target.closest('[data-save]')) {
      if (!st.vision.trim()) { toast('Write where you’re heading'); return; }
      save('compass', { id: 'main', vision: st.vision.trim(), identities: st.ids.filter(i => i.name.trim()).map(i => ({ id: i.id, name: i.name.trim() })), updated: Date.now() });
      navigate(activeSeason() || d ? '#/compass' : '#/compass/new-season');
    }
  };
  return () => { main.oninput = main.onclick = null; };
}

function seasonPage(main, s) {
  if (!direction()) { navigate('#/compass/setup', { replace: true }); return; }
  const st = s ? { ...s, serves: [...(s.serves || [])] } : { title: '', outcome: '', obstacle: '', planIf: '', planThen: '', finish: '', serves: [], weeks: 12 };
  const F = [
    ['title', 'W', '#0a84ff', 'Wish: one thing that moves you toward where you’re heading', 'e.g. Find the thing: build 3 small things, show them to real people, keep the one someone pays for'],
    ['outcome', 'O', '#30d158', 'Outcome: picture it done. What’s the best part?', 'e.g. Someone I don’t know pays for something I made, and I can’t wait to work on it tomorrow'],
    ['obstacle', 'O', '#ff9f0a', 'Obstacle <em>inside you</em> most likely to stop it', 'e.g. It gets repetitive, something shinier shows up, and I drift for weeks'],
  ];
  const draw = () => {
    main.innerHTML = `<div class="page cp-page cp-form">
      <header class="cp-bar"><button class="link" data-cancel>Cancel</button><b>Big Thing</b><button class="link" data-save><b>Save</b></button></header>
      ${F.map(([k, L, c, h, ph]) => `<label class="card cp-woop"><span class="cp-L" style="background:${c}">${L}</span><span class="cp-wq"><span class="cp-h">${h}</span><textarea class="cp-ta" name="${k}" rows="2" placeholder="${ph}">${esc(st[k] || '')}</textarea></span></label>`).join('')}
      <div class="card cp-woop"><span class="cp-L" style="background:#bf5af2">P</span><span class="cp-wq"><span class="cp-h">Plan: if that happens, then…</span>
        <span class="cp-ifthen"><b>If</b><textarea class="cp-ta" name="planIf" rows="1" placeholder="I feel the pull of something new" maxlength="140">${esc(st.planIf || '')}</textarea></span>
        <span class="cp-ifthen"><b>then</b><textarea class="cp-ta" name="planThen" rows="1" placeholder="I park it in Later and do 20 minutes of the next step first" maxlength="160">${esc(st.planThen || '')}</textarea></span></span></div>
      <span class="cp-flabel">Serves who I’m becoming</span>
      <div class="chip-row wrap">${identities().map(i => `<button type="button" class="chip ${st.serves.includes(i.id) ? 'on' : ''}" data-serve="${i.id}">${esc(short(i.name))}</button>`).join('')}</div>
      <label class="card cp-field cp-fin"><span class="cp-h">Finish line: how you’ll know it’s done</span><input class="cp-in" name="finish" value="${esc(st.finish || '')}" placeholder="e.g. First paying customer" maxlength="120"></label>
      <span class="cp-flabel">Season length</span>
      <div class="seg mini cp-len">${[6, 8, 12].map(n => `<button type="button" class="${st.weeks === n ? 'on' : ''}" data-weeks="${n}">${n} weeks</button>`).join('')}</div>
      <p class="muted small cp-note">Picturing the outcome, then the obstacle, then a plan for it (WOOP) helps people follow through more than positive thinking alone (Oettingen).</p>
    </div>`;
    fitAll(main);
  };
  draw();
  main.oninput = e => { if (e.target.name) { st[e.target.name] = e.target.value; if (e.target.matches('textarea')) fit(e.target); } };
  main.onclick = e => {
    const sv = e.target.closest('[data-serve]');
    if (sv) { const id = sv.dataset.serve; st.serves = st.serves.includes(id) ? st.serves.filter(x => x !== id) : [...st.serves, id]; sv.classList.toggle('on'); return; }
    const wk = e.target.closest('[data-weeks]');
    if (wk) { st.weeks = +wk.dataset.weeks; main.querySelectorAll('[data-weeks]').forEach(b => b.classList.toggle('on', b === wk)); return; }
    if (e.target.closest('[data-cancel]')) { navigate('#/compass'); return; }
    if (e.target.closest('[data-save]')) {
      if (!st.title?.trim()) { toast('Write the wish first'); main.querySelector('[name=title]').focus(); return; }
      const clean = Object.fromEntries(['title', 'outcome', 'obstacle', 'planIf', 'planThen', 'finish'].map(k => [k, (st[k] || '').trim()]));
      if (s) save('seasons', { ...get('seasons', s.id), ...clean, serves: st.serves, weeks: st.weeks, updated: Date.now() });
      else {
        for (const o of list('seasons').filter(x => x.status === 'active')) save('seasons', { ...o, status: 'done', endedAt: today() });
        save('seasons', { id: uid(), ...clean, serves: st.serves, weeks: st.weeks, status: 'active', start: weekOf(), createdDay: today(), created: Date.now(), steers: {}, activity: [], nextStep: '' });
      }
      navigate(s ? '#/compass' : '#/compass/steer');
      if (!s) toast('Season set. Now pick this week’s moves.');
    }
  };
  return () => { main.oninput = main.onclick = null; };
}

function steerPage(main) {
  const s = activeSeason();
  if (!s) { navigate('#/compass', { replace: true }); return; }
  const target = steerWeek(), prev = addDays(target, -7);
  const prevMoves = prev >= s.start ? movesOf(s, prev) : [];
  const existing = movesOf(s, target);
  const old = s.steers?.[target] || {};
  const st = {
    review: { ...(old.review || {}) },
    learned: old.learned || '',
    keep: existing.map(m => ({ id: m.id, text: m.text })),
    add: [],
    nextStep: s.nextStep || '',
    quest: quests().find(l => l.week === target)?.id || '',
    draft: '',
  };
  for (const m of prevMoves) if (!st.review[m.id]) st.review[m.id] = m.done ? 'done' : '';
  const label = target === weekOf() ? 'this week' : 'next week';
  const draw = () => {
    const moves = [...st.keep, ...st.add];
    const carry = prevMoves.filter(m => st.review[m.id] !== 'done' && !moves.some(x => x.text === m.text));
    main.innerHTML = `<div class="page cp-page cp-form">
      <header class="cp-bar"><button class="link" data-cancel>Close</button><b>Steer · week ${Math.max(1, Math.floor(daysBetween(s.start, target) / 7) + 1)}</b><span class="muted small">${fmtDay(target, { month: 'short', day: 'numeric' })}</span></header>
      <p class="cp-steer-big">${esc(s.title)}</p>
      ${prevMoves.length ? `<span class="cp-flabel">Last week</span><div class="card cp-field">${prevMoves.map(m => `<div class="cp-rev"><span>${esc(m.text)}</span><div class="cp-res">${[['done', 'Done'], ['partly', 'Partly'], ['no', 'Not done']].map(([k, l]) => `<button type="button" class="${st.review[m.id] === k ? 'on ' + k : ''}" data-rev="${m.id}" data-res="${k}">${l}</button>`).join('')}</div></div>`).join('')}</div>` : ''}
      <label class="card cp-field"><span class="cp-h">${prevMoves.length ? 'What did you learn? What' : 'What'} does the situation call for now?</span><textarea class="cp-ta" name="learned" rows="2" placeholder="Not what the plan said: what would actually move it most?">${esc(st.learned)}</textarea></label>
      <div class="card cp-field"><span class="cp-h">The 1–3 moves that matter most ${label}</span>
        ${moves.map((m, i) => `<div class="cp-mrow"><i class="cp-ck"></i><span>${esc(m.text)}</span><button class="icon-btn sm" data-mdel="${i}" aria-label="Remove">${icon('x')}</button></div>`).join('')}
        <form class="cp-madd" data-madd><i class="cp-ck dashed"></i><input class="cp-in" name="move" value="${esc(st.draft)}" placeholder="${moves.length ? 'Add a move' : 'The most useful move'}" maxlength="140" autocomplete="off" enterkeyhint="done"></form>
        ${carry.length ? `<div class="cp-carry">${carry.map(m => `<button type="button" class="chip" data-carry="${esc(m.text)}">${icon('restore')}${esc(m.text)}</button>`).join('')}</div>` : ''}
        ${moves.length > 3 ? '<span class="muted small">More than 3 tends to mean none get the attention they need.</span>' : ''}
      </div>
      <label class="card cp-field"><span class="cp-h">If you stall, the smallest next step</span><input class="cp-in" name="nextStep" value="${esc(st.nextStep)}" placeholder="Something you could do in 20 minutes" maxlength="140"></label>
      ${parked().length || st.quest ? `<div class="card cp-field"><span class="cp-h">From Later: take one as a side quest? <span class="muted">(optional)</span></span><div class="chip-row wrap">${[...quests().filter(l => l.id === st.quest), ...parked()].map(l => `<button type="button" class="chip ${st.quest === l.id ? 'on quest' : ''}" data-quest="${l.id}">${esc(l.text.length > 40 ? l.text.slice(0, 38) + '…' : l.text)}</button>`).join('')}</div></div>` : ''}
      <button class="btn primary block" data-save>Set ${label}</button>
    </div>`;
    fitAll(main);
  };
  draw();
  const addMove = () => { const t = st.draft.trim(); if (t) { st.add.push({ text: t }); st.draft = ''; draw(); main.querySelector('[name=move]').focus(); } };
  main.oninput = e => { if (e.target.name === 'move') st.draft = e.target.value; if (e.target.name === 'learned') { st.learned = e.target.value; fit(e.target); } if (e.target.name === 'nextStep') st.nextStep = e.target.value; };
  main.onsubmit = e => { if (e.target.closest('[data-madd]')) { e.preventDefault(); addMove(); } };
  main.onclick = e => {
    const rv = e.target.closest('[data-rev]');
    if (rv) { st.review[rv.dataset.rev] = st.review[rv.dataset.rev] === rv.dataset.res ? '' : rv.dataset.res; draw(); return; }
    const md = e.target.closest('[data-mdel]');
    if (md) { const i = +md.dataset.mdel; if (i < st.keep.length) st.keep.splice(i, 1); else st.add.splice(i - st.keep.length, 1); draw(); return; }
    const cr = e.target.closest('[data-carry]');
    if (cr) { st.add.push({ text: cr.dataset.carry }); draw(); return; }
    const q = e.target.closest('[data-quest]');
    if (q) { st.quest = st.quest === q.dataset.quest ? '' : q.dataset.quest; draw(); return; }
    if (e.target.closest('[data-cancel]')) { navigate('#/compass'); return; }
    if (e.target.closest('[data-save]')) {
      addMove();
      // last week's review: "Done" ticks the move
      for (const m of prevMoves) { const want = st.review[m.id] === 'done'; if (want !== !!m.done) toggleWeekTodo(prev, m.id); }
      // this week's moves
      for (const m of existing) if (!st.keep.some(k => k.id === m.id)) editWeekTodo(target, m.id, '');
      for (const m of st.add) addWeekTodo(m.text, target, { compass: s.id });
      // side quest
      for (const l of quests()) if (l.week === target && l.id !== st.quest) save('later', { ...l, status: 'parked', week: null });
      if (st.quest) { const l = get('later', st.quest); save('later', { ...l, status: 'quest', week: target }); }
      const x = get('seasons', s.id);
      save('seasons', { ...x, nextStep: st.nextStep.trim(), steers: { ...(x.steers || {}), [target]: { date: today(), learned: st.learned.trim(), review: st.review } }, activity: [...new Set([...(x.activity || []), today()])] });
      haptic([10, 30, 14]);
      navigate('#/compass');
      toast(`${label[0].toUpperCase() + label.slice(1)} is set. The moves are on your week’s to-dos.`);
    }
  };
  return () => { main.oninput = main.onclick = main.onsubmit = null; };
}

function fit(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
function fitAll(root) { root.querySelectorAll('textarea.cp-ta').forEach(fit); }
