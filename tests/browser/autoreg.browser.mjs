// La séance s'adapte en temps réel, dans un iPhone simulé : une série facile fait monter la charge de la suivante, avec
// la raison (la réserve d'après le ressenti) ; une série à fond la fait baisser, sans échec ; « Trop facile » demandé au
// coach change la raison affichée sous l'exercice ; « Annuler » remet la charge d'avant. Aucune erreur JavaScript.
import test from "node:test";
import assert from "node:assert/strict";
import { openApp, signup, go, sleep } from "./kit.mjs";

test("séance : charge et reps réglées série après série, avec la raison", { timeout: 120000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "autoreg", "1357");
    await go(page, "#/train");
    await page.click('.prog[data-id="push"]'); await sleep(600);
    await page.click("#start"); await sleep(600);
    await page.click("#ci-go"); await page.waitForSelector("#log", { timeout: 10000 });
    assert.match(await page.$eval(".ex-head h2", e => e.innerText), /Développé couché/);
    const kg = async () => Number((await page.$eval("#in-weight", e => e.value)).replace(",", "."));
    const skipRest = async () => { await page.evaluate(() => document.querySelector("#rest-skip")?.click()); await sleep(400); };
    const w0 = await kg();

    // série facile (ressenti 6) au-dessus de la fourchette : la suivante monte, et le coach dit pourquoi
    for (let i = 0; i < 4; i++) { await page.click('[data-s="reps"][data-d="1"]'); await sleep(60); }
    await page.click('.rpe [data-rpe="6"]'); await sleep(100);
    await page.click("#log");
    await page.waitForSelector(".coach-line.up", { timeout: 10000 });
    const up = await page.$eval(".coach-line.up", e => e.innerText);
    assert.match(up, /Ça monte/); assert.match(up, /au moins 4 reps en réserve/); assert.match(up, /Prochaine série à/);
    await skipRest();
    const w1 = await kg();
    assert.ok(w1 > w0 && w1 <= w0 + 5, `${w0} → ${w1}`);
    // la raison n'est pas affichée deux fois (le coach la dit déjà)
    assert.equal(await page.$(".ex-why"), null);

    // « Trop facile » demandé au coach : la raison sous l'exercice suit ce choix
    await page.click("#ask"); await sleep(400);
    await page.click('.ak-chips [data-k="harder"]'); await sleep(300);
    const w2 = await kg();
    assert.ok(w2 > w1, `${w1} → ${w2}`);
    assert.match(await page.$eval(".ex-why", e => e.innerText), /Charge montée à/);
    await page.keyboard.press("Escape"); await sleep(300);

    // série à fond (ressenti 10) et sous la fourchette : la suivante baisse, pas d'échec
    for (let i = 0; i < 4; i++) { await page.click('[data-s="reps"][data-d="-1"]'); await sleep(60); }
    await page.click('.rpe [data-rpe="10"]'); await sleep(100);
    await page.click("#log");
    await page.waitForSelector(".coach-line.warn", { timeout: 10000 });
    const lim = await page.$eval(".coach-line.warn", e => e.innerText);
    assert.match(lim, /À la limite/); assert.match(lim, /Pas d'échec sur les gros mouvements/);
    await skipRest();
    assert.ok(await kg() < w2, "plus léger");

    // Annuler : la charge d'avant revient
    await page.click("#undo"); await sleep(400);
    assert.equal(await kg(), w2);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
