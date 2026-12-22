// Corrections graphiques de la fiche fournisseur (points 1 à 6, dessins validés par Jérôme le 05/12/2026 ; le point 7, nom de l'onglet, est ABANDONNÉ) et blocs repliables (gabarit commun, dessins 1a à 3).
// Un test par point (le nom commence par son numéro : 1 à 6 = corrections, B1 à B5 = blocs repliables), UNE capture par point dans captures/fiche-corrections-blocs/ (jamais commitée).
// Ordinateur seulement (pas de version téléphone, décision du 01/12/2026). Faux réseau : _faux-reseau-factures-onglets.js (noms et montants inventés, aucun prénom).
// Ces tests partent d'une mémoire locale VIDE (comme une personne qui n'a rien retenu) : « À négocier » démarre OUVERT et « Payé en trop » REPLIÉ (réponse 6 de Jérôme, 05/12/2026, fiche harmonisée sur l'organisation). Les autres parcours les trouvent ouverts (tests/e2e/outils.js).
// Fiche harmonisée (05/12/2026) : les deux blocs sont dans la colonne de droite ; le premier est à la hauteur du Résumé (pas de marge au-dessus) ; le message « pas disponible » est neutre (ⓘ, pas de triangle).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiche-corrections-blocs/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });
const CLE_MEMOIRE = 'blocs-repliables:v1';

const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20',
  prix_moyen_avant: 103, mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100, ...x });
const NEGOCIATION = {
  negociations: [['d1', 'ar1', 'Carrelage 60x60'], ['d2', 'ar2', 'Ciment CEM II 35 kg'], ['d3', 'ar3', 'Enduit façade 25 kg']].map(([d, a, nom]) => neg({ decision_id: d, article_fournisseur_id: a, designation: nom })),
  totaux: [{ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', total: false, nb_a_negocier: 3, surcout_a_negocier_an: 900, surcout_a_negocier_an_moyen: 300, nb_negociees: 0, nb_fournisseurs_negocies: 0, economies_an: null, economies_an_moyen: null, nb_sans_economies: 0 }],
  calculs: [], factures: [],
};
const SURCOUT = {
  fournisseurs: [{ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 1, nb_plus_chers_moyen: 1, surcout_periode: 240, surcout_an: 240, surcout_periode_moyen: 120, surcout_an_moyen: 120, periode_mois: 12, mois_couverts: 3 }],
  mois: [['2026-09', 60], ['2026-10', 100], ['2026-11', 80]].map(([m, v]) => ({ fournisseur_id: 'fo1', fournisseur: 'Point Q Matériaux', article_fournisseur_id: 'ar1', article_reference_id: 'r1', mois: m, nb_achats: 1, quantite: 10, unite: 'sac', ecart_unitaire: v / 10, ecart_unitaire_moyen: v / 20, surcout_mois: v, surcout_mois_moyen: v / 2, periode_mois: 12, mois_couverts: 3 })),
};

async function demarrer(page, options = {}, { route = 'achatsfactures/fournisseur/fo1', attendre = '[data-role="fiche"]' } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, negociation: NEGOCIATION, surcout: SURCOUT, ...options });
  // Mémoire locale vidée UNE fois par onglet (après celle de outils.js) : un rechargement garde ce que la personne a retenu.
  await page.addInitScript((cle) => {
    try { if (!sessionStorage.getItem('purge-blocs')) { sessionStorage.setItem('purge-blocs', '1'); localStorage.removeItem(cle); } } catch { /* sans mémoire locale */ }
  }, CLE_MEMOIRE);
  await page.addInitScript(() => { window.__facturesVues = true; });
  await connecter(page, undefined, { route });
  await expect(page.locator(attendre)).toBeVisible();
}
const bloc = (page, role) => page.locator(`section[data-role="${role}"]`);
// 20/12/2026 (décision de Jérôme) : la fiche ne porte plus le bloc repliable « À négocier » mais la CARTE « Négociations » (une ligne et un lien ; le cadre complet vit dans l'écran Négociations du fournisseur).
// Les points 1 à 3 comparent donc la carte à « Payé en trop » (même cadre, même titre, même espace) ; l'ouverture et la mémoire des blocs (B1 à B5) se vérifient sur « Payé en trop ».
const NEG = 'carte-negociations';
const SUR = 'surcout-fiche';
const attendreBlocs = async (page) => {
  await expect(bloc(page, NEG)).toHaveAttribute('data-etat', /ok|vide|echec/);
  await expect(bloc(page, SUR)).toHaveAttribute('data-etat', /ok|echec/);
};
const ouvrirTous = async (page) => {
  for (const r of [SUR]) {
    const b = bloc(page, r);
    if ((await b.getAttribute('data-ouvert')) !== '1') await b.locator('[data-action="basculer-bloc"]').click();
    await expect(b).toHaveAttribute('data-ouvert', '1');
  }
};
/** Fait défiler pour montrer le bas du dernier bloc (la capture montre ce que la personne voit en descendant). */
const enBas = (page) => bloc(page, SUR).evaluate((e) => e.scrollIntoView({ block: 'end' }));
/** Montre la jointure des deux blocs (bas de « À négocier », haut de « Payé en trop »). */
const alaJointure = (page) => bloc(page, SUR).evaluate((e) => { const c = document.querySelector('#contenu'); const r = e.getBoundingClientRect(); const cr = c.getBoundingClientRect(); c.scrollTop += r.top - cr.top - 260; window.scrollBy(0, r.top - 260 > 0 ? 0 : 0); });

test('1 la carte « Négociations » et le bloc « Payé en trop » ont le même cadre arrondi (même trait, même coin, même fond)', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  await ouvrirTous(page);
  const style = (role) => bloc(page, role).evaluate((e) => { const c = getComputedStyle(e); return { rayon: c.borderTopLeftRadius, trait: c.borderTopWidth, couleur: c.borderTopColor, fond: c.backgroundColor, marge: c.paddingTop }; });
  const a = await style(NEG);
  const b = await style(SUR);
  expect(await bloc(page, SUR).evaluate((e) => e.classList.contains('bloc-repliable'))).toBe(true);
  expect(b).toEqual(a);
  expect(parseFloat(a.rayon)).toBeGreaterThan(0);
  expect(a.trait).toBe('1px');
  await bloc(page, NEG).scrollIntoViewIfNeeded();
  await alaJointure(page);
  await capture(page, '1-meme-cadre');
});

test('2 le titre de la carte « Négociations » et celui de « Payé en trop » ont la même taille et le même poids ; « Payé en trop » garde son ⓘ (même quand le calcul n’est pas disponible)', async ({ page }) => {
  await demarrer(page, { surcout: null }); // « Payé en trop » en échec : son ⓘ reste là
  await attendreBlocs(page);
  await ouvrirTous(page);
  const titre = (role) => bloc(page, role).locator('.bloc-repliable-titre, .nf-carte-fiche-titre').evaluate((e) => { const c = getComputedStyle(e); return { taille: c.fontSize, poids: c.fontWeight }; });
  const t1 = await titre(NEG);
  const t2 = await titre(SUR);
  expect(t2).toEqual(t1);
  for (const role of [SUR]) {
    await expect(bloc(page, role).locator('[data-role="bloc-info"] summary.cs-info')).toHaveCount(1);
  }
  await alaJointure(page);
  await capture(page, '2-titres-et-info');
});

test('3 (40-2) le même espace (30 px) entre deux blocs de la colonne unique : la rangée Résumé / Détails EN HAUT, « Réglages de l’IA », la carte « Négociations », puis « Payé en trop »', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  const haut = (loc) => loc.evaluate((e) => e.getBoundingClientRect().top);
  const bas = (loc) => loc.evaluate((e) => e.getBoundingClientRect().bottom);
  const neg = bloc(page, NEG);
  const sur = bloc(page, SUR);
  const rangee = page.locator('.ff-rangee-blocs');
  const reglages = bloc(page, 'reglages-ia-fournisseur');
  expect(await rangee.evaluate((e) => getComputedStyle(e).marginTop)).toBe('0px'); // 20/12/2026 : Résumé et Détails sont le premier bloc de la colonne
  // 22/12/2026 (étoile IA) : le bloc « Réglages de l'IA » s'est placé entre Résumé / Détails et la carte « Négociations » ; le même espace vaut avant ET après lui.
  await expect(reglages).toBeVisible();
  expect(Math.round((await haut(reglages)) - (await bas(rangee)))).toBe(30); // Résumé et Détails → « Réglages de l'IA »
  expect(Math.round((await haut(neg)) - (await bas(reglages)))).toBe(30); // « Réglages de l'IA » → la carte « Négociations »
  expect(Math.round((await haut(sur)) - (await bas(neg)))).toBe(30); // la carte → « Payé en trop »
  await ouvrirTous(page); // l'espace ne change pas quand on ouvre « Payé en trop »
  expect(Math.round((await haut(reglages)) - (await bas(rangee)))).toBe(30);
  expect(Math.round((await haut(neg)) - (await bas(reglages)))).toBe(30);
  expect(Math.round((await haut(sur)) - (await bas(neg)))).toBe(30);
  expect(await sur.evaluate((e) => getComputedStyle(e).marginTop)).toBe('30px');
  await alaJointure(page);
  await capture(page, '3-espaces');
});

test('4 cas d’erreur : une vraie erreur de lecture dit « Le calcul n’a pas pu être lu. » (rouge, role alert, ⚠) et « Réessayer » ; les deux sont DANS le cadre du bloc', async ({ page }) => {
  await demarrer(page, { surcout: null });
  await attendreBlocs(page);
  const b = bloc(page, SUR);
  await expect(b).toHaveAttribute('data-etat', 'echec');
  await b.locator('[data-action="basculer-bloc"]').click();
  const erreur = b.locator('[data-role="surcout-erreur"]');
  await expect(erreur).toBeVisible();
  await expect(erreur).toContainText('Le calcul n’a pas pu être lu.'); // décision de Jérôme du 05/12/2026 : une vraie erreur de lecture n'est jamais dite « pas disponible »
  await expect(erreur).not.toContainText('pas disponible');
  await expect(erreur).toContainText('⚠'); // la couleur n'est jamais seule à porter le sens
  await expect(erreur).toHaveAttribute('role', 'alert');
  const reessayer = b.locator('[data-action="reessayer-surcout"]');
  await expect(reessayer).toBeVisible();
  const cadre = await b.boundingBox();
  for (const loc of [erreur, reessayer]) {
    const x = await loc.boundingBox();
    expect(x.x).toBeGreaterThanOrEqual(cadre.x);
    expect(x.y).toBeGreaterThanOrEqual(cadre.y);
    expect(x.x + x.width).toBeLessThanOrEqual(cadre.x + cadre.width);
    expect(x.y + x.height).toBeLessThanOrEqual(cadre.y + cadre.height);
  }
  await enBas(page);
  await capture(page, '4-erreur-dans-le-bloc');
});

// A4 « fiche sans Rouvrir » (PR 1340) : « À traiter », « En cours » et « Traitée » ne sont plus écrits dans l'en-tête ; la seule pastille d'état qui reste est « Rejetée » :
// c'est elle qui garde la taille des autres pastilles (même mesure qu'avant) ; une facture à traiter n'en a plus aucune.
test('5 la pastille d’état (« Rejetée », la seule qui reste) de l’en-tête de la facture a la taille des autres pastilles de l’application (12 px, comme .pastille-statut) ; à traiter : aucune pastille', async ({ page }) => {
  await demarrer(page, {}, { route: 'achatsfactures/fournisseur/fo1/a1', attendre: '[data-action="accepter"]' });
  await expect(page.locator('[data-action="accepter"]')).toBeVisible();
  await expect(page.locator('[data-role="statut"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/h2'; });
  const badge = page.locator('[data-role="statut"]').first();
  await expect(badge).toHaveText('Rejetée');
  const mesure = await badge.evaluate((e) => {
    const c = getComputedStyle(e);
    const ref = document.createElement('span'); ref.className = 'pastille-statut'; ref.style.cssText = 'position:absolute;visibility:hidden'; document.body.append(ref);
    const r = getComputedStyle(ref);
    const out = { taille: c.fontSize, refTaille: r.fontSize, gauche: c.paddingLeft, refGauche: r.paddingLeft, haut: e.getBoundingClientRect().height };
    ref.remove();
    return out;
  });
  expect(mesure.taille).toBe(mesure.refTaille);
  expect(mesure.gauche).toBe(mesure.refGauche);
  expect(mesure.haut).toBeGreaterThanOrEqual(18);
  // « Fermer la facture » n'existe plus (la croix du sous-onglet le fait) : rien ne flotte sous le titre.
  await expect(page.getByRole('button', { name: 'Fermer la facture' })).toHaveCount(0);
  await capture(page, '5-pastille-entete');
});

test('6 (42, 20/12/2026) plus de bouton dans l’en-tête de la fiche ; en saisie d’un champ (stylo), « Annuler » est secondaire à contour, « Enregistrer » principal jaune, même hauteur', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  await expect(page.locator('[data-role="fiche"] .ff-tete .bouton')).toHaveCount(0);
  await expect(page.locator('[data-role="fiche"] [data-action="modifier-fiche"]')).toHaveCount(0);
  const resume = page.locator('section[data-role="fiche-bloc-resume"]');
  if ((await resume.getAttribute('data-ouvert')) === '0') await resume.locator('[data-action="basculer-bloc"]').click();
  await resume.locator('[data-action="modifier-champ"][data-champ="nom"]').click();
  const annuler = resume.locator('[data-action="annuler-fiche"]');
  const enregistrer = resume.locator('[data-action="enregistrer-fiche"]');
  await expect(annuler).toHaveClass(/bouton-secondaire/);
  await expect(enregistrer).toHaveClass(/bouton-principal/);
  expect(Math.round((await annuler.boundingBox()).height)).toBe(Math.round((await enregistrer.boundingBox()).height));
  await capture(page, '6-boutons', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
});

test('B1 départ : la fiche est ouverte, la carte « Négociations » dit son résumé (« 3 en cours », 20/12/2026) et « Payé en trop » est replié avec son résumé (« · 240 € ») (réponse 6)', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  await expect(bloc(page, NEG).locator('[data-action="basculer-bloc"]')).toHaveCount(0); // la carte n'est pas un bloc repliable : toujours lisible
  await expect(bloc(page, NEG).locator('[data-role="ouvrir-negociations"]')).toBeVisible();
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '0');
  await expect(bloc(page, SUR).locator('[data-role="bloc-corps"]')).toBeHidden();
  await expect(bloc(page, SUR).locator('[data-action="basculer-bloc"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(bloc(page, NEG).locator('[data-role="carte-negociations-phrase"]')).toContainText('3 en cours');
  await expect(bloc(page, SUR).locator('[data-role="bloc-resume"]')).toHaveText(/·\s*240\s*€/);
  await expect(page.locator('[data-role="fiche"]')).toBeVisible(); // la fiche reste ouverte, sans flèche
  // Replié, « Payé en trop » n'est plus que sa ligne de titre : la page est courte.
  expect((await bloc(page, SUR).boundingBox()).height).toBeLessThan(80);
  await enBas(page);
  await capture(page, 'B1-depart');
});

test('B2 un clic sur le titre ouvre ou replie le bloc (flèche, aria-expanded) ; un clic sur le résumé fait pareil ; le ⓘ garde son propre geste', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  const b = bloc(page, SUR);
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b).toHaveAttribute('data-ouvert', '1');
  await expect(b.locator('[data-role="totaux-fournisseur"]')).toBeVisible();
  await expect(b.locator('[data-action="basculer-bloc"]')).toHaveAttribute('aria-expanded', 'true');
  await b.locator('[data-role="bloc-resume"]').click();
  await expect(b).toHaveAttribute('data-ouvert', '0');
  // Le ⓘ ouvre sa bulle SANS déplier le bloc.
  await b.locator('[data-role="bloc-info"] summary').click();
  await expect(b.locator('[data-role="bulle-calcul"]')).toBeVisible();
  await expect(b).toHaveAttribute('data-ouvert', '0');
  // Au clavier : Entrée sur le titre.
  await b.locator('[data-action="basculer-bloc"]').focus();
  await page.keyboard.press('Enter');
  await expect(b).toHaveAttribute('data-ouvert', '1');
  // Le graphique, construit pendant que le bloc était replié, prend toute la largeur dès qu'il est déplié (il se redessine à sa vraie taille).
  await expect.poll(async () => (await b.locator('[data-role="graphique"]').boundingBox()).width, { timeout: 5000 }).toBeGreaterThan(400);
  await expect.poll(() => b.locator('[data-role="graphique"] canvas').evaluate((c) => c.getBoundingClientRect().width), { timeout: 5000 }).toBeGreaterThan(400);
  await b.locator('[data-role="bloc-info"] summary').click(); // referme la bulle du ⓘ : la capture montre le graphique
  await expect(b.locator('[data-role="bulle-calcul"]')).toBeHidden();
  await page.mouse.click(5, 5); // et sans l'anneau de focus du titre
  await enBas(page);
  await capture(page, 'B2-bloc-ouvert');
});

test('B3 l’appli retient ouvert / fermé par type d’écran : après un rechargement, le bloc ouvert à la main reste ouvert, replié à la main il reste replié ; la mémoire est rangée sous « fiche-fournisseur »', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  await bloc(page, SUR).locator('[data-action="basculer-bloc"]').click();
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '1');
  const memoire = await page.evaluate((cle) => JSON.parse(localStorage.getItem(cle)), CLE_MEMOIRE);
  expect(memoire).toEqual({ 'fiche-fournisseur': { surcout: true } });
  await page.reload();
  await expect(page.locator('[data-role="fiche"]')).toBeVisible();
  await attendreBlocs(page);
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '1');
  // Replié à la main, « Payé en trop » le reste après un rechargement (20/12/2026 : la carte « Négociations » n'est plus un bloc repliable).
  await bloc(page, SUR).locator('[data-action="basculer-bloc"]').click();
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '0');
  await page.reload();
  await expect(page.locator('[data-role="fiche"]')).toBeVisible();
  await attendreBlocs(page);
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '0');
  // Sans mémoire locale (accès refusé), rien ne casse : le bloc se déplie quand même.
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('refusé'); }; });
  await bloc(page, SUR).locator('[data-action="basculer-bloc"]').click();
  await expect(bloc(page, SUR)).toHaveAttribute('data-ouvert', '1');
  await enBas(page);
  await capture(page, 'B3-memoire-rechargement');
});

test('B4 donnée manquante : le résumé du bloc replié dit « – ⓘ » et la bulle dit pourquoi ; la ligne ne disparaît jamais', async ({ page }) => {
  await demarrer(page, { surcout: null });
  await attendreBlocs(page);
  const b = bloc(page, SUR);
  const manque = b.locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(1);
  await expect(manque).toHaveText('–', { useInnerText: true });
  await expect(manque.locator('[role="tooltip"]')).toHaveText('Le calcul n’a pas pu être lu.');
  await manque.locator('button[data-role="info"]').click();
  await expect(manque.locator('[role="tooltip"]')).toBeVisible();
  await expect(b).toHaveAttribute('data-ouvert', '0'); // le clic sur le ⓘ ne déplie pas
  await enBas(page);
  await capture(page, 'B4-donnee-manquante');
});

test('B5 rien n’est perdu en repliant : le chiffre clé reste lisible bloc fermé (240 € = 60 + 100 + 80) et le détail est toujours là, déplié', async ({ page }) => {
  await demarrer(page);
  await attendreBlocs(page);
  const b = bloc(page, SUR);
  await expect(b.locator('[data-role="bloc-resume"]')).toContainText('240 €');
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b.locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  await expect(b.locator('[data-role="total-periode-valeur"]').first()).toContainText('240 €');
  await expect(b.locator('[data-role="total-an-valeur"]').first()).toContainText('≈ 240 €');
  await expect(bloc(page, NEG).locator('[data-role="carte-negociations-phrase"]')).toContainText('3 en cours');
  // 20/12/2026 : le détail des négociations (une ligne par article) est dans l'écran Négociations de ce fournisseur, à un clic.
  await expect(bloc(page, NEG).locator('[data-role="ouvrir-negociations"]')).toHaveAttribute('href', /#\/achatsfournisseurs\/liste\/negociations\/.+/);
  await enBas(page);
  await capture(page, 'B5-rien-perdu');
});
