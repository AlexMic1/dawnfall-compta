// Démo locale : la vraie page + le vrai serveur sur un faux Google. Prend des captures.
// Usage : node test/demo.js [dossier-captures]
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fauxGoogle } = require('../test/faux-google.js');

const DOCS = path.join(__dirname, '..', 'docs');
const SORTIE = process.argv[2] || '/tmp/poc';
const ORIGINE = 'https://compta.test/';
const SCRIPT = 'https://script.test/exec';

function preparer() {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const ses = {};
  for (const c of ['A', 'B', 'C']) ses[c] = g.appeler('connexion', { code: c }).data.session;
  const ids = {};
  const etat = g.appeler('etat', {}, ses.A).data;
  etat.membres.forEach((m, i) => { ids['ABC'[i]] = m.id; });
  g.appeler('changerPseudo', { pseudo: 'Alex_Dawn' }, ses.A);
  g.appeler('changerPseudo', { pseudo: 'Kestrel' }, ses.B);
  g.appeler('changerPseudo', { pseudo: 'Nova-7' }, ses.C);
  const sid = g.appeler('ouvrirSoiree', { nom: 'Route Atlasium Pyro' }, ses.A).data.resultat.soiree_id;
  g.appeler('participer', { soiree_id: sid }, ses.B);
  g.appeler('participer', { soiree_id: sid }, ses.C);
  const atl = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, ses.A).data.resultat.marchandise_id;
  const lot = g.appeler('saisir', { client_id: 'd1', soiree_id: sid, type: 'achat', marchandise_id: atl, quantite: 100, montant_total: 100000, lieu: 'Ruin Station' }, ses.A).data.resultat.lot_id;
  g.appeler('saisir', { client_id: 'd2', soiree_id: sid, type: 'achat', marchandise_id: atl, quantite: 50, montant_total: 60000, lieu: 'Ruin Station' }, ses.B);
  g.appeler('saisir', { client_id: 'd3', soiree_id: sid, type: 'vente', lot_id: lot, quantite: 120, montant_total: 210000, lieu: 'Area18' }, ses.C);
  const lag = g.appeler('ajouterMarchandise', { nom: 'Laranite', unite: 'SCU' }, ses.B).data.resultat.marchandise_id;
  g.appeler('saisir', { client_id: 'd4', soiree_id: sid, type: 'butin', marchandise_id: lag, quantite: 12, cause: 'Épave' }, ses.B);
  const noms = ['Quantainium', 'Agricium', 'Hydrogène', 'Titane'];
  noms.forEach((n, k) => {
    const m = g.appeler('ajouterMarchandise', { nom: n, unite: 'SCU' }, ses.A).data.resultat.marchandise_id;
    const l = g.appeler('saisir', { client_id: 'm' + k, soiree_id: sid, type: 'achat', marchandise_id: m, quantite: 40 + k * 10, montant_total: 50000 + k * 9000, lieu: 'Orbituary' }, ses[ 'ABC'[k % 3] ]).data.resultat.lot_id;
    for (let j = 0; j < 4; j++) g.appeler('saisir', { client_id: 'v' + k + j, soiree_id: sid, type: 'vente', lot_id: l, quantite: 5 + j, montant_total: 9000 + j * 1500, lieu: 'Levski' }, ses['ABC'[(k + j) % 3]]);
  });
  return { g, ses };
}

async function shoot(page, base) {
  for (const id of ['lots', 'saisies']) {
    const el = await page.$('#' + id);
    await el.evaluate(e => { e.scrollTop = 0; e.scrollIntoView(); });
    await page.waitForTimeout(150);
    const b = await el.boundingBox();
    await page.screenshot({ path: `${base}-${id}.png`, fullPage: true, clip: { x: b.x - 8, y: b.y - 8 + await page.evaluate(() => scrollY), width: b.width + 16, height: Math.min(b.height, 560) + 16 } });
  }
  const s = await page.$('#saisies');
  await s.evaluate(e => { e.scrollTop = 400; });
  await page.waitForTimeout(150);
  const b = await s.boundingBox();
  await page.screenshot({ path: `${base}-saisies-defile.png`, fullPage: true, clip: { x: b.x - 8, y: b.y - 8 + await page.evaluate(() => scrollY), width: b.width + 16, height: Math.min(b.height, 560) + 16 } });
}

(async () => {
  fs.mkdirSync(SORTIE, { recursive: true });
  const { g, ses } = preparer();
  const browser = await chromium.launch();
  for (const [nom, opts] of [['pc', { viewport: { width: 1280, height: 900 } }], ['tel', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 2 });
    await ctx.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(SCRIPT)) {
        const corps = JSON.parse(route.request().postData());
        const r = vm.runInContext('doPost', g)({ postData: { contents: JSON.stringify(corps) } });
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) });
      }
      if (url.startsWith(ORIGINE)) {
        let f = url.slice(ORIGINE.length).split(/[?#]/)[0] || 'index.html';
        if (f === 'config.js') return route.fulfill({ contentType: 'text/javascript', body: `window.CONFIG={SCRIPT_URL:'${SCRIPT}',DISCORD_CLIENT_ID:'x',REDIRECT_URI:'${ORIGINE}',RAFRAICHIR_MS:999999};` });
        const type = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' }[f.split('.').pop()];
        return route.fulfill({ contentType: type, body: fs.readFileSync(path.join(DOCS, f)) });
      }
      return route.abort(); // polices et logo externes : hors ligne ici
    });
    const page = await ctx.newPage();
    await page.goto(ORIGINE);
    await page.evaluate(s => localStorage.setItem('session', s), ses.A);
    await page.goto(ORIGINE);
    await page.waitForSelector('.soirees');
    await page.click('.carte-soiree >> nth=0');
    await page.waitForSelector('.touches');
    await page.waitForSelector('dialog.visite[open]', { timeout: 3000 }).then(() => page.click('dialog.visite [data-act="finVisite"] >> nth=0')).catch(() => {});
    await page.waitForTimeout(400);
    
    await page.mouse.move(5, 5);
    await shoot(page, `${SORTIE}/${nom}-0-actuel`);
    for (const v of ['a', 'b', 'c']) {
      const tag = await page.addStyleTag({ content: ['relief-c', 'titres-commun', `titres-${v}`].map(f => fs.readFileSync(path.join(__dirname, '..', 'poc', f + '.css'), 'utf8')).join('\n') });
      await page.waitForTimeout(100);
      await page.mouse.move(5, 5); await page.waitForTimeout(250);
      await shoot(page, `${SORTIE}/${nom}-${v}`);
      await tag.evaluate(n => n.remove());
    }
    await ctx.close();
  }
  await browser.close();
})();
