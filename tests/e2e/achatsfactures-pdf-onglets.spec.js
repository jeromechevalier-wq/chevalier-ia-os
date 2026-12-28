// A16 (22/12/2026) : le PDF d'une facture garde sa page, son zoom et sa position quand on change d'onglet de travail, tant que l'onglet reste ouvert. Un test par critère (G1 à G10 ; G6 et G7 ont
// aussi leurs tests purs dans tests/achatsfactures-pdf-onglets.test.js ; G9 = les tests existants du Courrier et du Prévisionnel). Ordinateur seulement.
// Aucun réseau réel : faux réseau posé par `window.__accesBase`, PDF de trois pages FABRIQUÉ ici, données inventées (« Fournisseur A », factures F-100, F-101, F-102 de 100 €). Dépôt public : aucun nom réel.
// Captures (thème sombre, zone de travail sans le menu, ramenées à 900 px de large) seulement si la variable CAPTURES_A16 donne un dossier (jamais écrites dans le dépôt).
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test, expect, connecter, ecrireDocument, attendreCalme } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };

/** Un PDF fabriqué ici : trois feuilles A4, « Page n / 3 » en bas et quelques lignes de texte. */
function pdfFictif(pages = 3) {
  const police = 3 + pages * 2;
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i += 1) {
    const lignes = [0.1, 0.3, 0.5, 0.7, 0.9].map((y, k) => `BT /F1 12 Tf 60 ${Math.round(842 * (1 - y) - 16)} Td (Page ${i + 1} - Article ${k + 1}            1       100,00) Tj ET`).join(' ');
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

const L = (n) => ({ id: `l${n}`, position: n, reference_fournisseur: `REF-${n}`, designation: `Article ${n}`, quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20 });
const LIGNES = [L(1), L(2), L(3)];
const R = (ligne, nature, page, y) => ({ ligne_id: ligne, nature, page, x: '0.09', y: String(y), largeur: '0.6', hauteur: '0.025' });
// Le numéro de F-100 est en haut de la page 1 ; celui de F-101 et de F-102 en haut de la page 2 (leur « page du numéro » se distingue ainsi d'un départ en haut du document).
const REPERES = { v1: [R('l1', 'facture', 1, 0.08), R('l2', 'ligne', 2, 0.3)], v2: [R('l1', 'facture', 2, 0.08)], v3: [R('l1', 'facture', 2, 0.08)] };
const CHANTIER = { id: '00000001-0000-4000-8000-00000000000c', nom: 'Chantier A', client: null, adresse: null, statut: 'en_cours', code: 'CH-1', archive: false };
const FOURNISSEURS = [{ id: 'fo1', siren: '000000001', nom: 'Fournisseur A', statut: 'actif' }, { id: 'fo2', siren: '000000002', nom: 'Fournisseur B', statut: 'actif' }];

/** Le faux réseau : trois factures (v1 = F-100 et v2 = F-101 du « Fournisseur A », v3 = F-102 du « Fournisseur B »), chacune son PDF de trois pages. Rend le compteur des PDF servis. */
async function poser(page) {
  await ecrireDocument('base_parametres/connexion', FICHE);
  const modele = listeComplete().find((f) => f.id === 'a1');
  const { chantiers: _c, etablissements_fournisseur: _e, ...m } = modele;
  const facture = (id, numero, fournisseur) => ({ ...m, id, numero, fournisseur, statut: 'a_valider', chantier_id: CHANTIER.id, chantiers: { nom: CHANTIER.nom }, etablissement_id: null, fichier_path: `espace-essai/${id}.pdf`,
    extraction: { ...m.extraction, fournisseur: { ...m.extraction.fournisseur, nom: fournisseur }, numero, lignes_lues: LIGNES.map((l) => l.montant_ht), bons: [] } });
  const factures = [facture('v1', 'F-100', 'Fournisseur A'), facture('v2', 'F-101', 'Fournisseur A'), facture('v3', 'F-102', 'Fournisseur B')];
  await page.addInitScript(({ factures, lignes, reperes, chantiers, fournisseurs }) => {
    window.__appels = [];
    const rep = (corps, statutHttp = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statutHttp, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const eq = (u, k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname });
      if (u.pathname === '/rest/v1/factures') { const id = eq(u, 'id'); return liste(factures.filter((f) => !id || f.id === id)); }
      if (u.pathname === '/rest/v1/lignes_facture') return liste(lignes);
      if (u.pathname === '/rest/v1/factures_reperes') return liste(reperes[eq(u, 'facture_id')] ?? []);
      if (u.pathname === '/rest/v1/chantiers') return liste(chantiers);
      if (u.pathname === '/rest/v1/fournisseurs') { const id = eq(u, 'id'); return liste(fournisseurs.filter((f) => !id || f.id === id)); }
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/v_affectation_endroits') return liste([]);
      if (u.pathname === '/rest/v1/v_affectation_lignes') {
        const f = eq(u, 'facture_id');
        return liste(lignes.map((l) => ({ facture_id: f, rangee: 'ligne', ligne_id: l.id, position: l.position, montant_ht: l.montant_ht, quantite: l.quantite, ou: 'a_choisir', chantier_id: null,
          part_quantite: l.quantite, part_montant_ht: l.montant_ht, ou_vient_de: 'rien', ou_ordre: null, partage_a_revoir: false, categorie: null, categorie_vient_de: 'rien', categorie_utile: true })));
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return rep({ code: 'relation_inconnue', message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures, lignes: LIGNES, reperes: REPERES, chantiers: [CHANTIER], fournisseurs: FOURNISSEURS });
  const fichiers = { n: 0, pages: 3 };   // `pages` : le nombre de pages du PDF servi (G6 : un PDF qui a perdu des pages)
  await page.route('**/storage/v1/object/sign/**', (route) => { fichiers.n += 1; return route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif(fichiers.pages) }); });
  return fichiers;
}

const BARRE = '[data-role="barre-postes"]';
const onglet = (page, nom) => page.locator(`${BARRE} [role="tab"][title="${nom}"]`);   // le titre complet (le texte affiché est coupé à 12 caractères)
const fermerOnglet = (page, nom) => page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${nom}"]`);
const sousOnglet = (page, id) => page.locator(`[data-role="barre-sous-postes"] [role="tab"][data-sous="facture:${id}"]`);
const numeroDePage = (page) => page.locator('[data-role="numero-page"]');
const zoomTexte = (page) => page.locator('[data-action="zoom-100"]');
const position = (page) => page.locator('[data-role="pdf-defilement"]').evaluate((c) => ({ haut: Math.round(c.scrollTop), gauche: Math.round(c.scrollLeft) }));
const ronds = (page) => page.locator('[data-role="etape-ronds"]');

/** Attend la fiche de la facture `numero` affichée, son PDF dessiné (trois pages) et la page posée. */
async function factureAffichee(page, numero, pages = 3, contenu = '[data-bloc="lignes"] tbody tr[data-ligne="1"]') {
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="examiner"]')).toContainText(`N° ${numero}`);
  await expect(page.locator(contenu)).toBeVisible();
  await expect(page.locator('[data-role="colonne-pdf"] .pdf-page-bloc')).toHaveCount(pages);
  await expect(numeroDePage(page)).toBeVisible();
  await attendreCalme(page, 400, 5000);
}
async function demarrer(page, route) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fichiers = await poser(page);
  await connecter(page, undefined, { route });
  return fichiers;
}
/** Va à une adresse (comme un lien) : un autre onglet de travail s'ouvre ou se retrouve. */
async function allerA(page, route) {
  await page.evaluate((r) => { location.hash = `#/${r}`; }, route);
}
async function zoomer(page, pourcent) {
  const plus = page.locator('[data-action="zoom-plus"]');
  while (Number((await zoomTexte(page).textContent()).replace(/\D/g, '')) < pourcent) await plus.click();
  await expect(zoomTexte(page)).toHaveText(`${pourcent} %`);
  await attendreCalme(page, 300, 3000);
}
/** Page `n`, zoom `pourcent`, puis la feuille poussée vers le bas à droite. Rend la vue obtenue. */
async function poserVue(page, { n, pourcent }) {
  await zoomer(page, pourcent);
  for (let i = 0; i < 4 && (await numeroDePage(page).textContent()) !== `Page ${n} sur 3`; i += 1) {
    const actuelle = Number((await numeroDePage(page).textContent()).match(/Page (\d+)/)[1]);
    await page.locator(actuelle < n ? '[data-action="page-suivante"]' : '[data-action="page-precedente"]').click();
  }
  await expect(numeroDePage(page)).toHaveText(`Page ${n} sur 3`);
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop += 60; c.scrollLeft += 90; });
  await attendreCalme(page, 400, 3000);
  const p = await position(page);
  expect(p.gauche, 'la feuille est poussée vers la droite').toBeGreaterThan(0);
  await expect(numeroDePage(page)).toHaveText(`Page ${n} sur 3`);
  return { ...p, page: `Page ${n} sur 3`, zoom: `${pourcent} %` };
}
/** La vue est-elle celle d'avant ? Page et zoom exacts ; position à quelques pixels près. */
async function memeVue(page, avant, quoi) {
  await expect(numeroDePage(page), `${quoi} : page`).toHaveText(avant.page);
  await expect(zoomTexte(page), `${quoi} : zoom`).toHaveText(avant.zoom);
  await expect.poll(async () => { const p = await position(page); return Math.abs(p.haut - avant.haut) <= 3 && Math.abs(p.gauche - avant.gauche) <= 3; }, { message: `${quoi} : même position` }).toBe(true);
}
async function departNormal(page, pageDuNumero, quoi) {
  await expect(zoomTexte(page), `${quoi} : 100 %`).toHaveText('100 %');
  await expect(numeroDePage(page), `${quoi} : page du numéro`).toHaveText(`Page ${pageDuNumero} sur 3`);
}
async function capturer(page, nom) {
  const dossier = process.env.CAPTURES_A16;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  await page.mouse.move(1270, 790);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await attendreCalme(page, 300, 3000);
  const menu = await page.locator('.menu').first().boundingBox();
  const x = menu ? Math.round(menu.x + menu.width) : 0;
  const chemin = `${dossier}/${nom}.png`;
  await page.screenshot({ path: chemin, animations: 'disabled', clip: { x, y: 0, width: 1280 - x, height: 800 } });
  try { execFileSync('sips', ['--resampleWidth', '900', chemin], { stdio: 'ignore' }); } catch { /* sans sips (hors Mac) : capture à sa taille */ }
}

test('G1 page, zoom et position gardés en changeant d’onglet', async ({ page }) => {
  const fichiers = await demarrer(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  await departNormal(page, 1, 'premier affichage');
  const vue = await poserVue(page, { n: 2, pourcent: 200 });
  // Un autre fournisseur, dans son propre onglet.
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await departNormal(page, 2, 'autre onglet, première ouverture');
  // Retour par un clic sur l'onglet du premier fournisseur : la même vue.
  const lus = fichiers.n;
  await onglet(page, 'Fournisseur A').click();
  await factureAffichee(page, 'F-100');
  await memeVue(page, vue, 'retour dans l’onglet');
  expect(fichiers.n, 'le PDF est relu au retour (l’écran est remonté)').toBe(lus + 1);
  await capturer(page, 'G1-retour-meme-vue');
  // Relecture Fable (PR 1335) : vue gardée PUIS ligne choisie → le lecteur va au cadre (le zoom reste) ; départ et retour : c'est la vue du cadre qui revient.
  await poserVue(page, { n: 3, pourcent: 200 });
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await onglet(page, 'Fournisseur A').click();
  await factureAffichee(page, 'F-100');
  await expect(numeroDePage(page)).toHaveText('Page 3 sur 3');
  await expect(zoomTexte(page)).toHaveText('200 %');
  await page.locator('[data-bloc="lignes"] tbody tr[data-ligne="2"] td').first().click();
  await expect(page.locator('[data-role="colonne-pdf"] .pdf-repere')).toHaveCount(1);
  await expect(page.locator('[data-role="colonne-pdf"] .pdf-repere')).toBeVisible();
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await expect(zoomTexte(page)).toHaveText('200 %');
  await attendreCalme(page, 400, 3000);
  const vueCadre = { ...(await position(page)), page: 'Page 2 sur 3', zoom: '200 %' };
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await onglet(page, 'Fournisseur A').click();
  await factureAffichee(page, 'F-100');
  await memeVue(page, vueCadre, 'vue du cadre retrouvée');
});

test('G2 deux factures du même onglet : chacune sa vue', async ({ page }) => {
  await demarrer(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  const vue100 = await poserVue(page, { n: 3, pourcent: 200 });
  // F-101, ouverte pour la première fois en sous-onglet du même fournisseur : 100 %, la page de son numéro (page 2).
  await allerA(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await departNormal(page, 2, 'F-101 première fois');
  await page.locator('[data-action="zoom-plus"]').click();
  await expect(zoomTexte(page)).toHaveText('125 %');
  await attendreCalme(page, 300, 3000);
  const vue101 = { ...(await position(page)), page: 'Page 2 sur 3', zoom: '125 %' };
  // Retour sur F-100 par son sous-onglet : sa vue ; puis F-101 : la sienne.
  await sousOnglet(page, 'v1').click();
  await factureAffichee(page, 'F-100');
  await memeVue(page, vue100, 'F-100 retrouvée');
  await capturer(page, 'G2-deux-sous-onglets');
  await sousOnglet(page, 'v2').click();
  await factureAffichee(page, 'F-101');
  await memeVue(page, vue101, 'F-101 retrouvée');
  // Relecture Fable (PR 1335) : le DERNIER défilement de F-100, suivi tout de suite (sans attendre de calme) d'un clic sur l'autre sous-onglet, n'est pas perdu.
  await sousOnglet(page, 'v1').click();
  await factureAffichee(page, 'F-100');
  const derniere = await page.locator('[data-role="pdf-defilement"]').evaluate((c) => new Promise((ok) => {
    c.scrollTop = Math.max(0, c.scrollTop - 150);
    requestAnimationFrame(() => ok({ haut: Math.round(c.scrollTop), gauche: Math.round(c.scrollLeft) }));
  }));
  await sousOnglet(page, 'v2').click();
  await factureAffichee(page, 'F-101');
  await sousOnglet(page, 'v1').click();
  await factureAffichee(page, 'F-100');
  await expect(zoomTexte(page)).toHaveText('200 %');
  await expect.poll(async () => { const p = await position(page); return Math.abs(p.haut - derniere.haut) <= 3 && Math.abs(p.gauche - derniere.gauche) <= 3; }, { message: 'dernier défilement de F-100 gardé' }).toBe(true);
});

test('G3 onglet d’un chantier et onglet d’un fournisseur sans fiche (qui remplace la facture ouverte seule)', async ({ page }) => {
  await demarrer(page, `achatsfactures/chantier/${CHANTIER.id}/v1`);
  await factureAffichee(page, 'F-100');
  const vue = await poserVue(page, { n: 2, pourcent: 150 });
  await allerA(page, 'achatsfactures/fournisseur-sans-fiche/Fournisseur%20B/v3');
  await factureAffichee(page, 'F-102');
  const vueSansFiche = await poserVue(page, { n: 3, pourcent: 200 });
  // L'onglet du chantier est dans la barre de la famille « Chantiers » : on passe par la liste des chantiers (entrée du menu), puis un clic sur l'onglet.
  await allerA(page, 'achatschantiers/liste');
  await onglet(page, 'Chantier A').click();
  await factureAffichee(page, 'F-100');
  await memeVue(page, vue, 'onglet du chantier');
  await capturer(page, 'G3-facture-seule');
  await allerA(page, 'achatsfournisseurs/liste');
  await onglet(page, 'Fournisseur B').click();
  await factureAffichee(page, 'F-102');
  await memeVue(page, vueSansFiche, 'onglet du fournisseur sans fiche');
});

test('G4 onglet fermé puis rouvert : départ normal', async ({ page }) => {
  await demarrer(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await poserVue(page, { n: 3, pourcent: 200 });
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await fermerOnglet(page, 'Fournisseur A').click();
  await expect(onglet(page, 'Fournisseur A')).toHaveCount(0);
  await allerA(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await departNormal(page, 2, 'onglet rouvert');
  await capturer(page, 'G4-onglet-rouvert');
});

test('G5 rechargement : départ normal', async ({ page }) => {
  await demarrer(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await poserVue(page, { n: 3, pourcent: 200 });
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  await factureAffichee(page, 'F-101');
  await departNormal(page, 2, 'après rechargement');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /pdf|vue/i.test(k)))).toEqual([]);
  await capturer(page, 'G5-rechargement');
});

test('G6 état gardé invalide : départ normal (la page gardée n’existe plus dans le PDF), aucune erreur dans la console', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
  const fichiers = await demarrer(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  await poserVue(page, { n: 3, pourcent: 200 });
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  // Le PDF relu au retour n'a plus qu'une page : la vue gardée (page 3) n'a plus de sens.
  fichiers.pages = 1;
  await onglet(page, 'Fournisseur A').click();
  await factureAffichee(page, 'F-100', 1);
  await expect(zoomTexte(page)).toHaveText('100 %');
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 1');
  expect(await position(page)).toEqual({ haut: 0, gauche: 0 });
  expect(erreurs).toEqual([]);
});

test('G7 la mémoire du PDF ne touche pas au reste de l’onglet : sous-onglets, titres et vue des autres factures intacts', async ({ page }) => {
  await demarrer(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  const vue100 = await poserVue(page, { n: 2, pourcent: 200 });
  await allerA(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await poserVue(page, { n: 3, pourcent: 150 });
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await onglet(page, 'Fournisseur A').click();
  await factureAffichee(page, 'F-101');
  // Les deux sous-onglets des factures et la fiche du fournisseur sont toujours là, avec leurs titres.
  await expect(sousOnglet(page, 'v1')).toBeVisible();
  await expect(sousOnglet(page, 'v2')).toBeVisible();
  await expect(page.locator('[data-role="barre-sous-postes"] [role="tab"]').first()).toContainText('Fiche fournisseur');
  await expect(onglet(page, 'Fournisseur A')).toHaveCount(1);
  await sousOnglet(page, 'v1').click();
  await factureAffichee(page, 'F-100');
  await memeVue(page, vue100, 'F-100 intacte après F-101');
  await capturer(page, 'G7-etat-onglet-intact');
});

test('G8 étapes puis onglets : la vue suit', async ({ page }) => {
  const fichiers = await demarrer(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  await poserVue(page, { n: 2, pourcent: 150 });
  const lus = fichiers.n;
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(page.locator('[data-bloc="etape-chantiers"]')).toBeVisible();
  await attendreCalme(page, 300, 3000);
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await expect(zoomTexte(page)).toHaveText('150 %');
  expect(fichiers.n, 'changer d’étape ne relit pas le PDF').toBe(lus);
  // À l'étape, la feuille est encore déplacée : c'est CETTE vue qui doit revenir.
  await page.locator('[data-role="pdf-defilement"]').evaluate((c) => { c.scrollTop += 200; });
  await attendreCalme(page, 400, 3000);
  const vue = { ...(await position(page)), page: await numeroDePage(page).textContent(), zoom: '150 %' };
  await allerA(page, 'achatsfactures/fournisseur/fo2/v3');
  await factureAffichee(page, 'F-102');
  await onglet(page, 'Fournisseur A').click();
  // 23/12/2026 (« l'écran tel que quitté ») : l'étape « Chantiers » est retrouvée ouverte, à la place du tableau « Les lignes ».
  await factureAffichee(page, 'F-100', 3, '[data-bloc="etape-chantiers"]');
  // 27/12/2026 (TU-12) : l'étape retrouvée est le tableau unique « Les lignes », avec ses cases ; elle ne remplace plus le tableau.
  await expect(page.locator('[data-bloc="etape-chantiers"][data-gabarit="lignes"] table.tableau-lignes tbody tr[data-ligne]').first()).toBeVisible();
  await memeVue(page, vue, 'vue laissée à l’étape');
  await capturer(page, 'G8-etapes-et-onglets');
});

test('G10 inventaire intact : lien du PDF, zoom − % +, « Page x sur N », ‹ ›, ← →, double-clic, glisser, ouverture sur la page du numéro, cadre au clic', async ({ page }) => {
  await demarrer(page, 'achatsfactures/fournisseur/fo1/v2');
  await factureAffichee(page, 'F-101');
  await departNormal(page, 2, 'ouverture sur la page du numéro');
  await expect(page.locator('a.pdf-lien')).toHaveText('Ouvrir le PDF dans un nouvel onglet');
  await expect(page.locator('a.pdf-lien')).toHaveAttribute('target', '_blank');
  await page.locator('[data-action="zoom-plus"]').click();
  await expect(zoomTexte(page)).toHaveText('125 %');
  await page.locator('[data-action="zoom-moins"]').click();
  await expect(zoomTexte(page)).toHaveText('100 %');
  await page.locator('[data-action="page-precedente"]').click();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 3');
  await page.locator('[data-action="page-suivante"]').click();
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await page.locator('[data-role="pdf-defilement"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(numeroDePage(page)).toHaveText('Page 3 sur 3');
  await page.keyboard.press('ArrowLeft');
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  const zone = await page.locator('[data-role="pdf-defilement"]').boundingBox();
  await page.mouse.dblclick(zone.x + zone.width / 2, zone.y + zone.height / 2);
  await expect(zoomTexte(page)).toHaveText('200 %');
  await attendreCalme(page, 300, 2000);
  const avant = await position(page);
  await page.mouse.move(zone.x + zone.width / 2, zone.y + zone.height / 2);
  await page.mouse.down();
  await page.mouse.move(zone.x + zone.width / 2 - 80, zone.y + zone.height / 2 - 60, { steps: 5 });
  await page.mouse.up();
  const apres = await position(page);
  expect(apres.gauche).toBeGreaterThan(avant.gauche);
  // Un clic sur une ligne pose son cadre (F-100 : la ligne 2 est en page 2).
  await allerA(page, 'achatsfactures/fournisseur/fo1/v1');
  await factureAffichee(page, 'F-100');
  await departNormal(page, 1, 'F-100 première fois');
  await page.locator('[data-bloc="lignes"] tbody tr[data-ligne="2"] td').first().click();
  await expect(page.locator('[data-role="colonne-pdf"] .pdf-repere')).toHaveCount(1);
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 3');
  await capturer(page, 'G10-inventaire');
});
