// Kinésiologie (js/kinesio.js) : chaque muscle de la planche a sa fiche (origine, insertion, fonctions, portions et
// l'exercice qui vise chacune) ; plus de 100 exercices de force ont leur mécanique (articulations en concentrique et en
// excentrique, plan) et au moins une erreur avec sa conséquence ; les notions illustrées par une démo existent ; les
// repères chiffrés tiennent, y compris les repos des objectifs ; zones sensibles retrouvées dans la mémoire du coach.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { EXERCISES, GOALS } from "../js/data.js";
import { MUSCLES } from "../js/body.js";
import { hasMove } from "../js/moves.js";
import {
  MUSCLE_INFO, ACTIONS, PLANES, PATTERN_INFO, VOLUME, INTENSITY, DENSITY, FREQUENCY, DELOAD_EVERY, exerciseInfo, isStrength, partOf,
  signature, mistakesOf, sensitiveZones, zoneMemory, likelyZone, intensityZone, repsZone, jointText, targetPlain, volumeTarget,
} from "../js/kinesio.js";
import { state } from "../js/store.js";
import { cycleInfo } from "../js/planner.js";

test("chaque muscle de la planche a sa fiche : origine, insertion, fonctions, portions et l'exercice de chacune", () => {
  for (const m of Object.keys(MUSCLES)) {
    const f = MUSCLE_INFO[m];
    assert.ok(f, `${m} : pas de fiche`);
    for (const k of ["plain", "origin", "insertion", "stretch", "short"]) assert.ok(f[k]?.length > 5, `${m} : ${k}`);
    assert.ok(f.functions.length >= 1, `${m} : fonctions`);
    assert.ok(f.parts.length >= 1, `${m} : portions`);
    for (const p of f.parts) {
      for (const k of ["k", "name", "plain", "from", "action"]) assert.ok(p[k], `${m}.${p.k} : ${k}`);
      assert.ok(p.best.length && p.best.every(id => EXERCISES[id]), `${m}.${p.k} : exercices ${p.best}`);
    }
  }
  // les exemples de la demande : grand pectoral, mollets
  assert.match(partOf("pecs", "clav").from, /clavicule/);
  assert.ok(partOf("pecs", "clav").best.includes("incline"));
  assert.ok(partOf("pecs", "sterno").best.includes("bench"));
  assert.ok(partOf("calves", "soleus").best.includes("seated_calf"));
  assert.ok(partOf("biceps", "brach").best.includes("hammer"));
  assert.ok(partOf("triceps", "long").best.includes("overhead_ext"));
});

test("plus de 100 exercices de force : mouvement articulaire (concentrique, excentrique), plan, erreur et sa conséquence", () => {
  const strength = Object.keys(EXERCISES).filter(isStrength);
  const ok = strength.filter(id => {
    const i = exerciseInfo(id);
    return i.joints.length && i.joints.every(j => j.con && j.ecc && j.joint) && PLANES[i.plane]
      && i.mistakes.length && i.mistakes.every(x => x.err && x.why) && i.part && i.g && i.fn && ["stretch", "mid", "short"].includes(i.profile);
  });
  assert.ok(ok.length > 100, `${ok.length} exercices complets`);
  assert.deepEqual(strength.filter(id => !ok.includes(id)), []);
  // le curl : flexion du coude en montant, extension en descendant
  const c = exerciseInfo("curl");
  assert.equal(jointText(c.joints[0], "con"), "flexion du coude");
  assert.equal(jointText(c.joints[0], "ecc"), "extension du coude");
  assert.equal(c.plane, "sagittal");
  // les exceptions qui changent la décision
  assert.equal(exerciseInfo("incline").part, "clav");
  assert.equal(exerciseInfo("incline_curl").profile, "stretch");
  assert.equal(exerciseInfo("hammer").grip, "neutral");
  assert.equal(exerciseInfo("overhead_ext").part, "long");
  assert.equal(exerciseInfo("seated_calf").part, "soleus");
  assert.ok(!exerciseInfo("chest_row").stress.back, "buste appuyé : le dos n'encaisse rien");
  assert.equal(exerciseInfo("row").stress.back, 2);
  assert.match(targetPlain("incline"), /haut des pecs/);
  // les erreurs de la démo ont leur conséquence
  assert.ok(mistakesOf("bench").some(x => /Coudes trop écartés/.test(x.err) && /épaule/.test(x.why)));
  assert.ok(mistakesOf("deadlift").length >= 3);
});

test("doublons : même pattern, même portion, même profil", () => {
  assert.equal(signature("bench"), signature("db_bench"));
  assert.notEqual(signature("bench"), signature("incline"));
  assert.notEqual(signature("curl"), signature("incline_curl"));
  assert.notEqual(signature("calf"), signature("seated_calf"));
});

test("chaque notion (mouvements articulaires, plans) est illustrée par la démo d'un exercice de l'app", () => {
  for (const [k, a] of Object.entries({ ...ACTIONS, ...PLANES })) {
    assert.ok(EXERCISES[a.ex] && hasMove(a.ex), `${k} : ${a.ex}`);
    assert.ok(a.def.length > 20);
  }
  for (const a of Object.values(ACTIONS)) assert.ok(PLANES[a.plane]);
  for (const p of Object.values(PATTERN_INFO)) assert.ok(PLANES[p.plane]);
});

test("repères chiffrés : volume par niveau, intensité, fréquence, densité ; les objectifs de l'app les respectent", () => {
  assert.deepEqual(VOLUME, { debutant: [10, 12], intermediaire: [12, 16], avance: [16, 20] });
  assert.deepEqual(volumeTarget("avance"), [16, 20]);
  assert.deepEqual(volumeTarget(undefined), [12, 16]);
  assert.deepEqual(INTENSITY.force.pct, [80, 100]);
  assert.deepEqual(FREQUENCY, [2, 3]);
  assert.equal(intensityZone(85), "force");
  assert.equal(intensityZone(70), "hypertrophie");
  assert.equal(intensityZone(50), "endurance");
  assert.equal(repsZone(5), "force");
  assert.equal(repsZone(10), "hypertrophie");
  // repos : force 3 à 5 min sur les gros mouvements, jamais moins d'une minute ailleurs
  assert.ok(GOALS.force.mainRest >= DENSITY.force[0] && GOALS.force.mainRest <= DENSITY.force[1]);
  for (const [k, g] of Object.entries(GOALS)) {
    assert.ok(g.accRest >= DENSITY.hypertrophie[0], `${k} : repos des accessoires ${g.accRest} s`);
    if (k !== "force") assert.ok(g.mainRest >= DENSITY.hypertrophie[0] && g.mainRest <= DENSITY.hypertrophie[1], k);
  }
  // délestage : la 7e semaine du cycle, dans la fourchette 4 à 8 semaines
  state.cycleStart = Date.now() - 6.5 * 7 * 864e5; state.profile.deload = true;
  assert.equal(cycleInfo().deload, true);
  assert.ok(7 >= DELOAD_EVERY[0] && 7 <= DELOAD_EVERY[1]);
  state.cycleStart = null;
});

test("zones sensibles : la gêne retenue en séance est retrouvée ; la zone probable d'une gêne", () => {
  state.memory = [{ id: "m1", text: zoneMemory("shoulder", "Développé couché"), at: Date.now() }];
  assert.deepEqual(sensitiveZones(), ["shoulder"]);
  state.memory.push({ id: "m2", text: "J'ai mal au genou droit", at: Date.now() });
  assert.deepEqual(sensitiveZones(), ["shoulder", "knee"]);
  state.memory = [];
  assert.equal(likelyZone("bench"), "shoulder");
  assert.equal(likelyZone("squat"), "knee");
  assert.equal(likelyZone("row"), "back");
});
