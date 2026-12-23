// Module Achats « Fournisseurs » : un test par critère (le nom commence par son numéro), avec une capture par point.
//  12/12/2026 : l'IBAN n'est plus qu'une INFORMATION (plus d'état, de pastille, de cadre « IBAN suspects », de bouton « J'ai vérifié », de filtre ou de colonne « État »).
//  I10 une ligne par fournisseur (IBAN montré en groupes de 4, « + N autres » qui déplie ses IBAN, compteur) ; I11 plus aucun geste IBAN ; I15 pas de défilement horizontal ;
//  I17 cas vide et cas d'erreur ; F2 lectures ; F3 recherche ; F4 tri ; F10/F11 export ; F13 accès non réglé ; A35 sans IBAN ; A49 « + Fournisseur » ; A39 colonnes et filtres.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase, voir js/os/acces-base.js) : aucun appel réseau réel. Adresses construites dans le test (aucune adresse d'exemple dans l'appli).
// La connexion est celle d'une base « porte » (Cloud SQL) : la création d'un fournisseur part vers /action/creer_fournisseur de la base, avec le badge.
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, allerA, attendreCalme, ecrireDocument, ouvrirSectionReglages, cocherFiltre } from './outils.js';
import { jeuDemo } from '../fixtures/achats/fournisseurs.js';
import { AN, AVANT, colonneCout, libelleCout } from './_couts-hausses.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';
const ligne = (page, cle) => page.locator(`tr.ligne-liste[data-cle="${cle}"]`);

/** Pose la connexion (réglages enregistrés) et le faux réseau de la base AVANT l'ouverture de l'appli. `jeu` : { file, fournisseurs } (les lignes de la vue des IBAN lus sur les factures, et les fiches). */
async function poserBase(page, jeu = jeuDemo(), claims = { role: 'authenticated', espace_base: 'espace-essai' }, fiche = FICHE()) {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', fiche);
  await page.addInitScript(([donnees, c]) => {
    const etat = JSON.parse(JSON.stringify(donnees));
    window.__requetes = [];
    window.__mode = {};
    let compteur = 0;
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: c,
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const corps = init.body ? JSON.parse(init.body) : null;
        window.__requetes.push({ hote: u.hostname, chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method, corps, autorisation: (init.headers || {}).Authorization });
        const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
        const pageDe = (lignes) => {
          const debut = Number(u.searchParams.get('offset') || 0); const lot = Number(u.searchParams.get('limit') || 1000);
          const part = lignes.slice(debut, debut + lot);
          return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
        };
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') { compteur += 1; return rep(200, `ticket-${compteur}`); }
        if (u.pathname.startsWith('/rest/v1/')) {
          if (window.__mode.lecture === 'panne') return rep(500, { message: 'panne simulée' });
          if (window.__mode.vide) return pageDe([]);
          if (u.pathname.endsWith('/factures')) return pageDe(factsDe(etat.file));
          if (u.pathname.endsWith('/fournisseurs')) return pageDe(etat.fournisseurs);
          return rep(404, { message: 'inconnu' });
        }
        // La porte de la base (/action/<nom>) : l'annuaire officiel (réponse inventée) et la création d'un fournisseur.
        if (u.hostname === 'base.exemple.test' && u.pathname.startsWith('/action/')) {
          compteur += 1;
          const nom = u.pathname.slice('/action/'.length);
          // A49 (028) : l'annuaire officiel (réponse inventée) et la création d'un fournisseur, comme la vraie fonction creer_fournisseur.
          if (nom === 'chercher_entreprise') return rep(200, window.__mode.annuaire ?? { ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', actif: true });
          if (nom === 'creer_fournisseur') {
            const siren = corps.siren.slice(0, 9);
            // La vue `fournisseurs` du faux réseau n'a pas le SIREN : on le prend aussi dans la file (comme la vraie table).
            const existe = etat.fournisseurs.find((x) => x.siren === siren) || etat.file.map((x) => ({ id: x.fournisseur_id, siren: x.siren })).find((x) => x.siren === siren);
            if (existe) return rep(409, { code: 'fournisseur_existe', message: 'Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.', details: existe.id, hint: null });
            const id = `f-cree-${compteur}`;
            etat.fournisseurs.push({ id, siren, nom: corps.nom });
            return rep(200, { ok: true, fournisseur_id: id });
          }
          return rep(404, { code: 'action_inconnue', message: 'Action inconnue.' });
        }
        return rep(200, { ok: false });
      },
    };
  }, [jeu, claims]);
}
const ouvrir = async (page) => { await connecter(page, undefined, { route: ROUTE }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const requetes = (page) => page.evaluate(() => window.__requetes);
const compteur = (page) => page.locator('.compteur-liste');
/** Aucun webhook, aucun ticket, aucun envoi d'e-mail : seulement la porte. */
const horsPorte = async (page) => (await requetes(page)).filter((r) => r.hote === 'hook.exemple.test' || r.chemin.includes('demander_ticket') || /courriel|email|mail/i.test(r.chemin));

test('I10 une ligne par fournisseur : l’IBAN montré en groupes de 4, « + 1 autre » qui déplie ses IBAN, le compteur, et plus aucun état ni geste IBAN', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.getByRole('heading', { name: 'Fournisseurs', level: 1 })).toBeVisible();
  await expect(compteur(page)).toHaveText('4 fournisseurs');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  // Par défaut : la dernière facture la plus récente d'abord.
  await expect(page.locator('tr.ligne-liste .cellule-nom')).toHaveText(['Quincaillerie Fictive', 'Aciers Exemple', 'Négoce Démo', 'Béton Démo']);
  await expect(ligne(page, 'f-aciers').locator('[data-role="iban-montre"]')).toHaveText('FR76 3000 6000 0112 3456 7890 189');
  // Quincaillerie : l'IBAN montré est le plus récent ; « + 1 autre » déplie ses deux IBAN, chacun avec sa date.
  await expect(ligne(page, 'f-quinc').locator('[data-role="iban-montre"]')).toHaveText('BE68 5390 0754 7034');
  const autres = ligne(page, 'f-quinc').locator('[data-action="autres-iban"]');
  await expect(autres).toHaveText('+ 1 autre');
  await expect(autres).toHaveAttribute('aria-expanded', 'false');
  await expect(ligne(page, 'f-aciers').locator('[data-action="autres-iban"]')).toHaveCount(0);
  await capturer(page, info, 'I10-liste');
  await autres.click();
  const liste = page.locator('[data-role="ibans-fournisseur"]');
  await expect(liste.locator('li')).toHaveCount(2);
  await expect(liste.locator('li').nth(0)).toContainText('BE68 5390 0754 7034');
  await expect(liste.locator('li').nth(1)).toContainText('NL91 ABNA 0417 1643 00');
  await expect(liste.locator('li').nth(1)).toContainText('vu le 10/11/2026');
  await expect(ligne(page, 'f-quinc').locator('[data-action="autres-iban"]')).toHaveAttribute('aria-expanded', 'true');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I10-autres-deplies');
  // Plus d'état, de pastille, de cadre rouge ni de bouton de vérification : l'IBAN est une simple information.
  await expect(page.locator('[data-role="pastille-iban"], [data-role="cadre-suspects"], [data-action="verifier-iban"]')).toHaveCount(0);
  await expect(page.locator('thead th[data-colonne="etat"]')).toHaveCount(0);
  await expect(page.locator('.page-fournisseurs')).not.toContainText(/suspect|à vérifier|vérifié|confirm|révoqu/i);
});

test('F2 les lectures nomment leurs colonnes, sont triées, ne contiennent aucune étoile et n\'envoient que le badge à la base ; plus aucune lecture de confirmation d’IBAN', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const lectures = (await requetes(page)).filter((r) => r.chemin.startsWith('/rest/v1/') && !r.chemin.includes('/rpc/'));
  const de = (nom) => lectures.find((r) => r.chemin === `/rest/v1/${nom}` && (nom !== 'factures' || String(r.requete.select).includes('iban_normalise')));
  expect(de('factures').requete.select).toBe('id,fournisseur_siren,iban_normalise,statut,date_facture,created_at');
  expect(de('factures').requete.order).toBe('created_at.desc,id.asc');
  expect(de('fournisseurs').requete.select).toBe('id,siren,nom'); // A35 : le SIREN des fournisseurs qui n'ont encore aucun IBAN
  expect(de('fournisseurs').requete.order).toBe('id.asc');
  for (const table of ['ibans_confirmes', 'ibans_faux', 'ibans_saisis', 'v_ibans_saisis_etat', 'v_factures_ibans_arrivee']) expect(de(table)).toBeUndefined();
  for (const r of lectures) { expect(r.requete.select).not.toContain('*'); expect(r.methode).toBe('GET'); expect(r.autorisation).toBe('Bearer jeton-fictif'); }
});

test('F3 la recherche cherche dans le nom, le SIREN et les IBAN (avec ou sans espaces) ; le filtre « Fournisseur » pose une pastille ; « Tout effacer » rend tout', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
  await recherche.fill('negoce');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(compteur(page)).toHaveText('1 sur 4 fournisseurs');
  await recherche.fill('FR76 3000 6000 0112');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(ligne(page, 'f-aciers')).toBeVisible();
  await recherche.fill('NL91 ABNA'); // l'autre IBAN de la Quincaillerie (pas celui montré)
  await expect(ligne(page, 'f-quinc')).toBeVisible();
  await recherche.fill('900000003');
  await expect(ligne(page, 'f-beton')).toBeVisible();
  await recherche.fill('zzzz');
  await expect(page.locator('[data-etat="sans-resultat"]')).toContainText('Aucun fournisseur ne correspond à ta recherche.');
  await capturer(page, info, 'F3-sans-resultat');
  await page.locator('[data-action="tout-effacer"]').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await expect(recherche).toHaveValue('');
  await page.locator('[data-action="filtres"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByLabel('IBAN suspect', { exact: true })).toHaveCount(0); // plus de filtre par état
  await cocherFiltre(fenetre.getByRole('checkbox', { name: 'Négoce Démo' }));
  await cocherFiltre(fenetre.getByRole('checkbox', { name: 'Béton Démo' }));
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(page.locator('.pastille-filtre')).toHaveCount(2);
  await expect(page.locator('[data-action="filtres"] .compteur-filtres')).toHaveText('2');
  await capturer(page, info, 'F3-filtre-fournisseur');
  await page.getByRole('button', { name: 'Retirer le filtre : Fournisseur : Négoce Démo' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await page.locator('[data-action="filtres"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  await expect(page.locator('.pastille-filtre')).toHaveCount(0);
});

test('F4 le tri « Nom » range les fournisseurs, la flèche inverse le sens, et le choix est gardé au rechargement', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const noms = () => page.locator('tr.ligne-liste .cellule-nom').allTextContents();
  await page.getByRole('combobox', { name: 'Trier par' }).selectOption('nom');
  expect(await noms()).toEqual(['Aciers Exemple', 'Béton Démo', 'Négoce Démo', 'Quincaillerie Fictive']);
  await page.locator('[data-action="inverser-tri"]').click();
  expect(await noms()).toEqual(['Quincaillerie Fictive', 'Négoce Démo', 'Béton Démo', 'Aciers Exemple']);
  await page.reload();
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Trier par' })).toHaveValue('nom');
  expect(await noms()).toEqual(['Quincaillerie Fictive', 'Négoce Démo', 'Béton Démo', 'Aciers Exemple']);
});

test('I17 cas vide : aucune ligne dans la base : la phrase qui explique d\'où viennent les fournisseurs, sans tableau ni barre', async ({ page }, info) => {
  await poserBase(page, { file: [], fournisseurs: [] });
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun fournisseur pour l’instant. Ils apparaissent quand une facture dont le fournisseur est identifié est lue, ou avec le bouton « + Fournisseur ».');
  await expect(page.locator('table')).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toBeHidden();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I17-vide');
});

test('I17 cas d\'erreur : une panne de la base à l\'ouverture donne un message clair, et « Réessayer » relit', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la base simulée répond par une erreur serveur' });
  await poserBase(page);
  await page.addInitScript(() => { window.__mode = { lecture: 'panne' }; });
  await connecter(page, undefined, { route: ROUTE, attendreAccueil: true });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger les fournisseurs. Vérifie ta connexion, puis réessaie.');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I17-erreur');
  await page.evaluate(() => { window.__mode.lecture = null; });
  await page.locator('[data-action="reessayer"]').click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
});

test('F3b un sigle se trouve avec ou sans ses points : « xyz » trouve « X.Y.Z. », « x.y.z » trouve « XYZ » ; un SIREN reste cherché tel quel', async ({ page }, info) => {
  const jeu = JSON.parse(JSON.stringify(jeuDemo()).replaceAll('Quincaillerie Fictive', 'X.Y.Z. Fictive'));
  await poserBase(page, jeu);
  await ouvrir(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
  for (const saisie of ['xyz', 'X.Y.Z.', 'x. y. z', 'xyz fic']) {
    await recherche.fill(saisie);
    await expect(page.locator('tr.ligne-liste'), saisie).toHaveCount(1);
    await expect(ligne(page, 'f-quinc'), saisie).toBeVisible();
  }
  await recherche.fill('xyz');
  await capturer(page, info, 'F3b-sigle-sans-points');
  await recherche.fill('9000000.04');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(0);
});

test('I18 « Exporter » télécharge la liste affichée en CSV : une ligne par IBAN, colonne « État » vide, jamais d\'IBAN dans le fichier', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('i');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-fournisseurs"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^fournisseurs-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  // Idée 33 puis N3-B (cas 3 du 02/12/2026) : la vue du faux réseau est inconnue (404, F4) : les deux colonnes de surcoût restent VIDES (jamais de texte dans une
  // colonne de chiffres) et la dernière colonne, « Remarque », dit pourquoi en toutes lettres.
  expect(contenu.startsWith('﻿Fournisseur;SIREN;État;Nombre de factures;Dernière facture;Total dépensé HT (€);'+[AN, AVANT].flatMap((a) => [`${libelleCout(a)} (€)`, `${libelleCout(a)} (%)`]).join(';')+';Remarque;Nom court;Articles en négociation;Sans nouvelles depuis (jours);Articles à décider;Articles terminés;Avoir envisageable (€);À relancer (jours);Coût de la hausse récente (€)\r\n')).toBe(true); // 062 : « Nom court », puis les négociations, en dernier ; colonne « État » gardée vide (12/12/2026)
  expect(contenu).not.toMatch(/IBAN vérifié|IBAN suspect|IBAN à vérifier/); // 12/12/2026 : la colonne « État » est gardée, vide
  expect(contenu).toContain('Quincaillerie Fictive;900000004;;2;22/11/2026;;;;;;"Total dépensé : pas disponible pour l’instant ; Le coût des hausses n\'est pas encore installé dans la base de cette maison. ; Articles en négociation, à décider et terminés : pas disponible pour l’instant"'); // ce jeu n'a pas la vue des négociations : le fichier le dit
  expect(contenu).not.toMatch(/FR\d\d|DE\d\d|NL\d\d|BE\d\d/);
});

test('F11 Réglages > Achats : la section « Sauvegarde des fournisseurs » télécharge la liste complète (une ligne par IBAN)', async ({ page }, info) => {
  await poserBase(page);
  await connecter(page, undefined, { route: 'reglages' });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click(); // depuis le 26/11/2026, la sauvegarde de chaque module est repliée sous « Sauvegardes séparées »
  await expect(page.locator('#reglages-export-achatsfournisseurs')).toContainText('Les coordonnées bancaires n’y figurent jamais.');
  await capturer(page, info, 'F11-reglages');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-achatsfournisseurs"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^fournisseurs-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  expect(contenu.split('\r\n').filter(Boolean)).toHaveLength(5); // en-têtes + 4 fournisseurs (une ligne par fournisseur)
  expect(contenu).toContain('Béton Démo;900000003;;1;02/10/2026');
});

test('F13 accès non réglé : aucun appel à la base, aucune donnée ; le menu mène à l\'écran', async ({ page }) => {
  await connecter(page);
  await allerA(page, 'Fournisseurs');
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(0);
});

/** Jeu de démonstration + un fournisseur qui n'a encore aucun IBAN (fiche lue dans la table des fournisseurs seulement). */
const jeuAvecSansIban = () => { const j = jeuDemo(); j.fournisseurs = [...j.fournisseurs, { id: 'f-bois', siren: '900000009', nom: 'Bois Sans Iban' }]; return j; };

// N3-B, 2e partie (règle du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase ni de tiret seul dans la case).
/** La zone contient `nombre` « – ⓘ » ; chacun montre « – » (seul texte visible) et sa bulle dit `bulle`. */
async function attendreTiretInfo(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}
test('A35-3 B7-liste un fournisseur sans IBAN est visible : « – » suivi d’un ⓘ dans la colonne IBAN et dans « Factures » (les bulles disent ce qui est vrai), rangé en dernier, compté et trouvé par la recherche', async ({ page }, info) => {
  await poserBase(page, jeuAvecSansIban());
  await ouvrir(page);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(5);
  await expect(compteur(page)).toHaveText('5 fournisseurs');
  const bois = ligne(page, 'f-bois');
  await expect(bois).toBeVisible();
  await expect(page.locator('tr.ligne-liste').last()).toHaveAttribute('data-cle', 'f-bois');
  await expect(bois.locator('.cellule-nom')).toHaveText('Bois Sans Iban');
  await expect(bois).toContainText('SIREN 900000009');
  // Règle du 02/12/2026 : « – » suivi d'un ⓘ qui dit pourquoi, jamais une case vide.
  await attendreTiretInfo(bois.locator('td.col-iban'), 'Aucun IBAN lu sur les factures de ce fournisseur.');
  // « Factures » : le nombre est inconnu parce qu'aucune facture portant un IBAN n'a été lue (jamais « les factures n'ont pas pu être lues », qui serait faux ici).
  await attendreTiretInfo(bois.locator('td.col-factures'), 'Nombre de factures inconnu : aucune facture portant un IBAN n’a été lue pour ce fournisseur.');
  expect(await bois.innerText()).not.toContain('—');
  // Le ⓘ ouvre sa bulle, jamais la fiche ; la recherche ne lit pas le texte des bulles.
  await bois.locator('td.col-iban button[data-role="info"]').click();
  await expect(bois.locator('td.col-iban [role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await bois.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A35-3-sans-iban');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('bois');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(compteur(page)).toHaveText('1 sur 5 fournisseurs');
});

// A49 (29/11/2026, migration 028) : « + Fournisseur » avant toute facture. SIREN et IBAN d'essai inventés (banque 199xx) ; l'annuaire officiel est simulé.
const fenetreFournisseur = (page) => page.locator('[data-role="fenetre-fournisseur"]');
const creations = async (page) => (await requetes(page)).filter((r) => r.chemin === '/action/creer_fournisseur').map((r) => r.corps);

test('A49-1 « + Fournisseur » : bouton jaune, fenêtre (SIREN ou SIRET, nom, ville, e-mail) pré-remplie par l’annuaire ; plus d’IBAN ni de case « vérifié » ; le fournisseur créé apparaît sans IBAN', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const plus = page.locator('[data-action="nouveau-fournisseur"]');
  await expect(plus).toHaveText('Fournisseur');
  await expect(plus).toHaveClass(/bouton-principal/);
  await expect(plus).toBeEnabled();
  await plus.click();
  const f = fenetreFournisseur(page);
  await expect(f).toBeVisible();
  await capturer(page, info, 'A49-1-fenetre-vide');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Indique le SIREN (9 chiffres) ou le SIRET (14 chiffres).');
  await f.locator('[data-champ="numero-fournisseur"]').fill('123 456 789');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Ce SIREN n’est pas valide : vérifie-le chiffre par chiffre.');
  await f.locator('[data-champ="numero-fournisseur"]').fill('123 456 782');
  await expect(f.locator('[data-role="annuaire"]')).toContainText('Trouvé dans l’annuaire officiel');
  await expect(f.locator('[data-champ="nom-fournisseur"]')).toHaveValue('MATERIAUX ESSAI');
  await expect(f.locator('[data-champ="ville-fournisseur"]')).toHaveValue('VALMORAN');
  await f.locator('[data-champ="email-fournisseur"]').fill('compta@exemple.test');
  await expect(f.locator('[data-champ="iban-fournisseur"], [data-champ="verifie-telephone"]')).toHaveCount(0);
  await expect(f).not.toContainText(/IBAN|téléphone|confirm|révoqu|Annuler/i);
  await capturer(page, info, 'A49-1-fenetre-remplie');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f).toHaveCount(0);
  expect(await creations(page)).toEqual([{ siren: '123456782', nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', email: 'compta@exemple.test' }]);
  const cree = page.locator('tr.ligne-liste', { hasText: 'MATERIAUX ESSAI' });
  await expect(cree).toBeVisible();
  await attendreTiretInfo(cree.locator('td.col-iban'), 'Aucun IBAN lu sur les factures de ce fournisseur.');
  await expect(page.locator('#toasts')).toContainText('Fournisseur ajouté : MATERIAUX ESSAI');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A49-1-cree');
  expect(await horsPorte(page)).toEqual([]);
});

test('A49-3 SIREN déjà connu refusé, « Ouvrir sa fiche » montre sa ligne ; annuaire muet, rien n’est bloqué ; un fournisseur sans e-mail ni ville se crée', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__mode.annuaire = { ok: true, disponible: false }; });
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  const f = fenetreFournisseur(page);
  await f.locator('[data-champ="numero-fournisseur"]').fill('900000001');
  await expect(f.locator('[data-role="annuaire"]')).toContainText('ne répond pas');
  await f.locator('[data-champ="nom-fournisseur"]').fill('Doublon Essai');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f.locator('[data-erreur="fenetre"]')).toContainText('Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.');
  await capturer(page, info, 'A49-3-doublon');
  await f.locator('[data-action="ouvrir-fiche-existante"]').click();
  await expect(f).toHaveCount(0);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(ligne(page, 'f-aciers')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('');
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  await f.locator('[data-champ="numero-fournisseur"]').fill('123456782');
  await f.locator('[data-champ="nom-fournisseur"]').fill('Sans Case Essai');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f).toHaveCount(0);
  expect((await creations(page)).at(-1)).toEqual({ siren: '123456782', nom: 'Sans Case Essai' });
  await expect(page.locator('tr.ligne-liste', { hasText: 'Sans Case Essai' })).toBeVisible();
  await capturer(page, info, 'A49-3-sans-iban');
});

test('A49-4 chez Supabase (base de la maison) : « + Fournisseur » grisé, la raison écrite dessous', async ({ page }, info) => {
  await poserBase(page, jeuDemo(), undefined, { ...FICHE(), adresseBase: https('abcdefghijklmnop.supabase.co') });
  await ouvrir(page);
  const plus = page.locator('[data-action="nouveau-fournisseur"]');
  await expect(plus).toBeDisabled();
  await expect(page.locator('[data-role="raison-plus"]')).toHaveText('Pas encore possible avec cette base.');
  await capturer(page, info, 'A49-4-supabase-grise');
});

// 23/12/2026 : sur un poste lent, le curseur revenait au SIREN juste après l'ouverture, et le nom tapé partait dans la mauvaise case.
test('A49-5 « Nouveau fournisseur » : le curseur est posé sur le SIREN à l’ouverture, mais n’y revient pas si la personne est déjà dans « Nom »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const f = fenetreFournisseur(page);
  const numero = f.locator('[data-champ="numero-fournisseur"]');
  const nom = f.locator('[data-champ="nom-fournisseur"]');
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  await expect(numero).toBeFocused();
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(f).toHaveCount(0);
  // La personne va dans « Nom » dès que la fenêtre existe, avant la première image affichée (ce que fait un poste lent, sans dépendre de sa vitesse).
  await page.evaluate(() => {
    window.__deuxImages = new Promise((fini) => {
      new MutationObserver((_, o) => {
        const champ = document.querySelector('[data-champ="nom-fournisseur"]');
        if (!champ) return;
        o.disconnect();
        champ.focus();
        requestAnimationFrame(() => requestAnimationFrame(fini));
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  await page.evaluate(() => window.__deuxImages);
  await page.keyboard.type('Doublon Essai');
  await expect(nom).toHaveValue('Doublon Essai');
  await expect(numero).toHaveValue('');
});

test('R3 « Ouvrir sa fiche » depuis « Négociations » (sans onglets) repasse sur « Tous les fournisseurs » avant de chercher la ligne', async ({ page }) => {
  await poserBase(page);
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/achatsfournisseurs/liste/negociations'; });
  await expect(page.locator('.page-fournisseurs .bouton-vue-nom')).toHaveText('Négociations');
  await page.evaluate(() => { window.__mode.annuaire = { ok: true, disponible: false }; });
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  const f = fenetreFournisseur(page);
  await f.locator('[data-champ="numero-fournisseur"]').fill('900000001');
  await f.locator('[data-champ="nom-fournisseur"]').fill('Doublon Essai');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await f.locator('[data-action="ouvrir-fiche-existante"]').click();
  await expect(page.locator('.page-fournisseurs .bouton-vue-nom')).toHaveText('Tous les fournisseurs');
  await expect(page).toHaveURL(/#\/achatsfournisseurs\/liste$/);
  await expect(ligne(page, 'f-aciers')).toBeVisible();
});

// Relecture Fable PR 831 : un autre numéro vide ce que l'annuaire avait mis pour le précédent (jamais le nom de l'entreprise A sur l'entreprise B) ; ce que la personne a tapé reste.
test('A49-7 changer de SIREN vide le nom et la ville pré-remplis pour l’ancien numéro ; un nom tapé à la main est gardé', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  const f = fenetreFournisseur(page);
  await f.locator('[data-champ="numero-fournisseur"]').fill('123456782');
  await expect(f.locator('[data-champ="nom-fournisseur"]')).toHaveValue('MATERIAUX ESSAI');
  await expect(f.locator('[data-champ="ville-fournisseur"]')).toHaveValue('VALMORAN');
  // L'entreprise B : l'annuaire ne répond pas ; le nom et la ville de A ne doivent pas rester.
  await page.evaluate(() => { window.__mode.annuaire = { ok: true, disponible: false }; });
  await f.locator('[data-champ="numero-fournisseur"]').fill('222222226');
  await expect(f.locator('[data-role="annuaire"]')).toContainText('ne répond pas');
  await expect(f.locator('[data-champ="nom-fournisseur"]')).toHaveValue('');
  await expect(f.locator('[data-champ="ville-fournisseur"]')).toHaveValue('');
  await capturer(page, info, 'A49-7-numero-change');
  // Un nom tapé à la main n'est jamais effacé par un changement de numéro ; l'annuaire remplit seulement ce qui est vide.
  await f.locator('[data-champ="nom-fournisseur"]').fill('Mon Nom Essai');
  await page.evaluate(() => { window.__mode.annuaire = { ok: true, disponible: true, trouve: true, nom: 'AUTRE ESSAI', ville: 'AUTREVILLE', actif: true }; });
  await f.locator('[data-champ="numero-fournisseur"]').fill('123456782');
  await expect(f.locator('[data-champ="ville-fournisseur"]')).toHaveValue('AUTREVILLE');
  await expect(f.locator('[data-champ="nom-fournisseur"]')).toHaveValue('Mon Nom Essai');
});

// ---------------------------------------------------------------- A39 partie 2 (30/11/2026) : l'écran Fournisseurs en « vue table », comme Factures (PR 829) :
// une ligne par fournisseur ; chaque colonne se filtre selon son type dans « Filtres » (un groupe par colonne, dans l'ordre) ; l'entonnoir de l'en-tête ouvre son groupe
// et devient coloré quand la colonne est filtrée ; chaque colonne se trie (second clic : sens inverse) ; la ligne ouvre la fiche du fournisseur (A53, inchangé).
const entonnoir = (page, col) => page.locator(`[data-action="filtrer-colonne"][data-colonne="${col}"]`);
const fenetreA39 = (page) => page.getByRole('dialog');
const appliquer = (page) => fenetreA39(page).getByRole('button', { name: 'Appliquer' }).click();
const lignesA39 = (page) => page.locator('tr.ligne-liste');

test('A39-2-1 une ligne par fournisseur, une colonne par information, en-têtes visibles et cliquables (téléphone compris)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(lignesA39(page)).toHaveCount(4);
  const colonnes = await page.locator('thead th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne));
  expect(colonnes).toEqual(['fournisseur', 'iban', 'factures', 'total', colonneCout(AN), colonneCout(AVANT), 'negociation', 'nouvelles']);
  for (const col of colonnes) await expect(page.locator(`[data-tri="${col === 'fournisseur' ? 'nom' : col}"]`)).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A39-2-1-une-ligne-par-fournisseur');
});

test('A39-2-2 « Filtres » : un groupe par colonne, dans l\'ordre, chacun du bon type ; l\'entonnoir ouvre son groupe et devient coloré', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  const groupes = await fenetreA39(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => `${e.dataset.groupe}:${e.dataset.type}`));
  expect(groupes).toEqual(['favoris:valeurs', 'fournisseur:valeurs', 'iban:contient', 'factures:montant', 'total:date', `${colonneCout(AVANT)}:montant`, 'recent:montant', 'negociation:valeurs']);
  await expect(fenetreA39(page).locator('[data-groupe="fournisseur"] .liste-a-cases')).toHaveCount(1); // 4 fournisseurs (plus de 3) : liste déroulante à cases
  await expect(fenetreA39(page).locator('[data-groupe="fournisseur"] input[type="checkbox"]')).toHaveCount(4);
  await expect(fenetreA39(page).locator('[data-groupe="factures"] .filtre-unite')).toHaveCount(0); // un nombre de factures, pas des euros
  await capturer(page, info, 'A39-2-2-filtres-par-colonne');
  await page.keyboard.press('Escape');
  await expect(fenetreA39(page)).toHaveCount(0);
  // Fournisseur : valeurs.
  await entonnoir(page, 'fournisseur').click();
  await cocherFiltre(fenetreA39(page).locator('[data-groupe="fournisseur"]').getByRole('checkbox', { name: 'Négoce Démo' }));
  await appliquer(page);
  await expect(lignesA39(page)).toHaveCount(1);
  await expect(entonnoir(page, 'fournisseur')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'fournisseur')).toHaveClass(/est-filtree/);
  const fond = (col) => entonnoir(page, col).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('fournisseur')).not.toBe(await fond('iban'));
  await expect(page.locator('.pastille-filtre')).toContainText('Fournisseur : Négoce Démo');
  await capturer(page, info, 'A39-2-2-entonnoir-colore');
  await page.getByRole('button', { name: 'Retirer le filtre : Fournisseur : Négoce Démo' }).click();
  await expect(lignesA39(page)).toHaveCount(4);
  // IBAN : contient (tous ses IBAN, avec ou sans espaces).
  await entonnoir(page, 'iban').click();
  await expect(fenetreA39(page).getByLabel('IBAN : contient')).toBeFocused();
  await fenetreA39(page).getByLabel('IBAN : contient').fill('nl91 abna');
  await appliquer(page);
  await expect(lignesA39(page)).toHaveCount(1);
  await expect(ligne(page, 'f-quinc')).toBeVisible();
  await page.locator('.pastille-filtre .pastille-retrait').first().click();
  // Factures : de … à ….
  await entonnoir(page, 'factures').click();
  await expect(fenetreA39(page).getByLabel('Factures : de')).toBeFocused();
  await fenetreA39(page).getByLabel('Factures : de').fill('2');
  await appliquer(page);
  await expect(lignesA39(page)).toHaveCount(3); // Aciers (4), Négoce (2) et Quincaillerie (2)
  await expect(page.locator('.pastille-filtre')).toContainText('Au moins 2 factures');
  await expect(entonnoir(page, 'factures')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'iban')).toHaveAttribute('data-filtree', 'non');
});

test('I15 pas de défilement horizontal : liste, « + 1 autre » déplié et fenêtre « + Fournisseur » ouverte', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await ligne(page, 'f-quinc').locator('[data-action="autres-iban"]').click();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.locator('[data-action="nouveau-fournisseur"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I15-fenetre-ouverte');
});

test('A39-2-3 chaque colonne se trie par son en-tête ; un second clic inverse ; cliquer l\'entonnoir ne trie pas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const noms = () => page.locator('tr.ligne-liste .cellule-nom').allTextContents();
  for (const [col, tri] of [['iban', 'iban'], ['factures', 'factures'], ['fournisseur', 'nom']]) {
    await page.locator(`[data-tri="${tri}"]`).click();
    await expect(page.locator(`th[data-colonne="${col}"]`)).not.toHaveAttribute('aria-sort', 'none');
    await expect(page.locator('th[aria-sort="ascending"], th[aria-sort="descending"]')).toHaveCount(1);
  }
  await expect(page.locator('th[data-colonne="fournisseur"]')).toHaveAttribute('aria-sort', 'ascending');
  expect(await noms()).toEqual(['Aciers Exemple', 'Béton Démo', 'Négoce Démo', 'Quincaillerie Fictive']);
  await page.locator('[data-tri="nom"]').click();
  await expect(page.locator('th[data-colonne="fournisseur"]')).toHaveAttribute('aria-sort', 'descending');
  expect(await noms()).toEqual(['Quincaillerie Fictive', 'Négoce Démo', 'Béton Démo', 'Aciers Exemple']);
  await entonnoir(page, 'iban').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('th[data-colonne="fournisseur"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('th[data-colonne="iban"]')).toHaveAttribute('aria-sort', 'none');
  await capturer(page, info, 'A39-2-3-tri-colonne');
});

test('A39-2-4 la ligne ouvre toujours la fiche du fournisseur, filtre posé', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await entonnoir(page, 'factures').click();
  await fenetreA39(page).getByLabel('Factures : de').fill('2');
  await appliquer(page);
  await expect(lignesA39(page)).toHaveCount(3);
  await ligne(page, 'f-negoce').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page.locator('[data-role="fiche-fournisseur"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Négoce Démo');
  await capturer(page, info, 'A39-2-4-ligne-ouvre-fiche');
});

// 30/11/2026 (Jérôme) : plus de paragraphe d'explication sous le titre, une icône ⓘ juste après le titre ; texte court (20 mots au plus), au survol, au focus clavier et au toucher.
test('I30-2 Fournisseurs : l’icône ⓘ après le titre porte un texte court, lisible au focus et au toucher', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.page-explication')).toHaveCount(0);
  const tete = page.locator('.page-tete .titre-avec-aide');
  const icone = tete.locator('[data-role="info"]');
  await expect(icone).toBeVisible();
  const bulle = icone.locator('.bulle-info');
  await expect(bulle).toBeHidden();
  await expect(bulle).toHaveText('Les fournisseurs et les IBAN lus sur leurs factures. L’IBAN est une simple information.');
  expect('Les fournisseurs et les IBAN lus sur leurs factures. L’IBAN est une simple information.'.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length).toBeLessThanOrEqual(20);
  await icone.focus(); // clavier
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  await icone.click(); // souris ou doigt
  await expect(bulle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'I30-2-info-titre');
});
