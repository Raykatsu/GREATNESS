// Kinésiologie à l'écran : la fiche d'un muscle (Manuel, corps 3D), la mécanique d'un exercice (dans sa démo), les
// chapitres « Comprendre le mouvement » et « Programmer l'entraînement » du Manuel, et leur recherche. Les données et
// les repères viennent de js/kinesio.js ; chaque repère est relié aux données de l'utilisateur (« Toi cette semaine »).
// Les boutons [data-demo] ouvrent la démo de l'exercice (js/demo.js écoute toute la page).
import { EXERCISES, GOALS } from "./data.js";
import { MUSCLES } from "./body.js";
import { state, getProgram } from "./store.js";
import { weeklySets } from "./balance.js";
import { cycleInfo, BLOCKS, LAYOUTS, planStatus, weekPlanNow, weekLoad, isWorkout, todaysMission } from "./planner.js";
import {
  MUSCLE_INFO, ACTIONS, PLANES, CONTRACTIONS, PROFILES, STABILITY, JOINTS, FREQUENCY, PLANE_PLAIN, GROUP_NAME,
  exerciseInfo, partOf, partLabel, volumeTarget, weekFrequency, MAIN_MUSCLES, ZONE_LABELS, bioOf, fnName, orderReason,
  intensityCheck, sensitiveZones, stressOn, spareAlternative, techniqueFor,
} from "./kinesio.js";
import { esc, I, sheet } from "./ui.js";
import { isEn, tr } from "./i18n.js";

const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// le texte tel qu'affiché (traduit en anglais) : la recherche marche dans les deux langues
const shown = s => (isEn() ? `${s} ${tr(s)}` : s);
const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const dec = n => String(Math.round(n * 10) / 10).replace(".", ",");
const demo = id => (EXERCISES[id] ? `<button type="button" class="chip kin-demo" data-demo="${esc(id)}">${I.play}${esc(EXERCISES[id].name)}</button>` : "");
const vsTarget = (n, [lo, hi]) => (n < lo ? "sous ta cible" : n > hi ? "au-dessus de ta cible" : "dans ta cible");

/* ---------- Fiche d'un muscle ---------- */
// Toi cette semaine : séries effectives des 7 derniers jours et nombre de séances qui l'ont fait travailler
export function youMuscle(m, { sessions = state.sessions, now = Date.now() } = {}) {
  const sets = weeklySets(sessions, { weeks: 1, now })[m] || 0, freq = weekFrequency(sessions, now)[m] || 0, t = volumeTarget();
  return `<p class="kin-toi">${I.sparkle}<span><b>Toi cette semaine :</b> ${dec(sets)} série${sets >= 2 ? "s" : ""} effective${sets >= 2 ? "s" : ""}, ${vsTarget(sets, t)} (${t[0]}-${t[1]}) ; travaillé ${freq} fois (repère : ${FREQUENCY[0]} à ${FREQUENCY[1]}).</span></p>`;
}
export function muscleFiche(m) {
  const f = MUSCLE_INFO[m];
  if (!f) return "";
  return `<div class="kin-fiche">
    <dl class="kin-dl"><div><dt>Origine</dt><dd>${esc(f.origin)}</dd></div><div><dt>Insertion</dt><dd>${esc(f.insertion)}</dd></div></dl>
    <h4 class="demo-h">Ce qu'il fait</h4>
    <ul class="demo-list ok">${f.functions.map(t => `<li>${I.check}<span>${esc(t)}</span></li>`).join("")}</ul>
    <h4 class="demo-h">Ses portions, et l'exercice qui vise chacune</h4>
    <div class="kin-parts">${f.parts.map(p => `<div class="kin-part">
      <b>${esc(p.name)}</b><span class="xs muted">${esc(p.plain)}</span>
      <p class="small">${esc(cap(p.from))} ; ${esc(p.action)}.</p>
      <div class="kin-best">${p.best.map(demo).join("")}</div></div>`).join("")}</div>
    <dl class="kin-dl"><div><dt>Étiré</dt><dd>${esc(f.stretch)}</dd></div><div><dt>Raccourci</dt><dd>${esc(f.short)}</dd></div></dl>
    ${youMuscle(m)}
  </div>`;
}

/* ---------- Mécanique d'un exercice (dans sa démo) ---------- */
export function exerciseFiche(id) {
  const k = exerciseInfo(id);
  if (!k?.strength) return "";
  const part = partOf(k.muscle, k.part);
  const stress = Object.entries(k.stress || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([z, v]) => `${ZONE_LABELS[z]}${v >= 2 ? " (beaucoup)" : ""}`);
  return `<div class="kin-ex">
    ${part ? `<p class="kin-target">${I.bolt}<span><b>${k.note ? esc(cap(k.note)) : `Vise ${esc(part.plain)} (${esc(partLabel(part))})`}.</b>
      <button type="button" class="link" data-kin-muscle="${esc(k.muscle)}">Fiche du muscle : ${esc(MUSCLES[k.muscle].toLowerCase())}</button></span></p>` : ""}
    <h3 class="demo-h">Mouvement articulaire</h3>
    <div class="kin-joints">${k.joints.map(j => `<div class="kin-joint"><b>${esc(cap(JOINTS[j.joint] || ""))}</b>
      <span><i class="kin-ph con">Effort (concentrique)</i>${esc(cap(j.con))}</span>
      ${j.con !== j.ecc ? `<span><i class="kin-ph ecc">Retour freiné (excentrique)</i>${esc(cap(j.ecc))}</span>` : ""}</div>`).join("")}</div>
    <dl class="kin-dl">
      <div><dt>Plan</dt><dd>${esc(PLANES[k.plane].name)} : ${esc(PLANE_PLAIN[k.plane])} · ${esc(PLANES[k.plane].axis)}</dd></div>
      <div><dt>Type</dt><dd>${k.multi ? "Polyarticulaire : plusieurs articulations bougent" : k.iso ? "Isométrique : on tient sans bouger" : "Monoarticulaire : une seule articulation bouge"}</dd></div>
      <div><dt>Profil de résistance</dt><dd>${esc(PROFILES[k.profile].name)} : ${esc(PROFILES[k.profile].text.toLowerCase())}</dd></div>
      <div><dt>Stabilité</dt><dd>${esc(STABILITY[k.stab])}</dd></div>
      ${stress.length ? `<div><dt>Articulations sollicitées</dt><dd>${esc(stress.join(", "))}</dd></div>` : ""}
    </dl>
  </div>`;
}
/* ---------- « Pourquoi ? » d'un exercice, dans la séance où il est ---------- */
// Son rôle ici : la raison du choix, la fonction qu'il couvre (et celles des autres exercices du même groupe), sa place,
// la charge vérifiée avec le 1RM estimé, une zone sensible qu'il sollicite, une technique pour corser ; puis sa fiche.
// ctx : { items (exercices de la séance), i (sa place), weight (charge prévue), reps ([min, max]), whyBio }
export function whyLines(id, { items = [], i = -1, weight = 0, reps = null, whyBio = null } = {}) {
  const k = exerciseInfo(id), lines = [], bio = bioOf(id, whyBio);
  if (bio) lines.push(bio);
  if (!k?.strength) return lines;
  const mates = items.filter((e, n) => n !== i && e.id !== id && exerciseInfo(e.id)?.strength && exerciseInfo(e.id).g === k.g);
  const fn = fnName(id), fns = [...new Set([fn, ...mates.map(e => fnName(e.id))].filter(Boolean))];
  if (fn) lines.push(mates.length
    ? `Sa fonction : ${fn}. Avec ${mates.map(e => EXERCISES[e.id].name).join(", ")}, la séance couvre ${fns.length} fonction${fns.length > 1 ? "s" : ""} pour ${GROUP_NAME[k.g]} : ${fns.join(", ")}.`
    : `Sa fonction : ${fn}. C'est le seul exercice pour ${GROUP_NAME[k.g]} dans cette séance.`);
  const n = items.length, at = i >= 0 ? i : items.findIndex(e => e.id === id);
  if (at >= 0 && n > 1) lines.push(`Exercice ${at + 1} sur ${n} : ${orderReason(id)}.`);
  const best = state.lifts?.[id]?.best;
  if (EXERCISES[id]?.type === "load" && weight > 0 && best > 0) lines.push(intensityCheck(weight, best, reps?.[0]).text);
  for (const z of sensitiveZones()) {
    const s = stressOn(id, z);
    if (!s) continue;
    const alt = spareAlternative(id, z, { exclude: items.map(e => e.id) });
    lines.push(`${ZONE_LABELS[z]} sensible : cet exercice la sollicite ${s >= 2 ? "beaucoup" : "un peu"}.${alt ? ` Si ça gêne : ${EXERCISES[alt.id].name}.` : ""}`);
  }
  const t = techniqueFor(id);
  if (t) lines.push(`Pour corser sans charger plus : ${t.name}. ${t.text}`);
  return lines;
}
export function openWhy(id, ctx = {}) {
  const ex = EXERCISES[id];
  if (!ex) return null;
  const lines = whyLines(id, ctx);
  return sheet(`<div class="kin-why">
    <div class="eyebrow">${esc(ex.muscle)}</div><h2 class="h2">Pourquoi ${esc(ex.name)} ?</h2>
    ${lines.length ? `<h3 class="demo-h">Dans cette séance</h3><ul class="kin-why-l">${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}
    ${exerciseFiche(id)}
    ${ex.custom ? "" : `<button type="button" class="btn btn-soft btn-block mt" data-demo="${esc(id)}">${I.play} Voir la démo</button>`}
  </div>`, { z: 70 });
}

/* ---------- « Pourquoi ce programme ? » (accueil, Ta semaine) ---------- */
// 3 ou 4 lignes : le split et sa raison, la fréquence de chaque muscle principal, ses séries contre le repère de ton
// niveau (honnête quand un muscle déborde), le bloc du cycle et la prochaine semaine allégée
const SPLIT_WHY = [[/^Full body/, "tout le corps à chaque séance, idéal pour apprendre et répéter les mouvements"],
  [/^Haut \/ bas \/ full/, "haut, bas, puis tout le corps : chaque muscle revient 2 fois"],
  [/^Haut \/ bas/, "le haut et le bas alternent : l'un récupère pendant que l'autre travaille"],
  [/^PPL/, "pousser, tirer, jambes : chaque séance travaille une famille de mouvements"]];
const LEVEL = { debutant: "débutant", intermediaire: "intermédiaire", avance: "avancé" };
export function programWhy(now = new Date()) {
  const st = planStatus(state.weekPlan), plan = weekPlanNow(now);
  const ids = Object.values(plan).filter(id => isWorkout(getProgram(id))).map(String);
  if (!ids.length) return [];
  const split = splitName(ids), why = SPLIT_WHY.find(([re]) => re.test(split))?.[1];
  const { sets, freq, direct } = weekLoad(plan), t = volumeTarget(), days = ids.length;
  const lines = [st.kind === "manual"
    ? `Ta semaine, réglée à la main : ${split.toLowerCase()} sur ${days} jour${days > 1 ? "s" : ""}. Je la garde telle quelle.`
    : `${split} sur ${days} jour${days > 1 ? "s" : ""}${why ? ` : ${why}` : ""}.`];
  lines.push(`Chaque muscle principal par semaine : ${MAIN_MUSCLES.map(m => `${MUSCLES[m].toLowerCase()} ${freq[m] || 0} fois`).join(", ")} (repère : ${FREQUENCY[0]} à ${FREQUENCY[1]}).`);
  // ce qui dépasse, honnêtement : le soutien (compté pour moitié) quand le travail direct reste dans le repère ; sinon le
  // minimum de séries par exercice ou un autre muscle qui manquerait (planner.volumePlan) ; séances perso non réécrites
  const over = MAIN_MUSCLES.filter(m => (sets[m] || 0) > t[1]), nm = m => MUSCLES[m].toLowerCase();
  const list = ms => (ms.length > 1 ? `${ms.slice(0, -1).map(nm).join(", ")} et ${nm(ms.at(-1))}` : nm(ms[0]));
  const helped = over.filter(m => (direct[m] || 0) <= t[1]), often = over.filter(m => !helped.includes(m));
  const kept = ids.some(id => { const p = getProgram(id); return p?.cat === "custom" || p?.classic; });
  const overTxt = !over.length ? "" : ` Au-dessus du repère : ${[helped.length ? `${list(helped)}, qui aident aussi dans les gros mouvements (leur travail direct reste dans le repère)` : "",
    often.length ? list(often) : ""].filter(Boolean).join(" ; ")}.${often.length ? " Je ne retire pas de séries sous le minimum par exercice (2 à 3), ni quand ça ferait manquer un autre muscle." : ""}${kept ? " Tes séances perso et les programmes célèbres gardent leurs séries." : ""}${often.length && days >= 5 && state.profile?.experience === "debutant" ? " En débutant, 3 à 4 séances par semaine suffisent pour progresser." : ""}`;
  lines.push(`Séries par muscle : ${MAIN_MUSCLES.map(m => `${nm(m)} ${dec(sets[m] || 0)}`).join(", ")} ; repère ${LEVEL[state.profile?.experience] || "intermédiaire"} : ${t[0]} à ${t[1]}.${overTxt}`);
  const c = cycleInfo(now.getTime());
  lines.push(c.block ? `Semaine ${c.pos} sur 7 du cycle, bloc ${BLOCKS[c.block].name} : ${BLOCKS[c.block].text.toLowerCase()} ${c.deload ? "C'est la semaine allégée." : `Semaine allégée dans ${c.next} semaine${c.next > 1 ? "s" : ""}.`}`
    : "Pas de cycle en cours : prévois une semaine plus légère toutes les 4 à 8 semaines.");
  return lines;
}
// Le même raisonnement, en quelques lignes pour les IA (brain.athleteContext, ai.js) : zones sensibles, semaine
// (répartition, fréquence et séries par muscle comparées aux repères, bloc du cycle) et fonctions couvertes par la séance
// du jour. Les IA partent ainsi des mêmes repères que le moteur local.
export function kinesioContext(now = new Date()) {
  const zones = sensitiveZones();
  const lines = [zones.length ? `Zones sensibles : ${zones.map(z => ZONE_LABELS[z].toLowerCase()).join(", ")} ; choisis les variantes qui les ménagent.` : "Zones sensibles : aucune signalée."];
  lines.push(...programWhy(now));
  const m = todaysMission(now), by = {};
  for (const e of m.rest || m.doneToday ? [] : m.program?.exercises || []) {
    const f = fnName(e.id), g = exerciseInfo(e.id)?.g;
    if (!f) continue;
    by[g] ||= [];
    if (!by[g].includes(f)) by[g].push(f);
  }
  const groups = Object.entries(by);
  lines.push(groups.length ? `Séance du jour (${m.program.name}), fonctions couvertes : ${groups.map(([g, fs]) => `${GROUP_NAME[g] || g} : ${fs.join(", ")}`).join(" ; ")}.`
    : m.doneToday ? "Séance du jour déjà faite." : "Aujourd'hui : repos ou mobilité.");
  return lines;
}
export function programWhyHtml(now = new Date()) {
  const lines = programWhy(now);
  return lines.length ? `<details class="week-why"><summary>${I.info}<span>Pourquoi ce programme ?</span></summary>
    <ul>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul></details>` : "";
}

// Erreurs fréquentes et leur conséquence
export const mistakesHtml = list => `<ul class="demo-list ko kin-mis">${list.map(x => `<li>${I.x}<span><b>${esc(x.err)}</b><em>→ ${esc(x.why)}</em></span></li>`).join("")}</ul>`;

/* ---------- Chapitre « Comprendre le mouvement » ---------- */
export function chapterMoves() {
  return `<div class="kin-ch" id="kin-moves">
    <p class="small muted">Chaque mouvement de musculation, c'est des articulations qui bougent dans un plan. Le comprendre, c'est savoir pourquoi un exercice vise tel muscle.</p>
    <h3 class="demo-h" id="kin-c-contr">Trois façons de travailler</h3>
    <dl class="kin-dl">${Object.entries(CONTRACTIONS).map(([k, t]) => `<div><dt>${esc({ concentrique: "Concentrique", excentrique: "Excentrique", isometrique: "Isométrique" }[k])}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl>
    <h3 class="demo-h" id="kin-c-actions">Les mouvements articulaires</h3>
    <div class="kin-notions">${Object.entries(ACTIONS).map(([k, a]) => `<div class="kin-notion" id="kin-a-${k}"><b>${esc(a.name)}</b><span class="xs muted">${esc(PLANES[a.plane].name)}</span>
      <p class="small">${esc(a.def)}</p>${demo(a.ex)}</div>`).join("")}</div>
    <h3 class="demo-h" id="kin-c-planes">Les plans et leurs axes</h3>
    <div class="kin-notions">${Object.entries(PLANES).map(([k, p]) => `<div class="kin-notion" id="kin-p-${k}"><b>${esc(p.name)}</b><span class="xs muted">${esc(p.axis)}</span>
      <p class="small">${esc(p.def)}</p>${demo(p.ex)}</div>`).join("")}</div>
    <h3 class="demo-h" id="kin-c-profiles">Où la charge pèse le plus</h3>
    <dl class="kin-dl">${Object.values(PROFILES).map(p => `<div><dt>${esc(p.name)}</dt><dd>${esc(p.text)}</dd></div>`).join("")}</dl>
    <p class="small muted">Un muscle travaillé en position étirée (curl incliné, extension nuque) et un en position raccourcie (spider curl, extension poulie) : deux stimulations complémentaires.</p>
    <h3 class="demo-h" id="kin-c-stab">Libre ou guidé</h3>
    <dl class="kin-dl">${Object.values(STABILITY).map(t => { const [h, ...r] = t.split(" : "); return `<div><dt>${esc(h)}</dt><dd>${esc(r.join(" : "))}</dd></div>`; }).join("")}</dl>
  </div>`;
}

/* ---------- Chapitre « Programmer l'entraînement » ---------- */
// Nom d'un split d'après ses séances
const KIND = { full_a: "full", full_b: "full", upper: "haut", upper_b: "haut", lower: "bas", lower_b: "bas", push: "push", push_b: "push", pull: "pull", pull_b: "pull", legs: "legs", legs_b: "legs" };
export function splitName(ids) {
  const k = ids.map(id => KIND[id] || "autre");
  const has = x => k.includes(x), n = x => k.filter(y => y === x).length;
  if (k.every(x => x === "full")) return `Full body ×${k.length}`;
  if (has("push") && has("haut")) return "PPL + haut / bas";
  if (has("push")) return n("push") > 1 ? "PPL ×2" : "PPL";
  if (has("haut") && has("full")) return "Haut / bas / full body";
  if (has("haut")) return n("haut") > 1 ? "Haut / bas ×2" : "Haut / bas";
  return "Sur mesure";
}
// Exemples de semaines complètes, de 2 à 6 jours : les vrais programmes de l'app (planner.js)
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
export function weekExamples(equipment = "gym") {
  const L = LAYOUTS[equipment] || LAYOUTS.gym;
  return [2, 3, 4, 5, 6].map(d => {
    const layout = typeof L[d] === "function" ? L[d](state.profile?.experience) : L[d];
    return { days: d, split: splitName(layout.map(([, id]) => id)), plan: layout.map(([day, id]) => `${DAYS[day]} ${getProgram(id)?.name || id}`) };
  });
}
// Les repères, chacun relié à tes données
export function youProgram({ sessions = state.sessions, now = Date.now() } = {}) {
  const p = state.profile || {}, g = GOALS[p.goal] || GOALS.muscle, t = volumeTarget(), sets = weeklySets(sessions, { weeks: 1, now }), freq = weekFrequency(sessions, now);
  const main = MAIN_MUSCLES.map(m => ({ m, n: sets[m] || 0, f: freq[m] || 0 }));
  const vol = main.map(x => `${MUSCLES[x.m]} ${dec(x.n)}`).join(", ");
  const low = main.filter(x => x.f < FREQUENCY[0]).map(x => MUSCLES[x.m]);
  // dernière charge lourde : % du 1RM estimé
  const lift = Object.entries(state.lifts || {}).filter(([id, l]) => EXERCISES[id]?.type === "load" && l.best > 0 && l.weight > 0).sort((a, b) => (b[1].date || 0) - (a[1].date || 0))[0];
  const pct = lift ? Math.round((lift[1].weight / lift[1].best) * 100) : null;
  const c = cycleInfo(now);
  const month = sessions.filter(s => s.date > now - 30 * 864e5).reduce((a, s) => a + (s.prs?.length || 0), 0);
  return {
    volume: `${vol} séries effectives cette semaine ; ta cible (${{ debutant: "débutant", intermediaire: "intermédiaire", avance: "avancé" }[p.experience] || "intermédiaire"}) : ${t[0]} à ${t[1]} par muscle.`,
    intensity: lift ? `${EXERCISES[lift[0]].name} : ${dec(lift[1].weight)} kg ≈ ${pct} % de ton 1RM estimé (${Math.round(lift[1].best)} kg), zone ${pct >= 80 ? "force" : pct >= 60 ? "hypertrophie" : "endurance"}.` : "Pas encore de charge enregistrée.",
    frequency: low.length ? `Moins de ${FREQUENCY[0]} fois cette semaine : ${low.join(", ")}.` : `Chaque muscle principal travaillé au moins ${FREQUENCY[0]} fois cette semaine.`,
    density: `Objectif ${g.name} : ${g.mainRest >= 120 ? `${dec(g.mainRest / 60)} min` : `${g.mainRest} s`} entre les séries des gros mouvements, ${g.accRest + 15} s ailleurs.`,
    progression: `${month} record${month > 1 ? "s" : ""} ces 30 derniers jours.`,
    deload: c.block ? `Semaine ${c.pos} sur 7 du cycle, bloc ${BLOCKS[c.block].name} : ${c.deload ? "c'est la semaine allégée." : `prochaine semaine allégée dans ${c.next} semaine${c.next > 1 ? "s" : ""}.`}` : "Cycles désactivés ou pas encore commencés.",
  };
}
// Les cinq variables et le délestage (les chiffres sont ceux de kinesio.js : VOLUME, INTENSITY, FREQUENCY, DENSITY,
// PROGRESSION, DELOAD_EVERY ; tests/kinesio.test.mjs les vérifie)
const VARS = [
  ["volume", "Volume", "Le nombre de séries effectives par muscle et par semaine : 10 à 20. Débutant 10-12, intermédiaire 12-16, avancé 16-20 et plus. Un muscle qui aide compte pour moitié."],
  ["intensity", "Intensité", "La charge par rapport à ton maximum (1RM) : force 80-100 % (1 à 5 reps), hypertrophie 60-80 % (6 à 12), endurance 40-60 % (12 à 20 et plus). Le ressenti (RPE) affine au jour le jour."],
  ["frequency", "Fréquence", "Chaque muscle 2 à 3 fois par semaine : à volume égal, répartir fait mieux progresser qu'une seule grosse séance."],
  ["density", "Densité", "Le repos entre les séries : 3 à 5 min en force, 1 à 3 min en hypertrophie. Moins de repos, c'est une séance plus dense, mais des charges plus basses."],
  ["progression", "Progression", "Faire un peu plus que la dernière fois : la charge, les répétitions, la densité (moins de repos) ou la qualité du mouvement (amplitude, tempo)."],
  ["deload", "Délestage", "Toutes les 4 à 8 semaines, une semaine plus légère pour encaisser et repartir plus fort."],
];
export const VAR_KEYS = VARS.map(v => v[0]);
export function chapterProgram() {
  const you = youProgram();
  const ex = weekExamples(state.profile?.equipment || "gym");
  return `<div class="kin-ch" id="kin-program">
    <p class="small muted">Un programme, c'est cinq variables réglées pour ton objectif, plus une semaine plus légère de temps en temps. Voici les repères, et où tu en es.</p>
    ${VARS.map(([k, name, text]) => `<div class="kin-var" id="kin-v-${k}"><b>${esc(name)}</b><p class="small">${esc(text)}</p>
      <p class="kin-toi">${I.sparkle}<span><b>Toi :</b> ${esc(you[k])}</span></p></div>`).join("")}
    <h3 class="demo-h" id="kin-c-splits">Les splits : pour qui ?</h3>
    <dl class="kin-dl">
      <div><dt>Full body</dt><dd>Tout le corps à chaque séance. Idéal à 2 ou 3 séances par semaine, et pour débuter : chaque muscle 2 à 3 fois.</dd></div>
      <div><dt>Haut / bas</dt><dd>Le haut un jour, le bas le suivant. Parfait à 4 séances : chaque muscle 2 fois par semaine.</dd></div>
      <div><dt>PPL (push, pull, legs)</dt><dd>Pousser, tirer, jambes. À 6 séances (PPL ×2) ou à 5 avec un haut / bas ; à 3 séances, chaque muscle ne travaille qu'une fois.</dd></div>
      <div><dt>Bro split</dt><dd>Un muscle par jour. Beaucoup de volume d'un coup, mais une seule fois par semaine : seulement si tu le demandes.</dd></div>
    </dl>
    <h3 class="demo-h" id="kin-c-period">La périodisation</h3>
    <dl class="kin-dl">
      <div><dt>Linéaire</dt><dd>Les charges montent et les reps baissent semaine après semaine.</dd></div>
      <div><dt>Ondulatoire</dt><dd>Les fourchettes changent d'une séance à l'autre (lourd, moyen, léger).</dd></div>
      <div><dt>Par blocs</dt><dd>Des blocs de quelques semaines avec un but : c'est ce que fait l'app, Volume puis Force puis Pic, et une semaine allégée.</dd></div>
    </dl>
    <h3 class="demo-h" id="kin-c-choose">Choisir un exercice selon l'objectif</h3>
    <ul class="demo-list ok">
      <li>${I.check}<span><b>Force</b> : les gros mouvements lourds en tête (squat, soulevé de terre, développés), peu de reps, long repos.</span></li>
      <li>${I.check}<span><b>Prise de muscle</b> : couvrir chaque fonction du muscle, une position étirée et une raccourcie, 6 à 12 reps.</span></li>
      <li>${I.check}<span><b>Sèche</b> : garder du lourd pour conserver la force, plus de densité (repos plus courts).</span></li>
      <li>${I.check}<span><b>Forme générale</b> : full body, des circuits possibles, des mouvements simples et stables.</span></li>
      <li>${I.check}<span><b>L'ordre</b> : les polyarticulaires et les charges libres d'abord, les isolations ensuite ; on n'épuise jamais un muscle qui aide avant le mouvement où il aide.</span></li>
    </ul>
    <h3 class="demo-h" id="kin-c-weeks">Des semaines complètes, de 2 à 6 jours</h3>
    <div class="kin-weeks">${ex.map(w => `<div class="kin-week"><b>${w.days} jours · ${esc(w.split)}</b><span class="small muted">${esc(w.plan.join(" · "))}</span></div>`).join("")}</div>
  </div>`;
}

/* ---------- Recherche ---------- */
// Les notions et les fiches qui correspondent : { kind: "muscle" | "chapter", key, anchor?, title, sub }
export function kinesioSearch(raw) {
  const q = fold(raw.trim());
  if (q.length < 3) return [];
  const out = [];
  for (const [m, f] of Object.entries(MUSCLE_INFO)) {
    const text = fold([MUSCLES[m], f.plain, f.origin, f.insertion, ...f.functions, ...f.parts.flatMap(p => [p.name, p.plain, p.action])].map(shown).join(" "));
    if (text.includes(q)) out.push({ kind: "muscle", key: m, title: `Fiche : ${MUSCLES[m]}`, sub: f.parts.map(p => p.name).join(", ") });
  }
  const notion = (title, text, anchor, chapter) => { if (fold(`${shown(title)} ${shown(text)}`).includes(q)) out.push({ kind: "chapter", key: chapter, anchor, title, sub: text }); };
  for (const [k, a] of Object.entries(ACTIONS)) notion(a.name, a.def, `kin-a-${k}`, "moves");
  for (const [k, p] of Object.entries(PLANES)) notion(p.name, `${p.axis} : ${p.def}`, `kin-p-${k}`, "moves");
  notion("Concentrique, excentrique, isométrique", Object.values(CONTRACTIONS).join(" "), "kin-c-contr", "moves");
  notion("Profil de résistance", Object.values(PROFILES).map(p => p.text).join(" "), "kin-c-profiles", "moves");
  notion("Libre ou guidé", Object.values(STABILITY).join(" "), "kin-c-stab", "moves");
  for (const [k, name, text] of VARS) notion(name, text, `kin-v-${k}`, "program");
  notion("Les splits : pour qui ?", "Full body, haut / bas, PPL (push, pull, legs), bro split.", "kin-c-splits", "program");
  notion("La périodisation", "Linéaire, ondulatoire, par blocs : ce que fait l'app.", "kin-c-period", "program");
  notion("Choisir un exercice selon l'objectif", "Force, prise de muscle, sèche, forme : et dans quel ordre.", "kin-c-choose", "program");
  return out.slice(0, 12);
}
