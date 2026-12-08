// Démonstration d'un exercice pour les débutants, à la demande (petit bouton ▶) : animation en grand,
// étape en cours écrite en direct, ralenti, mise en place, respiration, points clés et erreurs à éviter.
import { EXERCISES, EQUIP } from "./data.js";
import { patternOf } from "./motion.js";
import { figure, bodyMap, muscleNames } from "./body.js";
import { moveOf, sayOf, viewLabel, effortOf, fastOf } from "./moves.js";
import { phaseAt, stageAt } from "./anim.js";
import { roles, roleClass, activation } from "./biomech.js";
import { mistakesOf } from "./kinesio.js";
import { exerciseFiche, mistakesHtml } from "./kinesio-ui.js";
import { camFor, openCam } from "./cam.js";
import { reportIssue } from "./errors.js";
import { $, $$, esc, I, sheet } from "./ui.js";

// Pour chaque type de mouvement (les erreurs fréquentes et leur conséquence : js/kinesio.js). Le mouvement va de la
// position A à la position B (« go ») puis revient (« back ») ;
// la phase où l'on pousse ou tire (on souffle) vient de effortOf (moves.js).
const GUIDE = {
  squat: { setup: "Pieds largeur d'épaules, pointes légèrement ouvertes, abdos serrés.", go: "Descends en poussant les hanches en arrière, genoux dans l'axe des pieds.", back: "Remonte en poussant fort dans le sol, buste droit." },
  lunge: { setup: "Debout, pieds largeur de hanches, regard devant toi.", go: "Fais un grand pas et descends jusqu'à frôler le sol avec le genou arrière.", back: "Pousse sur le talon avant pour revenir." },
  legext: { setup: "Assis, dos contre le dossier, rouleau sur le bas des tibias.", go: "Tends les jambes jusqu'en haut, sans à-coup.", back: "Redescends lentement en contrôlant." },
  legcurl: { setup: "Rouleau juste au-dessus des talons, hanches bien collées au banc.", go: "Ramène les talons vers les fesses.", back: "Allonge les jambes lentement." },
  hinge: { setup: "Pieds largeur de hanches, charge près des jambes, dos plat, épaules au-dessus de la barre.", go: "Penche le buste en poussant les fesses loin derrière, dos bien plat.", back: "Remonte en serrant les fessiers, hanches vers l'avant." },
  bridge: { setup: "Haut du dos sur le banc (ou au sol), pieds à plat, tibias verticaux en haut.", go: "Monte les hanches jusqu'à aligner genoux, hanches et épaules.", back: "Redescends sans relâcher complètement." },
  press_h: { setup: "Allongé, yeux sous la barre, omoplates serrées, pieds bien ancrés au sol.", go: "Descends la barre jusqu'au bas des pectoraux, coudes à environ 45°.", back: "Pousse la barre vers le haut." },
  pushup: { setup: "Mains un peu plus larges que les épaules, corps gainé de la tête aux pieds.", go: "Descends la poitrine près du sol, coudes vers l'arrière.", back: "Repousse le sol en gardant le corps bien droit." },
  dips: { setup: "Bras tendus sur les barres, épaules basses, buste légèrement penché.", go: "Descends jusqu'à ce que les bras forment un angle droit.", back: "Pousse pour remonter, sans verrouiller brutalement." },
  press_v: { setup: "Charge à hauteur d'épaules, abdos et fessiers serrés.", go: "Pousse au-dessus de la tête, à la verticale.", back: "Redescends sous contrôle jusqu'aux épaules." },
  raise: { setup: "Debout, charges le long du corps, coudes légèrement fléchis.", go: "Monte les bras sur les côtés jusqu'à hauteur d'épaules.", back: "Redescends lentement." },
  fly: { setup: "Bras tendus devant la poitrine, coudes légèrement fléchis.", go: "Ouvre les bras en arc de cercle jusqu'à sentir l'étirement.", back: "Referme comme pour enlacer un arbre." },
  pull_v: { setup: "Mains un peu plus larges que les épaules, bras tendus, épaules basses.", go: "Tire en ramenant les coudes vers les côtes, poitrine vers la barre.", back: "Redescends lentement jusqu'aux bras tendus." },
  row: { setup: "Buste penché à environ 45°, dos plat, bras tendus.", go: "Tire vers le nombril en serrant les omoplates.", back: "Allonge les bras sous contrôle." },
  curl: { setup: "Debout, coudes collés au corps, paumes vers l'avant.", go: "Plie les coudes pour monter la charge vers les épaules.", back: "Redescends lentement jusqu'aux bras presque tendus." },
  tri_ext: { setup: "Coudes collés au corps, ils ne bougent pas.", go: "Tends les bras en gardant les coudes fixes.", back: "Reviens doucement jusqu'à l'angle droit." },
  shrug: { setup: "Debout, charges le long du corps, bras tendus.", go: "Monte les épaules vers les oreilles.", back: "Redescends lentement." },
  calf: { setup: "Avant des pieds sur une marche, talons dans le vide.", go: "Monte sur la pointe des pieds le plus haut possible.", back: "Redescends lentement sous la marche." },
  crunch: { setup: "Allongé, genoux pliés, mains sur les tempes sans tirer.", go: "Enroule le haut du dos en rapprochant les côtes du bassin.", back: "Redescends sans relâcher complètement." },
  plank: { setup: "En appui sur les avant-bras, coudes sous les épaules.", go: "Tiens la position : corps droit de la tête aux talons.", back: "Respire calmement sans bouger." },
  cardio: { setup: "Debout, sur l'avant des pieds, bras relâchés.", go: "Saute en écartant bras et jambes.", back: "Reviens en position de départ." },
  stretch: { setup: "Mets-toi en place sans forcer.", go: "Va doucement vers l'étirement, jusqu'à une tension agréable.", back: "Reviens lentement." },
};
const fallback = GUIDE.stretch;

// Consignes du type de mouvement, précisées pour l'exercice (moves.js)
export const guideOf = id => ({ ...(GUIDE[patternOf(id)] || fallback), ...sayOf(id), effort: effortOf(id) });

// Respiration : on souffle pendant l'effort
function breathing(g, id) {
  if (g.steps) return patternOf(id) === "cardio" ? "Respire en rythme, sans bloquer : souffle fort quand l'effort monte." : "Respire calmement et régulièrement, sans bloquer.";
  if (!g.effort) return patternOf(id) === "stretch" ? "Respire lentement ; expire en allant un peu plus loin." : "Respire calmement et régulièrement, sans bloquer.";
  return g.effort === "go" ? "Souffle pendant que tu pousses ou tires (étape 1), inspire en revenant (étape 2)." : "Inspire en descendant (étape 1), souffle en remontant (étape 2).";
}
const names = ids => esc(muscleNames(ids).join(", "));
// Analyse vidéo : exercices de force et au poids du corps (pas le cardio ni les étirements)
const videoFor = ex => !["cardio", "stretch"].includes(patternOf(ex.id)) && ex.muscle !== "Cardio" && ex.muscle !== "Mobilité";

// Petit bouton à placer à côté d'un exercice
export const demoBtn = (id, cls = "") => (EXERCISES[id] && !EXERCISES[id].custom
  ? `<button type="button" class="demo-btn ${cls}" data-demo="${esc(id)}" aria-label="Voir la démo : ${esc(EXERCISES[id].name)}">${I.play}<span>Démo</span></button>` : "");

// Un seul écouteur pour tous les boutons Démo de la page (et des feuilles). Dès qu'on pose le doigt sur l'un d'eux,
// le corps 3D commence à se charger (il est gardé ensuite) : la démo s'ouvre plus vite en 3D.
let wired = false;
const warm3d = () => import("./body3d.js").then(m => m.loadBody()).catch(() => { /* la démo réessaiera et dira pourquoi */ });
export function wireDemos() {
  if (wired || typeof document === "undefined") return;
  wired = true;
  document.addEventListener("pointerdown", e => { if (e.target.closest?.("[data-demo]")) warm3d(); }, { capture: true, passive: true });
  document.addEventListener("click", e => {
    const b = e.target.closest?.("[data-demo]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    openDemo(b.dataset.demo);
  }, true);
}

export function openDemo(id) {
  const ex = EXERCISES[id];
  if (!ex) return;
  dispatchEvent(new CustomEvent("greatness:used", { detail: "demo" })); // guide « Découvrir GREATNESS » (js/guide.js)
  const move = moveOf(id), g = guideOf(id), fast = fastOf(id), view = viewLabel(move), mus = move.mus || {};
  const R = roles(id); // biomécanique : agoniste / synergiste / stabilisateur / antagoniste (null hors mouvement de force)
  // étapes : aller (1) et retour (2), ou les phases d'un mouvement en boucle (course, sauts…)
  const steps = move.loop ? (g.steps || [[0, g.go]]).map(([at, t], i) => [String(i), t, at]) : [["go", g.go], ["back", g.back]];
  const sh = sheet(`<div class="demo">
    <div class="demo-stage"><div class="demo-box"><svg class="demo-anim" role="img" aria-label="Démo animée : ${esc(ex.name)}"></svg>
      <canvas class="demo-3d" hidden role="img" aria-label="Démo en 3D. Fais glisser pour tourner autour du corps."></canvas></div>
      ${view ? `<span class="demo-view">${esc(view)}</span>` : ""}<span class="demo-hint" hidden>${I.cube} Fais glisser pour tourner</span>
      <span class="demo-load" hidden aria-hidden="true"><i class="spinner"></i>3D</span>
      <div class="demo-fail" role="status" hidden><p><b>La 3D n'a pas pu s'afficher.</b> <span class="dm-why"></span></p>
        <button type="button" class="btn btn-soft btn-sm" id="dm-retry">Réessayer</button></div>
      <div class="demo-phase" aria-live="polite"></div></div>
    <div class="demo-ctrl"><button class="icon-btn" id="dm-play" aria-label="Pause">${PAUSE}</button>
      <div class="seg" id="dm-speed" style="--n:2"><button data-s="0.5">Ralenti</button><button data-s="1" class="on">Normal</button></div>
      <button class="icon-btn dm-3dt" id="dm-3dt" aria-pressed="false" aria-label="Corps anatomique en 3D">${I.cube}</button></div>
    <div class="eyebrow mt">${esc(ex.muscle)} · ${esc(EQUIP[ex.equip] || "")}</div>
    <h2 class="h2" style="margin-top:2px">${esc(ex.name)}</h2>
    ${R ? `<div class="demo-mus">${bodyMap({}, { cls: roleClass(R), label: "Muscles en action" })}<div class="dm-leg">
      ${R.agonist.length ? `<div><i class="lg p"></i><span><b>Agoniste</b><em>moteur du mouvement</em>${names(R.agonist)}</span></div>` : ""}
      ${R.synergist.length ? `<div><i class="lg s"></i><span><b>Synergistes</b><em>aident</em>${names(R.synergist)}</span></div>` : ""}
      ${R.stabil.length ? `<div><i class="lg st"></i><span><b>Stabilisateurs</b><em>gainent, protègent</em>${names(R.stabil)}</span></div>` : ""}
      ${R.antagonist.length ? `<div><i class="lg an"></i><span><b>Antagoniste</b><em>s'étire, freine</em>${names(R.antagonist)}</span></div>` : ""}</div></div>
    <p class="demo-how"><b>Comment ça marche —</b> ${esc(R.how)}</p>
    <button class="btn btn-soft btn-sm b3d-open mt-s" id="dm-3d">${I.cube} Voir en 3D</button>`
    : mus.p?.length ? `<div class="demo-mus">${bodyMap(mus)}<div class="dm-leg">
      <div><i class="lg p"></i><span><b>Travaille surtout</b>${names(mus.p)}</span></div>
      ${mus.s?.length ? `<div><i class="lg s"></i><span><b>Aide aussi</b>${names(mus.s)}</span></div>` : ""}</div></div>
      <button class="btn btn-soft btn-sm b3d-open mt-s" id="dm-3d">${I.cube} Voir en 3D</button>` : ""}
    ${camFor({ ...ex, id }) ? `<button class="demo-cam" id="dm-cam">${I.camera}<span><b>Vérifier ma technique</b><small>La caméra corrige ta posture en direct</small></span>${I.chev}</button>` : ""}
    ${videoFor({ ...ex, id }) ? `<button class="demo-cam" id="dm-video">${I.video}<span><b>Analyse vidéo par l'IA</b><small>Filme une série : l'IA te dit quoi corriger, image à l'appui</small></span>${I.chev}</button>` : ""}
    <h3 class="demo-h">Mise en place</h3><p>${esc(g.setup)}</p>
    <h3 class="demo-h">Le mouvement</h3>
    <ol class="demo-steps">${steps.map(([k, t], i) => `<li data-step="${k}"><span class="tnum">${i + 1}</span>${esc(t)}</li>`).join("")}</ol>
    <h3 class="demo-h">Respiration</h3><p>${esc(breathing(g, id))}</p>
    ${ex.cues?.length ? `<h3 class="demo-h">Les points clés</h3><ul class="demo-list ok">${ex.cues.map(c => `<li>${I.check}${esc(c)}</li>`).join("")}</ul>` : ""}
    ${exerciseFiche(id)}
    <h3 class="demo-h">Erreurs à éviter, et ce qu'elles coûtent</h3>${mistakesHtml(mistakesOf(id))}
    ${ex.alts?.length ? `<p class="small muted mt">Variante plus simple ou sans le matériel : ${ex.alts.filter(a => EXERCISES[a]).map(a => `<button class="link" data-demo="${esc(a)}">${esc(EXERCISES[a].name)}</button>`).join(", ")}.</p>` : ""}
    <p class="xs muted mt">Commence léger : la technique d'abord, la charge ensuite.</p>
  </div>`, { z: 85, onClose: () => release() });
  const svgEl = $(".demo-anim", sh.el), phase = $(".demo-phase", sh.el), stage = $(".demo-stage", sh.el);
  let cv = $(".demo-3d", sh.el);
  const draw = figure(svgEl, move, { big: true });
  // Contraction en direct : le muscle agoniste s'illumine à l'effort, se relâche au retour.
  let agonEls = null;
  const pulse = act => {
    if (!R) return;
    agonEls ??= [...svgEl.querySelectorAll(".mus.p")];
    if (!agonEls.length) return;
    const o = (0.5 + 0.5 * act).toFixed(2);
    for (const el of agonEls) el.style.opacity = o;
  };
  // Le corps anatomique en 3D fait le mouvement (js/demo3d.js) : toujours proposé d'abord, chargé à l'ouverture (le
  // dessin joue en attendant, à la même place). Le bouton cube repasse au dessin, pour cette démo seulement. Si la 3D ne
  // peut pas s'afficher (WebGL coupé, puce graphique qui refuse, contexte perdu…), on réessaie en WebGL 1 sur un canevas
  // neuf ; sinon le dessin reste, la cause s'affiche avec « Réessayer », et la panne est signalée pour être corrigée.
  let v3 = null, want3d = true, busy = false, relost = 0;
  const failBox = $(".demo-fail", sh.el), load = $(".demo-load", sh.el);
  const set3dBtn = () => { const b = $("#dm-3dt", sh.el); b.setAttribute("aria-pressed", String(!!(want3d && v3))); b.classList.toggle("on", !!(want3d && v3)); };
  const show3d = on => {
    const live = !!(on && v3);
    cv.hidden = !live; stage.classList.toggle("is-3d", live); // le dessin garde sa place sous la 3D (pas de saut)
    $(".demo-hint", sh.el).hidden = !live;
    set3dBtn();
  };
  const fail = err => {
    v3 = null; show3d(false);
    if (closed) return;
    $(".dm-why", sh.el).textContent = why3d(err);
    failBox.hidden = false;
    if (err?.code !== "load") reportIssue("Démo 3D", err); // hors ligne : rien à corriger de notre côté
  };
  // contexte perdu en route (application passée en arrière-plan, mémoire graphique reprise) : on remonte la démo
  const lost = () => {
    console.warn("Démo 3D : contexte WebGL perdu" + (relost < 2 ? ", nouvel essai" : ""));
    v3 = null; show3d(false);
    if (closed || !want3d || !sh.el.isConnected) return;
    if (relost++ < 2) setTimeout(start3d, 300);
    else fail(Object.assign(new Error("contexte WebGL perdu"), { code: "lost" }));
  };
  const start3d = () => {
    if (v3) return show3d(true);
    if (busy || closed) return;
    busy = true; failBox.hidden = true; load.hidden = false;
    Promise.all([import("./body3d.js"), import("./demo3d.js")])
      .catch(e => { throw Object.assign(e instanceof Error ? e : new Error(String(e)), { code: "load" }); })
      .then(([b3, d3]) => b3.loadBody().then(body => {
        if (closed || !want3d || !sh.el.isConnected) return;
        const css = v => getComputedStyle(document.documentElement).getPropertyValue(v);
        const pm = new Set(mus.p || []), sm = new Set(mus.s || []);
        const cls = R ? roleClass(R) : m => (pm.has(m) ? "mus p" : sm.has(m) ? "mus s" : "mz");
        const colors = b3.colorTable(body.parts, cls, css), opts = { glow: R ? R.agonist : [...pm], floor: b3.hexToLinear(css("--card-3")), id };
        let err = null;
        // WebGL 2 (ou 1 s'il n'y a que lui), puis WebGL 1 : chaque essai sur un canevas neuf (un canevas garde son contexte,
        // même perdu), visible pour avoir sa taille avant le premier dessin. Une perte ne compte que pour la démo affichée.
        for (const api of [undefined, "webgl"]) {
          const c = cv.cloneNode(false); cv.replaceWith(c); cv = c; cv.hidden = false;
          let mine = null;
          try { v3 = mine = d3.mountDemo3D(cv, body, move, colors, { ...opts, api, onLost: () => { if (mine && v3 === mine) lost(); } }); break; }
          catch (e) { err = e; cv.hidden = true; console.warn("Démo 3D :", e); if (["nogl", "load", "js"].includes(e.code)) break; }
        }
        if (!v3) throw err;
        show3d(true);
        if (!playing) frame(performance.now());
      }))
      .catch(fail)
      .finally(() => { busy = false; load.hidden = true; });
  };
  // un aller-retour en 3,2 s (6,4 s au ralenti) ; une boucle un peu plus lente que dans les vignettes
  const cyc = move.loop ? (move.dur || 1600) * 1.25 : 3200;
  let closed = false, raf = 0, speed = 1, playing = true, t0 = performance.now(), offset = 0, lastLabel = "";
  const label = (c, p) => {
    if (move.loop) { let i = 0; while (i < steps.length - 1 && p >= steps[i + 1][2]) i++; return [steps[i][0], steps.length > 1 ? `${i + 1} · ${steps[i][1]}` : steps[i][1]]; }
    const st = stageAt(c, fast);
    return st === "go" ? ["go", `1 · ${g.go}`] : st === "hold" ? ["hold", g.effort ? "Pause" : "Tiens la position"] : st === "back" ? ["back", `2 · ${g.back}`] : ["start", "Position de départ"];
  };
  // démo fermée, ou retirée de la page sans passer par la fermeture (déconnexion…) : sa 3D rend la carte graphique
  // (un contexte WebGL de trop fait perdre le plus ancien, celui de la démo affichée sur iPhone)
  function release() { closed = true; cancelAnimationFrame(raf); v3?.destroy(); v3 = null; }
  function frame(now) {
    if (closed || !sh.el.isConnected) { if (!closed) release(); return; }
    const c = ((offset + (playing ? (now - t0) : 0) * speed) % cyc) / cyc, p = phaseAt(move, c, fast);
    const act = activation(stageAt(c, fast), p, move.loop, c);
    if (v3 && want3d) v3.draw(p, act);
    else { draw(p); pulse(act); }
    const [k, txt] = label(c, p);
    if (txt !== lastLabel) {
      lastLabel = txt;
      phase.textContent = txt;
      $$(".demo-steps li", sh.el).forEach(li => li.classList.toggle("on", li.dataset.step === k));
    }
    if (playing) raf = requestAnimationFrame(frame);
  }
  const reduced = matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const setPlaying = on => {
    const now = performance.now();
    if (!on) offset += (now - t0) * speed; else t0 = now;
    playing = on;
    $("#dm-play", sh.el).innerHTML = on ? PAUSE : I.play;
    $("#dm-play", sh.el).setAttribute("aria-label", on ? "Pause" : "Lecture");
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };
  $("#dm-play", sh.el).onclick = () => setPlaying(!playing);
  $("#dm-3dt", sh.el).onclick = () => {
    want3d = !(want3d && v3);
    if (want3d) start3d(); else show3d(false);
    if (!playing) frame(performance.now());
  };
  $("#dm-retry", sh.el).onclick = () => { want3d = true; relost = 0; start3d(); };
  $$("[data-kin-muscle]", sh.el).forEach(b => b.onclick = () => import("./manual.js").then(m => m.openManual({ muscle: b.dataset.kinMuscle })));
  $("#dm-cam", sh.el)?.addEventListener("click", () => { setPlaying(false); openCam({ ...ex, id }, { practice: true }); });
  // coach vidéo : chargé seulement quand on s'en sert
  $("#dm-video", sh.el)?.addEventListener("click", () => { setPlaying(false); import("./videocoach.js").then(m => m.openVideoCoach({ ...ex, id })); });
  // corps 3D aux couleurs des rôles (chargé seulement quand on s'en sert)
  $("#dm-3d", sh.el)?.addEventListener("click", () => {
    setPlaying(false);
    const p = new Set(mus.p || []), s = new Set(mus.s || []);
    const cls = R ? roleClass(R) : m => (p.has(m) ? "mus p" : s.has(m) ? "mus s" : "mz");
    const legend = R ? [["--mus1", "Agoniste"], ["--mus2", "Synergistes"], ["--mus-st", "Stabilisateurs"], ["--mus-an", "Antagoniste"]]
      .filter((_, i) => [R.agonist, R.synergist, R.stabil, R.antagonist][i].length)
      : [["--mus1", "Travaille surtout"], ...(mus.s?.length ? [["--mus2", "Aide aussi"]] : [])];
    import("./body3d.js").then(m => m.openBody3D({ title: ex.name, cls, legend }));
  });
  $$("#dm-speed button", sh.el).forEach(b => b.onclick = () => {
    const now = performance.now();
    offset += (now - t0) * speed; t0 = now; speed = +b.dataset.s;
    $$("#dm-speed button", sh.el).forEach(x => x.classList.toggle("on", x === b));
  });
  if (reduced) { playing = false; offset = 0.3 * cyc; $("#dm-play", sh.el).innerHTML = I.play; }
  raf = requestAnimationFrame(frame);
  start3d();
}

// La cause d'une 3D impossible, en clair, suivie du détail technique (à nous transmettre pour corriger)
const WHY = {
  nogl: "WebGL est coupé ou absent sur cet appareil.", lost: "L'appareil a interrompu la 3D (mémoire graphique).",
  gpu: "La puce graphique refuse ce rendu.", blank: "Le rendu 3D reste vide sur cet appareil.",
  load: "Le corps 3D n'a pas pu être chargé : vérifie ta connexion.", js: "Erreur de calcul du mouvement.",
};
export const why3d = e => `${WHY[e?.code] || "Erreur inattendue."} (${String(e?.message || e || "?").slice(0, 120)})`;
// Ancien réglage « 3D coupée » gardé sur l'appareil : la 3D est de nouveau proposée d'abord partout
try { localStorage.removeItem("greatness.demo3d"); } catch { /* mode privé, ou hors navigateur */ }

const PAUSE = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>`;
