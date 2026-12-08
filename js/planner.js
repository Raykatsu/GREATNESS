// Planification : programme de la semaine et adaptation à l'objectif.
import { GOALS, EXERCISES } from "./data.js";
import { state, save, getProgram, sessionsOn, weekStart } from "./store.js";
import { CLASSICS, CLASSIC_DAYS } from "./classics.js";
import { LOC } from "./i18n.js";
import { SLOTS, chooseExercises, whyPick, isStrength, sensitiveZones, effectiveSets, volumeTarget, MAIN_MUSCLES, HIT, antagonistPairs, ZONE_WARMUP, ZONE_LABELS, ZONE_NAMES, EQUIP_ALLOWED } from "./kinesio.js";
import { moveOf } from "./moves.js";
import { recovery } from "./recovery.js";
import { balanceOf } from "./balance.js";

// Jours (0 = lundi) et séances selon le nombre de jours et le matériel. Chaque muscle principal travaille 2 à 3 fois par
// semaine dès 3 jours (repère js/kinesio.js) : full body à 2 ou 3 jours (haut / bas / full au-delà du niveau débutant),
// haut / bas ×2 à 4, PPL + haut / bas à 5, PPL ×2 à 6. Une entrée peut dépendre du niveau (fonction).
export const LAYOUTS = {
  gym: {
    2: [[0, "full_a"], [3, "full_b"]],
    3: exp => (exp === "debutant" ? [[0, "full_a"], [2, "full_b"], [4, "full_a"]] : [[0, "upper"], [2, "lower_b"], [4, "full_b"]]),
    4: [[0, "upper"], [1, "lower"], [3, "upper_b"], [4, "lower_b"]],
    5: [[0, "push"], [1, "pull"], [2, "legs"], [4, "upper"], [5, "lower"]],
    6: [[0, "push"], [1, "pull"], [2, "legs"], [3, "push_b"], [4, "pull_b"], [5, "legs_b"]],
  },
  db: {
    2: [[0, "home_db"], [3, "home_full"]],
    3: [[0, "home_db"], [2, "home_full"], [4, "home_db"]],
    4: [[0, "home_db"], [1, "home_lower"], [3, "home_upper"], [5, "hiit"]],
    5: [[0, "home_db"], [1, "home_lower"], [2, "hiit"], [4, "home_upper"], [5, "core"]],
    6: [[0, "home_db"], [1, "home_lower"], [2, "hiit"], [3, "home_upper"], [4, "core"], [5, "home_full"]],
  },
  home: {
    2: [[0, "home_full"], [3, "home_full"]],
    3: [[0, "home_full"], [2, "home_upper"], [4, "home_lower"]],
    4: [[0, "home_upper"], [1, "home_lower"], [3, "home_full"], [5, "hiit"]],
    5: [[0, "home_upper"], [1, "home_lower"], [2, "hiit"], [4, "home_full"], [5, "core"]],
    6: [[0, "home_upper"], [1, "home_lower"], [2, "hiit"], [3, "home_full"], [4, "core"], [5, "cardio_rope"]],
  },
};

// Les anciennes semaines à 3 jours (un muscle une seule fois par semaine) : pour reconnaître un plan fait par l'app
// avant ce changement, et proposer le nouveau sans l'imposer
const LEGACY = { gym: { 3: [[0, "push"], [2, "pull"], [4, "legs"]] }, db: { 3: [[0, "home_db"], [2, "home_upper"], [4, "home_lower"]] }, home: { 3: [[0, "home_upper"], [2, "home_lower"], [4, "hiit"]] } };
export const layoutFor = (equipment, days, experience, layouts = LAYOUTS) => {
  const L = (layouts[equipment] || layouts.gym || LAYOUTS.gym)[Math.min(6, Math.max(2, days))] || (LAYOUTS[equipment] || LAYOUTS.gym)[Math.min(6, Math.max(2, days))];
  return typeof L === "function" ? L(experience) : L;
};

export function generateWeekPlan({ days = state.profile.days, equipment = state.profile.equipment, goal = state.profile.goal, experience = state.profile.experience, legacy = false } = {}) {
  // programme célèbre en cours : ses jours d'entraînement (la séance suivante du programme), mobilité le dimanche
  if (state.classic && CLASSICS[state.classic.id]) {
    const plan = { 6: "mobility" };
    CLASSIC_DAYS[CLASSICS[state.classic.id].days].forEach(d => (plan[d] = "classic"));
    return plan;
  }
  const layout = layoutFor(equipment, days, experience, legacy ? LEGACY : LAYOUTS);
  const plan = {};
  layout.forEach(([d, id]) => (plan[d] = id));
  // En sèche ou forme, on ajoute du cardio sur un jour libre.
  if ((goal === "seche" || goal === "forme") && days <= 4) {
    const free = [5, 6, 2, 3].find(d => !plan[d]);
    if (free !== undefined) plan[free] = "hiit";
  }
  // Mobilité le dimanche si libre.
  if (!plan[6]) plan[6] = "mobility";
  // On garde les séances perso déjà placées par l'utilisateur.
  Object.entries(state.weekPlan || {}).forEach(([d, id]) => { if (String(id).startsWith("c") && getProgram(id)) plan[d] = id; });
  return plan;
}

// Compte existant : sa semaine vient-elle de l'ancien programme à 3 jours (fait par l'app, pas réglé à la main) ? Alors
// on propose le nouveau (bouton + Annuler, weekadapt.js) ; un plan réglé à la main est gardé (planner : planStatus).
const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
export function planStatus(plan = state.weekPlan) {
  const fresh = generateWeekPlan(), old = generateWeekPlan({ legacy: true });
  if (!plan || same(plan, fresh)) return { kind: "current", plan: fresh };
  if (same(plan, old) && !same(old, fresh)) return { kind: "legacy", plan: fresh };
  return { kind: "manual", plan: fresh };
}

export function ensureWeekPlan() {
  if (!state.weekPlan) { state.weekPlan = generateWeekPlan(); save(); }
  return state.weekPlan;
}

// Semaine adaptée (js/weekadapt.js) : séances déplacées, séance allégée, propositions refusées, pour la semaine en cours
// seulement (le programme type ne change pas). moves : { jour (0 = lundi) : programme, ou null pour un jour de repos }.
export function adaptOf(now = new Date()) {
  const week = weekStart(now).getTime(), a = state.weekAdapt;
  return a && a.week === week ? a : { week, moves: {}, light: [], skip: [], deload: false };
}
// Programme de la semaine en cours : le programme type, avec les déplacements de cette semaine
export function weekPlanNow(now = new Date()) {
  return { ...ensureWeekPlan(), ...adaptOf(now).moves };
}
const dayOf = now => (now.getDay() + 6) % 7;

// Séance du jour : planifiée, sinon une séance de récupération.
export function todaysMission(now = new Date()) {
  const plan = weekPlanNow(now);
  const id = plan[dayOf(now)];
  const doneToday = sessionsOn(now).length > 0;
  const p = id ? getProgram(id) : null;
  const light = adaptOf(now).light.includes(dayOf(now)); // allégée cette semaine (pic de charge)
  if (p) return { program: p, planned: true, doneToday, rest: p.id === "mobility", light };
  return { program: getProgram("mobility"), planned: false, doneToday, rest: true, light: false };
}

// État de chaque jour de la semaine pour la frise.
export function weekStrip(now = new Date()) {
  const plan = weekPlanNow(now);
  const start = weekStart(now);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start); d.setDate(d.getDate() + i);
    const done = sessionsOn(d);
    return {
      i, date: d, label: d.toLocaleDateString(LOC(), { weekday: "short" }).replace(".", ""),
      num: d.getDate(), program: plan[i] ? getProgram(plan[i]) : null, done: done.length > 0,
      today: i === dayOf(now), past: i < dayOf(now),
    };
  });
}

// Adapte reps / repos / RPE à l'objectif, au niveau et au bloc du cycle. Les 2 premiers exercices "charge" sont les
// mouvements principaux. Le niveau règle l'intensité : un débutant garde de la marge (RPE plus bas), un avancé pousse un
// peu plus près de l'échec. Le bloc (voir cycleInfo) déplace la fourchette : plus de reps en Volume, moins en Pic.
// volume : les séries de chaque exercice suivent le volume de la semaine (volumePlan) quand la séance est au programme
export function adaptToGoal(program, goal = state.profile.goal, experience = state.profile.experience, block = cycleInfo().block, { volume = true } = {}) {
  const g = GOALS[goal];
  if (!g || program.simple || program.cat === "cardio" || program.cat === "custom" || program.classic) return program; // programme célèbre : ses propres séries
  const expDelta = experience === "debutant" ? -1 : experience === "avance" ? 0.5 : 0;
  const T = blockTargets(goal, block);
  const vol = volume && Object.values(state.weekPlan || {}).includes(program.id) ? volumePlan(undefined, { experience, goal, block })[program.id] : null;
  let mains = 0;
  const out = {
    ...program,
    exercises: program.exercises.map((e, i) => {
      if (vol?.sets?.[i] && vol.sets[i] !== e.sets) e = { ...e, sets: vol.sets[i] };
      if (e.reps[0] >= 20 || e.fixed) return e; // exercices en secondes / endurance, charge imposée (objectif chiffré) : on garde
      const main = mains < 2 && e.weight > 0 && (mains++, true);
      return {
        ...e,
        reps: main ? T.main : T.acc,
        rest: main ? T.mainRest : Math.min(e.rest, g.accRest + 15),
        rpe: Math.max(5, Math.min(9.5, Math.min(e.rpe, T.rpe + (main ? 0 : 0.5)) + expDelta)),
      };
    }),
  };
  if (vol?.add?.length) out.exercises = [...out.exercises, ...vol.add];
  // peu de temps (30 min ou moins) : superséries agoniste / antagoniste, le repos de l'un sert à l'autre
  if ((state.profile.minutes || 45) <= 30 && !out.exercises.some(e => e.ss)) out.exercises = antagonistPairs(out.exercises);
  return out;
}

/* ---------- La semaine : fréquence et volume par muscle ---------- */
// Les séances de musculation d'une semaine (programmes adaptés à l'objectif), dans l'ordre des jours
export function weekSessions(plan = weekPlanNow(), { volume = true } = {}) {
  return Object.entries(plan || {}).map(([d, id]) => [+d, getProgram(id)]).filter(([, p]) => p && isWorkout(p)).sort((a, b) => a[0] - b[0])
    .map(([day, p]) => ({ day, program: adaptToGoal(p, undefined, undefined, undefined, { volume }) }));
}
// Séries effectives par muscle sur la semaine (un muscle qui aide compte pour moitié) et nombre de séances qui le font
// travailler (au moins 1,5 série effective, kinesio.HIT)
// direct : les séries où le muscle est le principal (sans le soutien)
export function weekLoad(plan = weekPlanNow(), opts) {
  const sets = {}, freq = {}, direct = {};
  for (const { program } of weekSessions(plan, opts)) {
    for (const [m, n] of Object.entries(effectiveSets(program.exercises))) { sets[m] = (sets[m] || 0) + n; if (n >= HIT) freq[m] = (freq[m] || 0) + 1; }
    for (const [m, n] of Object.entries(effectiveSets(program.exercises, { support: false }))) direct[m] = (direct[m] || 0) + n;
  }
  for (const m in sets) sets[m] = Math.round(sets[m] * 10) / 10;
  return { sets, freq, direct };
}
// Le volume de la semaine : les séries de chaque exercice (programmes de l'app seulement ; tes séances perso et les
// programmes célèbres ne sont jamais réécrits) pour que chaque muscle principal tombe dans la fourchette de ton niveau
// (kinesio.VOLUME) : une série de plus là où un muscle manque, une de moins là où il déborde (d'abord sur les isolations ;
// plancher 3 séries pour les 2 mouvements principaux, 2 ailleurs ; plafond 5) ; un muscle encore sous sa fourchette
// reçoit un exercice d'isolation (choisi comme generateSession) dans la séance la plus courte qui travaille son groupe.
// Jamais une séance au-delà de sa durée + 15 min. Un muscle peut rester au-dessus : très sollicité en soutien (les
// épaules dans les développés et les tirages), ou quand le plancher suffit à dépasser (5-6 séances, fourchette débutant) ;
// « Pourquoi ce programme ? » (kinesio-ui.js) dit lequel des deux.
// → { programme : { sets : [séries par exercice], add : [exercices ajoutés] } }
const GROUP_OF_MUSCLE = { pecs: "pecs", lats: "dos", delts: "epaules", quads: "jambes", hams: "jambes", glutes: "fessiers" };
let volMemo = { key: "", val: {} };
export function volumePlan(plan = weekPlanNow(), { experience = state.profile.experience, goal = state.profile.goal, minutes = state.profile.minutes || 45, block = cycleInfo().block, equipment = state.profile.equipment } = {}) {
  const key = JSON.stringify([plan, experience, goal, minutes, block, equipment, (state.customPrograms || []).map(p => [p.id, p.exercises?.length]), sensitiveZones()]);
  if (volMemo.key === key) return volMemo.val;
  const [lo, hi] = volumeTarget(experience), limit = minutes + 15, G = GOALS[goal] || GOALS.muscle;
  const count = {};
  for (const id of Object.values(plan || {})) { const p = getProgram(id); if (p && isWorkout(p)) count[p.id] = (count[p.id] || 0) + 1; }
  // les circuits cardio (HIIT…) gardent leur format
  const editable = id => { const p = getProgram(id); return !!p && p.cat !== "custom" && p.cat !== "cardio" && !p.classic && !String(id).startsWith("c") && !p.free; };
  const progs = Object.fromEntries(Object.keys(count).map(id => [id, { ...adaptToGoal(getProgram(id), goal, experience, block, { volume: false }) }]));
  for (const p of Object.values(progs)) p.exercises = [...p.exercises];
  const base = Object.fromEntries(Object.entries(progs).map(([id, p]) => [id, p.exercises.length]));
  const sets = Object.fromEntries(Object.entries(progs).map(([id, p]) => [id, p.exercises.map(e => e.sets)]));
  // plancher : 3 séries pour les 2 mouvements principaux de la séance, 2 pour les autres ; plafond : 5
  const floors = Object.fromEntries(Object.entries(progs).map(([id, p]) => { let n = 0; return [id, p.exercises.map(e => (n < 2 && e.weight > 0 && (n++, true) ? 3 : 2))]; }));
  const items = id => progs[id].exercises.map((e, i) => ({ ...e, sets: sets[id][i] }));
  const total = () => {
    const out = {};
    for (const id of Object.keys(progs)) for (const [m, n] of Object.entries(effectiveSets(items(id)))) out[m] = (out[m] || 0) + n * count[id];
    return out;
  };
  const share = (exId, m) => { const mus = moveOf(exId).mus || {}; return (mus.p || []).includes(m) ? 1 : (mus.s || []).includes(m) ? 0.5 : 0; };
  const adjust = () => {
    const recent = []; // pas d'aller-retour : un geste récent n'est pas défait tout de suite
    const undoes = (id, i, d) => recent.some(r => r.id === id && r.i === i && r.d === -d);
    for (let step = 0; step < 150; step++) {
      const t = total(), under = MAIN_MUSCLES.filter(m => (t[m] || 0) < lo), over = MAIN_MUSCLES.filter(m => (t[m] || 0) > hi);
      if (!under.length && !over.length) return;
      let best = null;
      // une série de plus là où elle comble un manque sans faire sortir un autre muscle de sa fourchette (le soutien,
      // compté pour moitié, ne bloque pas ; un muscle déjà au-dessus par le soutien n'empêche pas d'en combler un autre)
      if (under.length) for (const id of Object.keys(progs)) {
        if (!editable(id) || estimateMinutes({ exercises: items(id) }) >= limit) continue;
        progs[id].exercises.forEach((e, i) => {
          if (sets[id][i] >= 5 || !isStrength(e.id) || undoes(id, i, 1)) return;
          const gain = under.reduce((a, m) => a + share(e.id, m), 0);
          const spill = MAIN_MUSCLES.some(m => share(e.id, m) === 1 && ((t[m] || 0) <= hi ? (t[m] || 0) + count[id] > hi : (t[m] || 0) + count[id] > hi + 6));
          // il faut viser directement un muscle qui manque (pas seulement l'aider)
          if (gain > 0 && under.some(m => share(e.id, m) === 1) && !spill && (!best || gain > best.gain)) best = { id, i, gain, d: 1 };
        });
      }
      // sinon une série de moins là où un muscle déborde, sans en faire manquer un autre ; les isolations d'abord
      if (!best && over.length) for (const id of Object.keys(progs)) {
        if (!editable(id)) continue;
        progs[id].exercises.forEach((e, i) => {
          if (sets[id][i] <= floors[id][i] || !isStrength(e.id) || undoes(id, i, -1)) return;
          const gain = over.reduce((a, m) => a + share(e.id, m), 0);
          // aucun muscle principal (même en soutien) ne passe sous sa fourchette
          const hole = MAIN_MUSCLES.some(m => share(e.id, m) > 0 && (t[m] || 0) - share(e.id, m) * count[id] < lo);
          const rank = gain + (floors[id][i] === 2 ? 0.25 : 0);
          if (gain > 0 && !hole && (!best || rank > best.rank)) best = { id, i, gain, rank, d: -1 };
        });
      }
      if (!best) return;
      sets[best.id][best.i] += best.d;
      recent.push(best); if (recent.length > 8) recent.shift();
    }
  };
  adjust();
  // un muscle encore sous sa fourchette : une isolation en plus, dans la séance la plus courte qui travaille son groupe
  const allowed = ALLOWED[equipment] || null, zones = sensitiveZones();
  for (const m of MAIN_MUSCLES) {
    const t = total();
    if ((t[m] || 0) >= lo) continue;
    const g = GROUP_OF_MUSCLE[m];
    const host = Object.keys(progs).filter(id => editable(id) && progs[id].exercises.some(e => share(e.id, m) === 1) && estimateMinutes({ exercises: items(id) }) < limit - 8)
      .sort((a, b) => estimateMinutes({ exercises: items(a) }) - estimateMinutes({ exercises: items(b) }))[0];
    if (!host) continue;
    const inWeek = new Set(Object.values(progs).flatMap(p => p.exercises.map(e => e.id)));
    const cands = Object.keys(EXERCISES).filter(id => !EXERCISES[id].custom && isStrength(id) && !inWeek.has(id) && (!allowed || allowed.includes(EXERCISES[id].equip))
      && share(id, m) === 1 && !(moveOf(id).mus?.p || []).some(x => x !== m && MAIN_MUSCLES.includes(x) && (t[x] || 0) >= hi));
    const pick = chooseExercises({ [g]: cands }, { count: 1, goal, zones, rand: () => 0.5 }).ids[0];
    if (!pick) continue;
    const ex = EXERCISES[pick], need = Math.min(4, Math.max(2, Math.ceil((lo - (t[m] || 0)) / count[host])));
    progs[host].exercises.push({ id: pick, sets: need, reps: ex.type === "time" ? [30, 45] : G.accReps, weight: ex.type === "load" ? state.lifts?.[pick]?.weight || 0 : 0,
      rest: G.accRest + 15, rpe: G.rpe, added: m, whyBio: `${ex.name} : ${MUSCLE_LABEL[m] || m} sous ta cible de la semaine, une isolation en plus.` });
    sets[host].push(need); floors[host].push(2);
  }
  adjust();
  const val = Object.fromEntries(Object.keys(progs).map(id => [id, { sets: sets[id], add: progs[id].exercises.slice(base[id]).map((e, k) => ({ ...e, sets: sets[id][base[id] + k] })) }]));
  volMemo = { key, val };
  return val;
}
const MUSCLE_LABEL = { pecs: "pectoraux", lats: "dos", delts: "épaules", quads: "quadriceps", hams: "ischios", glutes: "fessiers" };

export function estimateMinutes(program) {
  const sec = program.exercises.reduce((a, e) => a + e.sets * (e.rest + (e.reps[1] > 20 ? e.reps[1] : 40)), 0);
  return Math.max(10, Math.round(sec / 60 / 5) * 5);
}

/* ---------- Génération automatique d'une séance ---------- */

// Groupes proposés à l'utilisateur → muscles de la bibliothèque.
export const GROUPS = {
  pecs: { name: "Pecs", muscles: ["Pectoraux"] },
  dos: { name: "Dos", muscles: ["Dos", "Lombaires"] },
  epaules: { name: "Épaules", muscles: ["Épaules", "Trapèzes"] },
  biceps: { name: "Biceps", muscles: ["Biceps", "Avant-bras"] },
  triceps: { name: "Triceps", muscles: ["Triceps"] },
  jambes: { name: "Jambes", muscles: ["Quadriceps", "Ischios", "Chaîne post.", "Mollets"] },
  fessiers: { name: "Fessiers", muscles: ["Fessiers", "Ischios"] },
  abdos: { name: "Abdos", muscles: ["Abdos"] },
  cardio: { name: "Cardio", muscles: ["Cardio"] },
  mobilite: { name: "Mobilité", muscles: ["Mobilité"] },
};
// Raccourcis
export const GROUP_SETS = {
  bras: ["biceps", "triceps"], haut: ["pecs", "dos", "epaules", "biceps", "triceps"], bas: ["jambes", "fessiers"],
  push: ["pecs", "epaules", "triceps"], pull: ["dos", "biceps"], full: ["jambes", "pecs", "dos", "epaules", "abdos"],
};

const ALLOWED = { gym: null, db: ["db", "bw", "band", "kb"], home: ["bw", "band"] };

// Une séance générée (Créer, coach local, rattrapage) : chaque exercice est choisi comme le ferait un kinésiologue
// (js/kinesio.js : fonctions du muscle couvertes, pas de doublon, gros mouvements libres d'abord, objectif, matériel,
// récupération, muscles en retard, zones sensibles), et dit pourquoi en une phrase (whyBio)
export function generateSession({ groups = ["full"], minutes = 45, equipment = state.profile.equipment, goal = state.profile.goal, name, rand = Math.random } = {}) {
  const keys = [...new Set(groups.flatMap(g => GROUP_SETS[g] || [g]).filter(g => GROUPS[g]))];
  if (!keys.length) keys.push(...GROUP_SETS.full);
  const allowed = ALLOWED[equipment] || null;
  const g = GOALS[goal] || GOALS.muscle;
  const onlyCardio = keys.every(k => k === "cardio" || k === "mobilite");
  const count = Math.max(3, Math.min(9, Math.round(minutes / (onlyCardio ? 5 : 7))));
  // candidats par groupe, dans l'ordre de la bibliothèque (exercices de base d'abord)
  const pools = Object.fromEntries(keys.map(k => [k, Object.entries(EXERCISES)
    .filter(([id, e]) => !e.custom && GROUPS[k].muscles.includes(e.muscle) && (!allowed || allowed.includes(e.equip)) && (!SLOTS[k] || isStrength(id)))
    .map(([id]) => id)]));
  // combien d'exercices par groupe : chacun son tour
  const quota = Object.fromEntries(keys.map(k => [k, 0]));
  for (let r = 0, n = 0; n < count && r < 9; r++) for (const k of keys) { if (n < count && quota[k] < pools[k].length) { quota[k]++; n++; } }
  // musculation : le choix raisonné ; cardio et mobilité : un peu de variété parmi les premiers
  const sessions = state.sessions || [];
  const strong = Object.fromEntries(keys.filter(k => SLOTS[k] && quota[k]).map(k => [k, pools[k]]));
  const nStrong = keys.filter(k => SLOTS[k]).reduce((a, k) => a + quota[k], 0);
  const bal = balanceOf(sessions);
  const choice = nStrong ? chooseExercises(strong, { count: nStrong, goal, rec: recovery(sessions), low: bal.enough ? bal.low : [], zones: sensitiveZones(), rand }) : { ids: [], why: {} };
  const picked = [...choice.ids];
  for (const k of keys.filter(k => !SLOTS[k])) {
    for (let i = 0; i < quota[k]; i++) {
      const left = pools[k].filter(id => !picked.includes(id));
      if (left.length) picked.push(left[Math.floor(rand() * Math.min(i === 0 ? 2 : 3, left.length))]);
    }
  }
  const exercises = picked.map((id, i) => {
    const e = EXERCISES[id];
    const last = state.lifts[id];
    const whyBio = choice.why[id] ? whyPick(id, choice.why[id]) : "";
    if (e.type === "time") {
      const mob = e.muscle === "Mobilité", machine = e.equip === "machine";
      return { id, sets: machine ? 1 : mob ? 2 : 3, reps: machine ? [300, 600] : mob ? [40, 60] : [30, 45], weight: 0, rest: mob ? 10 : machine ? 30 : 45, rpe: mob ? 5 : 7, ...(whyBio ? { whyBio } : {}) };
    }
    const main = i < 2 && e.type === "load";
    const defW = { machine: 20, cable: 10, bar: 20, smith: 20, db: 10, kb: 12 }[e.equip] || 0;
    return {
      id, sets: main ? 4 : 3, reps: main ? g.mainReps : g.accReps,
      weight: e.type === "load" ? last?.weight || defW : 0,
      rest: main ? g.mainRest : g.accRest + 15, rpe: g.rpe, ...(whyBio ? { whyBio } : {}),
    };
  });
  // temps court : superséries agoniste / antagoniste (curl + extension triceps, développé + tirage)
  const final = minutes <= 30 ? antagonistPairs(exercises) : exercises;
  const isFull = groups.includes("full") || keys.length > 3;
  const label = name || `${isFull ? "Full body" : keys.map(k => GROUPS[k].name).join(" & ")} · ${minutes} min`;
  return { name: label.slice(0, 40), tag: `${keys.map(k => GROUPS[k].name).join(" · ")} · générée`, exercises: final };
}

/* ---------- Cycles de 7 semaines : Volume, Force, Pic, puis une semaine allégée ---------- */
// Périodisation : trois blocs de 2 semaines, puis la récupération. La fourchette de reps et le ressenti visé suivent le
// bloc ; la double progression (engine.js) fait monter les charges quand la fourchette descend (Volume → Force → Pic).
export const BLOCKS = {
  volume: { name: "Volume", text: "Plus de répétitions, avec un peu de marge : on construit la base." },
  force: { name: "Force", text: "La fourchette de ton objectif, avec des charges qui montent." },
  pic: { name: "Pic", text: "Moins de répétitions, plus lourd : tu vas chercher tes records." },
  deload: { name: "Récupération", text: "Charges et volume réduits : le corps encaisse le cycle pour repartir plus fort." },
};
export const blockAt = pos => (pos >= 7 ? "deload" : pos >= 5 ? "pic" : pos >= 3 ? "force" : "volume");
// Cibles d'un bloc pour un objectif : fourchettes des mouvements principaux et des accessoires, ressenti, repos
export function blockTargets(goal = state.profile.goal, block = null) {
  const g = GOALS[goal] || GOALS.muscle, [lo, hi] = g.mainReps, mid = Math.round((lo + hi) / 2), [alo, ahi] = g.accReps;
  if (block === "volume") return { main: [mid, hi + 2], acc: [Math.min(20, alo + 2), Math.min(20, ahi + 2)], rpe: g.rpe - 0.5, mainRest: g.mainRest };
  if (block === "pic") return { main: [Math.max(3, lo - 2), mid], acc: [alo, ahi], rpe: g.rpe + 0.5, mainRest: g.mainRest + 30 };
  return { main: [lo, hi], acc: [alo, ahi], rpe: g.rpe, mainRest: g.mainRest };
}
export function cycleInfo(now = Date.now()) {
  if (!state.cycleStart || state.profile.deload === false) return { week: 0, deload: false, next: null, block: null };
  const week = Math.floor((now - state.cycleStart) / (7 * 864e5)) + 1;
  const pos = ((week - 1) % 7) + 1; // 1..7, la 7e est allégée
  return { week, pos, deload: pos === 7, next: pos === 7 ? 0 : 7 - pos, block: blockAt(pos) };
}

// Séances de musculation / cardio (pas les étirements) : on propose l'échauffement et le retour au calme.
const LIGHT = new Set(["mobility", "stretch", "care"]);
export const isWorkout = p => !!p && !p.free && !LIGHT.has(p.cat) && !p.simple;

// Échauffement adapté aux muscles de la séance.
const UPPER = new Set(["Pectoraux", "Dos", "Épaules", "Trapèzes", "Biceps", "Triceps", "Avant-bras"]);
const LOWER = new Set(["Quadriceps", "Ischios", "Fessiers", "Mollets", "Lombaires", "Chaîne post."]);
export function warmupFor(p) {
  const ms = (p?.exercises || []).map(e => EXERCISES[e.id]?.muscle).filter(Boolean);
  const up = ms.filter(m => UPPER.has(m)).length, low = ms.filter(m => LOWER.has(m)).length;
  if (ms.length && up / ms.length >= 0.7) return "warmup_upper";
  if (ms.length && low / ms.length >= 0.7) return "warmup_lower";
  return "warmup_full";
}
// L'échauffement de la séance, avec la mobilité des zones sensibles que le coach connaît (gêne signalée, mémoire) :
// les exercices de la zone passent en tête, avec leur raison
export function warmupProgram(p, id = warmupFor(p)) {
  const base = getProgram(id);
  if (!base) return null;
  const zones = sensitiveZones(), allowed = EQUIP_ALLOWED[state.profile?.equipment] ?? null;
  if (!zones.length) return base;
  const why = z => `${ZONE_LABELS[z]} sensible : on prépare ${ZONE_NAMES[z]} avant de charger.`;
  const items = base.exercises.map(e => ({ ...e })), have = new Set(items.map(e => e.id)), add = [];
  for (const z of zones) for (const k of ZONE_WARMUP[z] || []) {
    const there = items.find(e => e.id === k);
    if (there) { there.whyBio ||= why(z); continue; }
    if (have.has(k) || !EXERCISES[k] || (allowed && !allowed.includes(EXERCISES[k].equip))) continue;
    have.add(k);
    add.push({ id: k, sets: 1, reps: [30, 45], weight: 0, rest: 10, rpe: 5, whyBio: why(z) });
  }
  return { ...base, exercises: [...add, ...items], zones };
}
