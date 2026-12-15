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
async function ouvrir(page, { alias = DEUX, legale = IDENTITE, peut = true, porte = 'ok', refus = {}, panne = false, titulaire = true } = {}) {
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
        if (chemin === '/action/alias_client_lire') return rep({ ok: true, peut_modifier: o.peut, alias: liste });
        if (o.panne) return rep({ message: 'panne' }, 503);
        if (o.refus[corps.nom]) return rep({ code: o.refus[corps.nom], message: 'refus simulé', details: null }, 400);
        if (chemin === '/action/alias_client_ajouter') liste = [...liste, corps.nom.replace(/\s+/g, ' ').trim()];
        if (chemin === '/action/alias_client_modifier') liste = liste.map((x) => (x === corps.ancien ? corps.nom.replace(/\s+/g, ' ').trim() : x));
        if (chemin === '/action/alias_client_retirer') liste = liste.filter((x) => x !== corps.nom);
        return rep({ ok: true, alias: liste });
      },
    };
  }, { alias, peut, porte, refus, panne });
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

test('AL.1 @smoke place : juste avant « Lecture des factures », après « Sauvegardes séparées » ; raccourci juste avant ; rien d\'autre n\'a bougé', async ({ page }, info) => {
  await ouvrir(page);
  await expect(carte(page).locator('h2')).toHaveText('Noms du client sur les factures');
  await expect(carte(page).locator('h2 svg')).toHaveCount(1);
  await expect(page.locator('.reglages-raccourcis .reglages-raccourci')).toHaveText(['Sauvegarde complète des achats', 'Période de comparaison des prix', 'Noms du client', 'Lecture des factures']);
  const ordre = await page.locator('.reglages-sections').evaluate((z) => [...z.children].map((e) => e.id || e.tagName));
  const i = ordre.indexOf('reglages-alias-client');
  expect(ordre[i + 1]).toBe('reglages-lecture-factures');
  expect(ordre.indexOf('reglages-sauvegardes-separees')).toBeLessThan(i);
  expect(ordre.filter((x) => ['reglages-sauvegarde-achats', 'reglages-periode-achatsarticles', 'reglages-sauvegardes-separees', 'reglages-alias-client', 'reglages-lecture-factures'].includes(x)))
    .toEqual(['reglages-sauvegarde-achats', 'reglages-periode-achatsarticles', 'reglages-sauvegardes-separees', 'reglages-alias-client', 'reglages-lecture-factures']);
  await expect(page.locator('.reglages-raccourcis .reglages-raccourci')).toHaveText(['Sauvegarde complète des achats', 'Période de comparaison des prix', 'Noms du client', 'Lecture des factures']);
  await expect(page.getByText('Réglages du module · Achats', { exact: true })).toBeVisible();
  await attendreDroits(page);
  await expect(carte(page).locator('[data-action="modifier-alias"]')).toHaveCount(2);
  await capturer(page, info, 'C1-carte-remplie');
});

test('AL.1 raccourcis à 1280 px réels : les quatre pastilles tiennent sur UNE ligne', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ouvrir(page);
  const pastilles = page.locator('.reglages-raccourcis .reglages-raccourci');
  await expect(pastilles).toHaveCount(4);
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
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (2 sur 10)');
  await expect(lignes(page).locator('.alias-nom')).toHaveText(DEUX);
  await attendreDroits(page);
  await expect(lignes(page).first().locator('[data-action="modifier-alias"]')).toHaveAttribute('title', 'Modifier');
  await expect(lignes(page).first().locator('[data-action="retirer-alias"]')).toHaveAttribute('title', 'Retirer');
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

test('AL.4 cas vide : « Aucun autre nom déclaré. », « + Ajouter un autre nom », « (0 sur 10) »', async ({ page }, info) => {
  await ouvrir(page, { alias: null });
  await expect(carte(page).locator('[data-role="alias-vide"]')).toHaveText('Aucun autre nom déclaré.');
  await expect(carte(page).locator('[data-role="alias-vide"]')).toHaveCSS('font-style', 'italic');
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (0 sur 10)');
  await attendreDroits(page);
  await expect(ajouter(page)).toBeVisible();
  await capturer(page, info, 'C2-cas-vide');
});

test('AL.5 ajouter : champ DANS la carte, aide exacte, « + Ajouter » caché pendant la saisie, crayon et corbeille restent sur les lignes (dessin 4A) ; Entrée enregistre, Échap annule', async ({ page }, info) => {
  await ouvrir(page);
  await attendreDroits(page);
  await ajouter(page).click();
  await expect(champ(page)).toBeFocused();
  await expect(champ(page)).toHaveAttribute('maxlength', '120');
  await expect(carte(page).locator('[data-role="alias-saisie"] .aide')).toHaveText('Écris le nom exactement comme sur la facture (forme juridique comprise : SARL, SAS…). Majuscules, accents, espaces et tirets ne comptent pas. 120 caractères au plus.');
  await expect(enregistrer(page)).toHaveText('✓ Enregistrer');
  await expect(carte(page).locator('[data-role="alias-saisie"] [data-action="annuler-alias"]')).toHaveText('Annuler');
  await expect(ajouter(page)).toHaveCount(0);
  await expect(carte(page).locator('[data-action="modifier-alias"]')).toHaveCount(2); // dessin, page 4A : les lignes gardent leurs gestes
  await expect(carte(page).locator('[data-action="retirer-alias"]')).toHaveCount(2);
  await champ(page).fill('EXEMPLE SUD');
  await capturer(page, info, 'C5-champ-ouvert');
  await champ(page).press('Escape');
  await expect(champ(page)).toHaveCount(0);
  await expect(lignes(page)).toHaveCount(2);
  await ajouter(page).click();
  await champ(page).fill('  EXEMPLE   SUD ');
  await champ(page).press('Enter');
  await expect(lignes(page).locator('.alias-nom')).toHaveText([...DEUX, 'EXEMPLE SUD']);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (3 sur 10)');
  await expect(champ(page)).toHaveCount(0);
  await expect(ajouter(page)).toBeVisible();
  expect(await ecritures(page)).toEqual([{ chemin: '/action/alias_client_ajouter', corps: { nom: '  EXEMPLE   SUD ' } }]);
});

test('AL.5 un geste sur une autre ligne ferme ce qui est ouvert et ouvre le nouveau (un seul champ à la fois) ; rien n\'est envoyé', async ({ page }) => {
  await ouvrir(page);
  await attendreDroits(page);
  await ajouter(page).click();
  await champ(page).fill('EXEMPLE SUD');
  await lignes(page).nth(1).locator('[data-action="modifier-alias"]').click();   // ajout en cours → modification de la 2e ligne
  await expect(carte(page).locator('[data-role="alias-saisie"]')).toHaveCount(1);
  await expect(champ(page)).toHaveValue('EXEMPLE MANOSQUE');
  await expect(ajouter(page)).toHaveCount(0);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();   // modification en cours → confirmation du retrait de la 1re ligne
  await expect(champ(page)).toHaveCount(0);
  await expect(carte(page).locator('[data-role="alias-retrait"] .alias-question')).toHaveText('Retirer « STE EXEMPLE 04 » ?');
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

test('AL.7 modifier : le crayon ouvre le même champ déjà rempli à la place de la ligne ; enregistrer remplace à la même place ; Annuler remet la ligne', async ({ page }) => {
  await ouvrir(page);
  await attendreDroits(page);
  await lignes(page).first().locator('[data-action="modifier-alias"]').click();
  await expect(champ(page)).toHaveValue('STE EXEMPLE 04');
  await expect(lignes(page)).toHaveCount(1);
  await carte(page).locator('[data-role="alias-saisie"] [data-action="annuler-alias"]').click();
  await expect(lignes(page).locator('.alias-nom')).toHaveText(DEUX);
  await lignes(page).first().locator('[data-action="modifier-alias"]').click();
  await champ(page).fill('Exemple Manosque');
  await enregistrer(page).click();
  await expect(erreur(page)).toHaveText('⚠ Ce nom est déjà dans la liste (« EXEMPLE MANOSQUE »).');
  await champ(page).fill('Ste Exemple 04 bis');
  await enregistrer(page).click();
  await expect(lignes(page).locator('.alias-nom')).toHaveText(['Ste Exemple 04 bis', 'EXEMPLE MANOSQUE']);
  expect(await ecritures(page)).toEqual([{ chemin: '/action/alias_client_modifier', corps: { ancien: 'STE EXEMPLE 04', nom: 'Ste Exemple 04 bis' } }]);
});

test('AL.8 retirer : confirmation DANS la carte ; Annuler n\'envoie rien ; Retirer enlève la ligne', async ({ page }, info) => {
  await ouvrir(page);
  await attendreDroits(page);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();
  const cadre = carte(page).locator('[data-role="alias-retrait"]');
  await expect(cadre.locator('.alias-question')).toHaveText('Retirer « STE EXEMPLE 04 » ?');
  await expect(cadre.locator('button')).toHaveText(['Retirer', 'Annuler']);
  await expect(page.locator('.fenetre, dialog[open]')).toHaveCount(0);
  await expect(lignes(page).locator('[data-action="modifier-alias"]')).toHaveCount(1);   // dessin, page 5 : l'autre ligne garde ses gestes
  await expect(ajouter(page)).toBeVisible();
  await capturer(page, info, 'C7-confirmation-retrait');
  await cadre.locator('[data-action="annuler-alias"]').click();
  await expect(lignes(page)).toHaveCount(2);
  expect(await ecritures(page)).toEqual([]);
  await lignes(page).first().locator('[data-action="retirer-alias"]').click();
  await carte(page).locator('[data-action="confirmer-retrait-alias"]').click();
  await expect(lignes(page).locator('.alias-nom')).toHaveText(['EXEMPLE MANOSQUE']);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (1 sur 10)');
  expect(await ecritures(page)).toEqual([{ chemin: '/action/alias_client_retirer', corps: { nom: 'STE EXEMPLE 04' } }]);
});

test('AL.9 dix noms : « + Ajouter » grisé, suivi de la phrase du maximum', async ({ page }, info) => {
  await ouvrir(page, { alias: Array.from({ length: 10 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`) });
  await attendreDroits(page);
  await expect(ajouter(page)).toBeDisabled();
  await expect(carte(page).locator('[data-role="alias-maximum"]')).toHaveText('10 noms au plus : retire-en un pour en ajouter un autre.');
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (10 sur 10)');
  await capturer(page, info, 'C4-dix-noms');
});

test('AL.9 le compteur et le plafond comptent la liste BRUTE, comme le serveur : 9 noms + 1 entrée mal formée = « 10 sur 10 », « + Ajouter » grisé', async ({ page }) => {
  await ouvrir(page, { alias: [...Array.from({ length: 9 }, (_, i) => `EXEMPLE NUMERO ${i + 1}`), 42] });
  await attendreDroits(page);
  await expect(lignes(page)).toHaveCount(9);
  await expect(carte(page).locator('[data-role="alias-compteur"]')).toHaveText('Autres noms (10 sur 10)');
  await expect(ajouter(page)).toBeDisabled();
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
  await ouvrir(page, { peut: false, titulaire: false });
  await sansBouton(page);
  await expect(page.locator('#reglages-lecture-factures')).toHaveCount(0);
  await capturer(page, info, 'C8-non-titulaire');
});

test('AL.10 porte absente (fonctions pas encore republiées) : liste et nom légal, sans aucun bouton', async ({ page }) => {
  await ouvrir(page, { porte: 'absente' });
  await sansBouton(page);
});

test('AL.10 compte lecteur (`lecture`) : la carte sans aucun bouton et AUCUNE question à la porte alias_client_*', async ({ page }) => {
  await ouvrir(page);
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
      appels: window.__appels.slice(avant).map((a) => a.chemin),
      boutons: sec.querySelectorAll('[data-action="modifier-alias"], [data-action="retirer-alias"], [data-action="ajouter-alias"]').length,
      noms: [...sec.querySelectorAll('[data-role="alias"] .alias-nom')].map((n) => n.textContent),
    };
  });
  expect(r).toEqual({ appels: [], boutons: 0, noms: DEUX });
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
