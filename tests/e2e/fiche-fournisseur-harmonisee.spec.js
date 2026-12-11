// Fiche fournisseur harmonisée sur la fiche Organisation (dessins validés par Jérôme le 05/12/2026 ; ses 6 réponses : pastille d'organisation, « + Ajouter » sous les agences, « Saisir l'IBAN » court,
// « Historique des IBAN » en bloc repliable, case « Fournisseur de test » dans le menu « … », « À négocier » ouvert et « Payé en trop » replié) + le message « pas disponible » rendu neutre.
// Un test par point (le nom commence par son numéro : H1 à H17 = les 17 changements du tableau des dessins, R1 à R6 = les réponses de Jérôme, N1 = « pas disponible » neutre, T = thèmes, E = fiche étroite),
// UNE capture par point dans captures/fiche-fournisseur-harmonisee/ (jamais commitée). Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Faux réseau : _faux-reseau-factures-onglets.js (noms et montants inventés, aucun prénom). L'écran est l'onglet « fournisseur » de Factures : la même fiche que l'écran Fournisseurs et le volet.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';
import { IBAN_NL } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/fiche-fournisseur-harmonisee/', import.meta.url));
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

async function demarrer(page, options = {}, { essai = false, theme = null, sansHistorique = false, negociationEnPanne = false, deuxAgences = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true, negociation: NEGOCIATION, surcout: SURCOUT, ...options });
  if (essai) await page.addInitScript(() => { window.__faux.fournisseurs[0].essai = true; });
  if (deuxAgences) await page.addInitScript(() => { window.__faux.agences.push({ id: 'ag2', fournisseur_id: 'fo1', siret: null, nom_agence: 'Agence Sud', ville: 'Port-des-Essais', actif: true, fusionne_dans: null }); });
  if (sansHistorique) await page.addInitScript(() => { window.__faux.ibans = []; }); // aucune vérification d'IBAN : pas de bloc « Historique des IBAN »
  if (negociationEnPanne) { // la lecture des négociations échoue vraiment (réponse 500) : le cadre dit « pas disponible » avec « Réessayer »
    await page.addInitScript(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = (url, init) => (String(url).includes('/rest/v1/v_negociations') ? Promise.resolve(new Response('{"message":"panne"}', { status: 500, headers: { 'Content-Type': 'application/json' } })) : f(url, init)); });
  }
  // Mémoire locale des blocs vidée UNE fois par onglet : la personne n'a rien retenu, les blocs démarrent dans leur état de départ (« À négocier » ouvert, « Payé en trop » replié).
  await page.addInitScript((cle) => {
    try { if (!sessionStorage.getItem('purge-blocs')) { sessionStorage.setItem('purge-blocs', '1'); localStorage.removeItem(cle); } } catch { /* sans mémoire locale */ }
  }, CLE_MEMOIRE);
  await connecter(page, undefined, { route: 'achatsfactures/fournisseur/fo1' });
  await expect(page.locator('[data-role="fiche"]')).toBeVisible();
  await expect(page.locator('section[data-role="negociation-fiche"]')).toHaveAttribute('data-etat', /ok|echec/);
  await expect(page.locator('section[data-role="surcout-fiche"]')).toHaveAttribute('data-etat', /ok|echec/);
  if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}
const fiche = (page) => page.locator('[data-role="fiche"]');
const tete = (page) => fiche(page).locator('.ff-tete');
const resume = (page) => fiche(page).locator('section[data-role="fiche-bloc-resume"]');
const details = (page) => fiche(page).locator('section[data-role="fiche-bloc-details"]');
const gauche = (page) => fiche(page).locator('.ff-gauche');
const droite = (page) => fiche(page).locator('.ff-droite');
const bloc = (page, role) => page.locator(`section[data-role="${role}"]`);
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
const dedans = (interieur, cadre) => interieur.x >= cadre.x - 1 && interieur.y >= cadre.y - 1 && interieur.x + interieur.width <= cadre.x + cadre.width + 1 && interieur.y + interieur.height <= cadre.y + cadre.height + 1;
/** Le geste « Le fournisseur a changé d'IBAN » (fenêtre courte) : l'IBAN vérifié devient un ancien IBAN ; bandeau, historique et « Saisir l'IBAN » apparaissent. */
async function ibanChange(page) {
  await tete(page).locator('[data-action="iban-change"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Oui, il a changé d’IBAN' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-role="alerte-iban-fiche"]')).toBeVisible();
}
/** « Saisir l'IBAN » : la fenêtre s'ouvre ; on tape un IBAN valide et on enregistre : il arrive « à vérifier ». */
async function saisirIban(page) {
  await tete(page).locator('[data-action="saisir-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="iban-saisi"]').fill(IBAN_NL);
  await fenetre.getByRole('button', { name: 'Enregistrer l’IBAN' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tete(page).locator('[data-action="verifier-iban"]')).toBeVisible();
}

test('H1 en-tête comme l’organisation : pastille de 52 px au style des organisations, nom, sous-titre « Fiche fournisseur » (réponse 1)', async ({ page }) => {
  await demarrer(page);
  const avatar = tete(page).locator('.ff-avatar');
  const boite = await avatar.boundingBox();
  expect(Math.round(boite.width)).toBe(52);
  expect(Math.round(boite.height)).toBe(52);
  await expect(avatar).toHaveText('PM'); // initiales de « Point Q Matériaux »
  const [a, ref] = await page.evaluate(() => {
    const el = document.querySelector('.ff-avatar');
    const r = document.createElement('span'); r.className = 'avatar-initiales avatar-organisation'; r.style.cssText = 'position:absolute;visibility:hidden;--taille:52px'; r.textContent = 'PM'; document.body.append(r);
    const lire = (e) => { const c = getComputedStyle(e); return { rayon: c.borderTopLeftRadius, fond: c.backgroundColor, taille: c.fontSize }; };
    const out = [lire(el), lire(r)]; r.remove(); return out;
  });
  expect(a).toEqual(ref); // exactement le style de la pastille d'une organisation (carré arrondi, pas un rond)
  expect(a.rayon).not.toBe('26px');
  await expect(tete(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux');
  await expect(tete(page).locator('.ff-titre .aide')).toHaveText('Fiche fournisseur');
  await capture(page, 'H1-entete', { clip: { x: 0, y: 0, width: 1280, height: 330 } });
});

test('H2 « Modifier » est en haut à droite (bouton jaune) ; en modification, « Annuler / Enregistrer » prennent sa place en haut et les champs s’ouvrent sur place dans le Résumé', async ({ page }) => {
  await demarrer(page);
  const modifier = tete(page).locator('[data-action="modifier-fiche"]');
  await expect(modifier).toBeVisible();
  await expect(modifier).toHaveClass(/bouton-principal/);
  const m = await modifier.boundingBox();
  const t = await tete(page).locator('.ff-titre').boundingBox();
  expect(m.x).toBeGreaterThan(t.x + t.width - 1); // à droite du titre
  expect(m.y).toBeLessThan(t.y + t.height + 5); // dans la ligne de l'en-tête, pas dessous
  await modifier.click();
  await expect(tete(page).locator('[data-action="annuler-fiche"]')).toBeVisible();
  await expect(tete(page).locator('[data-action="enregistrer-fiche"]')).toBeVisible();
  await expect(resume(page).locator('input[data-champ="nom"]')).toHaveValue('Point Q Matériaux');
  await expect(resume(page).locator('input[data-champ="nom_court"]')).toBeVisible(); // N3 : plus de champ « E-mail » (remplacé par les contacts)
  await capture(page, 'H2-modifier', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  await tete(page).locator('[data-action="annuler-fiche"]').click();
  await expect(tete(page).locator('[data-action="modifier-fiche"]')).toBeFocused();
});

test('H2c « Modifier » avec le Résumé replié : le bloc s’ouvre, les champs ne restent jamais cachés et « Nom » prend le focus', async ({ page }) => {
  await demarrer(page);
  await resume(page).locator('[data-action="basculer-bloc"]').click();
  await expect(resume(page)).toHaveAttribute('data-ouvert', '0');
  await tete(page).locator('[data-action="modifier-fiche"]').click();
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1');
  await expect(resume(page).locator('input[data-champ="nom"]')).toBeVisible();
  await expect(resume(page).locator('input[data-champ="nom"]')).toBeFocused();
  await capture(page, 'H2c-resume-ouvert-par-modifier', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
});

test('H2b « Modifier » grisé avec sa bulle « Pas encore possible avec cette base. » (même grisé, même bulle, en haut à droite)', async ({ page }) => {
  await demarrer(page, { emailAbsent: true });
  const bloque = tete(page).locator('[data-role="modifier-bloque"]');
  await expect(bloque.locator('[data-action="modifier-fiche"]')).toBeDisabled();
  await expect(bloque.locator('[role="tooltip"]')).toHaveText('Pas encore possible avec cette base.');
  await expect(fiche(page).locator('[data-action="modifier-agence"], [data-action="ajouter-agence"]')).toHaveCount(0);
  await capture(page, 'H2b-modifier-grise', { clip: { x: 0, y: 0, width: 1280, height: 330 } });
});

test('H3 « Saisir l’IBAN » (court, réponse 3) est en haut à droite ; « RIB reçu à part » se dit dans le titre de la fenêtre qui s’ouvre', async ({ page }) => {
  await demarrer(page);
  await ibanChange(page);
  const saisir = tete(page).locator('[data-action="saisir-iban"]');
  await expect(saisir).toHaveText('Saisir l’IBAN');
  await expect(saisir).toHaveClass(/bouton-secondaire/);
  await expect(fiche(page).locator('.ff-grille [data-action="saisir-iban"]')).toHaveCount(0);
  await saisir.click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Saisir l’IBAN (RIB reçu à part)');
  await capture(page, 'H3-saisir-iban');
});

test('H4 « J’ai vérifié / J’ai appelé » et « Le fournisseur a changé d’IBAN » sont en haut à droite, aux mêmes conditions qu’avant', async ({ page }) => {
  await demarrer(page);
  const change = tete(page).locator('[data-action="iban-change"]');
  await expect(change).toHaveText('Le fournisseur a changé d’IBAN'); // IBAN vérifié : le geste est là
  await expect(tete(page).locator('[data-action="verifier-iban"]')).toHaveCount(0); // rien à vérifier : le bouton n'est pas là
  await ibanChange(page);
  await expect(tete(page).locator('[data-action="iban-change"]')).toHaveCount(0); // plus d'IBAN vérifié : le geste disparaît
  await saisirIban(page); // un IBAN à vérifier arrive : « J'ai vérifié / J'ai appelé » apparaît, en haut
  const verifier = tete(page).locator('[data-action="verifier-iban"]');
  await expect(verifier).toContainText('J’ai vérifié / J’ai appelé');
  await expect(fiche(page).locator('.ff-grille [data-action="verifier-iban"]')).toHaveCount(0);
  await capture(page, 'H4-boutons-en-haut', { clip: { x: 0, y: 0, width: 1280, height: 330 } });
});

test('H5 colonne de gauche étroite : bloc Résumé (Nom, Nom court, SIREN, SIRET, Agence(s), Contacts, IBAN) et bloc Détails (Nombre de factures, Dernière facture) ; mêmes lignes qu’avant, plus « Nom court » (062)', async ({ page }) => {
  await demarrer(page);
  const libelles = (loc) => loc.locator('.af-fiche-ligne dt').allTextContents();
  expect(await libelles(resume(page))).toEqual(['Nom', 'Nom court', 'SIREN', 'SIRET', 'Agence(s)', 'Contacts', 'IBAN']); // N3 : « Contacts » remplace « E-mail » ; 062 : « Nom court » juste après « Nom »
  expect(await libelles(details(page))).toEqual(['Nombre de factures', 'Dernière facture', 'Dépensé sur 12 mois']); // la dépense était dans la légende du cadre de négociation
  const g = await gauche(page).boundingBox();
  const d = await droite(page).boundingBox();
  expect(g.width).toBeLessThan(d.width); // colonne étroite à gauche, comme l'organisation (5 / 6)
  expect(d.x).toBeGreaterThan(g.x + g.width - 1);
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1');
  await expect(details(page)).toHaveAttribute('data-ouvert', '1');
  await capture(page, 'H5-deux-colonnes', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
});

test('H6 les cadenas du SIREN, du SIRET et de l’IBAN sont toujours là, avec leur bulle', async ({ page }) => {
  await demarrer(page);
  for (const ligne of ['siren', 'iban']) {
    const cadenas = resume(page).locator(`[data-ligne="${ligne}"] [data-role="cadenas"]`);
    await expect(cadenas).toHaveCount(1);
    await expect(cadenas.locator('[role="tooltip"]')).not.toHaveText('');
  }
  await expect(resume(page).locator('[data-ligne^="siret"] [data-role="cadenas"]')).toHaveCount(1);
  await capture(page, 'H6-cadenas', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});

test('H7 Agence(s) : la ville de l’agence reste écrite avec son crayon (« Modifier l’agence »)', async ({ page }) => {
  await demarrer(page);
  const agence = resume(page).locator('[data-role="agences"] .af-agence');
  await expect(agence).toContainText('Agence Nord · Valmoran');
  await expect(agence.locator('[data-action="modifier-agence"]')).toBeVisible();
  await agence.locator('[data-action="modifier-agence"]').click();
  await expect(page.getByRole('dialog')).toContainText('Modifier l’agence');
  await capture(page, 'H7-agence-crayon');
});

test('H7b deux agences : les deux se lisent dans le Résumé, chacune avec son crayon, « + Ajouter » reste sous la dernière', async ({ page }) => {
  await demarrer(page, {}, { deuxAgences: true });
  await expect(resume(page).locator('[data-role="agences"] .af-agence')).toHaveCount(2);
  await expect(resume(page).locator('[data-action="modifier-agence"]')).toHaveCount(2);
  await expect(resume(page).locator('[data-action="ajouter-agence"]')).toHaveCount(1);
  const dernier = await resume(page).locator('[data-role="agences"] .af-agence').last().boundingBox();
  const ajouter = await resume(page).locator('[data-action="ajouter-agence"]').boundingBox();
  expect(ajouter.y).toBeGreaterThan(dernier.y); // le lien est sous les agences
  expect(dedans(await resume(page).locator('[data-ligne="agences"]').boundingBox(), await resume(page).boundingBox())).toBe(true);
  await capture(page, 'H7b-deux-agences', { clip: { x: 0, y: 100, width: 640, height: 520 } });
});

test('H7c deux agences : le libellé « SIRET » reste court (une ligne) avec le nom de l’agence en petit texte dessous, et chaque agence est sur sa ligne sans mot coupé', async ({ page }) => {
  await demarrer(page, {}, { deuxAgences: true });
  const lignesSiret = resume(page).locator('[data-ligne^="siret"]');
  await expect(lignesSiret).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const dt = lignesSiret.nth(i).locator('dt');
    const libelle = await dt.evaluate((n) => n.firstChild.textContent);
    expect(libelle).toBe('SIRET'); // libellé seul, sans parenthèse
    const suite = dt.locator('[data-role="libelle-suite"]');
    await expect(suite).toHaveText(i === 0 ? 'Agence Nord · Valmoran' : 'Agence Sud · Port-des-Essais');
    const taille = await suite.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    const tailleDt = await dt.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));
    expect(taille).toBeLessThan(tailleDt); // petit texte
  }
  const agences = resume(page).locator('[data-role="agences"] .af-agence');
  const haut = (await agences.nth(0).boundingBox()).y;
  expect((await agences.nth(1).boundingBox()).y).toBeGreaterThan(haut); // une agence par ligne
  // aucun mot coupé : le texte d'une agence tient sur une seule ligne de hauteur de texte (pas de retour au milieu de « Port-des-Essais »)
  const lignes = await agences.nth(1).evaluate((n) => { const r = document.createRange(); r.selectNodeContents(n.firstChild); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size; });
  expect(lignes).toBe(1);
  await capture(page, 'H7c-libelles-deux-agences', { clip: { x: 0, y: 100, width: 640, height: 520 } });
});

test('H8 « + Ajouter » : lien jaune sous les agences (classe commune des « + Ajouter » de l’organisation), il ouvre la fenêtre « Nouvelle agence » (réponse 2)', async ({ page }) => {
  await demarrer(page);
  const lien = resume(page).locator('[data-action="ajouter-agence"]');
  await expect(lien).toHaveText('Ajouter');
  await expect(lien).toHaveClass(/prop-vide/);
  await expect(tete(page).locator('[data-action="ajouter-agence"]')).toHaveCount(0); // plus de bouton « + Agence » en haut
  const l = await lien.boundingBox();
  const a = await resume(page).locator('[data-role="agences"]').boundingBox();
  expect(l.y).toBeGreaterThan(a.y + a.height - 2); // SOUS les agences
  const couleur = await lien.evaluate((e) => getComputedStyle(e).color);
  const ref = await page.evaluate(() => { const r = document.createElement('button'); r.className = 'prop-vide'; r.style.cssText = 'position:absolute;visibility:hidden'; document.body.append(r); const c = getComputedStyle(r).color; r.remove(); return c; });
  expect(couleur).toBe(ref);
  await lien.click();
  await expect(page.getByRole('dialog')).toContainText('Nouvelle agence de Point Q Matériaux');
  await capture(page, 'H8-ajouter-agence');
});

test('H9 Contacts sans valeur : « – ⓘ » avec sa bulle (règle du « – ⓘ ») dans le Résumé', async ({ page }) => {
  await demarrer(page);
  const manque = resume(page).locator('[data-ligne="contacts"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveText('–', { useInnerText: true });
  await expect(manque.locator('[role="tooltip"]')).toHaveText('Pas disponible pour l’instant.'); // ici la liste des contacts n'est pas lisible (vue absente du faux serveur) : la bulle le dit ; sans contact, c'est « Aucun contact saisi… » (test N3 de la fiche)
  await manque.locator('button[data-role="info"]').click();
  await expect(manque.locator('[role="tooltip"]')).toBeVisible();
  await capture(page, 'H9-contacts-manquants', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});

test('H10 IBAN : pastille d’état, « L’IBAN est faux » restent dans la ligne IBAN du Résumé (colonne étroite)', async ({ page }) => {
  await demarrer(page);
  const ligne = resume(page).locator('[data-ligne="iban"]');
  await expect(ligne.locator('[data-role="iban-montre"]')).toBeVisible();
  await expect(ligne.locator('.pastille-iban, [class*="pastille-iban"]').first()).toBeVisible();
  await expect(ligne.locator('[data-action="iban-faux-fiche"]')).toBeVisible();
  const l = await ligne.boundingBox();
  const r = await resume(page).boundingBox();
  expect(dedans(l, r)).toBe(true); // rien ne déborde du bloc
  await capture(page, 'H10-iban', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});

test('H11 la phrase « à vérifier » est un petit encadré sous la ligne IBAN, dans le Résumé', async ({ page }) => {
  await demarrer(page);
  await ibanChange(page);
  await saisirIban(page);
  const note = resume(page).locator('.ff-note');
  await expect(note).toContainText('Un IBAN à vérifier ou suspect se vérifie avec');
  const n = await note.boundingBox();
  const i = await resume(page).locator('[data-ligne="iban"]').boundingBox();
  expect(n.y).toBeGreaterThan(i.y + i.height - 2); // SOUS la ligne IBAN
  await expect(note).toHaveCSS('border-top-width', '1px'); // un encadré
  await capture(page, 'H11-encadre-iban');
});

test('H12 le bandeau « L’IBAN a été changé le … » reste sous le titre, sur toute la largeur de la fiche', async ({ page }) => {
  await demarrer(page);
  await ibanChange(page);
  const bandeau = page.locator('[data-role="alerte-iban-fiche"]');
  await expect(bandeau).toContainText('L’IBAN a été changé le');
  const b = await bandeau.boundingBox();
  const t = await tete(page).boundingBox();
  const grille = await fiche(page).locator('.ff-grille').boundingBox();
  expect(b.y).toBeGreaterThan(t.y + t.height - 2);
  expect(b.y + b.height).toBeLessThan(grille.y + 2);
  expect(b.width).toBeGreaterThanOrEqual(grille.width - 2); // pleine largeur
  await capture(page, 'H12-bandeau', { clip: { x: 0, y: 0, width: 1280, height: 420 } });
});

test('H13 « Historique des IBAN » : le bloc n’existe que s’il y a quelque chose à y lire ; sans aucune vérification d’IBAN, pas de bloc (réponse 4)', async ({ page }) => {
  await demarrer(page, {}, { sansHistorique: true });
  await expect(bloc(page, 'historique-iban-bloc')).toHaveCount(0);
  await expect(resume(page).locator('[data-ligne="iban"] [data-role="donnee-manquante"]')).toHaveCount(1); // « – ⓘ » : la ligne IBAN dit qu'il n'y en a pas
  await capture(page, 'H13-sans-historique', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});

test('H13b l’historique existe dès qu’une vérification existe : replié, résumé « · 1 vérification », puis « · 1 ancien » après « a changé d’IBAN » ; la liste garde ses lignes', async ({ page }) => {
  await demarrer(page);
  const histo = bloc(page, 'historique-iban-bloc');
  await expect(histo).toHaveCount(1);
  await expect(histo).toHaveAttribute('data-ouvert', '0');
  await expect(histo.locator('[data-role="bloc-resume"]')).toHaveText(/·\s*1 vérification/);
  await ibanChange(page);
  await expect(histo).toHaveAttribute('data-ouvert', '0');
  await expect(histo.locator('[data-role="bloc-resume"]')).toHaveText(/·\s*1 ancien/);
  const h = await histo.boundingBox();
  const d = await details(page).boundingBox();
  expect(h.y).toBeGreaterThan(d.y + d.height - 2); // sous « Détails »
  await histo.locator('[data-action="basculer-bloc"]').click();
  await expect(histo.locator('[data-role="historique-iban"] li')).toHaveCount(1);
  await expect(histo.locator('[data-role="historique-iban"]')).toContainText('ancien IBAN depuis le');
  await capture(page, 'H13b-historique', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});

test('H14 la case « Fournisseur de test » est dans le menu « … » (réponse 5) ; l’étiquette [TEST] reste sous le titre ; la décocher passe par la même porte qu’avant', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await expect(tete(page).locator('[data-badge="test"]')).toHaveCount(1);
  await expect(tete(page).locator('.ff-titre [data-badge="test"]')).toHaveText('[TEST]');
  await expect(fiche(page).locator('.ff-grille [data-role="case-essai"]')).toHaveCount(0); // plus de case dans le corps de la fiche
  await tete(page).locator('[data-action="menu-fiche"]').click();
  const entree = page.getByRole('menuitemcheckbox', { name: 'Fournisseur de test' });
  await expect(entree).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.menu-pop')).toContainText('Fournisseur fictif, pour les tests');
  await capture(page, 'H14-menu-test', { clip: { x: 640, y: 0, width: 640, height: 330 } });
  await entree.click();
  await expect.poll(() => appels(page, '/action/modifier_fournisseur')).toEqual([{ id: 'fo1', champs: { essai: false } }]);
  await expect(tete(page).locator('[data-badge="test"]')).toHaveCount(0);
});

test('H14b écart 4 : sans entrée possible (compte qui n’est pas titulaire), il n’y a PAS de bouton « … » vide', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(1); // titulaire : le menu existe
  // Le compte retenu par le module devient un compte qui n'est pas titulaire ; la fiche est refermée puis rouverte (l'en-tête est refait).
  await page.evaluate(async () => { (await import('./js/modules/achatscommun/essai.js')).retenirCompteEssai({ email: 'autre.compte@exemple.example' }); });
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseurs'; });
  await expect(page.locator('[data-role="fiche"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await expect(tete(page).locator('[data-action="modifier-fiche"]')).toBeVisible();
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(0);
});

test('H14c double clic sur la case « Fournisseur de test » : un seul envoi à la porte', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await tete(page).locator('[data-action="menu-fiche"]').click();
  await page.getByRole('menuitemcheckbox', { name: 'Fournisseur de test' }).evaluate((e) => { e.click(); e.click(); }); // deux clics dans la même milliseconde
  await expect.poll(() => appels(page, '/action/modifier_fournisseur')).toHaveLength(1);
  await page.waitForTimeout(500);
  expect(await appels(page, '/action/modifier_fournisseur')).toHaveLength(1);
});

test('H15 « Négociations chez ce fournisseur » est dans la colonne de droite, OUVERT au départ (réponse 6), avec ses articles', async ({ page }) => {
  await demarrer(page);
  const b = bloc(page, 'negociation-fiche');
  await expect(droite(page).locator('section[data-role="negociation-fiche"]')).toHaveCount(1);
  await expect(b).toHaveAttribute('data-ouvert', '1');
  await expect(b.locator('[data-role="ligne-en-cours"], [data-role="ligne-nouvelle-hausse"]')).toHaveCount(2); // N3 : une ligne par article (plus de cartes)
  const g = await gauche(page).boundingBox();
  const x = await b.boundingBox();
  expect(x.x).toBeGreaterThan(g.x + g.width - 1);
  expect(Math.abs(x.y - (await resume(page).boundingBox()).y)).toBeLessThan(2); // les deux colonnes commencent à la même hauteur
  await capture(page, 'H15-a-negocier-ouvert');
});

test('H16 « Payé en trop, mois par mois » est dans la colonne de droite, REPLIÉ au départ avec son résumé « · 240 € » (réponse 6)', async ({ page }) => {
  await demarrer(page);
  const b = bloc(page, 'surcout-fiche');
  await expect(droite(page).locator('section[data-role="surcout-fiche"]')).toHaveCount(1);
  await expect(b).toHaveAttribute('data-ouvert', '0');
  await expect(b.locator('[data-role="bloc-resume"]')).toHaveText(/·\s*240\s*€/);
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b).toHaveAttribute('data-ouvert', '1');
  await expect(b.locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  await capture(page, 'H16-paye-en-trop-deplie');
});

test('H17 cas vide et donnée manquante : les blocs restent visibles et disent pourquoi (« Aucun article… », « – ⓘ ») ; rien ne disparaît', async ({ page }) => {
  await demarrer(page, { negociation: NEGOCIATION_VIDE, surcout: null });
  await expect(bloc(page, 'negociation-fiche')).toContainText('aucune en cours'); // N3 : le résumé du cadre dit qu'il n'y a rien en cours (plus de phrase « Aucun article… »)
  const surcout = bloc(page, 'surcout-fiche');
  await expect(surcout).toBeVisible();
  await expect(surcout.locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(resume(page).locator('[data-ligne="contacts"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(resume(page).locator('[data-ligne]')).toHaveCount(7); // 062 : six lignes d'avant + « Nom court »
  // 062 : sans nom court, la ligne reste visible avec « – ⓘ » (la bulle dit pourquoi)
  const nomCourt = resume(page).locator('.af-fiche-ligne', { has: page.locator('dt', { hasText: /^Nom court$/ }) });
  await expect(nomCourt).toHaveCount(1);
  await expect(nomCourt.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await capture(page, 'H17-cas-vide');
});

test('R1 à R6 en un coup d’œil : chaque réponse de Jérôme est dans la fiche (pastille, + Ajouter, Saisir l’IBAN court, historique replié, case dans « … », blocs de droite)', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await ibanChange(page);
  await expect(tete(page).locator('.ff-avatar')).toHaveClass(/avatar-organisation/); // R1
  await expect(resume(page).locator('[data-action="ajouter-agence"]')).toHaveText('Ajouter'); // R2
  await expect(tete(page).locator('[data-action="saisir-iban"]')).toHaveText('Saisir l’IBAN'); // R3
  await expect(bloc(page, 'historique-iban-bloc')).toHaveAttribute('data-ouvert', '0'); // R4
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toBeVisible(); // R5
  await expect(bloc(page, 'negociation-fiche')).toHaveAttribute('data-ouvert', '1'); // R6
  await expect(bloc(page, 'surcout-fiche')).toHaveAttribute('data-ouvert', '0'); // R6
  await capture(page, 'R-fiche-complete');
});

test('N1 vraie erreur de lecture (le faux réseau renvoie 500 / refuse) : style ERREUR (rouge, role alert, ⚠), texte « n’a pas pu être lu » (jamais « pas disponible »), « Réessayer » gardé ; même règle pour « À négocier »', async ({ page }) => {
  await demarrer(page, { surcout: null }, { negociationEnPanne: true });
  const b = bloc(page, 'surcout-fiche');
  await expect(b).toHaveAttribute('data-etat', 'echec');
  await b.locator('[data-action="basculer-bloc"]').click();
  const message = b.locator('[data-role="surcout-erreur"]');
  await expect(message).toContainText('Le calcul n’a pas pu être lu.');
  await expect(message).not.toContainText('pas disponible');
  await expect(message).toContainText('⚠'); // la couleur n'est jamais seule à porter le sens
  await expect(message).toHaveAttribute('role', 'alert');
  await expect(message).toHaveClass(/cs-erreur/);
  const negMessage = bloc(page, 'negociation-fiche').locator('[data-role="negociation-erreur"]');
  await expect(negMessage).toContainText('Les négociations n’ont pas pu être lues.');
  await expect(negMessage).toHaveAttribute('role', 'alert');
  const couleurs = await page.evaluate(() => {
    const lire = (sel) => getComputedStyle(document.querySelector(sel)).color;
    const r = document.createElement('p'); r.style.color = 'var(--retard)'; document.body.append(r); const rouge = getComputedStyle(r).color; r.remove();
    return { surcout: lire('[data-role="surcout-erreur"]'), negociation: lire('[data-role="negociation-erreur"]'), rouge };
  });
  expect(couleurs.surcout).toBe(couleurs.rouge);
  expect(couleurs.negociation).toBe(couleurs.rouge);
  await expect(b.locator('[data-action="reessayer-surcout"]')).toBeVisible();
  await expect(bloc(page, 'negociation-fiche').locator('[data-action="reessayer-negociation"]')).toBeVisible();
  await bloc(page, 'negociation-fiche').locator('[data-role="negociation-erreur"]').scrollIntoViewIfNeeded();
  await capture(page, 'N1-erreur-de-lecture-rouge');
});

test('N2 pas assez de données (le serveur répond, mais rien à calculer) : message NEUTRE, texte secondaire, jamais rouge ni role alert, aucun « n’a pas pu être lu »', async ({ page }) => {
  await demarrer(page, { surcout: { fournisseurs: [], mois: [] }, negociation: NEGOCIATION_VIDE });
  const b = bloc(page, 'surcout-fiche');
  await expect(b).toHaveAttribute('data-etat', 'ok');
  await expect(b.locator('.cs-erreur')).toHaveCount(0);
  await expect(b.locator('[role="alert"]')).toHaveCount(0);
  await expect(bloc(page, 'negociation-fiche').locator('.cs-erreur')).toHaveCount(0);
  await expect(b).not.toContainText('n’a pas pu être lu');
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b.locator('[data-role="surcout-phrase"], [data-role="donnee-manquante"]').first()).toBeVisible(); // la ligne reste et dit pourquoi (« – ⓘ » ou la phrase)
  await capture(page, 'N2-pas-assez-de-donnees-neutre');
});

for (const theme of ['sombre', 'clair']) {
  test(`T mode ${theme} : la fiche complète se lit (titre, libellés, valeurs, boutons, blocs) sur le fond du thème`, async ({ page }) => {
    await demarrer(page, {}, { theme });
    await ibanChange(page);
    const lecture = await page.evaluate(() => {
      const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const fond = rgb(getComputedStyle(document.body).backgroundColor);
      const rapport = (sel) => { const e = document.querySelector(sel); const t = rgb(getComputedStyle(e).color); const [a, b] = [lum(t), lum(fond)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05); };
      return { theme: document.documentElement.dataset.theme, titre: rapport('.ff-titre h2'), libelle: rapport('.ff [data-ligne="siren"] dt'), valeur: rapport('.ff [data-ligne="siren"] .af-valeur'), bloc: rapport('.ff .bloc-repliable-titre') };
    });
    expect(lecture.theme).toBe(theme);
    for (const [nom, rapport] of Object.entries({ titre: lecture.titre, libelle: lecture.libelle, valeur: lecture.valeur, bloc: lecture.bloc })) expect(rapport, `contraste de « ${nom} »`).toBeGreaterThan(4);
    await page.mouse.click(5, 5);
    await capture(page, `T-fiche-${theme}`);
  });
}

test('E fiche étroite (volet de Factures) : une seule colonne, les blocs de droite viennent sous la colonne de gauche, rien ne déborde', async ({ page }) => {
  await demarrer(page);
  await page.locator('.onglet-fournisseur-fiche').evaluate((e) => { e.style.width = '420px'; });
  const g = await gauche(page).boundingBox();
  const d = await droite(page).boundingBox();
  expect(Math.round(d.x)).toBe(Math.round(g.x)); // même colonne
  expect(d.y).toBeGreaterThan(g.y + g.height - 2);
  const dernierGauche = await gauche(page).locator(':scope > section').last().boundingBox();
  const espace = (await bloc(page, 'negociation-fiche').boundingBox()).y - (dernierGauche.y + dernierGauche.height);
  expect(Math.round(espace)).toBe(30); // une colonne : entre le dernier bloc de gauche et « À négocier », l'espace commun des blocs (jeton --espace-blocs), pas un double
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const cadre = await fiche(page).boundingBox();
  for (const loc of [tete(page).locator('.ff-actions'), resume(page), details(page), bloc(page, 'negociation-fiche')]) expect(dedans(await loc.boundingBox(), cadre)).toBe(true);
  await capture(page, 'E-fiche-etroite', { fullPage: true });
});
