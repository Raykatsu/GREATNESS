// Savoir l'expliquer (js/kinesio.js, js/kinesio-ui.js, engine.intro) : chaque exercice a sa raison en une phrase (aperçu,
// séance), le coach la dit (une pique en mode taquin), « Pourquoi ? » donne son rôle dans CETTE séance puis sa fiche, et
// « Pourquoi ce programme ? » résume la semaine en 3 ou 4 lignes. Sans jargon laissé sans traduction.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { PROGRAMS, EXERCISES } = await import("../js/data.js");
const { setUser, state } = await import("../js/store.js");
const { Session } = await import("../js/engine.js");
const { generateWeekPlan, weekLoad } = await import("../js/planner.js");
const { bioOf, bioSpoken, isStrength, fnName, FN_NAME, orderReason } = await import("../js/kinesio.js");
const { whyLines, programWhy, programWhyHtml, exerciseFiche } = await import("../js/kinesio-ui.js");
const { quip } = await import("../js/banter.js");

const oneSentence = s => !/[.!?]\s+\p{Lu}/u.test(s) && /[.!?]$/.test(s);
const clean = s => !/undefined|NaN|null|\|/.test(s) && !/\([^)]*\(/.test(s);

test("chaque exercice des programmes de l'app a sa raison, en une phrase", () => {
  setUser("why1", {});
  let n = 0;
  for (const p of PROGRAMS.filter(p => !p.simple)) for (const e of p.exercises) {
    if (!isStrength(e.id)) continue;
    const b = bioOf(e.id, e.whyBio);
    assert.ok(b && oneSentence(b) && clean(b), `${p.id} ${e.id} : « ${b} »`);
    n++;
  }
  assert.ok(n > 100, `${n} exercices`);
  for (const id of Object.keys(EXERCISES).filter(isStrength)) {
    assert.ok(fnName(id), `fonction nommée : ${id}`);
    assert.ok(orderReason(id), `place expliquée : ${id}`);
  }
  // pas de clé technique laissée telle quelle
  for (const v of Object.values(FN_NAME)) assert.doesNotMatch(v, /_|\|/);
});

test("le coach dit pourquoi : une phrase, sans répéter le nom, une pique en mode taquin", () => {
  setUser("why2", {});
  const s = new Session({ id: "push", name: "Push", cat: "gym", exercises: [{ id: "incline", sets: 3, reps: [8, 10], weight: 50, rest: 120, rpe: 8 }] }, { sleep: 4, energy: 4, soreness: 2 });
  const intro = s.intro();
  assert.ok(intro.bio, "raison dite");
  assert.ok(oneSentence(intro.bio) && !/\(/.test(intro.bio), intro.bio);
  assert.ok(!intro.bio.startsWith(EXERCISES.incline.name), intro.bio);
  assert.match(intro.bio, /haut des pecs/);
  assert.equal(bioSpoken("Squat : vise l'essentiel de la cuisse (les trois vastes).", "Squat"), "Vise l'essentiel de la cuisse.");
  // taquin : la même raison, avec une pique
  state.profile.banter = true;
  const q = quip("whyBio", { s: intro.bio });
  assert.ok(q.endsWith(intro.bio) && q.length > intro.bio.length + 5, q);
  state.profile.banter = false;
  assert.equal(quip("whyBio", { s: intro.bio }), "");
});

test("« Pourquoi ? » : le rôle de l'exercice dans cette séance (fonction, place, charge, zone sensible), puis sa fiche", () => {
  setUser("why3", { profile: { experience: "avance" }, lifts: { incline: { weight: 60, reps: 8, rpe: 8, best: 80, date: Date.now() } },
    memory: [{ id: "m1", text: "Gêne à l'épaule signalée en séance (Développé couché)", at: Date.now(), src: "pain" }] });
  const items = [{ id: "bench", reps: [6, 8] }, { id: "incline", reps: [8, 10] }, { id: "pec_deck", reps: [10, 15] }];
  const l = whyLines("incline", { items, i: 1, weight: 60, reps: [8, 10] });
  const all = l.join(" ");
  assert.match(l[0], /^Développé incliné barre : vise le haut des pecs/);
  assert.match(all, /Sa fonction : poussée inclinée \(haut des pecs\)\./);
  assert.match(all, /la séance couvre 3 fonctions pour les pecs : poussée inclinée \(haut des pecs\), poussée à plat, écarté \(pecs étirés\)\./);
  assert.match(all, /Exercice 2 sur 3 : /);
  assert.match(all, /60 kg ≈ 75 % de ton 1RM estimé \(80 kg\)/);
  assert.match(all, /Épaule sensible : cet exercice la sollicite (beaucoup|un peu)\./);
  for (const x of l) assert.ok(clean(x), x);
  // technique pour corser : avancé, sur une machine d'isolation ; jamais sur un gros mouvement
  assert.match(whyLines("pec_deck", { items, i: 2 }).join(" "), /Pour corser sans charger plus : /);
  assert.doesNotMatch(whyLines("bench", { items, i: 0 }).join(" "), /Pour corser/);
  // seul exercice de son groupe : il le dit
  assert.match(whyLines("squat", { items: [{ id: "squat" }, { id: "bench" }], i: 0 }).join(" "), /seul exercice pour les jambes/);
  assert.ok(exerciseFiche("incline").includes("Effort (concentrique)"));
});

test("« Pourquoi ce programme ? » : split, fréquence, séries contre le repère, cycle — en 3 ou 4 lignes", () => {
  setUser("why4", { profile: { days: 4, equipment: "gym", experience: "intermediaire", goal: "muscle", minutes: 60 }, cycleStart: Date.now() - 864e5 });
  state.weekPlan = generateWeekPlan();
  const l = programWhy();
  assert.equal(l.length, 4, l.join("\n"));
  assert.match(l[0], /^Haut \/ bas ×2 sur 4 jours : le haut et le bas alternent/);
  assert.match(l[1], /^Chaque muscle principal par semaine : .*2 fois.* \(repère : 2 à 3\)\.$/);
  assert.match(l[2], /^Séries par muscle : .* ; repère intermédiaire : 12 à 16\./);
  assert.match(l[3], /^Semaine 1 sur 7 du cycle, bloc Volume : .* Semaine allégée dans 6 semaines\.$/);
  for (const x of l) assert.ok(clean(x), x);
  assert.match(programWhyHtml(), /<details class="week-why">/);
  // réglée à la main : gardée, et dit
  state.weekPlan = { 0: "push", 2: "pull", 4: "legs" };
  assert.match(programWhy()[0], /^Ta semaine, réglée à la main : .* Je la garde telle quelle\.$/);
  // sans cycle : le repère du délestage
  state.cycleStart = null;
  assert.match(programWhy().at(-1), /toutes les 4 à 8 semaines/);
});

test("« Pourquoi ce programme ? » : ce qui dépasse le repère, dit honnêtement (soutien ou minimum de séries)", () => {
  const over = line => (line.match(/Au-dessus du repère : (.*?)\./)?.[1] || "");
  // 4 jours, intermédiaire : les épaules dépassent par le soutien seulement (leur travail direct reste dans le repère)
  setUser("why5", { profile: { days: 4, equipment: "gym", experience: "intermediaire", goal: "muscle" } });
  state.weekPlan = generateWeekPlan();
  let { sets, direct } = weekLoad(state.weekPlan);
  assert.ok(sets.delts > 16 && direct.delts <= 16, `${sets.delts} / ${direct.delts}`);
  const a = programWhy()[2];
  assert.match(a, /Au-dessus du repère : épaules, qui aident aussi dans les gros mouvements \(leur travail direct reste dans le repère\)\.$/);
  // 6 jours en débutant : le minimum de séries par exercice suffit à dépasser, et le coach le dit
  setUser("why6", { profile: { days: 6, equipment: "gym", experience: "debutant", goal: "muscle" } });
  state.weekPlan = generateWeekPlan();
  ({ sets, direct } = weekLoad(state.weekPlan));
  const b = programWhy()[2];
  assert.match(b, /Je ne retire pas de séries sous le minimum par exercice \(2 à 3\), ni quand ça ferait manquer un autre muscle\./);
  assert.match(b, /En débutant, 3 à 4 séances par semaine suffisent pour progresser\.$/);
  assert.match(over(b), /, [a-zé]+ et [a-zé]+$/, "« a, b et c »");
  assert.ok(clean(b), b);
  // chaque muscle annoncé en soutien a vraiment son travail direct dans le repère ; les autres le dépassent seuls
  const [helped = "", often = ""] = over(b).split(" ; ");
  const names = { pectoraux: "pecs", dorsaux: "lats", épaules: "delts", quadriceps: "quads", ischios: "hams", fessiers: "glutes" };
  const ms = txt => txt.replace(/, qui aident.*$/, "").split(/, | et /).map(x => names[x]).filter(Boolean);
  for (const m of ms(helped.includes("qui aident") ? helped : "")) assert.ok(direct[m] <= 12, `${m} ${direct[m]}`);
  for (const m of ms(helped.includes("qui aident") ? often : helped)) assert.ok(direct[m] > 12, `${m} ${direct[m]}`);
});
