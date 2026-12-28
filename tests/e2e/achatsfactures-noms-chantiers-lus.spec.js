// AF5a (20/12/2026, migration 136) puis L10 (22/12/2026, migration 158 : une écriture vaut pour SON fournisseur) : Réglages › Achats › « Noms de chantiers lus », la table des écritures de chantier retenues. Un test par critère (le nom commence par
// son numéro). Faux réseau posé par `window.__accesBase` (émulateurs seulement) : jamais la vraie base. Données inventées (dépôt public) : « chantier A », « chantier E ».
// Captures dans tests/e2e/captures/achatsfactures-noms-chantiers-lus/ (non commitées), 900 px de large, la barre latérale rognée.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, attendreCalme, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-noms-chantiers-lus/', import.meta.url));
const FA = 'aaaaaaaa-0000-4000-8000-00000000000f';
const FB = 'bbbbbbbb-0000-4000-8000-00000000000f';
const DE_A = { fournisseur_id: FA, fournisseur_nom: 'Fournisseur A' };
const DE_B = { fournisseur_id: FB, fournisseur_nom: 'Fournisseur B' };
const NOMS = [
  { id: '00000001-0000-4000-8000-00000000000e', ecrit: 'CHANTIER A - LOT 2', chantier_id: 'c1', chantier_nom: 'chantier A', chantier_ferme: false, retenu_le: '2026-12-02T09:30:00Z', nb_proposes: 3, ...DE_A },
  { id: '00000002-0000-4000-8000-00000000000e', ecrit: 'Résidence E (gros œuvre)', chantier_id: 'c5', chantier_nom: 'chantier E', chantier_ferme: true, retenu_le: '2026-12-10T15:00:00Z', nb_proposes: 1, ...DE_B },
  { id: '00000003-0000-4000-8000-00000000000e', ecrit: 'chant. B', chantier_id: 'c2', chantier_nom: 'chantier B', chantier_ferme: false, retenu_le: '2026-12-15T08:00:00Z', nb_proposes: 0, ...DE_A },
];
/** La même écriture chez deux fournisseurs, chacun son chantier (L10). */
const DEUX = [
  { ...NOMS[0], id: '00000021-0000-4000-8000-00000000000e', ecrit: 'Villa des Pins', nb_proposes: 2 },
  { ...NOMS[2], ...DE_B, id: '00000022-0000-4000-8000-00000000000e', ecrit: 'Villa des Pins', nb_proposes: 1 },
];

/** `noms` : les écritures retenues ; `absente` : base sans la migration 136 (404) ; `sans158` : base avec 136 mais sans 158 ; `courts` : les noms courts des fournisseurs ; `panne` : la lecture échoue ; `refus` : la porte refuse « Supprimer ». */
async function ouvrir(page, { noms = NOMS, absente = false, sans158 = false, courts = [], panne = false, refus = '', liens = null, refusEtoile = '', titulaire = true, personnes = null } = {}) {
  // 177 : l'étoile se règle par le seul titulaire ; `titulaire` faux : une maison dont le titulaire est un autre compte. `liens` : base avec 177 (la vue des liens) ; null : base sans 177.
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, ...(titulaire ? {} : { comptes_jerome_seul: [CHARLES], modules: ['achatsfactures'] }) } });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((o) => {
    let noms = o.noms;
    let liens = o.liens;
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-${Math.max(0, (Array.isArray(corps) ? corps.length : 1) - 1)}/${Array.isArray(corps) ? corps.length : 0}` } });
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (chemin === '/rest/v1/fournisseurs') return rep(o.courts);
        if (chemin === '/rest/v1/v_choix_ia_retenus') { window.__appels.push({ chemin }); return liens ? rep(liens) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404); }
        if (chemin === '/action/regler_mode_choix_ia') {
          const corps = JSON.parse(init.body);
          window.__appels.push({ chemin, corps });
          if (o.refusEtoile) return rep({ code: 'a_change', message: o.refusEtoile }, 409);
          liens = liens.map((n) => (n.id === corps.id ? { ...n, mode_ia: corps.mode } : n));
          return rep({ ok: true, lien_id: corps.id });
        }
        if (chemin === '/rest/v1/v_noms_chantiers_lus_fournisseurs' || chemin === '/rest/v1/v_noms_chantiers_lus') {
          window.__appels.push({ chemin });
          if (o.absente || (o.sans158 && chemin.endsWith('_fournisseurs'))) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
          if (o.panne) return rep({ message: 'panne' }, 500);
          return rep(noms);
        }
        if (chemin === '/action/retirer_nom_chantier_lu') {
          const corps = JSON.parse(init.body);
          window.__appels.push({ chemin, corps });
          if (o.refus) return rep({ code: 'nom_introuvable', message: o.refus }, 404);
          noms = noms.filter((n) => n.id !== corps.id);
          return rep({ ok: true, nom_chantier_lu_id: corps.id });
        }
        if (chemin === '/action/personnes_lues_retenues') {
          if (!o.personnes) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
          if (o.personnes === 'reserve') return rep({ code: 'personnes_reservees', message: 'Réservé.' }, 403);
          return rep({ ok: true, liens: o.personnes });
        }
        if (!chemin.startsWith('/action/')) return rep([]);
        return rep({ message: 'inconnu' }, 404);
      },
    };
  }, { noms, absente, sans158, courts, panne, refus, liens, refusEtoile, personnes });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
}
const section = (page) => page.locator('#reglages-noms-chantiers-lus');
const rangs = (page) => section(page).locator('[data-role="nom-lu"]');
const retraits = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/retirer_nom_chantier_lu').map((a) => a.corps));
/** Capture de la section seule, 900 px de large (la fenêtre est réglée pour que la section fasse cette largeur ; la barre latérale n'y est pas). */
async function capturer(page, nom) {
  for (let i = 0; i < 3; i += 1) {
    const l = Math.round((await section(page).boundingBox()).width);
    if (l === 900) break;
    await page.setViewportSize({ width: page.viewportSize().width + (900 - l), height: 900 });
    await attendreCalme(page, 200, 2000);
  }
  await section(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
}

test('C17 la table : Écrit sur le bon, Fournisseur, Chantier proposé (« (fermé) »), Retenu le, Proposé (N fois), Supprimer ; aucun ajout à la main', async ({ page }) => {
  await ouvrir(page);
  await expect(section(page).locator('h2')).toHaveText('Noms de chantiers lus');
  await expect(rangs(page)).toHaveCount(3);
  expect(await section(page).locator('thead th').allTextContents()).toEqual(['Écrit sur le bon', 'Fournisseur', 'Chantier proposé', 'Retenu le', 'Proposé', 'Supprimer']);
  await expect(section(page).locator('p.aide').first()).toHaveText('Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison, fournisseur par fournisseur. Quand un bon de ce fournisseur porte cette écriture, son chantier est proposé.');
  expect(await rangs(page).nth(0).locator('td').allTextContents()).toEqual(['CHANTIER A - LOT 2', 'Fournisseur A', 'chantier A', '02/12/2026', '3 fois', 'Supprimer']);
  expect(await rangs(page).nth(1).locator('td').allTextContents()).toEqual(['Résidence E (gros œuvre)', 'Fournisseur B', 'chantier E (fermé)', '10/12/2026', '1 fois', 'Supprimer']);
  await expect(rangs(page).nth(2).locator('[data-role="nom-lu-fois"]')).toHaveText('0 fois');
  // Pas d'ajout à la main : ni champ de saisie ni bouton « Ajouter ».
  await expect(section(page).locator('input, textarea, select')).toHaveCount(0);
  await expect(section(page).getByRole('button', { name: /ajouter/i })).toHaveCount(0);
  // Sa place : au-dessus de « Noms du client sur les factures » ; pas de raccourci de plus (les pastilles tiennent sur une ligne à 1280 px : test AL.1).
  const ordre = await page.locator('.reglages-sections').evaluate((z) => [...z.children].map((e) => e.id || e.tagName));
  expect(ordre[ordre.indexOf('reglages-noms-chantiers-lus') + 1]).toBe('reglages-alias-client');
  await expect(page.locator('.reglages-raccourci[data-vers="reglages-noms-chantiers-lus"]')).toHaveCount(0);
  await capturer(page, 'AF5a-reglages-table');
});

test('C18 « Supprimer » : confirmation, puis l’écriture quitte la table (action retirer_nom_chantier_lu, le seul identifiant) ; « Annuler » n’envoie rien ; un refus de la porte est dit', async ({ page }) => {
  await ouvrir(page);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  expect(await retraits(page)).toEqual([]);
  await expect(rangs(page)).toHaveCount(3);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(2);
  await expect(section(page)).not.toContainText('CHANTIER A - LOT 2');
  expect(await retraits(page)).toEqual([{ id: NOMS[0].id }]);
});

test('I8-e2e écriture apprise d’un bloc d’intérim : nom et adresse entiers (jusqu’à 200 caractères), la table ne déborde pas, et elle se supprime', async ({ page }) => {
  const adresse = 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01';
  const longue = `${`RESIDENCE INVENTEE BATIMENT C ${'AVENUE DU PORT 13000 '.repeat(9)}`.slice(0, 199)}9`;
  const noms = [adresse, longue].map((ecrit, i) => ({ ...NOMS[0], id: `0000001${i}-0000-4000-8000-00000000000e`, ecrit }));
  await ouvrir(page, { noms });
  await expect(rangs(page).nth(0).locator('[data-role="nom-lu-ecrit"]')).toHaveText(adresse);
  await expect(rangs(page).nth(1).locator('[data-role="nom-lu-ecrit"]')).toHaveText(longue);
  await capturer(page, 'I8-reglages-ecriture-interim');
  const deborde = await section(page).evaluate((s) => [...s.querySelectorAll('table, button')].some((e) => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1));
  expect(deborde).toBe(false);
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  await expect(section(page)).not.toContainText(adresse);
  expect(await retraits(page)).toEqual([{ id: noms[0].id }]);
});

test('C18b un refus de la porte : sa phrase est dite, la table reste', async ({ page }) => {
  await ouvrir(page, { refus: 'Cette écriture n’existe plus.' });
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(section(page).locator('[data-role="noms-lus-erreur"]')).toHaveText('Cette écriture n’existe plus.');
  await expect(rangs(page)).toHaveCount(3);
});

test('C19 cas vide : « Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison. »', async ({ page }) => {
  await ouvrir(page, { noms: [] });
  await expect(section(page).locator('[data-role="noms-lus-vide"]')).toHaveText('Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison.');
  await expect(section(page).locator('table')).toHaveCount(0);
});

test('C20 base sans la migration 136 : pas de section, sans erreur', async ({ page }) => {
  await ouvrir(page, { absente: true });
  await expect.poll(() => page.evaluate(() => window.__appels.some((a) => a.chemin === '/rest/v1/v_noms_chantiers_lus') && window.__appels.some((a) => a.chemin === '/rest/v1/v_noms_chantiers_lus_fournisseurs'))).toBe(true);
  await expect(section(page)).toHaveCount(0);
  await expect(page.locator('.reglages-raccourci[data-vers="reglages-noms-chantiers-lus"]')).toHaveCount(0);
  await expect(page.locator('#reglages-export-achatsfactures')).toBeAttached();
  await expect(page.locator('#toasts .toast, [role="alert"]:visible')).toHaveCount(0);
});

test('C20b lecture en panne : la section reste et dit « – ⓘ »', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await expect(section(page).locator('.valeur-manquante, [data-role="valeur-manquante"]').first()).toBeVisible();
  await expect(section(page).locator('table')).toHaveCount(0);
});

test('C21 compte lecteur : la table se lit, sans colonne ni bouton « Supprimer », et rien n’est envoyé à la porte', async ({ page }) => {
  await ouvrir(page);
  await expect(rangs(page)).toHaveCount(3);
  const r = await page.evaluate(async () => {
    const { reglagesNomsChantiersLus } = await import('/js/modules/achatsfactures/noms-chantiers-lus-carte.js');
    const zone = document.createElement('div');
    document.body.append(zone);
    const sec = reglagesNomsChantiersLus(zone, { lecture: true });
    await new Promise((f) => setTimeout(f, 500));
    return { rangs: sec.querySelectorAll('[data-role="nom-lu"]').length, boutons: sec.querySelectorAll('button').length, colonnes: [...sec.querySelectorAll('thead th')].map((t) => t.textContent) };
  });
  expect(r).toEqual({ rangs: 3, boutons: 0, colonnes: ['Écrit sur le bon', 'Fournisseur', 'Chantier proposé', 'Retenu le', 'Proposé'] });
  expect(await retraits(page)).toEqual([]);
});

test('NF-13 la même écriture sur deux rangs, « Fournisseur A » et « Fournisseur B », chacun son chantier ; nom court affiché, vrai nom au survol', async ({ page }) => {
  await ouvrir(page, { noms: DEUX, courts: [{ id: FB, siren: null, nom: 'Fournisseur B', nom_court: 'Four. B' }] });
  await expect(rangs(page)).toHaveCount(2);
  const cases = (i) => rangs(page).nth(i).locator('td').allTextContents();
  expect((await cases(0)).slice(0, 3)).toEqual(['Villa des Pins', 'Fournisseur A', 'chantier A']);
  expect((await cases(1)).slice(0, 3)).toEqual(['Villa des Pins', 'Four. B', 'chantier B']);
  await expect(rangs(page).nth(1).locator('[data-role="nom-lu-fournisseur"] [title]')).toHaveAttribute('title', 'Fournisseur B');
  await expect(rangs(page).nth(0).locator('[data-role="nom-lu-fournisseur"] [title]')).toHaveCount(0);
  // Un lecteur d'écran distingue les deux boutons « Supprimer ».
  await expect(section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Fournisseur A' })).toHaveCount(1);
  await expect(section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Four. B' })).toHaveCount(1);
  await capturer(page, 'NF-13-deux-fournisseurs');
});

test('NF-14 fournisseur non retrouvé : « – ⓘ » et sa bulle ; la ligne se supprime', async ({ page }) => {
  await ouvrir(page, { noms: [{ ...NOMS[0], fournisseur_id: null, fournisseur_nom: null, nb_proposes: 0 }, NOMS[1]] });
  const vide = rangs(page).nth(0).locator('[data-role="nom-lu-fournisseur"]');
  await expect(vide.locator('[data-role="donnee-manquante"]')).toBeVisible();
  await capturer(page, 'NF-14-fournisseur-non-retrouve');
  await vide.getByRole('button').click();
  await expect(page.getByText('Fournisseur non retrouvé : cette écriture n’est plus proposée. Tu peux la supprimer.').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await rangs(page).nth(0).locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  expect(await retraits(page)).toEqual([{ id: NOMS[0].id }]);
});

test('NF-15 base sans 158 : la table d’avant, sans colonne « Fournisseur », sans erreur', async ({ page }) => {
  await ouvrir(page, { sans158: true });
  await expect(rangs(page)).toHaveCount(3);
  expect(await section(page).locator('thead th').allTextContents()).toEqual(['Écrit sur le bon', 'Chantier proposé', 'Retenu le', 'Proposé', 'Supprimer']);
  await expect(section(page).locator('p.aide').first()).toHaveText('Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison. Quand un bon porte une de ces écritures, son chantier est proposé.');
  await expect(section(page)).not.toContainText('Fournisseur');
  await expect(section(page).locator('[data-role="noms-lus-erreur"]')).toBeHidden();
});

test('NF-16 supprimer le rang de A : seul son identifiant part à la porte, le rang de B reste', async ({ page }) => {
  await ouvrir(page, { noms: DEUX });
  await section(page).getByRole('button', { name: 'Supprimer : Villa des Pins, Fournisseur A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  await expect(rangs(page).nth(0)).toContainText('Fournisseur B');
  expect(await retraits(page)).toEqual([{ id: DEUX[0].id }]);
});

// ------------------------------------------------------------ 177 : les liens « texte lu → choix », leur étoile et leurs deux compteurs
const lien = (n, o) => ({ id: `0000004${n}-0000-4000-8000-00000000000e`, case_code: 'chantier', choix_ferme: false, mode_ia: 'manuel', retenu_le: '2026-12-02T09:30:00Z', nb_proposes: 3, nb_valides: 3, nb_autres: 0, ...DE_A, ...o });
const LIENS = [
  lien(1, { ecrit: '12 rue du Dépôt 99001 Villessai', case_code: 'agence', choix_id: 'a1', choix_nom: 'Agence Nord', nb_proposes: 14, nb_valides: 12 }),
  lien(2, { ecrit: 'Arthur', choix_id: 'c2', choix_nom: 'chantier Barbara', nb_proposes: 9, nb_valides: 6, nb_autres: 3 }),
  lien(3, { ecrit: 'chantier Bob', choix_id: 'c3', choix_nom: 'chantier Bob', nb_proposes: 4, nb_valides: 4, ...DE_B }),
  lien(4, { ecrit: 'SIRET 90000000100008', case_code: 'agence', choix_id: 'a2', choix_nom: 'Agence Sud', choix_ferme: true, mode_ia: 'sans_ia', nb_proposes: 2, nb_valides: 0, nb_autres: 2, ...DE_B }),
];
const etoile = (page, i) => rangs(page).nth(i).locator('[data-action="regler-ia"]');
const reglages = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/regler_mode_choix_ia').map((a) => a.corps));

test('MC-13 la table des liens : chantiers et agences, les deux compteurs, l’étoile à droite du choix ; orange à partir de 3 « autre choix » (2 : non), et le dit', async ({ page }) => {
  await ouvrir(page, { liens: LIENS });
  await expect(section(page).locator('h2')).toHaveText('Textes lus et choix proposés');
  expect(await section(page).locator('thead th').allTextContents()).toEqual(['Texte lu', 'Fournisseur', 'Pour', 'Choix proposé', 'Retenu le', 'Proposé', 'Validé', 'Autre choix', 'Supprimer']);
  expect(await rangs(page).nth(0).locator('td').allTextContents()).toEqual(['12 rue du Dépôt 99001 Villessai', 'Fournisseur A', 'Agence', 'Agence Nord', '02/12/2026', '14', '12', '0', 'Supprimer']);
  await expect(rangs(page).nth(1).locator('[data-role="nom-lu-autres"]')).toContainText('3 Contredit au moins 3 fois : un autre choix a été fait');
  await expect(rangs(page).nth(3)).toContainText('Agence Sud (plus active)');
  expect(await rangs(page).evaluateAll((l) => l.map((t) => t.dataset.contredit))).toEqual(['non', 'oui', 'non', 'non']);
  const fond = (i) => rangs(page).nth(i).locator('td').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond(1)).not.toBe(await fond(0));
  await expect(section(page).locator('[data-role="aide-orange"]')).toBeVisible();
  await expect(etoile(page, 0)).toHaveAttribute('data-aspect', 'contour');
  await expect(etoile(page, 3)).toHaveAttribute('data-aspect', 'interdit');
  await expect(etoile(page, 0)).toHaveAttribute('title', 'Remplissage automatique');
  await expect(etoile(page, 0)).not.toHaveClass(/a-faire/); // un réglage : rien à faire, le signe reste gris
  const nom = await rangs(page).nth(0).locator('.lien-choix > span').first().boundingBox();
  expect((await etoile(page, 0).boundingBox()).x).toBeGreaterThanOrEqual(nom.x + nom.width);
  await page.setViewportSize({ width: 1400, height: 900 });
  await capturer(page, 'MC-13-table-des-liens');
  expect(await section(page).evaluate((s) => [...s.querySelectorAll('table, button')].some((e) => e.getBoundingClientRect().right > s.getBoundingClientRect().right + 1))).toBe(false);
});

test('MC-14 l’étoile d’un lien : trois réglages, « automatique » et sa phrase ; « sans IA » enregistré pour ce lien seul ; Échap ferme ; un refus est dit', async ({ page }) => {
  await ouvrir(page, { liens: LIENS });
  await etoile(page, 1).click();
  const cadre = section(page).locator('[data-role="cadre-reglage"]');
  await expect(cadre).toContainText(/Les prochaines fois qu’une facture (de |d’)\S.* porte «\sArthur\s», pour le chantier :/);
  await expect(cadre.locator('input[value="auto"]')).toBeEnabled();
  await expect(cadre.locator('[data-role="choix-reglage"][data-mode="auto"]')).toContainText('Tu n’as rien à faire.');
  await expect(cadre.locator('[data-role="choix-actuel"]')).toHaveText('✓ choix actuel');
  await expect(cadre.locator('input[value="manuel"]')).toBeChecked();
  await capturer(page, 'MC-14-etoile-ouverte');
  await cadre.locator('input[value="manuel"]').press('Escape');
  await expect(cadre).toHaveCount(0);
  await expect(etoile(page, 1)).toBeFocused();
  await etoile(page, 1).click();
  await cadre.locator('input[value="sans_ia"]').check();
  await cadre.locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(cadre).toHaveCount(0);
  await expect(etoile(page, 1)).toHaveAttribute('data-aspect', 'interdit');
  await expect(etoile(page, 0)).toHaveAttribute('data-aspect', 'contour');
  expect(await reglages(page)).toEqual([{ id: LIENS[1].id, mode: 'sans_ia', mode_vu: 'manuel' }]);
});

test('MC-14b un refus de la porte : sa phrase dans le cadre, l’étoile ne bouge pas', async ({ page }) => {
  await ouvrir(page, { liens: LIENS, refusEtoile: 'Ce réglage vient de changer. Recharge la page.' });
  await etoile(page, 0).click();
  await section(page).locator('input[value="sans_ia"]').check();
  await section(page).locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(section(page).locator('[data-role="message-reglage-ia"]')).toHaveText('Ce réglage vient de changer. Recharge la page.');
  await expect(etoile(page, 0)).toHaveAttribute('data-aspect', 'contour');
});

test('MC-15 « Supprimer » un lien d’agence : la même action, le seul identifiant ; table vide : sa phrase', async ({ page }) => {
  await ouvrir(page, { liens: [LIENS[0]] });
  await section(page).getByRole('button', { name: 'Supprimer : 12 rue du Dépôt 99001 Villessai, Agence, Fournisseur A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(section(page).locator('[data-role="noms-lus-vide"]')).toHaveText('Aucun texte retenu pour l’instant. Ils arrivent ici quand un chantier ou une agence est choisi sur une facture.');
  expect(await retraits(page)).toEqual([{ id: LIENS[0].id }]);
});

test('MC-16 un compte qui n’est pas le titulaire : il voit la table règle l’étoile et peut supprimer un lien', async ({ page }) => {
  await ouvrir(page, { liens: LIENS, titulaire: false });
  await expect(rangs(page)).toHaveCount(4);
  await expect(rangs(page).nth(0).locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', 'contour');
  await etoile(page, 1).click();
  await section(page).locator('input[value="auto"]').check();
  await section(page).locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(etoile(page, 1)).toHaveAttribute('data-aspect', 'pleine');
  expect(await reglages(page)).toEqual([{ id: LIENS[1].id, mode: 'auto', mode_vu: 'manuel' }]);
  await capturer(page, 'MC-16-non-titulaire');
  await section(page).getByRole('button', { name: 'Supprimer : Arthur, Chantier, Fournisseur A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(3);
  expect(await retraits(page)).toEqual([{ id: LIENS[1].id }]);
});

// 220 (26/12/2026) : les liens « texte → personne » dans la même table. Noms inventés.
const LIEN_CHANTIER = { id: '00000031-0000-4000-8000-00000000000e', case_code: 'chantier', ecrit: 'VILLA PINS', choix_id: 'c1', choix_nom: 'chantier A', choix_ferme: false, mode_ia: 'manuel', retenu_le: '2026-12-02T09:30:00Z', nb_proposes: 3, nb_valides: 9, nb_autres: 1, ...DE_A };
const LIEN_PERSONNE = { id: '00000032-0000-4000-8000-00000000000e', ecrit: 'PRIS PAR BRUNO', personne: { source: 'tiers', ref: 'p1', nom: 'Bruno Lefèvre' }, mode_ia: 'manuel', retenu_le: '2026-12-20T09:30:00Z', nb_valides: 14, nb_autres: 2, ...DE_A };

test('R2-3 R2-5 le lien « personne » : « veut dire », pastille « personne », étoile « je valide moi-même », validé et autre choix ; « Supprimer » le retire (R2-16)', async ({ page }) => {
  await ouvrir(page, { liens: [LIEN_CHANTIER], personnes: [LIEN_PERSONNE] });
  await expect(rangs(page)).toHaveCount(2);
  const r = rangs(page).filter({ hasText: 'PRIS PAR BRUNO' });
  await expect(r.locator('[data-role="nom-lu-pour"] .lien-pastille-personne')).toHaveText('personne');
  await expect(r.locator('[data-role="nom-lu-choix"]')).toContainText('Bruno Lefèvre');
  await expect(r.locator('[data-role="nom-lu-valides"]')).toHaveText('14');
  await expect(r.locator('[data-role="nom-lu-autres"]')).toHaveText('2');
  await expect(r.locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', 'contour');
  await capturer(page, 'R2-3-reglages');
  // R2-9 : « automatique » est grisé pour une personne.
  await r.locator('[data-action="regler-ia"]').click();
  await expect(section(page).locator('[data-mode="auto"] input')).toBeDisabled();
  await r.locator('[data-action="regler-ia"]').click();
  await r.locator('[data-action="supprimer-nom-lu"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(rangs(page)).toHaveCount(1);
  expect(await retraits(page)).toEqual([{ id: LIEN_PERSONNE.id }]);
});

test('R2-14 compte sans « Chantier » : aucune ligne « personne » dans les Réglages', async ({ page }) => {
  await ouvrir(page, { liens: [LIEN_CHANTIER], personnes: 'reserve' });
  await expect(rangs(page)).toHaveCount(1);
  await expect(section(page)).not.toContainText('personne');
});

for (const [cas, personnes] of [['porte sans 220 (404)', null], ['réponse vide', []]]) {
  test(`R2-14 ${cas} : aucune ligne « personne » et aucun message dans les Réglages`, async ({ page }) => {
    await ouvrir(page, { liens: [LIEN_CHANTIER], personnes });
    await expect(rangs(page)).toHaveCount(1);
    await expect(section(page).locator('[data-role="personnes-illisibles"], .lien-pastille-personne')).toHaveCount(0);
  });
}
