// Module Échéances (E3) : les sous-traitants (« + Créer » qui cherche d'abord, case sur la fiche fournisseur, alerte orange d'une facture). Faux réseau, données inventées.
// Captures dans CAPTURES_ECHEANCES, sinon tests/e2e/captures/echeances/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { test, expect, connecter, ecrireDocument, attendreCalme, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxEcheances, appels, uid } from './_faux-echeances.js';
import { poserFauxReseau, FICHE } from './_faux-reseau-factures.js';
import { poserFauxPreferences } from './_faux-preferences.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = process.env.CAPTURES_ECHEANCES || fileURLToPath(new URL('./captures/echeances/', import.meta.url));
const capturer = async (page, nom) => { await attendreCalme(page); await page.screenshot({ path: join(DOSSIER, `${nom}.png`), animations: 'disabled' }); };
const theme = (page, t) => page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const modules = (liste) => semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: liste } });
test.use({ viewport: { width: 1280, height: 800 } });
const fenetre = (page) => page.getByRole('dialog').last();

// ---------------------------------------------------------------- « Concerne » (module seul)

async function ouvrirAjout(page, options = {}) {
  await modules(['echeances']);
  await poserFauxPreferences(page);
  await poserFauxEcheances(page, options);
  await connecter(page, JEROME, { route: 'echeances/liste', attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
  await page.getByRole('button', { name: /Nouveau/ }).first().click();
  await page.getByRole('menuitem', { name: 'Échéance', exact: true }).click();
  await fenetre(page).locator('[data-champ="document"] input[role="combobox"]').fill('Attestation F');
  await page.getByRole('option', { name: /Attestation F/ }).first().click();
}
const concerne = (page) => fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]');
const enregistrer = async (page) => {
  await fenetre(page).locator('[data-cle="date_fin"]').fill('31/12/2027');
  await fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
};
const actions = (page, nom) => page.evaluate((n) => window.__appels.filter((x) => x.chemin === `/action/${n}`).map((x) => x.corps), nom);

test('E3-1 « Concerne » : les cochés d’abord, puis les fournisseurs déjà enregistrés ; en choisir un le coche à l’enregistrement', async ({ page }) => {
  await ouvrirAjout(page);
  await concerne(page).click();
  const options = fenetre(page).locator('[data-champ="concerne"] [role="option"]');
  await expect(options.first()).toContainText('Sous-traitant A');
  await expect(page.getByText('Fournisseurs déjà enregistrés : en choisir un le coche comme sous-traitant')).toBeVisible();
  await expect(options.filter({ hasText: 'Créer' })).toHaveCount(0); // rien de tapé : pas de « + Créer « … » »
  await capturer(page, 'E3-1-concerne');
  await page.getByRole('option', { name: /Fournisseur C/ }).click();
  expect(await actions(page, 'modifier_fournisseur')).toEqual([]);
  await enregistrer(page);
  expect(await actions(page, 'modifier_fournisseur')).toEqual([{ id: uid(204), champs: { sous_traitant: true } }]);
  expect(await actions(page, 'creer_fournisseur')).toEqual([]);
});

test('E3-1 un coché déjà connu : rien n’est réécrit sur sa fiche', async ({ page }) => {
  await ouvrirAjout(page);
  await concerne(page).click();
  await page.getByRole('option', { name: /Sous-traitant B/ }).click();
  await enregistrer(page);
  expect(await actions(page, 'modifier_fournisseur')).toEqual([]);
});

test('E3-1 « + Créer » : la fenêtre « Nouveau fournisseur », puis la case cochée et le fournisseur choisi', async ({ page }) => {
  await ouvrirAjout(page);
  await concerne(page).fill('Sous-traitant Neuf');
  await page.getByRole('option', { name: /Créer/ }).click();
  await expect(fenetre(page).getByRole('heading', { name: 'Nouveau fournisseur' })).toBeVisible();
  await fenetre(page).locator('[data-champ="numero-fournisseur"]').fill('500000005');
  await fenetre(page).locator('[data-champ="nom-fournisseur"]').fill('Sous-traitant Neuf');
  await capturer(page, 'E3-1-creer');
  await fenetre(page).locator('[data-action="creer-fournisseur"]').click();
  await expect(concerne(page)).toHaveValue('Sous-traitant Neuf');
  expect((await actions(page, 'modifier_fournisseur'))[0].champs).toEqual({ sous_traitant: true });
  await enregistrer(page);
  expect((await appels(page, 'ajouter'))[0].cible_id).toBeTruthy();
  expect(await actions(page, 'modifier_fournisseur')).toHaveLength(1);
});

const erreursAttendues = { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur refuse' } };
async function creerNeuf(page, nom) {
  await concerne(page).fill(nom);
  await page.getByRole('option', { name: /Créer/ }).click();
  await fenetre(page).locator('[data-champ="numero-fournisseur"]').fill('500000005');
  await fenetre(page).locator('[data-champ="nom-fournisseur"]').fill(nom);
  await fenetre(page).locator('[data-action="creer-fournisseur"]').click();
}

test('E3-1 « Choisir ce fournisseur » sur une fiche archivée : le champ dit pourquoi rien n’est choisi', erreursAttendues, async ({ page }) => {
  await ouvrirAjout(page, { existant: uid(999) }); // absente de la liste : archivée
  await creerNeuf(page, 'Fournisseur Archivé');
  await fenetre(page).getByRole('button', { name: 'Choisir ce fournisseur' }).click();
  await expect(page.getByText('La fiche de ce fournisseur est archivée')).toBeVisible();
  await expect(fenetre(page).getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
  expect(await actions(page, 'modifier_fournisseur')).toEqual([]);
  await capturer(page, 'E3-1-archive');
});

test('E3-1 case impossible à cocher après « + Créer » : un seul message, l’échéance est enregistrée', erreursAttendues, async ({ page }) => {
  await ouvrirAjout(page, { refus: { modifier_fournisseur: true } });
  await creerNeuf(page, 'Sous-traitant Neuf');
  await expect(concerne(page)).toHaveValue('Sous-traitant Neuf');
  await enregistrer(page);
  expect(await actions(page, 'modifier_fournisseur')).toHaveLength(2); // nouvel essai à l'enregistrement
  await expect(page.getByText('La case « Sous-traitant » n’a pas pu être cochée')).toHaveCount(1);
});

test('E3-1 un fournisseur archivé : pas de « + Créer », le champ le dit ; un autre nom reste créable', async ({ page }) => {
  await ouvrirAjout(page, { archives: ['Fournisseur Archivé'] });
  const creer = fenetre(page).locator('[data-champ="concerne"] [role="option"]').filter({ hasText: 'Créer' });
  await concerne(page).fill('  fournisseur archive ');
  await expect(fenetre(page).getByText('Ce fournisseur est archivé.')).toBeVisible();
  await expect(creer).toHaveCount(0);
  await capturer(page, 'E3-1-archive-sans-creer');
  await concerne(page).fill('Autre Nom');
  await expect(creer).toHaveCount(1);
  await concerne(page).fill('');
  await expect(creer).toHaveCount(0);
});

const lignesCreer = (page) => fenetre(page).locator('[data-champ="concerne"] [role="option"]').filter({ hasText: 'Créer' });
const rechercheTexte = async (page) => (await appels(page, 'chercher_cible')).filter((c) => c.texte);

test('E3-1 la recherche des archivés attend la fin de la frappe : une seule question', async ({ page }) => {
  await ouvrirAjout(page);
  await concerne(page).pressSequentially('Autre Nom', { delay: 40 });
  await expect(lignesCreer(page)).toHaveCount(1);
  expect((await rechercheTexte(page)).map((c) => c.texte)).toEqual(['Autre Nom']);
});

test('E3-1 recherche en panne : pas de « + Créer », le champ le dit', erreursAttendues, async ({ page }) => {
  await ouvrirAjout(page, { panneRecherche: true });
  await concerne(page).fill('Autre Nom');
  await expect(fenetre(page).getByText('La recherche n’a pas marché')).toBeVisible();
  await expect(lignesCreer(page)).toHaveCount(0);
});

test('E3-1 mode test : l’échéance de test ne coche jamais le vrai fournisseur', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('chevalier-os.modeTest', '1'));
  await ouvrirAjout(page);
  await concerne(page).click();
  await page.getByRole('option', { name: /Fournisseur C/ }).click();
  await enregistrer(page);
  expect((await appels(page, 'ajouter'))[0].test).toBe(true);
  expect(await actions(page, 'modifier_fournisseur')).toEqual([]);
});

test('salarié, véhicule : « + Créer » reste proposé sans rien taper, comme avant', async ({ page }) => {
  await ouvrirAjout(page);
  const document = fenetre(page).locator('[data-champ="document"] input[role="combobox"]');
  for (const nom of ['Contrôle technique', 'Formation D']) {
    await document.fill(nom);
    await page.getByRole('option', { name: new RegExp(nom) }).first().click();
    await concerne(page).click();
    await expect(lignesCreer(page)).toHaveCount(1);
    await concerne(page).blur();
  }
});

// ---------------------------------------------------------------- Une facture

const FACTURE = 'a1';
const SIREN = () => listeComplete().find((f) => f.id === FACTURE).fournisseur_siren;
const DOCUMENTS = ['Attestation URSSAF', 'Assurance décennale', 'Immatriculation', 'Liste du personnel', 'Contrat d’intérim'];
const expires = (n) => DOCUMENTS.slice(0, n).map((document, i) => ({ document, date_fin: '2026-11-30', fiche_id: uid(700 + i), jours: -25 }));

/** Ajoute au faux réseau d'un écran des Achats la seule porte de l'alerte et de la liste des échéances. `reponse` null : panne. */
async function poserAlerte(page, reponse, fiches = []) {
  await page.addInitScript(({ r, l }) => {
    window.__ech = [];
    window.__alerte = r;
    const avant = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      if (u.pathname.startsWith('/action/echeances_')) window.__ech.push(u.pathname.slice('/action/'.length));
      if (u.pathname === '/action/echeances_alerte_fournisseur') return window.__alerte ? rep({ ok: true, ...window.__alerte, ...(corps.avec_fiches ? { fiches: l } : {}) }) : rep({ code: 'panne', message: 'Panne.' }, 500);
      if (u.pathname === '/action/echeances_lire_catalogue') {
        const doc = (id, nom, sorte) => ({ id, nom, sorte, actif: true, rappel_jours: 30, duree_mois: 6, attendu_pour_tous: false });
        return rep({ ok: true, familles: [{ id: '00000000-0000-4000-8000-000000000802', nom: 'Sous-traitance', active: true, sans_note: false,
          documents: [doc('00000000-0000-4000-8000-000000000801', 'Attestation URSSAF', 'sous_traitant'), doc('00000000-0000-4000-8000-000000000805', 'Papier de la société', 'entreprise')] }] });
      }
      if (u.pathname === '/action/echeances_chercher_cible') return rep({ ok: true, cibles: [{ id: '00000000-0000-4000-8000-000000000202', nom: 'Sous-traitant A', detail: null, sous_traitant: true }] });
      if (u.pathname === '/action/echeances_lire_liste') return rep({ ok: true, aucune_fiche: !l.length, fiches: l, manquants: [], tronque: false });
      if (u.pathname === '/action/modifier_fournisseur' && Object.hasOwn(corps.champs, 'sous_traitant')) { window.__alerte = { sous_traitant: corps.champs.sous_traitant, expires: [] }; window.__ech.push(`cocher:${corps.champs.sous_traitant}`); return rep({ ok: true }); }
      return avant(url, init);
    };
  }, { r: reponse, l: fiches });
}

async function ouvrirFacture(page, reponse, { liste = [...ACHATS, 'echeances'] } = {}) {
  await modules(liste);
  await ecrireDocument('base_parametres/connexion', FICHE());
  const siren = SIREN();
  await poserFauxReseau(page, { agences: [{ id: 'ag-st', fournisseur_id: uid(202), siret: `${siren}00018`, nom_agence: 'Agence 1', ville: null, actif: true, fusionne_dans: null }],
    fiches: [{ id: uid(202), siren, nom: 'Sous-traitant A', statut: 'actif' }] });
  await poserAlerte(page, reponse);
  await connecter(page, JEROME, { route: `achatsfactures/examiner/${FACTURE}`, attendreAccueil: false });
  await expect(page.locator('[data-role="panneau-verifications"]')).toBeVisible();
  await attendreCalme(page);
}
const alerte = (page) => page.locator('[data-role="alerte-echeances"]');
const boutons = (page) => page.locator('[data-role="panneau-verifications"] button').evaluateAll((b) => b.map((x) => `${x.textContent}|${x.disabled}`));

test('E3-2 facture d’un sous-traitant à l’attestation expirée : alerte orange, lien, aucun bouton bloqué (sombre et clair)', async ({ page }) => {
  await ouvrirFacture(page, { sous_traitant: true, expires: expires(5) });
  await expect(alerte(page)).toContainText('Attestation URSSAF : expiré depuis 25 jours');
  await expect(alerte(page).locator('li')).toHaveCount(3);
  await expect(alerte(page)).toContainText('et 2 autres');
  await expect(alerte(page).getByRole('link', { name: 'Voir l’échéance' }).first()).toHaveAttribute('href', new RegExp(`echeances/fiche/${uid(700)}`));
  const avec = await boutons(page);
  await capturer(page, 'E3-2-facture-sombre');
  await theme(page, 'clair');
  await capturer(page, 'E3-2-facture-clair');
  await page.evaluate(() => { document.querySelector('[data-role="alerte-echeances"]').remove(); });
  expect(await boutons(page)).toEqual(avec);
});

test('E3-3 rien d’expiré (renouvelée, retirée ou décochée) : aucune alerte', async ({ page }) => {
  await ouvrirFacture(page, { sous_traitant: true, expires: [] });
  await expect(alerte(page)).toBeHidden();
});

test('E3-4 module éteint : ni emplacement ni appel sur la facture', async ({ page }) => {
  await ouvrirFacture(page, { sous_traitant: true, expires: expires(1) }, { liste: ACHATS });
  await expect(alerte(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__ech)).toEqual([]);
  await capturer(page, 'E3-4-facture-module-eteint');
});

test('E3-6 lecture de l’alerte en panne : la facture s’ouvre normalement', { annotation: { type: 'erreurs-reseau-attendues', description: 'le faux serveur répond une erreur' } }, async ({ page }) => {
  await ouvrirFacture(page, null);
  await expect(alerte(page)).toBeHidden();
  await expect(page.locator('[data-bloc="controles"]').first()).toBeAttached();
});

// ---------------------------------------------------------------- La fiche d'un fournisseur

const ligneFiche = (x) => ({ id: uid(800), document: { id: uid(801), nom: 'Attestation URSSAF', duree_mois: 6 }, famille: { id: uid(802), nom: 'Sous-traitance' }, concerne: { sorte: 'sous_traitant', id: uid(202), nom: 'Sous-traitant A' },
  date_fin: '2026-11-30', sans_fin: false, rappel_jours: 30, etat: 'expire', jours: -25, a_traiter: true, nb_fichiers: 0, test: false, ...x });

async function ouvrirFiche(page, reponse, { liste = [...ACHATS, 'echeances'] } = {}) {
  await modules(liste);
  await ecrireDocument('base_parametres/connexion', FICHE());
  const siren = SIREN();
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await poserFauxReseau(page, { agences: [], fiches: [{ id: uid(202), siren, nom: 'Sous-traitant A', statut: 'actif' }] });
  await poserAlerte(page, reponse, [ligneFiche(), ligneFiche({ id: uid(803), document: { id: uid(804), nom: 'Assurance décennale' }, date_fin: '2027-06-30', etat: 'a_jour', jours: 190 })]);
  await connecter(page, JEROME, { route: `achatsfournisseurs/liste/${uid(202)}`, attendreAccueil: false });
  await expect(page.locator('[data-role="fiche-titre"]')).toBeVisible();
  await attendreCalme(page);
}
const ligneST = (page) => page.locator('[data-role="sous-traitant"]');
const blocST = (page) => page.locator('[data-role="bloc-echeances"]');

test('E3 fiche d’un sous-traitant : « Oui », le bloc « Échéances (2) », « Voir » et « + Échéance »', async ({ page }) => {
  await ouvrirFiche(page, { sous_traitant: true, expires: [] });
  await page.locator('[data-role="fiche-bloc-resume"] [data-action="basculer-bloc"]').click();
  await expect(ligneST(page)).toContainText('Oui');
  await expect(blocST(page)).toContainText('Échéances (2)');
  await expect(blocST(page)).toContainText('⚠ Expiré depuis 25 jours');
  await capturer(page, 'E3-fiche-sous-traitant');
  // Le bloc ne lit que les échéances de ce fournisseur : ni toute la liste, ni le catalogue (qui poserait les listes de départ).
  expect(await page.evaluate(() => window.__ech)).not.toContain('echeances_lire_liste');
  expect(await page.evaluate(() => window.__ech)).not.toContain('echeances_lire_catalogue');
  await blocST(page).locator('[data-action="ajouter-echeance"]').scrollIntoViewIfNeeded();
  await capturer(page, 'E3-fiche-bloc');
  await blocST(page).locator('[data-action="ajouter-echeance"]').click();
  await fenetre(page).locator('[data-champ="document"] input[role="combobox"]').click();
  await expect(fenetre(page).getByRole('option', { name: /Attestation URSSAF/ })).toBeVisible();
  await expect(fenetre(page).getByRole('option', { name: /Papier de la société/ })).toHaveCount(0);
  await fenetre(page).getByRole('option', { name: /Attestation URSSAF/ }).click();
  await expect(fenetre(page).locator('[data-champ="concerne"] input[role="combobox"]')).toHaveValue('Sous-traitant A');
});

test('E3 fiche : le stylo coche « Sous-traitant », le bloc apparaît', async ({ page }) => {
  await ouvrirFiche(page, { sous_traitant: false, expires: [] });
  await page.locator('[data-role="fiche-bloc-resume"] [data-action="basculer-bloc"]').click();
  await expect(ligneST(page)).toContainText('Non');
  await expect(blocST(page)).toBeHidden();
  await ligneST(page).locator('[data-action="modifier-sous-traitant"]').click();
  await fenetre(page).getByRole('radio', { name: 'Oui' }).check();
  await capturer(page, 'E3-fiche-cocher');
  await fenetre(page).getByRole('button', { name: 'Enregistrer' }).click();
  await expect(ligneST(page)).toContainText('Oui');
  await expect(blocST(page)).toBeVisible();
  expect(await page.evaluate(() => window.__ech)).toContain('cocher:true');
});

test('E3-6 fiche, base sans 211 ou panne : ni ligne « Sous-traitant » ni bloc', erreursAttendues, async ({ page }) => {
  await ouvrirFiche(page, null);
  await page.locator('[data-role="fiche-bloc-resume"] [data-action="basculer-bloc"]').click();
  await expect.poll(() => page.evaluate(() => window.__ech)).toContain('echeances_alerte_fournisseur');
  await expect(ligneST(page)).toHaveCount(0);
  await expect(page.getByText('Sous-traitant', { exact: true })).toHaveCount(0);
  await expect(blocST(page)).toHaveCount(0);
});

test('E3-4 module éteint : ni ligne, ni bloc, ni appel sur la fiche fournisseur', async ({ page }) => {
  await ouvrirFiche(page, { sous_traitant: true, expires: [] }, { liste: ACHATS });
  await expect(ligneST(page)).toHaveCount(0);
  await expect(blocST(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__ech)).toEqual([]);
  await capturer(page, 'E3-4-fiche-module-eteint');
});
