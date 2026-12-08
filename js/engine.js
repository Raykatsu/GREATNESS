// Moteur de coaching local : décide instantanément (hors ligne) des charges,
// répétitions et temps de repos après chaque série. L'IA Claude (ai.js), si
// elle est activée, peut ensuite affiner ces décisions.
import { EXERCISES } from "./data.js";
import { warmupSets, warmupText } from "./warmup.js";
import { state, e1rm, lastPerformance, exerciseHistory } from "./store.js";
import { recovery, exerciseReady, programStrain } from "./recovery.js";
import { goalFix } from "./goals.js";
import { BLOCKED_TIP, likelyZone, spareAlternative, stabilizerSwap, guidedVariant, zoneMemory, EQUIP_ALLOWED, exerciseInfo, ZONE_LABELS, bioOf, bioSpoken, fnName, sensitiveZones } from "./kinesio.js";
import { addMemory } from "./memory.js";
import { nextSet, trendOf } from "./autoreg.js";

const round = (v, step) => Math.max(0, Math.round(v / step) * step);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const unitOf = type => (type === "time" ? "s" : "reps");
export const fmtTarget = ex => (ex.type === "load" ? `${ex.weight} kg × ${ex.goal}${ex.amrap ? "+" : ""}` : `${ex.goal}${ex.amrap ? "+" : ""} ${ex.type === "time" ? "s" : "reps"}`);

export function readinessScore({ sleep, energy, soreness }) {
  return (sleep + energy + (6 - soreness)) / 15; // 0.2 .. 1
}

export function readinessVerdict(score) {
  if (score >= 0.8) return { factor: 1.03, setDelta: 0, label: "En pleine forme", tone: "up",
    text: "Tu es au top. On pousse un peu plus fort aujourd'hui." };
  if (score >= 0.6) return { factor: 1, setDelta: 0, label: "Prêt", tone: "info",
    text: "Bonne forme. Séance normale, on vise la progression." };
  if (score >= 0.42) return { factor: 0.93, setDelta: -1, label: "Récupération moyenne", tone: "warn",
    text: "Charges un peu allégées et une série en moins sur les exercices secondaires." };
  return { factor: 0.85, setDelta: -1, label: "Mode récupération", tone: "down",
    text: "Ton corps demande du repos : séance légère, technique parfaite, aucun échec." };
}

// Exercices au poids du corps : la variante plus dure à prendre quand on dépasse largement la fourchette
export const HARDER = {
  incline_pushup: "pushup", pushup: "decline_pushup", decline_pushup: "diamond", bench_dips: "dips", inverted_row: "chinup", chinup: "pullup",
  air_squat: "lunge", lunge: "jump_squat", glute_bridge: "hip_thrust", crunch: "leg_raise", dead_bug: "leg_raise", leg_raise: "hanging_raise",
  hanging_raise: "ab_wheel", plank: "hollow", calf_bw: "calf",
};
const kg = v => `${String(Math.round(v * 100) / 100).replace(".", ",")} kg`;

// Progression d'une séance à l'autre, expliquée : double progression (on gagne des reps dans la fourchette, puis de la
// charge), ajustée au ressenti de la dernière fois (facile → on monte plus vite, à fond → on consolide).
// → { weight, goal, move: "first" | "up" | "same" | "down" | "coach", why, harder? }
export function progressionOf(item) {
  const meta = EXERCISES[item.id], last = state.lifts[item.id];
  const [min, max] = item.reps, mid = Math.round((min + max) / 2);
  if (!meta) return { weight: item.weight || 0, goal: mid, move: "first", why: "" };
  if (meta.type === "load") {
    const step = meta.step || 2.5;
    // charge fixée par le coach pour la prochaine séance
    if (last?.next > 0) return { weight: last.next, goal: min, move: "coach", why: `Charge fixée par ton coach : ${kg(last.next)}.` };
    if (!last) return { weight: item.weight, goal: mid, move: "first", why: "Première fois : charge de départ prudente. Note ton ressenti, j'ajuste dès la 2e série." };
    const w0 = last.weight || item.weight, rpe = last.rpe;
    // tes dernières séances : 1RM estimé (ressenti compris) en baisse de 4 % ou plus → on consolide avant de remonter
    const tr = trendOf(item.id);
    if (tr && tr.pct <= -0.04 && last.reps >= min) {
      const goal = clamp(last.reps, min, max);
      return { weight: w0, goal, move: "same", why: `Ton 1RM estimé a baissé de ${Math.round(-tr.pct * 100)} % sur tes dernières séances : même charge, ${goal} reps, on consolide avant de remonter.` };
    }
    // à la maison, pas d'haltère plus lourd : déjà en haut de la fourchette deux séances de suite à la même charge →
    // on progresse autrement (tempo, pause en étirement, amplitude, densité)
    if (last.reps >= max && blockedAtHome(item.id, max)) return { weight: w0, goal: max, move: "same", blocked: true, why: BLOCKED_TIP };
    if (last.reps >= max) {
      const k = rpe != null && rpe <= 7 ? 2 : 1;
      return { weight: w0 + k * step, goal: min, move: "up", why: k === 2
        ? `Facile la dernière fois (${last.reps} reps, ressenti ${String(rpe).replace(".", ",")}) : on monte de ${kg(k * step)}.`
        : `Haut de la fourchette atteint (${last.reps} reps) : +${kg(step)}, on repart à ${min} reps.` };
    }
    if (last.reps < min) return { weight: Math.max(0, w0 - step), goal: max, move: "down", why: `Sous la fourchette la dernière fois (${last.reps} reps) : on enlève ${kg(step)}. Chaque rep doit rester propre.` };
    if (rpe != null && rpe >= 9.5) return { weight: w0, goal: last.reps, move: "same", why: `À fond la dernière fois (${last.reps} reps) : même charge, refais ${last.reps} reps avec un peu de marge.` };
    const goal = clamp(last.reps + 1, min, max);
    return { weight: w0, goal, move: "same", why: `Même charge, une rep de plus : vise ${goal} reps.` };
  }
  // poids du corps ou temps : on ajoute des reps (des secondes), puis on passe à une variante plus dure
  const step = meta.step || 1, cap = max + 5 * step, unit = meta.type === "time" ? "s" : "reps";
  if (!last) return { weight: 0, goal: mid, move: "first", why: "Première fois : vise le milieu de la fourchette, bien propre." };
  const goal = clamp(last.reps + (last.reps >= mid ? step : 0), min, cap);
  const harder = last.reps >= cap && HARDER[item.id] && EXERCISES[HARDER[item.id]] ? HARDER[item.id] : null;
  if (harder) return { weight: 0, goal: cap, move: "same", harder, why: `Tu dépasses ${cap} ${unit} : passe à « ${EXERCISES[harder].name} » pour continuer à progresser.` };
  if (last.reps >= cap && meta.type === "bw") return { weight: 0, goal: cap, move: "same", blocked: true, why: BLOCKED_TIP };
  return { weight: 0, goal, move: goal > last.reps ? "up" : "same", why: goal > last.reps ? `${last.reps} ${unit} la dernière fois : vise ${goal} ${unit}.` : `Refais ${goal} ${unit}, plus propre.` };
}
// Matériel de la maison (haltères, kettlebell, élastique) et charge qui ne monte plus : les 2 dernières séances en haut de
// la fourchette, à la même charge
function blockedAtHome(id, max) {
  if (!["db", "home"].includes(state.profile?.equipment) || !["db", "kb", "band"].includes(EXERCISES[id]?.equip)) return false;
  const h = exerciseHistory(id).slice(-2);
  return h.length === 2 && h[0].top.weight === h[1].top.weight && h.every(x => x.top.reps >= max);
}
// Charge / objectif de départ à partir de l'historique (double progression).
const startingTarget = item => { const p = progressionOf(item); return { weight: p.weight, goal: p.goal }; };
// Ce que le coach prévoit pour la première série d'un exercice (aperçu de séance, conseils d'avant-séance)
export const plannedTarget = startingTarget;

// rec : récupération des muscles (recovery.js) ; un exercice dont les muscles principaux ne sont pas remis
// (sous 50 %) perd une série et 5 % de charge : on ne recharge pas un muscle encore fatigué.
// Charge imposée (`item.fixed` : test final, séance d'objectif ; sinon la prescription d'un objectif chiffré en cours) :
// on la suit, allégée seulement un jour sans ou sur un muscle pas remis.
function makeItem(item, verdict, isMain, rec, goals = true) {
  const meta = EXERCISES[item.id];
  if (item.scheme) return schemeItem(item, meta, verdict, rec);
  const fix = item.fixed || (goals ? goalFix(item.id) : null);
  if (fix) return fixedItem(item, meta, fix, verdict, rec);
  const t = progressionOf(item);
  const sore = rec ? exerciseReady(item.id, rec) < 0.5 : false;
  const sets = Math.max(1, item.sets + (isMain ? 0 : verdict.setDelta) - (verdict.factor < 0.9 && isMain ? 1 : 0) - (verdict.deload ? 1 : 0) - (sore ? 1 : 0));
  // Plateau : 3 séances sans progrès → on recule de 10 % pour mieux repartir.
  const plateau = meta.type === "load" && stalled(item.id);
  return {
    id: item.id, name: meta.name, muscle: meta.muscle, type: meta.type, step: meta.step, cues: meta.cues,
    sets, reps: item.reps, rpe: item.rpe, rest: item.rest, ss: item.ss || null, plateau, sore, whyBio: item.whyBio || null,
    // pourquoi cette charge (affiché en séance) : plateau et muscle pas remis passent avant la progression
    move: plateau ? "down" : t.move, harder: t.harder || null,
    why: plateau ? "3 séances sans progrès : −10 % pour mieux repartir." : sore ? "Muscles pas encore remis : une série de moins et la charge un peu allégée." : t.why,
    weight: meta.type === "load" ? round(t.weight * verdict.factor * (plateau ? 0.9 : 1) * (sore ? 0.95 : 1), meta.step) : 0,
    goal: meta.type === "load" ? t.goal : Math.max(item.reps[0], round(t.goal * (verdict.factor < 1 ? 0.9 : 1), meta.step)),
    done: [], status: "todo", last: lastPerformance(item.id), introduced: false,
  };
}

function fixedItem(item, meta, fix, verdict, rec) {
  const sore = rec ? exerciseReady(item.id, rec) < 0.5 : false;
  const sets = Math.max(1, (item.fixed ? item.sets : fix.sets) - (sore ? 1 : 0) - (verdict.factor < 0.9 && !item.ramp ? 1 : 0));
  const weight = meta.type === "load" ? round(fix.weight * Math.min(1, verdict.factor) * (sore && !item.ramp ? 0.95 : 1), meta.step) : 0;
  return {
    id: item.id, name: meta.name, muscle: meta.muscle, type: meta.type, step: meta.step, cues: meta.cues,
    sets, reps: item.ramp ? item.reps : [fix.goal, fix.goal], rpe: item.rpe, rest: item.rest, ss: item.ss || null, plateau: false, sore,
    weight, goal: fix.goal, ramp: item.ramp || null, goalNote: fix.note || null, fixedLoad: true,
    done: [], status: "todo", last: lastPerformance(item.id), introduced: false,
  };
}

// Programme célèbre (classics.js) : charge et reps imposées série par série (« 5+ » : au maximum). Un jour sans ou un
// muscle pas remis allègent un peu les charges, jamais le nombre de séries (la série au max décide de la suite).
function schemeItem(item, meta, verdict, rec) {
  const sore = rec ? exerciseReady(item.id, rec) < 0.5 : false;
  const k = Math.min(1, verdict.factor) * (sore ? 0.95 : 1), s0 = item.scheme[0], reps = item.scheme.map(x => x.reps);
  return {
    id: item.id, name: meta.name, muscle: meta.muscle, type: meta.type, step: meta.step, cues: meta.cues,
    sets: item.scheme.length, reps: [Math.min(...reps), Math.max(...reps)], rpe: item.rpe || 8, rest: item.rest || 120, ss: null, plateau: false, sore,
    weight: meta.type === "load" ? round(s0.weight * k, meta.step) : 0, goal: s0.reps, amrap: !!s0.amrap,
    scheme: item.scheme, schemeK: k, schemeNote: item.note || null,
    done: [], status: "todo", last: lastPerformance(item.id), introduced: false,
  };
}
// Charge prescrite de la série i (avec l'allègement du jour)
export const schemeAt = (ex, i) => { const x = ex.scheme?.[i]; return x ? { weight: ex.type === "load" ? round(x.weight * (ex.schemeK || 1), ex.step) : 0, reps: x.reps, amrap: !!x.amrap } : null; };

export function stalled(id) {
  const h = exerciseHistory(id).slice(-4);
  if (h.length < 4) return false;
  const best = Math.max(...h.slice(0, -3).map(x => x.e1rm));
  return h.slice(-3).every(x => x.e1rm <= best + 0.01);
}

// Calculateur de disques : ce qu'il faut mettre de chaque côté de la barre.
export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
export function plates(total, bar = 20) {
  let side = Math.max(0, (total - bar) / 2);
  const out = [];
  for (const p of PLATES) while (side >= p - 1e-9) { out.push(p); side = +(side - p).toFixed(3); }
  return { side: out, rest: side, bar };
}

export class Session {
  // deload : semaine allégée du cycle ; light : séance allégée par la semaine adaptative (pic de charge)
  constructor(program, readiness, { deload = false, light = false } = {}) {
    this.program = program;
    this.readiness = readiness;
    this.verdict = readinessVerdict(readinessScore(readiness));
    if (deload) Object.assign(this.verdict, { deload: true, factor: Math.min(this.verdict.factor, 0.88), label: "Semaine allégée",
      text: "Semaine de récupération : charges et volume réduits pour revenir plus fort. C'est voulu !" });
    else if (light) Object.assign(this.verdict, { deload: true, factor: Math.min(this.verdict.factor, 0.95), label: "Séance allégée",
      text: "Grosse semaine : une série de moins par exercice et des charges un peu plus légères, pour progresser sans te blesser." });
    this.startedAt = Date.now();
    this.fatigue = clamp(Math.round((1 - readinessScore(readiness)) * 30), 0, 30);
    this.flags = { cut: false, stop: false, warmup: false };
    this.prs = [];
    this.log = [];
    this.history = []; // pour annuler
    this.recovery = recovery(state.sessions, this.startedAt);
    // échauffements, étirements, soins : pas de prescription d'objectif chiffré
    this.goals = !program.simple && !["mobility", "stretch", "care"].includes(program.cat);
    this.plan = program.exercises.map((item, i) => makeItem(item, this.verdict, i < 2, this.recovery, this.goals));
    this.idx = 0;
    this.adapt();
  }

  // La séance du jour, adaptée avant de commencer (js/kinesio.js) : un muscle qui aide pas remis (le bas du dos avant un
  // rowing barre) → la variante où il n'a plus ce rôle ; forme basse → les exercices secondaires en version guidée et
  // stable (les gros mouvements restent, plus légers). Programmes de l'app seulement : une séance perso n'est jamais
  // réécrite (le coach propose, un bouton remplace) ; jamais les programmes célèbres ni les charges imposées.
  adapt() {
    const p = this.program;
    if (p.simple || p.free || p.classic || ["mobility", "stretch", "care", "cardio"].includes(p.cat)) return;
    const custom = p.cat === "custom" || /^c\d/.test(String(p.id || ""));
    const allowed = EQUIP_ALLOWED[state.profile?.equipment] ?? null, low = this.verdict.factor < 0.9 && !this.verdict.deload;
    this.plan.forEach((e, i) => {
      if (e.scheme || e.fixedLoad || e.ramp) return;
      const exclude = this.plan.map(x => x.id);
      const sw = stabilizerSwap(e.id, this.recovery, { allowed, exclude }) || (low && i >= 2 ? guidedVariant(e.id, { allowed, exclude }) : null);
      if (!sw) return;
      // séance perso : une suggestion, affichée quand on arrive à l'exercice (Remplacer / Garder le mien)
      if (custom) { e.suggest = { id: sw.id, why: sw.why }; return; }
      this.plan[i] = { ...this.fresh(sw.id, e, sw.why, this.verdict.factor), adapted: true };
    });
  }
  // Un exercice qui en remplace un autre : mêmes séries (moins celles déjà faites), reps, repos ; charge de son
  // historique, sinon prudente (la moitié de l'exercice remplacé) ; la forme du jour s'applique à la charge
  fresh(altId, ref, why, factor = 1) {
    const meta = EXERCISES[altId];
    const weight = meta.type === "load" ? (ref.type === "load" ? Math.round((ref.weight || 0) * 0.5) : 10) : 0;
    return makeItem({ id: altId, sets: Math.max(1, ref.sets - (ref.done?.length || 0)), reps: ref.reps, rpe: ref.rpe, rest: ref.rest, weight, whyBio: why || null },
      { factor, setDelta: 0 }, false, this.recovery);
  }

  get current() { return this.plan[this.idx]; }
  get finished() { return !this.program.free && !this.plan.some(e => e.status === "todo"); }
  get elapsed() { return Math.floor((Date.now() - this.startedAt) / 1000); }
  get totalDone() { return this.plan.reduce((a, e) => a + e.done.length, 0); }
  get progress() {
    const total = this.plan.reduce((a, e) => a + (e.status === "skipped" ? e.done.length : Math.max(e.sets, e.done.length)), 0);
    return total ? this.totalDone / total : 0;
  }

  // Muscles pas encore remis : message de départ (les exercices concernés sont déjà allégés)
  recoveryNote() {
    const sore = this.plan.filter(e => e.sore);
    if (!sore.length || !this.recovery) return null;
    const ms = programStrain(this.program, this.recovery).filter(x => x.ready < 0.5).slice(0, 3);
    if (!ms.length) return null;
    return this.push({ kind: "warn", title: "Muscles pas encore remis",
      text: `${ms.map(x => `${x.name} ${Math.round(x.ready * 100)} %`).join(", ")} : une série de moins et charge un peu allégée sur ${sore.map(e => e.name).join(", ")}.`,
      say: `${ms.map(x => x.name).join(" et ")} pas encore récupérés : j'allège un peu ces exercices.` });
  }

  push(ev) {
    const e = { ...ev, t: Date.now() };
    this.log.unshift(e);
    if (this.log.length > 40) this.log.pop();
    return e;
  }

  // Consigne d'ouverture pour l'exercice en cours.
  intro() {
    const ex = this.current;
    if (!ex) return null;
    ex.introduced = true;
    const target = ex.type === "load" ? `${ex.weight} kilos, ${ex.goal} répétitions` : `${ex.goal} ${ex.type === "time" ? "secondes" : "répétitions"}`;
    const cue = pick(ex.cues);
    let warm = "";
    if (ex.ramp) {
      this.flags.warmup = true;
      const steps = ex.ramp.filter(r => !r.attempt), tgt = ex.ramp.find(r => r.attempt);
      warm = ex.type === "load" ? ` Test final : montée en charge ${steps.map(r => `${r.reps} × ${String(r.weight).replace(".", ",")} kg`).join(", ")}, puis la tentative à ${String(tgt.weight).replace(".", ",")} kg.`
        : ` Test final : une série facile pour te chauffer, puis le maximum : objectif ${tgt.reps}${ex.type === "time" ? " secondes" : " répétitions"}.`;
    } else if (ex.goalNote) warm = ` ${ex.goalNote}`;
    else if (ex.schemeNote) warm = ` ${ex.schemeNote}`;
    if (!this.flags.warmup && ex.type === "load" && ex.weight >= 30) {
      this.flags.warmup = true;
      const ramp = warmupSets(ex.weight, { step: ex.step || 2.5, equip: EXERCISES[ex.id]?.equip });
      if (ramp.length) warm += ` ${warmupText(ramp)}`;
    }
    const ssMates = ex.ss ? this.plan.filter(e => e.ss === ex.ss && e !== ex).map(e => e.name) : [];
    if (ssMates.length) warm += ` Superset avec ${ssMates.join(" et ")} : enchaîne sans repos.`;
    if (ex.plateau) warm += " Ça stagne depuis 3 séances : on recule de 10 % pour mieux repartir.";
    if (ex.sore) warm += " Muscles pas encore remis : une série de moins et charge un peu allégée.";
    // pourquoi cet exercice : écrit quand il remplace celui prévu, dit par le coach dans tous les cas (une phrase)
    const changed = ex.adapted && ex.whyBio ? ` ${ex.whyBio}` : "";
    return this.push({ kind: "info", title: ex.name, text: `${ex.sets} série${ex.sets > 1 ? "s" : ""} · objectif ${fmtTarget(ex)}. ${cue}${warm}${changed}`,
      say: `${ex.name}. ${ex.sets} série${ex.sets > 1 ? "s" : ""}. Objectif : ${target}. ${cue}${warm}`, bio: bioSpoken(bioOf(ex.id, ex.whyBio), ex.name) });
  }

  // Aller directement à un exercice (ordre libre).
  jump(i) {
    if (this.plan[i] && this.plan[i].status === "todo") { this.idx = i; return true; }
    return false;
  }

  logSet({ reps, rpe, pain = false, weight }) {
    const ex = this.current;
    if (!ex) return { events: [], rest: 0 };
    this.history.push(JSON.stringify({ plan: this.plan, idx: this.idx, fatigue: this.fatigue, flags: this.flags, prs: this.prs }));
    if (this.history.length > 30) this.history.shift();

    const events = [];
    const w = ex.type === "load" ? (weight ?? ex.weight) : 0;
    const [min] = ex.reps;
    ex.done.push({ weight: w, reps, rpe });

    // Record ?
    const prev = state.lifts[ex.id];
    const beat = prev && ((ex.type === "load" && e1rm(w, reps) > (prev.best || 0) + 0.01) || (ex.type !== "load" && reps > (prev.bestReps || 0)));
    if (beat && !this.prs.includes(ex.id)) {
      this.prs.push(ex.id);
      events.push(this.push({ kind: "pr", mood: "party", title: "Nouveau record !", text: `${ex.name} : ${w ? w + " kg × " : ""}${reps}${ex.type === "time" ? " s" : ""} Bravo, quelle progression !`,
        say: "Nouveau record personnel ! Incroyable." }));
    }

    const over = rpe - ex.rpe;
    this.fatigue = clamp(this.fatigue + 1.5 + Math.max(0, over) * 5 + (reps < min ? 6 : 0) - (over <= -2 ? 1.5 : 0), 0, 100);
    let rest = ex.rest + clamp(Math.round(over * 20), -30, 75);

    // Douleur : arrêt immédiat (la zone touchée, sinon l'articulation la plus chargée de l'exercice)
    if (pain) return this.painStop(typeof pain === "string" ? pain : likelyZone(ex.id), events, rest);

    if (ex.ramp) this.rampNext(ex, reps, w, events);
    else if (ex.scheme) this.schemeNext(ex, reps, w, events);
    else rest += this.autoNext(ex, { weight: w, reps, rpe }, events);

    // Fatigue globale : on retire du volume si besoin.
    if (this.fatigue >= 65 && !this.flags.cut) {
      this.flags.cut = true;
      let cut = 0;
      // d'abord les exercices dont la fonction est déjà travaillée plus tôt dans la séance (le premier garde ses séries)
      const fnOf = id => { const k = exerciseInfo(id); return k?.strength ? `${k.g}|${k.fn}` : null; };
      const todo = this.plan.filter((e, i) => i !== this.idx && e.status === "todo" && !e.scheme && e.sets > 1 && e.done.length < e.sets - 1);
      const covered = todo.filter(e => fnOf(e.id) && this.plan.slice(0, this.plan.indexOf(e)).some(x => fnOf(x.id) === fnOf(e.id)));
      (covered.length ? covered : todo).forEach(e => { e.sets--; cut++; });
      if (cut) events.push(this.push({ kind: "warn", mood: "alert", title: "J'allège la fin", text: `Fatigue élevée (${Math.round(this.fatigue)} %). Je retire une série sur ${cut} exercice(s) restant(s)${covered.length ? ", là où la fonction est déjà travaillée" : ""}.`,
        say: "Fatigue élevée. J'allège la fin de séance pour protéger ta récupération." }));
    }
    if (this.fatigue >= 90 && !this.flags.stop) {
      this.flags.stop = true;
      events.push(this.push({ kind: "down", mood: "alert", title: "Fin conseillée", text: "Réservoir vide. Termine cet exercice et on s'arrête là : tu reviendras plus fort.",
        say: "Le réservoir est vide. Termine cet exercice et on s'arrête là." }));
    }

    rest = clamp(rest, 20, 300);
    if (ex.done.length >= ex.sets) ex.status = "done";
    // Superset / circuit : on enchaîne avec l'exercice suivant du groupe, repos à la fin du tour.
    if (ex.ss && !this.flags.stop) {
      const mates = this.plan.map((e, i) => [e, i]).filter(([e]) => e.ss === ex.ss && e.status === "todo");
      if (mates.length) {
        const after = mates.find(([, i]) => i > this.idx) || mates[0];
        const endOfRound = after[1] <= this.idx;
        this.idx = after[1];
        const n = this.current;
        if (!endOfRound) {
          events.push(this.push({ kind: "info", title: "Enchaîne !", text: `Superset : ${n.name} tout de suite · ${fmtTarget(n)}`, say: `Enchaîne : ${n.name}.` }));
          return { events, rest: 0 };
        }
        events.push(this.push({ kind: "info", title: "Fin du tour", text: `Récupère, puis on repart sur ${n.name}.`, say: "Fin du tour. Récupère." }));
        return { events, rest: Math.max(rest, ex.rest) };
      }
    }
    if (ex.status === "done") {
      this.advance(events);
      rest = Math.max(rest, Math.min(90, ex.rest));
    }
    return { events, rest };
  }

  // Autorégulation (js/autoreg.js) : la série suivante d'après celle-ci. Le ressenti dit ce qu'il restait en réserve ; avec
  // la charge et les reps, on estime le maximum du moment et on règle la charge (ou les reps, quand la charge ne bouge pas)
  // pour l'objectif au ressenti visé, avec la fatigue de ton profil. Charge imposée : elle peut baisser, jamais monter ;
  // mobilité, étirements : on garde ce qui a été fait. La raison reste affichée (ex.adjust) jusqu'à la série suivante.
  // → secondes de repos en plus
  autoNext(ex, set, events) {
    // dernière série de l'exercice : rien à régler pour lui (la séance suivante partira de ces résultats)
    if (ex.done.length >= ex.sets && !this.program.free) { ex.adjust = null; return set.rpe >= 9.5 ? 20 : 0; }
    const felt = this.program.simple ? ex.rpe : set.rpe; // séances simples : pas de ressenti demandé
    const r = nextSet(ex, { ...set, rpe: felt }, { big: !!exerciseInfo(ex.id)?.big, fixed: !!ex.fixedLoad, simple: !this.goals });
    if (ex.type === "load") ex.weight = r.weight;
    ex.goal = r.goal;
    ex.est = r.est;
    ex.adjust = { move: r.move, why: r.why };
    events.push(this.push({ kind: r.kind, mood: r.kind === "up" || r.title === "Parfait" ? "happy" : undefined, title: r.title, text: r.why, say: r.say }));
    return r.rest;
  }

  // Gêne ou douleur sur l'exercice en cours : on arrête, on retient la zone (le coach la ménagera ensuite ; effaçable dans
  // « Ce que le coach sait de toi »), et on propose un remplaçant qui garde le muscle et la fonction mais épargne la zone ;
  // si rien n'est sûr, on laisse ce muscle aujourd'hui. Pas de diagnostic.
  painStop(zone, events = [], rest = 60) {
    const ex = this.current;
    if (!ex) return { events, rest: 0 };
    ex.status = "skipped";
    (this.flags.pain ||= []).push(ex.id); // pour les conseils d'après-séance
    if (zone) addMemory(state, zoneMemory(zone, ex.name), "pain");
    const allowed = EQUIP_ALLOWED[state.profile?.equipment] ?? null;
    const alt = zone && !ex.scheme ? spareAlternative(ex.id, zone, { allowed, exclude: this.plan.map(e => e.id) }) : null;
    const where = zone ? ` (${ZONE_LABELS[zone].toLowerCase()})` : "";
    // l'exercice suivant d'abord dans le journal : le message d'arrêt (et son remplaçant) reste celui affiché
    const next = [];
    this.advance(next);
    events.push(this.push({ kind: "warn", mood: "alert", title: "Stop, on arrête",
      text: `Douleur signalée${where} : on arrête ${ex.name}. ${alt ? alt.why : "Rien de sûr pour ce muscle aujourd'hui : on le laisse et on passe à la suite."} Ne force jamais sur une douleur ; si ça dure, parles-en à un professionnel.`,
      say: `Stop. On arrête ${ex.name}. ${alt ? `Remplaçant possible : ${EXERCISES[alt.id].name}.` : "On laisse ce muscle aujourd'hui."} Ne force jamais sur une douleur.`,
      swap: alt?.id || null, swapWhy: alt?.why || null }), ...next);
    return { events, rest: Math.min(rest, 90) };
  }

  // Programme célèbre : la série suivante est celle du programme ; la série au maximum est commentée
  schemeNext(ex, reps, w, events) {
    const k = ex.done.length, cur = ex.scheme[k - 1], nx = schemeAt(ex, k);
    if (cur?.amrap) {
      const u = ex.type === "time" ? " s" : " reps";
      if (reps < cur.reps) events.push(this.push({ kind: "down", title: "Moins que prévu", text: `${reps}${u} sur la série au maximum (${cur.reps} visées). Le programme en tiendra compte : pas de panique, ça arrive.`, say: "Moins que prévu. Le programme va s'adapter." }));
      else events.push(this.push({ kind: "up", mood: "party", title: reps >= cur.reps + 3 ? "Énorme !" : "Série au max réussie", text: `${reps}${u}${w ? ` à ${String(w).replace(".", ",")} kg` : ""} : ${reps >= cur.reps + 3 ? "de la marge, ça va monter." : "objectif atteint."}`, say: reps >= cur.reps + 3 ? `Énorme, ${reps} répétitions !` : "Série au max réussie." }));
    }
    if (!nx) return;
    ex.weight = nx.weight; ex.goal = nx.reps; ex.amrap = nx.amrap;
    const what = ex.type === "load" ? `${String(nx.weight).replace(".", ",")} kg × ${nx.reps}${nx.amrap ? "+" : ""}` : `${nx.reps}${nx.amrap ? "+" : ""}${ex.type === "time" ? " s" : " reps"}`;
    if (nx.amrap) events.push(this.push({ kind: "info", title: "Série au maximum", text: `${what} : le plus de reps possible, propres, en gardant 1 rep en réserve. C'est elle qui fait avancer le programme.`,
      say: `Série au maximum. ${ex.type === "load" ? `${nx.weight} kilos` : ""}. Le plus de répétitions possible, propres.` }));
    else if (!cur?.amrap) events.push(this.push({ kind: "info", title: "Série suivante", text: `${what}.`, say: `Série suivante : ${what.replace(" kg × ", " kilos, ").replace("+", "")}.` }));
  }

  // Test final : montée en charge fixée d'avance, puis la tentative ; le 2e essai monte si elle est réussie, redescend sinon
  rampNext(ex, reps, w, events) {
    const k = ex.done.length, nx = ex.ramp[k], prev = ex.ramp[k - 1];
    if (!nx) return;
    const ok = reps >= (prev?.reps || 1), load = ex.type === "load";
    if (load) ex.weight = nx.retry ? round(ok ? w + ex.step : w - 2 * ex.step, ex.step) : nx.weight;
    ex.goal = nx.retry && !load ? Math.max(nx.reps, reps + 1) : nx.reps;
    const what = load ? `${String(ex.weight).replace(".", ",")} kg × ${ex.goal}` : `${ex.goal}${ex.type === "time" ? " s" : " reps"}`;
    const title = nx.retry ? (ok ? "Réussi ! Un essai plus lourd ?" : "Deuxième essai") : nx.attempt ? "La tentative" : "Montée en charge";
    events.push(this.push({ kind: nx.attempt ? "up" : "info", mood: nx.retry && ok ? "party" : undefined, title,
      text: `${what}${nx.attempt ? " : récupère 3 à 5 minutes, concentre-toi, et donne tout." : "."}`,
      say: nx.attempt ? `${title}. ${load ? `${ex.weight} kilos` : `${ex.goal} ${ex.type === "time" ? "secondes" : "répétitions"}`}. Prends ton temps.` : `Série suivante : ${what.replace(" kg × ", " kilos, ")}.` }));
  }

  advance(events) {
    if (this.flags.stop) this.plan.forEach(e => { if (e.status === "todo") e.status = "skipped"; });
    const next = this.plan.findIndex((e, i) => i > this.idx && e.status === "todo");
    const any = next >= 0 ? next : this.plan.findIndex(e => e.status === "todo");
    if (any >= 0) {
      this.idx = any;
      const n = this.current;
      events.push(this.push({ kind: "info", title: "Exercice suivant", text: `${n.name} · ${n.sets} série${n.sets > 1 ? "s" : ""} · ${fmtTarget(n)}`, say: `Ensuite : ${n.name}.` }));
    } else if (this.program.free) {
      this.idx = this.plan.length;
      events.push(this.push({ kind: "info", title: "Et maintenant ?", text: "Ajoute un exercice, ou termine ta séance libre.", say: "Ajoute un exercice ou termine la séance." }));
    } else {
      this.idx = this.plan.length;
      events.push(this.push({ kind: "pr", mood: "party", title: "Séance terminée", text: "Mission accomplie. Belle séance !", say: "Séance terminée. Mission accomplie !" }));
    }
  }

  undo() {
    const snap = this.history.pop();
    if (!snap) return false;
    const s = JSON.parse(snap);
    Object.assign(this, { plan: s.plan, idx: s.idx, fatigue: s.fatigue, flags: s.flags, prs: s.prs });
    return true;
  }

  addSet() { const ex = this.current; if (ex) ex.sets++; }

  // Séance libre (ou ajout en cours de séance) : nouvel exercice à la fin.
  addExercise(item) {
    this.plan.push(makeItem(item, { factor: 1, setDelta: 0 }, this.plan.length < 2, this.recovery));
    this.idx = this.plan.length - 1;
  }

  // Sauvegarde / reprise (si l'app est fermée en pleine séance).
  toJSON() {
    const { program, readiness, verdict, startedAt, fatigue, flags, prs, log, plan, idx, music } = this;
    return { program, readiness, verdict, startedAt, fatigue, flags, prs, log: log.slice(0, 8), plan, idx, ...(music?.length ? { music } : {}), savedAt: Date.now() };
  }
  static restore(data) {
    const s = Object.create(Session.prototype);
    Object.assign(s, data, { history: [] });
    // le temps passé fermé ne compte pas
    if (data.savedAt) s.startedAt += Math.max(0, Date.now() - data.savedAt - 60000);
    return s;
  }

  skip() {
    const ex = this.current;
    if (!ex) return [];
    ex.status = ex.done.length ? "done" : "skipped";
    const events = [];
    this.advance(events);
    return events;
  }

  swap(altId, why = null) {
    const ex = this.current;
    if (!ex || !EXERCISES[altId]) return null;
    const meta = EXERCISES[altId];
    const item = { id: altId, sets: ex.sets - ex.done.length || 1, reps: ex.reps, rpe: ex.rpe, rest: ex.rest,
      weight: meta.type === "load" ? (ex.type === "load" ? Math.round(ex.weight * 0.5) : 10) : 0, whyBio: why };
    const fresh = makeItem(item, { factor: 1, setDelta: 0 }, true, this.recovery);
    if (ex.done.length) {
      ex.status = "done"; ex.sets = ex.done.length;
      this.plan.splice(this.idx + 1, 0, fresh);
      this.idx++;
    } else {
      this.plan[this.idx] = fresh;
    }
    return this.push({ kind: "info", title: "Remplacement", text: `On passe sur ${meta.name}.`, say: `On remplace par ${meta.name}.` });
  }

  // Remplace un exercice pas encore commencé (suggestion du coach acceptée sur une séance perso)
  replaceAt(i, altId, why = null) {
    const e = this.plan[i];
    if (!e || e.done.length || !EXERCISES[altId]) return false;
    this.plan[i] = { ...this.fresh(altId, e, why, this.verdict.factor), adapted: true };
    return true;
  }

  // Ajoute une alternative juste après l'exercice courant (après une douleur, par exemple).
  insertAlt(altId, why = null) {
    const meta = EXERCISES[altId];
    const ref = this.plan.find(e => e.id === this.flags.pain?.at(-1)) || this.plan.find(e => e.status === "skipped") || this.plan[0];
    const item = { id: altId, sets: 3, reps: ref.reps, rpe: ref.rpe, rest: ref.rest, weight: meta.type === "load" ? 10 : 0, whyBio: why };
    const pos = Math.min(this.idx, this.plan.length);
    this.plan.splice(pos, 0, makeItem(item, { factor: 1, setDelta: 0 }, true, this.recovery));
    this.idx = pos;
  }

  // Recommandation IA, bornée pour rester sûre.
  // Les mêmes règles que le moteur local (autoreg.js) : charge imposée (test, objectif chiffré) ou dernière série à la
  // limite → jamais plus lourd, et l'objectif imposé ne bouge pas. La raison affichée en séance devient celle de l'IA.
  applyAi(rec) {
    const ex = this.current;
    if (!ex || !rec) return false;
    let changed = false;
    const w0 = ex.weight, noUp = !!ex.fixedLoad || ex.done.at(-1)?.rpe >= 9.5;
    if (ex.type === "load" && typeof rec.next_weight_kg === "number" && rec.next_weight_kg > 0) {
      // −15 % au plus, +10 % et un cran au plus, sur les crans de l'exercice (l'arrondi ne dépasse pas les bornes)
      const st = ex.step || 2.5, lo = Math.ceil((ex.weight * 0.85) / st - 1e-9) * st;
      const hi = noUp ? ex.weight : Math.floor((ex.weight * 1.1 + st) / st + 1e-9) * st;
      const w = clamp(round(rec.next_weight_kg, st), Math.min(lo, ex.weight), hi);
      if (w !== ex.weight) { ex.weight = w; changed = true; }
    }
    if (!ex.fixedLoad && typeof rec.next_reps === "number" && rec.next_reps > 0) {
      const g = clamp(Math.round(rec.next_reps), ex.reps[0], ex.reps[1] + 5 * ex.step);
      if (g !== ex.goal) { ex.goal = g; changed = true; }
    }
    if (changed && typeof rec.message === "string" && rec.message.trim())
      ex.adjust = { move: ex.weight > w0 ? "up" : ex.weight < w0 ? "down" : "same", why: rec.message.trim().slice(0, 240) };
    return changed;
  }

  // La décision du moteur local après une série, que l'IA (ai.aiAdjust) valide ou corrige : repos, charge et objectif de
  // la prochaine série, et pourquoi cet exercice (sa fonction) et cette charge, pour qu'elle raisonne pareil
  localDecision(rest = 0) {
    const n = this.current;
    if (!n) return { repos_s: rest, exercice: null };
    return { repos_s: rest, exercice: n.name, prochaine_charge_kg: n.weight, prochain_objectif: n.goal, pourquoi_exercice: bioOf(n.id, n.whyBio) || null,
      fonction: fnName(n.id) || null, pourquoi_charge: n.adjust?.why || n.why || null, zones_sensibles: sensitiveZones().map(z => ZONE_LABELS[z]) };
  }

  snapshot() {
    return {
      programme: this.program.name, minutes: Math.round(this.elapsed / 60), fatigue_pct: Math.round(this.fatigue), forme: this.verdict.label,
      exercices: this.plan.map(e => ({ nom: e.name, fonction: fnName(e.id) || undefined, type: e.type, series_prevues: e.sets, cible: e.reps, rpe_cible: e.rpe,
        charge_kg: e.weight, objectif: e.goal, statut: e.status, series: e.done })),
      exercice_en_cours: this.current?.name || null,
    };
  }

  summary() {
    const sets = this.plan.flatMap(e => e.done.map(d => ({ exId: e.id, name: e.name, ...d })));
    const volume = sets.reduce((a, s) => a + s.weight * s.reps, 0);
    const xp = Math.round(volume / 50 + sets.length * 12 + this.prs.length * 60);
    const compare = this.plan.filter(e => e.done.length).map(e => {
      const sc = s => (s.weight > 0 ? e1rm(s.weight, s.reps) : s.reps);
      const best = e.done.reduce((b, s) => (sc(s) > sc(b) ? s : b), e.done[0]);
      const prevBest = e.last ? e.last.reduce((b, s) => (sc(s) > sc(b) ? s : b), e.last[0]) : null;
      const delta = prevBest ? sc(best) - sc(prevBest) : null;
      return { id: e.id, name: e.name, type: e.type, sets: e.done.length, best, prevBest, delta };
    });
    return {
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      date: this.startedAt, programId: this.program.id, name: this.program.name,
      durationSec: this.elapsed, volume: Math.round(volume), sets, prs: [...this.prs], xp,
      readiness: this.readiness, fatigue: Math.round(this.fatigue), compare, cut: this.flags.cut,
      ...(this.flags.pain?.length ? { pain: [...new Set(this.flags.pain)] } : {}),
      ...(this.music?.length ? { music: this.music.slice(0, 30) } : {}), // bande-son (music.js)
    };
  }
}
