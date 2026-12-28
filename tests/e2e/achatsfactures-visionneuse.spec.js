// A9 (22/12/2026) : la visionneuse du PDF de la fiche d'une facture, plus confortable sans rien perdre. Un test par critère (le nom commence par son numéro, V1 à V11 ; V12 = 12b.16 du Prévisionnel) :
// V1 page, zoom et position gardés à chaque redessin (D6) ; V2 autre facture ; V3 surligneur léger (D8, D12) ; V4 le PDF défile jusqu'au cadre (D9) ; V5 deux cadres, le bon de la page d'avant (D10, D15) ;
// V6 et V7 un clic sur une ligne surligne CETTE ligne aux étapes Chantiers et Catégories (D13) ; V8 rangée sans cadre ; V9 le numéro surligné par défaut tant que rien n'est choisi (décision du 22/12, 9 h 40, qui remplace D14) ;
// V10 un seul choix pour toute la fiche ; V11 inventaire intact (seulement ce que les autres tests ne couvrent pas).
// Aucun réseau réel : faux réseau posé par `window.__accesBase`, PDF de trois pages FABRIQUÉ ici, données inventées (« Article A », facture F-100 de 100 € par ligne). Dépôt public : aucun nom réel.
// Captures (thème sombre ; V3 aussi en clair) seulement si la variable CAPTURES_VISIONNEUSE donne un dossier (jamais écrites dans le dépôt).
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument, attendreCalme } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };

// Ce qui est imprimé sur le PDF : [page, y (fraction depuis le haut), texte]. Les repères ci-dessous entourent ces textes.
const TEXTES = [
  [1, 0.06, 'No facture : F-100'], [1, 0.2, '*** BL no BL-1 du 28/11/2026 ***'], [1, 0.24, 'Chantier : Chantier A'], [1, 0.3, 'Article A            1       100,00'],
  [1, 0.9, '*** BL no BL-2 du 29/11/2026 ***'],
  [2, 0.3, 'Article B            1       100,00'], [2, 0.85, 'Article C            1       100,00'],
  [3, 0.08, 'Article D            1       100,00'], [3, 0.5, 'Article F            1       100,00'], [3, 0.6, 'Article G            1       100,00'],
  [3, 0.8, '*** BL no BL-3 du 30/11/2026 ***'], [3, 0.85, 'Article E            1       100,00'], [3, 0.9, 'Eco-contribution     1         0,10'],
];
/** Un PDF fabriqué ici : `pages` feuilles A4 portant les textes de TEXTES (police Helvetica 12, à 60 points du bord gauche). */
function pdfFictif(pages = 3) {
  const police = 3 + pages * 2;
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i += 1) {
    const lignes = TEXTES.filter(([p]) => p === i + 1).map(([, y, t]) => `BT /F1 12 Tf 60 ${Math.round(842 * (1 - y) - 16)} Td (${t}) Tj ET`).join(' ');
    const flux = `0 g BT /F1 9 Tf 500 20 Td (Page ${i + 1} / ${pages}) Tj ET ${lignes}`;
    objets.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${police} 0 R >> >> >>`, `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`);
  }
  objets.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}

const L = (n, designation, o = {}) => ({ id: `l${n}`, position: n, reference_fournisseur: `REF-${n}`, designation, quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20, ...o });
const LIGNES = [L(1, 'Article A'), L(2, 'Article B'), L(3, 'Article C'), L(4, 'Article D'), L(5, 'Article E'), L(6, 'Eco-contribution', { prix_unitaire_ht: 0.1, montant_ht: 0.1 }),
  L(7, 'Article F'), L(8, 'Article G'), L(9, 'Ligne ajoutée', { ajoutee_a_la_main: true })];
// BL-1 : ligne 1 (son numéro et son chantier page 1). BL-2 : lignes 2 à 4 (numéro en bas de la page 1 ; lignes page 2, page 2 en bas, page 3). BL-3 : lignes 5 et 6 (numéro et lignes page 3 ;
// la 6 est une éco-contribution). BL-4 : lignes 7 et 8 (aucun cadre de numéro ; la 8 n'a pas de cadre). La ligne 9 est ajoutée à la main.
const BONS = [['BL-1', 1, 1, '2026-11-28', 'Chantier A'], ['BL-2', 2, 4, '2026-11-29', 'Chantier A'], ['BL-3', 5, 6, '2026-11-30', 'Chantier A'], ['BL-4', 7, 8, '2026-12-01', 'Chantier A']]
  .map(([numero, premiere, derniere, date, chantier]) => ({ numero, type: 'BL', date, chantier, premiere_ligne: premiere, derniere_ligne: derniere }));
const R = (ligne, nature, page, y, x = 0.09, largeur = 0.6, hauteur = 0.025) => ({ ligne_id: ligne, nature, page, x: String(x), y: String(y), largeur: String(largeur), hauteur: String(hauteur) });
const REPERES = [
  R('l1', 'facture', 1, 0.06, 0.09, 0.33), R('l1', 'bl', 1, 0.2, 0.09, 0.55), R('l1', 'chantier', 1, 0.24, 0.09, 0.38), R('l1', 'ligne', 1, 0.3),
  R('l2', 'bl', 1, 0.9, 0.09, 0.55), R('l2', 'ligne', 2, 0.3), R('l3', 'ligne', 2, 0.85), R('l4', 'ligne', 3, 0.08),
  R('l5', 'bl', 3, 0.8, 0.09, 0.55), R('l5', 'ligne', 3, 0.85), R('l6', 'ligne', 3, 0.9), R('l7', 'ligne', 3, 0.5),
];
const CH = (i, nom) => ({ id: `0000000${i}-0000-4000-8000-00000000000c`, nom, client: null, adresse: null, statut: 'en_cours', code: `CH-${i}`, archive: false });

/** Le faux réseau. `autres` : d'autres factures { id, numero, fichier, lignes, reperes, extra } (une autre facture, une facture du même relevé, une facture rejetée : `extra` = ses champs propres). */
async function poser(page, { autres = [] } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE);
  const modele = listeComplete().find((f) => f.id === 'a1');
  const { chantiers: _c, etablissements_fournisseur: _e, ...m } = modele;
  const facture = (id, numero, fichier, lignes, extra = {}) => ({ ...m, id, numero, fournisseur: 'Fournisseur A', statut: 'a_valider', chantier_id: null, etablissement_id: null, fichier_path: fichier,
    extraction: { ...m.extraction, fournisseur: { ...m.extraction.fournisseur, nom: 'Fournisseur A' }, numero, lignes_lues: lignes.filter((l) => !l.ajoutee_a_la_main).map((l) => l.montant_ht), bons: id === 'v1' ? BONS : [] }, ...extra });
  const factures = [facture('v1', 'F-100', 'espace-essai/v1.pdf', LIGNES), ...autres.map((a) => facture(a.id, a.numero, a.fichier, a.lignes, a.extra))];
  await page.addInitScript(({ factures, lignes, reperes, chantiers }) => {
    window.__appels = [];
    const faux = { endroits: [], ordre: 100 };
    const rep = (corps, statutHttp = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statutHttp, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const eq = (u, k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    // Ce que chaque ligne reçoit (petite règle du jeu d'essai) : le choix posé sur toute la facture, sinon « à choisir ».
    const lignesAffectees = (f) => (lignes[f.id] ?? []).map((l) => {
      const e = faux.endroits.find((x) => x.facture_id === f.id && x.niveau === 'facture');
      return { facture_id: f.id, rangee: 'ligne', ligne_id: l.id, position: l.position, montant_ht: l.montant_ht, quantite: l.quantite, ou: e ? e.reponse : 'a_choisir', chantier_id: e?.chantier_id ?? null,
        part_quantite: l.quantite, part_montant_ht: l.montant_ht, ou_vient_de: e ? 'facture' : 'rien', ou_ordre: null, partage_a_revoir: false, categorie: null, categorie_vient_de: 'rien', categorie_utile: true };
    });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname });
      if (u.pathname === '/rest/v1/factures') { const id = eq(u, 'id'); return liste(factures.filter((f) => !id || f.id === id)); }
      if (u.pathname === '/rest/v1/lignes_facture') return liste(lignes[eq(u, 'facture_id')] ?? []);
      if (u.pathname === '/rest/v1/factures_reperes') return liste(reperes[eq(u, 'facture_id')] ?? []);
      if (u.pathname === '/rest/v1/chantiers') return liste(chantiers);
      if (u.pathname === '/rest/v1/etablissements_fournisseur' || u.pathname === '/rest/v1/fournisseurs') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/v_affectation_endroits' || u.pathname === '/rest/v1/v_affectation_lignes') {
        const f = factures.find((x) => x.id === eq(u, 'facture_id'));
        if (!f) return liste([]);
        return liste(u.pathname.endsWith('endroits') ? faux.endroits.filter((e) => e.facture_id === f.id).map((e) => ({ ...e, endroit_existe: true })) : lignesAffectees(f));
      }
      if (u.pathname === '/action/affecter_facture' && init.method === 'POST') {
        faux.ordre += 1;
        faux.endroits = [...faux.endroits.filter((e) => !(e.facture_id === corps.facture_id && e.niveau === corps.niveau && e.question === (corps.question ?? 'ou'))), { facture_id: corps.facture_id, question: corps.question ?? 'ou', niveau: corps.niveau, bon_numero: corps.bon_numero ?? null,
          ligne_id: corps.ligne_id ?? null, ligne_position: null, ordre: faux.ordre, reponse: corps.reponse, chantier_id: corps.chantier_id ?? null, categorie: corps.categorie ?? null, parts: null, origine: 'personne' }];
        return rep({ ok: true, resultat: 'ecrit', ordre: faux.ordre, reponse: corps.reponse });
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return rep({ code: 'relation_inconnue', message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures, lignes: { v1: LIGNES, ...Object.fromEntries(autres.map((a) => [a.id, a.lignes])) }, reperes: { v1: REPERES, ...Object.fromEntries(autres.map((a) => [a.id, a.reperes])) }, chantiers: [CH(1, 'chantier A'), CH(2, 'chantier B')] });
  const fichiers = { n: 0 };
  await page.route('**/storage/v1/object/sign/**', (route) => { fichiers.n += 1; return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif(3) }); });
  return fichiers;
}
async function ouvrir(page, options) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fichiers = await poser(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/v1' });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toBeVisible();
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(3);
  await attendreCalme(page, 300, 4000);
  return fichiers;
}

const rangee = (page, n) => page.locator(`[data-bloc="lignes"] tbody tr[data-ligne="${n}"]`);
const bon = (page, numero) => page.locator('[data-bloc="lignes"] tr[data-role="bon"]').filter({ hasText: numero });
const etapeLigne = (page, id) => page.locator(`tr.etape-ligne[data-etape-cle="ligne:${id}"]`);
const etapeBon = (page, numero) => page.locator(`tr[data-role="bon"][data-bon="${numero}"]`);
const phrase = (page) => page.locator('[data-role="repere-phrase"][data-place="tableau"]');
const cadres = (page) => page.locator('[data-role="colonne-pdf"] .pdf-repere');
const roles = (page) => cadres(page).evaluateAll((els) => els.map((el) => el.dataset.roleRepere));
const numeroDePage = (page) => page.locator('[data-role="numero-page"]');
const zoomTexte = (page) => page.locator('[data-action="zoom-100"]');
const caseNumero = (page) => page.locator('[data-bloc="champs"] [data-champ="numero"]');
const ronds = (page) => page.locator('[data-role="etape-ronds"]');
/** La position de la feuille (défilement de la colonne du PDF). */
const position = (page) => page.locator('[data-role="pdf-defilement"]').evaluate((c) => ({ haut: Math.round(c.scrollTop), gauche: Math.round(c.scrollLeft), regle: c.dataset.regleVue ?? null }));
/** Pour chaque cadre posé : son rôle et s'il est visible dans la colonne du PDF (toute sa hauteur ; en largeur, son début, puisqu'au zoom fort une ligne est plus large que la colonne). */
const visibles = (page) => page.evaluate(() => {
  const c = document.querySelector('[data-role="pdf-defilement"]').getBoundingClientRect();
  return [...document.querySelectorAll('[data-role="colonne-pdf"] .pdf-repere')].map((el) => {
    const r = el.getBoundingClientRect();
    return { role: el.dataset.roleRepere, visible: r.top >= c.top - 1 && r.bottom <= c.bottom + 1 && r.left >= c.left - 1 && r.left < c.right - 20, haut: Math.round(r.top - c.top) };
  });
});
async function zoomer(page, pourcent) {
  const plus = page.locator('[data-action="zoom-plus"]');
  while (Number((await zoomTexte(page).textContent()).replace(/\D/g, '')) < pourcent) await plus.click();
  await expect(zoomTexte(page)).toHaveText(`${pourcent} %`);
  await attendreCalme(page, 300, 3000);
}
async function capturer(page, nom, themes = ['sombre']) {
  const dossier = process.env.CAPTURES_VISIONNEUSE;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  await page.mouse.move(700, 180);   // la souris sur une zone vide : aucune rangée survolée sur la capture
  for (const theme of themes) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await attendreCalme(page, 300, 3000);
    await page.screenshot({ path: `${dossier}/${nom}${themes.length > 1 ? `-${theme}` : ''}.png`, animations: 'disabled' });
  }
}

test('V1 page, zoom et position gardés à chaque redessin : étape Chantier, retour au tableau, choix dans une case « Chantier » puis « Catégorie » ; le fichier n\'est jamais relu', async ({ page }) => {
  const fichiers = await ouvrir(page);
  await zoomer(page, 150);
  await page.locator('[data-action="page-suivante"]').click();
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop += 120; c.scrollLeft += 40; });
  await attendreCalme(page, 300, 2000);
  const avant = await position(page);
  const page2 = await numeroDePage(page).textContent();
  expect(avant.haut).toBeGreaterThan(0);
  const lus = fichiers.n;
  const verifier = async (etape) => {
    await attendreCalme(page, 300, 3000);
    const p = await position(page);
    expect({ etape, haut: p.haut, gauche: p.gauche }).toEqual({ etape, haut: avant.haut, gauche: avant.gauche });
    await expect(zoomTexte(page)).toHaveText('150 %');
    await expect(numeroDePage(page)).toHaveText(page2);
    expect(fichiers.n, `${etape} : le fichier n'est pas relu`).toBe(lus);
  };
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  await verifier('Chantiers');
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  await verifier('retour au tableau');
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await page.locator('[data-role="toute-la-facture"] [data-role="case-ou"]').click();
  await page.locator('[data-role="menu-case"]').getByRole('option', { name: 'chantier A', exact: true }).click();
  await expect(page.locator('[data-role="toute-la-facture"] [data-role="case-ou"]')).toContainText('chantier A');
  await verifier('choix dans une case « Chantier »');
  await page.locator('[data-role="toute-la-facture"] [data-role="case-quoi"]').click();
  await page.locator('[data-role="menu-case"]').getByRole('option', { name: 'Matériaux', exact: true }).click();
  await expect(page.locator('[data-role="toute-la-facture"] [data-role="case-quoi"]')).toContainText('Matériaux');
  await verifier('choix dans une case « Catégorie »');
  await capturer(page, 'V1-page-zoom-gardes');
});

test('V2 autre facture : page de SON numéro, surligné par défaut, choix oublié ; même chose pour une facture du même relevé', async ({ page }) => {
  const autre = { id: 'v2', numero: 'F-200', fichier: 'espace-essai/v2.pdf', lignes: [L(1, 'Article H')].map((l) => ({ ...l, id: 'm1' })), reperes: [R('m1', 'facture', 2, 0.06, 0.09, 0.33), R('m1', 'ligne', 2, 0.3)] };
  const releve = { id: 'v3', numero: 'F-300', fichier: 'espace-essai/v1.pdf', lignes: [L(1, 'Article K')].map((l) => ({ ...l, id: 'k1' })), reperes: [R('k1', 'facture', 3, 0.06, 0.09, 0.33), R('k1', 'ligne', 3, 0.3)] };
  await ouvrir(page, { autres: [autre, releve] });
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  await zoomer(page, 150);
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(2);
  // Une autre facture, un autre fichier : lecteur neuf, 100 %, page de son numéro, seul SON numéro surligné, aucun choix.
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/v2'; });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toContainText('Article H');
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(3);
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await expect(zoomTexte(page)).toHaveText('100 %');
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['facture']);
  await expect(page.locator('.repere-actif')).toHaveCount(0);
  await expect(phrase(page)).toBeHidden();
  await capturer(page, 'V2-autre-facture');
  // Une facture du MÊME relevé (même fichier) : la page de SON numéro (page 3), SON numéro surligné, aucun choix.
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/v3'; });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toContainText('Article K');
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(3);
  await expect(numeroDePage(page)).toHaveText('Page 3 sur 3');
  await expect(cadres(page)).toHaveCount(1);
  expect((await cadres(page).first().evaluate((el) => el.closest('.pdf-page-bloc') === document.querySelectorAll('.pdf-page-bloc')[2]))).toBe(true);
  await expect(page.locator('.repere-actif')).toHaveCount(0);
  await capturer(page, 'V2-releve-meme-fichier');
});

test('V3 surligneur léger : jaune pâle qui laisse lire le texte, contour doré de 1 px, mêmes valeurs en clair et en sombre ; couleurs prises dans les variables du thème', async ({ page }) => {
  await ouvrir(page);
  await zoomer(page, 200);
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(1);
  const styles = {};
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    styles[theme] = await cadres(page).first().evaluate((el) => { const s = getComputedStyle(el); return { fond: s.backgroundColor, trait: s.borderTopColor, largeur: s.borderTopWidth, style: s.borderTopStyle }; });
  }
  expect(styles.clair).toEqual({ fond: 'rgba(255, 214, 0, 0.25)', trait: 'rgb(200, 162, 0)', largeur: '1px', style: 'solid' });
  expect(styles.sombre).toEqual(styles.clair);
  // Le texte reste lisible : le fond ne couvre la page qu'au quart (le texte noir passe dessous), et le contour existe (le cadre se voit sans la couleur).
  expect(Number(styles.clair.fond.match(/[\d.]+\)$/)[0].replace(')', ''))).toBeLessThanOrEqual(0.3);
  // Aucune couleur écrite en dur dans la règle du cadre : deux variables de css/tokens.css.
  const regle = await page.evaluate(() => [...document.styleSheets].flatMap((f) => { try { return [...f.cssRules]; } catch { return []; } }).map((r) => r.cssText).find((t) => t.startsWith('.pdf-repere {')));
  expect(regle).toContain('var(--cadre-repere-fond)');
  expect(regle).toContain('var(--cadre-repere-trait)');
  expect(regle).not.toMatch(/#[0-9a-f]{3,6}|rgba?\(/i);
  await capturer(page, 'V3-surligneur', ['clair', 'sombre']);
});

test('V4 le PDF défile jusqu\'au cadre d\'une ligne cliquée hors de la partie visible (zoom 200 %, bas de page) ; un cadre déjà visible ne fait rien bouger', async ({ page }) => {
  await ouvrir(page);
  await zoomer(page, 200);
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  // La ligne 5 est en bas de la page 3 (son bon est sur la même page : un seul cadre).
  await rangee(page, 5).click();
  await expect(cadres(page)).toHaveCount(1);
  await expect.poll(async () => (await visibles(page))[0]?.visible, { timeout: 5000 }).toBe(true);
  await expect(numeroDePage(page)).toHaveText('Page 3 sur 3');
  // Déjà visible : on décale un peu la feuille (le cadre reste visible), un second clic ne la fait pas bouger.
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop -= 30; });
  await attendreCalme(page, 300, 2000);
  const avant = await position(page);
  expect((await visibles(page))[0].visible).toBe(true);
  await rangee(page, 5).click();
  await attendreCalme(page, 300, 2000);
  expect((await position(page)).haut).toBe(avant.haut);
  expect((await position(page)).regle).toBe('visible');
  await capturer(page, 'V4-defile-jusqu-au-cadre');
});

test('V5 deux cadres : le numéro du bon sur la page juste avant + la ligne ; le bon d\'abord s\'ils ne tiennent pas ; la ligne cliquée quand elle est loin ; sinon la ligne seule', async ({ page }) => {
  await ouvrir(page);
  // (a) zoom 200 % : la ligne 2 (haut de la page 2) et le numéro BL-2 (bas de la page 1) : deux cadres, montrés ensemble.
  await zoomer(page, 200);
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(2);
  expect(await roles(page)).toEqual(['bl', 'ligne']);
  await expect.poll(async () => (await visibles(page)).every((c) => c.visible), { timeout: 5000 }).toBe(true);
  expect((await position(page)).regle).toBe('a');
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
  await capturer(page, 'V5-deux-cadres');
  // (b) zoom 300 % : ils ne tiennent plus ensemble, la ligne est proche : le bon d'abord, en haut ; la ligne juste en dessous.
  await zoomer(page, 300);
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop = 0; });
  await rangee(page, 2).click();
  await expect.poll(async () => (await position(page)).regle, { timeout: 5000 }).toBe('b');
  await expect.poll(async () => (await visibles(page)).find((c) => c.role === 'bl')?.visible, { timeout: 5000 }).toBe(true);
  const [b, l] = await visibles(page);
  expect(b.haut).toBeLessThan(l.haut);
  await capturer(page, 'V5-zoom-fort-bon-d-abord');
  // (c) la ligne 3, en bas de la page 2, loin du bon (plus de deux hauteurs visibles) : la vue va sur la ligne cliquée ; le cadre du bon reste posé plus haut.
  await rangee(page, 3).click();
  await expect(cadres(page)).toHaveCount(2);
  await expect.poll(async () => (await visibles(page)).find((c) => c.role === 'ligne')?.visible, { timeout: 5000 }).toBe(true);
  expect((await position(page)).regle).toBe('c');
  expect((await visibles(page)).find((c) => c.role === 'bl').visible).toBe(false);
  await capturer(page, 'V5-ligne-loin-du-bon');
  // Le bon deux pages plus haut (ligne 4, page 3) ou sur la même page (ligne 5) : la ligne seule.
  await rangee(page, 4).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await rangee(page, 5).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  // Bon sans cadre (BL-4) : la ligne seule, aucun message nouveau.
  await rangee(page, 7).click();
  await expect(cadres(page)).toHaveCount(1);
  await expect(phrase(page)).toHaveText('Ligne 7 : cadre posé sur la facture.');
  // Ligne sans cadre (éco-contribution) dont le bon a un cadre : aucun cadre, « Ligne 6 : – ⓘ ».
  await rangee(page, 6).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toHaveText('Ligne 6 : –', { useInnerText: true });
  await expect(phrase(page).locator('button[data-role="info"]')).toHaveCount(1);
});

const REJETEE = { id: 'v4', numero: 'F-400', fichier: 'espace-essai/v1.pdf', lignes: [L(1, 'Article R')].map((l) => ({ ...l, id: 'q1' })), reperes: [R('q1', 'ligne', 2, 0.3)],
  extra: { statut: 'refusee', motif_refus: 'Doublon d’une facture déjà reçue.', date_decision: '2026-12-10T09:00:00Z', decide_par: 'personne@exemple.test' } };
test('V6 étape Chantiers : un clic sur une ligne surligne CETTE ligne, un bon ses cadres ; la case « Où » ne pose rien ; « Toute la facture » et une ligne ajoutée ne se cliquent pas ; compte lecteur ; choix gardé ; facture rejetée', async ({ page }) => {
  await ouvrir(page, { autres: [REJETEE] });
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  await etapeLigne(page, 'l1').locator('td').first().click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await expect(etapeLigne(page, 'l1')).toHaveClass(/repere-actif/);
  await expect(etapeLigne(page, 'l1')).toHaveAttribute('aria-current', 'true');
  await expect(phrase(page)).toHaveText('Ligne 1 : cadre posé sur la facture.');
  // Une rangée de bon : le numéro du BL et la ligne du chantier de ce bon.
  await etapeBon(page, 'BL-1').locator('[data-role="titre-bon"]').click();
  await expect(cadres(page)).toHaveCount(2);
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  await expect(etapeBon(page, 'BL-1')).toHaveClass(/repere-actif/);
  await expect(etapeLigne(page, 'l1')).not.toHaveClass(/repere-actif/);
  await expect(phrase(page)).toHaveText('BL n° BL-1 : cadre posé sur la facture.');
  // Un clic dans une case « Où » ouvre son menu et ne pose aucun cadre.
  await etapeBon(page, 'BL-2').locator('[data-role="case-ou"]').click();
  await expect(page.locator('[data-role="menu-case"]')).toBeVisible();
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  await page.keyboard.press('Escape');
  // « Toute la facture » et une ligne ajoutée à la main ne se cliquent pas.
  await expect(page.locator('[data-role="toute-la-facture"]')).not.toHaveClass(/ligne-reperable/);
  await expect(page.locator('[data-role="toute-la-facture"]')).not.toHaveAttribute('tabindex', /.*/);
  // 27/12/2026 (tableau unique) : une ligne ajoutée à la main se clique pour montrer SA case (« une ligne seule peut toujours être changée »), mais elle ne pose jamais de cadre : les cadres d'avant restent.
  await expect(etapeLigne(page, 'l9')).not.toHaveAttribute('data-ligne-id', /.*/);
  await etapeLigne(page, 'l9').locator('td').first().click();
  await expect(etapeLigne(page, 'l9')).not.toHaveClass(/repere-actif/);
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  await capturer(page, 'V6-etape-chantiers');
  // Compte lecteur : le clic surligne quand même (c'est une lecture).
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await etapeLigne(page, 'l4').locator('td').first().click();
  await expect(cadres(page)).toHaveCount(1);
  await expect(etapeLigne(page, 'l4')).toHaveClass(/repere-actif/);
  // Le choix est gardé en refermant puis en rouvrant l'étape : la même ligne y est marquée, le cadre reste, la phrase aussi.
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  await expect(etapeLigne(page, 'l4')).toHaveClass(/repere-actif/);
  await expect(cadres(page)).toHaveCount(1);
  await expect(phrase(page)).toHaveText('Ligne 4 : cadre posé sur la facture.');
  // Une facture REJETÉE (relecture du 22/12) : l'étape se lit, et un clic sur une ligne la surligne quand même (c'est une lecture).
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/v4'; });
  await expect(page.locator('[data-role="examiner"]').getByText('Article R').first()).toBeVisible();
  await attendreCalme(page, 300, 3000);
  if (!(await page.locator('[data-bloc="etape-chantiers"]').isVisible())) await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"] [data-role="affectation-bloquee"]')).toContainText('rejetée');
  await etapeLigne(page, 'q1').locator('td').first().click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await expect(etapeLigne(page, 'q1')).toHaveClass(/repere-actif/);
});

test('V7 étape Chantier, la catégorie : même comportement (ligne, bon ; la case « Catégorie » ne pose rien) ; au clavier aussi', async ({ page }) => {
  await ouvrir(page);
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  await etapeLigne(page, 'l2').locator('td').first().click();
  await expect(cadres(page)).toHaveCount(2);   // la ligne 2 : son bon BL-2 est en bas de la page d'avant
  expect(await roles(page)).toEqual(['bl', 'ligne']);
  await expect(etapeLigne(page, 'l2')).toHaveClass(/repere-actif/);
  await etapeBon(page, 'BL-1').locator('[data-role="titre-bon"]').click();
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  // La case s'ouvre une fois le chantier choisi (24/12/2026) ; un clic dessus ne change pas les cadres.
  await page.locator('[data-role="toute-la-facture"] [data-role="case-ou"]').click();
  await page.locator('[data-role="menu-case"]').getByRole('option', { name: 'Stock', exact: true }).click();
  await etapeBon(page, 'BL-1').locator('[data-role="case-quoi"]').click();
  await expect(page.locator('[data-role="menu-case"]')).toBeVisible();
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  await page.keyboard.press('Escape');
  await etapeLigne(page, 'l1').focus();
  await page.keyboard.press('Enter');
  await expect(etapeLigne(page, 'l1')).toHaveClass(/repere-actif/);
  expect(await roles(page)).toEqual(['ligne']);
  await expect(etapeLigne(page, 'l1')).toHaveAttribute('aria-label', 'Voir cette ligne sur la facture');
  await capturer(page, 'V7-etape-chantier-categorie');
});

test('V8 une rangée cliquable sans cadre, à chaque étape : aucun cadre, le lecteur ne bouge pas, « Ligne 8 : – ⓘ », la bulle dit pourquoi', async ({ page }) => {
  await ouvrir(page);
  const verifier = async () => {
    await expect(cadres(page)).toHaveCount(0);
    await expect(phrase(page)).toHaveText('Ligne 8 : –', { useInnerText: true });
    await expect(phrase(page).locator('button[data-role="info"]')).toHaveCount(1);
    await expect(phrase(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(phrase(page).locator('[role="tooltip"]')).toHaveText('Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.');
    await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  };
  await rangee(page, 8).click();
  await verifier();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await etapeLigne(page, 'l1').locator('td').first().click();
  await etapeLigne(page, 'l8').locator('td').first().click();
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop = 0; });
  await attendreCalme(page, 300, 2000);
  await verifier();
  await capturer(page, 'V8-sans-cadre');
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await etapeLigne(page, 'l8').locator('td').first().click();
  await verifier();
});

// Décision du propriétaire du 22/12/2026 (9 h 40), qui remplace D14 : « par défaut, c'est le numéro de facture qui est surligné ». V9 MODIFIÉ (avant : surligné au clic sur la case « Numéro »).
test('V9 le numéro de la facture : surligné par défaut tant que rien n\'est choisi (sa page ouverte) ; une ligne choisie le remplace ; la case « Numéro » se clique (CAD) ; le choix survit à une relecture', async ({ page }) => {
  await ouvrir(page);
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['facture']);
  await expect(cadres(page).first()).toHaveAttribute('aria-label', 'Numéro de la facture');
  await expect(phrase(page)).toBeHidden();   // rien de choisi : aucune phrase
  await expect(page.locator('[data-role="repere-phrase-numero"]')).toHaveCount(0);
  // CAD : la case « Numéro » se clique comme la date et les totaux ; surlignée par défaut, elle n'est pas « choisie » pour autant.
  await expect(caseNumero(page)).toHaveClass(/champ-reperable/);
  await expect(caseNumero(page)).not.toHaveClass(/repere-actif/);
  await capturer(page, 'V9-numero-par-defaut', ['clair']);
  // Une ligne choisie : SEUL son cadre ; le numéro n'est plus surligné.
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await expect(phrase(page)).toHaveText('Ligne 1 : cadre posé sur la facture.');
  await capturer(page, 'V9-ligne-choisie-numero-plus-surligne', ['clair']);
  // CAD : un clic sur la case « Numéro » en fait le choix ; une ligne le remplace.
  await caseNumero(page).locator('.etiquette').click();
  expect(await roles(page)).toEqual(['facture']);
  await expect(caseNumero(page)).toHaveClass(/repere-actif/);
  await expect(rangee(page, 1)).not.toHaveClass(/repere-actif/);
  await rangee(page, 1).click();
  expect(await roles(page)).toEqual(['ligne']);
  await expect(rangee(page, 1)).toHaveClass(/repere-actif/);
  // Une relecture de la fiche (facture remise en place ailleurs) : le choix reste, le numéro ne revient pas.
  await page.evaluate(async () => { (await import('/js/modules/achatsfactures/suite-factures.js')).annoncerFactureRemise('v1'); });
  await attendreCalme(page, 400, 4000);
  await expect(rangee(page, 1)).toHaveClass(/repere-actif/);
  expect(await roles(page)).toEqual(['ligne']);
});

test('V10 un seul choix à la fois dans toute la fiche : une ligne du tableau, puis une autre à l\'étape Chantiers : seule la seconde est surlignée et marquée', async ({ page }) => {
  await ouvrir(page);
  await rangee(page, 1).click();
  await expect(rangee(page, 1)).toHaveClass(/repere-actif/);
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(etapeLigne(page, 'l1')).toHaveClass(/repere-actif/);   // le choix a suivi
  await etapeLigne(page, 'l4').locator('td').first().click();
  await expect(page.locator('.repere-actif')).toHaveCount(1);
  await expect(etapeLigne(page, 'l4')).toHaveClass(/repere-actif/);
  expect(await roles(page)).toEqual(['ligne']);
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  await expect(page.locator('.repere-actif')).toHaveCount(1);
  await expect(rangee(page, 4)).toHaveClass(/repere-actif/);
  await capturer(page, 'V10-un-seul-choix');
});

test('V11 inventaire de la visionneuse intact : lien du PDF, zoom − % +, « Page x sur N », ‹ ›, glisser, double-clic, ← →, ouverture sur la page du numéro, éco sans cadre, aucune requête au clic', async ({ page }) => {
  await ouvrir(page);
  // Ouverture sur la page du numéro au premier affichage (page 1 ici), le numéro surligné.
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  expect(await roles(page)).toEqual(['facture']);
  await expect(page.locator('a.pdf-lien')).toHaveText('Ouvrir le PDF dans un nouvel onglet');
  await expect(page.locator('a.pdf-lien')).toHaveAttribute('target', '_blank');
  // Zoom − % + et retour à 100 %.
  await page.locator('[data-action="zoom-plus"]').click();
  await expect(zoomTexte(page)).toHaveText('125 %');
  await page.locator('[data-action="zoom-moins"]').click();
  await expect(zoomTexte(page)).toHaveText('100 %');
  await page.locator('[data-action="zoom-plus"]').click();
  await zoomTexte(page).click();
  await expect(zoomTexte(page)).toHaveText('100 %');
  // ‹ › et ← → (la feuille ne déborde pas : changent de page).
  await page.locator('[data-action="page-suivante"]').click();
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await page.locator('[data-action="page-precedente"]').click();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  await page.locator('[data-role="pdf-defilement"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await page.keyboard.press('ArrowLeft');
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  // Double-clic : zoom 200 % ; glisser la feuille à la souris la fait défiler.
  const zone = await page.locator('[data-role="pdf-defilement"]').boundingBox();
  await page.mouse.dblclick(zone.x + zone.width / 2, zone.y + zone.height / 2);
  await expect(zoomTexte(page)).toHaveText('200 %');
  await attendreCalme(page, 300, 2000);
  const avant = await position(page);
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2);
  await page.mouse.down();
  await page.mouse.move(zone.x + zone.width / 2 - 60, zone.y + zone.height / 2 - 80, { steps: 5 });
  await page.mouse.up();
  const apres = await position(page);
  expect(apres.haut).toBeGreaterThan(avant.haut);
  // Une éco-contribution n'a jamais de cadre (même si la base en range un) ; aucune requête au clic.
  const appels = await page.evaluate(() => window.__appels.length);
  await rangee(page, 6).click();
  await expect(cadres(page)).toHaveCount(0);
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.__appels.length)).toBe(appels);
  // « Nos contrôles » : aucun contrôle ne se clique pour poser un cadre (Décision prise seul, lot de l'étape « Contrôles »).
  await expect(page.locator('li.controle.ligne-reperable, li.controle[tabindex]')).toHaveCount(0);
  await capturer(page, 'V11-inventaire');
});

test('V11 messages d\'erreur inchangés : un PDF illisible dit « Le PDF n’a pas pu être lu. » avec « Réessayer »', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await poser(page);
  await page.unroute('**/storage/v1/object/sign/**');
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('pas un pdf', 'latin1') }));
  await connecter(page, undefined, { route: 'achatsfactures/examiner/v1' });
  await expect(page.locator('[data-etat="pdf-indisponible"]')).toContainText('Le PDF n’a pas pu être lu.');
  await expect(page.locator('[data-etat="pdf-indisponible"]')).toContainText('Il est abîmé, introuvable, ou le lien a expiré.');
  await expect(page.locator('[data-action="reessayer-pdf"]')).toHaveText('Réessayer');
});
