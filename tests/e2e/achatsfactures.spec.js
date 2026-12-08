// Module Achats « Factures » (25/11/2026, PR 8a, la LISTE seulement) : un test par critère (le nom commence par son numéro). Aucun appel réseau réel : la base et le webhook sont un faux réseau
// posé par le crochet de test `window.__accesBase` (émulateurs seulement, voir js/os/acces-base.js), qui garde ses données en mémoire dans la page. Fausses données : tests/_donnees-achatsfactures.js (aucune vraie identité).
//  F1 Kanban (3 colonnes, totaux avec avoir soustrait, étiquette Avoir) ; F2 pastilles de contrôle (couleur, forme, infobulle, jamais vert sans l'identité de l'espace) ; F3 vue Liste : tri par en-tête, recherche, filtres ;
//  F4 menu « … » : Examiner (ouvre la page), Archiver absent d'une facture à valider ; F5 archiver (confirmation, « Annuler » 8 s), Archives, désarchiver ; F6 favoris dans Filtres ;
//  F7 cas vide ; F8 cas d'erreur + « Réessayer » ; F9 export ; F10 connexion non réglée ; F11 refus du serveur ; F12 Réglages > Achats > Sauvegarde ; F13 pas de défilement horizontal ;
//  F14 liste incomplète et analyses non lues dites à l'écran ; F15 aucune écriture hors des actions « archiver » et « desarchiver ».
// PR A6 (28/11/2026) : derrière une porte (adresse base.exemple.test), archiver et désarchiver partent vers POST /action/<nom> de la base, sans ticket ni webhook ;
//  une base Supabase (adresse en …supabase.co, test A6-6) garde le webhook « actions » avec un ticket, comme avant.
// A64 (30/11/2026) : factures de TEST (vue v_factures_test de la migration 036, simulée par l'option `testsFactures` ; absente par défaut, comme une base sans 036) :
//  étiquette [TEST] orange, menu « Marquer comme test » / « Ce n'est plus un test », facture d'un fournisseur de test, filtre « Tests », têtes du Kanban, export.
// Captures dans tests/e2e/captures/achatsfactures/ (non commitées), une par état, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, attendreCalme, estTelephone, ouvrirSectionReglages } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });
const ROUTE = 'achatsfactures/liste';

// Lignes de la table `factures` (les colonnes de la base, sans les jointures : le module les rattache lui-même).
const CHANTIER_DE = { a1: 'c1', a12: 'c1', a13: 'c2', h1: 'c1', h8: 'c2' };
const LIGNES_TABLE = () => {
  const lignes = listeComplete().map((f) => { const { chantiers, etablissements_fournisseur, ...r } = f; return { ...r, chantier_id: CHANTIER_DE[f.id] ?? null, etablissement_id: null }; });
  const modele = lignes.find((l) => l.id === 'h1');
  // Un avoir accepté de 20 € : il se SOUSTRAIT dans le total de la colonne « Acceptées ».
  lignes.push({ ...modele, id: 'av1', numero: 'AV-1', numero_normalise: 'AV-1', type_document: 'avoir', montant_ht: 16.67, montant_tva: 3.33, montant_ttc: 20, fournisseur: 'Bricolo Dépôt', date_facture: '2026-11-21', extraction: null });
  return lignes;
};
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline' }, { id: 'c2', nom: 'Atelier Lorvan' }];
const NB_LIGNES = { a1: 3, a12: 1 };

/**
 * Faux réseau + badge simulé, posés AVANT le chargement de la page. `options` : { factures, favoris, lectureEnPanne, analysesEnPanne, refus, tronque }.
 * Les appels reçus sont gardés dans window.__appels ; les données vivent dans window.__faux (les actions les modifient comme le ferait n8n).
 */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; }); // ce fichier teste l'ANCIENNE page Factures (Kanban, code gardé en sommeil) : la liste livrée est la page à vues
  await page.addInitScript(({ factures, chantiers, nbLignes, favoris, lectureEnPanne, analysesEnPanne, refus, tronque, agences, fiches, testsFactures, refusTest, ibansFaux }) => {
    const faux = { factures: structuredClone(factures), chantiers, favoris: [...favoris], lectureEnPanne, analysesEnPanne, refus, tests: testsFactures ? structuredClone(testsFactures) : null, refusTest, ibansFaux };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes, plus = 0) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length + plus}` });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, hote: u.hostname, chemin: u.pathname, select: u.searchParams.get('select'), corps });
      if (u.pathname === '/rest/v1/factures') {
        const analyses = (u.searchParams.get('select') ?? '') === 'id,extraction';
        if (analyses) {
          if (faux.analysesEnPanne) return rep({ message: 'panne' }, 500);
          return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        }
        if (faux.lectureEnPanne) return rep({ message: 'panne' }, 500);
        const decalage = Number(u.searchParams.get('offset') ?? 0);
        const lignes = decalage > 0 ? (tronque ? [{ ...faux.factures.find((x) => x.id === 'h2'), id: `suite-${decalage}`, numero: `S-${decalage}`, numero_normalise: `S-${decalage}`, extraction: null }].map(({ extraction, ...r }) => r) : []) : faux.factures.map((f) => { const { extraction, ...r } = f; return r; });
        return tronque ? rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${faux.factures.length + 5000}` }) : liste(lignes);
      }
      if (u.pathname === '/rest/v1/chantiers') return liste(faux.chantiers);
      // A64 : la vue des factures de test (036) ; absente (null) = la base répond « relation inconnue », comme une base sans 036.
      if (u.pathname === '/rest/v1/v_factures_test') return faux.tests ? liste(faux.tests) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      const test = /^\/action\/((?:de)?marquer_test_facture)$/.exec(u.pathname);
      if (test && init.method === 'POST') {
        if (!faux.tests) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        if (faux.refusTest) return rep({ code: 'refus_essai', message: faux.refusTest }, 409);
        const voulu = test[1] === 'marquer_test_facture';
        const l = faux.tests.find((x) => x.facture_id === corps.facture_id);
        if (!voulu && l?.par_fournisseur) return rep({ code: 'test_par_fournisseur', message: 'Cette facture est celle d\'un fournisseur de test : elle reste une facture de test.' }, 409);
        if (voulu && !l) faux.tests.push({ facture_id: corps.facture_id, marquee: true, par_fournisseur: false });
        else if (l) l.marquee = voulu;
        faux.tests = faux.tests.filter((x) => x.marquee || x.par_fournisseur);
        return rep({ ok: true });
      }
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(agences ?? []);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(fiches ?? []); // aucune fiche : le filtre garde le nom lu sur chaque facture (A38)
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste([]);
      if (u.pathname === '/rest/v1/lignes_facture') {
        const ids = (u.searchParams.get('facture_id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').map((x) => x.replace(/"/g, '')).filter(Boolean);
        return liste(ids.flatMap((id) => Array.from({ length: nbLignes[id] ?? 0 }, (_, i) => ({ facture_id: id, position: i + 1 }))));
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep(faux.favoris);
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        const i = faux.favoris.findIndex((f) => f.genre === corps.p_genre && f.cle === corps.p_cle);
        if (i >= 0) { faux.favoris.splice(i, 1); return rep(false); }
        faux.favoris.push({ genre: corps.p_genre, cle: corps.p_cle });
        return rep(true);
      }
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      // Porte de la base (PR A6) : action prévue, réponse { ok: true } ; un refus rend le code et le message de la porte (409).
      const porte = /^\/action\/((?:des)?archiver_facture)$/.exec(u.pathname);
      if (porte && init.method === 'POST') {
        if (faux.refus) return rep({ code: 'archivage_deja_fait', message: faux.refus }, 409);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (!f) return rep({ code: 'facture_introuvable', message: 'Facture introuvable.' }, 404);
        f.archivee_le = porte[1] === 'archiver_facture' ? '2026-11-25T09:00:00Z' : null;
        return rep({ ok: true });
      }
      if (u.pathname === '/actions') {
        if (faux.refus) return rep({ ok: false, code: 'refus_essai', message: faux.refus }, 400);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (corps.action === 'archiver') { f.archivee_le = '2026-11-25T09:00:00Z'; return rep({ ok: true }); }
        if (corps.action === 'desarchiver') { f.archivee_le = null; return rep({ ok: true }); }
      }
      // IBAN faux (019 pas installée) : la porte répond 404 avec le code relation_inconnue (seul cas, avec 403 lecture_refusee, lu comme « liste vide »).
      if (u.pathname === '/rest/v1/ibans_faux' && faux.ibansFaux) return liste(faux.ibansFaux); // A80 : déclarations posées par le test
      if (u.pathname === '/rest/v1/ibans_faux') return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: LIGNES_TABLE(), chantiers: CHANTIERS, nbLignes: NB_LIGNES, favoris: [], lectureEnPanne: false, analysesEnPanne: false, refus: '', tronque: false, agences: [], fiches: null, testsFactures: null, refusTest: '', ibansFaux: null, ...options });
}
const appels = (page) => page.evaluate(() => window.__appels);
const appelsActions = async (page) => (await appels(page)).filter((a) => a.chemin === '/actions').map((a) => a.corps);
const appelsPorte = async (page) => (await appels(page)).filter((a) => a.chemin.startsWith('/action/')).map((a) => ({ nom: a.chemin.slice('/action/'.length), hote: a.hote, corps: a.corps }));
const tickets = async (page) => (await appels(page)).filter((a) => a.chemin === '/rest/v1/rpc/demander_ticket_n8n');
async function ouvrir(page, options, adresseBase) {
  await ecrireDocument('base_parametres/connexion', FICHE(adresseBase));
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0); // la première lecture est finie avant d'agir (sinon une panne posée trop tôt la fait échouer)
}
const colonne = (page, statut) => page.locator(`[data-colonne="${statut}"]`);
const carte = (page, id) => page.locator(`article[data-facture="${id}"]`);
const ligne = (page, id) => page.locator(`tr[data-facture="${id}"]`);

test('F1 le Kanban a les trois colonnes avec leurs factures, les totaux (un avoir se soustrait) et l\'étiquette « Avoir »', async ({ page }, info) => {
  await ouvrir(page);
  await expect(page.locator('[data-colonne]')).toHaveCount(3);
  await expect(colonne(page, 'a_valider').locator('article')).toHaveCount(8);
  await expect(colonne(page, 'acceptee').locator('article')).toHaveCount(4);
  await expect(colonne(page, 'refusee').locator('article')).toHaveCount(2);
  // 3 acceptées de 120 € moins l'avoir de 20 € = 340 € : l'avoir est soustrait, jamais additionné.
  await expect(colonne(page, 'acceptee').locator('.colonne-totaux')).toContainText(/4 factures · 340,00\s€/);
  await expect(carte(page, 'av1')).toContainText('Avoir');
  await expect(carte(page, 'av1')).toContainText(/-20,00\s€ TTC|−20,00\s€ TTC/);
  await expect(carte(page, 'h1')).not.toContainText('Avoir');
  await expect(carte(page, 'h2')).toHaveCount(0); // archivée : pas dans le Kanban
  await expect(page.locator('.compteur-liste')).toHaveText('14 factures');
  await expect(carte(page, 'a4')).toContainText('Ancienne facture sans analyse');
  await expect(carte(page, 'a3')).toContainText('Fournisseur inconnu');
  await capturer(page, info, 'F1-kanban');
});

// ---- 07/12/2026 : facture venue du Courrier pas encore lue : « Lecture en cours » (puis « Pas lue » si elle ne viendra pas) ; une facture lue ne change pas.
// Les trois factures du jeu : `a1` (lue, normale), `a2` marquée « venue du Courrier, pas lue » (vide), `h1` (acceptée, aussi vide et marquée : décidée avant d'être lue).
const COURRIER_VIDE = { fournisseur: null, numero: null, numero_normalise: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, extraction: null, extraction_erreur: 'lecture non branchée' };
async function ouvrirCourrier(page, { arriveeIlYAMs = 2 * 60 * 1000 } = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page);
  const arrivee = new Date(Date.now() - arriveeIlYAMs).toISOString();
  await page.addInitScript(({ vide, arrivee }) => {
    const a2 = window.__faux.factures.find((x) => x.id === 'a2'); Object.assign(a2, vide, { created_at: arrivee });
    const h1 = window.__faux.factures.find((x) => x.id === 'h1'); Object.assign(h1, vide, { created_at: arrivee });
  }, { vide: COURRIER_VIDE, arrivee });
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const badgeLecture = (zone) => zone.locator('[data-role="lecture-differee"]');

test('LC-ecran-1 en cours : la carte et la ligne d\'une facture venue du Courrier disent « Lecture en cours » (ⓘ qui explique), pas « Lecture impossible » ; une facture lue ne change pas', async ({ page }, info) => {
  await ouvrirCourrier(page);
  const c = carte(page, 'a2');
  await expect(badgeLecture(c)).toContainText('Lecture en cours');
  await expect(c.locator('.badge', { hasText: 'Lecture impossible' })).toHaveCount(0);
  await expect(c.locator('[data-role="numero-date"] [role="tooltip"]').first()).toContainText('Lecture en cours : le contenu de cette facture');
  await expect(badgeLecture(carte(page, 'a1'))).toHaveCount(0);   // lue : rien de nouveau
  await expect(carte(page, 'a1').locator('[data-role="numero-date"] [role="tooltip"]')).toHaveCount(0);
  await c.scrollIntoViewIfNeeded();
  await capturer(page, info, 'LC-ecran-1-kanban-lecture-en-cours');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(badgeLecture(ligne(page, 'a2'))).toContainText('Lecture en cours');
  await expect(ligne(page, 'a2').locator('td[data-role="date"] [role="tooltip"]')).toContainText('Lecture en cours');
  await expect(badgeLecture(ligne(page, 'a1'))).toHaveCount(0);
  await capturer(page, info, 'LC-ecran-1-liste-lecture-en-cours');
});

test('LC-ecran-2 pas lue : au bout du délai, ou si la facture est décidée, l\'écran dit « Pas lue » avec un ⓘ qui explique (jamais « en cours » pour toujours)', async ({ page }, info) => {
  await ouvrirCourrier(page, { arriveeIlYAMs: 9 * 60 * 60 * 1000 });
  await expect(badgeLecture(carte(page, 'a2'))).toContainText('Pas lue');
  await expect(badgeLecture(carte(page, 'a2'))).not.toContainText('en cours');
  await expect(carte(page, 'a2').locator('[data-role="numero-date"] [role="tooltip"]').first()).toContainText('la lecture automatique de cette facture n’a pas abouti');
  await capturer(page, info, 'LC-ecran-2-kanban-pas-lue');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(badgeLecture(ligne(page, 'h1'))).toContainText('Pas lue');   // décidée avant d'être lue : même tout de suite
  await expect(badgeLecture(ligne(page, 'h1')).locator('[role="tooltip"]')).toContainText('décidée avant d’être lue');
});

test('F2 pastille de contrôle : forme, couleur, texte et infobulle ; jamais verte tant que l\'identité de l\'espace n\'est pas réglée', async ({ page }, info) => {
  await ouvrir(page);
  const pastille = (id) => carte(page, id).locator('.pastille-controles');
  // a14 : doublon d'une facture déjà acceptée : rouge, avec la phrase dans l'infobulle et le nom accessible.
  await expect(pastille('a14')).toHaveAttribute('data-niveau', 'danger');
  await expect(pastille('a14')).toHaveClass(/pastille-danger-rouge/);
  await expect(pastille('a14')).toHaveAttribute('role', 'img');
  await expect(pastille('a14')).toHaveAttribute('title', /Anomalie : .*Doublon/);
  await expect(pastille('a14')).toHaveAttribute('aria-label', /Anomalie/);
  // Facture déjà décidée : gris, « rien à contrôler ».
  await expect(pastille('h1')).toHaveAttribute('data-niveau', 'neutre');
  await expect(pastille('h1')).toHaveAttribute('title', 'Facture déjà décidée : rien à contrôler');
  // Le destinataire ne peut pas être vérifié (l'identité de l'espace n'est lue nulle part) : aucune pastille verte, jamais.
  await expect(page.locator('.pastille-controles[data-niveau="ok"]')).toHaveCount(0);
  await expect(pastille('a12')).toHaveAttribute('data-niveau', 'neutre');
  // Une carte qui ouvre l'Examiner a un nom accessible qui cite la pastille.
  await expect(carte(page, 'a14')).toHaveAttribute('aria-label', /Examiner la facture : Point Q Matériaux\. Anomalie/);
  await capturer(page, info, 'F2-pastilles');
});

// N3-B, 2e partie (règle du 02/12/2026) : un numéro ou une date que la lecture n'a pas trouvés montrent « – » suivi du ⓘ, sur la carte du Kanban comme dans la Liste.
test('B9-kanban facture sans numéro ni date : la carte écrit « N° – ⓘ » et « date : – ⓘ » (« Non lu sur la facture. ») ; le ⓘ n’ouvre pas la facture ; même chose dans la Liste', async ({ page }, info) => {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page);
  await page.addInitScript(() => { const f = window.__faux.factures.find((x) => x.statut === 'a_valider'); f.numero = null; f.numero_normalise = null; f.date_facture = null; window.__sansNumero = f.id; });
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  const id = await page.evaluate(() => window.__sansNumero);
  const zone = carte(page, id).locator('[data-role="numero-date"]');
  await expect(zone.locator('[data-role="donnee-manquante"]')).toHaveCount(2);
  expect((await zone.innerText()).replace(/\s+/g, ' ').trim()).toBe('N° – · date : –');
  for (const t of await zone.locator('[role="tooltip"]').allTextContents()) expect(t).toBe('Non lu sur la facture.');
  await zone.locator('button[data-role="info"]').first().click(); // la bulle, pas la page de la facture
  await expect(zone.locator('[role="tooltip"]').first()).toBeVisible();
  await expect(page.locator('[data-bloc="champs"]')).toHaveCount(0);
  await carte(page, id).scrollIntoViewIfNeeded();
  await capturer(page, info, 'B9-kanban-numero-date-tiret-info');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(ligne(page, id).locator('td[data-role="numero"] [role="tooltip"]')).toHaveText('Non lu sur la facture.');
  await expect(ligne(page, id).locator('td[data-role="date"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
});

test('F3 vue Liste : le tableau, le tri par en-tête, la recherche sans accents et le filtre par fournisseur', async ({ page }, info) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(14);
  // « Décidée le/par » d'une facture pas encore décidée est sans objet, pas un manque (décision du 02/12/2026) : « — » comme avant, sans ⓘ.
  const nonDecidee = page.locator('tr[data-facture] td[data-libelle="Décidée le/par"]').filter({ hasText: /^—$/ });
  expect(await nonDecidee.count()).toBeGreaterThan(0);
  await expect(page.locator('tr[data-facture] td[data-libelle="Décidée le/par"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await page.getByLabel('Rechercher une facture').fill('electro');
  await expect(page.locator('tr[data-facture]')).toHaveCount(0); // la seule facture « Électro » est archivée
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune facture ne correspond à ta recherche.');
  await page.locator('[data-etat="vide"]').getByRole('button', { name: 'Tout effacer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(14);
  await page.getByLabel('Rechercher une facture').fill('ferronnerie');
  await expect(page.locator('tr[data-facture]')).toHaveCount(2);
  await expect(page.locator('.compteur-liste')).toHaveText('2 sur 14 factures');
  await page.getByLabel('Rechercher une facture').fill('');
  await expect(page.locator('tr[data-facture]')).toHaveCount(14); // état stable avant d'enchaîner
  await expect(page.locator('.compteur-liste')).toHaveText('14 factures');
  // Clic sur l'en-tête « Montant TTC » : plus grand d'abord (l'avoir négatif en dernier), puis l'autre sens.
  await page.locator('[data-tri="montant"]').click();
  await expect(page.locator('th[aria-sort="descending"]')).toContainText('Montant TTC');
  await expect(page.locator('tr[data-facture]').first()).toHaveAttribute('data-facture', 'a1'); // 1 541,40 €
  await expect(page.locator('tr[data-facture]').last()).toHaveAttribute('data-facture', 'a5'); // montant illisible : toujours en dernier
  await page.locator('[data-tri="montant"]').click();
  await expect(page.locator('tr[data-facture]').first()).toHaveAttribute('data-facture', 'av1');
  // Filtre par fournisseur.
  await page.locator('[data-action="filtres"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('[data-filtre="fournisseurs"] [data-action="ouvrir-liste-a-cases"]').click(); // 10 fournisseurs : liste déroulante à cases (A38)
  await page.locator('[data-filtre="fournisseurs"]').getByRole('checkbox', { name: 'Loxbel Location' }).check();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Appliquer' })).toBeEnabled();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(1);
  await expect(page.locator('.pastille-filtre')).toContainText('Fournisseur : Loxbel Location');
  await capturer(page, info, 'F3-liste-filtree');
});

test('F4 menu « … » : « Examiner » ouvre la page de la facture ; « Archiver » n\'existe pas pour une facture à valider', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'a1').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner']);
  await page.getByRole('menuitem', { name: /Examiner/ }).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/a1$/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner', 'Archiver']);
  await page.keyboard.press('Escape');
  // Un clic sur la carte ouvre la même page.
  await carte(page, 'a2').click({ position: { x: 20, y: 40 } });
  await expect(page).toHaveURL(/achatsfactures\/examiner\/a2$/);
  await capturer(page, info, 'F4-examiner-ouvert');
});

test('F5 A6-9 A6-5 archiver par la porte : confirmation, puis « Annuler » ; la facture passe dans Archives ; désarchiver la remet (même route, sans ticket ni webhook)', async ({ page }, info) => {
  await ouvrir(page);
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await expect(page.getByRole('dialog')).toContainText('Archiver cette facture ?');
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('.toast')).toContainText('Facture archivée');
  await expect(carte(page, 'h1')).toHaveCount(0);
  await capturer(page, info, 'F5-archive-annuler');
  await page.locator('[data-action="toast-action"]').click(); // « Annuler »
  await expect(carte(page, 'h1')).toBeVisible();
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(carte(page, 'h1')).toHaveCount(0);
  await page.getByRole('button', { name: 'Archives' }).click();
  await expect(page.locator('.compteur-liste')).toHaveText('2 factures archivées');
  await expect(ligne(page, 'h2')).toBeVisible();
  await capturer(page, info, 'F5-archives');
  await ligne(page, 'h2').locator('[data-action="menu-facture"]').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Examiner', 'Désarchiver']);
  await page.getByRole('menuitem', { name: 'Désarchiver' }).click();
  await expect(page.locator('.toast').last()).toContainText('Facture désarchivée');
  await expect(ligne(page, 'h2')).toHaveCount(0);
  const porte = await appelsPorte(page);
  expect(porte.map((a) => [a.nom, a.corps.facture_id])).toEqual([['archiver_facture', 'h1'], ['desarchiver_facture', 'h1'], ['archiver_facture', 'h1'], ['desarchiver_facture', 'h2']]);
  expect(porte.every((a) => a.hote === 'base.exemple.test')).toBe(true); // la porte de la base, pas le service n8n
  expect(porte.every((a) => Object.keys(a.corps).join() === 'facture_id')).toBe(true); // rien d'autre que l'identifiant : ni la personne, ni le « par où »
  expect(await appelsActions(page)).toEqual([]); // aucun webhook
  expect(await tickets(page)).toEqual([]); // aucun ticket
});

test('A6-6 base Supabase (maison de Jérôme) : archiver et « Annuler » partent toujours vers le webhook « actions » avec un ticket, comme avant', async ({ page }) => {
  await ouvrir(page, undefined, https('xxxx.supabase.co'));
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('.toast')).toContainText('Facture archivée');
  await expect(carte(page, 'h1')).toHaveCount(0);
  await page.locator('[data-action="toast-action"]').click(); // « Annuler »
  await expect(carte(page, 'h1')).toBeVisible();
  const actions = await appelsActions(page);
  expect(actions.map((a) => [a.action, a.facture_id])).toEqual([['archiver', 'h1'], ['desarchiver', 'h1']]);
  expect(actions.every((a) => Object.keys(a).sort().join() === 'action,facture_id')).toBe(true);
  expect((await tickets(page)).length).toBe(2); // un ticket neuf par appel
  expect(await appelsPorte(page)).toEqual([]);
});

// PR A15-1 (migration 019) : les lectures qui ne cassent jamais. Base de la porte : le type du retrait des vérifications et les IBAN faux sont demandés ; ici la table
// ibans_faux n'existe pas encore (404, comme tant que 019 n'est pas installée) : la liste s'affiche quand même, sans message d'erreur.
test('A15-1 lectures des IBAN (base de la porte) : type du retrait demandé, IBAN faux demandés ; table absente = liste vide, l\'écran marche', async ({ page }) => {
  await ouvrir(page);
  await expect(carte(page, 'h1')).toBeVisible();
  await expect.poll(async () => (await appels(page)).some((a) => a.chemin === '/rest/v1/ibans_faux')).toBe(true);
  const a = await appels(page);
  expect(a.find((x) => x.chemin === '/rest/v1/ibans_confirmes').select.split(',')).toContain('motif_revocation_type');
  expect(a.find((x) => x.chemin === '/rest/v1/ibans_faux').select).toBe('id,fournisseur_id,siren,iban,reponse,declare_par,declare_le');
  await expect(page.getByText('Impossible de charger les factures')).toHaveCount(0);
});

test('A15-1 lectures des IBAN (base Supabase) : ni le type du retrait (colonne absente chez Supabase) ni la table des IBAN faux ne sont demandés', async ({ page }) => {
  await ouvrir(page, undefined, https('xxxx.supabase.co'));
  await expect(carte(page, 'h1')).toBeVisible();
  await expect.poll(async () => (await appels(page)).some((a) => a.chemin === '/rest/v1/ibans_confirmes')).toBe(true);
  const a = await appels(page);
  expect(a.find((x) => x.chemin === '/rest/v1/ibans_confirmes').select.split(',')).not.toContain('motif_revocation_type');
  expect(a.some((x) => x.chemin === '/rest/v1/ibans_faux')).toBe(false);
});

test('F6 favoris : l\'étoile de la fenêtre « Filtres » met un fournisseur en tête avec un trait, et le retient (genre « entreprise »)', async ({ page }, info) => {
  await ouvrir(page, { favoris: [{ genre: 'chantier', cle: 'c2' }] });
  await page.locator('[data-action="filtres"]').click();
  const fournisseurs = page.locator('[data-filtre="fournisseurs"]');
  await fournisseurs.locator('[data-action="ouvrir-liste-a-cases"]').click(); // 10 fournisseurs : liste déroulante à cases (A38)
  const etoileFerro = fournisseurs.locator('.ligne-favori', { hasText: 'Ferronnerie du Verdon' }).locator('.bouton-etoile');
  await expect(etoileFerro).not.toHaveClass(/est-favori/);
  await etoileFerro.click();
  await expect(fournisseurs.locator('.ligne-favori').first()).toContainText('Ferronnerie du Verdon'); // remonte en tête
  await expect(fournisseurs.locator('.favori-sep')).toHaveCount(1);
  await expect(fournisseurs.locator('.ligne-favori', { hasText: 'Ferronnerie du Verdon' }).locator('.bouton-etoile')).toHaveAttribute('aria-label', /Retirer .* des favoris/);
  // Le chantier mis en favori avant l'ouverture est déjà en tête de sa liste.
  await expect(page.locator('[data-filtre="chantiers"] .ligne-favori').first()).toContainText('Atelier Lorvan');
  const bascules = (await appels(page)).filter((a) => a.chemin === '/rest/v1/rpc/basculer_favori_os');
  expect(bascules.map((b) => b.corps)).toEqual([{ p_genre: 'entreprise', p_cle: '500000021' }]);
  await capturer(page, info, 'F6-favoris');
});

test('F7 cas vide : aucune facture, le message ; export grisé', async ({ page }, info) => {
  await ouvrir(page, { factures: [] });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucune facture pour l’instant');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await capturer(page, info, 'F7-vide');
});

test('F8 cas d\'erreur : la lecture des factures échoue ; message clair et « Réessayer » qui relance', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture du faux réseau échoue exprès (erreur 500)' });
  await ouvrir(page, { lectureEnPanne: true });
  await expect(page.locator('[data-etat="erreur"]')).toContainText('Impossible de charger les factures');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await capturer(page, info, 'F8-erreur');
  await page.evaluate(() => { window.__faux.lectureEnPanne = false; });
  await page.locator('[data-etat="erreur"] [data-action="reessayer"]').click();
  await expect(carte(page, 'a1')).toBeVisible();
});

test('F9 export : le fichier part avec le nom du jour, ne contient que ce qui est affiché et aucune coordonnée bancaire', async ({ page }) => {
  await ouvrir(page);
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-factures"]').click()]);
  expect(fichier.suggestedFilename()).toMatch(/^factures-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await (await import('node:fs/promises')).readFile(await fichier.path(), 'utf8');
  expect(texte).toContain('Point Q Matériaux');
  expect(texte).not.toContain('Électro Services'); // archivée : pas dans la vue affichée
  expect(texte).not.toMatch(/FR76|FR14/);
  expect(texte).toContain(';-20,00;Avoir;'.replace(';-20,00;', ';-16,67;-3,33;-20,00;')); // l'avoir sort en négatif
  expect(texte.split('\r\n')[0]).toBe('﻿Numéro;Fournisseur;SIREN;Date de la facture;HT;TVA;TTC;Type;Statut;Décideur;Date de décision;Motif de refus;Chantier;Test');
});

test('F10 connexion non réglée : l\'écran le dit avec le lien vers Réglages (aucune lecture tentée)', async ({ page }, info) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('[data-role="achats-etat-texte"]')).toHaveText('Connexion à la base non réglée : Réglages > Connexion à la base');
  await expect(page.locator('[data-action="exporter-factures"]')).toBeDisabled();
  await capturer(page, info, 'F10-non-regle');
});

test('F11 le serveur refuse l\'archivage : son message est montré sur l\'écran, la liste est relue', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la fausse porte refuse exprès (erreur 409)' });
  await ouvrir(page, { refus: 'Cette facture est déjà archivée.' });
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('[data-erreur="action"]')).toBeVisible();
  await expect(page.locator('[data-erreur="action"]')).toContainText('Cette facture est déjà archivée.'); // le message de la porte, tel quel
  await expect(carte(page, 'h1')).toBeVisible(); // rien n'a changé
  await capturer(page, info, 'F11-refus');
});

test('F12 Réglages > Achats > Sauvegarde des factures : un bouton d\'export de toutes les données', async ({ page }, info) => {
  await ouvrir(page);
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click(); // depuis le 26/11/2026, la sauvegarde de chaque module est repliée sous « Sauvegardes séparées »
  await expect(page.locator('#reglages-export-achatsfactures')).toBeVisible();
  const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-factures-toutes"]').click()]);
  expect(fichier.suggestedFilename()).toMatch(/^factures-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await (await import('node:fs/promises')).readFile(await fichier.path(), 'utf8');
  expect(texte).toContain('Électro Services'); // l'export des Réglages prend TOUT, archivées comprises
  await capturer(page, info, 'F12-reglages');
});

test('F13 pas de défilement horizontal, dans les trois vues', async ({ page }) => {
  await ouvrir(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-facture]').first()).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.getByRole('button', { name: 'Archives' }).click();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  if (estTelephone(page)) await expect(page.locator('.tableau-factures thead')).toBeVisible(); // en-têtes triables : une rangée de boutons défilante, pas de tableau coupé
});

test('F14 liste incomplète et analyses non lues : l\'écran le dit, les pastilles des factures à valider restent grises', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des analyses échoue exprès (erreur 500)' });
  await ouvrir(page, { analysesEnPanne: true, tronque: true });
  await expect(page.locator('[data-role="factures-avis"]')).toContainText('Les contrôles automatiques n’ont pas pu être lus');
  await expect(page.locator('[data-role="factures-incomplete"]')).toContainText('Liste incomplète');
  await expect(carte(page, 'a14').locator('.pastille-controles')).toHaveAttribute('data-niveau', 'neutre');
  await expect(carte(page, 'a14').locator('.pastille-controles')).toHaveAttribute('title', /Contrôles non faits/);
  await capturer(page, info, 'F14-avertissements');
});

test('F15 la liste n\'écrit rien : seules les actions « archiver » et « desarchiver » partent, jamais une écriture directe dans la base', async ({ page }) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Liste' }).click();
  await page.locator('[data-tri="fournisseur"]').click();
  await page.getByLabel('Rechercher une facture').fill('point');
  const ecritures = (await appels(page)).filter((a) => a.methode && a.methode !== 'GET' && !a.chemin.includes('/rpc/'));
  expect(ecritures).toEqual([]);
});

test('F16 si la relecture après un archivage échoue, un avis dit que la liste n\'est peut-être pas à jour', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la relecture du faux réseau échoue exprès (erreur 500)' });
  await ouvrir(page);
  await page.evaluate(() => { window.__faux.lectureEnPanne = true; });
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Archiver' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archiver' }).click();
  await expect(page.locator('[data-role="factures-avis"]')).toContainText('n’a pas pu être relue');
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0); // l'écran garde ce qui était affiché
});

// ---------------------------------------------------------------- A38 (29/11/2026) : fenêtre « Filtres » sans boîte qui défile ; fournisseur regroupé par fiche.
/** Éléments de la fenêtre ouverte qui défilent eux-mêmes (hors la fenêtre et son corps) : il n'en faut aucun. */
const boitesQuiDefilent = (page) => page.evaluate(() => {
  const boite = document.querySelector('.dialogue-filtres');
  return [...boite.querySelectorAll('*')].filter((el) => {
    if (el.classList.contains('dialogue-corps')) return false;
    const s = getComputedStyle(el);
    return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
  }).map((el) => el.className || el.tagName);
});

test('A38-1 la fenêtre « Filtres » n\'a aucune boîte qui défile : chaque groupe s\'affiche en entier, liste du fournisseur ouverte comprise', async ({ page }, info) => {
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await boitesQuiDefilent(page)).toEqual([]);
  await page.locator('[data-filtre="fournisseurs"] [data-action="ouvrir-liste-a-cases"]').click();
  await expect(page.locator('[data-filtre="fournisseurs"] .liste-a-cases-options .case')).toHaveCount(10); // 10 fournisseurs hors archives (plus de 3)
  for (const c of await page.locator('[data-filtre="fournisseurs"] .liste-a-cases-options .case').all()) await expect(c).toBeVisible(); // toutes là, aucune cachée dans une boîte
  expect(await boitesQuiDefilent(page)).toEqual([]);
  await capturer(page, info, 'A38-1-filtres-sans-defilement');
});

test('A38-2 un groupe de 3 valeurs ou moins (Chantier : 3) : cases en ligne, côte à côte, sans liste déroulante', async ({ page }, info) => {
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  const chantiers = page.locator('[data-filtre="chantiers"]');
  await expect(chantiers.locator('.liste-a-cases')).toHaveCount(0);
  await expect(chantiers.locator('.cases input[type="checkbox"]')).toHaveCount(3);
  if (!estTelephone(page)) {
    const [a, b] = await chantiers.locator('.ligne-favori').evaluateAll((els) => els.slice(0, 2).map((e) => e.getBoundingClientRect().top));
    expect(Math.abs(a - b)).toBeLessThan(4); // sur la même ligne
  }
  await capturer(page, info, 'A38-2-cases-en-ligne');
});

test('L1 règle « plus de 3 choix = liste à cocher » : fournisseur fermé (Tous), ouvert avec recherche « Ferro », un fournisseur coché, résultat ; étoiles favoris gardées ; Statut (3 choix) reste en cases', async ({ page }, info) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Liste' }).click();
  await page.locator('[data-action="filtres"]').click();
  const groupe = page.locator('[data-filtre="fournisseurs"]');
  await expect(groupe.locator('.liste-a-cases')).toHaveCount(1);
  await expect(groupe.locator('[data-action="ouvrir-liste-a-cases"]')).toHaveText('Tous');
  await expect(groupe.locator('.liste-a-cases-panneau')).toBeHidden(); // fermée : une seule ligne, plus de cases sur plusieurs lignes
  await expect(page.locator('[data-groupe="statut"] .liste-a-cases')).toHaveCount(0); // 3 choix : cases en ligne
  await capturer(page, info, 'L1-1-liste-fermee');
  await groupe.locator('[data-action="ouvrir-liste-a-cases"]').click();
  const recherche = groupe.getByRole('searchbox', { name: 'Rechercher : Fournisseur' });
  await recherche.fill('Ferro');
  await expect(groupe.locator('.liste-a-cases-options .case:visible')).toHaveCount(1);
  await expect(groupe.locator('.liste-a-cases-options .ligne-favori:visible .bouton-etoile')).toHaveCount(1); // l'étoile favori est gardée
  await capturer(page, info, 'L1-2-liste-ouverte-recherche');
  await groupe.getByRole('checkbox', { name: 'Ferronnerie du Verdon' }).check();
  await expect(groupe.locator('[data-action="ouvrir-liste-a-cases"]')).toHaveText('Ferronnerie du Verdon');
  await capturer(page, info, 'L1-3-fournisseur-coche');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(2);
  await expect(page.locator('.pastille-filtre')).toHaveCount(1); // la puce du filtre actif sous la barre
  await capturer(page, info, 'L1-4-resultat');
});

test('A38-3 un groupe de plus de 3 valeurs (Fournisseur : 10) : liste « Tous ▾ », « Rechercher » en haut, plusieurs choix', async ({ page }, info) => {
  await ouvrir(page);
  await page.getByRole('button', { name: 'Liste' }).click();
  await page.locator('[data-action="filtres"]').click();
  const groupe = page.locator('[data-filtre="fournisseurs"]');
  const bouton = groupe.locator('[data-action="ouvrir-liste-a-cases"]');
  await expect(bouton).toHaveText('Tous');
  await expect(groupe.locator('.liste-a-cases-panneau')).toBeHidden();
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const recherche = groupe.getByRole('searchbox', { name: 'Rechercher : Fournisseur' });
  await expect(recherche).toBeFocused();
  await recherche.fill('ferro');
  await expect(groupe.locator('.liste-a-cases-options .case:visible')).toHaveCount(1);
  await groupe.getByRole('checkbox', { name: 'Ferronnerie du Verdon' }).check();
  await recherche.fill('');
  await groupe.getByRole('checkbox', { name: 'Loxbel Location' }).check();
  await expect(bouton).toHaveText('2 choisis');
  await capturer(page, info, 'A38-3-liste-a-cases-ouverte');
  await page.keyboard.press('Escape'); // referme la liste, pas la fenêtre
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(groupe.locator('.liste-a-cases-panneau')).toBeHidden();
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(3); // 2 Ferronnerie + 1 Loxbel
  await expect(page.locator('.pastille-filtre')).toHaveCount(2);
});

test('A38-4 deux orthographes d\'un même fournisseur (même SIREN, même fiche) : UNE ligne au nom de la fiche, qui montre les factures des deux orthographes', async ({ page }, info) => {
  const factures = LIGNES_TABLE().map((l) => (l.id === 'a14' ? { ...l, fournisseur: 'POINT Q MATERIAUX SAS' } : l.id === 'h9' ? { ...l, fournisseur: 'Point-Q' } : l));
  await ouvrir(page, { factures, fiches: [{ id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux' }] });
  await page.getByRole('button', { name: 'Liste' }).click();
  await page.locator('[data-action="filtres"]').click();
  const groupe = page.locator('[data-filtre="fournisseurs"]');
  await groupe.locator('[data-action="ouvrir-liste-a-cases"]').click();
  await expect(groupe.getByRole('checkbox', { name: /point/i })).toHaveCount(1);
  await expect(groupe.getByRole('checkbox', { name: 'Point Q Matériaux' })).toHaveCount(1);
  await groupe.getByRole('checkbox', { name: 'Point Q Matériaux' }).check();
  await capturer(page, info, 'A38-4-fournisseur-par-fiche');
  await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(3);
  for (const id of ['a1', 'a14', 'h9']) await expect(ligne(page, id)).toHaveCount(1);
  await expect(ligne(page, 'a14')).toContainText('Point Q Matériaux'); // la ligne montre le nom de la fiche
  await expect(ligne(page, 'a14').locator('td').first()).toHaveAttribute('title', 'POINT Q MATERIAUX SAS'); // le nom lu reste au survol : rien n'est modifié
  const ecritures = (await appels(page)).filter((a) => a.methode && a.methode !== 'GET' && !a.chemin.includes('/rpc/'));
  expect(ecritures).toEqual([]);
});

// ---------------------------------------------------------------- A39 (29/11/2026) : l'écran Factures en « vue table » (règles de Jérôme) :
// chaque colonne se filtre selon son type dans « Filtres » (un groupe par colonne, dans l'ordre des colonnes), l'entonnoir de l'en-tête ouvre le bon groupe
// et devient coloré quand la colonne est filtrée, chaque colonne se trie, la ligne ouvre la facture ; le Kanban et la Liste ont les mêmes filtres.
const entonnoir = (page, col) => page.locator(`[data-action="filtrer-colonne"][data-colonne="${col}"]`);
const fenetre = (page) => page.getByRole('dialog');
const appliquer = (page) => fenetre(page).getByRole('button', { name: 'Appliquer' }).click();
async function enListe(page) {
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(14);
}

test('A39-1 la fenêtre « Filtres » a un groupe par colonne, dans l\'ordre des colonnes, chacun du bon type', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await page.locator('[data-action="filtres"]').click();
  const groupes = await fenetre(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => `${e.dataset.groupe}:${e.dataset.type}`));
  expect(groupes).toEqual(['fournisseur:valeurs', 'numero:contient', 'date:date', 'chantier:valeurs', 'montant:montant', 'statut:valeurs', 'decision:date', 'controles:ouinon']);
  const colonnes = await page.locator('thead th[data-colonne]').evaluateAll((els) => els.map((e) => e.dataset.colonne));
  expect(colonnes).toEqual(['fournisseur', 'numero', 'date', 'chantier', 'montant', 'statut', 'decision', 'controles']);
  await expect(fenetre(page).locator('[data-groupe="statut"] .cases input[type="checkbox"]')).toHaveCount(3); // 3 valeurs : cases en ligne
  await expect(fenetre(page).locator('[data-groupe="controles"]').getByRole('radio')).toHaveCount(3); // Tous / Oui / Non
  expect(await boitesQuiDefilent(page)).toEqual([]);
  await capturer(page, info, 'A39-1-filtres-par-colonne');
});

test('A39-2 « contient » : l\'entonnoir du N° ouvre la fenêtre sur ce champ ; le filtre garde les numéros qui contiennent le texte, et l\'entonnoir devient coloré', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await expect(entonnoir(page, 'numero')).toHaveAttribute('data-filtree', 'non');
  await entonnoir(page, 'numero').click();
  await expect(fenetre(page)).toBeVisible();
  await expect(fenetre(page).getByLabel('N° : contient')).toBeFocused();
  await fenetre(page).getByLabel('N° : contient').fill('fa-2026');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(3); // a1, a14, h9
  await expect(page.locator('.pastille-filtre')).toContainText('N° contient « fa-2026 »');
  await expect(entonnoir(page, 'numero')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'numero')).toHaveClass(/est-filtree/);
  await expect(entonnoir(page, 'fournisseur')).toHaveAttribute('data-filtree', 'non');
  // En couleur : son fond n'est plus transparent, contrairement à un entonnoir de colonne non filtrée.
  const fond = (col) => entonnoir(page, col).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await fond('numero')).not.toBe(await fond('fournisseur'));
  await capturer(page, info, 'A39-2-contient-entonnoir-colore');
});

test('A39-3 « de … à … » (Montant TTC) : l\'entonnoir ouvre le groupe du montant ; « à partir de 121 € » garde les deux factures au-dessus', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await entonnoir(page, 'montant').click();
  await expect(fenetre(page).getByLabel('Montant TTC : de')).toBeFocused();
  // A39-11 bornes inversées : un petit texte le dit, et disparaît quand c'est corrigé.
  const inversees = fenetre(page).locator('[data-groupe="montant"] [data-role="bornes-inversees"]');
  await expect(inversees).toBeHidden();
  await fenetre(page).getByLabel('Montant TTC : de').fill('200');
  await fenetre(page).getByLabel('Montant TTC : à').fill('100');
  await expect(inversees).toBeVisible();
  await expect(inversees).toHaveText('« De » doit être plus petit que « À »');
  await fenetre(page).getByLabel('Montant TTC : à').fill('');
  await expect(inversees).toBeHidden();
  await fenetre(page).getByLabel('Montant TTC : de').fill('121');
  await capturer(page, info, 'A39-3-montant-de-a');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(2); // 1 541,40 € et 125,50 €
  for (const id of ['a1', 'a3']) await expect(ligne(page, id)).toHaveCount(1);
  await expect(entonnoir(page, 'montant')).toHaveAttribute('data-filtree', 'oui');
  await expect(page.locator('.pastille-filtre')).toContainText(/Montant à partir de 121,00\s€/);
});

test('A39-4 « du … au … » (Date et Décidée le) : bornes comprises', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await entonnoir(page, 'decision').click();
  await expect(fenetre(page).getByLabel('Décidée le : du')).toBeFocused();
  await fenetre(page).getByLabel('Décidée le : du').fill('2026-11-01');
  await fenetre(page).getByLabel('Décidée le : au').fill('2026-11-30');
  await capturer(page, info, 'A39-4-date-du-au');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(4); // h1, av1 (12/11), h11, h12 (02/11) ; h8 et h9 sont d'octobre
  await expect(entonnoir(page, 'decision')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'date')).toHaveAttribute('data-filtree', 'non');
  await entonnoir(page, 'date').click();
  await fenetre(page).getByLabel('Date : du').fill('2026-11-21');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(1); // l'avoir du 21/11, décidé le 12/11
  await expect(ligne(page, 'av1')).toHaveCount(1);
  await expect(page.locator('.pastille-filtre')).toHaveCount(3);
});

test('A39-5 « Tous / Oui / Non » (Contrôles) : « Oui » garde les factures avec un point à vérifier, « Non » les autres', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  const aVerifier = await page.locator('tr[data-facture] .pastille-controles[data-niveau="danger"]').count();
  expect(aVerifier).toBeGreaterThan(0);
  await entonnoir(page, 'controles').click();
  const groupe = fenetre(page).locator('[data-groupe="controles"]');
  await expect(groupe.getByRole('radio', { name: 'Tous' })).toBeChecked();
  await groupe.getByRole('radio', { name: 'Oui' }).check();
  await capturer(page, info, 'A39-5-oui-non');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(aVerifier);
  await expect(page.locator('tr[data-facture] .pastille-controles:not([data-niveau="danger"])')).toHaveCount(0);
  await expect(page.locator('.pastille-filtre')).toContainText('Contrôles : un point à vérifier');
  await entonnoir(page, 'controles').click();
  await fenetre(page).locator('[data-groupe="controles"]').getByRole('radio', { name: 'Non' }).check();
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(14 - aVerifier);
  await expect(page.locator('tr[data-facture] .pastille-controles[data-niveau="danger"]')).toHaveCount(0);
  await expect(page.locator('.pastille-filtre')).toContainText('Contrôles : aucun point signalé');
  await expect(page.locator('.pastille-filtre')).not.toContainText('rien à vérifier');
});

test('A39-5 « Non » garde aussi les factures aux contrôles NON faits (pastille grise) : le texte dit « aucun point signalé », pas « rien à vérifier »', async ({ page }, info) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'la lecture des analyses échoue exprès (erreur 500) : les pastilles des factures à valider sont grises' });
  await ouvrir(page, { analysesEnPanne: true });
  await enListe(page);
  await expect(ligne(page, 'a14').locator('.pastille-controles')).toHaveAttribute('data-niveau', 'neutre');
  await expect(ligne(page, 'a14').locator('.pastille-controles')).toHaveAttribute('title', /Contrôles non faits/);
  await entonnoir(page, 'controles').click();
  const groupe = fenetre(page).locator('[data-groupe="controles"]');
  await expect(groupe.locator('legend')).toHaveText('Contrôles : un point signalé');
  await groupe.getByRole('radio', { name: 'Non' }).check();
  await appliquer(page);
  await expect(ligne(page, 'a14')).toHaveCount(1); // contrôles non faits : gardée par « Non »
  await expect(page.locator('.pastille-filtre')).toContainText('Contrôles : aucun point signalé');
  await expect(page.locator('.pastille-filtre')).not.toContainText('rien à vérifier');
  await capturer(page, info, 'A39-5-non-controles-non-faits');
});

test('A39-6 l\'entonnoir d\'une colonne à valeurs (Fournisseur, plus de 8) ouvre sa liste à cases ; le Statut (3 valeurs) en cases en ligne', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await entonnoir(page, 'fournisseur').click();
  const fournisseurs = fenetre(page).locator('[data-groupe="fournisseur"]');
  await expect(fournisseurs.locator('[data-action="ouvrir-liste-a-cases"]')).toHaveAttribute('aria-expanded', 'true');
  await fournisseurs.getByRole('checkbox', { name: 'Loxbel Location' }).check();
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(1);
  await expect(entonnoir(page, 'fournisseur')).toHaveAttribute('data-filtree', 'oui');
  await entonnoir(page, 'statut').click();
  const statut = fenetre(page).locator('[data-groupe="statut"]');
  await expect(statut.locator('.liste-a-cases')).toHaveCount(0);
  await expect(fenetre(page).locator('[data-groupe="fournisseur"] [data-action="ouvrir-liste-a-cases"]')).toHaveText('Loxbel Location'); // le filtre posé est gardé (liste fermée)
  await expect(statut.locator('.cases input[type="checkbox"]')).toHaveCount(3);
  await capturer(page, info, 'A39-6-entonnoir-statut');
  await page.keyboard.press('Escape');
});

test('A39-7 chaque colonne se trie par son en-tête ; cliquer l\'entonnoir ne trie pas', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  for (const col of ['fournisseur', 'numero', 'date', 'chantier', 'montant', 'statut', 'decision', 'controles']) {
    await page.locator(`[data-tri="${col}"]`).click();
    await expect(page.locator(`th[data-colonne="${col}"]`)).not.toHaveAttribute('aria-sort', 'none');
    await expect(page.locator('th[aria-sort="ascending"], th[aria-sort="descending"]')).toHaveCount(1);
  }
  // Contrôles, du plus grave au moins grave : l'anomalie rouge d'abord.
  await expect(page.locator('th[data-colonne="controles"]')).toHaveAttribute('aria-sort', 'ascending');
  await expect(page.locator('tr[data-facture]').first().locator('.pastille-controles')).toHaveClass(/pastille-danger-rouge/);
  await page.locator('[data-tri="statut"]').click();
  await expect(page.locator('tr[data-facture]').first().locator('td').nth(5)).toContainText('À valider');
  await page.locator('[data-tri="statut"]').click();
  await expect(page.locator('tr[data-facture]').first().locator('td').nth(5)).toContainText('Refusée');
  await entonnoir(page, 'numero').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('th[data-colonne="statut"]')).toHaveAttribute('aria-sort', 'descending');
  await expect(page.locator('th[data-colonne="numero"]')).toHaveAttribute('aria-sort', 'none');
  await capturer(page, info, 'A39-7-tri-colonne');
});

test('A39-8 le Kanban et la Liste ont les mêmes filtres ; la ligne ouvre la facture', async ({ page }, info) => {
  await ouvrir(page);
  await enListe(page);
  await entonnoir(page, 'statut').click();
  await fenetre(page).locator('[data-groupe="statut"]').getByRole('checkbox', { name: 'Refusée' }).check();
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(2); // h11, h12 (h2 est archivée)
  await page.getByRole('button', { name: 'Kanban' }).click();
  await expect(colonne(page, 'refusee').locator('article')).toHaveCount(2);
  await expect(colonne(page, 'a_valider').locator('article')).toHaveCount(0);
  await expect(colonne(page, 'acceptee').locator('article')).toHaveCount(0);
  // Les colonnes non cochées disent qu'elles sont cachées par le filtre (et non « Aucune facture … »).
  for (const st of ['a_valider', 'acceptee']) await expect(colonne(page, st).locator('.colonne-vide')).toHaveText('Cachées par le filtre Statut.');
  await expect(colonne(page, 'refusee').locator('[data-role="cachee-par-statut"]')).toHaveCount(0);
  await expect(page.locator('.pastille-filtre')).toContainText('Statut : Refusée');
  await page.locator('[data-action="filtres"]').click();
  await expect(fenetre(page).locator('[data-groupe="statut"]').getByRole('checkbox', { name: 'Refusée' })).toBeChecked();
  await fenetre(page).getByLabel('N° : contient').fill('piege-2');
  await appliquer(page);
  await expect(colonne(page, 'refusee').locator('article')).toHaveCount(1);
  await capturer(page, info, 'A39-8-kanban-memes-filtres');
  await page.getByRole('button', { name: 'Liste' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(1);
  await ligne(page, 'h12').locator('td').nth(2).click();
  await expect(page).toHaveURL(/achatsfactures\/examiner\/h12$/);
});

// ---------------------------------------------------------------- A64 (30/11/2026) : factures de test (vue v_factures_test, migration 036)
// a2 (à valider) marquée à la main ; h9 (acceptée) d'un fournisseur de test ; h1 (acceptée, 120 €) réelle. Exemples à 100 € quand un montant est choisi.
const TESTS_A64 = () => [{ facture_id: 'a2', marquee: true, par_fournisseur: false }, { facture_id: 'h9', marquee: false, par_fournisseur: true }];
const ouvrirA64 = (page, options = {}) => ouvrir(page, { testsFactures: TESTS_A64(), ...options });
const itemsMenu = (page) => page.getByRole('menuitem').evaluateAll((els) => els.map((e) => e.textContent.trim()));
/** Couleurs calculées d'un élément : fond et bordure. */
const couleurs = (loc) => loc.evaluate((e) => { const s = getComputedStyle(e); return { fond: s.backgroundColor, bord: s.borderTopColor }; });

test('A64-1 étiquette [TEST] orange sur la carte et sur la ligne, jamais « ESSAI »', async ({ page }, info) => {
  await ouvrirA64(page);
  const etiquette = carte(page, 'a2').locator('[data-badge="test"]');
  await expect(etiquette).toHaveText('[TEST]');
  await expect(carte(page, 'h9').locator('[data-badge="test"]')).toHaveText('[TEST]');
  await expect(carte(page, 'h1').locator('[data-badge="test"]')).toHaveCount(0);
  const c = await couleurs(etiquette);
  expect(c.fond).not.toBe('rgba(0, 0, 0, 0)');
  // Orange : le fond et la bordure viennent de --attention (la même couleur que le bandeau du mode test, vérifiée par A64-14).
  const attention = await page.evaluate(() => { const d = document.createElement('span'); d.style.color = 'var(--attention)'; document.body.append(d); const r = getComputedStyle(d).color; d.remove(); return r; });
  expect(c.bord).toBe(attention);
  await expect(page.locator('main')).not.toContainText('ESSAI');
  await capturer(page, info, 'A64-1-kanban-etiquette-test');
  await enListe(page);
  await expect(ligne(page, 'a2').locator('[data-badge="test"]')).toHaveText('[TEST]');
  await expect(ligne(page, 'h1').locator('[data-badge="test"]')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('ESSAI');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A64-1-liste-etiquette-test');
});

test('A64-3 menu « … » : « Marquer comme test » avant « Archiver » (carte et ligne) ; une facture à valider se marque sans fenêtre ; « Ce n’est plus un test » la démarque', async ({ page }, info) => {
  await ouvrirA64(page);
  await carte(page, 'a1').locator('[data-action="menu-facture"]').click();
  expect(await itemsMenu(page)).toEqual(['Examiner', 'Marquer comme test']);
  await capturer(page, info, 'A64-3-menu-marquer');
  await page.getByRole('menuitem', { name: 'Marquer comme test' }).click();
  await expect(carte(page, 'a1').locator('[data-badge="test"]')).toHaveText('[TEST]');
  await expect(page.locator('.toast')).toContainText('Facture marquée « test »');
  await enListe(page);
  await ligne(page, 'a1').locator('[data-action="menu-facture"]').click();
  expect(await itemsMenu(page)).toEqual(['Examiner', 'Ce n’est plus un test']);
  await page.getByRole('menuitem', { name: 'Ce n’est plus un test' }).click();
  await expect(ligne(page, 'a1').locator('[data-badge="test"]')).toHaveCount(0);
  await ligne(page, 'h1').locator('[data-action="menu-facture"]').click();
  expect(await itemsMenu(page)).toEqual(['Examiner', 'Marquer comme test', 'Archiver']);
  await page.keyboard.press('Escape');
  const porte = await appelsPorte(page);
  expect(porte.map((a) => [a.nom, a.corps])).toEqual([['marquer_test_facture', { facture_id: 'a1' }], ['demarquer_test_facture', { facture_id: 'a1' }]]);
  expect(porte.every((a) => a.hote === 'base.exemple.test')).toBe(true);
  expect(await appelsActions(page)).toEqual([]);
});

test('A64-3 facture acceptée : une fenêtre de confirmation d’abord (elle ne comptera plus dans les chiffres) ; « Annuler » n’envoie rien', async ({ page }, info) => {
  await ouvrirA64(page);
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Marquer comme test' }).click();
  await expect(page.getByRole('dialog')).toContainText('Cette facture ne comptera plus dans les chiffres : tableau de bord, prix des articles, budget du chantier.');
  await capturer(page, info, 'A64-3-confirmation-acceptee');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  expect(await appelsPorte(page)).toEqual([]);
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Marquer comme test' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Marquer comme test' }).click();
  await expect(carte(page, 'h1').locator('[data-badge="test"]')).toHaveText('[TEST]');
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Ce n’est plus un test' }).click();
  await expect(page.getByRole('dialog')).toContainText('Cette facture comptera de nouveau dans les chiffres');
  await page.getByRole('dialog').getByRole('button', { name: 'Ce n’est plus un test' }).click();
  await expect(carte(page, 'h1').locator('[data-badge="test"]')).toHaveCount(0);
  expect((await appelsPorte(page)).map((a) => a.nom)).toEqual(['marquer_test_facture', 'demarquer_test_facture']);
});

test('A64-3 refus du serveur : son message est dit à l’endroit des erreurs, la liste est relue', async ({ page }, info) => {
  await ouvrirA64(page, { refusTest: 'Refus fictif du serveur.' });
  await carte(page, 'a1').locator('[data-action="menu-facture"]').click();
  await page.getByRole('menuitem', { name: 'Marquer comme test' }).click();
  await expect(page.locator('[data-erreur="action"]')).toHaveText('Refus fictif du serveur.');
  await expect(carte(page, 'a1').locator('[data-badge="test"]')).toHaveCount(0);
  await capturer(page, info, 'A64-3-refus');
});

test('A64-4 facture d’un fournisseur de test : « Ce n’est plus un test » grisé (jamais caché), raison en infobulle et en ligne grise ; aucun appel', async ({ page }, info) => {
  await ouvrirA64(page);
  await carte(page, 'h9').locator('[data-action="menu-facture"]').click();
  const entree = page.getByRole('menuitem', { name: 'Ce n’est plus un test' });
  await expect(entree).toBeDisabled();
  await expect(entree).toHaveAttribute('title', 'Facture d’un fournisseur de test : décoche « Fournisseur de test » dans le menu « … » de sa fiche.');
  await expect(page.locator('.menu-pop .menu-pop-texte')).toHaveText('Facture d’un fournisseur de test : décoche « Fournisseur de test » dans le menu « … » de sa fiche.');
  await expect(page.locator('.menu-pop .icone-info, .menu-pop [data-role="info"]')).toHaveCount(0);
  expect(await itemsMenu(page)).toEqual(['Examiner', 'Ce n’est plus un test', 'Archiver']);
  await capturer(page, info, 'A64-4-entree-grisee');
  await entree.click({ force: true });
  expect(await appelsPorte(page)).toEqual([]);
});

test('A64-4 facture marquée à la main ET d’un fournisseur de test (« + Facture » en mode test) : « Ce n’est plus un test » reste grisé, aucun appel', async ({ page }, info) => {
  await ouvrir(page, { testsFactures: [...TESTS_A64().filter((t) => t.facture_id !== 'h9'), { facture_id: 'h9', marquee: true, par_fournisseur: true }] });
  await carte(page, 'h9').locator('[data-action="menu-facture"]').click();
  const entree = page.getByRole('menuitem', { name: 'Ce n’est plus un test' });
  await expect(entree).toBeDisabled();
  await expect(page.locator('.menu-pop .menu-pop-texte')).toHaveText('Facture d’un fournisseur de test : décoche « Fournisseur de test » dans le menu « … » de sa fiche.');
  await capturer(page, info, 'A64-4-marquee-et-fournisseur-grisee');
  await entree.click({ force: true });
  expect(await appelsPorte(page)).toEqual([]);
});

test('A64-5 filtre « Tests » : dernier groupe de la fenêtre ; « Seulement les tests », pastille retirable, ET avec le Statut, en Kanban, Liste et Archives', async ({ page }, info) => {
  await ouvrirA64(page);
  await enListe(page);
  await page.locator('[data-action="filtres"]').click();
  const groupes = await fenetre(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => e.dataset.groupe));
  expect(groupes.at(-1)).toBe('tests');
  const choix = fenetre(page).locator('[data-groupe="tests"] select');
  await expect(choix.locator('option')).toHaveText(['Tout', 'Sans les tests', 'Seulement les tests']);
  await expect(choix).toHaveValue('inclure');
  await choix.selectOption('seulement');
  await capturer(page, info, 'A64-5-fenetre-filtre-tests');
  await appliquer(page);
  await expect(page.locator('tr[data-facture]')).toHaveCount(2); // a2 et h9
  await expect(page.locator('.pastille-filtre')).toContainText('Tests : Seulement les tests');
  await expect(page.locator('[data-action="filtres"]')).toContainText('1');
  await capturer(page, info, 'A64-5-seulement-tests');
  await page.getByRole('button', { name: 'Kanban' }).click();
  await expect(page.locator('article[data-facture]')).toHaveCount(2);
  await page.locator('[data-action="filtres"]').click();
  await fenetre(page).locator('[data-groupe="statut"]').getByRole('checkbox', { name: 'Acceptée' }).check();
  await appliquer(page);
  await expect(page.locator('article[data-facture]')).toHaveCount(1); // h9 seulement
  await page.locator('.pastille-filtre', { hasText: 'Tests' }).getByRole('button').click();
  await expect(page.locator('article[data-facture]')).toHaveCount(4); // les acceptées, tests compris
  await page.locator('[data-action="filtres"]').click();
  await fenetre(page).locator('[data-groupe="tests"] select').selectOption('exclure');
  await appliquer(page);
  await expect(page.locator('article[data-facture]')).toHaveCount(3);
  await page.locator('.pastille-filtre', { hasText: 'Statut' }).getByRole('button').click(); // il reste « Sans les tests »
  await page.getByRole('button', { name: 'Archives' }).click();
  await expect(page.locator('tr[data-facture]')).toHaveCount(1); // h2 archivée, réelle
});

test('A64-5 sans aucune facture de test, la fenêtre « Filtres » n’a pas le groupe « Tests »', async ({ page }) => {
  await ouvrir(page, { testsFactures: [] });
  await page.locator('[data-action="filtres"]').click();
  await expect(fenetre(page).locator('[data-groupe="statut"]')).toHaveCount(1);
  await expect(fenetre(page).locator('[data-groupe="tests"]')).toHaveCount(0);
});

test('A64-6 têtes de colonnes du Kanban : 1re ligne sans les tests, 2e ligne « 1 facture [TEST] · 120,00 € » seulement s’il y en a', async ({ page }, info) => {
  await ouvrirA64(page);
  // Acceptées : h1, h8, av1 réelles (120 + 120 - 20 = 220 €) ; h9 de test (120 €).
  await expect(colonne(page, 'acceptee').locator('.colonne-totaux')).toContainText(/3 factures · 220,00\s€/);
  const tests = colonne(page, 'acceptee').locator('[data-role="totaux-tests"]');
  await expect(tests).toContainText(/1 facture\s*\[TEST\]\s*·\s*120,00\s€/);
  await expect(tests.locator('[data-badge="test"]')).toHaveCount(1);
  await expect(colonne(page, 'a_valider').locator('[data-role="totaux-tests"]')).toContainText(/1 facture\s*\[TEST\]/);
  await expect(colonne(page, 'refusee').locator('[data-role="totaux-tests"]')).toHaveCount(0);
  await expect(page.locator('.compteur-liste')).toHaveText('14 factures'); // le compteur ne change pas
  await capturer(page, info, 'A64-6-tetes-kanban');
});

test('A64-10 export : colonne « Test » en dernier, « Oui » pour les factures de test ; le bouton suit le filtre', async ({ page }) => {
  await ouvrirA64(page);
  const lireExport = async () => {
    const [fichier] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-factures"]').click()]);
    return (await import('node:fs/promises')).readFile(await fichier.path(), 'utf8');
  };
  const tout = (await lireExport()).split('\r\n');
  expect(tout[0].endsWith(';Chantier;Test')).toBe(true);
  expect(tout.filter((l) => l.endsWith(';Oui'))).toHaveLength(2);
  await page.locator('[data-action="filtres"]').click();
  await fenetre(page).locator('[data-groupe="tests"] select').selectOption('exclure');
  await appliquer(page);
  const sans = (await lireExport()).split('\r\n');
  expect(sans.filter((l) => l.endsWith(';Oui'))).toHaveLength(0);
  expect(sans.length).toBe(tout.length - 2);
});

test('A64-12 base sans la vue des factures de test (036 pas installée) : ni menu, ni filtre « Tests », aucune erreur', async ({ page }, info) => {
  await ouvrir(page);
  await expect(page.locator('[data-erreur="action"]')).toBeHidden();
  await expect(page.locator('[data-etat="erreur"]')).toHaveCount(0);
  await carte(page, 'h1').locator('[data-action="menu-facture"]').click();
  expect(await itemsMenu(page)).toEqual(['Examiner', 'Archiver']);
  await page.keyboard.press('Escape');
  await page.locator('[data-action="filtres"]').click();
  await expect(fenetre(page).locator('[data-groupe="tests"]')).toHaveCount(0);
  await capturer(page, info, 'A64-12-sans-vue');
});

test('A64-14 Factures d’achat : l’étiquette [TEST] a le fond et la bordure du bandeau du mode test (mode test allumé)', async ({ page }, info) => {
  await page.addInitScript((c) => { try { localStorage.setItem(c, '1'); } catch { /* rien */ } }, 'chevalier-os.modeTest');
  await ouvrirA64(page);
  await expect(page.locator('[data-role="bandeau-test"]')).toBeVisible();
  const c = await page.evaluate(() => {
    const b = document.querySelector('main [data-badge="test"]');
    const d = document.querySelector('[data-role="bandeau-test"]');
    return { badge: { fond: getComputedStyle(b).backgroundColor, bord: getComputedStyle(b).borderTopColor }, bandeau: { fond: getComputedStyle(d).backgroundColor, bord: getComputedStyle(d).borderBottomColor } };
  });
  expect(c.badge).toEqual(c.bandeau);
  await capturer(page, info, 'A64-14-orange-factures-achat');
});

// A80 (migration 041) : une facture à valider dont l'IBAN a été déclaré faux pour un AUTRE fournisseur : pastille rouge sur la carte (orange sans la déclaration).
// L'infobulle ne cite que les 2 premières phrases (« (et N autres) ») : la preuve est la couleur, comparée à la même facture sans déclaration.
const IBAN_A80 = 'FR7630004000031234567890143'; // IBAN français inventé, clé juste, utilisé par aucune autre facture
const DECLARATION_A80 = { id: 'if1', fournisseur_id: 'fo-autre', siren: '500000021', iban: IBAN_A80, reponse: 'Pas son compte', declare_par: 'test@exemple.example', declare_le: '2026-11-28T10:00:00Z' };
const facturesA80 = () => LIGNES_TABLE().map((f) => (f.id === 'a2' ? { ...f, iban_normalise: IBAN_A80, extraction: { ...f.extraction, iban: IBAN_A80 } } : f));
test('A80-10 pile : IBAN déclaré faux chez un autre fournisseur → pastille rouge « Anomalie » (la même facture sans déclaration reste orange)', async ({ page }, info) => {
  await ouvrir(page, { factures: facturesA80(), ibansFaux: [DECLARATION_A80] });
  const pastille = carte(page, 'a2').locator('.pastille-controles');
  await expect(pastille).toHaveAttribute('data-niveau', 'danger');
  await expect(pastille).toHaveClass(/pastille-danger-rouge/);
  await expect(pastille).toHaveAttribute('title', /^Anomalie : /);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A80-10-pastille-rouge');
});
test('A80-10 pile, témoin : la même facture, déclaration faite pour un AUTRE IBAN → pastille orange « À vérifier », pas rouge', async ({ page }) => {
  await ouvrir(page, { factures: facturesA80(), ibansFaux: [{ ...DECLARATION_A80, iban: 'FR7630006000011234567890189' }] });
  const pastille = carte(page, 'a2').locator('.pastille-controles');
  await expect(pastille).toHaveAttribute('title', /^À vérifier : /);
  await expect(pastille).not.toHaveClass(/pastille-danger-rouge/);
});
