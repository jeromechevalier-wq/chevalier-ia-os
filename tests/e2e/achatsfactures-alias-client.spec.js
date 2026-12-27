// PR AL (15/12/2026) : Réglages > Achats > « Noms du client sur les factures » (dessin validé par Jérôme le 15/12/2026, pages 2 à 5). Un test par critère du brief (le nom commence
// par son numéro). Faux réseau posé par `window.__accesBase` (émulateurs seulement) : la porte `alias_client_*` est SIMULÉE dans la page, jamais la vraie base.
// Noms INVENTÉS. Captures dans tests/e2e/captures/achatsfactures-alias-client/ (jamais commitées), ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, ouvrirSectionReglages, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-alias-client/', import.meta.url));
const capturer = (page, info, nom) => page.locator('.reglages-contenu').screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });
const DEUX = ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'];
const IDENTITE = { raison_sociale: 'Société Exemple SARL', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '' };

/**
 * `alias` : la liste de la fiche `ecran` ; `legale` : la fiche Identité légale (null : absente) ; `peut` : réponse de `alias_client_lire` ; `porte` : 'ok' | 'absente' (404) ;
 * `refus` : { [nom]: code } refusé par la fausse porte (400) ; `panne` : toute écriture répond 503 sans code ; `titulaire` : faux = le titulaire est un autre compte.
 */
async function ouvrir(page, { alias = DEUX, legale = IDENTITE, peut = true, porte = 'ok', refus = {}, panne = false, titulaire = true, retenus = [], vus = {}, retenir = false } = {}) {
  await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: {
    ...ECRAN_PARCOURS, ...(titulaire ? {} : { comptes_jerome_seul: [CHARLES], modules: ['achatsfactures'] }), // non titulaire : une maison qui allume les factures pour tous (comme achatsfactures-reglage-lecture.spec.js)
    ...(alias === null ? {} : { identite_destinataire: { nom: 'Société Exemple SARL', alias } }),
  } });
  if (legale) await ecrireDocument('reglages_maison/identite', legale);
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript((o) => {
    let liste = [...(o.alias ?? [])];
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (!chemin.startsWith('/action/')) return rep([]);
        const corps = JSON.parse(init.body);
        window.__appels.push({ chemin, corps });
        if (chemin === '/action/achats_ajouter_facture') return rep({ ok: true, moteur: 'n8n' }); // la carte voisine « Lecture des factures » (titulaire)
        if (!chemin.startsWith('/action/alias_client_')) return rep({ message: 'inconnu' }, 404);
        if (o.porte === 'absente') return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        // B7 (22/12/2026) : `details` rend aussi les dates et origines (`retenus`) et « Vu sur N factures » (`vus`, null = base illisible).
        if (chemin === '/action/alias_client_lire') return rep({ ok: true, peut_modifier: o.peut, alias: liste, ...(corps.details ? { retenus: o.retenus, vus: o.vus } : {}) });
        if (o.retenir) await new Promise((r) => { window.__liberer = r; });
        if (o.panne) return rep({ message: 'panne' }, 503);
        if (o.refus[corps.nom]) return rep({ code: o.refus[corps.nom], message: 'refus simulé', details: null }, 400);
        if (chemin === '/action/alias_client_ajouter') liste = [...liste, corps.nom.replace(/\s+/g, ' ').trim()];
        if (chemin === '/action/alias_client_modifier') liste = liste.map((x) => (x === corps.ancien ? corps.nom.replace(/\s+/g, ' ').trim() : x));
        if (chemin === '/action/alias_client_retirer') liste = liste.filter((x) => x !== corps.nom);
        return rep({ ok: true, alias: liste });
      },
    };
  }, { alias, peut, porte, refus, panne, retenus, vus, retenir });
  await connecter(page, undefined, { route: 'reglages' });
  await ouvrirSectionReglages(page, 'Achats');
  await expect(carte(page)).toBeVisible();
}
const carte = (page) => page.locator('#reglages-alias-client');
const lignes = (page) => carte(page).locator('[data-role="alias"]');
const ajouter = (page) => carte(page).locator('[data-action="ajouter-alias"]');
const champ = (page) => carte(page).locator('[data-role="alias-champ"]');
const enregistrer = (page) => carte(page).locator('[data-action="enregistrer-alias"]');
const erreur = (page) => carte(page).locator('[data-role="alias-erreur"]');
const ecritures = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/alias_client_') && a.chemin !== '/action/alias_client_lire'));
/** La porte a répondu à `alias_client_lire` (les boutons dépendent de sa réponse). */
const attendreDroits = (page) => page.waitForFunction(() => window.__appels.some((a) => a.chemin === '/action/alias_client_lire'));

test('AL.1 @smoke place : en dernier, après « Sauvegardes séparées » (la carte « Lecture des factures » est retirée, 23/12/2026) ; son raccourci ; rien d\'autre n\'a bougé', async ({ page }, info) => {
  await ouvrir(page);
  await expect(carte(page).locator('h2')).toHaveText('Noms de l’entreprise sur les factures');   // B7 (relecture du 22/12) : un seul mot partout
  await expect(carte(page).locator('h2 svg')).toHaveCount(1);
  await expect(page.locator('.reglages-raccourcis .reglages-raccourci')).toHaveText(['Sauvegarde complète des achats', 'Période de comparaison des prix', 'Noms de l’entreprise']);
  const ordre = await page.locator('.reglages-sections').evaluate((z) => [...z.children].map((e) => e.id || e.tagName));
  const i = ordre.indexOf('reglages-alias-client');
  expect(ordre).not.toContain('reglages-lecture-factures');
  expect(ordre.indexOf('reglages-sauvegardes-separees')).toBeLessThan(i);
  expect(ordre.filter((x) => ['reglages-sauvegarde-achats', 'reglages-periode-achatsarticles', 'reglages-sauvegardes-separees', 'reglages-alias-client'].includes(x)))
    .toEqual(['reglages-sauvegarde-achats', 'reglages-periode-achatsarticles', 'reglages-sauvegardes-separees', 'reglages-alias-client']);
  await expect(page.locator('.reglages-raccourcis .reglages-raccourci')).toHaveText(['Sauvegarde complète des achats', 'Période de comparaison des prix', 'Noms de l’entreprise']);
  await expect(page.getByText('Réglages du module · Achats', { exact: true })).toBeVisible();
  await attendreDroits(page);
  await expect(carte(page).locator('[data-action="retirer-alias"]')).toHaveCount(2);   // B7 : la corbeille seule (plus de crayon)
  await capturer(page, info, 'C1-carte-remplie');
});

test('AL.1 raccourcis à 1280 px réels : les trois pastilles tiennent sur UNE ligne (quatre avant le retrait de « Lecture des factures », 23/12/2026)', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrir(page);
  const pastilles = page.locator('.reglages-raccourcis .reglages-raccourci');
  await expect(pastilles).toHaveCount(3);
  const hauts = await pastilles.evaluateAll((l) => l.map((b) => Math.round(b.getBoundingClientRect().top)));
  await page.locator('.reglages-raccourcis').screenshot({ path: `${DOSSIER}C9-raccourcis-1280-${info.project.name}.png` });
  expect(new Set(hauts).size, `hauteurs des pastilles : ${hauts.join(', ')}`).toBe(1);
});

test('AL.2 contenu : textes exacts, nom légal en lecture seule, SIREN par groupes de 3, lien vers Mon espace, une ligne par nom', async ({ page }) => {
  await ouvrir(page);
  await expect(carte(page).locator('> .aide').first()).toHaveText('Le nom tel qu’il est écrit sur certaines factures. Une facture adressée à ce nom passera au vert.');
  await expect(carte(page).locator('.alias-sous-titre').first()).toHaveText('Nom légal (lu dans Mon espace)');
  await expect(carte(page).locator('.alias-legal dt')).toHaveText(['Raison sociale', 'SIREN']);
  await expect(carte(page).locator('[data-role="raison-sociale"]')).toHaveText('Société Exemple SARL');
  await expect(carte(page).locator('[data-role="siren"]')).toHaveText('987 654 324');
  const lienEspace = carte(page).locator('[data-role="alias-modifier-legal"]');
  await expect(lienEspace).toHaveText('Modifier dans Mon espace ›');
  await expect(lienEspace).toHaveAttribute('href', '#/reglages/espace/reglages-identite-legale');
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (2)');   // B7 : plus de maximum
  await expect(lignes(page).locator('.alias-nom')).toHaveText(DEUX);
  await attendreDroits(page);
  await expect(carte(page).locator('[data-role="alias-table"] thead th')).toHaveText(['Écrit sur la facture', 'Retenu le', 'Vu sur', 'Supprimer']);
  await expect(lignes(page).first().locator('[data-action="modifier-alias"]')).toHaveCount(0);
  await expect(lignes(page).first().locator('[data-action="retirer-alias"]')).toHaveAttribute('title', 'Supprimer');
  await expect(lignes(page).first().locator('[data-action="retirer-alias"]')).toHaveAttribute('aria-label', 'Supprimer « STE EXEMPLE 04 »');
  await expect(ajouter(page)).toHaveText('+ Ajouter un autre nom');
  await lienEspace.click();
  await expect(page.locator('#reglages-identite-legale')).toBeVisible();
});

test('AL.3 SIREN vide : « – ⓘ » dans cette case seule (chaque case jugée seule), bulle exacte', async ({ page }) => {
  await ouvrir(page, { legale: { ...IDENTITE, siren: '' } });
  await expect(carte(page).locator('[data-role="raison-sociale"]')).toHaveText('Société Exemple SARL');
  const sirenVide = carte(page).locator('[data-role="siren"] [data-role="donnee-manquante"]');
  await expect(sirenVide).toContainText('–');
  await expect(sirenVide.locator('[data-role="bulle-info"]')).toHaveText('Non renseigné : remplis l’identité légale dans Réglages > Mon espace.');
});

test('AL.3 identité légale pas encore remplie : « – ⓘ » dans les deux cases ; la liste reste utilisable', async ({ page }, info) => {
  await ouvrir(page, { legale: null });
  for (const role of ['raison-sociale', 'siren']) {
    await expect(carte(page).locator(`[data-role="${role}"] [data-role="donnee-manquante"]`)).toHaveCount(1);
    await expect(carte(page).locator(`[data-role="${role}"] [data-role="bulle-info"]`)).toHaveText('Non renseigné : remplis l’identité légale dans Réglages > Mon espace.');
  }
  await attendreDroits(page);
  await expect(ajouter(page)).toBeEnabled();
  await carte(page).locator('[data-role="siren"] [data-role="info"]').click();
  await expect(carte(page).locator('[data-role="siren"] [data-role="bulle-info"]')).toBeVisible();
  await capturer(page, info, 'C3-identite-legale-vide');
});

test('AL.4 cas vide : « Aucun autre nom déclaré. », « + Ajouter un autre nom », « (0) »', async ({ page }, info) => {
  await ouvrir(page, { alias: null });
  await expect(carte(page).locator('[data-role="alias-vide"]')).toHaveText('Aucun autre nom déclaré.');
  await expect(carte(page).locator('[data-role="alias-vide"]')).toHaveCSS('font-style', 'italic');
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (0)');
  await attendreDroits(page);
  await expect(ajouter(page)).toBeVisible();
  await capturer(page, info, 'C2-cas-vide');
});

test('AL.5 ajouter : champ DANS la carte, aide exacte, « + Ajouter » caché pendant la saisie, la corbeille reste sur les lignes (dessin 4A ; plus de crayon, B7) ; Entrée enregistre, Échap annule', async ({ page }, info) => {
  await ouvrir(page);
  await attendreDroits(page);
  await ajouter(page).click();
  await expect(champ(page)).toBeFocused();
  await expect(champ(page)).toHaveAttribute('maxlength', '120');
  await expect(carte(page).locator('[data-role="alias-saisie"] .aide')).toHaveText('Écris le nom exactement comme sur la facture (forme juridique comprise : SARL, SAS…). Majuscules, accents, espaces et tirets ne comptent pas. 120 caractères au plus.');
  await expect(enregistrer(page)).toHaveText('✓ Enregistrer');
  await expect(carte(page).locator('[data-role="alias-saisie"] [data-action="annuler-alias"]')).toHaveText('Annuler');
  await expect(ajouter(page)).toHaveCount(0);
  await expect(carte(page).locator('[data-action="modifier-alias"]')).toHaveCount(0); // B7 : plus de crayon
  await expect(carte(page).locator('[data-action="retirer-alias"]')).toHaveCount(2); // dessin, page 4A : les lignes gardent leur corbeille
  await champ(page).fill('EXEMPLE SUD');
  await capturer(page, info, 'C5-champ-ouvert');
  await champ(page).press('Escape');
  await expect(champ(page)).toHaveCount(0);
  await expect(lignes(page)).toHaveCount(2);
  await ajouter(page).click();
  await champ(page).fill('  EXEMPLE   SUD ');
  await champ(page).press('Enter');
  await expect(lignes(page).locator('.alias-nom')).toHaveText([...DEUX, 'EXEMPLE SUD']);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (3)');
  await expect(champ(page)).toHaveCount(0);
  await expect(ajouter(page)).toBeVisible();
  expect(await ecritures(page)).toEqual([{ chemin: '/action/alias_client_ajouter', corps: { nom: '  EXEMPLE   SUD ' } }]);
});

test('AL.5 un geste sur une ligne ferme ce qui est ouvert et ouvre le nouveau (un seul geste à la fois) ; rien n\'est envoyé', async ({ page }) => {
  await ouvrir(page);
  await attendreDroits(page);
  await ajouter(page).click();
  await champ(page).fill('EXEMPLE SUD');
  await expect(ajouter(page)).toHaveCount(0);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();   // ajout en cours → confirmation de la suppression de la 1re ligne (B7 : plus de crayon)
  await expect(champ(page)).toHaveCount(0);
  await expect(carte(page).locator('[data-role="alias-retrait"] .alias-question')).toHaveText('Supprimer « STE EXEMPLE 04 » ?');
  await expect(lignes(page).locator('.alias-nom')).toHaveText(['EXEMPLE MANOSQUE']);
  await expect(ajouter(page)).toBeVisible();                                       // dessin, page 5 : « + Ajouter » reste pendant la confirmation
  expect(await ecritures(page)).toEqual([]);
});

test('AL.6 les quatre erreurs : textes exacts, champ rouge, rien d\'enregistré, saisie gardée ; C vient du serveur', async ({ page }, info) => {
  await ouvrir(page, { refus: { 'MATÉRIAUX DU SUD': 'alias_fournisseur' } });
  await attendreDroits(page);
  await ajouter(page).click();
  const cas = [
    ['S4', '⚠ Au moins 3 lettres ou chiffres, dont 2 lettres.'],
    ['SARL', '⚠ Au moins 3 lettres ou chiffres, dont 2 lettres.'],
    ['Ste-Exemple 04', '⚠ Ce nom est déjà dans la liste (« STE EXEMPLE 04 »).'],
    ['EXEMPLE + FILS', '⚠ Lettres, chiffres, espaces et ponctuation simple seulement (pas de « + », « & », lettres grecques…).'],
  ];
  for (const [saisie, texte] of cas) {
    await champ(page).fill(saisie);
    await enregistrer(page).click();
    await expect(erreur(page)).toHaveText(texte);
    await expect(champ(page)).toHaveValue(saisie);
    await expect(champ(page)).toHaveClass(/alias-champ-erreur/);
  }
  expect(await ecritures(page)).toEqual([]);
  await champ(page).fill('MATÉRIAUX DU SUD');
  await enregistrer(page).click();
  await expect(erreur(page)).toHaveText('⚠ Ce nom est celui d’un fournisseur : impossible, sinon ses factures seraient prises pour les tiennes.');
  await expect(champ(page)).toHaveValue('MATÉRIAUX DU SUD');
  await expect(lignes(page)).toHaveCount(2);
  await capturer(page, info, 'C6-erreur-fournisseur');
});

test('AL.7 plus de crayon (B7, 22/12/2026, accepté par le propriétaire sur le dessin) : aucune ligne ne se modifie ; on supprime puis on ajoute', async ({ page }) => {
  await ouvrir(page);
  await attendreDroits(page);
  await expect(lignes(page)).toHaveCount(2);
  await expect(carte(page).locator('[data-action="modifier-alias"], .alias-ligne button[title="Modifier"]')).toHaveCount(0);
  expect(await ecritures(page)).toEqual([]);
});

test('AL.8 corbeille : confirmation DANS la carte ; Annuler n\'envoie rien ; Supprimer enlève la ligne (règle des icônes du 22/12/2026)', async ({ page }, info) => {
  await ouvrir(page);
  await attendreDroits(page);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();
  const cadre = carte(page).locator('[data-role="alias-retrait"]');
  await expect(cadre.locator('.alias-question')).toHaveText('Supprimer « STE EXEMPLE 04 » ?');
  await expect(cadre.locator('button')).toHaveText(['Supprimer', 'Annuler']);
  await expect(page.locator('.fenetre, dialog[open]')).toHaveCount(0);
  await expect(lignes(page).locator('[data-action="retirer-alias"]')).toHaveCount(1);   // dessin, page 5 : l'autre ligne garde sa corbeille
  await expect(ajouter(page)).toBeVisible();
  await capturer(page, info, 'C7-confirmation-retrait');
  await cadre.locator('[data-action="annuler-alias"]').click();
  await expect(lignes(page)).toHaveCount(2);
  expect(await ecritures(page)).toEqual([]);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();
  await carte(page).locator('[data-action="confirmer-retrait-alias"]').click();
  await expect(lignes(page).locator('.alias-nom')).toHaveText(['EXEMPLE MANOSQUE']);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (1)');
  expect(await ecritures(page)).toEqual([{ chemin: '/action/alias_client_retirer', corps: { nom: 'STE EXEMPLE 04' } }]);
});

test('AL.9 plus de limite (B7, 22/12/2026) : à dix noms, « + Ajouter » reste actif, aucune phrase de maximum ; un 11e s\'ajoute', async ({ page }, info) => {
  await ouvrir(page, { alias: Array.from({ length: 10 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`) });
  await attendreDroits(page);
  await expect(ajouter(page)).toBeEnabled();
  await expect(carte(page).locator('[data-role="alias-maximum"]')).toHaveCount(0);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (10)');
  await ajouter(page).click();
  await champ(page).fill('EXEMPLE NUMERO ONZE');
  await champ(page).press('Enter');
  await expect(lignes(page)).toHaveCount(11);
  await capturer(page, info, 'C4-onze-noms');
});

test('AL.9 une entrée mal formée de la liste n\'est pas montrée ni comptée ; « + Ajouter » reste actif', async ({ page }) => {
  await ouvrir(page, { alias: [...Array.from({ length: 9 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`), 42] });
  await attendreDroits(page);
  await expect(lignes(page)).toHaveCount(9);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (9)');
  await expect(ajouter(page)).toBeEnabled();
});

test('B7.C1 colonnes « Retenu le » (date et origine) et « Vu sur » ; un nom d\'avant sans date : « – ⓘ Date non enregistrée. »', async ({ page }, info) => {
  await ouvrir(page, { retenus: [{ nom: 'EXEMPLE MANOSQUE', retenu_le: '2026-12-22T09:30:00.000Z', origine: 'facture' }], vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1 } });
  await attendreDroits(page);
  await expect(lignes(page).nth(1).locator('[data-role="alias-retenu"]')).toContainText('22/12/2026');
  await expect(lignes(page).nth(1).locator('[data-role="alias-origine"]')).toContainText('accepté depuis une facture');   // A1 : le mot du bouton « Accepter ce nom »
  await expect(lignes(page).nth(1).locator('[data-role="alias-vus"]')).toHaveText('1 facture');
  await expect(lignes(page).first().locator('[data-role="alias-vus"]')).toHaveText('3 factures');
  await expect(lignes(page).first().locator('[data-role="alias-origine"]')).toHaveText('saisi à la main');
  await expect(lignes(page).first().locator('[data-role="alias-retenu"] [data-role="bulle-info"]')).toHaveText('Date non enregistrée.');
  await capturer(page, info, 'C10-table-dates-corbeille');
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/alias_client_lire').map((a) => a.corps)))[0]).toEqual({ details: true });
});

test('B7.C3 journal illisible (« retenus » null) : « – ⓘ Pas disponible pour l’instant… » dans « Retenu le », sans origine ; jamais « Date non enregistrée » ni « saisi à la main »', async ({ page }) => {
  await ouvrir(page, { retenus: null, vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1 } });
  await attendreDroits(page);
  await expect(lignes(page).first().locator('[data-role="alias-retenu"] [data-role="bulle-info"]')).toHaveText('Pas disponible pour l’instant : recharge la page dans un instant.');
  await expect(carte(page).locator('[data-role="alias-origine"]')).toHaveCount(0);
  await expect(carte(page)).not.toContainText('Date non enregistrée');
});

test('B7.C2 base illisible (« vus » absent) : « – ⓘ » qui dit pourquoi, jamais une case vide', async ({ page }) => {
  await ouvrir(page, { vus: null });
  await attendreDroits(page);
  await expect(lignes(page).first().locator('[data-role="alias-vus"] [data-role="bulle-info"]')).toHaveText('Pas disponible pour l’instant : recharge la page dans un instant.');
});

// A1 « Accepter ce nom » (22/12/2026) : qui a accepté, sur quelle facture, malgré quel avertissement ; les données manquantes avec leur « – ⓘ ». Comptes et noms INVENTÉS.
const ID_FACTURE = '00000000-0000-4000-8000-0000000000a1';
const RETENUS_A1 = [
  { nom: 'STE EXEMPLE 04', retenu_le: '2026-12-22T09:30:00.000Z', origine: 'facture', facture_id: ID_FACTURE, facture_existe: true, par: 'titulaire@exemple.test', avertissement: 'adresse' },
  { nom: 'EXEMPLE MANOSQUE', retenu_le: '2026-12-21T08:00:00.000Z', origine: 'main', facture_id: null, par: 'titulaire@exemple.test', avertissement: null },
  { nom: 'EXEMPLE ANCIEN', retenu_le: '2026-12-21T07:00:00.000Z', origine: 'facture', facture_id: null, par: 'titulaire@exemple.test', avertissement: null },
  { nom: 'EXEMPLE SUPPRIME', retenu_le: '2026-12-22T10:00:00.000Z', origine: 'facture', facture_id: '00000000-0000-4000-8000-0000000000a2', facture_existe: false, par: 'titulaire@exemple.test', avertissement: null },
];
const QUATRE = ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE', 'EXEMPLE ANCIEN', 'EXEMPLE SUPPRIME'];
test('23 [A1] un nom accepté depuis une facture : « accepté depuis une facture · Ouvrir la facture », dessous « par <compte> · malgré l’avertissement : … » ; un nom saisi à la main : « saisi à la main · par <compte> »', async ({ page }, info) => {
  await ouvrir(page, { alias: QUATRE, retenus: RETENUS_A1, vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1, 'EXEMPLE ANCIEN': 2, 'EXEMPLE SUPPRIME': 0 } });
  await attendreDroits(page);
  const l0 = lignes(page).nth(0);
  await expect(l0.locator('[data-role="alias-origine"]')).toContainText('accepté depuis une facture');
  const lienFacture = l0.locator('[data-role="alias-ouvrir-facture"]');
  await expect(lienFacture).toHaveText('Ouvrir la facture');
  await expect(lienFacture).toHaveAttribute('href', `#/achatsfactures/examiner/${ID_FACTURE}`);
  await expect(l0.locator('[data-role="alias-par"]')).toHaveText('par titulaire@exemple.test · malgré l’avertissement : adresse différente de Mon espace');
  await expect(lignes(page).nth(1).locator('[data-role="alias-origine"]')).toHaveText('saisi à la main · par titulaire@exemple.test');
  await expect(lignes(page).nth(1).locator('[data-role="alias-par"]')).toHaveCount(0);
  await capturer(page, info, 'A1-23-carte-par-malgre');
});
test('24 [A1] données manquantes : nom accepté avant la PR (sans facture) « – ⓘ Facture d’origine non enregistrée. » ; facture supprimée « – ⓘ Facture d’origine introuvable. »', async ({ page }) => {
  await ouvrir(page, { alias: QUATRE, retenus: RETENUS_A1, vus: {} });
  await attendreDroits(page);
  await expect(lignes(page).nth(2).locator('[data-role="alias-facture"] [data-role="bulle-info"]')).toHaveText('Facture d’origine non enregistrée.');
  await expect(lignes(page).nth(2).locator('[data-role="alias-retenu"]')).toContainText('21/12/2026');
  await expect(lignes(page).nth(3).locator('[data-role="alias-facture"] [data-role="bulle-info"]')).toHaveText('Facture d’origine introuvable.');
  await expect(carte(page).locator('[data-role="alias-ouvrir-facture"]')).toHaveCount(1);
});
test('25 [A1] compte non titulaire : tout se lit (qui, quelle facture, malgré quoi), aucun bouton', async ({ page }, info) => {
  // Retouche du 22/12/2026 (réponse 8 du propriétaire : « Vu sur » visible par un compte non titulaire) : la porte rend le nombre à tous les comptes ; la capture montre « N factures ».
  await ouvrir(page, { alias: QUATRE, retenus: RETENUS_A1, peut: false, titulaire: false, vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1, 'EXEMPLE ANCIEN': 2, 'EXEMPLE SUPPRIME': 0 } });
  await attendreDroits(page);
  await expect(lignes(page).nth(0).locator('[data-role="alias-par"]')).toContainText('malgré l’avertissement');
  await expect(lignes(page).locator('[data-role="alias-vus"]').first()).toHaveText('3 factures');
  await expect(lignes(page).nth(1).locator('[data-role="alias-vus"]')).toHaveText('1 facture');
  await expect(lignes(page).locator('[data-role="alias-vus"] [data-role="bulle-info"]')).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(carte(page).locator('[data-action="retirer-alias"], [data-action="ajouter-alias"]')).toHaveCount(0);
  await capturer(page, info, 'A1-25-carte-non-titulaire');
});

async function sansBouton(page) {
  await attendreDroits(page);
  await expect(lignes(page).locator('.alias-nom')).toHaveText(DEUX);
  await expect(carte(page).locator('[data-role="raison-sociale"]')).toHaveText('Société Exemple SARL');
  await page.waitForTimeout(300);
  await expect(carte(page).locator('[data-action="modifier-alias"], [data-action="retirer-alias"], [data-action="ajouter-alias"]')).toHaveCount(0);
  await expect(carte(page).locator('[data-role="alias-modifier-legal"]')).toBeVisible();
}
test('AL.10 compte non titulaire (porte : peut_modifier faux) : liste et nom légal, sans crayon, sans corbeille, sans « + Ajouter » ; le lien reste', async ({ page }, info) => {
  await ouvrir(page, { peut: false, titulaire: false, vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1 } });
  await sansBouton(page);
  await expect(lignes(page).locator('[data-role="alias-vus"]')).toHaveText(['3 factures', '1 facture']);   // retouche du 22/12/2026 : « Vu sur » se lit aussi sans être titulaire
  await expect(page.locator('#reglages-lecture-factures')).toHaveCount(0);
  await capturer(page, info, 'C8-non-titulaire');
});

test('AL.10 porte absente (fonctions pas encore republiées) : liste et nom légal, sans aucun bouton', async ({ page }) => {
  await ouvrir(page, { porte: 'absente' });
  await sansBouton(page);
});

test('AL.10 compte lecteur (`lecture`) : la carte sans aucun bouton ; une seule LECTURE à la porte (dates et « Vu sur », B7, relecture du 22/12), aucune écriture', async ({ page }) => {
  await ouvrir(page, { vus: { 'STE EXEMPLE 04': 3, 'EXEMPLE MANOSQUE': 1 } });
  await attendreDroits(page);
  const r = await page.evaluate(async () => {
    const avant = window.__appels.length;
    const { reglagesAliasClient } = await import('/js/modules/achatscommun/alias-client-carte.js');
    const zone = document.createElement('div');
    zone.id = 'zone-lecteur';
    document.body.append(zone);
    const sec = reglagesAliasClient(zone, { lecture: true });
    await new Promise((f) => setTimeout(f, 400));
    return {
      appels: window.__appels.slice(avant).map((a) => [a.chemin, a.corps]),
      vus: [...sec.querySelectorAll('[data-role="alias-vus"]')].map((n) => n.textContent),
      boutons: sec.querySelectorAll('[data-action="modifier-alias"], [data-action="retirer-alias"], [data-action="ajouter-alias"]').length,
      noms: [...sec.querySelectorAll('[data-role="alias"] .alias-nom')].map((n) => n.textContent),
    };
  });
  expect(r).toEqual({ appels: [['/action/alias_client_lire', { details: true }]], vus: ['3 factures', '1 facture'], boutons: 0, noms: DEUX });
});

test('AL.13 effet immédiat : sans recharger, la mémoire de l\'écran et l\'identité des contrôles voient le nouveau nom ; après le retrait, plus vert', async ({ page }) => {
  await ouvrir(page, { alias: null });
  await attendreDroits(page);
  await ajouter(page).click();
  await champ(page).fill('STE EXEMPLE 04');
  await champ(page).press('Enter');
  await expect(lignes(page)).toHaveCount(1);
  const etat = () => page.evaluate(async () => {
    const { identiteEcranBrut } = await import('/js/os/comptes-maison.js');
    const { chargerIdentiteEspace } = await import('/js/modules/achatscommun/identite-espace.js');
    const { controleDestinataire } = await import('/js/modules/achatsfactures/controles.js');
    const identite = await chargerIdentiteEspace();
    return { memoire: identiteEcranBrut().alias, alias: [...(identite.alias ?? [])], destinataire: controleDestinataire({ destinataire: { nom: 'STE EXEMPLE 04', siren: null, siret: null } }, identite).etat };
  });
  expect(await etat()).toEqual({ memoire: ['STE EXEMPLE 04'], alias: ['STE EXEMPLE 04'], destinataire: 'ok' });
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();
  await carte(page).locator('[data-action="confirmer-retrait-alias"]').click();
  await expect(carte(page).locator('[data-role="alias-vide"]')).toBeVisible();
  const apres = await etat();
  expect(apres.memoire).toEqual([]);
  expect(apres.destinataire).not.toBe('ok');
});

test('AL.14 pannes : une écriture en échec garde le champ ouvert avec la saisie et le texte du code ; jamais une ligne affichée comme enregistrée', async ({ page }) => {
  await ouvrir(page, { panne: true });
  await attendreDroits(page);
  await ajouter(page).click();
  await champ(page).fill('EXEMPLE SUD');
  await enregistrer(page).click();
  await expect(erreur(page)).toHaveText('Le nom n’a pas pu être enregistré. Réessaie dans un instant.');
  await expect(champ(page)).toHaveValue('EXEMPLE SUD');
  await expect(lignes(page)).toHaveCount(2);
  const memoire = await page.evaluate(async () => (await import('/js/os/comptes-maison.js')).identiteEcranBrut().alias);
  expect(memoire).toEqual(DEUX);
});

test('AL.20 Échap pendant l’envoi n’annule rien : le champ reste, comme le bouton « Annuler » éteint, jusqu’à la réponse', async ({ page }) => {
  await ouvrir(page, { retenir: true });
  await attendreDroits(page);
  await ajouter(page).click();
  await champ(page).fill('EXEMPLE SERVICES');
  await champ(page).press('Enter');
  await expect(enregistrer(page)).toBeDisabled();
  await champ(page).press('Escape');
  await expect(champ(page)).toHaveValue('EXEMPLE SERVICES');
  await expect(ajouter(page)).toHaveCount(0);
  await page.waitForFunction(() => typeof window.__liberer === 'function'); // l'écriture est arrivée à la porte
  await page.evaluate(() => window.__liberer());
  await expect(champ(page)).toHaveCount(0);
  await expect(lignes(page).locator('.alias-nom')).toHaveText([...DEUX, 'EXEMPLE SERVICES']);
  expect(await ecritures(page)).toHaveLength(1);
});
