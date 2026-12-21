// NG2 (18/12/2026) : la fiche fournisseur en UNE colonne (dessins validés le 17/12/2026, pages 3 et 4) : négociations à toute largeur, Résumé et Détails repliés en bas avec leur rappel gris, unités en mots.
// NG-1 (une colonne, mesurée), NG-2 (« Modifier » ouvre sans retenir), NG-13 (« C62 » écrit « unité »). Un test, une capture (tests/e2e/captures/achatsfournisseurs-negociation-ecran/, jamais commitée).
// Faux réseau : _faux-reseau-factures-onglets.js (noms et montants inventés, aucun prénom). La fiche est celle de l'onglet fournisseur de Factures : la même que l'écran Fournisseurs et le volet. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cliquerStylo } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-negociation-ecran/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });
const CLE_MEMOIRE = 'blocs-repliables:v1';

const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20',
  prix_moyen_avant: 103, mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100, ...x });
const NEGOCIATION = {
  negociations: [['d1', 'ar1', 'Carrelage 60x60'], ['d2', 'ar2', 'Ciment CEM II 35 kg']].map(([d, a, nom]) => neg({ decision_id: d, article_fournisseur_id: a, designation: nom })),
  totaux: [{ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', total: false, nb_a_negocier: 2, surcout_a_negocier_an: 600, surcout_a_negocier_an_moyen: 200, nb_negociees: 0, nb_fournisseurs_negocies: 0, economies_an: null, economies_an_moyen: null, nb_sans_economies: 0 }],
  calculs: [], factures: [],
};
const NEGOCIATION_VIDE = { negociations: [], totaux: [], calculs: [], factures: [] };
const SURCOUT = {
  fournisseurs: [{ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 1, nb_plus_chers_moyen: 1, surcout_periode: 240, surcout_an: 240, surcout_periode_moyen: 120, surcout_an_moyen: 120, periode_mois: 12, mois_couverts: 3 }],
  mois: [['2026-09', 60], ['2026-10', 100], ['2026-11', 80]].map(([m, v]) => ({ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', article_fournisseur_id: 'ar1', article_reference_id: 'r1', mois: m, nb_achats: 1, quantite: 10, unite: 'sac', ecart_unitaire: v / 10, ecart_unitaire_moyen: v / 20, surcout_mois: v, surcout_mois_moyen: v / 2, periode_mois: 12, mois_couverts: 3 })),
};


async function demarrer(page, options = {}, { theme = null, largeur = 1440 } = {}) {
  await page.setViewportSize({ width: largeur, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, negociation: NEGOCIATION, surcout: SURCOUT, ...options });
  // Mémoire locale des blocs vidée UNE fois par onglet : la personne n'a rien retenu, les blocs démarrent dans leur état de départ.
  await page.addInitScript((cle) => {
    try { if (!sessionStorage.getItem('purge-blocs')) { sessionStorage.setItem('purge-blocs', '1'); localStorage.removeItem(cle); } } catch { /* sans mémoire locale */ }
  }, CLE_MEMOIRE);
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1' });
  await expect(page.locator('[data-role="fiche"]')).toBeVisible();
  await expect(page.locator('section[data-role="carte-negociations"]')).toHaveAttribute('data-etat', /ok|vide|echec/); // 20/12/2026 : la fiche porte la carte « Négociations »
  await expect(page.locator('section[data-role="surcout-fiche"]')).toHaveAttribute('data-etat', /ok|echec/);
  if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}
const fiche = (page) => page.locator('[data-role="fiche"]');
const resume = (page) => fiche(page).locator('section[data-role="fiche-bloc-resume"]');
const details = (page) => fiche(page).locator('section[data-role="fiche-bloc-details"]');
const carte = (page) => page.locator('section[data-role="carte-negociations"]');
const negociation = (page) => page.locator('section[data-role="negociation-fiche"]'); // le cadre complet : dans l'écran Négociations du fournisseur
const surcout = (page) => page.locator('section[data-role="surcout-fiche"]');
const memoire = (page) => page.evaluate((c) => JSON.parse(localStorage.getItem(c) || '{}')['fiche-fournisseur'] ?? {}, CLE_MEMOIRE);

test('NG-1 (40-2, 20/12/2026) la fiche est en une colonne : Résumé et Détails repliés EN HAUT avec leur rappel, puis la carte « Négociations » à toute largeur, puis « Payé en trop »', async ({ page }) => {
  await demarrer(page, {}, { theme: 'clair' });
  const cadre = await fiche(page).boundingBox();
  const n = await carte(page).boundingBox();
  const r = await resume(page).boundingBox();
  const d = await details(page).boundingBox();
  const p = await surcout(page).boundingBox();
  expect(n.width).toBeGreaterThan(cadre.width * 0.8); // la carte « Négociations » prend plus de 80 % de la largeur de la fiche
  await expect(resume(page)).toHaveAttribute('data-ouvert', '0');
  await expect(details(page)).toHaveAttribute('data-ouvert', '0');
  expect(Math.abs(r.y - d.y)).toBeLessThan(2); // Résumé et Détails sont sur une même ligne
  expect(d.x).toBeGreaterThan(r.x + r.width - 1);
  expect(n.y).toBeGreaterThan(r.y + r.height - 1); // la carte est SOUS Résumé et Détails
  expect(p.y).toBeGreaterThan(n.y + n.height - 1); // et au-dessus de « Payé en trop »
  await expect(resume(page).locator('[data-role="bloc-resume"]')).toHaveText('SIREN, SIRET, agences, contacts, IBAN, ce qu’il vend', { useInnerText: true }); // pas de « · » devant (décision de Jérôme)
  await expect(resume(page).locator('.bloc-repliable-point')).toBeHidden();
  await expect(details(page).locator('[data-role="bloc-resume"]')).toHaveText('factures, dernière facture, dépense', { useInnerText: true });
  await expect(resume(page).locator('[data-role="bloc-resume"]')).toBeVisible();
  await expect(fiche(page).locator('.ff-grille, .ff-droite')).toHaveCount(0); // plus de deux colonnes
  await capture(page, 'NG-1-fiche-une-colonne', { fullPage: true });
  await resume(page).locator('[data-action="basculer-bloc"]').click(); // un clic sur le titre ouvre et RETIENT le choix de la personne
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1');
  await expect(resume(page).locator('[data-role="bloc-resume"]')).toBeHidden(); // ouvert : le rappel n'est plus utile
  expect((await memoire(page)).resume).toBe(true);
});

test('NG-1 dans le volet (fiche étroite) : toujours une colonne, Résumé puis Détails l’un sous l’autre, sans débordement', async ({ page }) => {
  await demarrer(page);
  await page.locator('.onglet-fournisseur-fiche').evaluate((e) => { e.style.width = '420px'; }); // la largeur du volet de Factures
  const r = await resume(page).boundingBox();
  const d = await details(page).boundingBox();
  expect(Math.round(d.x)).toBe(Math.round(r.x));
  expect(d.y).toBeGreaterThan(r.y + r.height - 2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capture(page, 'NG-1-fiche-une-colonne-volet', { fullPage: true });
});

test('NG-1 mode sombre : la rangée Résumé / Détails se lit (rappel gris, flèches)', async ({ page }) => {
  await demarrer(page, {}, { theme: 'sombre' });
  const lecture = await resume(page).locator('[data-role="bloc-resume"]').evaluate((e) => getComputedStyle(e).color);
  expect(lecture).not.toBe('rgb(0, 0, 0)'); // pas de noir sur fond sombre
  await capture(page, 'NG-1-rangee-mode-sombre', { fullPage: true, clip: await resume(page).evaluate((e) => { const b = e.parentElement.getBoundingClientRect(); return { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 10), width: b.width + 20, height: b.height + 20 }; }) });
});

test('NG-2 (42, 20/12/2026) plus de « Modifier » : le stylo est dans le bloc Résumé ; la saisie d’un champ puis « Annuler » laisse le bloc ouvert ; seul le clic de la personne sur le titre est retenu', async ({ page }) => {
  await demarrer(page);
  await expect(resume(page)).toHaveAttribute('data-ouvert', '0');
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toHaveCount(0);
  await expect(resume(page).locator('[data-action="modifier-champ"][data-champ="nom"]')).toBeHidden(); // replié : le stylo est dans le bloc
  await cliquerStylo(fiche(page), 'nom'); // ouvre le bloc par son titre, puis clique le stylo
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1');
  await expect(resume(page).locator('input[data-champ="nom"]')).toBeVisible();
  await expect(resume(page).locator('input[data-champ="nom_court"]')).toHaveCount(0); // un champ à la fois
  expect(await memoire(page)).toEqual({ resume: true }); // le clic de la personne sur le titre est retenu ; la saisie ne retient rien de plus
  await capture(page, 'NG-2-stylo-ouvre');
  await fiche(page).locator('[data-action="annuler-fiche"]').click();
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1'); // « Annuler » le laisse ouvert
  await expect(details(page)).toHaveAttribute('data-ouvert', '0');
});

test('NG-13 une unité lue « C62 » s’écrit « unité » dans le cadre des négociations', async ({ page }) => {
  const parUnite = { negociations: NEGOCIATION.negociations.map((x) => ({ ...x, unite_prix: 'C62' })), totaux: NEGOCIATION.totaux, calculs: [], factures: [] };
  await demarrer(page, { negociation: parUnite });
  // 20/12/2026 : le cadre des négociations est dans l'écran Négociations du fournisseur, ouvert par le lien de la carte.
  await carte(page).locator('[data-role="ouvrir-negociations"]').click();
  await expect(negociation(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  const texte = await negociation(page).innerText();
  expect(texte).not.toMatch(/C62/);
  expect(texte).toMatch(/unité/);
  await capture(page, 'NG-13-unite', { fullPage: true, clip: await negociation(page).evaluate((e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 10), y: Math.max(0, b.y - 10), width: b.width + 20, height: Math.min(b.height + 20, 700) }; }) });
});
