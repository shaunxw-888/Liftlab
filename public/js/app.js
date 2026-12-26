import { EX, EXERCISES, MUSCLES, SEEDS, EQUIPMENT, DEFAULT_EQUIPMENT, EQUIPMENT_VERSION, NEW_EQUIPMENT } from './exercises.js';
import * as E from './engine.js';
import * as DB from './store.js';
import { muscleIcon, recoveryMap, heatColor } from './bodymap.js';
import { lineChart } from './charts.js';
import { askClaude, libraryText, MUSCLE_KEYS } from './claude.js';
import * as M from './mobility.js';
import * as P from './push.js';

// ---------------- icons ----------------
const ICON = {
  logo: '<svg viewBox="0 0 48 48" width="56" height="56"><rect width="48" height="48" rx="12" fill="#2F7BFF"/><path d="M12 30V18M16 33V15M32 33V15M36 30V18M16 24h16" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/></svg>',
  dumbbell: '<svg viewBox="0 0 24 24"><path d="M6 7v10M3 9.5v5M18 7v10M21 9.5v5M6 12h12"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M5 20V11M12 20V5M19 20v-6"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>',
  swap: '<svg viewBox="0 0 24 24"><path d="M4 8h14l-4-4M20 16H6l4 4"/></svg>',
  timer: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/></svg>',
  trophy: '<svg class="trophy" viewBox="0 0 24 24"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/></svg>',
  spark: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
  flame: '<svg viewBox="0 0 24 24"><path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 2 1 3 3 3 3s1-3 0-7z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>'
};

// ---------------- state ----------------
const S = {
  uid: null, loaded: false, settings: null, equipment: [], excluded: [], boosted: [], barOverrides: {}, soreness: {},
  gameSkips: [], games: [], bodyweight: [], notes: {}, reviews: {}, mobilityLog: [], mob: null, busy: null, workouts: [], active: null, preview: null,
  view: { name: 'home' }, sheet: null, cardMin: {}, toast: null, authError: '', setupDraft: null
};
const $app = document.getElementById('app');
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtDur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtMin = (ms) => `${Math.round(ms / 60000)} min`;
const unitOf = (ex) => ex.unit === 's' ? 's' : ex.unit === 'm' ? 'm' : '';
const wLabel = (ex) => ex.loading === 'dumbbell' ? 'kg each' : ex.loading === 'bodyweight' ? '+kg' : 'kg';
const dayName = (t) => new Date(t).toLocaleDateString('en-AU', { weekday: 'long' });
const shortDate = (t) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

// ---------------- persistence ----------------
function persistProfile() { DB.saveProfile(S); }
function persistActive() { DB.writeActive(S.active); }

// ---------------- audio ----------------
let actx = null;
function unlockAudio() { if (!actx) try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { } if (actx?.state === 'suspended') actx.resume(); }
function beep() {
  if (!actx) return;
  [0, 0.25].forEach(d => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.0001, actx.currentTime + d); g.gain.exponentialRampToValueAtTime(0.3, actx.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + d + 0.2); o.connect(g).connect(actx.destination); o.start(actx.currentTime + d); o.stop(actx.currentTime + d + 0.22); });
}

// ---------------- toast ----------------
let toastTimer;
function toast(msg, kind = '') { S.toast = { msg, kind }; renderToast(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { S.toast = null; renderToast(); }, 3200); }
function renderToast() { const t = document.getElementById('toast'); if (!t) return; t.innerHTML = S.toast ? `<div class="toast ${S.toast.kind}">${S.toast.msg}${S.toast.undo ? `<button class="toast-btn" data-a="undoDel">Undo</button>` : ''}</div>` : ''; }

// ---------------- render ----------------
let lastViewKey = '', lastViewName = 'home';
const DEPTH = { home: 0, progress: 0, settings: 0, session: 1, mobility: 1, exdetail: 1, exercise: 2, summary: 2 };
function render() {
  const sc = document.querySelector('.screen'); const key = JSON.stringify(S.view);
  const same = key === lastViewKey;
  const keep = sc && same ? sc.scrollTop : 0;
  const car = document.getElementById('carousel'); const keepCar = car && same ? car.scrollLeft : null;
  const depth = DEPTH[S.view.name] ?? 0, prevDepth = DEPTH[lastViewName] ?? 0;
  const anim = same ? '' : depth > prevDepth ? 'push' : depth < prevDepth ? 'pop' : 'fade';
  lastViewKey = key; lastViewName = S.view.name;
  let body;
  if (!S.uid) body = authScreen();
  else if (!S.loaded) body = `<div class="screen center"><div class="spinner"></div></div>`;
  else if (!S.settings) body = setupScreen(true);
  else body = screen();
  const showTabs = S.uid && S.loaded && S.settings && !['exercise', 'summary', 'session', 'mobility'].includes(S.view.name);
  $app.innerHTML = body + (showTabs ? miniBar() + tabBar() : '') + sheetHtml() + holdHtml() + `<div id="toast"></div>`;
  renderToast();
  const nsc = document.querySelector('.screen'); if (nsc) { nsc.scrollTop = keep; if (anim) nsc.classList.add('anim-' + anim); }
  const nc = document.getElementById('carousel');
  if (nc) { if (keepCar != null) nc.scrollLeft = keepCar; else { const t = nc.children[Number(nc.dataset.start) || 0]; if (t) nc.scrollLeft = t.offsetLeft - (nc.clientWidth - t.offsetWidth) / 2; } syncWeekbar(); }
  tick();
}

function screen() {
  switch (S.view.name) {
    case 'home': return homeScreen();
    case 'session': return sessionScreen();
    case 'exercise': return exerciseScreen();
    case 'summary': return summaryScreen();
    case 'progress': return progressScreen();
    case 'exdetail': return exDetailScreen();
    case 'settings': return setupScreen(false);
    case 'mobility': return mobilityScreen();
    default: return homeScreen();
  }
}
function tabBar() {
  const t = S.view.name === 'progress' || S.view.name === 'exdetail' ? 'progress' : S.view.name === 'settings' ? 'settings' : 'train';
  const b = (k, label, icon) => `<button class="tab ${t === k ? 'on' : ''}" data-a="tab" data-v="${k}">${icon}<span>${label}</span></button>`;
  return `<nav class="tabbar">${b('train', 'Train', ICON.dumbbell)}${b('progress', 'Progress', ICON.chart)}${b('settings', 'Settings', ICON.gear)}</nav>`;
}
function miniBar() {
  const a = S.active; if (!a || S.view.name === 'session') return '';
  const cur = a.exercises[a.cursor || 0]; const ex = cur && EX[cur.exId];
  const nxt = cur?.sets.find(s => !s.done);
  return `<button class="minibar" data-a="openSession"><div><b>${ex ? ex.name : esc(a.name)}</b><small>${nxt ? `${nxt.reps}${unitOf(ex)} × ${nxt.weight ?? 'BW'}${nxt.weight ? ' kg' : ''}` : 'In progress'}</small></div><span class="mono" id="mini-time">${fmtDur(Date.now() - a.startedAt)}</span></button>`;
}

// ---------------- auth ----------------
function authScreen() {
  return `<div class="screen auth"><div class="brand">${ICON.logo}<h1>Liftlab</h1><p>Open, tap start, lift.</p></div>
  <form id="authForm" class="card form">
    <label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    ${S.authError ? `<div class="err">${esc(S.authError)}</div>` : ''}
    <button class="btn primary big" type="submit">Sign in</button>
    <button class="btn ghost" type="button" data-a="resetPw">Forgot password</button>
  </form></div>`;
}

// ---------------- setup / settings ----------------
function draft() {
  if (!S.setupDraft) S.setupDraft = {
    settings: structuredClone(S.settings ? { mobilityMode: 'separate', variety: 'medium', ...S.settings, goals: E.goalsOf(S) } : { goals: { muscle: true }, days: 3, minutes: 60, gameDay: 4, comments: '', mobilityMode: 'separate', variety: 'medium' }),
    equipment: [...(S.equipment?.length ? S.equipment : DEFAULT_EQUIPMENT)]
  };
  return S.setupDraft;
}
function setupScreen(first) {
  const d = draft(); const st = d.settings;
  const seg = (field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(st[field]) === String(v) ? 'on' : ''}" data-a="draft" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const goal = (k, l, sub) => `<label class="row tick"><input type="checkbox" data-a="draftGoal" data-f="${k}" ${st.goals?.[k] ? 'checked' : ''}><div><b>${l}</b><small>${sub}</small></div></label>`;
  const ai = S.settings?.ai;
  const eq = Object.entries(EQUIPMENT).map(([k, l]) => `<label class="chip check ${d.equipment.includes(k) ? 'on' : ''}"><input type="checkbox" data-a="draftEq" data-f="${k}" ${d.equipment.includes(k) ? 'checked' : ''}>${l}</label>`).join('');
  const bw = S.bodyweight?.length ? S.bodyweight.at(-1) : null;
  return `<div class="screen">
    <header class="top"><h1>${first ? 'Set up Liftlab' : 'Settings'}</h1></header>
    ${first ? '<p class="muted pad">Takes about a minute. You can change any of this later.</p>' : ''}
    <section class="card"><h3>Goals</h3><p class="muted small">Tick any combination.</p>
      ${goal('muscle', 'Build muscle', 'Hypertrophy volume and rep ranges')}
      ${goal('strength', 'Get stronger', 'Heavier 4-6 rep work on main lifts')}
      ${goal('cut', 'Cutting', 'Slightly less volume, keep weights heavy')}
      ${goal('jump', 'Jump higher / athletic', 'Plyos first in lower and full sessions')}
      ${goal('posture', 'Back and neck (clinic posture)', 'Upper back and deep neck work')}
      ${goal('mobility', 'Mobility', 'Static stretching, about 10 min per area each week')}
      ${st.goals?.mobility ? `<div class="subopt"><span class="sub">Do mobility</span>${seg('mobilityMode', [['separate', 'Separately'], ['before', 'Before gym']])}</div>` : ''}
      <h3 class="mt">Anything else?</h3>
      <textarea id="commentsIn" placeholder="e.g. want to dunk by mid-year, lower back tight after long clinic days, prioritise arms">${esc(st.comments || '')}</textarea>
      <p class="muted small">Claude reads this and fine-tunes your programme.</p>
      ${ai?.summary ? `<div class="badge mt">${ICON.spark} ${esc(ai.summary)}</div>` : ''}</section>
    ${!first ? `<section class="card"><h3>Timer notifications</h3><p class="sub">Get a notification when a rest, hold or stretch timer ends while you're in another app.</p>
      ${!P.pushSupported() || !P.isStandalone() ? '<p class="sub warnt">Open Liftlab from your home screen icon to turn this on (iOS 16.4 or later).</p>'
        : P.pushEnabled() ? `<div class="row nopad mt8"><span class="ok">${ICON.check} On</span><div class="row tight"><button class="btn small" data-a="pushTest">Send test</button><button class="btn small" data-a="pushStatus">Check</button><button class="btn small ghost" data-a="pushOff">Turn off</button></div></div>`
        : `<button class="btn primary wide" data-a="pushOn">Enable notifications</button>`}</section>` : ''}
    <section class="card"><h3>Exercise variety</h3><p class="sub">Main lifts rotate every 4 weeks so you can progress on them. Accessories rotate on this setting.</p>
      ${seg('variety', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}
      <p class="sub">${({ low: 'Accessories also every 4 weeks', medium: 'Accessories change weekly', high: 'Accessories change every session' })[st.variety || 'medium']}</p></section>
    <section class="card"><h3>Days per week</h3>${seg('days', [[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']])}
      <h3>Session length</h3>${seg('minutes', [[30, '30'], [45, '45'], [60, '60'], [75, '75'], [90, '90']])}</section>
    <section class="card"><h3>Weekly game</h3><p class="muted small">Legs and jumps are kept away from the day before and after.</p>
      ${seg('gameDay', [['', 'None'], [1, 'Mo'], [2, 'Tu'], [3, 'We'], [4, 'Th'], [5, 'Fr'], [6, 'Sa'], [0, 'Su']])}</section>
    <section class="card"><h3>Gym equipment</h3><p class="muted small">Untick anything your gym doesn't have.</p><div class="chips">${eq}</div></section>
    ${!first ? `<section class="card"><h3>Bodyweight</h3><div class="row"><input id="bwIn" type="number" inputmode="decimal" placeholder="${bw ? bw.kg : 'kg'}"><button class="btn" data-a="addBw">Log</button></div>
      ${bw ? `<p class="muted small">Last: ${bw.kg} kg on ${shortDate(bw.at)}</p>` : ''}</section>
      <section class="card"><h3>Excluded exercises</h3>${S.excluded.length ? S.excluded.map(id => `<div class="row"><span>${EX[id]?.name || id}</span><button class="btn small" data-a="unexclude" data-v="${id}">Restore</button></div>`).join('') : '<p class="muted small">None</p>'}</section>` : ''}
    <button class="btn primary big wide" data-a="saveSetup" ${S.busy ? 'disabled' : ''}>${S.busy === 'goals' ? '<span class="spinner sm"></span> Claude is updating your plan' : first ? 'Build my week' : 'Save'}</button>
    ${!first ? '<button class="btn ghost wide" data-a="signOut">Sign out</button><p class="muted small center-text">Liftlab v2.7.1</p>' : ''}
    <div class="spacer"></div></div>`;
}

// ---------------- home ----------------
function homeScreen() {
  const now = Date.now();
  const { cards, done, total } = E.sessionCards(S, now);
  const ready = E.readiness(S, now);
  // Weekly bar doubles as the swipe indicator: done sessions solid, the card being viewed highlighted.
  const segs = Array.from({ length: total }, (_, i) => `<i class="${i < done.length ? 'on' : ''} ${i === done.length && i < total ? 'cur' : ''}" data-seg="${i}"></i>`).join('');
  const rel = E.gameRelation(S, now, true);
  const gd = S.settings.gameDay;
  const recentGames = (S.games || []).filter(t => now - t < 7 * 864e5).sort((a, b) => b - a);
  const relDay = (t) => { const d = Math.round((E.dayStart(now) - E.dayStart(t)) / 864e5); return d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
  const skipped = S.gameSkips.includes(E.weekKey(now));
  const typeLabel = (c) => c.type === 'full' ? 'Full body' : c.type === 'upper' ? 'Upper body' : 'Lower body + core';
  // Finished sessions sit to the left of the carousel; it opens on the recommended card.
  const doneCards = [...done].sort((a, b) => a.startedAt - b.startedAt).map(w => {
    const st = E.workoutStats(w); const spm = E.setsPerMuscle([w]);
    const top = Object.entries(spm).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => MUSCLES[m]);
    return `<section class="card hero donecard">
      <div class="row nopad"><span class="cap ok">${ICON.check} Done · ${dayName(w.startedAt)}</span>${st.prs ? `<span class="pill gold">${ICON.trophy} ${st.prs}</span>` : ''}</div>
      <h2>${top.join(', ') || esc(w.name)}</h2><p class="sub">${esc(w.name)}</p>
      <div class="stats3"><div><b>${fmtDur(st.dur)}</b><small>time</small></div><div><b>${st.sets}</b><small>sets</small></div><div><b>${st.vol >= 1000 ? (st.vol / 1000).toFixed(1) + 't' : st.vol + 'kg'}</b><small>volume</small></div></div>
      <button class="btn big wide" data-a="viewWorkout" data-v="${w.id}">View summary</button>
    </section>`; }).join('');
  const weekDone = `<section class="card hero center-text"><h2>Week done</h2><p class="sub">All ${total} sessions complete. Rest up, or add an extra one.</p><button class="btn wide" data-a="extraSession">Extra session</button></section>`;
  let upNext = '';
  {
    upNext = `<div class="carousel" id="carousel" data-start="${done.length}">${doneCards}${cards.length ? '' : weekDone}${cards.map((c, ci) => {
    const mins = S.cardMin[c.key] || Number(S.settings.minutes) || 60;
    const p = E.generateSession(S, c, { minutes: mins, now });
    const sets = p.exercises.reduce((a, e) => a + e.sets.filter(s => !s.warmup).length, 0);
    return `<section class="card hero" id="card-${c.key}">
      <div class="row nopad"><span class="cap accent">${ci === 0 ? 'Recommended · ' : ''}${typeLabel(c)}</span><span class="cap">~${p.estMinutes} min</span></div>
      <h2>${c.muscles.slice(0, 4).map(m => MUSCLES[m]).join(', ')}</h2>
      <div class="ready-row">${Object.entries(c.perMuscle).map(([m, r]) => `<span class="rchip" style="--c:${heatColor(r)}">${MUSCLES[m]} ${r}%</span>`).join('')}</div>
      ${c.note ? `<div class="note warn">${c.note}</div>` : ''}
      ${c.catchup?.length ? `<div class="note catch">Catching up from last week: ${c.catchup.map(([m, n]) => `+${n} ${MUSCLES[m].toLowerCase()}`).join(', ')}</div>` : ''}
      <div class="stats3"><div><b>${p.exercises.length}</b><small>exercises</small></div><div><b>${sets}</b><small>sets</small></div><div><b>${mins}</b><small>min budget</small></div></div>
      <div class="seg small">${[30, 45, 60, 75, 90].map(m => `<button class="${m === mins ? 'on' : ''}" data-a="cardMin" data-k="${c.key}" data-v="${m}">${m}</button>`).join('')}</div>
      <button class="btn primary big wide" data-a="openCard" data-k="${c.key}">${S.active ? 'View session' : 'Start session'}</button>
    </section>`; }).join('')}</div>
`;
  }
  const later = cards.map(c => {
    const legs = ['quads', 'hamstrings', 'glutes'].filter(m => c.muscles.includes(m));
    const low = Object.entries(c.perMuscle).sort((a, b) => a[1] - b[1])[0];
    const status = c.note ? ['Not today', 'warn'] : c.score < 70 ? ['Recovering', 'warn'] : ['Ready', ''];
    return `<button class="listrow" data-a="cardFocus" data-k="${c.key}"><div class="grow"><b>${typeLabel(c)}</b><small>${c.note || (c.catchup?.length ? `Catching up: ${c.catchup.map(([m]) => MUSCLES[m]).join(', ')}` : `${MUSCLES[low[0]]} ${low[1]}%`)}</small></div><span class="status ${status[1]}">${status[0]}</span>${ICON.chev}</button>`;
  }).join('');
  const mobOn = E.goalsOf(S).mobility && S.settings.mobilityMode !== 'before';
  let mobCard = '';
  if (mobOn) {
    const w = M.weeklySecs(S, now); const areas = M.areasFor(S); const r = M.buildRoutine(S, now); const fin = M.weekDone(S, now);
    mobCard = `<section class="card">
      <div class="row nopad"><span class="cap">Mobility · this week</span><span class="cap ${fin ? 'ok' : ''}">${fin ? 'Done for the week' : `~${r.minutes} min`}</span></div>
      <div class="mobbars">${areas.map(a => { const pct = Math.min(100, w[a] / M.WEEKLY_TARGET_SECS * 100); return `<div><span>${M.AREAS[a]}</span><i><em style="width:${pct}%"></em></i><small>${Math.floor(w[a] / 60)}/10</small></div>`; }).join('')}</div>
      <button class="btn wide" data-a="mobStart">${fin ? 'Extra mobility session' : 'Start mobility'}</button></section>`;
  }
  const worst = Object.entries(ready).filter(([m]) => m !== 'neck').sort((a, b) => a[1] - b[1]).slice(0, 2);
  return `<div class="screen">
    <header class="top col"><span class="cap">${new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</span><h1>This week</h1></header>
    ${S.autoFin ? `<section class="card note autofin"><div class="grow"><b>Workout auto-finished</b><small class="sub">No sets logged after ${clock(S.autoFin.endedAt)}, so it was saved ending then.</small></div><div class="row tight nopad"><button class="btn small" data-a="autoFinOk">OK</button><button class="btn small primary" data-a="autoFinResume">Resume</button></div></section>` : ''}
    <div class="weekbar" id="weekbar" data-done="${done.length}">${segs}</div><p class="sub">${done.length} of ${total} sessions done</p>
    ${S.active ? `<button class="card resume" data-a="openSession"><span class="cap accent">In progress</span><b>${esc(S.active.name)}</b><small>Tap to resume</small></button>` : ''}
    ${upNext}
    ${cards.length > 1 ? `<span class="cap block">Remaining this week · tap to pick</span><div class="list">${later}</div>` : ''}
    ${mobCard}
    <button class="card recov" data-a="recoveryOpen"><div class="mini">${recoveryMap(ready, 120)}</div><div class="grow"><span class="cap">Recovery</span><b>${worst[0][1] >= 85 ? 'Fully recovered' : `${MUSCLES[worst[0][0]]} ${worst[0][1]}%`}</b><small>${worst[0][1] >= 85 ? 'Every muscle is ready' : `${MUSCLES[worst[1][0]]} ${worst[1][1]}% · tap for details`}</small></div>${ICON.chev}</button>
    ${gd !== '' && gd != null || recentGames.length ? `<section class="card">
      ${gd !== '' && gd != null ? `<div class="row nopad"><div class="grow"><b>${skipped ? 'No game this week' : `Game ${DAYS[gd]}`}</b><small class="sub">${skipped ? 'Legs planned as normal' : rel === 'before' ? 'Tomorrow, legs kept fresh' : rel === 'game' ? 'Today. Good luck' : rel === 'after' ? 'Yesterday, legs recovering' : 'Planned around automatically'}</small></div><button class="btn small" data-a="toggleGameWeek">${skipped ? 'Undo' : 'No game'}</button></div>` : ''}
      <div class="row nopad mt8"><div class="grow"><b>Extra game</b><small class="sub">${recentGames.length ? recentGames.map(relDay).join(', ') : 'Log any pickup games'}</small></div><button class="btn small" data-a="logGameOpen">Log</button></div>
      ${recentGames.map(t => `<div class="row nopad"><small class="sub">Played ${relDay(t)}</small><button class="btn small ghost" data-a="removeGame" data-v="${t}">Remove</button></div>`).join('')}
    </section>` : ''}
    ${done.length ? `<span class="cap block">Done this week</span><div class="list">${done.map(w => `<button class="listrow" data-a="viewWorkout" data-v="${w.id}"><div class="grow"><b>${esc(w.name)}</b><small>${dayName(w.startedAt)}</small></div>${ICON.chev}</button>`).join('')}</div>` : ''}
    <div class="spacer"></div></div>`;
}

// ---------------- session (preview / active) ----------------
function currentSession() { return S.active || S.preview; }
function sessionScreen() {
  const s = currentSession(); if (!s) { S.view = { name: 'home' }; return homeScreen(); }
  const active = !!S.active;
  const muscles = [...new Set(s.exercises.flatMap(e => EX[e.exId].primary))];
  const ready = E.readiness(S);
  const lowered = active ? s.exercises.filter(e => e.lowered).length : 0;
  const rows = s.exercises.map((e, i) => {
    const ex = EX[e.exId]; const work = e.sets.filter(x => !x.warmup);
    const doneN = work.filter(x => x.done).length; const allDone = doneN === work.length && work.length;
    const t = e.target; const u = unitOf(ex);
    return `<div class="exrow-wrap" data-swipe="${i}"><div class="swipe-bg">Swap</div>
      <div class="exrow ${allDone ? 'complete' : ''}" data-a="openEx" data-v="${i}">
        <div class="thumb">${muscleIcon(ex.primary, ex.secondary, 46)}${allDone ? `<span class="tick">${ICON.check}</span>` : ''}</div>
        <div class="exinfo">${e.superset || e.isNew ? `<span class="tags">${e.superset ? '<span class="tag">Superset</span>' : ''}${e.isNew ? '<span class="tag new">New this week</span>' : ''}</span>` : ''}<b>${ex.name}</b>
          <small>${work.length} × ${t.reps}${u} ${t.weight != null ? `@ ${E.fmtKg(t.weight)} ${wLabel(ex)}` : ex.loading === 'bodyweight' ? '· BW' : ''}${active ? ` · ${doneN}/${work.length}` : ''}</small></div>
        <button class="icon-btn plain" data-a="exMenu" data-v="${i}" aria-label="Options">${ICON.dots}</button>
      </div></div>`;
  }).join('');
  const totalSets = s.exercises.reduce((n, e) => n + e.sets.filter(x => !x.warmup).length, 0);
  return `<div class="screen">
    <header class="top"><button class="icon-btn" data-a="back" aria-label="Back">${ICON.back}</button>
      ${active ? `<span class="mono pill" id="wtimer">${fmtDur(Date.now() - s.startedAt)}</span>` : ''}
      <button class="btn small ai" data-a="askOpen">${ICON.spark} Ask Claude</button></header>
    <div class="titleblock"><span class="cap accent">${esc(s.name)}</span><h1>${muscles.slice(0, 3).map(m => MUSCLES[m]).join(', ')}</h1></div>
    <div class="stats3 boxed"><div><b>${E.estimateMinutes(s.exercises) + (s.mobility?.length ? 4 : 0)}</b><small>minutes</small></div><div><b>${s.exercises.length}</b><small>exercises</small></div><div><b>${totalSets}</b><small>sets</small></div></div>
    <div class="ready-row">${muscles.map(m => `<span class="rchip" style="--c:${heatColor(ready[m])}">${MUSCLES[m]} ${ready[m]}%</span>`).join('')}</div>
    ${s.aiNote ? `<div class="badge">${ICON.spark} ${esc(s.aiNote)}</div>` : ''}
    ${lowered >= 2 && !s.trimmed ? `<div class="card note"><b>Rough day?</b><span>You've lowered a couple of lifts. Trim a set from the rest of the session? This won't count against your progression.</span><div class="row"><button class="btn small primary" data-a="trimRest">Trim</button><button class="btn small" data-a="dismissTrim">Keep going</button></div></div>` : ''}
    ${s.mobility?.length ? `<section class="card mob"><span class="cap">Mobility warm-up · ~4 min</span>${s.mobility.map(id => { const x = EX[id]; const on = (s.mobDone || []).includes(id);
      return `<div class="row mobrow ${on ? 'on' : ''}"><button class="mobchk" data-a="mobTick" data-v="${id}" aria-label="Mark done">${on ? ICON.check : ''}</button><div class="grow"><b>${x.name}</b><small class="muted">${x.reps[0]}–${x.reps[1]}${unitOf(x) || ' reps'}${x.perSide ? ' per side' : ''} · ${x.reason}</small></div>${x.unit === 's' && !on ? `<button class="btn small" data-a="holdMob" data-v="${id}">${ICON.play} ${x.reps[1]}s</button>` : ''}</div>`; }).join('')}</section>` : ''}
    <div class="row nopad listhead"><span class="cap">Exercises</span><div class="row tight"><small class="sub">Swipe left to swap</small><button class="btn small" data-a="addExercise">+ Add</button></div></div>
    <div class="exlist">${rows}</div>
    <div class="spacer"></div>
    <div class="bottom-cta">${active ? `<button class="btn ghost" data-a="discard">${ICON.x}</button><button class="btn primary big" data-a="finish">Finish</button>` : `<button class="btn primary big wide" data-a="startWorkout">Start workout</button>`}</div>
  </div>`;
}

const rirRow = (cur, attrs) => `<div class="rirrow"><span class="cap">Last set: reps left</span><div class="rirchips">${[['3+', 'g'], ['1-2', 'y'], ['0', 'r']].map(([v, c]) => `<button class="rc ${c} ${cur === v ? 'sel' : ''}" ${attrs} data-v="${v}">${v === '1-2' ? '1–2' : v}</button>`).join('')}</div></div>`;
// ---------------- exercise logging ----------------
function exerciseScreen() {
  const a = currentSession(); const preview = !S.active; const i = S.view.i; const e = a?.exercises[i];
  if (!e) { S.view = { name: 'session' }; return sessionScreen(); }
  const ex = EX[e.exId]; const t = e.target; const u = unitOf(ex);
  let workN = 0;
  const rows = e.sets.map((s, j) => {
    const label = s.warmup ? 'W' : String(++workN);
    const pb = E.plateBreakdown(ex, s.weight, S);
    const plates = pb ? `<div class="plates">${pb.perSide.map(p => `<i style="height:${E.PLATE_HEIGHT[p]}px;background:${E.PLATE_COLOURS[p]};color:${E.PLATE_TEXT[p]}"><span>${E.fmtKg(p)}</span></i>`).join('')}</div>` : '<div class="plates none"></div>';
    const isNext = !s.done && j === e.sets.findIndex(x => !x.done);
    const timed = ex.unit === 's' && !s.done && !preview;
    return `<div class="setwrap" data-setswipe="${i}-${j}"><button class="setdel" data-a="delSet" data-i="${i}" data-j="${j}">${ICON.trash}<span>Delete</span></button>
      <div class="setrow ${s.done ? 'done' : ''} ${s.warmup ? 'warm' : ''} ${isNext && !preview ? 'next' : ''}">
      ${preview ? `<div class="setnum">${label}</div>` : timed ? `<button class="setnum play" data-a="holdStart" data-i="${i}" data-j="${j}" aria-label="Start hold for set ${label}">${ICON.play}</button>` : `<button class="setnum" data-a="toggleSet" data-i="${i}" data-j="${j}">${s.done ? (s.pr ? ICON.trophy : ICON.check) : label}</button>`}
      <label class="cell"><input class="setin" inputmode="numeric" pattern="[0-9]*" data-i="${i}" data-j="${j}" data-f="reps" value="${s.reps ?? ''}"><small>${u || 'reps'}${ex.perSide ? '/side' : ''}</small></label>
      <label class="cell"><input class="setin" inputmode="decimal" data-i="${i}" data-j="${j}" data-f="weight" value="${s.weight != null ? E.fmtKg(s.weight) : ''}" placeholder="${ex.loading === 'bodyweight' ? 'BW' : 'Set'}"><small>${wLabel(ex)}</small></label>
      ${plates}
    </div></div>${s.pr ? `<div class="prlabel">${ICON.trophy} ${s.pr}</div>` : ''}`;
  }).join('');
  const next = preview ? a.exercises.findIndex((x, k) => k > i && x.sets.some(s => !s.done)) : nextAfter(a, i);
  const canBusy = !preview && i < a.exercises.length - 1 && !e.sets.some(x => x.done && !x.warmup);
  const rest = a.rest;
  return `<div class="screen ex">
    <header class="top"><button class="icon-btn" data-a="openSession" aria-label="Back to session">${ICON.back}</button>
      <span class="cap mono">${i + 1} of ${a.exercises.length}${preview ? ' · preview' : ` · <span id="wtimer">${fmtDur(Date.now() - a.startedAt)}</span>`}</span>
      <button class="icon-btn" data-a="swapOpen" data-v="${i}" aria-label="Swap exercise">${ICON.swap}</button></header>
    <div class="exhead"><span class="thumb lg">${muscleIcon(ex.primary, ex.secondary, 56)}</span><div><h1>${ex.name}</h1>
      <small class="sub">${ex.primary.map(m => MUSCLES[m]).join(', ')} · ${t.lo}–${t.hi} ${u || 'reps'}${ex.perSide ? ' per side' : ''} · <button class="linkbtn" data-a="restCycle" data-v="${i}">rest ${fmtDur((e.rest ?? ex.rest) * 1000)}</button>${e.superset ? ' · superset' : ''}</small></div></div>
    ${preview ? `<div class="badge muted-badge">Preview. Edit anything here, then tap Start workout.</div>` : ''}
    <div class="badge">${ICON.spark} ${esc(t.reason)}</div>
    <div class="sethead"><span>Set</span><span>${u === 's' ? 'Secs' : u === 'm' ? 'Metres' : 'Reps'}</span><span>${ex.loading === 'dumbbell' ? 'kg each' : 'Weight'}</span><span>${E.plateBreakdown(ex, 100, S) ? 'Plates per side' : ''}</span></div>
    <div class="sets">${rows}</div>
    ${!preview && e.sets.filter(x => !x.warmup).every(x => x.done) ? rirRow(e.rir, `data-a="setRir" data-i="${i}"`) : ''}
    <button class="btn dashed wide" data-a="addSet" data-v="${i}">+ Add set</button>
    ${(() => { const h = E.exerciseHistory(S, e.exId).slice(0, 3); return h.length ? `<section class="card"><h3>Last sessions</h3>${h.map(x => `<div class="row"><small class="muted">${shortDate(x.at)}</small><span>${x.sets.map(z => `${z.reps}${u}×${z.weight ?? 'BW'}`).join(', ')}</span></div>`).join('')}</section>` : ''; })()}
    <section class="card"><h3>Notes</h3><textarea id="noteIn" data-ex="${e.exId}" placeholder="Seat height, grip, cues… carries over to next time">${esc(S.notes[e.exId] || '')}</textarea></section>
    ${preview ? `<button class="btn primary big wide" data-a="startFrom" data-v="${i}">Start workout</button>${next >= 0 ? `<button class="btn wide" data-a="openEx" data-v="${next}">Next: ${EX[a.exercises[next].exId].name} ${ICON.chev}</button>` : ''}`
      : `${canBusy ? `<button class="btn wide" data-a="busyLater" data-v="${i}">Busy, do later</button>` : ''}${next >= 0 ? `<button class="btn wide" data-a="openEx" data-v="${next}">Next: ${EX[a.exercises[next].exId].name} ${ICON.chev}</button>` : `<button class="btn primary wide" data-a="openSession">Back to session</button>`}`}
    <div class="spacer"></div>
    ${rest && !preview ? `<div class="restbar"><span class="cap accent">Rest</span><button data-a="restAdd" data-v="-15">−15s</button><span class="mono big" id="rest-time">${fmtDur(rest.end - Date.now())}</span><button data-a="restAdd" data-v="15">+15s</button><button class="icon-btn" data-a="restStop">${ICON.stop}</button><div class="restprog" id="rest-prog"></div></div>` : ''}
  </div>`;
}

// ---------------- mobility routine ----------------
function mobilityScreen() {
  const m = S.mob; if (!m) { S.view = { name: 'home' }; return homeScreen(); }
  if (m.phase === 'overview') {
    const drills = [...new Set(m.steps.map(x => x.drill))];
    const secs = m.steps.reduce((a, x) => a + x.secs + M.PREP_SECS, 0);
    return `<div class="screen">
      <header class="top"><button class="icon-btn" data-a="mobCancel" aria-label="Back">${ICON.back}</button><span></span><span></span></header>
      <div class="titleblock"><span class="cap accent">Mobility</span><h1>${drills.length} stretches · ${Math.round(secs / 60)} min</h1><p class="sub">Each stretch is held for 2 rounds${drills.some(id => M.DRILL[id].sides === 2) ? ', each side' : ''}. The timer starts when you tap Start.</p></div>
      <div class="list">${drills.map(id => { const d = M.DRILL[id]; const alt = M.DRILLS.some(x => x.area === d.area && x.id !== id);
        return `<div class="listrow static mobitem"><div class="grow"><span class="cap">${M.AREAS[d.area]}</span><b>${d.name}</b><small>${d.hold}s${d.sides === 2 ? ' per side' : ''} × 2 · ${d.cue}</small></div>${alt ? `<button class="btn small" data-a="mobSwap" data-v="${id}">Swap</button>` : ''}</div>`; }).join('')}</div>
      <div class="spacer"></div>
      <div class="bottom-cta"><button class="btn primary big wide" data-a="mobGo">Start</button></div></div>`;
  }
  const st = m.steps[m.i]; const d = st && M.DRILL[st.drill];
  const left = m.paused ? m.remaining : Math.max(0, m.end - Date.now());
  const total = (m.phase === 'prep' ? M.PREP_SECS : st.secs) * 1000;
  const C = 2 * Math.PI * 92;
  const upcoming = m.steps.slice(m.i + 1).filter((x, k, arr) => x.drill !== st.drill && !arr.slice(0, k).some(y => y.drill === x.drill)).slice(0, 3);
  return `<div class="screen mobscreen">
    <header class="top"><button class="icon-btn" data-a="mobEnd" aria-label="End">${ICON.x}</button><span class="cap mono">${m.i + 1} of ${m.steps.length}</span><span style="width:44px"></span></header>
    <div class="titleblock center-text"><span class="cap accent">${M.AREAS[st.area]}${st.side ? ` · ${st.side}` : ''} · round ${st.round} of ${st.rounds}</span><h1>${d.name}</h1><p class="sub">${d.cue}</p></div>
    <div class="ringwrap"><svg viewBox="0 0 200 200" width="230" height="230"><circle cx="100" cy="100" r="92" class="rbg"/><circle id="mob-ring" cx="100" cy="100" r="92" class="rfg ${m.phase}" stroke-dasharray="${C * (1 - left / total)} ${C}" transform="rotate(-90 100 100)"/></svg>
      <div class="ringtext"><span class="cap">${m.phase === 'prep' ? 'Get ready' : m.paused ? 'Paused' : 'Hold'}</span><b class="mono" id="mob-time">${Math.ceil(left / 1000)}</b></div></div>
    <div class="row center gap"><button class="icon-btn lg" data-a="mobPrev" aria-label="Previous">${ICON.back}</button><button class="btn primary big" data-a="mobPause">${m.paused ? 'Resume' : 'Pause'}</button><button class="icon-btn lg" data-a="mobSkip" aria-label="Skip">${ICON.chev}</button></div>
    ${upcoming.length ? `<span class="cap block">Up next</span><div class="list">${upcoming.map(x => `<div class="listrow static"><div class="grow"><b>${M.DRILL[x.drill].name}</b><small>${M.AREAS[x.area]} · ${x.secs}s${x.side ? ' per side' : ''}</small></div></div>`).join('')}</div>` : ''}
    <div class="spacer"></div></div>`;
}
function mobStart() {
  unlockAudio();
  const r = M.buildRoutine(S);
  S.mob = { steps: r.steps, i: 0, phase: 'overview', end: 0, paused: false, remaining: 0, secs: {}, startedAt: Date.now() };
  S.view = { name: 'mobility' }; render();
}
function mobAdvance(credit) {
  const m = S.mob; const st = m.steps[m.i];
  if (m.phase === 'hold' && credit) m.secs[st.area] = (m.secs[st.area] || 0) + credit;
  if (m.phase === 'prep') { m.phase = 'hold'; m.end = Date.now() + st.secs * 1000; return render(); }
  m.i++;
  if (m.i >= m.steps.length) return mobFinish();
  m.phase = 'prep'; m.end = Date.now() + M.PREP_SECS * 1000; render();
}
function mobFinish() {
  const m = S.mob; S.mob = null;
  const total = Object.values(m.secs).reduce((a, b) => a + b, 0);
  if (total >= 30) { S.mobilityLog = [...(S.mobilityLog || []).filter(l => Date.now() - l.at < 70 * 864e5), { at: Date.now(), secs: m.secs }]; persistProfile(); toast(`${ICON.check} Mobility logged · ${Math.round(total / 60)} min`, 'ok'); }
  S.view = { name: 'home' }; render();
}

// ---------------- summary ----------------
function summaryScreen() {
  const w = S.workouts.find(x => x.id === S.view.id); if (!w) { S.view = { name: 'home' }; return homeScreen(); }
  const st = E.workoutStats(w);
  return `<div class="screen">
    <header class="top"><button class="icon-btn" data-a="tab" data-v="${S.view.from || 'train'}">${ICON.back}</button><span></span><button class="icon-btn danger" data-a="deleteWorkout" data-v="${w.id}">${ICON.trash}</button></header>
    <input class="title-input" id="wname" data-id="${w.id}" value="${esc(w.name)}">
    <button class="timeedit" data-a="editTime" data-v="${w.id}"><span class="mono accent big">${fmtDur(st.dur)}</span><span class="muted">${new Date(w.startedAt).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · <u>Edit</u></span></button>
    <section class="card stats4">
      <div><small>Volume</small><b class="c-blue">${st.vol.toLocaleString()} kg</b></div>
      <div><small>Sets</small><b class="c-orange">${st.sets}</b></div>
      <div><small>Records</small><b class="c-gold">${st.prs}</b></div>
      <div><small>Avg rest</small><b class="c-teal">${st.avgRest > 10000 ? fmtDur(st.avgRest) : '–'}</b></div>
    </section>
    ${w.rough ? '<div class="card note"><b>Rough day logged</b><span>This session won\'t count against your progression.</span></div>' : ''}
    <section class="card"><h3>Exercises</h3>${w.exercises.filter(e => e.sets.some(s => s.done)).map(e => {
      const ex = EX[e.exId]; const ws = e.sets.filter(s => s.done && !s.warmup); const best = ws.reduce((b, s) => E.e1rm(s.weight, s.reps) >= E.e1rm(b.weight, b.reps) ? s : b, ws[0] || {});
      const pr = e.sets.find(s => s.pr);
      const k = w.exercises.indexOf(e);
      return `<div class="sumex"><button class="row link" data-a="exDetail" data-v="${e.exId}"><div class="thumb sm">${muscleIcon(ex.primary, ex.secondary, 44)}</div><div class="grow"><b>${ex.name}</b><small class="muted">${ws.length} sets · best ${best.reps}${unitOf(ex)} × ${best.weight ?? 'BW'}${best.weight ? ' kg' : ''}</small></div>${pr ? `<span class="pill gold">${ICON.trophy} ${pr.pr.split(' ')[0]}</span>` : ''}</button>
        ${ws.length ? rirRow(e.rir || e.firstRir, `data-a="setRirSaved" data-w="${w.id}" data-k="${k}"`) : ''}</div>`;
    }).join('')}</section>
    <button class="btn primary big wide" data-a="tab" data-v="${S.view.from || 'train'}">Done</button><div class="spacer"></div></div>`;
}

// ---------------- progress ----------------
function progressScreen() {
  const now = Date.now(); const DAYMS = 864e5, WK = 7 * DAYMS;
  const ws = E.weekStart(now);
  const plan = E.planWeek(S.settings);
  const done = [...S.workouts].sort((a, b) => a.startedAt - b.startedAt);
  // The workout in progress counts towards this week's numbers.
  const live = S.active && S.active.exercises?.some(e => e.sets.some(x => x.done && !x.warmup)) ? [{ ...S.active, startedAt: S.active.startedAt || now }] : [];
  const all = [...done, ...live];
  const thisWeek = all.filter(w => w.startedAt >= ws);
  const g = E.goalsOf(S);
  if (!all.length) return `<div class="screen"><header class="top"><h1>Progress</h1></header><section class="card"><p class="muted">Log your first workout and your progress shows up here.</p></section><div class="spacer"></div></div>`;

  // ---- since you started ----
  const first = all[0].startedAt; const firstWk = E.weekStart(first);
  const weeks = Math.max(1, Math.round((ws - firstWk) / WK) + 1);
  const fullWeeks = Math.max(1, Math.round((ws - firstWk) / WK)); // completed weeks only
  const pastSessions = done.filter(w => w.startedAt < ws).length;
  const perWk = ws > firstWk ? pastSessions / fullWeeks : thisWeek.length;
  const startDate = new Date(first).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });

  // ---- lifts: first session vs now ----
  const topSet = (sets) => sets.reduce((b, x) => (x.weight || 0) > (b.weight || 0) || ((x.weight || 0) === (b.weight || 0) && x.reps > b.reps) ? x : b, sets[0]);
  const exIds = [...new Set(done.flatMap(w => w.exercises.filter(e => e.sets.some(x => x.done && !x.warmup)).map(e => e.exId)))].filter(id => EX[id] && !EX[id].tags.includes('mobility'));
  const lifts = exIds.map(id => {
    const ex = EX[id]; const h = E.exerciseHistory(S, id).slice().reverse(); // oldest first
    const bw = ex.loading === 'bodyweight' || ex.unit === 's' || ex.unit === 'm';
    const score = (x) => bw ? Math.max(...x.sets.map(z => z.reps)) : Math.max(...x.sets.map(z => E.e1rm(z.weight, z.reps) || 0));
    const firstH = h[0], lastH = h.at(-1);
    // "Now" = best of the last two sessions, so one rough day doesn't read as a drop.
    const recent = h.slice(-2); const nowScore = Math.max(...recent.map(score)); const startScore = score(firstH);
    const pct = startScore ? (nowScore - startScore) / startScore * 100 : 0;
    const seed = SEEDS[id]; const gravl = !bw && seed && h.length > 1 && nowScore > (seed.e1rm || E.e1rm(seed.weight, seed.reps));
    let status = 'new';
    if (h.length >= 2) status = pct >= 2 ? 'up' : pct <= -3 ? 'down' : 'hold';
    const fmtSet = (x) => { const t = topSet(x.sets); return bw ? `${t.reps}${unitOf(ex) || ''}` : `${E.fmtKg(t.weight || 0)}×${t.reps}`; };
    const spark = h.map(x => bw ? Math.max(...x.sets.map(z => z.reps)) : topSet(x.sets).weight || 0);
    return { id, ex, n: h.length, pct, status, gravl, from: fmtSet(firstH), to: fmtSet(lastH), spark, last: lastH.at };
  }).sort((a, b) => b.n - a.n || b.last - a.last);
  const tracked = lifts.filter(l => l.n >= 2);
  const cnt = (k) => tracked.filter(l => l.status === k).length;
  const holdLabel = g.cut ? 'Holding (good on a cut)' : 'Holding';
  const STATUS = { up: ['Progressing', 'up'], hold: [holdLabel, 'hold'], down: ['Down', 'down'], new: ['1 session', 'new'] };
  const sparkSvg = (v) => { if (v.length < 2) return '<svg class="spark"></svg>'; const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
    const pts = v.map((y, i) => `${(i / (v.length - 1) * 60).toFixed(1)},${(20 - (y - lo) / r * 16 - 2).toFixed(1)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 60 20"><polyline points="${pts}"/></svg>`; };
  const liftRow = (l) => { const [lab, cls] = STATUS[l.status]; return `<button class="row link lift" data-a="exDetail" data-v="${l.id}">
    <div class="grow"><b>${l.ex.name}${l.gravl ? ` <span class="pill ok" title="Beat your Gravl best">${ICON.check} Gravl</span>` : ''}</b>
    <small class="muted">${l.n > 1 ? `${l.from} → ${l.to} · ${l.n} sessions` : l.to}</small></div>
    ${sparkSvg(l.spark)}<div class="lstat"><b class="st-${cls}">${l.n > 1 ? `${l.pct >= 0 ? '+' : ''}${Math.round(l.pct)}%` : ''}</b><small class="st-${cls}">${lab}</small></div></button>`; };
  const showAll = S.view.allLifts;

  // ---- weekly sets chart ----
  const nW = Math.min(weeks, 16);
  const wk = Array.from({ length: nW }, (_, k) => { const s0 = ws - (nW - 1 - k) * WK; const list = all.filter(w => w.startedAt >= s0 && w.startedAt < s0 + WK);
    return { s0, sets: list.reduce((a, w) => a + E.workoutStats(w).sets, 0), n: list.length }; });
  const maxSets = Math.max(10, ...wk.map(x => x.sets));
  const bw = 300 / nW;
  const bars = wk.map((x, k) => { const h = x.sets / maxSets * 90; const cur = k === nW - 1;
    return `<rect x="${(k * bw + bw * 0.18).toFixed(1)}" y="${(100 - h).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="3" class="${cur ? 'bar cur' : 'bar'}"/>${x.sets ? `<text x="${(k * bw + bw / 2).toFixed(1)}" y="${(96 - h).toFixed(1)}" text-anchor="middle" class="axis">${x.sets}</text>` : ''}`; }).join('');
  const lbl = (t) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const wkChart = `<svg class="chart bars" viewBox="0 0 300 118">${bars}<text x="2" y="114" class="axis">${lbl(wk[0].s0)}</text><text x="298" y="114" text-anchor="end" class="axis">This week</text></svg>`;

  // ---- muscle rings: average per week over the last 4 weeks (including this one) ----
  const span = Math.min(4, weeks); const from = ws - (span - 1) * WK;
  const spm = E.setsPerMuscle(all.filter(w => w.startedAt >= from));
  const rings = Object.keys(MUSCLES).map(m => ({ m, b: E.band(m, S), v: spm[m] / span })).filter(x => x.b);
  const ring = ({ m, b, v }) => { const pct = Math.min(1, v / b.hi); const col = v < b.lo ? 'var(--muted2)' : v > b.hi ? '#f5a524' : '#22c55e'; const C = 2 * Math.PI * 22;
    return `<div class="ring"><svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="22" class="rbg"/>${pct > 0 ? `<circle cx="27" cy="27" r="22" stroke="${col}" stroke-dasharray="${C * pct} ${C}" transform="rotate(-90 27 27)" class="rfg"/>` : ''}</svg><b>${Math.round(v)}</b><small>${MUSCLES[m]}</small><em>${b.lo}–${b.hi}</em></div>`; };

  // PRs since start
  let prCount = 0; done.forEach(w => w.exercises.forEach(e => e.sets.forEach(x => { if (x.pr) prCount++; })));
  // calendar
  const d = new Date(); const y = d.getFullYear(), mo = d.getMonth(); const firstD = new Date(y, mo, 1); const days = new Date(y, mo + 1, 0).getDate(); const off = (firstD.getDay() + 6) % 7;
  const wDays = new Map(); S.workouts.forEach(w => { const t = new Date(w.startedAt); if (t.getFullYear() === y && t.getMonth() === mo) wDays.set(t.getDate(), w.id); });
  const cal = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="ch">${x}</span>`).join('') + Array.from({ length: off }, () => '<span></span>').join('') + Array.from({ length: days }, (_, k) => { const n = k + 1; const id = wDays.get(n); return id ? `<button class="cd on" data-a="viewWorkout" data-v="${id}" data-from="progress">${n}</button>` : `<span class="cd ${n === d.getDate() ? 'today' : ''}">${n}</span>`; }).join('');

  return `<div class="screen">
    <header class="top"><h1>Progress</h1></header>
    <section class="card"><h3>Since ${startDate}</h3>
      <div class="stats3"><div><b>${done.length}</b><small>sessions</small></div><div><b>${(Math.round(perWk * 10) / 10)}<span class="muted small">/${plan.length}</span></b><small>per week</small></div><div><b>${prCount}</b><small>PRs</small></div></div>
      ${tracked.length ? `<p class="small sumline"><span class="st-up">${cnt('up')} progressing</span> · <span class="st-hold">${cnt('hold')} holding</span> · <span class="st-down">${cnt('down')} down</span></p>` : ''}</section>
    <section class="card"><h3>Lifts: first session vs now</h3><p class="muted small">Top set logged. % is estimated strength (e1RM), using your best of the last two sessions. Tap for the full graph.</p>
      ${lifts.length ? (showAll ? lifts : lifts.slice(0, 8)).map(liftRow).join('') : '<p class="muted small">Finish a workout to start tracking.</p>'}
      ${lifts.length > 8 ? `<button class="btn small ghost wide" data-a="toggleAllLifts">${showAll ? 'Show fewer' : `Show all ${lifts.length}`}</button>` : ''}</section>
    <section class="card"><h3>Working sets per week</h3>${wkChart}</section>
    <section class="card"><h3>Sets per muscle</h3><p class="muted small">Average per week over the last ${span === 1 ? 'week' : `${span} weeks`}, including today. Grey = below target, green = in range, amber = above.</p><div class="rings">${rings.map(ring).join('')}</div></section>
    ${E.goalsOf(S).mobility ? (() => { const w = M.weeklySecs(S); return `<section class="card"><h3>Mobility this week</h3><p class="sub">Target about 10 min per area. Gains level off beyond that.</p><div class="mobbars">${M.areasFor(S).map(a => `<div><span>${M.AREAS[a]}</span><i><em style="width:${Math.min(100, w[a] / M.WEEKLY_TARGET_SECS * 100)}%"></em></i><small>${Math.floor(w[a] / 60)}/10</small></div>`).join('')}</div></section>`; })() : ''}
    <section class="card"><h3>${d.toLocaleDateString('en-AU', { month: 'long' })}</h3><p class="muted small">${wDays.size} workouts this month</p><div class="cal">${cal}</div></section>
    <section class="card"><h3>Latest workouts</h3>${S.workouts.slice(0, 6).map(w => { const st = E.workoutStats(w); return `<button class="row link" data-a="viewWorkout" data-v="${w.id}" data-from="progress"><div class="grow"><b>${esc(w.name)}</b><small class="muted">${shortDate(w.startedAt)} · ${fmtDur(st.dur)}</small></div>${st.prs ? `<span class="pill gold">${ICON.trophy} ${st.prs}</span>` : ''}</button>`; }).join('') || '<p class="muted small">Nothing yet.</p>'}</section>
    <div class="spacer"></div></div>`;
}

function exDetailScreen() {
  const id = S.view.id; const ex = EX[id]; const metric = S.view.metric || (ex.loading === 'bodyweight' ? 'reps' : 'weight'); const range = S.view.range || 'all';
  const cut = { '1m': 30, '3m': 91, '6m': 182, all: 1e5 }[range] * 864e5;
  const hist = E.exerciseHistory(S, id).filter(h => Date.now() - h.at < cut).reverse();
  const val = (h) => metric === 'e1rm' ? Math.max(...h.sets.map(s => E.e1rm(s.weight, s.reps))) : metric === 'weight' ? Math.max(...h.sets.map(s => s.weight || 0)) : metric === 'volume' ? h.sets.reduce((a, s) => a + (s.weight || 0) * s.reps, 0) : Math.max(...h.sets.map(s => s.reps));
  const pts = hist.map(h => ({ x: h.at, y: Math.round(val(h) * 10) / 10 }));
  const prs = []; let mx = -1; hist.forEach((h, i) => { const v = Math.max(...h.sets.map(s => E.e1rm(s.weight, s.reps) || s.reps)); if (v > mx) { if (i) prs.push(i); mx = v; } });
  const b = E.bestFor(S, id);
  const boosted = S.boosted.includes(id), excluded = S.excluded.includes(id);
  const seg = (field, opts, cur) => `<div class="seg small">${opts.map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-a="exView" data-f="${field}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const bar = E.barWeight(ex, S);
  return `<div class="screen">
    <header class="top"><button class="icon-btn" data-a="tab" data-v="progress">${ICON.back}</button><span></span><span></span></header>
    <div class="exhead">${muscleIcon(ex.primary, ex.secondary, 64)}<div><h1>${ex.name}</h1><small class="muted">${ex.reason}</small></div></div>
    <div class="grid3"><section class="card stat"><small>e1RM</small><b class="c-blue">${b.e1rm ? E.fmtKg(Math.round(b.e1rm * 10) / 10) : '–'}</b></section><section class="card stat"><small>Max weight</small><b class="c-orange">${b.weight || '–'}</b></section><section class="card stat"><small>Max reps</small><b class="c-green">${b.reps || '–'}</b></section></div>
    <section class="card">${seg('metric', ex.loading === 'bodyweight' ? [['reps', 'Reps']] : [['weight', 'Top weight'], ['e1rm', 'e1RM'], ['volume', 'Volume'], ['reps', 'Reps']], metric)}
      ${lineChart(pts, { unit: metric === 'reps' ? unitOf(ex) || 'reps' : 'kg', prs })}${seg('range', [['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['all', 'All']], range)}</section>
    <div class="chips pad"><button class="chip ${boosted ? 'on' : ''}" data-a="boost" data-v="${id}">${ICON.heart} ${boosted ? 'Boosted' : 'Boost'}</button><button class="chip ${excluded ? 'on danger' : ''}" data-a="exclude" data-v="${id}">${excluded ? 'Excluded' : 'Exclude'}</button>
      ${bar != null && ex.loading === 'barbell' ? `<button class="chip" data-a="barOverride" data-v="${id}">Bar ${bar} kg</button>` : ''}</div>
    <section class="card"><h3>History</h3>${E.exerciseHistory(S, id).slice(0, 12).map(h => `<div class="row"><small class="muted">${shortDate(h.at)}${h.rough ? ' · rough' : ''}</small><span>${h.sets.map(s => `${s.reps}${unitOf(ex)}×${s.weight ?? 'BW'}`).join(', ')}</span></div>`).join('') || '<p class="muted small">No sets yet.</p>'}</section>
    <div class="spacer"></div></div>`;
}

// ---------------- sheets ----------------
function sheetHtml() {
  const sh = S.sheet; if (!sh) return '';
  let inner = '';
  if (sh.type === 'edit') {
    const a = S.active, e = a.exercises[sh.i], s = e.sets[sh.j], ex = EX[e.exId];
    const isW = sh.f === 'weight'; const step = isW ? E.incFor(ex) : 1; const v = sh.value;
    inner = `<h3>${isW ? `Weight (${wLabel(ex)})` : unitOf(ex) === 's' ? 'Seconds' : unitOf(ex) === 'm' ? 'Metres' : 'Reps'}</h3>
      <div class="stepper"><button data-a="sheetAdj" data-v="${-step * 2}">−${E.fmtKg(step * 2)}</button><button data-a="sheetAdj" data-v="${-step}">−${E.fmtKg(step)}</button>
        <input id="sheetVal" type="number" inputmode="decimal" value="${v ?? ''}" placeholder="${isW ? 'BW' : ''}"><button data-a="sheetAdj" data-v="${step}">+${E.fmtKg(step)}</button><button data-a="sheetAdj" data-v="${step * 2}">+${E.fmtKg(step * 2)}</button></div>
      <label class="row toggle"><span>Apply to remaining sets</span><input type="checkbox" id="applyRest" ${sh.applyRest ? 'checked' : ''}></label>
      <button class="btn primary big wide" data-a="sheetSave">Done</button>`;
  } else if (sh.type === 'rir') {
    inner = `<span class="kicker red">EXERTION · ${EX[S.active.exercises[sh.i].exId].name}</span><h3>On your last set, how many more reps could you have done?</h3><p class="sub">Sets next session's weight. You can change it later on the exercise or the summary.</p>
      <div class="rir"><button class="g" data-a="rir" data-v="3+">3+</button><button class="y" data-a="rir" data-v="1-2">1–2</button><button class="r" data-a="rir" data-v="0">0</button></div><button class="btn ghost wide" data-a="closeSheet">Skip</button>`;
  } else if (sh.type === 'adjust') {
    inner = `<h3>${sh.up ? 'Feeling strong' : 'Tough one'}</h3><p>${sh.up ? `That looked easy. Do the remaining sets at <b>${E.fmtKg(sh.weight)} kg</b>?` : `Drop the remaining sets to <b>${E.fmtKg(sh.weight)} kg</b> to stay in range?`}</p>
      <div class="row"><button class="btn primary big grow" data-a="applyAdjust">Yes</button><button class="btn big grow" data-a="closeSheet">Keep as is</button></div>`;
  } else if (sh.type === 'info') {
    inner = `<h3>${esc(sh.title)}</h3><p class="sub" style="line-height:1.6">${sh.body}</p>`;
  } else if (sh.type === 'recovery') {
    const ready = E.readiness(S);
    inner = `<h3>Recovery</h3><p class="sub">Estimated from your training and games. Tap a muscle if you're sore.</p>
      <div class="mapwrap" data-a="mapTap">${recoveryMap(ready)}</div>
      <div class="legend"><span style="--c:#2F7BFF">Fresh</span><span style="--c:#7aa8ff">Good</span><span style="--c:#f5a524">Tired</span><span style="--c:#e5484d">Sore</span></div>
      <div class="mgrid">${Object.keys(MUSCLES).filter(m => m !== 'neck').map(m => `<button class="mcell" data-a="soreOpen" data-v="${m}"><span class="dot" style="background:${heatColor(ready[m])}"></span>${MUSCLES[m]}<b>${ready[m]}%</b>${S.soreness[m] ? '<em>sore</em>' : ''}</button>`).join('')}</div>`;
  } else if (sh.type === 'game') {
    inner = `<h3>When did you play?</h3><p class="muted small">Counts towards leg recovery.</p>
      ${[0, 1, 2].map(d => `<button class="btn wide" data-a="logGame" data-v="${d}">${d === 0 ? 'Today' : d === 1 ? 'Yesterday' : '2 days ago'}</button>`).join('')}`;
  } else if (sh.type === 'ask') {
    const quick = ['Only have 30 min', "Gym's packed, avoid cables", 'Something is sore', 'Low energy today', 'More arms today'];
    inner = `<h3>${ICON.spark} Rework this session</h3><p class="muted small">Tell Claude what's going on. Completed exercises stay as they are.</p>
      <div class="chips">${quick.map(q => `<button class="chip" data-a="askQuick" data-v="${esc(q)}">${q}</button>`).join('')}</div>
      <textarea id="askIn" placeholder="e.g. left knee sore, keep it upper-focused">${esc(sh.text || '')}</textarea>
      <button class="btn primary big wide" data-a="askSend" ${S.busy ? 'disabled' : ''}>${S.busy === 'rework' ? '<span class="spinner sm"></span> Reworking' : 'Rework session'}</button>`;
  } else if (sh.type === 'swap') {
    inner = swapSheet(sh);
  } else if (sh.type === 'menu') {
    inner = `<h3>${EX[currentSession().exercises[sh.i].exId].name}</h3>
      <button class="btn wide" data-a="swapOpen" data-v="${sh.i}">${ICON.swap} Swap</button>
      <button class="btn wide" data-a="move" data-v="-1">Move up</button><button class="btn wide" data-a="move" data-v="1">Move down</button>
      <button class="btn wide" data-a="supersetNext">${currentSession().exercises[sh.i].superset ? 'Remove superset' : 'Superset with next'}</button>
      <button class="btn wide" data-a="setCount" data-v="1">+1 set</button><button class="btn wide" data-a="setCount" data-v="-1">−1 set</button>
      <button class="btn wide danger" data-a="removeEx">Remove</button>`;
  } else if (sh.type === 'sore') {
    const cur = S.soreness[sh.m]?.level || 'fresh';
    inner = `<h3>${MUSCLES[sh.m]}</h3><p class="muted small">Only needed if the estimate feels wrong.</p>
      <div class="rir"><button class="g ${cur === 'fresh' ? 'sel' : ''}" data-a="setSore" data-v="fresh">Fresh</button><button class="y ${cur === 'bit' ? 'sel' : ''}" data-a="setSore" data-v="bit">Bit sore</button><button class="r ${cur === 'very' ? 'sel' : ''}" data-a="setSore" data-v="very">Very sore</button></div>`;
  } else if (sh.type === 'wtime') {
    const w = S.workouts.find(x => x.id === sh.id);
    const pad = (n) => String(n).padStart(2, '0'); const d = new Date(w.startedAt);
    const local = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    inner = `<h3>Workout time</h3>
      <label class="field"><span>Started</span><input type="datetime-local" id="wtStart" value="${local}"></label>
      <label class="field"><span>Length (minutes)</span><input id="wtMin" inputmode="numeric" pattern="[0-9]*" value="${Math.round((w.endedAt - w.startedAt) / 60000)}"></label>
      <button class="btn primary big wide" data-a="saveTime" data-v="${w.id}">Save</button>`;
  } else if (sh.type === 'finish') {
    inner = `<h3>Unfinished sets</h3><p class="muted">You have ${sh.left} sets not ticked off.</p>
      <button class="btn primary big wide" data-a="doFinish">Save completed sets only</button><button class="btn big wide" data-a="closeSheet">Keep going</button>`;
  } else if (sh.type === 'discard') {
    inner = `<h3>Discard workout?</h3><p class="muted">Nothing from this session will be saved.</p><button class="btn big wide danger" data-a="doDiscard">Discard</button><button class="btn big wide" data-a="closeSheet">Cancel</button>`;
  } else if (sh.type === 'bar') {
    inner = `<h3>Bar weight for ${EX[sh.id].name}</h3><p class="muted small">Only change if your gym's bar differs.</p><div class="seg">${[0, 7, 10, 15, 20].map(v => `<button data-a="setBar" data-v="${v}">${v} kg</button>`).join('')}</div><button class="btn ghost wide" data-a="setBar" data-v="">Reset to default</button>`;
  }
  return `<div class="sheet-bg" data-a="closeSheet"></div><div class="sheet" id="sheet"><div class="grab"></div><button class="sheet-x" data-a="closeSheet" aria-label="Close">${ICON.x}</button>${inner}</div>`;
}

function swapSheet(sh) {
  const s = currentSession(); const add = sh.mode === 'add';
  const cur = add ? null : s.exercises[sh.i]; const ex = cur && EX[cur.exId];
  const inSession = s.exercises.map(e => e.exId);
  const q = (sh.q || '').toLowerCase();
  const aiIds = (sh.aiPicks || []).map(p => p.exId);
  const picks = add ? [] : E.swapOptions(S, cur.exId, [...inSession, ...aiIds]);
  const list = EXERCISES.filter(e => E.isAvailable(e, S) && !inSession.includes(e.id) && (q ? e.name.toLowerCase().includes(q) || e.primary.some(m => MUSCLES[m].toLowerCase().includes(q)) : add || e.primary.some(m => ex.primary.includes(m))));
  const item = (e) => `<button class="row link pick" data-a="swapPick" data-v="${e.id}"><div class="thumb sm">${muscleIcon(e.primary, e.secondary, 44)}</div><div class="grow"><b>${e.name}</b><small class="muted">${e.reason}</small></div></button>`;
  const reasons = [['taken', 'Equipment taken'], ['discomfort', 'Discomfort'], ['dislike', "Don't like it"], ['nogym', "Gym doesn't have this"]];
  return `<h3>${add ? 'Add exercise' : `Swap ${ex.name}`}</h3>
    ${!add ? `<div class="chips">${reasons.map(([k, l]) => `<button class="chip ${sh.reason === k ? 'on' : ''}" data-a="swapReason" data-v="${k}">${l}</button>`).join('')}</div>` : ''}
    ${sh.reason === 'nogym' ? `<div class="card inset"><p class="small">Which one is missing? It'll be removed from your gym permanently.</p><div class="chips">${ex.equip.map(k => `<button class="chip" data-a="removeEquip" data-v="${k}">${EQUIPMENT[k]}</button>`).join('') || '<span class="muted small">No equipment needed</span>'}</div></div>` : ''}
    ${sh.reason === 'dislike' ? '<p class="small accent">It won\'t be suggested again (restore in Settings).</p>' : ''}
    ${!add ? `<div class="askrow"><input id="swapAsk" class="search" placeholder="Ask Claude, e.g. shoulder niggly, need pain-free option" value="${esc(sh.ask || '')}"><button class="btn small ai" data-a="swapAsk" ${S.busy ? 'disabled' : ''}>${S.busy === 'swap' ? '<span class="spinner sm"></span>' : ICON.spark}</button></div>` : ''}
    ${sh.aiPicks?.length ? `<h4>${ICON.spark} Claude suggests</h4>${sh.aiPicks.map(p => EX[p.exId] ? `<button class="row link pick" data-a="swapPick" data-v="${p.exId}"><div class="thumb sm">${muscleIcon(EX[p.exId].primary, EX[p.exId].secondary, 44)}</div><div class="grow"><b>${EX[p.exId].name}</b><small class="accent">${esc(p.why)}</small></div></button>` : '').join('')}` : ''}
    ${picks.length && !q ? `<h4>Best alternatives</h4>${picks.map(item).join('')}` : ''}
    <input id="swapSearch" class="search" placeholder="Search exercises or muscles" value="${esc(sh.q || '')}">
    <div class="swaplist">${list.filter(e => q || !picks.includes(e)).slice(0, 25).map(item).join('')}</div>`;
}

// ---------------- workout logic ----------------
function openCard(key) {
  if (S.active) { S.view = { name: 'session' }; return render(); }
  const tpl = E.planWeek(S.settings).find(p => p.key === key) || { key: 'extra', type: 'full', variant: 1, name: 'Full Body' };
  const g = E.generateSession(S, tpl, { minutes: S.cardMin[key] || Number(S.settings.minutes) || 60 });
  S.preview = { ...g, name: tpl.name };
  S.view = { name: 'session' }; render();
}
function startWorkout() {
  unlockAudio();
  S.active = { ...structuredClone(S.preview), id: uid(), startedAt: Date.now(), cursor: 0, rest: null };
  S.preview = null; persistActive();
  S.view = { name: 'exercise', i: 0 }; render();
}
function mainLift(a, i) {
  const e = a.exercises[i]; const ex = EX[e.exId]; if (ex.type !== 'compound' || ex.loading === 'bodyweight') return false;
  const compIdx = a.exercises.filter((x, k) => k <= i && EX[x.exId].type === 'compound' && EX[x.exId].loading !== 'bodyweight').length;
  return compIdx <= 3;
}
function startRest(a, e, s) {
  const ex = EX[e.exId];
  const lastWarm = s?.warmup && e.sets.filter(x => x.warmup).at(-1) === s;
  const secs = s?.warmup ? (lastWarm ? 90 : 60) : e.superset === 'a' ? 20 : (e.rest ?? ex.rest);
  if (!secs) return;
  a.rest = { end: Date.now() + secs * 1000, total: secs * 1000, exName: ex.name, notified: false };
}
function toggleSet(i, j) {
  unlockAudio();
  const a = S.active; const e = a.exercises[i]; const s = e.sets[j]; const ex = EX[e.exId];
  if (s.done) { s.done = false; s.pr = null; delete s.at; if (a.rest?.setKey === `${i}-${j}`) a.rest = null; persistActive(); return render(); }
  s.done = true; s.at = Date.now(); a.cursor = i;
  if (!s.warmup) {
    if ((s.weight != null && e.target.weight != null && s.weight < e.target.weight - 0.01) || s.reps < e.target.reps) e.lowered = true;
    s.pr = E.detectPR(S, e.exId, s, a.startedAt);
    if (s.pr) toast(`${ICON.trophy} ${s.pr}!`, 'gold');
  }
  startRest(a, e, s); if (a.rest) a.rest.setKey = `${i}-${j}`;
  const working = e.sets.filter(x => !x.warmup);
  const finishedExercise = !s.warmup && working.length && working.every(x => x.done);
  persistActive();
  if (finishedExercise && !e.rir) { S.sheet = { type: 'rir', i, j }; return render(); }
  advanceAfterSet(i);
}
// Next unfinished exercise below i, wrapping round to anything skipped earlier.
function nextAfter(a, i) {
  const undone = (x) => x.sets.some(s => !s.done);
  const n = a.exercises.findIndex((x, k) => k > i && undone(x));
  return n >= 0 ? n : a.exercises.findIndex((x, k) => k !== i && undone(x));
}
function advanceAfterSet(i) {
  const a = S.active; const e = a.exercises[i];
  const partner = e.superset === 'a' ? i + 1 : e.superset === 'b' ? i - 1 : -1;
  if (partner >= 0 && a.exercises[partner]?.sets.some(x => !x.done)) { S.view = { name: 'exercise', i: partner }; return render(); }
  if (!e.sets.some(x => !x.done)) {
    const next = nextAfter(a, i);
    if (next >= 0) { S.view = { name: 'exercise', i: next }; toast(`Next: ${EX[a.exercises[next].exId].name}`); }
    else { S.view = { name: 'session' }; toast('All sets done. Tap Finish when ready.'); }
  }
  render();
}
function onRir(v) {
  const sh = S.sheet; const a = S.active; const e = a.exercises[sh.i]; const s = e.sets[sh.j]; const ex = EX[e.exId];
  e.rir = v; S.sheet = null;
  persistActive();
  advanceAfterSet(sh.i);
}
function applyAdjust() {
  const sh = S.sheet; const e = S.active.exercises[sh.i];
  e.sets.forEach(s => { if (!s.done && !s.warmup) s.weight = sh.weight; });
  e.adjusted = true; e.target = { ...e.target, weight: sh.weight, reason: sh.up ? 'Bumped up today: first set felt easy' : 'Dropped today to stay in range' };
  S.sheet = null; persistActive(); advanceAfterSet(sh.i);
}
// Time of the last ticked set in a workout (null if none have a timestamp).
function lastSetAt(w) { let t = 0; w.exercises.forEach(e => e.sets.forEach(s => { if (s.done && s.at > t) t = s.at; })); return t || null; }
const IDLE_MS = 45 * 60e3, TAIL_MS = 2 * 60e3;
const clock = (t) => new Date(t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
// Finish a workout that was left running: ends it at the last ticked set + 2 min.
function checkStale() {
  const a = S.active; if (!a || !S.loaded) return;
  const lastSet = lastSetAt(a); if (!lastSet) return;
  const last = Math.max(lastSet, a.resumedAt || 0); if (Date.now() - last < IDLE_MS) return;
  const snap = structuredClone(a);
  finishWorkout({ endAt: last === lastSet ? last + TAIL_MS : last, auto: true });
  const w = S.workouts.find(x => x.id === a.id);
  if (w) S.autoFin = { id: w.id, endedAt: w.endedAt, snap };
  S.view = { name: 'home' }; render();
}
// One-off repair of saved workouts that were left running before auto-finish existed.
function repairLongWorkouts() {
  S.workouts.forEach(w => { const last = lastSetAt(w); if (last && w.endedAt && w.endedAt - last > IDLE_MS) { w.endedAt = last + TAIL_MS; DB.saveWorkout(S, w); } });
}
function finishWorkout(opts = {}) {
  const a = S.active; const left = a.exercises.reduce((n, e) => n + e.sets.filter(s => !s.done && !s.warmup).length, 0);
  if (left && !opts.auto && S.sheet?.type !== 'finish') { S.sheet = { type: 'finish', left }; return render(); }
  if (!opts.auto) S.sheet = null;
  const w = { id: a.id, name: a.name, templateKey: a.templateKey, type: a.type, startedAt: a.startedAt, endedAt: opts.endAt || Date.now(),
    exercises: a.exercises.map(e => ({ exId: e.exId, target: e.target, rir: e.rir || e.firstRir || null, lowered: !!e.lowered, sets: e.sets.filter(s => s.done) })).filter(e => e.sets.length) };
  const under = w.exercises.filter(e => e.lowered || (e.target?.reps && e.sets.filter(s => !s.warmup).some(s => s.reps < e.target.reps - 1))).length;
  w.rough = under >= 2 || !!a.trimmed;
  if (!w.exercises.length) { S.active = null; persistActive(); S.view = { name: 'home' }; toast('Nothing logged, workout discarded'); return render(); }
  S.workouts.unshift(w); S.active = null; persistActive();
  DB.saveWorkout(S, w);
  if (opts.auto) return;
  S.view = { name: 'summary', id: w.id, from: 'train' }; render();
}

// ---------------- Claude ----------------
async function reworkSession(request) {
  if (!request) return toast('Tell Claude what to change');
  const s = currentSession(); const active = !!S.active;
  const isDone = (e) => e.sets.some(x => x.done);
  const done = active ? s.exercises.filter(isDone) : [];
  const remaining = s.exercises.filter(e => !done.includes(e));
  const elapsed = active ? (Date.now() - s.startedAt) / 60000 : 0;
  const minutes = Math.max(15, Math.round((S.cardMin[s.templateKey] || Number(S.settings.minutes) || 60) - elapsed));
  S.busy = 'rework'; render();
  try {
    const res = await askClaude('rework', { request, type: s.type, minutes, done: done.map(e => e.exId),
      remaining: remaining.map(e => ({ exId: e.exId, sets: e.sets.filter(x => !x.warmup).length })), readiness: E.readiness(S), library: libraryText(S) });
    const seen = new Set(done.map(e => e.exId));
    const items = (res.exercises || []).filter(x => EX[x.exId] && E.isAvailable(EX[x.exId], S) && !seen.has(x.exId) && seen.add(x.exId))
      .map((x, i) => {
        const keep = remaining.find(e => e.exId === x.exId);
        if (keep) { const w = keep.sets.filter(z => z.warmup); const t = keep.sets.find(z => !z.warmup) || {}; keep.sets = [...w, ...Array.from({ length: x.sets }, () => ({ weight: t.weight ?? keep.target.weight, reps: t.reps ?? keep.target.reps, done: false }))]; return keep; }
        return E.buildItem(S, x.exId, x.sets, Date.now(), !done.length && i === 0 && EX[x.exId].type === 'compound');
      });
    if (!items.length) throw new Error('No usable exercises returned');
    s.exercises = [...done, ...items]; s.aiNote = res.summary; S.sheet = null;
    if (active) persistActive();
    toast(`${ICON.spark} Session reworked`, 'ok');
  } catch (e) { toast(`Claude couldn't rework it: ${esc(e.message)}`); }
  S.busy = null; render();
}
async function swapWithClaude(request) {
  const sh = S.sheet; if (!request) return toast('Tell Claude why you want to swap');
  const s = currentSession(); const cur = s.exercises[sh.i];
  sh.ask = request; S.busy = 'swap'; render();
  try {
    const res = await askClaude('swap', { current: `${cur.exId} (${EX[cur.exId].name})`, request, inSession: s.exercises.map(e => e.exId), library: libraryText(S, { withReason: true }) });
    if (S.sheet === sh) sh.aiPicks = (res.options || []).filter(o => EX[o.exId] && E.isAvailable(EX[o.exId], S));
  } catch (e) { toast(`Claude unavailable: ${esc(e.message)}`); }
  S.busy = null; render();
}
async function weeklyReview() {
  const now = Date.now(); const wk = E.weekKey(now); const thisWeek = E.weekWorkouts(S, now);
  const g = E.goalsOf(S); const spm = E.setsPerMuscle(thisWeek);
  const sets = Object.keys(MUSCLES).map(m => { const b = E.band(m, S); return b ? `${MUSCLES[m]} ${spm[m]} (${b.lo}-${b.hi})` : null; }).filter(Boolean).join(', ');
  const ids = [...new Set(S.workouts.filter(w => now - w.startedAt < 42 * 864e5).flatMap(w => w.exercises.map(e => e.exId)))];
  const trends = ids.map(id => { const h = E.exerciseHistory(S, id).filter(x => now - x.at < 42 * 864e5).reverse(); if (!h.length) return null;
    const v = (x) => Math.round(Math.max(...x.sets.map(s => E.e1rm(s.weight, s.reps) || s.reps)) * 10) / 10; return `${EX[id].name}: ${h.map(v).join(' > ')}`; }).filter(Boolean).join('; ');
  const tw = thisWeek.map(w => `${w.name} (${dayName(w.startedAt)}${w.rough ? ', rough day' : ''}): ` + w.exercises.map(e => `${EX[e.exId].name} ${e.sets.filter(s => !s.warmup).map(s => `${s.reps}x${s.weight ?? 'BW'}`).join(',')}`).join('; ')).join(' | ');
  S.busy = 'review'; render();
  try {
    const res = await askClaude('review', { goals: Object.keys(g).filter(k => g[k]), comments: S.settings.comments, thisWeek: tw || 'none', sets, trends: trends || 'no history yet' });
    S.reviews = { ...S.reviews, [wk]: { ...res, at: now } }; persistProfile();
  } catch (e) { toast(`Claude unavailable: ${esc(e.message)}`); }
  S.busy = null; render();
}
function reviewCard(thisWeek) {
  const r = S.reviews?.[E.weekKey(Date.now())];
  if (!r) return thisWeek.length ? `<section class="card ai-card"><div class="row"><div><b>${ICON.spark} Weekly review</b><small class="muted">What improved, what stalled, one change.</small></div><button class="btn small ai" data-a="review" ${S.busy ? 'disabled' : ''}>${S.busy === 'review' ? '<span class="spinner sm"></span>' : 'Review'}</button></div></section>` : '';
  const li = (a) => a.map(x => `<li>${esc(x)}</li>`).join('');
  return `<section class="card ai-card"><span class="kicker">${ICON.spark} WEEKLY REVIEW</span><h3>${esc(r.headline)}</h3>
    ${r.improved?.length ? `<h4>Improved</h4><ul>${li(r.improved)}</ul>` : ''}${r.stalled?.length ? `<h4>Stalled</h4><ul>${li(r.stalled)}</ul>` : ''}
    <h4>Next week</h4><p>${esc(r.change)}</p><button class="btn small ghost" data-a="review">${S.busy === 'review' ? '<span class="spinner sm"></span>' : 'Refresh'}</button></section>`;
}


// ---------------- hold timer (timed sets and before-gym mobility drills) ----------------
const HOLD_PREP = 3, HOLD_SWITCH = 5;
function holdHtml() {
  const h = S.hold; if (!h) return '';
  const left = h.paused ? h.remaining : Math.max(0, h.end - Date.now());
  const total = (h.phase === 'hold' ? h.secs : h.phase === 'switch' ? HOLD_SWITCH : HOLD_PREP) * 1000;
  const C = 2 * Math.PI * 92;
  const label = h.phase === 'prep' ? 'Get ready' : h.phase === 'switch' ? 'Switch sides' : h.paused ? 'Paused' : 'Hold';
  return `<div class="holdov"><div class="holdbox">
    <span class="cap accent">${esc(h.name)}${h.sides === 2 ? ` · ${h.side ? 'Right' : 'Left'} side` : ''}</span>
    <div class="ringwrap"><svg viewBox="0 0 200 200" width="250" height="250"><circle cx="100" cy="100" r="92" class="rbg"/><circle id="hold-ring" cx="100" cy="100" r="92" class="rfg ${h.phase === 'hold' ? '' : 'prep'}" stroke-dasharray="${C * Math.min(1, 1 - left / total)} ${C}" transform="rotate(-90 100 100)"/></svg>
      <div class="ringtext"><span class="cap">${label}</span><b class="mono" id="hold-time">${Math.ceil(left / 1000)}</b><small class="sub">${h.secs}s hold</small></div></div>
    <div class="row center gap"><button class="btn big" data-a="holdCancel">${h.phase === 'hold' && !h.preview ? 'Stop' : 'Cancel'}</button><button class="btn primary big" data-a="holdPause">${h.paused ? 'Resume' : 'Pause'}</button></div>
  </div></div>`;
}
function holdBegin(h) { unlockAudio(); S.hold = { ...h, side: 0, phase: 'prep', end: Date.now() + HOLD_PREP * 1000, paused: false, remaining: 0, held: [] }; render(); }
function holdNext() {
  const h = S.hold;
  if (h.phase === 'prep' || h.phase === 'switch') { h.phase = 'hold'; h.end = Date.now() + h.secs * 1000; return render(); }
  beep(); h.held[h.side] = h.secs;
  if (h.sides === 2 && h.side === 0) { h.side = 1; h.phase = 'switch'; h.end = Date.now() + HOLD_SWITCH * 1000; return render(); }
  holdDone(true);
}
function holdDone(complete) {
  const h = S.hold; S.hold = null;
  if (h.kind === 'mob') {
    if (complete) { const s = currentSession(); s.mobDone = [...new Set([...(s.mobDone || []), h.id])]; if (S.active) persistActive(); }
    return render();
  }
  const e = S.active?.exercises[h.i]; const set = e?.sets[h.j]; if (!set) return render();
  const held = h.held.filter(x => x != null);
  if (!held.length) return render(); // cancelled before holding anything
  set.reps = Math.round(Math.min(...held));
  toggleSet(h.i, h.j);
}
function holdStop() {
  const h = S.hold;
  if (h.phase === 'hold') { const done = Math.round(h.secs - (h.paused ? h.remaining : Math.max(0, h.end - Date.now())) / 1000); if (done >= 1) h.held[h.side] = done; }
  holdDone(false);
}

// ---------------- delete a set (swipe right) ----------------
let lastDeleted = null;
function deleteSet(i, j) {
  const e = currentSession()?.exercises[i]; if (!e) return;
  const [set] = e.sets.splice(j, 1);
  lastDeleted = { i, j, set, ex: e };
  const a = S.active; if (a?.rest?.setKey === `${i}-${j}`) a.rest = null;
  if (S.active) persistActive();
  S.toast = { msg: `Set deleted`, undo: true }; clearTimeout(toastTimer); toastTimer = setTimeout(() => { S.toast = null; lastDeleted = null; renderToast(); }, 4500);
  render();
}

// ---------------- actions ----------------
const A = {
  tab: (d) => { S.view = { name: d.v === 'train' ? 'home' : d.v }; if (d.v === 'settings') S.setupDraft = null; render(); },
  back: () => { S.preview = S.active ? S.preview : null; S.view = { name: 'home' }; render(); },
  openSession: () => { S.view = { name: 'session' }; render(); },
  openCard: (d) => openCard(d.k),
  extraSession: () => openCard('extra'),
  cardMin: (d) => { S.cardMin[d.k] = Number(d.v); render(); },
  startWorkout,
  openEx: (d) => { if (!currentSession()) return; S.view = { name: 'exercise', i: Number(d.v) }; render(); },
  startFrom: (d) => { startWorkout(); S.view = { name: 'exercise', i: Number(d.v) }; render(); },
  toggleSet: (d) => toggleSet(Number(d.i), Number(d.j)),
  editSet: (d) => { const s = S.active.exercises[d.i].sets[d.j]; S.sheet = { type: 'edit', i: Number(d.i), j: Number(d.j), f: d.f, value: s[d.f], applyRest: !s.done }; render(); },
  sheetAdj: (d) => { const inp = document.getElementById('sheetVal'); const v = Math.max(0, (Number(inp.value) || 0) + Number(d.v)); inp.value = Math.round(v * 100) / 100; },
  sheetSave: () => {
    const sh = S.sheet; const e = S.active.exercises[sh.i]; const raw = document.getElementById('sheetVal').value;
    const v = raw === '' ? null : Number(raw); const applyRest = document.getElementById('applyRest').checked;
    e.sets.forEach((s, k) => { if (k === sh.j || (applyRest && k > sh.j && !s.done && !s.warmup)) s[sh.f] = sh.f === 'reps' ? Math.max(0, Math.round(v || 0)) : v; });
    const s = e.sets[sh.j];
    if (!s.warmup && ((sh.f === 'weight' && v != null && e.target.weight != null && v < e.target.weight - 0.01) || (sh.f === 'reps' && v < e.target.reps))) e.lowered = true;
    S.sheet = null; persistActive(); render();
  },
  addSet: (d) => { const e = currentSession().exercises[d.v]; const last = [...e.sets].reverse().find(s => !s.warmup) || {}; e.sets.push({ weight: last.weight ?? e.target.weight, reps: last.reps ?? e.target.reps, done: false }); persistActive(); render(); },
  rir: (d) => onRir(d.v),
  applyAdjust,
  closeSheet: () => { const sh = S.sheet; S.sheet = null; if (sh?.type === 'rir' || sh?.type === 'adjust') return advanceAfterSet(sh.i); render(); },
  restAdd: (d) => { const r = S.active?.rest; if (!r) return; r.end += Number(d.v) * 1000; r.total += Number(d.v) * 1000; persistActive(); tick(); },
  restStop: () => { S.active.rest = null; persistActive(); render(); },
  restCycle: (d) => { const e = currentSession().exercises[d.v]; const ex = EX[e.exId]; const opts = [60, 90, 120, 150, 180, 240]; const cur = e.rest ?? ex.rest; e.rest = opts[(opts.indexOf(cur) + 1) % opts.length] || 90; persistActive(); render(); },
  exMenu: (d, ev) => { ev.stopPropagation(); S.sheet = { type: 'menu', i: Number(d.v) }; render(); },
  editTime: (d) => { S.sheet = { type: 'wtime', id: d.v }; render(); },
  saveTime: (d) => { const w = S.workouts.find(x => x.id === d.v); if (!w) return;
    const st = new Date(document.getElementById('wtStart').value).getTime(); const min = Number(document.getElementById('wtMin').value);
    if (!st || !(min > 0) || min > 600) return toast('Check the start time and length');
    const shift = st - w.startedAt; // move set timestamps with the workout so recovery stays right
    if (shift) w.exercises.forEach(e => e.sets.forEach(s => { if (s.at) s.at += shift; }));
    w.startedAt = st; w.endedAt = st + min * 60000;
    S.workouts.sort((a, b) => b.startedAt - a.startedAt);
    DB.saveWorkout(S, w); S.sheet = null; toast('Time updated'); render(); },
  autoFinOk: () => { S.autoFin = null; render(); },
  autoFinResume: () => { const f = S.autoFin; if (!f) return; S.workouts = S.workouts.filter(w => w.id !== f.id); DB.removeWorkout(S, f.id);
    S.active = { ...f.snap, resumedAt: Date.now() }; S.autoFin = null; persistActive(); S.view = { name: 'session' }; render(); },
  toggleAllLifts: () => { S.view.allLifts = !S.view.allLifts; render(); },
  busyLater: (d) => { const a = S.active; const i = Number(d.v); if (!a || i >= a.exercises.length - 1) return;
    const x = a.exercises;
    // Break any superset touching the two exercises being swapped.
    [i - 1, i, i + 1, i + 2].forEach(k => { if (x[k]?.superset) x[k].superset = null; });
    [x[i], x[i + 1]] = [x[i + 1], x[i]];
    persistActive(); S.view = { name: 'exercise', i }; toast(`${EX[x[i + 1].exId].name} moved down one`); render(); },
  move: (d) => { const s = currentSession(); const i = S.sheet.i, k = i + Number(d.v); if (k < 0 || k >= s.exercises.length) return; [s.exercises[i], s.exercises[k]] = [s.exercises[k], s.exercises[i]]; S.sheet.i = k; persistActive(); render(); },
  supersetNext: () => { const s = currentSession(); const i = S.sheet.i; const e = s.exercises[i];
    if (e.superset) { const p = e.superset === 'a' ? s.exercises[i + 1] : s.exercises[i - 1]; e.superset = null; if (p) p.superset = null; }
    else if (s.exercises[i + 1]) { e.superset = 'a'; s.exercises[i + 1].superset = 'b'; }
    S.sheet = null; persistActive(); render(); },
  setCount: (d) => { const e = currentSession().exercises[S.sheet.i]; if (Number(d.v) > 0) { const l = [...e.sets].reverse().find(s => !s.warmup) || {}; e.sets.push({ weight: l.weight ?? e.target.weight, reps: l.reps ?? e.target.reps, done: false }); } else { const k = e.sets.map(s => !s.done && !s.warmup).lastIndexOf(true); if (k >= 0 && e.sets.filter(s => !s.warmup).length > 1) e.sets.splice(k, 1); } persistActive(); render(); },
  removeEx: () => { currentSession().exercises.splice(S.sheet.i, 1); S.sheet = null; persistActive(); render(); },
  swapOpen: (d, ev) => { ev?.stopPropagation(); S.sheet = { type: 'swap', i: Number(d.v), q: '', reason: null }; render(); },
  addExercise: () => { S.sheet = { type: 'swap', mode: 'add', q: '' }; render(); },
  swapReason: (d) => { S.sheet.reason = S.sheet.reason === d.v ? null : d.v; render(); },
  removeEquip: (d) => { S.equipment = S.equipment.filter(k => k !== d.v); persistProfile(); toast(`${EQUIPMENT[d.v]} removed from your gym`); S.sheet.reason = null; render(); },
  swapPick: (d) => {
    const sh = S.sheet; const s = currentSession();
    if (sh.mode === 'add') { s.exercises.push(E.buildItem(S, d.v, 3)); }
    else {
      const old = s.exercises[sh.i];
      if (sh.reason === 'dislike' && !S.excluded.includes(old.exId)) { S.excluded.push(old.exId); persistProfile(); }
      const n = Math.max(2, old.sets.filter(x => !x.warmup && !x.done).length || 3);
      const it = E.buildItem(S, d.v, n); it.superset = old.superset;
      const doneSets = old.sets.filter(x => x.done);
      if (doneSets.length && S.active) { s.exercises.splice(sh.i + 1, 0, it); old.sets = doneSets; } else s.exercises[sh.i] = it;
    }
    S.sheet = null; persistActive(); render();
  },
  trimRest: () => { const a = S.active; a.exercises.forEach(e => { if (e.sets.every(s => !s.done)) { const k = e.sets.map(s => !s.warmup).lastIndexOf(true); if (e.sets.filter(s => !s.warmup).length > 2) e.sets.splice(k, 1); } }); a.trimmed = true; persistActive(); toast('Trimmed. Rough day noted.'); render(); },
  dismissTrim: () => { S.active.trimmed = true; S.active.roughDismissed = true; persistActive(); render(); },
  finish: finishWorkout,
  pushOn: async () => { try { await P.enablePush(); toast(`${ICON.check} Notifications on`, 'ok'); } catch (e) { toast(esc(e.message)); } render(); },
  pushStatus: async () => { try { const d = await P.pushStatus(); const lf = d.lastfire; const ago = lf ? Math.round((Date.now() - lf.at) / 1000) + 's ago' : 'never';
    S.sheet = { type: 'info', title: 'Notification check', body: `Subscribed: ${d.subscribed ? 'yes' : 'NO'}<br>Pending: ${d.job ? 'yes' : 'no'}<br>Last delivery attempt: ${ago}${lf ? ` · ${esc(lf.status)}${lf.code ? ' (' + lf.code + ')' : ''}${lf.body ? '<br>' + esc(lf.body) : ''}` : ''}<br>Settings: token ${d.env.token ? '✓' : '✗'} · signing keys ${d.env.cur && d.env.next ? '✓' : '✗'} · ${esc(d.env.qurl)}` }; render(); } catch (e) { toast(esc(e.message)); } },
  pushOff: () => { P.disablePush(); toast('Notifications off'); render(); },
  pushTest: async () => { try { await P.testPush(); toast('Test sent. Switch to another app now, it arrives in about 8 seconds.'); } catch (e) { toast(esc(e.message)); } },
  holdStart: (d) => { const e = S.active.exercises[d.i]; const ex = EX[e.exId]; const set = e.sets[d.j]; holdBegin({ kind: 'set', i: Number(d.i), j: Number(d.j), name: ex.name, secs: Number(set.reps) || ex.reps[1], sides: ex.perSide ? 2 : 1 }); },
  holdMob: (d) => { const ex = EX[d.v]; holdBegin({ kind: 'mob', id: d.v, name: ex.name, secs: ex.reps[1], sides: ex.perSide ? 2 : 1, preview: true }); },
  holdPause: () => { const h = S.hold; if (h.paused) { h.paused = false; h.end = Date.now() + h.remaining; } else { h.paused = true; h.remaining = Math.max(0, h.end - Date.now()); } render(); },
  holdCancel: () => holdStop(),
  delSet: (d) => deleteSet(Number(d.i), Number(d.j)),
  undoDel: () => { const u = lastDeleted; if (!u) return; u.ex.sets.splice(u.j, 0, u.set); lastDeleted = null; if (S.active) persistActive(); S.toast = null; render(); },
  setRir: (d) => { const e = S.active.exercises[d.i]; e.rir = e.rir === d.v ? null : d.v; persistActive(); render(); },
  setRirSaved: (d) => { const w = S.workouts.find(x => x.id === d.w); const e = w?.exercises[Number(d.k)]; if (!e) return; e.rir = e.rir === d.v ? null : d.v; delete e.firstRir; DB.saveWorkout(S, w); render(); },
  cardFocus: (d) => { const el = document.getElementById('card-' + d.k); el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }); document.querySelector('.screen')?.scrollTo({ top: 0, behavior: 'smooth' }); },
  recoveryOpen: () => { S.sheet = { type: 'recovery' }; render(); },
  mobStart: () => mobStart(),
  mobGo: () => { unlockAudio(); const m = S.mob; m.phase = 'prep'; m.end = Date.now() + M.PREP_SECS * 1000; render(); },
  mobCancel: () => { S.mob = null; S.view = { name: 'home' }; render(); },
  mobSwap: (d) => { const m = S.mob; const cur = M.DRILL[d.v]; const opts = M.DRILLS.filter(x => x.area === cur.area && x.id !== cur.id); const nd = opts[0]; if (!nd) return;
    const area = cur.area; const first = m.steps.findIndex(x => x.drill === cur.id); const others = m.steps.filter(x => x.drill !== cur.id);
    const ns = []; for (let r = 1; r <= 2; r++) for (let k = 0; k < nd.sides; k++) ns.push({ drill: nd.id, area, secs: nd.hold, side: nd.sides === 2 ? (k ? 'Right' : 'Left') : null, round: r, rounds: 2 });
    others.splice(first, 0, ...ns); m.steps = others; render(); },
  mobPause: () => { const m = S.mob; if (m.paused) { m.paused = false; m.end = Date.now() + m.remaining; } else { m.paused = true; m.remaining = Math.max(0, m.end - Date.now()); } render(); },
  mobSkip: () => { const m = S.mob; const st = m.steps[m.i]; const done = m.phase === 'hold' ? Math.round(st.secs - Math.max(0, (m.paused ? m.remaining : m.end - Date.now())) / 1000) : 0; if (m.phase === 'prep') m.phase = 'hold'; mobAdvance(Math.max(0, done)); },
  mobPrev: () => { const m = S.mob; m.i = Math.max(0, m.i - (m.phase === 'prep' ? 1 : 0)); m.phase = 'prep'; m.paused = false; m.end = Date.now() + M.PREP_SECS * 1000; render(); },
  mobEnd: () => { const m = S.mob; if (m.phase === 'hold') { const st = m.steps[m.i]; const done = Math.round(st.secs - Math.max(0, (m.paused ? m.remaining : m.end - Date.now())) / 1000); m.secs[st.area] = (m.secs[st.area] || 0) + Math.max(0, done); } mobFinish(); },
  mobTick: (d) => { const s = currentSession(); const l = s.mobDone || []; s.mobDone = l.includes(d.v) ? l.filter(x => x !== d.v) : [...l, d.v]; if (S.active) persistActive(); render(); },
  askOpen: () => { S.sheet = { type: 'ask', text: '' }; render(); },
  askQuick: (d) => { const t = document.getElementById('askIn'); t.value = t.value ? `${t.value}. ${d.v}` : d.v; },
  askSend: () => reworkSession(document.getElementById('askIn').value.trim()),
  swapAsk: () => swapWithClaude(document.getElementById('swapAsk').value.trim()),
  review: () => weeklyReview(),
  doFinish: () => { S.sheet = { type: 'finish' }; finishWorkout(); },
  discard: () => { S.sheet = { type: 'discard' }; render(); },
  doDiscard: () => { S.active = null; S.sheet = null; persistActive(); S.view = { name: 'home' }; render(); },
  viewWorkout: (d) => { S.view = { name: 'summary', id: d.v, from: d.from || 'train' }; render(); },
  deleteWorkout: (d) => { if (!confirmTwice(d.v)) return; S.workouts = S.workouts.filter(w => w.id !== d.v); DB.removeWorkout(S, d.v); S.view = { name: 'home' }; toast('Workout deleted'); render(); },
  exDetail: (d) => { S.view = { name: 'exdetail', id: d.v }; render(); },
  exView: (d) => { S.view = { ...S.view, [d.f]: d.v }; render(); },
  boost: (d) => { S.boosted = S.boosted.includes(d.v) ? S.boosted.filter(x => x !== d.v) : [...S.boosted, d.v]; persistProfile(); render(); },
  exclude: (d) => { S.excluded = S.excluded.includes(d.v) ? S.excluded.filter(x => x !== d.v) : [...S.excluded, d.v]; persistProfile(); render(); },
  unexclude: (d) => { S.excluded = S.excluded.filter(x => x !== d.v); persistProfile(); render(); },
  barOverride: (d) => { S.sheet = { type: 'bar', id: d.v }; render(); },
  setBar: (d) => { S.barOverrides = { ...S.barOverrides }; if (d.v === '') delete S.barOverrides[S.sheet.id]; else S.barOverrides[S.sheet.id] = Number(d.v); S.sheet = null; persistProfile(); render(); },
  soreOpen: (d) => { S.sheet = { type: 'sore', m: d.v }; render(); },
  mapTap: (d, ev) => { const m = ev.target.closest('[data-muscle]')?.dataset.muscle; if (m && MUSCLES[m]) { S.sheet = { type: 'sore', m }; render(); } },
  setSore: (d) => { S.soreness = { ...S.soreness }; if (d.v === 'fresh') delete S.soreness[S.sheet.m]; else S.soreness[S.sheet.m] = { level: d.v, at: Date.now() }; S.sheet = null; persistProfile(); render(); },
  logGameOpen: () => { S.sheet = { type: 'game' }; render(); },
  logGame: (d) => { const days = Number(d.v); const t = days === 0 ? Date.now() : E.dayStart(Date.now()) - days * 864e5 + 19 * 3600e3;
    S.games = [...(S.games || []).filter(x => Date.now() - x < 14 * 864e5), t]; S.sheet = null; persistProfile(); toast('Game logged. Leg recovery updated.'); render(); },
  removeGame: (d) => { S.games = (S.games || []).filter(t => t !== Number(d.v)); persistProfile(); toast('Game removed'); render(); },
  toggleGameWeek: () => { const k = E.weekKey(Date.now()); S.gameSkips = S.gameSkips.includes(k) ? S.gameSkips.filter(x => x !== k) : [...S.gameSkips, k]; persistProfile(); render(); },
  draft: (d) => { const st = draft().settings; st[d.f] = d.f === 'gameDay' ? (d.v === '' ? '' : Number(d.v)) : isNaN(Number(d.v)) ? d.v : Number(d.v); render(); },
  saveSetup: async () => {
    const ci = document.getElementById('commentsIn'); const d = draft(); if (ci) d.settings.comments = ci.value;
    const prev = S.settings; const st = d.settings;
    const goalsChanged = JSON.stringify(prev?.goals || {}) !== JSON.stringify(st.goals || {}) || (prev?.comments || '') !== (st.comments || '');
    S.settings = st; S.equipment = d.equipment; persistProfile();
    if (goalsChanged && (st.comments || '').trim()) {
      S.busy = 'goals'; render();
      try {
        const g = st.goals || {};
        const res = await askClaude('goals', { goals: Object.keys(g).filter(k => g[k]), comments: st.comments, library: libraryText(S), muscles: MUSCLE_KEYS });
        S.settings = { ...S.settings, ai: { ...res, avoid: (res.avoid || []).filter(id => EX[id]), prefer: (res.prefer || []).filter(id => EX[id]), at: Date.now() } };
        persistProfile(); toast(`${ICON.spark} Plan updated`, 'ok');
      } catch (e) { toast(`Saved, but Claude couldn't read your comments: ${esc(e.message)}`); }
      S.busy = null;
    } else if (goalsChanged && !(st.comments || '').trim()) { S.settings = { ...S.settings, ai: null }; persistProfile(); toast('Saved'); }
    else toast('Saved');
    S.setupDraft = null; S.view = { name: prev ? 'settings' : 'home' }; lastViewKey = ''; render();
  },
  addBw: () => { const v = Number(document.getElementById('bwIn').value); if (!v) return; S.bodyweight = [...(S.bodyweight || []), { kg: v, at: Date.now() }]; persistProfile(); toast(`Logged ${v} kg`); render(); },
  signOut: () => { DB.signOut(); },
  resetPw: async () => { const email = document.querySelector('input[name=email]').value; if (!email) { S.authError = 'Enter your email first'; return render(); } try { await DB.resetPassword(email); S.authError = 'Reset email sent'; } catch (e) { S.authError = e.message; } render(); }
};
let confirmId = null;
function confirmTwice(id) { if (confirmId === id) { confirmId = null; return true; } confirmId = id; toast('Tap delete again to confirm'); setTimeout(() => { confirmId = null; }, 3000); return false; }

function updateSetField(i, j, f, raw) {
  const e = currentSession()?.exercises[i]; if (!e) return;
  const txt = String(raw).trim().replace(',', '.');
  const v = txt === '' ? null : Number(txt); if (v != null && (isNaN(v) || v < 0)) return render();
  const val = f === 'reps' ? Math.round(v || 0) : v;
  const s = e.sets[j]; s[f] = val;
  // Carry the change forward to every later set that isn't done yet.
  if (!s.warmup) e.sets.forEach((x, k) => { if (k > j && !x.done && !x.warmup) x[f] = val; });
  if (!s.warmup && ((f === 'weight' && val != null && e.target.weight != null && val < e.target.weight - 0.01) || (f === 'reps' && val < e.target.reps))) e.lowered = true;
  persistActive(); render();
}
// Select the whole number on focus so typing replaces it (iOS clears a focus-time selection on mouseup, so redo it after).
const selectAll = (el) => { try { el.setSelectionRange(0, el.value.length); } catch { el.select(); } };
document.addEventListener('focusin', (ev) => { if (ev.target.classList?.contains('setin')) { selectAll(ev.target); setTimeout(() => selectAll(ev.target), 0); } });
document.addEventListener('pointerup', (ev) => { if (ev.target.classList?.contains('setin') && document.activeElement === ev.target && !ev.target.dataset.sel) { ev.target.dataset.sel = '1'; setTimeout(() => selectAll(ev.target), 0); } });
function syncWeekbar() {
  const c = document.getElementById('carousel'), bar = document.getElementById('weekbar'); if (!c || !bar) return;
  const mid = c.scrollLeft + c.clientWidth / 2; let best = 0, bd = 1e9;
  [...c.children].forEach((card, k) => { const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = k; } });
  const seg = best;
  bar.querySelectorAll('i').forEach((el, k) => el.classList.toggle('cur', k === seg));
}
let swRaf = 0;
document.addEventListener('scroll', (ev) => { if (ev.target.id === 'carousel') { cancelAnimationFrame(swRaf); swRaf = requestAnimationFrame(syncWeekbar); } }, true);
document.addEventListener('focusout', (ev) => { if (ev.target.classList?.contains('setin')) delete ev.target.dataset.sel; });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.classList?.contains('setin')) ev.target.blur(); });

// ---------------- events ----------------
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-a]'); if (!el) return;
  const fn = A[el.dataset.a]; if (!fn) return;
  if (el.tagName === 'INPUT') return; // handled on change
  ev.preventDefault(); fn(el.dataset, ev);
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.a === 'draftGoal') { const st = draft().settings; st.goals = { ...(st.goals || {}), [el.dataset.f]: el.checked }; if (el.dataset.f === 'mobility') render(); return; }
  if (el.id === 'commentsIn') { draft().settings.comments = el.value; return; }
  if (el.dataset.a === 'draftEq') { const d = draft(); d.equipment = el.checked ? [...new Set([...d.equipment, el.dataset.f])] : d.equipment.filter(k => k !== el.dataset.f); el.closest('.chip').classList.toggle('on', el.checked); return; }
  if (el.classList.contains('setin')) { updateSetField(Number(el.dataset.i), Number(el.dataset.j), el.dataset.f, el.value); return; }
  if (el.id === 'noteIn') { S.notes = { ...S.notes, [el.dataset.ex]: el.value }; persistProfile(); }
  if (el.id === 'wname') { const w = S.workouts.find(x => x.id === el.dataset.id); if (w) { w.name = el.value || w.name; DB.saveWorkout(S, w); } }
});
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'swapSearch' && S.sheet) { S.sheet.q = ev.target.value; const pos = ev.target.selectionStart; render(); const n = document.getElementById('swapSearch'); n.focus(); n.setSelectionRange(pos, pos); }
});
document.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'authForm') return; ev.preventDefault();
  const f = new FormData(ev.target); S.authError = '';
  try { await DB.signIn(f.get('email'), f.get('password')); } catch (e) { S.authError = 'Sign in failed. Check your email and password.'; render(); }
});

// Drag a sheet down to close it (from the handle, or anywhere when scrolled to the top).
let sd = null;
document.addEventListener('touchstart', (ev) => {
  const sh = ev.target.closest('#sheet'); if (!sh) return;
  if (sh.scrollTop > 0 && !ev.target.closest('.grab')) return;
  sd = { sh, y: ev.touches[0].clientY, t: Date.now(), dy: 0 };
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (!sd) return; const dy = ev.touches[0].clientY - sd.y;
  if (dy <= 0) { if (sd.dy === 0) sd = null; else { sd.dy = 0; sd.sh.style.transform = ''; } return; }
  ev.preventDefault(); sd.dy = dy; sd.sh.style.transition = 'none'; sd.sh.style.transform = `translateY(${dy}px)`;
}, { passive: false });
document.addEventListener('touchend', () => {
  if (!sd) return; const { sh, dy, t } = sd; sd = null;
  const fast = dy > 40 && dy / (Date.now() - t) > 0.5;
  sh.style.transition = 'transform .22s ease';
  if (dy > 110 || fast) { sh.style.transform = 'translateY(100%)'; setTimeout(() => A.closeSheet(), 200); }
  else sh.style.transform = '';
});

// Swipe right on a set row to reveal Delete.
let ss = null, openSet = null;
const closeOpenSet = () => { if (openSet) { openSet.querySelector('.setrow').style.transform = ''; openSet.classList.remove('open'); openSet = null; } };
document.addEventListener('touchstart', (ev) => {
  const w = ev.target.closest('[data-setswipe]');
  if (openSet && (!w || w !== openSet) && !ev.target.closest('.setdel')) closeOpenSet();
  if (!w || ev.target.closest('.setdel')) return;
  ss = { w, row: w.querySelector('.setrow'), x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, lock: null, base: w === openSet ? 92 : 0 };
}, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (!ss) return; const dx = ev.touches[0].clientX - ss.x, dy = ev.touches[0].clientY - ss.y;
  if (ss.lock == null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) ss.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  if (ss.lock !== 'x') return;
  ss.dx = Math.max(0, Math.min(140, ss.base + dx)); ss.row.style.transition = 'none'; ss.row.style.transform = `translateX(${ss.dx}px)`;
  document.activeElement?.blur?.();
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!ss) return; const { w, row, dx, lock } = ss; ss = null; if (lock !== 'x') return;
  row.style.transition = 'transform .2s';
  if (dx > 60) { row.style.transform = 'translateX(92px)'; w.classList.add('open'); openSet = w; } else { row.style.transform = ''; w.classList.remove('open'); if (openSet === w) openSet = null; }
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); }; document.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 50);
});

// Swipe left on an exercise row to swap.
let sw = null;
document.addEventListener('touchstart', (ev) => { const w = ev.target.closest('[data-swipe]'); if (!w) return; sw = { w, row: w.querySelector('.exrow'), x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, lock: null }; }, { passive: true });
document.addEventListener('touchmove', (ev) => {
  if (!sw) return; const dx = ev.touches[0].clientX - sw.x, dy = ev.touches[0].clientY - sw.y;
  if (sw.lock == null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) sw.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  if (sw.lock !== 'x') return; sw.w.classList.add('swiping'); sw.dx = Math.min(0, dx); sw.row.style.transform = `translateX(${Math.max(-120, sw.dx)}px)`;
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!sw) return; const { row, dx, w } = sw; setTimeout(() => w.classList.remove('swiping'), 220); row.style.transition = 'transform .2s'; row.style.transform = '';
  setTimeout(() => { row.style.transition = ''; }, 220);
  if (dx < -70) { S.sheet = { type: 'swap', i: Number(w.dataset.swipe), q: '', reason: null }; render(); }
  if (Math.abs(dx) > 8) { const stop = (e) => { e.stopPropagation(); e.preventDefault(); }; document.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 50); }
  sw = null;
});

// ---------------- timers ----------------
function tick() {
  const h = S.hold;
  if (h && !h.paused) {
    const left = h.end - Date.now(); const total = (h.phase === 'hold' ? h.secs : h.phase === 'switch' ? HOLD_SWITCH : HOLD_PREP) * 1000; const C = 2 * Math.PI * 92;
    const t = document.getElementById('hold-time'); if (t) t.textContent = Math.max(0, Math.ceil(left / 1000));
    const r = document.getElementById('hold-ring'); if (r) r.setAttribute('stroke-dasharray', `${C * Math.min(1, 1 - left / total)} ${C}`);
    if (left <= 0) { holdNext(); return; }
  }
  const m = S.mob;
  if (m && S.view.name === 'mobility' && !m.paused && m.phase !== 'overview') {
    const st = m.steps[m.i]; const left = m.end - Date.now();
    const total = (m.phase === 'prep' ? M.PREP_SECS : st.secs) * 1000; const C = 2 * Math.PI * 92;
    const t = document.getElementById('mob-time'); if (t) t.textContent = Math.max(0, Math.ceil(left / 1000));
    const r = document.getElementById('mob-ring'); if (r) r.setAttribute('stroke-dasharray', `${C * Math.min(1, 1 - left / total)} ${C}`);
    if (left <= 0) { if (m.phase === 'hold') beep(); mobAdvance(m.phase === 'hold' ? st.secs : 0); return; }
  }
  const a = S.active; if (!a) return;
  const wt = document.getElementById('wtimer'); if (wt) wt.textContent = fmtDur(Date.now() - a.startedAt);
  const mt = document.getElementById('mini-time'); if (mt) mt.textContent = fmtDur(Date.now() - a.startedAt);
  const r = a.rest; if (!r) return;
  const left = r.end - Date.now();
  const el = document.getElementById('rest-time'); if (el) el.textContent = fmtDur(left);
  const pg = document.getElementById('rest-prog'); if (pg) pg.style.width = `${Math.max(0, Math.min(100, (1 - left / r.total) * 100))}%`;
  if (left <= 0 && !r.notified) { r.notified = true; beep(); toast(`${ICON.check} Rest for ${r.exName} is up`, 'ok'); a.rest = null; persistActive(); render(); }
}
setInterval(tick, 250);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkStale(); render(); } });
setInterval(checkStale, 60e3);

// ---------------- boot ----------------
const cache = DB.readCache();
DB.onAuth(async (user) => {
  if (!user) { Object.assign(S, { uid: null, loaded: false }); return render(); }
  S.uid = user.uid;
  if (cache && cache.uid === user.uid) { applyProfile(cache); S.workouts = cache.workouts || []; S.loaded = true; }
  S.active = DB.readActive();
  render();
  try {
    const { profile, workouts } = await DB.loadAll(user.uid);
    if (profile) applyProfile(profile);
    // Merge anything only saved on this phone (e.g. before Firestore rules were published) up to the cloud.
    const local = (cache && cache.uid === user.uid) ? (cache.workouts || []) : [];
    const ids = new Set(workouts.map(w => w.id));
    const missing = local.filter(w => !ids.has(w.id));
    S.workouts = [...workouts, ...missing].sort((a, b) => b.startedAt - a.startedAt);
    missing.forEach(w => DB.saveWorkout(S, w));
    if (!profile && S.settings) DB.saveProfile(S);
    S.loaded = true; repairLongWorkouts(); DB.writeCache(S); checkStale(); render();
  } catch (e) { console.warn('load failed', e); S.loaded = true; checkStale(); render(); }
});
function applyProfile(p) {
  for (const k of DB.PROFILE_KEYS) if (p[k] != null) S[k] = p[k];
  S.equipment = S.equipment?.length ? S.equipment : [...DEFAULT_EQUIPMENT];
  S.excluded ||= []; S.boosted ||= []; S.gameSkips ||= []; S.games ||= []; S.soreness ||= {}; S.notes ||= {}; S.barOverrides ||= {}; S.bodyweight ||= []; S.reviews ||= {}; S.mobilityLog ||= [];
  if (S.settings && !S.settings.goals) S.settings = { ...S.settings, goals: E.goalsOf(S) };
  const ev = S.equipVer || 1;
  if (S.settings && ev < EQUIPMENT_VERSION) {
    for (let v = ev + 1; v <= EQUIPMENT_VERSION; v++) S.equipment = [...new Set([...S.equipment, ...(NEW_EQUIPMENT[v] || [])])];
    S.equipVer = EQUIPMENT_VERSION; setTimeout(() => S.uid && persistProfile(), 0);
  }
}
render();
// Which timer should notify if the app goes to the background now.
P.initPushLifecycle(() => {
  const now = Date.now(); const c = [];
  const a = S.active;
  if (a?.rest && a.rest.end > now) {
    const cur = S.view?.name === 'exercise' ? S.view.i : -1;
    const ni = cur >= 0 && a.exercises[cur]?.sets.some(s => !s.done) ? cur : nextAfter(a, cur);
    const nx = a.exercises[ni]; const nxEx = nx && EX[nx.exId];
    const setNo = nx ? nx.sets.filter(s => !s.warmup && s.done).length + 1 : 0;
    c.push({ at: a.rest.end, title: 'Rest over', body: nxEx ? `Next: ${nxEx.name}, set ${setNo}` : 'Time for your next set' });
  }
  const h = S.hold; if (h && !h.paused) c.push({ at: h.end, title: h.phase === 'hold' ? 'Hold complete' : 'Hold starting', body: h.name });
  const m = S.mob; if (m && !m.paused && m.phase !== 'overview') { const st = m.steps[m.i]; c.push({ at: m.end, title: m.phase === 'hold' ? 'Stretch done' : 'Stretch starting', body: M.DRILL[st.drill].name + (st.side ? ` · ${st.side}` : '') }); }
  return c.sort((x, y) => x.at - y.at)[0] || null;
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => { });

