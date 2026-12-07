// Le coach raisonne comme un kinésiologue, dans un iPhone simulé : en séance, une douleur se signale en un geste (la
// zone), le coach arrête l'exercice, retient la zone et propose un remplaçant qui l'épargne ; « Remplacer » classe les
// alternatives et dit ce que chacune garde et change. Aucune erreur JavaScript.
import test from "node:test";
import assert from "node:assert/strict";
import { openApp, signup, go, sleep } from "./kit.mjs";

const startPush = async page => {
  await go(page, "#/train");
  await page.click('.prog[data-id="push"]'); await sleep(600);
  await page.click("#start"); await sleep(600);
  await page.click("#ci-go"); await page.waitForSelector("#log", { timeout: 10000 });
};

test("séance : douleur en un geste (zone), arrêt, remplaçant qui épargne la zone, zone retenue", { timeout: 120000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "kine", "1357");
    await startPush(page);
    assert.match(await page.$eval(".ex-head h2", e => e.innerText), /Développé couché/);
    // la case douleur ouvre les zones, l'épaule (la plus chargée au développé couché) déjà choisie
    assert.ok(await page.$eval("#pain-zones", e => e.hidden));
    await page.click("label.toggle.pain"); await sleep(200);
    assert.equal(await page.$eval("#pain-zones", e => e.hidden), false);
    assert.equal(await page.$eval('#pain-zones [aria-checked="true"]', e => e.dataset.zone), "shoulder");
    await page.click('#pain-zones [data-zone="elbow"]'); await sleep(100);
    assert.equal(await page.$eval('#pain-zones [aria-checked="true"]', e => e.dataset.zone), "elbow");
    await page.click('#pain-zones [data-zone="shoulder"]'); await sleep(100);
    await page.click("#log");
    await page.waitForSelector(".coach-line.warn", { timeout: 10000 });
    const line = await page.$eval(".coach-line.warn", e => e.innerText);
    assert.match(line, /Stop, on arrête/); assert.match(line, /épaule/); assert.match(line, /professionnel/);
    // le remplaçant proposé s'ajoute et garde sa raison
    const add = await page.$eval("#add-alt", e => e.innerText);
    await page.click("#add-alt"); await sleep(500);
    await page.evaluate(() => document.querySelector("#rest-skip")?.click()); await sleep(300);
    const now = await page.$eval(".ex-head h2", e => e.innerText);
    assert.ok(add.includes(now), `${add} / ${now}`);
    const mem = await page.evaluate(async () => (await import("/js/store.js")).state.memory.map(m => m.text));
    assert.ok(mem.some(t => /^Gêne à l'épaule signalée en séance/.test(t)), mem.join(" | "));
    // Demander au coach → Gêne ou douleur : les zones en un geste
    await page.click("#ask"); await sleep(400);
    await page.click('.ak-chips [data-k="pain"]'); await sleep(200);
    assert.ok((await page.$$("#ak-acts [data-zone]")).length >= 7);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test("Remplacer : alternatives classées, ce que chacune garde et change, sans celles déjà dans la séance", { timeout: 120000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "kine2", "1357");
    await startPush(page);
    const inSession = await page.$$eval(".ex-tab", ts => ts.map(t => t.innerText.trim()));
    await page.click("#swap"); await sleep(500);
    const alts = await page.$$eval(".swap-alt", xs => xs.map(x => x.innerText));
    assert.ok(alts.length >= 4, alts.join(" | "));
    assert.match(alts[0], /Même fonction/); assert.match(alts[0], /Garde : /);
    for (const a of alts) assert.ok(!inSession.some(n => n && a.startsWith(n + "\n")), `${a} déjà dans la séance`);
    // choisir : l'exercice change, la raison suit
    await page.click(".swap-alt"); await sleep(500);
    const why = await page.evaluate(async () => { const live = await import("/js/live.js"); return document.querySelector(".ex-head h2")?.innerText; });
    assert.ok(why && !/Développé couché$/.test(why));
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test("savoir l'expliquer : « Pourquoi ce programme ? » à l'accueil, « Pourquoi ? » sur l'aperçu, la raison sous le nom en séance", { timeout: 120000 }, async () => {
  const app = await openApp();
  const { page, errors } = app;
  try {
    await signup(page, "kine3", "1357");
    await go(page, "#/");
    const week = await page.$eval(".week-why", e => { e.setAttribute("open", ""); return e.innerText; });
    assert.match(week, /Pourquoi ce programme/); assert.match(week, /par semaine/); assert.match(week, /Séries par muscle/);
    await go(page, "#/train");
    await page.click('.prog[data-id="push"]'); await sleep(600);
    assert.ok((await page.$$(".pv-bio")).length >= 4);
    await page.click(".pv-whybtn"); await sleep(500);
    const why = await page.$eval(".kin-why", e => e.innerText);
    assert.match(why, /Dans cette séance/); assert.match(why, /Exercice 1 sur \d/); assert.match(why, /Sa fonction|seul exercice/);
    await page.evaluate(() => document.querySelectorAll(".sheet-wrap").forEach((n, i, a) => { if (i === a.length - 1) n.remove(); }));
    await page.click("#start"); await sleep(600);
    await page.click("#ci-go"); await page.waitForSelector("#log", { timeout: 10000 });
    assert.match(await page.$eval("#ex-bio", e => e.innerText), /pecs/);
    await page.click("#ex-bio"); await sleep(500);
    assert.match(await page.$eval(".kin-why", e => e.innerText), /Exercice 1 sur/);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
