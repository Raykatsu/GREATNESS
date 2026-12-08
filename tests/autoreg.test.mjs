// Autorégulation (js/autoreg.js) : la séance s'ajuste série après série d'après ce que tu fais vraiment. Le ressenti dit
// ce qu'il restait en réserve ; avec la charge et les reps, on estime le maximum du moment et on règle la charge (ou les
// reps) de la série suivante pour rester dans la fourchette au ressenti visé, avec la fatigue apprise sur tes séances.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { setUser, state } = await import("../js/store.js");
const { Session, progressionOf } = await import("../js/engine.js");
const { rir, estMax, repsAt, loadFor, capacity, dropRate, trendOf, reserveText, nextSet, DROP } = await import("../js/autoreg.js");

const ready = { sleep: 4, energy: 4, soreness: 2 };
const prog = (exercises, extra = {}) => ({ id: "t", name: "Test", exercises, ...extra });
const item = (id, sets = 3, reps = [8, 10], weight = 60, extra = {}) => ({ id, sets, reps, weight, rest: 90, rpe: 8, ...extra });
// l'exercice tel que la séance le tient, après une série faite
const live = (id, type, step, reps, goal, weight, set, extra = {}) => ({ id, type, step, reps, goal, weight, rpe: 8, done: [set], ...extra });
const day = (n, sets) => ({ id: `s${n}`, date: Date.now() - (40 - n) * 86400000, sets });

test("les calculs : réserve, 1RM estimé, reps possibles, charge pour un objectif", () => {
  assert.equal(rir(8), 2); assert.equal(rir(9.5), 0.5); assert.equal(rir(10), 0);
  assert.equal(rir(5), 4, "au-delà de 4 reps en réserve, le ressenti n'est plus fiable");
  assert.equal(rir(undefined), 2, "sans ressenti : 8 par défaut");
  assert.ok(Math.abs(estMax(60, 10, 8) - 84) < 1e-9, "60 kg × 10 à 8 : 12 reps possibles → 84 kg");
  assert.ok(Math.abs(repsAt(84, 60, 8) - 10) < 1e-9);
  assert.ok(Math.abs(loadFor(84, 10, 8) - 60) < 1e-9);
  assert.equal(estMax(0, 10, 8), 0);
  assert.equal(capacity("bw", 0, 12, 7), 15, "poids du corps : reps faites + réserve");
  assert.ok(Math.abs(capacity("time", 0, 40, 8) - 46.4) < 1e-9, "temps : +8 % par rep de réserve");
  assert.equal(reserveText(10), "plus aucune rep en réserve");
  assert.equal(reserveText(9), "1 rep en réserve");
  assert.equal(reserveText(8), "2 reps en réserve");
  assert.equal(reserveText(8.5), "1 ou 2 reps en réserve");
  assert.equal(reserveText(5), "au moins 4 reps en réserve");
});

test("série facile : la charge monte, bornée, avec la réserve en raison", () => {
  setUser("ar1", {});
  const set = { weight: 62.5, reps: 10, rpe: 6 };
  const r = nextSet(live("bench", "load", 2.5, [8, 10], 9, 62.5, set), set, { big: true, drop: DROP.load });
  assert.equal(r.move, "up"); assert.equal(r.kind, "up"); assert.equal(r.title, "Ça monte");
  assert.equal(r.weight, 65);
  assert.ok(r.goal >= 8 && r.goal <= 10);
  assert.match(r.why, /^10 reps à ressenti 6 : au moins 4 reps en réserve\. Prochaine série à 65 kg × \d+, pour un ressenti autour de 8\.$/);
  // très facile : jamais plus de +5 kg d'un coup
  const easy = { weight: 60, reps: 10, rpe: 4 };
  const big = nextSet(live("bench", "load", 2.5, [5, 6], 5, 60, easy), easy, { big: true, drop: DROP.load });
  assert.equal(big.move, "up"); assert.ok(big.weight - 60 <= 5, `+${big.weight - 60} kg`);
  // petits crans (1 kg) : +2 kg au plus
  const c = { weight: 12, reps: 15, rpe: 6 };
  const curl = nextSet(live("curl", "load", 1, [8, 12], 10, 12, c), c, { drop: DROP.load });
  assert.equal(curl.move, "up"); assert.ok(curl.weight > 12 && curl.weight <= 14, `${curl.weight} kg`);
});

test("série trop dure : la charge baisse (−15 % au plus) pour rester dans la fourchette", () => {
  setUser("ar2", {});
  const hard = { weight: 62.5, reps: 6, rpe: 9 };
  const r = nextSet(live("bench", "load", 2.5, [8, 10], 9, 62.5, hard), hard, { big: true, drop: DROP.load });
  assert.equal(r.move, "down"); assert.equal(r.title, "On ajuste");
  assert.ok(r.weight < 62.5 && r.weight >= 62.5 * 0.85, `${r.weight} kg`);
  assert.match(r.why, /^6 reps à ressenti 9 : sous la fourchette\. Prochaine série à [\d,]+ kg × \d+ pour rester entre 8 et 10 reps\.$/);
  assert.ok(r.rest > 0, "un peu plus de repos");
  // effondrement (2 reps à fond) : la baisse reste bornée
  const fail = { weight: 60, reps: 2, rpe: 10 };
  const f = nextSet(live("curl", "load", 2.5, [8, 10], 9, 60, fail), fail, { drop: DROP.load });
  assert.ok(f.weight >= 60 * 0.85 - 1e-9 && f.weight < 60, `${f.weight} kg`);
});

test("pile dans la cible : on garde, sans va-et-vient de l'objectif", () => {
  setUser("ar3", {});
  const set = { weight: 62.5, reps: 9, rpe: 8 };
  const r = nextSet(live("bench", "load", 2.5, [8, 10], 9, 62.5, set), set, { big: true, drop: DROP.load });
  assert.equal(r.weight, 62.5); assert.equal(r.goal, 9); assert.equal(r.title, "Parfait"); assert.equal(r.move, "same");
  assert.equal(r.why, "Pile dans la cible : on garde 62,5 kg × 9.");
  // 2e série un demi-point plus dure, comme prévu (le ressenti visé monte de 0,5 par série) : pas « plus dur que prévu »
  const ex = live("bench", "load", 2.5, [8, 10], 9, 62.5, set, { est: r.est });
  const s2 = { weight: 62.5, reps: 9, rpe: 8.5 };
  ex.done.push(s2);
  const r2 = nextSet(ex, s2, { big: true, drop: DROP.load });
  assert.equal(r2.weight, 62.5);
  assert.ok(!/plus dur que prévu/.test(r2.why), r2.why);
});

test("à la limite : jamais plus lourd ni l'échec, même au-dessus de la fourchette", () => {
  setUser("ar4", {});
  const sq = { weight: 100, reps: 12, rpe: 9.5 };
  const r = nextSet(live("squat", "load", 2.5, [5, 8], 6, 100, sq), sq, { big: true, drop: DROP.load });
  assert.ok(r.weight <= 100); assert.equal(r.kind, "warn"); assert.equal(r.title, "À la limite");
  assert.match(r.why, /Pas d'échec sur les gros mouvements\.$/);
  assert.ok(r.goal <= 8);
  // petit exercice aussi : 15 reps à 9,5 sur une fourchette de 8 à 12, on garde la charge (le message le dit)
  const c = { weight: 12, reps: 15, rpe: 9.5 };
  const curl = nextSet(live("curl", "load", 1, [8, 12], 11, 12, c), c, { drop: DROP.load });
  assert.equal(curl.weight, 12);
  assert.match(curl.why, /on garde 12 kg × \d+ et tu récupères plus longtemps\. Pas d'échec\.$/);
  // trop lourd et à fond : on descend
  const heavy = { weight: 102.5, reps: 4, rpe: 10 };
  const d = nextSet(live("squat", "load", 2.5, [6, 8], 7, 102.5, heavy), heavy, { big: true, drop: DROP.load });
  assert.ok(d.weight < 102.5); assert.equal(d.move, "down"); assert.match(d.why, /prochaine série à [\d,]+ kg × \d+/);
});

test("charge imposée (test, objectif chiffré) : elle peut baisser, jamais monter", () => {
  setUser("ar5", {});
  const easy = { weight: 80, reps: 5, rpe: 6 };
  const r = nextSet(live("bench", "load", 2.5, [5, 5], 5, 80, easy), easy, { big: true, fixed: true, drop: DROP.load });
  assert.equal(r.weight, 80); assert.equal(r.goal, 5);
  const hard = { weight: 80, reps: 3, rpe: 10 };
  const d = nextSet(live("bench", "load", 2.5, [5, 5], 5, 80, hard), hard, { big: true, fixed: true, drop: DROP.load });
  assert.ok(d.weight < 80); assert.equal(d.goal, 5, "l'objectif imposé ne change pas");
});

test("poids du corps et temps : l'objectif de reps (secondes) suit la marge", () => {
  setUser("ar6", {});
  const p = { weight: 0, reps: 15, rpe: 7 };
  const up = nextSet(live("pushup", "bw", 1, [8, 15], 12, 0, p), p, {});
  assert.equal(up.move, "up"); assert.ok(up.goal > 12, `${up.goal} reps`);
  assert.match(up.why, /^15 reps à ressenti 7 : 3 reps en réserve\. Vise \d+ reps à la prochaine série\.$/);
  const h = { weight: 0, reps: 10, rpe: 9.5 };
  const lim = nextSet(live("pushup", "bw", 1, [8, 15], 12, 0, h), h, {});
  assert.equal(lim.kind, "warn"); assert.ok(lim.goal <= 10, `${lim.goal} reps`);
  const t = { weight: 0, reps: 45, rpe: 6 };
  const plank = nextSet(live("plank", "time", 5, [30, 45], 40, 0, t), t, {});
  assert.equal(plank.move, "up"); assert.equal(plank.goal % 5, 0, "par crans de 5 s");
  assert.match(plank.why, /tu avais de la marge/); assert.ok(!/reps en réserve/.test(plank.why));
});

test("la fatigue d'une série à l'autre s'apprend sur tes séances", () => {
  assert.deepEqual(dropRate("bench", []), { rate: DROP.load, n: 0, own: false }, "rien encore : le repère");
  // tu perds ~5 % de capacité par série au développé couché
  const tired = Array.from({ length: 5 }, (_, i) => day(i, [
    { exId: "bench", weight: 80, reps: 10, rpe: 8 }, { exId: "bench", weight: 80, reps: 9, rpe: 9 }, { exId: "bench", weight: 80, reps: 8, rpe: 10 }]));
  const mine = dropRate("bench", tired);
  assert.equal(mine.own, true); assert.equal(mine.n, 10);
  assert.ok(mine.rate > 0.035 && mine.rate < 0.06, mine.rate);
  // tu tiens tes séries : moins que le repère
  const steady = Array.from({ length: 5 }, (_, i) => day(i, [
    { exId: "bench", weight: 80, reps: 10, rpe: 8 }, { exId: "bench", weight: 80, reps: 10, rpe: 8 }, { exId: "bench", weight: 80, reps: 10, rpe: 8 }]));
  assert.ok(dropRate("bench", steady).rate < DROP.load);
  // peu de séries de cet exercice : on part surtout de tes autres exercices du même type
  const others = Array.from({ length: 5 }, (_, i) => day(i, [
    { exId: "row", weight: 70, reps: 10, rpe: 8 }, { exId: "row", weight: 70, reps: 9, rpe: 9 }, { exId: "row", weight: 70, reps: 8, rpe: 10 }]));
  const viaRow = dropRate("bench", others);
  assert.equal(viaRow.own, false); assert.ok(viaRow.rate > DROP.load, viaRow.rate);

  // même série, deux profils : la séance suivante n'est pas la même, et elle le dit
  const set = { weight: 80, reps: 10, rpe: 8 };
  setUser("ar7", { sessions: tired });
  const a = nextSet(live("bench", "load", 2.5, [8, 12], 10, 80, set), set, { big: true });
  assert.equal(a.weight, 80); assert.ok(a.goal < 10, `${a.goal} reps`);
  assert.match(a.why, /la fatigue te coûte environ 1 rep par série, d'après tes séances\.$/);
  setUser("ar8", {});
  const b = nextSet(live("bench", "load", 2.5, [8, 12], 10, 80, set), set, { big: true });
  assert.equal(b.goal, 10); assert.equal(b.title, "Parfait");
});

test("d'une séance à l'autre : 1RM estimé en baisse → on consolide avant de remonter", () => {
  const sessions = [day(1, [{ exId: "bench", weight: 100, reps: 6, rpe: 8 }]), day(2, [{ exId: "bench", weight: 100, reps: 6, rpe: 8 }]),
    day(3, [{ exId: "bench", weight: 95, reps: 6, rpe: 8 }])];
  const tr = trendOf("bench", sessions);
  assert.ok(tr.pct < -0.04 && tr.pct > -0.06, tr.pct);
  assert.equal(trendOf("bench", sessions.slice(1)), null, "moins de 3 séances : pas de tendance");
  setUser("ar9", { sessions, lifts: { bench: { weight: 95, reps: 6, rpe: 8, best: 114, bestReps: 0, date: Date.now() } } });
  const p = progressionOf(item("bench", 3, [5, 8]));
  assert.equal(p.weight, 95); assert.equal(p.goal, 6); assert.equal(p.move, "same");
  assert.equal(p.why, "Ton 1RM estimé a baissé de 5 % sur tes dernières séances : même charge, 6 reps, on consolide avant de remonter.");
  // en progrès : la double progression habituelle
  const better = [sessions[2], sessions[0], { ...sessions[1], sets: [{ exId: "bench", weight: 100, reps: 6, rpe: 7 }] }];
  setUser("ar10", { sessions: better, lifts: { bench: { weight: 100, reps: 6, rpe: 7, best: 120, bestReps: 0, date: Date.now() } } });
  assert.equal(progressionOf(item("bench", 3, [5, 8])).why, "Même charge, une rep de plus : vise 7 reps.");
});

test("en séance : chaque série règle la suivante, la raison reste affichée, rien après la dernière série", () => {
  setUser("ar11", {});
  const s = new Session(prog([item("bench", 3, [8, 10], 62.5), item("row")]), ready);
  const ex = s.current, w0 = ex.weight;
  const r1 = s.logSet({ reps: 10, rpe: 6 });
  assert.ok(ex.weight > w0, "facile : ça monte");
  assert.equal(ex.adjust.move, "up"); assert.ok(ex.est > 0);
  assert.ok(r1.events.some(e => e.title === "Ça monte" && e.text === ex.adjust.why));
  assert.equal(s.localDecision().pourquoi_charge, ex.adjust.why, "l'IA en séance reçoit la même raison");
  const after1 = { weight: ex.weight, goal: ex.goal, est: ex.est, adjust: { ...ex.adjust } };
  s.logSet({ reps: 6, rpe: 9.5 });
  assert.ok(ex.weight < after1.weight, "à la limite sous la fourchette : ça baisse");
  // annuler : la charge, l'objectif, l'estimation et la raison d'avant reviennent
  s.undo();
  const back = s.current;
  assert.deepEqual({ weight: back.weight, goal: back.goal, est: back.est, adjust: back.adjust }, after1);
  // dernière série : rien à régler pour cet exercice, on passe au suivant
  s.logSet({ reps: 9, rpe: 8 });
  const w2 = s.current.weight;
  const last = s.logSet({ reps: 9, rpe: 8.5 });
  assert.equal(s.plan[0].status, "done");
  assert.equal(s.plan[0].adjust, null);
  assert.equal(s.plan[0].weight, w2);
  assert.ok(!last.events.some(e => ["Ça monte", "On ajuste", "Parfait", "Même charge", "À la limite"].includes(e.title)));
});

test("programmes célèbres : leurs séries ne sont pas réécrites", () => {
  setUser("ar12", {});
  const scheme = [{ weight: 100, reps: 5 }, { weight: 100, reps: 5 }, { weight: 100, reps: 5, amrap: true }];
  const s = new Session(prog([item("squat", 3, [5, 5], 100, { scheme }), item("row")]), ready);
  const ex = s.current;
  s.logSet({ reps: 5, rpe: 6 });
  assert.equal(ex.adjust, undefined); assert.equal(ex.est, undefined);
  assert.equal(ex.weight, 100, "la charge prescrite reste celle du programme");
});

test("l'IA en séance suit les mêmes règles : à la limite ou charge imposée, jamais plus lourd", () => {
  setUser("ar14", {});
  const s = new Session(prog([item("bench", 3, [8, 10], 60), item("row")]), ready);
  const ex = s.current;
  s.logSet({ reps: 9, rpe: 9.5 });
  const w = ex.weight;
  assert.equal(s.applyAi({ next_weight_kg: w + 5, message: "Monte !" }), false);
  assert.equal(ex.weight, w);
  // elle peut alléger, et sa raison devient celle affichée en séance
  assert.equal(s.applyAi({ next_weight_kg: w - 2.5, message: "On allège un peu pour rester propre." }), true);
  assert.equal(ex.weight, w - 2.5);
  assert.deepEqual(ex.adjust, { move: "down", why: "On allège un peu pour rester propre." });
  // série facile : elle peut monter, de 10 % et un cran au plus
  const e = new Session(prog([item("bench", 3, [8, 10], 60), item("row")]), ready);
  e.logSet({ reps: 10, rpe: 7 });
  const we = e.current.weight;
  assert.equal(e.applyAi({ next_weight_kg: we + 20, message: "Plus lourd." }), true);
  assert.ok(e.current.weight > we && e.current.weight <= we * 1.1 + 2.5, `${we} → ${e.current.weight}`);
  // charge imposée : ni plus lourd, ni un autre objectif
  const f = new Session(prog([item("bench", 3, [5, 5], 80, { fixed: { weight: 80, goal: 5 } }), item("row")]), ready);
  const fx = f.current;
  f.logSet({ reps: 5, rpe: 6 });
  const fw = fx.weight;
  assert.equal(f.applyAi({ next_weight_kg: fw + 5, next_reps: 8, message: "Plus !" }), false);
  assert.equal(fx.weight, fw); assert.equal(fx.goal, 5);
});

test("séances de mobilité, d'étirements, de soin : on garde ce qui a été fait", () => {
  setUser("ar13", {});
  const s = new Session(prog([item("plank", 3, [30, 45], 0)], { simple: true, cat: "mobility" }), ready);
  const ex = s.current;
  const r = s.logSet({ reps: 50, rpe: 8 });
  assert.equal(ex.goal, 50);
  assert.ok(r.events.some(e => e.text === "Prochaine série : 50 s."));
});
