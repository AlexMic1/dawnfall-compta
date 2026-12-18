// Démo locale : la vraie page + le vrai serveur sur un faux Google. Prend des captures.
// Usage : node test/demo.js [dossier-captures]
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fauxGoogle } = require('./faux-google.js');

const DOCS = path.join(__dirname, '..', 'docs');
const SORTIE = process.argv[2] || '/tmp/captures';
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
  // Une soirée précédente, clôturée avec du stock reporté gardé par Alex, et une dette restante.
  const s0 = g.appeler('ouvrirSoiree', { nom: 'Run Quantainium' }, ses.B).data.resultat.soiree_id;
  g.appeler('participer', { soiree_id: s0 }, ses.A);
  const qua = g.appeler('ajouterMarchandise', { nom: 'Quantainium', unite: 'SCU' }, ses.B).data.resultat.marchandise_id;
  const lq = g.appeler('saisir', { client_id: 'q1', soiree_id: s0, type: 'achat', marchandise_id: qua, quantite: 40, montant_total: 80000 }, ses.B).data.resultat.lot_id;
  g.appeler('saisir', { client_id: 'q2', soiree_id: s0, type: 'vente', lot_id: lq, quantite: 24, montant_total: 96000, membre_id: ids.A }, ses.A);
  g.appeler('cloturer', { soiree_id: s0, stock: { [lq]: { choix: 'report', garde_par: ids.A, benefice: 'achat' } } }, ses.B);
  // Une soirée ouverte par un autre, où Alex n'est pas inscrit.
  g.appeler('ouvrirSoiree', { nom: 'Contrebande Stanton' }, ses.C);
  return { g, ses };
}

(async () => {
  fs.mkdirSync(SORTIE, { recursive: true });
  const { g, ses } = preparer();
  const browser = await chromium.launch();
  for (const [nom, opts] of [['pc', { viewport: { width: 1280, height: 900 } }], ['tel', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: Number(process.env.ECHELLE || 1) });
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
        const type = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' }[f.split('.').pop()];
        return route.fulfill({ contentType: type, body: fs.readFileSync(path.join(DOCS, f)) });
      }
      return route.abort(); // polices et logo externes : hors ligne ici
    });
    const page = await ctx.newPage();
    const erreurs = [];
    page.on('pageerror', e => erreurs.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) erreurs.push(m.text()); });
    await page.goto(ORIGINE);
    await page.screenshot({ path: `${SORTIE}/${nom}-1-connexion.png`, fullPage: true });
    await page.evaluate(s => localStorage.setItem('session', s), ses.A);
    await page.goto(ORIGINE);
    await page.waitForSelector('.soirees');
    await page.screenshot({ path: `${SORTIE}/${nom}-2a-soirees.png`, fullPage: true });
    await page.click('.carte-soiree >> nth=0');
    await page.waitForSelector('.touches');
    // Première visite : la visite guidée démarre seule.
    await page.waitForSelector('dialog.visite[open]');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SORTIE}/${nom}-2b-visite.png` });
    await page.click('dialog.visite button.principal'); await page.waitForTimeout(500);
    await page.screenshot({ path: `${SORTIE}/${nom}-2c-visite-etape2.png` });
    await page.click('dialog.visite [data-act="finVisite"] >> nth=0'); await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${SORTIE}/${nom}-2-soiree.png`, fullPage: true });
    await page.hover('.touche[data-type="achat"]'); await page.waitForTimeout(250);
    await page.screenshot({ path: `${SORTIE}/${nom}-2d-survol.png`, clip: nom === 'pc' ? { x: 0, y: 120, width: 1280, height: 260 } : undefined });
    await page.click('.touche[data-type="vente"]');
    await page.fill('#f-qte', '10');
    await page.fill('#f-prix', '5.5k');
    await page.click('[data-prix="unitaire"]');
    await page.screenshot({ path: `${SORTIE}/${nom}-3-saisie-vente.png` });
    await page.click('form[data-form="saisie"] button.principal');
    await page.waitForSelector('dialog:not([open])', { state: 'attached' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SORTIE}/${nom}-4-apres-vente.png`, fullPage: true });
    // Correction d'une saisie : on change son type.
    await page.click('[data-act="corriger"] >> nth=0'); await page.waitForTimeout(300);
    await page.screenshot({ path: `${SORTIE}/${nom}-4d-corriger.png` });
    await page.click('dialog .fermer-x'); await page.waitForTimeout(250);
    await page.fill('#recherche', 'ruin'); await page.waitForTimeout(150);
    await page.screenshot({ path: `${SORTIE}/${nom}-4e-recherche.png`, fullPage: true });
    await page.fill('#recherche', '');
    await page.click('[data-act="regle"]');
    await page.fill('input[type=number] >> nth=0', '2');
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SORTIE}/${nom}-5-regle.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const btnAnnuler = await page.$('[data-act="annuler"]');
    if (btnAnnuler) {
      await btnAnnuler.click(); await page.waitForTimeout(300);
      await page.screenshot({ path: `${SORTIE}/${nom}-4b-annuler.png` });
      const ok = await page.$('dialog[open] button.principal');
      if (ok) { await ok.click(); await page.waitForTimeout(400); }
      await page.screenshot({ path: `${SORTIE}/${nom}-4c-apres-annulation.png`, fullPage: true });
    }
    await page.click('[data-act="ajouterParticipant"]').catch(() => {}); await page.waitForTimeout(300);
    await page.screenshot({ path: `${SORTIE}/${nom}-5c-ajout-membre.png` });
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.click('[data-act="cloturer"]').catch(() => {});
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${SORTIE}/${nom}-5b-cloture.png` });
    await page.keyboard.press('Escape');
    await page.goto(ORIGINE + '#/historique');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SORTIE}/${nom}-8-historique.png`, fullPage: true });
    await page.goto(ORIGINE + '#/journal');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SORTIE}/${nom}-9-journal.png`, fullPage: true });
    await page.goto(ORIGINE + '#/solde');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SORTIE}/${nom}-6-solde.png`, fullPage: true });
    await page.goto(ORIGINE + '#/gestion');
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SORTIE}/${nom}-7-gestion.png`, fullPage: true });
    const largeur = await page.evaluate(() => document.documentElement.scrollWidth);
    console.log(nom, 'largeur page', largeur, 'erreurs', erreurs.length ? erreurs : 'aucune');
    await ctx.close();
  }
  await browser.close();
})();
