// POC : 3 propositions pour le choix Total / Unité. Usage : node poc/capture-prix.js [dossier]
const { chromium } = require('playwright');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const { fauxGoogle } = require('../test/faux-google.js');
const DOCS = path.join(__dirname, '..', 'docs'); const SORTIE = process.argv[2] || '/tmp/poc-prix';
const ORIGINE = 'https://compta.test/'; const SCRIPT = 'https://script.test/exec';
(async () => {
  fs.mkdirSync(SORTIE, { recursive: true });
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const ses = g.appeler('connexion', { code: 'A' }).data.session;
  g.appeler('changerPseudo', { pseudo: 'Alex_Dawn' }, ses);
  const sid = g.appeler('ouvrirSoiree', { nom: 'Route Atlasium Pyro' }, ses).data.resultat.soiree_id;
  const atl = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, ses).data.resultat.marchandise_id;
  g.appeler('saisir', { client_id: 'd1', soiree_id: sid, type: 'achat', marchandise_id: atl, quantite: 100, montant_total: 100000 }, ses);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (url.startsWith(SCRIPT)) { const r = vm.runInContext('doPost', g)({ postData: { contents: route.request().postData() } }); return route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) }); }
    if (url.startsWith(ORIGINE)) {
      const f = url.slice(ORIGINE.length).split(/[?#]/)[0] || 'index.html';
      if (f === 'config.js') return route.fulfill({ contentType: 'text/javascript', body: `window.CONFIG={SCRIPT_URL:'${SCRIPT}',DISCORD_CLIENT_ID:'x',REDIRECT_URI:'${ORIGINE}',RAFRAICHIR_MS:999999};` });
      const type = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', webmanifest: 'application/manifest+json' }[f.split('.').pop()];
      return route.fulfill({ contentType: type, body: fs.readFileSync(path.join(DOCS, f)) });
    }
    return route.abort();
  });
  const page = await ctx.newPage();
  await page.goto(ORIGINE); await page.evaluate(s => localStorage.setItem('session', s), ses);
  for (const v of ['0', '1', '2', '3']) {
    await page.goto(ORIGINE + '?v=' + v); await page.waitForSelector('.touches');
    await page.click('.touche[data-type="vente"]'); await page.fill('#f-qte', '10'); await page.fill('#f-prix', '55k');
    if (v !== '0') await page.addStyleTag({ content: fs.readFileSync(path.join(__dirname, `prix-${v}.css`), 'utf8') });
    await page.evaluate(v => {
      const b = document.querySelector('.bascule'); const champ = document.querySelector('#f-prix');
      if (v === '2') {
        b.classList.add('cartes');
        b.querySelector('[data-prix="total"]').innerHTML = 'Prix total<small>pour toute la quantité</small>';
        b.querySelector('[data-prix="unitaire"]').innerHTML = 'Prix par unité<small>pour 1 SCU</small>';
        champ.before(b);
      }
      if (v === '3') {
        const w = document.createElement('div'); w.className = 'suffixe-wrap'; champ.before(w); w.append(champ);
        const s = document.createElement('span'); s.className = 'suffixe'; w.append(s);
        const maj = () => { const t = b.querySelector('[aria-pressed="true"]').dataset.prix === 'total'; s.textContent = t ? 'aUEC au total' : 'aUEC par SCU';
          b.parentElement.firstChild.textContent = ''; let l = document.querySelector('.prix-titre'); if (!l) { l = document.createElement('span'); l.className = 'prix-titre'; b.before(l); } l.textContent = t ? 'Prix total' : 'Prix par SCU'; };
        b.addEventListener('click', () => setTimeout(maj)); maj();
      }
    }, v);
    const d = await page.$('dialog[open]');
    await page.mouse.move(5, 5); await page.waitForTimeout(250);
    await d.screenshot({ path: `${SORTIE}/prix-${v}-total.png` });
    if (v !== '0') { await page.click('[data-prix="unitaire"]'); await page.mouse.move(5, 5); await page.waitForTimeout(250); await d.screenshot({ path: `${SORTIE}/prix-${v}-unite.png` }); }
    await page.keyboard.press('Escape');
  }
  await browser.close();
})();
