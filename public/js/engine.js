// Liftlab engine: recovery, weekly planning, session generation, progression, plates, PRs.
// Pure functions only (no DOM, no Firebase) so they can be tested in Node.
import { EX, EXERCISES, RECOVERY_TAU, MUSCLES, SEEDS, START } from './exercises.js';

const H = 3600000, DAY = 24 * H;

// ---------- maths ----------
export const e1rm = (w, r) => (!w || !r || r < 1) ? 0 : r === 1 ? w : w * 36 / (37 - Math.min(r, 30));
export const weightFor = (e1, reps, rir = 2) => e1 * (37 - Math.min(reps + rir, 30)) / 36;
export const roundTo = (w, inc) => Math.round(w / inc) * inc;
export const fmtKg = (w) => (w == null ? '' : (Math.round(w * 100) / 100).toString());

const isWeighted = (ex) => ex.loading !== 'bodyweight';

// ---------- dates ----------
export function weekStart(t) {
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow); return d.getTime();
}
export const weekKey = (t) => new Date(weekStart(t)).toISOString().slice(0, 10);
export const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ---------- goals ----------
// settings.goals = { muscle, strength, cut, jump, posture, mobility } (tick boxes)
// settings.ai = { addonLevels, muscleBias, avoid, prefer, summary } (set by Claude from comments)
export function goalsOf(state) {
  const st = state.settings || {};
  if (st.goals) return st.goals;
  const g = st.goal || 'build', a = st.addons || {};
  return { muscle: g !== 'strength', strength: g === 'strength', cut: g === 'cut', jump: !!a.jump, posture: !!a.posture, mobility: !!a.mobility };
}
export function addonLevel(state, k) {
  const g = goalsOf(state); const ai = state.settings?.ai?.addonLevels || {};
  if (ai[k] && ai[k] !== 'off') return ai[k];
  return g[k] ? 'light' : 'off';
}
function biasFor(state, m) {
  return (state.settings?.ai?.muscleBias || []).filter(b => b.muscle === m).reduce((a, b) => a + (Number(b.delta) || 0), 0);
}

// ---------- availability ----------
export function isAvailable(ex, state) {
  const eq = new Set(state.equipment || []);
  return ex.equip.every(k => eq.has(k)) && !(state.excluded || []).includes(ex.id);
}

// ---------- basketball ----------
export function gameTimes(state, now, scheduledOnly = false) {
  const out = [];
  const gd = state.settings?.gameDay;
  if (gd != null && gd !== '') {
    for (let w = -1; w <= 1; w++) {
      const ws = weekStart(now) + w * 7 * DAY;
      const t = ws + ((Number(gd) + 6) % 7) * DAY + 19 * H; // 7pm on game day
      if (!(state.gameSkips || []).includes(weekKey(t))) out.push(t);
    }
  }
  if (!scheduledOnly) (state.games || []).forEach(t => out.push(t));
  return out;
}
const GAME_LOAD = { quads: 5, hamstrings: 3, calves: 6, glutes: 4, adductors: 3, abductors: 3, lowerBack: 1 };

// relation of a given day to the game: 'game' | 'before' | 'after' | null
export function gameRelation(state, t, scheduledOnly = false) {
  const ds = dayStart(t);
  for (const g of gameTimes(state, t, scheduledOnly)) {
    const gs = dayStart(g);
    if (gs === ds) return 'game';
    if (gs === ds + DAY) return 'before';
    if (gs === ds - DAY) return 'after';
  }
  return null;
}

// ---------- recovery ----------
export function readiness(state, now = Date.now()) {
  const fat = Object.fromEntries(Object.keys(MUSCLES).map(m => [m, 0]));
  const add = (m, c, t) => {
    const h = (now - t) / H; if (h < 0 || h > 24 * 7) return;
    fat[m] += c * Math.exp(-h / (RECOVERY_TAU[m] || 24));
  };
  for (const w of state.workouts || []) {
    if (now - w.startedAt > 8 * DAY) continue;
    for (const e of w.exercises) {
      const ex = EX[e.exId]; if (!ex || ex.tags.includes('mobility')) continue;
      for (const s of e.sets) {
        if (!s.done || s.warmup) continue;
        const t = s.at || w.endedAt || w.startedAt;
        ex.primary.forEach(m => add(m, 1, t));
        ex.secondary.forEach(m => add(m, 0.5, t));
      }
    }
  }
  for (const g of gameTimes(state, now)) for (const [m, c] of Object.entries(GAME_LOAD)) add(m, c, g);
  const out = {};
  for (const m of Object.keys(fat)) {
    let r = Math.max(0, Math.min(100, Math.round(100 - fat[m] * 9)));
    const s = state.soreness?.[m];
    if (s) {
      const age = (now - s.at) / H;
      if (s.level === 'bit' && age < 36) r = Math.min(r, 60);
      if (s.level === 'very' && age < 60) r = Math.min(r, 25);
    }
    out[m] = r;
  }
  return out;
}

// ---------- weekly plan ----------
export const TEMPLATE_NAMES = { upper: 'Upper Body', lower: 'Lower Body + Core', full: 'Full Body' };
const PLANS = {
  2: ['full', 'full'], 3: ['upper', 'lower', 'full'], 4: ['upper', 'lower', 'upper', 'lower'],
  5: ['upper', 'lower', 'full', 'upper', 'lower'], 6: ['upper', 'lower', 'full', 'upper', 'lower', 'full']
};
const SLOTS = {
  upper: [['chest', 'lats', 'upperBack', 'sideDelts', 'triceps', 'biceps', 'rearDelts'],
          ['frontDelts', 'upperBack', 'chest', 'lats', 'sideDelts', 'rearDelts', 'biceps', 'triceps']],
  lower: [['quads', 'hamstrings', 'glutes', 'calves', 'abductors', 'abs'],
          ['hamstrings', 'quads', 'glutes', 'calves', 'adductors', 'obliques', 'abs']],
  full: [['quads', 'chest', 'upperBack', 'hamstrings', 'sideDelts', 'abs'],
         ['hamstrings', 'chest', 'lats', 'quads', 'sideDelts', 'biceps', 'abs']]
};
const WEEKLY = { // hard sets per week for "build"
  chest: 12, lats: 8, upperBack: 8, quads: 12, hamstrings: 10, glutes: 6, sideDelts: 10, rearDelts: 6,
  frontDelts: 3, biceps: 8, triceps: 8, calves: 8, abs: 6, obliques: 3, adductors: 3, abductors: 4
};
export function weeklyTarget(m, state) {
  const g = goalsOf(state); const base = WEEKLY[m] || 0; if (!base) return 0;
  let t = base;
  if (g.cut) t *= 0.8;
  if (g.strength && !g.muscle) t *= 0.85;
  return Math.max(0, Math.round(t + biasFor(state, m)));
}
// Carry-over from last week: half of each muscle's shortfall, capped at +30% of its target.
// A fully missed week (no workouts) carries nothing: treat it as a deload.
export function carryOver(state, now = Date.now(), ratios = false) {
  const ws = weekStart(now); const prev = (state.workouts || []).filter(w => w.startedAt >= ws - 7 * DAY && w.startedAt < ws);
  const out = {}; if (!prev.length) return out;
  const done = setsPerMuscle(prev);
  Object.keys(WEEKLY).forEach(m => { const t = weeklyTarget(m, state); if (!t) return;
    const short = t - (done[m] || 0); if (short < 2) return;
    const add = Math.min(Math.round(short / 2), Math.ceil(t * 0.3)); if (add >= 1) out[m] = ratios ? Math.min(1, short / t) : add; });
  return out;
}
export function planWeek(settings) {
  const days = Math.min(6, Math.max(2, Number(settings?.days) || 3));
  const types = PLANS[days];
  const seen = {};
  return types.map((type, i) => {
    seen[type] = (seen[type] || 0);
    const variant = type === 'full' && days === 3 ? 1 : seen[type]++ % 2;
    return { key: `${type}${i}`, type, variant, name: TEMPLATE_NAMES[type] };
  });
}
export function frequency(plan) {
  const f = {};
  plan.forEach(p => new Set(SLOTS[p.type][p.variant]).forEach(m => { f[m] = (f[m] || 0) + 1; }));
  return f;
}

export function weekWorkouts(state, now = Date.now()) {
  const ws = weekStart(now);
  return (state.workouts || []).filter(w => w.startedAt >= ws && w.startedAt < ws + 7 * DAY);
}

// Session cards for this week: remaining templates, ordered by readiness.
export function sessionCards(state, now = Date.now()) {
  const plan = planWeek(state.settings);
  const done = weekWorkouts(state, now);
  const doneKeys = new Set(done.map(w => w.templateKey));
  const ready = readiness(state, now);
  const rel = gameRelation(state, now);
  const remaining = plan.filter(p => !doneKeys.has(p.key));
  // Muscles still short from last week that haven't been caught up yet this week.
  const carry = carryOver(state, now); const doneThis = setsPerMuscle(done);
  const ratio = carryOver(state, now, true);
  const key3Ratio = (ms) => ms.reduce((a, m) => a + (owed[m] ? ratio[m] : 0), 0) / ms.length;
  const owed = Object.fromEntries(Object.entries(carry).filter(([m, n]) => (doneThis[m] || 0) < n));
  const cards = remaining.map(p => {
    const muscles = [...new Set(SLOTS[p.type][p.variant])];
    const catchup = muscles.filter(m => owed[m]).sort((a, b) => owed[b] - owed[a]);
    // Bonus by how short this card's main muscles were last week (0 to 50).
    const catchBonus = Math.round(50 * key3Ratio(SLOTS[p.type][p.variant].slice(0, 3)));
    const key3 = muscles.slice(0, 3);
    const score = Math.round(key3.reduce((a, m) => a + ready[m], 0) / key3.length);
    let note = null, penalty = 0;
    if ((p.type === 'lower' || p.type === 'full') && rel) {
      note = rel === 'before' ? 'Game tomorrow: save your legs' : rel === 'game' ? 'Game day: legs not recommended' : 'Day after game: legs still recovering';
      penalty = p.type === 'lower' ? 50 : 25;
    }
    return { ...p, muscles, score, note, catchup: catchup.slice(0, 3).map(m => [m, owed[m]]), rank: score - penalty + catchBonus, perMuscle: Object.fromEntries(key3.map(m => [m, ready[m]])) };
  });
  cards.sort((a, b) => b.rank - a.rank);
  return { cards, done, plan, total: plan.length };
}

// ---------- history ----------
export function exerciseHistory(state, exId, beforeTime = Infinity) {
  const out = [];
  for (const w of state.workouts || []) {
    if (w.startedAt >= beforeTime) continue;
    const e = w.exercises.find(x => x.exId === exId);
    if (!e) continue;
    const sets = e.sets.filter(s => s.done && !s.warmup);
    if (sets.length) out.push({ at: w.startedAt, rough: !!w.rough, workoutId: w.id, sets, rir: e.rir || e.firstRir || null, range: e.target?.lo ? [e.target.lo, e.target.hi] : null });
  }
  return out.sort((a, b) => b.at - a.at);
}

export function bestFor(state, exId, beforeTime = Infinity) {
  const b = { e1rm: 0, weight: 0, reps: 0, repsAt: {}, sessions: 0 };
  for (const h of exerciseHistory(state, exId, beforeTime)) {
    b.sessions++;
    for (const s of h.sets) {
      b.e1rm = Math.max(b.e1rm, e1rm(s.weight, s.reps));
      b.weight = Math.max(b.weight, s.weight || 0);
      b.reps = Math.max(b.reps, s.reps || 0);
      const k = fmtKg(s.weight || 0);
      b.repsAt[k] = Math.max(b.repsAt[k] || 0, s.reps);
    }
  }
  return b;
}

export function detectPR(state, exId, set, beforeTime) {
  const ex = EX[exId]; const b = bestFor(state, exId, beforeTime);
  if (!b.sessions || set.warmup) return null;
  if (isWeighted(ex) && set.weight) {
    if (e1rm(set.weight, set.reps) > b.e1rm + 0.05) return 'e1RM PR';
    if (set.weight > b.weight) return 'Weight PR';
    const prev = b.repsAt[fmtKg(set.weight)];
    if (prev != null && set.reps > prev) return `Rep PR at ${fmtKg(set.weight)} kg`;
    return null;
  }
  return set.reps > b.reps ? 'Rep PR' : null;
}

// ---------- progression ----------
export function repRange(ex, state, heavy = false) {
  const g = goalsOf(state);
  const heavyOk = ex.type === 'compound' && ['barbell', 'plate'].includes(ex.loading);
  if (heavyOk && (heavy || (g.strength && !g.muscle))) return [4, 6];
  return ex.reps;
}
// Bar and plate-loaded lifts move in 5 kg steps (2.5 kg a side): no 1.25 kg plates.
const loaded = (ex) => ex.loading === 'barbell' || ex.loading === 'plate';
export function incFor(ex) { return loaded(ex) ? Math.max(5, ex.inc || 5) : (ex.inc || 2.5); }

// ---- machine weight stacks: learn the real steps from what has been logged ----
// Life Fitness stacks are pound-based (e.g. 15 lb = 6.8 kg plates), often with a small add-on dial.
const LB = 0.45359237;
const STEPS = [5, 15 * LB, 7, 10 * LB, 20 * LB, 10, 2.5, 25 * LB, 4.5, 7.5 * LB, 5 * LB, 6, 7.5, 12.5 * LB];
const ADDONS = [0, 2.5, 5 * LB, 3.75, 7.5 * LB, 10 * LB, 5, 1.25];
const r1 = (x) => Math.round(x * 10) / 10;
export function machineGrid(state, exId, now = Date.now()) {
  const ex = EX[exId]; if (!ex || !['machine', 'cable'].includes(ex.loading)) return null;
  const hist = exerciseHistory(state, exId, now).slice(0, 6);
  // Weights newest first. Older logs may hold app-suggested weights the machine can't do,
  // so a stack only needs to fit an unbroken run of the most recent sessions.
  const sess = hist.map(h => [...new Set(h.sets.map(x => x.weight).filter(w => w > 0))]).filter(x => x.length);
  if (!sess.length) return null;
  const fits = (w, st, a) => [0, a].some(o => { const k = Math.round((w - o) / st); return k >= 1 && Math.abs(r1(k * st + o) - w) <= 0.051; });
  let best = null;
  for (const st of STEPS) for (const a of ADDONS) {
    if (a && a >= st) continue;
    let run = 0; for (const ws of sess) { if (ws.every(w => fits(w, st, a))) run++; else break; }
    if (!run) continue;
    const score = run - (a ? 0.5 : 0); // prefer no add-on when it fits just as well
    if (!best || score > best.score + 1e-9) best = { st, a, score };
  }
  if (!best) return null;
  const vals = new Set(); for (let k = 1; k * best.st <= 250; k++) { vals.add(r1(k * best.st)); if (best.a) vals.add(r1(k * best.st + best.a)); }
  return [...vals].sort((x, y) => x - y);
}
export function suggestTarget(state, exId, now = Date.now(), heavy = false) {
  const t = suggestTargetRaw(state, exId, now, heavy); const ex = EX[exId];
  const grid = t && t.weight ? machineGrid(state, exId, now) : null;
  if (grid) {
    const last = exerciseHistory(state, exId, now)[0]; const top = last ? Math.max(...last.sets.map(x => x.weight || 0)) : 0;
    if (t.weight > top && top) { // going up: the next setting(s) on this stack
      const up = grid.filter(v => v > top + 0.05); const n = t.weight - top > incFor(ex) * 1.5 ? 1 : 0;
      if (up.length) t.weight = up[Math.min(n, up.length - 1)];
    } else if (t.weight !== top) {
      const near = grid.reduce((a, b) => Math.abs(b - t.weight) < Math.abs(a - t.weight) ? b : a);
      if (near > t.weight + 0.05 && t.reps > t.lo) t.reps -= 1; else if (near < t.weight - 0.05 && t.reps < t.hi) t.reps += 1;
      t.weight = near;
    }
    return t;
  }
  if (t && t.weight && loaded(ex)) { const bar = barWeight(ex, state) ?? 0; // keep (weight - bar) a multiple of 5
    const w = Math.max(bar || 5, bar + Math.round((t.weight - bar) / 5) * 5);
    // ~2.5 kg is about one rep: rounding the weight up costs a rep, rounding down adds one.
    if (w > t.weight && t.reps > 1) t.reps -= 1; else if (w < t.weight) t.reps += 1;
    t.weight = w; }
  return t;
}
function suggestTargetRaw(state, exId, now = Date.now(), heavy = false) {
  const ex = EX[exId];
  const [lo, hi] = repRange(ex, state, heavy); const inc = incFor(ex);
  let hist = exerciseHistory(state, exId, now);
  // A single rough day doesn't count against progression.
  if (hist.length >= 2 && hist[0].rough && !hist[1].rough) hist = hist.slice(1);
  const last = hist[0];
  if (!last) {
    const reps = Math.min(hi, lo + 1);
    if (!isWeighted(ex)) return { weight: null, reps, lo, hi, reason: ex.unit && ex.unit !== 'reps' ? 'First time: aim for the target, keep it controlled' : 'First time: leave about 2 reps in the tank' };
    const seed = (state.seeds || SEEDS)[exId];
    if (seed) {
      const e1 = seed.e1rm || e1rm(seed.weight, seed.reps);
      return { weight: Math.max(inc, roundTo(weightFor(e1, reps, 2), inc)), reps, lo, hi, reason: 'Starting point from your Gravl best' };
    }
    const est = estimateStart(state, exId, reps, now);
    return { weight: est.weight, reps, lo, hi, reason: est.reason };
  }
  const sets = last.sets;
  const top = Math.max(...sets.map(s => s.weight || 0));
  // Rep range changed (e.g. heavy day vs volume day): re-derive weight from e1RM.
  const rangeChanged = last.range && (last.range[0] !== lo || last.range[1] !== hi);
  if (isWeighted(ex) && top && rangeChanged) {
    const e1 = Math.max(...sets.map(s => e1rm(s.weight, s.reps)));
    const reps = Math.min(hi, lo + 1);
    return { weight: Math.max(inc, roundTo(weightFor(e1, reps, 2), inc)), reps, lo, hi, reason: `Heavier ${lo}-${hi} rep work, from your recent sets` };
  }
  const atTop = sets.filter(s => (s.weight || 0) === top);
  const minReps = Math.min(...atTop.map(s => s.reps));
  const unit = ex.unit === 's' ? 's' : ex.unit === 'm' ? 'm' : 'reps';
  if (!isWeighted(ex) || !top) {
    const reps = minReps >= hi ? hi : Math.min(hi, minReps + 1);
    return { weight: null, reps, lo, hi, reason: minReps >= hi ? `Top of range: slow it down or add load` : `Aim for ${reps} ${unit}` };
  }
  if (minReps >= hi) {
    const easy = last.rir === '3+';
    const w = top + inc * (easy ? 2 : 1);
    return { weight: w, reps: lo, lo, hi, reason: `+${fmtKg(w - top)} kg: hit ${hi} on every set${easy ? ' with reps to spare' : ''}` };
  }
  if (minReps >= lo) {
    if (last.rir === '0') return { weight: top, reps: minReps, lo, hi, reason: `Same weight and reps: last set was all-out, own it first` };
    const reps = Math.min(hi, minReps + (last.rir === '3+' ? 2 : 1));
    return { weight: top, reps, lo, hi, reason: `Same weight, aim for ${reps}${last.rir === '3+' ? ': last set had reps to spare' : ''}` };
  }
  const prev = hist[1];
  const prevBelow = prev && Math.min(...prev.sets.map(s => s.reps)) < lo;
  if (prevBelow) {
    const w = Math.max(inc, roundTo(top * 0.93, inc));
    return { weight: w, reps: lo, lo, hi, reason: 'Lighter: missed the range twice, rebuild' };
  }
  return { weight: top, reps: lo, lo, hi, reason: `Same weight, aim for ${lo}` };
}

// Best estimated 1RM for an exercise: logged history first, then the Gravl seed.
export function knownE1rm(state, exId, now = Infinity, depth = 0) {
  const b = bestFor(state, exId, now);
  if (b.e1rm) return b.e1rm;
  const seed = (state.seeds || SEEDS)[exId];
  if (seed) return seed.e1rm || e1rm(seed.weight, seed.reps);
  const st = START[exId];
  if (st?.ref && depth < 3) { const r = knownE1rm(state, st.ref, now, depth + 1); return r ? r * st.ratio : 0; }
  return 0;
}
function estimateStart(state, exId, reps, now) {
  const ex = EX[exId]; const inc = incFor(ex); const st = START[exId] || {};
  const timed = ex.unit && ex.unit !== 'reps';
  if (st.ref && !timed) {
    const e1 = knownE1rm(state, st.ref, now) * st.ratio;
    if (e1) return { weight: Math.max(inc, roundTo(weightFor(e1, reps, 2), inc)), reason: `First time: estimated from your ${EX[st.ref].name}. Adjust if needed` };
  }
  const w = st.weight ?? ({ dumbbell: 10, cable: 15, machine: 30, plate: 40, barbell: 40 }[ex.loading] || 10);
  return { weight: Math.max(inc, roundTo(w, inc)), reason: 'First time: conservative starting weight. Adjust if needed' };
}

// Warm-ups only ever ADD plates towards the working set: each one is the bar plus the
// first few plates of the working stack (heaviest first), so no plate swaps between sets.
export function warmups(ex, weight, state = {}) {
  if (!weight || ex.type !== 'compound' || !['barbell', 'plate'].includes(ex.loading) || weight < 40) return [];
  const pb = plateBreakdown(ex, weight, state);
  const repsFor = (f) => f < 0.6 ? 8 : f < 0.8 ? 5 : 3;
  if (!pb || !pb.ok || !pb.perSide.length) { // weight can't be built from plates: old percentage method
    const bar = ex.bar === 'olympic' ? 20 : 0;
    return [[0.5, 8], [0.7, 5], [0.85, 3]].map(([p, r]) => ({ weight: Math.max(bar, roundTo(weight * p, incFor(ex))), reps: r, warmup: true, done: false }));
  }
  const loads = []; let sum = pb.bar;
  if (pb.bar > 0) loads.push(pb.bar);
  pb.perSide.slice(0, -1).forEach(p => { sum += 2 * p; loads.push(Math.round(sum * 100) / 100); });
  let cand = loads.filter(l => l > 0 && l < weight && (l === pb.bar || (l >= weight * 0.25 && l <= weight * 0.9)));
  cand = [...new Set(cand)];
  if (cand.length > 3) { // pick the steps closest to ~50/70/85%, in order
    const pick = []; let lo = -1;
    for (const f of [0.5, 0.7, 0.85]) { const opts = cand.filter(l => l > lo && !pick.includes(l)); if (!opts.length) break;
      const best = opts.reduce((a, b) => Math.abs(b - weight * f) < Math.abs(a - weight * f) ? b : a); pick.push(best); lo = best; }
    cand = pick;
  }
  return cand.map(l => ({ weight: l, reps: repsFor(l / weight), warmup: true, done: false }));
}

// ---------- generation ----------
function rankFor(muscle, state, used, wantCompound, now) {
  const boosted = new Set([...(state.boosted || []), ...(state.settings?.ai?.prefer || [])]);
  const avoid = new Set(state.settings?.ai?.avoid || []);
  return EXERCISES
    .filter(e => e.primary.includes(muscle) && !e.tags.includes('addon') && isAvailable(e, state) && !used.has(e.id) && !avoid.has(e.id))
    .map((e, i) => ({ e, s: (boosted.has(e.id) ? 6 : 0) + (wantCompound === (e.type === 'compound') ? 3 : 0) - i * 0.01, boosted: boosted.has(e.id) }))
    .sort((a, b) => b.s - a.s);
}

// Variety: main lifts rotate every 4-week block (so progression on them is trackable);
// accessories rotate weekly (medium), per block (low) or every session (high).
const WEEK = 7 * DAY;
function rotationSeed(state, main, now) {
  const wk = Math.floor(weekStart(now) / WEEK); const block = Math.floor(wk / 4);
  const v = state.settings?.variety || 'medium';
  if (main || v === 'low') return block;
  if (v === 'high') return (state.workouts || []).length;
  return wk;
}
function strHash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
function pickRotated(ranked, state, now, main, key, weekUsed) {
  if (!ranked.length) return null;
  if (ranked[0].boosted) return ranked[0].e;
  const top = ranked[0].s;
  let pool = ranked.filter(x => x.s > top - 1).map(x => x.e).slice(0, 3); // same tier (compound vs isolation)
  const fresh = pool.filter(e => !weekUsed.has(e.id)); // avoid repeating an exercise within the week
  if (fresh.length) pool = fresh;
  return pool[(rotationSeed(state, main, now) + strHash(key)) % pool.length];
}

export function estimateMinutes(items) {
  let s = 0;
  for (const it of items) {
    const ex = EX[it.exId]; if (ex.tags.includes('mobility')) continue;
    const n = it.sets.filter(x => !x.warmup).length, wu = it.sets.filter(x => x.warmup).length;
    const work = ex.perSide ? 70 : 45;
    s += n * (work + (it.superset === 'a' ? 15 : ex.rest)) + wu * 75;
  }
  return Math.round(s / 60);
}

export function generateSession(state, tpl, opts = {}) {
  const now = opts.now || Date.now();
  const g = goalsOf(state);
  // Mobility lives in its own routine unless the user chose to do it before gym sessions.
  const mobLevel = state.settings?.mobilityMode === 'before' ? addonLevel(state, 'mobility') : 'off';
  const minutes = (opts.minutes || Number(state.settings?.minutes) || 60) - (mobLevel === 'off' ? 0 : 4);
  const plan = planWeek(state.settings);
  const freq = frequency(plan);
  // Rebalance: build from what this week still needs, spread over the sessions still to come.
  const weekDone = weekWorkouts(state, now);
  const doneSets = setsPerMuscle(weekDone);
  const doneKeys = new Set(weekDone.map(w => w.templateKey));
  const remaining = plan.filter(p => !doneKeys.has(p.key) || p.key === tpl.key);
  const inPlan = remaining.some(p => p.key === tpl.key);
  const weekUsed = new Set(weekDone.flatMap(w => w.exercises.map(e => e.exId)));
  const leftFor = (m) => remaining.filter(p => SLOTS[p.type][p.variant].includes(m)).length;
  const ready = readiness(state, now);
  const lvl = (k) => addonLevel(state, k);
  const rel = gameRelation(state, now);
  const used = new Set(); const items = [];
  const slots = SLOTS[tpl.type][tpl.variant];

  // Jump work first while fresh, never around the game.
  if (lvl('jump') !== 'off' && tpl.type !== 'upper' && !rel) {
    const focus = lvl('jump') === 'focus';
    const jumps = EXERCISES.filter(e => e.tags.includes('jump') && isAvailable(e, state) && (focus || !e.tags.includes('advanced')) && !(state.settings?.ai?.avoid || []).includes(e.id));
    const start = (weekStart(now) / (7 * DAY) + tpl.variant) % Math.max(1, jumps.length) | 0;
    for (let k = 0; k < (focus ? 2 : 1) && jumps.length; k++) {
      const pick = jumps[(start + k) % jumps.length];
      if (!used.has(pick.id)) { items.push({ exId: pick.id, sets: focus ? 3 : 2, priority: 0 }); used.add(pick.id); }
    }
  }

  const carry = carryOver(state, now);
  slots.forEach((m, idx) => {
    const wk0 = weeklyTarget(m, state); if (!wk0) return; const wk = wk0 + (carry[m] || 0);
    let n;
    if (inPlan) {
      const need = Math.max(0, wk - (doneSets[m] || 0));
      if (need < 1.5) return; // already covered this week
      n = Math.round(need / Math.max(1, leftFor(m)));
    } else n = Math.round(wk / (freq[m] || 1)); // extra session beyond the plan
    if (ready[m] < 50) n = Math.max(2, Math.round(n * 0.6)); // under-recovered: trim
    if (ready[m] < 25) return; // very sore: skip
    // Fewer exercises with more sets: every exercise gets at least 3 working sets.
    n = Math.max(3, Math.min(8, n));
    const big = ['chest', 'lats', 'upperBack', 'quads', 'hamstrings'].includes(m);
    const firstCompound = big || m === 'frontDelts' || m === 'glutes';
    const first = pickRotated(rankFor(m, state, used, firstCompound, now), state, now, firstCompound, m + tpl.type, weekUsed);
    if (!first) return;
    const parts = n >= 7 && big ? [Math.ceil(n / 2), Math.floor(n / 2)] : [Math.min(5, n)];
    items.push({ exId: first.id, sets: parts[0], priority: idx + 1 }); used.add(first.id);
    if (parts[1]) {
      const second = pickRotated(rankFor(m, state, used, false, now), state, now, false, m + '2' + tpl.type, weekUsed);
      if (second) { items.push({ exId: second.id, sets: Math.max(3, Math.min(4, parts[1])), priority: idx + 1.5 }); used.add(second.id); }
    }
  });

  if (lvl('posture') !== 'off' && tpl.type !== 'lower') {
    const n = lvl('posture') === 'focus' ? 2 : 1;
    EXERCISES.filter(e => e.tags.includes('posture') && e.tags.includes('addon') && isAvailable(e, state) && !used.has(e.id)).slice(0, n)
      .forEach(p => { items.push({ exId: p.id, sets: 2, priority: 50 }); used.add(p.id); });
  }

  // Order: jumps, compounds, isolations.
  const order = (it) => { const e = EX[it.exId]; return e.tags.includes('jump') ? 0 : e.type === 'compound' ? 1 : 2; };
  items.sort((a, b) => order(a) - order(b) || a.priority - b.priority);

  // Build set targets.
  const firstComp = items.findIndex(x => EX[x.exId].type === 'compound');
  const heavyIdx = g.strength && g.muscle ? items.findIndex(x => EX[x.exId].type === 'compound' && ['barbell', 'plate'].includes(EX[x.exId].loading)) : -1;
  let built = items.map((it, i) => buildItem(state, it.exId, it.sets, now, i === firstComp, i === heavyIdx));
  built.forEach((b, i) => { b.priority = items[i].priority; });

  // Superset last two isolations if they hit different muscles.
  const iso = built.filter(b => EX[b.exId].type === 'isolation' && !EX[b.exId].tags.includes('addon'));
  if (iso.length >= 2) {
    const [a, b] = iso.slice(-2);
    if (EX[a.exId].primary[0] !== EX[b.exId].primary[0]) { a.superset = 'a'; b.superset = 'b'; }
  }

  // Trim to time budget: shave sets above 3 first (lowest priority first), then drop whole
  // exercises (isolations before compounds) rather than leaving lots of 2-set exercises.
  const minSets = (b) => EX[b.exId].tags.includes('addon') ? 2 : 3;
  let guard = 0;
  while (estimateMinutes(built) > minutes && guard++ < 80) {
    const byPri = [...built].sort((a, b) => b.priority - a.priority);
    const victim = byPri.find(b => b.sets.filter(s => !s.warmup).length > minSets(b));
    if (victim) { const i = victim.sets.map(s => !s.warmup).lastIndexOf(true); victim.sets.splice(i, 1); continue; }
    if (built.length <= 3) break;
    const drop = byPri.find(b => EX[b.exId].type !== 'compound') || byPri[0];
    built.splice(built.indexOf(drop), 1);
  }
  // Re-pair supersets if a partner was dropped.
  built.forEach((b, k) => { if (b.superset === 'a' && built[k + 1]?.superset !== 'b') b.superset = null; if (b.superset === 'b' && built[k - 1]?.superset !== 'a') b.superset = null; });
  // Fill leftover time by adding a set back to the highest-priority exercises (max 5).
  for (let k = 0; k < 12; k++) {
    const cand = [...built].filter(b => !EX[b.exId].tags.includes('addon') && b.sets.filter(x => !x.warmup).length < 5)
      .sort((a, b) => a.sets.filter(x => !x.warmup).length - b.sets.filter(x => !x.warmup).length || a.priority - b.priority)[0];
    if (!cand) break;
    const last = [...cand.sets].reverse().find(x => !x.warmup);
    cand.sets.push({ ...last, done: false });
    if (estimateMinutes(built) > minutes) { cand.sets.pop(); break; }
  }

  const mobN = { off: 0, light: 3, focus: 4 }[mobLevel];
  const mobs = EXERCISES.filter(e => e.tags.includes('mobility') && isAvailable(e, state));
  const mobility = Array.from({ length: Math.min(mobN, mobs.length) }, (_, k) => mobs[(tpl.variant + k) % mobs.length].id);
  return { templateKey: tpl.key, type: tpl.type, name: tpl.name, exercises: built, mobility, estMinutes: estimateMinutes(built) + (mobility.length ? 4 : 0) };
}

export function buildItem(state, exId, nSets, now = Date.now(), withWarmups = false, heavy = false) {
  const ex = EX[exId]; const t = suggestTarget(state, exId, now, heavy);
  const sets = [];
  if (withWarmups) sets.push(...warmups(ex, t.weight, state));
  for (let i = 0; i < nSets; i++) sets.push({ weight: t.weight, reps: t.reps, done: false });
  const recent = exerciseHistory(state, exId, now).some(h => now - h.at < 10 * DAY);
  return { exId, target: t, sets, adjusted: false, lowered: false, heavy, isNew: !recent && (state.workouts || []).length > 0 };
}

// ---------- swaps ----------
export function swapOptions(state, exId, inSession = []) {
  const ex = EX[exId]; const taken = new Set(inSession);
  return EXERCISES
    .filter(e => e.id !== exId && !taken.has(e.id) && e.primary.some(m => ex.primary.includes(m)) && isAvailable(e, state) && !e.tags.includes('mobility') && e.tags.includes('jump') === ex.tags.includes('jump'))
    .sort((a, b) => (b.type === ex.type) - (a.type === ex.type))
    .slice(0, 3);
}

// ---------- plates ----------
export const PLATES = [20, 15, 10, 5, 2.5]; // 25s skipped: not reliably available at Shaun's gym
export const PLATE_COLOURS = { 25: '#e5484d', 20: '#3b82f6', 15: '#f5c518', 10: '#22c55e', 5: '#ececec', 2.5: '#c9c9d0', 1.25: '#6b6b73' };
export const PLATE_TEXT = { 25: '#4a0d0f', 20: '#06224d', 15: '#3d2e00', 10: '#052e14', 5: '#2a2a2f', 2.5: '#26262b', 1.25: '#f4f4f5' };
export const PLATE_HEIGHT = { 25: 58, 20: 56, 15: 48, 10: 42, 5: 36, 2.5: 34, 1.25: 34 };
export function barWeight(ex, state) {
  const o = state.barOverrides?.[ex.id];
  if (o != null) return o;
  if (ex.loading === 'plate') return 0;
  return ex.bar === 'olympic' ? 20 : ex.bar === 'ez' ? 10 : ex.bar === 'smith' ? 15 : null;
}
export function plateBreakdown(ex, total, state) {
  if (!total || !['barbell', 'plate'].includes(ex.loading)) return null;
  const bar = barWeight(ex, state) ?? 0;
  let side = (total - bar) / 2; if (side < 0) return { bar, perSide: [], ok: false };
  const perSide = [];
  for (const p of PLATES) while (side >= p - 1e-6) { perSide.push(p); side -= p; }
  return { bar, perSide, ok: side < 0.01 };
}

// ---------- weekly stats ----------
export function setsPerMuscle(workouts) {
  const out = Object.fromEntries(Object.keys(MUSCLES).map(m => [m, 0]));
  for (const w of workouts) for (const e of w.exercises) {
    const ex = EX[e.exId]; if (!ex || ex.tags.includes('mobility')) continue;
    const n = e.sets.filter(s => s.done && !s.warmup).length;
    ex.primary.forEach(m => out[m] += n); ex.secondary.forEach(m => out[m] += n * 0.5);
  }
  return out;
}
export function band(m, state) {
  const t = weeklyTarget(m, state); if (!t) return null;
  return { lo: Math.max(2, Math.round(t * 0.8)), hi: ['chest', 'quads', 'hamstrings', 'lats', 'upperBack'].includes(m) ? 20 : 16, target: t };
}
export function workoutStats(w) {
  let vol = 0, sets = 0; const rests = [];
  let prevAt = null;
  const all = [];
  w.exercises.forEach(e => e.sets.forEach(s => { if (s.done && !s.warmup) { sets++; vol += (s.weight || 0) * (s.reps || 0) * (EX[e.exId]?.perSide ? 2 : 1); } if (s.done && s.at) all.push(s.at); }));
  all.sort((a, b) => a - b).forEach(t => { if (prevAt && t - prevAt < 15 * 60000) rests.push(t - prevAt); prevAt = t; });
  const prs = w.exercises.reduce((a, e) => a + e.sets.filter(s => s.pr).length, 0);
  const dur = (w.endedAt || Date.now()) - w.startedAt;
  return { vol: Math.round(vol), sets, prs, dur, avgRest: rests.length ? rests.reduce((a, b) => a + b, 0) / rests.length : 0 };
}
