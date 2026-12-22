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

async function demarrer(page, options = {}, { essai = false, theme = null, sansHistorique = false, negociationEnPanne = false, deuxAgences = false, ouvrirBlocs = true } = {}) {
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
  await expect(page.locator('section[data-role="carte-negociations"]')).toHaveAttribute('data-etat', /ok|vide|echec/); // 20/12/2026 : la fiche ne porte plus que la carte « Négociations »
  await expect(page.locator('section[data-role="surcout-fiche"]')).toHaveAttribute('data-etat', /ok|echec/);
  if (theme) await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
  // NG2 (17/12/2026) : Résumé et Détails sont REPLIÉS au départ ; les tests qui lisent leurs lignes les ouvrent d'abord (ouvrirBlocs: false pour voir le départ).
  if (ouvrirBlocs) for (const b of [resume(page), details(page)]) if ((await b.getAttribute('data-ouvert')) === '0') await b.locator('[data-action="basculer-bloc"]').click();
}
const fiche = (page) => page.locator('[data-role="fiche"]');
const tete = (page) => fiche(page).locator('.ff-tete');
const resume = (page) => fiche(page).locator('section[data-role="fiche-bloc-resume"]');
const details = (page) => fiche(page).locator('section[data-role="fiche-bloc-details"]');
const bloc = (page, role) => page.locator(`section[data-role="${role}"]`);
const appels = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
const dedans = (interieur, cadre) => interieur.x >= cadre.x - 1 && interieur.y >= cadre.y - 1 && interieur.x + interieur.width <= cadre.x + cadre.width + 1 && interieur.y + interieur.height <= cadre.y + cadre.height + 1;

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

test('42-1 (H2, 20/12/2026) un petit stylo par champ modifiable (Nom, Nom court) : un clic passe CE champ en saisie, « Annuler » et « Enregistrer » sous lui ; les autres restent en lecture ; « Annuler » rend le focus au stylo', async ({ page }) => {
  await demarrer(page);
  const stylos = resume(page).locator('[data-action="modifier-champ"]');
  await expect(stylos).toHaveCount(2);
  expect(await stylos.evaluateAll((l) => l.map((b) => `${b.dataset.champ}|${b.getAttribute('aria-label')}`))).toEqual(['nom|Modifier : Nom', 'nom_court|Modifier : Nom court']);
  const stylo = resume(page).locator('[data-action="modifier-champ"][data-champ="nom"]');
  const valeur = await resume(page).locator('[data-ligne="nom"] [data-valeur="nom"]').boundingBox();
  const s0 = await stylo.boundingBox();
  expect(s0.x).toBeGreaterThan(valeur.x + valeur.width - 1); // juste après la valeur, sur sa ligne
  expect(Math.abs((s0.y + s0.height / 2) - (valeur.y + valeur.height / 2))).toBeLessThan(8);
  await stylo.click();
  const champ = resume(page).locator('input[data-champ="nom"]');
  await expect(champ).toHaveValue('Point Q Matériaux');
  await expect(champ).toBeFocused();
  await expect(resume(page).locator('input[data-champ="nom_court"]')).toHaveCount(0); // les autres champs restent en lecture
  const ligne = resume(page).locator('[data-ligne="nom"]');
  await expect(ligne.locator('[data-action="annuler-fiche"]')).toBeVisible();
  await expect(ligne.locator('[data-action="enregistrer-fiche"]')).toBeVisible();
  await expect(tete(page).locator('[data-action="annuler-fiche"], [data-action="enregistrer-fiche"]')).toHaveCount(0); // plus rien en haut à droite
  await capture(page, 'H2-stylo-nom', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  await ligne.locator('[data-action="annuler-fiche"]').click();
  await expect(champ).toHaveCount(0);
  await expect(stylo).toBeFocused();
  await stylo.click();
  await champ.fill('Autre nom');
  await page.keyboard.press('Escape'); // Échap annule la saisie
  await expect(resume(page).locator('[data-ligne="nom"] [data-valeur="nom"]')).toHaveText('Point Q Matériaux');
});

test('42-2 (20/12/2026) « Enregistrer » d’un champ n’envoie que CE champ à la porte ; Entrée enregistre', async ({ page }) => {
  await demarrer(page);
  await resume(page).locator('[data-action="modifier-champ"][data-champ="nom_court"]').click();
  await resume(page).locator('input[data-champ="nom_court"]').fill('Point Q');
  await page.keyboard.press('Enter');
  await expect.poll(() => appels(page, '/action/modifier_fournisseur')).toEqual([{ id: 'fo1', champs: { nom_court: 'Point Q' } }]);
});

test('42-5 (20/12/2026) nom vidé, porte qui refuse, panne de réseau : la saisie est gardée et le message se lit SOUS le champ ; rien d’envoyé pour un nom vide', async ({ page }) => {
  await demarrer(page);
  const saisie = resume(page).locator('[data-role="stylo-saisie"]');
  const message = saisie.locator('[data-erreur="fiche"]');
  await resume(page).locator('[data-action="modifier-champ"][data-champ="nom"]').click();
  const champ = resume(page).locator('input[data-champ="nom"]');
  // 1. nom vidé : refus sur place, rien ne part
  await champ.fill('   ');
  await saisie.locator('[data-action="enregistrer-fiche"]').click();
  await expect(message).toHaveText('Le nom est obligatoire.');
  expect(await appels(page, '/action/modifier_fournisseur')).toEqual([]);
  // 2. la porte refuse : le message du serveur sous le champ, la saisie gardée, les boutons de nouveau actifs
  // Le réseau de la base est le crochet des émulateurs (window.__accesBase.fetchImpl) : on y pose le refus, puis la panne.
  await page.evaluate(() => {
    const f = window.__accesBase.fetchImpl;
    window.__refusFiche = 'refus';
    window.__accesBase.fetchImpl = (url, init) => {
      if (!String(url).includes('/action/modifier_fournisseur')) return f(url, init);
      if (window.__refusFiche === 'panne') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(new Response(JSON.stringify({ code: 'refus', message: 'Ce nom est déjà pris par un autre fournisseur.' }), { status: 409, headers: { 'Content-Type': 'application/json' } }));
    };
  });
  await champ.fill('Nom Refusé');
  await saisie.locator('[data-action="enregistrer-fiche"]').click();
  await expect(message).toBeVisible();
  await expect(message).not.toHaveText('');
  await expect(champ).toHaveValue('Nom Refusé');
  await expect(saisie.locator('[data-action="enregistrer-fiche"]')).toBeEnabled();
  const boiteChamp = await champ.boundingBox();
  const boiteMessage = await message.boundingBox();
  expect(boiteMessage.y).toBeGreaterThanOrEqual(boiteChamp.y + boiteChamp.height - 1); // sous le champ
  await capture(page, '42-5-refus-sous-le-champ', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
  // 3. panne de réseau : même chose
  await page.evaluate(() => { window.__refusFiche = 'panne'; });
  await champ.fill('Nom En Panne');
  await saisie.locator('[data-action="enregistrer-fiche"]').click();
  await expect(message).toBeVisible();
  await expect(message).not.toHaveText('');
  await expect(champ).toHaveValue('Nom En Panne');
  await expect(tete(page).locator('[data-role="fiche-titre"]')).toHaveText('Point Q Matériaux'); // rien n'a changé
});

test('42-3 (H2c, 20/12/2026) plus de gros bouton « Modifier » dans la fiche ; Résumé replié au départ : l’ouvrir montre les stylos', async ({ page }) => {
  await demarrer(page, {}, { ouvrirBlocs: false });
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toHaveCount(0);
  await expect(tete(page).locator('button')).toHaveCount(0); // ni « Modifier » ni menu « … »
  await expect(resume(page)).toHaveAttribute('data-ouvert', '0'); // NG2 : replié au départ
  await expect(resume(page).locator('[data-action="modifier-champ"]').first()).toBeHidden();
  await resume(page).locator('[data-action="basculer-bloc"]').click();
  await expect(resume(page).locator('[data-action="modifier-champ"][data-champ="nom"]')).toBeVisible();
  await capture(page, 'H2c-resume-ouvert-stylos', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
});

test('42-4 (H2b, 20/12/2026) base qui ne sait pas modifier : chaque stylo est grisé avec sa bulle « Pas encore possible avec cette base. »', async ({ page }) => {
  await demarrer(page, { emailAbsent: true });
  await expect(resume(page).locator('[data-action="modifier-champ"]')).toHaveCount(0);
  const grises = resume(page).locator('[data-role="crayon-grise"]');
  await expect(grises).toHaveCount(2);
  await grises.first().click();
  await expect(resume(page).locator('[data-ligne="nom"] [role="tooltip"]')).toHaveText('Pas encore possible avec cette base.');
  await expect(fiche(page).locator('[data-action="modifier-agence"], [data-action="ajouter-agence"]')).toHaveCount(0);
  await capture(page, 'H2b-stylos-grises', { clip: { x: 0, y: 0, width: 1280, height: 560 } });
});



test('H5 blocs Résumé et Détails (une colonne, NG2) : bloc Résumé (Nom, Nom court, SIREN, SIRET, Agence(s), Contacts, IBAN) et bloc Détails (Nombre de factures, Dernière facture) ; mêmes lignes qu’avant, plus « Nom court » (062)', async ({ page }) => {
  await demarrer(page);
  const libelles = (loc) => loc.locator('.af-fiche-ligne dt').allTextContents();
  expect(await libelles(resume(page))).toEqual(['Nom', 'Nom court', 'SIREN', 'Ce fournisseur vend :', 'SIRET', 'Agence(s)', 'Contacts', 'IBAN']); // N3 : « Contacts » remplace « E-mail » ; 062 : « Nom court » juste après « Nom » ; LF-b : « Ce fournisseur vend : » juste après le SIREN
  expect(await libelles(details(page))).toEqual(['Nombre de factures', 'Dernière facture', 'Dépensé sur 12 mois']); // la dépense était dans la légende du cadre de négociation
  const r = await resume(page).boundingBox();
  const dt = await details(page).boundingBox();
  const n = await bloc(page, 'carte-negociations').boundingBox();
  expect(n.y).toBeGreaterThan(r.y + r.height - 1); // 40-2 (20/12/2026) : Résumé et Détails sont EN HAUT, la carte « Négociations » dessous
  expect(Math.abs(r.y - dt.y)).toBeLessThan(2); // côte à côte, sur une ligne
  expect(dt.x).toBeGreaterThan(r.x + r.width - 1);
  await expect(resume(page)).toHaveAttribute('data-ouvert', '1');
  await expect(details(page)).toHaveAttribute('data-ouvert', '1');
  await capture(page, 'H5-une-colonne', { clip: { x: 0, y: 0, width: 1280, height: 800 } });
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
  await expect(manque.locator('[role="tooltip"]')).toHaveText('Aucun contact saisi : ajoute-le avec « Contacter le fournisseur », dans les négociations de ce fournisseur.');
  await manque.locator('button[data-role="info"]').click();
  await expect(manque.locator('[role="tooltip"]')).toBeVisible();
  await capture(page, 'H9-contacts-manquants', { clip: { x: 0, y: 330, width: 640, height: 470 } });
});






test('40-6 (H14, 20/12/2026) la case « Fournisseur de test » n’existe plus : ni menu « … », ni case, ni entrée ; l’étiquette [TEST] reste sous le titre ; rien ne part à la porte', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await expect(tete(page).locator('[data-badge="test"]')).toHaveCount(1);
  await expect(tete(page).locator('.ff-titre [data-badge="test"]')).toHaveText('[TEST]');
  await expect(fiche(page).locator('[data-role="case-essai"]')).toHaveCount(0);
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(0);
  await expect(page.getByRole('menuitemcheckbox', { name: 'Fournisseur de test' })).toHaveCount(0);
  await expect(fiche(page)).not.toContainText('Fournisseur de test');
  await capture(page, 'H14-plus-de-case-test', { clip: { x: 0, y: 0, width: 1280, height: 330 } });
  expect(await appels(page, '/action/modifier_fournisseur')).toEqual([]);
});

test('40-6c (20/12/2026) Réglages › Mes tests : la liste des fournisseurs de test, « Ne plus le marquer comme test » et un fournisseur à marquer, par la porte existante', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  // La page « Mes tests » demande aussi au serveur la liste de ce qui serait supprimé (modeTestSupprimer) : réponse vide simulée, rien ne part sur le réseau extérieur.
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  await page.route('**/modeTestSupprimer', (route) => (route.request().method() === 'OPTIONS'
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, tests: { apercu: true, rien: true, total: 0, comptes: {}, noms: [], relies: [], nonRestaurables: 0, empreinte: 'VIDE' } } }) })));
  await page.evaluate(() => { location.hash = '#/reglages/tests'; });
  const sec = page.locator('#reglages-fournisseurs-test');
  await expect(sec.locator('h2')).toHaveText('Fournisseurs de test');
  const ligne = sec.locator('[data-role="fournisseurs-test-liste"] li');
  await expect(ligne).toHaveCount(1);
  await expect(ligne).toContainText('Point Q Matériaux');
  await expect(ligne.locator('[data-badge="test"]')).toHaveText('[TEST]');
  await expect(page.locator('[data-role="chargement-tests"]')).toHaveCount(0); // la section générale a bien reçu sa réponse simulée
  await expect(sec.locator('[data-action="marquer-fournisseur-test"]')).toBeDisabled(); // rien de choisi
  await sec.scrollIntoViewIfNeeded();
  await capture(page, '40-6c-reglages-fournisseurs-de-test');
  await ligne.locator('[data-action="retirer-fournisseur-test"]').click();
  await expect.poll(() => appels(page, '/action/modifier_fournisseur')).toEqual([{ id: 'fo1', champs: { essai: false } }]);
});

test('40-6b (H14b, 20/12/2026) titulaire ou non : jamais de bouton « … » dans l’en-tête', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(0); // titulaire : plus de menu
  await page.evaluate(async () => { (await import('./js/modules/achatscommun/essai.js')).retenirCompteEssai({ email: 'autre.compte@exemple.example' }); });
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseurs'; });
  await expect(page.locator('[data-role="fiche"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await expect(tete(page).locator('[data-role="fiche-titre"]')).toBeVisible();
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(0);
});

test('40-1 / 40-2 (H15, 20/12/2026) la carte « Négociations » : SOUS Résumé et Détails, AVANT « Payé en trop », à toute largeur ; une ligne de résumé et le lien « Ouvrir les négociations de ce fournisseur → » ; plus d’étapes ni de gestes dans la fiche', async ({ page }) => {
  await demarrer(page);
  const b = bloc(page, 'carte-negociations');
  await expect(fiche(page).locator('.ff-colonne > section[data-role="carte-negociations"]')).toHaveCount(1);
  await expect(b).toHaveAttribute('data-etat', 'ok');
  await expect(b.locator('.nf-carte-fiche-titre')).toHaveText('Négociations');
  // Ce faux réseau ne sert pas les statuts des hausses : la carte dit ce qu'elle sait (« 2 en cours ») et « Hausses à décider : – ⓘ » (donnée manquante). La ligne complète avec le montant : test « 40-1 » de achatsfournisseurs-negociation-ecran-nouveau.
  await expect(b.locator('[data-role="carte-negociations-phrase"]')).toContainText('2 en cours');
  await expect(b.locator('[data-role="carte-negociations-phrase"] [data-role="donnee-manquante"]')).toHaveCount(1);
  const lienNego = b.locator('[data-role="ouvrir-negociations"]');
  await expect(lienNego).toHaveText('Ouvrir les négociations de ce fournisseur →');
  await expect(lienNego).toHaveAttribute('href', '#/achatsfournisseurs/liste/negociations/fo1');
  // Retirés de la fiche : le cadre complet, ses étapes, « À faire maintenant », « Contacter le fournisseur », les lignes par article, les historiques.
  await expect(fiche(page).locator('[data-role="negociation-fiche"], [data-role="ligne-en-cours"], [data-role="ligne-nouvelle-hausse"], [data-action="contacter-fournisseur"], .nf-etapes')).toHaveCount(0);
  const x = await b.boundingBox();
  const cadre = await fiche(page).boundingBox();
  expect(x.width).toBeGreaterThan(cadre.width * 0.8); // toute la largeur de la fiche
  const r = await resume(page).boundingBox();
  expect(x.y).toBeGreaterThan(r.y + r.height - 1); // sous Résumé et Détails
  expect(x.y + x.height).toBeLessThan((await bloc(page, 'surcout-fiche').boundingBox()).y + 1); // avant « Payé en trop »
  await capture(page, 'H15-carte-negociations');
});

test('H16 « Payé en trop, mois par mois » est SOUS Résumé et Détails, REPLIÉ au départ avec son résumé « · 240 € » (réponse 6)', async ({ page }) => {
  await demarrer(page);
  const b = bloc(page, 'surcout-fiche');
  await expect(fiche(page).locator('.ff-colonne > section[data-role="surcout-fiche"]')).toHaveCount(1);
  const r = await resume(page).boundingBox();
  expect((await b.boundingBox()).y).toBeGreaterThan(r.y + r.height - 1); // NG2 : après Résumé et Détails
  await expect(b).toHaveAttribute('data-ouvert', '0');
  await expect(b.locator('[data-role="bloc-resume"]')).toHaveText(/·\s*240\s*€/);
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b).toHaveAttribute('data-ouvert', '1');
  await expect(b.locator('[data-role="graphique"][data-pret="1"]')).toBeVisible();
  await capture(page, 'H16-paye-en-trop-deplie');
});

test('H17 (40-3) cas vide et donnée manquante : les blocs restent visibles et disent pourquoi (« Aucun article… », « – ⓘ ») ; rien ne disparaît', async ({ page }) => {
  await demarrer(page, { negociation: NEGOCIATION_VIDE, surcout: null });
  await expect(bloc(page, 'carte-negociations').locator('[data-role="carte-negociations-phrase"]')).toContainText('Aucune négociation en cours'); // 40-3 (20/12/2026) : la carte reste et le dit
  await expect(bloc(page, 'carte-negociations').locator('[data-role="ouvrir-negociations"]')).toBeVisible();
  const surcout = bloc(page, 'surcout-fiche');
  await expect(surcout).toBeVisible();
  await expect(surcout.locator('[data-role="bloc-resume"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(resume(page).locator('[data-ligne="contacts"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(resume(page).locator('[data-ligne]')).toHaveCount(8); // 062 : six lignes d'avant + « Nom court » ; LF-b : + « Ce fournisseur vend : »
  await expect(resume(page).locator('[data-ligne="vend"] [data-role="donnee-manquante"]')).toHaveCount(1); // LF-b : non renseigné, « – ⓘ » (rien ne disparaît)
  // 062 : sans nom court, la ligne reste visible avec « – ⓘ » (la bulle dit pourquoi)
  const nomCourt = resume(page).locator('.af-fiche-ligne', { has: page.locator('dt', { hasText: /^Nom court$/ }) });
  await expect(nomCourt).toHaveCount(1);
  await expect(nomCourt.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await capture(page, 'H17-cas-vide');
});

test('R1 à R6 en un coup d’œil : chaque réponse de Jérôme est dans la fiche (pastille, + Ajouter, blocs) ; R5 et R6 remplacées par les décisions du 20/12/2026', async ({ page }) => {
  await demarrer(page, {}, { essai: true });
  await expect(tete(page).locator('.ff-avatar')).toHaveClass(/avatar-organisation/); // R1
  await expect(resume(page).locator('[data-action="ajouter-agence"]')).toHaveText('Ajouter'); // R2
  await expect(tete(page).locator('[data-action="saisir-iban"], [data-action="verifier-iban"], [data-action="iban-change"]')).toHaveCount(0); // R3 : plus aucun geste IBAN
  await expect(bloc(page, 'historique-iban-bloc')).toHaveCount(0); // R4
  await expect(tete(page).locator('[data-action="menu-fiche"]')).toHaveCount(0); // R5 remplacée le 20/12/2026 : plus de case « Fournisseur de test » ni de menu « … »
  await expect(bloc(page, 'carte-negociations').locator('[data-role="ouvrir-negociations"]')).toBeVisible(); // R6 remplacée le 20/12/2026 : la carte « Négociations » et son lien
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
  const negMessage = bloc(page, 'carte-negociations').locator('[data-role="negociation-erreur"]');
  await expect(bloc(page, 'carte-negociations')).toHaveAttribute('data-etat', 'echec');
  await expect(bloc(page, 'carte-negociations').locator('[data-role="ouvrir-negociations"]')).toBeVisible(); // le lien reste, même en erreur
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
  await expect(bloc(page, 'carte-negociations').locator('[data-action="reessayer-negociation"]')).toBeVisible();
  await bloc(page, 'carte-negociations').locator('[data-role="negociation-erreur"]').scrollIntoViewIfNeeded();
  await capture(page, 'N1-erreur-de-lecture-rouge');
});

test('N2 pas assez de données (le serveur répond, mais rien à calculer) : message NEUTRE, texte secondaire, jamais rouge ni role alert, aucun « n’a pas pu être lu »', async ({ page }) => {
  await demarrer(page, { surcout: { fournisseurs: [], mois: [] }, negociation: NEGOCIATION_VIDE });
  const b = bloc(page, 'surcout-fiche');
  await expect(b).toHaveAttribute('data-etat', 'ok');
  await expect(b.locator('.cs-erreur')).toHaveCount(0);
  await expect(b.locator('[role="alert"]')).toHaveCount(0);
  await expect(bloc(page, 'carte-negociations').locator('.cs-erreur')).toHaveCount(0);
  await expect(b).not.toContainText('n’a pas pu être lu');
  await b.locator('[data-action="basculer-bloc"]').click();
  await expect(b.locator('[data-role="surcout-phrase"], [data-role="donnee-manquante"]').first()).toBeVisible(); // la ligne reste et dit pourquoi (« – ⓘ » ou la phrase)
  await capture(page, 'N2-pas-assez-de-donnees-neutre');
});

for (const theme of ['sombre', 'clair']) {
  test(`T mode ${theme} : la fiche complète se lit (titre, libellés, valeurs, boutons, blocs) sur le fond du thème`, async ({ page }) => {
    await demarrer(page, {}, { theme });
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

test('E fiche étroite (volet de Factures) : toujours une colonne, Résumé et Détails l’un sous l’autre, « Payé en trop » dessous, rien ne déborde', async ({ page }) => {
  await demarrer(page);
  await page.locator('.onglet-fournisseur-fiche').evaluate((e) => { e.style.width = '420px'; });
  const n = await bloc(page, 'carte-negociations').boundingBox();
  const r = await resume(page).boundingBox();
  const dt = await details(page).boundingBox();
  const p = await bloc(page, 'surcout-fiche').boundingBox();
  expect(Math.round(dt.x)).toBe(Math.round(r.x)); // étroit : Résumé et Détails l'un sous l'autre
  expect(dt.y).toBeGreaterThan(r.y + r.height - 2);
  // A10 (22/12/2026) : le bloc « Réglages de l’IA » juste sous Détails, puis la carte « Négociations » (20/12/2026).
  const ia = await page.locator('section[data-role="reglages-ia-fournisseur"]').boundingBox();
  expect(ia.y).toBeGreaterThan(dt.y + dt.height - 2);
  expect(n.y).toBeGreaterThan(ia.y + ia.height - 2);
  expect(p.y).toBeGreaterThan(n.y + n.height - 2);
  expect(Math.round(ia.y - (dt.y + dt.height))).toBe(30); // l'espace commun des blocs (jeton --espace-blocs), pas un double
  expect(Math.round(n.y - (ia.y + ia.height))).toBe(30);
  expect(Math.round(dt.y - (r.y + r.height))).toBe(30);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  const cadre = await fiche(page).boundingBox();
  for (const loc of [tete(page).locator('.ff-titre'), resume(page), details(page), bloc(page, 'carte-negociations')]) expect(dedans(await loc.boundingBox(), cadre)).toBe(true);
  await capture(page, 'E-fiche-etroite', { fullPage: true });
});
