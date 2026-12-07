// Le choix des exercices comme un kinésiologue (js/kinesio.js, planner.generateSession) : dès 2 exercices d'un groupe,
// 2 fonctions couvertes (pecs : à plat + incliné ou écarté ; dos : vertical + horizontal ; jambes : genou + hanche),
// jamais de doublon (même pattern, portion et profil), gros mouvements libres d'abord, la variante qui ménage une zone
// sensible, et chaque exercice dit pourquoi (whyBio).
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { generateSession } from "../js/planner.js";
import { setUser, state } from "../js/store.js";
import { exerciseInfo, signature, chooseExercises, orderExercises, stressOn } from "../js/kinesio.js";

// hasard reproductible
const seeded = seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const fnsOf = (ex, g) => ex.filter(e => exerciseInfo(e.id)?.g === g).map(e => exerciseInfo(e.id).fn);

test("dès 2 exercices d'un groupe, 2 fonctions couvertes ; jamais de doublon (sauf le mouvement principal en force)", () => {
  setUser("ch1", {});
  for (const equipment of ["gym", "db", "home"]) for (const goal of ["force", "muscle", "seche", "forme"]) for (const g of ["pecs", "dos", "jambes"]) {
    for (let seed = 1; seed <= 12; seed++) {
      const s = generateSession({ groups: [g], minutes: 15 + seed * 2, equipment, goal, rand: seeded(seed) });
      const fns = fnsOf(s.exercises, g);
      const where = `${g} ${equipment} ${goal} #${seed} : ${s.exercises.map(e => e.id)}`;
      if (fns.length >= 2) assert.ok(new Set(fns).size >= 2, where);
      const sigs = s.exercises.map(e => signature(e.id));
      const dups = sigs.filter((x, i) => sigs.indexOf(x) !== i);
      if (goal === "force") assert.ok(dups.length <= 1, where);
      else assert.deepEqual(dups, [], where);
    }
  }
  // les fonctions attendues, en salle
  const pecs = fnsOf(generateSession({ groups: ["pecs"], minutes: 15, equipment: "gym", goal: "muscle", rand: seeded(3) }).exercises, "pecs");
  assert.equal(pecs[0], "flat"); assert.ok(["incline", "fly"].includes(pecs[1]), pecs);
  const dos = fnsOf(generateSession({ groups: ["dos"], minutes: 15, equipment: "gym", goal: "muscle", rand: seeded(3) }).exercises, "dos");
  assert.deepEqual([...dos].slice(0, 2).sort(), ["horizontal", "vertical"]);
  const legs = fnsOf(generateSession({ groups: ["jambes"], minutes: 15, equipment: "gym", goal: "muscle", rand: seeded(3) }).exercises, "jambes");
  assert.ok(legs.includes("knee") && (legs.includes("hip") || legs.includes("hams")), legs);
  // bras : une position étirée et une raccourcie
  const arms = generateSession({ groups: ["biceps"], minutes: 15, equipment: "gym", goal: "muscle", rand: seeded(5) }).exercises.map(e => exerciseInfo(e.id).profile);
  assert.ok(arms.includes("stretch") && arms.includes("short"), arms);
});

test("l'ordre : gros mouvements libres d'abord, isolations ensuite, abdos à la fin", () => {
  setUser("ch2", {});
  for (let seed = 1; seed <= 10; seed++) {
    const ids = generateSession({ groups: ["full"], minutes: 60, equipment: "gym", goal: "muscle", rand: seeded(seed) }).exercises.map(e => e.id);
    const rank = id => { const i = exerciseInfo(id); return i.g === "abdos" ? 4 : i.big ? 0 : i.multi ? 1 : 2; };
    const ranks = ids.map(rank);
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), ids.join(","));
  }
  assert.deepEqual(orderExercises(["pushdown", "bench", "plank", "lat_pull"]), ["bench", "lat_pull", "pushdown", "plank"]);
});

test("zone sensible : la variante qui la ménage, et le coach dit pourquoi", () => {
  setUser("ch3", { memory: [{ id: "m1", text: "J'ai mal à l'épaule", at: Date.now() }] });
  for (let seed = 1; seed <= 10; seed++) {
    const s = generateSession({ groups: ["pecs"], minutes: 30, equipment: "gym", goal: "muscle", rand: seeded(seed) });
    assert.ok(s.exercises.every(e => stressOn(e.id, "shoulder") < 2), s.exercises.map(e => e.id).join(","));
    assert.ok(s.exercises.some(e => /^Épaule sensible : .+ plutôt que .+, mêmes pectoraux, .+ l'épaule\.$/.test(e.whyBio)), s.exercises.map(e => e.whyBio).join(" | "));
  }
  setUser("ch4", { memory: [{ id: "m1", text: "Genou fragile", at: Date.now() }] });
  const legs = generateSession({ groups: ["jambes"], minutes: 30, equipment: "gym", goal: "muscle", rand: seeded(2) }).exercises;
  assert.ok(!legs.some(e => ["squat", "hack_squat", "jump_squat"].includes(e.id)), legs.map(e => e.id).join(","));
});

test("chaque exercice choisi dit pourquoi, en une phrase", () => {
  setUser("ch5", {});
  for (const groups of [["full"], ["bras"], ["pecs", "dos"], ["jambes", "fessiers"], ["epaules", "abdos"]]) {
    const s = generateSession({ groups, minutes: 45, equipment: "gym", goal: "muscle", rand: seeded(7) });
    for (const e of s.exercises.filter(x => exerciseInfo(x.id)?.strength)) assert.match(e.whyBio || "", /^.+ : .+\.$/, e.id);
  }
  const s = generateSession({ groups: ["pecs"], minutes: 15, equipment: "gym", goal: "muscle", rand: seeded(3) });
  assert.ok(s.exercises.some(e => e.whyBio === "Développé incliné barre : vise le haut des pecs (faisceau claviculaire), que le couché touche peu." || /haut des pecs/.test(e.whyBio)));
});

test("récupération et retard : un muscle pas remis passe après, un muscle en retard passe devant", () => {
  const rec = { pecs: { ready: 1 }, lats: { ready: 0.2 }, biceps: { ready: 1 }, delts: { ready: 1 }, triceps: { ready: 1 }, traps: { ready: 1 }, lowerback: { ready: 0.2 } };
  const r = chooseExercises({ dos: ["row", "chest_row", "lat_pull", "pullup"] }, { count: 1, rec, rand: () => 0 });
  assert.notEqual(r.ids[0], "row", "bas du dos pas remis : pas de rowing barre");
  const low = chooseExercises({ pecs: ["bench", "pec_deck"] }, { count: 1, low: ["pecs"], rand: () => 0 });
  assert.ok(low.why[low.ids[0]].includes("low"));
  state.memory = [];
});
