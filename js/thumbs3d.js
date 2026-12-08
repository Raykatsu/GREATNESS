// Petites démos en 3D (mur des records, minuteur d'intervalles…) : le corps anatomique fait le mouvement, comme dans
// la démo en grand (demo3d.js), avec son matériel. Un seul contexte WebGL pour toutes les vignettes (l'iPhone n'en
// garde que quelques-uns à la fois) : chacune est dessinée à son tour hors de la page, puis copiée dans son canevas,
// qui prend la place du dessin (anim.js). Si la 3D ne peut pas s'afficher (WebGL coupé, contexte perdu, image vide),
// le dessin reste, sans message : ce n'est qu'une vignette (la démo en grand dit pourquoi).
import { loadBody, colorTable, hexToLinear } from "./body3d.js";
import { demoAtlas } from "./demo3d.js";
import { moveOf } from "./moves.js";
import { roles, roleClass } from "./biomech.js";
import { swapAnim } from "./anim.js";

let body = null, atlas = null, starting = null, fails = 0, gl1 = false, sweep = 0, pumping = false;
const scenes = new Map(), live = new Set(), queue = [];
// Trois échecs au plus (WebGL 2 qui refuse ou rend vide, puis WebGL 1 ; contexte perdu ; corps introuvable hors ligne) :
// au-delà, le dessin reste jusqu'au prochain lancement de l'app
const TRIES = 3;
// 30 images par seconde suffisent à une vignette ; les autres images de l'écran restent libres
const FRAME_MS = 32;

export function upgrade(els) {
  const todo = els.filter(s => s.isConnected && s._draw && !s._3d);
  if (!todo.length || (!atlas && fails >= TRIES)) return Promise.resolve();
  return start().then(() => { queue.push(...todo); pump(); }, e => console.warn("Vignettes 3D :", e?.code || "", e?.message || e));
}
// Les vignettes passent en 3D tout de suite (avant que le dessin ne s'affiche) ; une longue liste (tous les records) se
// répartit sur plusieurs images pour ne pas bloquer l'écran (chaque nouveau mouvement calcule son cadrage)
function pump() {
  if (pumping) return;
  const t0 = performance.now();
  while (queue.length && performance.now() - t0 < 10) attach(queue.shift());
  if (queue.length) { pumping = true; requestAnimationFrame(() => { pumping = false; pump(); }); }
}

function start() {
  if (atlas) return Promise.resolve();
  return (starting ||= (body ? Promise.resolve(body) : loadBody()).then(b => {
    body = b;
    atlas = demoAtlas(body, { api: gl1 ? "webgl" : undefined, onLost: () => fail(Object.assign(new Error("contexte WebGL perdu"), { code: "lost" })) });
    sweep ||= setInterval(prune, 20000);
  }).catch(e => { failed(e, gl1 ? "webgl" : "webgl2"); throw e; }).finally(() => { starting = null; }));
}

// Une démo par exercice, aux couleurs des rôles des muscles (comme la démo en grand)
function sceneFor(id) {
  if (scenes.has(id)) return scenes.get(id);
  const move = moveOf(id);
  if (!move) return null;
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v);
  const R = roles(id), mus = move.mus || {}, pm = new Set(mus.p || []), sm = new Set(mus.s || []);
  const cls = R ? roleClass(R) : m => (pm.has(m) ? "mus p" : sm.has(m) ? "mus s" : "mz");
  const S = atlas.scene(move, colorTable(body.parts, cls, css), { glow: R ? R.agonist : [...pm], floor: hexToLinear(css("--card-3")), id });
  scenes.set(id, S);
  return S;
}

// Le canevas 3D prend la place du dessin : mêmes classes (taille, coins, fond), même nom pour VoiceOver
function attach(svg) {
  if (!atlas || !svg.isConnected || svg._3d) return;
  let S;
  try { S = sceneFor(svg.dataset.anim); } catch (e) { console.warn("Vignettes 3D :", e?.message || e); return; }
  if (!S) return;
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  cv.className = [...svg.classList].filter(c => !/^fig/.test(c)).concat("anim3d").join(" ");
  cv.setAttribute("role", "img");
  cv.setAttribute("aria-label", svg.getAttribute("aria-label") || "");
  cv.dataset.anim = svg.dataset.anim;
  let at = -Infinity, p0 = 0;
  // effort : le muscle moteur s'allume quand la charge monte (comme dans la démo en grand)
  const act = (move, p) => (move.loop ? 0.45 + 0.55 * Math.abs(Math.sin(p * Math.PI * 2)) : 0.3 + 0.7 * p);
  const paint = p => {
    const r = Math.min(window.devicePixelRatio || 1, 3), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r); // net sur iPhone
    if (!atlas || !w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    let zone;
    try { zone = atlas.draw(S, p, act(cv._move, p), w, h); } catch (e) { fail(e); return; }
    if (!zone) return;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(atlas.canvas, ...zone, 0, 0, w, h);
  };
  cv._draw = p => {
    p0 = p;
    const now = performance.now();
    if (now - at < FRAME_MS) return;
    at = now;
    paint(p);
  };
  // taille connue une fois dans la page, ou changée (rotation, autre écran) : redessinée à la même position
  if (typeof ResizeObserver === "function") new ResizeObserver(() => paint(p0)).observe(cv);
  cv._svg = svg; svg._3d = cv;
  live.add(cv);
  swapAnim(svg, cv);
}

// Un échec de plus ; sans WebGL du tout, inutile de réessayer. Une puce qui refuse WebGL 2 ou y rend une image vide :
// la prochaine fois en WebGL 1
function failed(e, api) {
  fails = e?.code === "nogl" ? TRIES : fails + 1;
  if (api === "webgl2" && (e?.code === "gpu" || e?.code === "blank")) gl1 = true;
}
// La 3D ne peut plus s'afficher : chaque vignette retrouve son dessin, et le contexte est rendu à la carte graphique
function fail(e) {
  console.warn("Vignettes 3D :", e?.code || "", e?.message || e);
  failed(e, atlas?.api);
  atlas?.destroy();
  atlas = null;
  scenes.clear();
  const back = [];
  for (const cv of live) { const svg = cv._svg; svg._3d = null; cv._draw = () => {}; if (cv.isConnected) { swapAnim(cv, svg); back.push(svg); } }
  live.clear();
  // nouvel essai un peu plus tard (WebGL 1 si WebGL 2 a échoué), dans la limite des essais
  if (back.length) setTimeout(() => upgrade(back), 400);
}

// Plus aucune vignette 3D dans la page : le contexte est rendu (il se recrée à la prochaine)
function prune() {
  for (const cv of live) if (!cv.isConnected) live.delete(cv);
  if (live.size || queue.length || starting) return;
  atlas?.destroy();
  atlas = null;
  scenes.clear();
  clearInterval(sweep);
  sweep = 0;
}
