// Autorégulation : la séance s'ajuste série après série d'après ce que tu fais vraiment (charge, reps, ressenti), et la
// séance suivante part de tes derniers résultats. Le ressenti (RPE) dit combien de reps il te restait (« en réserve ») :
// avec la charge et les reps, on estime ton maximum du moment (1RM estimé, formule d'Epley, réserve comprise), puis la
// charge qui donne l'objectif de reps au ressenti visé. La fatigue d'une série à l'autre suit ton profil : ce que tu perds
// d'habitude entre deux séries, appris sur tes séances. Jamais l'échec sur les gros mouvements ; une charge imposée ne
// monte jamais ; les programmes célèbres et les tests gardent leurs séries (engine.js ne les passe pas ici).
import { EXERCISES } from "./data.js";
import { state } from "./store.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = v => String(Math.round(v * 100) / 100).replace(".", ",");
const kg = v => `${num(v)} kg`;

// Reps en réserve d'après le ressenti : 8 → 2, 9 → 1, 10 → 0 ; au-delà de 4, le ressenti n'est plus fiable
export const RIR_MAX = 4;
export const rir = rpe => clamp(10 - (Number.isFinite(rpe) ? rpe : 8), 0, RIR_MAX);
// 1RM estimé d'une série, réserve comprise (Epley sur les reps possibles)
export const estMax = (w, reps, rpe) => (w > 0 ? w * (1 + (reps + rir(rpe)) / 30) : 0);
// Reps possibles avec la charge w, au ressenti visé, quand le maximum du moment est E
export const repsAt = (E, w, rpe) => (w > 0 ? (E / w - 1) * 30 - rir(rpe) : 0);
// La charge qui donne `reps` au ressenti visé
export const loadFor = (E, reps, rpe) => E / (1 + (reps + rir(rpe)) / 30);
// Capacité d'une série : 1RM estimé (charge), reps possibles (poids du corps), secondes possibles (gainage, temps)
export function capacity(type, w, reps, rpe) {
  if (type === "load") return estMax(w, reps, rpe);
  if (type === "time") return reps * (1 + 0.08 * rir(rpe));
  return reps + rir(rpe);
}
// Les reps (secondes) qu'une capacité permet au ressenti visé
const doable = (type, cap, rpe) => (type === "time" ? cap / (1 + 0.08 * rir(rpe)) : cap - rir(rpe));

// Ce qu'on perd d'une série à l'autre (part de la capacité), selon le type ; appris sur tes séances
export const DROP = { load: 0.025, bw: 0.07, time: 0.08 };
// → { rate, n (paires de séries de cet exercice), own (assez de données pour parler de « ton profil ») }
export function dropRate(id, sessions = state.sessions || []) {
  const type = EXERCISES[id]?.type || "load", mine = [], others = [];
  for (const s of sessions.slice(-30)) {
    const by = {};
    for (const x of s.sets || []) if (EXERCISES[x.exId]?.type === type) (by[x.exId] ||= []).push(x);
    for (const [ex, sets] of Object.entries(by)) for (let i = 1; i < sets.length; i++) {
      const a = capacity(type, sets[i - 1].weight, sets[i - 1].reps, sets[i - 1].rpe), b = capacity(type, sets[i].weight, sets[i].reps, sets[i].rpe);
      if (!(a > 0 && b > 0)) continue;
      (ex === id ? mine : others).push(clamp((a - b) / a, -0.05, 0.2));
    }
  }
  // prudent tant qu'il y a peu de séries : on part du repère, puis de tes autres exercices, puis de celui-ci
  const shrink = (xs, prior, k = 4) => (xs.reduce((t, x) => t + x, 0) + prior * k) / (xs.length + k);
  const rate = clamp(shrink(mine, shrink(others, DROP[type])), 0, type === "load" ? 0.08 : 0.2);
  return { rate, n: mine.length, own: mine.length >= 4 };
}

// Tendance du 1RM estimé (ressenti compris) : la meilleure série de chaque séance, sur les 4 dernières
export function trendOf(id, sessions = state.sessions || []) {
  const pts = [];
  for (const s of sessions) {
    const sets = (s.sets || []).filter(x => x.exId === id && x.weight > 0);
    if (sets.length) pts.push(Math.max(...sets.map(x => estMax(x.weight, x.reps, x.rpe))));
  }
  const last = pts.slice(-4);
  if (last.length < 3) return null;
  const now = last.at(-1), before = Math.max(...last.slice(0, -1));
  return { now, before, pct: (now - before) / before };
}

// Ce qu'il te restait, en mots
export function reserveText(rpe) {
  const r = 10 - (Number.isFinite(rpe) ? rpe : 8);
  if (r <= 0) return "plus aucune rep en réserve";
  if (r >= 4) return "au moins 4 reps en réserve";
  if (Number.isInteger(r)) return r > 1 ? `${r} reps en réserve` : "1 rep en réserve";
  return `${Math.floor(r)} ou ${Math.ceil(r)} reps en réserve`;
}

// La série suivante, d'après celle qui vient d'être faite.
// ex : l'exercice de la séance ({ id, type, step, reps: [min, max], goal, weight, rpe (visé), done (celle-ci comprise), est })
// set : { weight, reps, rpe } ; opts : big (gros mouvement : jamais l'échec), fixed (charge imposée : elle ne monte pas),
// simple (mobilité, étirements : on garde ce qui a été fait), drop (fatigue d'une série à l'autre, sinon ton profil)
// → { weight, goal, est, move, kind, title, why, say, rest (secondes de repos en plus) }
export function nextSet(ex, set, { big = false, fixed = false, simple = false, drop = null } = {}) {
  const [min, max] = ex.reps, type = ex.type, step = ex.step || (type === "load" ? 2.5 : 1);
  const w = type === "load" ? set.weight || 0 : 0, reps = set.reps, rpe = Number.isFinite(set.rpe) ? set.rpe : ex.rpe;
  const unit = type === "time" ? " s" : " reps", spoken = type === "time" ? "secondes" : "répétitions";
  if (simple) {
    const goal = Math.max(step, reps);
    return { weight: w, goal, est: 0, move: "same", kind: "info", title: "Parfait", why: `Prochaine série : ${goal}${unit}.`, say: `Prochaine série : ${goal}${type === "time" ? " secondes" : ""}.`, rest: 0 };
  }
  // charge à 0 (rien d'entré) : on garde ce qui a été fait
  if (type === "load" && !(w > 0)) {
    const goal = clamp(reps, min, max);
    return { weight: w, goal, est: 0, move: "same", kind: "info", title: "Parfait", why: `Prochaine série : ${goal} reps.`, say: `Prochaine série : ${goal} répétitions.`, rest: 0 };
  }
  const prof = drop == null ? dropRate(ex.id) : { rate: drop, own: false };
  const d = prof.rate, k = Math.max(1, ex.done?.length || 1);
  // ressenti visé : la cible à la 1re série, puis +0,5 par série faite (+1 au plus), jamais l'échec
  const planned = n => Math.min(ex.rpe + Math.min(1, 0.5 * n), big ? 9 : 9.5), tNow = planned(k - 1), tNext = planned(k);
  // capacité du moment, lissée avec l'estimation d'avant (le ressenti n'est jamais exact), puis la fatigue de la série
  const cap = capacity(type, w, reps, rpe), carried = ex.est > 0 ? ex.est * (1 - d) : 0;
  const est = carried ? 0.65 * cap + 0.35 * carried : cap, next = est * (1 - d);
  const limit = rpe >= 9.5, said = `${reps}${unit} à ressenti ${num(rpe)}`;
  const margin = type === "time" ? (rir(rpe) >= 2 ? "tu avais de la marge" : "un peu de marge") : reserveText(rpe);
  // l'objectif de reps prévu change seulement d'au moins une rep (une seconde de cran) : pas de va-et-vient
  const settle = (raw, lo, hi, g = 1) => clamp(Math.abs(raw - ex.goal) < 0.6 * g ? ex.goal : Math.round(raw / g) * g, lo, hi);

  if (type === "load" && w > 0) {
    const goal0 = clamp(ex.goal, min, max), same = repsAt(next, w, tNext);
    let nw = w;
    if ((same > max + 0.5 && !fixed) || same < min - 0.5) {
      // la charge qui redonne l'objectif au ressenti visé : +5 kg au plus (2 crans), −15 % au plus
      const lo = Math.ceil((w - Math.max(2 * step, w * 0.15)) / step - 1e-9) * step, hi = fixed ? w : Math.floor((w + Math.max(step, Math.min(5, 2 * step))) / step + 1e-9) * step;
      const ideal = loadFor(next, goal0, tNext);
      const cands = [Math.floor(ideal / step + 1e-9) * step, Math.ceil(ideal / step - 1e-9) * step].map(c => clamp(c, Math.max(step, lo), hi));
      nw = cands.sort((a, b) => Math.abs(repsAt(next, a, tNext) - goal0) - Math.abs(repsAt(next, b, tNext) - goal0) || a - b)[0];
    }
    if (limit) nw = Math.min(nw, w); // à la limite : jamais plus lourd (pas d'échec), même si la fourchette est dépassée
    nw = Math.round(nw * 100) / 100;
    const goal = fixed ? ex.goal : nw === w ? settle(repsAt(next, nw, tNext), min, max) : clamp(Math.round(repsAt(next, nw, tNext)), min, max);
    if (limit) return { weight: nw, goal, est, move: nw < w ? "down" : "same", kind: "warn", title: "À la limite",
      why: `${said}, à la limite : ${nw < w ? `prochaine série à ${kg(nw)} × ${goal}` : `on garde ${kg(w)} × ${goal}`} et tu récupères plus longtemps. Pas d'échec${big ? " sur les gros mouvements" : ""}.`,
      say: nw < w ? `À la limite. On descend à ${num(nw)} kilos.` : "Tu es à la limite. On garde la charge et on récupère plus longtemps.", rest: 20 };
    if (nw > w) return { weight: nw, goal, est, move: "up", kind: "up", title: "Ça monte",
      why: `${said} : ${margin}. Prochaine série à ${kg(nw)} × ${goal}, pour un ressenti autour de ${num(ex.rpe)}.`,
      say: `Il t'en restait sous le pied. On monte à ${num(nw)} kilos, ${goal} ${spoken}.`, rest: 0 };
    if (nw < w) return { weight: nw, goal, est, move: "down", kind: "down", title: "On ajuste",
      why: `${said} : ${reps < min ? "sous la fourchette" : rpe > tNow + 0.25 ? "plus dur que prévu" : "la fatigue s'accumule"}. Prochaine série à ${kg(nw)} × ${goal} pour rester entre ${min} et ${max} reps.`,
      say: `On descend à ${num(nw)} kilos, ${goal} ${spoken}. Reste propre.`, rest: 20 };
    return sameLoad(ex, { w, goal, est, prof, unit, spoken });
  }

  // poids du corps, temps : l'objectif de reps (secondes) au ressenti visé
  const cap5 = max + 5 * step;
  const goal = settle(doable(type, next, tNext), step, cap5, step);
  if (limit) return { weight: 0, goal: Math.min(goal, Math.max(step, reps)), est, move: "down", kind: "warn", title: "À la limite",
    why: `${said}, à la limite : vise ${Math.min(goal, Math.max(step, reps))}${unit} à la prochaine série et récupère plus longtemps. Pas d'échec.`,
    say: "Tu es à la limite. On récupère plus longtemps.", rest: 20 };
  return sameLoad(ex, { w: 0, goal, est, prof, unit, spoken, said, margin });
}

// Même charge : l'objectif de reps suit la marge (une rep de plus) ou la fatigue (une de moins, d'après ton profil)
function sameLoad(ex, { w, goal, est, prof, unit, spoken, said, margin }) {
  const load = ex.type === "load", what = load ? `${kg(w)} × ${goal}` : `${goal}${unit}`;
  if (goal > ex.goal) return { weight: w, goal, est, move: "up", kind: "up", title: load ? (goal - ex.goal > 1 ? `${goal - ex.goal} reps de plus` : "Une rep de plus") : "Ça monte",
    why: load ? `Il te restait de la marge : même charge, vise ${goal} reps.` : `${said} : ${margin}. Vise ${goal}${unit} à la prochaine série.`,
    say: `Prochaine série : ${goal} ${spoken}.`, rest: 0 };
  if (goal < ex.goal) {
    const lost = ex.goal - goal;
    return { weight: w, goal, est, move: "same", kind: "info", title: load ? "Même charge" : "On ajuste",
      why: `${load ? `Même charge, vise ${goal} reps` : `Vise ${goal}${unit}`} : la fatigue te coûte environ ${lost}${ex.type === "time" ? " s" : lost > 1 ? " reps" : " rep"} par série${prof.own ? ", d'après tes séances" : ""}.`,
      say: `Prochaine série : ${goal} ${spoken}.`, rest: 0 };
  }
  return { weight: w, goal, est, move: "same", kind: "info", title: "Parfait", why: `Pile dans la cible : on garde ${what}.`,
    say: ["Parfait, on garde.", "Pile dans la cible.", "Propre, continue comme ça."][Math.floor(Math.random() * 3)], rest: 0 };
}
