// La démo 3D dans le moteur de Safari (WebKit, celui de l'iPhone), sur Mac et sur Linux : le corps anatomique doit
// s'afficher pour chaque démo essayée, en WebGL 2 comme en WebGL 1, la feuille de démo doit passer en 3D, et les petites
// démos (vignettes) aussi. Si la 3D
// échoue, le test échoue avec la cause exacte (celle que l'app affiche sous le dessin). Sans WebGL du tout (machine de
// test sans carte graphique), le test est passé. Lancé par « npm run test:webkit » (GitHub).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { webkit, devices } from "playwright";
import { serve } from "../browser/serve.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// profil, face, dos, de dessus, couché, à la barre, à la poulie, aux haltères
const IDS = ["squat", "face_pull", "bench", "lateral", "db_fly", "plank", "pullup", "deadlift", "curl", "rear_delt"];

test("WebKit (Safari) : les démos s'affichent en 3D", { timeout: 300000 }, async t => {
  const srv = await serve(ROOT);
  const browser = await webkit.launch();
  try {
    const ctx = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block", reducedMotion: "reduce" });
    // pas de base en ligne : une panne de la 3D ne doit pas partir dans le vrai journal des plantages
    await ctx.route("**/js/config.js", r => r.fulfill({ contentType: "text/javascript",
      body: `export const SUPABASE_URL = ""; export const SUPABASE_ANON_KEY = ""; export const VAPID_PUBLIC_KEY = ""; export const AI_FUNCTION = "coach";` }));
    await ctx.route("**/__wk.html", r => r.fulfill({ contentType: "text/html",
      body: `<!doctype html><html lang="fr" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/style.css"></head><body></body></html>` }));
    const page = await ctx.newPage();
    const errors = [], logs = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (["warning", "error"].includes(m.type())) logs.push(`${m.type()} : ${m.text().split("\n")[0]}`); });
    await page.goto(srv.url + "__wk.html");
    const info = await page.evaluate(() => {
      const c = document.createElement("canvas"), gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return null;
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const out = { version: gl.getParameter(gl.VERSION), renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), uniforms: gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) };
      gl.getExtension("WEBGL_lose_context")?.loseContext(); // rendu tout de suite à la carte graphique
      return out;
    });
    console.log(`WebKit ${browser.version()} · ${info ? `${info.version} · ${info.renderer} · ${info.uniforms} vecteurs` : "sans WebGL"}`);
    if (!info) { t.skip("WebGL indisponible dans ce WebKit (machine de test sans carte graphique)"); return; }

    // 1. le corps fait chaque mouvement, en WebGL 2 puis en WebGL 1
    const fails = await page.evaluate(async ids => {
      const [b3, d3, mv, bio] = await Promise.all(["/js/body3d.js", "/js/demo3d.js", "/js/moves.js", "/js/biomech.js"].map(u => import(u)));
      const B = await b3.loadBody(), out = [];
      for (const api of ["webgl2", "webgl"]) for (const id of ids) {
        const cv = document.createElement("canvas");
        cv.style.cssText = "width:358px;height:377px;display:block";
        document.body.appendChild(cv);
        try {
          const R = bio.roles(id);
          const v = d3.mountDemo3D(cv, B, mv.moveOf(id), b3.colorTable(B.parts, R ? bio.roleClass(R) : () => "mz", () => "#ff3b4e"), { glow: R ? R.agonist : [], id, api });
          for (const p of [0.3, 0.7, 1]) v.draw(p, p);
          v.destroy();
        } catch (e) { out.push(`${api} ${id} → ${e.code || "?"}: ${e.message}`); }
        cv.remove();
      }
      return out;
    }, IDS);
    assert.deepEqual(fails, [], "la 3D échoue dans WebKit");

    // 2. la vraie feuille de démo passe en 3D et y reste (pas d'encart « La 3D n'a pas pu s'afficher ») ; l'état est
    // relevé 10 fois par seconde pendant 5 s : une 3D perdue puis remontée se voit (3 = 3D, 2 = dessin, F = échec)
    for (const id of ["squat", "face_pull"]) {
      const l0 = logs.length;
      await page.evaluate(id => { document.querySelectorAll(".sheet-wrap").forEach(n => n.remove()); return import("/js/demo.js").then(m => m.openDemo(id)); }, id);
      await page.waitForSelector(".demo-stage.is-3d, .demo-fail:not([hidden])", { timeout: 60000 });
      const seq = [];
      for (let i = 0; i < 50; i++) {
        seq.push(await page.evaluate(() => (document.querySelector(".demo-stage.is-3d") ? "3" : document.querySelector(".demo-fail:not([hidden])") ? "F" : "2")));
        await new Promise(r => setTimeout(r, 100));
      }
      console.log(`${id} : ${seq.join("")}${logs.length > l0 ? `\n  ${logs.slice(l0).join("\n  ")}` : ""}`);
      const why = await page.$eval(".demo-fail", e => (e.hidden ? "" : e.innerText.trim()));
      assert.equal(why, "", `démo ${id}`);
      assert.ok(seq.slice(-10).every(c => c === "3"), `démo ${id} : la 3D reste affichée (${seq.join("")})`);
      assert.equal(await page.$eval(".demo-3d", c => getComputedStyle(c).display), "block");
      assert.equal(await page.$eval(".demo-anim", e => getComputedStyle(e).visibility), "hidden");
    }

    // 3. les petites démos (mur des records, minuteur) passent en 3D, toutes dans un seul contexte, et sont dessinées
    const thumbs = await page.evaluate(async () => {
      document.querySelectorAll(".sheet-wrap").forEach(n => n.remove());
      const { animSvg, mountAnims } = await import("/js/anim.js");
      const box = document.createElement("div");
      box.innerHTML = ["bench", "squat", "pullup"].map(id => animSvg(id, "rw-anim")).join("");
      document.body.appendChild(box);
      mountAnims(box);
      for (let i = 0; i < 150 && box.querySelectorAll("canvas.anim3d").length < 3; i++) await new Promise(r => setTimeout(r, 100));
      await new Promise(r => setTimeout(r, 300));
      return [...box.querySelectorAll("canvas.anim3d")].map(c => {
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
        return { id: c.dataset.anim, size: `${c.width}x${c.height}`, filled: n / (d.length / 4) };
      });
    });
    console.log(`vignettes 3D : ${thumbs.map(t => `${t.id} ${t.size} ${(t.filled * 100).toFixed(0)} %`).join(" · ")}`);
    assert.equal(thumbs.length, 3, `les petites démos passent en 3D${logs.length ? ` (${logs.slice(-3).join(" ; ")})` : ""}`);
    for (const t of thumbs) assert.ok(t.filled > 0.03, `vignette ${t.id} dessinée (${(t.filled * 100).toFixed(1)} %)`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
