// Démos d'exercice en 3D : le corps anatomique (BodyParts3D / Z-Anatomy, js/body3d.js) fait le mouvement de la démo.
// À chaque image, la position dessinée (js/body.js : angles des os, de profil ou de face) est « relevée » en 3D : la
// profondeur vient des raccourcis de perspective du dessin (un bras raccourci de profil s'écarte du corps). Le squelette
// du modèle (placé sur les vrais os par tools/anatomy/export_web.py) prend ces directions : bassin et buste d'un bloc (le
// haut du dos s'enroule avec « spine »), bras et jambes pliés dans leur plan, pieds dans le prolongement. Les mains ont
// leurs doigts : fermées sur la barre, l'haltère ou la poignée (les doigts s'enroulent jusqu'à toucher la barre, le pouce
// se referme dessus), à plat sur le sol ou un appui, détendues sinon ; l'avant-bras tourne (pronation, supination) pour
// que les jointures suivent la barre, en prise pronation, supination ou neutre selon l'exercice. La carte graphique
// déforme le corps : chaque sommet suit deux os, avec un poids, et l'avant-bras se vrille progressivement du coude au
// poignet. Le matériel (barre, haltères, banc, poulies…) est fait de cylindres et de boîtes. Les muscles ont la couleur
// de leur rôle (comme la planche) et l'agoniste s'allume pendant l'effort.
// Le calcul de la pose (lift, retarget, gearOf) est pur et testé dans Node ; mountDemo3D dessine en WebGL.
import { solve, sample, solveFront, sampleFront, at as at2d, L, FLOOR, FSTAND } from "./body.js";
import { mul, perspective, lookAt, orbitEye, glContext, glProgram, glDrew, glError, pos4 } from "./body3d.js";

export const SCALE = 0.0203; // mètres par unité du dessin (cuisse et jambe du modèle / du dessin)
const RAD = Math.PI / 180;

/* ---------- Petits vecteurs et matrices 3 × 3 (ligne par ligne) ---------- */
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = (a, fb = [0, 1, 0]) => { const l = len(a); return l > 1e-9 ? scl(a, 1 / l) : fb; };
const mid = (a, b) => scl(add(a, b), 0.5);
const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mm = (A, B) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; return o; };
const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const tr = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
// rotation d'angle t autour de l'axe unitaire k (Rodrigues)
export function axisAngle(k, t) {
  const c = Math.cos(t), s = Math.sin(t), v = 1 - c, [x, y, z] = k;
  return [c + x * x * v, x * y * v - z * s, x * z * v + y * s, y * x * v + z * s, c + y * y * v, y * z * v - x * s, z * x * v - y * s, z * y * v + x * s, c + z * z * v];
}
// plus petite rotation qui amène la direction a sur la direction b
export function arc(a, b) {
  a = unit(a); b = unit(b);
  const c = dot(a, b);
  if (c > 1 - 1e-9) return ID;
  if (c < -1 + 1e-9) return axisAngle(unit(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])), Math.PI);
  const k = cross(a, b);
  return axisAngle(unit(k), Math.atan2(len(k), c));
}
// rotation qui amène le repère (direction da, normale na) sur (db, nb) : un membre plié dans son plan, sans vrille
export function frame(da, na, db, nb) {
  const base = (d, n) => { d = unit(d); const n2 = unit(sub(n, scl(d, dot(n, d))), unit(cross(d, [0, 0, 1]))); return [d, n2, cross(d, n2)]; };
  const [a1, a2, a3] = base(da, na), [b1, b2, b3] = base(db, nb);
  // R = B · Aᵀ
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = b1[r] * a1[c] + b2[r] * a2[c] + b3[r] * a3[c];
  return o;
}
const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
// quaternion [x, y, z, w] d'une rotation 3 × 3
export function quatOf(R) {
  const [a, b, c, d, e, f, g, h, i] = R, tr = a + e + i;
  let q;
  if (tr > 0) { const k = Math.sqrt(tr + 1) * 2; q = [(h - f) / k, (c - g) / k, (d - b) / k, k / 4]; }
  else if (a > e && a > i) { const k = Math.sqrt(1 + a - e - i) * 2; q = [k / 4, (b + d) / k, (c + g) / k, (h - f) / k]; }
  else if (e > i) { const k = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / k, k / 4, (f + h) / k, (c - g) / k]; }
  else { const k = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / k, (f + h) / k, k / 4, (d - b) / k]; }
  const l = Math.hypot(...q);
  return q.map(x => x / l);
}
// angle de la rotation R autour de l'axe a (décomposition « vrille × reste »), dans ]-π, π]
const twistOf = (R, a) => { const q = quatOf(R); return 2 * Math.atan2(q[0] * a[0] + q[1] * a[1] + q[2] * a[2], q[3]); };
// interpolation de deux rotations (quaternions), t ∈ [0, 1]
function slerpR(A, B, t) {
  if (t <= 0) return A; if (t >= 1) return B;
  const qa = quatOf(A); let qb = quatOf(B), c = qa.reduce((s, x, k) => s + x * qb[k], 0);
  if (c < 0) { qb = qb.map(x => -x); c = -c; }
  const th = Math.acos(Math.min(1, c)), sn = Math.sin(th);
  const w = sn < 1e-6 ? [1 - t, t] : [Math.sin((1 - t) * th) / sn, Math.sin(t * th) / sn];
  const [x, y, z, ww] = qa.map((v, k) => w[0] * v + w[1] * qb[k]), l = Math.hypot(x, y, z, ww);
  return axisAngleQ([x / l, y / l, z / l, ww / l]);
}
const axisAngleQ = ([x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];

/* ---------- Du dessin à la 3D ---------- */
// Repère 3D (celui du modèle dans l'app) : x vers la gauche du sportif, y vers le haut, z vers l'avant ; sol en y = 0.
const hyp = (l, d) => Math.sqrt(Math.max(0, l * l - d * d));
const d2 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const dirA = a => [Math.sin(a * RAD), -Math.cos(a * RAD)];
const SH = 7.4, HP = 3.8; // demi-largeur d'épaules et de hanches du dessin (vue de face)
const topBend = spine => Math.atan2(4 * (((spine || 0) / 90) * L.torso * 0.2), L.torso) / RAD; // comme body.js
export const isTop = move => move.label === "Vue de dessus";

// Profil : le sportif regarde vers la droite du dessin (+z) ; on voit son côté droit (-x), le côté « 2 » est le gauche.
// Un os raccourci de profil sort du plan : il s'écarte du corps (coudes ouverts au développé couché…).
// Un seul objet tenu à deux mains (kettlebell, haltère tenu par le disque) : les mains se rejoignent au milieu
const holdsTwoHanded = move => (move.gear || []).some(g => (g.k === "kb" && g.rel == null) || (g.k === "db" && g.r));
const HOLD_W = 2.2; // demi-écart des mains qui tiennent le même objet (unités du dessin, ≈ 4,5 cm)
// Ce que le profil ne montre pas (propriétés du mouvement) : gw, demi-écart des mains (prise serrée, pompes diamant) ;
// stance, demi-écart des chevilles (sumo : la jambe s'écarte autour de la hanche, le corps redescend pour garder les pieds
// au sol) ; toeOut, pointes de pied ouvertes (degrés) ; handIn, mains tournées vers l'intérieur (pompes diamant).
const rotZ = (o, v, a) => { const c = Math.cos(a), s = Math.sin(a), d = sub(v, o); return [o[0] + d[0] * c - d[1] * s, o[1] + d[0] * s + d[1] * c, v[2]]; };
const rotY = (o, v, a) => { const c = Math.cos(a), s = Math.sin(a), d = sub(v, o); return [o[0] + d[0] * c + d[2] * s, v[1], o[2] - d[0] * s + d[2] * c]; };
function widen(move, J) {
  const anchor = { ankle: "ankle_r", toe: "toe_r", knee: "knee_r" }[J.at], y0 = anchor ? J[anchor][1] : 0;
  for (const [s, sg] of [["r", -1], ["l", 1]]) {
    const hip = J["hip_" + s], v = sub(J["ankle_" + s], hip), r = Math.hypot(v[0], v[1]);
    const want = Math.asin(Math.min(1, Math.max(0, (move.stance * SCALE - sg * hip[0]) / Math.max(r, 1e-6)))), now = Math.atan2(sg * v[0], -v[1]);
    if (move.stance && want > now) for (const k of ["knee_", "ankle_", "heel_", "toe_"]) J[k + s] = rotZ(hip, J[k + s], sg * (want - now));
    if (move.toeOut) for (const k of ["heel_", "toe_"]) J[k + s] = rotY(J["ankle_" + s], J[k + s], sg * move.toeOut * RAD);
  }
  // pieds qui remontent en s'écartant : tout le corps redescend d'autant (le point d'appui reste au sol)
  const dy = anchor ? y0 - J[anchor][1] : 0;
  if (dy) for (const k of Object.keys(J)) if (Array.isArray(J[k]) && J[k].length === 3) J[k] = add(J[k], [0, dy, 0]);
}
function liftSide(move, p) {
  const j = solve(sample(move, p)), q = j.q, two = holdsTwoHanded(move);
  const W = (pt, lat) => [lat * SCALE, (FLOOR - pt[1]) * SCALE, (pt[0] - 50) * SCALE];
  const J = { kind: "side", at: q.at || "ankle", spine: q.spine || 0, shrug: q.shrug || 0 };
  for (const [s, k, sg] of [["r", "", -1], ["l", "2", 1]]) {
    const E = j["E" + k], Wr = j["W" + k], K = j["K" + k], A = j["A" + k];
    const sl = sg * SH, u = d2(j.S, E), f = d2(E, Wr);
    let el = sl + sg * hyp(L.uarm, u), wl = el + sg * hyp(L.farm, f);
    if (two) { wl = sg * HOLD_W; el = sl + (wl - sl) * (u / Math.max(1e-6, u + f)); } // les mains se rejoignent
    else if (move.gw) { // prise d'une largeur donnée : le coude reste au moins sur la ligne épaule-poignet (bras tendu)
      wl = sg * move.gw; const on = sl + (wl - sl) * (u / Math.max(1e-6, u + f));
      if (Math.abs(on) > Math.abs(el)) el = on;
    }
    const hl = sg * HP, kl = hl + sg * hyp(L.thigh, d2(j.H, K)), al = kl + sg * hyp(L.shin, d2(K, A));
    const hd = dirA((k ? q.farm2 : q.farm) + ((k ? q.hand2 ?? q.hand : q.hand) || 0));
    Object.assign(J, {
      ["shoulder_" + s]: W(j.S, sl), ["elbow_" + s]: W(E, el), ["wrist_" + s]: W(Wr, wl), ["tip_" + s]: W([Wr[0] + hd[0] * 7, Wr[1] + hd[1] * 7], wl),
      ["hip_" + s]: W(j.H, hl), ["knee_" + s]: W(K, kl), ["ankle_" + s]: W(A, al), ["heel_" + s]: W(j["heel" + k], al), ["toe_" + s]: W(j["toe" + k], al),
    });
  }
  J.pelvis = W(j.H, 0); J.neck = W(j.S, 0); J.head = W(j.C, 0);
  if (move.gw && !two) J.gw = move.gw * SCALE; // le transfert sur le modèle garde cet écart (voir retarget)
  if (move.stance || move.toeOut) widen(move, J);
  if (move.handIn) for (const [s, sg] of [["r", -1], ["l", 1]]) J["tip_" + s] = rotY(J["wrist_" + s], J["tip_" + s], -sg * move.handIn * RAD);
  // suspendu à une barre au-dessus de la tête (tractions, dead hang, relevés de genoux) : les poings ne la quittent pas ;
  // si elle monte (raise, voir retarget), ses montants s'allongent jusqu'au sol
  const bar = q.at === "shoulder" && (move.gear || []).find(g => g.k === "bar" && g.y != null && g.y < j.S[1]);
  if (bar) { J.at = "bar"; J.bar = W([bar.x, bar.y], 0); }
  J.map = pt => { const w = W(pt, 0); return J.raise ? [w[0], w[1] * (1 + J.raise / J.bar[1]), w[2]] : w; }; // un point du dessin (matériel fixe), au milieu du corps
  J.j = j;
  return J;
}
// Face (ou dos) : le plan du dessin est le plan frontal ; les coudes et les genoux pliés avancent vers nous.
// « Vue de dessus » : la même pose, couchée sur le dos (le devant du corps vers le haut).
// move.pose(p) : une pose de face calculée à chaque instant (la danse, dance.js) au lieu des positions clés
// Ce que le plan de face ne montre pas (body.js, FSTAND) : twist, rotation du haut du corps autour du buste (degrés, vers
// la gauche du sportif), que chaque bras suit (twL, twR : 0 → 1) ; recline, buste penché en arrière autour des hanches ;
// turn, la tête qui tourne.
const rotAxis = (o, k, a, v) => add(o, mv(axisAngle(k, a), sub(v, o)));
function turnUpper(J, q, back) {
  const tw = (q.twist || 0) * RAD, rc = (q.recline || 0) * RAD;
  if (!tw && !rc) return;
  // couché sur le côté, le buste roule sur le sol : il tourne autour d'une ligne à mi-hauteur entre la colonne et le sol
  const up = unit(sub(J.neck, J.pelvis)), o = Math.abs(up[1]) < 0.5 ? [J.pelvis[0], J.pelvis[1] / 2, J.pelvis[2]] : J.pelvis;
  const lat = unit(sub(J.hip_l, J.hip_r));
  const turn = (v, a) => rotAxis(o, up, a, v), lean = v => rotAxis(J.pelvis, lat, -rc, v);
  for (const s of ["r", "l"]) {
    const S = J["shoulder_" + s], S2 = turn(S, tw), a = tw * (q["tw" + ((s === "r") === !back ? "L" : "R")] ?? 1);
    for (const k of ["elbow_", "wrist_", "tip_"]) J[k + s] = lean(add(S2, mv(axisAngle(up, a), sub(J[k + s], S))));
    J["shoulder_" + s] = lean(S2);
  }
  J.neck = lean(turn(J.neck, tw)); J.head = lean(turn(J.head, tw));
}
function liftFront(move, p) {
  const top = isTop(move), q0 = move.pose ? { ...FSTAND, ...move.pose(p) } : sampleFront(move, p), q = top ? { ...q0, rot: 0 } : q0;
  const j = solveFront(q), a = (q.rot || 0) * RAD, [cx, cy] = j.P;
  const rot = ([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
  const mx = move.back ? -1 : 1; // de face, la gauche de l'image est la droite du sportif ; de dos, sa gauche
  const W = (pt, z = 0) => { const r = rot(pt); return [mx * (r[0] - 50) * SCALE, (FLOOR - r[1]) * SCALE, z * SCALE]; };
  const J = { kind: top ? "top" : "front", at: "pelvis", spine: 0, shrug: q.shrug || 0 };
  const down = unit(sub(W([cx, cy + 10]), W([cx, cy]))), fwd = [0, 0, 1];
  for (const [s, k] of move.back ? [["l", "L"], ["r", "R"]] : [["r", "L"], ["l", "R"]]) {
    const S = j["S" + k], E = j["E" + k], Wr = j["W" + k], H = j["H" + k], K = j["K" + k], A = j["A" + k];
    const ez = hyp(L.uarm, d2(S, E)), wz = ez + hyp(L.farm, d2(E, Wr));
    const kz = hyp(L.thigh, d2(H, K)), az = kz - hyp(L.shin, d2(K, A));
    const e3 = W(E, ez), w3 = W(Wr, wz), a3 = W(A, az);
    Object.assign(J, {
      ["shoulder_" + s]: W(S), ["elbow_" + s]: e3, ["wrist_" + s]: w3, ["tip_" + s]: add(w3, scl(unit(sub(w3, e3)), 7 * SCALE)),
      ["hip_" + s]: W(H), ["knee_" + s]: W(K, kz), ["ankle_" + s]: a3,
      ["heel_" + s]: add(a3, add(scl(down, L.ankle * SCALE), scl(fwd, -3.2 * SCALE))), ["toe_" + s]: add(a3, add(scl(down, L.ankle * SCALE), scl(fwd, 8.8 * SCALE))),
    });
  }
  J.pelvis = W(j.P); J.neck = W(j.S0); J.head = W(j.C);
  // assis (cuisses vers nous) : posé par le bassin sur le siège ou le sol ; le dessin descend les pieds plus bas que le
  // sol (perspective), le modèle les pose dessus (retarget). Debout : posé par les pieds.
  J.seated = (J.knee_r[2] + J.knee_l[2]) / 2 > 0.15;
  turnUpper(J, q, move.back);
  J.turn = (q.turn || 0) * mx;
  J.map = pt => W(pt);
  // matériel fixe (tapis, siège, dossier, poulies) : il ne tourne pas avec le corps (planche latérale…)
  J.fixed = pt => [mx * (pt[0] - 50) * SCALE, (FLOOR - pt[1]) * SCALE, 0];
  J.j = j;
  if (top) { // couché sur le dos : (x, y, z) → (x, z, -y) autour du bassin ; la tête part vers -z ; sur un banc (coussin
    // dessiné sous le buste) le bassin est à hauteur de banc, les pieds au sol ; sinon couché au sol (tapis)
    const P0 = J.pelvis, h = (move.gear || []).some(g => g.k === "rect" && !(g.cls || "").includes("mat")) ? 0.53 : 0.1;
    for (const k of Object.keys(J)) if (Array.isArray(J[k]) && J[k].length === 3) { const r = sub(J[k], P0); J[k] = [P0[0] + r[0], h + r[2], -r[1]]; }
    J.map = J.fixed = null;
  }
  return J;
}
// keys3d : positions clés propres à la 3D, quand le dessin triche pour montrer le geste à plat (russian twist : le buste
// penché sur le côté dessine la rotation que la 3D fait vraiment)
const K3 = new WeakMap();
const keys3d = move => { if (!move.keys3d) return move; let m = K3.get(move); if (!m) K3.set(move, (m = { ...move, keys: move.keys3d })); return m; };
export function lift(move, p) {
  const m3 = keys3d(move), J = m3.view === "front" ? liftFront(m3, p) : liftSide(m3, p);
  J.move = move;
  J.hands = handPlan(move, J);
  J.grip = move.grip || "over";
  // aim3d : prise qui tourne pendant le mouvement (degrés de pronation au début et à la fin : 0 paume vers soi, 90 paumes
  // face à face, 180 paume en avant ; développé Arnold)
  if (move.aim3d) J.aim = (move.aim3d[0] + (move.aim3d[1] - move.aim3d[0]) * Math.max(0, Math.min(1, p))) * RAD;
  J.p = p; // avancement du geste (la pile de plaques monte avec)
  return J;
}

/* ---------- Ce que fait chaque main ---------- */
// « grip » : fermée sur une barre, un haltère, une poignée (axe imposé par le matériel ou choisi selon la prise ; rb :
// rayon de ce qu'on tient) ; « cup » : en coupe sous un haltère tenu par le disque, ou sous la barre en rack ; « free » :
// ni l'un ni l'autre, à plat (planted = 1) quand elle s'appuie sur le sol ou un appui, détendue sinon.
const RB = { plate: 0.014, bar: 0.016, db: 0.016, kb: 0.018, cable: 0.015, band: 0.015, line: 0.016, rope: 0.014, wave: 0.02, roller: 0.015, dip: 0.02 };
const HELD = new Set(["plate", "db", "kb", "cable", "band", "bar", "line", "rope", "wave", "roller"]);
// De profil, le bras éloigné fait-il le même geste que le proche (mains au même endroit du dessin) ? De face : oui.
const handsTogether = J => J.kind !== "side" || (J.j?.W && J.j?.W2 && Math.hypot(J.j.W[0] - J.j.W2[0], J.j.W[1] - J.j.W2[1]) < 3);
// Mains qui tiennent un haltère : celle du dessin ; de profil, les deux si le bras éloigné fait le même geste (curl…)
function dbHands(move, g, together) {
  const n = refName(g.at);
  if (!g.at) return g.side === 0 ? ["r"] : g.side === 1 ? ["l"] : ["r", "l"];
  if (n === "W2") return ["l"];
  const other = (move.gear || []).some(o => o !== g && o.k === "db" && refName(o.at) === "W2");
  return n === "W" && together && !other ? ["r", "l"] : ["r"];
}
export function handPlan(move, J) {
  const side = J.kind === "side", j = J.j || {}, H = {}, lateral = [1, 0, 0];
  const set = (s, h) => { if (!H[s]) H[s] = h; };
  const both = h => { set("r", h); set("l", h); };
  const together = handsTogether(J);
  const across = side ? lateral : unit(sub(J.wrist_l, J.wrist_r)); // barre tenue à deux mains
  const front = s => (s === "WL" ? (move.back ? "l" : "r") : (move.back ? "r" : "l")); // main gauche / droite de l'image
  for (const g of (move.gear || []).filter(g => HELD.has(g.k))) {
    const n = refName(g.at);
    if (g.k === "plate") both(n === "rack" ? { mode: "cup" } : { mode: "grip", rb: RB.plate, axis: across, reach: side && (n === "back" || n === "hips") ? n : null });
    else if (g.k === "db") {
      if (g.r) { both({ mode: "cup" }); continue; } // haltère tenu par le disque, à deux mains
      for (const s of dbHands(move, g, together)) set(s, { mode: "grip", rb: RB.db });
    } else if (g.k === "kb") {
      const s = n === "W2" ? "l" : "r";
      set(s, { mode: "grip", rb: RB.kb, axis: side ? lateral : null });
      if (g.rel == null) set(s === "r" ? "l" : "r", { mode: "grip", rb: RB.kb, axis: side ? lateral : null }); // à deux mains
    } else if (g.k === "cable" || g.k === "band") {
      if (side ? g.to === "W" : !["A", "K"].includes(g.to) && !g.ankles) {
        if (side || !g.from) both({ mode: "grip", rb: RB[g.k], ...(["lat", "bar"].includes(move.att) ? { axis: across } : {}) });
        else (g.to || ["WL", "WR"]).forEach(t => set(front(t), { mode: "grip", rb: RB[g.k] }));
      }
    } else if (g.k === "line") { if (refName(g.to) === "W") both({ mode: "grip", rb: RB.line, axis: side ? lateral : null }); }
    else if (g.k === "bar") both({ mode: "grip", rb: RB.bar, axis: across });
    else both({ mode: "grip", rb: RB[g.k], axis: g.k === "roller" ? lateral : null });
  }
  // barres parallèles (dips) : les mains les serrent, axe d'avant en arrière
  if (side && j.W) for (const g of move.gear || []) {
    if (g.k === "post" && g.x2 != null && g.y2 === g.y && Math.abs(j.W[1] - g.y) < 4 && j.W[0] > Math.min(g.x, g.x2) - 2 && j.W[0] < Math.max(g.x, g.x2) + 2)
      both({ mode: "grip", rb: RB.dip, axis: [0, 0, 1], dip: g });
  }
  // mains libres : à plat sur le sol (poignet bas) ou un appui (box), ou si le mouvement repose sur les poignets
  for (const s of ["r", "l"]) {
    if (H[s]) continue;
    const W2d = s === "r" ? j.W : j.W2;
    const onBox = side && W2d && (move.gear || []).some(g => g.k === "box" && W2d[0] > g.x - 2 && W2d[0] < g.x + g.w + 2 && Math.abs(W2d[1] - g.y) < 5);
    // avant-bras couché près du sol (gainage sur les coudes, bras allongés devant) : la main aussi est à plat
    const fa = unit(sub(J["wrist_" + s], J["elbow_" + s])), low = Math.min(J["wrist_" + s][1], J["elbow_" + s][1]);
    const lying = Math.abs(fa[1]) < 0.4 ? smooth(0.17, 0.12, low) : 0;
    const planted = move.base?.at === "wrist" || onBox ? 1 : Math.max(lying, smooth(0.12, 0.065, J["wrist_" + s][1]));
    H[s] = { mode: "free", planted, ...(move.fists ? { fist: true } : {}) }; // poings serrés (le mannequin qui danse)
  }
  return H;
}

/* ---------- Le squelette du modèle prend la pose ---------- */
// rig : os du modèle (body.json : n nom, p parent, h pivot, t bout, aim direction de visée au repos pour les pieds ;
// ax axe de flexion des doigts et du pouce, ab / op écartement et opposition du pouce, pn normale de la paume).
// src : le corps décodé (ou body.json) ; un tableau seul (ancien format) donne un squelette sans doigts.
const SOLE0 = 0.007; // le dessous du pied, debout au repos (body.json)
const KNEE_MIN = 0.045; // hauteur du centre du genou quand sa face touche le sol
export function prepRig(src) {
  const rig = Array.isArray(src) ? src : src.rig;
  const I = Object.fromEntries(rig.map((b, i) => [b.n, i]));
  const dir = rig.map(b => unit(b.aim || sub(b.t, b.h)));
  // pied : c'est la plante (à plat au repos) qui suit la ligne talon-orteils du dessin, pas l'axe arrière du talon →
  // orteils (6° de pente : le pied posé à plat se relevait du bout) ; talon et bout des orteils au ras du sol
  const sole = {};
  for (const s of ["r", "l"]) {
    const b = rig[I["foot_" + s]], d = dir[I["foot_" + s]];
    dir[I["foot_" + s]] = unit([d[0], 0, d[2]]);
    sole[s] = [[b.h[0], SOLE0, b.h[2] - 0.045], [b.t[0], SOLE0, b.t[2]]];
  }
  const shoulderC = mid(rig[I.uarm_r].h, rig[I.uarm_l].h), pelvis = rig[I.pelvis].h;
  const R0 = { rig, I, dir, nb: rig.length, trunk: unit(sub(shoulderC, pelvis)), lat: unit(sub(rig[I.thigh_l].h, rig[I.thigh_r].h)),
    clav: rig.map(b => (b.n.startsWith("clav") ? len(sub(b.t, b.h)) : 0)), sole };
  const fingers = !Array.isArray(src) && src.fingers;
  R0.frow = fingers ? src.frow ?? I.fing1_r : -1;
  R0.hands = fingers && I.fing1_r != null ? { r: handRest(R0, "r", fingers.r), l: handRest(R0, "l", fingers.l) } : null;
  return R0;
}
// La main au repos (paume vers l'avant) : direction de la paume D (poignet → jointures), axe des jointures K (plier les
// doigts = tourner de + autour de K), normale de la paume n ; la chaîne moyenne des doigts dans le plan (D, n) ; le pouce.
function handRest(R0, s, F) {
  const { rig, I } = R0, hb = rig[I["hand_" + s]], fb = rig[I["farm_" + s]], t1 = rig[I["thumb1_" + s]];
  const ax = [1, 2, 3].map(k => unit(rig[I[`fing${k}_${s}`]].ax));
  const D = unit(sub(hb.t, hb.h)), K = unit(sub(ax[0], scl(D, dot(ax[0], D)))), n = unit(cross(K, D));
  const rows = [0, 1, 2, 3].map(k => scl(F.reduce((a, f) => add(a, f[k]), [0, 0, 0]), 1 / F.length));
  const p2 = rows.map(p => [dot(sub(p, rows[0]), D), dot(sub(p, rows[0]), n)]);
  const phi = [0, 1, 2].map(k => Math.atan2(p2[k + 1][1] - p2[k][1], p2[k + 1][0] - p2[k][0]));
  const thumb = [1, 2, 3].map(k => I[`thumb${k}_${s}`]);
  return {
    s, sg: s === "r" ? -1 : 1, // pronation p (paume qui se tourne vers l'intérieur) : rotation de sg × p autour de l'avant-bras
    hand: I["hand_" + s], farm: I["farm_" + s], D, K, n, fa: unit(sub(fb.t, fb.h)), elbow: fb.h,
    rows: [1, 2, 3].map(k => I[`fing${k}_${s}`]), ax, F, mcp: rows[0],
    len2: [0, 1, 2].map(k => Math.hypot(p2[k + 1][0] - p2[k][0], p2[k + 1][1] - p2[k][1])), rest: [phi[0], phi[1] - phi[0], phi[2] - phi[1]],
    thumb, ab: unit(t1.ab), op: unit(t1.op), tax: [unit(rig[thumb[1]].ax), unit(rig[thumb[2]].ax)], d1: unit(sub(t1.t, t1.h)),
    tj: [rig[thumb[0]].h, rig[thumb[1]].h, rig[thumb[2]].h, rig[thumb[2]].t], cache: {},
  };
}

/* ---------- Les doigts ---------- */
// Main fermée sur une barre de rayon rb, couchée en travers de la paume au pied des doigts : chaque rangée de phalanges
// plie (degré par degré) jusqu'à toucher la barre ; le pouce passe ensuite par-dessus la barre et se pose sur l'index.
const PALM = 0.009, SOFT = 0.0065, GRIP_X = -0.011; // épaisseur paume / doigts sous l'os, barre un peu avant les jointures
const FMAX = [80, 105, 75].map(a => a * RAD), TMAX = [70, 45, 50, 70, 90].map(a => a * RAD); // pouce : écart, opposition, flexions, rotation
// mains sans rien : flexions des 3 rangées (degrés) et réglage du pouce (voir thumbR)
const FREE = { relax: { f: [26, 34, 20], t: [0.3, 0.3, 0.25, 0.25, -0.3] }, flat: { f: [0, 3, 3], t: [0.05, 0, 0, 0, 0] },
  cup: { f: [40, 42, 26], t: [0.4, 0.35, 0.25, 0.25, -0.4] }, fist: { f: [82, 100, 66], t: [0.45, 0.62, 0.55, 0.7, -0.5] } };
// rotations du pouce (repère de repos) : a = [écart, opposition, flexion MCP, flexion IP, rotation du pouce sur lui-même],
// en part de TMAX (la rotation, négative, accompagne l'opposition : elle tourne la pulpe vers les doigts et fait plier le
// pouce autour de la barre plutôt que le long)
function thumbR(H, a) {
  const R1 = mm(axisAngle(H.op, a[1] * TMAX[1]), mm(axisAngle(H.ab, a[0] * TMAX[0]), axisAngle(H.d1, a[4] * TMAX[4])));
  const R2 = mm(R1, axisAngle(H.tax[0], a[2] * TMAX[2]));
  return [R1, R2, mm(R2, axisAngle(H.tax[1], a[3] * TMAX[3]))];
}
export function gripCurl(H, rb) {
  const key = rb.toFixed(4);
  if (H.cache[key]) return H.cache[key];
  const C = [GRIP_X, PALM + rb], need = rb + SOFT;
  const near = (X, a, l) => { // distance du centre de la barre à la phalange
    const u = [Math.cos(a), Math.sin(a)], v = [C[0] - X[0], C[1] - X[1]], t = Math.max(0, Math.min(l, v[0] * u[0] + v[1] * u[1]));
    return Math.hypot(v[0] - t * u[0], v[1] - t * u[1]);
  };
  let X = [0, 0], a = 0;
  const flex = H.len2.map((l, k) => {
    let f = 0;
    for (let d = RAD; d <= FMAX[k] + 1e-9; d += RAD) { if (near(X, a + d, l) < need - (k === 2 ? 0.003 : 0)) break; f = d; }
    if (k === 2) f = Math.max(f, 28 * RAD); // la pulpe du doigt appuie sur la barre
    a += f; X = [X[0] + l * Math.cos(a), X[1] + l * Math.sin(a)];
    return f;
  });
  const C3 = add(H.mcp, add(scl(H.D, C[0]), scl(H.n, C[1])));
  // pouce : il passe par-dessus la barre et vient se poser sur la phalange moyenne de l'index (cherché sur une grille)
  const th = flex.map((f, k) => f - H.rest[k]);
  const out = p => { const v = sub(p, C3); return len(sub(v, scl(H.K, dot(v, H.K)))); }; // distance à l'axe de la barre
  let Rk = ID; const fr = [0, 1].map(k => { Rk = mm(Rk, axisAngle(H.ax[k], th[k])); return Rk; });
  const F0 = H.F[0], pip = add(F0[0], mv(fr[0], sub(F0[1], F0[0]))), dip = add(pip, mv(fr[1], sub(F0[2], F0[1])));
  const md = mid(pip, dip), target = add(md, scl(unit(sub(sub(md, C3), scl(H.K, dot(sub(md, C3), H.K)))), 0.016));
  const cost = a => {
    const R = thumbR(H, a), j = [H.tj[0]];
    for (let k = 0; k < 3; k++) j.push(add(j[k], mv(R[k], sub(H.tj[k + 1], H.tj[k]))));
    let c = len(sub(j[3], target)) + 0.3 * Math.abs(out(j[2]) - rb - 0.009); // le bout sur l'index, la phalange contre la barre
    for (let k = 0; k < 3; k++) for (let u = 0.25; u <= 1.0001; u += 0.25) c += Math.max(0, rb + 0.0075 - out(add(j[k], scl(sub(j[k + 1], j[k]), u)))) * 6;
    return c;
  };
  // recherche sur une grille, resserrée deux fois autour du meilleur réglage
  let tc = [0, 0, 0, 0, 0], best = Infinity;
  const span = [[0, 1], [0, 1], [0, 1], [0, 1], [-1, 1]];
  for (let pass = 0, n = 5; pass < 3; pass++, n = 3) {
    const grid = span.map(([lo, hi]) => Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n));
    const at = [0, 0, 0, 0, 0];
    const walk = d => {
      if (d === 5) { const c = cost(at); if (c < best) { best = c; tc = at.slice(); } return; }
      for (const v of grid[d]) { at[d] = v; walk(d + 1); }
    };
    walk(0);
    span.forEach((st, k) => { const w = (st[1] - st[0]) / n; st[0] = Math.max(k === 4 ? -1 : -0.15, tc[k] - w); st[1] = Math.min(1.1, tc[k] + w); });
  }
  return (H.cache[key] = { th, C3, tc });
}
// angles des rangées (par rapport au repos), fermeture du pouce et point tenu (repère de repos) pour une main
function curlOf(H, plan) {
  if (plan.mode === "grip") return gripCurl(H, plan.rb);
  const lerp = (a, b, t) => a + (b - a) * t;
  const A = plan.mode === "cup" ? FREE.cup : plan.fist ? FREE.fist : FREE.relax, B = plan.mode === "cup" ? FREE.cup : FREE.flat, w = plan.planted || 0;
  return { th: A.f.map((f, k) => lerp(f, B.f[k], w) * RAD - H.rest[k]), tc: A.t.map((t, k) => lerp(t, B.t[k], w)),
    C3: add(H.mcp, add(scl(H.D, -0.02), scl(H.n, plan.mode === "cup" ? 0.035 : 0.02))) };
}

/* ---------- Orientation de la main et rotation de l'avant-bras ---------- */
// pronation possible (0 : paume en avant bras le long du corps, 90° : paumes face à face, 180° : paume en arrière ; l'épaule
// tourne aussi un peu dans les prises les plus pronées) ; prise visée : supination, neutre, pronation
const PRON = [-20 * RAD, 200 * RAD], RELAX_PRON = 75 * RAD, AIM = { under: 0, neutral: Math.PI / 2, over: Math.PI };
// Pronation que demande le repère voulu Rw de la main, l'avant-bras étant posé en Rf (sans rotation)
function pronOf(H, Rf, Rw) {
  let p = H.sg * twistOf(mm(tr(Rf), Rw), H.fa);
  if (p < -Math.PI / 2) p += 2 * Math.PI;
  return p;
}
// Main posée : le repère voulu, ramené à ce que l'avant-bras peut faire ; renvoie la main et la vrille de l'avant-bras
function settle(H, Rf, Rw) {
  const Q = mm(tr(Rf), Rw), tw = twistOf(Q, H.fa);
  let p = H.sg * tw; if (p < -Math.PI / 2) p += 2 * Math.PI;
  const pc = Math.max(PRON[0], Math.min(PRON[1], p)), tc = H.sg * pc;
  const swing = mm(tr(axisAngle(H.fa, tw)), Q); // le reste : flexion / inclinaison du poignet
  return { Rh: mm(Rf, mm(axisAngle(H.fa, tc), swing)), tw: tc, ex: p - pc }; // ex : ce que l'avant-bras n'a pas pu tourner
}
// Repère de la main (paume D, normale n) qui envoie (D, n) de repos sur (d, n2)
const handFrame = (H, d, n2) => frame(H.D, H.n, d, n2);
function handPose(H, J, plan, Rf, Rt) {
  const f = mv(Rf, H.fa), hd = unit(sub(J["tip_" + H.s], J["wrist_" + H.s]), f);
  const flatPart = v => { const h = [v[0], 0, v[2]]; return len(h) > 0.3 ? unit(h) : null; };
  if (plan.mode === "grip") {
    // poing dans le prolongement de l'avant-bras : le poignet ne plie que de 35° au plus vers la direction du dessin
    const cosA = dot(hd, f), ang = Math.acos(Math.max(-1, Math.min(1, cosA))), lim = 35 * RAD;
    const hg = ang <= lim ? hd : mv(axisAngle(unit(cross(f, hd), [1, 0, 0]), lim), f);
    let A = plan.axis;
    if (!A) A = J.kind === "side" ? (J.grip === "neutral" ? unit(cross([1, 0, 0], f), [0, 0, 1]) : [1, 0, 0]) : mv(Rt, J.kind === "top" ? [0, 1, 0] : [0, 0, 1]);
    const aim = J.aim ?? AIM[J.grip] ?? AIM.over;
    if (J.aim != null && !plan.axis) { // prise qui tourne : l'axe neutre tourne autour de l'avant-bras, du côté qui donne la bonne pronation
      const a0 = unit(sub(A, scl(f, dot(A, f))), A);
      const cand = [1, -1].map(k => { const K = mv(axisAngle(f, k * (aim - AIM.neutral)), a0); return { K, d: Math.min(...[K, scl(K, -1)].map(K2 => {
        let d = sub(hg, scl(K2, dot(hg, K2))); if (len(d) < 0.25) d = sub(f, scl(K2, dot(f, K2))); d = unit(d);
        return Math.abs(pronOf(H, Rf, handFrame(H, d, cross(K2, d))) - aim); })) }; });
      A = (cand[0].d <= cand[1].d ? cand[0] : cand[1]).K;
    }
    // les deux sens de l'axe des jointures (prise pronation ou supination) : celui que l'avant-bras atteint, selon la prise
    const opts = [A, scl(A, -1)].map(K => {
      let d = sub(hg, scl(K, dot(hg, K)));
      if (len(d) < 0.25) d = sub(f, scl(K, dot(f, K)));
      d = unit(d); const Rw = handFrame(H, d, cross(K, d));
      return { Rw, p: pronOf(H, Rf, Rw) };
    });
    // le sens le plus proche de la prise voulue (sans saut d'une image à l'autre), ramené à ce que l'avant-bras peut faire
    return settle(H, Rf, (Math.abs(opts[0].p - aim) <= Math.abs(opts[1].p - aim) ? opts[0] : opts[1]).Rw);
  }
  // détendue : avant-bras à mi-pronation, main dans la direction du dessin ; à plat : paume vers le sol, doigts vers l'avant
  const Rr = mm(Rf, axisAngle(H.fa, H.sg * RELAX_PRON)), relax = mm(Rr, arc(H.D, mv(tr(Rr), hd)));
  const w = plan.mode === "free" ? plan.planted : 0;
  if (w <= 0) return settle(H, Rf, relax);
  const d = flatPart(hd) || flatPart(f) || flatPart(mv(Rt, [0, 0, 1])) || [0, 0, 1];
  return settle(H, Rf, slerpR(relax, handFrame(H, d, [0, -1, 0]), w));
}

// Bras à deux os (longueurs a, b) depuis l'épaule S jusqu'au poignet T, coude du côté où il est (E) : directions du bras
// et de l'avant-bras (cible hors d'atteinte : bras tendu vers elle)
function ik2(S, T, a, b, E) {
  const v = sub(T, S), w = unit(v), d = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, len(v)));
  const ca = (a * a + d * d - b * b) / (2 * a * d), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const e0 = sub(E, S), m = unit(sub(e0, scl(w, dot(e0, w))), unit(cross(w, [1, 0, 0]), [0, 0, 1]));
  const El = add(S, add(scl(w, a * ca), scl(m, a * sa)));
  return [unit(sub(El, S)), unit(sub(add(S, scl(w, d)), El))];
}
// Points du corps où repose la barre ou l'haltère : trapèzes (squat), avant des épaules (front squat), hanches, poitrine
function bodyAnchor(R0, R, P, n) {
  const { I } = R0, Rc = R[I.chest], sC = mid(P[I.uarm_r], P[I.uarm_l]);
  return n === "back" ? add(P[I.neck], mv(Rc, [0, -0.02, -0.075])) : n === "rack" ? add(sC, mv(Rc, [0, 0.03, 0.085]))
    : n === "hips" ? add(P[I.pelvis], mv(R[I.pelvis], [0, 0.03, 0.13])) : add(sC, mv(Rc, [0, -0.12, 0.13]));
}
// Plan de pli d'un membre (normale) : celui des trois articulations ; membre presque tendu → la normale par défaut
function bendNormal(d1, d2, fallback) {
  const n = cross(d1, d2), s = len(n), nf = unit(sub(fallback, scl(d1, dot(fallback, d1))), fallback);
  if (s < 1e-6) return nf;
  const w = smooth(0.06, 0.3, s), blend = add(scl(nf, 1 - w), scl(n, w / s));
  return len(blend) > 0.2 ? unit(blend) : scl(n, 1 / s);
}
export function retarget(R0, J) {
  const { rig, I, dir } = R0, nb = rig.length, R = new Array(nb).fill(ID), P = new Array(nb), tw = { r: 0, l: 0 }, curl = {};
  // buste : bassin, ventre et poitrine couchés ou penchés comme le dessin ; la poitrine suit la ligne des épaules (buste
  // qui tourne : russian twist, open book), le ventre partage la rotation
  const up = sub(mid(J.shoulder_r, J.shoulder_l), J.pelvis);
  const hl = unit(sub(J.hip_l, J.hip_r)), sl = unit(sub(J.shoulder_l, J.shoulder_r)), Rt = frame(R0.trunk, R0.lat, up, hl);
  const Rc = dot(hl, sl) > 0.99999 ? Rt : frame(R0.trunk, R0.lat, up, sl);
  R[I.pelvis] = Rt; R[I.abdomen] = Rc === Rt ? Rt : slerpR(Rt, Rc, 0.5);
  R[I.chest] = mm(Rc, axisAngle([1, 0, 0], topBend(J.spine) * 1.5 * RAD)); // dos rond : le haut s'enroule vers l'avant
  if (J.spine) { // sur le dessin, la courbe du dos garde les épaules sur la ligne hanche-épaule : le bassin bascule d'autant
    const pA = add(rig[I.pelvis].h, mv(R[I.pelvis], sub(rig[I.abdomen].h, rig[I.pelvis].h))), pC = add(pA, mv(R[I.abdomen], sub(rig[I.chest].h, rig[I.abdomen].h)));
    const sC = add(pC, mv(R[I.chest], sub(mid(rig[I.uarm_r].h, rig[I.uarm_l].h), rig[I.chest].h))), C = arc(unit(sub(sC, rig[I.pelvis].h)), unit(up));
    for (const b of [I.pelvis, I.abdomen, I.chest]) R[b] = mm(C, R[b]);
  }
  const toward = (b, target) => { const Rp = R[rig[b].p]; R[b] = mm(Rp, arc(dir[b], mv(tr(Rp), target))); };
  const headDir = sub(J.head, J.neck);
  toward(I.neck, headDir); toward(I.head, headDir);
  if (J.turn) { // tête tournée (rotation du cou) : le cou en prend un tiers, la tête le reste
    const k = unit(headDir), a = J.turn * 75 * RAD;
    R[I.neck] = mm(axisAngle(k, a / 3), R[I.neck]); R[I.head] = mm(axisAngle(k, a), R[I.head]);
  }
  // bras (directions u du bras, f de l'avant-bras) : le plan épaule-coude-poignet, tendu il plie vers l'avant du buste ;
  // puis la main (orientation et vrille de l'avant-bras), les doigts et le pouce
  const arm = (s, u, f) => {
    const iu = I["uarm_" + s], ifa = I["farm_" + s], na = bendNormal(u, f, mv(R[I["clav_" + s]], [-1, 0, 0]));
    const put = (u, f, na) => { R[iu] = frame(dir[iu], [-1, 0, 0], u, na); R[ifa] = frame(dir[ifa], [-1, 0, 0], f, na); };
    put(u, f, na);
    const H = R0.hands?.[s];
    if (!H) return toward(I["hand_" + s], sub(J["tip_" + s], J["wrist_" + s]));
    const plan = J.hands?.[s] || { mode: "free", planted: 0 }, cu = curlOf(H, plan);
    let hp = handPose(H, J, plan, R[ifa], Rt);
    // main posée que l'avant-bras ne peut pas tourner jusque-là (pompes diamant : doigts vers l'intérieur, bras tendus) :
    // l'épaule tourne le bras autour de la ligne épaule-poignet (la main ne bouge pas, le coude s'ouvre) pour le reste
    if (plan.mode === "free" && plan.planted > 0.99 && Math.abs(hp.ex) > RAD) {
      const w = unit(add(scl(u, len(sub(rig[ifa].h, rig[iu].h))), scl(f, len(sub(rig[H.hand].h, rig[ifa].h)))));
      // bras tendu : pure rotation de l'épaule (jusqu'à 57°) ; bras plié, le coude se déplacerait : 14° au plus
      const lim = 0.25 + 0.75 * smooth(0.85, 0.98, dot(u, f));
      let best = { hp, Q: ID };
      for (const k of [1, -1]) {
        let phi = 0, c = { hp, Q: ID };
        for (let it = 0; it < 4 && Math.abs(c.hp.ex) > RAD; it++) {
          phi = Math.max(-lim, Math.min(lim, phi + k * Math.abs(c.hp.ex)));
          const Q = axisAngle(w, phi);
          put(mv(Q, u), mv(Q, f), mv(Q, na));
          c = { hp: handPose(H, J, plan, R[ifa], Rt), Q };
        }
        if (Math.abs(c.hp.ex) < Math.abs(best.hp.ex) - 1e-6) best = c;
      }
      put(mv(best.Q, u), mv(best.Q, f), mv(best.Q, na)); hp = best.hp;
    }
    R[H.hand] = hp.Rh; tw[s] = hp.tw; curl[s] = cu;
    let Rk = hp.Rh;
    H.rows.forEach((b, k) => { Rk = mm(Rk, axisAngle(H.ax[k], cu.th[k])); R[b] = Rk; });
    thumbR(H, cu.tc).forEach((Rl, k) => { R[H.thumb[k]] = mm(hp.Rh, Rl); });
  };
  for (const s of ["r", "l"]) {
    const sg = s === "r" ? -1 : 1;
    const u = unit(sub(J["elbow_" + s], J["shoulder_" + s])), f = unit(sub(J["wrist_" + s], J["elbow_" + s]));
    // clavicule : haussement d'épaules, et l'épaule qui monte quand le bras passe au-dessus de l'horizontale
    const elev = Math.acos(Math.max(-1, Math.min(1, dot(u, scl(unit(mv(Rt, [0, -1, 0])), 1))))) / RAD;
    const raise = (J.shrug * SCALE) / (R0.clav[I["clav_" + s]] || 0.13) + Math.max(0, elev - 80) * 0.3 * RAD;
    R[I["clav_" + s]] = mm(R[I.chest], axisAngle([0, 0, 1], sg * raise));
    arm(s, u, f);
    // jambe : le genou plie vers l'arrière
    const t = unit(sub(J["knee_" + s], J["hip_" + s])), sh = unit(sub(J["ankle_" + s], J["knee_" + s]));
    const nl = bendNormal(t, sh, mv(Rt, [1, 0, 0]));
    R[I["thigh_" + s]] = frame(dir[I["thigh_" + s]], [1, 0, 0], t, nl);
    R[I["shin_" + s]] = frame(dir[I["shin_" + s]], [1, 0, 0], sh, nl);
    toward(I["foot_" + s], sub(J["toe_" + s], J["heel_" + s]));
  }
  // positions : chaque pivot suit son parent (longueurs du modèle)
  const place = () => { for (let b = 0; b < nb; b++) { const pa = rig[b].p; P[b] = pa < 0 ? rig[b].h : add(P[pa], mv(R[pa], sub(rig[b].h, rig[pa].h))); } };
  place();
  // barre posée sur le corps (sur les trapèzes au squat, sur les hanches au hip thrust) : le bras se replace (épaule fixe,
  // coude du même côté) pour que le poing tombe sur la barre
  for (const s of ["r", "l"]) {
    const H = R0.hands?.[s], reach = J.hands?.[s]?.reach;
    if (!H || !reach) continue;
    const iu = I["uarm_" + s], ifa = I["farm_" + s], a = len(sub(rig[ifa].h, rig[iu].h)), b = len(sub(rig[H.hand].h, rig[ifa].h));
    for (let it = 0; it < 4; it++) {
      const G = add(P[H.hand], mv(R[H.hand], sub(curl[s].C3, rig[H.hand].h))), bar = bodyAnchor(R0, R, P, reach), e = [0, bar[1] - G[1], bar[2] - G[2]];
      if (len(e) < 0.002) break;
      arm(s, ...ik2(P[iu], add(P[H.hand], e), a, b, P[ifa]));
      place();
    }
  }
  // prise d'une largeur donnée (barre, poignée, mains posées au sol) : le modèle n'a pas les proportions du dessin, son
  // poing glisserait sur la barre ; le bras se replace (épaule fixe, coude du même côté) pour garder l'écart tout du long
  if (J.gw) for (const s of ["r", "l"]) {
    const H = R0.hands?.[s], plan = J.hands?.[s];
    if (!H || plan?.mode !== "grip" || plan.reach) continue; // mains posées : plus bas, une fois le corps posé
    const sg = s === "r" ? -1 : 1, iu = I["uarm_" + s], ifa = I["farm_" + s], a = len(sub(rig[ifa].h, rig[iu].h)), b = len(sub(rig[H.hand].h, rig[ifa].h));
    const mx = (P[I.uarm_r][0] + P[I.uarm_l][0]) / 2;
    for (let it = 0; it < 4; it++) {
      const G = add(P[H.hand], mv(R[H.hand], sub(curl[s].C3, rig[H.hand].h))), e = [mx + sg * J.gw - G[0], 0, 0];
      if (Math.abs(e[0]) < 0.002) break;
      arm(s, ...ik2(P[iu], add(P[H.hand], e), a, b, P[ifa]));
      place();
    }
  }
  // le corps est posé là où le dessin le pose : chevilles, pointe de pied, genou, hanches, épaules, poignet ou barre
  // (les poings dessus, à la hauteur choisie pour le mouvement : voir hangRaise)
  const tipOf = b => add(P[b], mv(R[b], sub(rig[b].t, rig[b].h)));
  const gripAt = s => { const H = R0.hands[s]; return add(P[H.hand], mv(R[H.hand], sub(curl[s].C3, rig[H.hand].h))); };
  if (J.at === "bar" && J.raise == null) J.raise = J.move ? hangRaise(R0, J.move) : 0;
  const pairs = {
    ankle: [J.ankle_r, P[I.foot_r]], toe: [J.toe_r, tipOf(I.foot_r)], knee: [J.knee_r, P[I.shin_r]], hip: [J.pelvis, P[I.pelvis]],
    shoulder: [mid(J.shoulder_r, J.shoulder_l), mid(P[I.uarm_r], P[I.uarm_l])], wrist: [J.wrist_r, P[I.hand_r]], pelvis: [J.pelvis, P[I.pelvis]],
    bar: J.bar && R0.hands ? [add(J.bar, [0, J.raise, 0]), mid(gripAt("r"), gripAt("l"))] : null,
  };
  const [want, got] = pairs[J.at] || (J.at === "bar" ? pairs.shoulder : pairs.ankle);
  let shift = sub(want, got);
  // de face debout : les pieds restent au sol (proportions du modèle un peu différentes de celles du dessin)
  if (J.kind === "front" && !J.seated) shift = add(shift, [0, (J.ankle_r[1] + J.ankle_l[1]) / 2 - ((P[I.foot_r][1] + P[I.foot_l][1]) / 2 + shift[1]), 0]);
  for (let b = 0; b < nb; b++) P[b] = add(P[b], shift);
  // articulation k (0 : jointure … 3 : bout) du doigt f, posée : depuis la paume, puis le long des phalanges précédentes
  const joint = (H, F, k) => {
    let p = add(P[H.hand], mv(R[H.hand], sub(F[0], rig[H.hand].h)));
    for (let j = 0; j < k; j++) p = add(p, mv(R[H.rows[j]], sub(F[j + 1], F[j])));
    return p;
  };
  // appui sur les mains et un autre point (pointes de pied : pompes, pike, chien tête en bas, mountain climbers ; genoux :
  // à quatre pattes) : le corps du modèle n'a pas les longueurs du dessin ; posé par un appui, l'autre tomberait dans le
  // sol ou resterait en l'air. Les bras gardent leurs angles ; le corps pivote d'un bloc autour des mains posées pour
  // poser les deux appuis, les doigts à plat (ancré aux mains, le pied d'appui est le plus bas, seulement s'il est au sol
  // sur le dessin ; jamais dans le sol). À genoux, les jambes restent : le buste pivote aux hanches.
  const downs = J.kind === "side" && R0.hands ? ["r", "l"].filter(s => J.hands?.[s]?.mode === "free" && J.hands[s].planted > 0.99 && J["wrist_" + s][1] < 0.09) : [];
  const lowHand = () => {
    let h = null;
    for (const s of downs) for (const F of R0.hands[s].F) for (const k of [0, 3]) { const p = joint(R0.hands[s], F, k); if (!h || p[1] < h[1]) h = p; }
    return h;
  };
  const second = { toe: () => [tipOf(I.foot_r), J.toe_r[1]], wrist: () => {
    const s = tipOf(I.foot_r)[1] < tipOf(I.foot_l)[1] ? "r" : "l", t = tipOf(I["foot_" + s]);
    return [t, 0.01, t[1] < 0.01 ? 1 : smooth(0.06, 0.02, J["toe_" + s][1])];
  } }[J.at];
  const fitted = downs.length > 0 && (!!second || J.at === "knee");
  if (fitted && second) for (let it = 0; it < 3; it++) {
    const h = lowHand(), [c, cy, k = 1] = second(), dz = c[2] - h[2];
    const Rx = axisAngle([1, 0, 0], Math.abs(dz) > 0.3 ? k * Math.atan((c[1] - cy - (h[1] - 0.01)) / dz) : 0);
    for (let b = 0; b < nb; b++) { P[b] = add(add(h, mv(Rx, sub(P[b], h))), [0, 0.01 - h[1], 0]); R[b] = mm(Rx, R[b]); }
  }
  const legs = new Set(["thigh_r", "shin_r", "foot_r", "thigh_l", "shin_l", "foot_l"].map(n => I[n]));
  if (fitted && !second) for (let it = 0; it < 3; it++) {
    const h = lowHand(), c = mid(P[I.thigh_r], P[I.thigh_l]), dz = h[2] - c[2];
    if (Math.abs(h[1] - 0.01) < 0.002 || Math.abs(dz) < 0.2) break;
    const Rx = axisAngle([1, 0, 0], Math.atan((h[1] - 0.01) / dz));
    for (let b = 0; b < nb; b++) if (!legs.has(b)) { P[b] = add(c, mv(Rx, sub(P[b], c))); R[b] = mm(Rx, R[b]); }
    for (const b of legs) { const pa = rig[b].p; P[b] = add(P[pa], mv(R[pa], sub(rig[b].h, rig[pa].h))); }
  }
  // mains posées ailleurs (sur un banc, une box ; ou corps posé autrement) : avec les proportions du modèle (bras, buste),
  // la main tomberait à côté de l'appui, voire dedans ; le bras se replace (épaule fixe, coude du même côté) pour qu'elle
  // se pose là où le dessin la pose ; à l'écart voulu (prise donnée) ; au sol les doigts à plat
  for (const s of ["r", "l"]) {
    const H = R0.hands?.[s], plan = J.hands?.[s];
    if (!H || plan?.mode !== "free" || !(plan.planted > 0.99) || J.at === "wrist" || (fitted && !J.gw)) continue;
    const sg = s === "r" ? -1 : 1, iu = I["uarm_" + s], ifa = I["farm_" + s], a = len(sub(rig[ifa].h, rig[iu].h)), b = len(sub(rig[H.hand].h, rig[ifa].h));
    const T = fitted ? [...P[H.hand]] : [...J["wrist_" + s]], floor = T[1] < 0.09;
    if (J.gw) T[0] = (P[I.uarm_r][0] + P[I.uarm_l][0]) / 2 + sg * J.gw;
    for (let it = 0; it < 3; it++) {
      arm(s, ...ik2(P[iu], T, a, b, P[ifa]));
      for (let k = 0; k < nb; k++) { const pa = rig[k].p; if (pa >= 0) P[k] = add(P[pa], mv(R[pa], sub(rig[k].h, rig[pa].h))); } // depuis le bassin, là où il est
      if (!floor) break;
      const low = Math.min(...H.F.map(F => Math.min(joint(H, F, 0)[1], joint(H, F, 3)[1])));
      if (Math.abs(low - 0.01) < 0.002) break;
      T[1] += 0.01 - low;
    }
  }
  // pieds au sol (jambe arrière des fentes, assis vus de face…) : avec les longueurs du modèle, un talon ou une pointe que
  // le dessin pose au sol s'y enfoncerait ou resterait en l'air ; la jambe se replace (hanche fixe, genou du même côté,
  // pied qui garde son orientation) pour l'y poser. Un pied en l'air (ou couché sur le côté) ne traverse jamais le sol. À
  // genoux, la jambe reste posée par le genou ; quelques millimètres ne valent pas de plier une jambe tendue.
  const sole = s => R0.sole[s].map(p => add(P[I["foot_" + s]], mv(R[I["foot_" + s]], sub(p, rig[I["foot_" + s]].h))));
  const legTo = (s, A) => {
    const it = I["thigh_" + s], is = I["shin_" + s], ifo = I["foot_" + s], a = len(sub(rig[is].h, rig[it].h)), b = len(sub(rig[ifo].h, rig[is].h));
    const [t, sh] = ik2(P[it], A, a, b, P[is]), nl = bendNormal(t, sh, mv(R[I.pelvis], [1, 0, 0]));
    R[it] = frame(dir[it], [1, 0, 0], t, nl); R[is] = frame(dir[is], [1, 0, 0], sh, nl);
    P[is] = add(P[it], mv(R[it], sub(rig[is].h, rig[it].h))); P[ifo] = add(P[is], mv(R[is], sub(rig[ifo].h, rig[is].h)));
  };
  const plant = () => { if (J.feet !== false) for (const s of ["r", "l"]) {
    if (J.at === "knee" && J["knee_" + s][1] < 0.1) continue;
    const flat = J.at !== "bar" && Math.abs(mv(R[I["foot_" + s]], [1, 0, 0])[1]) < 0.7; // suspendu : jamais posé
    const on = [flat && J["heel_" + s][1] < 0.012, flat && J["toe_" + s][1] < 0.012];
    for (let k = 0; k < 2; k++) {
      const y = sole(s).map(p => p[1]), down = y.filter((_, i) => on[i]);
      const dy = Math.max(down.length ? -Math.min(...down) : 0, -Math.min(...y));
      if (Math.abs(dy) < 0.006) break;
      legTo(s, add(P[I["foot_" + s]], [0, dy, 0]));
    }
  } };
  plant();
  // genou que le dessin pose au sol (bas de la fente, split squat, chevalier servant) : la cuisse du modèle, plus longue,
  // le ferait passer dans le sol ; le corps monte d'autant, chaque pied reste où il était (les jambes se replacent)
  if (J.kind === "side" && (J.at === "ankle" || J.at === "toe")) {
    for (let k = 0; k < 3; k++) {
      const need = Math.max(0, ...["r", "l"].filter(s => J["knee_" + s][1] < 0.1).map(s => J["knee_" + s][1] - 0.005 - P[I["shin_" + s]][1]));
      if (need < 0.004) break;
      const feet = ["r", "l"].map(s => P[I["foot_" + s]]);
      for (let b = 0; b < nb; b++) P[b] = add(P[b], [0, need, 0]);
      ["r", "l"].forEach((s, i) => legTo(s, feet[i]));
    }
    plant();
  }
  // genou qui passerait encore dans le sol (papillon, jambes repliées sur le côté, genou qui monte en planche) : la jambe
  // tourne autour de la ligne hanche-cheville, le pied ne bouge pas, juste assez pour l'en sortir
  if (J.at !== "knee") for (const s of ["r", "l"]) {
    const it = I["thigh_" + s], is = I["shin_" + s], ifo = I["foot_" + s];
    if (P[is][1] >= KNEE_MIN) continue;
    const w = unit(sub(P[ifo], P[it])), c = add(P[it], scl(w, dot(sub(P[is], P[it]), w))), r = sub(P[is], c), A = r[1], B = cross(w, r)[1];
    const k = Math.hypot(A, B);
    if (k < 1e-6) continue;
    const d = Math.atan2(B, A), e = Math.acos(Math.max(-1, Math.min(1, (KNEE_MIN - c[1]) / k)));
    const wrap = x => Math.atan2(Math.sin(x), Math.cos(x)), phi = [wrap(d + e), wrap(d - e)].reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    const Q = axisAngle(w, phi);
    R[it] = mm(Q, R[it]); R[is] = mm(Q, R[is]); P[is] = add(P[it], mv(Q, sub(P[is], P[it])));
  }
  // main libre près du sol : le bout des doigts se pose sur le sol au lieu de le traverser (le poignet se relève un peu)
  for (const s of ["r", "l"]) {
    const H = R0.hands?.[s];
    if (!H || J.hands?.[s]?.mode === "grip") continue;
    for (let it = 0; it < 3; it++) {
      const t = H.F.map(F => joint(H, F, 3)).reduce((a, b) => (b[1] < a[1] ? b : a));
      if (t[1] >= 0.004) break;
      const v = sub(t, P[H.hand]), k = unit(cross(v, [0, 1, 0]), null);
      if (!k) break;
      const Rw = axisAngle(k, Math.min(0.6, (0.006 - t[1]) / Math.max(0.04, Math.hypot(v[0], v[2]))));
      for (const b of [H.hand, ...H.rows, ...H.thumb]) R[b] = mm(Rw, R[b]);
      for (const b of [...H.thumb, ...H.rows]) { const pa = rig[b].p; P[b] = add(P[pa], mv(R[pa], sub(rig[b].h, rig[pa].h))); }
    }
  }
  // doigts : chaque doigt plie autour de ses propres articulations (rotation commune à sa rangée) ; le point tenu
  const fv = [], tips = { r: [], l: [] }, grip = {}, gax = {};
  for (const s of ["r", "l"]) {
    const H = R0.hands?.[s];
    if (!H) { grip[s] = add(P[I["hand_" + s]], mv(R[I["hand_" + s]], scl(dir[I["hand_" + s]], 0.075))); gax[s] = mv(R[I["hand_" + s]], [1, 0, 0]); continue; }
    const hb = rig[H.hand], Rh = R[H.hand];
    for (let k = 0; k < 3; k++) H.F.forEach(F => fv.push(sub(joint(H, F, k), mv(R[H.rows[k]], F[k]))));
    H.F.forEach(F => tips[s].push(joint(H, F, 3)));
    grip[s] = add(P[H.hand], mv(Rh, sub(curl[s].C3, hb.h)));
    gax[s] = mv(Rh, H.K);
  }
  return { R, P, tipOf, sole, tw, fv, tips, grip, gax };
}
// Suspendu à une barre : le modèle est plus long que le dessin entre les poings et les pieds, ses pieds traverseraient le
// sol. La barre monte d'autant, une fois pour tout le mouvement (elle ne bouge pas pendant la répétition) : au plus bas,
// les pieds passent 4 cm au-dessus du sol.
const HANG = new WeakMap();
function hangRaise(R0, move) {
  let m = HANG.get(R0);
  if (!m) HANG.set(R0, (m = new WeakMap()));
  if (!m.has(move)) {
    let low = Infinity;
    for (let i = 0; i <= 8; i++) {
      const J = Object.assign(lift(move, i / 8), { raise: 0, feet: false }), q = retarget(R0, J);
      for (const s of ["r", "l"]) for (const p of q.sole(s)) low = Math.min(low, p[1]);
    }
    m.set(move, Math.max(0, 0.04 - low));
  }
  return m.get(move);
}
// Données des os pour la carte graphique : un quaternion par os (q), une translation par os puis par os « virtuel » de
// doigt (t : la rangée k du doigt f, côté droit puis gauche, qui tourne avec sa rangée), et la vrille des avant-bras (tw :
// axe et angle, puis pivot et numéro de l'os de l'avant-bras, droite puis gauche).
export function boneData(R0, pose, out) {
  const nv = R0.hands ? 24 : 0;
  out ||= { q: new Float32Array(R0.nb * 4), t: new Float32Array((R0.nb + nv) * 4), tw: new Float32Array(16) };
  R0.rig.forEach((b, i) => {
    out.q.set(quatOf(pose.R[i]), i * 4);
    const t = sub(pose.P[i], mv(pose.R[i], b.h));
    out.t.set([t[0], t[1], t[2], 0], i * 4);
  });
  pose.fv.forEach((t, k) => out.t.set([t[0], t[1], t[2], 0], (R0.nb + k) * 4));
  if (R0.hands) ["r", "l"].forEach((s, i) => { const H = R0.hands[s]; out.tw.set([...H.fa, pose.tw[s], ...H.elbow, H.farm], i * 8); });
  return out;
}

/* ---------- Le matériel ---------- */
// Chaque pièce : { k: "cyl" (axe x local) | "box", m: matrice 3 × 3 (orientation × taille), c: centre, col: couleur (GEAR_COL) ;
// nb : hors cadrage (poste à poulie, mur, bout des battle ropes) ; cut : [z, demi-largeur, hauteur] d'un mur face à
// l'axe z, coupé quand il passe entre la caméra et le corps }
const cylBetween = (a, b, r, col = "metal") => { const d = sub(b, a), l = len(d); return { k: "cyl", c: mid(a, b), m: mm(arc([1, 0, 0], d), [l, 0, 0, 0, r, 0, 0, 0, r]), col }; };
const cylAlong = (c, axis, l, r, col = "metal") => ({ k: "cyl", c, m: mm(arc([1, 0, 0], axis), [l, 0, 0, 0, r, 0, 0, 0, r]), col });
const box = (c, Rm, sx, sy, sz, col = "pad") => ({ k: "box", c, m: mm(Rm, [sx, 0, 0, 0, sy, 0, 0, 0, sz]), col });
// Barre olympique (2,2 m, cotes réelles) : manche (la main se ferme dessus) moleté sous les mains, épaulements,
// manchons chromés ; un grand disque (rayon r, celui du dessin) et un plus petit, en caoutchouc à rebord, moyeu en
// métal ; un collier pour les tenir
function barbell(c, axis, r = 0.2) {
  axis = unit(axis);
  const at = (x, l, rad, col, k = "cyl") => ({ ...cylAlong(add(c, scl(axis, x)), axis, l, rad, col), k });
  const out = [at(0, 1.34, 0.014, "metal")];
  const t1 = 0.055, t2 = 0.045, r2 = r * 0.78, x1 = 0.69 + t1 / 2, x2 = 0.694 + t1 + t2 / 2, xc = 0.702 + t1 + t2 + 0.0125;
  for (const s of [-1, 1]) {
    out.push(at(s * 0.415, 0.41, 0.0143, "knurl"), at(s * 0.675, 0.03, 0.034, "chrome"), at(s * 0.895, 0.41, 0.025, "chrome"));
    out.push(at(s * x1, t1, r, "plate", "plate"), at(s * x1, t1 + 0.006, r * 0.3, "chrome"));
    out.push(at(s * x2, t2, r2, "plate", "plate"), at(s * x2, t2 + 0.006, r2 * 0.36, "chrome"));
    out.push(at(s * xc, 0.025, 0.04, "chrome"));
  }
  return out;
}
// élastique, corde : une courbe qui fléchit de « sag » mètres vers le bas en son milieu, faite de segments
function strand(a, b, r, col, sag = 0.02, n = 6) {
  const c = add(mid(a, b), [0, -2 * sag, 0]), out = [];
  let prev = a;
  for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, p = add(add(scl(a, u * u), scl(c, 2 * u * t)), scl(b, t * t)); out.push(cylBetween(prev, p, r, col)); prev = p; }
  return out;
}
const polyline = (pts, r, col) => pts.slice(1).map((p, i) => cylBetween(pts[i], p, r, col));
// poste à poulie : deux montants de part et d'autre (le corps reste visible de face), une traverse en haut, une à la
// hauteur de la poulie, et la potence jusqu'à la poulie quand elle avance au-dessus du sportif ; single : une colonne
// (poulies sur le côté du corps : vis-à-vis, Pallof)
// Le poste ne compte pas dans le cadrage (nb) : le sportif reste grand à l'écran, le haut du poste peut sortir du cadre.
// un mur (cut) qui passe entre la caméra et le centre du corps : on ne le dessine pas, il cacherait le mouvement
function masks(g, eye, at) {
  if (!g.cut) return false;
  const [z, hx, top] = g.cut, a = eye[2] - z, b = at[2] - z;
  if (a * b >= 0) return false;
  const t = a / (a - b), x = eye[0] + (at[0] - eye[0]) * t, y = eye[1] + (at[1] - eye[1]) * t;
  return Math.abs(x - g.c[0]) < hx && y > 0 && y < top;
}
function tower(x, z, top, pulley, single = false, rise = 0) {
  if (single) return [{ ...box([x, top / 2, z], ID, 0.09, top, 0.09, "frame"), nb: 1 }];
  const out = [-1, 1].map(k => box([x + k * 0.32, top / 2, z], ID, 0.06, top, 0.06, "frame"));
  out.push(cylAlong([x, top, z], [1, 0, 0], 0.7, 0.025, "frame"));
  if (pulley) {
    out.push(cylAlong([x, pulley[1], z], [1, 0, 0], 0.64, 0.015, "frame"));
    if (Math.abs(pulley[2] - z) > 0.06) out.push(cylBetween([pulley[0], pulley[1], z], pulley, 0.018, "frame"));
  }
  // pile de plaques entre les montants, sur ses tiges de guidage : les plaques prises (le haut de la pile, sous la
  // plaque de tête) montent pendant l'effort, le câble part vers le haut du poste
  const n = 12, h = 0.032, lift = Math.min(0.3, Math.max(0, rise)), yTop = 0.08 + n * (h + 0.003) + lift;
  out.push(box([x, 0.03, z], ID, 0.5, 0.06, 0.22, "frame"));
  for (const k of [-1, 1]) out.push(cylBetween([x + k * 0.1, 0.06, z], [x + k * 0.1, Math.min(top - 0.12, 1.45), z], 0.008, "chrome"));
  for (let i = 0; i < n; i++) out.push(box([x, 0.08 + i * (h + 0.003) + h / 2 + (i >= 7 ? lift : 0), z], ID, 0.3, h, 0.12, "stack"));
  out.push(box([x, yTop + 0.012, z], ID, 0.32, 0.024, 0.13, "frame"), cylBetween([x, yTop + 0.024, z], [x, top - 0.03, z], 0.004));
  return out.map(t => ({ ...t, nb: 1 }));
}
// Haltère hexagonal : poignée chromée moletée au milieu, bagues, têtes à six pans en caoutchouc, embouts chromés
function dumbbell(c, axis) {
  axis = unit(axis);
  const at = (x, l, rad, col, k = "cyl") => ({ ...cylAlong(add(c, scl(axis, x)), axis, l, rad, col), k });
  const out = [at(0, 0.14, 0.0165, "chrome"), at(0, 0.09, 0.0168, "knurl")];
  for (const s of [-1, 1]) out.push(at(s * 0.072, 0.01, 0.024, "chrome"), at(s * 0.111, 0.068, 0.062, "plate", "hex"), at(s * 0.146, 0.004, 0.024, "chrome"));
  return out;
}
// Kettlebell en fonte : boule sur un fond plat, anse (la poignée dans le poing, deux montants jusqu'à la boule) ;
// h : milieu de la poignée, ax : son axe, down : de la poignée vers la boule
function kettlebell(h, ax, down) {
  ax = unit(ax); down = unit(down);
  const R = 0.1, c = add(h, scl(down, 0.07 + R)), up = scl(down, -1);
  const out = [{ ...cylAlong(c, up, R, R, "iron"), k: "bell" }, cylAlong(h, ax, 0.124, 0.017, "iron")];
  for (const s of [-1, 1]) {
    const o = (base, a, d) => add(add(base, scl(ax, s * a)), scl(down, d));
    out.push(...polyline([o(h, 0.058, 0), o(h, 0.08, 0.02), o(h, 0.087, 0.05), o(c, 0.058, -0.72 * R)], 0.016, "iron"));
  }
  return out;
}
// Pile de plaques d'une machine guidée, de profil sur le côté loin de la caméra (x, z : son pied ; top : haut du
// bâti) : montants, traverse, tiges de guidage, plaques (celles du haut montent pendant l'effort), câble ; hors cadrage
function stackAt(x, z, top, rise = 0) {
  const n = 10, h = 0.03, lift = Math.min(0.25, Math.max(0, rise)), yTop = 0.08 + n * (h + 0.003) + lift;
  const out = [box([x, 0.03, z], ID, 0.24, 0.06, 0.4, "frame"), box([x, top, z], ID, 0.08, 0.05, 0.46, "frame")];
  for (const k of [-1, 1]) out.push(box([x, top / 2, z + k * 0.2], ID, 0.06, top, 0.05, "frame"), cylBetween([x, 0.06, z + k * 0.1], [x, top - 0.03, z + k * 0.1], 0.008, "chrome"));
  for (let i = 0; i < n; i++) out.push(box([x, 0.08 + i * (h + 0.003) + h / 2 + (i >= 6 ? lift : 0), z], ID, 0.12, h, 0.3, "stack"));
  out.push(box([x, yTop + 0.012, z], ID, 0.13, 0.024, 0.32, "frame"), cylBetween([x, yTop + 0.024, z], [x, top - 0.03, z], 0.004));
  return out.map(t => ({ ...t, nb: 1 }));
}
// Poulie : roue à gorge entre deux flasques, axe chromé (axis : axe de la roue)
function pulleyAt(p, axis) {
  axis = unit(axis);
  return [{ ...cylAlong(p, axis, 0.026, 0.038, "plate"), k: "pulley" }, cylAlong(p, axis, 0.05, 0.007, "chrome"),
    ...[-1, 1].map(s => cylAlong(add(p, scl(axis, s * 0.017)), axis, 0.005, 0.046, "frame"))];
}
// Points du corps posé où se tient le matériel (mêmes noms que body.js : W, W2, back, rack, hips, chest…)
function anchors(R0, pose, J) {
  const { I, rig } = R0, { R, P } = pose;
  const sC = mid(P[I.uarm_r], P[I.uarm_l]), g = pose.grip, on = n => bodyAnchor(R0, R, P, n);
  const a = {
    W: g.r, W2: g.l, hands: mid(g.r, g.l), grip: g.r, back: on("back"), rack: on("rack"), hips: on("hips"), chest: on("chest"),
    H: P[I.pelvis], S: sC, K: P[I.shin_r], A: P[I.foot_r], E: P[I.farm_r], K2: P[I.shin_l], A2: P[I.foot_l], E2: P[I.farm_l],
  };
  return a;
}
const refName = r => (typeof r === "string" ? r : r && typeof r === "object" && !Array.isArray(r) ? r.j : null);
const HAND_REF = new Set(["W", "W2", "hands", "grip"]);
// Toutes les pièces de matériel d'un mouvement, pour une pose
export function gearOf(move, R0, pose, J) {
  const out = [], A = anchors(R0, pose, J), side = J.kind === "side";
  const at = ref => {
    if (Array.isArray(ref)) return J.map ? J.map(ref) : null;
    const n = refName(ref), base = A[n] ?? (n && J.map && J.j?.[n] ? J.map(J.j[n]) : null);
    if (!base) return null;
    if (HAND_REF.has(n)) return base; // dans le poing (le décalage du dessin plaçait la barre près du poignet)
    return ref && typeof ref === "object" ? add(base, [0, -(ref.dy || 0) * SCALE, (ref.dx || 0) * SCALE]) : base;
  };
  const lateral = [1, 0, 0];
  // poignée d'haltère : en travers de profil (curl, développé), d'avant en arrière de face (élévations, haussements),
  // dans l'axe du buste couché (écarté vu de dessus)
  const Rt = pose.R[R0.I.pelvis], dbAxis = side ? lateral : J.kind === "top" ? mv(Rt, [0, 1, 0]) : mv(Rt, [0, 0, 1]);
  const fixed = ref => (J.map ? J.map(Array.isArray(ref) ? ref : at2d(J.j, ref)) : null); // point du dessin, posé en 3D
  const gax = s => (R0.hands ? pose.gax[s] : lateral); // axe de ce que serre la main
  const hand = s => A[s === "r" ? "W" : "W2"];
  const gear = move.gear || [], att = move.att, midFrame = MID_FRAME.has(move.id);
  const machineArms = side && gear.some(o => o.k === "line" && refName(o.to) === "W" && o.cls?.includes("frame"));
  // poteau qui retient un élastique (développé, extension du genou) : dans l'axe de l'élastique
  const bandPost = g => gear.find(b => b.k === "band" && Array.isArray(b.from) && Math.abs(b.from[0] - g.x) < 4);
  for (const g of gear) {
    // matériel dessiné derrière le corps : de l'autre côté ; bâti du vélo, du rameur, de l'elliptique : dans l'axe
    const sideX = midFrame ? 0 : g.back ? 0.28 : 0.3;
    if (g.k === "plate") { // barre chargée (le disque du dessin est le bout de la barre)
      if (att === "landmine") continue; // les disques sont au bout de la barre du landmine (plus bas)
      const c = at(g.at || "W");
      if (c) out.push(...barbell([0, c[1], c[2]], lateral, Math.max(0.12, (g.r || 8.5) * SCALE)));
    } else if (g.k === "db" && g.r) { // haltère tenu à deux mains par le disque du haut, dans le prolongement des avant-bras
      const fa = unit(add(sub(pose.P[R0.I.hand_r], pose.P[R0.I.farm_r]), sub(pose.P[R0.I.hand_l], pose.P[R0.I.farm_l])));
      out.push(...dumbbell(sub(A.hands, scl(fa, 0.111)), fa));
    } else if (g.k === "db") { // haltère dans une main (ou les deux) : la poignée dans le poing, le long des jointures
      for (const s of dbHands(move, g, handsTogether(J))) out.push(...dumbbell(A[s === "r" ? "W" : "W2"], R0.hands ? pose.gax[s] : dbAxis));
    } else if (g.k === "kb") { // poignée dans le poing (ou les deux), la boule pend sous la main (ou repose sur l'avant-bras)
      const s = refName(g.at) === "W2" ? "l" : "r", h = g.rel == null ? A.hands : A[s === "r" ? "W" : "W2"], ax = R0.hands ? pose.gax[s] : lateral;
      const fwd = unit(sub(pose.P[R0.I["hand_" + s]], pose.P[R0.I["farm_" + s]]));
      const down = g.rel === 180 ? scl(fwd, -1) : g.ang != null ? [0, -1, 0] : fwd;
      out.push(...kettlebell(h, ax, down));
    } else if (side && (g.k === "pad" || g.k === "seat")) { // banc, dossier, coussin : sur sa planche, son tube et ses pieds
      const p0 = g.at ? at2d(J.j, g.at) : [g.x, g.y], d = dirA(g.ang ?? 90), th = (g.th || 4) * SCALE, l = (g.len || 20) * SCALE;
      const a0 = J.map(p0), e = J.map([p0[0] + d[0] * (g.len || 20), p0[1] + d[1] * (g.len || 20)]), axis = unit(sub(e, a0));
      const n = unit(cross(lateral, axis)), dn = scl(n, dot(n, [0, 1, 0]) > 0 ? -1 : 1); // vers le dessous du coussin
      const c = add(mid(a0, e), scl(dn, th / 2)), Rm = frame([0, 0, 1], [1, 0, 0], axis, lateral);
      out.push(box(c, Rm, 0.3, th, l), box(add(c, scl(dn, th / 2 + 0.008)), Rm, 0.27, 0.016, l * 0.97, "frame"));
      if (g.legs?.length) out.push(box(add(c, scl(dn, th / 2 + 0.04)), Rm, 0.07, 0.05, l * 0.8, "frame"));
      for (const [f] of g.legs || []) { // un montant jusqu'au sol, une barre d'appui en travers, embouts en caoutchouc
        const p = add(add(a0, scl(axis, l * f)), scl(dn, th + 0.06)), y = Math.max(0.05, p[1]);
        out.push(box([0, y / 2, p[2]], ID, 0.05, y, 0.05, "frame"), { ...box([0, 0.025, p[2]], ID, 0.42, 0.05, 0.06, "frame"), nb: 1 });
        for (const k of [-1, 1]) out.push({ ...box([k * 0.215, 0.026, p[2]], ID, 0.03, 0.052, 0.065, "plate"), nb: 1 });
      }
    } else if (side && g.k === "post" && R0.hands && J.hands?.r?.dip === g) { // barres parallèles : une sous chaque main
      const a0 = J.map([g.x, g.y]), b0 = J.map([g.x2, g.y2]);
      for (const s of ["r", "l"]) { const h = A[s === "r" ? "W" : "W2"]; out.push(cylBetween([h[0], h[1], a0[2]], [h[0], h[1], b0[2]], 0.02)); }
    } else if (side && (g.k === "post" || g.k === "rail")) {
      const a0 = J.map([g.x, g.y]), b0 = J.map([g.x2 ?? g.x, g.y2 ?? FLOOR]), upright = g.x2 == null, bp = upright ? bandPost(g) : null;
      const xs = g.k === "rail" ? [-0.55, 0.55]
        : bp ? [refName(bp.to) === "K" ? A.K[0] : 0] // l'élastique part du poteau
        : RAILS.has(move.id) && !upright && g.y2 !== g.y ? [-0.32, 0.32] // rails de la presse, du hack squat : de chaque côté
        : upright && gear.some(o => o.k === "bar" && o.post === false) ? [-0.6, 0.6] // montants aux bouts de la barre
        : upright && machineArms ? [-0.42, 0.42] // bâti de la machine, de part et d'autre des bras
        : [sideX];
      if (g.k === "rail") { // Smith : tiges de guidage chromées dans un cadre (montants, traverse, pieds), hors cadrage
        const top = Math.max(a0[1], b0[1]), z = (a0[2] + b0[2]) / 2;
        for (const x of xs) out.push(cylBetween([x, b0[1], z], [x, top, z], 0.016, "chrome"));
        for (const x of [-0.63, 0.63]) out.push({ ...box([x, top / 2, z], ID, 0.06, top, 0.06, "frame"), nb: 1 }, { ...box([x, 0.025, z], ID, 0.07, 0.05, 0.8, "frame"), nb: 1 });
        out.push({ ...box([0, top, z], ID, 1.32, 0.06, 0.06, "frame"), nb: 1 });
      } else {
        for (const x of xs) out.push(cylBetween([x, a0[1], a0[2]], [x, b0[1], b0[2]], 0.025, "frame"));
        if (upright && machineArms && xs.length === 2) { // bâti de la machine : traverse en haut, pile de plaques sur le côté
          const top = Math.max(a0[1], b0[1]);
          out.push(cylBetween([xs[0], top, a0[2]], [xs[1], top, a0[2]], 0.03, "frame"), ...stackAt(0.68, a0[2], top, 0.16 * (J.p ?? 0)));
        }
      }
    } else if (side && g.k === "bar") { // barre de traction (ou basse, rowing inversé) : dans les poings
      const c = R0.hands ? [0, A.W[1], A.W[2]] : J.map([g.x, g.y]);
      out.push(cylAlong(c, lateral, 1.2, 0.016));
      if (g.post !== false) for (const x of [-0.62, 0.62]) { // montants (la barre entre dedans) et pieds, hors cadrage
        out.push({ ...box([x, (c[1] + 0.06) / 2, c[2]], ID, 0.06, c[1] + 0.06, 0.06, "frame"), nb: 1 }, { ...box([x, 0.025, c[2]], ID, 0.07, 0.05, 0.9, "frame"), nb: 1 });
      }
    } else if (g.k === "roller") { // roue abdominale : poignées dans les poings, la roue au milieu
      const c = A.hands, ax = side ? lateral : unit(sub(A.W2, A.W));
      out.push(cylAlong(c, ax, 0.34, 0.011, "chrome"), { ...cylAlong(c, ax, 0.06, 0.09, "plate"), k: "tire" }, cylAlong(c, ax, 0.064, 0.034, "frame"));
      for (const s of ["r", "l"]) out.push(cylAlong(hand(s), ax, 0.09, 0.018, "pad")); // poignées en mousse
    } else if (side && g.k === "box") {
      const a0 = J.map([g.x, g.y]), b0 = J.map([g.x + g.w, FLOOR]);
      out.push(box(mid(a0, b0), ID, 0.5, Math.abs(a0[1] - b0[1]), Math.abs(b0[2] - a0[2]), "wood"));
    } else if (side && g.k === "mat") {
      const a0 = J.map([g.x, FLOOR]), b0 = J.map([g.x + g.w, FLOOR]);
      out.push(box([0, 0.004, (a0[2] + b0[2]) / 2], ID, 0.7, 0.008, Math.abs(b0[2] - a0[2]), "pad"));
    } else if (side && g.k === "roll") {
      const c = fixed(g.at);
      if (c) out.push(cylAlong([0, c[1], c[2]], lateral, 0.3, (g.r || 3) * SCALE, "pad"), cylAlong([0, c[1], c[2]], lateral, 0.42, 0.012, "chrome")); // boudin en mousse sur son axe
    } else if (side && g.k === "wall") { // mur (chaise contre le mur, étirements, mollets) : sur toute la largeur
      // hors cadrage ; caché quand la caméra passe derrière (il masquerait le corps) : cut = côté d'où on le voit
      const a0 = J.map([g.x, g.y ?? 8]), b0 = J.map([g.x + 3, FLOOR]), z = (a0[2] + b0[2]) / 2;
      out.push({ ...box([0, a0[1] / 2, z], ID, 1.6, a0[1], Math.abs(b0[2] - a0[2]), "wall"), nb: 1, cut: [z, 0.8, a0[1]] });
    } else if (side && g.k === "circle") {
      const c = J.map([g.x, g.y]), r = (g.r || 3) * SCALE;
      if (g.cls?.includes("roll")) out.push(cylAlong([0, c[1], c[2]], lateral, 0.9, r, "foam")); // rouleau de massage, en travers
      else if (g.spin) { // roue du vélo : volant, axe, manivelles jusqu'aux pédales (les chevilles tournent sur ce cercle)
        out.push({ ...cylAlong([0, c[1], c[2]], lateral, 0.05, r, "plate"), k: "plate" }, cylAlong([0, c[1], c[2]], lateral, 0.056, r * 0.3, "chrome"), cylAlong([0, c[1], c[2]], lateral, 0.34, 0.015));
        for (const [k, x] of [["A", -0.15], ["A2", 0.15]]) { const f = A[k]; out.push(cylBetween([x, c[1], c[2]], [x, f[1], f[2]], 0.014), cylAlong(f, lateral, 0.11, 0.013)); }
      }
    } else if (side && g.k === "sled") { // plateau de la presse, sous les pieds
      const p2 = at2d(J.j, g.at || "toe"), d0 = dirA(g.ang ?? 0), p = J.map(p2);
      const d = unit(sub(J.map([p2[0] + d0[0], p2[1] + d0[1]]), p));
      let n = unit(cross(lateral, d)); if (dot(n, sub(A.H, p)) > 0) n = scl(n, -1);
      const Rs = frame([0, 0, 1], [1, 0, 0], d, lateral), hc = add(p, scl(n, 0.14));
      out.push(box(add(p, scl(n, 0.03)), Rs, 0.72, 0.04, 0.36, "frame"), box(hc, Rs, 0.62, 0.06, 0.3, "frame")); // plateau, chariot
      for (const s of [-1, 1]) { // une corne de chaque côté du chariot, chargée d'un disque
        out.push(cylAlong(add(hc, [s * 0.47, 0, 0]), lateral, 0.32, 0.025, "chrome"), { ...cylAlong(add(hc, [s * 0.42, 0, 0]), lateral, 0.05, 0.17, "plate"), k: "plate" });
        out.push(cylAlong(add(hc, [s * 0.42, 0, 0]), lateral, 0.056, 0.05, "chrome"));
      }
    } else if (side && g.k === "rope") { // corde à sauter : des mains à son point le plus loin, qui tourne autour du corps
      const j = J.j, t = (j.q.ropeT ?? 0) * Math.PI * 2, top = j.C[1] - 9, c = [(j.C[0] + j.A[0]) / 2, (top + FLOOR) / 2], ry = (FLOOR - top) / 2 + 1;
      const P = J.map([c[0] + Math.sin(t) * 21, Math.min(FLOOR - 0.6, c[1] - Math.cos(t) * ry)]), ctl = sub(scl(P, 2), mid(A.W, A.W2)), pts = [];
      for (let i = 0; i <= 12; i++) { const u = i / 12, v = 1 - u; pts.push(add(add(scl(A.W, v * v), scl(ctl, 2 * u * v)), scl(A.W2, u * u))); }
      out.push(...polyline(pts, 0.005, "band"));
      for (const s of ["r", "l"]) out.push(cylAlong(hand(s), gax(s), 0.12, 0.014, "plate")); // poignées
    } else if (side && g.k === "wave") { // battle ropes : une corde par main, ondulée jusqu'à l'ancrage au sol
      const a = J.map([g.x, g.y]), T = (J.j.q.ropeT ?? 0) * Math.PI * 2;
      for (const [s, ph] of [["r", 0], ["l", Math.PI]]) {
        const h = hand(s), pts = [];
        for (let i = 0; i <= 14; i++) { const u = i / 14, p = add(scl(h, 1 - u), scl([h[0] * 0.3, a[1], a[2]], u)); pts.push(add(p, [0, Math.sin(u * 9 + T + ph) * 5 * SCALE * (1 - u), 0])); }
        out.push(...polyline(pts, 0.017, "rope").map((c, i) => (i > 6 ? { ...c, nb: 1 } : c))); // le bout lointain sort du cadre, comme le dessin
      }
    } else if (side && g.k === "cable") { // poulie (sur sa colonne), câble jusqu'à ce qu'on tient : barre, corde, poignée, sangle
      const f = J.map(g.from), kind = att || (refName(g.to) === "A" ? "cuff" : "d"), hc = A.hands;
      const two = kind !== "cuff" && !(kind === "d" && len(sub(A.W, A.W2)) > 0.2), lat = move.id === "pallof"; // Pallof : câble de côté
      let end = kind === "cuff" ? A.A : two ? hc : A.W;
      const pulley = lat ? [0.95, end[1], end[2]] : [two ? 0 : end[0], f[1], f[2]], toP = unit(sub(pulley, end));
      if (kind === "lat" || kind === "bar") { // barre dans les poings (longue, aux bouts recourbés, au tirage vertical)
        const ax = unit(sub(A.W2, A.W), lateral), half = Math.max(kind === "lat" ? 0.6 : 0.3, len(sub(A.W2, A.W)) / 2 + 0.08);
        out.push(cylAlong(hc, ax, half * 2, 0.014));
        if (kind === "lat") for (const k of [-1, 1]) out.push(cylBetween(add(hc, scl(ax, k * half)), add(add(hc, scl(ax, k * (half + 0.05))), scl(toP, -0.07)), 0.014));
      } else if (kind === "rope" || kind === "v") { // corde (un bout par main, nœud au bout) ou poignée en V
        end = add(hc, scl(toP, kind === "rope" ? 0.15 : 0.1));
        for (const s of ["r", "l"]) {
          const h = hand(s), d = unit(sub(h, end));
          if (kind === "rope") out.push(cylBetween(end, h, 0.011, "rope"), cylAlong(add(h, scl(d, 0.05)), d, 0.035, 0.02, "plate"));
          else out.push(cylBetween(end, h, 0.012), cylAlong(h, gax(s), 0.11, 0.015));
        }
      } else if (kind === "d") { // poignée simple dans le poing
        const ax = gax("r"), ap = add(end, scl(toP, 0.07));
        out.push(cylAlong(end, ax, 0.12, 0.015));
        for (const k of [-1, 1]) out.push(cylBetween(add(end, scl(ax, k * 0.06)), ap, 0.008));
        end = ap;
      } else if (kind === "cuff") out.push(cylAlong(end, unit(sub(pose.P[R0.I.foot_r], pose.P[R0.I.shin_r])), 0.05, 0.052, "pad")); // sangle de cheville
      out.push(cylBetween(pulley, end, 0.004), ...pulleyAt(pulley, lateral));
      if (g.post) { const t = J.map([g.post[0], g.post[1]]); out.push(...tower(pulley[0], t[2], Math.max(t[1], pulley[1] + 0.05), pulley, false, 0.22 * (J.p ?? 0))); }
      else if (lat) out.push(...tower(1.05, pulley[2], 1.9, pulley, true));
    } else if (g.k === "cable") { // de face : poulies sur leurs colonnes (ou élastiques accrochés) jusqu'aux mains
      const from = Array.isArray(g.from?.[0]) ? g.from : [g.from];
      from.forEach((f, i) => {
        const s = (g.to || ["WL", "WR"])[i] === "WL" ? (move.back ? "l" : "r") : (move.back ? "r" : "l"), h = hand(s);
        const p0 = J.fixed ? J.fixed(f) : null;
        if (!p0 || !h) return;
        const pulley = [p0[0], p0[1], -0.08];
        if (g.band) { out.push(...strand(pulley, h, 0.008, "band", 0.01), cylAlong(pulley, [0, 1, 0], 0.08, 0.025, "frame")); return; }
        out.push(cylBetween(pulley, h, 0.004), ...pulleyAt(pulley, [0, 0, 1]), cylAlong(h, gax(s), 0.12, 0.015));
        const post = g.post?.[i];
        if (post) { const t = J.fixed([post[0], post[1]]); out.push(...tower(t[0], pulley[2], t[1], pulley, true)); }
      });
    } else if (side && g.k === "band") { // élastique : du poteau (ou sous les pieds) jusqu'aux mains, ou derrière le genou
      const a0 = at(g.from);
      if (!a0) continue;
      if (refName(g.to) === "K") { const k = A.K; out.push(...strand([k[0], a0[1], a0[2]], k, 0.012, "band", 0.01), cylAlong(k, lateral, 0.16, 0.03, "band")); continue; }
      const post = Array.isArray(g.from);
      for (const s of ["r", "l"]) {
        const h = hand(s), foot = A[s === "r" ? "A" : "A2"];
        out.push(...strand(post ? [0, a0[1], a0[2]] : [foot[0], a0[1], a0[2]], h, 0.007, "band", 0.015), cylAlong(h, gax(s), 0.11, 0.014, "plate"));
      }
    } else if (g.k === "band") { // de face : entre les mains, ou en boucle autour des chevilles, des genoux
      const [a, b] = g.legs ? [A.K, A.K2] : g.ankles ? [A.A, A.A2] : [A.W, A.W2];
      if (g.legs || g.ankles) for (const dz of [-0.045, 0.045]) out.push(...strand(add(a, [0, 0, dz]), add(b, [0, 0, dz]), 0.008, "band", 0.004));
      else out.push(...strand(a, b, 0.008, "band", 0.012));
    } else if (g.k === "kpad") { // coussins contre les genoux (adducteurs : dedans ; abducteurs : dehors) et le siège
      for (const k of ["K", "K2"]) {
        const K = A[k], s = Math.sign(K[0]) || (k === "K" ? -1 : 1);
        out.push(box([K[0] + (g.out ? 1 : -1) * s * 0.085, K[1] + 0.03, K[2] - 0.06], ID, 0.05, 0.2, 0.16, "pad"));
      }
      const P0 = pose.P[R0.I.pelvis];
      out.push(box([P0[0], P0[1] - 0.15, P0[2] + 0.12], ID, 0.46, 0.08, 0.5, "pad"));
    } else if (side && g.k === "line" && att === "landmine") { // rowing T-bar : barre posée au sol par un bout, disques et poignée en V
      const piv = J.map(g.from), hc = A.hands, base = [0, piv[1], piv[2]], d = unit(sub(hc, base));
      const plate = gear.find(o => o.k === "plate"), r = Math.max(0.12, (plate?.r || 8) * SCALE);
      const on = (x, l, rad, col, k = "cyl") => ({ ...cylAlong(add(hc, scl(d, x)), d, l, rad, col), k });
      out.push(cylBetween(base, add(hc, scl(d, 0.12)), 0.016), on(0.27, 0.3, 0.025, "chrome")); // barre, manchon
      out.push(on(0.17, 0.05, r, "plate", "plate"), on(0.17, 0.056, r * 0.3, "chrome"), on(0.222, 0.04, r * 0.78, "plate", "plate"), on(0.222, 0.046, r * 0.28, "chrome"), on(0.258, 0.022, 0.04, "chrome"));
      out.push(box([0, 0.03, piv[2]], ID, 0.22, 0.06, 0.22, "frame")); // socle
      for (const s of ["r", "l"]) out.push(cylBetween(hand(s), add(hc, scl(d, 0.02)), 0.01), cylAlong(hand(s), gax(s), 0.11, 0.015));
    } else if (side && g.k === "line" && g.cls?.includes("frame")) {
      const a0 = fixed(g.from), toW = refName(g.to) === "W" && R0.hands;
      if (a0 && toW) for (const s of ["r", "l"]) { // bras de machine : un par main, la poignée dans le poing
        const h = hand(s), x = h[0] + (Math.sign(h[0]) || (s === "r" ? -1 : 1)) * 0.07;
        out.push(cylBetween([x, a0[1], a0[2]], [x, h[1], h[2]], g.cls.includes("thick") ? 0.022 : 0.016, "frame"), cylBetween([x, h[1], h[2]], h, 0.015), cylAlong(h, gax(s), 0.12, 0.016));
      } else {
        const b0 = fixed(g.to);
        if (!a0 || !b0) continue;
        if (["heel", "toe"].includes(refName(g.from))) out.push(box(mid([0, ...a0.slice(1)], [0, ...b0.slice(1)]), frame([0, 0, 1], [1, 0, 0], sub(b0, a0), lateral), 0.4, 0.03, len(sub(b0, a0)) + 0.06, "frame")); // cale-pieds
        else out.push(cylBetween([sideX, a0[1], a0[2]], [sideX, b0[1], b0[2]], 0.02));
      }
    } else if (!side && g.k === "bar") { // de face : barre tenue à deux mains, dans les poings
      const c = A.hands, axis = sub(A.W2, A.W);
      out.push(...barbell(c, len(axis) > 0.05 ? axis : lateral, Math.max(0.12, (g.r || 7.5) * SCALE)));
    } else if (!side && (g.k === "seat" || g.k === "rect")) {
      if (J.kind === "top") { // vue de dessus : banc sous le buste, ou tapis au sol
        const P0 = pose.P[R0.I.pelvis], C0 = mid(pose.P[R0.I.uarm_r], pose.P[R0.I.uarm_l]);
        if (g.cls?.includes("mat")) out.push(box([P0[0], 0.004, (P0[2] + C0[2]) / 2], ID, 0.8, 0.008, 1.9, "pad"));
        else { // banc plat : coussin sous le buste, cadre, deux pieds au sol
          const z0 = (P0[2] + C0[2]) / 2 - 0.1, top = P0[1] - 0.12;
          out.push(box([P0[0], top - 0.04, z0], ID, 0.3, 0.08, 1.2, "pad"), box([P0[0], top - 0.088, z0], ID, 0.27, 0.016, 1.16, "frame"));
          for (const k of [-1, 1]) {
            const z = z0 + k * 0.48, h = top - 0.096;
            out.push(box([P0[0], h / 2, z], ID, 0.05, h, 0.05, "frame"), { ...box([P0[0], 0.02, z], ID, 0.42, 0.04, 0.06, "frame"), nb: 1 });
          }
        }
      } else {
        const a0 = J.fixed([g.x, g.y]), b0 = J.fixed([g.x + g.w, g.y + (g.h || 4)]), cx = (a0[0] + b0[0]) / 2, w = Math.abs(b0[0] - a0[0]);
        const cls = g.cls || "", behind = (move.back ? 1 : -1) * 0.2; // derrière le corps, vu de la caméra
        if (cls.includes("mat")) out.push(box([cx, 0.004, 0], ID, w, 0.008, 0.8, "pad")); // tapis au sol
        else if (cls.includes("seat") || g.k === "seat") out.push(box([cx, (a0[1] + b0[1]) / 2, 0], ID, w, Math.abs(a0[1] - b0[1]), 0.42, "pad"));
        else if (cls.includes("box")) out.push({ ...box([cx, (a0[1] + b0[1]) / 2, behind], ID, w, Math.abs(a0[1] - b0[1]), 0.08, "wall"), nb: 1, cut: [behind, w / 2, Math.max(a0[1], b0[1])] }); // mur
        else out.push(box([cx, (a0[1] + b0[1]) / 2, behind], ID, w, Math.abs(a0[1] - b0[1]), 0.08, "pad")); // dossier, panneau
      }
    } else if (!side && g.k === "post") {
      const a0 = J.fixed([g.x, g.y]), b0 = J.fixed([g.x2 ?? g.x, g.y2 ?? FLOOR]), z = (move.back ? 1 : -1) * 0.3;
      out.push(cylBetween([a0[0], a0[1], z], [b0[0], b0[1], z], 0.025));
    }
  }
  if (move.id === "pec_deck") { // pec deck : un coussin contre chaque avant-bras, au bout d'un bras qui pivote au-dessus de l'épaule
    const top = A.S[1] + 0.42, zb = A.S[2] - 0.06;
    for (const [e, w] of [[A.E, A.W], [A.E2, A.W2]]) {
      const sg = Math.sign(e[0]) || 1, ax = unit(sub(w, e)), c = add(mid(e, w), [-sg * 0.05, 0, 0.02]), pv = [e[0] * 0.6, top, zb];
      out.push(box(c, frame([0, 0, 1], [1, 0, 0], ax, lateral), 0.05, 0.08, 0.26, "pad"), cylBetween(add(c, scl(ax, 0.13)), pv, 0.02, "frame"));
    }
    out.push({ ...cylBetween([A.E[0] * 0.6, top, zb], [A.E2[0] * 0.6, top, zb], 0.035, "frame"), nb: 1 }, { ...box([0, top / 2, zb - 0.2], ID, 0.1, top, 0.1, "frame"), nb: 1 });
  }
  return out;
}

/* ---------- Cadrage : tout le mouvement dans le champ ---------- */
export function bounds(move, R0, steps = 8) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  const grow = (p, r = 0) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i] - r); hi[i] = Math.max(hi[i], p[i] + r); } };
  for (let i = 0; i <= steps; i++) {
    const J = lift(move, i / steps), pose = retarget(R0, J);
    pose.P.forEach(p => grow(p, 0.08));
    grow(pose.tipOf(R0.I.head), 0.06);
    for (const s of ["r", "l"]) { grow(pose.grip[s], 0.06); for (const t of pose.tips[s]) grow(t, 0.02); if (!pose.tips[s].length) grow(pose.tipOf(R0.I["hand_" + s]), 0.1); }
    grow(pose.tipOf(R0.I.foot_r), 0.03); grow(pose.tipOf(R0.I.foot_l), 0.03);
    // matériel : disques et coussins entiers, barres et câbles par leur milieu
    for (const g of gearOf(move, R0, pose, J)) {
      if (g.nb) continue; // hors du cadre, comme le dessin (bout des battle ropes)
      const M = g.m, half = 0.5 * Math.hypot(M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7], M[8]);
      grow(g.c, THIN.has(g.col) ? 0.03 : Math.min(half, 0.6));
    }
  }
  return { lo, hi, c: mid(lo, hi), r: len(sub(hi, lo)) / 2 };
}

/* ---------- WebGL ---------- */
// Corps : chaque os est un quaternion (uQ) et une translation (uT) ; les os « virtuels » des doigts (numéros ≥ NB)
// prennent la rotation de leur rangée (FROW…) et leur propre translation. L'avant-bras se vrille progressivement du
// coude au poignet (uTw : axe et angle, pivot et numéro de l'os, droite puis gauche ; 4e octet du sommet : sa part).
const bodyVS = (nb, nt, frow, nc) => `attribute vec3 aPos; attribute vec4 aNor; attribute vec4 aSkin;
uniform mat4 uMVP; uniform vec3 uLo; uniform vec3 uSpan;
uniform vec4 uQ[${nb}]; uniform vec4 uT[${nt}]; uniform vec4 uTw[4]; uniform vec4 uCol[${nc}];
varying vec3 vN; varying vec4 vC; varying vec3 vW;
vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 spin(vec3 k, float a, vec3 v) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
vec4 rotOf(int b) {
  if (b < ${nb}) return uQ[b];
  int k = b - ${nb}, sd = k / 12;
  return uQ[${frow} + sd * 3 + (k - sd * 12) / 4];
}
void main() {
  vec3 p = uLo + (aPos + 32768.0) / 65535.0 * uSpan;
  vec3 r = vec3(p.x, p.z, -p.y);
  vec3 n = vec3(aNor.x, aNor.z, -aNor.y) / 127.0;
  vec3 rt = r, nt = n; float fb = -1.0;
  if (aSkin.w > 0.5) {
    bool left = aSkin.w > 127.5;
    float t = (aSkin.w - (left ? 128.0 : 1.0)) / 126.0;
    vec4 A = left ? uTw[2] : uTw[0], P = left ? uTw[3] : uTw[1];
    rt = P.xyz + spin(A.xyz, t * A.w, r - P.xyz); nt = spin(A.xyz, t * A.w, n); fb = P.w;
  }
  int b0 = int(aSkin.x + 0.5), b1 = int(aSkin.y + 0.5);
  vec4 q0 = rotOf(b0), q1 = rotOf(b1);
  bool v0 = abs(aSkin.x - fb) < 0.5, v1 = abs(aSkin.y - fb) < 0.5;
  float w0 = aSkin.z / 255.0;
  vec3 w = (qrot(q0, v0 ? rt : r) + uT[b0].xyz) * w0 + (qrot(q1, v1 ? rt : r) + uT[b1].xyz) * (1.0 - w0);
  vN = qrot(q0, v0 ? nt : n) * w0 + qrot(q1, v1 ? nt : n) * (1.0 - w0);
  vC = uCol[int(aNor.w + 0.5)]; vW = w;
  gl_Position = uMVP * vec4(w, 1.0);
}`;
// Matériel (pièces rigides) et sol
const gearVS = `attribute vec3 aPos; attribute vec4 aNor;
uniform mat4 uMVP; uniform mat4 uModel; uniform mat3 uNorm; uniform vec4 uGearCol;
varying vec3 vN; varying vec4 vC; varying vec3 vW;
void main() { vec4 w = uModel * vec4(aPos, 1.0); vN = uNorm * aNor.xyz; vC = uGearCol; vW = w.xyz; gl_Position = uMVP * w; }`;
// uMat (matériel ; 0 pour le corps) : brillance en plus ou en moins, et part de métal, qui reflète un studio (plafond
// clair, sol sombre, la lampe) teinté par sa couleur
const FS = `precision mediump float;
varying vec3 vN; varying vec4 vC; varying vec3 vW;
uniform vec3 uEye; uniform vec3 uKey; uniform vec3 uFill; uniform vec3 uBack;
uniform float uFloorOn; uniform vec4 uFloor; uniform vec3 uFloorCol;
uniform vec2 uMat;
void main() {
  if (uFloorOn > 0.5) { // sol : un disque qui s'estompe vers le bord (couleur prémultipliée)
    float a = (1.0 - smoothstep(uFloor.z, uFloor.w, length(vW.xz - uFloor.xy))) * 0.9;
    gl_FragColor = vec4(pow(uFloorCol, vec3(0.4545)) * a, a); return;
  }
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uEye - vW);
  float k = dot(n, uKey), wrap = max((k + 0.4) / 1.4, 0.0), f = max(dot(n, uFill), 0.0);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.6) * (0.35 + 0.65 * max(dot(n, uBack), 0.0));
  float s = pow(max(dot(n, normalize(uKey + v)), 0.0), 42.0 + 60.0 * uMat.y);
  vec3 c = vC.rgb * (0.12 + 0.62 * mix(max(k, 0.0), wrap, 0.45) + 0.24 * f);
  vec3 r = reflect(-v, n);
  vec3 env = mix(vec3(0.03, 0.035, 0.045), vec3(0.62, 0.66, 0.74), smoothstep(-0.15, 0.55, r.y)) + vec3(0.6) * pow(max(dot(r, uKey), 0.0), 24.0);
  c = mix(c, env * (0.25 + 1.1 * vC.rgb), uMat.y) + vec3(0.92, 0.95, 1.0) * ((0.2 + uMat.x) * s + 0.3 * rim);
  c += vC.rgb * vC.a; // muscle qui s'allume pendant l'effort
  gl_FragColor = vec4(pow(c, vec3(0.4545)), 1.0);
}`;
export const GEAR_COL = { metal: [0.5, 0.52, 0.55, 0], chrome: [0.62, 0.64, 0.68, 0], knurl: [0.3, 0.31, 0.33, 0], plate: [0.03, 0.03, 0.035, 0],
  iron: [0.045, 0.045, 0.05, 0], stack: [0.09, 0.095, 0.1, 0], pad: [0.07, 0.075, 0.09, 0], frame: [0.16, 0.17, 0.19, 0],
  band: [0.95, 0.2, 0.02, 0.45], rope: [0.2, 0.15, 0.08, 0], wall: [0.12, 0.125, 0.14, 0], foam: [0.05, 0.13, 0.32, 0], wood: [0.36, 0.22, 0.11, 0] };
// matière : [brillance en plus (ou en moins) de celle du corps, métal (0 : peint, caoutchouc ; 1 : chromé)]
export const GEAR_MAT = { metal: [0.25, 0.65], chrome: [0.55, 1], knurl: [0.05, 0.45], plate: [-0.14, 0], iron: [0, 0.15], stack: [0.05, 0.25],
  pad: [-0.06, 0], frame: [0.06, 0.2], band: [-0.1, 0], rope: [-0.17, 0], wall: [-0.17, 0], foam: [-0.12, 0], wood: [-0.15, 0] };
// pièces fines (barre, manchons, tiges) : comptent par leur milieu dans le cadrage
const THIN = new Set(["metal", "chrome", "knurl"]);

// Maillages du matériel : cylindre (axe x, rayon 1, longueur 1) et boîte (côté 1), centrés
function cylinderMesh(seg = 20) {
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, y = Math.cos(a), z = Math.sin(a); pos.push(-0.5, y, z, 0.5, y, z); nor.push(0, y, z, 0, 0, y, z, 0); }
  // faces tournées vers l'extérieur (sens direct vu du dehors) : sinon l'éclairage s'inverse
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 3, a + 1, a, a + 2, a + 3); }
  for (const x of [-0.5, 0.5]) { // couvercles
    const c = pos.length / 3; pos.push(x, 0, 0); nor.push(Math.sign(x), 0, 0, 0);
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; pos.push(x, Math.cos(a), Math.sin(a)); nor.push(Math.sign(x), 0, 0, 0); }
    for (let i = 0; i < seg; i++) idx.push(...(x > 0 ? [c, c + 1 + i, c + 2 + i] : [c, c + 2 + i, c + 1 + i]));
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}
// Pièce de révolution autour de l'axe x : profil [[x, rayon, lisse?], ...] d'un bout (rayon 0) à l'autre (rayon 0).
// Arête vive à chaque point du profil, sauf aux points « lisses » (normale moyenne des deux segments voisins).
export function latheMesh(profile, seg = 24) {
  const pos = [], nor = [], idx = [];
  const sn = profile.slice(1).map(([x1, r1], i) => { const [x0, r0] = profile[i], L = Math.hypot(x1 - x0, r1 - r0) || 1; return [(r0 - r1) / L, (x1 - x0) / L]; });
  const vn = (i, k) => {
    if (!profile[i][2] || i === 0 || i === profile.length - 1) return sn[k];
    const a = sn[i - 1], b = sn[i], l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
  };
  for (let k = 0; k < sn.length; k++) {
    const [x0, r0] = profile[k], [x1, r1] = profile[k + 1], n0 = vn(k, k), n1 = vn(k + 1, k), b = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, cy = Math.cos(a), sz = Math.sin(a);
      pos.push(x0, r0 * cy, r0 * sz, x1, r1 * cy, r1 * sz);
      nor.push(n0[0], n0[1] * cy, n0[1] * sz, 0, n1[0], n1[1] * cy, n1[1] * sz, 0);
    }
    for (let i = 0; i < seg; i++) { const a = b + i * 2; idx.push(a, a + 3, a + 1, a, a + 2, a + 3); }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}
// Prisme à n pans le long de l'axe x (rayon 1 aux arêtes, longueur 1), faces planes : tête d'haltère hexagonale
export function prismMesh(n = 6) {
  const pos = [], nor = [], idx = [], P = k => { const a = (k / n) * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; };
  for (let k = 0; k < n; k++) {
    const [y0, z0] = P(k), [y1, z1] = P(k + 1), am = ((k + 0.5) / n) * Math.PI * 2, b = pos.length / 3;
    pos.push(-0.5, y0, z0, 0.5, y0, z0, -0.5, y1, z1, 0.5, y1, z1);
    for (let i = 0; i < 4; i++) nor.push(0, Math.cos(am), Math.sin(am), 0);
    idx.push(b, b + 3, b + 1, b, b + 2, b + 3);
  }
  for (const x of [-0.5, 0.5]) {
    const b = pos.length / 3; pos.push(x, 0, 0); nor.push(Math.sign(x), 0, 0, 0);
    for (let k = 0; k < n; k++) { const [y, z] = P(k); pos.push(x, y, z); nor.push(Math.sign(x), 0, 0, 0); }
    for (let k = 0; k < n; k++) { const i0 = b + 1 + k, i1 = b + 1 + ((k + 1) % n); idx.push(...(x > 0 ? [b, i0, i1] : [b, i1, i0])); }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}
const sphereArc = (from, to, k) => Array.from({ length: k + 1 }, (_, i) => { const t = (from + (to - from) * i / k) * Math.PI / 180; return [Math.sin(t), Math.cos(t), true]; });
// Les maillages du matériel, par nom de pièce (k)
export const gearMeshes = () => ({ cyl: cylinderMesh(), box: boxMesh(), plate: latheMesh(PLATE_PROF), hex: prismMesh(6),
  bell: latheMesh(BELL_PROF, 28), pulley: latheMesh(PULLEY_PROF, 20), tire: latheMesh(TIRE_PROF) });
// disque de barre (x : épaisseur, rayon 1) : moyeu à plat (couvert par la pièce en métal), faces creusées, rebord épais arrondi
const PLATE_PROF = [[-0.5, 0], [-0.5, 0.3], [-0.38, 0.33], [-0.38, 0.8], [-0.5, 0.86], [-0.5, 0.95], [-0.44, 1], [0.44, 1], [0.5, 0.95], [0.5, 0.86], [0.38, 0.8], [0.38, 0.33], [0.5, 0.3], [0.5, 0]];
// boule de kettlebell (sphère de rayon 1, x vers l'anse) : fond plat, ouverte en haut sous l'anse
const BELL_PROF = [[-0.9, 0], [-0.9, 0.42], ...sphereArc(-64, 62, 12).map((p, i, a) => (i === 0 || i === a.length - 1 ? [p[0], p[1]] : p)), [0.883, 0]];
// roue de poulie (x : épaisseur, rayon 1) : gorge en V pour le câble
const PULLEY_PROF = [[-0.5, 0], [-0.5, 1], [-0.16, 1], [0, 0.74], [0.16, 1], [0.5, 1], [0.5, 0]];
// roue abdominale (x : largeur, rayon 1) : pneu aux bords arrondis
const TIRE_PROF = [[-0.5, 0], [-0.5, 0.78], ...sphereArc(-90, 90, 8).map(([sx, cr]) => [sx * 0.42, 0.78 + cr * 0.22, true]).slice(1, -1), [0.5, 0.78], [0.5, 0]];
function boxMesh() {
  const pos = [], nor = [], idx = [];
  const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, 1], [-1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, -1, 0]]];
  for (const [n, u, v] of F) {
    const b = pos.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(...[0, 1, 2].map(i => n[i] * 0.5 + u[i] * 0.5 * s + v[i] * 0.5 * t)); nor.push(...n, 0); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}

// Prise de chaque exercice : pronation (« over », paumes vers le bas ou vers l'arrière, par défaut), supination
// (« under », paumes vers le haut ou vers soi), neutre (paumes face à face).
const UNDER = new Set(["curl", "barbell_curl", "ez_curl", "incline_curl", "concentration", "spider_curl", "preacher", "cable_curl", "band_curl", "chinup", "wrist_curl"]);
const NEUTRAL = new Set(["hammer", "farmer", "db_lunge", "walking_lunge", "db_rdl", "db_row", "kickback", "shrug", "rope_pushdown", "face_pull",
  "bulgarian", "step_up", "dips", "db_fly", "lateral", "front_raise", "close_pulldown", "cable_row", "machine_row", "chest_row", "tbar_row"]);
export const gripOf = id => (UNDER.has(id) ? "under" : NEUTRAL.has(id) ? "neutral" : "over");
// Au bout du câble (le dessin ne montre que la main) : barre longue du tirage vertical, barre droite, corde, poignée en V,
// poignée simple, sangle de cheville ; landmine : barre posée au sol par un bout (rowing T-bar)
const ATTACH = { lat_pull: "lat", close_pulldown: "v", pushdown: "bar", rope_pushdown: "rope", cable_overhead: "rope", straight_pulldown: "bar",
  cable_curl: "bar", cable_row: "v", face_pull: "rope", cable_crunch: "rope", pallof: "d", rower: "bar", cable_kickback: "cuff", tbar_row: "landmine" };
// machines dont le bâti passe entre les jambes (vélo, rameur, elliptique) : dans l'axe du corps, pas sur le côté
const MID_FRAME = new Set(["bike", "rower", "elliptical"]);
// rails de chaque côté du plateau (presse à cuisses, hack squat)
const RAILS = new Set(["leg_press", "press_calf", "hack_squat"]);
// Le mouvement d'un exercice prêt pour la 3D : sa prise, ce qu'on tient au bout du câble
export const forDemo = (move, id) => ({ ...move, id, grip: move.grip || gripOf(id), att: move.att || ATTACH[id] });

// Le squelette préparé d'un corps (os, mains, doigts serrés déjà calculés) : gardé d'une démo à l'autre
const RIGS = new WeakMap();
export const rigOf = body => { let R = RIGS.get(body); if (!R) RIGS.set(body, (R = prepRig(body))); return R; };

// Démarre la démo 3D dans un canevas. colors : une couleur par groupe (colorTable de body3d.js) ; glow : groupes qui
// s'allument à l'effort ; floor : couleur du sol (linéaire) ; id : l'exercice (pour la prise). Renvoie { draw(p, act), reset(), destroy() }.
// camera (essais, captures) : { target: [x, y, z] ou "hand" (main droite), dist, yaw, pitch } remplace le cadrage.
// api impose WebGL 1 ou 2 ; onLost : le contexte s'est perdu en route (la démo est à remonter sur un canevas neuf).
// Si la 3D ne peut pas s'afficher, l'erreur dit pourquoi (code : nogl, lost, gpu, blank, load ; js = bug de calcul).
export function mountDemo3D(canvas, body, move0, colors, opts = {}) {
  const gl = glContext(canvas, opts.api);
  try { return mountOn(gl, canvas, body, move0, colors, opts); }
  catch (e) {
    const lostNow = gl.isContextLost?.();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    if (e?.code) throw e;
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { code: lostNow ? "lost" : "js" }); // bug de calcul : à corriger
  }
}
// La carte graphique prête pour un corps : programmes, sommets du corps, maillages du matériel. Préparé une fois par
// contexte, partagé par les démos qu'il dessine (la démo en grand, ou toutes les vignettes ensemble).
function gpuOf(gl, body) {
  if (!body.skin || !body.rig) throw glError("load", "Corps 3D sans squelette");
  const R0 = rigOf(body), NC = body.parts.length, NT = R0.nb + (R0.hands ? 24 : 0);
  // place des données du corps dans la carte graphique (au moins 128 vecteurs partout ; on reste en dessous)
  const need = 4 + 2 + R0.nb + NT + 4 + NC, room = gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS);
  if (room == null || gl.isContextLost?.()) throw glError("lost", "contexte WebGL perdu");
  if (room < need) throw glError("gpu", `WebGL : ${room} vecteurs pour ${need}`);
  const program = vs => {
    const p = glProgram(gl, vs, FS, ["aPos", "aNor", "aSkin"]);
    const u = {}; return { p, U: n => (u[n] ??= gl.getUniformLocation(p, n)) };
  };
  const bodyP = program(bodyVS(R0.nb, NT, Math.max(0, R0.frow), NC)), gearP = program(gearVS);
  const buf = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
  // positions sur 8 octets (alignées pour Metal), normales + groupe et os sur 4
  const bodyB = { pos: buf(gl.ARRAY_BUFFER, pos4(body)), nor: buf(gl.ARRAY_BUFFER, body.nor), skin: buf(gl.ARRAY_BUFFER, body.skin), idx: buf(gl.ELEMENT_ARRAY_BUFFER, body.idx) };
  const meshes = Object.fromEntries(Object.entries(gearMeshes()).map(([k, m]) => [k, { pos: buf(gl.ARRAY_BUFFER, m.pos), nor: buf(gl.ARRAY_BUFFER, m.nor), idx: buf(gl.ELEMENT_ARRAY_BUFFER, m.idx), n: m.idx.length }]));
  const lo = body.lo, span = body.hi.map((h, i) => h - lo[i]);
  gl.useProgram(bodyP.p);
  gl.uniform3fv(bodyP.U("uLo"), lo); gl.uniform3fv(bodyP.U("uSpan"), span);
  gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
  const model = new Float32Array(16), nrm = new Float32Array(9);
  const drawPiece = g => {
    const m = meshes[g.k], M = g.m;
    model.set([M[0], M[3], M[6], 0, M[1], M[4], M[7], 0, M[2], M[5], M[8], 0, g.c[0], g.c[1], g.c[2], 1]);
    // normales : comatrice de M (juste aussi pour une pièce étirée), le shader les renormalise
    const a = [M[0], M[3], M[6]], b = [M[1], M[4], M[7]], c = [M[2], M[5], M[8]];
    nrm.set([...cross(b, c), ...cross(c, a), ...cross(a, b)]);
    gl.uniformMatrix4fv(gearP.U("uModel"), false, model);
    gl.uniformMatrix3fv(gearP.U("uNorm"), false, nrm);
    gl.uniform4fv(gearP.U("uGearCol"), GEAR_COL[g.col] || GEAR_COL.metal);
    gl.uniform2fv(gearP.U("uMat"), GEAR_MAT[g.col] || GEAR_MAT.metal);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.pos); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.nor); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  };
  const lights = (P, eye, dirL) => {
    gl.uniform3fv(P.U("uEye"), eye); gl.uniform3fv(P.U("uKey"), dirL(-0.55, 0.65, 0.55)); gl.uniform3fv(P.U("uFill"), dirL(0.8, 0.1, 0.4)); gl.uniform3fv(P.U("uBack"), dirL(0.2, 0.4, -0.9));
  };
  return { gl, body, R0, NC, bodyP, gearP, bodyB, drawPiece, lights };
}
// Un mouvement à l'écran : son cadrage, ses couleurs, son sol. draw(p, act, w, h) le dessine dans la zone courante
// (viewport) de w × h pixels ; cam (yaw, pitch, zoom) se règle au doigt, yaw0 et pitch0 sont le cadrage de départ.
function sceneOf(G, move0, colors, { glow = [], floor = [0.045, 0.05, 0.065], id, camera } = {}) {
  const { gl, body, R0, NC, bodyP, gearP, bodyB, drawPiece, lights } = G, move = forDemo(move0, id);
  let bones = null;
  // couleurs : une par groupe ; les groupes qui s'allument (agonistes) changent à chaque image
  const col = new Float32Array(NC * 4);
  colors.slice(0, NC).forEach((c, i) => col.set([c[0], c[1], c[2], 0], i * 4));
  const glowIdx = glow.map(n => body.parts.indexOf(n)).filter(i => i >= 0);
  const base = glowIdx.map(i => col.slice(i * 4, i * 4 + 3));
  // cadrage : vue de profil (côté droit du sportif, un peu de trois quarts), de face, de dos ou de dessus
  const B = bounds(move, R0), FOV = 0.62;
  const J0 = lift(move, 0), lying = Math.abs(unit(sub(mid(J0.shoulder_r, J0.shoulder_l), J0.pelvis))[1]) < 0.55;
  // cam3d : angle de vue propre au mouvement (jambe tendue de l'autre côté, genoux très écartés…)
  const yaw0 = move.cam3d?.yaw ?? (isTop(move) ? 0.65 : move.view === "front" ? (move.back ? Math.PI - 0.3 : 0.3) : -Math.PI / 2 + 0.3);
  const pitch0 = move.cam3d?.pitch ?? (isTop(move) ? 0.72 : lying ? 0.42 : 0.2);
  // distance qui fait tenir tout le mouvement : sa hauteur dans le champ vertical, sa largeur (vue de la caméra) dans le
  // champ horizontal, plus la moitié de sa profondeur
  const ext = sub(B.hi, B.lo), side = move.view !== "front", top = isTop(move);
  const across = side ? ext[2] : ext[0], tall = top ? Math.max(ext[1], ext[2]) : ext[1], deep = side ? ext[0] : top ? ext[1] : ext[2];
  const fit = aspect => { const tv = Math.tan(FOV / 2); return Math.max(1.1, Math.max(tall / 2 / tv, across / 2 / (tv * aspect)) * 1.1 + deep / 2); };
  const cam = { yaw: camera?.yaw ?? yaw0, pitch: camera?.pitch ?? pitch0, zoom: 1 };
  const floorR = Math.max(1.2, B.r * 1.5);
  const floorDisc = { k: "cyl", c: [B.c[0], -0.003, B.c[2]], m: mm(arc([1, 0, 0], [0, 1, 0]), [0.002, 0, 0, 0, floorR, 0, 0, 0, floorR]) };
  function draw(p, act, w, h) {
    const J = lift(move, p), pose = retarget(R0, J);
    const aspect = w / Math.max(1, h);
    const at = camera?.target === "hand" ? pose.grip.r : camera?.target || B.c;
    const eye = orbitEye(at, cam.yaw, cam.pitch, (camera?.dist ?? fit(aspect)) * cam.zoom);
    const mvp = mul(perspective(FOV, aspect, 0.02, 30), lookAt(eye, at, [0, 1, 0]));
    const fwd = unit(sub(at, eye)), right = unit(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
    const dirL = (a, b, c) => unit([right[0] * a + up[0] * b - fwd[0] * c, right[1] * a + up[1] * b - fwd[1] * c, right[2] * a + up[2] * b - fwd[2] * c]);
    // le corps
    gl.useProgram(bodyP.p);
    bones = boneData(R0, pose, bones || undefined);
    gl.uniform4fv(bodyP.U("uQ[0]"), bones.q); gl.uniform4fv(bodyP.U("uT[0]"), bones.t); gl.uniform4fv(bodyP.U("uTw[0]"), bones.tw);
    glowIdx.forEach((i, k) => { const c = base[k], g = 0.75 + 0.35 * act; col.set([c[0] * g, c[1] * g, c[2] * g, 0.45 * act], i * 4); });
    gl.uniform4fv(bodyP.U("uCol[0]"), col);
    gl.uniformMatrix4fv(bodyP.U("uMVP"), false, mvp);
    lights(bodyP, eye, dirL);
    gl.bindBuffer(gl.ARRAY_BUFFER, bodyB.pos); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.SHORT, false, 8, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bodyB.nor); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.BYTE, false, 4, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bodyB.skin); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 4, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bodyB.idx);
    gl.drawElements(gl.TRIANGLES, body.t * 3, gl.UNSIGNED_INT, 0);
    // matériel : maillages rigides ; le sol de ce mouvement (le programme sert à toutes les démos du contexte)
    gl.disableVertexAttribArray(2);
    gl.useProgram(gearP.p);
    gl.uniform4fv(gearP.U("uFloor"), [B.c[0], B.c[2], floorR * 0.35, floorR]); gl.uniform3fv(gearP.U("uFloorCol"), floor);
    gl.uniformMatrix4fv(gearP.U("uMVP"), false, mvp);
    lights(gearP, eye, dirL);
    gl.uniform1f(gearP.U("uFloorOn"), 0);
    for (const g of gearOf(move, R0, pose, J)) if (!masks(g, eye, at)) drawPiece(g);
    // sol en dernier, transparent sur ses bords
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.uniform1f(gearP.U("uFloorOn"), 1); drawPiece(floorDisc); gl.uniform1f(gearP.U("uFloorOn"), 0);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  return { cam, yaw0, pitch0, draw };
}
function mountOn(gl, canvas, body, move0, colors, { onReady, onLost, ...opts } = {}) {
  const S = sceneOf(gpuOf(gl, body), move0, colors, opts), cam = S.cam;
  const size = () => {
    const r = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r);
    if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
  };
  let dead = false, last = { p: 0, act: 0 };
  function draw(p = last.p, act = last.act) {
    if (dead) return;
    last = { p, act };
    size();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    S.draw(p, act, canvas.width, canvas.height);
  }
  // gestes : glisser = tourner, pincer (ou molette) = zoomer, double-toucher = recadrer
  const pts = new Map();
  let pinch0 = 0, zoom0 = 1, lastTap = 0, downAt = null;
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = cam.zoom; downAt = null; }
  });
  canvas.addEventListener("pointermove", e => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1) {
      cam.yaw -= (e.clientX - prev[0]) * 0.009;
      cam.pitch = Math.max(-0.35, Math.min(1.35, cam.pitch + (e.clientY - prev[1]) * 0.006));
    } else if (pts.size === 2 && pinch0 > 0) {
      const [a, b] = [...pts.values()];
      cam.zoom = Math.max(0.45, Math.min(1.8, zoom0 * pinch0 / Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1]))));
    }
    draw();
  });
  const upH = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (downAt && pts.size === 0 && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8 && performance.now() - downAt.t < 400) {
      const now = performance.now();
      if (now - lastTap < 320) reset();
      lastTap = now;
    }
    if (!pts.size) downAt = null;
  };
  canvas.addEventListener("pointerup", upH);
  canvas.addEventListener("pointercancel", upH);
  canvas.addEventListener("wheel", e => { e.preventDefault(); cam.zoom = Math.max(0.45, Math.min(1.8, cam.zoom * (1 + Math.sign(e.deltaY) * 0.1))); draw(); }, { passive: false });
  function reset() { Object.assign(cam, { yaw: S.yaw0, pitch: S.pitch0, zoom: 1 }); draw(); }
  draw(0, 0);
  // première image : une erreur de la carte graphique ou une image vide = la 3D ne marche pas ici
  const err = gl.getError();
  if (gl.isContextLost?.()) throw glError("lost", "contexte WebGL perdu");
  if (err) throw glError("gpu", `WebGL : erreur ${err} au premier dessin`);
  if (!glDrew(gl)) throw glError("blank", "le premier dessin est vide");
  // contexte perdu en route (application en arrière-plan, mémoire graphique reprise) : l'appelant remonte la démo.
  // Écouté seulement une fois la démo montée : le contexte d'un essai raté, rendu à la carte graphique, ne doit pas
  // démonter l'essai suivant qui, lui, a marché.
  const lost = e => { e.preventDefault?.(); if (dead) return; dead = true; onLost?.(); };
  canvas.addEventListener("webglcontextlost", lost);
  onReady?.();
  return {
    draw, reset,
    destroy() { dead = true; canvas.removeEventListener("webglcontextlost", lost); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

// Plusieurs démos dans un seul contexte WebGL (vignettes : l'iPhone n'en garde que quelques-uns à la fois). Le canevas
// reste hors de la page ; draw(scène, p, act, w, h) dessine une démo dans son coin bas gauche et renvoie la zone à
// copier (drawImage) dans le canevas de la vignette. scene(move, colors, opts) prépare une démo (options de
// mountDemo3D : glow, floor, id, camera). La première image est vérifiée (erreur, contexte perdu, image vide : l'erreur
// dit pourquoi, comme mountDemo3D) ; onLost : le contexte s'est perdu en route.
export function demoAtlas(body, { api, onLost } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const gl = glContext(canvas, api, { preserveDrawingBuffer: true }); // relu par drawImage après chaque démo
  let G = null, dead = false, checked = false;
  const kill = () => { dead = true; gl.getExtension("WEBGL_lose_context")?.loseContext(); };
  try { G = gpuOf(gl, body); }
  catch (e) { const lostNow = gl.isContextLost?.(); kill(); throw e?.code ? e : Object.assign(e instanceof Error ? e : new Error(String(e)), { code: lostNow ? "lost" : "js" }); }
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault?.(); if (dead) return; dead = true; onLost?.(); });
  const gl2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
  return {
    canvas, api: gl2 ? "webgl2" : "webgl",
    scene: (move, colors, opts) => sceneOf(G, move, colors, opts),
    draw(S, p, act, w, h) {
      if (dead || !w || !h) return null;
      if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(canvas.width, w); canvas.height = Math.max(canvas.height, h); }
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      S.draw(p, act, w, h);
      if (!checked) {
        checked = true;
        const err = gl.getError();
        if (gl.isContextLost?.()) { kill(); throw glError("lost", "contexte WebGL perdu"); }
        if (err) { kill(); throw glError("gpu", `WebGL : erreur ${err} au premier dessin`); }
        if (!glDrew(gl, w, h)) { kill(); throw glError("blank", "le premier dessin est vide"); }
      }
      return [0, canvas.height - h, w, h];
    },
    destroy: kill,
  };
}
