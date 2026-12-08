// Les IA raisonnent comme le moteur local (js/kinesio.js) : la même règle dans leurs consignes (ai.js, brain.js, fonction
// « coach » sur Supabase), le même résumé de kinésiologie dans leurs données (zones sensibles, fréquence et séries par
// muscle, bloc, fonctions du jour), la raison de l'exercice dans la décision locale envoyée après chaque série, et leurs
// séances (aiact) passent par les mêmes fonctions de choix : zone sensible ménagée, doublons retirés, ordre de la séance.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { EXERCISES } = await import("../js/data.js");
const { setUser, state } = await import("../js/store.js");
const { Session } = await import("../js/engine.js");
const { AI_RULE, signature, stressOn, orderRank, isStrength, fnName } = await import("../js/kinesio.js");
const { kinesioContext } = await import("../js/kinesio-ui.js");
const { athleteContext, llmMessages, onlineMessages } = await import("../js/brain.js");
const { SYSTEM_FR } = await import("../js/ai.js");
const { applyAction, actionsGuide } = await import("../js/aiact.js");

const RULE = "Quand tu choisis, remplaces ou retires un exercice, justifie-le en une phrase par la fonction du muscle (action articulaire, plan, position) et respecte les zones sensibles.";
const user = (name, data = {}) => setUser(name, { profile: { goal: "muscle", days: 3, bodyweight: 80, equipment: "gym", experience: "intermediaire" }, ...data });
const shoulder = () => [{ id: "m1", text: "Épaule fragile : prudence sur les développés", source: "user", date: Date.now() }];
const names = list => list.map(e => EXERCISES[e.id].name);

test("la même règle dans les consignes de toutes les IA", () => {
  user("aik1");
  assert.equal(AI_RULE, RULE);
  assert.ok(SYSTEM_FR().includes(RULE), "Claude (clé perso)");
  assert.ok(llmMessages([], "Remplace le squat")[0].content.includes(RULE), "modèle local");
  // l'IA en ligne la reçoit par la fonction Supabase (GUARD), en français comme en anglais
  const src = readFileSync(new URL("../supabase/functions/coach/index.ts", import.meta.url), "utf8");
  const guard = src.match(/const GUARD = `([\s\S]*?)`;/)[1];
  assert.ok(guard.includes(RULE), "GUARD");
  assert.match(src, /const GUARD_EN = GUARD\.replace\("Réponds toujours en français, en tutoyant\.",/);
  assert.ok(!onlineMessages([], "Salut").system.includes(RULE), "pas en double avec GUARD");
  // la consigne des actions : la raison de chaque exercice et les règles appliquées par l'app
  const g = actionsGuide("Crée-moi une séance");
  assert.match(g, /"why"/); assert.match(g, /zone sensible/); assert.match(g, /doublon/);
});

test("le résumé de kinésiologie dans les données des IA : zones, semaine, bloc, fonctions du jour", () => {
  user("aik2", { memory: shoulder() });
  state.weekPlan = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, "push"]));
  const lines = kinesioContext();
  assert.match(lines[0], /^Zones sensibles : épaule ; choisis les variantes qui les ménagent\.$/);
  assert.ok(lines.some(l => /^Chaque muscle principal par semaine : pectoraux \d+ fois/.test(l)), lines.join("\n"));
  assert.ok(lines.some(l => /^Séries par muscle : /.test(l)));
  assert.ok(lines.some(l => /cycle|semaine plus légère/.test(l)));
  assert.match(lines.at(-1), /^Séance du jour \(Push\), fonctions couvertes : les pecs : poussée à plat/);
  for (const l of lines) assert.doesNotMatch(l, /undefined|NaN|null|\|/);
  const ctx = athleteContext();
  assert.match(ctx, /Repères de kinésiologie de l'app \(ceux du moteur local, à suivre\) :\n- Zones sensibles : épaule/);
  assert.match(athleteContext({ full: true }), /Séance du jour \(Push\)/);
  // phrase juste quel que soit le nombre de muscles au-dessus du repère
  for (const l of lines) assert.doesNotMatch(l, /dépasse : il aide|Épaules dépasse/);
});

test("après une série, la décision locale dit pourquoi cet exercice et cette charge", () => {
  user("aik3", { memory: shoulder() });
  const s = new Session({ id: "push", name: "Push", cat: "gym", exercises: [{ id: "bench", sets: 3, reps: [8, 10], weight: 60, rest: 120, rpe: 8 }] }, { sleep: 4, energy: 4, soreness: 2 });
  const { rest } = s.logSet({ reps: 9, rpe: 8, weight: s.current.weight });
  const d = s.localDecision(rest);
  assert.equal(d.exercice, "Développé couché");
  assert.match(d.pourquoi_exercice, /pecs/);
  assert.equal(d.fonction, "poussée à plat");
  assert.deepEqual(d.zones_sensibles, ["Épaule"]);
  assert.ok(d.pourquoi_charge, "pourquoi cette charge");
  assert.equal(typeof d.prochaine_charge_kg, "number");
  assert.equal(s.snapshot().exercices[0].fonction, "poussée à plat");
});

test("séance créée par l'IA : zone sensible ménagée, doublons retirés, rangée, raisons gardées", () => {
  user("aik4", { memory: shoulder() });
  const r = applyAction({ type: "create_program", name: "Push IA", exercises: [
    { name: "Crunch", sets: 3, reps: "15" },
    { name: "Élévations latérales", sets: 3, reps: "12-15", why: "abduction de l'épaule dans le plan frontal : le deltoïde moyen" },
    { name: "Développé militaire", sets: 4, reps: "6-8" },
    { name: "Développé couché", sets: 4, reps: "6-8" },
    { name: "Développé couché", sets: 3, reps: "8-10" },
  ] });
  assert.ok(r.ok, r.text);
  const ex = state.customPrograms.at(-1).exercises, ids = ex.map(e => e.id);
  // aucun exercice qui charge beaucoup l'épaule, chacun remplacé par sa variante qui la ménage, avec sa raison
  for (const id of ids) assert.ok(stressOn(id, "shoulder") < 2, `${id} charge l'épaule`);
  const spared = ex.filter(e => /^Épaule sensible : /.test(e.whyBio || ""));
  assert.ok(spared.length >= 1, JSON.stringify(ex));
  assert.match(r.text, /\(épaule sensible\)/);
  // un seul exemplaire de chaque fonction et position
  assert.equal(new Set(ids.map(signature)).size, ids.length, names(ex).join(", "));
  assert.match(r.text, /en double, retiré|même fonction et même position/);
  // l'ordre du moteur local : gros mouvements d'abord, abdos à la fin
  const ranks = ids.map(orderRank);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), names(ex).join(", "));
  assert.equal(EXERCISES[ids.at(-1)].muscle && ids.at(-1), "crunch");
  assert.match(r.text, /rangés : gros mouvements d'abord/);
  // la raison de l'IA suit son exercice
  assert.equal(ex.find(e => e.id === "lateral").whyBio, "abduction de l'épaule dans le plan frontal : le deltoïde moyen");
});

test("séance modifiée par l'IA : remplaçant choisi par le moteur, ajout à sa place, sans toucher au reste", () => {
  user("aik5");
  // sans cible : le meilleur remplaçant (même fonction), avec ce qu'il garde et change
  let r = applyAction({ type: "edit_program", program: "Push", replace: [{ from: "Développé couché" }] });
  assert.ok(r.ok, r.text);
  let prog = state.customPrograms.at(-1);
  const alt = prog.exercises[0];
  assert.notEqual(alt.id, "bench");
  assert.equal(fnName(alt.id), "poussée à plat");
  assert.match(alt.whyBio, /^Remplace Développé couché : /);
  // la raison donnée par l'IA prime
  r = applyAction({ type: "edit_program", program: prog.name, replace: [{ from: EXERCISES[alt.id].name, to: "Développé couché", why: "retour à la barre : poussée à plat, la plus lourde" }] });
  prog = state.customPrograms.find(p => p.id === prog.id);
  assert.equal(prog.exercises[0].id, "bench");
  assert.equal(prog.exercises[0].whyBio, "retour à la barre : poussée à plat, la plus lourde");
  // ajout : un gros mouvement passe avant les isolations, les abdos à la fin ; l'ordre de tes exercices ne bouge pas
  const before = prog.exercises.map(e => e.id);
  r = applyAction({ type: "edit_program", program: prog.name, add: [{ name: "Crunch", sets: 2, reps: "15" }, { name: "Squat", sets: 3, reps: "5" }] });
  prog = state.customPrograms.find(p => p.id === prog.id);
  const after = prog.exercises.map(e => e.id);
  assert.deepEqual(after.filter(id => before.includes(id)), before);
  assert.equal(after.at(-1), "crunch");
  const sq = after.indexOf("squat"), firstIso = after.findIndex(id => isStrength(id) && orderRank(id) > orderRank("squat"));
  assert.ok(sq >= 0 && sq <= firstIso, after.join(", "));
  // remplacer par un exercice déjà dans la séance : le plus proche par la fonction, sans doublon
  const inSession = prog.exercises.find(e => e.id !== "bench" && fnName(e.id))?.id;
  r = applyAction({ type: "edit_program", program: prog.name, replace: [{ from: "Développé couché", to: EXERCISES[inSession].name }] });
  prog = state.customPrograms.find(p => p.id === prog.id);
  assert.match(r.text, /déjà dans la séance : .+, le plus proche par la fonction/);
  assert.ok(!prog.exercises.some(e => e.id === "bench"));
  assert.equal(new Set(prog.exercises.map(e => signature(e.id))).size, prog.exercises.length);
  r = applyAction({ type: "edit_program", program: prog.name, replace: [{ from: EXERCISES[prog.exercises[0].id].name, to: "Développé couché" }] });
  prog = state.customPrograms.find(p => p.id === prog.id);
  // doublon d'un exercice déjà là : pas ajouté, et c'est dit
  r = applyAction({ type: "edit_program", program: prog.name, add: [{ name: "Développé couché", sets: 3, reps: "8" }] });
  assert.equal(r.ok, false);
  assert.match(r.text, /en double, retiré/);
});
