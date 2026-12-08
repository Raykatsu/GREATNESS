// Démos en 3D (js/demo3d.js) : le squelette du modèle anatomique prend la pose dessinée de chaque exercice. Pour tous les
// mouvements de la bibliothèque, à chaque instant : aucune valeur folle, des os de longueur fixe, et les positions clés
// au bon endroit (cuisses à l'horizontale en bas du squat, buste couché au développé couché, bras à l'horizontale en
// élévations latérales, pieds au sol debout). Les mains : fermées autour de la barre ou de la poignée (prise pronation,
// supination ou neutre selon l'exercice), à plat au sol aux pompes, réunies sur un objet tenu à deux mains ; l'avant-bras
// ne tourne jamais au-delà du possible. Le fichier du corps porte bien deux os, un poids et la part de vrille par sommet.
// Le matériel : faces tournées vers l'extérieur (sinon l'éclairage s'inverse), barre olympique aux cotes réelles (disques
// symétriques, moyeux, colliers), haltères hexagonaux, kettlebell sous la main, pile de plaques qui monte à l'effort,
// banc posé au sol ; chaque pièce a son maillage et sa matière.
import "./setup.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOVES } from "../js/moves.js";
import { lift, retarget, prepRig, boneData, gearOf, bounds, arc, frame, axisAngle, quatOf, gripOf, forDemo, gearMeshes, GEAR_COL, GEAR_MAT, SCALE } from "../js/demo3d.js";

const meta = JSON.parse(fs.readFileSync(new URL("../assets/anatomy/body.json", import.meta.url), "utf8"));
const R0 = prepRig(meta), I = R0.I;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const dir = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d); return d.map(x => x / l); };
const withGrip = id => forDemo(MOVES[id], id); // comme dans l'app : prise et accessoire au bout du câble
const pose = (id, p) => { const J = lift(withGrip(id), p); return { J, ...retarget(R0, J) }; };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const apply = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];

test("rotations : arc et repère amènent bien une direction sur l'autre", () => {
  for (const [a, b] of [[[0, 1, 0], [0, 0, 1]], [[1, 0, 0], [-1, 0, 0]], [[0.3, -0.9, 0.1], [0.5, 0.5, 0.7]]]) {
    const R = arc(a, b), out = apply(R, dir([0, 0, 0], a)), want = dir([0, 0, 0], b);
    assert.ok(dist(out, want) < 1e-9, `arc ${a} → ${b}`);
  }
  const F = frame([0, -1, 0], [1, 0, 0], [0, 0, 1], [1, 0, 0]);
  assert.ok(dist(apply(F, [0, -1, 0]), [0, 0, 1]) < 1e-9);
  assert.ok(dist(apply(F, [1, 0, 0]), [1, 0, 0]) < 1e-9); // l'axe du pli reste en place : pas de vrille
  assert.ok(dist(apply(axisAngle([0, 0, 1], Math.PI / 2), [1, 0, 0]), [0, 1, 0]) < 1e-9);
});

test("rotations : quaternion d'une rotation", () => {
  for (const [k, t] of [[[0, 0, 1], 0.7], [[1, 0, 0], -2.4], [[0.48, 0.6, 0.64], 3.0]]) {
    const R = axisAngle(k, t), q = quatOf(R), v = [0.3, -0.5, 0.8];
    // q · v · q⁻¹ = R v
    const [x, y, z, w] = q, c = [y * v[2] - z * v[1], z * v[0] - x * v[2], x * v[1] - y * v[0]];
    const c2 = [c[0] + w * v[0], c[1] + w * v[1], c[2] + w * v[2]], c3 = [y * c2[2] - z * c2[1], z * c2[0] - x * c2[2], x * c2[1] - y * c2[0]];
    const out = [v[0] + 2 * c3[0], v[1] + 2 * c3[1], v[2] + 2 * c3[2]];
    assert.ok(dist(out, apply(R, v)) < 1e-9, `quaternion ${k} ${t}`);
  }
});

test("le squelette du modèle : 31 os et 24 phalanges, parents avant enfants, articulations à hauteur humaine", () => {
  assert.equal(meta.rig.length, 31);
  meta.rig.forEach((b, i) => assert.ok(b.p < i, `${b.n} : parent après lui`));
  const h = n => meta.rig[I[n]].h[1];
  assert.ok(h("thigh_r") > 0.8 && h("thigh_r") < 0.95, "hanche");
  assert.ok(h("shin_r") > 0.4 && h("shin_r") < 0.5, "genou");
  assert.ok(h("uarm_r") > 1.3 && h("uarm_r") < 1.45, "épaule");
  assert.ok(meta.rig[I.uarm_r].h[0] < 0 && meta.rig[I.uarm_l].h[0] > 0, "droite en -x, gauche en +x");
  // les rangées de phalanges se suivent (droite puis gauche) ; 4 doigts × 4 articulations, sous le poignet
  assert.deepEqual(["fing1_r", "fing2_r", "fing3_r", "fing1_l", "fing2_l", "fing3_l"].map(n => I[n]), [meta.frow, meta.frow + 1, meta.frow + 2, meta.frow + 3, meta.frow + 4, meta.frow + 5]);
  for (const s of ["r", "l"]) {
    assert.equal(meta.fingers[s].length, 4);
    for (const F of meta.fingers[s]) {
      assert.equal(F.length, 4);
      for (let k = 1; k < 4; k++) assert.ok(F[k][1] < F[k - 1][1] + 0.005 && dist(F[k], F[k - 1]) > 0.012 && dist(F[k], F[k - 1]) < 0.05, `phalange ${s}`);
      assert.ok(F[0][1] < meta.rig[I["hand_" + s]].h[1], "jointures sous le poignet");
    }
  }
  // repos : paume vers l'avant, plier les doigts les envoie vers la paume
  const H = R0.hands.r;
  assert.ok(H.n[2] > 0.85, `paume ${H.n}`);
  const bent = apply(axisAngle(H.K, Math.PI / 2), H.D);
  assert.ok(dot3(bent, H.n) > 0.95, "flexion vers la paume");
  // pronation : la paume droite tourne vers l'intérieur (+x), la gauche aussi (-x)
  assert.ok(apply(axisAngle(R0.hands.r.fa, R0.hands.r.sg * 0.5), H.n)[0] > H.n[0] + 0.2, "pronation droite");
  const Hl = R0.hands.l;
  assert.ok(apply(axisAngle(Hl.fa, Hl.sg * 0.5), Hl.n)[0] < Hl.n[0] - 0.2, "pronation gauche");
});

test("tous les mouvements, du début à la fin : valeurs finies, os de longueur fixe, matériel en place", () => {
  for (const id of Object.keys(MOVES)) {
    const mv = withGrip(id);
    for (let i = 0; i <= 8; i++) {
      const J = lift(mv, i / 8), ps = retarget(R0, J), bd = boneData(R0, ps);
      assert.ok([...bd.q, ...bd.t, ...bd.tw].every(Number.isFinite), `${id} à ${i / 8} : os`);
      assert.equal(bd.t.length, (31 + 24) * 4);
      // l'avant-bras ne tourne jamais au-delà de ce qu'il peut (de la supination complète à la pronation complète)
      for (const s of ["r", "l"]) { const pr = R0.hands[s].sg * ps.tw[s]; assert.ok(pr > -0.36 && pr < 3.5, `${id} : vrille ${s} ${pr}`); }
      // aucun doigt ne traverse le sol
      for (const s of ["r", "l"]) for (const t of ps.tips[s]) assert.ok(t[1] > -0.005, `${id} à ${i / 8} : doigt sous le sol (${t[1].toFixed(3)})`);
      for (const g of gearOf(mv, R0, ps, J)) assert.ok([...g.c, ...g.m].every(Number.isFinite), `${id} : matériel ${g.k}`);
      meta.rig.forEach((b, k) => {
        if (b.p < 0) return;
        assert.ok(Math.abs(dist(ps.P[k], ps.P[b.p]) - dist(b.h, meta.rig[b.p].h)) < 1e-9, `${id} : ${b.n} étiré`);
      });
    }
    const B = bounds(mv, R0, 4);
    assert.ok(B.r > 0.3 && B.r < 3, `${id} : cadrage ${B.r}`);
  }
});

test("positions clés : squat, développé couché, élévations latérales, vue de dessus", () => {
  // debout : chevilles au sol (centre de la cheville à 6-7 cm), corps droit
  const st = pose("air_squat", 0);
  assert.ok(Math.abs(st.P[I.foot_r][1] - (100 - 96.8) * SCALE) < 0.02);
  assert.ok(dir(st.P[I.pelvis], st.P[I.neck])[1] > 0.95);
  // bas du squat : cuisses presque à l'horizontale, bassin descendu
  const sq = pose("squat", 1), th = dir(sq.P[I.thigh_r], sq.P[I.shin_r]);
  assert.ok(Math.abs(th[1]) < 0.25, `cuisse ${th}`);
  assert.ok(sq.P[I.pelvis][1] < 0.55);
  // développé couché : buste à l'horizontale, bassin sur le banc, mains au-dessus des épaules
  const bp = pose("bench", 0), trunk = dir(bp.P[I.pelvis], bp.P[I.neck]);
  assert.ok(Math.abs(trunk[1]) < 0.3, `buste ${trunk}`);
  assert.ok(bp.P[I.hand_r][1] > bp.P[I.uarm_r][1] + 0.4, "bras tendus vers le haut");
  // pompes : mains et pointes de pied au sol
  const pu = pose("pushup", 1);
  assert.ok(pu.P[I.hand_r][1] < 0.12 && pu.tipOf(I.foot_r)[1] < 0.06);
  // élévations latérales (vue de face) : bras à l'horizontale, sur les côtés
  const lat = pose("lateral", 1), ua = dir(lat.P[I.uarm_r], lat.P[I.farm_r]);
  assert.ok(Math.abs(ua[1]) < 0.25 && ua[0] < -0.8, `bras droit ${ua}`);
  // vue de dessus (écarté couché) : buste à l'horizontale
  const fly = pose("db_fly", 0), tf = dir(fly.P[I.pelvis], fly.P[I.neck]);
  assert.ok(Math.abs(tf[1]) < 0.3, `buste couché ${tf}`);
});

// Main fermée : le bout des doigts et du pouce tout près de la barre (autour, pas à côté), les jointures le long de la barre
function closedOn(ps, s, axisPt, axisDir, rb, label) {
  const H = R0.hands[s], off = p => { const v = [p[0] - axisPt[0], p[1] - axisPt[1], p[2] - axisPt[2]], t = dot3(v, axisDir); return Math.hypot(v[0] - t * axisDir[0], v[1] - t * axisDir[1], v[2] - t * axisDir[2]); };
  for (const t of ps.tips[s]) assert.ok(off(t) < rb + 0.03, `${label} : bout du doigt à ${off(t).toFixed(3)} de la barre`);
  const thumbTip = ps.tipOf(H.thumb[2]);
  assert.ok(off(thumbTip) < rb + 0.035, `${label} : pouce à ${off(thumbTip).toFixed(3)}`);
  assert.ok(Math.abs(dot3(ps.gax[s], axisDir)) > 0.9, `${label} : jointures en travers de la barre`);
}

test("mains : fermées sur la barre, l'haltère, la barre de traction ; prise pronation, supination ou neutre", () => {
  for (const [id, p] of [["deadlift", 0.5], ["bench", 0.5], ["row", 0.3], ["ohp", 0.5], ["pullup", 0.5], ["barbell_curl", 0.6]]) {
    // la barre : le long cylindre de métal en travers du corps (pas les montants)
    const ps = pose(id, p), gear = gearOf(withGrip(id), R0, ps, ps.J), bar = gear.find(g => g.k === "cyl" && g.col === "metal" && Math.abs(g.m[0]) > 1);
    assert.ok(bar, `${id} : barre`);
    const ax = [bar.m[0], bar.m[3], bar.m[6]].map(x => x / Math.hypot(bar.m[0], bar.m[3], bar.m[6]));
    assert.equal(ps.J.hands.r.mode, "grip"); assert.equal(ps.J.hands.l.mode, "grip");
    for (const s of ["r", "l"]) closedOn(ps, s, bar.c, ax, 0.014, `${id} ${s}`);
  }
  // haltères : la poignée passe dans le poing
  for (const [id, p] of [["db_bench", 0.5], ["curl", 0.5], ["farmer", 0.5], ["lateral", 1]]) {
    const ps = pose(id, p);
    for (const s of ["r", "l"]) closedOn(ps, s, ps.grip[s], ps.gax[s], 0.016, `${id} ${s}`);
  }
  // prise : pronation au soulevé de terre (dos des mains vers l'avant), supination au curl, neutre au farmer
  const pron = (id, p, s = "r") => { const ps = pose(id, p); return R0.hands[s].sg * ps.tw[s] * 180 / Math.PI; };
  assert.ok(pron("deadlift", 0.5) > 150, `soulevé de terre ${pron("deadlift", 0.5)}`);
  assert.ok(pron("barbell_curl", 0.5) < 40, `curl ${pron("barbell_curl", 0.5)}`);
  assert.ok(Math.abs(pron("farmer", 0.5) - 90) < 35, `farmer ${pron("farmer", 0.5)}`);
  assert.ok(Math.abs(pron("hammer", 0.5) - 90) < 35, `curl marteau ${pron("hammer", 0.5)}`);
  const dl = pose("deadlift", 0.5);
  assert.ok(apply(dl.R[I.hand_r], R0.hands.r.n)[2] < -0.5, "soulevé de terre : paumes vers les jambes");
  assert.equal(gripOf("chinup"), "under"); assert.equal(gripOf("pullup"), "over"); assert.equal(gripOf("hammer"), "neutral");
});

test("mains : à plat au sol (pompes, planche), réunies sur un objet tenu à deux mains, détendues sinon", () => {
  for (const [id, p] of [["pushup", 0.5], ["mountain", 0.3], ["down_dog", 0.5]]) {
    const ps = pose(id, p);
    for (const s of ["r", "l"]) {
      assert.ok(ps.J.hands[s].planted > 0.9, `${id} : main posée`);
      assert.ok(apply(ps.R[R0.hands[s].hand], R0.hands[s].n)[1] < -0.8, `${id} : paume vers le sol`);
      for (const t of ps.tips[s]) assert.ok(t[1] < 0.09, `${id} : doigts au sol (${t[1].toFixed(3)})`);
    }
  }
  for (const id of ["kb_swing", "goblet", "overhead_ext"]) {
    const ps = pose(id, 0.5);
    assert.ok(dist(ps.grip.r, ps.grip.l) < 0.16, `${id} : mains réunies (${dist(ps.grip.r, ps.grip.l).toFixed(3)})`);
  }
  const st = pose("air_squat", 0);
  assert.equal(st.J.hands.r.mode, "free"); assert.ok(st.J.hands.r.planted < 0.1, "debout : main détendue");
});

test("body.bin : deux os, un poids et la vrille par sommet ; les os du squelette d'un seul bloc, chaque phalange sur la sienne", () => {
  const buf = fs.readFileSync(new URL("../assets/anatomy/body.bin", import.meta.url));
  const { v, off } = meta;
  assert.equal(buf.length, off.skin + v * 4);
  const skin = new Uint8Array(buf.buffer, buf.byteOffset + off.skin, v * 4), nor = new Int8Array(buf.buffer, buf.byteOffset + off.nor, v * 4);
  let rigid = 0, bones = 0, twist = 0;
  const farm = [I.farm_r, I.farm_l], used = new Set();
  for (let i = 0; i < v; i++) {
    const b0 = skin[i * 4], b1 = skin[i * 4 + 1], tw = skin[i * 4 + 3];
    assert.ok(b0 < 31 + 24 && b1 < 31 + 24, `sommet ${i}`);
    assert.ok(!(b0 >= meta.frow && b0 < 31) && !(b1 >= meta.frow && b1 < 31), "les rangées de phalanges n'ont pas de sommets en propre");
    used.add(b0);
    if (nor[i * 4 + 3] === 0) { bones++; if (skin[i * 4 + 2] === 255) rigid++; }
    // la vrille ne concerne que l'avant-bras, du bon côté
    if (tw) { twist++; const side = tw > 127 ? 1 : 0; assert.ok(b0 === farm[side] || b1 === farm[side], `vrille hors de l'avant-bras ${i}`); }
    else assert.ok(b0 !== farm[0] && b1 !== farm[0] && b0 !== farm[1] && b1 !== farm[1], `avant-bras sans vrille ${i}`);
  }
  assert.equal(rigid, bones, "un os du squelette suit un seul segment");
  assert.ok(twist > 2000, `sommets de l'avant-bras ${twist}`);
  for (let k = 0; k < 24; k++) assert.ok(used.has(31 + k), `phalange ${k} sans sommet`);
});

const gearAt = (id, p) => { const ps = pose(id, p); return gearOf(withGrip(id), R0, ps, ps.J); };
const axisOf = g => { const l = Math.hypot(g.m[0], g.m[3], g.m[6]); return [g.m[0] / l, g.m[3] / l, g.m[6] / l]; };
const lenOf = g => Math.hypot(g.m[0], g.m[3], g.m[6]);
const radOf = g => Math.hypot(g.m[1], g.m[4], g.m[7]);

test("matériel : chaque maillage a ses faces tournées vers l'extérieur, comme ses normales", () => {
  for (const [k, m] of Object.entries(gearMeshes())) {
    let n = 0;
    for (let t = 0; t < m.idx.length; t += 3) {
      const [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]].map(i => [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]]);
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(...g) < 1e-9) continue; // triangle plat (sur l'axe)
      const nv = [0, 1, 2].map(j => [m.idx[t], m.idx[t + 1], m.idx[t + 2]].reduce((s, i) => s + m.nor[i * 4 + j], 0));
      assert.ok(dot3(g, nv) > 0, `${k} : triangle ${t / 3} à l'envers`);
      n++;
    }
    assert.ok(n > 10, `${k} : ${n} triangles`);
    for (let i = 0; i < m.nor.length; i += 4) assert.ok(Math.abs(Math.hypot(m.nor[i], m.nor[i + 1], m.nor[i + 2]) - 1) < 1e-6, `${k} : normale ${i / 4}`);
  }
});

test("matériel : chaque pièce de chaque exercice a son maillage et sa matière", () => {
  const meshes = gearMeshes(), kinds = new Set(), cols = new Set();
  for (const id of Object.keys(MOVES)) for (const p of [0, 0.5, 1]) for (const g of gearAt(id, p)) {
    assert.ok(meshes[g.k], `${id} : pièce « ${g.k} » sans maillage`);
    assert.ok(GEAR_COL[g.col] && GEAR_MAT[g.col], `${id} : matière « ${g.col} » inconnue`);
    kinds.add(g.k); cols.add(g.col);
  }
  for (const k of ["plate", "hex", "bell", "pulley", "tire"]) assert.ok(kinds.has(k), `aucun exercice ne montre « ${k} »`);
  for (const c of ["chrome", "knurl", "iron", "stack", "wood"]) assert.ok(cols.has(c), `aucune pièce en « ${c} »`);
});

test("matériel : barre olympique (manche, moletage, manchons, deux disques à moyeu et un collier de chaque côté)", () => {
  const gear = gearAt("deadlift", 0), bar = gear.find(g => g.k === "cyl" && g.col === "metal" && lenOf(g) > 1);
  const ax = axisOf(bar), along = g => dot3([g.c[0] - bar.c[0], g.c[1] - bar.c[1], g.c[2] - bar.c[2]], ax);
  const plates = gear.filter(g => g.k === "plate").sort((a, b) => along(a) - along(b));
  assert.equal(plates.length, 4);
  assert.ok(Math.abs(along(plates[0]) + along(plates[3])) < 1e-6 && Math.abs(along(plates[1]) + along(plates[2])) < 1e-6, "disques symétriques");
  assert.ok(Math.abs(Math.abs(along(plates[1])) - 0.7175) < 1e-3, "grand disque contre l'épaulement (0,69 m du milieu)");
  assert.ok(radOf(plates[1]) > radOf(plates[0]) && plates.every(g => Math.abs(dot3(axisOf(g), ax)) > 0.999), "grand disque dedans, petit dehors, dans l'axe");
  for (const pl of plates) assert.ok(gear.some(g => g.col === "chrome" && Math.abs(along(g) - along(pl)) < 1e-6 && radOf(g) < radOf(pl) * 0.4 && lenOf(g) > lenOf(pl)), "moyeu en métal");
  const out = Math.max(...plates.map(g => Math.abs(along(g))));
  assert.equal(gear.filter(g => g.col === "chrome" && Math.abs(along(g)) > out && radOf(g) === 0.04).length, 2, "un collier de chaque côté");
  assert.equal(gear.filter(g => g.col === "knurl").length, 2, "moletage sous les mains");
  // le sol : disques posés (le bas du grand disque au ras du sol, au départ du soulevé de terre)
  assert.ok(Math.abs(plates[1].c[1] - radOf(plates[1])) < 0.06, `disque au sol (${(plates[1].c[1] - radOf(plates[1])).toFixed(3)})`);
});

test("matériel : haltères hexagonaux dans le poing, kettlebell qui pend sous la main", () => {
  const ps = pose("curl", 0.5), gear = gearOf(withGrip("curl"), R0, ps, ps.J);
  for (const s of ["r", "l"]) {
    const heads = gear.filter(g => g.k === "hex" && dist(g.c, ps.grip[s]) < 0.15);
    assert.equal(heads.length, 2, `curl ${s} : deux têtes`);
    const mid = heads[0].c.map((x, i) => (x + heads[1].c[i]) / 2);
    assert.ok(dist(mid, ps.grip[s]) < 1e-6, `curl ${s} : la poignée passe dans le poing`);
    assert.ok(Math.abs(dot3(dir(heads[0].c, heads[1].c), ps.gax[s])) > 0.999, `curl ${s} : têtes dans l'axe de la prise`);
  }
  const kp = pose("kb_swing", 0.5), kg = gearOf(withGrip("kb_swing"), R0, kp, kp.J), bell = kg.find(g => g.k === "bell");
  assert.ok(bell && bell.col === "iron", "boule en fonte");
  const hand = kp.grip.r.map((x, i) => (x + kp.grip.l[i]) / 2), d = dist(bell.c, hand);
  assert.ok(d > 0.14 && d < 0.2, `boule à ${d.toFixed(3)} m de la poignée`);
});

test("matériel : la pile de plaques monte pendant l'effort, le banc tient sur ses pieds", () => {
  const stack = p => gearAt("lat_pull", p).filter(g => g.col === "stack").map(g => g.c[1]).sort((a, b) => a - b);
  const s0 = stack(0), s1 = stack(1);
  assert.equal(s0.length, 12);
  assert.ok(s0.slice(0, 7).every((y, i) => Math.abs(y - s1[i]) < 1e-9), "le bas de la pile ne bouge pas");
  assert.ok(s1[11] - s0[11] > 0.15, `le haut de la pile monte (${(s1[11] - s0[11]).toFixed(3)} m)`);
  const bench = gearAt("bench", 0.5), feet = bench.filter(g => g.k === "box" && g.col === "frame" && g.c[1] < 0.03);
  assert.ok(feet.length >= 2, "barres d'appui au sol");
  assert.ok(bench.filter(g => g.k === "box" && g.col === "frame" && g.c[1] > 0.1 && Math.abs(g.c[1] - Math.hypot(g.m[1], g.m[4], g.m[7]) / 2) < 1e-6).length >= 2, "montants qui touchent le sol");
});

/* ---------- Démos précises : ce que le modèle (aux proportions du sien) garde du dessin ---------- */
const frames = id => Array.from({ length: 9 }, (_, i) => pose(id, i / 8));
const mid3 = (a, b) => a.map((x, i) => (x + b[i]) / 2);
const span = a => Math.max(...a) - Math.min(...a);

test("démos précises : une prise d'une largeur donnée ne glisse pas sur la barre, serrée plus étroite que large", () => {
  const W = {};
  for (const id of ["bench", "close_grip", "ohp", "lat_pull", "pullup", "chinup", "close_pulldown", "upright_row"]) {
    const w = frames(id).map(q => Math.abs(q.grip.r[0] - q.grip.l[0]));
    W[id] = w[0];
    assert.ok(span(w) < 0.01, `${id} : les poings glissent de ${span(w).toFixed(3)} m`);
    assert.ok(Math.abs(w[0] - 2 * MOVES[id].gw * SCALE) < 0.02, `${id} : écart ${w[0].toFixed(3)} m`);
  }
  assert.ok(W.close_grip < W.bench - 0.15 && W.chinup < W.pullup - 0.15 && W.close_pulldown < 0.2, JSON.stringify(W));
});

test("démos précises : mains posées qui restent en place, doigts au sol, coudes et pieds au-dessus", () => {
  for (const [id, slide] of [["pushup", 0.02], ["diamond", 0.05], ["pike", 0.05], ["down_dog", 0.035], ["mountain", 0.02], ["cat_cow", 0.035]]) {
    const F = frames(id);
    for (const s of ["r", "l"]) {
      const h = R0.hands[s].hand, h0 = F[0].P[h];
      F.forEach((q, i) => {
        assert.ok(dist(q.P[h], h0) < slide, `${id} à ${i / 8} : la main ${s} glisse de ${dist(q.P[h], h0).toFixed(3)} m`);
        assert.ok(Math.min(...q.tips[s].map(t => t[1])) < 0.025, `${id} à ${i / 8} : doigts ${s} en l'air`);
        assert.ok(q.P[I["farm_" + s]][1] > 0.03, `${id} à ${i / 8} : coude ${s} dans le sol`);
      });
    }
  }
  // pompes diamant : les index se touchent au milieu, les pouces aussi
  const dm = pose("diamond", 0.5), H = R0.hands;
  assert.ok(dist(dm.tips.r[0], dm.tips.l[0]) < 0.03, "index qui se touchent");
  assert.ok(dist(dm.tipOf(H.r.thumb[2]), dm.tipOf(H.l.thumb[2])) < 0.05, "pouces qui se touchent");
  assert.ok(Math.abs(mid3(dm.tips.r[0], dm.tips.l[0])[0]) < 0.05, "sous le milieu de la poitrine");
});

test("démos précises : pieds et genoux posés comme sur le dessin, jamais dans le sol", () => {
  for (const id of Object.keys(MOVES)) for (let i = 0; i <= 8; i += 2) {
    const q = pose(id, i / 8);
    for (const s of ["r", "l"]) {
      assert.ok(q.P[I["shin_" + s]][1] > 0.04, `${id} à ${i / 8} : genou ${s} dans le sol (${q.P[I["shin_" + s]][1].toFixed(3)})`);
      for (const p of q.sole(s)) assert.ok(p[1] > -0.01, `${id} à ${i / 8} : pied ${s} dans le sol (${p[1].toFixed(3)})`);
    }
  }
  // bas de la fente : le genou arrière frôle le sol, la pointe du pied arrière y est posée
  const lu = pose("lunge", 1);
  assert.ok(lu.P[I.shin_l][1] < 0.1, `genou arrière à ${lu.P[I.shin_l][1].toFixed(3)} m`);
  assert.ok(Math.abs(lu.sole("l")[1][1]) < 0.01, "pointe du pied arrière au sol");
  // assis vus de face : bassin sur le siège (ou le sol), là où le dessin l'assoit ; pieds à plat au sol
  for (const id of ["pec_deck", "lateral_machine", "russian_twist"]) {
    const q = pose(id, 0.5);
    assert.ok(Math.abs(q.P[I.pelvis][1] - q.J.pelvis[1]) < 0.01, `${id} : assis à ${q.P[I.pelvis][1].toFixed(3)} m`);
    for (const s of ["r", "l"]) for (const p of q.sole(s)) assert.ok(Math.abs(p[1]) < 0.02, `${id} : pied ${s} à ${p[1].toFixed(3)} m du sol`);
  }
  // papillon : plantes des pieds jointes devant le bassin, les genoux descendent vers le sol
  const b0 = pose("butterfly", 0), b1 = pose("butterfly", 1);
  assert.ok(Math.abs(b0.P[I.foot_r][0] - b0.P[I.foot_l][0]) < 0.16 && b0.P[I.foot_r][2] > 0.08, "pieds joints devant le bassin");
  assert.ok(b1.P[I.shin_r][1] < b0.P[I.shin_r][1] - 0.05, "les genoux descendent");
});

test("démos précises : suspendu à la barre, les poings ne la quittent pas, les pieds ne touchent pas le sol", () => {
  for (const id of ["pullup", "chinup", "dead_hang", "hanging_raise"]) {
    const F = frames(id), g0 = mid3(F[0].grip.r, F[0].grip.l);
    for (const q of F) {
      assert.ok(dist(mid3(q.grip.r, q.grip.l), g0) < 0.005, `${id} : la barre bouge`);
      for (const s of ["r", "l"]) for (const p of q.sole(s)) assert.ok(p[1] > 0.03, `${id} : pied ${s} à ${p[1].toFixed(3)} m du sol`);
    }
    // la barre a monté pour ça : ses montants vont toujours du sol jusqu'à elle
    const posts = gearOf(withGrip(id), R0, F[0], F[0].J).filter(g => g.k === "cyl" && g.col === "frame" && Math.abs(axisOf(g)[1]) > 0.99);
    assert.ok(posts.some(g => Math.abs(g.c[1] - lenOf(g) / 2) < 0.01 && g.c[1] + lenOf(g) / 2 > g0[1] - 0.15), `${id} : montant du sol à la barre`);
  }
});

test("démos précises : ce que le dessin ne montre pas (sumo, russian twist, tête qui tourne, Arnold, pec deck…)", () => {
  const deg = 180 / Math.PI;
  // soulevé de terre sumo : pieds très écartés, pointes ouvertes, à plat
  const su = pose("sumo_deadlift", 0), dl = pose("deadlift", 0), wide = q => Math.abs(q.P[I.foot_r][0] - q.P[I.foot_l][0]);
  assert.ok(wide(su) > wide(dl) + 0.3, `sumo : ${wide(su).toFixed(3)} m`);
  for (const s of ["r", "l"]) {
    const [h, t] = su.sole(s);
    assert.ok(Math.atan2(Math.abs(t[0] - h[0]), t[2] - h[2]) * deg > 25, `sumo : pointe ${s} ouverte`);
    for (const p of [h, t]) assert.ok(Math.abs(p[1]) < 0.015, `sumo : pied ${s} à plat`);
  }
  // russian twist (positions 3D propres) : assis sur les fesses, la ligne des épaules tourne d'un côté puis de l'autre
  const tw = p => { const q = pose("russian_twist", p); return Math.atan2(q.P[I.uarm_l][2] - q.P[I.uarm_r][2], q.P[I.uarm_l][0] - q.P[I.uarm_r][0]) * deg; };
  assert.ok(tw(0) < -25 && tw(0.5) > 25 && tw(1) < -25, `russian twist : ${tw(0).toFixed(0)}° / ${tw(0.5).toFixed(0)}°`);
  assert.ok(pose("russian_twist", 0).P[I.pelvis][1] < 0.15, "assis au sol");
  // rotation du cou : la tête regarde d'un côté puis de l'autre
  const yaw = p => { const R = pose("neck_rot", p).R[I.head]; return Math.atan2(R[2], R[8]) * deg; };
  assert.ok(yaw(0) < -45 && yaw(1) > 45, `tête : ${yaw(0).toFixed(0)}° → ${yaw(1).toFixed(0)}°`);
  // développé Arnold : la prise tourne (paumes vers soi en bas, vers l'avant en haut)
  const pr = p => R0.hands.r.sg * pose("arnold", p).tw.r * deg;
  assert.ok(pr(1) - pr(0) > 120, `Arnold : ${pr(0).toFixed(0)}° → ${pr(1).toFixed(0)}°`);
  // pec deck : coudes écartés au départ, qui se rejoignent devant la poitrine
  const pd = p => { const q = pose("pec_deck", p); return [Math.abs(q.P[I.farm_r][0] - q.P[I.farm_l][0]), q.P[I.farm_r][2] - q.P[I.uarm_r][2]]; };
  assert.ok(pd(0)[0] > 0.6 && pd(1)[0] < 0.25 && pd(1)[1] > 0.15, `pec deck : ${pd(0)} → ${pd(1)}`);
  // oiseau : buste penché en avant
  const rd = pose("rear_delt", 0), t = dir(rd.P[I.pelvis], rd.P[I.neck]);
  assert.ok(Math.acos(t[1]) * deg > 45 && t[2] > 0.5, `oiseau : buste ${t.map(x => x.toFixed(2))}`);
  // grenouille : genoux très écartés, au sol ; adductor rock : un genou au sol, l'autre jambe tendue sur le côté
  const fr = pose("frog", 0.5), ar = pose("adductor_rock", 0.5);
  assert.ok(Math.abs(fr.P[I.shin_r][0] - fr.P[I.shin_l][0]) > 0.7 && Math.max(fr.P[I.shin_r][1], fr.P[I.shin_l][1]) < 0.1, "grenouille");
  assert.ok(Math.min(ar.P[I.shin_r][1], ar.P[I.shin_l][1]) < 0.1 && Math.max(ar.P[I.shin_r][1], ar.P[I.shin_l][1]) > 0.2, "adductor rock");
  // Pallof : les deux poings sur la même poignée, poussée loin devant la poitrine
  const pa0 = pose("pallof", 0), pa1 = pose("pallof", 1), front = q => mid3(q.grip.r, q.grip.l)[2] - q.P[I.chest][2];
  assert.ok(dist(pa1.grip.r, pa1.grip.l) < 0.12 && front(pa1) > front(pa0) + 0.25, "Pallof");
  // chaque exercice a sa propre démo, pas celle d'un autre
  for (const [a, b] of [["chinup", "pullup"], ["close_grip", "bench"], ["close_pulldown", "lat_pull"], ["diamond", "pushup"]]) assert.notEqual(MOVES[a], MOVES[b], `${a} = ${b}`);
});
