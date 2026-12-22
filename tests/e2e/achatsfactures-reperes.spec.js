// PR 12c-2 (19/12/2026) : le CADRE JAUNE sur le PDF d'une facture. Un clic sur une rangée du tableau « Les lignes » (ou sur le titre d'un bon) pose un cadre sur le PDF, INSTANTANÉMENT :
// le clic ne rouvre jamais le fichier, il lit seulement les repères déjà rangés (table `factures_reperes`, lus avec la page). Un test par critère (le nom commence par son numéro) :
// 12c.4 vitesse (aucune requête au clic) ; 12c.5 clic sur une ligne (cadre sur la bonne page, aux trois zooms) ; 12c.6 clic sur le titre d'un bon ; 12c.7 repli (« ⓘ » seul, bulle) ;
// 12c.8 ligne ajoutée à la main ; 12c.12 base arrêtée avant 127 ; 12c.16 cohérence avec le Prévisionnel ; 12c.17 facture décidée.
// Aucun réseau réel : faux réseau posé par `window.__accesBase`, PDF FABRIQUÉ ici, données inventées (tests/_donnees-achatsfactures.js). Dépôt public : aucun nom réel.
// Captures (clair et sombre) seulement si la variable CAPTURES_12C2 donne un dossier (jamais écrites dans le dépôt).
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };

/** Un PDF fabriqué ici : `pages` feuilles A4 avec quelques traits et leur numéro. */
function pdfFictif(pages = 2) {
  const police = 3 + pages * 2;
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i += 1) {
    const flux = `0.95 g 30 30 535 782 re f 0 g BT /F1 28 Tf 60 760 Td (FACTURE FICTIVE - feuille ${i + 1}) Tj ET ${[690, 640, 590, 540, 490].map((y) => `60 ${y} 475 2 re f`).join(' ')}`;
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

const LIGNES = [
  { id: 'l1', position: 1, reference_fournisseur: 'REF-1', designation: 'Article fictif 1', quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20 },
  { id: 'l2', position: 2, reference_fournisseur: 'REF-2', designation: 'Article fictif 2', quantite: 2, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 200, taux_tva: 20 },
  { id: 'l3', position: 3, reference_fournisseur: 'REF-3', designation: 'Article fictif 3', quantite: 3, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 300, taux_tva: 20 },
  { id: 'l4', position: 4, reference_fournisseur: 'REF-4', designation: 'Ligne ajoutée', quantite: 1, unite: 'u', prix_unitaire_ht: 50, remise_pct: 0, montant_ht: 50, taux_tva: 20, ajoutee_a_la_main: true },
];
const BON = { numero: 'B-100', type: 'BL', date: '2026-11-10', chantier: 'Chantier fictif', premiere_ligne: 2, derniere_ligne: 3 };
// Les repères rangés (fractions de la page, en texte comme le rend la base) : lignes 1 et 2 (page 1), le bon et son chantier (page 2) rattachés à la ligne 2 ; la ligne 3 n'a pas de repère.
const REPERES = [
  { ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.100000', y: '0.200000', largeur: '0.600000', hauteur: '0.040000' },
  { ligne_id: 'l2', nature: 'ligne', page: 1, x: '0.100000', y: '0.300000', largeur: '0.600000', hauteur: '0.040000' },
  { ligne_id: 'l2', nature: 'bl', page: 2, x: '0.150000', y: '0.100000', largeur: '0.400000', hauteur: '0.030000' },
  { ligne_id: 'l2', nature: 'chantier', page: 2, x: '0.150000', y: '0.140000', largeur: '0.500000', hauteur: '0.030000' },
];

/** Le faux réseau : la facture a1 (ou `statut`), ses lignes, ses repères (`sansTable` : base arrêtée avant 127), le PDF. */
// `releve` : une SECONDE facture du même fichier PDF (un relevé de deux factures) : { id, numero, lignes, reperes }.
// C7 : `empreinte` : 'auto' (l'empreinte `lignes_lues` des lignes lues, qui colle), null (facture SANS empreinte : ancienne facture, ou sans bons ni prix imprimés), ou un tableau imposé (qui ne colle plus).
async function poser(page, { reperes = REPERES, sansTable = false, statut = 'a_valider', lignes = LIGNES, bons = [BON], releve = null, empreinte = 'auto' } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE);
  await page.addInitScript(({ factures, lignes, reperes: rp, sansTable: st, autres }) => {
    window.__appels = [];
    const rep = (corps, statutHttp = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statutHttp, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname });
      if (u.pathname === '/rest/v1/factures') {
        const id = (u.searchParams.get('id') ?? '').replace(/^eq\./, '');
        return liste(factures.filter((f) => !id || f.id === id));
      }
      const fid = (u.searchParams.get('facture_id') ?? '').replace(/^eq\./, '');
      if (u.pathname === '/rest/v1/lignes_facture') return liste(fid === 'a1' ? lignes : autres[fid]?.lignes ?? []);
      if (u.pathname === '/rest/v1/factures_reperes') return st ? rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404) : liste(fid === 'a1' ? rp : autres[fid]?.reperes ?? []);
      if (u.pathname === '/rest/v1/chantiers' || u.pathname === '/rest/v1/etablissements_fournisseur' || u.pathname === '/rest/v1/fournisseurs') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return rep({ code: 'relation_inconnue', message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, {
    factures: listeComplete().filter((f) => f.id === 'a1').flatMap(({ chantiers, etablissements_fournisseur, ...f }) => {
      const une = { ...f, statut, chantier_id: null, etablissement_id: null, fichier_path: 'espace-essai/a1.pdf', extraction: { ...f.extraction, lignes_lues: empreinte === 'auto' ? lignes.filter((l) => !l.ajoutee_a_la_main).map((l) => l.montant_ht) : empreinte ?? undefined, bons } };
      // La seconde facture du relevé : le MÊME fichier, son propre numéro, ses propres lignes.
      return releve ? [une, { ...une, id: releve.id, numero: releve.numero, extraction: { ...f.extraction, lignes_lues: releve.lignes.map((l) => l.montant_ht), bons: [] } }] : [une];
    }),
    lignes, reperes, sansTable, autres: releve ? { [releve.id]: { lignes: releve.lignes, reperes: releve.reperes } } : {},
  });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif(2) }));
}
async function ouvrir(page, options) {
  await poser(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toBeVisible();
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(2);   // le PDF fabriqué est chargé (deux pages, chacune dans son bloc)
}
const rangee = (page, n) => page.locator(`[data-bloc="lignes"] tbody tr[data-ligne="${n}"]`);
const phrase = (page) => page.locator('[data-role="repere-phrase"][data-place="tableau"]');   // CAD : la carte « La facture » a la sienne (`data-place="carte"`)
const cadres = (page) => page.locator('.pdf-repere');
async function capturer(page, nom) {
  const dossier = process.env.CAPTURES_12C2;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${dossier}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}
/** Position du cadre `i` dans sa page, en fractions : doit rester celle des repères à tout zoom. */
const fractions = (page, i = 0) => page.evaluate((k) => {
  const c = document.querySelectorAll('.pdf-repere')[k];
  const b = c.closest('.pdf-page-bloc');
  const rc = c.getBoundingClientRect();
  const rb = b.getBoundingClientRect();
  return { page: Number(b.querySelector('.pdf-reperes').dataset.page), x: (rc.left - rb.left) / rb.width, y: (rc.top - rb.top) / rb.height, l: rc.width / rb.width, h: rc.height / rb.height };
}, i);
const proche = (a, b) => Math.abs(a - b) < 0.012;

test('12c.5 clic sur une ligne : un cadre sur la bonne page, qui reste sur la rangée à chaque zoom ; la rangée active est marquée ; jamais le cadre d\'une autre ligne', async ({ page }) => {
  await ouvrir(page);
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toBeHidden();
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  const f = await fractions(page);
  expect(f.page).toBe(1);
  expect(proche(f.x, 0.1) && proche(f.y, 0.3) && proche(f.l, 0.6) && proche(f.h, 0.04)).toBe(true);
  await expect(rangee(page, 2)).toHaveClass(/repere-actif/);
  await expect(rangee(page, 2)).toHaveAttribute('aria-current', 'true');
  await expect(rangee(page, 1)).not.toHaveClass(/repere-actif/);
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
  await expect(cadres(page).first()).toHaveAttribute('aria-label', 'Ligne de la facture');
  // Une autre ligne : l'ancien cadre disparaît, le nouveau est celui de CETTE ligne.
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(1);
  const g = await fractions(page);
  expect(proche(g.y, 0.2)).toBe(true);
  await expect(rangee(page, 2)).not.toHaveClass(/repere-actif/);
  await capturer(page, 'ligne-cadre');
  // Zooms (le plus petit zoom est 100 % : page entière) : le cadre garde sa place sur la page à chaque cran, jusqu'au zoom maximal (pourcentages de la page).
  const plus = page.locator('[data-action="zoom-plus"]').first();
  const largeurPage = () => page.locator('.pdf-page-bloc').first().evaluate((el) => el.getBoundingClientRect().width);
  const l100 = await largeurPage();
  for (let i = 0; i < 12 && await plus.isEnabled(); i += 1) {
    await plus.click();
    const z = await fractions(page);
    expect(proche(z.y, 0.2) && proche(z.x, 0.1) && proche(z.l, 0.6) && proche(z.h, 0.04)).toBe(true);
  }
  expect(await largeurPage()).toBeGreaterThan(l100 * 2.5);   // le zoom maximal a bien agrandi la page (au moins 250 % de la largeur de départ)
});

test('12c.5 au clavier : Entrée sur une rangée pose le cadre (rangée atteignable, nom accessible)', async ({ page }) => {
  await ouvrir(page);
  await expect(rangee(page, 1)).toHaveAttribute('tabindex', '0');
  await expect(rangee(page, 1)).toHaveAttribute('aria-label', 'Voir cette ligne sur la facture');
  await rangee(page, 2).focus();
  await page.keyboard.press('Enter');
  await expect(cadres(page)).toHaveCount(1);
  await expect(rangee(page, 2)).toHaveClass(/repere-actif/);
  await rangee(page, 1).focus();
  await page.keyboard.press('Space');
  await expect(rangee(page, 1)).toHaveClass(/repere-actif/);
  await expect(rangee(page, 2)).not.toHaveClass(/repere-actif/);
});

test('12c.4 vitesse : au clic, aucune requête (ni lecture, ni stockage) ; une seule lecture des repères avec la page', async ({ page }) => {
  await ouvrir(page);
  const avant = await page.evaluate(() => window.__appels.length);
  const reperesLus = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_reperes').length);
  expect(reperesLus).toBe(1);
  // À la première connexion sur une base de test vide, la coquille range en arrière-plan ses réglages par défaut (documents `crm_parametres/*` et `os_kpi/*` de Firestore) : prouvé sur main
  // le 20/12/2026 (6 à 9 requêtes, les mêmes sans cette page). Ces écritures n'ont aucun rapport avec le clic : on attend qu'elles soient finies (une seconde sans aucune requête) AVANT de compter.
  // Le compte lui-même reste strict : aucune requête, de quelque sorte que ce soit, entre le clic et le cadre.
  let derniere = Date.now();
  const noter = () => { derniere = Date.now(); };
  page.on('request', noter);
  await expect.poll(() => Date.now() - derniere, { message: 'le réseau de la coquille doit se calmer avant la mesure', timeout: 20_000 }).toBeGreaterThan(1000);
  page.off('request', noter);
  const requetes = [];
  page.on('request', (r) => { requetes.push(`${r.method()} ${r.url().slice(0, 140)}`); });
  const debut = Date.now();
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  const duree = Date.now() - debut;
  await rangee(page, 1).click();
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
  expect(requetes, 'aucune requête au clic').toEqual([]);
  console.log(`12c.4 : cadre posé en ${duree} ms (mesure indicative, aucun seuil)`);
});

test('12c.4 une grosse facture (127 lignes, 130 repères) : toujours UNE lecture des repères, aucune requête au clic, temps mesuré', async ({ page }) => {
  const lignes = Array.from({ length: 127 }, (_, i) => ({ id: `g${i + 1}`, position: i + 1, reference_fournisseur: `REF-${i + 1}`, designation: `Article fictif ${i + 1}`, quantite: 1, unite: 'u', prix_unitaire_ht: 100 + i, remise_pct: 0, montant_ht: 100 + i, taux_tva: 20 }));
  const reperes = lignes.map((l, i) => ({ ligne_id: l.id, nature: 'ligne', page: 1 + (i % 2), x: '0.100000', y: String(0.05 + (i % 20) * 0.04), largeur: '0.600000', hauteur: '0.030000' }));
  await poser(page, { lignes, reperes: [...reperes, ...[0, 1, 2].map((k) => ({ ligne_id: `g${k + 1}`, nature: 'bl', page: 1, x: '0.100000', y: '0.020000', largeur: '0.300000', hauteur: '0.020000' }))], bons: [] });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="127"]')).toBeAttached();
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(2);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_reperes').length)).toBe(1);
  const avant = await page.evaluate(() => window.__appels.length);
  const rang = page.locator('[data-bloc="lignes"] tbody tr[data-ligne="100"]');
  await rang.scrollIntoViewIfNeeded();
  const debut = Date.now();
  await rang.click();
  await expect(cadres(page)).toHaveCount(1);
  console.log(`12c.4 : 127 lignes, 130 repères : cadre posé en ${Date.now() - debut} ms (mesure indicative, aucun seuil)`);
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
});

test('12c.6 clic sur le titre d\'un bon : le cadre du numéro de BL et celui du chantier, et la page du premier cadre s\'ouvre', async ({ page }) => {
  await ouvrir(page);
  const titre = page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first();
  await expect(titre).toHaveAttribute('aria-label', 'Voir ce bon sur la facture');
  await titre.click();
  await expect(cadres(page)).toHaveCount(2);
  const [bl, chantier] = [await fractions(page, 0), await fractions(page, 1)];
  expect(bl.page).toBe(2);
  expect(chantier.page).toBe(2);
  expect(proche(bl.y, 0.1) && proche(chantier.y, 0.14)).toBe(true);
  await expect(cadres(page).nth(0)).toHaveAttribute('aria-label', 'Numéro de BL');
  await expect(cadres(page).nth(1)).toHaveAttribute('aria-label', 'Chantier');
  await expect(titre).toHaveClass(/repere-actif/);
  await expect(phrase(page)).toHaveText('BL n° B-100 : cadre posé sur la facture.');
  await expect(page.locator('.pdf-pagination')).toContainText('2');   // la page 2 est ouverte
  await capturer(page, 'bon-cadres');
});

test('12c.7 aucun repère : aucun cadre, « Ligne 3 : – ⓘ » (CAD ; « ⓘ » seul avant), la bulle dit pourquoi ; aucun appel de plus', async ({ page }) => {
  await ouvrir(page);
  const avant = await page.evaluate(() => window.__appels.length);
  await rangee(page, 3).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toHaveText('Ligne 3 : –', { useInnerText: true });
  await expect(phrase(page).locator('button[data-role="info"]')).toHaveCount(1);
  await expect(phrase(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);   // CAD : le composant commun, « – » puis ⓘ
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText('Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.');
  await expect(rangee(page, 3)).toHaveClass(/repere-actif/);
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
  await capturer(page, 'sans-cadre');
});

test('12c.8 ligne ajoutée à la main : rangée non cliquable (ni curseur, ni tabulation, ni ⓘ) ; les autres restent cliquables', async ({ page }) => {
  await ouvrir(page);
  const main = rangee(page, 4);
  await expect(main).not.toHaveClass(/ligne-reperable/);
  await expect(main).not.toHaveAttribute('tabindex', /.*/);
  await main.click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toBeHidden();
  await expect(rangee(page, 1)).toHaveClass(/ligne-reperable/);
});

test('12c.12 base arrêtée avant 127 (table absente) : la page s\'affiche sans erreur, aucun cadre, « – ⓘ » au clic : les cadres n\'ont pas pu être chargés', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, { sansTable: true });
  await expect(page.locator('[data-role="examiner"] [role="alert"]')).toHaveCount(0);
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page).locator('button[data-role="info"]')).toHaveCount(1);
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText('Les cadres n\'ont pas pu être chargés. Recharge la page.');
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_reperes').length)).toBe(1);   // une lecture, jamais refaite
  expect(erreurs).toEqual([]);
});

// Modifié par la décision du 22/12/2026 (A9, D8 et D12 : « surligneur léger » partout) : jaune pâle translucide et contour doré de 1 px, au lieu du jaune vif à trait noir de 2 px.
test('12c.16 cohérence : le cadre est de la même classe que celui du Prévisionnel (surligneur léger : jaune pâle, contour doré fin) et le fichier n\'est jamais relu', async ({ page }) => {
  await ouvrir(page);
  await rangee(page, 1).click();
  const style = await cadres(page).first().evaluate((el) => { const s = getComputedStyle(el); return { fond: s.backgroundColor, trait: s.borderTopColor, largeur: s.borderTopWidth, classe: el.className }; });
  expect(style.classe).toBe('pdf-repere');
  expect(style.fond).toBe('rgba(255, 214, 0, 0.25)');
  expect(style.trait).toBe('rgb(200, 162, 0)');
  expect(style.largeur).toBe('1px');
});

test('12c.17 facture déjà décidée : les cadres sont rendus comme pour une facture à valider', async ({ page }) => {
  await ouvrir(page, { statut: 'acceptee' });
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
});

// ───────────────────────────── Le cadre du NUMÉRO DE LA FACTURE (20/12/2026, migration 133, nature « facture ») : la visionneuse s'ouvre sur sa page.
// Décision du propriétaire du 22/12/2026 (9 h 40) : le numéro est surligné PAR DÉFAUT tant que rien n'est choisi ; une ligne ou un bon choisi le REMPLACE (seul le choix est surligné).
// Tests N7 et N8 modifiés par cette décision (avant : le cadre du numéro restait posé en plus du choix).
// Captures (900 px de large, barre latérale rognée) seulement si la variable CAPTURES_NUMERO donne un dossier (jamais écrites dans le dépôt).
const NUMERO_P2 = { ligne_id: 'l1', nature: 'facture', page: 2, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' };
const numeroDePage = (page) => page.locator('[data-role="numero-page"]');
const roles = (page) => cadres(page).evaluateAll((els) => els.map((el) => el.dataset.roleRepere));
async function photoNumero(page, nom) {
  const dossier = process.env.CAPTURES_NUMERO;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dossier}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}

test('N7 le cadre du numéro de la facture est affiché par défaut (rien de choisi) : même surligneur, libellé « Numéro de la facture » ; une ligne ou un bon choisi le remplace', async ({ page }) => {
  await ouvrir(page, { reperes: [...REPERES, NUMERO_P2] });
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');   // la page du numéro s'ouvre
  await expect(cadres(page)).toHaveCount(1);
  await expect(phrase(page)).toBeHidden();   // aucun message : rien n'est choisi
  await expect(page.locator('[data-bloc="champs"] [data-champ="numero"]')).not.toHaveClass(/repere-actif/);   // surligné par défaut n'est pas un choix (CAD : la case se clique, voir CAD8)
  await expect(cadres(page).first()).toHaveAttribute('aria-label', 'Numéro de la facture');
  expect(await roles(page)).toEqual(['facture']);
  const style = await cadres(page).first().evaluate((el) => { const s = getComputedStyle(el); return { fond: s.backgroundColor, trait: s.borderTopColor, classe: el.className }; });
  expect(style).toEqual({ fond: 'rgba(255, 214, 0, 0.25)', trait: 'rgb(200, 162, 0)', classe: 'pdf-repere' });   // le même cadre que les autres
  const f = await fractions(page);
  expect(f.page === 2 && proche(f.x, 0.55) && proche(f.y, 0.06) && proche(f.l, 0.3) && proche(f.h, 0.035)).toBe(true);
  // Une ligne choisie : SON cadre seulement (le numéro n'est plus surligné).
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
  // Un bon choisi : ses deux cadres seulement.
  await page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first().click();
  await expect(cadres(page)).toHaveCount(2);
  expect((await roles(page)).sort()).toEqual(['bl', 'chantier']);
});

test('N8 à l\'ouverture, sans ligne choisie, la visionneuse s\'ouvre sur la page du numéro ; une ligne ou un bon choisi va à SA page ; une ligne sans cadre ne déplace pas le lecteur', async ({ page }) => {
  await ouvrir(page, { reperes: [...REPERES, NUMERO_P2] });
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');   // le numéro de cette facture est écrit page 2
  await rangee(page, 1).click();                                  // la ligne 1 est écrite page 1
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first().click();   // le bon est écrit page 2
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');
  await rangee(page, 1).click();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  // La ligne 3 n'a pas de cadre : le lecteur reste où il est (comme avant), rien n'est surligné (le choix remplace le numéro), la bulle dit pourquoi la LIGNE n'est pas entourée.
  await rangee(page, 3).click();
  await expect(phrase(page)).toHaveAttribute('data-statut', 'introuvable');
  await expect(cadres(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
});

test('N9 facture sans cadre de numéro : rien de neuf à l\'écran, aucun message d\'erreur, le lecteur reste page 1', async ({ page }) => {
  await ouvrir(page);
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toBeHidden();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await expect(page.locator('[data-role="examiner"] [role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-role="examiner"]')).not.toContainText('Numéro de la facture');
});

test('N8 un relevé de DEUX factures dans le même PDF : chaque facture s\'ouvre sur SA page, son numéro surligné par défaut', async ({ page }) => {
  const releve = { id: 'r2', numero: 'FA-FICTIVE-2',
    lignes: [{ id: 'm1', position: 1, reference_fournisseur: 'REF-9', designation: 'Article fictif 9', quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20 }],
    reperes: [{ ligne_id: 'm1', nature: 'facture', page: 2, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' }, { ligne_id: 'm1', nature: 'ligne', page: 2, x: '0.100000', y: '0.200000', largeur: '0.600000', hauteur: '0.040000' }] };
  const numeroP1 = { ...NUMERO_P2, page: 1 };
  await ouvrir(page, { reperes: [...REPERES, numeroP1], releve });
  // La première facture du relevé : page 1.
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await expect(cadres(page)).toHaveCount(1);
  expect((await fractions(page)).page).toBe(1);
  await photoNumero(page, '3a-releve-facture-1-page-1');
  // La seconde facture du MÊME fichier : la visionneuse s'ouvre sur la page 2, où SON numéro est surligné.
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/r2'; });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toContainText('Article fictif 9');
  await expect(page.locator('.pdf-page-bloc')).toHaveCount(2);
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');
  await expect(cadres(page)).toHaveCount(1);
  await expect(cadres(page).first()).toHaveAttribute('aria-label', 'Numéro de la facture');
  expect((await fractions(page)).page).toBe(2);
  await photoNumero(page, '3b-releve-facture-2-page-2');
});

test('N8 l\'ouverture sur la page du numéro vaut au premier affichage de la facture seulement : ensuite le lecteur reste où la personne l\'a laissé ; une autre facture rouvre sur SA page', async ({ page }) => {
  const releve = { id: 'r2', numero: 'FA-FICTIVE-2',
    lignes: [{ id: 'm1', position: 1, reference_fournisseur: 'REF-9', designation: 'Article fictif 9', quantite: 1, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20 }],
    reperes: [{ ligne_id: 'm1', nature: 'facture', page: 1, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' }] };
  await ouvrir(page, { reperes: [...REPERES, NUMERO_P2], releve });
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');   // premier affichage : la page du numéro
  // La personne revient page 1 : une ligne sans cadre choisie ensuite ne la ramène pas au numéro (et ne surligne rien : le choix remplace le numéro).
  await page.locator('[data-action="page-precedente"]').first().click();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await rangee(page, 3).click();
  await expect(phrase(page)).toHaveAttribute('data-statut', 'introuvable');
  await page.waitForTimeout(400);
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await expect(cadres(page)).toHaveCount(0);
  // Une ligne choisie va à sa page (page 1), puis un bon (page 2) : inchangé.
  await page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first().click();
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');
  await rangee(page, 1).click();
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  // Une AUTRE facture du même fichier : premier affichage, elle s'ouvre sur la page de SON numéro (page 1) ; le retour à la première rouvre sur la sienne (page 2).
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/r2'; });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).toContainText('Article fictif 9');
  await expect(cadres(page)).toHaveCount(1);   // autre facture, rien de choisi : SON numéro surligné
  await expect(numeroDePage(page)).toHaveText('Page 1 sur 2');
  await page.evaluate(() => { window.location.hash = '#/achatsfactures/examiner/a1'; });
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne="1"]')).not.toContainText('Article fictif 9');
  await expect(numeroDePage(page)).toHaveText('Page 2 sur 2');
});

// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// C7 (22/12/2026) : lignes cliquables et cadrées sur les factures SANS empreinte `lignes_lues`. Règle : le cadre d'une ligne n'est montré que si son repère pointe l'identifiant même de cette ligne
// lue ; si un seul repère de la facture pointe un identifiant inconnu, aucun cadre de la facture n'est montré. Ordinateur seulement. Captures (900 px, barre latérale rognée) seulement si
// CAPTURES_C7 donne un dossier (jamais écrites dans le dépôt).
const BULLE_NON_DISPONIBLE = 'Cadre non disponible : les lignes de cette facture ne sont plus celles qui ont été lues.';
const BULLE_INTROUVABLE = 'Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.';
const REPERES_LIGNES = REPERES.filter((r) => r.nature === 'ligne');   // lignes 1 et 2 (la ligne 3 n'a pas de cadre)
async function photoC7(page, nom, cible = null) {
  const dossier = process.env.CAPTURES_C7;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await page.waitForTimeout(400);
  if (cible) await cible.evaluate((el) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${dossier}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}
const ouvrirBulle = async (page) => { await phrase(page).locator('button[data-role="info"]').click(); await expect(phrase(page).locator('[role="tooltip"]')).toBeVisible(); };

test('C7-1 facture sans lignes_lues, repères concordants : chaque rangée lue est cliquable, le clic pose le cadre de CETTE ligne ; une ligne sans repère dit « Repère non trouvé »', async ({ page }) => {
  await ouvrir(page, { empreinte: null, bons: [], reperes: REPERES_LIGNES });
  for (const n of [1, 2, 3]) await expect(rangee(page, n)).toHaveClass(/ligne-reperable/);
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  const f = await fractions(page);
  expect(f.page === 1 && proche(f.x, 0.1) && proche(f.y, 0.3) && proche(f.l, 0.6) && proche(f.h, 0.04)).toBe(true);
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
  await expect(rangee(page, 2)).toHaveClass(/repere-actif/);
  await rangee(page, 1).click();
  expect(proche((await fractions(page)).y, 0.2)).toBe(true);
  await photoC7(page, '1-sans-empreinte-cadre-pose', page.locator('[data-bloc="lignes"]'));
  await rangee(page, 3).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toHaveText('Ligne 3 : –', { useInnerText: true });
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText(BULLE_INTROUVABLE);
  await ouvrirBulle(page);
  await photoC7(page, '2-sans-empreinte-ligne-sans-repere', page.locator('[data-bloc="lignes"]'));
});

test('C7-2 facture sans lignes_lues : la ligne ajoutée à la main n\'est jamais cliquable', async ({ page }) => {
  await ouvrir(page, { empreinte: null, bons: [], reperes: REPERES_LIGNES });
  await expect(rangee(page, 4)).not.toHaveClass(/ligne-reperable/);
  await expect(rangee(page, 4)).not.toHaveAttribute('tabindex', /.*/);
  await rangee(page, 4).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toBeHidden();
});

test('C7-3 un repère pointe une ligne inconnue (incoherent) : aucun cadre de ligne ; « Ligne n » + ⓘ « Cadre non disponible » ; le cadre du numéro reste affiché par défaut, comme avant', async ({ page }) => {
  const numero = { ligne_id: 'l1', nature: 'facture', page: 1, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' };
  await ouvrir(page, { empreinte: null, bons: [], reperes: [...REPERES_LIGNES, { ...REPERES_LIGNES[0], ligne_id: 'l9' }, numero] });
  await expect(cadres(page)).toHaveCount(1);   // rien de choisi : le cadre du numéro, comme avant C7
  await expect(cadres(page)).toHaveAttribute('aria-label', 'Numéro de la facture');
  for (const n of [1, 2]) {
    await rangee(page, n).click();
    await expect(cadres(page)).toHaveCount(0);
    await expect(phrase(page)).toHaveText(`Ligne ${n} : –`, { useInnerText: true });
    await expect(phrase(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
    await expect(phrase(page).locator('[role="tooltip"]')).toHaveText(BULLE_NON_DISPONIBLE);
  }
  await ouvrirBulle(page);
  await photoC7(page, '3-incoherent-cadre-non-disponible', page.locator('[data-bloc="lignes"]'));
});

test('C7-4 empreinte qui colle : rendu inchangé (rangées cliquables, cadre de la ligne, titre du bon cliquable)', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-bloc="lignes"] tr[data-role="bon"].ligne-reperable')).toHaveCount(1);
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(proche((await fractions(page)).y, 0.3)).toBe(true);
  await expect(phrase(page)).toHaveText('Ligne 2 : cadre posé sur la facture.');
  await photoC7(page, '4-empreinte-qui-colle-inchange', page.locator('[data-bloc="lignes"]'));
});

test('C7-5 empreinte qui ne colle plus (lecture_changee) : jamais un cadre ; « Ligne n » + ⓘ « Cadre non disponible »', async ({ page }) => {
  await ouvrir(page, { empreinte: [100, 999, 300], bons: [], reperes: REPERES_LIGNES });
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toHaveText('Ligne 1 : –', { useInnerText: true });
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText(BULLE_NON_DISPONIBLE);
});

test('C7-6 facture sans lignes_lues et sans repère (cas vide) : rangées lues cliquables, « Ligne 1 : – ⓘ » dit que la facture n\'a pas encore de cadres (CAD ; non cliquables avant)', async ({ page }) => {
  await ouvrir(page, { empreinte: null, bons: [], reperes: [] });
  for (const n of [1, 2, 3]) {
    await expect(rangee(page, n)).toHaveClass(/ligne-reperable/);
    await expect(rangee(page, n)).toHaveAttribute('tabindex', '0');
  }
  await expect(rangee(page, 4)).not.toHaveClass(/ligne-reperable/);   // ajoutée à la main : jamais
  await rangee(page, 1).click();
  await expect(cadres(page)).toHaveCount(0);
  await expect(phrase(page)).toHaveText('Ligne 1 : –', { useInnerText: true });
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText('Cette facture n\'a pas encore de cadres : elle a été lue avant leur création, ou ils n\'ont pas pu être posés.');
  await photoC7(page, '5-sans-repere-cliquable', page.locator('[data-bloc="lignes"]'));
});

test('C7-10 lecture des repères en échec (table absente) sur une facture sans lignes_lues : rangées lues cliquables, la bulle dit que les cadres n\'ont pas pu être chargés (CAD), aucune erreur affichée', async ({ page }) => {
  await ouvrir(page, { empreinte: null, bons: [], sansTable: true });
  await rangee(page, 1).click();
  await expect(phrase(page).locator('[role="tooltip"]')).toHaveText('Les cadres n\'ont pas pu être chargés. Recharge la page.');
  await expect(page.locator('[data-bloc="lignes"] [role="alert"]')).toHaveCount(0);
});

// L11 (22/12/2026) : le bon ENTIER (nature « bon_entier », un cadre par page) montré au clic sur le titre du bon, avec le chantier, sans le petit cadre du numéro (décision du propriétaire du 22/12) ; une ligne cliquée : sa rangée seule.
// Captures avant / après (900 px de large) seulement si CAPTURES_L11 donne un dossier (jamais écrites dans le dépôt). « Avant » = les cadres de la PR d'avant (numéro du bon = toute la rangée, pas de bloc).
const REPERES_L11 = [
  { ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.100000', y: '0.200000', largeur: '0.600000', hauteur: '0.030000' },
  { ligne_id: 'l2', nature: 'ligne', page: 1, x: '0.100000', y: '0.700000', largeur: '0.800000', hauteur: '0.030000' },
  { ligne_id: 'l2', nature: 'bl', page: 1, x: '0.250000', y: '0.700000', largeur: '0.060000', hauteur: '0.030000' },
  { ligne_id: 'l2', nature: 'chantier', page: 1, x: '0.100000', y: '0.550000', largeur: '0.300000', hauteur: '0.100000' },
  { ligne_id: 'l2', nature: 'bon_entier', page: 1, x: '0.100000', y: '0.700000', largeur: '0.800000', hauteur: '0.200000' },
  { ligne_id: 'l3', nature: 'bon_entier', page: 2, x: '0.100000', y: '0.150000', largeur: '0.600000', hauteur: '0.080000' },
];
const AVANT_L11 = [REPERES_L11[0], REPERES_L11[1], { ...REPERES_L11[2], x: '0.100000', largeur: '0.800000' }];
async function photoL11(page, nom) {
  const dossier = process.env.CAPTURES_L11;
  if (!dossier) return;
  mkdirSync(dossier, { recursive: true });
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dossier}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}

test('L11.7 clic sur le titre d\'un bon sur deux pages : le chantier et le bon ENTIER (un cadre par page), sans le petit cadre du numéro ; clic sur une ligne : sa rangée seule', async ({ page }) => {
  await ouvrir(page, { reperes: REPERES_L11 });
  const titre = page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first();
  await titre.click();
  await expect(cadres(page)).toHaveCount(3);
  expect(await roles(page)).toEqual(['bon_entier', 'chantier', 'bon_entier']);   // jamais « bl » : le numéro est déjà dans le bloc
  await expect(cadres(page).nth(0)).toHaveAttribute('aria-label', 'Bon de livraison (toutes ses lignes)');
  await expect(cadres(page).nth(1)).toHaveAttribute('aria-label', 'Chantier');
  const [bloc1, bloc2] = [await fractions(page, 0), await fractions(page, 2)];
  expect(bloc1.page === 1 && proche(bloc1.h, 0.2)).toBe(true);
  expect(bloc2.page === 2 && proche(bloc2.y, 0.15)).toBe(true);
  await expect(phrase(page)).toHaveText('BL n° B-100 : cadre posé sur la facture.');
  await photoL11(page, 'L11-apres-clic-bon');
  // Une ligne du bon : SA rangée seulement (jamais le bloc du bon rattaché à la ligne 3).
  await rangee(page, 2).click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['ligne']);
  await photoL11(page, 'L11-apres-clic-ligne');
});

test('L11.7 repli : un bon SANS cadre « bon_entier » (autre fournisseur, base sans la migration 153) garde le cadre de son numéro, avec le chantier', async ({ page }) => {
  await ouvrir(page, { reperes: REPERES_L11.filter((r) => r.nature !== 'bon_entier') });
  await page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first().click();
  await expect(cadres(page)).toHaveCount(2);
  expect(await roles(page)).toEqual(['bl', 'chantier']);
  await expect(cadres(page).nth(0)).toHaveAttribute('aria-label', 'Numéro de BL');
  const bl = await fractions(page, 0);
  expect(bl.page === 1 && proche(bl.x, 0.25) && proche(bl.l, 0.06)).toBe(true);
  await expect(phrase(page)).toHaveText('BL n° B-100 : cadre posé sur la facture.');
});

test('L11.7 avant L11 (aucun cadre « bon_entier » en base, numéro du bon sur toute la rangée) : le clic sur le bon montre ce qui est rangé, sans erreur', async ({ page }) => {
  await ouvrir(page, { reperes: AVANT_L11 });
  await page.locator('[data-bloc="lignes"] tr[data-role="bon"]').first().click();
  await expect(cadres(page)).toHaveCount(1);
  expect(await roles(page)).toEqual(['bl']);
  await photoL11(page, 'L11-avant-clic-bon');
});

// ------------------------------------------------------------ CAD (22/12/2026) : la date et les totaux se cliquent comme une ligne ; « – ⓘ » dit pourquoi il n'y a pas de cadre. Ordinateur seulement.
const champR = (nature, y, plus = {}) => ({ ligne_id: 'l1', nature, page: 1, x: '0.600000', y, largeur: '0.150000', hauteur: '0.020000', ...plus });
const REPERES_ENTETE = [champR('facture', '0.060000'), champR('date', '0.090000'), champR('total_ht', '0.700000'), champR('total_tva', '0.730000'), champR('total_ttc', '0.760000', { page: 2 })];
const caseDe = (page, cle) => page.locator(`[data-bloc="champs"] [data-champ="${cle}"]`);
const cliquerCase = (page, cle) => caseDe(page, cle).locator('.etiquette').click();
const phraseCarte = (page) => page.locator('[data-role="repere-phrase"][data-place="carte"]');
const bulleDe = (p) => p.locator('[role="tooltip"]');

test('CAD6 un clic sur Date, Total HT, TVA ou Total TTC pose SON cadre seul, marque la case et le dit sous la carte ; une ligne le remplace, et inversement ; aucune requête', async ({ page }) => {
  await ouvrir(page, { reperes: [...REPERES, ...REPERES_ENTETE] });
  const avant = await page.evaluate(() => window.__appels.length);
  for (const [cle, nature, nom, y, p] of [['date', 'date', 'Date', 0.09, 1], ['ht', 'total_ht', 'Total HT', 0.7, 1], ['tva', 'total_tva', 'TVA', 0.73, 1], ['ttc', 'total_ttc', 'Total TTC', 0.76, 2]]) {
    await cliquerCase(page, cle);
    await expect(cadres(page)).toHaveCount(1);
    expect(await roles(page)).toEqual([nature]);
    const f = await fractions(page);
    expect(f.page === p && proche(f.y, y)).toBe(true);
    await expect(phraseCarte(page)).toHaveText(`${nom} : cadre posé sur la facture.`);
    await expect(caseDe(page, cle)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.repere-actif')).toHaveCount(1);
  }
  await rangee(page, 2).click();
  expect(await roles(page)).toEqual(['ligne']);
  await expect(page.locator('.champ-reperable.repere-actif')).toHaveCount(0);
  await expect(phraseCarte(page)).toBeHidden();
  // Au clavier : Entrée sur la case.
  await caseDe(page, 'date').focus();
  await page.keyboard.press('Enter');
  expect(await roles(page)).toEqual(['date']);
  await expect(rangee(page, 2)).not.toHaveClass(/repere-actif/);
  expect(await page.evaluate(() => window.__appels.length)).toBe(avant);
  // Les autres cases de la carte ne se cliquent pas.
  for (const cle of ['fournisseur', 'siret', 'type', 'recue']) await expect(caseDe(page, cle)).not.toHaveClass(/champ-reperable/);
});

test('CAD6 le crayon ne pose rien ; le choix d\'une case survit au rechargement de la fiche', async ({ page }) => {
  await ouvrir(page, { reperes: [...REPERES, ...REPERES_ENTETE] });
  await caseDe(page, 'date').locator('button').first().click();
  expect(await roles(page)).toEqual(['facture']);   // toujours le numéro, par défaut
  await expect(page.locator('.champ-reperable.repere-actif')).toHaveCount(0);
  await cliquerCase(page, 'ht');
  expect(await roles(page)).toEqual(['total_ht']);
  await page.evaluate(async () => { (await import('/js/modules/achatsfactures/suite-factures.js')).annoncerFactureRemise('a1'); });
  await expect.poll(() => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_reperes').length)).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  await expect(caseDe(page, 'ht')).toHaveClass(/repere-actif/);
  expect(await roles(page)).toEqual(['total_ht']);
  await expect(phraseCarte(page)).toHaveText('Total HT : cadre posé sur la facture.');
});

test('CAD7 une case sans cadre : « Date : – ⓘ » et la raison ; les cadres d\'en-tête restent même quand les lignes ne collent plus', async ({ page }) => {
  await ouvrir(page, { empreinte: [1, 2, 3], bons: [], reperes: [...REPERES_LIGNES, ...REPERES_ENTETE.filter((r) => r.nature !== 'date')] });
  await cliquerCase(page, 'date');
  await expect(cadres(page)).toHaveCount(0);
  await expect(phraseCarte(page)).toHaveText('Date : –', { useInnerText: true });
  await expect(bulleDe(phraseCarte(page))).toHaveText('Je n\'ai pas pu entourer ce champ avec certitude sur le PDF : plusieurs endroits conviennent, ou aucun.');
  await cliquerCase(page, 'ht');
  expect(await roles(page)).toEqual(['total_ht']);
});

test('CAD7 une ligne d\'éco-contribution cliquée dit sa raison', async ({ page }) => {
  await ouvrir(page, { bons: [], lignes: LIGNES.map((l) => (l.id === 'l3' ? { ...l, designation: 'Eco-contribution' } : l)) });
  await rangee(page, 3).click();
  await expect(phrase(page)).toHaveText('Ligne 3 : –', { useInnerText: true });
  await expect(bulleDe(phrase(page))).toHaveText('Les éco-contributions n\'ont jamais de cadre : c\'est un choix, pas un oubli.');
});

test('CAD7 cas vide et cas d\'erreur : une case dit « champ sans cadre » sans aucun repère, « pas pu être chargés » quand la lecture échoue ; aucune erreur', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await ouvrir(page, { reperes: [] });
  await cliquerCase(page, 'ttc');
  await expect(bulleDe(phraseCarte(page))).toHaveText('Je n\'ai pas pu entourer ce champ avec certitude sur le PDF : plusieurs endroits conviennent, ou aucun.');
  await rangee(page, 1).click();   // une empreinte qui colle, mais aucun cadre rangé : la vraie raison
  await expect(bulleDe(phrase(page))).toHaveText('Cette facture n\'a pas encore de cadres : elle a été lue avant leur création, ou ils n\'ont pas pu être posés.');
  expect(erreurs).toEqual([]);
});

test('CAD8 le numéro : surligné par défaut sans être un choix ; un clic sur sa case en fait un choix, avec sa phrase', async ({ page }) => {
  await ouvrir(page, { reperes: [...REPERES, ...REPERES_ENTETE] });
  expect(await roles(page)).toEqual(['facture']);
  await expect(phraseCarte(page)).toBeHidden();
  await cliquerCase(page, 'numero');
  expect(await roles(page)).toEqual(['facture']);
  await expect(phraseCarte(page)).toHaveText('Numéro : cadre posé sur la facture.');
  await expect(caseDe(page, 'numero')).toHaveClass(/repere-actif/);
});
