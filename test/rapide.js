// Vérification rapide de la page (moins d'une minute) : la vraie page + le vrai serveur sur un faux Google.
// Couvre l'envoi des saisies (affichage immédiat, file d'envoi, coupure réseau, refus), le double clic,
// la mesure des temps, et l'affichage téléphone. Usage : node test/rapide.js [dossier-captures]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { fauxGoogle } = require('./faux-google.js');

const DOCS = path.join(__dirname, '..', 'docs');
const SORTIE = process.argv[2];
const ORIGINE = 'https://compta.test/';
const SCRIPT = 'https://script.test/exec';

function preparer() {
  const g = fauxGoogle({ serveurs: [{ id: 'dawnfall' }] });
  const ses = {};
  for (const c of ['A', 'B', 'C']) ses[c] = g.appeler('connexion', { code: c }).data.session;
  const ids = {};
  g.appeler('etat', {}, ses.A).data.membres.forEach((m, i) => { ids['ABC'[i]] = m.id; });
  g.appeler('changerPseudo', { pseudo: 'Alex_Dawn' }, ses.A);
  g.appeler('changerPseudo', { pseudo: 'Kestrel-au-pseudo-tres-long' }, ses.B);
  g.appeler('changerPseudo', { pseudo: 'Nova-7' }, ses.C);
  const sid = g.appeler('ouvrirSoiree', { nom: 'Route Atlasium Pyro' }, ses.A).data.resultat.soiree_id;
  g.appeler('participer', { soiree_id: sid }, ses.B);
  g.appeler('participer', { soiree_id: sid }, ses.C);
  const atl = g.appeler('ajouterMarchandise', { nom: 'Atlasium', unite: 'SCU' }, ses.A).data.resultat.marchandise_id;
  const lot = g.appeler('saisir', { client_id: 'd1', soiree_id: sid, type: 'achat', marchandise_id: atl, quantite: 100, montant_total: 100000 }, ses.B).data.resultat.lot_id;
  for (let i = 0; i < 14; i++) g.appeler('saisir', { client_id: 'v' + i, soiree_id: sid, type: 'vente', lot_id: lot, quantite: 2, montant_total: 3000 + i * 100, lieu: 'Area18' }, ses[i % 2 ? 'B' : 'C']);
  // Une soirée clôturée avec du stock reporté et un virement à faire.
  const s0 = g.appeler('ouvrirSoiree', { nom: 'Run Quantainium' }, ses.B).data.resultat.soiree_id;
  g.appeler('participer', { soiree_id: s0 }, ses.A);
  const qua = g.appeler('ajouterMarchandise', { nom: 'Quantainium', unite: 'SCU' }, ses.B).data.resultat.marchandise_id;
  const lq = g.appeler('saisir', { client_id: 'q1', soiree_id: s0, type: 'achat', marchandise_id: qua, quantite: 40, montant_total: 80000 }, ses.B).data.resultat.lot_id;
  g.appeler('saisir', { client_id: 'q2', soiree_id: s0, type: 'vente', lot_id: lq, quantite: 24, montant_total: 96000, membre_id: ids.A }, ses.A);
  const lai = g.appeler('ajouterMarchandise', { nom: 'Agricultural Supplies', unite: 'SCU' }, ses.B).data.resultat.marchandise_id;
  const la = g.appeler('saisir', { client_id: 'q3', soiree_id: s0, type: 'achat', marchandise_id: lai, quantite: 12, montant_total: 2400 }, ses.B).data.resultat.lot_id;
  const lh = g.appeler('saisir', { client_id: 'q4', soiree_id: s0, type: 'butin', marchandise_id: atl, quantite: 3 }, ses.C).data.resultat.lot_id;
  g.appeler('cloturer', { soiree_id: s0, stock: { [lq]: { choix: 'report', garde_par: ids.A, benefice: 'achat' }, [la]: { choix: 'report', garde_par: ids.B, benefice: 'vente' }, [lh]: { choix: 'report', garde_par: ids.C, benefice: 'achat' } } }, ses.B);
  return { g, ses, sid };
}


// Mesure les alignements de la page affichée. Renvoie la liste des défauts (vide = tout est aligné).
const mesurerAlignements = page => page.evaluate(() => {
  const pb = [];
  const r = e => e.getBoundingClientRect();
  const nom = e => (e.closest('section')?.id || e.closest('section')?.querySelector('h2')?.textContent || 'main').trim().slice(0, 20);
  const lignes = b => { const g = document.createRange(); g.selectNodeContents(b); return new Set([...g.getClientRects()].map(x => Math.round(x.top))).size; };
  const visibles = sel => [...document.querySelectorAll(sel)].filter(e => e.offsetParent && r(e).width);
  // 1. Boutons : texte sur une ligne, rien de coupé.
  for (const b of visibles('main button:not(.touches button), main .bouton')) {
    if (lignes(b) > 1) pb.push(`${nom(b)} : « ${b.textContent.trim()} » sur ${lignes(b)} lignes`);
    if (b.scrollWidth > b.clientWidth + 1) pb.push(`${nom(b)} : « ${b.textContent.trim()} » coupé`);
  }
  // 2. Listes : boutons de fin de ligne au même bord droit, même largeur, sans chevaucher le texte.
  for (const ul of visibles('main .liste')) {
    const fins = [...ul.children].filter(li => li.offsetParent).map(li => li.lastElementChild).filter(e => e && (e.tagName === 'BUTTON' || e.classList.contains('actions')));
    for (const f of fins) {
      const t = f.previousElementSibling;
      if (t) { const a = r(t), b = r(f); if (a.right > b.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1) pb.push(`${nom(ul)} : le bouton chevauche le texte`); }
    }
    if (fins.length < 2) continue;
    const droits = fins.map(e => Math.round(r(e).right));
    if (Math.max(...droits) - Math.min(...droits) > 1) pb.push(`${nom(ul)} : bords droits ${droits.join('/')}`);
    const seuls = fins.filter(e => e.tagName === 'BUTTON').map(e => Math.round(r(e).width));
    if (seuls.length > 1 && Math.max(...seuls) - Math.min(...seuls) > 1) pb.push(`${nom(ul)} : largeurs ${seuls.join('/')}`);
    const n = fins.filter(e => e.classList.contains('actions')).map(e => [...e.children].map(c => Math.round(r(c).left)).join(','));
    if (new Set(n).size > 1) pb.push(`${nom(ul)} : colonnes d'actions décalées ${[...new Set(n)].join(' | ')}`);
  }
  // 3. Bandeaux de titre : collés aux bords de leur encadré.
  for (const h of visibles('main .bloc > h2')) {
    const s = r(h.parentElement), a = r(h);
    if (Math.abs(s.left - a.left) > 2 || Math.abs(s.right - a.right) > 2) pb.push(`${nom(h)} : bandeau ${Math.round(a.left)}-${Math.round(a.right)} pour un encadré ${Math.round(s.left)}-${Math.round(s.right)}`);
  }
  // 4. Encadrés d'une même colonne : même largeur.
  const cols = {};
  for (const s of visibles('main .bloc')) { const a = r(s); (cols[Math.round(a.left)] ||= []).push(Math.round(a.width)); }
  for (const [x, l] of Object.entries(cols)) if (Math.max(...l) - Math.min(...l) > 1) pb.push(`encadrés à x=${x} : largeurs ${l.join('/')}`);
  // 5. "Règle de partage" toujours au même bord droit.
  const reg = visibles('main [data-act="regle"]').map(b => Math.round(r(b).right));
  if (reg.length > 1 && Math.max(...reg) - Math.min(...reg) > 1) pb.push(`Règle de partage : bords droits ${reg.join('/')}`);
  return pb;
});

const etapes = [];
async function etape(nom, f) {
  const t = Date.now();
  await f();
  etapes.push(`ok  ${nom} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  console.log(etapes[etapes.length - 1]);
}

(async () => {
  const debut = Date.now();
  const { g, ses, sid } = preparer();
  const doPost = vm.runInContext('doPost', g);
  const reglage = { lenteur: 0, coupure: null, appels: [] };
  const browser = await chromium.launch();

  async function ouvrir(opts) {
    const ctx = await browser.newContext({ ...opts, deviceScaleFactor: 1 });
    await ctx.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(SCRIPT)) {
        const corps = JSON.parse(route.request().postData());
        reglage.appels.push(corps.action);
        if (reglage.lenteur) await new Promise(r => setTimeout(r, reglage.lenteur));
        const r = doPost({ postData: { contents: JSON.stringify(corps) } });
        // Coupure : le serveur a traité la demande, mais la réponse se perd en route.
        if (reglage.coupure === corps.action) { reglage.coupure = null; return route.abort(); }
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(r) });
      }
      if (url.startsWith(ORIGINE)) {
        const f = url.slice(ORIGINE.length).split(/[?#]/)[0] || 'index.html';
        if (f === 'config.js') return route.fulfill({ contentType: 'text/javascript', body: `window.CONFIG={SCRIPT_URL:'${SCRIPT}',DISCORD_CLIENT_ID:'x',REDIRECT_URI:'${ORIGINE}',RAFRAICHIR_MS:999999};` });
        const type = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' }[f.split('.').pop()];
        return route.fulfill({ contentType: type, body: fs.readFileSync(path.join(DOCS, f)) });
      }
      return route.abort();
    });
    const page = await ctx.newPage();
    page.erreurs = [];
    page.on('pageerror', e => page.erreurs.push(e.message));
    await page.goto(ORIGINE);
    await page.evaluate(s => { localStorage.setItem('session', s); localStorage.setItem('visite-vue', '1'); }, ses.A);
    await page.goto(ORIGINE + '#/soiree/' + sid);
    await page.reload();
    await page.waitForSelector('.touches');
    // Ferme la visite guidée si elle s'ouvre.
    if (await page.$('dialog.visite[open]')) await page.click('dialog.visite [data-act="finVisite"] >> nth=0');
    return page;
  }
  const mouvements = () => g.appeler('etat', {}, ses.A).data.mouvements;
  async function saisirAchat(page, qte, prix, marchandise = 'Atlasium') {
    await page.click('.touche[data-type="achat"]');
    await page.fill('#f-marc', marchandise);
    await page.fill('#f-qte', String(qte));
    await page.fill('#f-prix', String(prix));
    await page.click('form[data-form="saisie"] button.principal');
  }

  const pc = await ouvrir({ viewport: { width: 1280, height: 900 } });

  await etape('Affichage immédiat : la saisie apparaît avant la réponse du serveur', async () => {
    reglage.lenteur = 1500;
    const t = Date.now();
    await saisirAchat(pc, 10, 20000);
    await pc.waitForSelector('#saisies li.attente.envoi', { timeout: 300 });
    assert.ok(Date.now() - t < 1000, 'la ligne « envoi » doit apparaître tout de suite');
    assert.equal(await pc.$('dialog[open]'), null, 'la fenêtre se ferme sans attendre');
    await pc.waitForSelector('#saisies li.attente', { state: 'detached', timeout: 5000 });
    reglage.lenteur = 0;
  });

  await etape('File d\'envoi : 3 saisies rapides, aucune perdue, dans l\'ordre', async () => {
    reglage.lenteur = 400;
    const avant = mouvements().length;
    await saisirAchat(pc, 1, 1000);
    await saisirAchat(pc, 2, 2000);
    await saisirAchat(pc, 3, 3000);
    await pc.waitForFunction(() => !document.querySelector('#saisies li.attente'), null, { timeout: 8000 });
    const m = mouvements();
    assert.equal(m.length, avant + 3);
    assert.deepEqual(m.slice(-3).map(x => Number(x.quantite)), [1, 2, 3]);
    reglage.lenteur = 0;
  });

  await etape('Coupure réseau : la saisie passe en échec, « Réessayer » ne crée pas de doublon', async () => {
    const avant = mouvements().length;
    reglage.coupure = 'saisir';
    await saisirAchat(pc, 7, 7000);
    await pc.waitForSelector('#saisies li.attente.echec');
    assert.equal(mouvements().length, avant + 1, 'le serveur a bien reçu la saisie');
    assert.equal(await pc.$('#toasts button:text("Modifier")'), null, 'pas de « Modifier » après une coupure');
    await pc.click('#toasts button:text("Réessayer")');
    await pc.waitForSelector('#saisies li.attente', { state: 'detached' });
    assert.equal(mouvements().length, avant + 1, 'pas de doublon');
  });

  await etape('Refus du serveur : « Modifier » rouvre la fenêtre avec les valeurs', async () => {
    await pc.click('.touche[data-type="vente"]');
    await pc.fill('#f-qte', '99999');
    await pc.fill('#f-prix', '5000');
    await pc.click('form[data-form="saisie"] button.principal');
    await pc.waitForSelector('#saisies li.attente.echec');
    await pc.click('#toasts button:text("Modifier")');
    await pc.waitForSelector('dialog[open] form[data-form="saisie"]');
    assert.equal(await pc.inputValue('#f-qte'), '99999');
    assert.equal(await pc.$('#saisies li.attente'), null);
    await pc.click('dialog[open] [data-act="fermer"]');
  });

  await etape('Double clic sur une confirmation : un seul envoi', async () => {
    await pc.goto(ORIGINE + '#/solde');
    await pc.waitForSelector('[data-act="regler"]');
    await pc.click('[data-act="regler"]');
    reglage.lenteur = 500; reglage.appels = [];
    const b = pc.locator('dialog[open] button.principal');
    await b.dblclick();
    await pc.waitForTimeout(1500);
    assert.equal(reglage.appels.filter(a => a === 'marquerRegle').length, 1);
    reglage.lenteur = 0;
  });

  await etape('Mesure des temps : visible dans Gestion', async () => {
    await pc.goto(ORIGINE + '#/gestion');
    await pc.waitForSelector('#mesures table');
    const lignes = await pc.$$eval('#mesures tbody tr', r => r.map(x => x.textContent));
    assert.ok(lignes.some(l => l.includes('Saisie')), lignes.join(' | '));
  });

  await etape('Accessibilité : pastilles d\'acheteur bien annoncées, pas d\'erreur JS', async () => {
    await pc.goto(ORIGINE + '#/soiree/' + sid);
    await pc.waitForSelector('.pastille.verrou');
    const v = await pc.$$eval('.pastille.verrou', b => [...new Set(b.map(x => x.getAttribute('aria-disabled')))]);
    assert.deepEqual(v, ['true']);
    assert.deepEqual(pc.erreurs, []);
    if (SORTIE) await pc.screenshot({ path: `${SORTIE}/pc-soiree.png`, fullPage: true });
  });

  const tel = await ouvrir({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await etape('Téléphone : aucune page plus large que l\'écran, tableaux en cartes', async () => {
    for (const route of ['#/soiree/' + sid, '#/solde', '#/historique', '#/journal', '#/gestion']) {
      await tel.goto(ORIGINE + route);
      await tel.waitForSelector('main h1');
      const trop = await tel.evaluate(() => [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('[popover]')).map(e => e.tagName + '.' + e.className).slice(0, 3));
      assert.deepEqual(trop, [], `${route} déborde : ${trop.join(', ')}`);
      if (SORTIE) await tel.screenshot({ path: `${SORTIE}/tel-${route.split('/')[1]}.png`, fullPage: true });
    }
    assert.deepEqual(tel.erreurs, []);
  });


  await etape('Alignements : boutons, listes, bandeaux et encadrés, PC et téléphone', async () => {
    const defauts = [];
    for (const [nomEcran, p] of [['PC', pc], ['téléphone', tel]]) {
      for (const route of ['#/soiree/' + sid, '#/solde', '#/historique', '#/journal', '#/gestion']) {
        await p.goto(ORIGINE + route);
        await p.waitForSelector('main h1');
        for (const d of await mesurerAlignements(p)) defauts.push(`${nomEcran} ${route.split('/')[1]} : ${d}`);
      }
      // Fenêtres : saisie, règle de partage, clôture.
      await p.goto(ORIGINE + '#/soiree/' + sid);
      await p.waitForSelector('.touches');
      for (const [ouvrirF, fichier] of [['.touches button >> nth=0', 'saisie'], ['[data-act="regle"] >> nth=0', 'regle'], ['[data-act="cloturer"]', 'cloture']]) {
        await p.click(ouvrirF);
        await p.waitForSelector('dialog[open]');
        await p.waitForTimeout(250);
        const trop = await p.evaluate(() => { const d = document.querySelector('dialog[open]'); const w = d.getBoundingClientRect().right; return [...d.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > w + 1).map(e => e.tagName + '.' + e.className).slice(0, 3); });
        if (trop.length) defauts.push(`${nomEcran} fenêtre ${fichier} : déborde ${trop.join(', ')}`);
        const champs = await p.$$eval('dialog[open] input:not([type=radio]):not([type=checkbox]):not([type=hidden]), dialog[open] select', l => l.filter(e => e.offsetParent).map(e => Math.round(e.getBoundingClientRect().width)));
        if (fichier === 'saisie' && champs.length > 1 && nomEcran === 'téléphone' && Math.max(...champs) - Math.min(...champs) > 1) defauts.push(`téléphone fenêtre saisie : largeurs des champs ${champs.join('/')}`);
        if (SORTIE) await p.screenshot({ path: `${SORTIE}/${nomEcran === 'PC' ? 'pc' : 'tel'}-fenetre-${fichier}.png` });
        await p.keyboard.press('Escape');
        await p.waitForSelector('dialog[open]', { state: 'detached', timeout: 2000 }).catch(() => {});
        if (await p.$('dialog[open]')) defauts.push(`${nomEcran} fenêtre ${fichier} : Échap ne la ferme pas`);
      }
    }
    assert.deepEqual(defauts, [], '\n' + defauts.join('\n'));
  });

  await browser.close();
  console.log(`\n${etapes.length} vérifications passées en ${((Date.now() - debut) / 1000).toFixed(0)} s`);
})().catch(e => { console.error('ÉCHEC :', e.message); process.exit(1); });
