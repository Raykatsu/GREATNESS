// Adapter la séance en cours comme un kinésiologue (engine.Session, js/kinesio.js) : une gêne arrête l'exercice et
// propose un remplaçant qui garde l'agoniste mais épargne la zone (retenue par le coach) ; « Remplacer » classe les
// alternatives ; un muscle qui aide pas remis ou une forme basse changent la variante (séance de l'app) ou la suggèrent
// (séance perso) ; la fatigue retire d'abord le volume en double ; l'échauffement prépare les zones sensibles.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const { Session } = await import("../js/engine.js");
const { setUser, state } = await import("../js/store.js");
const { warmupProgram, generateSession } = await import("../js/planner.js");
const { EXERCISES } = await import("../js/data.js");
const { exerciseInfo, stressOn, spareAlternative, rankAlternatives, swapWhy, sensitiveZones, EQUIP_ALLOWED, likelyZone } = await import("../js/kinesio.js");

const H = 36e5;
const fit = { sleep: 4, energy: 4, soreness: 2 }, tired = { sleep: 1, energy: 1, soreness: 4 };
const x = (id, sets = 3, weight = 40) => ({ id, sets, reps: [8, 10], weight, rest: 90, rpe: 8 });
const prog = (exercises, extra = {}) => ({ id: "app1", name: "Test", cat: "muscle", exercises, ...extra });
const hard = (exId, n) => Array.from({ length: n }, () => ({ exId, weight: 100, reps: 6, rpe: 9 }));

test("un remplaçant après douleur garde l'agoniste et épargne la zone", () => {
  const cases = [["bench", "shoulder"], ["ohp", "shoulder"], ["dips", "shoulder"], ["squat", "knee"], ["lunge", "knee"], ["deadlift", "back"],
    ["row", "back"], ["skull", "elbow"], ["curl", "elbow"], ["pushup", "wrist"]];
  for (const [id, zone] of cases) {
    const alt = spareAlternative(id, zone);
    assert.ok(alt, `${id} / ${zone} : un remplaçant`);
    const a = exerciseInfo(id), b = exerciseInfo(alt.id);
    assert.ok(b.agonist.includes(a.muscle), `${alt.id} garde ${a.muscle}`);
    assert.ok(stressOn(alt.id, zone) < 2 && stressOn(alt.id, zone) <= stressOn(id, zone), `${alt.id} ménage ${zone}`);
    assert.ok(alt.why.startsWith("Gêne ") && alt.why.includes(` : ${EXERCISES[alt.id].name}, `) && alt.why.endsWith("."), alt.why);
  }
  // en séance : arrêt, zone retenue (effaçable), remplaçant proposé avec sa raison, conseil de voir un pro si ça dure
  setUser("ad1", {});
  const s = new Session(prog([x("bench"), x("row")]), fit);
  const { events } = s.logSet({ reps: 8, rpe: 8, pain: "shoulder" });
  const ev = events.find(e => e.kind === "warn");
  assert.equal(s.plan[0].status, "skipped");
  assert.equal(ev.swap, spareAlternative("bench", "shoulder", { exclude: ["bench", "row"] }).id);
  assert.match(ev.text, /épaule/); assert.match(ev.text, /professionnel/); assert.ok(ev.swapWhy);
  assert.ok(state.memory.some(m => /^Gêne à l'épaule signalée en séance \(Développé couché\)$/.test(m.text) && m.src === "pain"));
  assert.deepEqual(sensitiveZones(), ["shoulder"]);
  s.insertAlt(ev.swap, ev.swapWhy);
  assert.equal(s.current.id, ev.swap); assert.equal(s.current.whyBio, ev.swapWhy);
  // sans zone précisée : l'articulation la plus chargée de l'exercice
  setUser("ad2", {});
  const s2 = new Session(prog([x("squat"), x("curl")]), fit);
  assert.equal(likelyZone("squat"), "knee");
  s2.logSet({ reps: 8, rpe: 8, pain: true });
  assert.deepEqual(sensitiveZones(), ["knee"]);
  // rien de sûr (à la maison, pompes diamant et épaule) : on laisse le muscle et on le dit
  setUser("ad3", { profile: { equipment: "home" } });
  const s3 = new Session(prog([x("diamond", 3, 0), x("air_squat", 3, 0)]), fit);
  const r3 = s3.painStop("shoulder").events.find(e => e.kind === "warn");
  assert.equal(r3.swap, null); assert.match(r3.text, /on le laisse/);
  assert.equal(s3.current.id, "air_squat");
});

test("Remplacer : même fonction > même mouvement > même muscle, sans ce qui est déjà dans la séance, avec ton matériel", () => {
  const r = rankAlternatives("incline", { exclude: ["bench", "incline_db"] });
  assert.ok(r.length >= 4);
  assert.equal(r[0].tier, 3);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].tier <= r[i - 1].tier, r.map(a => a.id + a.tier).join(" "));
  assert.ok(!r.some(a => ["bench", "incline_db", "incline"].includes(a.id)));
  for (const a of r) { assert.ok(a.keeps, a.id); assert.match(swapWhy(a.id, "incline"), /^Remplace Développé incliné.* : .+\.$/); }
  const home = rankAlternatives("bench", { allowed: EQUIP_ALLOWED.home });
  assert.ok(home.length && home.every(a => ["bw", "band"].includes(EXERCISES[a.id].equip)));
  // la machine prise : l'alternative choisie garde sa raison en séance
  setUser("ad4", {});
  const s = new Session(prog([x("lateral"), x("curl")]), fit);
  const alt = rankAlternatives("lateral", { exclude: s.plan.map(e => e.id) })[0];
  s.swap(alt.id, swapWhy(alt.id, "lateral"));
  assert.equal(s.current.id, alt.id); assert.match(s.current.whyBio, /^Remplace Élévations latérales/);
});

test("muscle qui aide pas remis : la variante sans ce rôle ; séance perso : suggérée, jamais imposée", () => {
  const sessions = [{ id: "s1", date: Date.now() - 12 * H, durationSec: 3600, sets: [...hard("deadlift", 6), ...hard("good_morning", 4)] }];
  setUser("ad5", { sessions });
  const s = new Session(prog([x("pullup"), x("row"), x("curl")]), fit);
  const row = s.plan[1];
  assert.notEqual(row.id, "row");
  assert.ok(!exerciseInfo(row.id).stabil.includes("lowerback") && !exerciseInfo(row.id).synergist.includes("lowerback"), row.id);
  assert.ok(row.adapted); assert.match(row.whyBio, /^Bas du dos pas remis : /);
  assert.equal(s.plan[0].id, "pullup"); // rien à changer ailleurs
  // séance perso : le plan reste le tien, le coach suggère ; Remplacer applique
  const c = new Session(prog([x("pullup"), x("row"), x("curl")], { id: "c1", cat: "custom" }), fit);
  assert.deepEqual(c.plan.map(e => e.id), ["pullup", "row", "curl"]);
  assert.ok(c.plan[1].suggest?.id && /^Bas du dos pas remis/.test(c.plan[1].suggest.why));
  assert.ok(c.replaceAt(1, c.plan[1].suggest.id, c.plan[1].suggest.why));
  assert.ok(c.plan[1].adapted && /^Bas du dos pas remis/.test(c.plan[1].whyBio));
  // programme célèbre : jamais touché
  const k = new Session(prog([x("pullup"), x("row")], { id: "k1", classic: true }), fit);
  assert.deepEqual(k.plan.map(e => e.id), ["pullup", "row"]);
});

test("forme du jour basse : variantes guidées et stables ; les gros mouvements restent, plus légers", () => {
  setUser("ad6", {});
  const exs = [x("bench", 3, 80), x("ohp", 3, 50), x("lateral", 3, 10), x("curl", 3, 14)];
  const good = new Session(prog(exs), fit), low = new Session(prog(exs), tired);
  assert.deepEqual(low.plan.slice(0, 2).map(e => e.id), ["bench", "ohp"]);
  assert.ok(low.plan[0].weight < good.plan[0].weight && low.plan[1].weight < good.plan[1].weight);
  for (const e of low.plan.slice(2)) {
    assert.ok(["guide", "cable"].includes(exerciseInfo(e.id).stab), e.id);
    assert.ok(e.adapted && /^Forme basse : /.test(e.whyBio), e.id);
  }
  assert.deepEqual(good.plan.map(e => e.id), exs.map(e => e.id)); // en forme : rien ne change
  // l'intro de l'exercice changé dit pourquoi
  low.idx = 2;
  assert.match(low.intro().text, /Forme basse : /);
});

test("fatigue élevée : on retire d'abord les séries des exercices dont la fonction est déjà travaillée", () => {
  setUser("ad7", {});
  const s = new Session(prog([x("bench", 4, 60), x("db_bench", 4, 20), x("lateral", 4, 8), x("curl", 4, 12)]), fit);
  s.fatigue = 64;
  const { events } = s.logSet({ reps: 5, rpe: 10 });
  assert.ok(events.some(e => e.title === "J'allège la fin" && /fonction est déjà travaillée/.test(e.text)));
  assert.equal(s.plan[1].sets, 3); // développé haltères : même fonction que le couché
  assert.equal(s.plan[2].sets, 4); assert.equal(s.plan[3].sets, 4); // le reste garde ses séries
});

test("zone sensible connue : l'échauffement ajoute la mobilité de cette zone", () => {
  setUser("ad8", {});
  const p = prog([x("bench"), x("ohp"), x("lateral")]);
  assert.ok(!warmupProgram(p).zones); // rien de connu : l'échauffement habituel
  setUser("ad9", { memory: [{ id: "m1", text: "Gêne à l'épaule signalée en séance (Développé couché)", at: Date.now(), src: "pain" }] });
  const w = warmupProgram(p);
  assert.deepEqual(w.zones, ["shoulder"]);
  assert.equal(w.exercises[0].id, "band_ext_rot");
  assert.match(w.exercises[0].whyBio, /^Épaule sensible : /);
  assert.ok(w.exercises.find(e => e.id === "wall_slide")?.whyBio); // déjà dans l'échauffement : il dit pourquoi
  const legs = warmupProgram(prog([x("squat"), x("leg_press")]));
  assert.ok(legs.exercises.some(e => e.id === "band_ext_rot")); // la zone compte quelle que soit la séance
});

test("tout item adapté a un whyBio", () => {
  const items = [];
  // séance de l'app adaptée (muscle pas remis, forme basse), remplacement, gêne, échauffement, séance générée
  setUser("ad10", { sessions: [{ id: "s1", date: Date.now() - 12 * H, durationSec: 3600, sets: [...hard("deadlift", 6)] }] });
  const a = new Session(prog([x("pullup"), x("row"), x("lateral"), x("curl"), x("skull")]), tired);
  items.push(...a.plan.filter(e => e.adapted));
  a.swap(rankAlternatives("pullup", { exclude: a.plan.map(e => e.id) })[0].id, swapWhy(rankAlternatives("pullup")[0].id, "pullup"));
  items.push(a.current);
  const pain = a.painStop("shoulder").events.find(e => e.swap);
  if (pain) { a.insertAlt(pain.swap, pain.swapWhy); items.push(a.plan.find(e => e.id === pain.swap)); }
  assert.ok(items.length >= 4, items.map(e => e.id).join(" "));
  for (const e of items) assert.match(e.whyBio || "", /^.+ : .+\.$/, e.id);
  setUser("ad11", { memory: [{ id: "m1", text: "Gêne au genou signalée en séance (Squat)", at: Date.now(), src: "pain" }] });
  const w = warmupProgram(prog([x("squat")]));
  for (const e of w.exercises.filter(e => ["tke", "ankle_rock"].includes(e.id))) assert.match(e.whyBio || "", /^Genou sensible : /, e.id);
  for (const g of ["pecs", "dos", "jambes"]) for (const e of generateSession({ groups: [g], minutes: 45, equipment: "gym", goal: "muscle" }).exercises)
    assert.ok(e.whyBio, `${g} ${e.id}`);
});
