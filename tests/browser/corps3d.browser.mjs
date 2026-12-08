// Corps 3D dans un iPhone simulé : depuis le manuel, la vue 3D s'ouvre (WebGL, ou la planche en images si le
// navigateur n'a pas de WebGL) ; un muscle touché se nomme et mène à ses exercices ; aucune erreur JavaScript.
import test from "node:test";
import assert from "node:assert/strict";
import { openApp, signup, go, closeSheets, sleep, seed } from "./kit.mjs";

test("corps 3D : ouverture depuis le manuel, muscle touché, retour à ses exercices", { timeout: 180000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "anat", "1357");
    await go(page, "#/train");
    await page.click("#manual-start");
    await page.waitForSelector("#mnl-3d");
    // la planche en images est là (corps gris + muscles allumés)
    assert.ok(await page.$$eval(".mnl-mus .ar-l", l => l.length) >= 17);
    await page.click("#mnl-3d");
    await page.waitForFunction(() => document.querySelector(".b3d")?.dataset.ready, null, { timeout: 60000 });
    const state = await page.$eval(".b3d", e => e.dataset.ready);
    if (state === "1") {
      // WebGL : les vues se règlent, et un muscle touché se nomme avec un lien vers ses exercices
      for (const v of ["side", "back", "front"]) await page.$eval(`#b3d-views [data-v="${v}"]`, b => b.click());
      await sleep(400);
      const box = await page.$eval(".b3d-cv", c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      // on touche le tronc et les cuisses jusqu'à tomber sur un muscle de l'app (os et tendons n'ont pas d'exercices)
      let name = null;
      for (const [fx, fy] of [[0.56, 0.3], [0.5, 0.42], [0.45, 0.62], [0.55, 0.65], [0.6, 0.25], [0.42, 0.35]]) {
        await page.mouse.click(box.x + box.w * fx, box.y + box.h * fy);
        await sleep(250);
        if (await page.$("#b3d-go")) { name = (await page.$eval("#b3d-tip b", e => e.innerText)).trim(); break; }
      }
      assert.ok(name, "aucun muscle touché");
      await page.$eval("#b3d-go", b => b.click());
      await page.waitForSelector(".mnl-head");
      assert.equal((await page.$eval(".mnl-head h3", e => e.innerText)).trim(), name); // « Voir les exercices » ouvre ce muscle
    } else {
      // pas de WebGL dans ce navigateur : la planche en images prend le relais
      assert.equal(state, "fallback");
      assert.ok(await page.$(".b3d-fallback .ar-map"));
    }
    await closeSheets(page);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

// Démos d'exercice : le corps anatomique fait le mouvement (WebGL), de profil, de face et vu de dessus, à la place exacte
// du dessin (pas de zone vide) ; le bouton cube repasse au dessin et revient à la 3D ; sans WebGL, le dessin reste avec
// la cause affichée et « Réessayer », et le canevas ne prend aucune place.
test("démos en 3D : le corps fait le mouvement, bascule 3D ↔ dessin", { timeout: 180000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  // cadres relevés d'un seul coup : juste après l'ouverture, la feuille peut attendre son entrée (tout son contenu est
  // alors une hauteur de feuille plus bas) ; deux relevés séparés tomberaient de part et d'autre de ce départ
  const boxes = (...sels) => page.evaluate(sels => sels.map(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }), sels);
  try {
    await signup(page, "demo3d", "1357");
    // pour comprendre un échec : avertissements de la 3D et de WebGL (contexte perdu…) et chronologie de la 3D
    const notes = [];
    page.on("console", m => { const t = m.text(); if (/Démo 3D|WebGL|context/i.test(t) && !/GPU stall|software WebGL/.test(t)) notes.push(t.slice(0, 160)); });
    await page.evaluate(() => {
      window.__t3d = [];
      new MutationObserver(ms => { for (const m of ms) if (m.target.classList?.contains("demo-stage")) window.__t3d.push(`${Math.round(performance.now())}:${m.target.classList.contains("is-3d") ? "3D" : "dessin"}`); })
        .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });
    const why = async () => `chronologie ${(await page.evaluate(() => window.__t3d.slice(-8))).join(" ")} ; console : ${notes.join(" | ") || "rien"}`;
    for (const id of ["squat", "lateral", "db_fly"]) {
      await closeSheets(page);
      await page.evaluate(id => import("/js/demo.js").then(m => m.openDemo(id)), id);
      await page.waitForSelector(".demo-stage.is-3d, .demo-fail:not([hidden])", { timeout: 60000 });
      if (!(await page.$(".demo-stage.is-3d"))) { // pas de WebGL : le dessin reste, la cause est dite, rien de vide
        assert.match(await page.$eval(".demo-fail", e => e.innerText), /WebGL/);
        assert.equal(await page.$eval(".demo-3d", c => getComputedStyle(c).display), "none");
        assert.equal(await page.$eval(".demo-anim", e => getComputedStyle(e).visibility), "visible");
        continue;
      }
      // la 3D se pose exactement sur le dessin, qui garde sa place (caché dessous) : relevé d'un seul coup
      const st = await page.evaluate(() => ({ is3d: !!document.querySelector(".demo-stage.is-3d"), anim: getComputedStyle(document.querySelector(".demo-anim")).visibility }));
      assert.deepEqual(st, { is3d: true, anim: "hidden" }, `${id} : ${await why()}`);
      assert.equal(await page.$eval(".demo-3d", e => e.hidden), false);
      const [b3d, b2d] = await boxes(".demo-3d", ".demo-anim");
      assert.deepEqual(b3d, b2d, `${id} : la 3D se pose exactement sur le dessin`);
      assert.equal(await page.getAttribute("#dm-3dt", "aria-pressed"), "true");
      assert.equal(await page.$eval(".demo-fail", e => e.hidden), true);
      // lecture : le corps bouge, puis retour au dessin et à la 3D
      await page.click("#dm-play"); await sleep(700); await page.click("#dm-play");
      await page.click("#dm-3dt");
      await page.waitForFunction(() => getComputedStyle(document.querySelector(".demo-anim")).visibility === "visible", null, { timeout: 5000 });
      assert.equal(await page.$eval(".demo-3d", c => getComputedStyle(c).display), "none"); // pas de zone vide sous le dessin
      assert.equal(await page.getAttribute("#dm-3dt", "aria-pressed"), "false");
      await page.click("#dm-3dt");
      await page.waitForSelector(".demo-stage.is-3d");
      // tourner autour du corps au doigt
      const b = await page.$eval(".demo-3d", c => { const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + 80, b.y + 10, { steps: 6 }); await page.mouse.up();
    }
    // la démo suivante repart en 3D même si l'on est passé au dessin (rien n'est gardé : la 3D d'abord, partout)
    await closeSheets(page);
    await page.evaluate(() => localStorage.setItem("greatness.demo3d", "off")); // ancien réglage : ignoré
    await page.evaluate(() => import("/js/demo.js").then(m => m.openDemo("bench")));
    await page.waitForSelector(".demo-stage.is-3d, .demo-fail:not([hidden])", { timeout: 60000 });
    assert.equal(await page.$eval(".demo-load", e => e.hidden), true);
    // « Voir en 3D » depuis la démo : le corps 3D s'ouvre par-dessus la démo, pas derrière
    await page.waitForSelector("#dm-3d");
    await page.$eval("#dm-3d", b => b.click());
    await page.waitForSelector(".b3d"); await sleep(400);
    const z = await page.evaluate(() => {
      const of = sel => +getComputedStyle(document.querySelector(sel).closest(".sheet-wrap")).zIndex;
      return { body: of(".b3d"), demo: of(".demo") };
    });
    assert.ok(z.body > z.demo, `le corps 3D (${z.body}) passe au-dessus de la démo (${z.demo})`);
    await closeSheets(page);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

// 3D impossible (WebGL coupé) : le dessin reste, la cause s'affiche avec « Réessayer », la panne est signalée (sans rien
// de personnel) ; une fois WebGL revenu, « Réessayer » passe en 3D.
test("démo 3D impossible : cause affichée, Réessayer, panne signalée", { timeout: 180000 }, async () => {
  const app = await openApp({ online: true });
  const { page, errors, rpcs } = app;
  try {
    await signup(page, "nogl", "1357");
    await closeSheets(page);
    const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
    await page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      window.__realGetContext = real;
      HTMLCanvasElement.prototype.getContext = function (kind, o) { return /webgl/.test(kind) ? null : real.call(this, kind, o); };
    });
    await page.evaluate(() => import("/js/demo.js").then(m => m.openDemo("squat")));
    await page.waitForSelector(".demo-fail:not([hidden])", { timeout: 60000 });
    const why = await page.$eval(".demo-fail", e => e.innerText);
    assert.match(why, /La 3D n'a pas pu s'afficher/);
    assert.match(why, /WebGL est coupé ou absent/);
    assert.equal(await page.$eval(".demo-3d", c => getComputedStyle(c).display), "none");
    assert.equal(await page.$eval(".demo-anim", e => getComputedStyle(e).visibility), "visible");
    // signalée au journal des plantages : la cause et la version, rien d'autre
    for (let i = 0; i < 30 && !rpcs.some(r => r.fn === "gt_error_log"); i++) await sleep(100);
    const sent = rpcs.find(r => r.fn === "gt_error_log");
    assert.ok(sent, "panne 3D signalée");
    assert.match(sent.args.p_msg, /^Démo 3D: nogl: WebGL indisponible/);
    assert.deepEqual(Object.keys(sent.args).sort(), ["p_msg", "p_place", "p_stack", "p_ua", "p_version"]);
    // WebGL revient : « Réessayer » passe en 3D (si ce navigateur de test a WebGL)
    await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = window.__realGetContext; });
    await page.click("#dm-retry");
    if (webgl) {
      await page.waitForSelector(".demo-stage.is-3d", { timeout: 60000 });
      assert.equal(await page.$eval(".demo-fail", e => e.hidden), true);
    } else await page.waitForSelector(".demo-fail:not([hidden])");
    await closeSheets(page);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

// WebGL 2 qui rend une image vide (puce graphique capricieuse) : la démo passe en WebGL 1 sur un canevas neuf et y reste ;
// le contexte de l'essai raté, rendu à la carte graphique, ne démonte pas la démo qui marche.
test("démo 3D : WebGL 2 vide, WebGL 1 prend le relais et reste affiché", { timeout: 180000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "gl1", "1357");
    await closeSheets(page);
    const gl1 = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
    const gl2 = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
    if (!gl1 || !gl2) return; // ce navigateur de test n'a pas les deux : rien à vérifier ici
    await page.evaluate(() => {
      const rp = WebGL2RenderingContext.prototype.readPixels;
      WebGL2RenderingContext.prototype.readPixels = function (...a) { rp.apply(this, a); a[6]?.fill?.(0); };
    });
    await page.evaluate(() => import("/js/demo.js").then(m => m.openDemo("squat")));
    await page.waitForSelector(".demo-stage.is-3d, .demo-fail:not([hidden])", { timeout: 60000 });
    for (let i = 0; i < 15; i++) { // 1,5 s : la 3D ne clignote pas, ne repart pas en dessin
      assert.ok(await page.$(".demo-stage.is-3d"), `3D toujours affichée (${i * 100} ms)`);
      await sleep(100);
    }
    assert.equal(await page.$eval(".demo-fail", e => e.hidden), true);
    assert.equal(await page.$eval(".demo-3d", c => !!c.getContext("webgl")), true, "la démo tourne en WebGL 1");
    await closeSheets(page);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

// Petites démos (minuteur d'intervalles, mur des records) : le corps anatomique en 3D prend la place du dessin, à la même
// taille, nommé pour VoiceOver, animé ; un seul contexte WebGL pour toutes les vignettes ; aucune erreur JavaScript.
test("petites démos en 3D : minuteur d'intervalles et mur des records, un seul contexte WebGL", { timeout: 180000 }, async () => {
  const app = await openApp({ reducedMotion: "no-preference" });
  const { page, errors } = app;
  try {
    const webgl = await page.evaluate(() => !!document.createElement("canvas").getContext("webgl"));
    // contextes WebGL ouverts par l'app à partir d'ici
    await page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      window.__gl = 0;
      HTMLCanvasElement.prototype.getContext = function (kind, o) {
        const c = real.call(this, kind, o);
        if (c && /webgl/.test(kind) && !this.__gl) { this.__gl = true; window.__gl++; }
        return c;
      };
    });
    await signup(page, "vign", "1357");
    await seed(page, 12);
    await page.evaluate(async () => {
      const { state, save } = await import("/js/store.js"), now = Date.now();
      state.lifts = { bench: { weight: 72, reps: 8, best: 82, bestReps: 8, date: now }, squat: { weight: 92, reps: 8, best: 104, bestReps: 8, date: now - 864e5 } };
      save();
    });
    await go(page, "#/train");
    await page.click("#iv-start");
    await page.waitForSelector("#iv-ex [data-anim]");
    if (!webgl) { // pas de WebGL dans ce navigateur : le dessin reste
      await sleep(2000);
      assert.equal(await page.$$eval("#iv-ex canvas", c => c.length), 0);
      assert.ok(await page.$("#iv-ex svg[data-anim]"));
      assert.deepEqual(errors, []);
      return;
    }
    await page.waitForSelector("#iv-ex canvas.anim3d", { timeout: 60000 });
    const th = await page.$eval("#iv-ex canvas.anim3d", c => {
      // même boîte que le dessin qu'elle remplace (mêmes classes)
      const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      s.setAttribute("class", c.className.replace("anim3d", ""));
      c.before(s);
      const a = c.getBoundingClientRect(), b = s.getBoundingClientRect();
      s.remove();
      return { box: [a.width, a.height], want: [b.width, b.height], role: c.getAttribute("role"), label: c.getAttribute("aria-label"), svg: document.querySelectorAll("#iv-ex svg[data-anim]").length };
    });
    assert.deepEqual(th.box, th.want, "la 3D a la taille du dessin");
    assert.ok(th.box[0] > 20);
    assert.equal(th.role, "img");
    assert.match(th.label, /^Démo : /);
    assert.equal(th.svg, 0, "le dessin a laissé sa place");
    // le corps est dessiné, et il bouge
    const pix = () => page.$eval("#iv-ex canvas.anim3d", c => Array.from(c.getContext("2d").getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4 === 3)));
    const a = await pix();
    assert.ok(a.filter(x => x > 0).length / a.length > 0.05, "vignette 3D dessinée");
    let moved = false;
    for (let i = 0; i < 10 && !moved; i++) { await sleep(300); const b = await pix(); moved = b.some((x, k) => Math.abs(x - a[k]) > 40); }
    assert.ok(moved, "la vignette 3D est animée");
    // mur des records : une vignette 3D par record
    await closeSheets(page);
    await go(page, "#/progress");
    await page.evaluate(() => document.querySelector(".rw-top")?.scrollIntoView());
    await page.waitForFunction(() => document.querySelectorAll(".rw-top canvas.anim3d").length === 2, null, { timeout: 30000 });
    assert.deepEqual(await page.$$eval(".rw-top canvas.anim3d", c => c.map(x => x.dataset.anim).sort()), ["bench", "squat"]);
    assert.equal(await page.evaluate(() => window.__gl), 1, "un seul contexte WebGL pour toutes les vignettes");
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

// WebGL coupé : les petites démos gardent leur dessin, sans erreur ni message (seule la démo en grand explique la panne)
test("petites démos sans WebGL : le dessin reste", { timeout: 120000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "vign2", "1357");
    await page.evaluate(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, o) { return /webgl/.test(kind) ? null : real.call(this, kind, o); };
    });
    await go(page, "#/train");
    await page.click("#iv-start");
    await page.waitForSelector("#iv-ex svg[data-anim]");
    await sleep(2500);
    assert.equal(await page.$$eval("#iv-ex canvas", c => c.length), 0, "pas de vignette 3D");
    assert.ok(await page.$eval("#iv-ex svg[data-anim]", s => s.childElementCount > 0), "le dessin est là");
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
