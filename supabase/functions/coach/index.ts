// GREATNESS : le coach en ligne. Reçoit la question et le contexte du compte (profil, séances,
// records, programme…), appelle Gemini (avec la recherche Google) et renvoie la réponse en flux (SSE).
// Déployée automatiquement par GitHub Actions (.github/workflows/supabase.yml) : voir SUPABASE.md.
// Secrets (Edge Functions → Secrets) : GEMINI_API_KEY (obligatoire, gratuite sur aistudio.google.com).
// Facultatifs : AI_DAILY_LIMIT (80 messages par jour et par compte), GEMINI_MODELS, GEMINI_SEARCH_MODELS
// (listes séparées par des virgules) et GEMINI_THINKING (minimal, low, medium, high ou default).
// L'adresse du projet et la clé secrète Supabase sont fournies automatiquement par la plateforme.
const VERSION = "coach-15";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const KEY = env("GEMINI_API_KEY");
const list = (v: string) => v.split(",").map(s => s.trim()).filter(Boolean);
// Modèles, du meilleur au plus endurant. Les alias « latest » suivent le dernier Flash et Flash-Lite de
// Google. En période de forte demande, la version gratuite du dernier Flash peut rester muette ou épuiser son
// quota : Flash-Lite (très rapide) prend alors le relais, puis les Flash précédents (quotas séparés, souvent
// disponibles quand les plus récents saturent) et Gemma. Un modèle retiré (404) est sauté.
const MODELS = list(env("GEMINI_MODELS") || "gemini-flash-latest,gemini-flash-lite-latest,gemini-3.7-flash,gemini-3.6-flash,gemma-4-26b-a4b-it");
// Recherche Google, pour les questions qui demandent une info récente (actualité, prix, études…), essayée
// avant les modèles sans recherche. Le quota gratuit de Google la refuse souvent : le refus est retenu
// 15 min et la réponse vient alors sans recherche (elle marche dès que la facturation Google est activée).
const SEARCH_MODELS = list(env("GEMINI_SEARCH_MODELS") || "gemini-flash-latest,gemini-flash-lite-latest");
// Réflexion des modèles Gemini 3 et plus : « low » répond en quelques secondes au lieu d'une vingtaine.
const THINKING = env("GEMINI_THINKING") || "low";
const LIMIT = Number(env("AI_DAILY_LIMIT") || 80);
const SB = env("SUPABASE_URL").replace(/\/$/, "");
const GEMINI = "https://generativelanguage.googleapis.com/v1beta";

// Clé serveur Supabase : nouveau format (sb_secret_…) ou ancien (JWT service_role), selon le projet.
function serverKeys(): { key: string; source: string }[] {
  const out: { key: string; source: string }[] = [];
  try {
    const o = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}");
    for (const k of [o.default, ...Object.values(o)]) if (k && !out.some(x => x.key === k)) out.push({ key: String(k), source: "SUPABASE_SECRET_KEYS" });
  } catch { /* variable absente ou illisible */ }
  for (const name of ["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) if (env(name)) out.push({ key: env(name), source: name });
  return out;
}

// Règles posées par le serveur, prioritaires sur le contexte envoyé par l'app.
const GUARD = `Tu es le coach sportif de l'app GREATNESS. Réponds toujours en français, en tutoyant.
Tu es un vrai expert : entraînement de force et d'hypertrophie, programmation, technique, mobilité, nutrition sportive, sommeil et récupération. Tes réponses sont précises, chiffrées et personnalisées avec les données de l'athlète (charges, reps, records, objectif, poids de corps, historique). Réponds d'abord exactement à la question posée, puis donne le conseil concret à appliquer à la prochaine séance.
Si le message décrit une performance (ex. « 4×5 à 100 kg à l'échec »), analyse-la : effort (RPE, reps en réserve), 1RM estimé, comparaison avec ses records, puis la charge et les reps à viser la prochaine fois.
Sécurité : en cas de douleur ou de blessure, conseille d'arrêter l'exercice et de consulter un professionnel de santé ; ne pose pas de diagnostic médical ; ne donne jamais de dosage de médicament ni de produit dopant ; pas de conseils de régime extrême.
Quand tu choisis, remplaces ou retires un exercice, justifie-le en une phrase par la fonction du muscle (action articulaire, plan, position) et respecte les zones sensibles. Les repères de kinésiologie fournis (zones sensibles, fréquence et séries par muscle, bloc du cycle, fonctions du jour) sont ceux de l'app : pars d'eux.
Quand la recherche Google est disponible, utilise-la pour les infos factuelles récentes ou précises (études, actualité, produits, prix, lieux), pas pour les questions d'entraînement que les données de l'athlète suffisent à traiter. Sans recherche, réponds avec tes connaissances et signale simplement quand une info a pu changer.`;

type Msg = { role: "user" | "assistant"; content: string };
type Attempt = { model: string; search: boolean };
const enc = new TextEncoder();
const sse = (o: unknown) => enc.encode(`data: ${JSON.stringify(o)}\n\n`);
const clip = (t: unknown, n = 220) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const SSE_HEADERS = { ...CORS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
function reply(events: unknown[]) {
  return new Response(new ReadableStream({ start(c) { events.forEach(e => c.enqueue(sse(e))); c.close(); } }), { headers: SSE_HEADERS });
}

// Appel d'une fonction SQL avec la clé serveur (on essaie la suivante si une clé est refusée).
async function rpc(fn: string, args: unknown, signal?: AbortSignal): Promise<Response> {
  let res: Response | null = null;
  for (const { key } of serverKeys()) {
    res = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), "Content-Type": "application/json" },
      body: JSON.stringify(args), signal,
    });
    if (res.status !== 401 && res.status !== 403) return res;
  }
  if (!res) throw new Error("aucune clé serveur Supabase dans l'environnement");
  return res;
}

// Vérifie le jeton du compte et compte un message (quota gratuit partagé entre tous les comptes).
async function take(token: string): Promise<{ ok?: boolean; error?: string; remaining?: number | null; note?: string }> {
  const r = await rpc("gt_ai_take", { p_token: token, p_limit: LIMIT });
  if (r.ok) return await r.json();
  const body = await r.text();
  if (r.status === 404 || /PGRST202|Could not find the function/i.test(body)) {
    // 004_ai.sql pas encore lancé : on vérifie au moins le jeton
    const u = await rpc("gt_user", { p_token: token });
    if (!u.ok) throw new Error(`gt_user ${u.status} ${clip(await u.text())}`);
    if (!(await u.json())) return { error: "BAD_TOKEN" };
    return { ok: true, remaining: null, note: "compteur absent : lance supabase/004_ai.sql" };
  }
  throw new Error(`gt_ai_take ${r.status} ${clip(body)}`);
}

// Gemini veut une conversation qui commence par l'utilisateur et alterne les rôles.
function contents(messages: Msg[]) {
  const out: { role: string; parts: { text: string }[] }[] = [];
  for (const m of messages) {
    const role = m.role === "assistant" ? "model" : "user";
    if (!out.length && role === "model") continue;
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts[0].text += "\n\n" + m.content;
    else out.push({ role, parts: [{ text: m.content }] });
  }
  return out;
}

const isGemma = (model: string) => /gemma/i.test(model);
// Mémoire de l'instance (elle sert plusieurs requêtes de suite) : modèles qui refusent le réglage de
// réflexion, et recherche refusée par le quota (on n'insiste pas pendant 15 min).
const noThinking = new Set<string>();
const searchBlocked = new Map<string, number>();
// Modèle surchargé (503) ou muet : passé en dernier pendant 10 min, pour ne pas le réattendre à chaque message.
const slowUntil = new Map<string, number>();
const isSlow = (model: string) => (slowUntil.get(model) ?? 0) > Date.now();
// État des modèles partagé entre les instances (table gt_ai_models, 009_ai_models.sql) : lu au début de chaque
// requête (en même temps que le compteur), mis à jour à chaque panne et quand un modèle signalé répond à nouveau.
// Sans la table, chaque instance garde sa propre mémoire.
const flagged = new Set<string>();
async function loadModels() {
  try {
    const r = await rpc("gt_ai_models_get", {}, AbortSignal.timeout(1500));
    if (!r.ok) return;
    const now = Date.now();
    for (const [m, v] of Object.entries((await r.json()) || {}) as [string, { slow?: number; search?: number }][]) {
      if ((v?.slow ?? 0) > now) { slowUntil.set(m, Math.max(slowUntil.get(m) ?? 0, v.slow!)); flagged.add(m); }
      if ((v?.search ?? 0) > now) searchBlocked.set(m, Math.max(searchBlocked.get(m) ?? 0, v.search!));
    }
  } catch { /* table absente ou base lente : mémoire locale seulement */ }
}
function remember(model: string, kind: "slow" | "search" | "ok", ms = 0) {
  if (kind === "slow") { slowUntil.set(model, Date.now() + 10 * 60e3); flagged.add(model); }
  else if (kind === "search") searchBlocked.set(model, Date.now() + 15 * 60e3);
  else { slowUntil.delete(model); flagged.delete(model); }
  const p = rpc("gt_ai_models_mark", { p_model: model, p_kind: kind, p_ms: Math.round(ms) }, AbortSignal.timeout(3000)).catch(() => {});
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(p); // la réponse peut partir avant la fin de l'écriture
}
const thinks = (model: string) => THINKING !== "default" && !noThinking.has(model) && !/lite|gemma|gemini-[12]\./i.test(model);

// La question demande-t-elle une info récente ou introuvable dans les données de l'athlète ?
const WEB = /\b(actu|actus|actualites?|news|recemment|recente?s?|derni(er|ere|ers|eres) (etudes?|recherches?|nouvelles?|versions?|sorties?)|etudes?|meta-analyses?|selon (la science|les etudes|les chercheurs)|prix|couts?|coute|tarifs?|promos?|acheter|achat|ou trouver|magasins?|boutiques?|marques?|avis sur|comparatif|horaires?|adresse|pres de chez|meteo|match|tournoi|championnats?|jeux olympiques|record du monde|qui a gagne|transferts?|sites?|liens?|videos?|youtube|internet|google|cherche sur|20[2-9]\d)\b/;
const wantsWeb = (text: string) => WEB.test(text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

// App en anglais (champ « lang » de la requête) : réponses et contenus en anglais
const EN_MARK = "[lang:en]";
const GUARD_EN = GUARD.replace("Réponds toujours en français, en tutoyant.", "Answer ALWAYS in English, in a friendly, informal tone (the app is set to English; the data below may be in French).");
const EN_TASK = "\n\nIMPORTANT: the app is set to English. Write every name, note and text of your answer in English (US).";
// deno-lint-ignore no-explicit-any
const taskNote = (input: any) => (input?.lang === "en" ? EN_TASK : "");

function requestBody(model: string, search: boolean, system: string, messages: Msg[]) {
  const en = system.includes(EN_MARK);
  const sys = `${en ? GUARD_EN : GUARD}\n\n${system.replace(EN_MARK, "")}`.trim();
  const conv = contents(messages);
  // Gemma n'accepte ni consignes système ni recherche : les consignes passent dans le premier message.
  if (isGemma(model)) {
    conv[0].parts[0].text = `${sys}\n\n---\n\n${conv[0].parts[0].text}`;
    return { contents: conv, generationConfig: { maxOutputTokens: 8192 } };
  }
  return {
    systemInstruction: { parts: [{ text: sys }] },
    contents: conv,
    ...(search ? { tools: [{ google_search: {} }] } : {}),
    generationConfig: { maxOutputTokens: 16384, ...(thinks(model) ? { thinkingConfig: { thinkingLevel: THINKING } } : {}) },
  };
}

// Ordre des essais : avec la recherche Google d'abord si la question en a besoin, puis sans.
function plan(web: boolean): Attempt[] {
  const now = Date.now(), out: Attempt[] = [];
  const order = (models: string[]) => [...models.filter(m => !isSlow(m)), ...models.filter(isSlow)];
  if (web) for (const model of order(SEARCH_MODELS)) if (!isGemma(model) && (searchBlocked.get(model) ?? 0) < now) out.push({ model, search: true });
  for (const model of order(MODELS)) out.push({ model, search: false });
  return out;
}
const errMsg = (t: string) => { try { return String(JSON.parse(t)?.error?.message ?? t); } catch { return t; } };

async function gemini(model: string, body: unknown, stream: boolean, signal?: AbortSignal) {
  const url = `${GEMINI}/models/${model}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`;
  return await fetch(url, { method: "POST", headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
}

// Lit le flux SSE de Gemini : un objet JSON par ligne « data: ».
async function* readGemini(res: Response) {
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let buf = "";
  const parse = (line: string) => {
    line = line.trim();
    if (!line.startsWith("data:")) return null;
    try { return JSON.parse(line.slice(5)); } catch { return null; }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const chunk = parse(buf.slice(0, i)); buf = buf.slice(i + 1);
      if (chunk) yield chunk;
    }
  }
  const chunk = parse(buf);
  if (chunk) yield chunk;
}

// deno-lint-ignore no-explicit-any
function chunkInfo(chunk: any) {
  if (chunk?.error) throw new Error(`${chunk.error.code ?? ""} ${clip(chunk.error.message, 160)}`);
  const cand = chunk?.candidates?.[0];
  // deno-lint-ignore no-explicit-any
  const parts: any[] = cand?.content?.parts ?? [];
  return {
    text: parts.filter(p => typeof p.text === "string" && !p.thought).map(p => p.text).join(""),
    // deno-lint-ignore no-explicit-any
    sources: (cand?.groundingMetadata?.groundingChunks ?? []).filter((g: any) => g.web?.uri).map((g: any) => [g.web.uri, g.web.title || g.web.uri] as [string, string]),
    blocked: ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(cand?.finishReason) || !!chunk?.promptFeedback?.blockReason,
    finish: String(cand?.finishReason || ""),
    version: String(chunk?.modelVersion || ""),
  };
}

// Le cœur : essaie les modèles dans l'ordre et relaie le texte au fil de l'eau.
// Quota épuisé, modèle absent, panne, lenteur ou réponse vide : on passe à l'essai suivant.
// Délais avant le premier mot : 7 s pour le meilleur modèle (sinon un plus rapide prend le relais), 25 s
// pour les suivants ; puis 30 s sans nouvelles en cours de réponse, et une limite totale (la plateforme
// coupe une requête au bout de 150 s).
const PRIMARY_MS = Number(env("GEMINI_PRIMARY_MS") || 7_000), FIRST_MS = Number(env("GEMINI_FIRST_MS") || 25_000);
const STALL_MS = Number(env("GEMINI_STALL_MS") || 30_000);
type Run = { model: string; version: string; err: string; cut: boolean; blocked: boolean; ttft: number; tries: string[]; sources: Map<string, string> };
async function* converse(system: string, messages: Msg[], web: boolean, run: Run, budgetMs = 120_000) {
  const skip = new Set<string>();
  const t0 = Date.now(), deadline = t0 + budgetMs;
  const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
  const queue = plan(web), retried = new Set<string>();
  while (queue.length) {
    const a = queue.shift()!;
    if (skip.has(a.model)) continue;
    if (deadline - Date.now() < 8_000) { run.err ||= "temps maximal dépassé"; return; }
    const label = `Gemini ${a.model}${a.search ? " + recherche" : ""}`;
    const ctrl = new AbortController(), s = Date.now();
    const firstMs = !a.search && a.model === MODELS[0] ? PRIMARY_MS : FIRST_MS;
    let timer = setTimeout(() => ctrl.abort(), Math.min(firstMs, deadline - Date.now()));
    let got = 0;
    try {
      let res: Response;
      try { res = await gemini(a.model, requestBody(a.model, a.search, system, messages), true, ctrl.signal); }
      catch (e) {
        run.err = `${label} : ${ctrl.signal.aborted ? `pas de réponse en ${secs(Date.now() - s)}` : clip((e as Error).message)}`;
        run.tries.push(`${label} → ${ctrl.signal.aborted ? "délai dépassé" : "erreur réseau"} (${secs(Date.now() - s)})`);
        console.error(run.err);
        if (ctrl.signal.aborted) { skip.add(a.model); remember(a.model, "slow"); } // trop lent : modèle suivant
        continue;
      }
      if (!res.ok || !res.body) {
        const t = errMsg(await res.text().catch(() => ""));
        run.err = `${label} : HTTP ${res.status} ${clip(t, 240)}`;
        run.tries.push(`${label} → HTTP ${res.status} (${secs(Date.now() - s)}) ${clip(t, 140)}`);
        console.error(run.err);
        if (res.status === 400 && /thinking/i.test(t) && !noThinking.has(a.model)) {
          noThinking.add(a.model); // ce modèle ne connaît pas le réglage de réflexion : on réessaie sans
          queue.unshift(a);
        } else if (a.search && (res.status === 429 || (res.status === 400 && /search|grounding|tool/i.test(t)))) {
          remember(a.model, "search"); // quota de la recherche : le modèle reste utilisable sans
        } else if ([401, 403, 404, 429].includes(res.status) || (res.status === 400 && /API[_ ]KEY/i.test(t))) {
          skip.add(a.model);
        } else if (res.status >= 500) {
          // surcharge chez Google (503) : on passe au modèle suivant ; s'il n'y en a plus, un nouvel essai 1 s plus tard
          remember(a.model, "slow");
          if (!queue.some(x => !skip.has(x.model)) && !retried.has(label) && deadline - Date.now() > 15_000) {
            retried.add(label);
            await new Promise(r => setTimeout(r, 1000));
            queue.unshift(a);
          }
        }
        continue;
      }
      try {
        for await (const chunk of readGemini(res)) {
          clearTimeout(timer);
          timer = setTimeout(() => ctrl.abort(), STALL_MS);
          const info = chunkInfo(chunk);
          if (info.version) run.version = info.version;
          for (const [url, title] of info.sources) run.sources.set(url, title);
          if (info.blocked) run.blocked = true;
          if (info.text) {
            if (!got) run.ttft = Date.now() - t0;
            got += info.text.length;
            yield info.text;
          }
        }
      } catch (e) {
        const silent = ctrl.signal.aborted;
        run.err = `${label} : ${got ? "flux interrompu" : "pas de réponse"} (${silent ? (got ? `plus rien pendant ${secs(STALL_MS)}` : `rien en ${secs(Date.now() - s)}`) : clip((e as Error).message)})`;
        console.error(run.err);
        if (got) run.cut = true;
        else if (silent) { skip.add(a.model); remember(a.model, "slow"); }
      }
      run.tries.push(`${label} → ${got ? `${got} caractères` : "réponse vide"}${run.cut ? " (coupée)" : ""} (${secs(Date.now() - s)})`);
      if (got) { run.model = a.model; if (flagged.has(a.model) && !run.cut) remember(a.model, "ok", Date.now() - s); return; }
      if (!run.err.startsWith(label)) run.err = `${label} : réponse vide${run.blocked ? " (bloquée par le filtre de sécurité)" : ""}`;
    } finally {
      clearTimeout(timer);
      ctrl.abort(); // libère la connexion si la réponse n'a pas été lue jusqu'au bout
    }
  }
}

const newRun = (): Run => ({ model: "", version: "", err: "", cut: false, blocked: false, ttft: 0, tries: [], sources: new Map() });
const topSources = (run: Run) => [...run.sources].slice(0, 5).map(([url, title]) => ({ url, title }));

// Réponse en flux pour l'app. Un « ping » toutes les 8 s garde la connexion ouverte pendant que Gemini réfléchit.
function chat(system: string, messages: Msg[], web: boolean, quota: { remaining?: number | null; note?: string }) {
  let closed = false;
  return new Response(new ReadableStream({
    async start(c) {
      const send = (bytes: Uint8Array) => { if (!closed) try { c.enqueue(bytes); } catch { closed = true; } };
      const ping = setInterval(() => send(enc.encode(": ping\n\n")), 8000);
      const run = newRun();
      let sent = 0;
      try {
        for await (const t of converse(system, messages, web, run)) {
          if (closed) break; // l'app a fermé la connexion
          sent += t.length; send(sse({ t }));
        }
      } catch (e) {
        run.err = `erreur interne : ${clip((e as Error).message)}`;
        console.error(e);
      }
      clearInterval(ping);
      if (sent) send(sse({ done: true, model: run.model, version: run.version, cut: run.cut, remaining: quota.remaining ?? null, blocked: run.blocked, note: quota.note, sources: topSources(run) }));
      else send(sse({ error: "DOWN", detail: run.err || "aucun modèle Gemini n'a répondu" }));
      if (!closed) { closed = true; c.close(); }
    },
    cancel() { closed = true; },
  }), { headers: SSE_HEADERS });
}

// Diagnostic complet, appelé par GitHub Actions après chaque déploiement (en-tête x-diag-token).
// Rapport ligne par ligne (une ligne JSON par étape, envoyée dès qu'elle est prête), avec des délais
// maximaux : il arrive toujours au bout. Ne contient aucun secret, seulement leur présence et leur format.
function diagnose() {
  let closed = false;
  return new Response(new ReadableStream({
    async start(c) {
      const write = (s: string) => { if (!closed) try { c.enqueue(enc.encode(s)); } catch { closed = true; } };
      const line = (o: unknown) => write(JSON.stringify(o) + "\n");
      const ping = setInterval(() => write("\n"), 5000);
      const t0 = Date.now();
      let ok = false;
      try {
        const keys = serverKeys(), k = keys[0]?.key || "";
        line({
          step: "configuration", version: VERSION,
          gemini_key: { present: !!KEY, length: KEY.length, prefix: KEY.slice(0, 3) },
          server_key: { sources: keys.map(x => x.source), format: k.startsWith("sb_secret_") ? "sb_secret" : k.startsWith("eyJ") ? "jwt" : k ? "autre" : "absente" },
          supabase_url: SB ? "présente" : "ABSENTE", models: MODELS, search_models: SEARCH_MODELS, thinking: THINKING, daily_limit: LIMIT,
        });
        try {
          const r = await rpc("gt_ai_take", { p_token: "diagnostic", p_limit: LIMIT });
          line({ step: "compteur", result: `HTTP ${r.status} ${clip(await r.text(), 160)}` });
        } catch (e) { line({ step: "compteur", error: clip((e as Error).message) }); }
        try {
          const s = Date.now();
          const r = await fetch(`${GEMINI}/models?pageSize=1000`, { headers: { "x-goog-api-key": KEY }, signal: AbortSignal.timeout(20_000) });
          const t = await r.text();
          if (r.ok) {
            // deno-lint-ignore no-explicit-any
            const all: any[] = JSON.parse(t).models || [];
            line({ step: "modèles disponibles", ms: Date.now() - s, models: all.filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
              .map(m => String(m.name).replace("models/", "")).filter(n => /flash|pro|gemma/i.test(n)) });
          } else line({ step: "modèles disponibles", error: `HTTP ${r.status} ${clip(t, 300)}` });
        } catch (e) { line({ step: "modèles disponibles", error: clip((e as Error).message) }); }
        // Le vrai chemin du chat, avec deux questions types : une d'entraînement (sans recherche)
        // et une d'actualité (recherche Google), en parallèle. On repart de zéro : refus retenus oubliés.
        searchBlocked.clear();
        noThinking.clear();
        slowUntil.clear();
        flagged.clear();
        const probe = async (name: string, question: string) => {
          const s = Date.now(), run = newRun();
          let text = "", chunks = 0;
          try {
            const web = wantsWeb(question);
            for await (const t of converse("Athlète : Alex, 80 kg, objectif force. Développé couché : record 100 kg × 3.", [{ role: "user", content: question }], web, run, 65_000)) { text += t; chunks++; }
          } catch (e) { run.err = `erreur interne : ${clip((e as Error).message)}`; }
          const answered = !!text.trim();
          line({ step: name, answered, model: run.model, version: run.version, first_text_ms: run.ttft, ms: Date.now() - s, chunks, chars: text.length, sources: run.sources.size, tries: run.tries, ...(answered ? { sample: clip(text, 200) } : { error: run.err }) });
          return answered;
        };
        const meal = async () => {
          const s = Date.now();
          try {
            const j = await (await food({ text: "200 g de blanc de poulet, 150 g de riz et une pomme" }, { remaining: null })).json();
            line({ step: "repas (IA)", answered: !j.error, model: j.model, ms: Date.now() - s, items: j.items?.length ?? 0, ...(j.error ? { error: j.detail } : { sample: clip(JSON.stringify(j.items), 200) }) });
          } catch (e) { line({ step: "repas (IA)", answered: false, error: clip((e as Error).message) }); }
        };
        const lookup = async () => {
          const s = Date.now();
          try {
            const j = await (await food({ text: "pho", mode: "info" }, { remaining: null })).json();
            line({ step: "aliment (IA)", answered: !j.error, model: j.model, ms: Date.now() - s, foods: j.foods?.length ?? 0, ...(j.error ? { error: j.detail } : { sample: clip(JSON.stringify(j.foods), 200) }) });
          } catch (e) { line({ step: "aliment (IA)", answered: false, error: clip((e as Error).message) }); }
        };
        const [coach] = await Promise.all([
          probe("chat (entraînement)", "J'ai fait 4×5 au développé couché à 100 kg, la dernière série à l'échec. Je mets combien la prochaine fois ?"),
          probe("chat (actualité, recherche Google)", "Quelles sont les dernières études sur la créatine ? Cite tes sources."),
          meal(),
          lookup(),
        ]);
        ok = coach;
        // Un essai court par modèle (sans recherche), en parallèle, 35 s maximum chacun ; plus deux candidats
        // et le meilleur modèle sans réglage de réflexion, pour comparer leur réactivité
        const probes = [...MODELS.map(model => ({ model, thinking: true })), { model: MODELS[0], thinking: false },
          ...["gemini-3.5-flash", "gemini-3.6-flash", "gemini-3.8-flash"].filter(m => !MODELS.includes(m)).map(model => ({ model, thinking: true }))];
        const tests = await Promise.all(probes.map(async ({ model, thinking }) => {
          const s = Date.now(), name = `essai ${model}${thinking ? "" : " (réflexion par défaut)"}`;
          try {
            const body = requestBody(model, false, "Test technique.", [{ role: "user", content: "Réponds seulement : OK" }]);
            // deno-lint-ignore no-explicit-any
            if (!thinking) delete (body.generationConfig as any).thinkingConfig;
            const r = await gemini(model, body, false, AbortSignal.timeout(35_000));
            const t = await r.text();
            let reply = "", version = "";
            try { const j = JSON.parse(t); reply = chunkInfo(j).text; version = j.modelVersion || ""; } catch { /* corps non JSON */ }
            return { step: name, status: r.status, ms: Date.now() - s, ...(r.ok ? { version, reply: clip(reply, 60) } : { error: clip(errMsg(t), 300) }) };
          } catch (e) {
            return { step: name, ms: Date.now() - s, error: (e as Error).name === "TimeoutError" ? "pas de réponse en 35 s" : clip((e as Error).message) };
          }
        }));
        tests.forEach(line);
      } catch (e) { line({ step: "erreur interne", error: clip((e as Error).message) }); }
      clearInterval(ping);
      line({ ok, ms: Date.now() - t0 });
      if (!closed) { closed = true; c.close(); }
    },
    cancel() { closed = true; },
  }), { headers: { ...CORS, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" } });
}

/* ---------- Repas : estimation nutritionnelle d'une description ou d'une photo (réponse JSON) ---------- */
const FOOD_MODELS = list(env("GEMINI_FOOD_MODELS") || "gemini-flash-lite-latest,gemini-flash-latest,gemini-3.7-flash,gemini-3.6-flash");
const FOOD_PROMPT = `Tu es nutritionniste. On te décrit un repas (texte) ou on te montre sa photo. Liste les aliments, estime leur quantité en grammes (millilitres pour les boissons) et leurs valeurs nutritionnelles POUR CETTE QUANTITÉ (pas pour 100 g).
Règles : noms courts et génériques en français, comme dans la table CIQUAL (« Riz blanc cuit », « Blanc de poulet », « Huile d'olive ») ; quantité non précisée → portion adulte standard ; plat classique → un seul élément (« Pizza margherita, 1/2 ») ; sinon ses composants principaux ; pense à l'huile de cuisson, aux sauces et aux boissons mentionnées ou visibles ; sur une photo, estime les quantités d'après la taille de l'assiette et des couverts ; valeurs réalistes (tables CIQUAL ou USDA). Si ce n'est pas de la nourriture, renvoie une liste vide et explique-le dans la note. La note (facultative, une phrase) signale une incertitude utile.`;
// Un aliment, un plat ou un produit cherché par son nom : valeurs pour 100 g et portion habituelle
const INFO_PROMPT = `Tu es nutritionniste. On te donne le nom d'un aliment, d'un plat (de n'importe quel pays) ou d'un produit de marque, parfois mal orthographié ou dans une autre langue. Donne ses valeurs nutritionnelles moyennes POUR 100 g (100 ml pour une boisson), d'après les tables CIQUAL ou USDA, ou l'emballage pour un produit de marque connu, et sa portion habituelle (nom de la portion et grammes).
Règles : nom court et clair en français (corrige l'orthographe) ; marque seulement pour un produit de marque ; aliment tel qu'on le mange (cuit pour les féculents, viandes et poissons, sauf si « cru » ou « sec » est précisé) ; nom ambigu → 2 à 4 variantes courantes (ex. « pho » : au bœuf, au poulet), sinon une seule ; liquid = vrai pour une boisson ; valeurs cohérentes (kcal ≈ 4 × protéines + 4 × glucides + 9 × lipides, sauf alcool). Si ce n'est pas un aliment, renvoie une liste vide et explique-le dans la note.`;
const INFO_SCHEMA = {
  type: "OBJECT",
  properties: {
    foods: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" }, brand: { type: "STRING" }, kcal: { type: "NUMBER" }, protein: { type: "NUMBER" }, carbs: { type: "NUMBER" },
          fat: { type: "NUMBER" }, fiber: { type: "NUMBER" }, sugars: { type: "NUMBER" }, salt: { type: "NUMBER" },
          portion_label: { type: "STRING" }, portion_grams: { type: "NUMBER" }, liquid: { type: "BOOLEAN" },
        },
        required: ["name", "kcal", "protein", "carbs", "fat", "portion_label", "portion_grams"],
      },
    },
    note: { type: "STRING" },
  },
  required: ["foods"],
};
const FOOD_SCHEMA = {
  type: "OBJECT",
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" }, grams: { type: "NUMBER" }, kcal: { type: "NUMBER" },
          protein: { type: "NUMBER" }, carbs: { type: "NUMBER" }, fat: { type: "NUMBER" }, fiber: { type: "NUMBER" },
        },
        required: ["name", "grams", "kcal", "protein", "carbs", "fat"],
      },
    },
    note: { type: "STRING" },
  },
  required: ["items"],
};
const bound = (v: unknown, max: number) => { const n = Number(v); return isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 10) / 10)) : 0; };

async function food(input: { text?: string; mode?: string; image?: { mime?: string; data?: string } }, quota: { remaining?: number | null }) {
  const info = input.mode === "info";
  const text = String(input.text || "").slice(0, info ? 120 : 2000).trim();
  const img = info ? null : input.image;
  const photo = img && typeof img.data === "string" && /^image\/(jpeg|png|webp)$/.test(String(img.mime)) ? img : null;
  if (!text && !photo) return json({ error: "BAD_REQUEST", detail: "décris le repas ou ajoute une photo" });
  if (photo && photo.data!.length > 3_000_000) return json({ error: "BAD_REQUEST", detail: "photo trop lourde" });
  const parts = [
    ...(photo ? [{ inline_data: { mime_type: photo.mime, data: photo.data } }] : []),
    { text: text || "Analyse ce repas." },
  ];
  const tries: string[] = [];
  let err = "";
  const deadline = Date.now() + 100_000;
  for (const model of [...FOOD_MODELS.filter(m => !isSlow(m)), ...FOOD_MODELS.filter(isSlow)]) {
    if (deadline - Date.now() < 10_000) break;
    const s = Date.now();
    const body = {
      systemInstruction: { parts: [{ text: (info ? INFO_PROMPT : FOOD_PROMPT) + taskNote(input) }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseSchema: info ? INFO_SCHEMA : FOOD_SCHEMA, maxOutputTokens: 4096, ...(thinks(model) ? { thinkingConfig: { thinkingLevel: THINKING } } : {}) },
    };
    try {
      const r = await gemini(model, body, false, AbortSignal.timeout(Math.min(30_000, deadline - Date.now())));
      const t = await r.text();
      if (!r.ok) {
        err = `Gemini ${model} : HTTP ${r.status} ${clip(errMsg(t), 200)}`;
        tries.push(`${model} → HTTP ${r.status}`);
        if (r.status >= 500) remember(model, "slow");
        continue;
      }
      const out = JSON.parse(chunkInfo(JSON.parse(t)).text || "{}");
      if (info) {
        // deno-lint-ignore no-explicit-any
        const foods = (Array.isArray(out.foods) ? out.foods : []).slice(0, 4).map((x: any) => ({
          name: clip(x?.name, 60) || "Aliment", brand: clip(x?.brand, 40), kcal: bound(x?.kcal, 900), protein: bound(x?.protein, 100), carbs: bound(x?.carbs, 100),
          fat: bound(x?.fat, 100), fiber: bound(x?.fiber, 100), sugars: bound(x?.sugars, 100), salt: bound(x?.salt, 100),
          portion_label: clip(x?.portion_label, 30) || "portion", portion_grams: bound(x?.portion_grams, 2000), liquid: !!x?.liquid,
        })).filter((x: { kcal: number; protein: number; carbs: number; fat: number }) => x.kcal > 0 || x.protein + x.carbs + x.fat > 0);
        return json({ foods, note: clip(out.note, 240), model, remaining: quota.remaining ?? null, ms: Date.now() - s });
      }
      // deno-lint-ignore no-explicit-any
      const items = (Array.isArray(out.items) ? out.items : []).slice(0, 30).map((x: any) => ({
        name: clip(x?.name, 60) || "Aliment", grams: bound(x?.grams, 5000), kcal: bound(x?.kcal, 6000),
        protein: bound(x?.protein, 500), carbs: bound(x?.carbs, 800), fat: bound(x?.fat, 500), fiber: bound(x?.fiber, 150),
      })).filter((x: { grams: number; kcal: number }) => x.grams > 0 || x.kcal > 0);
      return json({ items, note: clip(out.note, 240), model, remaining: quota.remaining ?? null, ms: Date.now() - s });
    } catch (e) {
      const timeout = (e as Error).name === "TimeoutError";
      err = `Gemini ${model} : ${timeout ? "pas de réponse à temps" : clip((e as Error).message)}`;
      tries.push(`${model} → ${timeout ? "délai dépassé" : "réponse illisible"}`);
      if (timeout) remember(model, "slow");
    }
  }
  console.error("repas", tries.join(" ; "));
  return json({ error: "DOWN", detail: err || "aucun modèle n'a répondu" });
}

/* ---------- Coach vidéo : technique d'après des images d'une vidéo (réponse JSON) ---------- */
const FORM_MODELS = list(env("GEMINI_FORM_MODELS") || "gemini-flash-latest,gemini-3.8-flash,gemini-3.7-flash,gemini-flash-lite-latest");
const FORM_PROMPT = `Tu es coach de musculation diplômé, spécialiste de la technique. On te montre des images extraites d'une vidéo, dans l'ordre chronologique (environ une par seconde), d'une personne qui fait l'exercice indiqué.
Analyse sa technique : posture, amplitude, alignements (dos, tête, genoux, hanches, coudes, poignets), trajectoire de la charge, stabilité et tempo apparent. Juge seulement ce que tu vois ; si l'angle de vue ne permet pas de juger un point, dis-le dans « view ».
Si les images ne montrent personne ou un autre exercice, dis-le dans « verdict », mets score à 0 et laisse good et fix vides.
Réponds en français, tutoie, phrases courtes et concrètes, sans jargon inutile.
- score : note de technique de 0 à 100 (90+ : excellente ; 70-89 : bonne, détails à soigner ; 50-69 : défauts nets ; moins de 50 : risqué).
- verdict : une phrase de bilan.
- good : 1 à 3 points positifs.
- fix : 0 à 3 corrections, de la plus importante à la moins importante : frame (numéro de l'image où le défaut se voit le mieux, à partir de 1), issue (le défaut, 2 à 6 mots), why (pourquoi c'est important, une phrase), cue (consigne à se dire pendant le mouvement, 3 à 8 mots).
- safety : un risque de blessure net s'il y en a un (une phrase), sinon vide.
- drill : un exercice ou un réglage pour corriger le défaut principal (une phrase), sinon vide.
- view : conseil pour mieux filmer la prochaine fois si l'angle ou le cadrage gêne l'analyse, sinon vide.`;
const FORM_SCHEMA = {
  type: "OBJECT",
  properties: {
    score: { type: "NUMBER" }, verdict: { type: "STRING" },
    good: { type: "ARRAY", items: { type: "STRING" } },
    fix: { type: "ARRAY", items: { type: "OBJECT", properties: { frame: { type: "NUMBER" }, issue: { type: "STRING" }, why: { type: "STRING" }, cue: { type: "STRING" } }, required: ["issue", "why", "cue"] } },
    safety: { type: "STRING" }, drill: { type: "STRING" }, view: { type: "STRING" },
  },
  required: ["score", "verdict", "good", "fix"],
};

// deno-lint-ignore no-explicit-any
async function formCheck(input: any, quota: { remaining?: number | null }) {
  const raw = Array.isArray(input.frames) ? input.frames.slice(0, 40) : [];
  // deno-lint-ignore no-explicit-any
  const frames = raw.filter((f: any) => f && typeof f.data === "string" && /^image\/(jpeg|png|webp)$/.test(String(f.mime))).slice(0, 16);
  if (frames.length < 2) return json({ error: "BAD_REQUEST", detail: "il faut au moins 2 images de la vidéo" });
  // deno-lint-ignore no-explicit-any
  if (frames.reduce((a: number, f: any) => a + f.data.length, 0) > 5_000_000) return json({ error: "BAD_REQUEST", detail: "images trop lourdes" });
  const ex = clip(input.exercise, 80) || "exercice de musculation";
  const cues = (Array.isArray(input.cues) ? input.cues : []).slice(0, 5).map((c: unknown) => clip(c, 140)).filter(Boolean);
  const note = clip(input.note, 300);
  const parts = [
    // deno-lint-ignore no-explicit-any
    ...frames.flatMap((f: any, i: number) => [{ text: `Image ${i + 1}` }, { inline_data: { mime_type: f.mime, data: f.data } }]),
    { text: `Exercice : ${ex}.${cues.length ? `\nPoints techniques de référence : ${cues.join(" ")}` : ""}${note ? `\nQuestion de l'athlète : ${note}` : ""}\nAnalyse sa technique.` },
  ];
  const tries: string[] = [];
  let err = "";
  const deadline = Date.now() + 110_000;
  for (const model of [...FORM_MODELS.filter(m => !isSlow(m)), ...FORM_MODELS.filter(isSlow)]) {
    if (deadline - Date.now() < 12_000) break;
    const s = Date.now();
    const body = {
      systemInstruction: { parts: [{ text: FORM_PROMPT + taskNote(input) }] },
      contents: [{ role: "user", parts }],
      generationConfig: { responseMimeType: "application/json", responseSchema: FORM_SCHEMA, maxOutputTokens: 4096, ...(thinks(model) ? { thinkingConfig: { thinkingLevel: THINKING } } : {}) },
    };
    try {
      const r = await gemini(model, body, false, AbortSignal.timeout(Math.min(45_000, deadline - Date.now())));
      const t = await r.text();
      if (!r.ok) {
        err = `Gemini ${model} : HTTP ${r.status} ${clip(errMsg(t), 200)}`;
        tries.push(`${model} → HTTP ${r.status}`);
        if (r.status >= 500 || r.status === 429) remember(model, "slow");
        continue;
      }
      const out = JSON.parse(chunkInfo(JSON.parse(t)).text || "{}");
      const n = frames.length;
      // deno-lint-ignore no-explicit-any
      const fix = (Array.isArray(out.fix) ? out.fix : []).slice(0, 3).map((x: any) => ({
        issue: clip(x?.issue, 60), why: clip(x?.why, 220), cue: clip(x?.cue, 80),
        frame: Number.isFinite(+x?.frame) && +x.frame >= 1 && +x.frame <= n ? Math.round(+x.frame) : null,
      })).filter((x: { issue: string }) => x.issue);
      if (flagged.has(model)) remember(model, "ok", Date.now() - s);
      return json({
        score: Math.max(0, Math.min(100, Math.round(+out.score || 0))), verdict: clip(out.verdict, 240),
        good: (Array.isArray(out.good) ? out.good : []).slice(0, 3).map((g: unknown) => clip(g, 160)).filter(Boolean), fix,
        safety: clip(out.safety, 240), drill: clip(out.drill, 240), view: clip(out.view, 200),
        model, remaining: quota.remaining ?? null, ms: Date.now() - s,
      });
    } catch (e) {
      const timeout = (e as Error).name === "TimeoutError";
      err = `Gemini ${model} : ${timeout ? "pas de réponse à temps" : clip((e as Error).message)}`;
      tries.push(`${model} → ${timeout ? "délai dépassé" : "réponse illisible"}`);
      if (timeout) remember(model, "slow");
    }
  }
  console.error("vidéo", tries.join(" ; "));
  return json({ error: "DOWN", detail: err || "aucun modèle n'a répondu" });
}

/* ---------- Plan de repas sur mesure (réponse JSON) ---------- */
const AISLES = ["Fruits et légumes", "Viandes et poissons", "Crèmerie et œufs", "Pain", "Épicerie", "Surgelés", "Boissons"];
const PLAN_PROMPT = `Tu es diététicien du sport. Compose un plan de repas en français pour un sportif.
Chaque jour : petit-déjeuner, déjeuner, dîner et une collation (meal = breakfast, lunch, dinner, snack), des repas différents d'un jour à l'autre, avec des aliments simples et courants en France, faciles à acheter ; recettes en moins de 20 minutes sauf indication contraire. Respecte strictement le régime et les contraintes (allergies, aliments refusés).
Pour chaque aliment : nom générique comme dans la table CIQUAL (« Riz blanc cuit », « Blanc de poulet », « Huile d'olive »), poids tel qu'on le mange (cuit pour les féculents, viandes et poissons) et valeurs nutritionnelles pour ce poids (tables CIQUAL ou USDA). Les totaux de chaque jour doivent être proches des objectifs (±5 %).
Pour chaque repas, la préparation : 2 à 5 étapes courtes et concrètes (cuisson, temps, assaisonnement), une étape par élément de la liste « prep », et le temps total en minutes (« minutes »).
Liste de courses : tout le plan additionné, en quantités à acheter (crues, en unités pratiques : « 6 œufs », « 500 g de riz », « 1 L de lait »), avec le rayon. Conseils : 1 à 3 phrases utiles (préparer à l'avance, conserver, varier).`;
const PLAN_SCHEMA = {
  type: "OBJECT",
  properties: {
    days: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          meals: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                meal: { type: "STRING", enum: ["breakfast", "lunch", "dinner", "snack"] }, name: { type: "STRING" },
                items: { type: "ARRAY", items: { type: "OBJECT", properties: { name: { type: "STRING" }, grams: { type: "NUMBER" }, kcal: { type: "NUMBER" }, protein: { type: "NUMBER" }, carbs: { type: "NUMBER" }, fat: { type: "NUMBER" } }, required: ["name", "grams", "kcal", "protein", "carbs", "fat"] } },
                prep: { type: "ARRAY", items: { type: "STRING" } }, minutes: { type: "NUMBER" },
              },
              required: ["meal", "name", "items", "prep"],
            },
          },
        },
        required: ["meals"],
      },
    },
    shopping: { type: "ARRAY", items: { type: "OBJECT", properties: { name: { type: "STRING" }, qty: { type: "STRING" }, aisle: { type: "STRING", enum: AISLES } }, required: ["name", "qty", "aisle"] } },
    tips: { type: "STRING" },
  },
  required: ["days", "shopping"],
};
const int = (v: unknown, a: number, b: number, d: number) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };

// deno-lint-ignore no-explicit-any
async function mealPlan(input: any, quota: { remaining?: number | null }) {
  const days = int(input.days, 1, 7, 3), kcal = int(input.kcal, 1000, 5000, 2200), protein = int(input.protein, 40, 350, 130);
  const diet = (Array.isArray(input.diet) ? input.diet : []).map((x: unknown) => clip(x, 40)).filter(Boolean).slice(0, 8).join(", ") || "aucun";
  const ask = `Plan de ${days} jour(s). Chaque jour : environ ${kcal} kcal et au moins ${protein} g de protéines. Régime : ${diet}. Goûts et contraintes : ${clip(input.prefs, 500) || "aucune"}.`;
  const tries: string[] = [];
  let err = "";
  const deadline = Date.now() + 110_000;
  for (const model of [...FOOD_MODELS.filter(m => !isSlow(m)), ...FOOD_MODELS.filter(isSlow)]) {
    if (deadline - Date.now() < 15_000) break;
    const s = Date.now();
    const body = {
      systemInstruction: { parts: [{ text: PLAN_PROMPT + taskNote(input) }] },
      contents: [{ role: "user", parts: [{ text: ask }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: PLAN_SCHEMA, maxOutputTokens: 16384, ...(thinks(model) ? { thinkingConfig: { thinkingLevel: THINKING } } : {}) },
    };
    try {
      const r = await gemini(model, body, false, AbortSignal.timeout(Math.min(70_000, deadline - Date.now())));
      const t = await r.text();
      if (!r.ok) {
        err = `Gemini ${model} : HTTP ${r.status} ${clip(errMsg(t), 200)}`;
        tries.push(`${model} → HTTP ${r.status}`);
        if (r.status >= 500) remember(model, "slow");
        continue;
      }
      const out = JSON.parse(chunkInfo(JSON.parse(t)).text || "{}");
      // deno-lint-ignore no-explicit-any
      const plan = (Array.isArray(out.days) ? out.days : []).slice(0, days).map((d: any) => ({
        // deno-lint-ignore no-explicit-any
        meals: (Array.isArray(d?.meals) ? d.meals : []).slice(0, 5).map((m: any) => ({
          meal: ["breakfast", "lunch", "dinner", "snack"].includes(m?.meal) ? m.meal : "snack", name: clip(m?.name, 60) || "Repas",
          // deno-lint-ignore no-explicit-any
          prep: (Array.isArray(m?.prep) ? m.prep : []).slice(0, 6).map((x: any) => clip(x, 200)).filter(Boolean), minutes: bound(m?.minutes, 240),
          // deno-lint-ignore no-explicit-any
          items: (Array.isArray(m?.items) ? m.items : []).slice(0, 8).map((x: any) => ({
            name: clip(x?.name, 60) || "Aliment", grams: bound(x?.grams, 2000), kcal: bound(x?.kcal, 3000), protein: bound(x?.protein, 300), carbs: bound(x?.carbs, 500), fat: bound(x?.fat, 300),
          })).filter((x: { grams: number }) => x.grams > 0),
        })).filter((m: { items: unknown[] }) => m.items.length),
      })).filter((d: { meals: unknown[] }) => d.meals.length);
      if (!plan.length) { err = `Gemini ${model} : plan vide`; tries.push(`${model} → plan vide`); continue; }
      // deno-lint-ignore no-explicit-any
      const shopping = (Array.isArray(out.shopping) ? out.shopping : []).slice(0, 80).map((x: any) => ({ name: clip(x?.name, 60), qty: clip(x?.qty, 30), aisle: AISLES.includes(x?.aisle) ? x.aisle : "Épicerie" }))
        .filter((x: { name: string }) => x.name);
      return json({ days: plan, shopping, tips: clip(out.tips, 400), model, remaining: quota.remaining ?? null, ms: Date.now() - s });
    } catch (e) {
      const timeout = (e as Error).name === "TimeoutError";
      err = `Gemini ${model} : ${timeout ? "pas de réponse à temps" : clip((e as Error).message)}`;
      tries.push(`${model} → ${timeout ? "délai dépassé" : "réponse illisible"}`);
      if (timeout) remember(model, "slow");
    }
  }
  console.error("plan de repas", tries.join(" ; "));
  return json({ error: "DOWN", detail: err || "aucun modèle n'a répondu" });
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method === "GET") {
    return new Response(`GREATNESS : fonction coach en ligne (${VERSION}). Clé Gemini : ${KEY ? "présente" : "ABSENTE"}.`, { headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (req.method !== "POST") return new Response("POST seulement", { status: 405, headers: CORS });
  const diag = env("DIAG_TOKEN");
  if (diag.length >= 16 && req.headers.get("x-diag-token") === diag) return diagnose();

  // deno-lint-ignore no-explicit-any
  let input: { token?: string; system?: string; messages?: Msg[]; search?: boolean; task?: string; mode?: string; text?: string; image?: { mime?: string; data?: string }; [k: string]: any };
  try { input = await req.json(); } catch { return reply([{ error: "BAD_REQUEST", detail: "JSON invalide" }]); }
  const token = String(input?.token || "").slice(0, 200);
  if (input?.task === "food" || input?.task === "mealplan" || input?.task === "form") {
    if (!token) return json({ error: "BAD_REQUEST", detail: "jeton manquant" });
    if (!KEY) return json({ error: "NO_KEY", detail: "secret GEMINI_API_KEY absent" });
    let quota;
    try { [quota] = await Promise.all([take(token), loadModels()]); } catch (e) { return json({ error: "DOWN", detail: `compteur : ${clip((e as Error).message)}` }); }
    if (quota.error) return json({ error: quota.error });
    return input.task === "mealplan" ? await mealPlan(input, quota) : input.task === "form" ? await formCheck(input, quota) : await food(input, quota);
  }
  const system = String(input?.system || "").slice(0, 30000) + (input?.lang === "en" ? EN_MARK : "");
  const raw = input?.messages;
  const messages = (Array.isArray(raw) ? raw : []).slice(-24)
    .filter(m => m && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content.slice(0, 6000) } as Msg));
  if (!token || !messages.length || messages[messages.length - 1].role !== "user") return reply([{ error: "BAD_REQUEST", detail: "jeton ou question manquants" }]);
  if (!KEY) return reply([{ error: "NO_KEY", detail: "secret GEMINI_API_KEY absent" }]);

  let quota;
  try { [quota] = await Promise.all([take(token), loadModels()]); } catch (e) { console.error(e); return reply([{ error: "DOWN", detail: `compteur : ${clip((e as Error).message)}` }]); }
  if (quota.error) return reply([{ error: quota.error }]);
  // Recherche Google seulement si l'app l'autorise et si la question demande une info récente
  return chat(system, messages, input.search !== false && wantsWeb(messages[messages.length - 1].content), quota);
});
