// Négociations, PR 2a (07/12/2026) : dans la fiche du fournisseur, les négociations ouvertes article par article (état, contact, dernière note, origine) et les gestes par les portes existantes.
// Un test par critère (le nom commence par son numéro), une capture par critère. Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url));
const capturer = async (page, nom) => {
  await cadre(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
};
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const NOM = 'Fournisseur de test A';
test.use({ viewport: { width: 1280, height: 1000 } });

const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'f-a', fournisseur: NOM, designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20', prix_moyen_avant: 103, mois_couverts_avant: 12,
  quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100, reference_decision_id: 'ref-1', ...x });
const disc = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', etat: 'a_negocier', decision_archivee_le: null, decide_par: 'gestion@exemple.fr', decide_le: '2026-12-01T09:00:00Z', prix_decision: 108, contacte_le: null, contacte_par: null,
  facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, ligne_origine_id: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null, prix_reference_garde: null, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x });

function jeu(x = {}) {
  return {
    fournisseurs: [{ id: 'f-a', siren: '999000111', nom: NOM, statut: 'actif' }],
    file: [{ fournisseur_id: 'f-a', siren: '999000111', nom: NOM, iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false, facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false }],
    negociations: [
      neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20' }),
      neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', unite_prix: 'tonne', prix_avant: 106 }),
    ],
    discussions: [
      disc({ decision_id: 'd-par', article_fournisseur_id: 'art-par', facture_origine_id: 'fac-1', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-11-20', prix_facture_origine: 100, prix_reference_garde: 95, quantite_origine: 10, ecart_demande: 50 }),
      disc({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', etat: 'en_discussion', contacte_le: '2026-12-04T09:00:00Z', contacte_par: 'gestion@exemple.fr' }),
    ],
    suivis: [{ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', facture_origine_id: null, note_suivi: 'Rappeler jeudi', note_suivi_le: '2026-12-04T10:00:00Z', note_suivi_par: 'gestion@exemple.fr' }],
    factures: [{ facture_id: 'ff-0', fournisseur_id: 'f-a', fournisseur: NOM, date_ref: jour(-20), montant_ht: 38400 }],
    ...x,
  };
}

/** `window.__mode` : discussions ('panne' | 'absente'), suivi ('absente'), refus ({ code, message } : la porte refuse). Les écritures mettent le jeu à jour comme la base. */
async function poserBase(page, donnees = jeu(), modes = {}, vues = {}) {
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m, v]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    const inconnu = () => rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' });
    const selon = (mode) => (mode === 'panne' ? rep(500, { message: 'panne simulée' }) : mode === 'absente' ? inconnu() : null);
    const filtrer = (lignes, u, champ) => {
      const f = u.searchParams.get(champ);
      if (!f) return lignes;
      if (f.startsWith('in.')) { const ids = JSON.parse(`[${f.slice(4, -1)}]`).map(String); return lignes.filter((x) => ids.includes(String(x[champ]))); }
      if (f.startsWith('eq.')) return lignes.filter((x) => String(x[champ]) === f.slice(3));
      return lignes;
    };
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        if (u.pathname.startsWith('/action/')) {
          const action = u.pathname.slice('/action/'.length);
          const corps = JSON.parse(init.body || '{}');
          window.__actions.push({ action, corps });
          if (window.__mode.lent) await new Promise((ok) => { window.__liberer = ok; });
          if (window.__mode.refus) return rep(409, window.__mode.refus);
          const dd = etat.discussions.find((x) => x.decision_id === corps.decision_id);
          const n = etat.negociations.find((x) => x.decision_id === corps.decision_id);
          if (action === 'noter_contact_decision' && dd && !dd.contacte_le) Object.assign(dd, { etat: 'en_discussion', contacte_le: new Date().toISOString() });
          if (action === 'noter_suivi_decision') etat.suivis = [...etat.suivis.filter((x) => x.decision_id !== corps.decision_id), { decision_id: corps.decision_id, article_fournisseur_id: dd.article_fournisseur_id, facture_origine_id: dd.facture_origine_id, note_suivi: corps.note, note_suivi_le: new Date().toISOString(), note_suivi_par: 'gestion@exemple.fr' }];
          if (action === 'noter_resultat_decision') { Object.assign(n, { etat: 'negociee', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, saisi_le: new Date().toISOString(), economies_an: window.__mode.eco ?? 400, economies_an_moyen: 200 }); Object.assign(dd, { etat: 'accord', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu }); }
          return rep(200, { ok: true });
        }
        const vue = u.pathname.replace('/rest/v1/', '');
        if (vue === 'v_negociations') return liste(filtrer(etat.negociations, u, 'fournisseur_id'));
        if (vue === 'v_discussions') return selon(window.__mode.discussions) ?? liste(filtrer(etat.discussions, u, 'article_fournisseur_id'));
        if (vue === 'v_discussions_suivi') return selon(window.__mode.suivi) ?? liste(filtrer(etat.suivis, u, 'article_fournisseur_id'));
        if (vue === 'v_negociations_totaux' || vue === 'v_hausses_calcul_surcout' || vue === 'v_hausses_etat') return liste([]);
        if (v[vue]) return liste(v[vue]);
        if (vue === 'fournisseurs_a_verifier') return liste(etat.file);
        if (vue === 'fournisseurs') return liste(etat.fournisseurs);
        if (vue === 'v_td_fournisseurs_factures') return liste(etat.factures);
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois'].includes(vue)) return liste([]);
        return inconnu();
      },
    };
  }, [donnees, modes, vues]);
}

const cadre = (page) => page.locator('[data-role="negociation-fiche"]');
const suivi = (page, decision) => cadre(page).locator(`[data-role="ligne-suivi"][data-decision="${decision}"]`);
const bouton = (page, decision, action) => suivi(page, decision).locator(`[data-action="${action}"]`);
const actions = (page) => page.evaluate(() => window.__actions);
/** Les trois hôtes de la fiche commune. */
async function ouvrir(page, hote = 'fournisseurs') {
  if (hote === 'fournisseurs') {
    await page.addInitScript(() => { window.__fournisseursAncienne = true; });
    await connecter(page, undefined, { route: 'achatsfournisseurs/liste' });
    await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: NOM }).click();
  } else if (hote === 'factures') {
    await connecter(page, undefined, { route: 'achatsfactures/fournisseur/f-a' });
  }
  await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(2);
}

test('N11-fiche : chaque article montre sa pastille « À négocier » ou « En discussion · contacté le jj/mm », sa dernière note et sa ligne d’origine ; les chiffres d’avant restent', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(cadre(page).locator('[data-role="ligne-negociation"]')).toHaveCount(2);
  await expect(cadre(page).locator('[data-role="ligne-negociation"]').first().locator('[data-role="dernier-prix"]')).toContainText(/108,00\s*€/);
  await expect(suivi(page, 'd-par').locator('[data-role="pastille-etat"]')).toHaveText('À négocier');
  await expect(suivi(page, 'd-sab').locator('[data-role="etat-negociation"]')).toHaveText('En discussion contacté le 04/12');
  await expect(suivi(page, 'd-sab').locator('[data-role="note-suivi"]')).toHaveText('Note : Rappeler jeudi');
  await expect(suivi(page, 'd-par').locator('[data-role="origine"]')).toHaveText(/Facture n° FA-1042 du 20\/11 · facturé 100,00\s*€ · référence 95,00\s*€ · Ouvrir la facture/);
  await expect(suivi(page, 'd-par').locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fac-1$/);
  await expect(suivi(page, 'd-sab').locator('[data-role="ouvrir-facture"]')).toHaveCount(0);
  await expect(bouton(page, 'd-par', 'contacter-fournisseur')).toHaveClass(/bouton-principal/);
  await expect(bouton(page, 'd-sab', 'contacter-fournisseur')).toHaveClass(/bouton-secondaire/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, 'N11-fiche-deux-negociations');
});

test('N12-contact : « Contacter le fournisseur » ouvre la fenêtre commune, « C’est fait » appelle noter_contact_decision, la ligne passe « En discussion »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await bouton(page, 'd-par', 'contacter-fournisseur').click();
  const fenetre = page.locator('.dialogue-contact');
  await expect(fenetre.locator('[data-role="texte-contact"]')).toHaveValue(/FA-1042/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DOSSIER}N12-contact.png`, animations: 'disabled' });
  await fenetre.getByRole('button', { name: /C’est fait/ }).click();
  await expect(suivi(page, 'd-par').locator('[data-role="pastille-etat"]')).toHaveText('En discussion');
  await expect(page.getByText('Fournisseur contacté : la ligne passe « En discussion »')).toBeVisible();
  expect(await actions(page)).toEqual([{ action: 'noter_contact_decision', corps: { decision_id: 'd-par' } }]);
});

test('N12-relance : sur « En discussion », « Contacter le fournisseur » appelle aussi la porte (le journal garde la relance) ; la date du premier contact reste', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await bouton(page, 'd-sab', 'contacter-fournisseur').click();
  await page.locator('.dialogue-contact').getByRole('button', { name: /C’est fait/ }).click();
  await expect.poll(() => actions(page)).toEqual([{ action: 'noter_contact_decision', corps: { decision_id: 'd-sab' } }]);
  await expect(suivi(page, 'd-sab').locator('[data-role="contacte-le"]')).toContainText('04/12');
});

test('N13-resultat : « Noter le résultat » (fenêtre commune) appelle noter_resultat_decision ; l’article quitte les négociations ouvertes et rejoint les économies', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await bouton(page, 'd-sab', 'noter-resultat').click();
  const fenetre = page.locator('.dialogue-resultat');
  await fenetre.locator('[data-champ="prix-convenu"]').fill('100');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DOSSIER}N13-resultat.png`, animations: 'disabled' });
  await fenetre.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toBeVisible();
  expect(await actions(page)).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'd-sab', resultat: 'obtenu', prix_obtenu: 100, note: 'Rappeler jeudi' } }]);
});

test('N13-note : « Noter un suivi » appelle noter_suivi_decision ; la ligne garde son état et la note s’affiche', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(bouton(page, 'd-par', 'enregistrer-suivi')).toBeDisabled();
  await suivi(page, 'd-par').locator('[data-champ="suivi"]').fill('Devis demandé');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(suivi(page, 'd-par').locator('[data-role="note-suivi"]')).toHaveText('Note : Devis demandé');
  await expect(suivi(page, 'd-par').locator('[data-role="pastille-etat"]')).toHaveText('À négocier');
  await expect(suivi(page, 'd-par').locator('[data-champ="suivi"]')).toHaveValue('');
  expect(await actions(page)).toEqual([{ action: 'noter_suivi_decision', corps: { decision_id: 'd-par', note: 'Devis demandé' } }]);
  await capturer(page, 'N13-note');
});

test('N13-refus : la porte refuse la note : le message existant s’affiche, la saisie est gardée', async ({ page }) => {
  await poserBase(page, jeu(), { refus: { code: 'resultat_deja_note', message: 'Un résultat est déjà noté.' } });
  await ouvrir(page);
  await suivi(page, 'd-par').locator('[data-champ="suivi"]').fill('Devis demandé');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(page.getByText('Un résultat est déjà noté.')).toBeVisible();
  await expect(suivi(page, 'd-par').locator('[data-champ="suivi"]')).toHaveValue('Devis demandé');
});

test('N13-frappe : un texte tapé pendant l’envoi d’une note n’est pas effacé au succès', async ({ page }) => {
  await poserBase(page, jeu(), { lent: true });
  await ouvrir(page);
  const champ = suivi(page, 'd-par').locator('[data-champ="suivi"]');
  await champ.fill('Devis demandé');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect.poll(async () => (await actions(page)).length).toBe(1);
  await champ.fill('Devis demandé, relancer lundi');
  await page.evaluate(() => window.__liberer());
  await expect(suivi(page, 'd-par').locator('[data-role="note-suivi"]')).toHaveText('Note : Devis demandé');
  await expect(champ).toHaveValue('Devis demandé, relancer lundi');
  await expect(bouton(page, 'd-par', 'enregistrer-suivi')).toBeEnabled();
});

test('N14-plusieurs : une rangée et une note par article ; un geste sur l’un ne touche pas l’autre (sa saisie en cours est gardée)', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await suivi(page, 'd-sab').locator('[data-champ="suivi"]').fill('Brouillon sable');
  await suivi(page, 'd-par').locator('[data-champ="suivi"]').fill('Note parpaing');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(suivi(page, 'd-par').locator('[data-role="note-suivi"]')).toHaveText('Note : Note parpaing');
  await expect(suivi(page, 'd-sab').locator('[data-role="note-suivi"]')).toHaveText('Note : Rappeler jeudi');
  await expect(suivi(page, 'd-sab').locator('[data-champ="suivi"]')).toHaveValue('Brouillon sable');
  expect((await actions(page)).map((a) => a.corps.decision_id)).toEqual(['d-par']);
  await capturer(page, 'N14-plusieurs');
});

/** Un geste (la note) dans l'hôte ouvert : la porte est appelée et la note s'affiche. */
async function unGeste(page) {
  await suivi(page, 'd-par').locator('[data-champ="suivi"]').fill('Depuis cet hôte');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(suivi(page, 'd-par').locator('[data-role="note-suivi"]')).toHaveText('Note : Depuis cet hôte');
  expect((await actions(page)).map((a) => a.action)).toEqual(['noter_suivi_decision']);
}
test('N15-hote-fournisseurs : les gestes marchent sur l’écran Fournisseurs', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, 'fournisseurs');
  await unGeste(page);
});
test('N15-hote-factures : les gestes marchent dans la fiche ouverte depuis Factures', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page, 'factures');
  await unGeste(page);
  await capturer(page, 'N15-trois-hotes');
});
test('N15-hote-tableau : les gestes marchent dans l’onglet Fournisseurs du Tableau de bord', async ({ page }) => {
  const vues = jeuTableauAchats(jour);
  const f = vues.v_td_fournisseurs_fiches[0];
  const d = jeu();
  d.negociations = d.negociations.map((n) => ({ ...n, fournisseur_id: f.fournisseur_id, fournisseur: f.fournisseur }));
  d.fournisseurs = [{ id: f.fournisseur_id, siren: f.siren, nom: f.fournisseur }];
  await poserBase(page, d, {}, vues);
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  await page.locator('[data-onglet="fournisseurs"]').click();
  await page.locator('tr[data-fournisseur] .ta-lien-ligne', { hasText: f.fournisseur }).click();
  await ouvrir(page, 'tableau');
  await unGeste(page);
  await capturer(page, 'N15-tableau-de-bord');
});

for (const theme of ['sombre', 'clair']) {
  test(`N16-fiche-${theme} : pastilles, notes et origine lisibles en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect(suivi(page, 'd-sab').locator('[data-role="note-suivi"]')).toBeVisible();
    await capturer(page, `N16-fiche-${theme}`);
  });
}

test('N18-manquants : état illisible : « – ⓘ », les lignes restent, les boutons sont grisés', async ({ page }) => {
  await poserBase(page, jeu(), { discussions: 'panne' });
  await ouvrir(page);
  await expect(cadre(page).locator('[data-role="ligne-negociation"]')).toHaveCount(2);
  const etat = suivi(page, 'd-par').locator('[data-role="etat-negociation"]');
  await expect(etat.locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('L’état de cette négociation n’a pas pu être lu : les boutons reviennent quand la lecture marche.');
  for (const action of ['contacter-fournisseur', 'noter-resultat', 'enregistrer-suivi']) await expect(bouton(page, 'd-par', action)).toBeDisabled();
  await etat.locator('button[data-role="info"]').hover();
  await capturer(page, 'N18-manquants');
});

test('N18-pas-installe : base sans 052 : le ⓘ ne parle d’aucun bouton absent de la fiche', async ({ page }) => {
  await poserBase(page, jeu(), { discussions: 'absente' });
  await ouvrir(page);
  await expect(suivi(page, 'd-par').locator('[data-role="etat-negociation"] [role="tooltip"]')).toHaveText('Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison.');
  await expect(bouton(page, 'd-par', 'contacter-fournisseur')).toBeDisabled();
});

test('N18-sans-date-ni-note : « contacté le – ⓘ » sans date ; base sans 053 : aucune note inventée ; sans facture d’origine : « – ⓘ »', async ({ page }) => {
  const d = jeu();
  d.discussions[1].contacte_le = null;
  await poserBase(page, d, { suivi: 'absente' });
  await ouvrir(page);
  await expect(suivi(page, 'd-sab').locator('[data-role="contacte-le"] [role="tooltip"]')).toHaveText('Date du contact non lue : la négociation est marquée contactée sans date.');
  await expect(cadre(page).locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(suivi(page, 'd-sab').locator('[data-role="origine"] [role="tooltip"]').first()).toHaveText('Article décidé sans facture d’origine.');
  await expect(bouton(page, 'd-sab', 'noter-resultat')).toBeEnabled();
  await capturer(page, 'N18-sans-date-ni-note');
});

// ------------------------------------------------------------------ PR 2c : le résultat par le prix, « Négociations terminées »
const ARTICLE_KG = (x = {}) => jeu({
  negociations: [neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20' }), neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', unite_prix: 'kg', prix_avant: 4.34, ...x })],
  discussions: [disc({ decision_id: 'd-par', article_fournisseur_id: 'art-par' }), disc({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', etat: 'en_discussion', prix_decision: 4.34, contacte_le: '2026-12-04T09:00:00Z' })],
  suivis: [],
});
const terminees = (page) => cadre(page).locator('[data-role="negociations-terminees"]');
const terminee = (page, d) => terminees(page).locator(`[data-role="negociation-terminee"][data-decision="${d}"]`);
async function deplier(page) {
  await terminees(page).locator('summary').click();
  await terminees(page).scrollIntoViewIfNeeded();
}
const photo = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

for (const cas of [
  { nom: 'prix-plus-bas', saisie: '3,90', attendu: /Négocié à 3,90\s€ \/ kg \(−0,44\s€ par kg, environ 880\s€ sur un an\)/ },
  { nom: 'prix-inchange', saisie: null, attendu: /Prix retenu : 4,34\s€ \/ kg/ },
]) {
  test(`N26-noter-resultat-prix (${cas.nom}) : une seule question, pré-remplie avec le prix actuel ; « Négociation terminée » et la bonne phrase`, async ({ page }) => {
    await poserBase(page, ARTICLE_KG(), { eco: 880 });
    await ouvrir(page);
    await bouton(page, 'd-sab', 'noter-resultat').click();
    const f = page.locator('.dialogue-resultat');
    await expect(f).toContainText('À quel prix la négociation a-t-elle abouti ?');
    await expect(f.locator('input[type="radio"], input[type="date"], [data-champ="somme-remboursee"]')).toHaveCount(0);
    await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('4,34');
    if (cas.saisie) await f.locator('[data-champ="prix-convenu"]').fill(cas.saisie);
    await photo(page, `N26-${cas.nom}-fenetre`);
    await f.getByRole('button', { name: /Enregistrer/ }).click();
    await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(1);
    await deplier(page);
    await expect(terminee(page, 'd-sab').locator('[data-role="pastille-terminee"]')).toHaveText('Négociation terminée');
    await expect(terminee(page, 'd-sab').locator('[data-role="prix-retenu"]')).toContainText(cas.attendu);
    expect((await actions(page))[0].corps).toMatchObject({ decision_id: 'd-sab', resultat: 'obtenu', prix_obtenu: cas.saisie ? 3.9 : 4.34 });
    await photo(page, `N26-${cas.nom}`);
  });
}

const FINIES = () => jeu({
  negociations: [
    neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20' }),
    neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4' }),
    neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment 35 kg', etat: 'negociee', resultat: 'obtenu', prix_avant: 105, prix_obtenu: 95, economies_an: 1200, date_fin: '2027-03-31', note: 'Accord par téléphone', saisi_le: '2026-11-18T10:00:00Z' }),
    neg({ decision_id: 'd-old', article_fournisseur_id: 'art-old', designation: 'Treillis soudé', etat: 'refusee', resultat: 'refuse', prix_avant: null, saisi_le: '2026-10-02T10:00:00Z' }),
  ],
  discussions: [
    disc({ decision_id: 'd-par', article_fournisseur_id: 'art-par' }), disc({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab' }),
    disc({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', etat: 'accord', resultat: 'obtenu', prix_obtenu: 95, prix_decision: 105, somme_remboursee: 50, contacte_le: '2026-11-10T09:00:00Z' }),
    disc({ decision_id: 'd-old', article_fournisseur_id: 'art-old', etat: 'refusee', resultat: 'refuse', prix_decision: null }),
  ],
});

test('N26-noter-resultat-prix (ancien-refus) : un refus ancien sans prix dit « Prix retenu : – ⓘ » et sa bulle', async ({ page }) => {
  await poserBase(page, FINIES());
  await ouvrir(page);
  await deplier(page);
  const ligne = terminee(page, 'd-old').locator('[data-role="prix-retenu"]');
  await expect(ligne).toContainText('Prix retenu : –');
  await ligne.locator('button').first().click();
  await expect(page.getByText('Prix de la décision non lu : négociation ancienne.')).toBeVisible();
  await photo(page, 'N26-ancien-refus');
});

test('N27-negociations-terminees : cadre replié, puis article, prix obtenu, dates, note, somme et date de fin déjà notées ; « Changer le prix » rouvre la même fenêtre et renvoie les anciennes valeurs', async ({ page }) => {
  await poserBase(page, FINIES());
  await ouvrir(page);
  await expect(terminees(page).locator('summary')).toHaveText('Négociations terminées (2)');
  await expect(terminee(page, 'd-cim')).toBeHidden();
  await deplier(page);
  const c = terminee(page, 'd-cim');
  await expect(c).toContainText('Ciment 35 kg');
  await expect(c.locator('[data-role="prix-retenu"]')).toContainText(/Négocié à 95,00\s€ \/ palette/);
  await expect(c.locator('[data-role="terminee-faits"]')).toContainText(/contacté le 10\/11\/2026 · résultat noté le 18\/11\/2026 · somme remboursée 50,00\s€ · accord valable jusqu’au 31\/03\/2027/);
  await expect(c.locator('[data-role="terminee-note"]')).toHaveText('Note : Accord par téléphone');
  await photo(page, 'N27-terminees');
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await photo(page, `N16-terminees-${theme}`);
  }
  await c.locator('[data-action="changer-resultat"]').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('95,00');
  await f.locator('[data-champ="prix-convenu"]').fill('94');
  await f.getByRole('button', { name: /Enregistrer/ }).click();
  await expect.poll(() => actions(page)).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'd-cim', resultat: 'obtenu', prix_obtenu: 94, somme_remboursee: 50, date_fin: '2027-03-31', note: 'Accord par téléphone' } }]);
});

test('N27-vide : « Aucune négociation terminée chez ce fournisseur. »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await deplier(page);
  await expect(terminees(page).locator('[data-role="terminees-vide"]')).toHaveText('Aucune négociation terminée chez ce fournisseur.');
});
