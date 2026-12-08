import "./errors.js"; // remontée des plantages, en premier pour tout attraper
import { EXERCISES, GOALS, QUOTES, RANKS } from "./data.js";
import { isNative, nativeWidget, onNativeSiri, nativeA11y, onNativeA11y } from "./native.js";
import { widgetData } from "./widgetdata.js";
import { state, save, resetAll, currentUser, rankInfo, streak, weekStats, exerciseHistory, allPrograms, getProgram, e1rm, exName, sessionsOn, tombstone } from "./store.js";
import { generateWeekPlan, ensureWeekPlan, weekPlanNow, todaysMission, weekStrip, estimateMinutes, adaptToGoal, cycleInfo, BLOCKS } from "./planner.js";
import { programWhyHtml } from "./kinesio-ui.js";
import { idleTip } from "./brain.js";
import { testKey, resetClient } from "./ai.js";
import { whoosh, ringsSvg, speak, vibrate } from "./fx.js";
import { mascot } from "./mascot.js";
import { renderTrain, openProgram } from "./train.js";
import { startLive, startWithWarmup, isLive, resumeLive, savedSession, discardSaved } from "./live.js";
import { BADGES, checkBadges } from "./badges.js";
import { renderFriends, renderImport, syncSocial, onSocial, unreadCount, FEED_ICON, ensureLeague } from "./social.js";
import { showAuth, emblem } from "./auth.js";
import { logout, isOnlineMode, syncStatus, onSyncStatus, onRemoteUpdate, changePin, push, forget, resumeSession, touchSession, SESSION_MS, deleteAccount, bioOf, setBio } from "./cloud.js";
import { bioName, bioEnroll } from "./bio.js";
import { openFeedback, openInbox, isAdmin, unseenFeedback, flushFeedback } from "./feedback.js";
import * as llm from "./llm.js";
import { renderCoach } from "./coach.js";
import { renderCreate } from "./create.js";
import { applyAppearance, ACCENTS, MODES, ZOOMS, musicTint, setSystemA11y } from "./actions.js";
import { mountAnims } from "./anim.js";
import { chart } from "./chart.js";
import { liftRecords, recordsWallHtml, curvesHtml, bindCurves, strengthLevel } from "./records.js";
import { songsCardHtml, bindSongsCard } from "./songs-ui.js";
import { photosSection, mountPhotos } from "./photos.js";
import { demoBtn, wireDemos } from "./demo.js";
import { pushBlocker, pushEnabled, enablePush, disablePush, refreshPush } from "./push.js";
import { $, $$, esc, I, coachIcon, fmtNum, fmtTime, toast, sheet, confirmSheet, ring, animateRings, helpBtn } from "./ui.js";
import { coachName, setCharsOn, onCoachChange } from "./chars/index.js";
import { coachCard, coachGallery } from "./coach-picker.js";
import { renderFood, foodHomeCard, bindFoodCard, ensureAdaptive } from "./food.js";
import { ivSummary } from "./intervals.js";
import { pruneFood, waterBehind, waterGoal, targets, dayOf, dayKey, setWater } from "./nutrition.js";
import { reviewCard, bindReviewCard, reviewsHtml, bindReviews, openReview } from "./review.js";
import { addMemory, removeMemory } from "./memory.js";
import { ANAT_CREDIT } from "./anatomy.js";
import { openTargets, logWeight } from "./food.js";
import { recoveryCard, bindRecoveryCard, strainNote } from "./recovery-ui.js";
import { weekAdaptCard, bindWeekAdapt } from "./weekadapt.js";
import { cycleCardHtml, cycleReportHtml } from "./cycle-ui.js";
import { banterOn, quip, quipOf, homeSituation, weightSituation } from "./banter.js";
import { weightTrend, trendRate } from "./adaptive.js";
import { loadCardHtml, balanceCardHtml, bindBalance } from "./balance-ui.js";
import { goalCard, bindGoalCard } from "./goals-ui.js";
import { classicCard, bindClassicCard } from "./classics-ui.js";
import { healthCard, bindHealthCard, syncHealth, openHealth } from "./health-ui.js";
import { storyCard, bindStoryCard, checkStory } from "./story-ui.js";
import { openGuide, guideCard, bindGuideCard, markSeen } from "./guide.js";
import { startMusic, stopMusic, spotifyResume, autoAsk } from "./music.js";
import { initMusicTheme, resetMusicTheme } from "./musictheme.js";
import { musicHomeCard, bindMusicHome, openMusic } from "./music-ui.js";
import { armDance } from "./dance-ui.js";
import { LOC, initLang, getLang, setLang, EN_READY, tr, dayUnit } from "./i18n.js";

// Langue (français ou anglais) : le dictionnaire anglais est chargé avant le premier écran
await initLang();

const view = $("#view");
// app App Store : classe pour les réglages propres au natif, et aucun nom sous licence
if (isNative()) document.documentElement.classList.add("native");
wireDemos();
let current = "home";

/* =========================================================
   Router
   ========================================================= */
let params = {};
const routes = { "": home, train: () => renderTrain(view, launch), create: () => renderCreate(view, launch, params), import: () => renderImport(view, params.s), coach: () => renderCoach(view), food: () => renderFood(view), progress, profile };
// Position de chaque écran : sert au sens du glissement entre onglets (et entre Stats / Amis / Réglages).
const TAB_POS = { home: 0, train: 1, create: 2, food: 3, coach: 4, progress: 5, profile: 5, import: 5 };
let shown = null; // écran affiché : { key, tab, sub }
// Musique (music.js) : lancée pour le compte ouvert ; retour de la connexion Spotify (?code=…) ; rien sans compte
let musicUser;
function musicFor(user) {
  if (musicUser === user) return;
  musicUser = user;
  if (!user) { stopMusic(); return resetMusicTheme(); }
  initMusicTheme();
  startMusic();
  armDance(() => isLive() || current !== "home"); // le mannequin danse quand on ne fait rien sur l'accueil (jamais en séance)
  // app iPhone : l'accès à l'app Musique est demandé tout seul, une fois, peu après l'arrivée sur l'accueil
  setTimeout(() => { if (musicUser === user && !isLive()) autoAsk(); }, 2500);
  spotifyResume().then(r => {
    if (r === "ok") { toast("Spotify connecté ✓"); startMusic(); openMusic(); }
    else if (r) toast(r === "DENIED" ? "Connexion Spotify refusée" : `Connexion Spotify impossible (${r})`, 4000);
  });
}
function route() {
  const [key, qs] = location.hash.replace(/^#\/?/, "").split("?");
  params = Object.fromEntries(new URLSearchParams(qs || ""));
  current = key || "home";
  applyAppearance(state.profile);
  if (!currentUser && resumeSession()) { setTimeout(offerResume, 600); }
  applyChars();
  if (!currentUser) { musicFor(null); shown = null; return showAuth(view, () => { if (!isOnlineMode()) llm.autoload(); route(); offerResume(); }); }
  if (!state.profile.onboarded) { shown = null; return onboarding(); }
  musicFor(currentUser);
  if (state.meta.prunedOn !== new Date().toDateString()) { pruneFood(state); state.meta.prunedOn = new Date().toDateString(); save({ silent: true }); }
  document.body.classList.remove("hide-tabs");
  $$(".tabbar a").forEach(a => {
    const on = a.dataset.tab === current || (a.dataset.tab === "me" && ["progress", "profile"].includes(current));
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); // VoiceOver : « page actuelle »
  });
  const next = { key: current, tab: TAB_POS[current] ?? 0, sub: current === "profile" ? 2 : current === "progress" && progressTab === "friends" ? 1 : 0 };
  const prev = shown;
  shown = next;
  const same = prev && prev.key === next.key && prev.sub === next.sub; // simple rafraîchissement du même écran
  const subSwitch = prev && !same && prev.tab === next.tab;            // Stats ↔ Amis ↔ Réglages
  const y = window.scrollY;
  // pastille du contrôle segmenté : on retient sa position pour la faire glisser après le rendu
  const oldSeg = subSwitch ? view.querySelector(".seg[id]") : null;
  const segFrom = oldSeg ? [...oldSeg.children].findIndex(b => b.classList.contains("on")) : -1;
  view.className = "view";
  view.innerHTML = "";
  try { (routes[key] || home)(); }
  catch (err) {
    // un écran qui plante ne doit jamais laisser une page vide : on propose de recharger
    console.error(err);
    view.innerHTML = `<div class="empty" style="margin-top:30vh"><b>Oups, cet écran a eu un souci.</b><p class="small muted">Tes données sont en sécurité.</p><button class="btn btn-primary mt" onclick="location.reload()">Recharger</button></div>`;
  }
  if (same) {
    window.scrollTo(0, y); // pas d'animation ni de saut en haut : le contenu se met à jour sur place
  } else {
    const dir = prev ? Math.sign(subSwitch ? next.sub - prev.sub : next.tab - prev.tab) : 0;
    view.style.setProperty("--pg-x", `${dir * 20}px`);
    view.style.setProperty("--pg-y", dir ? "0px" : "10px");
    const seg = oldSeg && view.querySelector(`#${oldSeg.id}`);
    if (seg) {
      // l'en-tête reste en place, seule la suite glisse ; la pastille part de l'ancien onglet
      for (const c of view.children) { c.classList.add("pg-keep"); if (c === seg || c.contains(seg)) break; }
      if (segFrom >= 0) {
        seg.style.setProperty("--i", segFrom);
        getComputedStyle(seg, "::before").transform; // fige le point de départ
        seg.style.removeProperty("--i");
      }
    }
    view.classList.add(prev ? "pg-in" : "stagger");
    window.scrollTo(0, 0);
  }
  setTimeout(() => mascot.settle(), 400);
  setSocialBadge();
  setTimeout(socialTick, 2500);
  if (siriQueue.length) setTimeout(flushSiri, 300);
  const fresh = checkBadges();
  if (fresh.length) setTimeout(() => { toast(`${fresh[0].icon} Succès débloqué : ${fresh[0].name}`, 3500); mascot.react("party"); }, 600);
}
addEventListener("hashchange", route);

const launch = (program, readiness) => startLive(program, readiness, route);
launch.warmup = (id, program, readiness) => startWithWarmup(id, program, readiness, route);
// Visite guidée : le coach choisi présente chaque onglet.
const TOUR = () => [
  ["home", `Salut, c'est ${coachName()} ! Ici, l'Accueil : ta mission du jour, ta semaine et tes stats. Touche un jour pour changer sa séance.`],
  ["train", "Séances : 40 programmes prêts, de la mobilité, des étirements et des séances anti-douleur, plus la séance libre où tu choisis tes exercices au fur et à mesure."],
  ["create", "Créer : compose tes propres séances, génère-en une en 2 touches, fais des superséries."],
  ["food", "Repas : note ce que tu manges en scannant le code-barres, en cherchant l'aliment, ou en décrivant ton assiette (ou en la prenant en photo) : je calcule calories et protéines face à ton objectif."],
  ["coach", `Coach, c'est moi, ${coachName()} ! Pose-moi n'importe quelle question, ou demande-moi de modifier l'app pour toi.`],
  ["me", "Moi : tes progrès, tes amis et tes réglages. C'est aussi là que tu peux changer de coach. Et le bouton « ? » en haut de chaque écran t'explique tout. Allez, à toi de jouer !"],
];
export function startTour(i = 0) {
  const T = TOUR();
  $$(".tabbar a").forEach(a => a.classList.remove("tour-focus"));
  mascot.quiet = i < T.length;
  if (i >= T.length || !state.profile.mascot) {
    mascot.quiet = false;
    state.profile.toured = true; save();
    return;
  }
  const [tab, text] = T[i];
  $(`.tabbar a[data-tab="${tab}"]`)?.classList.add("tour-focus");
  mascot.say(`${text}`, { ms: 60000, action: { label: i < T.length - 1 ? `Suivant (${i + 1}/${T.length})` : "C'est parti !", fn: () => startTour(i + 1) } });
}
// Le guide « Découvrir GREATNESS » s'ouvre pendant la visite : il prend le relais (la visite se termine, la bulle s'efface)
addEventListener("greatness:guide-open", () => { if ($(".tabbar a.tour-focus")) { startTour(TOUR().length); mascot.hideBubble?.(); } });

// Séance interrompue (app fermée) : on propose de la reprendre dès le déverrouillage.
function offerResume() {
  const saved = savedSession();
  if (!saved || isLive()) return;
  const done = saved.plan.reduce((a, e) => a + e.done.length, 0);
  const sh = sheet(`<div class="banner" style="padding:0"><div class="bi">${I.play}</div><div><h2 class="h2">Reprendre ta séance ?</h2>
    <p class="small muted" style="margin:2px 0 0">${esc(saved.program.name)} · ${done} série${done > 1 ? "s" : ""} déjà faite${done > 1 ? "s" : ""}. Tout a été sauvegardé.</p></div></div>
    <div class="grid2 mt"><button class="btn btn-soft" id="rs-drop">Abandonner</button><button class="btn btn-primary" id="rs-go">${I.play} Reprendre</button></div>`, { z: 80 });
  $("#rs-go", sh.el).onclick = () => { sh.close(); resumeLive(saved, route); };
  $("#rs-drop", sh.el).onclick = () => { sh.close(); discardSaved(); route(); };
}

export const startFree = () => launch({ id: "free", name: "Séance libre", tag: "Exercices au choix", free: true, exercises: [] }, { sleep: 4, energy: 3, soreness: 2 });

// Actions déclenchées par le coach
addEventListener("greatness:start", e => {
  if (e.detail === "free") return startFree();
  if (e.detail && typeof e.detail === "object") return openProgram(e.detail, launch); // séance construite (objectif chiffré…)
  const p = e.detail === "today" ? todaysMission().program : getProgram(e.detail);
  if (p) openProgram(p, launch);
});
// Siri et Raccourcis (app iPhone, SiriIntents.swift) : « Lance ma séance », « Note un verre d'eau », « Note mon poids ».
// Les actions attendent que le compte soit ouvert (code, Face ID) et qu'aucune séance ne soit en cours.
const siriQueue = [];
onNativeSiri(a => { siriQueue.push(a); flushSiri(); });
// une petite touche sous le doigt (iPhone) : interrupteur basculé, autre choix dans une barre segmentée
document.addEventListener("change", e => { if (e.target.matches?.('.toggle input[type="checkbox"]')) vibrate("tick"); });
document.addEventListener("click", e => { if (e.target.closest?.(".seg button:not(.on):not(:disabled)")) vibrate("tick"); }, true);
// les réglages d'accessibilité de l'iPhone (taille du texte, transparence réduite, gras, contraste) : suivis, même en cours de route
nativeA11y().then(a => { if (a) setSystemA11y(a); });
onNativeA11y(a => setSystemA11y(a));
function flushSiri() {
  if (!currentUser || !state.profile.onboarded || isLive()) return;
  while (siriQueue.length) {
    const { action, value } = siriQueue.shift();
    if (action === "start") dispatchEvent(new CustomEvent("greatness:start", { detail: "today" }));
    else if (action === "water") { const k = dayKey(); setWater(state, k, (dayOf(state, k).water || 0) + 1); save(); toast("Un verre d'eau de plus ✓"); if (current === "food") route(); }
    else if (action === "weight") logWeight(Math.round(+value * 10) / 10);
  }
}

// Personnages affichés ou masqués : réglage du compte (et, avant la connexion, dernier choix de l'appareil)
function applyChars() {
  let on = state.profile.mascot !== false;
  if (!currentUser) { try { on = localStorage.getItem("greatness.chars") !== "off"; } catch { /* mode privé */ } }
  else { try { localStorage.setItem("greatness.chars", on ? "on" : "off"); } catch { /* mode privé */ } }
  document.body.classList.toggle("no-chars", !on);
  if (mascot.enabled !== on) mascot.setEnabled(on);
}
addEventListener("greatness:mascot", e => { setCharsOn(e.detail); applyChars(); });
onCoachChange(() => applyChars());

/* =========================================================
   Accueil
   ========================================================= */
// Salutation selon l'heure, petite phrase selon l'état de la journée
function greeting(hour) {
  return hour < 5 ? "Encore debout" : hour < 12 ? "Bonjour" : hour < 18 ? "Salut" : "Bonsoir";
}
// Coach taquin (banter.js) : la phrase d'accueil devient une pique (la même toute la journée, sauf séance faite)
function homeQuip(m, hasSessions, streakDays) {
  if (!banterOn() || !hasSessions) return "";
  const lastS = state.sessions.at(-1), daysOff = lastS ? Math.floor((Date.now() - lastS.date) / 864e5) : 0;
  return quipOf(homeSituation({ doneToday: !!m.doneToday, rest: !!m.rest, daysOff, streak: streakDays || 0, hour: new Date().getHours() }),
    { seed: `${new Date().toDateString()}|${!!m.doneToday}` });
}
function homeSubline(m, hasSessions) {
  if (m.doneToday) return "Mission accomplie. Ton corps te dit merci.";
  if (m.rest) return "Jour de récup : c'est là que tes muscles grandissent.";
  if (!hasSessions) return "Ta toute première mission t'attend. On y va ?";
  return "Ta mission du jour est prête. On s'y met ?";
}
const fmtSetReps = e => {
  const [lo, hi] = e.reps || [];
  const r = lo == null ? "" : lo === hi ? `${lo}` : `${lo}–${hi}`;
  return `${e.sets} × ${r}${EXERCISES[e.id]?.type === "time" ? " s" : ""}`;
};
const fmtDec = (v, d) => v.toLocaleString(LOC(), { minimumFractionDigits: d, maximumFractionDigits: d });

// Chiffres qui défilent jusqu'à leur valeur, une seule fois, seulement quand ils sont visibles.
function countUp(root) {
  const els = $$("[data-count]", root);
  if (!els.length) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const run = el => {
    const to = +el.dataset.count, dec = +(el.dataset.dec || 0);
    if (reduce || !to) { el.textContent = fmtDec(to, dec); return; }
    const t0 = performance.now(), dur = 900;
    const step = t => {
      if (!el.isConnected) return;
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmtDec(to * e, dec);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if (!("IntersectionObserver" in window)) return els.forEach(run);
  const io = new IntersectionObserver(entries => entries.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); run(en.target); } }), { threshold: .4 });
  els.forEach(el => io.observe(el));
}

// Rappel pour boire quand l'app est ouverte (les notifications s'en chargent quand elle est fermée)
function waterNudge() {
  const w = state.profile.waterRemind;
  if (!w?.on) return;
  const goal = waterGoal(targets(state.profile), sessionsOn(new Date()).length > 0), late = waterBehind(dayOf(state, dayKey()).water || 0, goal, new Date(), w);
  let last = 0;
  try { last = +localStorage.getItem("greatness.waterNudge") || 0; } catch { /* mode privé */ }
  if (!late || Date.now() - last < (w.every || 2) * 36e5) return;
  try { localStorage.setItem("greatness.waterNudge", String(Date.now())); } catch { /* mode privé */ }
  setTimeout(() => { if (!document.querySelector(".sheet-wrap")) mascot.say(`💧 Pense à boire : ${String(late.n / 4).replace(".", ",")} L sur ${String(goal / 4).replace(".", ",")} L pour l'instant.`, { action: { label: "Noter un verre", fn: () => (location.hash = "#/food") } }); }, 2200);
}

function home() {
  ensureAdaptive();
  ensureLeague(); // sans comptes en ligne : fin de saison de la ligue réglée ici
  const p = state.profile;
  const r = rankInfo();
  const m = todaysMission();
  const week = weekStrip();
  const ws = weekStats(), prev = weekStats(1);
  const doneName = m.doneToday ? sessionsOn(new Date()).pop().name : null;
  const prog = adaptToGoal(m.doneToday ? getProgram("mobility") : m.program);
  const now = new Date();
  const planned = Math.max(1, Object.values(weekPlanNow()).filter(id => id && id !== "mobility").length);
  const saved = savedSession();
  const cyc = cycleInfo();
  const st = streak();
  const has = state.sessions.length > 0;
  const recentPRs = state.sessions.slice().reverse().flatMap(s => s.prs.map(id => ({ id, set: s.sets.filter(x => x.exId === id).sort((a, b) => e1rm(b.weight, b.reps) - e1rm(a.weight, a.reps) || b.reps - a.reps)[0] }))).slice(0, 3);
  const dateLabel = now.toLocaleDateString(LOC(), { weekday: "long", day: "numeric", month: "long" });
  const kind = m.doneToday ? "done" : m.rest ? "rest" : "go";
  const shown = prog.exercises.length > 5 ? 4 : prog.exercises.length;
  const left = Math.max(0, planned - ws.count);
  const tons = ws.volume >= 10000;
  const volPct = prev.volume ? Math.min(1, ws.volume / prev.volume) : ws.volume ? 1 : 0;
  const strain = kind === "go" ? strainNote(prog) : "";

  view.innerHTML = `
    <header class="home-head">
      <div class="logo">${coachIcon()}GREATNESS</div>
      <div class="hh-chips">
        ${helpBtn("home")}
        ${st ? `<a href="#/progress" class="chip hh-streak" aria-label="${st} jour${st > 1 ? "s" : ""} d'affilée">${I.flame}<b class="tnum">${st}</b></a>` : ""}
        <a href="#/progress" class="chip hh-lvl">${I.trophy}<span><span class="hh-niv">Niv. </span><b class="tnum">${r.level}</b></span></a>
      </div>
    </header>
    <div class="hello">
      <div class="eyebrow hello-date">${dateLabel}</div>
      <h1 class="h1">${greeting(now.getHours())}, <span class="hello-name">${esc(p.name)}</span></h1>
      ${homeQuip(m, has, st) ? `<p class="hello-sub" translate="no">${esc(homeQuip(m, has, st))}</p>` : `<p class="hello-sub">${homeSubline(m, has)}</p>`}
    </div>

    ${saved ? `<section class="card banner resume mt"><div class="bi">${I.play}</div><div class="grow"><b>Séance en cours</b><div class="small muted ellipsis">${esc(saved.program.name)} · ${saved.plan.reduce((a, e) => a + e.done.length, 0)} série(s) faite(s)</div></div>
      <div class="banner-actions"><button class="btn btn-ghost btn-sm" id="drop">Abandonner</button><button class="btn btn-primary btn-sm" id="resume">${I.play} Reprendre</button></div></section>` : ""}
    ${cyc.deload ? `<section class="card banner b-blue mt"><div class="bi">${I.moon}</div><div class="grow"><b>Semaine allégée</b><div class="small muted">Charges allégées après 6 semaines d'efforts : récupère pour repartir plus fort.</div></div></section>`
      : cyc.next === 1 ? `<section class="card banner b-amber mt"><div class="bi">${I.bolt}</div><div class="grow"><b>Dernière semaine du cycle</b><div class="small muted">Semaine allégée la semaine prochaine : donne tout !</div></div></section>` : ""}

    <section class="card mission m-${kind} mt">
      ${ringsSvg("orn")}
      <div class="m-top">
        <span class="m-tag">${kind === "done" ? `${I.check} Séance du jour terminée` : kind === "rest" ? `${I.moon} Jour de récupération` : `<i class="m-pulse" aria-hidden="true"></i> Mission du jour`}</span>
        ${m.rest || m.doneToday || m.program.cat === "cardio" ? "" : `<span class="m-goal">${GOALS[p.goal].name}${cyc.block && !cyc.deload && !m.program.classic && m.program.cat !== "custom" ? ` · ${BLOCKS[cyc.block].name}` : ""}</span>`}
      </div>
      <h2 class="m-title">${esc(doneName || m.program.name)}</h2>
      <p class="m-sub">${m.doneToday ? "Bravo ! Un peu de mobilité t'aidera à bien récupérer." : esc(m.program.tag || "")}</p>
      ${strain ? `<p class="m-rec">${I.info}<span>${esc(strain)}</span></p>` : ""}
      ${m.light && kind === "go" ? `<p class="m-rec">${I.bolt}<span>Séance allégée : une série de moins par exercice, pour encaisser ta grosse semaine.</span></p>` : ""}
      ${m.doneToday ? "" : `
      <div class="m-meta">
        <span>${I.clock}~${estimateMinutes(prog)} min</span>
        <span>${prog.exercises.length} exercice${prog.exercises.length > 1 ? "s" : ""}</span>
      </div>
      <ol class="m-list">${prog.exercises.slice(0, shown).map((e, k) => `<li><span class="m-n">${k + 1}</span><span class="m-ex">${esc(EXERCISES[e.id].name)}</span><span class="m-sets tnum">${fmtSetReps(e)}</span></li>`).join("")}
        ${prog.exercises.length > shown ? `<li class="m-more"><span class="m-n">+${prog.exercises.length - shown}</span><span class="m-ex">autre${prog.exercises.length - shown > 1 ? "s" : ""} exercice${prog.exercises.length - shown > 1 ? "s" : ""}</span></li>` : ""}</ol>
      `}
      <div class="m-cta">
        <button class="btn ${m.doneToday ? "btn-soft" : "btn-primary"} btn-lg grow" id="go">${I.play} ${m.doneToday ? "Mobilité · 15 min" : m.rest ? "Lancer la récup" : "Commencer"}</button>
        <a href="#/train" class="btn btn-soft btn-lg m-swap" aria-label="Changer de séance" title="Changer de séance">${I.swap}</a>
      </div>
    </section>

    ${musicHomeCard()}
    ${weekAdaptCard()}
    ${guideCard()}
    ${healthCard()}
    ${goalCard()}
    ${classicCard()}
    ${storyCard()}
    ${recoveryCard()}
    ${reviewCard(now)}
    ${socialCard()}
    <div class="quick mt-s">
      <button class="card quick-tile" id="free"><span class="qi">${I.bolt}</span><span class="qt"><b>Séance libre</b><small>Au feeling</small></span></button>
      <a class="card quick-tile" href="#/create"><span class="qi qi-blue">${I.plus}</span><span class="qt"><b>Créer</b><small>Sur mesure</small></span></a>
    </div>
    ${foodHomeCard()}

    <div class="section"><h2>${coachIcon("emb")}Ta semaine</h2><button id="edit-week">Modifier</button></div>
    <div class="card week-card">
      <div class="week">${week.map(d => {
        const real = d.program && d.program.id !== "mobility";
        const cls = d.done ? "done" : real ? (d.past ? "missed" : "planned") : d.program ? "mob" : "off";
        return `<button class="day ${cls} ${d.today ? "today" : ""}" data-d="${d.i}" aria-label="${d.label} ${d.num} : ${esc(d.done ? "fait" : d.program?.name || "repos")}" title="${esc(d.program?.name || "Repos")}">
          <span class="d">${d.today ? "Auj." : d.label}</span><span class="n tnum">${d.num}</span>
          <span class="dot">${d.done ? I.check : real ? esc(shortName(d.program)) : d.program ? "M" : I.moon}</span></button>`;
      }).join("")}</div>
      <div class="week-foot"><span class="small muted">${ws.count >= planned ? `<b class="ok">Semaine bouclée !</b> ${ws.count} séance${ws.count > 1 ? "s" : ""} au compteur.` : `<b>${ws.count}/${planned}</b> séance${planned > 1 ? "s" : ""} · plus que ${left} !`}</span>
        <span class="week-bar" aria-hidden="true"><i style="transform:scaleX(${Math.min(1, ws.count / planned)})"></i></span></div>
      ${programWhyHtml(now)}
    </div>

    ${has ? `<div class="section"><h2>Cette semaine</h2><a href="#/progress">Stats</a></div>
    <div class="hstats">
      <div class="card hs hs-red">${ring(Math.min(1, ws.count / planned), I.play, 52)}<div class="hs-v"><span data-count="${ws.count}">0</span><small>/${planned}</small></div><div class="hs-l">Séances</div></div>
      <div class="card hs hs-amber">${ring(Math.min(1, st / 7), I.flame, 52)}<div class="hs-v"><span data-count="${st}">0</span><small>${dayUnit()}</small></div><div class="hs-l">D'affilée</div></div>
      <div class="card hs hs-green">${ring(volPct, I.bolt, 52)}<div class="hs-v"><span data-count="${tons ? ws.volume / 1000 : ws.volume}" ${tons ? 'data-dec="1"' : ""}>0</span><small>${tons ? "t" : "kg"}</small></div><div class="hs-l">Volume</div></div>
    </div>` : `<div class="card home-empty mt">
      <span class="he-ic">${I.flame}</span>
      <div class="grow"><b>Allume ta première flamme</b><p>Termine ta première mission : ta série démarre et tes stats prennent vie ici.</p></div>
    </div>`}

    <a href="#/progress" class="card tap rank mt">
      ${ring(r.pct, r.level, 60)}
      <div class="grow"><div class="eyebrow">Rang · Niveau ${r.level}</div><div class="h3 rank-name">${r.rank.name}</div>
        <div class="bar mt-s"><i style="width:${Math.max(2, r.pct * 100)}%"></i></div>
        <div class="xs muted mt-s tnum">${fmtNum(r.xp)} XP${r.next ? ` · ${fmtNum(r.next.xp - r.xp)} avant « ${r.next.name} »` : " · rang maximum"}</div></div>
    </a>

    ${recentPRs.length ? `<div class="section"><h2>Derniers records</h2><a href="#/progress">Tout voir</a></div>
    <div class="card card-list prs">${recentPRs.map(x => `<div class="pr-row"><span class="pr-ic">${I.trophy}</span><span class="pr-name ellipsis">${esc(exName(x.id))}</span><span class="pr-val tnum">${x.set ? (x.set.weight ? x.set.weight + " kg × " : "") + x.set.reps : ""}</span><span class="delta p">PR</span></div>`).join("")}</div>` : ""}

    <figure class="quote"><span class="q-mark" aria-hidden="true">“</span><blockquote>${QUOTES[now.getDate() % QUOTES.length]}</blockquote></figure>`;

  $("#go").onclick = () => openProgram(m.doneToday ? getProgram("mobility") : m.program, launch);
  $("#free").onclick = () => startFree();
  bindFoodCard(view);
  bindMusicHome(view);
  bindRecoveryCard(view);
  bindGoalCard(view, route);
  bindClassicCard(view, route);
  bindHealthCard(view);
  bindStoryCard(view);
  bindGuideCard(view);
  // semaine adaptative : proposition acceptée (semaine mise à jour, séance allégée, rattrapage lancé) ou refusée
  bindWeekAdapt(view, (msg, start) => { if (msg) toast(msg); route(); if (start) dispatchEvent(new CustomEvent("greatness:start", { detail: start })); });
  checkStory(); // chapitre réussi depuis la dernière fois : fête et nouveau costume
  $("#soc-open")?.addEventListener("click", () => { progressTab = "friends"; location.hash = "#/progress"; });
  const wk = bindReviewCard(view);
  if (wk && !state.reviews?.[wk]?.hinted) {
    (state.reviews ||= {})[wk] = { ...state.reviews[wk], hinted: Date.now() }; save({ silent: true });
    setTimeout(() => { if (!document.querySelector(".sheet-wrap") && location.hash.replace(/^#\/?/, "") === "") mascot.say("Ton bilan de la semaine est prêt : ta note, tes points forts et quoi ajuster.", { action: { label: "Voir mon bilan", fn: () => openReview(wk) } }); }, 1800);
  }
  $("#resume")?.addEventListener("click", () => resumeLive(saved, route));
  $("#drop")?.addEventListener("click", async () => { if (await confirmSheet("Abandonner la séance en cours ?", "Les séries faites ne seront pas enregistrées.", "Abandonner", true)) { discardSaved(); route(); } });
  const daysOff = has ? (Date.now() - state.sessions[state.sessions.length - 1].date) / 864e5 : 0;
  if (daysOff >= 3) setTimeout(() => mascot.sleep?.(`Zzz… ${Math.floor(daysOff)} jours sans séance. Réveille-moi avec une mission !`), 1500);
  else waterNudge();
  $$(".day").forEach(d => d.onclick = () => editDay(+d.dataset.d));
  $("#edit-week").onclick = () => editDay((now.getDay() + 6) % 7);
  animateRings(view);
  countUp(view);
}

// Actus des amis non lues (dépassé au classement, duel, record…) : carte sur l'accueil
function socialCard() {
  const feed = (state.social?.feed || []).filter(e => !e.read);
  if (!feed.length) return "";
  const e = feed[0];
  return `<button class="card banner soc-card mt-s" id="soc-open"><span class="soc-ic" aria-hidden="true">${FEED_ICON[e.kind] || "⚔️"}</span>
    <div class="grow"><b>${feed.length > 1 ? `${feed.length} actus de tes amis` : "Du nouveau chez tes amis"}</b><div class="small muted soc-t">${esc(e.text)}</div></div>${I.chev}</button>`;
}
// Pastille du nombre d'actus non lues sur l'onglet « Moi »
function setSocialBadge(n = unreadCount()) {
  const a = $('.tabbar a[data-tab="me"]');
  if (!a) return;
  let b = a.querySelector(".tab-badge");
  if (!n) return void b?.remove();
  if (!b) { b = document.createElement("i"); b.className = "tab-badge"; a.appendChild(b); }
  b.textContent = n > 9 ? "9+" : n;
}
onSocial(n => setSocialBadge(n));
// Actus des amis : mises à jour à l'ouverture et au retour sur l'app (au plus toutes les 10 min)
let socialAt = 0;
async function socialTick() {
  if (!currentUser) return;
  // Apple Santé (compte en ligne, ou app iPhone même sans compte en ligne ; au plus toutes les 10 min) : nouvelles
  // mesures → la carte « Forme du jour » et la courbe de poids se mettent à jour
  syncHealth().then(r => { if (r?.changed && current === "home" && !isLive() && !document.querySelector(".sheet-wrap")) route(); });
  if (!isOnlineMode() || Date.now() - socialAt < 10 * 60e3) return;
  socialAt = Date.now();
  refreshPush();
  const ev = await syncSocial();
  if (!ev.length || isLive()) return;
  const top = ev.find(e => e.kind === "league" || e.kind === "inv" || e.kind === "over" || e.kind === "duel") || ev[0];
  if (top.kind === "league" && top.move > 0) setTimeout(() => mascot.react?.("party"), 600);
  toast(`${FEED_ICON[top.kind] || ""} ${top.text}`, 5000);
  if (current === "home" && !document.querySelector(".sheet-wrap")) route();
}

function shortName(p) {
  const map = { push: "P", pull: "T", legs: "J", push_b: "P", pull_b: "T", legs_b: "J", upper: "H", upper_b: "H", lower: "B", lower_b: "B", full_a: "F", full_b: "F", hiit: "C", cardio_rope: "C", mobility: "M", core: "A", arms: "Br", glutes: "Fe" };
  return map[p.id] || p.name[0].toUpperCase();
}

function editDay(i) {
  const plan = ensureWeekPlan();
  const days = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
  const sh = sheet(`<div class="eyebrow">Programme de la semaine</div><h2 class="h2" style="margin-top:4px">${days[i]}</h2>
    <div class="chips mt">${days.map((d, k) => `<button class="chip ${k === i ? "on" : ""}" data-k="${k}">${d.slice(0, 3)}</button>`).join("")}</div>
    <div class="mt">
      <div class="pick-item ${!plan[i] ? "sel" : ""}" data-p=""><div><div style="font-weight:600">Repos</div><div class="xs muted">Récupération complète</div></div><div class="add">${!plan[i] ? I.check : I.moon}</div></div>
      ${allPrograms().map(p => `<div class="pick-item ${plan[i] === p.id ? "sel" : ""}" data-p="${p.id}"><div><div style="font-weight:600">${esc(p.name)}</div><div class="xs muted">${esc(p.tag || "")}</div></div>
        <div class="add">${plan[i] === p.id ? I.check : I.plus}</div></div>`).join("")}
    </div>`);
  $$("[data-k]", sh.el).forEach(b => b.onclick = () => { sh.close(); setTimeout(() => editDay(+b.dataset.k), 230); });
  $$("[data-p]", sh.el).forEach(b => b.onclick = () => {
    if (b.dataset.p) plan[i] = b.dataset.p; else delete plan[i];
    save(); sh.close(); route();
    toast(`${days[i]} : ${b.dataset.p ? getProgram(b.dataset.p).name : "repos"}`);
  });
}

/* =========================================================
   Progrès
   ========================================================= */
let monthOffset = 0, progressTab = "me";
function progress() {
  // lien d'une notification « amis » : #/progress?t=friends
  if (params.t === "friends" || params.t === "me") { progressTab = params.t; params = {}; history.replaceState(null, "", "#/progress"); }
  const p = state.profile;
  const head = `<header class="me-head"><div class="grow"><div class="eyebrow">Moi</div><h1 class="h1 ellipsis">${esc(p.name)}</h1></div>${helpBtn(progressTab === "friends" ? "friends" : "progress")}${meAvatar(p.name)}</header>`;
  if (progressTab === "friends") {
    view.innerHTML = `${head}${progressSeg()}<div id="friends"></div>`;
    bindProgressSeg();
    return renderFriends($("#friends"));
  }
  const all = state.sessions;
  const totalVol = all.reduce((a, s) => a + s.volume, 0);
  const totalMin = Math.round(all.reduce((a, s) => a + s.durationSec, 0) / 60);
  const r = rankInfo(), st = streak();
  const weeks = Array.from({ length: 8 }, (_, i) => ({ ...weekStats(7 - i), i }));
  const maxW = Math.max(1, ...weeks.map(w => w.volume));
  const past = weeks.slice(0, 7).filter(w => w.volume);
  const avg = past.length ? past.reduce((a, w) => a + w.volume, 0) / past.length : 0;
  const cur = weeks[7];
  const lifts = Object.entries(state.lifts).filter(([id]) => EXERCISES[id]).sort((a, b) => (b[1].date || 0) - (a[1].date || 0));
  const got = BADGES.filter(b => state.badges?.[b.id]);
  const badges = [...got, ...BADGES.filter(b => !state.badges?.[b.id])];
  const hist = all.slice().reverse().slice(0, 60);
  const dec = n => n.toFixed(1).replace(".", ",").replace(",0", "");
  const vsAvg = avg && cur.volume ? Math.round((cur.volume / avg - 1) * 100) : null;

  view.innerHTML = `${head}
    ${progressSeg()}
    <section class="card me-hero mt">
      <div class="me-rank">${ring(r.pct, r.level, 64)}
        <div class="grow"><div class="eyebrow">Niveau ${r.level}</div><div class="h3 ellipsis">${esc(r.rank.name)}</div>
          <div class="bar"><i style="width:${Math.max(2, r.pct * 100)}%"></i></div>
          <div class="xs muted">${r.next ? `${fmtNum(r.next.xp - r.xp)} XP avant « ${esc(r.next.name)} »` : "Rang maximum atteint, respect."}</div></div></div>
      <div class="me-kpis">
        <div><b class="num">${all.length}</b><span>Séances</span></div>
        <div><b class="num">${totalVol >= 10000 ? dec(totalVol / 1000) + "<small>t</small>" : fmtNum(totalVol) + "<small>kg</small>"}</b><span>Volume</span></div>
        <div><b class="num">${totalMin >= 120 ? dec(totalMin / 60) + "<small>h</small>" : totalMin + "<small>min</small>"}</b><span>Temps</span></div>
        <div class="${st ? "hot" : ""}"><b class="num">${st}<small>${dayUnit()}</small></b><span>D'affilée</span></div>
      </div>
    </section>

    <div class="section"><h2>${coachIcon("emb")}Activité</h2></div>
    <div class="card cal-card">${calendar()}</div>
    ${reviewsHtml()}

    <div class="section"><h2>Volume par semaine</h2></div>
    <div class="card vol-card">
      <div class="row between"><div><div class="vol-big num">${fmtNum(cur.volume)}<small> kg</small></div><div class="xs muted">cette semaine</div></div>
        ${vsAvg != null ? `<span class="chip ${vsAvg >= 0 ? "green" : "amber"}">${vsAvg >= 0 ? "+" : ""}${vsAvg} % vs moyenne</span>` : `<span class="xs dim">${cur.volume ? "" : "Pas encore de séance"}</span>`}</div>
      <div class="vbars">${avg ? `<i class="avg" style="--y:${(avg / maxW).toFixed(3)}"><span>moy.</span></i>` : ""}${weeks.map((w, k) => `<div class="b ${w.i === 7 ? "cur" : ""}"><div class="col"><div class="f" style="height:${Math.max(3, (w.volume / maxW) * 100)}%;animation-delay:${k * 45}ms" title="${fmtNum(w.volume)} kg"></div></div>
        <span>${w.i === 7 ? "Auj." : "S-" + (7 - w.i)}</span></div>`).join("")}</div>
    </div>

    ${all.length ? `${cycleCardHtml()}${cycleReportHtml()}${loadCardHtml()}${balanceCardHtml()}` : ""}

    ${curvesHtml()}

    <div class="section"><h2>Mur des records</h2>${lifts.length ? `<button class="me-add" id="rec-all">Tout voir</button>` : ""}</div>
    ${lifts.length ? recordsWallHtml(liftRecords())
      : `<div class="card empty">${I.trophy}<b>Aucun record pour l'instant</b>Ils apparaîtront après ta première séance.</div>`}
    ${songsCardHtml()}

    <div class="section"><h2>Corps</h2><button class="me-add" id="body-add">${I.plus}Mesurer</button></div>
    ${bodyCard()}
    ${photosSection()}

    <div class="section"><h2>Succès</h2><span class="xs muted"><b class="tnum" style="color:var(--text)">${got.length}</b> / ${BADGES.length}</span></div>
    <div class="badges few" id="badges">${badges.map((b, i) => `<div class="badge-card ${state.badges?.[b.id] ? "on" : ""}" style="--i:${i}" title="${esc(b.desc)}"><span class="bi">${b.icon}</span><b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>`).join("")}</div>
    <button class="btn btn-ghost btn-sm btn-block mt-s more-btn" id="badges-more">Voir les ${BADGES.length} succès</button>

    <div class="section"><h2>Historique</h2>${all.length ? `<span class="xs muted">${all.length} séance${all.length > 1 ? "s" : ""}</span>` : ""}</div>
    ${hist.length ? `<div class="card card-list hist few" id="hist">${hist.map(sessRow).join("")}</div>
      ${hist.length > 8 ? `<button class="btn btn-ghost btn-sm btn-block mt-s more-btn" id="hist-more">Voir plus de séances</button>` : ""}`
      : `<div class="card empty">${I.clock}<b>Aucune séance pour l'instant</b>Ta première mission t'attend dans l'onglet Séances.</div>`}`;

  bindReviews(view);
  bindSongsCard(view);
  bindCurves(view);
  bindBalance(view);
  mountAnims(view);
  mountPhotos(view);
  animateRings(view);
  bindProgressSeg();
  $("#body-add").onclick = bodySheet;
  $("#rec-all")?.addEventListener("click", () => {
    const sh = sheet(`<h2 class="h2">Tous mes records</h2><p class="small muted" style="margin:6px 0 0">1RM estimé pour les charges, meilleure série sinon.</p>
      <div class="card card-list mt">${lifts.map(([id, l]) => recRow(id, l)).join("")}</div>`);
    $$("[data-ex]", sh.el).forEach(el => el.onclick = () => exerciseSheet(el.dataset.ex));
  });
  $("#mp").onclick = () => { monthOffset--; route(); };
  $("#mn").onclick = () => { if (monthOffset < 0) { monthOffset++; route(); } };
  $$("[data-ex]").forEach(el => el.onclick = () => exerciseSheet(el.dataset.ex));
  const more = (btn, box, on, off) => btn && (btn.onclick = () => { const few = box.classList.toggle("few"); btn.textContent = few ? off : on; });
  more($("#badges-more"), $("#badges"), "Réduire", `Voir les ${BADGES.length} succès`);
  more($("#hist-more"), $("#hist"), "Réduire", "Voir plus de séances");
  $$(".sess").forEach(el => el.onclick = e => { if (!e.target.closest("[data-del], [data-share]")) el.classList.toggle("open"); });
  $$("[data-share]").forEach(b => b.onclick = () => { const s = state.sessions.find(x => x.id === b.dataset.share); if (s) import("./sharecard.js").then(m => m.openShare(s)); });
  $$("[data-del]").forEach(b => b.onclick = async () => {
    if (!(await confirmSheet("Supprimer cette séance ?", "Elle sera retirée de ton historique.", "Supprimer", true))) return;
    state.sessions = state.sessions.filter(s => s.id !== b.dataset.del); tombstone("sessions", b.dataset.del); save(); route();
  });
}

// Pastille avec l'initiale (en-tête de l'onglet Moi)
const meAvatar = name => `<div class="avatar me-av" aria-hidden="true">${esc((name || "?").charAt(0).toUpperCase())}</div>`;
const durTxt = sec => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };

function recRow(id, l) {
  const ex = EXERCISES[id], load = ex.type === "load";
  const h = load ? exerciseHistory(id) : [];
  const gain = h.length >= 2 ? Math.round(Math.max(...h.map(x => x.e1rm)) - h[0].e1rm) : 0;
  return `<button class="rec" data-ex="${id}"><div class="grow"><b class="rec-n">${esc(ex.name)}</b><span class="ellipsis">${esc(ex.muscle || "")}</span></div>
    <div class="rec-v"><b class="num">${load ? `${Math.round(l.best)}<small> kg</small>` : `${l.bestReps}<small>${ex.type === "time" ? " s" : " reps"}</small>`}</b>${gain > 0 ? `<span class="up">+${gain} kg</span>` : ""}</div>${I.chev}</button>`;
}

function sessRow(s) {
  const d = new Date(s.date);
  return `<article class="sess" data-id="${s.id}">
    <div class="sess-top"><span class="sess-ic">${esc((s.name || "?").charAt(0).toUpperCase())}</span>
      <div class="grow"><b class="ellipsis">${esc(s.name)}</b><span class="ellipsis">${d.toLocaleDateString(LOC(), { weekday: "long", day: "numeric", month: "long" })}</span></div>
      <span class="chip green">+${s.xp} XP</span></div>
    <div class="sess-meta"><span>${I.clock}${durTxt(s.durationSec)}</span>${s.iv ? `<span>${esc(ivSummary(s).replace(/^[^·]+· /, ""))}</span>`
      : `<span>${fmtNum(s.volume)} kg</span><span>${s.sets.length} séries</span>`}${s.prs.length ? `<span class="pr">${I.trophy}${s.prs.length} PR</span>` : ""}</div>
    <div class="det">${s.note ? `<div class="note-line">${I.edit}<span>${esc(s.note)}</span></div>` : ""}${s.iv ? ivSets(s) : groupSets(s.sets)}<div class="row mt">${!s.iv && s.sets.length ? `<button class="btn btn-soft btn-sm" data-share="${s.id}">${I.share} Partager</button>` : ""}<button class="btn btn-danger btn-sm" data-del="${s.id}">${I.trash} Supprimer</button></div></div>
  </article>`;
}

// Onglet « Moi » : Stats, Amis & défis, Réglages
const progressSeg = (on = current === "profile" ? "settings" : progressTab) => `<div class="seg mt" id="ptabs">
  <button data-t="me" class="${on === "me" ? "on" : ""}">Stats</button><button data-t="friends" class="${on === "friends" ? "on" : ""}">Amis<span class="seg-x"> & défis</span>${unreadCount() && on !== "friends" ? `<i class="seg-dot" aria-label="Nouvelles actus"></i>` : ""}</button><button data-t="settings" class="${on === "settings" ? "on" : ""}">Réglages</button></div>`;
function bindProgressSeg() {
  $$("#ptabs button").forEach(b => b.onclick = () => {
    if (b.dataset.t === "settings") return void (location.hash = "#/profile");
    progressTab = b.dataset.t;
    if (current === "progress") route(); else location.hash = "#/progress";
  });
}

const BODY = [["weight", "Poids", "kg"], ["waist", "Tour de taille", "cm"], ["chest", "Poitrine", "cm"], ["arm", "Bras", "cm"], ["thigh", "Cuisse", "cm"]];
function bodyCard() {
  const b = state.body || [];
  if (!b.length) return `<div class="card empty">${I.edit}<b>Suis ta transformation</b>Note ton poids et tes mensurations : tu verras ton corps changer, pas seulement tes charges.</div>`;
  const last = b[b.length - 1], first = b[0];
  const diff = (k, u) => {
    if (last[k] == null || first[k] == null || b.length < 2) return "";
    const d = last[k] - first[k], txt = `${d > 0 ? "+" : d < 0 ? "−" : ""}${Math.abs(d).toFixed(1).replace(".0", "").replace(".", ",")} ${u}`;
    return `<span class="delta ${d <= 0 ? "n" : "p"}">${txt}</span>`;
  };
  const pts = b.filter(x => x.weight).map(x => ({ x: x.date, y: x.weight }));
  return `<div class="card body-card">
    <div class="body-kpis">${BODY.filter(([k]) => last[k] != null).slice(0, 3).map(([k, l, u]) => `<div><div class="num">${String(last[k]).replace(".", ",")}<small> ${u}</small></div><div class="xs muted ellipsis">${l}</div>${diff(k, u)}</div>`).join("")}</div>
    ${pts.length >= 2 ? `<div class="mt">${chart(pts, { unit: "kg", dec: 1 })}</div>` : ""}
    <div class="xs dim mt-s">Dernière mesure le ${new Date(last.date).toLocaleDateString(LOC(), { day: "numeric", month: "long" })} · ${b.length} mesure${b.length > 1 ? "s" : ""}</div></div>`;
}
function bodySheet() {
  const last = (state.body || []).slice(-1)[0] || { weight: state.profile.bodyweight };
  const sh = sheet(`<h2 class="h2">Mes mesures du jour</h2><p class="small muted" style="margin:6px 0 0">Remplis seulement ce que tu veux suivre.</p>
    <div class="grid2 body-form">${BODY.map(([k, l, u]) => `<label class="field"><span>${l} <i class="dim">(${u})</i></span><input class="input" id="b-${k}" type="number" inputmode="decimal" step="0.1" placeholder="${last[k] ?? ""}"/></label>`).join("")}</div>
    <div class="sheet-foot"><button class="btn btn-primary btn-lg btn-block" id="b-save">Enregistrer</button></div>`);
  $("#b-save", sh.el).onclick = () => {
    const e = { date: Date.now() };
    BODY.forEach(([k]) => { const v = parseFloat($(`#b-${k}`, sh.el).value.replace(",", ".")); if (v > 0) e[k] = v; });
    if (Object.keys(e).length < 2) return toast("Entre au moins une mesure.");
    state.body ||= []; state.body.push(e);
    if (e.weight) state.profile.bodyweight = e.weight;
    save(); sh.close(); route();
    const pique = e.weight && banterOn() ? quipOf(weightSituation(state.profile.goal, trendRate(weightTrend(state.body)))) : "";
    if (pique) toast(pique, 4500, { raw: true }); else toast("Mesures enregistrées ✓");
  };
}

// Fichier calendrier (.ics) : un événement répété chaque semaine pour chaque jour prévu.
function downloadIcs() {
  const plan = ensureWeekPlan(), p = state.profile;
  const [hh, mm] = (p.remindAt || "18:00").split(":").map(Number);
  const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  const pad = n => String(n).padStart(2, "0");
  const fmt = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const today = new Date();
  const events = Object.entries(plan).filter(([, id]) => id !== "mobility").map(([d, id]) => {
    const prog = getProgram(id);
    const start = new Date(today); start.setHours(hh, mm, 0, 0);
    start.setDate(start.getDate() + ((+d - ((today.getDay() + 6) % 7) + 7) % 7));
    const end = new Date(start.getTime() + estimateMinutes(prog) * 60000);
    return ["BEGIN:VEVENT", `UID:greatness-${d}-${id}@raykatsu.github.io`, `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[d]}`, `SUMMARY:💪 GREATNESS · ${tr(prog?.name || "Séance")}`, `DESCRIPTION:${tr("Ta mission t'attend !")} https://raykatsu.github.io/GREATNESS/`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${tr("Ta séance commence bientôt !")}`, `TRIGGER:-PT${p.remindBefore ?? 15}M`, "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  if (!events.length) return 0;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GREATNESS//FR", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  a.download = "greatness-seances.ics";
  a.click();
  return events.length;
}

function calendar() {
  const ref = new Date(); ref.setDate(1); ref.setMonth(ref.getMonth() + monthOffset);
  const y = ref.getFullYear(), mo = ref.getMonth();
  const first = (new Date(y, mo, 1).getDay() + 6) % 7;
  const n = new Date(y, mo + 1, 0).getDate();
  const done = new Set(state.sessions.filter(s => { const d = new Date(s.date); return d.getFullYear() === y && d.getMonth() === mo; }).map(s => new Date(s.date).getDate()));
  const today = new Date(), plan = state.weekPlan || {};
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="c out"></div>`);
  for (let d = 1; d <= n; d++) {
    const date = new Date(y, mo, d);
    const isToday = date.toDateString() === today.toDateString();
    const planned = !done.has(d) && date > today && plan[(date.getDay() + 6) % 7] != null;
    cells.push(`<div class="c${done.has(d) ? " on" : ""}${isToday ? " today" : ""}${planned ? " plan" : ""}"><span>${d}</span></div>`);
  }
  const st = streak();
  return `<div class="cal-head"><b class="h3">${ref.toLocaleDateString(LOC(), { month: "long", year: "numeric" })}</b>
      <div class="row" style="gap:2px"><button class="icon-btn plain" id="mp" aria-label="Mois précédent">${I.back}</button><button class="icon-btn plain" id="mn" aria-label="Mois suivant" ${monthOffset >= 0 ? "disabled" : ""}>${I.chev}</button></div></div>
    <div class="cal">${Array.from({ length: 7 }, (_, i) => `<div class="h">${new Date(2024, 0, 1 + i).toLocaleDateString(LOC(), { weekday: "narrow" })}</div>`).join("")}${cells.join("")}</div>
    <div class="cal-foot"><span><i class="lg on"></i>${done.size} jour${done.size > 1 ? "s" : ""} d'entraînement</span>${monthOffset === 0 ? `<span><i class="lg plan"></i>Prévu</span>` : ""}${monthOffset === 0 && st ? `<span class="hot">${I.flame}${st} j d'affilée</span>` : ""}</div>`;
}

// Séance d'intervalles : le travail par exercice (« Burpees : 8 × 20 s », « Pompes : 6 × 10 reps »)
function ivSets(s) {
  const by = new Map();
  for (const w of s.iv.work || []) { const k = w.exId, cur = by.get(k) || { n: 0, sec: 0, reps: 0 }; cur.n++; cur.sec += w.sec || 0; cur.reps += w.reps || 0; by.set(k, cur); }
  return `<div class="iv-det">${[...by].map(([id, v]) => `<div><span>${esc(EXERCISES[id]?.name || id)}</span><span class="tnum muted">${v.reps ? `${v.reps} reps` : `${v.n} × ${Math.round(v.sec / v.n)} s`}</span></div>`).join("")}</div>`;
}
function groupSets(sets) {
  const g = {};
  sets.forEach(s => (g[s.name] ||= []).push(s));
  return `<div class="sets-g">${Object.entries(g).map(([n, arr]) => `<div><b>${esc(exName(arr[0].exId) || n)}</b><div class="sets-p">${arr.map(s => `<span>${s.weight ? s.weight + "×" : ""}${s.reps}${s.rpe ? `<i>@${s.rpe}</i>` : ""}</span>`).join("")}</div></div>`).join("")}</div>`;
}

function exerciseSheet(id) {
  const ex = EXERCISES[id];
  const hist = exerciseHistory(id);
  const load = ex.type === "load";
  const pts = hist.map(h => ({ x: h.date, y: load ? h.e1rm : h.top.reps }));
  const unit = load ? "kg" : ex.type === "time" ? "s" : "reps";
  const marks = [];
  pts.reduce((m, p, i) => { if (p.y > m && i) marks.push(i); return Math.max(m, p.y); }, pts[0]?.y ?? 0);
  const best = load ? state.lifts[id]?.best : state.lifts[id]?.bestReps;
  const lvl = strengthLevel(id, best, { bw: +state.profile.bodyweight || 75, sex: state.profile.sex });
  const sh = sheet(`<div class="eyebrow">${esc(ex.muscle)}</div><h2 class="h2" style="margin-top:4px">${esc(ex.name)}</h2>
    <div class="grid2 mt">
      <div class="card stat"><div class="v">${load ? Math.round(state.lifts[id]?.best || 0) + "<small>kg</small>" : (state.lifts[id]?.bestReps || 0) + `<small>${unit}</small>`}</div><div class="l">${load ? "Meilleur 1RM estimé" : "Record"}</div></div>
      <div class="card stat"><div class="v">${hist.length}</div><div class="l">Séance${hist.length > 1 ? "s" : ""}</div></div>
    </div>
    ${lvl ? `<div class="card mt lvl-card"><div class="row between"><div><div class="eyebrow">Niveau de force</div><b class="h3">${esc(lvl.name)}</b></div>${lvl.ratio ? `<span class="chip">${lvl.ratio.toFixed(2).replace(".", ",")}× ton poids</span>` : ""}</div>
      <div class="lvl-steps">${["Débutant", "Novice", "Inter.", "Avancé", "Élite"].map((n, i) => `<span class="${i < lvl.level ? "done" : i === lvl.level ? "cur" : ""}">${n}</span>`).join("")}</div>
      <div class="xs muted">${lvl.next ? `${lvl.nextName} : ${lvl.reps ? `${lvl.next} reps` : `${lvl.next.toLocaleString(LOC())} kg au 1RM estimé`}. Repères indicatifs selon ton poids de corps.` : "Niveau élite : chapeau."}</div></div>` : ""}
    <div class="card mt"><div class="eyebrow" style="margin-bottom:10px">${load ? "1RM estimé" : ex.type === "time" ? "Meilleure série (s)" : "Meilleure série (reps)"}</div>${chart(pts, { unit, time: true, marks, trend: true })}</div>
    <div class="section"><h2>Technique</h2></div>
    <div class="cues" style="margin-top:0"><div class="grow">${ex.cues.map(c => `<div>${esc(c)}</div>`).join("")}</div>${demoBtn(id, "demo-tile")}</div>
    <div class="section"><h2>Dernières séances</h2></div>
    <div class="card card-list">${hist.slice().reverse().slice(0, 8).map(h => `<div class="ex-h"><span class="small">${new Date(h.date).toLocaleDateString(LOC(), { day: "numeric", month: "short" })}</span>
      <div class="sets-p">${h.sets.map(s => `<span>${s.weight ? s.weight + "×" : ""}${s.reps}</span>`).join("")}</div></div>`).join("") || `<div class="empty">Pas encore d'historique.</div>`}</div>`);
  mountAnims(sh.el);
}

// Pastilles d'icônes des Réglages (façon iOS)
const GOAL_ICON = { force: "🏋️", muscle: "💪", seche: "🔥", forme: "⚡" };
const SIC = {
  leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14.5c1.1 1.3 2.4 2 4 2s2.9-.7 4-2"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  scale: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M8.5 9.5a5 5 0 0 1 7 0L13 12"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  calplus: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
  dumbbell: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9H4zM17 9a4 4 0 0 1 0 6"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-1.4-1.2-1.6-1.2-2.8 0-1 .8-1.6 1.8-1.6H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10.5" cy="7.2" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>',
  half: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 0 0 0-17z" fill="currentColor"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  text: '<path d="M4 18 8.5 6h1L14 18M5.5 14h6.5M16 18l2.5-7h1L22 18M16.8 15.6h4.4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0"/>',
  notif: '<rect x="6" y="3" width="12" height="18" rx="3"/><path d="M10.5 17.5h3"/><circle cx="17.5" cy="5.5" r="2.5" fill="currentColor"/>',
  at: '<circle cx="12" cy="12" r="3.5"/><path d="M15.5 8.5v5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.3 6.7"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  out: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
  down: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  up: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/><path d="M5.5 12h3l1.5-3 2.5 6 1.5-3h4.5"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5z"/>',
  face: '<path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2M9 9.5v1.2M15 9.5v1.2M12 9.5v3.6h-1M9.4 15.6c1.6 1.3 3.6 1.3 5.2 0"/>',
  idea: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
  inbox: '<path d="M4 13.5 6.5 5h11l2.5 8.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 13.5h4.5l1 2h5l1-2H20"/>',
};
// noms des couleurs (lecteur d'écran)
const COLOR_NAMES = { rouge: "Rouge", bleu: "Bleu", violet: "Violet", vert: "Vert", orange: "Orange", rose: "Rose", jaune: "Jaune", cyan: "Cyan" };
const sic = (k, c) => `<span class="set-ic" style="--c:${c}">${k === "coach" ? coachIcon() : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SIC[k]}</svg>`}</span>`;

/* =========================================================
   Profil
   ========================================================= */
// Ce que le coach sait de toi : visible, modifiable, effaçable
function memorySheet() {
  const sh = sheet(`<h2 class="h2">Ce que le coach sait de toi</h2>
    <p class="muted small">Il s'en sert dans toutes ses réponses et ses séances. Dans le Coach, dis-lui simplement « retiens que… ».</p>
    <div id="mem-list" class="mem-list mt-s"></div>
    <label class="field"><span>Ajouter une info</span><input class="input" id="mem-in" maxlength="200" placeholder="Ex : épaule gauche fragile, pas de développé militaire"/></label>
    <button class="btn btn-primary btn-block mt-s" id="mem-add">${I.plus} Ajouter</button>`);
  const draw = () => {
    const list = state.memory || [];
    $("#mem-list", sh.el).innerHTML = list.length ? list.slice().reverse().map(m => `<div class="mem-row"><span class="grow">${esc(m.text)}<small class="xs muted">${m.src === "ai" ? "retenu par le coach" : "ajouté par toi"} · ${new Date(m.at).toLocaleDateString(LOC(), { day: "numeric", month: "short" })}</small></span>
      <button class="icon-btn plain" data-del="${m.id}" aria-label="Oublier">${I.trash}</button></div>`).join("") : `<div class="a-empty">${I.info}<b>Rien pour l'instant</b><span>Blessures, matériel, préférences, horaires : tout ce qui aide le coach à te connaître.</span></div>`;
    $$("[data-del]", sh.el).forEach(b => b.onclick = () => { removeMemory(state, b.dataset.del); save(); draw(); toast("Oublié"); });
  };
  $("#mem-add", sh.el).onclick = () => {
    const input = $("#mem-in", sh.el);
    if (addMemory(state, input.value, "user")) { input.value = ""; save(); draw(); toast("Retenu ✓"); } else input.focus();
  };
  draw();
}

// Sommaire des Réglages : un geste pour aller à une section
const SET_JUMP = [["toi", "Toi"], ["goal", "Objectif"], ["prog", "Programme"], ["coach", "Coach & sons"], ["look", "Apparence"], ["rem", "Rappels"], ["acc", "Compte"], ["data", "Données"], ["ai", "IA"]];
function profile() {
  const p = state.profile;
  const r = rankInfo();
  view.innerHTML = `
    <header class="me-head"><div class="grow"><div class="eyebrow">Moi</div><h1 class="h1 ellipsis">${esc(p.name)}</h1></div>${helpBtn("settings")}${meAvatar(p.name)}</header>
    ${progressSeg("settings")}
    <nav class="chips set-jump" aria-label="Sections des réglages">${SET_JUMP.map(([k, l]) => `<button class="chip" data-jump="set-${k}">${l}</button>`).join("")}</nav>
    <div id="coach-card" class="mt-s"></div>
    <div class="card rank me-id mt">${ring(r.pct, r.level, 56)}<div class="grow"><div class="eyebrow">Rang · niveau ${r.level}</div><div class="h3 ellipsis">${esc(r.rank.name)}</div><div class="xs muted">${fmtNum(r.xp)} XP · @${esc(currentUser)}</div></div></div>

    <h2 class="set-title" id="set-toi">Toi</h2>
    <div class="card card-list set-list">
      <label class="set-row">${sic("user", "#3b82f6")}<b class="grow">Prénom</b><input class="set-in" id="p-name" value="${esc(p.name)}" maxlength="30" autocomplete="given-name"/></label>
      <label class="set-row">${sic("scale", "#14b8a6")}<b class="grow">Poids de corps</b><span class="set-unit"><input class="set-in" id="p-bw" type="number" inputmode="decimal" value="${p.bodyweight}"/>kg</span></label>
    </div>

    <h2 class="set-title" id="set-goal">Objectif</h2>
    <div class="opts set-goals">${Object.entries(GOALS).map(([k, g]) => `<button class="opt ${p.goal === k ? "on" : ""}" data-goal="${k}"><i>${GOAL_ICON[k] || "🎯"}</i><b>${g.name}</b><span>${g.mainReps[0]}–${g.mainReps[1]} reps · repos ${g.mainRest >= 120 ? Math.round(g.mainRest / 60) + " min" : g.mainRest + " s"}</span></button>`).join("")}</div>

    <h2 class="set-title" id="set-prog">Mon programme</h2>
    <div class="card card-list set-list">
      <div class="set-row stack"><div class="set-lbl">${sic("cal", "#ef4444")}<b>Séances par semaine</b></div>
        <div class="seg" id="days">${[2, 3, 4, 5, 6].map(d => `<button data-v="${d}" class="${p.days === d ? "on" : ""}">${d}</button>`).join("")}</div></div>
      <div class="set-row stack"><div class="set-lbl">${sic("dumbbell", "#f59e0b")}<b>Matériel</b></div>
        <div class="seg" id="equip">${[["gym", "Salle"], ["db", "Haltères"], ["home", "Rien"]].map(([v, l]) => `<button data-v="${v}" class="${p.equipment === v ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <label class="toggle set-row">${sic("moon", "#6366f1")}<div class="grow"><b>Cycles de 7 semaines</b><span class="xs muted">Volume, force, pic, puis une semaine allégée, en boucle</span></div><input type="checkbox" id="p-deload" ${p.deload !== false ? "checked" : ""}/></label>
      <button class="set-row set-act" id="regen">${sic("refresh", "var(--red)")}<b class="grow">Régénérer mon programme</b>${I.chev}</button>
    </div>

    <h2 class="set-title" id="set-coach">Coach & sons</h2>
    <div class="card card-list set-list">
      <label class="toggle set-row">${sic("coach", "var(--red)")}<div class="grow"><b>Personnages</b><span class="xs muted">Ton coach animé se balade et te parle. Désactive pour une app sans personnage.</span></div><input type="checkbox" id="p-mascot" ${p.mascot !== false ? "checked" : ""}/></label>
      <label class="toggle set-row">${sic("mic", "#8b5cf6")}<div class="grow"><b>Consignes vocales</b><span class="xs muted">Le coach te parle pendant la séance</span></div><input type="checkbox" id="p-voice" ${p.voice ? "checked" : ""}/></label>
      <label class="toggle set-row">${sic("smile", "#f59e0b")}<div class="grow"><b>Coach taquin</b><span class="xs muted">Langage familier : il te charrie sur tes repas, ton repos, tes séances. Jamais sur ton corps.</span></div><input type="checkbox" id="p-banter" ${p.banter ? "checked" : ""}/></label>
      <label class="toggle set-row">${sic("leaf", "#22c55e")}<div class="grow"><b>Avis sur tes repas</b><span class="xs muted">Le coach commente ce que tu notes : ce qui est bien, à limiter, à éviter, ce qui manque.</span></div><input type="checkbox" id="p-plate" ${p.plateTips !== false ? "checked" : ""}/></label>
      <label class="toggle set-row">${sic("sound", "#ec4899")}<div class="grow"><b>Sons</b><span class="xs muted">Bips de repos, effets</span></div><input type="checkbox" id="p-sound" ${p.sound ? "checked" : ""}/></label>
      <button class="set-row set-act" id="p-memory">${sic("user", "#0ea5e9")}<div class="grow"><b>Ce que le coach sait de toi</b><span class="xs muted">${(state.memory || []).length ? `${state.memory.length} info${state.memory.length > 1 ? "s" : ""} retenue${state.memory.length > 1 ? "s" : ""}` : "Blessures, matériel, préférences…"}</span></div>${I.chev}</button>
      <button class="set-row set-act" id="p-nutri">${sic("scale", "#22c55e")}<div class="grow"><b>Objectifs nutrition</b><span class="xs muted">Calories, protéines, eau</span></div>${I.chev}</button>
    </div>

    <h2 class="set-title" id="set-look">Apparence</h2>
    <div class="card card-list set-list">
      <div class="set-row stack"><div class="set-lbl">${sic("palette", "#f97316")}<b>Couleur</b></div>
        <div class="swatches">${Object.entries(ACCENTS).map(([k, [c]]) => `<button class="swatch ${(p.accent || "rouge") === k ? "on" : ""}" data-accent="${k}" style="--c:${c}" aria-label="${COLOR_NAMES[k] || k}"></button>`).join("")}</div></div>
      <button class="set-row set-act" id="p-music">${sic("music", "#1db954")}<div class="grow"><b>Musique</b><span class="xs muted">Spotify, Deezer, Apple Music… : les couleurs de l'app suivent la pochette</span></div>${I.chev}</button>
      <div class="set-row stack"><div class="set-lbl">${sic("half", "#64748b")}<b>Fond</b></div>
        <div class="seg" id="mode">${Object.entries(MODES).map(([k, l]) => `<button data-v="${k}" class="${(p.mode || "dark") === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
      <div class="set-row stack"><div class="set-lbl">${sic("text", "#0ea5e9")}<b>Taille du texte</b></div>
        <div class="seg" id="zoom" style="--n:4"><button data-v="" class="${p.zoom ? "" : "on"}" aria-label="Automatique : comme l'iPhone">Auto</button>${ZOOMS.map((z, i) => `<button data-v="${z}" class="${p.zoom === z ? "on" : ""}">${["Normal", "Grand", "Très grand"][i]}</button>`).join("")}</div>
        <span class="xs muted">Auto : la taille du texte réglée sur ton iPhone</span></div>
      ${EN_READY ? `<div class="set-row stack" translate="no"><div class="set-lbl">${sic("globe", "#22c55e")}<b>Langue · Language</b></div>
        <div class="seg" id="lang"><button data-v="fr" lang="fr" class="${getLang() === "fr" ? "on" : ""}">Français</button><button data-v="en" lang="en" class="${getLang() === "en" ? "on" : ""}">English</button></div></div>` : ""}
    </div>
    <p class="set-note">Astuce : demande au coach « passe l'app en vert » ou « mode clair ».</p>

    <h2 class="set-title" id="set-rem">Rappels</h2>
    <div class="card card-list set-list">
      <label class="set-row">${sic("clock", "#3b82f6")}<b class="grow">Heure de la séance</b><input class="set-in" id="rem-time" type="time" value="${p.remindAt || "18:00"}"/></label>
      <label class="set-row">${sic("bell", "#f59e0b")}<b class="grow">Alerte</b><select class="set-in" id="rem-before">${[[0, "À l'heure"], [15, "15 min avant"], [30, "30 min avant"], [60, "1 h avant"]].map(([v, l]) => `<option value="${v}" ${(p.remindBefore ?? 15) == v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="toggle set-row">${sic("notif", "#ef4444")}<div class="grow"><b>Notifications</b><span class="xs muted" id="push-why">${esc(pushBlocker() || "Rappels les jours de séance, et défis de tes amis (duel, dépassé au classement)")}</span></div><input type="checkbox" id="p-push" ${pushBlocker() ? "disabled" : ""}/></label>
      <label class="toggle set-row">${sic("clock", "#ff9f0a")}<div class="grow"><b>Fin du repos écran verrouillé</b><span class="xs muted">Une notification « Repos terminé » si tu verrouilles le téléphone pendant un repos (avec les notifications activées)</span></div><input type="checkbox" id="p-restalert" ${p.restAlert !== false ? "checked" : ""}/></label>
      <button class="set-row set-act" id="rem-ics">${sic("calplus", "#22c55e")}<b class="grow">Ajouter à mon calendrier</b>${I.chev}</button>
    </div>
    <p class="set-note">Une notification avant chaque séance prévue, même app fermée. Ou ajoute-les à ton calendrier.</p>

    <div class="set-title row between" id="set-acc"><h2>Compte</h2><span class="chip ${isOnlineMode() ? "green" : ""}" id="sync">${syncLabel()}</span></div>
    <div class="card card-list set-list">
      <div class="set-row">${sic("at", "#64748b")}<div class="grow"><b>@${esc(currentUser)}</b><span class="xs muted">${isOnlineMode() ? "Compte en ligne : retrouve-le sur n'importe quel téléphone" : "Compte enregistré sur cet appareil"}</span></div></div>
      <label class="toggle set-row">${sic("lock", "#64748b")}<div class="grow"><b>Code à chaque ouverture</b><span class="xs muted">Sinon l'app reste ouverte 12 h après ta dernière utilisation</span></div><input type="checkbox" id="p-pinlock" ${p.pinLock ? "checked" : ""}/></label>
      <label class="toggle set-row hidden" id="bio-row">${sic("face", "#22c55e")}<div class="grow"><b>Déverrouiller avec <span class="bio-name">Face ID</span></b><span class="xs muted">À la place du code, sur ce téléphone. Rien ne quitte l'appareil.</span></div><input type="checkbox" id="p-bio" ${bioOf(currentUser) ? "checked" : ""}/></label>
      <button class="set-row set-act" id="acc-pin">${sic("key", "#f59e0b")}<b class="grow">Changer mon code</b>${I.chev}</button>
      <button class="set-row set-act" id="acc-lock">${sic("lock", "#3b82f6")}<b class="grow">Verrouiller / changer de compte</b>${I.chev}</button>
      <button class="set-row set-act danger" id="acc-forget">${sic("out", "var(--danger)")}<div class="grow"><b>Retirer ce compte de cet appareil</b><span class="xs muted">${isOnlineMode() ? "Le compte reste en ligne" : "Supprime le compte et ses données"}</span></div>${I.chev}</button>
      ${isOnlineMode() ? `<button class="set-row set-act danger" id="acc-delete">${sic("trash", "var(--danger)")}<div class="grow"><b>Supprimer définitivement mon compte</b><span class="xs muted">Efface le compte en ligne et toutes ses données</span></div>${I.chev}</button>` : ""}
    </div>

    <h2 class="set-title" id="set-data">Données</h2>
    <div class="card card-list set-list">
      <button class="set-row set-act" id="p-health">${sic("heart", "#ff375f")}<div class="grow"><b>Apple Santé</b><span class="xs muted">${state.health?.linked ? "Relié : sommeil, cœur, pas et poids" : "Sommeil, VFC, pas et poids dans ton bilan de forme"}</span></div>${I.chev}</button>
      <button class="set-row set-act" id="imp">${sic("up", "#3b82f6")}<div class="grow"><b>Importer depuis une autre app</b><span class="xs muted">Strong, Hevy, Fitbod, MyFitnessPal, sauvegarde</span></div>${I.chev}</button>
      <button class="set-row set-act" id="exp">${sic("down", "#22c55e")}<div class="grow"><b>Exporter mes données</b><span class="xs muted">Sauvegarde, séances et journal en CSV</span></div>${I.chev}</button>
    </div>
    <p class="set-note">${isOnlineMode() ? "Tes données sont synchronisées sur ton compte en ligne. Exporte-les quand tu veux pour en garder une copie." : "Tes données restent sur ce téléphone. Exporte-les de temps en temps pour garder une copie."}</p>

    <div class="set-title row between" id="set-ai"><h2>IA intelligente</h2><span class="chip" id="llm-chip"></span></div>
    <div class="card" id="llm-box"></div>

    <details class="card adv mt"><summary>IA Claude (facultatif, payant)</summary>
      <p class="small muted">Sans clé, ton coach fonctionne gratuitement et hors ligne. Avec une clé API Anthropic (payante à l'usage), Claude affine chaque série, fait le briefing, le débrief et répond librement.</p>
      <label class="toggle"><div><b>Activer Claude</b></div><input type="checkbox" id="p-ai" ${p.aiEnabled ? "checked" : ""}/></label>
      <label class="field"><span>Clé API</span><input class="input" id="p-key" type="password" placeholder="sk-ant-…" value="${esc(p.aiKey)}" autocomplete="off"/></label>
      <button class="btn btn-blue btn-sm mt" id="p-test">Tester la connexion</button>
    </details>

    <div class="card card-list set-list mt-l">
      <button class="set-row set-act" id="feedback">${sic("idea", "#f59e0b")}<div class="grow"><b>Une idée ? Un souci ?</b><span class="xs muted">Écris-nous directement depuis l'app</span></div>${I.chev}</button>
      <button class="set-row set-act hidden" id="inbox">${sic("inbox", "#8b5cf6")}<div class="grow"><b>Retours reçus</b><span class="xs muted">Messages des utilisateurs et plantages (administrateur)</span></div><span class="chip red hidden" id="inbox-n"></span>${I.chev}</button>
      <button class="set-row set-act" id="guide-open"><span class="set-ic" style="--c:#0ea5e9">${I.compass}</span><div class="grow"><b>Découvrir GREATNESS</b><span class="xs muted">Toutes les fonctions expliquées, avec un bouton pour les essayer</span></div>${I.chev}</button>
      <button class="set-row set-act" id="quiz-again"><span class="set-ic" style="--c:var(--accent)">${coachIcon()}</span><div class="grow"><b>Refaire le quiz de personnalisation</b><span class="xs muted">Objectif, niveau, durée, zones à cibler…</span></div>${I.chev}</button>
      <button class="set-row set-act" id="tour-again"><span class="set-ic" style="--c:var(--red)">${coachIcon()}</span><b class="grow">Revoir la visite guidée</b>${I.chev}</button>
      <button class="set-row set-act danger" id="reset">${sic("trash", "var(--danger)")}<b class="grow">Effacer mes séances et réglages</b>${I.chev}</button>
    </div>
    <p class="set-foot">${coachIcon()}GREATNESS · ton coach de poche · <a href="privacy.html" target="_blank" rel="noopener">Confidentialité</a></p>
    <p class="set-foot set-credit">${esc(ANAT_CREDIT)}</p>`;
  animateRings(view);
  bindProgressSeg();
  coachCard($("#coach-card"), { open: params.coach === "1" });
  $$("[data-jump]").forEach(b => b.onclick = () => document.getElementById(b.dataset.jump)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  $("#tour-again")?.addEventListener("click", () => { location.hash = "#/"; setTimeout(startTour, 500); });
  $("#quiz-again")?.addEventListener("click", () => onboarding(1, true));
  $("#guide-open")?.addEventListener("click", () => openGuide());

  $$("[data-goal]").forEach(b => b.onclick = () => { p.goal = b.dataset.goal; save(); route(); toast(`Objectif : ${GOALS[p.goal].name}. Reps et repos adaptés.`); mascot.react("happy"); });
  $$("#days button").forEach(b => b.onclick = () => { p.days = +b.dataset.v; save(); $$("#days button").forEach(x => x.classList.toggle("on", x === b)); });
  $$("#equip button").forEach(b => b.onclick = () => { p.equipment = b.dataset.v; save(); $$("#equip button").forEach(x => x.classList.toggle("on", x === b)); });
  $$("[data-accent]").forEach(b => b.onclick = () => {
    p.accent = b.dataset.accent; save(); applyAppearance(); $$("[data-accent]").forEach(x => x.classList.toggle("on", x === b));
    // les couleurs de la pochette passent devant : la couleur choisie revient quand la musique s'arrête, ou, si l'app
    // garde les couleurs du dernier morceau, quand on coupe les couleurs de la pochette
    if (musicTint() && !musicTint().neutral) toast(p.music?.keep === false ? "Couleur enregistrée : elle revient quand la musique s'arrête (Musique → Couleurs de la pochette)"
      : "Couleur enregistrée : elle revient quand tu coupes les couleurs de la pochette (Moi → Réglages → Musique)", 4000);
  });
  $$("#mode button").forEach(b => b.onclick = () => { p.mode = b.dataset.v; save(); applyAppearance(); $$("#mode button").forEach(x => x.classList.toggle("on", x === b)); });
  $$("#zoom button").forEach(b => b.onclick = () => { p.zoom = +b.dataset.v || null; save(); applyAppearance(); $$("#zoom button").forEach(x => x.classList.toggle("on", x === b)); });
  $("#p-deload").onchange = e => { p.deload = e.target.checked; save(); };
  const saveRem = () => { p.remindAt = $("#rem-time").value || "18:00"; p.remindBefore = +$("#rem-before").value; save(); };
  $("#rem-time").onchange = $("#rem-before").onchange = saveRem;
  pushEnabled().then(on => { const c = $("#p-push"); if (c) c.checked = on; });
  $("#p-push").onchange = async e => {
    const c = e.target; c.disabled = true;
    try {
      if (c.checked) { saveRem(); await enablePush(); markSeen("used:remind"); toast(`Notifications activées : rappel ${p.remindBefore ? p.remindBefore + " min avant" : "à"} ${p.remindAt} les jours de séance, et défis de tes amis.`, 4500); }
      else { await disablePush(); toast("Notifications désactivées."); }
    } catch (err) { c.checked = false; toast(err.message || "Impossible d'activer les notifications.", 5000); }
    c.disabled = false;
  };
  $("#rem-ics").onclick = () => {
    p.remindAt = $("#rem-time").value || "18:00"; p.remindBefore = +$("#rem-before").value; save();
    const n = downloadIcs();
    if (n) markSeen("used:remind");
    toast(n ? `${n} séance(s) par semaine ajoutée(s) : ouvre le fichier pour les mettre dans ton calendrier.` : "Aucune séance prévue dans ton programme.", 4500);
  };
  $("#regen").onclick = () => { state.weekPlan = generateWeekPlan(); save(); toast("Nouveau programme prêt"); mascot.say(`Programme de ${p.days} séances créé. Regarde l'accueil !`, { mood: "happy" }); };
  const bind = (id, fn) => $(id).addEventListener("change", e => { fn(e.target); save(); });
  bind("#p-name", t => (p.name = t.value.trim().slice(0, 30) || p.name));
  bind("#p-bw", t => (p.bodyweight = +t.value || 75));
  bind("#p-mascot", t => { setCharsOn(t.checked); applyChars(); toast(t.checked ? "Personnages affichés." : "Personnages masqués : l'app reste sobre."); });
  bind("#p-voice", t => { p.voice = t.checked; if (t.checked) speak("Consignes vocales activées."); });
  bind("#p-banter", t => { p.banter = t.checked; toast(t.checked ? quip("hello") : "Coach taquin coupé : retour au langage soutenu.", 3000, { raw: t.checked }); });
  bind("#p-plate", t => { p.plateTips = t.checked; toast(t.checked ? "Avis sur tes repas activé" : "Avis sur tes repas coupé"); });
  bind("#p-sound", t => (p.sound = t.checked));
  $("#p-memory").onclick = () => memorySheet();
  $("#p-nutri").onclick = () => openTargets();
  $("#p-music").onclick = () => openMusic();
  bind("#p-pinlock", t => (p.pinLock = t.checked));
  bind("#p-restalert", t => (p.restAlert = t.checked));
  bind("#p-ai", t => { p.aiEnabled = t.checked; });
  bind("#p-key", t => { p.aiKey = t.value.trim(); resetClient(); });
  $("#p-test").onclick = async () => {
    p.aiKey = $("#p-key").value.trim(); p.aiEnabled = true; $("#p-ai").checked = true; save(); resetClient();
    if (!p.aiKey) return toast("Ajoute d'abord ta clé.");
    toast("Connexion…");
    try { const t = await testKey(); toast("✓ " + t, 5000); } catch (err) { toast("Échec : " + (err.message || err), 5000); }
  };
  $("#p-health").onclick = () => openHealth();
  // import et export : chargés seulement quand on s'en sert
  $("#exp").onclick = () => import("./import-ui.js").then(m => m.openExport());
  $("#imp").onclick = () => import("./import-ui.js").then(m => m.openImport(() => route()));

  // Langue : gardée sur l'appareil et sur le compte (notifications envoyées dans la bonne langue), l'app se recharge
  $$("#lang button").forEach(b => b.onclick = () => { if (b.dataset.v === getLang()) return; p.lang = b.dataset.v; save(); setTimeout(() => setLang(b.dataset.v), 150); });
  // Compte
  bioName().then(name => {
    const row = $("#bio-row");
    if (!name || !row) return;
    row.classList.remove("hidden");
    row.querySelector(".bio-name").textContent = name;
    // la demande part dans le geste (sinon Safari la refuse)
    $("#p-bio").onchange = e => {
      const t = e.target;
      if (!t.checked) { setBio(currentUser, null); return toast(`${name} désactivé : ton code sera demandé.`); }
      bioEnroll(currentUser, p.name).then(b => { setBio(currentUser, b); toast(`${name} activé ✓`); })
        .catch(() => { t.checked = false; toast(`${name} n'a pas pu être activé.`); });
    };
  });
  $("#feedback").onclick = () => openFeedback("#/profile");
  isAdmin().then(ok => {
    const b = $("#inbox");
    if (!ok || !b) return;
    b.classList.remove("hidden");
    b.onclick = () => { openInbox(); $("#inbox-n")?.classList.add("hidden"); };
    unseenFeedback().then(n => { const c = $("#inbox-n"); if (c && n) { c.textContent = n; c.classList.remove("hidden"); } });
  });
  $("#acc-lock").onclick = () => { logout(); route(); };
  $("#acc-pin").onclick = () => pinSheet();
  $("#acc-delete")?.addEventListener("click", () => deleteSheet());
  $("#acc-forget").onclick = async () => {
    const online = isOnlineMode();
    if (!(await confirmSheet("Retirer ce compte ?", online ? "Il disparaîtra de ce téléphone mais restera en ligne : tu pourras te reconnecter avec ton pseudo et ton code." : "Le compte, ses séances et ses stats seront supprimés de ce téléphone. Irréversible.", "Retirer", true))) return;
    const u = currentUser;
    if (online) await push();
    logout(); forget(u); route();
  };
  // IA locale
  const drawLlm = () => {
    const box = $("#llm-box"), chip = $("#llm-chip");
    if (!box) return;
    const i = llm.info(), pr = llm.prefs();
    chip.textContent = !llm.supported() ? "Indisponible" : i.ready ? "Active" : i.status === "loading" ? `${Math.round(i.progress * 100)} %` : pr.enabled ? "Activée" : "Désactivée";
    chip.className = `chip ${i.ready ? "green" : ""}`;
    if (!llm.supported()) { box.innerHTML = `<p class="small muted" style="margin:0">Ce navigateur ne gère pas WebGPU, nécessaire pour faire tourner l'IA sur le téléphone. Essaie Chrome (Android, ordinateur) ou Safari à jour (iPhone).</p>`; return; }
    box.innerHTML = `<p class="small muted" style="margin:0 0 12px">Un modèle d'IA qui tourne sur ton téléphone : gratuit, privé, il marche même sans internet. Choisis sa taille :</p>
      <div class="models">${llm.MODELS.filter(llm.modelAllowed).map(m => `<button class="opt ${m.id === pr.model ? "on" : ""}" data-model="${m.id}"><b>${m.name}</b><span>${m.size} · ${m.note}</span></button>`).join("")}</div>
      ${i.status === "loading" ? `<div class="bar mt"><i style="width:${i.progress * 100}%"></i></div><p class="xs muted mt-s">${esc(i.progressText)}</p>` : ""}
      ${i.status === "error" ? `<p class="small mt-s" style="color:#ff7b88">${esc(i.error)}</p>` : ""}
      <div class="grid2 mt">${pr.enabled || i.ready ? `<button class="btn btn-soft btn-sm" id="llm-off">Désactiver</button><button class="btn btn-danger btn-sm" id="llm-del">Supprimer les fichiers</button>` : `<button class="btn btn-primary btn-sm" id="llm-on" style="grid-column:span 2">${I.sparkle} Activer l'IA</button>`}</div>`;
    $$("[data-model]", box).forEach(b => b.onclick = async () => {
      const was = llm.prefs().enabled;
      await llm.disable();
      if (was) llm.enable(b.dataset.model); else { localStorage.setItem("greatness.llm", JSON.stringify({ ...llm.prefs(), model: b.dataset.model })); drawLlm(); }
    });
    $("#llm-on", box)?.addEventListener("click", () => llm.enable(llm.prefs().model));
    $("#llm-off", box)?.addEventListener("click", () => llm.disable());
    $("#llm-del", box)?.addEventListener("click", async () => { await llm.disable({ removeFiles: true }); toast("Fichiers de l'IA supprimés"); });
  };
  const off = llm.onChange(() => (document.body.contains($("#llm-box")) ? drawLlm() : off()));
  drawLlm();
  $("#reset").onclick = async () => { if (await confirmSheet("Effacer mes données ?", "Les séances, records et réglages de ce compte seront effacés. Irréversible.", "Tout effacer", true)) resetAll(); };
}

/* =========================================================
   Première ouverture
   ========================================================= */
// Quiz d'accueil : les zones que l'athlète peut vouloir cibler (clés = groupes du générateur de séance).
const FOCUS_ZONES = [
  ["pecs", "Pecs", "🎽"], ["dos", "Dos", "🧗"], ["epaules", "Épaules", "🤸"], ["bras", "Bras", "💪"],
  ["abdos", "Abdos / gainage", "🧱"], ["jambes", "Jambes", "🦵"], ["fessiers", "Fessiers", "🍑"],
];
// Gênes fréquentes → écrites dans la mémoire du coach pour qu'il adapte ses consignes.
const INJURY_ZONES = ["Épaule", "Dos / lombaires", "Genou", "Poignet", "Coude", "Nuque", "Cheville / pied"];
const NIVEAUX = [
  ["debutant", "Débutant", "Moins de 6 mois, je découvre les mouvements", "🌱"],
  ["intermediaire", "Intermédiaire", "6 mois à 2 ans, je connais les bases", "🔥"],
  ["avance", "Avancé", "Plus de 2 ans, je m'entraîne dur", "🏆"],
];

const draft = {};
// step : l'étape du quiz. reseed : repart des choix actuels du profil (quand on refait le quiz).
function onboarding(step = 1, reseed = false) {
  const p = state.profile;
  document.body.classList.add("hide-tabs");
  if (step === 1 && (reseed || !draft._live)) Object.assign(draft, {
    name: p.name || "", sex: p.sex || "", age: p.age || "", height: p.height || "",
    goal: p.goal || "muscle", bodyweight: p.bodyweight || 75, experience: p.experience || "",
    equipment: p.equipment || "gym", days: p.days || 3, minutes: p.minutes || 45,
    focus: Array.isArray(p.focus) ? [...p.focus] : [], injuries: [], note: "", _live: true,
  });
  const total = 10;
  const steps = `<div class="onb-top"><div class="steps" role="progressbar" aria-label="Progression" aria-valuemin="1" aria-valuemax="${total}" aria-valuenow="${step}">${Array.from({ length: total }, (_, k) => `<i class="${k + 1 < step ? "on" : k + 1 === step ? "on cur" : ""}"></i>`).join("")}</div><span class="onb-count">Étape ${step} sur ${total}</span></div>`;
  view.className = "view";
  void view.offsetWidth;
  view.className = "view enter";
  if (step > 1) mascot.hideBubble(); // les cartes ne doivent pas être masquées par une bulle
  // avance automatique après un choix unique, avec un petit temps pour voir la sélection
  const advance = next => setTimeout(() => onboarding(next), 220);
  const markOne = (el, sel) => $$(sel).forEach(x => x.classList.toggle("on", x === el));
  const foot = (back, next, label = "Continuer") => `<div class="onb-foot ${back ? "grid2" : ""}">${back ? `<button class="btn btn-soft btn-lg" id="prev">Retour</button>` : ""}<button class="btn btn-primary btn-lg" id="next">${label}</button></div>`;

  if (step === 1) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <div class="onb-hero">${emblem(true)}
        <h1 class="h1 center">Ton coach t'attend.</h1>
        <p class="muted center onb-lead">Quelques questions pour te bâtir un programme sur mesure et des conseils qui te correspondent. Gratuit et hors ligne.</p></div>
      <label class="field onb-name"><span>Comment je t'appelle ?</span><input class="input" id="name" placeholder="Ton prénom" value="${esc(draft.name)}" maxlength="30" autocomplete="given-name"/></label>
      ${foot(false, 2)}</div>`;
    setTimeout(() => { if ($(".onb-name")) mascot.say("Salut ! Je suis ton nouveau coach. On fait connaissance ?", { mood: "happy" }); }, 900);
    $("#next").onclick = () => { const n = $("#name").value.trim(); if (!n) return toast("Il me faut ton prénom !"); draft.name = n; onboarding(2); };
    $("#name").onkeydown = e => { if (e.key === "Enter") $("#next").click(); };
  } else if (step === 2) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Enchanté, ${esc(draft.name)} !</h1>
      <p class="muted onb-lead">Pour estimer ton métabolisme et tes calories. Rien n'est partagé.</p>
      <div class="opts onb-goals" id="sex">${[["m", "Homme", "👨"], ["f", "Femme", "👩"], ["a", "Autre", "🧑"]].map(([v, l, e]) => `<button class="opt ${draft.sex === v ? "on" : ""}" data-v="${v}"><i>${e}</i><b>${l}</b></button>`).join("")}</div>
      ${foot(1, 3)}</div>`;
    $$("#sex .opt").forEach(b => b.onclick = () => { draft.sex = b.dataset.v; markOne(b, "#sex .opt"); advance(3); });
    $("#prev").onclick = () => onboarding(1);
    $("#next").onclick = () => onboarding(3);
  } else if (step === 3) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Tes mesures</h1>
      <p class="muted onb-lead">Pour calculer tes calories et suivre tes progrès. L'âge et la taille sont facultatifs.</p>
      <label class="field onb-bw"><span>Âge</span><span class="onb-unit"><input class="input" id="age" type="number" inputmode="numeric" placeholder="28" value="${esc(draft.age)}"/><i>ans</i></span></label>
      <label class="field onb-bw"><span>Taille</span><span class="onb-unit"><input class="input" id="ht" type="number" inputmode="numeric" placeholder="175" value="${esc(draft.height)}"/><i>cm</i></span></label>
      <label class="field onb-bw"><span>Poids de corps</span><span class="onb-unit"><input class="input" id="bw" type="number" inputmode="decimal" value="${draft.bodyweight}"/><i>kg</i></span></label>
      ${foot(2, 4)}</div>`;
    $("#prev").onclick = () => { draft.age = $("#age").value.trim(); draft.height = $("#ht").value.trim(); draft.bodyweight = +$("#bw").value || 75; onboarding(2); };
    $("#next").onclick = () => { draft.age = $("#age").value.trim(); draft.height = $("#ht").value.trim(); draft.bodyweight = +$("#bw").value || 75; onboarding(4); };
  } else if (step === 4) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Ton objectif ?</h1>
      <p class="muted onb-lead">J'adapte les répétitions, les repos et le programme.</p>
      <div class="opts onb-goals" id="goal">${Object.entries(GOALS).map(([k, g]) => `<button class="opt ${draft.goal === k ? "on" : ""}" data-v="${k}"><i>${GOAL_ICON[k] || "🎯"}</i><b>${g.name}</b><span>${{ force: "Soulever plus lourd", muscle: "Prendre du volume", seche: "Perdre du gras", forme: "Être en forme" }[k]}</span></button>`).join("")}</div>
      ${foot(3, 5)}</div>`;
    $$("#goal .opt").forEach(b => b.onclick = () => { draft.goal = b.dataset.v; markOne(b, "#goal .opt"); advance(5); });
    $("#prev").onclick = () => onboarding(3);
    $("#next").onclick = () => onboarding(5);
  } else if (step === 5) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Ton niveau ?</h1>
      <p class="muted onb-lead">Je règle l'intensité : plus de marge au début, plus de challenge quand tu progresses.</p>
      <div class="opts onb-list" id="exp">${NIVEAUX.map(([v, l, s, e]) => `<button class="opt ${draft.experience === v ? "on" : ""}" data-v="${v}"><i>${e}</i><div><b>${l}</b><span>${s}</span></div></button>`).join("")}</div>
      ${foot(4, 6)}</div>`;
    $$("#exp .opt").forEach(b => b.onclick = () => { draft.experience = b.dataset.v; markOne(b, "#exp .opt"); advance(6); });
    $("#prev").onclick = () => onboarding(4);
    $("#next").onclick = () => onboarding(6);
  } else if (step === 6) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Où t'entraînes-tu ?</h1>
      <p class="muted onb-lead">Je choisis les exercices possibles avec ton matériel.</p>
      <div class="opts onb-list" id="equip">${[["gym", "En salle", "Barres, machines, poulies", "🏋️"], ["db", "Haltères", "À la maison, avec des haltères", "🏠"], ["home", "Sans matériel", "Au poids du corps, partout", "🤸"]].map(([v, l, s, e]) => `<button class="opt ${draft.equipment === v ? "on" : ""}" data-v="${v}"><i>${e}</i><div><b>${l}</b><span>${s}</span></div></button>`).join("")}</div>
      ${foot(5, 7)}</div>`;
    $$("#equip .opt").forEach(b => b.onclick = () => { draft.equipment = b.dataset.v; markOne(b, "#equip .opt"); advance(7); });
    $("#prev").onclick = () => onboarding(5);
    $("#next").onclick = () => onboarding(7);
  } else if (step === 7) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Ton rythme</h1>
      <p class="muted onb-lead">Combien de séances par semaine, et combien de temps tu as.</p>
      <div class="onb-lbl">Séances par semaine</div>
      <div class="seg" id="days">${[2, 3, 4, 5, 6].map(d => `<button data-v="${d}" class="${draft.days === d ? "on" : ""}">${d}</button>`).join("")}</div>
      <div class="onb-lbl">Durée d'une séance</div>
      <div class="seg" id="mins">${[30, 45, 60, 75].map(m => `<button data-v="${m}" class="${draft.minutes === m ? "on" : ""}">${m} min</button>`).join("")}</div>
      ${foot(6, 8)}</div>`;
    $$("#days button").forEach(b => b.onclick = () => { draft.days = +b.dataset.v; markOne(b, "#days button"); });
    $$("#mins button").forEach(b => b.onclick = () => { draft.minutes = +b.dataset.v; markOne(b, "#mins button"); });
    $("#prev").onclick = () => onboarding(6);
    $("#next").onclick = () => onboarding(8);
  } else if (step === 8) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Des zones à privilégier ?</h1>
      <p class="muted onb-lead">Facultatif. Le coach les gardera en tête pour tes séances et tes conseils.</p>
      <div class="opts onb-chips" id="focus">${FOCUS_ZONES.map(([v, l, e]) => `<button class="opt ${draft.focus.includes(v) ? "on" : ""}" data-v="${v}"><i>${e}</i><b>${l}</b></button>`).join("")}</div>
      ${foot(7, 9)}</div>`;
    $$("#focus .opt").forEach(b => b.onclick = () => {
      const v = b.dataset.v, i = draft.focus.indexOf(v);
      if (i < 0) draft.focus.push(v); else draft.focus.splice(i, 1);
      b.classList.toggle("on", draft.focus.includes(v));
    });
    $("#prev").onclick = () => onboarding(7);
    $("#next").onclick = () => onboarding(9);
  } else if (step === 9) {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Des douleurs ou gênes ?</h1>
      <p class="muted onb-lead">Facultatif, mais important : le coach évitera de forcer dessus et proposera des alternatives.</p>
      <div class="opts onb-chips" id="inj">${INJURY_ZONES.map(z => `<button class="opt ${draft.injuries.includes(z) ? "on" : ""}" data-v="${z}"><b>${z}</b></button>`).join("")}</div>
      <label class="field onb-name"><span>Autre chose à me dire ?</span><input class="input" id="note" placeholder="Ex : je récupère mal, pas de sauts…" maxlength="120" value="${esc(draft.note)}"/></label>
      ${foot(8, 10, "Dernière étape")}</div>`;
    $$("#inj .opt").forEach(b => b.onclick = () => {
      const v = b.dataset.v, i = draft.injuries.indexOf(v);
      if (i < 0) draft.injuries.push(v); else draft.injuries.splice(i, 1);
      b.classList.toggle("on", draft.injuries.includes(v));
    });
    $("#prev").onclick = () => { draft.note = $("#note").value.trim(); onboarding(8); };
    $("#next").onclick = () => { draft.note = $("#note").value.trim(); onboarding(10); };
  } else {
    view.innerHTML = `<div class="onb onb-flow">${steps}
      <h1 class="h1 onb-h">Choisis ton coach</h1>
      <p class="muted onb-lead">Il t'accompagne à chaque séance et se déplace à sa façon. Tu pourras en changer quand tu veux dans Réglages.</p>
      <div id="onb-coach" class="onb-coach"></div>
      ${foot(9, null, "C'est parti")}</div>`;
    coachGallery($("#onb-coach"), { compact: true });
    $("#prev").onclick = () => onboarding(9);
    $("#next").onclick = () => {
      Object.assign(p, {
        name: draft.name, sex: draft.sex, age: draft.age, height: draft.height,
        goal: draft.goal, bodyweight: draft.bodyweight, experience: draft.experience,
        equipment: draft.equipment, days: draft.days, minutes: draft.minutes, focus: draft.focus,
        onboarded: true,
      });
      p.activity = draft.days >= 5 ? "high" : draft.days === 4 ? "mod" : "light";
      if (draft.focus.length) addMemory(state, "Zones à travailler en priorité : " + draft.focus.map(k => (FOCUS_ZONES.find(z => z[0] === k) || [])[1] || k).join(", "), "onb");
      draft.injuries.forEach(z => addMemory(state, "Prudence : gêne au niveau " + z.toLowerCase(), "onb"));
      if (draft.note) addMemory(state, draft.note, "onb");
      draft._live = false;
      state.weekPlan = generateWeekPlan();
      save();
      whoosh(0.3);
      if (location.hash && location.hash !== "#/") location.hash = "#/"; else route();
      setTimeout(() => { mascot.react("party"); if (!p.toured) startTour(); else mascot.say(`Programme prêt, ${p.name} ! Ta mission du jour t'attend.`, { mood: "party" }); }, 900);
    };
  }
}


const syncLabel = (st = syncStatus()) => ({ local: "Sur l'appareil", syncing: "Synchronisation…", synced: "Synchronisé ✓", offline: "Hors ligne", error: "Reconnexion nécessaire" }[st] || st);
onSyncStatus(st => { const c = $("#sync"); if (c) c.textContent = syncLabel(st); });
onRemoteUpdate(() => { if (!isLive() && !document.querySelector(".sheet-wrap")) route(); });

function pinSheet() {
  const sh = sheet(`<h2 class="h2">Changer mon code</h2>
    <label class="field"><span>Code actuel</span><input class="input" id="old" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password"/></label>
    <label class="field"><span>Nouveau code (4 à 6 chiffres)</span><input class="input" id="new" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"/></label>
    <label class="field"><span>Confirme le nouveau code</span><input class="input" id="new2" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6"/></label>
    <p class="err" id="err"></p><button class="btn btn-primary btn-block mt" id="ok">Enregistrer</button>`);
  $("#ok", sh.el).onclick = async () => {
    const o = $("#old", sh.el).value, n = $("#new", sh.el).value, n2 = $("#new2", sh.el).value;
    if (n !== n2) return ($("#err", sh.el).textContent = "Les deux nouveaux codes ne sont pas identiques.");
    try { await changePin(o, n); sh.close(); toast("Code modifié ✓"); } catch (e) { $("#err", sh.el).textContent = e.message; }
  };
}

// Suppression définitive du compte en ligne : le code est redemandé, puis tout est effacé
function deleteSheet() {
  const sh = sheet(`<h2 class="h2">Supprimer mon compte ?</h2>
    <p class="small muted">Ton compte <b>@${esc(currentUser)}</b> et tout ce qu'il contient seront effacés du serveur et de cet appareil : séances, records, journal, amis, ligue, mesures Apple Santé. C'est définitif. Pense à <b>exporter tes données</b> avant si tu veux les garder.</p>
    <label class="field"><span>Ton code pour confirmer</span><input class="input" id="del-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="current-password"/></label>
    <p class="err" id="err"></p><button class="btn btn-danger btn-block mt" id="del-ok">${I.trash} Supprimer définitivement</button>`);
  $("#del-ok", sh.el).onclick = async () => {
    const b = $("#del-ok", sh.el); b.disabled = true;
    try { await deleteAccount($("#del-pin", sh.el).value); sh.close(); toast("Compte supprimé. À bientôt !", 4000); route(); }
    catch (e) { $("#err", sh.el).textContent = e.message; b.disabled = false; }
  };
}

// Verrouille l'app si elle est restée en arrière-plan plus de 10 minutes.
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); touchSession(); return; }
  if (!currentUser || !hiddenAt || isLive()) return;
  // « Code à chaque ouverture » : verrou après 1 min ; sinon seulement après 12 h sans utiliser l'app
  const limit = state.profile.pinLock ? 60e3 : SESSION_MS;
  if (Date.now() - hiddenAt > limit) { logout(); document.querySelectorAll(".sheet-wrap").forEach(n => n.remove()); route(); }
  else { touchSession(); setTimeout(socialTick, 1500); }
});

/* =========================================================
   Démarrage
   ========================================================= */
$("#corner-orn").outerHTML = ringsSvg("corner-orn");
mascot.tip = () => idleTip(current);
mascot.onWhoosh = () => whoosh(0.12);
mascot.onTap = () => {
  const live = document.querySelector(".live .live-head");
  mascot.react(Math.random() < 0.5 ? "party" : "happy");
  if (live) return mascot.say("Concentre-toi, je surveille tes séries !");
  mascot.say(idleTip(current), current === "coach" ? {} : { action: { label: "Pose-moi une question", fn: () => (location.hash = "#/coach") } });
};
mascot.init();
route();
setTimeout(() => flushFeedback(), 6000); // retours écrits hors réseau
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
// app App Store : rappels de séance reprogrammés à chaque ouverture (le programme de la semaine a pu changer), et le
// widget « Séance du jour » mis à jour à l'ouverture et à chaque sortie de l'app
if (isNative()) {
  setTimeout(() => refreshPush(), 3000);
  const widget = () => { if (currentUser) try { nativeWidget(widgetData()); } catch { /* données incomplètes */ } };
  setTimeout(widget, 2500);
  document.addEventListener("visibilitychange", () => { if (document.hidden) widget(); });
}
