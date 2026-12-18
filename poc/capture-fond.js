// Démo locale : la vraie page + le vrai serveur sur un faux Google. Prend des captures.
// Usage : node test/demo.js [dossier-captures]
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fauxGoogle } = require('../test/faux-google.js');

const DOCS = path.join(__dirname, '..', 'docs');
const SORTIE = process.argv[2] || '/tmp/poc-fond';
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
  return { g, ses };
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
        const type = { png: 'image/png', html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' }[f.split('.').pop()];
        return route.fulfill({ contentType: type, body: fs.readFileSync(path.join(DOCS, f)) });
      }
      return route.abort(); // polices et logo externes : hors ligne ici
    });
    const page = await ctx.newPage();
    await page.goto(ORIGINE);
    await page.evaluate(s => localStorage.setItem('session', s), ses.A);
    await page.goto(ORIGINE);
    await page.waitForSelector('.touches');
    const zone = nom === 'pc' ? { x: 50, y: 70, width: 1180, height: 700 } : { x: 0, y: 100, width: 375, height: 640 };
    await page.mouse.move(5, 5);
    await page.screenshot({ path: `${SORTIE}/${nom}-0-actuel.png`, fullPage: false });
    for (const v of ['a', 'b', 'c']) {
      const tag = await page.addStyleTag({ content: fs.readFileSync(path.join(__dirname, '..', 'poc', `fond-${v}.css`), 'utf8') });
      await page.waitForTimeout(100);
      await page.mouse.move(5, 5); await page.waitForTimeout(250);
      await page.screenshot({ path: `${SORTIE}/${nom}-${v}.png`, fullPage: false });
      if (false) {
        const t = await page.$('.touche[data-type="vente"]'); const b = await t.boundingBox();
        await page.mouse.move(b.x + 40, b.y + 40); await page.mouse.down(); await page.waitForTimeout(150);
        await page.screenshot({ path: `${SORTIE}/${nom}-${v}-appui.png`, clip: { x: 50, y: 140, width: 1180, height: 130 } });
        await page.mouse.up(); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      }
      await tag.evaluate(n => n.remove());
    }
    await ctx.close();
  }
  await browser.close();
})();
