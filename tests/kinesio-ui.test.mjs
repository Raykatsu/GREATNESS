// Kinésiologie à l'écran (js/kinesio-ui.js) : fiche d'un muscle reliée aux données de l'utilisateur, mécanique d'un
// exercice dans sa démo, chapitres « Comprendre le mouvement » et « Programmer l'entraînement », recherche du Manuel
// (muscles et notions), exemples de semaines tirés des vrais programmes.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { state } from "../js/store.js";
import { ACTIONS, PLANES } from "../js/kinesio.js";
import { muscleFiche, exerciseFiche, chapterMoves, chapterProgram, kinesioSearch, weekExamples, youProgram, splitName, VAR_KEYS } from "../js/kinesio-ui.js";

const day = 864e5;
const sess = (daysAgo, sets) => ({ id: `s${daysAgo}`, date: Date.now() - daysAgo * day, sets: sets.flatMap(([exId, n]) => Array.from({ length: n }, () => ({ exId, weight: 60, reps: 8, rpe: 8 }))), prs: [] });

test("fiche d'un muscle : origine, insertion, portions avec leur exercice, et toi cette semaine", () => {
  state.sessions = [sess(1, [["bench", 4], ["incline_db", 3]]), sess(4, [["db_bench", 4]])];
  state.profile.experience = "intermediaire";
  const html = muscleFiche("pecs");
  for (const t of ["Origine", "Insertion", "Faisceau claviculaire", "Faisceau sterno-costal", 'data-demo="incline"', 'data-demo="bench"', "Toi cette semaine"]) assert.ok(html.includes(t), t);
  assert.match(html, /11 séries effectives, sous ta cible \(12-16\) ; travaillé 2 fois/);
  state.sessions = [];
});

test("mécanique d'un exercice : concentrique, excentrique, plan, profil, stabilité, portion visée", () => {
  const c = exerciseFiche("curl");
  // les mots savants viennent avec leur traduction (« Effort (concentrique) », « Plan sagittal : mouvement d'avant en arrière »)
  assert.match(c, /Coude<\/b>\s*<span><i class="kin-ph con">Effort \(concentrique\)<\/i>Flexion<\/span>/);
  assert.match(c, /Retour freiné \(excentrique\)<\/i>Extension/);
  assert.match(c, /Plan sagittal : mouvement d(&#39;|')avant en arrière/);
  assert.doesNotMatch(exerciseFiche("plank"), /\([^)]*\(/, "pas de parenthèses imbriquées");
  assert.match(c, /data-kin-muscle="biceps"/);
  const i = exerciseFiche("incline");
  assert.match(i, /Vise le haut des pecs \(faisceau claviculaire\), que le couché touche peu/);
  assert.match(exerciseFiche("lat_pull"), /Vise le grand dorsal, côté largeur \(largeur du dos\)/);
  assert.match(i, /Polyarticulaire/);
  assert.equal(exerciseFiche("cat_cow"), "", "pas de mécanique pour un étirement");
});

test("chapitres : chaque notion avec sa démo, les cinq variables reliées à tes données, des semaines de 2 à 6 jours", () => {
  const m = chapterMoves();
  for (const a of Object.values(ACTIONS)) { assert.ok(m.includes(a.name), a.name); assert.ok(m.includes(`data-demo="${a.ex}"`), a.ex); }
  for (const p of Object.values(PLANES)) assert.ok(m.includes(p.name));
  state.sessions = [sess(2, [["squat", 4], ["bench", 4]])];
  state.lifts = { bench: { weight: 80, reps: 8, best: 100, date: Date.now() } };
  const p = chapterProgram();
  assert.equal(VAR_KEYS.length, 6);
  for (const k of VAR_KEYS) assert.ok(p.includes(`id="kin-v-${k}"`), k);
  assert.match(p, /80 kg ≈ 80 % de ton 1RM estimé \(100 kg\), zone force/);
  assert.ok((p.match(/Toi :/g) || []).length === 6);
  const w = weekExamples("gym");
  assert.deepEqual(w.map(x => x.days), [2, 3, 4, 5, 6]);
  assert.ok(w.every(x => x.plan.length === x.days && x.split));
  assert.equal(splitName(["upper", "lower", "upper_b", "lower_b"]), "Haut / bas ×2");
  assert.equal(splitName(["push", "pull", "legs", "push_b", "pull_b", "legs_b"]), "PPL ×2");
  assert.match(youProgram().volume, /Pectoraux 4/);
  state.sessions = []; state.lifts = {};
});

test("recherche du Manuel : muscles et notions", () => {
  const k = (q, kind, key) => kinesioSearch(q).some(h => h.kind === kind && (h.key === key || h.anchor === key));
  assert.ok(k("clavicule", "muscle", "pecs"));
  assert.ok(k("soléaire", "muscle", "calves"));
  assert.ok(k("flexion plantaire", "chapter", "kin-a-plantarflexion"));
  assert.ok(k("sagittal", "chapter", "kin-p-sagittal"));
  assert.ok(k("excentrique", "chapter", "kin-c-contr"));
  assert.ok(k("délestage", "chapter", "kin-v-deload"));
  assert.ok(k("split", "chapter", "kin-c-splits"));
  assert.deepEqual(kinesioSearch("zz"), []);
});
