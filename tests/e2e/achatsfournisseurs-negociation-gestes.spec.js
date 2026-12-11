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

/** `window.__mode` : discussions ('panne' | 'absente'), suivi ('absente'), refus ({ code, message } : la porte refuse), refusPar ({ 'action:decision': refus }). Les écritures mettent le jeu à jour comme la base. */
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
          const refus = window.__mode.refusPar?.[`${action}:${corps.decision_id}`];
          if (refus) return rep(refus.statut ?? 409, refus);
          const dd = etat.discussions.find((x) => x.decision_id === corps.decision_id);
          const n = etat.negociations.find((x) => x.decision_id === corps.decision_id);
          if (action === 'noter_contact_decision' && dd && !dd.contacte_le) Object.assign(dd, { etat: 'en_discussion', contacte_le: new Date().toISOString() });
          if (action === 'noter_suivi_decision') etat.suivis = [...etat.suivis.filter((x) => x.decision_id !== corps.decision_id), { decision_id: corps.decision_id, article_fournisseur_id: dd.article_fournisseur_id, facture_origine_id: dd.facture_origine_id, note_suivi: corps.note, note_suivi_le: new Date().toISOString(), note_suivi_par: 'gestion@exemple.fr' }];
          if (action === 'noter_resultat_decision') { Object.assign(n, { etat: 'negociee', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, saisi_le: new Date().toISOString(), economies_an: window.__mode.eco ?? 400, economies_an_moyen: 200 }); Object.assign(dd, { etat: 'accord', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu }); }
          return rep(200, { ok: true });
        }
        const vue = u.pathname.replace('/rest/v1/', '');
        // Plusieurs lectures peuvent attendre (le cadre et le chiffre du menu, 07/12/2026) : __liberer les relâche toutes.
        if (window.__mode.retenir && vue === 'v_negociations') await new Promise((ok) => { (window.__retenues ??= []).push(ok); window.__liberer = () => window.__retenues.splice(0).forEach((f) => f()); });
        if (vue === 'v_negociations') return liste(filtrer(etat.negociations, u, 'fournisseur_id'));
        if (vue === 'v_discussions') return selon(window.__mode.discussions) ?? liste(filtrer(etat.discussions, u, 'article_fournisseur_id'));
        if (vue === 'v_discussions_suivi') return selon(window.__mode.suivi) ?? liste(filtrer(etat.suivis, u, 'article_fournisseur_id'));
        if (vue === 'v_hausses_etat' && v[vue]) return liste(v[vue]);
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
/** « Noter un suivi » ouvre le champ et « Enregistrer la note » de la carte (dessin « une carte par article », 09/12/2026) ; rend le champ. */
async function ouvrirSuivi(page, decision) {
  const champ = suivi(page, decision).locator('[data-champ="suivi"]');
  if (!(await champ.isVisible())) await bouton(page, decision, 'ouvrir-suivi').click();
  return champ;
}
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

test('N11-fiche : chaque article montre sa pastille « À négocier » ou « En négociation · contacté le jj/mm », sa dernière note et sa ligne d’origine ; les chiffres d’avant restent', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(cadre(page).locator('[data-role="ligne-negociation"]')).toHaveCount(2);
  await expect(cadre(page).locator('[data-role="ligne-negociation"]').first().locator('[data-role="dernier-prix"]')).toContainText(/108,00\s*€/);
  await expect(suivi(page, 'd-par').locator('[data-role="pastille-etat"]')).toHaveText('À négocier');
  await expect(suivi(page, 'd-sab').locator('[data-role="etat-negociation"]')).toHaveText('En négociation');
  await expect(suivi(page, 'd-sab').locator('[data-role="contacte-le"]')).toHaveText('contacté le 04/12');
  await expect(suivi(page, 'd-sab').locator('[data-role="note-suivi"]')).toHaveText('Note : Rappeler jeudi');
  await expect(suivi(page, 'd-par').locator('[data-role="origine"]')).toHaveText(/Facture n° FA-1042 du 20\/11 · facturé 100,00\s*€ · référence 95,00\s*€ · Ouvrir la facture/);
  await expect(suivi(page, 'd-par').locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fac-1$/);
  await expect(suivi(page, 'd-sab').locator('[data-role="ouvrir-facture"]')).toHaveCount(0);
  // PR 2b : plus de « Contacter » par article, un seul bouton groupé.
  await expect(cadre(page).locator('[data-action="contacter-fournisseur"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-action="contacter-groupe"]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await capturer(page, 'N11-fiche-deux-negociations');
});

test('N13-resultat : « Noter le résultat » (fenêtre commune) appelle noter_resultat_decision ; l’article quitte les négociations ouvertes et rejoint les économies', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await bouton(page, 'd-sab', 'noter-resultat').click();
  const fenetre = page.locator('.dialogue-resultat');
  await fenetre.locator('[data-champ="prix-convenu"]').fill('100');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DOSSIER}N13-resultat.png`, animations: 'disabled' });
  await fenetre.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(1);
  await expect(cadre(page).locator('[data-role="negociations-terminees"]')).toHaveAttribute('open', ''); // ouvert tout seul après le résultat
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toBeVisible();
  expect(await actions(page)).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'd-sab', resultat: 'obtenu', prix_obtenu: 100, note: 'Rappeler jeudi' } }]);
});

test('N13-note : « Noter un suivi » appelle noter_suivi_decision ; la ligne garde son état et la note s’affiche', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await ouvrirSuivi(page, 'd-par');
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
  await (await ouvrirSuivi(page, 'd-par')).fill('Devis demandé');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(page.getByText('Un résultat est déjà noté.')).toBeVisible();
  await expect(suivi(page, 'd-par').locator('[data-champ="suivi"]')).toHaveValue('Devis demandé');
});

test('N13-frappe : un texte tapé pendant l’envoi d’une note n’est pas effacé au succès', async ({ page }) => {
  await poserBase(page, jeu(), { lent: true });
  await ouvrir(page);
  const champ = await ouvrirSuivi(page, 'd-par');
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
  await (await ouvrirSuivi(page, 'd-sab')).fill('Brouillon sable');
  await (await ouvrirSuivi(page, 'd-par')).fill('Note parpaing');
  await bouton(page, 'd-par', 'enregistrer-suivi').click();
  await expect(suivi(page, 'd-par').locator('[data-role="note-suivi"]')).toHaveText('Note : Note parpaing');
  await expect(suivi(page, 'd-sab').locator('[data-role="note-suivi"]')).toHaveText('Note : Rappeler jeudi');
  await expect(suivi(page, 'd-sab').locator('[data-champ="suivi"]')).toHaveValue('Brouillon sable');
  expect((await actions(page)).map((a) => a.corps.decision_id)).toEqual(['d-par']);
  await capturer(page, 'N14-plusieurs');
});

/** Un geste (la note) dans l'hôte ouvert : la porte est appelée et la note s'affiche. */
async function unGeste(page) {
  await (await ouvrirSuivi(page, 'd-par')).fill('Depuis cet hôte');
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
  for (const action of ['noter-resultat', 'enregistrer-suivi']) await expect(bouton(page, 'd-par', action)).toBeDisabled();
  await expect(cadre(page).locator('[data-action="contacter-groupe"]')).toBeDisabled();
  await expect(cadre(page).locator('[data-role="raison-contact"]')).toHaveText('L’état de cette négociation n’a pas pu être lu : les boutons reviennent quand la lecture marche.');
  await etat.locator('button[data-role="info"]').hover();
  await capturer(page, 'N18-manquants');
});

test('N18-pas-installe : base sans 052 : le ⓘ ne parle d’aucun bouton absent de la fiche', async ({ page }) => {
  await poserBase(page, jeu(), { discussions: 'absente' });
  await ouvrir(page);
  await expect(suivi(page, 'd-par').locator('[data-role="etat-negociation"] [role="tooltip"]')).toHaveText('Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison.');
  await expect(cadre(page).locator('[data-action="contacter-groupe"]')).toBeDisabled();
});

test('N18-sans-date-ni-note : « contacté le – ⓘ » sans date ; base sans 053 : aucune note inventée ; sans facture d’origine : « – ⓘ »', async ({ page }) => {
  const d = jeu();
  d.discussions[1].contacte_le = null;
  await poserBase(page, d, { suivi: 'absente' });
  await ouvrir(page);
  await expect(suivi(page, 'd-sab').locator('[data-role="contacte-le"] [role="tooltip"]')).toHaveText('Date du contact non lue : la négociation est marquée contactée sans date.');
  await expect(cadre(page).locator('[data-role="note-suivi"]')).toHaveCount(0);
  await expect(suivi(page, 'd-sab').locator('[data-role="origine"] [role="tooltip"]').first()).toHaveText('Article décidé sans facture d’origine : pas de prix facturé ni de prix de référence à montrer.');
  await expect(bouton(page, 'd-sab', 'noter-resultat')).toBeEnabled();
  await capturer(page, 'N18-sans-date-ni-note');
});

// ------------------------------------------------------------------ PR 2b : « Contacter le fournisseur » groupé et « Préparer l'appel »
const groupe = (page, action) => cadre(page).locator(`[data-action="${action}"]`);
const encart = (page, type = 'contact') => cadre(page).locator(`[data-role="encart-${type}"]`);
const bilan = (page) => cadre(page).locator('[data-role="bilan-contact"]');
const capturerEncart = async (page, nom, type = 'contact') => {
  await encart(page, type).evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
};
async function ouvrirFiche(page) {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; });
  await connecter(page, undefined, { route: 'achatsfournisseurs/liste' });
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: NOM }).click();
}
/** Quatre négociations ouvertes : trois « À négocier », une « En négociation » (le sable). */
function jeuQuatre() {
  const d = jeu();
  for (const [id, art, designation] of [['d-cim', 'art-cim', 'Ciment 35 kg'], ['d-tre', 'art-tre', 'Treillis soudé']]) {
    d.negociations.push(neg({ decision_id: id, article_fournisseur_id: art, designation }));
    d.discussions.push(disc({ decision_id: id, article_fournisseur_id: art }));
  }
  return d;
}

test('N23-contacter-groupe-succes : un encart avec le texte de tous les articles et « Copier » ; « C’est fait » appelle la porte une fois par article ; la note facultative est recopiée sur chacun', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  const zone = encart(page).locator('[data-role="texte-contact"]');
  await expect(zone).toHaveValue(/FA-1042[\s\S]*Sable 0\/4[\s\S]*Pouvons-nous en parler/);
  await expect(encart(page).locator('[data-role="articles-contactes"] li[data-decision="d-sab"]')).toContainText('Déjà contacté le 04/12');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  const copier = await encart(page).locator('[data-action="copier-texte"]').boundingBox();
  const bloc = await encart(page).boundingBox();
  expect(bloc.x + bloc.width - (copier.x + copier.width)).toBeLessThan(40);
  await capturerEncart(page, 'N23-contacter-groupe');
  await encart(page).locator('[data-action="contact-fait"]').click();
  await expect(bilan(page)).toHaveText('2 sur 2 enregistrés.');
  for (const d of ['d-par', 'd-sab']) await expect(suivi(page, d).locator('[data-role="pastille-etat"]')).toHaveText('En négociation');
  await encart(page).locator('[data-champ="note-globale"]').fill('Rappeler mardi');
  await capturerEncart(page, 'N23-note-globale');
  await encart(page).locator('[data-action="enregistrer-note-globale"]').click();
  await expect(encart(page)).toHaveCount(0);
  for (const d of ['d-par', 'd-sab']) await expect(suivi(page, d).locator('[data-role="note-suivi"]')).toHaveText('Note : Rappeler mardi');
  expect(await actions(page)).toEqual([
    { action: 'noter_contact_decision', corps: { decision_id: 'd-par' } }, { action: 'noter_contact_decision', corps: { decision_id: 'd-sab' } },
    { action: 'noter_suivi_decision', corps: { decision_id: 'd-par', note: 'Rappeler mardi' } }, { action: 'noter_suivi_decision', corps: { decision_id: 'd-sab', note: 'Rappeler mardi' } },
  ]);
});

test('N23-annuler : « Annuler » ferme l’encart sans aucune écriture', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await encart(page).locator('[data-action="annuler-contact"]').click();
  await expect(encart(page)).toHaveCount(0);
  expect(await actions(page)).toEqual([]);
});

for (const [code, raison] of [['pas_a_negocier', 'Cet article n’est plus à négocier.'], ['resultat_deja_note', 'Un résultat est déjà noté.'], ['decision_changee', 'La décision a changé : actualise la page.']]) {
  test(`N24-contacter-groupe-echec-partiel (${code}) : « 3 sur 4 enregistrés, 1 refusé » ; l’article refusé garde son état, les autres passent « En négociation »`, async ({ page }) => {
    await poserBase(page, jeuQuatre(), { refusPar: { 'noter_contact_decision:d-cim': { code, message: raison } } });
    await ouvrirFiche(page);
    await groupe(page, 'contacter-groupe').click();
    await encart(page).locator('[data-action="contact-fait"]').click();
    await expect(bilan(page)).toHaveText(`3 sur 4 enregistrés, 1 refusé : Ciment 35 kg : ${raison}`);
    await expect(suivi(page, 'd-cim').locator('[data-role="pastille-etat"]')).toHaveText('À négocier');
    for (const d of ['d-par', 'd-sab', 'd-tre']) await expect(suivi(page, d).locator('[data-role="pastille-etat"]')).toHaveText('En négociation');
    expect((await actions(page)).length).toBe(4);
    if (code === 'pas_a_negocier') await capturerEncart(page, 'N24-echec-partiel');
    // La note ne part que vers les articles réellement contactés.
    await encart(page).locator('[data-champ="note-globale"]').fill('Vu au téléphone');
    await encart(page).locator('[data-action="enregistrer-note-globale"]').click();
    await expect(encart(page)).toHaveCount(0);
    expect((await actions(page)).slice(4).map((a) => a.corps.decision_id).sort()).toEqual(['d-par', 'd-sab', 'd-tre']);
  });
}

test('N24-pas-installe : la porte absente : « 0 sur 2 », le message existant, le texte reste', async ({ page }) => {
  const refus = { statut: 503, code: 'pas_installe', message: 'non installé' };
  await poserBase(page, jeu(), { refusPar: { 'noter_contact_decision:d-par': refus, 'noter_contact_decision:d-sab': refus } });
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await encart(page).locator('[data-action="contact-fait"]').click();
  await expect(bilan(page)).toContainText('0 sur 2 enregistré, 2 refusés : Parpaing creux 20 : Ce geste n’est pas encore installé');
  await expect(encart(page).locator('[data-role="texte-contact"]')).toHaveValue(/FA-1042/);
});

test('N24-note-refusee : la note refusée sur un article est dite, la saisie est gardée et seul cet article est réessayé', async ({ page }) => {
  await poserBase(page, jeu(), { refusPar: { 'noter_suivi_decision:d-sab': { code: 'resultat_deja_note', message: 'Un résultat est déjà noté.' } } });
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await encart(page).locator('[data-action="contact-fait"]').click();
  await encart(page).locator('[data-champ="note-globale"]').fill('Rappeler mardi');
  await encart(page).locator('[data-action="enregistrer-note-globale"]').click();
  await expect(bilan(page)).toHaveText('1 sur 2 note enregistrée, 1 refusé : Sable 0/4 : Un résultat est déjà noté.');
  await expect(encart(page).locator('[data-champ="note-globale"]')).toHaveValue('Rappeler mardi');
  await encart(page).locator('[data-action="enregistrer-note-globale"]').click();
  await expect.poll(async () => (await actions(page)).filter((a) => a.action === 'noter_suivi_decision').map((a) => a.corps.decision_id)).toEqual(['d-par', 'd-sab', 'd-sab']);
});

const refuserCopie = (page) => page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refus')) } }); });
const toutSelectionne = (champ) => champ.evaluate((z) => z.value.length > 0 && z.selectionStart === 0 && z.selectionEnd === z.value.length);

test('N25-preparer-appel : la fiche d’appel s’ouvre sous les boutons avec les chiffres du cadre, sans aucune écriture ; copie refusée : le texte est sélectionné', async ({ page }) => {
  await refuserCopie(page);
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'preparer-appel').click();
  const fiche = encart(page, 'appel');
  await expect(fiche.locator('[data-role="appel-article"]')).toHaveCount(2);
  await expect(fiche.locator('[data-role="appel-article"][data-decision="d-par"]')).toContainText(/Dernier prix : 108,00\s*€/);
  await capturerEncart(page, 'N25-appel', 'appel');
  await fiche.locator('[data-action="copier-texte"]').click();
  await expect(fiche.locator('[data-role="copie-impossible"]')).toHaveText('Copie impossible ici : copie le texte sélectionné avec Cmd+C.');
  const zone = fiche.locator('[data-role="texte-appel"]');
  await expect(zone).toBeVisible();
  expect(await toutSelectionne(zone)).toBe(true);
  await expect(zone).toHaveValue(/Parpaing creux 20/);
  await fiche.locator('[data-action="fermer-encart"]').click();
  await expect(fiche).toHaveCount(0);
  expect(await actions(page)).toEqual([]);
});

test('N25-copie-contact : copie refusée dans l’encart de contact : le texte est sélectionné, avec la phrase', async ({ page }) => {
  await refuserCopie(page);
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await encart(page).locator('[data-action="copier-texte"]').click();
  await expect(encart(page).locator('[data-role="copie-impossible"]')).toHaveText('Copie impossible ici : copie le texte sélectionné avec Cmd+C.');
  expect(await toutSelectionne(encart(page).locator('[data-role="texte-contact"]'))).toBe(true);
  await capturerEncart(page, 'N25-copie-refusee');
});

test('N25-aucun-article : sans article marqué, les deux boutons sont grisés avec leur raison', async ({ page }) => {
  // Une hausse reste à décider : le cadre garde ses boutons (sans rien du tout, il ne dit qu'une phrase, critère F21).
  await poserBase(page, jeu({ negociations: [], discussions: [], suivis: [] }), {}, {
    v_hausses_a_traiter: [{ article_fournisseur_id: 'art-h' }], v_hausses_etat: [{ article_fournisseur_id: 'art-h', nb_dates: 2, prix_premier: 10, prix_dernier: 12, a_traiter: true }], articles_fournisseur: [{ id: 'art-h', fournisseur_id: 'f-a' }],
  });
  await ouvrirFiche(page);
  await expect(groupe(page, 'contacter-groupe')).toBeVisible();
  for (const a of ['contacter-groupe', 'preparer-appel']) {
    await expect(groupe(page, a)).toBeDisabled();
    await expect(groupe(page, a)).toHaveAttribute('title', 'Aucun article en négociation chez ce fournisseur.');
  }
  await expect(cadre(page).locator('[data-role="negociation-vide"]')).toHaveText('Aucun article en négociation chez ce fournisseur.');
  await expect(cadre(page).locator('[data-role="a-decider"]')).toContainText('1 hausse est à décider chez ce fournisseur.');
  await capturer(page, 'N25-aucun-article');
});

test('N23-curseur : la relecture du cadre après « C’est fait » ne fait pas sortir le curseur de la note ; aucune frappe n’est perdue', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await expect(encart(page).locator('[data-role="texte-contact"]')).toBeVisible();
  await page.evaluate(() => { window.__mode.retenir = true; });
  await encart(page).locator('[data-action="contact-fait"]').click();
  const champ = encart(page).locator('[data-champ="note-globale"]');
  await champ.click();
  await page.keyboard.type('Rappeler');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => window.__liberer);
  await page.evaluate(() => { window.__mode.retenir = false; window.__liberer(); });
  await expect(suivi(page, 'd-par').locator('[data-role="pastille-etat"]')).toHaveText('En négociation');
  await expect(champ).toBeFocused();
  await page.keyboard.type('X');
  await expect(champ).toHaveValue('RappeleXr');
});

test('N25-fiche-interne : la fiche d’appel dit qu’elle ne s’envoie pas, à l’écran et en tête du texte copié ; la sélection survit à un redessin', async ({ page }) => {
  await refuserCopie(page);
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'preparer-appel').click();
  const fiche = encart(page, 'appel');
  await expect(fiche.locator('[data-role="fiche-interne"]')).toContainText('Fiche interne, à ne pas envoyer au fournisseur');
  await fiche.locator('[data-action="copier-texte"]').click();
  const zone = fiche.locator('[data-role="texte-appel"]');
  await expect(zone).toHaveValue(/^Fiche interne, à ne pas envoyer au fournisseur\n/);
  await expect(zone).toBeFocused();
  await page.evaluate(() => { const e = document.querySelector('[data-role="contact-groupe"]'); e.parentNode.insertBefore(e, e.nextSibling); });
  await expect(zone).toBeFocused();
  expect(await toutSelectionne(zone)).toBe(true);
});

for (const theme of ['sombre', 'clair']) {
  test(`N16-encart-${theme} : l’encart de contact est lisible en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await groupe(page, 'contacter-groupe').click();
    await expect(encart(page).locator('[data-role="texte-contact"]')).toBeVisible();
    await capturerEncart(page, `N16-encart-${theme}`);
  });
}

// ------------------------------------------------------------------ Une case par article dans l'encart de contact
const caseArticle = (page, d) => encart(page).locator(`li[data-decision="${d}"] [data-role="case-article"]`);
const texteContactZone = (page) => encart(page).locator('[data-role="texte-contact"]');
/** L'encart seul, à 700 px de large au plus. */
const photoEncart = async (page, nom) => {
  await encart(page).evaluate((e) => { e.style.maxWidth = '700px'; e.scrollIntoView({ block: 'center' }); });
  await page.waitForTimeout(400);
  await encart(page).screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });
};
async function ouvrirCases(page) {
  await poserBase(page);
  await ouvrir(page);
  await groupe(page, 'contacter-groupe').click();
  await expect(texteContactZone(page)).toBeVisible();
}

test('1-cases : chaque article a sa case, toutes cochées à l’ouverture ; agence et « Déjà contacté le » restent', async ({ page }) => {
  await ouvrirCases(page);
  await expect(encart(page).locator('[data-role="case-article"]')).toHaveCount(2);
  for (const d of ['d-par', 'd-sab']) await expect(caseArticle(page, d)).toBeChecked();
  await expect(encart(page).locator('li[data-decision="d-sab"]')).toContainText(/agence : [\s\S]*Déjà contacté le 04\/12/);
  await photoEncart(page, 'cases-1-toutes-cochees');
});

test('2-texte : le texte suit les cases cochées ; une retouche à la main est remplacée', async ({ page }) => {
  await ouvrirCases(page);
  await texteContactZone(page).fill('Texte retouché');
  await caseArticle(page, 'd-sab').uncheck();
  await expect(texteContactZone(page)).toHaveValue(/Parpaing creux 20/);
  await expect(texteContactZone(page)).not.toHaveValue(/Sable|Texte retouché/);
  await photoEncart(page, 'cases-2-un-article');
  await caseArticle(page, 'd-sab').check();
  await expect(texteContactZone(page)).toHaveValue(/Parpaing creux 20[\s\S]*Sable 0\/4/);
});

test('3-fait : « C’est fait » dit le nombre et n’enregistre que les articles cochés, note comprise', async ({ page }) => {
  await ouvrirCases(page);
  const fait = encart(page).locator('[data-action="contact-fait"]');
  await expect(fait).toHaveText(/C’est fait, je l’ai contacté \(2 articles\)$/);
  await caseArticle(page, 'd-sab').uncheck();
  await expect(fait).toHaveText(/C’est fait, je l’ai contacté \(1 article\)$/);
  await photoEncart(page, 'cases-3-nombre');
  await fait.click();
  await expect(bilan(page)).toHaveText('1 sur 1 enregistré.');
  await encart(page).locator('[data-champ="note-globale"]').fill('Rappeler mardi');
  await encart(page).locator('[data-action="enregistrer-note-globale"]').click();
  await expect(encart(page)).toHaveCount(0);
  expect(await actions(page)).toEqual([{ action: 'noter_contact_decision', corps: { decision_id: 'd-par' } }, { action: 'noter_suivi_decision', corps: { decision_id: 'd-par', note: 'Rappeler mardi' } }]);
});

test('4-aucune-case : « Copier » et « C’est fait » sont inactifs, le texte est vide', async ({ page }) => {
  await ouvrirCases(page);
  for (const d of ['d-par', 'd-sab']) await caseArticle(page, d).uncheck();
  for (const a of ['copier-texte', 'contact-fait']) await expect(encart(page).locator(`[data-action="${a}"]`)).toBeDisabled();
  await expect(texteContactZone(page)).toHaveValue('');
  await expect(encart(page).locator('[data-action="annuler-contact"]')).toBeEnabled();
  await photoEncart(page, 'cases-4-aucune');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await caseArticle(page, 'd-par').check();
  for (const a of ['copier-texte', 'contact-fait']) await expect(encart(page).locator(`[data-action="${a}"]`)).toBeEnabled();
  await photoEncart(page, 'cases-4-clair');
});

test('5-appel : « Préparer l’appel » reprend tous les articles, même après avoir décoché', async ({ page }) => {
  await ouvrirCases(page);
  await caseArticle(page, 'd-sab').uncheck();
  await encart(page).locator('[data-action="annuler-contact"]').click();
  await groupe(page, 'preparer-appel').click();
  await expect(encart(page, 'appel').locator('[data-role="appel-article"]')).toHaveCount(2);
  await expect(encart(page, 'appel').locator('[data-role="case-article"]')).toHaveCount(0);
  await encart(page, 'appel').evaluate((e) => { e.style.maxWidth = '700px'; });
  await encart(page, 'appel').screenshot({ path: `${DOSSIER}cases-5-appel.png`, animations: 'disabled' });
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
  await expect(terminees(page)).toBeVisible();
  if ((await terminees(page).getAttribute('open')) === null) await terminees(page).locator('> summary').click(); // déjà ouvert après un résultat noté
  await terminees(page).scrollIntoViewIfNeeded();
}
const photo = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

for (const cas of [
  { nom: 'prix-plus-bas', saisie: '3,90', attendu: /Négocié à 3,90\s€ \/ kg \(−0,44\s€ par kg, environ 880\s€ sur un an\)/ },
  { nom: 'prix-inchange', saisie: null, attendu: /Prix retenu : 4,34\s€ \/ kg/ },
]) {
  test(`N26-noter-resultat-prix (${cas.nom}) : une seule question, pré-remplie avec le prix actuel ; « Terminé » et la bonne phrase`, async ({ page }) => {
    await poserBase(page, ARTICLE_KG(), { eco: 880 });
    await ouvrir(page);
    await bouton(page, 'd-sab', 'noter-resultat').click();
    const f = page.locator('.dialogue-resultat');
    await expect(f).toContainText('À quel prix la négociation a-t-elle abouti ?');
    await expect(f.locator('input[type="radio"], input[type="date"], [data-champ="somme-remboursee"]')).toHaveCount(0);
    await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('4,34');
    if (cas.saisie) await f.locator('[data-champ="prix-convenu"]').fill(cas.saisie);
    await photo(page, `N26-${cas.nom}-fenetre`);
    await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
    await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(1);
    await deplier(page);
    await expect(terminee(page, 'd-sab').locator('[data-role="pastille-terminee"]')).toHaveText('Terminé');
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
  await expect(terminees(page).locator('> summary')).toHaveText('Négociations terminées (2)');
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
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect.poll(() => actions(page)).toEqual([{ action: 'noter_resultat_decision', corps: { decision_id: 'd-cim', resultat: 'obtenu', prix_obtenu: 94, somme_remboursee: 50, date_fin: '2027-03-31', note: 'Accord par téléphone' } }]);
});

test('N27-vide : « Aucune négociation terminée chez ce fournisseur. »', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(cadre(page).locator('[data-role="terminees-vide"]')).toHaveText('Aucune négociation terminée chez ce fournisseur.');
  await expect(terminees(page)).toHaveCount(0);
});

// ------------------------------------------------------------------ Corrections après relecture (PR 2c)
test('N26-correction sans détail lu (v_discussions en panne) : « Changer le prix » n’est pas proposé, « – ⓘ » dit pourquoi, rien n’est effacé', async ({ page }) => {
  await poserBase(page, FINIES(), { discussions: 'panne' });
  await ouvrir(page);
  await deplier(page);
  await expect(terminees(page).locator('[data-action="changer-resultat"]')).toHaveCount(0);
  await expect(terminee(page, 'd-cim').locator('[data-role="correction-impossible"]')).toContainText('Changer le prix : –');
  await expect(terminee(page, 'd-cim').locator('[data-role="correction-impossible"] [role="tooltip"]')).toContainText('la somme remboursée serait effacée');
});

for (const cas of [{ prix: 4.5, attendu: '4,50' }, { prix: 0.0042, attendu: '0,0042' }]) {
  test(`N26-prefill : la case reprend le dernier prix PAYÉ (${cas.attendu}), pas celui de la décision, sans l’arrondir`, async ({ page }) => {
    await poserBase(page, ARTICLE_KG(), {}, { v_hausses_etat: [{ article_fournisseur_id: 'art-sab', prix_dernier: cas.prix, date_dernier: '2026-12-03' }] });
    await ouvrir(page);
    await bouton(page, 'd-sab', 'noter-resultat').click();
    const f = page.locator('.dialogue-resultat');
    await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue(cas.attendu);
    await expect(f.locator('[data-role="resultat-prix-avant"]')).toContainText(`Dernier prix : ${cas.attendu}`);
  });
}

test('N26-prefill sans aucun prix : case vide et « Clore la négociation » inactif jusqu’à la saisie', async ({ page }) => {
  const d = ARTICLE_KG({ prix_avant: null });
  d.discussions[1].prix_decision = null;
  d.discussions[1].prix_reference_garde = 3;
  await poserBase(page, d);
  await ouvrir(page);
  await bouton(page, 'd-sab', 'noter-resultat').click();
  const f = page.locator('.dialogue-resultat');
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('');
  await expect(f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ })).toBeDisabled();
  await f.locator('[data-champ="prix-convenu"]').fill('3,9');
  await expect(f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ })).toBeEnabled();
});

test('N27-dernier-resultat : après le dernier résultat noté, le cadre reste ouvert, dit « aucune en cours · 1 terminée » et le tiroir des terminées est ouvert', async ({ page }) => {
  const d = jeu();
  await poserBase(page, jeu({ negociations: [d.negociations[1]], discussions: [d.discussions[1]] }));
  await ouvrirFiche(page);
  await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(1);
  await bouton(page, 'd-sab', 'noter-resultat').click();
  const f = page.locator('.dialogue-resultat');
  await f.locator('[data-champ="prix-convenu"]').fill('100');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(cadre(page).locator('[data-role="ligne-suivi"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="bloc-resume"]')).toContainText('aucune en cours · 1 terminée');
  await expect(cadre(page)).toHaveAttribute('data-ouvert', '1');
  await expect(cadre(page).locator('[data-role="negociations-terminees"]')).toHaveAttribute('open', '');
  await expect(cadre(page).locator('[data-role="negociation-terminee"]')).toBeVisible();
  await capturer(page, 'N27-dernier-resultat');
});

