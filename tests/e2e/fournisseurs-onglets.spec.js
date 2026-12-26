// PR « Fournisseurs sur les onglets à deux niveaux » (rang 1 sur 4, 05/12/2026) : un clic sur une ligne de la liste Fournisseurs (ou sur le nom) ouvre l'onglet du fournisseur (le même que depuis
// Factures ou Négociations : une seule clé par fournisseur), avec la fiche harmonisée dans le sous-onglet « Fiche fournisseur ». Un test par critère (le nom commence par son numéro P1 à P9),
// ordinateur seulement, UNE capture par critère dans captures/fournisseurs-onglets/. Faux réseau : celui de Factures (_faux-reseau-factures-onglets.js) + la liste des fournisseurs lue ici.
// Les noms sont inventés (« Point Q Matériaux ») ; aucun prénom, aucune vraie donnée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, cocherFiltre, retenirResumeEtDetailsOuverts, cliquerStylo, montrerEntree } from './outils.js';
import { FICHE, poserFauxReseau, SIREN_PP } from './_faux-reseau-factures-onglets.js';

const DOSSIER = fileURLToPath(new URL('./captures/fournisseurs-onglets/', import.meta.url));
const capture = (page, nom, options = {}) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', ...options });

const BARRE = '[data-role="barre-postes"]';
const SOUS = '[data-role="barre-sous-postes"]';
const onglets = (page) => page.locator(`${BARRE} [role="tab"]`);
const noms = (page) => onglets(page).evaluateAll((els) => els.map((e) => e.textContent.trim()));
const actif = (page) => page.locator(`${BARRE} [role="tab"][aria-selected="true"]`);
const sousNoms = (page) => page.locator(`${SOUS} [role="tab"]:visible`).evaluateAll((els) => els.map((e) => (e.querySelector('.sous-poste-texte') ?? e).textContent.trim()));
const entree = (page, chemin) => page.locator(`.menu a.menu-entree[data-chemin="${chemin}"]`);
const hash = (page) => page.evaluate(() => location.hash);
const ligneListe = (page, id) => page.locator(`tr.ligne-liste[data-cle^="${id}"]`).first();
const nomBouton = (page, id) => page.locator(`tr.ligne-liste [data-action="ouvrir-fiche"][data-fournisseur="${id}"]`);
const lecturesListe = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures' && a.liste === true).length);

const FOURNISSEUR = 'Point Q Matériaux';
const TITRE_FOURNISSEUR = 'Point Q Maté…';
const IBAN_A = 'FR7830004000010000012345678'; // confirmé (faux réseau)
const IBAN_B = 'FR4810278000010002000000001'; // pas confirmé : « à vérifier », bouton « J'ai vérifié / J'ai appelé » sur la ligne

/** La liste Fournisseurs lue (vue `fournisseurs_a_verifier`) : Point Q Matériaux (deux IBAN, donc « + 1 autre » et un IBAN à vérifier) et Aciers Exemple (un IBAN, sans fiche dans la table). */
const LIGNES_LISTE = (siren) => [
  { fournisseur_id: 'fo1', siren, nom: FOURNISSEUR, iban: IBAN_A, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
  { fournisseur_id: 'fo1', siren, nom: FOURNISSEUR, iban: IBAN_B, nb_factures: 2, derniere_facture_le: '2026-11-21T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'a1', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
  { fournisseur_id: 'fo2', siren: '900000001', nom: 'Aciers Exemple', iban: 'FR7612345678901234567890185', nb_factures: 1, derniere_facture_le: '2026-11-18T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'a12', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
];

/** Connecte Jérôme sur l'Accueil avec le faux réseau de Factures + la liste des fournisseurs. `ancienne` : le crochet des émulateurs qui rejoue l'ancienne fiche dans la page (P7). */
async function demarrer(page, { ancienne = false, route } = {}) {
  await retenirResumeEtDetailsOuverts(page); // NG2 : Résumé et Détails de la fiche fournisseur sont repliés au départ
  await page.setViewportSize({ width: 1280, height: 800 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript(({ lignes, ancienne: a }) => {
    if (a) window.__fournisseursAncienne = true;
    window.__lignesListe = lignes;
    const f = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init) => {
      const u = new URL(url);
      // La liste et la fiche lisent les mêmes colonnes (F2, 26/12/2026) : la liste est la lecture faite depuis son adresse.
      if (u.pathname === '/rest/v1/factures' && (u.searchParams.get('select') ?? '') === 'id,fournisseur_siren,iban_normalise,statut,date_facture,created_at,etablissement_id' && location.hash.startsWith('#/achatsfournisseurs')) {
        window.__appels.push({ chemin: u.pathname, methode: init?.method ?? 'GET', liste: true });
        const fs = window.__lignesListe.flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: 'a_valider', date_facture: l.derniere_facture_le.slice(0, 10), created_at: l.derniere_facture_le })));
        return new Response(JSON.stringify(fs), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${fs.length - 1}/${fs.length}` } });
      }
      if (u.pathname === '/rest/v1/fournisseurs' && (u.searchParams.get('select') ?? '') === 'id,siren,nom') { // la liste : Aciers Exemple a sa fiche (les IBAN se lisent sur les factures, par SIREN)
        const r = await f(url, init); const l = await r.clone().json();
        if (!l.some((x) => x.id === 'fo2')) l.push({ id: 'fo2', siren: '900000001', nom: 'Aciers Exemple' });
        return new Response(JSON.stringify(l), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${l.length - 1}/${l.length}` } });
      }
      return f(url, init);
    };
  }, { lignes: LIGNES_LISTE(SIREN_PP), ancienne });
  await connecter(page, undefined, route ? { route } : undefined);
}
async function versLaListe(page) {
  const lien = entree(page, 'achatsfournisseurs/liste');
  const href = await lien.getAttribute('href');
  await montrerEntree(page, 'achatsfournisseurs/liste');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
}
async function versFactures(page) {
  const lien = entree(page, 'achatsfactures/liste/a-examiner');
  const href = await lien.getAttribute('href');
  await montrerEntree(page, 'achatsfactures/liste/a-examiner');
  await lien.click();
  await expect.poll(() => hash(page)).toBe(href); // le menu = une page : aucun onglet (06/12/2026)
  await expect(actif(page)).toHaveCount(0);
  await expect(page.locator('tbody tr[data-facture]').first()).toBeVisible();
}
// La liste n'a plus d'onglet (le menu = une page, 06/12/2026) : on y revient par le menu, son état est gardé dans la mémoire de page.
const ongletListe = (page) => entree(page, 'achatsfournisseurs/liste');
async function attendreFiche(page) {
  await expect(actif(page)).toHaveText(TITRE_FOURNISSEUR);
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"] [data-role="fiche"]')).toBeVisible();
}
/** Cadre étroit : la barre d'onglets et le haut de la fiche (la page entière de la coque est inutile). */
const zoneHaute = async (page) => ({ x: 0, y: 0, width: 1280, height: 520 });
const capturerHaut = async (page, nom) => capture(page, nom, { clip: await zoneHaute(page) });

test('P1 clic sur une ligne ouvre l’onglet du fournisseur avec sa fiche', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ligneListe(page, 'fo1').locator('td').nth(3).click(); // la case « Factures » : jamais un bouton ni un lien
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await expect(actif(page)).toHaveAttribute('title', FOURNISSEUR);
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur']);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1');
  const fiche = page.locator('[data-role="onglet-fournisseur-fiche"]');
  await expect(fiche.locator('[data-role="fiche-titre"]')).toContainText(FOURNISSEUR);
  await expect(fiche.locator('[data-action="modifier-fiche"]')).toHaveCount(0); // 20/12/2026 : plus de gros bouton « Modifier » (stylos)
  await expect(fiche).toContainText('Résumé');
  await expect(fiche).toContainText('Détails');
  await expect(fiche.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]')).toHaveText('Ouvrir les négociations de ce fournisseur →'); // 20/12/2026 : la carte « Négociations »
  await expect(fiche).toContainText('Coût de la hausse');
  await expect(page.locator('.page-fournisseurs')).toHaveCount(0); // la liste n'est plus montée derrière
  await capturerHaut(page, 'P1-onglet-fournisseur-ouvert-ordinateur');
});

test('P2 le nom et Entrée ouvrent l’onglet ; les boutons de la ligne gardent leur geste', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  // « + 1 autre » : déplie les IBAN, n'ouvre rien
  await ligneListe(page, 'fo1').locator('[data-action="autres-iban"]').click();
  await expect(page.locator('tr.ligne-ibans')).toBeVisible();
  expect(await noms(page)).toEqual([]);
  await capture(page, 'P2-nom-ou-bouton-ordinateur', { clip: { x: 0, y: 0, width: 1280, height: 700 } });
  // Entrée sur le bouton du nom : l'onglet
  await nomBouton(page, 'fo1').focus();
  await page.keyboard.press('Enter');
  await attendreFiche(page);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  // un clic sur le nom, depuis la liste
  await montrerEntree(page, 'achatsfournisseurs/liste'); await ongletListe(page).click();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await nomBouton(page, 'fo2').click();
  await expect(actif(page)).toHaveAttribute('title', 'Aciers Exemple');
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR, 'Aciers Exemp…']);
});

test('P3 un seul onglet pour un fournisseur, quel que soit l’écran d’arrivée', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await nomBouton(page, 'fo1').click();
  await attendreFiche(page);
  await versFactures(page);
  await page.locator('tbody tr[data-facture="a1"] td[data-role="date"]').click(); // facture de Point Q Matériaux, reconnu par son SIREN
  await expect(actif(page)).toHaveAttribute('title', FOURNISSEUR);
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]); // pas un second onglet du fournisseur
  expect((await noms(page)).filter((n) => n === TITRE_FOURNISSEUR)).toHaveLength(1);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1/a1');
  await capturerHaut(page, 'P3-un-seul-onglet-ordinateur');
});

test('P4 une facture du fournisseur s’ouvre en sous-onglet à côté de la fiche', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await nomBouton(page, 'fo1').click();
  await attendreFiche(page);
  await versFactures(page);
  await page.locator('tbody tr[data-facture="a1"] td[data-role="date"]').click();
  await expect(page.locator('[data-action="rejeter"]')).toBeVisible();
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur', 'FA-2026-0412']);
  await capturerHaut(page, 'P4-sous-onglet-facture-ordinateur');
  await page.locator(`${SOUS} [data-role="fermer-sous-poste"]`).click(); // la croix ramène à la fiche
  await attendreFiche(page);
  expect(await sousNoms(page)).toEqual(['Fiche fournisseur']);
});

test('P5 retour sur la liste : recherche, filtre « Fournisseur », « + N autres » déplié et position gardés ; données relues', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await page.getByLabel('Rechercher un fournisseur').fill('Point');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Point Q Matériaux' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1); // seule la ligne de Point Q Matériaux reste
  await expect(nomBouton(page, 'fo2')).toHaveCount(0);
  await ligneListe(page, 'fo1').locator('[data-action="autres-iban"]').click(); // « + 1 autre » déplié
  await expect(page.locator('tr.ligne-ibans')).toBeVisible();
  const lectures = await lecturesListe(page);
  await nomBouton(page, 'fo1').first().click();
  await attendreFiche(page);
  await montrerEntree(page, 'achatsfournisseurs/liste'); await ongletListe(page).click();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await expect(page.getByLabel('Rechercher un fournisseur')).toHaveValue('Point'); // la recherche est gardée
  await expect(page.locator('.pastille-filtre')).toContainText('Point Q Matériaux'); // le filtre « Fournisseur » aussi
  await expect(nomBouton(page, 'fo2')).toHaveCount(0);
  await expect(page.locator('tr.ligne-ibans')).toBeVisible(); // « + 1 autre » reste déplié
  expect(await lecturesListe(page)).toBeGreaterThan(lectures); // les données sont relues
  await capturerHaut(page, 'P5-retour-liste-ordinateur');
});

test('P6 l’ancienne adresse d’une fiche ouvre l’onglet ; une adresse inconnue : fiche introuvable dans l’onglet, la liste reste là', async ({ page }) => {
  await demarrer(page, { route: 'achatsfournisseurs/liste/fo1' });
  await attendreFiche(page);
  expect(await hash(page)).toBe('#/achatsfactures/fournisseur/fo1');
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]); // la liste d'abord (route de départ), puis l'onglet du fournisseur
  await capturerHaut(page, 'P6-ancienne-adresse-ordinateur');
  // inconnue : l'onglet s'ouvre, sa fiche dit qu'elle est introuvable (cas « fournisseur supprimé entre-temps ») ; la barre garde l'onglet
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/inconnu'; });
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"]')).toContainText('Cette fiche est introuvable');
  await expect(actif(page)).toHaveText('Fournisseur');
  await versLaListe(page); // la liste, elle, marche
});

test('P6 (suite) adresse ouverte à froid : l’entrée « Fournisseurs » du menu n’est pas piégée (clic = la liste) et la croix de l’onglet du fournisseur le ferme vraiment', async ({ page }) => {
  await demarrer(page, { route: 'achatsfournisseurs/liste/fo1' });
  await attendreFiche(page);
  await montrerEntree(page, 'achatsfournisseurs/liste'); await ongletListe(page).click();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); // la liste, pas une redirection vers le fournisseur
  expect(await hash(page)).toBe('#/achatsfournisseurs/liste');
  expect(await noms(page)).toEqual([TITRE_FOURNISSEUR]);
  await onglets(page).filter({ hasText: TITRE_FOURNISSEUR }).click();
  await attendreFiche(page);
  await page.locator(`${BARRE} [data-role="fermer-poste"][aria-label="Fermer l’onglet ${FOURNISSEUR}"]`).click();
  await expect(actif(page)).toHaveCount(0); // plus d'onglet : la dernière page affichée (la liste)
  expect(await hash(page)).toBe('#/achatsfournisseurs/liste');
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(await noms(page)).toEqual([]); // fermé pour de bon : il ne se rouvre pas
});

test('P7 sans coque d’onglets, la fiche s’ouvre dans la page comme avant', async ({ page }) => {
  await demarrer(page, { ancienne: true });
  await versLaListe(page);
  await nomBouton(page, 'fo1').first().click();
  await expect(page.locator('[data-role="fiche-fournisseur"]')).toBeVisible();
  await expect(page.locator('[data-action="retour-liste"]')).toBeVisible();
  expect(await hash(page)).toBe('#/achatsfournisseurs/liste/fo1');
  expect(await noms(page)).toEqual([]); // aucun onglet de fournisseur
  await capturerHaut(page, 'P7-repli-ordinateur');
  await page.locator('[data-action="retour-liste"]').click();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
});

test('P8 les gestes de la fiche marchent dans l’onglet', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await nomBouton(page, 'fo1').first().click();
  await attendreFiche(page);
  const fiche = page.locator('[data-role="onglet-fournisseur-fiche"]');
  await expect(fiche.locator('[data-action="modifier-champ"][data-champ="nom"]')).toBeEnabled(); // 20/12/2026 : un stylo par champ
  await expect(fiche.locator('[data-action="modifier-agence"]').first()).toBeVisible();
  await expect(fiche.locator('[data-action="ajouter-agence"]')).toBeVisible();
  await expect(fiche.locator('[data-action="iban-change"]')).toHaveCount(0); // plus de geste IBAN (12/12/2026)
  await expect(fiche.locator('[data-action="menu-fiche"]')).toHaveCount(0); // 20/12/2026 : plus de menu « … » ni de case « Fournisseur de test »
  await expect(page.locator('[data-action="case-essai"]')).toHaveCount(0);
  await cliquerStylo(fiche, 'nom');
  await expect(fiche.locator('input').first()).toBeVisible(); // la fiche passe en saisie
  await fiche.locator('[data-champ="nom"]').fill('Point Q Matériaux Sud');
  await capturerHaut(page, 'P8-gestes-fiche-ordinateur');
  await fiche.locator('[data-action="enregistrer-fiche"]').click(); // un geste qui écrit : l'action de la porte part, la fiche montre le nouveau nom
  await expect(page.locator('.toast').filter({ hasText: 'Fournisseur enregistré' })).toBeVisible();
  await expect(fiche.locator('[data-role="fiche-titre"]')).toContainText('Point Q Matériaux Sud');
  await expect(page.locator('[data-role="onglet-fournisseur-fiche"] [data-mode="lecture"]')).toBeVisible();
  await capturerHaut(page, 'P8-gestes-fiche-ordinateur');
});

test('P9 lisible en sombre et en clair', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await nomBouton(page, 'fo1').first().click();
  await attendreFiche(page);
  // Le vrai thème de l'appli (attribut data-theme), pas la préférence du navigateur.
  const theme = (nom) => page.evaluate((t) => { document.documentElement.dataset.theme = t; }, nom);
  const titre = page.locator('[data-role="onglet-fournisseur-fiche"] [data-role="fiche-titre"]');
  const fonds = [];
  for (const nom of ['sombre', 'clair']) {
    await theme(nom);
    await expect(page.locator('html')).toHaveAttribute('data-theme', nom);
    await expect(titre).toBeVisible();
    fonds.push(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
    await capturerHaut(page, `P9-${nom}-ordinateur`);
  }
  expect(fonds[0]).not.toBe(fonds[1]); // les deux thèmes sont bien différents
});

// Menu de gauche allumé sur la chose parente (décision de Jérôme du 06/12/2026, Q4).
test('M1 l’onglet d’un fournisseur allume « Fournisseurs » au menu ; au changement d’onglet, l’entrée suit l’onglet actif', async ({ page }) => {
  await demarrer(page);
  await versLaListe(page);
  await ligneListe(page, 'fo1').locator('td').nth(3).click();
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfactures/liste')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
  await page.locator('.menu a.menu-entree[data-chemin="achatsfournisseurs/liste"]').scrollIntoViewIfNeeded();
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  await page.waitForTimeout(800); // la barre latérale s'anime : on photographie la mise en page finie
  await entree(page, 'achatsfournisseurs/liste').scrollIntoViewIfNeeded();
  await capture(page, 'M1-menu-allume-fournisseur-ordinateur', { clip: { x: 0, y: 0, width: 900, height: 800 } });
  // une autre page de la même famille (Factures en cours) : Fournisseurs s'éteint ; on revient au fournisseur par son onglet : il se rallume
  await montrerEntree(page, 'achatsfactures/liste/a-examiner'); await entree(page, 'achatsfactures/liste/a-examiner').click();
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
  await onglets(page).filter({ hasText: TITRE_FOURNISSEUR }).click();
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  // retour du navigateur : l'entrée allumée suit (Factures en cours, puis de nouveau le fournisseur)
  await page.goBack();
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
  await page.goForward();
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
});

// Décision de Jérôme du 20/12/2026 (elle remplace celle du 07/12) : le menu montre toujours l'écran où l'on est vraiment, jamais celui d'où l'on vient.
test('M6 (41-1, 41-2) une fiche fournisseur ouverte depuis Factures allume « Fournisseurs » ; une facture ouverte dans son onglet allume « Factures » ; le menu suit en changeant d’onglet puis en revenant', async ({ page }) => {
  await demarrer(page);
  await versFactures(page);
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfactures/liste/a-examiner')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
  await capture(page, 'M6-menu-montre-fournisseurs', { clip: { x: 0, y: 0, width: 900, height: 800 } });
  // 41-2 : une FACTURE ouverte dans l'onglet du fournisseur est l'écran « Factures » ; retour à la fiche : de nouveau « Fournisseurs »
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1/a1'; });
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Afficher le menu' }).click();
  await page.waitForTimeout(800);
  await entree(page, 'achatsfactures/liste').scrollIntoViewIfNeeded();
  await capture(page, 'M6-facture-ouverte-montre-factures', { clip: { x: 0, y: 0, width: 900, height: 800 } });
  await page.evaluate(() => { location.hash = '#/achatsfactures/fournisseur/fo1'; });
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  await montrerEntree(page, 'achatsfactures/liste/a-examiner'); await entree(page, 'achatsfactures/liste/a-examiner').click(); // une autre page : le menu la suit
  await expect(entree(page, 'achatsfactures/liste/a-examiner')).toHaveAttribute('aria-current', 'page');
  await onglets(page).filter({ hasText: TITRE_FOURNISSEUR }).click(); // retour par l'onglet : de nouveau « Fournisseurs »
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
});

test('M7 une fiche fournisseur ouverte à froid (adresse directe, sans origine) allume « Fournisseurs » (repli)', async ({ page }) => {
  await demarrer(page, { route: 'achatsfactures/fournisseur/fo1' });
  await attendreFiche(page);
  await expect(entree(page, 'achatsfournisseurs/liste')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.menu a.menu-entree[aria-current="page"]')).toHaveCount(1);
});

test('M5 sans onglet de chose (liste des factures, puis une facture seule ouverte dans la page Examiner) : le menu s’allume comme avant', async ({ page }) => {
  await demarrer(page);
  await versFactures(page);
  await expect(entree(page, 'achatsfactures/liste/a-examiner')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; }); // une facture seule, hors onglet de fournisseur : « Factures » comme avant
  await expect(page.locator('[data-role="examiner-grille"]')).toBeVisible();
  await expect(entree(page, 'achatsfactures/liste')).toHaveAttribute('aria-current', 'page');
  await expect(entree(page, 'achatsfournisseurs/liste')).not.toHaveAttribute('aria-current', 'page');
});
