// Séance en direct : tableau des séries, ajustements temps réel, repos, fin de séance.
import { EXERCISES } from "./data.js";
import { getProgram } from "./store.js";
import { coachName } from "./chars/index.js";
import { state, save, rankInfo, recordLift, e1rm, currentUser } from "./store.js";
import { Session, fmtTarget, plates, schemeAt, progressionOf } from "./engine.js";
import { classicAfter, CLASSICS } from "./classics.js";
import { nativeRestLive, nativeWidget, isNative, nativeHeartRate, nativeSaveWorkout, nativeHealthWorkouts, onNativeRestAction } from "./native.js";
import { workoutKind, activeKcal, coveredBy } from "./workoutlog.js";
import { liveHr, hrStats } from "./heart.js";
import { widgetData } from "./widgetdata.js";
import { cycleInfo, isWorkout, todaysMission, adaptOf, warmupProgram } from "./planner.js";
import { ZONE_KEYS, ZONE_LABELS, likelyZone, rankAlternatives, swapWhy, EQUIP_ALLOWED, bioOf, techniqueFor } from "./kinesio.js";
import { openWhy } from "./kinesio-ui.js";
import { pickExercises, tipsHtml } from "./train.js";
import { restTip, quickAnswer, expressPlan, postTips } from "./advice.js";
import { defaultItem } from "./create.js";
import { checkBadges } from "./badges.js";
import { aiReady, aiAdjust, aiBrief, aiDebrief } from "./ai.js";
import { debrief, athleteContext, answer } from "./brain.js";
import { parseActions, streamText, applyAction, actionsGuide, resolveExercise } from "./aiact.js";
import * as llm from "./llm.js";
import { onlineReady, onlineChat } from "./online.js";
import { speak, stopSpeaking, beep, success, vibrate, ringPop, speechHooks } from "./fx.js";
import { Listener, voiceSupported } from "./voice.js";
import { openCam, camFor, summaryText, velText } from "./cam.js";
import { watchRest, unwatchRest } from "./resttimer.js";
import { openDuo, duoActive, duoAvailable, duoBarHtml, bindDuoBar, startDuo, stopDuo, finishDuo, PAIR } from "./duo.js";
import { mountAnims } from "./anim.js";
import { demoBtn } from "./demo.js";
import { goalAfterSession, goalTitle, fmtValue } from "./goals.js";
import { mascot } from "./mascot.js";
import { onMusic, nowPlaying, trackKey, spotifyLinked, spotifyPlay } from "./music.js";
import { warMoment, warRecord, warLink } from "./warsong.js";
import { warmupSets, needsWarmup } from "./warmup.js";
import { sessionMuscles, workedClass, topMuscles, HARD } from "./recap.js";
import { banterOn, quip, quipOf, endSituation, checkinSituation } from "./banter.js";
import { bodyMap } from "./anatomy.js";
import { musicBarHtml, bindMusicBar, soundtrackHtml } from "./music-ui.js";
import { $, $$, esc, md, I, coachIcon, fmtTime, fmtNum, sheet, toast, confirmSheet } from "./ui.js";
import { voiceLang, tr } from "./i18n.js";

let S = null, ui = null, tick = null, wakeLock = null, rest = null, showCues = false, onExit = null, justDone = -1;
const overlay = () => $("#overlay");

/* ---------- Mains libres ---------- */
let listener = null;
function toggleVoice() {
  if (listener?.active) { listener.stop(); listener = null; return render(); }
  if (!voiceSupported()) return toast("La reconnaissance vocale n'est pas disponible sur ce navigateur.", 3500);
  listener = new Listener({
    onHeard: text => toast(`🎙️ « ${text} »`, 2200),
    onState: st => { if (st === "denied") toast("Autorise le micro pour le mode mains libres.", 3500); $("#mic")?.classList.toggle("on", st === "on"); },
    onCommand: cmd => {
      if (!S) return;
      if (cmd.action === "stop") { listener?.stop(); listener = null; render(); return; }
      if (cmd.action === "go") return endRest(true);
      if (cmd.action === "ask") return askCoach({ q: cmd.q, voice: true }); // « Coach, … ? » : réponse lue à voix haute
      if (cmd.action === "undo") return $("#undo")?.click();
      if (cmd.action === "skip") return $("#skip")?.click();
      if (cmd.action === "log" && S.current) {
        if (rest) endRest(false);
        if (cmd.reps != null) ui.reps = cmd.reps;
        if (cmd.weight != null && S.current.type === "load") ui.weight = cmd.weight;
        if (cmd.rpe != null) ui.rpe = cmd.rpe;
        logSet(null);
      }
    },
  });
  speechHooks.start = () => listener?.pause();
  speechHooks.end = () => listener?.resume();
  listener.start();
  render();
  speak("Mode mains libres activé. Dis par exemple : huit reps, difficile. Ou pose une question : coach, combien de repos ?");
}
const stopVoice = () => { listener?.stop(); listener = null; speechHooks.start = speechHooks.end = null; };

const LIVE_KEY = () => `greatness.live.${currentUser}`;
// Sauvegarde continue : si le téléphone ferme l'app, la séance reprend où elle en était.
function persist() { try { if (S && currentUser) localStorage.setItem(LIVE_KEY(), JSON.stringify(S)); } catch { /* plein */ } }
function clearSaved() { try { localStorage.removeItem(LIVE_KEY()); } catch { /* rien */ } }
export function savedSession() {
  try {
    const d = JSON.parse(localStorage.getItem(LIVE_KEY()) || "null");
    return d && Date.now() - d.savedAt < 12 * 3600 * 1000 ? d : null;
  } catch { return null; }
}
export const discardSaved = clearSaved;

// Échauffement puis séance : la séance à enchaîner une fois l'échauffement fini.
let chain = null;
// Bande-son de la séance : chaque nouveau morceau écouté pendant la séance (music.js), 30 au plus ; chaque série
// retient le morceau qui passait (set.song : son rang dans la bande-son)
let offMusic = null;
function noteTrack(t) {
  if (rest && isNative() && trackKey(t?.playing ? t : null) !== liveSong) liveRest(); // un autre morceau pendant le repos
  if (!S || !t || !t.playing || t.src === "manual") return;
  S.music ||= [];
  if (trackKey(S.music.at(-1)) === trackKey(t) || S.music.length >= 30) return;
  S.music.push({ title: t.title, artist: t.artist, ...(t.art && !t.art.startsWith("data:") ? { art: t.art } : {}), src: t.src, at: Date.now() });
  persist();
}
const songNow = () => { const t = nowPlaying(), last = S?.music?.at(-1); return t?.playing && last && trackKey(last) === trackKey(t) ? S.music.length - 1 : -1; };
// Récap de fin de séance (recap.js) : les muscles travaillés éclairés sur la planche, puis sur le corps 3D qui tourne
// (chargé un peu après l'écran, sauf avec « réduire les animations » ou en économie de données) ; le toucher ouvre la vue
// 3D plein écran, à faire tourner
function recapHtml(mus) {
  const top = topMuscles(mus, 4), n = Object.keys(mus).length;
  if (!top.length) return "";
  return `<div class="section"><h2>Tes muscles du jour</h2><span class="xs dim">${n} ${n > 1 ? "muscles" : "muscle"}</span></div>
    <div class="card fin-body" id="fin-body">
      <button type="button" class="fb-stage" id="fb-3d" aria-label="Voir tes muscles du jour en 3D">${bodyMap({}, { cls: workedClass(mus), label: "Tes muscles du jour" })}<span class="fb-badge chip">${I.cube} 3D</span></button>
      <ul class="fb-top">${top.map(t => `<li><i class="fb-dot ${t.sets >= HARD ? "p" : "s"}" aria-hidden="true"></i><span class="grow ellipsis">${esc(t.name)}</span><span class="tnum muted">${String(t.sets).replace(".", ",")} ${t.sets > 1 ? "séries" : "série"}</span></li>`).join("")}</ul>
      <p class="xs muted fb-leg"><span><i class="fb-dot p"></i>Très sollicité</span><span><i class="fb-dot s"></i>Sollicité</span><span>Un muscle qui aide compte pour ½ série.</span></p>
    </div>`;
}
let recap3d = null;
function bindRecap(mus) {
  const stage = $("#fb-3d", overlay());
  if (!stage) return;
  const cls = workedClass(mus);
  stage.addEventListener("click", () => {
    recap3d?.spin(false);
    import("./body3d.js").then(m => m.openBody3D({ title: "Tes muscles du jour", cls, legend: [["--mus1", "Très sollicité"], ["--mus2", "Sollicité"]] }));
  });
  recap3d?.destroy(); recap3d = null;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData) return;
  setTimeout(() => {
    if (!stage.isConnected) return;
    import("./body3d.js").then(m => m.mountInline(stage, cls)).then(v => {
      if (!v) return;
      if (!stage.isConnected) { v.destroy(); return; }
      recap3d = v; stage.classList.add("on3d");
    }).catch(() => {}); // pas de WebGL : la planche reste
  }, 900);
}

// Séries d'échauffement (warmup.js) : avant la première série de travail, la montée en charge à cocher ; elles ne
// comptent pas dans la séance
function warmHtml(ex) {
  if (!S || ex.done.length || S.program.simple) return "";
  const plan = S.plan.map(e => ({ ...e, equip: EXERCISES[e.id]?.equip })), i = S.plan.indexOf(ex);
  if (!needsWarmup(plan[i], i, plan)) return "";
  const sets = warmupSets(ui.weight, { step: ex.step || 2.5, equip: plan[i].equip }), done = ex.warmDone || 0;
  if (!sets.length) return "";
  return `<div class="warm" id="warm"><div class="warm-h"><b>Échauffement</b><span class="xs muted">Ne compte pas dans ta séance</span></div>
    ${sets.map((s, k) => `<button class="set warm-set ${k < done ? "done" : ""}" data-warm="${k}" aria-pressed="${k < done}" aria-label="Échauffement ${k + 1} : ${String(s.weight).replace(".", ",")} kilos, ${s.reps} répétitions">
      <span class="i">É${k + 1}</span><span class="prev"></span><span class="val">${String(s.weight).replace(".", ",")}</span><span class="val">${s.reps}</span><span class="ok">${k < done ? TICK : ""}</span></button>`).join("")}</div>`;
}

// Ta chanson de guerre (warsong.js) : juste avant ta série la plus lourde ou un record en vue, une fois par séance
function warHtml(ex) {
  const war = state.profile.music?.war, best = state.lifts?.[ex?.id]?.best, set = { type: ex?.type, weight: ui.weight, reps: ui.reps, best };
  if (!war?.title || S.warDone || !ex || !warMoment(set)) return "";
  return `<div class="war-card" id="war"><span class="war-ic" aria-hidden="true">🔥</span><div class="grow m-txt">
    <b>${warRecord(set) ? "Record en vue : c'est le moment de ta chanson de guerre" : "Série lourde : c'est le moment de ta chanson de guerre"}</b>
    <span class="ellipsis" translate="no">${esc(war.title)}${war.artist ? ` — ${esc(war.artist)}` : ""}</span></div>
    <button class="btn btn-primary btn-sm" id="war-go">Lancer</button><button class="icon-btn plain sm" id="war-x" aria-label="Plus tard">${I.x}</button></div>`;
}
async function warGo() {
  const war = state.profile.music?.war;
  S.warDone = true;
  if (spotifyLinked()) {
    const r = await spotifyPlay(war.title, war.artist);
    if (r === "ok") { toast("Chanson de guerre lancée 🔥"); return render(); }
  }
  // sinon (ou Spotify fermé) : le morceau s'ouvre dans Spotify ou Apple Music
  const spotify = spotifyLinked() || nowPlaying()?.src === "spotify" || !!state.profile.music?.sfUser;
  window.open(warLink(war, spotify ? "spotify" : ""), "_blank", "noopener");
  render();
}
// L'intro d'un exercice, dite par le coach : la consigne, puis pourquoi cet exercice en une phrase (en mode taquin, avec
// une pique : « Pas choisi au hasard, hein : … »)
function sayIntro(intro, before = "") {
  if (!intro) return speak(before.trim(), { interrupt: true });
  speak(`${before}${intro.say}`, { interrupt: true });
  if (!intro.bio) return;
  const q = banterOn() ? quip("whyBio", { s: tr(intro.bio) }) : "";
  if (q) speak(q, { raw: true }); else speak(intro.bio);
}

export function startWithWarmup(warmupId, program, readiness, exit) {
  startLive(warmupProgram(program, warmupId) || getProgram(warmupId), readiness, exit);
  chain = { program, readiness };
}

// Ce que mon partenaire de duo voit de ma séance
let lastLogged = null;
function duoMine() {
  if (!S) return null;
  const ex = S.current, done = S.plan.reduce((a, e) => a + e.done.length, 0);
  return { ex: ex?.name || "", set: ex ? ex.done.length + 1 : 0, of: ex?.sets || 0, w: lastLogged?.w || 0, r: lastLogged?.r || 0, done, prs: S.prs.length,
    rest: rest ? Math.round(rest.end) : 0 };
}

export function startLive(program, readiness, exit) {
  chain = null;
  S = new Session(program, readiness, { deload: !program.free && (cycleInfo().deload || (isWorkout(program) && adaptOf().deload)), light: !program.free && isWorkout(program) && todaysMission().light });
  const rest = S.recoveryNote();
  begin(exit);
  const intro = S.intro();
  if (S.current) setTimeout(() => { if (S?.current) mascot.say(`${S.verdict.label} ! ${S.current.name} pour commencer.`, { mood: "happy" }); }, 900);
  // coach taquin : une pique sur le bilan de forme (nuit pourrie, courbatures, grosse énergie)
  const ck = banterOn() && readiness ? quipOf(checkinSituation(readiness)) : "";
  if (ck) setTimeout(() => { if (S) mascot.say(ck, { mood: "happy", raw: true }); }, 3400);
  else if (!S.current) setTimeout(() => mascot.say("Séance libre : ajoute ton premier exercice !", { mood: "happy" }), 900);
  sayIntro(intro, `${S.verdict.text} ${rest?.say || ""} `);
  if (aiReady() && S.current) {
    aiBrief(S).then(txt => {
      if (!txt || !S) return;
      S.push({ kind: "ai", title: "Briefing du coach", text: txt });
      render(); mascot.say(txt); speak(txt);
    }).catch(err => console.warn("brief", err));
  }
}

export function resumeLive(data, exit) {
  S = Session.restore(data);
  begin(exit);
  S.push({ kind: "info", title: "Séance reprise", text: "On reprend exactement où tu t'étais arrêté." });
  render();
  setTimeout(() => mascot.say("Te revoilà ! On reprend la séance.", { mood: "happy" }), 700);
}

function begin(exit) {
  onExit = exit;
  showCues = false;
  mounted = false; prevProg = 0; lastMsgKey = ""; lastIdx = -1;
  document.body.classList.add("hide-tabs");
  navigator.wakeLock?.request("screen").then(l => (wakeLock = l)).catch(() => {});
  // duo à distance : l'autre voit où j'en suis, et moi où il en est
  startDuo(duoMine);
  offMusic?.(); offMusic = onMusic(noteTrack); noteTrack(nowPlaying());
  // téléphone verrouillé pendant un repos : « Repos terminé » arrive en notification à la fin du repos
  // (hors de la page : traduit ici si l'app est en anglais)
  watchRest(() => rest && S?.current ? { end: rest.end, title: tr("Repos terminé : c'est reparti !"),
    body: tr(`${S.current.name} · série ${S.current.done.length + 1}${S.current.type === "load" ? ` · ${fmtKg(S.current.weight)} kg` : ""} × ${S.current.goal}${S.current.type === "time" ? " s" : ""}`) } : null);
  if (!S.log.length || S.log[0].title !== S.verdict.label) S.push({ kind: S.verdict.tone, title: S.verdict.label, text: S.verdict.text });
  resetInputs();
  render();
  mascot.setContext("live");
  clearInterval(tick);
  tick = setInterval(() => { const t = $("#elapsed"); if (t && S) t.textContent = fmtTime(S.elapsed); }, 1000);
  startHeart();
  bindRestActions();
}

// Fréquence cardiaque de la montre (Apple Watch → Apple Santé), app iPhone reliée à Santé : la dernière mesure dans
// l'en-tête, relue toutes les 15 s ; à la fin, la moyenne et le maximum de la séance (heart.js)
let hrTimer = 0, hrNow = 0;
const heartOn = () => isNative() && !!state.health?.native;
const hrHtml = () => `<span class="lh-hr" id="hr" ${hrNow ? "" : "hidden"}><span class="sep">·</span>${I.heart}<span class="sr-only">Fréquence cardiaque</span><b class="tnum">${hrNow || ""}</b></span>`;
function startHeart() {
  clearInterval(hrTimer); hrNow = 0;
  if (!heartOn()) return;
  const read = async () => {
    const v = liveHr(await nativeHeartRate(Date.now() - 3 * 60e3));
    if (!S) return;
    hrNow = v;
    const el = $("#hr");
    if (el) { el.hidden = !v; $("b", el).textContent = v || ""; }
  };
  read();
  hrTimer = setInterval(read, 15000);
}
// App iPhone reliée à Santé : la séance enregistrée dans Santé et l'app Forme (durée, énergie active estimée), sauf si
// ta montre l'a déjà fait ou si l'option est coupée (workoutlog.js)
async function healthSave(sum, program) {
  if (!heartOn() || state.health?.write === false || !sum.sets.length || sum.durationSec < 120) return;
  const from = sum.date, to = sum.date + sum.durationSec * 1000;
  await new Promise(r => setTimeout(r, 2500));
  const note = html => { const el = $("#fin-health", overlay()); if (el) { el.hidden = false; el.innerHTML = html; } };
  if (coveredBy(await nativeHealthWorkouts(from - 10 * 60e3, to + 10 * 60e3), from, to)) return note("<span>Ta montre a déjà enregistré cette séance dans Santé.</span>");
  const kind = workoutKind(program, sum), kcal = activeKcal({ minutes: sum.durationSec / 60, weight: state.profile.bodyweight, kind });
  const r = await nativeSaveWorkout({ id: sum.id, start: from, end: to, kcal, kind });
  if (!r?.ok) return;
  const s2 = state.sessions.find(x => x.id === sum.id);
  if (s2) { s2.health = { kcal }; save({ silent: true }); }
  note(`<span>Enregistrée dans Apple Santé :</span> <b class="tnum">${Math.round(sum.durationSec / 60)} min · ${kcal} kcal</b>`);
}
// Les dernières mesures arrivent parfois de la montre avec un peu de retard : relues aussi 20 s plus tard
async function heartAfter(sum) {
  if (!heartOn() || !sum.sets.length) return;
  const from = sum.date, to = sum.date + sum.durationSec * 1000 + 60e3;
  for (const wait of [1500, 20000]) {
    await new Promise(r => setTimeout(r, wait));
    const st = hrStats(await nativeHeartRate(from, to), from, to);
    if (!st) continue;
    const s2 = state.sessions.find(x => x.id === sum.id);
    if (s2) { s2.hr = { avg: st.avg, max: st.max }; save({ silent: true }); }
    const box = $("#fin-hr", overlay());
    if (box) {
      box.hidden = false;
      box.innerHTML = `<span class="fh-ic">${I.heart}</span><div class="grow"><b>Ton cœur pendant la séance</b><span class="small"><span>moyenne</span> <b class="tnum">${st.avg}</b> <span>· max</span> <b class="tnum">${st.max}</b> <span>bpm</span></span><span class="xs muted">Mesuré par ta montre (Apple Santé)</span></div>`;
    }
  }
}

function resetInputs() {
  const ex = S?.current;
  if (!ex) return;
  ui = { weight: ex.weight, reps: ex.goal, rpe: Math.round(ex.rpe), pain: false, painZone: null };
}

const unit = ex => (ex.type === "time" ? "s" : "");
const fmtSet = (s, ex) => (ex.type === "load" ? `${s.weight}×${s.reps}` : `${s.reps}${unit(ex)}`);
const fmtKg = w => String(w).replace(".", ",");
const target = ex => fmtTarget(ex).replace(/(\d)\.(\d)/g, "$1,$2");
// coche qui se dessine (pathLength = 1 : le tracé s'anime en CSS)
const TICK = `<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="m5 12.5 4.5 4.5L19 7.5"/></svg>`;
const RPE = [[6, "Facile", "4 reps ou plus en réserve"], [7, "Modéré", "Encore 3 reps en réserve"], [8, "Dur", "Encore 2 reps en réserve"], [9, "Très dur", "Une seule rep en réserve"], [10, "Échec", "Plus aucune rep possible"]];
const rpeHint = v => RPE.find(r => r[0] === v)?.[2] || "6 facile → 10 échec";

let mounted = false, prevProg = 0, lastMsgKey = "", lastIdx = -1;

function render() {
  if (!S) return;
  const ex = S.current;
  persist();
  if (!ex) return S.program.free ? renderFreeEmpty() : finish();
  const simple = S.program.simple;
  const note = state.exNotes?.[ex.id];
  const last = ex.last;
  const load = ex.type === "load";
  const total = Math.max(ex.sets, ex.done.length);
  const rows = Array.from({ length: total }, (_, i) => {
    const d = ex.done[i];
    const prev = last?.[i] ? fmtSet(last[i], ex) : "—";
    if (d) return `<div class="set done ${i === justDone ? "just" : ""}"><span class="i">${i + 1}</span><span class="prev">${prev}</span>
      ${load ? `<span class="val">${fmtKg(d.weight)}</span>` : ""}<span class="val">${d.reps}<small>${unit(ex)}</small>${simple ? "" : `<span class="rpe-b">@${d.rpe}</span>`}</span><span class="ok" role="img" aria-label="Série faite">${TICK}</span></div>`;
    const cur = i === ex.done.length, sc = schemeAt(ex, i); // programme célèbre : la prescription de chaque série
    return `<div class="set ${cur ? "cur" : "todo"}"><span class="i">${i + 1}</span><span class="prev">${prev}</span>
      ${load ? `<span class="val" ${cur ? 'id="v-weight"' : ""}>${fmtKg(cur ? ui.weight : sc ? sc.weight : ex.weight)}</span>` : ""}
      <span class="val" ${cur ? 'id="v-reps"' : ""}>${cur ? ui.reps : sc ? sc.reps : ex.goal}${!cur && sc?.amrap ? "+" : ""}<small>${unit(ex)}</small></span>
      ${cur ? `<button class="ok" id="row-log" aria-label="Valider la série ${i + 1}"></button>` : `<span class="ok"></span>`}</div>
      ${cur ? editor(ex, simple) : ""}`;
  }).join("");
  const msg = S.log[0];
  const msgKey = msg ? msg.title + msg.text : "";
  // pourquoi cette charge : avant la 1re série, la progression depuis la dernière séance ; ensuite, le dernier ajustement
  // (autorégulation), gardé tant qu'il n'est pas déjà le message du coach affiché plus bas
  const reason = ex.done.length ? ex.adjust : last && ex.why ? { move: ex.move, why: ex.why } : null;
  const freshMsg = msgKey !== lastMsgKey;
  lastMsgKey = msgKey;
  const scroller = $(".live", overlay());
  // même exercice : on garde la position de défilement ; nouvel exercice : retour en haut
  const keepScroll = scroller && !scroller.classList.contains("fin") && lastIdx === S.idx ? scroller.scrollTop : 0;
  lastIdx = S.idx;
  const tools = [
    `<button class="tool" id="add-set">${I.plus}<span>Série</span></button>`,
    `<button class="tool" id="ask">${I.sparkle}<span>Coach</span></button>`,
    `<button class="tool" id="swap">${I.swap}<span>Remplacer</span></button>`,
    `<button class="tool" id="skip">${I.skip}<span>Passer</span></button>`,
    camFor(ex) ? `<button class="tool" id="cam">${I.camera}<span>Caméra</span></button>` : "",
    ex.type !== "time" ? `<button class="tool" id="vid">${I.video}<span>Vidéo IA</span></button>` : "",
    duoAvailable() ? `<button class="tool ${duoActive() ? "on" : ""}" id="duo">${PAIR}<span>Duo</span></button>` : "",
    `<button class="tool" id="note">${I.edit}<span>Note</span></button>`,
    S.history.length ? `<button class="tool" id="undo">${I.undo}<span>Annuler</span></button>` : "",
  ].join("");
  overlay().innerHTML = `
  <div class="live ${mounted ? "" : "first"} ${rest ? "resting" : ""}"><div class="live-wrap">
    <header class="live-head">
      <div class="lh-row">
        <div class="lh-side"><button class="icon-btn plain" id="quit" aria-label="Terminer la séance">${I.x}</button></div>
        <div class="lh-mid"><div class="title ellipsis">${esc(S.program.name)}</div>
          <div class="lh-meta"><i class="lh-dot" aria-hidden="true"></i><span class="tnum" id="elapsed">${fmtTime(S.elapsed)}</span><span class="sep">·</span><span>${S.idx + 1}/${S.plan.length}</span>${hrHtml()}</div></div>
        <div class="lh-side end"><button class="icon-btn plain ${listener?.active ? "on" : ""}" id="mic" aria-label="Mains libres">${I.mic}</button>
        <button class="icon-btn plain" id="menu" aria-label="Options">${I.more}</button></div>
      </div>
      <div class="thread" role="progressbar" aria-label="Progression de la séance" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(S.progress * 100)}"><i id="thread" style="--p:${prevProg}"></i></div>
      <nav class="ex-tabs" id="tabs">${S.plan.map((e, i) => `<button class="ex-tab ${i === S.idx ? "cur" : e.status}" data-i="${i}" ${i === S.idx ? 'aria-current="step"' : ""}>
        <span class="k">${e.status === "done" ? I.check : i + 1}</span><span class="nm">${esc(e.name)}</span>${e.ss ? `<span class="ss">${esc(e.ss)}</span>` : ""}</button>`).join("")}
        <button class="ex-tab add" id="add-ex" aria-label="Ajouter un exercice">${I.plus}</button></nav>
    </header>
    <div id="duo-bar">${duoBarHtml()}</div>
    <div id="music-bar">${musicBarHtml()}</div>
    ${warHtml(ex)}

    <div class="ex-head">
      <div class="grow"><div class="eyebrow">${esc(ex.muscle)}${ex.ss ? ` · Superset ${esc(ex.ss)}` : ""}</div><h2>${esc(ex.name)}</h2></div>
      ${demoBtn(ex.id, "demo-live")}
      <button class="icon-btn cues-toggle ${showCues ? "sel" : ""}" id="cues-btn" aria-label="Technique" aria-expanded="${showCues}">${I.info}</button>
    </div>
    <div class="ex-chips"><span class="chip red">${I.flame}Objectif ${target(ex)}</span>${simple ? "" : `<span class="chip">Ressenti ${ex.rpe}</span>`}${ex.plateau ? `<span class="chip amber">Relance plateau</span>` : ""}</div>
    ${bioOf(ex.id, ex.whyBio) ? `<button class="ex-bio" id="ex-bio" aria-label="Pourquoi cet exercice ? ${esc(bioOf(ex.id, ex.whyBio))}">${I.info}<span>${esc(bioOf(ex.id, ex.whyBio))}</span></button>` : ""}
    ${showCues ? `<div class="cues"><ul class="grow">${ex.cues.map(c => `<li>${esc(c)}</li>`).join("")}</ul></div>` : ""}
    ${ex.suggest && !ex.done.length && EXERCISES[ex.suggest.id] ? `<div class="kin-suggest"><p class="small"><b>Suggestion du coach.</b> ${esc(ex.suggest.why)}</p>
      <div class="acts"><button class="btn btn-primary btn-sm" id="sg-yes">${I.swap} Remplacer</button><button class="btn btn-soft btn-sm" id="sg-no">Garder le mien</button></div></div>` : ""}
    <p class="ex-last">${I.clock}<span>${last ? `Dernière fois : <b>${last.map(s => fmtSet(s, ex)).join(" · ")}</b>` : "Première fois : je calibre dès la première série."}</span></p>
    ${!simple && reason?.why && reason.why !== msg?.text ? `<p class="ex-why mv-${reason.move || "same"}"><i aria-hidden="true">${reason.move === "up" ? "↑" : reason.move === "down" ? "↓" : "→"}</i><span>${esc(reason.why)}</span></p>` : ""}
    ${note ? `<button class="note-line" id="note-show">${I.edit}<span>${esc(note)}</span></button>` : ""}

    <div class="sets ${load ? "" : "noload"}">
      <div class="sets-h"><span>Série</span><span>Avant</span>${load ? "<span>Kg</span>" : ""}<span>${ex.type === "time" ? "Sec" : "Reps"}</span><span></span></div>
      ${load ? warmHtml(ex) : ""}
      ${rows}
    </div>

    <div class="tools scroll-x">${tools}</div>

    ${msg ? `<div class="coach-line ${msg.kind} ${freshMsg ? "new" : ""}"><div class="av">${coachIcon()}</div><div class="grow"><b>${esc(msg.title)}</b><p>${esc(msg.text)}</p>
      ${msg.swap && EXERCISES[msg.swap] ? `<button class="btn btn-soft btn-sm mt-s" id="add-alt">${I.plus} Ajouter ${esc(EXERCISES[msg.swap].name)}</button>` : ""}</div></div>` : ""}
  </div></div>
  <div class="dock"><div class="dock-in" id="dock"></div></div>`;
  mounted = true;
  justDone = -1;
  const sc = $(".live", overlay());
  if (keepScroll) sc.scrollTop = keepScroll;
  // la barre de progression glisse de l'ancienne valeur à la nouvelle
  const th = $("#thread"), p = S.progress;
  if (th && p !== prevProg) requestAnimationFrame(() => th.style.setProperty("--p", p));
  prevProg = p;
  renderDock();
  bind(ex);
  bindMusicBar($("#music-bar", overlay()));
  $("#war-go", overlay())?.addEventListener("click", warGo);
  $("#war-x", overlay())?.addEventListener("click", () => { S.warDone = true; render(); });
  // une série d'échauffement cochée (ou décochée) : celles d'avant aussi
  $$("[data-warm]", overlay()).forEach(b => b.onclick = () => { const k = +b.dataset.warm, ex = S.current; ex.warmDone = (ex.warmDone || 0) > k ? k : k + 1; vibrate(10); render(); });
  const tabs = $("#tabs"), cur = $(`.ex-tab[data-i="${S.idx}"]`);
  if (tabs && cur) tabs.scrollLeft = cur.offsetLeft - (tabs.clientWidth - cur.offsetWidth) / 2;
}

function editor(ex, simple) {
  const stepper = (key, val, label, step) => `<div class="stepper"><button class="st-btn" data-s="${key}" data-d="${-step}" aria-label="Moins ${step}">${I.minus}</button>
    <div class="mid" id="m-${key}"><input id="in-${key}" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${fmtKg(val)}" aria-label="${label}"/><small>${label}</small></div>
    <button class="st-btn" data-s="${key}" data-d="${step}" aria-label="Plus ${step}">${I.plus}</button></div>`;
  const repStep = ex.type === "time" ? 5 : 1;
  return `<div class="editor">
    <div class="steppers ${ex.type === "load" ? "" : "one"}">
      ${ex.type === "load" ? stepper("weight", ui.weight, "Kg", ex.step) : ""}
      ${stepper("reps", ui.reps, ex.type === "time" ? "Secondes" : "Répétitions", repStep)}
    </div>
    ${EXERCISES[ex.id]?.equip === "bar" && ex.type === "load" ? `<button class="plates" id="plates">${platesText(ui.weight)}</button>` : ""}
    ${simple ? "" : `<div class="rpe-lab"><span>Ressenti</span><span class="dim" id="rpe-hint">${rpeHint(ui.rpe)}</span></div>
    <div class="rpe" role="radiogroup" aria-label="Ressenti">${RPE.map(([v, l]) => `<button data-rpe="${v}" role="radio" aria-checked="${ui.rpe === v}" class="${ui.rpe === v ? "on" : ""}">${v}<small>${l}</small></button>`).join("")}</div>
    <label class="toggle pain"><div><b>Douleur articulaire</b><span class="xs dim">Le coach arrête et ménage la zone</span></div><input type="checkbox" id="pain" ${ui.pain ? "checked" : ""}/></label>
    <div class="pain-zones" id="pain-zones" role="radiogroup" aria-label="Où as-tu mal ?" ${ui.pain ? "" : "hidden"}>${zoneChips(ui.painZone)}</div>`}
  </div>`;
}

// Les zones d'une gêne (une touche), la plus probable pour l'exercice présélectionnée
const zoneChips = sel => ZONE_KEYS.map(z => `<button class="chip ${z === sel ? "red" : ""}" data-zone="${z}" role="radio" aria-checked="${z === sel}">${ZONE_LABELS[z]}</button>`).join("");

function platesText(w) {
  const p = plates(w);
  if (w < 20) return "Moins lourd qu'une barre olympique (20 kg)";
  return `<b>Par côté</b> ${p.side.length ? p.side.map(x => String(x).replace(".", ",")).join(" + ") : "rien"}${p.rest > 0 ? ` <span class="dim">(+${String(p.rest).replace(".", ",")} kg à arrondir)</span>` : ""} <span class="dim">· barre 20&nbsp;kg</span>`;
}

function renderFreeEmpty() {
  overlay().innerHTML = `
  <div class="live ${mounted ? "" : "first"}"><div class="live-wrap">
    <header class="live-head"><div class="lh-row">
      <div class="lh-side"><button class="icon-btn plain" id="quit" aria-label="Terminer la séance">${I.x}</button></div>
      <div class="lh-mid"><div class="title ellipsis">${esc(S.program.name)}</div><div class="lh-meta"><i class="lh-dot" aria-hidden="true"></i><span class="tnum" id="elapsed">${fmtTime(S.elapsed)}</span>${hrHtml()}</div></div>
      <div class="lh-side end"><button class="icon-btn plain" id="menu" aria-label="Options">${I.more}</button></div></div></header>
    <div class="free-empty stagger">
      <div class="empty">${coachIcon()}<b>${S.plan.length ? "Et maintenant ?" : "Séance libre"}</b><span>Ajoute les exercices au fur et à mesure, le coach ajuste tout en direct.</span></div>
      <button class="btn btn-primary btn-lg btn-block" id="free-add">${I.plus} Ajouter un exercice</button>
      ${S.plan.length ? `<div class="eyebrow free-done-h">Déjà fait</div><div class="card card-list">${S.plan.map(e => `<div class="cmp"><span class="ellipsis">${esc(e.name)}</span><span class="small muted">${e.done.length} série${e.done.length > 1 ? "s" : ""}</span><span class="delta p">${I.check}</span></div>`).join("")}</div>` : ""}
    </div>
  </div></div>
  <div class="dock"><div class="dock-in">${S.totalDone ? `<button class="btn btn-soft btn-lg btn-block" id="free-end">${I.check} Terminer la séance</button>` : ""}</div></div>`;
  mounted = true;
  $("#quit").onclick = quit; $("#menu").onclick = menu;
  $("#free-add").onclick = addExercise;
  $("#free-end")?.addEventListener("click", finish);
}

function addExercise() {
  pickExercises(ids => {
    if (!ids.length) return;
    ids.forEach(id => S.addExercise(defaultItem(id)));
    S.idx = S.plan.length - ids.length;
    resetInputs(); render();
    sayIntro(S.intro());
  });
}

function renderDock() {
  const dock = $("#dock");
  if (!dock || !S || !S.current) return;
  const ex = S.current;
  $(".live", overlay())?.classList.toggle("resting", !!rest);
  if (rest) {
    const nx = S.current;
    dock.innerHTML = `<div class="rest" id="rest" role="timer" aria-label="Repos">
      <div class="rest-bar"><i id="rest-fill"></i></div>
      <div class="rest-top">
        <div class="rest-time"><small>Repos</small><span class="t tnum" id="rest-t">${fmtTime(Math.max(0, Math.ceil((rest.end - Date.now()) / 1000)))}</span></div>
        <div class="nx"><small>Ensuite</small><b class="ellipsis">${esc(nx.name)}</b><span class="ellipsis">Série ${nx.done.length + 1} · ${target(nx)}</span></div>
      </div>
      ${rest.tip ? `<p class="rest-tip">${I.sparkle}<span>${esc(rest.tip)}</span></p>` : ""}
      <div class="ctr"><button data-r="-15" aria-label="Moins 15 secondes">−15 s</button><button data-r="15" aria-label="Plus 15 secondes">+15 s</button>
        <button class="go" id="rest-skip">${I.play}<span>Go</span></button></div></div>`;
    $$("[data-r]", dock).forEach(b => b.onclick = () => { shiftRest(+b.dataset.r); vibrate(6); });
    $("#rest-skip", dock).onclick = () => endRest(true);
    paintRest(true);
  } else {
    dock.innerHTML = `<button class="btn btn-primary btn-lg btn-block log-btn" id="log">${I.check}<span>Valider la série ${ex.done.length + 1}/${Math.max(ex.sets, ex.done.length + 1)}</span></button>`;
    $("#log", dock).onclick = logSet;
  }
}

// Appui long sur un bouton : l'action se répète de plus en plus vite.
function holdRepeat(btn, fn) {
  let t = null, n = 0;
  const stop = () => { clearTimeout(t); t = null; btn.classList.remove("held"); };
  btn.addEventListener("pointerdown", e => {
    if (e.button > 0) return;
    e.preventDefault();
    n = 0; fn(false); btn.classList.add("held");
    const rep = () => { n++; fn(true); t = setTimeout(rep, n < 5 ? 120 : n < 15 ? 70 : 40); };
    clearTimeout(t); t = setTimeout(rep, 420);
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach(ev => btn.addEventListener(ev, stop));
  btn.addEventListener("contextmenu", e => e.preventDefault());
  btn.addEventListener("click", e => { if (e.detail === 0) fn(false); }); // clavier
}

const bump = (el, up) => el?.animate?.([{ transform: `scale(${up ? 1.1 : 0.92})` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,.9,.3,1.2)" });

function bind(ex) {
  $("#quit").onclick = quit;
  $("#menu").onclick = menu;
  $("#mic").onclick = toggleVoice;
  $("#cues-btn").onclick = () => { showCues = !showCues; render(); };
  mountAnims(overlay());
  $("#vid")?.addEventListener("click", () => import("./videocoach.js").then(m => m.openVideoCoach(ex)));
  $("#duo")?.addEventListener("click", () => openDuo(() => { startDuo(duoMine); render(); }));
  bindDuoBar($("#duo-bar"));
  $("#cam")?.addEventListener("click", () => openCam(ex, { goal: ex.type === "time" ? ex.goal : 0, onDone: (n, form) => {
    ui.reps = n; const inp = $("#in-reps"); if (inp) inp.value = n; const c = $("#v-reps"); if (c) c.firstChild.nodeValue = n;
    // ressenti estimé d'après la perte de vitesse : proposé, modifiable
    const est = form?.vbt?.rpe, rpe = est ? Math.max(6, Math.min(10, Math.round(est))) : null;
    if (rpe && !S.program.simple) {
      ui.rpe = rpe;
      $$("[data-rpe]").forEach(x => { const on = +x.dataset.rpe === rpe; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
      const h = $("#rpe-hint"); if (h) h.textContent = rpeHint(rpe);
    }
    const q = [summaryText(form), velText(form?.vbt), rpe ? `ressenti ${rpe} proposé` : ""].filter(Boolean).join(" · ");
    toast(ex.type === "time" ? `${n} s ${q ? `· ${q.replace(/^\d+ s tenues · /, "")}` : "mesurées"} : valide la série.` : `${n} reps comptées${q ? ` · ${q}` : ""}. Valide la série.`, q ? 5200 : 3000);
    if (form?.tip && form.score != null && form.score < 80) setTimeout(() => mascot.say(form.tip, { mood: "alert" }), 600);
  } }));
  $$(".ex-tab").forEach(b => b.onclick = () => {
    const i = +b.dataset.i;
    if (i === S.idx) return;
    if (!S.jump(i)) return toast("Exercice déjà terminé.");
    resetInputs(); render();
    sayIntro(S.intro());
  });
  const setVal = (k, v) => {
    ui[k] = v;
    const inp = $(`#in-${k}`); if (inp) inp.value = fmtKg(v);
    const cell = $(`#v-${k}`); if (cell) cell.firstChild.nodeValue = k === "weight" ? fmtKg(v) : v;
    if (k === "weight" && $("#plates")) $("#plates").innerHTML = platesText(v);
  };
  $$("[data-s]").forEach(b => holdRepeat(b, repeat => {
    const k = b.dataset.s, d = +b.dataset.d;
    const v = Math.max(0, +(ui[k] + d).toFixed(2));
    if (v === ui[k]) return;
    setVal(k, v);
    bump($(`#in-${k}`), d > 0);
    if (!repeat) vibrate(6);
  }));
  $$(".stepper input").forEach(inp => {
    inp.onfocus = () => inp.select();
    inp.onkeydown = e => { if (e.key === "Enter") inp.blur(); };
    inp.onchange = () => setVal(inp.id.slice(3), Math.max(0, +String(inp.value).replace(",", ".") || 0));
  });
  $("#row-log")?.addEventListener("click", logSet);
  $$("[data-rpe]").forEach(b => b.onclick = () => {
    ui.rpe = +b.dataset.rpe;
    $$("[data-rpe]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
    const h = $("#rpe-hint"); if (h) h.textContent = rpeHint(ui.rpe);
    vibrate(8);
  });
  const paintZones = () => { const box = $("#pain-zones"); if (!box) return; box.hidden = !ui.pain; box.innerHTML = zoneChips(ui.painZone); bindZones(); };
  const bindZones = () => $$("#pain-zones [data-zone]").forEach(b => b.onclick = () => { ui.painZone = b.dataset.zone; vibrate(8); paintZones(); });
  $("#pain")?.addEventListener("change", e => { ui.pain = e.target.checked; if (ui.pain && !ui.painZone) ui.painZone = likelyZone(ex.id); paintZones(); });
  bindZones();
  // séance perso : le coach suggère, tu choisis (Remplacer / Garder le mien)
  $("#sg-yes")?.addEventListener("click", () => { const sg = ex.suggest; if (sg && S.replaceAt(S.idx, sg.id, sg.why)) { resetInputs(); render(); sayIntro(S.intro()); } });
  $("#sg-no")?.addEventListener("click", () => { ex.suggest = null; render(); });
  $("#ex-bio")?.addEventListener("click", () => openWhy(ex.id, { items: S.plan, i: S.idx, weight: ex.type === "load" ? ex.weight : 0, reps: ex.reps, whyBio: ex.whyBio }));
  $("#add-set").onclick = () => { S.addSet(); render(); toast("Série ajoutée"); };
  $("#add-ex").onclick = addExercise;
  const noteSheet = () => {
    const sh = sheet(`<h2 class="h2">Note · ${esc(ex.name)}</h2><p class="small muted">Réglage de la machine, prise, sensations… Elle s'affichera à chaque fois.</p>
      <textarea class="input" id="note-txt" rows="4" maxlength="300" style="height:auto;padding:12px">${esc(state.exNotes?.[ex.id] || "")}</textarea>
      <button class="btn btn-primary btn-block mt" id="note-save">Enregistrer</button>`, { z: 60 });
    $("#note-save", sh.el).onclick = () => { state.exNotes ||= {}; const v = $("#note-txt", sh.el).value.trim(); if (v) state.exNotes[ex.id] = v; else delete state.exNotes[ex.id]; save(); sh.close(); render(); };
  };
  $("#note").onclick = noteSheet;
  $("#note-show")?.addEventListener("click", noteSheet);
  $("#plates")?.addEventListener("click", () => toast("Disques calculés pour une barre de 20 kg."));
  $("#skip").onclick = () => { endRest(false); const ev = S.skip(); if (S.finished) return finish(); resetInputs(); render(); announce(ev); };
  $("#swap").onclick = openSwap;
  $("#ask").onclick = () => askCoach();
  $("#undo")?.addEventListener("click", () => { endRest(false); if (S.undo()) { resetInputs(); const ex2 = S.current; const d = ex2.done.length; render(); toast(`Série ${d + 1} annulée`); } });
  $("#add-alt")?.addEventListener("click", () => { const { swap: id, swapWhy: why } = S.log[0]; S.log[0].swap = null; S.insertAlt(id, why); resetInputs(); render(); sayIntro(S.intro()); });
}

function announce(events) {
  const say = events.map(e => e.say).filter(Boolean).slice(0, 3).join(" ");
  speak(say, { interrupt: true });
  const main = events.find(e => e.kind === "pr") || events.find(e => ["warn", "down", "up"].includes(e.kind)) || events[0];
  if (main) mascot.say(main.text, { mood: main.mood || (main.kind === "warn" || main.kind === "down" ? "alert" : main.kind === "up" ? "happy" : undefined) });
}

function logSet(e) {
  if (!S || S.finished || !S.current) return;
  const ex = S.current;
  const btn = (e?.currentTarget || $("#log"))?.getBoundingClientRect() || { left: innerWidth / 2, top: innerHeight - 80, width: 0, height: 0 };
  const doneIdx = ex.done.length;
  const lastSet = { exercice: ex.name, charge_kg: ex.type === "load" ? ui.weight : 0, reps: ui.reps, rpe: ui.rpe, douleur: ui.pain ? (ZONE_LABELS[ui.painZone] || true) : false };
  const hurt = ui.pain ? ui.painZone || true : false;
  const prevW = ex.weight, before = S.progress, loggedRpe = S.program.simple ? 0 : ui.rpe;
  const song = songNow();
  const { events, rest: restSec } = S.logSet({ reps: ui.reps, rpe: S.program.simple ? 6 : ui.rpe, pain: hurt, weight: ui.weight });
  if (hurt) save(); // la zone retenue par le coach
  if (song >= 0 && ex.done[doneIdx]) ex.done[doneIdx].song = song;
  lastLogged = { w: ex.type === "load" ? ui.weight : 0, r: ui.reps };
  const pr = events.some(ev => ev.kind === "pr" && ev.title.startsWith("Nouveau"));
  clearTimeout(lateT);
  if (banterOn()) setQuip(pr, loggedRpe, ex);

  success(); vibrate(pr ? "success" : "medium"); // série validée ; record : le motif « réussi »
  ringPop(btn.left + btn.width / 2, btn.top + btn.height / 2, pr ? "#f5b83d" : "#ff3b4e");
  announce(events);
  if (pr) mascot.react("pr");

  if (S.finished) { rest = null; return setTimeout(finish, 600); }
  justDone = S.current === ex ? doneIdx : -1;
  resetInputs();
  if (restSec > 0 && S.current) startRest(restSec, { lastRpe: loggedRpe, half: before < 0.5 && S.progress >= 0.5 });
  render();
  // anime la charge qui change
  if (S.current === ex && ex.type === "load" && ex.weight !== prevW) $("#m-weight")?.classList.add(ex.weight > prevW ? "up" : "down");

  if (aiReady()) {
    const local = S.localDecision(restSec);
    aiAdjust(S, lastSet, local).then(rec => {
      if (!rec || !S || S.finished) return;
      const changed = S.applyAi(rec);
      if (rest && Number.isFinite(rec.rest_seconds)) { const s = Math.min(300, Math.max(20, rec.rest_seconds)); rest.end = Date.now() + s * 1000; rest.total = s; liveRest(); }
      S.push({ kind: "ai", title: changed ? "Ajustement du coach (IA)" : "Conseil du coach (IA)", text: rec.message });
      resetInputs(); render();
      mascot.say(rec.message); speak(rec.message);
    }).catch(err => console.warn("adjust", err));
  }
}

/* ---------- Repos ---------- */
// tip : le conseil du coach pour la série qui arrive (respiration, rappel technique, zone sensible…)
function startRest(sec, { lastRpe = 0, half = false } = {}) {
  clearInterval(rest?.timer);
  rest = { end: Date.now() + sec * 1000, total: sec, said10: false, beeped: new Set(), tip: S?.current ? restTip(S.current, { n: S.totalDone, lastRpe, half }) : "" };
  rest.timer = setInterval(paintRest, 250);
  mascot.hang(true);
  liveRest();
}
// App App Store : le repos défile dans la Dynamic Island et sur l'écran verrouillé, avec l'exercice qui suit, le morceau
// qui joue (pochette et titre) et l'accent de l'app (aux couleurs du morceau)
let liveSong = "";
function liveRest() {
  if (!isNative()) return;
  const n = S?.current, t = nowPlaying(), song = rest && t?.playing && t.title ? t : null;
  liveSong = trackKey(song);
  nativeRestLive(rest && n ? { start: rest.end - rest.total * 1000, end: rest.end, title: tr(n.name),
    detail: tr(`Série ${Math.min(n.done.length + 1, n.sets)}/${n.sets}${n.type === "load" ? ` · ${fmtKg(n.weight)} kg ×` : " ·"} ${n.goal}${n.amrap ? "+" : ""}${n.type === "time" ? " s" : " reps"}`),
    song: song ? `${song.title}${song.artist ? ` · ${song.artist}` : ""}` : "", art: song?.art || "",
    tint: document.documentElement.style.getPropertyValue("--red").trim() } : null);
}

// Repos allongé ou raccourci (boutons ±15 s, ou « +15 s » de l'écran verrouillé)
function shiftRest(d) {
  if (!rest) return;
  rest.end = Math.max(Date.now() + 1000, rest.end + d * 1000); rest.total = Math.max(rest.total + d, 10);
  paintRest(true); liveRest();
}
// App iPhone : les boutons du repos de la Live Activity (écran verrouillé, Dynamic Island), déjà affichés là-bas
let offRestAction = null;
function bindRestActions() {
  if (offRestAction || !isNative()) return;
  offRestAction = onNativeRestAction(action => {
    if (!rest || !S) return;
    if (action === "add15") shiftRest(15);
    else if (action === "go") endRest(true);
  });
}

// La barre se vide toute seule (animation CSS sur transform) ; on ne la relance que si la durée change.
function paintRest(restart = false) {
  if (!rest) return;
  const ms = rest.end - Date.now();
  const left = Math.ceil(ms / 1000);
  const t = $("#rest-t"), f = $("#rest-fill"), box = $("#rest");
  const txt = fmtTime(Math.max(0, left));
  if (t && t.textContent !== txt) t.textContent = txt;
  if (f && restart === true) {
    f.style.animation = "none";
    f.style.setProperty("--from", Math.max(0, Math.min(1, ms / (rest.total * 1000))).toFixed(4));
    void f.offsetWidth;
    f.style.animation = `restBar ${Math.max(0, ms)}ms linear forwards`;
  }
  box?.classList.toggle("ending", left <= 5);
  if (left === 10 && !rest.said10) { rest.said10 = true; speak("Dix secondes."); }
  if (left <= 3 && left > 0 && !rest.beeped.has(left)) { rest.beeped.add(left); beep(880, 0.1); }
  if (left <= 0) endRest(true);
}

// Coach taquin : une pique sur la série (record, trop facile, à fond), au plus une toutes les 2 minutes hors record ;
// et si la série suivante ne vient pas plus d'une minute après la fin du repos
let quipAt = 0, lateT = 0;
function setQuip(pr, rpe, ex) {
  const now = Date.now();
  if (!pr && now - quipAt < 120e3) return;
  const kind = pr ? "pr" : rpe && rpe <= 6 && ex.type === "load" ? "easySet" : rpe >= 10 ? "maxSet" : "";
  if (!kind || (!pr && Math.random() < 0.4)) return;
  quipAt = now;
  const q = quip(kind, { n: rpe });
  if (q) setTimeout(() => { if (S) mascot.say(q, { mood: pr ? "party" : "happy", raw: true }); }, 1600);
}
function watchLate() {
  clearTimeout(lateT);
  if (!banterOn() || !S?.current) return;
  const ex = S.current, n = ex.done.length;
  lateT = setTimeout(() => {
    if (!S || S.finished || rest || S.current !== ex || ex.done.length !== n) return;
    const q = quip("restOver");
    if (!q) return;
    mascot.say(q, { mood: "alert", raw: true });
    speak(q, { raw: true });
  }, 75000);
}

function endRest(announceNext) {
  if (!rest) return;
  clearInterval(rest.timer);
  rest = null;
  liveRest();
  mascot.hang(false);
  renderDock();
  if (announceNext && S?.current) {
    watchLate();
    beep(1320, 0.22, "square", 0.08); vibrate("warning"); // fin du repos
    setTimeout(() => mascot.lift(), 900);
    const n = S.current;
    if (!n.introduced) { const intro = S.intro(); render(); sayIntro(intro); return; }
    speak(`C'est reparti. Série ${n.done.length + 1}. ${n.type === "load" ? n.weight + " kilos, " : ""}${n.goal} ${n.type === "time" ? "secondes" : "répétitions"}.`, { interrupt: true });
  }
}

/* ---------- Menus ---------- */
// Classées (js/kinesio.js) : même fonction et même portion > même mouvement > même muscle, sans celles déjà dans la
// séance ni le matériel que tu n'as pas ; chacune dit ce qu'elle garde et ce qu'elle change
const TIER = { 3: "Même fonction", 2: "Même mouvement", 1: "Même muscle" };
function openSwap() {
  const ex = S.current;
  const inSession = S.plan.map(e => e.id), allowed = EQUIP_ALLOWED[state.profile?.equipment] ?? null;
  let ranked = rankAlternatives(ex.id, { exclude: inSession, allowed });
  if (!ranked.length && allowed) ranked = rankAlternatives(ex.id, { exclude: inSession });
  const alts = ranked.length ? ranked.slice(0, 12)
    : [...new Set([...(EXERCISES[ex.id].alts || []), ...Object.keys(EXERCISES).filter(k => EXERCISES[k].muscle === ex.muscle && k !== ex.id)])].filter(k => !inSession.includes(k)).map(id => ({ id }));
  if (!alts.length) return toast("Pas d'alternative pour cet exercice.");
  const sh = sheet(`<h2 class="h2">Remplacer ${esc(ex.name)}</h2><p class="muted small">Machine prise, pas le matériel, gêne ? Les plus proches d'abord.</p>
    ${alts.map(a => `<div class="pick-item swap-alt" data-a="${a.id}" role="button" tabindex="0"><div class="grow"><div style="font-weight:600">${esc(EXERCISES[a.id].name)}${a.tier ? ` <span class="chip xs">${TIER[a.tier]}</span>` : ""}</div>
      ${a.keeps ? `<div class="xs muted">Garde : ${esc(a.tier === 3 ? a.keeps.replace(/, même fonction$/, "") : a.keeps)}${a.changes ? `<br>Change : ${esc(a.changes)}` : ""}</div>` : `<div class="xs muted">${esc(EXERCISES[a.id].muscle)}</div>`}</div><div class="add">${I.swap}</div></div>`).join("")}`, { z: 60 });
  $$("[data-a]", sh.el).forEach(b => b.onclick = () => { sh.close(); S.swap(b.dataset.a, swapWhy(b.dataset.a, ex.id) || null); resetInputs(); render(); sayIntro(S.intro()); });
}

/* ---------- Coach pendant la séance ---------- */
// Réponses immédiates (même hors ligne) aux cas courants ; une vraie question part à l'IA en ligne,
// qui connaît la séance en cours et peut changer la charge (action set_weight, à valider d'un geste).
const QUICK = [["harder", "Trop facile"], ["easier", "Trop dur"], ["pain", "Gêne ou douleur"], ["busy", "Machine prise"], ["rest", "Combien de repos ?"],
  ["tech", "Technique"], ["breath", "Respiration"], ["tempo", "Tempo"], ["time", "Plus le temps"], ["motiv", "Motive-moi"]];
// Question à voix haute (bouton micro, ou « Coach, … ? » en mains libres) : la réponse est lue
let askSheet = null;
const plain = t => String(t).replace(/\*\*|[*_#>`]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
function askCoach({ q: asked = "", voice = false } = {}) {
  const ex = S?.current;
  if (!ex) return;
  askSheet?.close();
  const canTalk = voiceSupported();
  const sh = askSheet = sheet(`<h2 class="h2">Demander au coach</h2>
    <p class="muted small" id="ak-sub"></p>
    <div class="ak-chips mt-s">${QUICK.map(([k, l]) => `<button class="chip" data-k="${k}">${l}</button>`).join("")}</div>
    <div class="ak-row mt"><input class="input" id="ak-in" maxlength="300" placeholder="${canTalk ? "Pose ta question, ou parle…" : "Pose ta question…"}" enterkeyhint="send" autocomplete="off"/>
      ${canTalk ? `<button class="btn btn-soft ak-mic" id="ak-mic" aria-label="Poser la question à voix haute">${I.mic}</button>` : ""}
      <button class="btn btn-primary" id="ak-go" aria-label="Envoyer">${I.send}</button></div>
    <div class="ak-out" id="ak-out" aria-live="polite"></div><div class="acts" id="ak-acts"></div>`, { z: 60, onClose: () => { if (askSheet === sh) askSheet = null; } });
  const out = $("#ak-out", sh.el), acts = $("#ak-acts", sh.el), input = $("#ak-in", sh.el);
  const say = t => { out.innerHTML = md(t); };
  const sub = () => { $("#ak-sub", sh.el).textContent = `${ex.name} · série ${Math.min(ex.done.length + 1, ex.sets)}/${ex.sets}${ex.type === "load" ? ` · ${fmtKg(ex.weight)} kg` : ` · objectif ${ex.goal}${ex.type === "time" ? " s" : " reps"}`}`; };
  sub();
  const adjust = dir => {
    if (ex.type === "load") {
      const w = Math.max(0, Math.round((ex.weight + dir * ex.step) / ex.step) * ex.step);
      ex.weight = w; ui.weight = w;
      return `Charge ${dir > 0 ? "montée" : "baissée"} à **${fmtKg(w)} kg** pour la prochaine série.`;
    }
    ex.goal = Math.max(1, ex.goal + dir * ex.step); ui.reps = ex.goal;
    return `Objectif ${dir > 0 ? "relevé" : "baissé"} à **${ex.goal}${ex.type === "time" ? " s" : " reps"}** pour la prochaine série.`;
  };
  $$("[data-k]", sh.el).forEach(b => b.onclick = () => {
    const k = b.dataset.k;
    acts.innerHTML = "";
    if (k === "harder" || k === "easier") {
      const t = adjust(k === "harder" ? 1 : -1);
      // la raison affichée sous l'exercice suit ce choix (sinon elle annoncerait encore l'ajustement automatique d'avant)
      ex.adjust = { move: k === "harder" ? "up" : "down", why: t.replace(/\*\*/g, "") };
      render(); sub();
      const tq = k === "harder" ? techniqueFor(ex.id) : null; // intermédiaire ou avancé, isolation ou machine seulement
      say(`${t} ${k === "easier" ? "Garde une technique propre et 1 à 2 reps en réserve." : "Si ça reste facile, on remontera encore à la série suivante."}${tq ? ` Autre option, sur la dernière série : **${tq.name}**. ${tq.text}` : ""}`);
      speak(t.replace(/\*\*/g, ""), { interrupt: true });
    } else if (k === "pain") {
      say("**Où as-tu mal ?** J'arrête l'exercice, je retiens la zone pour la ménager et je te propose un remplaçant qui l'épargne. Gêne légère : tu peux aussi baisser la charge et réduire l'amplitude. Si ça dure, parles-en à un professionnel.");
      const guess = likelyZone(ex.id);
      acts.innerHTML = `${ZONE_KEYS.map(z => `<button class="chip ${z === guess ? "red" : ""}" data-zone="${z}">${ZONE_LABELS[z]}</button>`).join("")}<button class="chip" id="ak-swap">${I.swap} Juste remplacer</button>`;
      $$("[data-zone]", acts).forEach(z => z.onclick = () => {
        sh.close(); endRest(false);
        const r = S.painStop(z.dataset.zone);
        save();
        if (S.finished) return finish();
        resetInputs(); render(); announce(r.events);
      });
      $("#ak-swap", sh.el).onclick = () => { sh.close(); openSwap(); };
    } else if (k === "busy") { sh.close(); openSwap(); }
    else if (k === "tech" || k === "breath" || k === "tempo" || k === "motiv") {
      const t = quickAnswer(k, ex, { left: S.plan.filter((e, i) => i !== S.idx && e.status === "todo").length });
      say(t);
      if (k === "motiv") speak(plain(t), { interrupt: true });
    } else if (k === "time") {
      // version express : on garde les gros exercices, moins de séries ailleurs, repos plus courts
      const todo = S.plan.filter(e => e.status === "todo"), setsLeft = todo.reduce((a, e) => a + Math.max(0, e.sets - e.done.length), 0);
      say(`Il reste **${setsLeft} série${setsLeft > 1 ? "s" : ""}** sur ${todo.length} exercice${todo.length > 1 ? "s" : ""}. En version express, je garde tes gros exercices, je réduis les autres à 2 séries et je raccourcis les repos.`);
      acts.innerHTML = `<button class="chip red" id="ak-express">${I.bolt} Passer en version express</button>`;
      $("#ak-express", sh.el).onclick = () => {
        const r = expressPlan(S.plan, S.idx);
        const txt = r.cut ? `${r.cut} série${r.cut > 1 ? "s" : ""} en moins et des repos plus courts : environ ${r.minutes} min gagnées.` : "Repos raccourcis : on va à l'essentiel.";
        S.push({ kind: "info", title: "Version express", text: txt });
        resetInputs(); render(); sub();
        say(`**Version express activée.** ${txt}`); acts.innerHTML = "";
        speak("Version express activée.", { interrupt: true });
      };
    }
    else say(`Repos conseillé : **${ex.rest} s** entre les séries de cet exercice. Plus long (jusqu'à ${Math.round(ex.rest * 1.5)} s) si la série d'avant était très dure, plus court sur les petits muscles.`);
  });
  const ask = async ({ spoken = false } = {}) => {
    const q = input.value.trim();
    if (!q) return input.focus();
    input.value = ""; acts.innerHTML = "";
    $("#ak-q", sh.el)?.remove();
    out.insertAdjacentHTML("beforebegin", `<p class="ak-q" id="ak-q">${spoken ? "🎙️ " : ""}« ${esc(q)} »</p>`);
    const reply = t => { say(t); if (spoken) speak(plain(t), { interrupt: true, force: true }); };
    if (!onlineReady()) return reply(answer(q).text);
    out.innerHTML = `<div class="rv-wait"><i class="spinner"></i><span>${esc(coachName())} réfléchit…</span></div>`;
    try {
      const res = await onlineChat({
        search: false,
        system: `Tu es ${coachName()}, le coach sportif de l'app GREATNESS. L'athlète est EN PLEINE SÉANCE, entre deux séries : réponds en 2 à 4 phrases, concrètes et directes, en français et en tutoyant. Pour changer la charge d'un exercice de la séance (en cours : ${ex.name}), utilise l'action set_weight.\n\n### Données de l'athlète\n${athleteContext()}\n\n### Séance en cours\n${JSON.stringify(S.snapshot())}\n\n${actionsGuide("")}`,
        messages: [{ role: "user", content: q }],
        onDelta: t => say(streamText(t)),
      });
      const { text, actions } = parseActions(res.text);
      reply(text || "C'est noté.");
      if (actions.some(a => a.type === "remember")) { actions.filter(a => a.type === "remember").forEach(a => applyAction(a)); save(); }
      const sw = actions.filter(a => a.type === "set_weight" && +a.weight >= 0);
      acts.innerHTML = sw.map((a, i) => `<button class="chip red" data-sw="${i}">Appliquer : ${esc(EXERCISES[resolveExercise(a.exercise) || ex.id]?.name || ex.name)} à ${fmtKg(+a.weight)} kg</button>`).join("");
      $$("[data-sw]", acts).forEach(b => b.onclick = () => {
        const a = sw[+b.dataset.sw], id = resolveExercise(a.exercise) || ex.id, item = S.plan.find(x => x.id === id) || ex;
        if (item.type !== "load") return toast("Cet exercice n'a pas de charge.");
        item.weight = Math.max(0, Math.round(+a.weight / item.step) * item.step);
        if (item === S.current) ui.weight = item.weight;
        render(); sub(); b.disabled = true; b.textContent = `✓ ${item.name} : ${fmtKg(item.weight)} kg`;
        toast(`${item.name} : ${fmtKg(item.weight)} kg`);
      });
    } catch (e) { reply(answer(q).text); say(`${answer(q).text}\n\n*(${e.message}${e.detail ? ` : ${e.detail}` : ""})*`); }
  };
  $("#ak-go", sh.el).onclick = () => ask();
  input.onkeydown = e => { if (e.key === "Enter") ask(); };
  // micro : une question dictée, envoyée dès la fin de la phrase (l'écoute mains libres attend pendant ce temps)
  $("#ak-mic", sh.el)?.addEventListener("click", () => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition, b = $("#ak-mic", sh.el);
    if (b.classList.contains("on")) return;
    const rec = new R();
    rec.lang = voiceLang(); rec.interimResults = true; rec.continuous = false;
    b.classList.add("on"); listener?.pause(); stopSpeaking();
    rec.onresult = e => { input.value = e.results[e.results.length - 1][0].transcript; };
    rec.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Autorise le micro pour parler au coach.", 3500); };
    rec.onend = () => { b.classList.remove("on"); listener?.resume(); if (sh.el.isConnected && input.value.trim()) ask({ spoken: true }); };
    try { rec.start(); } catch { b.classList.remove("on"); listener?.resume(); }
  });
  if (asked) { input.value = asked; ask({ spoken: voice }); }
}

function menu() {
  const p = state.profile;
  const sh = sheet(`<h2 class="h2">Options</h2>
    <div class="card mt" style="padding:4px 16px">
      <label class="toggle"><div><b>Consignes vocales</b></div><input type="checkbox" id="o-voice" ${p.voice ? "checked" : ""}/></label>
      <label class="toggle"><div><b>Sons</b></div><input type="checkbox" id="o-sound" ${p.sound ? "checked" : ""}/></label>
    </div>
    <button class="btn btn-soft btn-block mt" id="o-finish">${I.check} Terminer et enregistrer</button>
    <button class="btn btn-danger btn-block mt-s" id="o-abort">${I.trash} Abandonner sans enregistrer</button>`, { z: 60 });
  $("#o-voice", sh.el).onchange = e => { p.voice = e.target.checked; if (!p.voice) stopSpeaking(); save(); };
  $("#o-sound", sh.el).onchange = e => { p.sound = e.target.checked; save(); };
  $("#o-finish", sh.el).onclick = () => { sh.close(); S.totalDone ? finish() : close(); };
  $("#o-abort", sh.el).onclick = async () => { sh.close(); if (await confirmSheet("Abandonner la séance ?", "Les séries faites ne seront pas enregistrées.", "Abandonner", true)) close(); };
}

async function quit() {
  if (!S.totalDone) return close();
  if (await confirmSheet("Terminer la séance ?", "Les séries déjà faites seront enregistrées.", "Terminer")) finish();
}

/* ---------- Fin ---------- */
function finish() {
  if (!S) return;
  offMusic?.(); offMusic = null;
  unwatchRest();
  if (duoActive()) finishDuo(S.summary());
  stopVoice();
  clearInterval(tick); clearInterval(rest?.timer); rest = null;
  liveRest();
  mascot.hang(false);
  const before = rankInfo();
  const sum = S.summary();
  const done = { program: S.program, readiness: S.readiness }, next = chain;
  const planned = S.plan.reduce((a, e) => a + (+e.sets || 0), 0);
  clearInterval(hrTimer); clearTimeout(lateT);
  // exercices faits (charges libres, sans programme imposé) : leur cible de la prochaine séance, après l'enregistrement
  const nextItems = (S.program.simple || ["mobility", "stretch", "care", "cardio"].includes(S.program.cat) ? [] : S.plan)
    .filter(e => e.done.length && !e.scheme && !e.ramp && !e.fixedLoad && Array.isArray(e.reps)).map(e => ({ id: e.id, reps: e.reps, weight: e.weight, sets: e.sets }));
  chain = null;
  const best = {};
  sum.sets.forEach(s => { const sc = s.weight > 0 ? e1rm(s.weight, s.reps) : s.reps; if (!best[s.exId] || sc > best[s.exId].sc) best[s.exId] = { ...s, sc }; });
  Object.values(best).forEach(s => recordLift(s.exId, s.weight, s.reps, s.rpe));
  if (sum.sets.length) state.sessions.push(sum);
  if (sum.sets.length && !state.cycleStart) state.cycleStart = sum.date;
  const goals = sum.sets.length ? goalAfterSession(sum) : []; // objectifs chiffrés : test final, ou programme recalé
  const classic = sum.sets.length && done.program.classic ? classicAfter(state.classic, sum, done.program) : []; // programme célèbre : il avance
  save();
  clearSaved();
  const after = rankInfo();
  const newBadges = checkBadges();
  const ahead = nextItems.map(e => ({ e, pl: progressionOf(e), t: EXERCISES[e.id]?.type })).filter(x => x.pl.why);
  S = null;
  wakeLock?.release?.(); wakeLock = null;

  const local = debrief(sum);
  // coach taquin : la pique de fin de séance (records, séance écourtée, express ou marathon)
  const endQ = banterOn() && sum.sets.length ? quipOf(endSituation({ prs: sum.prs.length, minutes: Math.round(sum.durationSec / 60), done: sum.sets.length, planned })) : "";
  const tips = next ? [] : postTips(sum); // échauffement suivi de la séance : les conseils viendront à la fin
  const delta = c => {
    if (c.delta === null) return `<span class="delta n">nouveau</span>`;
    if (Math.abs(c.delta) < 0.5) return `<span class="delta n">=</span>`;
    const v = c.type === "load" ? `${c.delta > 0 ? "+" : ""}${Math.round(c.delta)} kg` : `${c.delta > 0 ? "+" : ""}${Math.round(c.delta)}`;
    return `<span class="delta ${c.delta > 0 ? "p" : "m"}">${v}</span>`;
  };
  const reps = sum.sets.reduce((a, s) => a + (+s.reps || 0), 0);
  const nEx = new Set(sum.sets.map(s => s.exId)).size;
  const mus = sessionMuscles(sum.sets);
  const tiles = [
    { v: sum.durationSec, f: "time", l: "Durée", ic: I.clock },
    sum.volume > 0 ? { v: sum.volume, f: "num", u: "kg", l: "Volume soulevé", ic: I.bolt } : { v: reps, f: "num", l: "Répétitions", ic: I.bolt },
    { v: sum.sets.length, f: "num", l: sum.sets.length > 1 ? "Séries" : "Série", ic: I.check },
    sum.prs.length ? { v: sum.prs.length, f: "num", l: sum.prs.length > 1 ? "Records" : "Record", ic: I.trophy, cls: "gold" } : { v: nEx, f: "num", l: nEx > 1 ? "Exercices" : "Exercice", ic: I.flame },
  ];
  const fmtV = (v, f) => (f === "time" ? fmtTime(v) : fmtNum(v));
  const burst = Array.from({ length: 14 }, (_, i) => `<i style="--a:${Math.round(i * 360 / 14 + (i % 2) * 9)}deg;--d:${i % 3 === 0 ? 92 : i % 3 === 1 ? 74 : 60}px;--c:var(${["--red", "--amber", "--blue", "--green"][i % 4]})"></i>`).join("");
  overlay().innerHTML = `
  <div class="live fin"><div class="live-wrap stagger">
    <div class="done-hero">
      <div class="badge-wrap"><div class="burst" aria-hidden="true">${burst}</div><div class="ring" aria-hidden="true"></div><div class="badge">${coachIcon()}</div></div>
      <div class="eyebrow">${esc(sum.name)} · terminée</div>
      <h1>Mission accomplie</h1>
      <div class="xp-pill">${I.bolt}<span>+<span data-count="${sum.xp}">${sum.xp}</span> XP</span></div>
      ${after.level > before.level ? `<div class="chip amber rank-up">${I.trophy} Nouveau rang : ${esc(after.rank.name)}</div>` : ""}
    </div>
    <div class="fin-stats">${tiles.map(t => `<div class="card fin-stat ${t.cls || ""}"><span class="fs-ic">${t.ic}</span><div class="v tnum"><span data-count="${t.v}" data-fmt="${t.f}">${fmtV(t.v, t.f)}</span>${t.u ? `<small>${t.u}</small>` : ""}</div><div class="l">${t.l}</div></div>`).join("")}</div>
    ${recapHtml(mus)}
    <div class="card fin-hr" id="fin-hr" hidden></div>
    <p class="xs muted fin-health" id="fin-health" hidden></p>
    <div class="coach-line ai"><div class="av">${coachIcon()}</div><div class="grow"><b>Débrief du coach</b><p id="debrief">${esc(local)}</p>${endQ ? `<p class="quip-line" translate="no">${esc(endQ)}</p>` : ""}</div></div>
    ${sum.compare.length ? `<div class="section"><h2>Par exercice</h2><span class="xs dim">vs dernière fois</span></div>
    <div class="card card-list fin-cmp">${sum.compare.map(c => `<div class="cmp"><span class="ellipsis">${esc(c.name)}${sum.prs.includes(c.id) ? ` <span class="pr-tag">${I.trophy}PR</span>` : ""}</span>
      <span class="small muted tnum">${c.type === "load" ? `${fmtKg(c.best.weight)}×${c.best.reps}` : `${c.best.reps}${c.type === "time" ? " s" : ""}`}</span>${delta(c)}</div>`).join("")}</div>` : ""}
    ${soundtrackHtml(sum.music)}
    ${ahead.length ? `<div class="section"><h2>La prochaine fois</h2><span class="xs dim">Surcharge progressive</span></div>
    <div class="card card-list fin-next">${ahead.map(({ e, pl, t }) => `<div class="nx mv-${pl.move}"><i aria-hidden="true">${pl.move === "up" ? "↑" : pl.move === "down" ? "↓" : "→"}</i>
      <span class="grow"><span class="ellipsis nx-n">${esc(EXERCISES[e.id].name)}</span><small class="xs muted nx-w">${esc(pl.why)}</small></span>
      <b class="small">${t === "load" ? `${fmtKg(pl.weight)}×${pl.goal}` : `${pl.goal}${t === "time" ? " s" : ""}`}</b></div>`).join("")}</div>` : ""}
    ${goals.map(goalResultHtml).join("")}
    ${classic.length ? `<div class="card goal-res classic-res"><span class="gr-ic">${I.flame}</span><div class="grow"><b>${esc(CLASSICS[state.classic.id].name)}</b>${classic.map(t => `<span>${esc(t)}</span>`).join("")}</div></div>` : ""}
    ${tips.length ? `<div class="section"><h2>Et maintenant ?</h2><span class="xs dim">Les conseils de ${esc(coachName())}</span></div>${tipsHtml(tips)}` : ""}
    ${newBadges.length ? `<div class="section"><h2>Succès débloqués</h2></div><div class="badges">${newBadges.map(b => `<div class="badge-card on pop"><span class="bi">${b.icon}</span><b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>`).join("")}</div>` : ""}
    ${sum.sets.length ? `<label class="field fin-note"><span>Note de séance (facultatif)</span><textarea class="input" id="sess-note" rows="2" maxlength="300" placeholder="Sensations, énergie, ce que tu veux retenir…"></textarea></label>` : ""}
    <div class="fin-actions">${sum.sets.length ? `<button class="btn btn-soft btn-block" id="share-sess">${I.share} Partager ma séance</button>` : ""}${next ? `<button class="btn btn-soft btn-block" id="home">Retour à l'accueil</button>`
      : isWorkout(done.program) ? `<button class="btn btn-soft btn-block cool-btn" id="cool">${I.heart} Retour au calme · 8 min</button>` : ""}</div>
    <div class="fin-foot">${next ? `<button class="btn btn-primary btn-lg btn-block" id="next">${I.play} Échauffé ! Enchaîner : ${esc(next.program.name)}</button>`
      : `<button class="btn btn-primary btn-lg btn-block" id="home">Retour à l'accueil</button>`}</div>
  </div></div>`;
  countUp(overlay());
  const relaunch = (program, readiness) => { const exit = onExit; onExit = null; close(); startLive(program, readiness, exit); };
  $("#next")?.addEventListener("click", () => relaunch(next.program, next.readiness));
  $("#cool")?.addEventListener("click", () => relaunch(getProgram("cooldown"), done.readiness));
  $("#share-sess")?.addEventListener("click", () => import("./sharecard.js").then(m => m.openShare(sum)));
  bindRecap(mus);
  heartAfter(sum);
  healthSave(sum, done.program);
  $("#sess-note")?.addEventListener("change", e => { const s2 = state.sessions.find(x => x.id === sum.id); if (s2) { s2.note = e.target.value.trim(); save(); } });
  success();
  mascot.setContext("app");
  setTimeout(() => { mascot.react("party"); mascot.say(`Mission accomplie ! +${sum.xp} XP.`, { mood: "party" }); }, 500);
  speak(`Séance terminée. ${local}`, { interrupt: true });
  if (endQ) speak(endQ, { raw: true });
  $("#home").onclick = () => { close(); if (location.hash && location.hash !== "#/") location.hash = "#/"; };

  if (aiReady() && sum.sets.length) {
    $("#debrief").textContent = "Le coach analyse ta séance…";
    aiDebrief(sum).then(t => { const d = $("#debrief"); if (d) d.textContent = t || local; if (t) speak(t, { interrupt: true }); })
      .catch(() => { const d = $("#debrief"); if (d) d.textContent = local; });
  } else if (onlineReady() && sum.sets.length) {
    // débrief par l'IA en ligne, avec tout l'historique du compte
    const lines = sum.compare.map(c => `${c.name} : meilleure série ${c.best.weight ? c.best.weight + " kg × " : ""}${c.best.reps}${c.delta === null ? " (première fois)" : c.delta > 0 ? " (en progrès)" : c.delta < 0 ? " (en baisse)" : " (stable)"}`).join("\n");
    onlineChat({
      search: false,
      system: `Tu es ${coachName()}, coach sportif. Réponds en français, en tutoyant, en 3 ou 4 phrases maximum, sans liste ni titre.\n\n### Données de l'athlète\n${athleteContext({ full: true })}`,
      messages: [{ role: "user", content: `Séance terminée : ${sum.name}, ${Math.round(sum.durationSec / 60)} min, ${sum.volume} kg, ${sum.sets.length} séries, ${sum.prs.length} record(s), fatigue ${sum.fatigue} %.\n${lines}\n\nFais un débrief : ce qui était bien, un point à améliorer, et quoi viser à la prochaine séance.` }],
      onDelta: t => { const d = $("#debrief"); if (d && t) d.textContent = t; },
    }).then(r => speak(r.text, { interrupt: true }))
      .catch(() => { const d = $("#debrief"); if (d) d.textContent = local; });
  } else if (llm.info().ready && sum.sets.length) {
    const lines = sum.compare.map(c => `${c.name} : meilleure série ${c.best.weight ? c.best.weight + " kg × " : ""}${c.best.reps}${c.delta === null ? " (première fois)" : c.delta > 0 ? " (en progrès)" : c.delta < 0 ? " (en baisse)" : " (stable)"}`).join("\n");
    llm.chat([
      { role: "system", content: `Tu es ${coachName()}, coach sportif. Réponds en français, en tutoyant, en 3 ou 4 phrases maximum, sans liste.` },
      { role: "user", content: `${athleteContext()}\n\nSéance terminée : ${sum.name}, ${Math.round(sum.durationSec / 60)} min, ${sum.volume} kg, ${sum.sets.length} séries, ${sum.prs.length} record(s), fatigue ${sum.fatigue} %.\n${lines}\n\nFais un débrief : ce qui était bien, un point à améliorer, et quoi viser à la prochaine séance.` },
    ], { maxTokens: 220, onDelta: t => { const d = $("#debrief"); if (d && t) d.textContent = t; } })
      .then(t => { if (t) speak(t, { interrupt: true }); })
      .catch(() => { const d = $("#debrief"); if (d) d.textContent = local; });
  }
}

// Objectif chiffré : résultat du test final, ou ce que la séance change au programme
function goalResultHtml(r) {
  const g = r.g;
  if (r.test) return `<div class="card goal-res ${r.success ? "ok" : ""}"><span class="gr-ic">${r.success ? I.trophy : I.flame}</span><div class="grow">
    <b>${r.success ? "Objectif atteint !" : "Test final terminé"}</b><span>${r.success ? `${esc(goalTitle(g))} : tu l'as fait.` : `${esc(fmtValue(g.kind, r.value))} sur ${esc(fmtValue(g.kind, g.target))} visés. Un nouveau cycle partira de là.`}</span></div></div>`;
  if (Math.abs(r.change) < 0.001) return "";
  return `<div class="card goal-res"><span class="gr-ic">${r.change > 0 ? I.up : I.down}</span><div class="grow"><b>Objectif « ${esc(goalTitle(g))} »</b>
    <span>${r.change > 0 ? "Séries réussies avec de la marge : les prochaines charges montent un peu." : "Quelques séries manquées : les prochaines charges baissent un peu pour rester dans la cible."}</span></div></div>`;
}

// Les chiffres de la fin de séance défilent jusqu'à leur valeur (texte seulement, ~1 s).
function countUp(root) {
  const els = [...root.querySelectorAll("[data-count]")];
  if (!els.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const fmt = (el, v) => (el.dataset.fmt === "time" ? fmtTime(Math.round(v)) : fmtNum(v));
  els.forEach(el => (el.textContent = fmt(el, 0)));
  const t0 = performance.now() + 250, dur = 950;
  const step = now => {
    const k = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - Math.pow(1 - k, 3);
    for (const el of els) if (el.isConnected) el.textContent = fmt(el, +el.dataset.count * e);
    if (k < 1 && els[0].isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function close() {
  offMusic?.(); offMusic = null;
  clearInterval(hrTimer); clearTimeout(lateT);
  unwatchRest();
  stopDuo();
  stopVoice();
  clearInterval(tick); clearInterval(rest?.timer); rest = null;
  liveRest();
  if (isNative()) nativeWidget(widgetData()); // widget : la séance faite, la suivante
  clearSaved();
  wakeLock?.release?.(); wakeLock = null;
  S = null;
  mounted = false;
  overlay().innerHTML = "";
  document.body.classList.remove("hide-tabs");
  mascot.hang(false);
  mascot.setContext("app");
  onExit?.();
}

export const isLive = () => !!S;
