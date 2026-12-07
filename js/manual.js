// Manuel des exercices : la bibliothèque complète des mouvements, à parcourir par muscle. On touche un muscle sur la
// planche anatomique, on voit sa fiche (origine, insertion, fonctions, portions et le meilleur exercice de chacune) et les
// exercices qui le travaillent ; chacun ouvre sa démo animée (js/demo.js). Deux chapitres : « Comprendre le mouvement »
// (mouvements articulaires, plans) et « Programmer l'entraînement » (les repères, reliés à tes données). La planche
// vient de rendus 3D du modèle libre BodyParts3D / Z-Anatomy (js/anatomy.js), hors ligne, créditée en bas du manuel.
// Une recherche cherche dans tous les exercices, les fiches des muscles et les notions des chapitres.
import { EXERCISES, EQUIP } from "./data.js";
import { MUSCLES, bodyMap } from "./body.js";
import { ANAT_DIR, ANAT_CREDIT } from "./anatomy.js";
import { musclesOf } from "./recovery.js";
import { muscleFiche, chapterMoves, chapterProgram, kinesioSearch } from "./kinesio-ui.js";
import { $, $$, esc, I, sheet } from "./ui.js";

const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const BOOK = svg('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H18a1.5 1.5 0 0 1 1.5 1.5v13"/><path d="M4 5.5v13A1.5 1.5 0 0 0 5.5 20H18"/><path d="M8 8.5h7M8 12h7"/>');
const fold = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Muscles du haut vers le bas du corps, avec un petit libellé de zone
const ORDER = [
  ["pecs", "Buste"], ["delts", "Épaules"], ["traps", "Haut du dos"], ["lats", "Dos"], ["biceps", "Bras"],
  ["triceps", "Bras"], ["forearms", "Avant-bras"], ["abs", "Sangle"], ["obliques", "Sangle"], ["lowerback", "Dos"],
  ["glutes", "Fessiers"], ["quads", "Cuisses"], ["hams", "Cuisses"], ["adductors", "Cuisses"],
  ["abductors", "Hanches"], ["calves", "Mollets"], ["hipflex", "Hanches"],
];

// Pour chaque muscle, les exercices qui le travaillent en premier (p : principal) ou en soutien (s : secondaire)
export function muscleIndex() {
  const idx = Object.fromEntries(ORDER.map(([m]) => [m, { p: [], s: [] }]));
  for (const id of Object.keys(EXERCISES)) {
    if (EXERCISES[id].custom) continue;
    const { p, s } = musclesOf(id);
    for (const m of p) idx[m]?.p.push(id);
    for (const m of s) idx[m]?.s.push(id);
  }
  return idx;
}
const COUNT = Object.keys(EXERCISES).filter(id => !EXERCISES[id].custom).length;
const only = m => (x => (x === m ? "mus p" : "mz")); // silhouette : un seul muscle en couleur
const tag = ex => esc([ex.muscle, EQUIP[ex.equip]].filter(Boolean).join(" · "));

// Carte d'entrée, posée dans l'onglet Séances
export function manualCard() {
  return `<button class="card tap free-card manual-card" id="manual-start">
    <span class="bi">${BOOK}</span>
    <span class="grow"><b>Manuel des exercices</b><span class="xs muted">${COUNT} mouvements et leur démo animée</span></span>
    <span class="chev">${I.chev}</span>
  </button>`;
}

// Une ligne d'exercice (toute la ligne ouvre la démo : js/demo.js écoute les [data-demo])
const row = id => {
  const ex = EXERCISES[id];
  return `<button type="button" class="mnl-ex" data-demo="${esc(id)}" aria-label="Voir la démo : ${esc(ex.name)}">
    <span class="grow"><b>${esc(ex.name)}</b><span class="xs muted">${tag(ex)}</span></span>${I.play}</button>`;
};

const CHAPTERS = { moves: ["Comprendre le mouvement", "Mouvements articulaires, plans et axes, où la charge pèse"],
  program: ["Programmer l'entraînement", "Volume, intensité, fréquence, densité, progression : les repères et où tu en es"] };

// opts : muscle à ouvrir directement, ou chapitre (« moves », « program ») avec une ancre
export function openManual({ muscle: m0 = null, chapter: c0 = null, anchor = null } = {}) {
  const idx = muscleIndex();
  const sh = sheet(`<div class="manual">
    <div class="eyebrow">${BOOK} Manuel</div>
    <h2 class="h2">Exercices</h2>
    <label class="mnl-search">${I.search}<input type="search" id="mnl-q" placeholder="Chercher un exercice, un muscle, une notion…" autocomplete="off" aria-label="Chercher un exercice, un muscle ou une notion"></label>
    <div class="mnl-body" id="mnl-body"></div>
  </div>`, { z: 70 });
  const body = $("#mnl-body", sh.el), q = $("#mnl-q", sh.el);

  // Grille des muscles : chaque carte éclaire son muscle sur la silhouette
  const grid = () => {
    body.innerHTML = `<div class="mnl-hero">
        <span class="mnl-nat" aria-hidden="true"><img src="${ANAT_DIR}natural-front.webp" alt="" draggable="false" decoding="async"/><img src="${ANAT_DIR}natural-back.webp" alt="" draggable="false" decoding="async"/></span>
        <div class="mnl-hero-t"><p class="small muted">Le corps humain en 3D, muscle par muscle. Touche un muscle pour voir les exercices qui le travaillent.</p>
          <button type="button" class="btn btn-primary btn-sm b3d-open mt-s" id="mnl-3d">${I.cube} Voir en 3D</button></div></div>
      <div class="mnl-chs">${Object.entries(CHAPTERS).map(([k, [t, d]]) => `<button type="button" class="mnl-ch" data-ch="${k}"><span class="grow"><b>${esc(t)}</b><span class="xs muted">${esc(d)}</span></span>${I.chev}</button>`).join("")}</div>
      <div class="mnl-grid">${ORDER.filter(([m]) => idx[m].p.length).map(([m, zone]) => `
      <button type="button" class="mnl-mus" data-m="${m}">
        <span class="mnl-fig">${bodyMap({}, { cls: only(m), label: MUSCLES[m] })}</span>
        <b>${esc(MUSCLES[m])}</b><span class="xs muted">${esc(zone)} · ${idx[m].p.length} exercices</span>
      </button>`).join("")}</div>
      <p class="mnl-credit xs dim">${esc(ANAT_CREDIT)}</p>`;
    $$(".mnl-mus", body).forEach(b => b.onclick = () => muscle(b.dataset.m));
    $$(".mnl-ch", body).forEach(b => b.onclick = () => chapter(b.dataset.ch));
    // corps 3D : chargé seulement quand on s'en sert ; « Voir les exercices » ouvre le muscle touché ici
    $("#mnl-3d", body).onclick = () => import("./body3d.js").then(m => m.openBody3D({ onMuscle: x => (idx[x]?.p.length ? muscle(x) : grid()) }));
  };

  // Détail d'un muscle : silhouette en grand + exercices principaux puis de soutien
  const muscle = m => {
    const { p, s } = idx[m];
    body.scrollTop = 0;
    body.innerHTML = `<button type="button" class="mnl-back" id="mnl-back">${I.back} Tous les muscles</button>
      <div class="mnl-head"><span class="mnl-fig big">${bodyMap({}, { cls: only(m), label: MUSCLES[m] })}</span>
        <div><h3 class="h3">${esc(MUSCLES[m])}</h3><span class="xs muted">${p.length} exercices principaux${s.length ? ` · ${s.length} en soutien` : ""}</span></div></div>
      ${muscleFiche(m)}
      <h4 class="demo-h">Tous ses exercices</h4>
      <div class="mnl-list">${p.map(row).join("")}</div>
      ${s.length ? `<h4 class="demo-h">Le fait aussi travailler</h4><div class="mnl-list">${s.map(row).join("")}</div>` : ""}`;
    $("#mnl-back", body).onclick = grid;
  };

  // Un chapitre : la notion cherchée défile à l'écran
  const chapter = (k, at = null) => {
    body.scrollTop = 0;
    body.innerHTML = `<button type="button" class="mnl-back" id="mnl-back">${I.back} Le manuel</button>
      <h3 class="h3 mnl-cht">${esc(CHAPTERS[k][0])}</h3>${k === "moves" ? chapterMoves() : chapterProgram()}`;
    $("#mnl-back", body).onclick = grid;
    if (at) requestAnimationFrame(() => { const el = body.querySelector(`#${at}`); if (el) { el.scrollIntoView({ block: "start" }); el.classList.add("kin-hit"); } });
  };
  // « Fiche du muscle » depuis une notion
  body.addEventListener("click", e => { const b = e.target.closest("[data-kin-muscle]"); if (b) muscle(b.dataset.kinMuscle); });

  // Recherche : à plat, dans le nom, le muscle et le matériel
  const search = raw => {
    const needle = fold(raw.trim());
    const hits = Object.keys(EXERCISES).filter(id => !EXERCISES[id].custom).filter(id => {
      const ex = EXERCISES[id];
      return fold(`${ex.name} ${ex.muscle} ${EQUIP[ex.equip] || ""}`).includes(needle);
    }).sort((a, b) => EXERCISES[a].name.localeCompare(EXERCISES[b].name, "fr"));
    const kin = kinesioSearch(raw);
    body.innerHTML = hits.length || kin.length
      ? `${kin.length ? `<div class="mnl-list">${kin.map((h, i) => `<button type="button" class="mnl-ex mnl-kin" data-kin="${i}"><span class="grow"><b>${esc(h.title)}</b><span class="xs muted ellipsis">${esc(h.sub)}</span></span>${I.chev}</button>`).join("")}</div>` : ""}
        ${hits.length ? `<div class="mnl-list">${hits.map(row).join("")}</div>` : ""}`
      : `<div class="card empty">${I.search}<b>Rien trouvé</b>Essaie un autre mot : un muscle, un matériel, le nom du mouvement, une notion (flexion, plan sagittal, volume…).</div>`;
    $$("[data-kin]", body).forEach(b => b.onclick = () => { const h = kin[+b.dataset.kin]; if (h.kind === "muscle") muscle(h.key); else chapter(h.key, h.anchor); });
  };

  q.addEventListener("input", () => (q.value.trim() ? search(q.value) : grid()));
  if (m0 && idx[m0]) muscle(m0);
  else if (c0 && CHAPTERS[c0]) chapter(c0, anchor);
  else grid();
  return sh;
}
