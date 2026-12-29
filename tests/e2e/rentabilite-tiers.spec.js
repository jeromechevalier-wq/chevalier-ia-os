// Logiciel de chantier relié, les écrans (L3-C). Aucun réseau réel : tests/e2e/_faux-rentabilite.js, données inventées.
// Captures dans CAPTURES_RENTABILITE, sinon tests/e2e/captures/rentabilite/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, attendreCalme, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS, creer } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxRentabilite, CHANTIERS, CHANTIER, FACTURES, idDe, ID, couleurTheme, rallumerChangementDeMode } from './_faux-rentabilite.js';

const DOSSIER = process.env.CAPTURES_RENTABILITE || fileURLToPath(new URL('./captures/rentabilite/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), fullPage: true, animations: 'disabled' }); };
const ATTENDUES = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } };
test.use({ viewport: { width: 1400, height: 900 } });

const ilYA = (jours) => new Date(Date.now() - jours * 86_400_000).toISOString();
const copie = (jours, x = {}) => ({ etat: 'a_jour', derniere_copie_le: ilYA(jours), nb_lus: 1571, dernier_echange_resultat: 'reussi', ...x });
const echange = (ordre, resultat, x = {}) => ({ echange_id: `e${ordre}`, ordre, quand: ilYA((100 - ordre) / 100), genre: 'copie_nuit', lance_par: 'nuit', qui: null, resultat, raison: null, phrase: null, duree_ms: 4200, nb_lus: 120, detail: {}, ...x });
const ECHANGES = () => [
  echange(30, 'echec', { raison: 'injoignable', phrase: 'Le logiciel de chantier ne répond pas.', detail: { appels: [{ appel: 'chantiers', parametres: { page: 1 }, code: null, message: 'clé […] refusée', essais: 3 }] } }),
  echange(20, 'partiel', { raison: 'delai_depasse', phrase: 'Le logiciel de chantier a été trop long à répondre.' }),
  echange(10, 'reussi', { genre: 'connexion', lance_par: 'personne', qui: 'essai@exemple.test' }),
];
const RELIE = () => ({ mode: 'relie', chantiers: CHANTIERS().map((c) => ({ ...c, mode: 'relie' })) });
const tiers = (x = {}) => ({ cle_posee: true, connexion: copie(0), echanges: ECHANGES(), heures: [1, 2, 3, 4, 5, 6].map((n) => ({ chantier_id: idDe(n), heures: 10, main_oeuvre_ht: 100, heures_cout_zero: 0 })), aRelier: [], relies: [], ...x });

async function ouvrir(page, options = {}, { route = 'rentabilite/liste', compte = JEROME } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['achatsfactures', 'rentabilite'] } });
  await rallumerChangementDeMode(page);
  await poserFauxRentabilite(page, options);
  await connecter(page, compte, { route, attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const action_ = (page, a) => action(page, a);
const role = (page, r) => page.locator(`[data-role="${r}"]`);
const action = (page, a) => page.locator(`[data-action="${a}"]`);

test('L3-C1 aucune clé : ni bandeau ni bouton de mise à jour ; les Réglages disent « Aucune clé »', async ({ page }) => {
  await ouvrir(page, { chantiers: CHANTIERS() });
  await expect(role(page, 'chantiers')).toBeVisible();
  await expect(role(page, 'bandeau')).toHaveCount(0);
  await expect(action(page, 'nouveau-chantier')).toHaveCount(0); // liste remplie : créer par « + Nouveau »
  await capturer(page, 'l3c1-liste-sans-cle');
  await page.evaluate(() => { location.hash = '#/reglages/rentabilite'; });
  await expect(role(page, 'etat-cle')).toHaveText('Aucune clé');
  await expect(action(page, 'tester-connexion')).toHaveCount(0);
  await capturer(page, 'l3c1-reglages-sans-cle');
});

test('L3-C2 bandeau : copie du jour, puis copie vieille de trois jours', async ({ page }) => {
  await ouvrir(page, { ...RELIE(), tiers: tiers() });
  await expect(role(page, 'derniere-copie')).toContainText('aujourd\'hui à');
  await expect(role(page, 'chantiers')).toBeVisible();
  await expect(action(page, 'nouveau-chantier')).toBeHidden();
  await capturer(page, 'l3c2-bandeau-du-jour');
  await page.evaluate((v) => { window.__faux.tiers.connexion.derniere_copie_le = v; }, ilYA(3));
  await page.evaluate(() => { location.hash = '#/reglages/rentabilite'; });
  await page.evaluate(() => { location.hash = '#/rentabilite/liste'; });
  await expect(role(page, 'derniere-copie')).toHaveText('Dernière copie : il y a 3 jours. Les chiffres reçus peuvent être en retard.');
  await expect(role(page, 'derniere-copie').locator('.rentabilite-retard-copie')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, 'l3c2-bandeau-retard');
});

test('L3-C3 dernier échange en échec : bandeau rouge avec la raison, le lien ouvre la bonne ligne, les chiffres restent', async ({ page }) => {
  await ouvrir(page, { ...RELIE(), tiers: tiers({ connexion: copie(1, { etat: 'en_panne', dernier_echange_resultat: 'echec', dernier_probleme_id: 'e30' }) }) });
  await expect(role(page, 'bandeau-probleme')).toContainText('La dernière copie a échoué. Le logiciel de chantier ne répond pas.');
  await expect(role(page, 'chantiers')).toBeVisible();
  await expect(role(page, 'bandeau-probleme')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, 'l3c3-bandeau-echec');
  await action(page, 'voir-historique').click();
  await expect(page.locator('[data-detail="e30"] [data-role="raison"]')).toHaveText('Le logiciel de chantier ne répond pas.');
  await expect(page.locator('tr[data-echange="e30"]')).toBeInViewport();
  await expect(page.locator('tr[data-echange="e30"] [data-role="resultat"] span')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, 'l3c3-historique-vise');
});

test('L3-C4 « Mettre à jour maintenant » : bouton occupé puis date à jour ; refus « déjà en cours » en rouge', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { ...RELIE(), tiers: tiers({ connexion: copie(3), attente: 1500 }) });
  await expect(role(page, 'derniere-copie')).toContainText('il y a 3 jours');
  await action(page, 'mettre-a-jour').click();
  await expect(action(page, 'mettre-a-jour')).toBeDisabled();
  await expect(role(page, 'derniere-copie')).toContainText('aujourd\'hui à');
  await page.evaluate(() => { window.__faux.tiers.refusMaj = true; });
  await action(page, 'mettre-a-jour').click();
  await expect(role(page, 'bandeau-refus')).toHaveText('Une copie est déjà en cours.');
  await expect(role(page, 'bandeau-refus')).toHaveCSS('color', await couleurTheme(page, '--retard'));
  await capturer(page, 'l3c4-refus');
});

test('L3-C5 et C6 historique : trois échanges, détail, « Problèmes seulement », copie pour le dépannage', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, { ...RELIE(), tiers: tiers() }, { route: 'reglages/rentabilite' });
  const lignes = page.locator('[data-role="echanges"] tr[data-echange]');
  await expect(lignes).toHaveCount(3);
  await page.locator('tr[data-echange="e30"] [data-action="deplier"]').click();
  await expect(page.locator('[data-detail="e30"] [data-role="technique"]')).toContainText('3 essais');
  await expect(action(page, 'copier-depannage')).toBeDisabled();
  await page.locator('tr[data-echange="e30"] input[type="checkbox"]').check();
  await action(page, 'copier-depannage').click();
  const copie = await page.evaluate(() => navigator.clipboard.readText());
  expect(copie).toContain('clé […] refusée');
  expect(copie).not.toContain('essai@exemple.test');
  await page.locator('#reglages-rentabilite-historique').screenshot({ path: join(DOSSIER, 'l3c5-historique.png') });
  await page.locator('[data-role="problemes-seulement"]').check();
  await expect(lignes).toHaveCount(2);
});

test('L3-C7 chantiers à relier : rien de coché d’avance ; relier et « Créer ici » sortent des deux listes', async ({ page }) => {
  const aRelier = [
    { cote: 'tiers', chantier_ref: 'r1', chantier_id: null, code: null, nom: 'Chantier là-bas 1', client: 'Client 1', statut: 'en_cours' },
    { cote: 'tiers', chantier_ref: 'r2', chantier_id: null, code: null, nom: 'Chantier là-bas 2', client: null, statut: 'en_cours' },
    { cote: 'ici', chantier_ref: null, chantier_id: ID, code: 'CH-0012', nom: 'Chantier A', client: 'Client 1', statut: 'en_cours' },
    { cote: 'ici', chantier_ref: null, chantier_id: idDe(2), code: 'CH-0002', nom: 'Chantier B', client: 'Client 2', statut: 'en_cours' },
  ];
  await ouvrir(page, { ...RELIE(), tiers: tiers({ aRelier }) }, { route: 'reglages/rentabilite' });
  const labas = role(page, 'labas').locator('tr[data-ref]');
  await expect(labas).toHaveCount(2);
  await expect(role(page, 'a-relier')).toHaveText('2 du logiciel de chantier à relier · 2 d\'ici sans équivalent');
  for (const b of await action(page, 'relier').all()) await expect(b).toBeDisabled();
  await capturer(page, 'l3c7-reglages-relie');
  const champ = page.locator('tr[data-ref="r1"] input[role="combobox"]');
  await champ.click();
  await page.locator('tr[data-ref="r1"]').getByRole('option', { name: /CH-0012/ }).click();
  await page.locator('tr[data-ref="r1"] [data-action="relier"]').click();
  await expect(labas).toHaveCount(1);
  await expect(role(page, 'ici').locator('tr[data-chantier]')).toHaveCount(1);
  await page.locator('tr[data-ref="r2"] [data-action="creer-ici"]').click();
  await expect(role(page, 'labas')).toHaveCount(0);
});

test('L3-C7 un chantier choisi mais pas encore relié reste choisi quand on relie une autre ligne', async ({ page }) => {
  const aRelier = [
    { cote: 'tiers', chantier_ref: 'r1', chantier_id: null, code: null, nom: 'Chantier là-bas 1', client: null, statut: 'en_cours' },
    { cote: 'tiers', chantier_ref: 'r2', chantier_id: null, code: null, nom: 'Chantier là-bas 2', client: null, statut: 'en_cours' },
    { cote: 'tiers', chantier_ref: 'r3', chantier_id: null, code: null, nom: 'Chantier là-bas 3', client: null, statut: 'en_cours' },
    { cote: 'ici', chantier_ref: null, chantier_id: ID, code: 'CH-0012', nom: 'Chantier A', client: null, statut: 'en_cours' },
    { cote: 'ici', chantier_ref: null, chantier_id: idDe(2), code: 'CH-0002', nom: 'Chantier B', client: null, statut: 'en_cours' },
  ];
  await ouvrir(page, { ...RELIE(), tiers: tiers({ aRelier }) }, { route: 'reglages/rentabilite' });
  const rangee = (ref) => page.locator(`tr[data-ref="${ref}"]`);
  const choisir = async (ref, code) => {
    await rangee(ref).getByRole('combobox').click();
    await rangee(ref).getByRole('option', { name: code }).click();
  };
  await choisir('r2', /CH-0002/);
  await choisir('r3', /CH-0012/);
  await choisir('r1', /CH-0012/);
  await rangee('r1').locator('[data-action="relier"]').click();
  await expect(rangee('r1')).toHaveCount(0);
  await expect(rangee('r2').getByRole('combobox')).toHaveValue(/CH-0002/);
  await expect(rangee('r2').locator('[data-action="relier"]')).toBeEnabled();
  // Le chantier choisi sur r3 vient d'être pris par r1 : le choix tombe.
  await expect(rangee('r3').getByRole('combobox')).toHaveValue('');
  await expect(rangee('r3').locator('[data-action="relier"]')).toBeDisabled();
  await rangee('r2').locator('[data-action="relier"]').click();
  await expect(rangee('r2')).toHaveCount(0);
  await expect(role(page, 'ici').locator('tr[data-chantier]')).toHaveCount(0);
});

test('L3-C8 « Changer de mode… » vers relié après un essai réussi, pour le titulaire seul', async ({ page }) => {
  await ouvrir(page, { tiers: tiers({ echanges: [], connexion: { etat: 'jamais' } }) }, { route: 'reglages/rentabilite' });
  await expect(action(page, 'changer-mode')).toHaveCount(0);
  await action(page, 'tester-connexion').click();
  await expect(role(page, 'connexion-message')).toHaveText('La connexion fonctionne.');
  await action(page, 'changer-mode').click();
  const fenetre = page.getByRole('dialog', { name: 'Passer en mode « Outil tiers : Suivi Chantier » ?' });
  await expect(fenetre).toContainText('Les heures reçues comptent à partir de cette date.');
  // Avant toute copie réussie, « rien à relier » ne veut rien dire.
  await expect(fenetre.locator('[data-role="reste-a-relier"]')).toHaveText('Aucune copie pour l\'instant.');
  await expect(page.getByText('Tous les chantiers sont reliés.')).toHaveCount(0);
  await capturer(page, 'l3c8-fenetre-relie');
});

test('L3-C8 un autre compte ne voit pas « Changer de mode… »', async ({ page }) => {
  await ouvrir(page, { tiers: tiers() }, { route: 'reglages/rentabilite', compte: CHARLES });
  await expect(role(page, 'etat-cle')).toHaveText('Clé posée');
  await expect(role(page, 'echanges')).toBeVisible();
  await expect(action(page, 'changer-mode')).toHaveCount(0);
});

test('L3-C10 liste vide en mode relié : « + Chantier » reste caché', async ({ page }) => {
  await ouvrir(page, { mode: 'relie', chantiers: [], tiers: tiers() });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Ils viennent du logiciel de chantier');
  await expect(action(page, 'nouveau-chantier')).toBeHidden();
  await capturer(page, 'l3c10-liste-vide-relie');
});

test('L3-C10 et C11 fiche reliée : origine des chiffres, heures sans coût avec sa bulle', async ({ page }) => {
  await ouvrir(page, { chantier: { mode: 'relie' }, chiffres: { main_oeuvre_ht: 320, heures: 16, vendu_ht: 1000, marge_ht: 380, marge_pct: 38, marge_etat: 'ok' }, tiers: tiers({ origine: 'tiers', heures: [{ chantier_id: ID, heures: 16, main_oeuvre_ht: 320, heures_cout_zero: 2 }] }), vendus: [] }, { route: `rentabilite/chantier/${ID}` });
  await expect(role(page, 'sans-cout')).toContainText('2 lignes d\'heures sans coût');
  await expect(action(page, 'modifier-vendu')).toHaveCount(0);
  await capturer(page, 'l3c11-fiche-reliee');
  await role(page, 'sans-cout').locator('.bouton-info').click();
  await expect(role(page, 'sans-cout').locator('.bulle-info')).toBeVisible();
});

test('L3-C lecture du mode en panne : « + Chantier » caché, l’écran le dit', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { chantiers: CHANTIERS(), panne: ['mode'] });
  await expect(role(page, 'mode-illisible')).toBeVisible();
  await expect(action(page, 'nouveau-chantier')).toBeHidden();
  await capturer(page, 'l3c-mode-illisible');
  await creer(page, 'Chantier'); // mode illisible : « + Nouveau › Chantier » dit pourquoi et n'ouvre rien
  await expect(page.locator('.toast')).toContainText('Le mode n’a pas pu être lu');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const [action, vues] of [['action_inconnue', 'lecture_refusee'], ['pas_installe', 'relation_inconnue']]) {
  test(`L3-C pas encore là (${action}, ${vues}) : écrans d'avant, une seule carte dans les Réglages`, ATTENDUES, async ({ page }) => {
    await ouvrir(page, { chantiers: CHANTIERS(), tiers: { absent: action, vues } });
    await expect(role(page, 'chantiers')).toBeVisible();
    await expect(role(page, 'bandeau')).toHaveCount(0);
    await expect(role(page, 'etat-connexion-illisible')).toHaveCount(0);
    await expect(action_(page, 'nouveau-chantier')).toHaveCount(0);
    await page.evaluate(() => { location.hash = '#/reglages/rentabilite'; });
    await expect(page.locator('#reglages-rentabilite-connexion')).toContainText('n\'est pas encore installée dans cet espace');
    await expect(page.locator('#reglages-rentabilite-relier')).toBeHidden();
    await expect(page.locator('#reglages-rentabilite-historique')).toBeHidden();
    // L2 : en autonome, la carte des taux est là aussi. Aucun raccourci vers une carte du logiciel de chantier cachée.
    await expect(page.locator('.reglages-raccourci')).toHaveText(['D’où viennent les chiffres', 'Personnes et taux horaires', 'Connexion au logiciel de chantier', 'Sauvegarde']); // lot C : + le bloc « Sauvegarde »
    await capturer(page, `l3c-pas-installe-${action}`);
  });
}

test('L3-C après la première copie seulement : « Tous les chantiers sont reliés. »', async ({ page }) => {
  await ouvrir(page, { tiers: tiers({ connexion: { etat: 'jamais' }, echanges: [], relies: [{ chantier_ref: 'r1', etat: 'present', nom: 'Chantier là-bas 1', chantier_id: ID, chantier_code: 'CH-0012', chantier_nom: 'Chantier A' }] }) }, { route: 'reglages/rentabilite' });
  await expect(role(page, 'relier-vide')).toHaveText('Aucune copie pour l\'instant.');
  await expect(role(page, 'a-relier')).toHaveText('Aucune copie pour l\'instant.');
  await expect(page.getByText('Tous les chantiers sont reliés.')).toHaveCount(0);
  await action_(page, 'mettre-a-jour').click();
  await expect(role(page, 'relier-vide')).toHaveText('Tous les chantiers sont reliés.');
  await expect(role(page, 'a-relier')).toHaveText('Tous les chantiers sont reliés.');
});

test('L3-C la fenêtre « passer en relié » dit quand les chantiers à relier n\'ont pas pu être lus', ATTENDUES, async ({ page }) => {
  await ouvrir(page, { tiers: tiers({ aRelierEnPanne: true }) }, { route: 'reglages/rentabilite' });
  await action_(page, 'changer-mode').click();
  await expect(page.getByRole('dialog').locator('[data-role="reste-a-relier"]')).toHaveText('Les chantiers à relier n\'ont pas pu être lus.');
});

test('L3-C3 test de connexion raté : le bandeau ne dit pas que la copie a échoué', async ({ page }) => {
  const rate = echange(40, 'echec', { genre: 'connexion', lance_par: 'personne', qui: 'essai@exemple.test', raison: 'injoignable', phrase: 'Le logiciel de chantier ne répond pas.' });
  await ouvrir(page, { ...RELIE(), tiers: tiers({ echanges: [rate], connexion: copie(0, { dernier_echange_genre: 'connexion', dernier_echange_resultat: 'echec', dernier_probleme_id: 'e40' }) }) });
  await expect(role(page, 'bandeau-probleme')).toContainText('Le dernier test de connexion a échoué. Le logiciel de chantier ne répond pas.');
  await expect(role(page, 'bandeau-probleme')).not.toContainText('La dernière copie');
});

test('L3-C7 chantiers à relier : statut montré et recherche des deux côtés', async ({ page }) => {
  const aRelier = [
    { cote: 'tiers', chantier_ref: 'r1', chantier_id: null, code: null, nom: 'Villa des Pins', client: 'Client 1', statut: 'archive' },
    { cote: 'tiers', chantier_ref: 'r2', chantier_id: null, code: null, nom: 'Hangar', client: null, statut: 'inconnu' },
    { cote: 'ici', chantier_ref: null, chantier_id: ID, code: 'CH-0012', nom: 'Toiture', client: 'Client 2', statut: 'suspendu' },
  ];
  await ouvrir(page, { ...RELIE(), tiers: tiers({ aRelier }) }, { route: 'reglages/rentabilite' });
  await expect(page.locator('tr[data-ref="r1"] [data-role="statut"]')).toHaveText('Archivé');
  await expect(page.locator('tr[data-ref="r2"] [data-role="statut"]')).toHaveText('Statut inconnu');
  await expect(role(page, 'ici').locator('[data-role="statut"]')).toHaveText('Suspendu');
  const chercher = page.locator('#reglages-rentabilite-relier input[type="search"]');
  await chercher.fill('villa');
  await expect(page.locator('tr[data-ref="r1"]')).toBeVisible();
  await expect(page.locator('tr[data-ref="r2"]')).toBeHidden();
  await expect(role(page, 'ici').locator('tr[data-chantier]')).toBeHidden();
  await capturer(page, 'l3c7-recherche');
  await chercher.fill('zzz');
  await expect(role(page, 'relier-aucun-trouve')).toBeVisible();
  await chercher.fill('');
  await expect(page.locator('tr[data-ref="r2"]')).toBeVisible();
});

test('L3-C couleurs : « Échec » et clé refusée en rouge, « Partiel » et chantiers à relier en orange', async ({ page }) => {
  const refusee = echange(40, 'echec', { raison: 'cle_refusee_ou_introuvable' });
  const aRelier = [{ cote: 'tiers', chantier_ref: 'r1', chantier_id: null, code: null, nom: 'Chantier là-bas 1', client: null, statut: 'en_cours' }];
  await ouvrir(page, { ...RELIE(), tiers: tiers({ aRelier, echanges: [refusee, ...ECHANGES()], connexion: copie(0, { dernier_echange_resultat: 'echec', dernier_probleme_id: 'e40' }) }) }, { route: 'reglages/rentabilite' });
  const rouge = await couleurTheme(page, '--retard');
  const orange = await couleurTheme(page, '--attention');
  const resultat = (id) => page.locator(`tr[data-echange="${id}"] [data-role="resultat"] span`);
  await expect(resultat('e30')).toHaveCSS('color', rouge);
  await expect(resultat('e20')).toHaveCSS('color', orange);
  await expect(role(page, 'connexion-probleme')).toHaveCSS('color', rouge);
  await expect(role(page, 'a-relier')).toHaveCSS('color', orange);
  await capturer(page, 'couleurs-reglages-connexion');
});

test('AL-9 et AL-10 achats du logiciel de chantier : la carte, leur tableau avec total, nos factures dessous non comptées ; la phrase de la liste', async ({ page }) => {
  const achat = (n, x = {}) => ({ chantier_id: ID, achat_ref: `a${n}`, date_validation: `2026-12-${10 + n}`, categorie: 'Matériaux', designation: `Article ${n}`, quantite: '2', prix_unitaire: '150.00', total_ht: '300.00', ...x });
  const achats = {
    vigueur: [{ chantier_id: ID, source: 'tiers', achats_ht: '400.00', nb_achats: 3, sous_traitance_ht: '200.00' }],
    lignes: [achat(3, { categorie: 'Sous-traitants', quantite: '1', prix_unitaire: '200.00', total_ht: '200.00', designation: 'Pose' }), achat(2), achat(1, { quantite: '-1.5', prix_unitaire: '66.6667', total_ht: '-100.00', designation: 'Avoir' })],
  };
  const chiffres = { mode: 'relie', vendu_ht: 1000, achats_ht: 400, nb_factures_comptees: 0, main_oeuvre_ht: 100, heures: 10, marge_ht: 500, marge_pct: 50, marge_etat: 'ok' };
  await ouvrir(page, { ...RELIE(), chantier: { ...CHANTIER, mode: 'relie' }, chiffres, factures: FACTURES(), vendus: [], tiers: tiers({ achats, heures: [{ chantier_id: ID, heures: 10, main_oeuvre_ht: 100, heures_cout_zero: 0 }] }) }, { route: `rentabilite/chantier/${ID}` });
  await expect(page.locator('[data-chiffre="achats"] [data-role="detail"]')).toContainText('3 achats du logiciel de chantier · dont sous-traitance');
  await expect(role(page, 'achats-tiers').locator('tbody tr')).toHaveCount(3);
  await expect(role(page, 'total-achats')).toContainText('Total · 3 achats du logiciel de chantier');
  await expect(role(page, 'total-achats')).toContainText('400,00');
  await expect(role(page, 'bloc-factures').locator('h2')).toHaveText('Nos factures (non comptées dans la marge)');
  await expect(role(page, 'total-qui-compte')).toHaveCount(0);
  await expect(role(page, 'etat-facture')).toHaveCount(0);
  await capturer(page, 'al9-fiche-achats-logiciel');
  await page.evaluate(() => { location.hash = '#/rentabilite/liste'; });
  await expect(page.locator('p[data-role="achats-tiers"]')).toHaveText('Les achats des chantiers reliés viennent du logiciel de chantier : nos factures n\'y sont pas comptées.');
  await expect(role(page, 'derniere-copie')).toContainText('(vendu, heures, achats, tâches)');
  await capturer(page, 'al10-liste-achats-logiciel');
});
