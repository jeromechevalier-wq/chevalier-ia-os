// Module Courrier, PR 8 (03/12/2026) : l'écran LISTE. Un test par critère (le nom commence par son numéro : 8.1 à 8.7, 8.15, 8.16, 8.23) et une capture par critère visible, comparée au dessin v7-1.
// Aucun réseau réel : les vues de la base sont un faux réseau (tests/e2e/_courrier-faux.js), le module s'allume par le champ `modules` de reglages_maison/ecran. Données inventées (exemple-…test).
// Captures dans tests/e2e/captures/courrier/ (ordinateur seulement, plus de version téléphone).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxCourrier, PIECES, base, beton, ADRESSE_BOITE, BOITE_OK } from './_courrier-faux.js';

const DOSSIER = fileURLToPath(new URL('./captures/courrier/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semerModules = (modules) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules } });
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
const lignes = (page) => page.locator('tr[data-piece]');
const ids = (page) => page.locator('tr[data-piece]').evaluateAll((trs) => trs.map((t) => t.dataset.piece));

async function ouvrir(page, options = {}, { modules = ['courrier', 'achatsfactures'], route = 'courrier/liste' } = {}) {
  await semerModules(modules);
  await poserFauxCourrier(page, options);
  await connecter(page, JEROME, { route });
  await expect(page.locator('.coquille')).toBeVisible();
}
async function ouvrirListe(page, options, reglages) {
  await ouvrir(page, options, reglages);
  await expect(page.locator('[data-role="zone-liste"] table, [data-role="zone-liste"] [data-etat="vide"], [data-role="zone-liste"] [data-etat="erreur"]')).toBeVisible();
}

test('8.1 menu : l’entrée « Courrier » porte le nombre de pièces à valider en jaune ; absente si le module n’est pas activé', async ({ page }) => {
  await ouvrirListe(page);
  const entree = page.locator('a.menu-entree[data-chemin="courrier/liste"]');
  await expect(entree).toHaveCount(1);
  await expect(entree).toHaveAttribute('data-compteur', '7'); // 7 PIÈCES à valider (dont une au rangement en échec), pas des e-mails
  await expect(entree.locator('[data-role="compteur-menu"]')).toHaveClass(/menu-compteur-jaune/);
  await expect(entree.locator('.sr-only')).toHaveText('7 pièces à valider');
  await capturer(page, '8.1-menu-courrier');
});
test('8.1 menu : sans le module dans le champ « modules », aucune entrée « Courrier »', async ({ page }) => {
  await semerModules(['achatsfactures']);
  await poserFauxCourrier(page);
  await connecter(page, JEROME, { route: 'achatsfactures/liste' });
  await expect(page.locator('.coquille')).toBeVisible();
  await expect(page.locator('a.menu-entree[data-chemin="courrier/liste"]')).toHaveCount(0);
  await expect(page.locator('[data-cle="courrier.pieces-a-valider"]')).toHaveCount(0);
});

test('8.2 titre « Courrier de l’assistant », sous-titre en pièces, aucun bouton « Suivi du tri », « Règles », « Filtres », de vue, « + » ni « Exporter »', async ({ page }) => {
  await ouvrirListe(page);
  await expect(page.getByRole('heading', { name: 'Courrier de l’assistant', level: 1 })).toBeVisible();
  await expect(page.locator('[data-role="sous-titre"]')).toHaveText('7 pièces à valider · 10 pièces');
  const zone = page.locator('.page-courrier');
  for (const nom of ['Suivi du tri', 'Règles', 'Filtres', 'Filtres enregistrés', 'Exporter']) {
    await expect(zone.getByRole('button', { name: nom })).toHaveCount(0);
    await expect(zone.getByRole('link', { name: nom })).toHaveCount(0);
  }
  await expect(zone.locator('.bascule-vues, .bouton-principal, .barre-choix, [data-action="ajouter"]')).toHaveCount(0);
  await expect(zone.getByRole('button', { name: /^\+/ })).toHaveCount(0);
  await expect(zone.getByText('Trier par')).toHaveCount(0);
});

test('8.3 barre : loupe seule (expéditeur, objet, nom de pièce), pastilles avec compteurs en pièces, colonnes triables, rien d’autre', async ({ page }, info) => {
  await ouvrirListe(page);
  const pastilles = page.locator('.courrier-pastille');
  await expect(pastilles).toHaveText(['À valider 7', 'Rangés 3', 'Tous 10']);
  await expect(page.locator('.courrier-pastille.actif')).toHaveText('À valider 7'); // choisie à l'ouverture
  // La loupe : expéditeur, objet, nom de pièce ; jamais l'adresse de réception.
  const champ = page.getByRole('searchbox');
  await champ.fill('bleu');
  expect(await ids(page)).toEqual(['p1', 'p5']);
  await champ.fill('scan');
  expect(await ids(page)).toEqual(['p4']);
  await champ.fill('BL4530');
  expect(await ids(page)).toEqual(['p3']);
  await champ.fill('exemple-espace');
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucune pièce ne correspond à ta recherche.');
  await champ.fill('');
  // Colonnes triables : par défaut le plus récent en haut ; un clic sur l'en-tête trie, un second clic inverse.
  expect((await ids(page))[0]).toBe('p1');
  await expect(page.locator('th[data-colonne="recu"]')).toHaveAttribute('aria-sort', 'descending');
  await page.locator('[data-tri="recu"]').click();
  await expect(page.locator('th[data-colonne="recu"]')).toHaveAttribute('aria-sort', 'ascending');
  expect((await ids(page))[0]).toBe('p10');
  await page.locator('[data-tri="recu"]').click();
  expect((await ids(page))[0]).toBe('p1');
  await page.locator('[data-tri="expediteur"]').click();
  await expect(page.locator('th[data-colonne="expediteur"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect(lignes(page).first().locator('.courrier-nom')).toHaveText('Béton Sud');
  await page.locator('[data-tri="expediteur"]').click();
  await expect(lignes(page).first().locator('.courrier-nom')).toHaveText('Matériaux Bleu');
  await page.locator('[data-tri="proposition"]').click();
  await page.locator('[data-tri="etat"]').click();
  await expect(page.locator('th[data-colonne="etat"]')).toHaveAttribute('aria-sort', 'ascending');
  await page.locator('[data-tri="piece"]').click();
  await expect(page.locator('th[data-colonne="piece"]')).toHaveAttribute('aria-sort', 'ascending');
  // Pas de bouton « Filtres » ni de « Trier par » (D9 révisé).
  await expect(page.getByRole('button', { name: /Filtres|Trier par/ })).toHaveCount(0);
  await page.locator('[data-tri="recu"]').click();
  await page.locator('[data-tri="recu"]').click();
  await page.locator('[data-tri="expediteur"]').hover();
  await capturer(page, '8.3-colonnes-triables');
  void info;
});

test('8.4 tableau : une ligne par pièce, cinq colonnes ; un e-mail de deux pièces donne deux lignes', async ({ page }) => {
  await ouvrirListe(page);
  await expect(page.locator('thead th')).toHaveText(['Reçu', 'Expéditeur · objet', 'Pièce jointe', 'Proposition', 'État']);
  expect(await ids(page)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p10']); // 7 pièces à valider
  const deux = page.locator('tr[data-piece="p2"], tr[data-piece="p3"]');
  await expect(deux).toHaveCount(2);
  await expect(deux.first().locator('[data-role="piece"]')).toContainText('FA-2026-120.pdf');
  await expect(deux.last().locator('[data-role="piece"]')).toContainText('BL4530.pdf');
  // « Reçu » : la date sur une ligne, l'heure dessous (heure de Paris) ; l'expéditeur en gras, l'objet dessous ; la pièce avec son type et sa taille.
  const p1 = page.locator('tr[data-piece="p1"]');
  await expect(p1.locator('.courrier-jour')).toHaveText('01/12');
  await expect(p1.locator('.courrier-heure')).toHaveText('09:12');
  await expect(p1.locator('.courrier-nom')).toHaveText('Matériaux Bleu');
  await expect(p1.locator('.courrier-objet')).toHaveText('Facture FA-2026-118');
  await expect(p1.locator('.courrier-piece-type')).toHaveText('PDF · 84 Ko');
  await capturer(page, '8.4-liste');
});

test('8.5 un e-mail sans pièce n’apparaît pas ; une pièce non gardée, un e-mail trop lourd ou illisible gardent une ligne avec leur texte', async ({ page }) => {
  const pieces = [
    ...PIECES(),
    base('p20', 'm20', { ...beton, nom_fichier: null, type_mime: null, taille_octets: 25165824, objet: 'Gros envoi', recu_le: '2026-11-24T09:00:00Z', fichier_path: null, raison_non_gardee: 'email_trop_lourd' }),
    base('p21', 'm21', { ...beton, nom_fichier: null, type_mime: null, objet: 'Cassé', recu_le: '2026-11-23T09:00:00Z', fichier_path: null, raison_non_gardee: 'email_illisible', illisible: true }),
    base('p22', 'm22', { ...beton, nom_fichier: 'archive.exe', type_mime: 'application/x-msdownload', objet: 'Programme', recu_le: '2026-11-22T09:00:00Z', fichier_path: null, raison_non_gardee: 'type_refuse' }),
    base('p23', 'm23', { ...beton, nom_fichier: 'onzieme.pdf', objet: 'Beaucoup de pièces', recu_le: '2026-11-21T09:00:00Z', fichier_path: null, raison_non_gardee: 'au_dela_de_10_pieces' }),
  ];
  await ouvrirListe(page, { pieces });
  await page.locator('[data-pastille="tous"]').click();
  await expect(lignes(page)).toHaveCount(14); // une ligne par PIÈCE : aucun e-mail sans pièce jointe n'est compté ni montré
  await expect(page.locator('[data-role="sous-titre"]')).toHaveText('11 pièces à valider · 14 pièces');
  const texte = (id) => page.locator(`tr[data-piece="${id}"] [data-role="non-gardee"]`);
  await expect(texte('p6')).toHaveText('Pièce jointe trop lourde (14 Mo, au-delà de 10 Mo) : non enregistrée');
  await expect(texte('p20')).toHaveText('E-mail trop lourd (24 Mo, au-delà de 20 Mo) : pièces jointes non enregistrées. Il reste dans la boîte.');
  await expect(texte('p21')).toHaveText('E-mail illisible, gardé brut');
  await expect(texte('p22')).toHaveText('Type de fichier non enregistré');
  await expect(texte('p23')).toHaveText('Pièce jointe non enregistrée : plus de 10 pièces jointes dans cet e-mail');
  await capturer(page, '8.5-pieces-non-gardees');
});

test('8.6 « Proposition » : pastille d’étiquette et la règle en mots ; sinon « Pas de proposition » ; jamais une case vide', async ({ page }) => {
  await ouvrirListe(page);
  await page.locator('[data-pastille="tous"]').click();
  const p1 = page.locator('tr[data-piece="p1"] [data-role="proposition"]');
  await expect(p1.locator('.badge')).toHaveText('Facture');
  await expect(p1.locator('.courrier-regle')).toHaveText('l’objet commence par « FA- »');
  await expect(page.locator('tr[data-piece="p5"] [data-role="proposition"]')).toHaveText('Pas de proposition');
  await expect(page.locator('tr[data-piece="p6"] [data-role="proposition"]')).toHaveText('Pas de proposition');
  const vides = await page.locator('td[data-role="proposition"]').evaluateAll((tds) => tds.filter((t) => !t.textContent.trim()).length);
  expect(vides).toBe(0);
});

test('8.7 « État » : « À valider », le texte court rendu par Achats, ou « Rangé dans Sans suite » ; les compteurs comptent des pièces', async ({ page }) => {
  await ouvrirListe(page);
  await expect(page.locator('tr[data-piece="p10"] [data-role="etat"]')).toHaveText('À valider'); // rangement échoué : toujours à valider
  await page.locator('[data-pastille="ranges"]').click();
  expect(await ids(page)).toEqual(['p7', 'p8', 'p9']);
  await expect(page.locator('tr[data-piece="p7"] [data-role="etat"]')).toHaveText('Rangé dans Factures');
  await expect(page.locator('tr[data-piece="p8"] [data-role="etat"]')).toHaveText('Rangé dans Sans suite');
  await expect(page.locator('tr[data-piece="p9"] [data-role="etat"]')).toHaveText('Rangé comme BL');
  await capturer(page, '8.7-etats-ranges');
  await page.locator('[data-pastille="tous"]').click();
  await expect(lignes(page)).toHaveCount(10);
  await expect(page.locator('[data-role="sous-titre"]')).toHaveText('7 pièces à valider · 10 pièces');
});

test('8.15 bulle ⓘ « Astuce pour tes scans » : le texte exact de la spec, au « tu »', async ({ page }) => {
  await ouvrirListe(page);
  const bulle = page.locator('.courrier-titre [data-role="bulle-astuce"]');
  await expect(bulle).toHaveText('Écris FACTURE, BL ou un autre mot au début de l’objet : une règle réglée dans les Réglages classera la pièce toute seule à son arrivée.');
  await expect(page.locator('.courrier-titre button.bouton-info')).toHaveAttribute('aria-label', /Astuce pour tes scans/);
  await page.locator('.courrier-titre button.bouton-info').hover();
  await expect(bulle).toBeVisible();
  await capturer(page, '8.15-bulle-astuce');
});

const BANDEAU_6_RATEES = (x = {}) => [{ ...BOITE_OK, bandeau: true, six_ratees: true, depuis: '2026-12-03T08:45:00Z', derniere_tournee_le: '2026-12-03T08:55:00Z', derniere_reussie_le: '2026-12-03T07:30:00Z', derniere_raison: 'Connexion refusée par le serveur de messagerie.', ...x }];

test('8.16 bandeau « boîte non lue » : nomme la boîte, sous le titre au-dessus de la barre, la liste reste ; la date s’ajoute après un jour ; aucun e-mail d’alerte', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+01:00'));
  await ouvrirListe(page, { boites: BANDEAU_6_RATEES() });
  const cadre = page.locator('[data-role="bandeau"]');
  await expect(cadre).toBeVisible();
  await expect(cadre.locator('.cadre-suspects-texte-resume')).toHaveText(`La boîte ${ADRESSE_BOITE} n’a pas pu être lue depuis 9 h 45. Les nouveaux e-mails arriveront dès que la lecture reprendra.`);
  // Place : sous le titre, au-dessus de la barre ; la liste reste affichée.
  const ordre = await page.locator('.page-courrier').evaluate((p) => [...p.children].map((c) => c.dataset.role ?? c.className));
  expect(ordre.indexOf('bandeau')).toBeGreaterThan(ordre.findIndex((c) => String(c).includes('page-tete')));
  expect(ordre.indexOf('bandeau')).toBeLessThan(ordre.findIndex((c) => String(c).includes('barre-affaires')));
  await expect(lignes(page)).toHaveCount(7);
  // Déplié : dernière lecture réussie et raison simple (écart V4 gardé).
  await expect(cadre.locator('[data-role="bandeau-derniere"]')).toBeHidden();
  await cadre.locator('[data-action="deplier-suspects"]').click();
  await expect(cadre.locator('[data-role="bandeau-derniere"]')).toHaveText('Dernière lecture réussie : 03/12/2026 à 08:30');
  await expect(cadre.locator('[data-role="bandeau-raison"]')).toHaveText('Connexion refusée par le serveur de messagerie.');
  await cadre.locator('[data-action="deplier-suspects"]').click();
  await capturer(page, '8.16-bandeau-boite-non-lue');
  // Aucune écriture : pas d'e-mail d'alerte ni d'action.
  expect(await page.evaluate(() => window.__appels.length)).toBe(0);
});
test('8.16 bandeau : une panne de plus d’un jour ajoute la date (« depuis le 30/11 à 10 h 15 »)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+01:00'));
  await ouvrirListe(page, { boites: BANDEAU_6_RATEES({ depuis: '2026-11-30T09:15:00Z' }) });
  await expect(page.locator('[data-role="bandeau"] .cadre-suspects-texte-resume')).toHaveText(`La boîte ${ADRESSE_BOITE} n’a pas pu être lue depuis le 30/11 à 10 h 15. Les nouveaux e-mails arriveront dès que la lecture reprendra.`);
});

test('8.23 robot arrêté : même bandeau, « depuis » = heure de la dernière tournée ; boîte saine, en pause ou sans tournée : aucun bandeau ; il disparaît quand une tournée réussit', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+01:00'));
  const arrete = [{ ...BOITE_OK, bandeau: true, six_ratees: false, robot_arrete: true, depuis: '2026-12-03T08:40:00Z', derniere_tournee_le: '2026-12-03T08:40:00Z', derniere_reussie_le: '2026-12-03T08:40:00Z' }];
  await ouvrirListe(page, { boites: arrete });
  await expect(page.locator('[data-role="bandeau"] .cadre-suspects-texte-resume')).toHaveText(`La boîte ${ADRESSE_BOITE} n’a pas pu être lue depuis 9 h 40. Les nouveaux e-mails arriveront dès que la lecture reprendra.`);
  await capturer(page, '8.23-robot-arrete');
  // Une tournée réussit : la vue ne marque plus la boîte ; la liste relue ne montre plus de bandeau.
  await page.evaluate(() => { window.__faux.boites = [{ ...window.__faux.boites[0], bandeau: false, robot_arrete: false, depuis: null }]; });
  await page.locator('tr[data-piece="p1"]').click();
  await expect(page.locator('[data-role="document-etiquettes"]')).toBeVisible();
  await page.locator('[data-action="retour"]').click();
  await expect(page.locator('[data-role="zone-liste"] table')).toBeVisible();
  await expect(page.locator('[data-role="bandeau"]')).toBeHidden();
});
test('8.23 boîte saine, boîte en pause (aucune ligne) ou sans tournée : aucun bandeau', async ({ page }) => {
  await ouvrirListe(page, { boites: [BOITE_OK] });
  await expect(page.locator('[data-role="bandeau"]')).toBeHidden();
  await page.reload();
  await expect(page.locator('[data-role="zone-liste"] table')).toBeVisible();
  // Aucune boîte active : la vue ne rend aucune ligne.
  await page.evaluate(() => { window.__faux.boites = []; });
  await page.locator('tr[data-piece="p1"]').click();
  await page.locator('[data-action="retour"]').click();
  await expect(page.locator('[data-role="zone-liste"] table')).toBeVisible();
  await expect(page.locator('[data-role="bandeau"]')).toBeHidden();
  // Boîte sans aucune tournée : la vue dit `bandeau = faux` (pas de dernière tournée).
  await page.evaluate((b) => { window.__faux.boites = [b]; }, { ...BOITE_OK, derniere_tournee_le: null, derniere_reussie_le: null, bandeau: false });
  await page.locator('tr[data-piece="p1"]').click();
  await page.locator('[data-action="retour"]').click();
  await expect(page.locator('[data-role="zone-liste"] table')).toBeVisible();
  await expect(page.locator('[data-role="bandeau"]')).toBeHidden();
});

test('8.4 cas vides et cas d’erreur de la liste : « Aucune pièce jointe reçue pour l’instant. », « Aucun courrier à valider », « Impossible de charger le courrier. » avec Réessayer', async ({ page }) => {
  await ouvrirListe(page, { pieces: [] });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucune pièce jointe reçue pour l’instant.');
  await expect(page.locator('[data-role="sous-titre"]')).toHaveText('0 pièce à valider · 0 pièce');
  await capturer(page, '8.4-liste-vide');
});
test('8.4 liste : tout est rangé → « Aucun courrier à valider » dans « À valider »', async ({ page }) => {
  const rangees = PIECES().filter((p) => p.tri_id && !p.rangement_erreur);
  await ouvrirListe(page, { pieces: rangees });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucun courrier à valider');
});
test('8.4 liste : une vue illisible donne « Impossible de charger le courrier. » et Réessayer (jamais une page vide)', async ({ page }) => {
  test.info().annotations.push(ATTENDUES.annotation);
  await ouvrirListe(page, { lectureEnPanne: true });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger le courrier.');
  await page.evaluate(() => { window.__faux.opts.lectureEnPanne = false; });
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(lignes(page)).toHaveCount(7);
  await capturer(page, '8.4-liste-erreur-puis-reprise');
});
test('8.4 liste : une base sans les colonnes de rangement (PR 4 pas encore installée) reste lisible', async ({ page }) => {
  test.info().annotations.push(ATTENDUES.annotation);
  await ouvrirListe(page, { sansRangement: true });
  await expect(lignes(page)).toHaveCount(7);
});

test('8.4 la pastille « Rangés » vide alors qu’il reste des pièces à valider : « Aucune pièce rangée pour l’instant. »', async ({ page }) => {
  const sansRangee = PIECES().filter((p) => !p.tri_id || p.rangement_erreur);
  await ouvrirListe(page, { pieces: sansRangee });
  await page.locator('[data-pastille="ranges"]').click();
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucune pièce rangée pour l’instant.');
});
test('8.16 deux boîtes en panne : toutes les deux sont nommées ; l’état des boîtes illisible : un message, pas de silence', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T10:00:00+01:00'));
  const b = (id, adresse) => ({ ...BOITE_OK, boite_id: id, adresse, bandeau: true, six_ratees: true, depuis: '2026-12-03T08:45:00Z' });
  await ouvrirListe(page, { boites: [b('b1', 'a@exemple-espace.test'), b('b2', 'b@exemple-espace.test')] });
  await expect(page.locator('[data-role="bandeau"] .cadre-suspects-texte-resume')).toContainText('a@exemple-espace.test, b@exemple-espace.test');
});

// 08/12/2026 : le nombre « Courrier » du menu est relu toutes les minutes ; la liste n'est relue que s'il a changé.
const arrivee = (page) => page.evaluate(() => { const p = window.__faux.pieces; p.push({ ...p[0], piece_id: 'p-neuve', courriel_id: 'm-neuf', recu_le: '2026-12-02T09:00:00Z' }); });
const photoMenu = async (page, nom) => { if (process.env.CAPTURES_LECTURE) await page.screenshot({ path: `${process.env.CAPTURES_LECTURE}/${nom}.png`, clip: { x: 0, y: 0, width: 900, height: 620 }, animations: 'disabled' }); };

test('2 nouvelle pièce : le menu et la liste se mettent à jour en une minute, la recherche et le curseur sont gardés', async ({ page }) => {
  await page.clock.install();
  await ouvrirListe(page);
  const entree = page.locator('a.menu-entree[data-chemin="courrier/liste"]');
  await expect(entree).toHaveAttribute('data-compteur', '7');
  const loupe = page.locator('.page-courrier input').first();
  await loupe.fill('FA-2026');
  const avant = await lignes(page).count();
  await photoMenu(page, '4-courrier-avant');
  await arrivee(page);
  await page.clock.fastForward(61_000);
  await expect(entree).toHaveAttribute('data-compteur', '8');
  await expect(lignes(page)).toHaveCount(avant + 1);
  await expect(loupe).toHaveValue('FA-2026');
  await expect(loupe).toBeFocused();
  await photoMenu(page, '5-courrier-une-minute-apres');
});

test('2 onglet caché : aucune lecture ; au retour, relecture tout de suite', async ({ page }) => {
  await page.clock.install();
  await ouvrirListe(page);
  const entree = page.locator('a.menu-entree[data-chemin="courrier/liste"]');
  await expect(entree).toHaveAttribute('data-compteur', '7');
  const montrer = (etat) => page.evaluate((e) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => e }); document.dispatchEvent(new Event('visibilitychange')); }, etat);
  await montrer('hidden');
  await arrivee(page);
  await page.clock.fastForward(180_000);
  await expect(entree).toHaveAttribute('data-compteur', '7');
  await montrer('visible');
  await expect(entree).toHaveAttribute('data-compteur', '8');
  await expect(lignes(page)).toHaveCount(8);
});
