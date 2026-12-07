// A53 (29/11/2026, règle « fiche = vue table ») : sur l'écran Fournisseurs, un clic sur le nom ouvre LA fiche commune des Achats (la même que dans le volet de
// l'application Factures : js/modules/achatscommun/fiche-fournisseur.js). Un test par critère (le nom commence par son numéro), une capture par point,
// en format ordinateur ET téléphone (`--project=telephone`).
//  A53-1 un clic sur le nom ouvre la fiche (Modifier, crayon d'agence, « + Ajouter » sous les agences, « Le fournisseur a changé d'IBAN », adresse sous l'agence) ; « ← Fournisseurs » ramène à la liste ;
//  A53-2 « Modifier » marche depuis cette page, et la liste se met à jour ;
//  A53-3 « + Agence » et le crayon d'agence marchent depuis cette fiche ;
//  A53-4 cas d'erreur : la fiche illisible le dit, avec « Réessayer » ;
//  A53-5 un clic sur la ligne ouvre la fiche (règle de Jérôme du 29/11, PR 840) ; A53-6 le geste IBAN d'A31 (malgre_alerte) marche depuis la fiche.
// A67 (29/11/2026) : la fiche a sa propre adresse (#/achatsfournisseurs/liste/<identifiant>) :
//  A67-1 un clic sur la ligne change l'adresse ; A67-2 le bouton « retour » ramène à la liste, recherche et filtres gardés ;
//  A67-3 recharger l'adresse d'une fiche la rouvre (« ← Fournisseurs » mène alors à la liste) ; A67-4 une adresse de fiche inconnue revient à la liste avec un petit message.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase) : aucun appel réseau réel, base « porte » (Cloud SQL). Données inventées.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, cocherFiltre } from './outils.js';
import { IBAN, IBAN_NL, IBAN_BE } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}A53-${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';

/** Jeu inventé : deux fournisseurs. Quincaillerie Fictive a un IBAN vérifié, une agence (avec une adresse lue sur sa facture à valider) ; Aciers Exemple, un IBAN à vérifier. */
function jeu() {
  return {
    file: [
      { fournisseur_id: 'f-quinc', siren: '900000004', nom: 'Quincaillerie Fictive', iban: IBAN_BE, nb_factures: 1, derniere_facture_le: '2026-11-22T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'fa-4', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
      { fournisseur_id: 'f-aciers', siren: '900000001', nom: 'Aciers Exemple', iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: false, vu_seulement_sur_refusee: false, facture_a_confirmer: 'fa-1', revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false },
    ],
    confirmations: [
      { id: 'ic-1', fournisseur_id: 'f-quinc', siren: '900000004', iban: IBAN_NL, facture_id: 'fa-9', moyen_verification: 'Appel au numéro connu', confirme_par: 'a@b.fr', confirme_le: '2026-11-10T10:00:00Z', revoque_le: null, motif_revocation: null },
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
        if (u.pathname === '/rest/v1/fournisseurs_a_verifier') return liste(etat.file);
        if (u.pathname === '/rest/v1/ibans_confirmes') { if (window.__mode.ibansEnPanne) return rep(500, { message: 'panne simulée' }); return liste(etat.confirmations); }
        if (u.pathname === '/rest/v1/etablissements_fournisseur' && window.__mode.agencesEnPanne && (init.method ?? 'GET') === 'GET') return rep(500, { message: 'panne simulée' });
        if (u.pathname === '/rest/v1/fournisseurs') {
          if (window.__mode.ficheEnPanne && select.split(',').includes('statut')) return rep(500, { message: 'panne simulée' });
          return liste(etat.fournisseurs);
        }
        if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(etat.agences);
        if (u.pathname === '/rest/v1/factures') {
          if (select === 'id,extraction') return liste(etat.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
          return liste(etat.factures.map(({ extraction, ...f }) => f));
        }
        if (u.pathname === '/rest/v1/ibans_faux') return rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
        if (u.pathname.startsWith('/rest/v1/mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        if (u.pathname === '/action/modifier_fournisseur') { Object.assign(etat.fournisseurs.find((x) => x.id === corps.id), corps.champs); Object.assign(etat.file.find((x) => x.fournisseur_id === corps.id) ?? {}, corps.champs.nom ? { nom: corps.champs.nom } : {}); return rep(200, { ok: true }); }
        if (u.pathname === '/action/modifier_agence') { Object.assign(etat.agences.find((x) => x.id === corps.id), corps.champs); return rep(200, { ok: true }); }
        if (u.pathname === '/action/ajouter_agence') { const id = `ag-${etat.agences.length + 1}`; etat.agences.push({ id, fournisseur_id: corps.fournisseur_id, siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null }); return rep(200, { ok: true, agence_id: id }); }
        if (u.pathname === '/action/iban_exact') {
          const l = etat.file.find((x) => x.fournisseur_id === corps.fournisseur_id && x.iban === corps.iban) || {};
          etat.confirmations.unshift({ id: `ic-${etat.confirmations.length + 1}`, fournisseur_id: corps.fournisseur_id, siren: l.siren, iban: corps.iban, facture_id: corps.facture_id, moyen_verification: corps.reponse, confirme_par: 'a@b.fr', confirme_le: '2026-11-24T10:00:00Z', revoque_le: null, motif_revocation: null });
          return rep(200, { ok: true, existait: false });
        }
        return rep(404, { message: 'inconnu' });
      },
    };
  }, donnees);
}
const ouvrir = async (page) => { await connecter(page, undefined, { route: ROUTE }); await expect(page.locator('tr.ligne-liste').first()).toBeVisible(); };
const nom = (page, texte) => page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: texte });
const vueFiche = (page) => page.locator('[data-role="fiche-fournisseur"]');
const fiche = (page) => vueFiche(page).locator('[data-role="fiche"]');
const fenetre = (page) => page.locator('.voile-dialogue .dialogue');
const appelsPorte = (page) => page.evaluate(() => window.__requetes.filter((r) => r.chemin.startsWith('/action/')).map((r) => ({ action: r.chemin.slice(8), corps: r.corps })));

test('A53-1 un clic sur le nom ouvre la fiche du fournisseur : la même que dans le volet (Modifier, crayon d’agence, « + Agence », « Le fournisseur a changé d’IBAN », adresse sous l’agence) ; « ← Fournisseurs » ramène à la liste', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  // Aucune lecture de la fiche tant qu'aucune fiche n'est ouverte : la liste reste aussi légère qu'avant.
  // (le nombre « Factures à contrôler » du menu, lu une fois après son affichage, ne demande que les identifiants : il n'est pas une lecture de la fiche)
  const lecturesFiche = (await page.evaluate(() => window.__requetes)).filter((r) => r.chemin === '/rest/v1/etablissements_fournisseur' || (r.chemin === '/rest/v1/factures' && r.select !== 'id'));
  expect(lecturesFiche).toEqual([]);
  await nom(page, 'Quincaillerie Fictive').click();
  await expect(vueFiche(page)).toBeVisible();
  await expect(page.locator('table.tableau-fournisseurs')).toBeHidden(); // la fiche prend la place de la liste
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toBeFocused();
  await expect(vueFiche(page).locator('.ff-titre .aide')).toHaveText('Fiche fournisseur');
  await expect(fiche(page).locator('[data-ligne="siren"] .af-valeur')).toHaveText('900000004');
  await expect(fiche(page).locator('[data-role="agences"]')).toContainText('Agence Nord · Valmoran');
  await expect(fiche(page).locator('[data-role="adresse-agence"]')).toHaveText('12 rue Fictive, 04000 Valmoran'); // A46 : l'adresse sous l'agence
  // PR A d'Achats (A.5, D36) : la facture à valider porte une adresse d'envoi, mais la fiche ne la reprend plus : « – ⓘ » tant qu'aucun e-mail n'est saisi à la main.
  await expect(fiche(page).locator('[data-ligne="email"] dd')).not.toContainText('quincaillerie.exemple.test');
  await expect(fiche(page).locator('[data-ligne="email"] dd [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(fiche(page).locator('[data-ligne="email"] dd [role="tooltip"]')).toHaveText('Aucun e-mail saisi : ajoute-le à la main dans la fiche du fournisseur.');
  await expect(fiche(page).locator('[data-action="modifier-agence"][data-agence="ag-1"]')).toBeVisible();
  await expect(fiche(page).locator('[data-action="ajouter-agence"]')).toHaveText('Ajouter'); // 05/12/2026 : le lien jaune « + Ajouter » sous les agences
  await expect(fiche(page).locator('[data-action="iban-change"]')).toHaveText('Le fournisseur a changé d’IBAN');
  await expect(fiche(page).locator('[data-action="modifier-fiche"]')).toBeEnabled();
  await expect(fiche(page).locator('[data-role="iban-montre"]')).toHaveText('NL91 •••• 4300');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '1-fiche-ouverte');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(vueFiche(page)).toBeHidden();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(2);
  await expect(nom(page, 'Quincaillerie Fictive')).toBeFocused(); // le clavier revient sur le nom
  if (!estTelephone(page)) await capturer(page, info, '1-retour-liste');
});

test('A53-2 « Modifier » marche depuis la page Fournisseurs : l’action de la porte part, la fiche montre le nouveau nom, et la liste se met à jour', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await fiche(page).locator('[data-action="modifier-fiche"]').click();
  await expect(fiche(page)).toHaveAttribute('data-mode', 'modification');
  await expect(fiche(page).locator('[data-champ="iban"], [data-champ="siren"]')).toHaveCount(0); // l'IBAN et le SIREN ne se tapent jamais ici
  // Cas d'erreur : une adresse invalide est refusée, rien n'est envoyé, la saisie reste.
  await fiche(page).locator('[data-champ="email"]').fill('pas-une-adresse');
  await fiche(page).locator('[data-action="enregistrer-fiche"]').click();
  await expect(fiche(page).locator('[data-erreur="fiche"]')).toHaveText('Cette adresse e-mail n’est pas valide.');
  expect(await appelsPorte(page)).toEqual([]);
  await fiche(page).locator('[data-champ="email"]').fill('');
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

// Relecture de la PR 911 : une bulle ne dit jamais une phrase fausse. « Lecture en erreur » n'est pas « vraiment absent ».
test('B7-fiche lectures en erreur : vérifications d’IBAN illisibles = « Non lu » reste écrit, suivi d’un ⓘ ; agences illisibles = « – ⓘ » (« … n’ont pas pu être lues »), jamais « Aucune agence… »', { annotation: { type: 'erreurs-reseau-attendues', description: 'les vérifications d’IBAN et les agences répondent 500 exprès' } }, async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__mode.ibansEnPanne = true; window.__mode.agencesEnPanne = true; });
  await nom(page, 'Aciers Exemple').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  const iban = fiche(page).locator('[data-ligne="iban"] dd');
  expect((await iban.locator('[data-role="iban-non-lu"]').innerText()).trim()).toBe('Non lu'); // les mots restent visibles (signal de vigilance)
  await expect(iban.locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(iban.locator('[data-role="iban-non-lu"] button[data-role="info"] [role="tooltip"]')).toHaveText('Pas disponible pour l’instant : les vérifications d’IBAN n’ont pas pu être lues.');
  await expect(fiche(page).locator('[data-role="pastille-iban"]')).toHaveCount(0); // jamais un IBAN montré « vérifié » sur une lecture incomplète
  const agences = fiche(page).locator('[data-ligne="agences"] dd');
  await expect(agences.locator('[data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(agences.locator('[role="tooltip"]')).toHaveText('Pas disponible pour l’instant : les agences n’ont pas pu être lues.');
  expect(await fiche(page).evaluate((f) => f.textContent)).not.toMatch(/Aucune agence|Aucun IBAN lu/);
  await iban.locator('button[data-role="info"]').hover();
  await capturer(page, info, 'B7-fiche-iban-non-lu');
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
  expect(await fiche(page).innerText()).not.toMatch(/Non lu/);
  // PR A d'Achats (A.5) : l'E-mail sans saisie montre « – ⓘ » (cela remplace le « cas 9 » du 02/12 : le champ modifiable vide ne reprend plus l'adresse d'envoi, il dit pourquoi il est vide).
  await expect(fiche(page).locator('[data-ligne="email"] dd [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await fiche(page).locator('[data-ligne="agences"] dd button[data-role="info"]').hover();
  await capturer(page, info, 'B7-fiche-agences-tiret-info');
  // A.5 : la bulle de l'E-mail ouverte dit pourquoi la case est vide.
  await fiche(page).locator('[data-ligne="email"] dd button[data-role="info"]').hover();
  await expect(fiche(page).locator('[data-ligne="email"] dd [role="tooltip"]')).toHaveText('Aucun e-mail saisi : ajoute-le à la main dans la fiche du fournisseur.');
  await capturer(page, info, 'A5-fiche-email-bulle-ouverte');
  await expect(fiche(page).locator('[data-action="verifier-iban"]').last()).toBeVisible(); // IBAN à vérifier : le bouton « J'ai vérifié / J'ai appelé » du bas de la fiche (celui de la liste dépliée est caché, comme dans le volet Factures)
});

// Relecture Fable de la PR 827 : la règle de Jérôme du 29/11 (PR 840, « fiche = vue table ») veut qu'un clic sur la ligne ouvre la fiche ; et le geste IBAN d'A31
// (avertissement d'un IBAN suspect, « Confirmer », malgre_alerte) doit marcher depuis la fiche déplacée dans achatscommun. Aciers : IBAN à la clé fausse (inventé).
const IBAN_CLE_FAUSSE = 'FR7630006000011234567890188';
const ligneDe = (page, texte) => page.locator('tr.ligne-liste', { has: page.locator('[data-action="ouvrir-fiche"]', { hasText: texte }) });
function jeuCleFausse() {
  const j = jeu();
  j.file = j.file.map((l) => (l.fournisseur_id === 'f-aciers' ? { ...l, iban: IBAN_CLE_FAUSSE } : l));
  j.factures = j.factures.map((f) => (f.id === 'fa-1' ? { ...f, iban_normalise: IBAN_CLE_FAUSSE } : f));
  return j;
}

test('A53-5 un clic n’importe où sur la ligne ouvre la fiche ; un clic sur un bouton de la ligne garde son geste', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await ligneDe(page, 'Quincaillerie Fictive').locator('td.col-factures').click();
  await expect(vueFiche(page)).toBeVisible();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await capturer(page, info, '5-fiche-par-la-ligne');
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  // Le bouton « J'ai vérifié / J'ai appelé » de la ligne ouvre sa fenêtre, pas la fiche.
  await ligneDe(page, 'Aciers Exemple').locator('[data-action="verifier-iban"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(vueFiche(page)).toBeHidden();
});

test('A53-6 depuis la fiche ouverte par la ligne, « L’IBAN est exact » d’un IBAN suspect : avertissement, « Confirmer », puis la porte iban_exact avec malgre_alerte', async ({ page }, info) => {
  await poserBase(page, jeuCleFausse());
  await ouvrir(page);
  await ligneDe(page, 'Aciers Exemple').locator('td.col-factures').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await fiche(page).locator('[data-action="verifier-iban"]').last().click();
  const f = page.getByRole('dialog');
  await f.locator('[data-action="iban-exact"]').click();
  await expect(f.locator('[data-role="avertissement-iban"]')).toHaveText('La clé de contrôle de cet IBAN ne correspond pas : il a peut-être été mal lu. As-tu appelé le fournisseur pour en être sûr ?');
  await f.locator('[data-action="accepter-avertissement-iban"]').click();
  await f.locator('[data-champ="reponse-iban"]').fill('M. Martin, comptable, au numéro de l’annuaire');
  await capturer(page, info, '6-fiche-iban-confirmer');
  await f.locator('[data-action="valider-iban-exact"]').click();
  await expect(page.locator('.toast')).toContainText('IBAN vérifié');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const envois = await appelsPorte(page);
  expect(envois.map((e) => e.action)).toEqual(['iban_exact']);
  expect(envois[0].corps).toMatchObject({ fournisseur_id: 'f-aciers', iban: IBAN_CLE_FAUSSE, facture_id: 'fa-1', malgre_alerte: true, raisons_alerte: ['cle_fausse'] });
  expect(await sansDefilementHorizontal(page)).toBe(true);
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
  const MOTS = { verifie: 'IBAN vérifié', a_verifier: 'IBAN à vérifier', suspect: 'IBAN suspect', faux: 'IBAN faux', ancien: 'Ancien IBAN' };
  const etat = await ligneDe(page, 'Quincaillerie Fictive').getAttribute('data-etat'); // le filtre suit l'état réel de la ligne
  await recherche(page).fill('Quinc');
  await page.locator('[data-action="filtres"]').click();
  await cocherFiltre(page.getByRole('dialog').getByLabel(MOTS[etat], { exact: true }));
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(page.locator('.pastille-filtre')).toHaveCount(1);
  await ligneDe(page, 'Quincaillerie Fictive').locator('td.col-factures').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Quincaillerie Fictive');
  await page.goBack();
  await expect(vueFiche(page)).toBeHidden();
  expect(await adresse(page)).toBe(`#/${ROUTE}`);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1); // la liste n'a pas été redessinée : recherche et filtre sont toujours là
  await expect(recherche(page)).toHaveValue('Quinc');
  await expect(page.locator('.pastille-filtre')).toHaveCount(1);
  await expect(nom(page, 'Quincaillerie Fictive')).toBeFocused();
  // « ← Fournisseurs » fait comme le retour du navigateur : la page d'avant (la liste) et non une nouvelle page.
  await nom(page, 'Quincaillerie Fictive').click();
  await expect.poll(() => adresse(page)).toBe(`#/${ROUTE}/f-quinc`);
  await vueFiche(page).locator('[data-action="retour-liste"]').click();
  await expect(vueFiche(page)).toBeHidden();
  expect(await adresse(page)).toBe(`#/${ROUTE}`);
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

// ---- A78 (a) : UN SEUL bouton « J'ai vérifié / J'ai appelé » dans la fiche, en bas, pour l'IBAN le plus à risque ; aucun bouton si tous les IBAN sont vérifiés
// ou s'il n'y a pas d'IBAN. Réponse 1 de Jérôme du 30/11 : « L'IBAN est faux » d'un IBAN vérifié reste dans la fiche, une seule fois (sous la ligne IBAN).
test('A-9 (A78) fiche : un seul bouton « J’ai vérifié / J’ai appelé », pour l’IBAN le plus à risque ; « L’IBAN est faux » de l’IBAN vérifié dans le détail', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  const boutons = fiche(page).locator('[data-action="verifier-iban"]');
  await expect(boutons).toHaveCount(1);
  await expect(boutons).toHaveAttribute('data-iban', IBAN_BE); // l'IBAN de la facture à valider, pas l'IBAN vérifié montré
  await expect(fiche(page).locator('.af-iban-montre')).toHaveAttribute('data-iban', IBAN_NL);
  await expect(fiche(page).locator('[data-role="iban-faux-fiche"]')).toBeHidden(); // replié : la ligne d'avant
  await fiche(page).locator('[data-action="autres-iban"]').click();
  await expect(fiche(page).locator('[data-role="iban-faux-fiche"] [data-action="iban-faux-fiche"]')).toBeVisible();
  await expect(fiche(page).locator('[data-action="iban-faux-fiche"]')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A-9-un-seul-bouton');
});

test('A-9 (A78) fiche : tous les IBAN vérifiés → aucun bouton « J’ai vérifié / J’ai appelé » ; « L’IBAN est faux » directement sous la ligne et il ouvre la question', async ({ page }, info) => {
  const j = jeu();
  j.factures = j.factures.map((f) => (f.id === 'fa-4' ? { ...f, iban_normalise: null } : f));
  j.file = j.file.map((l) => (l.fournisseur_id === 'f-quinc' ? { ...l, iban: IBAN_NL } : l));
  await poserBase(page, j);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await expect(fiche(page).locator('.af-iban-montre')).toHaveAttribute('data-etat', 'verifie');
  await expect(fiche(page).locator('[data-action="verifier-iban"]')).toHaveCount(0);
  const faux = fiche(page).locator('[data-action="iban-faux-fiche"]');
  await expect(faux).toBeVisible();
  await capturer(page, info, 'A-9-tous-verifies');
  await faux.click();
  await expect(fenetre(page)).toContainText('Pourquoi cet IBAN est-il faux ?');
  await fenetre(page).locator('[data-action="retour-iban"]').click();
  await expect(fenetre(page).locator('[data-action="iban-exact"]')).toBeDisabled();
  expect(await appelsPorte(page)).toEqual([]);
});

test('A-9 (A78) fiche, cas vide : sans IBAN, ni bouton « J’ai vérifié / J’ai appelé » ni « L’IBAN est faux »', async ({ page }, info) => {
  const j = jeu();
  j.factures = j.factures.map((f) => (f.id === 'fa-1' ? { ...f, iban_normalise: null } : f));
  j.file = j.file.map((l) => (l.fournisseur_id === 'f-aciers' ? { ...l, iban: null } : l));
  await poserBase(page, j);
  await ouvrir(page);
  await nom(page, 'Aciers Exemple').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await expect(fiche(page).locator('[data-action="verifier-iban"]')).toHaveCount(0);
  await expect(fiche(page).locator('[data-action="iban-faux-fiche"]')).toHaveCount(0);
  await capturer(page, info, 'A-9-sans-iban');
});

// ---- Relecture Fable PR 865. B1 : le bouton du bas ne vise jamais un IBAN sans geste possible (IBAN illisible) s'il existe un IBAN vérifiable.
// N1 (« ne jamais perdre une fonctionnalité ») : chaque IBAN vérifié garde son « L'IBAN est faux », une fois par IBAN.
test('A-9 B1 (relecture Fable PR 865) fiche : IBAN illisible + IBAN à vérifier : le seul bouton vise l’IBAN à vérifier, et « L’IBAN est exact » y est possible', async ({ page }, info) => {
  const j = jeu();
  j.factures.push({ id: 'fa-5', fournisseur_siren: '900000001', iban_normalise: 'FR761234', email_expediteur: null, statut: 'a_valider', date_facture: '2026-11-23', created_at: '2026-11-23T09:00:00Z', etablissement_id: null, extraction: null });
  await poserBase(page, j);
  await ouvrir(page);
  await nom(page, 'Aciers Exemple').click();
  await expect(vueFiche(page).locator('[data-role="fiche-titre"]')).toHaveText('Aciers Exemple');
  await expect(fiche(page).locator('[data-iban="FR761234"]').first()).toBeAttached(); // l'IBAN illisible est bien dans la fiche
  const bouton = fiche(page).locator('[data-action="verifier-iban"]');
  await expect(bouton).toHaveCount(1);
  await expect(bouton).toHaveAttribute('data-iban', IBAN);
  await capturer(page, info, 'A-9-B1-illisible-et-a-verifier');
  await bouton.click();
  await expect(fenetre(page).locator('[data-role="iban-complet"]')).toHaveText('FR76 3000 6000 0112 3456 7890 189');
  await expect(fenetre(page).locator('[data-action="iban-exact"]')).toBeEnabled();
});

test('A-9 N1 (relecture Fable PR 865) fiche : deux IBAN vérifiés : chacun garde « L’IBAN est faux » (une fois par IBAN), qui ouvre sa question', async ({ page }, info) => {
  const j = jeu();
  j.confirmations.push({ id: 'ic-3', fournisseur_id: 'f-quinc', siren: '900000004', iban: IBAN_BE, facture_id: 'fa-4', moyen_verification: 'Appel au numéro connu', confirme_par: 'a@b.fr', confirme_le: '2026-11-15T10:00:00Z', revoque_le: null, motif_revocation: null });
  await poserBase(page, j);
  await ouvrir(page);
  await nom(page, 'Quincaillerie Fictive').click();
  await expect(fiche(page).locator('.af-iban-montre')).toHaveAttribute('data-etat', 'verifie');
  const montre = await fiche(page).locator('.af-iban-montre').getAttribute('data-iban');
  const autre = montre === IBAN_BE ? IBAN_NL : IBAN_BE;
  await fiche(page).locator('[data-action="autres-iban"]').click();
  const ligneAutre = fiche(page).locator(`[data-role="ibans-fournisseur"] li[data-iban="${autre}"]`);
  await expect(ligneAutre).toHaveAttribute('data-etat', 'verifie');
  await expect(fiche(page).locator('[data-action="iban-faux-fiche"]')).toHaveCount(2);
  await expect(fiche(page).locator(`[data-action="iban-faux-fiche"][data-iban="${montre}"]`)).toHaveCount(1);
  await expect(ligneAutre.locator('[data-action="iban-faux-fiche"]')).toHaveCount(1);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A-9-N1-deux-ibans-verifies');
  await ligneAutre.locator('[data-action="iban-faux-fiche"]').click();
  await expect(fenetre(page)).toContainText('Pourquoi cet IBAN est-il faux ?');
  await expect(fenetre(page).locator('[data-role="iban-complet"]')).toHaveText(autre.replace(/(.{4})/g, '$1 ').trim());
  expect(await appelsPorte(page)).toEqual([]);
});
