// Module Achats « Fournisseurs » (refonte PR A15-2) : un test par critère (le nom commence par son numéro), en format ordinateur ET téléphone, avec une capture par point.
//  I10 une ligne par fournisseur (IBAN montré en groupes de 4, pastille, « + N autres » qui déplie ses IBAN, compteur) ; I11 cadre rouge des IBAN suspects ;
//  I12 « J'ai vérifié / J'ai appelé » : la porte (iban_exact, iban_faux), jamais un webhook ni un e-mail, réponse obligatoire, refus dit dans la fenêtre ;
//  I15 téléphone sans défilement horizontal ; I17 cas vide et cas d'erreur ; F2 lectures ; F3 recherche et filtre ; F4 tri ; F10/F11 export ; F13 accès non réglé.
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase, voir js/os/acces-base.js) : aucun appel réseau réel. Adresses construites dans le test (aucune adresse d'exemple dans l'appli).
// La connexion est celle d'une base « porte » (Cloud SQL) : les gestes partent vers /action/<nom> de la base, avec le badge. La maison de Jérôme (Supabase) est testée par
// tests/e2e/achatsfactures-appli.spec.js (I16, adresse .supabase.co inventée) et tests/actions-metier.test.js (I16).
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, allerA, attendreCalme, ecrireDocument, estTelephone, ouvrirSectionReglages, cocherFiltre, ECRAN_PARCOURS } from './outils.js';
import { jeuDemo, IBAN, IBAN2, IBAN_NL, ligne as ligneVue } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';
const ligne = (page, cle) => page.locator(`tr.ligne-liste[data-cle="${cle}"]`);
const etatDe = (page, cle) => ligne(page, cle).locator('.col-etat [data-role="pastille-iban"]');

/** Pose la connexion (réglages enregistrés) et le faux réseau de la base AVANT l'ouverture de l'appli. `jeu` : { file, confirmations, fournisseurs, faux? } ; sans `faux`, la table des IBAN faux n'existe pas (404). */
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
        const pageDe = (lignes) => {
          const debut = Number(u.searchParams.get('offset') || 0); const lot = Number(u.searchParams.get('limit') || 1000);
          const part = lignes.slice(debut, debut + lot);
          return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
        };
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') { compteur += 1; return rep(200, `ticket-${compteur}`); }
        if (u.pathname.startsWith('/rest/v1/')) {
          if (window.__mode.lecture === 'panne') return rep(500, { message: 'panne simulée' });
          if (window.__mode.vide) return pageDe([]);
          if (u.pathname.endsWith('/fournisseurs_a_verifier')) return pageDe(etat.file);
          if (u.pathname.endsWith('/ibans_confirmes')) return pageDe(etat.confirmations);
          if (u.pathname.endsWith('/fournisseurs')) return pageDe(etat.fournisseurs);
          // IBAN faux : sans `faux` dans le jeu, la table n'existe pas (la porte répond 404 relation_inconnue, lu comme « liste vide »).
          if (u.pathname === '/rest/v1/ibans_faux') return etat.faux ? pageDe(etat.faux) : rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
          if (u.pathname === '/rest/v1/ibans_saisis') return pageDe(etat.saisis || []); // A48 (028)
          // 11/12/2026 (IBAN connu par l'historique) : les factures (vue) et l'arrivée de leurs IBAN (080) ; sans `factures` dans le jeu, 404 (l'écran reste comme avant).
          if (u.pathname === '/rest/v1/factures') return etat.factures ? pageDe(etat.factures) : rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
          if (u.pathname === '/rest/v1/v_factures_ibans_arrivee') return etat.arrivees ? pageDe(etat.arrivees) : rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
          // A71 (033) : l'état des IBAN saisis écrit par la base ; sans `etatsSaisis` dans le jeu, la vue n'existe pas (404, l'écran garde son calcul).
          if (u.pathname === '/rest/v1/v_ibans_saisis_etat') return etat.etatsSaisis ? pageDe(etat.etatsSaisis) : rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
          return rep(404, { message: 'inconnu' });
        }
        // Les gestes IBAN : la porte de la base (/action/<nom>), comme les vraies actions iban_exact, iban_faux, iban_change (migration 019).
        if (u.hostname === 'base.exemple.test' && u.pathname.startsWith('/action/')) {
          compteur += 1;
          if (window.__mode.action === 'refus') return rep(409, { code: 'iban_deja_confirme_ailleurs', message: 'Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose.' });
          const nom = u.pathname.slice('/action/'.length);
          if (nom === 'iban_exact') {
            const l = etat.file.find((x) => x.fournisseur_id === corps.fournisseur_id && x.iban === corps.iban) || {};
            etat.confirmations.unshift({ id: `ic-${compteur}`, fournisseur_id: corps.fournisseur_id, siren: l.siren, iban: corps.iban, facture_id: corps.facture_id, moyen_verification: corps.reponse, confirme_par: 'a@b.fr', confirme_le: '2026-11-24T10:00:00Z', revoque_le: null, motif_revocation: null });
            return rep(200, { ok: true, existait: false });
          }
          if (nom === 'iban_faux') {
            const l = etat.file.find((x) => x.fournisseur_id === corps.fournisseur_id && x.iban === corps.iban) || etat.confirmations.find((x) => x.fournisseur_id === corps.fournisseur_id) || {};
            (etat.faux = etat.faux || []).unshift({ id: `if-${compteur}`, fournisseur_id: corps.fournisseur_id, siren: l.siren, iban: corps.iban, reponse: corps.reponse, declare_par: 'a@b.fr', declare_le: '2026-11-24T10:00:00Z' });
            return rep(200, { ok: true });
          }
          if (nom === 'iban_change') {
            const x = etat.confirmations.find((v) => v.id === corps.id);
            if (x) Object.assign(x, { revoque_le: '2026-11-24T11:00:00Z', motif_revocation: corps.motif, motif_revocation_type: 'iban_change' });
            return rep(200, { ok: true });
          }
          // A49 (028) : l'annuaire officiel (réponse inventée) et la création d'un fournisseur, comme la vraie fonction creer_fournisseur.
          if (nom === 'chercher_entreprise') return rep(200, window.__mode.annuaire ?? { ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', actif: true });
          if (nom === 'creer_fournisseur') {
            const siren = corps.siren.slice(0, 9);
            // La vue `fournisseurs` du faux réseau n'a pas le SIREN : on le prend aussi dans la file (comme la vraie table).
            const existe = etat.fournisseurs.find((x) => x.siren === siren) || etat.file.map((x) => ({ id: x.fournisseur_id, siren: x.siren })).find((x) => x.siren === siren);
            if (existe) return rep(409, { code: 'fournisseur_existe', message: 'Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.', details: existe.id, hint: null });
            const id = `f-cree-${compteur}`;
            etat.fournisseurs.push({ id, siren, nom: corps.nom });
            let etatIban = null;
            if (corps.iban) {
              (etat.saisis = etat.saisis || []).unshift({ id: `s-${compteur}`, fournisseur_id: id, siren, iban: corps.iban, origine: 'creation', saisi_le: '2026-11-29T08:00:00Z' });
              etatIban = 'a_verifier';
              if (corps.verifie_au_telephone) { etat.confirmations.unshift({ id: `ic-${compteur}`, fournisseur_id: id, siren, iban: corps.iban, facture_id: null, moyen_verification: 'vérifié par téléphone à la création', confirme_par: 'a@b.fr', confirme_le: '2026-11-29T08:00:00Z', revoque_le: null, motif_revocation: null }); etatIban = 'verifie'; }
            }
            return rep(200, { ok: true, fournisseur_id: id, etat_iban: etatIban });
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

test('I10 une ligne par fournisseur : l’IBAN montré en groupes de 4, l’état en mots du lexique, « + 1 autre » qui déplie ses IBAN, et le compteur', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.getByRole('heading', { name: 'Fournisseurs', level: 1 })).toBeVisible();
  await expect(compteur(page)).toHaveText('4 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(4);
  // Le plus à risque d'abord.
  await expect(page.locator('tr.ligne-liste .cellule-nom')).toHaveText(['Quincaillerie Fictive', 'Négoce Démo', 'Aciers Exemple', 'Béton Démo']);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN à vérifier');
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN suspect');
  await expect(ligne(page, 'f-negoce').locator('[data-role="raison"]')).toHaveText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  await expect(etatDe(page, 'f-beton')).toHaveText('Ancien IBAN');
  await expect(ligne(page, 'f-beton').locator('[data-role="raison"]')).toHaveText('Le fournisseur a changé d’IBAN le 01/11/2026');
  await expect(etatDe(page, 'f-quinc')).toHaveText('IBAN suspect');
  await expect(ligne(page, 'f-aciers').locator('[data-role="iban-montre"]')).toHaveText('FR76 3000 6000 0112 3456 7890 189');
  // Quincaillerie : l'IBAN montré est le vérifié ; « + 1 autre » déplie ses deux IBAN, chacun avec sa pastille.
  await expect(ligne(page, 'f-quinc').locator('[data-role="iban-montre"]')).toHaveText('NL91 ABNA 0417 1643 00');
  const autres = ligne(page, 'f-quinc').locator('[data-action="autres-iban"]');
  await expect(autres).toHaveText('+ 1 autre');
  await expect(autres).toHaveAttribute('aria-expanded', 'false');
  await expect(ligne(page, 'f-aciers').locator('[data-action="autres-iban"]')).toHaveCount(0);
  await capturer(page, info, 'I10-liste');
  await autres.click();
  const liste = page.locator('[data-role="ibans-fournisseur"]');
  await expect(liste.locator('li')).toHaveCount(2);
  await expect(liste.locator('li[data-etat="suspect"]')).toContainText('BE68 5390 0754 7034');
  await expect(liste.locator('li[data-etat="suspect"]')).toContainText('Ce n’est pas l’IBAN vérifié de ce fournisseur');
  await expect(liste.locator('li[data-etat="verifie"] [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(liste.locator('li[data-etat="verifie"]')).toContainText('vérifié le 10/11/2026');
  // Un IBAN vérifié a aussi son bouton : on peut le déclarer faux (relecture Fable PR 808).
  await expect(liste.locator('li[data-etat="verifie"] [data-action="verifier-iban"]')).toHaveCount(1);
  await expect(ligne(page, 'f-quinc').locator('[data-action="autres-iban"]')).toHaveAttribute('aria-expanded', 'true');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I10-autres-deplies');
  // Le mot « Confirmer » et ses cousins n'apparaissent nulle part.
  await expect(page.locator('.page-fournisseurs')).not.toContainText(/confirm|révoqu|retir/i);
});

test('I11 le cadre « IBAN suspects » est en haut, un élément par IBAN suspect avec sa raison et son bouton ; il ne suit pas les filtres', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const cadre = page.locator('[data-role="cadre-suspects"]');
  await expect(cadre).toBeVisible();
  await expect(cadre.getByRole('heading', { name: '2 IBAN suspects : voir' })).toBeVisible();
  await cadre.locator('[data-action="deplier-suspects"]').click(); // A34 : replié par défaut
  await expect(cadre.locator('li')).toHaveCount(2);
  await expect(cadre.locator('li[data-cle="f-negoce"] [data-role="raison"]')).toHaveText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  await expect(cadre.locator('li[data-cle="f-quinc"]')).toContainText('BE68 5390 0754 7034');
  await expect(cadre.locator('li[data-cle="f-quinc"] [data-role="raison"]')).toHaveText('Ce n’est pas l’IBAN vérifié de ce fournisseur');
  await expect(cadre.locator('[data-action="verifier-iban"]')).toHaveCount(2);
  // Le cadre vient avant la liste.
  expect(await page.evaluate(() => { const c = document.querySelector('[data-role="cadre-suspects"]'); const t = document.querySelector('table'); return Boolean(c.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
  await capturer(page, info, 'I11-cadre-suspects');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('Aciers');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(cadre.locator('li')).toHaveCount(2);
});

test('I11 sans IBAN suspect, pas de cadre rouge', async ({ page }) => {
  const jeu = jeuDemo();
  jeu.file = jeu.file.filter((l) => l.fournisseur_id === 'f-aciers');
  await poserBase(page, jeu);
  await ouvrir(page);
  await expect(page.locator('[data-role="cadre-suspects"]')).toBeHidden();
});

test('I12 « J’ai vérifié / J’ai appelé » puis « L’IBAN est exact » : réponse obligatoire, la porte iban_exact avec le badge, sans webhook ni e-mail ; la ligne passe à « IBAN vérifié »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await ligne(page, 'f-aciers').locator('[data-action="verifier-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('J’ai vérifié / J’ai appelé');
  await expect(fenetre).toContainText('Aciers Exemple');
  await expect(fenetre).toContainText('900000001');
  await expect(fenetre.locator('[data-role="iban-complet"]')).toHaveText('FR76 3000 6000 0112 3456 7890 189');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toHaveText('L’IBAN est exact');
  await expect(fenetre.locator('[data-action="iban-faux"]')).toHaveText('L’IBAN est faux');
  await capturer(page, info, 'I12-fenetre-choix');
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(fenetre).toContainText('Qui as-tu appelé, et à quel numéro ?');
  const champ = fenetre.locator('[data-champ="reponse-iban"]');
  const valider = fenetre.locator('[data-action="valider-iban-exact"]');
  await champ.fill('ab');
  await expect(valider).toBeDisabled();
  await champ.fill('  Standard du fournisseur, numéro de l’annuaire ');
  await expect(valider).toBeEnabled();
  await capturer(page, info, 'I12-fenetre-question');
  await valider.click();
  await expect(page.locator('.toast')).toContainText('IBAN vérifié');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN vérifié');
  await expect(compteur(page)).toHaveText('4 fournisseurs · 2 IBAN suspects · 0 IBAN à vérifier');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois).toHaveLength(1);
  expect(envois[0].hote).toBe('base.exemple.test');
  expect(envois[0].chemin).toBe('/action/iban_exact');
  expect(envois[0].corps).toEqual({ fournisseur_id: 'f-aciers', iban: IBAN, facture_id: 'fa-1', reponse: 'Standard du fournisseur, numéro de l’annuaire' });
  expect(envois[0].autorisation).toBe('Bearer jeton-fictif');
  expect(await horsPorte(page)).toEqual([]);
  await capturer(page, info, 'I12-verifie');
});

// A52 : avant « L'IBAN est exact », la fenêtre dit combien d'autres IBAN du fournisseur (encore « à vérifier ») deviendront suspects. Aucun mot de la fenêtre ne change.
test('A52 « L’IBAN est exact » : « Ses 2 autres IBAN deviendront suspects », « Son autre IBAN deviendra suspect », rien sans autre IBAN', async ({ page }, info) => {
  const jeu = jeuDemo();
  const aciers = jeu.file[0];
  const autre = (iban, id) => ({ ...aciers, iban, facture_a_confirmer: id, nb_factures: 1, derniere_facture_le: '2026-11-01T09:00:00Z' });
  jeu.file.push(autre('GB82WEST12345698765432', 'fa-5'), autre('ES9121000418450200051332', 'fa-6'));
  jeu.file.push({ ...jeu.file[1], fournisseur_id: 'f-deux', nom: 'Deux IBAN Démo', siren: '900000005', iban: 'GB82WEST12345698765432', vu_chez_autre_siren: false, facture_a_confirmer: 'fa-7' },
    { ...jeu.file[1], fournisseur_id: 'f-deux', nom: 'Deux IBAN Démo', siren: '900000005', iban: 'ES9121000418450200051332', vu_chez_autre_siren: false, facture_a_confirmer: 'fa-8', derniere_facture_le: '2026-10-01T09:00:00Z' });
  jeu.fournisseurs.push({ id: 'f-deux', nom: 'Deux IBAN Démo' });
  await poserBase(page, jeu);
  await ouvrir(page);
  const fenetre = page.getByRole('dialog');
  const phrase = fenetre.locator('[data-role="nouveaux-suspects"]');
  // Pluriel : Aciers Exemple a trois IBAN à vérifier.
  await ligne(page, 'f-aciers').locator('td.col-actions [data-action="verifier-iban"]').click();
  await expect(phrase).toHaveCount(0); // pas encore : seulement après le choix « L'IBAN est exact »
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(phrase).toHaveText('Ses 2 autres IBAN deviendront suspects.');
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Standard du fournisseur, numéro de l’annuaire');
  await expect(fenetre.locator('[data-action="valider-iban-exact"]')).toBeEnabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A52-autres-suspects');
  await fenetre.locator('[data-action="retour-iban"]').click();
  await fenetre.locator('[data-action="iban-faux"]').click();
  await expect(phrase).toHaveCount(0); // jamais avant « L'IBAN est faux »
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Singulier : Deux IBAN Démo a deux IBAN à vérifier.
  await ligne(page, 'f-deux').locator('td.col-actions [data-action="verifier-iban"]').click();
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(phrase).toHaveText('Son autre IBAN deviendra suspect.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Aucun autre IBAN : Négoce Démo n'a qu'un IBAN.
  await ligne(page, 'f-negoce').locator('td.col-actions [data-action="verifier-iban"]').click();
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(fenetre).toContainText('Qui as-tu appelé, et à quel numéro ?');
  await expect(phrase).toHaveCount(0);
});

test('I12 « L’IBAN est faux » depuis le cadre rouge : la porte iban_faux, aucun e-mail ; l’IBAN passe à « IBAN faux »', async ({ page }, info) => {
  await poserBase(page, { ...jeuDemo(), faux: [] });
  await ouvrir(page);
  await page.locator('[data-role="cadre-suspects"] [data-action="deplier-suspects"]').click(); // A34 : le cadre est replié par défaut
  await page.locator('[data-role="cadre-suspects"] li[data-cle="f-negoce"] [data-action="verifier-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('[data-role="raison-iban"]')).toHaveText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  await fenetre.locator('[data-action="iban-faux"]').click();
  await expect(fenetre).toContainText('Pourquoi cet IBAN est-il faux ?');
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Le fournisseur ne connaît pas ce compte');
  await capturer(page, info, 'I12-fenetre-faux');
  await fenetre.locator('[data-action="valider-iban-faux"]').click();
  await expect(page.locator('.toast')).toContainText('IBAN faux : c’est noté');
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN faux');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois.map((r) => r.chemin)).toEqual(['/action/iban_faux']);
  expect(envois[0].corps).toEqual({ fournisseur_id: 'f-negoce', iban: IBAN2, reponse: 'Le fournisseur ne connaît pas ce compte', facture_id: 'fa-2' });
  expect(await horsPorte(page)).toEqual([]);
  await capturer(page, info, 'I12-faux');
});

test('I12 « L’IBAN est faux » sur un IBAN VÉRIFIÉ (relecture Fable PR 808) : « L’IBAN est exact » grisé ; la porte iban_faux ; la pastille passe à « IBAN faux »', async ({ page }, info) => {
  await poserBase(page, { ...jeuDemo(), faux: [] });
  await ouvrir(page);
  await ligne(page, 'f-quinc').locator('[data-action="autres-iban"]').click();
  await page.locator(`[data-role="ibans-fournisseur"] li[data-iban="${IBAN_NL}"] [data-action="verifier-iban"]`).click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('.fenetre-iban-etat [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeDisabled();
  await expect(fenetre.locator('[data-role="raison-exact"]')).toHaveText('Cet IBAN est déjà vérifié.');
  await expect(fenetre.locator('[data-action="iban-faux"]')).toBeEnabled();
  await capturer(page, info, 'I12-verifie-faux-choix');
  await fenetre.locator('[data-action="iban-faux"]').click();
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Le fournisseur dit que ce compte est fermé');
  await fenetre.locator('[data-action="valider-iban-faux"]').click();
  await expect(page.locator('.toast')).toContainText('IBAN faux : c’est noté');
  await expect(etatDe(page, 'f-quinc')).toHaveText('IBAN faux');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois.map((r) => r.chemin)).toEqual(['/action/iban_faux']);
  expect(envois[0].corps).toMatchObject({ fournisseur_id: 'f-quinc', iban: IBAN_NL, reponse: 'Le fournisseur dit que ce compte est fermé' });
  expect(await horsPorte(page)).toEqual([]);
  await capturer(page, info, 'I12-verifie-devenu-faux');
});

test('I12 raison longue (relecture Fable PR 808) : la fenêtre donne la vraie limite ; une réponse de 200 caractères part, le tout ≤ 500', async ({ page }) => {
  const jeu = jeuDemo();
  // Une vérification d'Aciers annulée avec un motif de 480 caractères : l'IBAN est suspect avec une raison très longue.
  jeu.confirmations.push({ id: 'ic-long', fournisseur_id: 'f-aciers', siren: '900000001', iban: IBAN, facture_id: 'fa-1', moyen_verification: 'x', confirme_par: 'a@b.fr', confirme_le: '2026-10-01T10:00:00Z', revoque_le: '2026-10-02T10:00:00Z', motif_revocation: 'm'.repeat(480), motif_revocation_type: 'non_precise' });
  await poserBase(page, jeu);
  await ouvrir(page);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN suspect');
  await ligne(page, 'f-aciers').locator('[data-action="verifier-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-action="iban-exact"]').click();
  const champ = fenetre.locator('[data-champ="reponse-iban"]');
  const max = Number(await champ.getAttribute('maxlength'));
  expect(max).toBeGreaterThanOrEqual(300);
  expect(max).toBeLessThan(500);
  await expect(fenetre).toContainText(`de 3 à ${max} caractères`);
  await champ.fill('r'.repeat(200));
  await fenetre.locator('[data-action="valider-iban-exact"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const envoi = (await requetes(page)).find((r) => r.chemin === '/action/iban_exact');
  expect(envoi.corps.reponse.length).toBeLessThanOrEqual(500);
  expect(envoi.corps.reponse).toMatch(/^IBAN suspect \(La vérification de cet IBAN a été annulée le 02\/10\/2026 \(m+…\) : r{200}$/);
});

test('I12 cas d’erreur : la base refuse ; son message est dit dans la fenêtre, la réponse reste, rien ne change', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.evaluate(() => { window.__mode.action = 'refus'; });
  await ligne(page, 'f-aciers').locator('[data-action="verifier-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-action="iban-exact"]').click();
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Appel au numéro connu');
  await fenetre.locator('[data-action="valider-iban-exact"]').click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toHaveText('Cet IBAN est déjà vérifié pour un autre fournisseur : appelle avant toute chose.');
  await expect(fenetre.locator('[data-champ="reponse-iban"]')).toHaveValue('Appel au numéro connu');
  await expect(fenetre.locator('[data-action="valider-iban-exact"]')).toBeEnabled();
  await capturer(page, info, 'I12-refus');
  await fenetre.locator('[data-action="retour-iban"]').click();
  await page.getByRole('dialog').locator('[data-action="annuler-iban"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN à vérifier');
});

// A31 (demande de Jérôme du 29/11/2026) : un IBAN suspect garde ses deux boutons ; « L'IBAN est exact » montre d'abord l'avertissement de sa raison.
// Aciers : IBAN à la clé fausse (inventé). Négoce : son IBAN est déjà vérifié pour un autre fournisseur (« Autre Démo », inventé).
const IBAN_CLE_FAUSSE = 'FR7630006000011234567890188';
function jeuSuspects() {
  const jeu = jeuDemo();
  jeu.file = jeu.file.map((l) => (l.fournisseur_id === 'f-aciers' ? { ...l, iban: IBAN_CLE_FAUSSE } : l));
  jeu.confirmations.push({ id: 'ic-autre', fournisseur_id: 'f-autre', siren: '900000009', iban: IBAN2, facture_id: 'fa-8', moyen_verification: 'Appel au numéro connu', confirme_par: 'a@b.fr', confirme_le: '2026-11-12T10:00:00Z', revoque_le: null, motif_revocation: null });
  jeu.faux = [];
  return jeu;
}
const ouvrirFenetre = async (page, cle) => {
  const resume = page.locator('[data-role="cadre-suspects"] [data-action="deplier-suspects"]');
  if (await resume.getAttribute('aria-expanded') !== 'true') await resume.click(); // A34 : le cadre est replié par défaut
  await page.locator(`[data-role="cadre-suspects"] li[data-cle="${cle}"] [data-action="verifier-iban"]`).click();
  return page.getByRole('dialog');
};

test('A31-1 IBAN suspect par clé fausse : « L’IBAN est exact » et « L’IBAN est faux » restent cliquables', async ({ page }, info) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN suspect');
  const fenetre = await ouvrirFenetre(page, 'f-aciers');
  await expect(fenetre.locator('[data-role="iban-complet"]')).toHaveText('FR76 3000 6000 0112 3456 7890 188');
  await expect(fenetre.locator('[data-role="raison-iban"]')).toHaveText('Cet IBAN n’est pas valide : il a peut-être été mal lu');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeEnabled();
  await expect(fenetre.locator('[data-action="iban-faux"]')).toBeEnabled();
  await expect(fenetre.locator('[data-role="raison-exact"], [data-role="raison-faux"]')).toHaveCount(0);
  await capturer(page, info, 'A31-cle-fausse-choix');
});

test('A31-1 IBAN suspect déjà vérifié pour un autre fournisseur : les deux boutons restent cliquables', async ({ page }, info) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  const fenetre = await ouvrirFenetre(page, 'f-negoce');
  await expect(fenetre.locator('[data-role="raison-iban"]')).toHaveText('Cet IBAN est vérifié pour un autre fournisseur');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeEnabled();
  await expect(fenetre.locator('[data-action="iban-faux"]')).toBeEnabled();
  await capturer(page, info, 'A31-ailleurs-choix');
});

test('A31-2 « Annuler » sur l’avertissement : retour aux deux boutons, rien n’est écrit', async ({ page }, info) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  const fenetre = await ouvrirFenetre(page, 'f-negoce');
  await fenetre.locator('[data-action="iban-exact"]').click();
  const avertissement = fenetre.locator('[data-role="avertissement-iban"]');
  await expect(avertissement).toHaveText('Cet IBAN est déjà vérifié pour un autre fournisseur : as-tu appelé le fournisseur pour en être sûr ?');
  await expect(fenetre.locator('[data-action="annuler-avertissement-iban"]')).toHaveText('Annuler');
  await expect(fenetre.locator('[data-action="accepter-avertissement-iban"]')).toHaveText('Confirmer');
  await expect(fenetre.locator('[data-champ="reponse-iban"]')).toHaveCount(0);
  await capturer(page, info, 'A31-avertissement-ailleurs');
  await fenetre.locator('[data-action="annuler-avertissement-iban"]').click();
  await expect(avertissement).toHaveCount(0);
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeEnabled();
  await expect(fenetre.locator('[data-action="iban-faux"]')).toBeEnabled();
  await fenetre.locator('[data-action="annuler-iban"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await requetes(page)).filter((r) => r.chemin.startsWith('/action/'))).toEqual([]);
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN suspect');
});

test('A31-2 « Confirmer » sur l’avertissement de la clé fausse : la question, puis la porte iban_exact avec malgre_alerte ; l’IBAN passe à « IBAN vérifié »', async ({ page }, info) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  const fenetre = await ouvrirFenetre(page, 'f-aciers');
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(fenetre.locator('[data-role="avertissement-iban"]')).toHaveText('La clé de contrôle de cet IBAN ne correspond pas : il a peut-être été mal lu. As-tu appelé le fournisseur pour en être sûr ?');
  await capturer(page, info, 'A31-avertissement-cle');
  await fenetre.locator('[data-action="accepter-avertissement-iban"]').click();
  await expect(fenetre).toContainText('Qui as-tu appelé, et à quel numéro ?');
  await fenetre.locator('[data-champ="reponse-iban"]').fill('M. Martin, comptable, au numéro de l’annuaire');
  await capturer(page, info, 'A31-question-apres-confirmer');
  await fenetre.locator('[data-action="valider-iban-exact"]').click();
  await expect(page.locator('.toast')).toContainText('IBAN vérifié');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN vérifié');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois.map((r) => r.chemin)).toEqual(['/action/iban_exact']);
  expect(envois[0].corps).toEqual({ fournisseur_id: 'f-aciers', iban: IBAN_CLE_FAUSSE, facture_id: 'fa-1', reponse: 'IBAN suspect (Cet IBAN n’est pas valide : il a peut-être été mal lu) : M. Martin, comptable, au numéro de l’annuaire', malgre_alerte: true, raisons_alerte: ['cle_fausse'] });
  expect(await horsPorte(page)).toEqual([]);
  await capturer(page, info, 'A31-cle-fausse-verifie');
});

test('A31-2 « Confirmer » sur « déjà vérifié ailleurs », puis « Retour » : l’avertissement revient avant toute écriture', async ({ page }) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  const fenetre = await ouvrirFenetre(page, 'f-negoce');
  await fenetre.locator('[data-action="iban-exact"]').click();
  await fenetre.locator('[data-action="accepter-avertissement-iban"]').click();
  await fenetre.locator('[data-action="retour-iban"]').click();
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(fenetre.locator('[data-role="avertissement-iban"]')).toBeVisible();
  await fenetre.locator('[data-action="accepter-avertissement-iban"]').click();
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Le gérant, même groupe que l’autre fournisseur');
  await fenetre.locator('[data-action="valider-iban-exact"]').click();
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN vérifié');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois).toHaveLength(1);
  expect(envois[0].corps).toMatchObject({ fournisseur_id: 'f-negoce', iban: IBAN2, malgre_alerte: true });
});

test('A31-4 « L’IBAN est faux » sur un IBAN à la clé fausse : la même question qu’aujourd’hui, puis la porte iban_faux, sans drapeau', async ({ page }, info) => {
  await poserBase(page, jeuSuspects());
  await ouvrir(page);
  const fenetre = await ouvrirFenetre(page, 'f-aciers');
  await fenetre.locator('[data-action="iban-faux"]').click();
  await expect(fenetre.locator('[data-role="avertissement-iban"]')).toHaveCount(0);
  await expect(fenetre).toContainText('Pourquoi cet IBAN est-il faux ?');
  await fenetre.locator('[data-champ="reponse-iban"]').fill('Le comptable ne connaît pas ce compte');
  await capturer(page, info, 'A31-faux-question');
  await fenetre.locator('[data-action="valider-iban-faux"]').click();
  await expect(page.locator('.toast')).toContainText('IBAN faux : c’est noté');
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN faux');
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois.map((r) => r.chemin)).toEqual(['/action/iban_faux']);
  expect(envois[0].corps).toEqual({ fournisseur_id: 'f-aciers', iban: IBAN_CLE_FAUSSE, reponse: 'Le comptable ne connaît pas ce compte', facture_id: 'fa-1' });
  await capturer(page, info, 'A31-faux');
});

test('I15 pas de défilement horizontal : liste dépliée, cadre rouge et fenêtre ouverte (ordinateur et téléphone)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await ligne(page, 'f-quinc').locator('[data-action="autres-iban"]').click();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await ligne(page, 'f-negoce').locator('[data-action="verifier-iban"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'I15-fenetre-ouverte');
  if (estTelephone(page)) {
    const boite = await page.getByRole('dialog').boundingBox();
    expect(boite.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  }
});

test('F2 les lectures nomment leurs colonnes, sont triées, ne contiennent aucune étoile et n\'envoient que le badge à la base', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const lectures = (await requetes(page)).filter((r) => r.chemin.startsWith('/rest/v1/') && !r.chemin.includes('/rpc/'));
  const de = (nom) => lectures.find((r) => r.chemin === `/rest/v1/${nom}`);
  expect(de('fournisseurs_a_verifier').requete.select).toBe('fournisseur_id,siren,nom,iban,nb_factures,derniere_facture_le,a_une_facture_acceptee,vu_seulement_sur_refusee,facture_a_confirmer,revoque_le,motif_revocation,confirme_pour_autre_siren,vu_chez_autre_siren');
  expect(de('fournisseurs_a_verifier').requete.order).toBe('fournisseur_id.asc,iban.asc');
  expect(de('ibans_confirmes').requete.select).toBe('id,fournisseur_id,siren,iban,facture_id,moyen_verification,confirme_par,confirme_le,revoque_le,motif_revocation,motif_revocation_type'); // type du retrait (019) : base de la porte
  expect(de('ibans_faux').requete.select).toBe('id,fournisseur_id,siren,iban,reponse,declare_par,declare_le'); // IBAN faux (019) : table absente ici (404) → liste vide
  expect(de('ibans_faux').requete.order).toBe('declare_le.desc,id.asc');
  expect(de('ibans_confirmes').requete.order).toBe('confirme_le.desc,id.asc');
  expect(de('fournisseurs').requete.select).toBe('id,siren,nom'); // A35 : le SIREN des fournisseurs qui n'ont encore aucun IBAN
  expect(de('fournisseurs').requete.order).toBe('id.asc');
  for (const r of lectures) { expect(r.requete.select).not.toContain('*'); expect(r.methode).toBe('GET'); expect(r.autorisation).toBe('Bearer jeton-fictif'); }
});

test('F3 la recherche cherche dans le nom, le SIREN et les IBAN (avec ou sans espaces) ; le filtre par état pose une pastille ; « Tout effacer » rend tout', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const recherche = page.getByRole('searchbox', { name: 'Rechercher un fournisseur' });
  await recherche.fill('negoce');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(compteur(page)).toHaveText('1 sur 4 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier');
  await recherche.fill('FR76 3000 6000 0112');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(ligne(page, 'f-aciers')).toBeVisible();
  await recherche.fill('BE68 5390'); // l'autre IBAN de la Quincaillerie (pas celui montré)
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
  await cocherFiltre(fenetre.getByLabel('IBAN suspect', { exact: true }));
  await cocherFiltre(fenetre.getByLabel('Ancien IBAN', { exact: true }));
  await fenetre.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('tr.ligne-liste')).toHaveCount(3);
  await expect(page.locator('.pastille-filtre')).toHaveCount(2);
  await expect(page.locator('[data-action="filtres"] .compteur-filtres')).toHaveText('2');
  await capturer(page, info, 'F3-filtre-etat');
  await page.getByRole('button', { name: 'Retirer le filtre : État : IBAN suspect' }).click();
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

test('I17 cas vide : aucune ligne dans la base : la phrase qui explique d\'où viennent les fournisseurs, sans tableau, sans barre ni cadre', async ({ page }, info) => {
  await poserBase(page, { file: [], confirmations: [], fournisseurs: [] });
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('[data-etat="vide"]')).toContainText('Aucun fournisseur pour l’instant. Ils apparaissent quand une facture dont le fournisseur est identifié est lue, ou avec le bouton « + Fournisseur ».');
  await expect(page.locator('table')).toHaveCount(0);
  await expect(page.getByRole('searchbox')).toBeHidden();
  await expect(page.locator('[data-role="cadre-suspects"]')).toBeHidden();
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

test('I18 « Exporter » télécharge la liste affichée en CSV : une ligne par IBAN, l’état en mots du lexique, jamais d\'IBAN dans le fichier', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('i');
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="exporter-fournisseurs"]').click()]);
  expect(telechargement.suggestedFilename()).toMatch(/^fournisseurs-\d{4}-\d{2}-\d{2}\.csv$/);
  const contenu = await readFile(await telechargement.path(), 'utf8');
  // Idée 33 puis N3-B (cas 3 du 02/12/2026) : la vue du faux réseau est inconnue (404, F4) : les deux colonnes de surcoût restent VIDES (jamais de texte dans une
  // colonne de chiffres) et la dernière colonne, « Remarque », dit pourquoi en toutes lettres.
  expect(contenu.startsWith('﻿Fournisseur;SIREN;État;Nombre de factures;Dernière facture;Total dépensé HT (€);Surcoût sur un an au dernier prix (€);Surcoût sur un an au prix moyen (€);Remarque;Nom court;Articles en négociation;Sans nouvelles depuis (jours);Articles à décider;Articles terminés;Avoir envisageable (€);Hausse sur un an (€);À relancer (jours)\r\n')).toBe(true); // 062 : « Nom court », puis les négociations, en dernier
  expect(contenu).toContain('Quincaillerie Fictive;900000004;IBAN suspect;1;22/11/2026;;;;"Total dépensé : pas disponible pour l’instant ; Surcoût : pas disponible pour l’instant ; Articles en négociation, à décider et terminés : pas disponible pour l’instant"'); // ce jeu n'a pas la vue des négociations : le fichier le dit
  expect(contenu).toContain('Quincaillerie Fictive;900000004;IBAN vérifié;;;;;;"Total dépensé : voir la première ligne de ce fournisseur ; Surcoût : pas disponible pour l’instant ; Articles en négociation, à décider et terminés : pas disponible pour l’instant"'); // ce jeu n'a pas la vue des négociations : le fichier le dit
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
  expect(contenu.split('\r\n').filter(Boolean)).toHaveLength(6); // en-têtes + 5 IBAN (4 fournisseurs, dont un à deux IBAN)
  expect(contenu).toContain('Béton Démo;900000003;Ancien IBAN;1;02/10/2026');
});

test('F13 accès non réglé : aucun appel à la base, aucune donnée ; le menu mène à l\'écran', async ({ page }) => {
  await connecter(page);
  await allerA(page, 'Fournisseurs');
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(0);
});

// ---------------------------------------------------------------- A34 (écran plus calme) et A35 (fournisseurs sans IBAN), 29/11/2026
test('A34-1 le cadre « IBAN suspects » est replié par défaut : une ligne de résumé ; un clic le déplie, un autre le replie', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const cadre = page.locator('[data-role="cadre-suspects"]');
  const resume = cadre.locator('[data-action="deplier-suspects"]');
  await expect(resume).toHaveText('2 IBAN suspects : voir');
  await expect(resume).toHaveAttribute('aria-expanded', 'false');
  await expect(cadre.locator('li')).toHaveCount(2);
  await expect(cadre.locator('li').first()).toBeHidden();
  await expect(cadre.locator('[data-action="verifier-iban"]').first()).toBeHidden();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A34-1-cadre-replie');
  await resume.click();
  await expect(resume).toHaveText('2 IBAN suspects : masquer');
  await expect(resume).toHaveAttribute('aria-expanded', 'true');
  await expect(cadre.locator('li[data-cle="f-negoce"]')).toBeVisible();
  await expect(cadre.locator('li[data-cle="f-negoce"] [data-role="raison"]')).toHaveText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A34-1-cadre-deplie');
  await resume.click();
  await expect(resume).toHaveText('2 IBAN suspects : voir');
  await expect(cadre.locator('li').first()).toBeHidden();
  // Le clavier : Entrée sur le résumé le déplie, le focus reste sur lui.
  await resume.focus();
  await page.keyboard.press('Enter');
  await expect(resume).toHaveAttribute('aria-expanded', 'true');
  await expect(resume).toBeFocused();
});

test('A34-2 couleurs plus douces : bordure fine et fond léger (plus de bordure épaisse ni de fond rouge plein) ; les mots du lexique IBAN ne changent pas', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  const style = await page.locator('[data-role="cadre-suspects"]').evaluate((c) => { const s = getComputedStyle(c); return { bord: s.borderTopWidth, fond: s.backgroundColor }; });
  expect(style.bord).toBe('1px');
  // color-mix() rend « color(srgb r g b / a) » ; rgba() rend « rgba(r, g, b, a) » : on lit l'opacité dans les deux formes.
  const alpha = /\/\s*([\d.]+)\s*\)$/.exec(style.fond)?.[1] ?? /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(style.fond)?.[1];
  expect(Number(alpha ?? 1), style.fond).toBeLessThan(0.2); // fond translucide (6 % de la couleur du thème)
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN suspect');
  await expect(page.locator('.page-fournisseurs')).not.toContainText(/confirm|révoqu|retir|Annuler/i);
});

test('A34-3 cas vide : aucun IBAN suspect, pas de cadre du tout', async ({ page }, info) => {
  const jeu = jeuDemo();
  jeu.file = jeu.file.filter((l) => l.fournisseur_id === 'f-aciers');
  jeu.confirmations = [];
  await poserBase(page, jeu);
  await ouvrir(page);
  await expect(page.locator('[data-role="cadre-suspects"]')).toBeHidden();
  await expect(page.locator('[data-action="deplier-suspects"]')).toHaveCount(0);
  await capturer(page, info, 'A34-3-sans-cadre');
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
test('A35-3 B7-liste un fournisseur sans IBAN est visible : « Aucun IBAN lu » reste écrit (suivi d’un ⓘ), « État » et « Factures » en « – ⓘ » (les bulles disent ce qui est vrai), sans pastille ni bouton, rangé en dernier, compté et trouvé par la recherche', async ({ page }, info) => {
  await poserBase(page, jeuAvecSansIban());
  await ouvrir(page);
  await expect(page.locator('tr.ligne-liste')).toHaveCount(5);
  await expect(compteur(page)).toHaveText('5 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier');
  const bois = ligne(page, 'f-bois');
  await expect(bois).toBeVisible();
  await expect(page.locator('tr.ligne-liste').last()).toHaveAttribute('data-cle', 'f-bois');
  await expect(bois.locator('.cellule-nom')).toHaveText('Bois Sans Iban');
  await expect(bois).toContainText('SIREN 900000009');
  // Décision A35 gardée : les mots « Aucun IBAN lu » se voient sans passer sur un ⓘ ; le ⓘ qui suit dit pourquoi (pas de « – » à la place des mots).
  expect((await bois.locator('[data-role="sans-iban"]').innerText()).trim()).toBe('Aucun IBAN lu');
  await expect(bois.locator('[data-role="sans-iban"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(bois.locator('[data-role="sans-iban"] button[data-role="info"] [role="tooltip"]')).toHaveText('Aucun IBAN lu sur les factures de ce fournisseur.');
  await attendreTiretInfo(bois.locator('td.col-etat'), 'Pas d’état : aucun IBAN n’a été lu pour ce fournisseur.');
  // « Factures » : le nombre est inconnu parce qu'aucune facture portant un IBAN n'a été lue (jamais « les factures n'ont pas pu être lues », qui serait faux ici).
  await attendreTiretInfo(bois.locator('td.col-factures'), 'Nombre de factures inconnu : aucune facture portant un IBAN n’a été lue pour ce fournisseur.');
  expect(await bois.innerText()).not.toContain('—');
  // Le ⓘ ouvre sa bulle, jamais la fiche ; la recherche ne lit pas le texte des bulles.
  await bois.locator('td.col-etat button[data-role="info"]').click();
  await expect(bois.locator('td.col-etat [role="tooltip"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bois.locator('[data-role="pastille-iban"]')).toHaveCount(0);
  await expect(bois.locator('[data-action="verifier-iban"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await bois.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A35-3-sans-iban');
  await page.getByRole('searchbox', { name: 'Rechercher un fournisseur' }).fill('bois');
  await expect(page.locator('tr.ligne-liste')).toHaveCount(1);
  await expect(compteur(page)).toHaveText('1 sur 5 fournisseurs · 2 IBAN suspects · 1 IBAN à vérifier');
});

// A49 (29/11/2026, migration 028) : « + Fournisseur » avant toute facture. SIREN et IBAN d'essai inventés (banque 199xx) ; l'annuaire officiel est simulé.
const SAISI = 'FR7619901000010000000000113';
const fenetreFournisseur = (page) => page.locator('[data-role="fenetre-fournisseur"]');
const creations = async (page) => (await requetes(page)).filter((r) => r.chemin === '/action/creer_fournisseur').map((r) => r.corps);

test('A49-1 « + Fournisseur » : bouton jaune, fenêtre (SIREN ou SIRET, nom, ville, e-mail, IBAN, case) pré-remplie par l’annuaire ; case cochée = IBAN vérifié', async ({ page }, info) => {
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
  await f.locator('[data-champ="iban-fournisseur"]').fill('FR76 1990 1000 0100 0000 0000 113');
  await f.locator('[data-champ="verifie-telephone"]').check();
  await expect(f).toContainText('Je viens de le vérifier avec lui au téléphone');
  await expect(f).not.toContainText(/confirm|révoqu|Annuler/i);
  await capturer(page, info, 'A49-1-fenetre-remplie');
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f).toHaveCount(0);
  expect(await creations(page)).toEqual([{ siren: '123456782', nom: 'MATERIAUX ESSAI', verifie_au_telephone: true, ville: 'VALMORAN', email: 'compta@exemple.test', iban: SAISI }]);
  const cree = page.locator('tr.ligne-liste', { hasText: 'MATERIAUX ESSAI' });
  await expect(cree.locator('.col-etat [data-role="pastille-iban"]')).toHaveText('IBAN vérifié');
  await expect(cree.locator('[data-role="iban-saisi"]')).toContainText('saisi à la main');
  await expect(page.locator('#toasts')).toContainText('Fournisseur ajouté : MATERIAUX ESSAI · IBAN vérifié');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A49-1-cree');
  expect(await horsPorte(page)).toEqual([]);
});

test('A49-3 case décochée = « IBAN à vérifier » ; SIREN déjà connu refusé, « Ouvrir sa fiche » montre sa ligne ; annuaire muet, rien n’est bloqué', async ({ page }, info) => {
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
  await f.locator('[data-champ="iban-fournisseur"]').fill(SAISI);
  await page.locator('[data-action="creer-fournisseur"]').click();
  await expect(f).toHaveCount(0);
  expect((await creations(page)).at(-1)).toEqual({ siren: '123456782', nom: 'Sans Case Essai', verifie_au_telephone: false, iban: SAISI });
  const cree = page.locator('tr.ligne-liste', { hasText: 'Sans Case Essai' });
  await expect(cree.locator('.col-etat [data-role="pastille-iban"]')).toHaveText('IBAN à vérifier');
  await expect(cree.locator('[data-action="verifier-iban"]')).toHaveCount(1);
  await capturer(page, info, 'A49-3-a-verifier');
});

test('A49-4 chez Supabase (base de la maison) : « + Fournisseur » grisé, la raison écrite dessous', async ({ page }, info) => {
  await poserBase(page, jeuDemo(), undefined, { ...FICHE(), adresseBase: https('abcdefghijklmnop.supabase.co') });
  await ouvrir(page);
  const plus = page.locator('[data-action="nouveau-fournisseur"]');
  await expect(plus).toBeDisabled();
  await expect(page.locator('[data-role="raison-plus"]')).toHaveText('Pas encore possible avec cette base.');
  await capturer(page, info, 'A49-4-supabase-grise');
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
  expect(colonnes).toEqual(['fournisseur', 'iban', 'etat', 'factures', 'total', 'surcout', 'negociation', 'nouvelles']);
  for (const col of colonnes) await expect(page.locator(`[data-tri="${col === 'fournisseur' ? 'nom' : col}"]`)).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A39-2-1-une-ligne-par-fournisseur');
});

test('A39-2-2 « Filtres » : un groupe par colonne, dans l\'ordre, chacun du bon type ; l\'entonnoir ouvre son groupe et devient coloré', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await page.locator('[data-action="filtres"]').click();
  const groupes = await fenetreA39(page).locator('[data-groupe]').evaluateAll((els) => els.map((e) => `${e.dataset.groupe}:${e.dataset.type}`));
  expect(groupes).toEqual(['fournisseur:valeurs', 'iban:contient', 'etat:valeurs', 'factures:montant', 'total:date', 'surcout:montant', 'negociation:valeurs']);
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
  await expect(lignesA39(page)).toHaveCount(2); // Aciers (4) et Négoce (2)
  await expect(page.locator('.pastille-filtre')).toContainText('Au moins 2 factures');
  await expect(entonnoir(page, 'factures')).toHaveAttribute('data-filtree', 'oui');
  await expect(entonnoir(page, 'etat')).toHaveAttribute('data-filtree', 'non');
});

test('A39-2-3 chaque colonne se trie par son en-tête ; un second clic inverse ; cliquer l\'entonnoir ne trie pas', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const noms = () => page.locator('tr.ligne-liste .cellule-nom').allTextContents();
  for (const [col, tri] of [['iban', 'iban'], ['etat', 'etat'], ['factures', 'factures'], ['fournisseur', 'nom']]) {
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
  await entonnoir(page, 'etat').click();
  await cocherFiltre(fenetreA39(page).getByLabel('IBAN suspect', { exact: true }));
  await appliquer(page);
  await expect(lignesA39(page)).toHaveCount(2);
  await ligne(page, 'f-negoce').locator('[data-action="ouvrir-fiche"]').click();
  await expect(page.locator('[data-role="fiche-fournisseur"]')).toBeVisible();
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText('Négoce Démo');
  await capturer(page, info, 'A39-2-4-ligne-ouvre-fiche');
});

// A71 (29/11/2026, migration 033) : IBAN saisi à la main, l'état écrit par la base (vue v_ibans_saisis_etat) et le refus « vérifié ailleurs » sans facture, dit en français.
// IBAN et SIREN d'essai inventés (banque 199xx).
const IBAN_A71_VU = 'FR7619901000010000000000113';
const IBAN_A71_AILLEURS = 'FR7619903000030000000000390';
function jeuA71() {
  const jeu = jeuDemo();
  jeu.faux = [];
  jeu.fournisseurs.push({ id: 'f-a71-vu', nom: 'Saisi Vu Ailleurs' }, { id: 'f-a71-ail', nom: 'Saisi Vérifié Ailleurs' });
  jeu.saisis = [
    { id: 's71-vu', fournisseur_id: 'f-a71-vu', siren: '123456782', iban: IBAN_A71_VU, origine: 'fiche', saisi_le: '2026-11-29T08:00:00Z' },
    { id: 's71-ail', fournisseur_id: 'f-a71-ail', siren: '123456790', iban: IBAN_A71_AILLEURS, origine: 'creation', saisi_le: '2026-11-29T08:30:00Z' },
  ];
  jeu.confirmations.push({ id: 'ic-71', fournisseur_id: 'f-titulaire', siren: '900000071', iban: IBAN_A71_AILLEURS, facture_id: null, moyen_verification: 'Appel au numéro connu', confirme_par: 'a@b.fr', confirme_le: '2026-11-20T10:00:00Z', revoque_le: null, motif_revocation: null });
  // Ce que la base écrit (033) : aucune facture d'un autre fournisseur n'est dans le jeu : « vu ailleurs » ne peut venir QUE de la base.
  jeu.etatsSaisis = [{ id: 's71-vu', etat: 'suspect', code: 'vu_ailleurs' }, { id: 's71-ail', etat: 'suspect', code: 'verifie_ailleurs' }];
  return jeu;
}

test('A71-2 un IBAN saisi « suspect » pour la base (vu sur la facture d’un autre fournisseur) est montré « IBAN suspect » avec sa raison, lue dans la base', async ({ page }, info) => {
  await poserBase(page, jeuA71());
  await ouvrir(page);
  await expect(etatDe(page, 'f-a71-vu')).toHaveText('IBAN suspect');
  await expect(ligne(page, 'f-a71-vu').locator('[data-role="raison"]')).toHaveText('Cet IBAN apparaît aussi sur la facture d’un autre fournisseur');
  expect((await requetes(page)).some((r) => r.chemin === '/rest/v1/v_ibans_saisis_etat')).toBe(true);
  await capturer(page, info, 'A71-2-suspect-lu-dans-la-base');
});

test('A71-3 IBAN saisi déjà vérifié pour un autre fournisseur, sans facture : « L’IBAN est exact » grisé, la phrase dit pourquoi en français ; rien n’est envoyé', async ({ page }, info) => {
  await poserBase(page, jeuA71());
  await ouvrir(page);
  await expect(etatDe(page, 'f-a71-ail')).toHaveText('IBAN suspect');
  const fenetre = await ouvrirFenetre(page, 'f-a71-ail');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeDisabled();
  const raison = fenetre.locator('[data-role="raison-exact"]');
  await expect(raison).toHaveText('Cet IBAN est déjà vérifié pour un autre fournisseur, et aucune facture de ce fournisseur ne le porte : il ne peut pas être vérifié ici. Appelle le fournisseur sur un numéro que tu connais déjà ; l’IBAN se vérifiera depuis une facture de ce fournisseur qui le porte.');
  await expect(raison).not.toContainText(/Annuler|_/);
  await expect(fenetre.locator('[data-action="iban-faux"]')).toBeEnabled();
  await capturer(page, info, 'A71-3-ailleurs-sans-facture');
  await fenetre.locator('[data-action="annuler-iban"]').click();
  expect((await requetes(page)).filter((r) => r.chemin.startsWith('/action/'))).toEqual([]);
});

// ---- A78 (037) : un IBAN vu SEULEMENT sur une facture refusée (vue `fournisseurs_a_verifier` : vu_seulement_sur_refusee, aucune facture à confirmer). Données inventées.
test('A78-8 tableau : IBAN vu seulement sur une facture refusée : « L’IBAN est exact » possible avec l’avertissement A78, puis la porte iban_exact avec raisons_alerte ["facture_refusee"], sans facture', async ({ page }, info) => {
  const jeu = jeuDemo();
  jeu.file = jeu.file.map((l) => (l.fournisseur_id === 'f-aciers' ? { ...l, vu_seulement_sur_refusee: true, facture_a_confirmer: null } : l));
  await poserBase(page, jeu);
  await ouvrir(page);
  await ligne(page, 'f-aciers').locator('[data-action="verifier-iban"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.locator('[data-action="iban-exact"]')).toBeEnabled();
  await fenetre.locator('[data-action="iban-exact"]').click();
  await expect(fenetre.locator('[data-role="avertissement-iban"]')).toContainText('Cet IBAN vient seulement d’une facture refusée. Tu l’as vérifié par téléphone auprès du fournisseur ?');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A78-8-tableau-facture-refusee');
  expect((await requetes(page)).filter((r) => r.chemin.startsWith('/action/'))).toEqual([]);
  await fenetre.locator('[data-action="accepter-avertissement-iban"]').click();
  await fenetre.locator('[data-champ="reponse-iban"]').fill('M. Martin, comptable, au numéro de l’annuaire');
  await fenetre.locator('[data-action="valider-iban-exact"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const envois = (await requetes(page)).filter((r) => r.chemin.startsWith('/action/'));
  expect(envois.map((r) => r.chemin)).toEqual(['/action/iban_exact']);
  expect(envois[0].corps).toMatchObject({ fournisseur_id: 'f-aciers', iban: IBAN, malgre_alerte: true, raisons_alerte: ['facture_refusee'] });
  expect(envois[0].corps.reponse).toContain('M. Martin, comptable, au numéro de l’annuaire');
  expect('facture_id' in envois[0].corps).toBe(false);
  expect(await horsPorte(page)).toEqual([]);
});

// 30/11/2026 (Jérôme) : plus de paragraphe d'explication sous le titre, une icône ⓘ juste après le titre ; texte court (20 mots au plus), au survol, au focus clavier et au toucher.
test('I30-2 Fournisseurs : l’icône ⓘ après le titre porte un texte court, lisible au focus et au toucher', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('.page-explication')).toHaveCount(0);
  await expect(page.getByText('veut dire : une personne a vérifié')).toHaveCount(0);
  const tete = page.locator('.page-tete .titre-avec-aide');
  const icone = tete.locator('[data-role="info"]');
  await expect(icone).toBeVisible();
  const bulle = icone.locator('.bulle-info');
  await expect(bulle).toBeHidden();
  await expect(bulle).toHaveText('« IBAN vérifié » : quelqu’un a contrôlé cet IBAN (par téléphone, RIB papier). Un nouvel IBAN reste « à vérifier ».');
  expect('« IBAN vérifié » : quelqu’un a contrôlé cet IBAN (par téléphone, RIB papier). Un nouvel IBAN reste « à vérifier ».'.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length).toBeLessThanOrEqual(20);
  await icone.focus(); // clavier
  await expect(bulle).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bulle).toBeHidden();
  await icone.click(); // souris ou doigt
  await expect(bulle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, info, 'I30-2-info-titre');
});

// 11/12/2026 (décision de Jérôme) : un IBAN lu sur une facture ARRIVÉE avant la mise en service (réglage de la maison) est « IBAN connu par l’historique » ;
// un IBAN masqué : « IBAN masqué (prélèvement) » ; les alertes « suspect » restent. Données inventées.
test('H11 mise en service réglée : « IBAN connu par l’historique » (avec sa raison), « IBAN masqué (prélèvement) », le suspect reste suspect', async ({ page }, info) => {
  await ecrireDocument('reglages_maison/ecran', { ...ECRAN_PARCOURS, achats_mise_en_service: '2026-12-01' });
  const jeu = jeuDemo();
  jeu.file.push(ligneVue({ fournisseur_id: 'f-preleve', nom: 'Énergie Fictive', siren: '900000005', iban: 'FR76XXXXXXXXXXXXXXXXXXXX189', nb_factures: 3, derniere_facture_le: '2026-11-21T09:00:00Z', facture_a_confirmer: 'fa-5' }));
  jeu.fournisseurs.push({ id: 'f-preleve', nom: 'Énergie Fictive' });
  jeu.factures = [
    { id: 'fa-1', statut: 'a_valider', fournisseur_siren: '900000001', iban_normalise: IBAN, date_facture: '2026-10-10', created_at: '2026-11-20T09:00:00Z' },
    { id: 'fa-2', statut: 'a_valider', fournisseur_siren: '900000002', iban_normalise: IBAN2, date_facture: '2026-10-11', created_at: '2026-11-15T09:00:00Z' },
  ];
  jeu.arrivees = jeu.factures.map((f) => ({ facture_id: f.id, iban_normalise: f.iban_normalise, premiere_arrivee_le: f.created_at }));
  await poserBase(page, jeu);
  await ouvrir(page);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN connu par l’historique');
  await expect(ligne(page, 'f-aciers').locator('[data-role="raison"]')).toHaveText('Lu sur une facture reçue avant la mise en service du 01/12/2026');
  await expect(etatDe(page, 'f-negoce')).toHaveText('IBAN suspect'); // même IBAN chez deux SIREN : l'alerte reste, historique ou non
  await expect(etatDe(page, 'f-preleve')).toHaveText('IBAN masqué (prélèvement)');
  await expect(compteur(page)).toHaveText('5 fournisseurs · 2 IBAN suspects · 0 IBAN à vérifier');
  await capturer(page, info, 'H11-historique-et-masque');
  // La lecture est bornée par l'heure d'ARRIVÉE (created_at, écrite par la base) avant minuit, heure de Paris, du jour réglé ; jamais la table des scans.
  const lus = (await requetes(page)).filter((x) => x.chemin === '/rest/v1/factures' && x.requete.created_at);
  expect(lus.map((x) => x.requete.created_at)).toContain('lt.2026-11-30T23:00:00.000Z');
  expect((await requetes(page)).filter((x) => x.chemin.includes('factures_scans'))).toHaveLength(0);
});

test('H11 sans mise en service réglée : rien ne change, aucune lecture de l’historique', async ({ page }) => {
  const jeu = jeuDemo();
  jeu.factures = [{ id: 'fa-1', statut: 'a_valider', fournisseur_siren: '900000001', iban_normalise: IBAN, date_facture: '2026-10-10', created_at: '2026-11-20T09:00:00Z' }];
  await poserBase(page, jeu);
  await ouvrir(page);
  await expect(etatDe(page, 'f-aciers')).toHaveText('IBAN à vérifier');
  expect((await requetes(page)).filter((x) => x.chemin === '/rest/v1/v_factures_ibans_arrivee')).toHaveLength(0);
});
