// Construire la semaine comme un kinésiologue (planner.js, weekadapt.js) : dès 3 jours, chaque muscle principal travaille
// au moins 2 fois ; le volume de chaque muscle principal vise la fourchette du niveau (sous la fourchette : une série ou
// une isolation de plus ; au-dessus : des séries en moins, les isolations d'abord, jusqu'au plancher) ; un compte qui a
// l'ancienne semaine se voit proposer la nouvelle (Appliquer, Annuler), un plan réglé à la main est gardé ; semaine
// allégée plus tôt sur plusieurs signaux ; superséries quand le temps est court ; charge bloquée à la maison ;
// techniques d'intensité réservées ; charge vérifiée avec le 1RM estimé.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { generateWeekPlan, weekLoad, volumePlan, weekSessions, planStatus, estimateMinutes, generateSession, adaptOf } from "../js/planner.js";
import { setUser, state, getProgram } from "../js/store.js";
import { MAIN_MUSCLES, volumeTarget, techniqueFor, intensityCheck, antagonistPairs, BLOCKED_TIP, isStrength } from "../js/kinesio.js";
import { proposals, apply, dismiss } from "../js/weekadapt.js";
import { progressionOf } from "../js/engine.js";
import { moveOf } from "../js/moves.js";

const MIN = { debutant: 45, intermediaire: 60, avance: 75 };
const setup = (days, equipment, experience, extra = {}) => {
  setUser(`wk-${days}-${equipment}-${experience}-${Math.random()}`, { profile: { days, equipment, experience, goal: "muscle", minutes: MIN[experience], deload: false, ...extra } });
  state.weekPlan = generateWeekPlan();
};

test("dès 3 jours, chaque muscle principal travaille au moins 2 fois par semaine (salle, haltères, maison)", () => {
  for (const equipment of ["gym", "db", "home"]) for (const experience of ["debutant", "intermediaire", "avance"]) for (const days of [3, 4, 5, 6]) {
    setup(days, equipment, experience);
    const { freq } = weekLoad(state.weekPlan);
    for (const m of MAIN_MUSCLES) assert.ok((freq[m] || 0) >= 2, `${equipment} ${experience} ${days} j : ${m} ${freq[m] || 0} fois`);
  }
  // 3 jours en salle : full body pour débuter, haut / bas / full ensuite (plus de push / pull / legs)
  setup(3, "gym", "debutant");
  assert.deepEqual(Object.values(state.weekPlan).filter(id => id !== "mobility"), ["full_a", "full_b", "full_a"]);
  setup(3, "gym", "intermediaire");
  assert.deepEqual(Object.values(state.weekPlan).filter(id => id !== "mobility"), ["upper", "lower_b", "full_b"]);
});

test("volume : chaque muscle principal dans la fourchette de son niveau, sinon le programme est au bout de ce qu'il peut", () => {
  const share = (id, m) => { const mus = moveOf(id).mus || {}; return (mus.p || []).includes(m) ? 1 : (mus.s || []).includes(m) ? 0.5 : 0; };
  for (const equipment of ["gym", "db"]) for (const experience of ["debutant", "intermediaire", "avance"]) for (const days of [3, 4, 5, 6]) {
    setup(days, equipment, experience);
    const [lo, hi] = volumeTarget(experience), { sets } = weekLoad(state.weekPlan), ses = weekSessions(state.weekPlan), count = {};
    ses.forEach(s => (count[s.program.id] = (count[s.program.id] || 0) + 1));
    // aucune séance au-delà de sa durée + 15 min
    for (const s of ses) assert.ok(estimateMinutes(s.program) <= MIN[experience] + 15, `${equipment} ${experience} ${days} j : ${s.program.id} ${estimateMinutes(s.program)} min`);
    for (const m of MAIN_MUSCLES) {
      const n = sets[m] || 0, where = `${equipment} ${experience} ${days} j : ${m} ${n} (${lo}-${hi})`;
      // sous la fourchette : jamais de plus d'une série
      assert.ok(n >= lo - 1, where);
      // au-dessus : seulement là où retirer une série ferait manquer un autre muscle principal, ou au plancher (3 séries
      // pour les 2 mouvements principaux d'une séance, 2 ailleurs)
      if (n > hi) for (const s of ses) {
        if (s.program.cat === "custom" || s.program.cat === "cardio") continue;
        let k = 0;
        for (const e of s.program.exercises) {
          const main = k < 2 && e.weight > 0 && (k++, true);
          if (share(e.id, m) !== 1 || e.added || !isStrength(e.id)) continue;
          const hole = MAIN_MUSCLES.some(x => x !== m && share(e.id, x) > 0 && (sets[x] || 0) - share(e.id, x) * count[s.program.id] < lo);
          assert.ok(e.sets <= (main ? 3 : 2) || hole, `${where} : ${e.id} ${e.sets} séries`);
        }
      }
    }
  }
  // un cas courant, dans la fourchette pour tous les muscles qui ne sont pas surtout sollicités en soutien
  setup(4, "gym", "intermediaire");
  const { sets } = weekLoad(state.weekPlan);
  for (const m of ["pecs", "lats", "quads", "hams", "glutes"]) assert.ok(sets[m] >= 12 && sets[m] <= 16, `${m} ${sets[m]}`);
  // séances perso : jamais réécrites
  state.customPrograms = [{ id: "c9", name: "Ma séance", cat: "custom", exercises: [{ id: "bench", sets: 9, reps: [8, 10], weight: 60, rest: 90, rpe: 8 }] }];
  state.weekPlan = { ...state.weekPlan, 2: "c9" };
  assert.equal(volumePlan(state.weekPlan).c9.sets[0], 9);
});

test("compte existant : la nouvelle semaine proposée (Appliquer puis Annuler), un plan réglé à la main gardé", () => {
  setup(3, "gym", "intermediaire");
  state.weekPlan = generateWeekPlan({ legacy: true });
  assert.deepEqual(Object.values(state.weekPlan).filter(id => id !== "mobility"), ["push", "pull", "legs"]);
  assert.equal(planStatus().kind, "legacy");
  const p = proposals().find(x => x.kind === "replan");
  assert.ok(p, "proposé");
  apply(p);
  assert.equal(planStatus().kind, "current");
  const undo = proposals().find(x => x.kind === "replanned");
  assert.ok(undo, "« Annuler » proposé juste après");
  apply(undo);
  assert.deepEqual(Object.values(state.weekPlan).filter(id => id !== "mobility"), ["push", "pull", "legs"]);
  assert.ok(!proposals().some(x => x.kind === "replan"), "refusé : plus proposé tant que le profil ne change pas");
  // « Garder le mien »
  setup(3, "gym", "avance");
  state.weekPlan = generateWeekPlan({ legacy: true });
  dismiss(proposals().find(x => x.kind === "replan"));
  assert.ok(!proposals().some(x => x.kind === "replan"));
  // jours réglés à la main : gardés, rien n'est proposé
  setup(3, "gym", "intermediaire");
  state.weekPlan = { 0: "push", 2: "legs", 5: "arms", 6: "mobility" };
  assert.equal(planStatus().kind, "manual");
  assert.ok(!proposals().some(x => x.kind === "replan"));
});

test("semaine allégée plus tôt quand plusieurs signaux s'accumulent ; la séance suit", () => {
  setup(4, "gym", "intermediaire");
  const now = Date.now(), day = 864e5;
  // plateaux sur deux exercices et forme basse aux trois dernières séances
  const sess = (d, exId, w, reps, rd) => ({ id: `s${d}${exId}`, date: now - d * day, programId: "upper", sets: [{ exId, weight: w, reps, rpe: 9 }], readiness: rd, prs: [] });
  const low = { sleep: 2, energy: 2, soreness: 4 };
  state.sessions = [];
  for (const [k, d] of [[0, 20], [1, 15], [2, 10], [3, 5]]) {
    state.sessions.push(sess(d, "bench", 80, 8, low), sess(d + 0.5, "row", 70, 8, low));
  }
  state.lifts = { bench: { weight: 80, reps: 8, best: 101, date: now - 5 * day }, row: { weight: 70, reps: 8, best: 88, date: now - 5 * day } };
  const p = proposals().find(x => x.kind === "deload");
  assert.ok(p, `proposée : ${proposals().map(x => x.kind)}`);
  assert.ok(p.reasons.length >= 2 && p.reasons.some(r => /stagnent/.test(r)) && p.reasons.some(r => /forme basse/.test(r)));
  apply(p);
  assert.equal(adaptOf().deload, true);
  assert.ok(!proposals().some(x => x.kind === "deload"));
  state.sessions = []; state.lifts = {};
});

test("temps court : superséries agoniste / antagoniste ; charge bloquée à la maison ; techniques réservées ; intensité vérifiée", () => {
  const pairs = antagonistPairs([{ id: "curl", sets: 3 }, { id: "bench", sets: 3 }, { id: "pushdown", sets: 3 }, { id: "row", sets: 3 }]);
  const tag = id => pairs.find(e => e.id === id).ss;
  assert.ok(tag("curl") && tag("curl") === tag("pushdown"), "curl + extension triceps");
  assert.ok(tag("bench") && tag("bench") === tag("row"), "développé + tirage");
  setUser("short", { profile: { equipment: "gym", goal: "muscle", minutes: 30 } });
  const s = generateSession({ groups: ["bras"], minutes: 25, rand: () => 0.3 });
  assert.ok(s.exercises.some(e => e.ss), "séance courte : en superséries");
  // charge bloquée : haltères à la maison, deux séances en haut de la fourchette à la même charge
  setUser("home", { profile: { equipment: "db", goal: "muscle" } });
  const now = Date.now();
  state.sessions = [10, 3].map(d => ({ id: `h${d}`, date: now - d * 864e5, sets: [{ exId: "db_press", weight: 16, reps: 12, rpe: 8 }], prs: [] }));
  state.lifts = { db_press: { weight: 16, reps: 12, best: 22.4, rpe: 8, date: now - 3 * 864e5 } };
  const pr = progressionOf({ id: "db_press", reps: [8, 12], weight: 16 });
  assert.equal(pr.weight, 16); assert.equal(pr.why, BLOCKED_TIP); assert.ok(pr.blocked);
  state.sessions = []; state.lifts = {};
  // rest-pause, dégressives, tempo : intermédiaire et avancé, isolations ou machines, jamais les gros mouvements
  assert.equal(techniqueFor("pushdown", "debutant"), null);
  assert.ok(techniqueFor("pushdown", "intermediaire"));
  assert.ok(techniqueFor("leg_ext", "avance"));
  for (const id of ["squat", "bench", "deadlift", "row"]) assert.equal(techniqueFor(id, "avance"), null, id);
  // la charge vérifiée avec le 1RM estimé, sans remplacer le ressenti
  const c = intensityCheck(75, 100, 8);
  assert.equal(c.pct, 75); assert.equal(c.zone, "hypertrophie"); assert.ok(c.ok);
  assert.equal(intensityCheck(85, 100, 3).zone, "force");
  assert.match(intensityCheck(90, 100, 10).text, /lourd pour 10 reps : ton ressenti décidera/);
});
