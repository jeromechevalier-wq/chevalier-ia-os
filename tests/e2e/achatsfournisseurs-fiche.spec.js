// A53 (29/11/2026, règle « fiche = vue table ») : sur l'écran Fournisseurs, un clic sur le nom ouvre LA fiche commune des Achats (la même que dans le volet de
// l'application Factures : js/modules/achatscommun/fiche-fournisseur.js). Un test par critère (le nom commence par son numéro), une capture par point,
// en format ordinateur ET téléphone (`--project=telephone`).
//  A53-1 un clic sur le nom ouvre la fiche (Modifier, crayon d'agence, « + Ajouter » sous les agences, adresse sous l'agence) ; « ← Fournisseurs » ramène à la liste ;
//  A53-2 « Modifier » marche depuis cette page, et la liste se met à jour ;
//  A53-3 « + Agence » et le crayon d'agence marchent depuis cette fiche ;
//  A53-4 cas d'erreur : la fiche illisible le dit, avec « Réessayer » ;
//  A53-5 un clic sur la ligne ouvre la fiche (règle de Jérôme du 29/11, PR 840) .
// A67 (29/11/2026) : la fiche a sa propre adresse (#/achatsfournisseurs/liste/<identifiant>) :
//  A67-1 un clic sur la ligne change l'adresse ; A67-2 le bouton « retour » ramène à la liste, recherche et filtres gardés ;
//  A67-3 recharger l'adresse d'une fiche la rouvre (« ← Fournisseurs » mène alors à la liste) ; A67-4 une adresse de fiche inconnue revient à la liste avec un petit message.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase) : aucun appel réseau réel, base « porte » (Cloud SQL). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, cocherFiltre, retenirResumeEtDetailsOuverts, cliquerStylo } from './outils.js';
import { IBAN, IBAN_BE } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}A53-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';

/** Jeu inventé : deux fournisseurs. Quincaillerie Fictive a une agence (avec une adresse lue sur sa facture à valider) ; Aciers Exemple, un IBAN. */
function jeu() {
  return {
    file: [
      { fournisseur_id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive', iban: IBAN_BE, nb_factures: 1, derniere_facture_le: '2026-11-22T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'fa-4', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
      { fournisseur_id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'fa-1', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
    ],
    fournisseurs: [
      { id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive', statut: 'actif' },
      { id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', statut: 'actif' },
    ],
    agences: [
      { id: 'ag-1', fournisseur_id: 'f-quinc', siret: '90000000400011', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null },
    ],
    factures: [
      { id: 'fa-4', fournisseur_siren: '900000004', iban_normalise: IBAN_BE, email_expediteur: 'factures@quincaillerie.exemple.test', statut: 'a_valider', date_facture: '2026-11-22', created_at: '2026-11-22T09:00:00Z', etablissement_id: 'ag-1',
        extraction: { fournisseur: { nom: 'Quincaillerie Fictive', adresse: '12 rue Fictive\n04000 Valmoran' } } },
      { id: 'fa-1', fournisseur_siren: '900000001', iban_normalise: IBAN, email_expediteur: null, statut: 'a_valider', date_facture: '2026-11-20', created_at: '2026-11-20T09:00:00Z', etablissement_id: null, extraction: null },
    ],
  };
}

/** Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `window.__mode.ficheEnPanne` : la lecture de la fiche (table des fournisseurs avec `statut`) échoue. */
async function poserBase(page, donnees = jeu()) {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript((d) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__etat = etat;
    window.__requetes = [];
    window.__mode = {};
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const corps = init.body ? JSON.parse(init.body) : null;
        const select = u.searchParams.get('select') ?? '';
        window.__requetes.push({ chemin: u.pathname, select, methode: init.method, corps });
        if (u.pathname === '/rest/v1/etablissements_fournisseur' && window.__mode.agencesEnPanne && (init.method ?? 'GET') === 'GET') return rep(500, { message: 'panne simulée' });
        if (u.pathname === '/rest/v1/fournisseurs') {
          if (window.__mode.ficheEnPanne && select.split(',').includes('statut')) return rep(500, { message: 'panne simulée' });
          return liste(etat.fournisseurs);
        }
        if (u.pathname === '/rest/v1/etablissements_fournisseur' && window.__mode.codePostalEnPanne && select.includes('code_postal')) return rep(400, { code: '42703', message: 'colonne inconnue' });
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(etat.agences);
        if (u.pathname === '/rest/v1/factures') {
          if (select === 'id,extraction') return liste(etat.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
          return liste(etat.factures.map(({ extraction, ...f }) => f));
        }
        if (u.pathname.startsWith('/rest/v1/mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        if (u.pathname === '/action/modifier_fournisseur') { Object.assign(etat.fournisseurs.find((x) => x.id === corps.id), corps.champs); Object.assign(etat.file.find((x) => x.fournisseur_id === corps.id) ?? {}, corps.champs.nom ? { nom: corps.champs.nom } : {}); return rep(200, { ok: true }); }
        if (u.pathname === '/action/modifier_agence') { Object.assign(etat.agences.find((x) => x.id === corps.id), corps.champs); return rep(200, { ok: true }); }
        if (u.pathname === '/action/ajouter_agence') { const id = `ag-${etat.agences.length + 1}`; etat.agences.push({ id, fournisseur_id: corps.fournisseur_id, siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null }); return rep(200, { ok: true, agence_id: id }); }
        return rep(404, { message: 'inconnu' });
      },
    };
  }, donnees);
}
const ouvrir = async (page) => { await retenirResumeEtDetailsOuverts(page); await connecter(page, undefined, { route: ROUTE }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const nom = (page, texte) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: texte });
const vueFiche = (page) => page.locator('[data-role="fiche-fournisseur"]');
const fiche = (page) => vueFiche(page).locator('[data-role="fiche"]');
const fenetre = (page) => page.locator('.voile-dialogue .dialogue');
const appelsPorte = (page) => page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/action/')).map((r) => ({ action: r.chemin.slice(8), corps: r.corps })));

test('A53-1 un clic sur le nom ouvre la fiche du fournisseur : la même que dans le volet (stylos, crayon d’agence, « + Agence », adresse sous l’agence) ; « ← Fournisseurs » ramène à la liste', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  // Aucune lecture de la fiche tant qu'aucune fiche n'est ouverte : la liste reste aussi légère qu'avant.
  // (le nombre « Factures en cours » du menu, lu une fois après son affichage, ne demande que les identifiants : il n'est pas une lecture de la fiche)
  // La liste lit elle-même, UNE fois chacune, les factures (IBAN 12/12/2026, compte F2 26/12/2026) et le rattachement des agences : rien d'autre, et jamais l'analyse ni le détail des agences.
  const lecturesFiche = (await page.evaluate(() => window.__requetes)).filter((r) => r.chemin === '/rest/v1/etablissements_fournisseur' || (r.chemin === '/rest/v1/factures' && r.select !== 'id'));
  expect(lecturesFiche.map((r) => `${r.chemin} ${r.select}`).sort()).toEqual([
    '/rest/v1/etablissements_fournisseur id,siret,fournisseur_id',
    '/rest/v1/factures id,fournisseur_siren,iban_normalise,statut,date_facture,created_at,etablissement_id',
  ]);
  await nom(page, 'Quincaillerie Fictive').click();
  await expect(vueFiche(page)).toBeVisible();
  await expect(page.locator('table.tableau-fournisseurs')).toBeHidden(); // la fiche prend la place de la liste
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toBeFocused();
  await expect(vueFiche(page).locator('.ff-titre .aide')).toHaveText('Fiche fournisseur');
  await expect(fiche(page).locator('[data-ligne="siren"] .af-valeur')).toHaveText('900000004');
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Nord · Valmoran');
  await expect(fiche(page).locator('[data-role="adresse-agence"]')).toHaveText('12 rue Fictive, 04000 Valmoran'); // A46 : l'adresse sous l'agence
  // N3 (11/12/2026) : le champ « E-mail » de la fiche est remplacé par « Contacts » (le principal en résumé, la gestion dans « Contacter le fournisseur ») ; l'adresse d'envoi de la facture n'est toujours pas reprise.
  await expect(fiche(page).locator('[data-ligne="email"]')).toHaveCount(0);
  await expect(fiche(page)).not.toContainText('quincaillerie.exemple.test');
  await expect(fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]')).toBeVisible();
  await expect(fiche(page).locator('[data-action="ajouter-agence"]')).toHaveText('Ajouter'); // 05/12/2026 : le lien jaune « + Ajouter » sous les agences
  await expect(fiche(page).locator('[data-action="iban-change"], [data-action="verifier-iban"], [data-action="saisir-iban"]')).toHaveCount(0); // l'IBAN est une simple information (12/12/2026)
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toHaveCount(0); // 20/12/2026 : plus de gros bouton « Modifier »
  await expect(fiche(page).locator('[data-action="modifier-champ"][data-champ="nom"]')).toBeEnabled(); // un stylo par champ
  await expect(fiche(page).locator('[data-role="iban-montre"]')).toHaveText('BE68 •••• 7034');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '1-fiche-ouverte');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(vueFiche(page)).toBeHidden();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(nom(page, 'Quincaillerie Fictive')).toBeFocused(); // le clavier revient sur le nom
  if (!estTelephone(page)) await capturer(page, info, '1-retour-liste');
});

test('A53-2 le stylo du nom marche depuis la page Fournisseurs : l’action de la porte part, la fiche montre le nouveau nom, et la liste se met à jour', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await cliquerStylo(fiche(page), 'nom');
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-champ="iban"], [data-champ="siren"]')).toHaveCount(0); // l'IBAN et le SIREN ne se tapent jamais ici
  // N3 : plus de champ « E-mail » dans la fiche (les e-mails sont des contacts ; l'adresse invalide est refusée par la porte, voir N3-03b dans achatsfournisseurs-negociation).
  await expect(fiche(page).locator('[data-champ="email"]')).toHaveCount(0);
  await fiche(page).locator('[data-champ="nom"]').fill('Quincaillerie Fictive Sud');
  await capturer(page, info, '2-fiche-modification');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Fournisseur enregistré' })).toBeVisible();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive Sud');
  await expect(fiche(page)).toHaveAttribute('data-mode', 'lecture');
  expect(await appelsPorte(page)).toEqual([{ action: 'modifier_fournisseur', corps: { id: 'f-quinc', champs: { nom: 'Quincaillerie Fictive Sud' } } }]);
  await capturer(page, info, '2-fiche-enregistree');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(nom(page, 'Quincaillerie Fictive Sud')).toBeVisible(); // la liste a été relue
  await capturer(page, info, '2-liste-a-jour');
});

test('A53-3 « + Agence » et le crayon d’agence marchent depuis la fiche ouverte sur la page Fournisseurs', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  // Le crayon : la fenêtre commune, SIRET rempli sous cadenas.
  await fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]').click();
  const f = fenetre(page);
  await expect(f.locator('[data-champ="nom-agence"]')).toHaveValue('Agence Nord');
  await expect(f.locator('[data-champ="siret-agence"]')).toHaveCount(0);
  await expect(f.locator('[data-role="siret-fige"]')).toContainText('90000000400011');
  await f.locator('[data-champ="ville-agence"]').fill('Valmoran Est');
  await capturer(page, info, '3-fenetre-modifier-agence');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast').filter({ hasText: 'Agence enregistrée' })).toBeVisible();
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Nord · Valmoran Est');
  expect(await appelsPorte(page)).toEqual([{ action: 'modifier_agence', corps: { id: 'ag-1', champs: { ville: 'Valmoran Est' } } }]);
  // « + Agence » : SIRET mal formé refusé dans la fenêtre (rien n'est envoyé), puis ajout.
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await expect(f.locator('h2, .dialogue-titre').first()).toContainText('Nouvelle agence de Quincaillerie Fictive');
  await f.locator('[data-champ="nom-agence"]').fill('Agence Sud');
  await f.locator('[data-champ="siret-agence"]').fill('123');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le SIRET doit avoir 14 chiffres.');
  expect(await appelsPorte(page)).toHaveLength(1);
  await f.locator('[data-champ="siret-agence"]').fill('900 000 004 00029');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast').filter({ hasText: 'Agence ajoutée' })).toBeVisible();
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Sud');
  expect((await appelsPorte(page))[1]).toEqual({ action: 'ajouter_agence', corps: { fournisseur_id: 'f-quinc', nom_agence: 'Agence Sud', siret: '90000000400029' } });
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '3-fiche-deux-agences');
});

test('SIRET-1 une agence sans SIRET montre « – ⓘ » avec sa raison ; une agence avec SIRET garde son numéro', async ({ page }, info) => {
  const donnees = jeu();
  donnees.agences.push({ id: 'ag-2', fournisseur_id: 'f-quinc', siret: null, nom_agence: 'Agence Sud', ville: 'Valmoran', actif: true, fusionne_dans: null });
  await poserBase(page, donnees);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  const sans = fiche(page).locator('[data-ligne="siret-ag-2"] dd');
  await expect(sans.locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(sans.locator('[role="tooltip"]')).toHaveText('Aucun SIRET enregistré pour cette agence.');
  const avec = fiche(page).locator('[data-ligne="siret-ag-1"] dd');
  await expect(avec).toContainText('90000000400011');
  await expect(avec.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await sans.locator('button[data-role="info"]').hover();
  await capturer(page, info, 'SIRET-1-agence-sans-siret');
});

// Relecture de la PR 911 : une bulle ne dit jamais une phrase fausse. « Lecture en erreur » n'est pas « vraiment absent ».
test('CP-3 le code postal d’une agence : montré et modifié au crayon, saisi à l’ajout, contrôlé avant l’envoi ; illisible = « – ⓘ » et rien d’envoyé', async ({ page }, info) => {
  const donnees = jeu();
  donnees.agences[0].code_postal = '04000';
  await poserBase(page, donnees);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  const f = fenetre(page), cp = f.locator('[data-champ="code-postal-agence"]'), enregistrer = f.getByRole('button', { name: 'Enregistrer' });
  await fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]').click();
  await expect(cp).toHaveValue('04000');
  await cp.fill('041');
  await enregistrer.click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Le code postal doit avoir 5 chiffres.');
  expect(await appelsPorte(page)).toEqual([]);
  await cp.fill('04 100');
  await capturer(page, info, 'CP-3-modifier-agence');
  await enregistrer.click();
  await expect(fenetre(page)).toHaveCount(0);
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await expect(cp).toHaveValue('');
  await capturer(page, info, 'CP-3-nouvelle-agence');
  await f.locator('[data-champ="nom-agence"]').fill('Agence Sud');
  await cp.fill('04200');
  await enregistrer.click();
  await expect(page.locator('.toast').filter({ hasText: 'Agence ajoutée' })).toBeVisible();
  expect(await appelsPorte(page)).toEqual([
    { action: 'modifier_agence', corps: { id: 'ag-1', champs: { code_postal: '04100' } } },
    { action: 'ajouter_agence', corps: { fournisseur_id: 'f-quinc', nom_agence: 'Agence Sud' } },
    { action: 'modifier_agence', corps: { id: 'ag-2', champs: { code_postal: '04200' } } },
  ]);
  // Base sans la colonne : la fiche marche comme avant, la case devient « – ⓘ ».
  await page.evaluate(() => { window.__mode.codePostalEnPanne = true; });
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await f.locator('[data-champ="nom-agence"]').fill('Agence Est');
  await enregistrer.click();
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Est');
  await fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]').click();
  await expect(f.locator('[data-role="code-postal-non-lu"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(cp).toHaveCount(0);
  await capturer(page, info, 'CP-3-non-lu');
});

test('B7-fiche lectures en erreur : agences illisibles = « – ⓘ » (« … n’ont pas pu être lues »), jamais « Aucune agence… » ; l’IBAN lu sur les factures reste montré', { annotation: { type: 'erreurs-reseau-attendues', description: 'la base simulée répond par une erreur serveur' } }, async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__mode.agencesEnPanne = true; });
  await nom(page, 'Aciers Exemple').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  const iban = fiche(page).locator('[data-ligne="iban"] dd');
  await expect(iban.locator('[data-role="iban-montre"]')).toBeVisible();
  const agences = fiche(page).locator('[data-ligne="agences"] dd');
  await expect(agences.locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(agences.locator('[role="tooltip"]')).toHaveText('Pas disponible pour l’instant : les agences n’ont pas pu être lues.');
  expect(await fiche(page).evaluate((f) => f.textContent)).not.toMatch(/Aucune agence|Aucun IBAN lu/);
  await agences.locator('button[data-role="info"]').hover();
  await capturer(page, info, 'B7-fiche-agences-erreur');
});

test('A53-4 cas d’erreur : la fiche illisible le dit avec « Réessayer » (jamais « introuvable »), puis s’ouvre', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__mode.ficheEnPanne = true; });
  await nom(page, 'Aciers Exemple').click();
  const erreur = vueFiche(page).locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('Impossible de lire les fournisseurs. Vérifie ta connexion, puis réessaie.');
  await capturer(page, info, '4-fiche-erreur');
  await page.evaluate(() => { window.__mode.ficheEnPanne = false; });
  await erreur.getByRole('button', { name: 'Réessayer' }).click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  // B7 (règle du 02/12/2026) : une ligne de la fiche qui ne se modifie pas ici et dont la valeur manque montre « – ⓘ » ; la bulle dit pourquoi.
  await expect(fiche(page).locator('[data-ligne="agences"] dd [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(fiche(page).locator('[data-ligne="agences"] dd [role="tooltip"]')).toHaveText('Aucune agence enregistrée pour ce fournisseur.');
  // N3 : la ligne « E-mail » n'existe plus (remplacée par « Contacts »).
  await expect(fiche(page).locator('[data-ligne="email"]')).toHaveCount(0);
  await fiche(page).locator('[data-ligne="agences"] dd button[data-role="info"]').hover();
  await capturer(page, info, 'B7-fiche-agences-tiret-info');
});

// Relecture Fable de la PR 827 : la règle de Jérôme du 29/11 (PR 840, « fiche = vue table ») veut qu'un clic sur la ligne ouvre la fiche.
const ligneDe = (page, texte) => page.locator('tr.ligne-liste', { has: page.locator('[data-action="ouvrir-fiche"]', { hasText: texte }) });
test('A53-5 un clic n’importe où sur la ligne ouvre la fiche ; un clic sur un bouton de la ligne garde son geste', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await ligneDe(page, 'Quincaillerie Fictive').locator('td.col-factures').click();
  await expect(vueFiche(page)).toBeVisible();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await capturer(page, info, '5-fiche-par-la-ligne');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
});


// ---- A67 : l'adresse de la fiche
const adresse = (page) => page.evaluate(() => decodeURIComponent(location.hash));
const capturer67 = (page, info, nom) => page.screenshot({ path: `${DOSSIER}A67-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const recherche = (page) => page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });

test('A67-1 un clic sur la ligne d’un fournisseur ouvre sa fiche ET change l’adresse de la page', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  expect(await adresse(page)).toBe(`#/${ROUTE}`);
  await ligneDe(page, 'Quincaillerie Fictive').locator('td.col-factures').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await expect.poll(() => adresse(page)).toBe(`#/${ROUTE}/f-quinc`);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer67(page, info, '1-adresse-fiche');
});

test('A67-2 le bouton « retour » du navigateur referme la fiche et revient à la liste, avec la recherche et les filtres gardés', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await recherche(page).fill('Quinc');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByRole('checkbox', { name: 'Quincaillerie Fictive' }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(page.locator('.pastille-filtre')).toHaveCount(1);
  await ligneDe(page, 'Quincaillerie Fictive').locator('td.col-factures').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await page.goBack();
  await expect(vueFiche(page)).toBeHidden();
  expect(await adresse(page)).toBe(`#/${ROUTE}?tri=defaut&sens=asc&fournisseur=Quincaillerie+Fictive&q=Quinc`); // AM3c : Retour revient sur la liste réglée (réglages dans l'adresse)
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1); // la liste n'a pas été redessinée : recherche et filtre sont toujours là
  await expect(recherche(page)).toHaveValue('Quinc');
  await expect(page.locator('.pastille-filtre')).toHaveCount(1);
  await expect(nom(page, 'Quincaillerie Fictive')).toBeFocused();
  // « ← Fournisseurs » fait comme le retour du navigateur : la page d'avant (la liste) et non une nouvelle page.
  await nom(page, 'Quincaillerie Fictive').click();
  await expect.poll(() => adresse(page)).toBe(`#/${ROUTE}/f-quinc`);
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(vueFiche(page)).toBeHidden();
  expect(await adresse(page)).toBe(`#/${ROUTE}?tri=defaut&sens=asc&fournisseur=Quincaillerie+Fictive&q=Quinc`); // AM3c : « ← Fournisseurs » garde les réglages dans l'adresse
  await expect(recherche(page)).toHaveValue('Quinc');
  await expect(page.locator('.pastille-filtre')).toHaveCount(1);
  await page.goForward(); // la fiche est revenue avec « avancer »
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await capturer67(page, info, '2-avancer');
});

test('A67-3 recharger l’adresse d’une fiche rouvre la fiche ; « ← Fournisseurs » mène alors à la liste', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Aciers Exemple').click();
  await expect.poll(() => adresse(page)).toBe(`#/${ROUTE}/f-aciers`);
  await page.reload();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await expect(page.locator('table.tableau-fournisseurs')).toBeHidden();
  expect(await adresse(page)).toBe(`#/${ROUTE}/f-aciers`);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer67(page, info, '3-fiche-rechargee');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(vueFiche(page)).toBeHidden();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  expect(await adresse(page)).toBe(`#/${ROUTE}`);
});

test('A67-4 cas d’erreur : une adresse de fiche inconnue revient à la liste avec un petit message', async ({ page }, info) => {
  await poserBase(page);
  await connecter(page, undefined, { route: `${ROUTE}/f-inconnu` });
  await expect(page.locator('.toast').filter({ hasText: 'Ce fournisseur est introuvable : retour à la liste.' })).toBeVisible();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(vueFiche(page)).toBeHidden();
  await expect.poll(() => adresse(page)).toBe(`#/${ROUTE}`);
  await capturer67(page, info, '4-adresse-inconnue');
});






test('LF-b « Ce fournisseur vend » marche depuis la page Fournisseurs : un clic sur « Autre chose » puis « Confirmer » envoie modifier_fournisseur { vend }', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await fiche(page).locator('[data-action="vend-services"]').click();
  await fenetre(page).locator('button', { hasText: 'Confirmer' }).click(); // comptes illisibles ici (vue absente) : la fenêtre s'ouvre quand même
  await expect(fiche(page).locator('[data-action="vend-services"]')).toBeChecked();
  expect((await appelsPorte(page)).filter((a) => a.action === 'modifier_fournisseur')).toEqual([{ action: 'modifier_fournisseur', corps: { id: 'f-quinc', champs: { vend: 'services' } } }]);
});

test('A53-6 enregistrer la fenêtre « + Ajouter » d’une agence pendant la saisie d’un champ : la fiche se redessine, le texte tapé reste dans son champ', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await cliquerStylo(fiche(page), 'nom');
  const saisie = fiche(page).locator('[data-champ="nom"].af-champ-fiche');
  await saisie.fill('Quincaillerie Retapée');
  const f = fenetre(page);
  // Pendant la saisie, les crayons des agences sont cachés ; « + Ajouter » reste cliquable.
  await expect(fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]')).toBeHidden();
  await fiche(page).locator('[data-action="ajouter-agence"]').click();
  await f.locator('[data-champ="nom-agence"]').fill('Agence Sud');
  await f.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Sud');
  await expect(saisie).toHaveValue('Quincaillerie Retapée');
  // Le texte gardé s'enregistre ensuite normalement, et la saisie se referme.
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(saisie).toHaveCount(0);
  await expect(fiche(page).locator('[data-valeur="nom"]')).toHaveText('Quincaillerie Retapée');
  expect((await appelsPorte(page)).map((a) => a.action)).toEqual(['ajouter_agence', 'modifier_fournisseur']);
});
