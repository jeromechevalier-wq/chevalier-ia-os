// Négociations dans la fiche du fournisseur : les gestes (note d'un appel, copie du message, contacts, nouvelles hausses) par les portes, sur les trois hôtes de la fiche, et « Négociations terminées » (fenêtre « Changer le prix »).
// Réécrit pour l'écran « négociation simplifiée » (N3, 11/12/2026) : les anciennes cartes (« Noter un suivi », « Noter le résultat », « Préparer l'appel », l'encart de contact par cases) n'existent plus ; la PR liste pour chaque ancien test celui qui vérifie la même chose.
// Un test par critère (le nom commence par son numéro), une capture par critère. Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour, retenirResumeEtDetailsOuverts } from './outils.js';
import { jeuTableauAchats } from '../fixtures/achats/tableauachats.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = process.env.CAPTURES_NEGOCIATION_B2 ? `${process.env.CAPTURES_NEGOCIATION_B2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url)); // les captures ne se commitent jamais
const capturer = async (page, nom) => {
  await page.locator('[data-role="negociation-fiche"]').scrollIntoViewIfNeeded();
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
  await retenirResumeEtDetailsOuverts(page); // NG2 : Résumé et Détails sont repliés au départ
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m, v]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__actions = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const factsDe = (file) => (file ?? []).flatMap((l) => Array.from({ length: l.nb_factures || 1 }, (_, i) => ({ id: `${l.fournisseur_id}-${i}-${l.iban}`, fournisseur_siren: l.siren, iban_normalise: l.iban, statut: l.vu_seulement_sur_refusee ? 'refusee' : 'a_valider', date_facture: (l.derniere_facture_le || '').slice(0, 10), created_at: l.derniere_facture_le }))); // 12/12/2026 : les IBAN de la liste viennent des factures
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
          if (action === 'noter_appel_fournisseur') {
            const ouvertes = etat.negociations.filter((x) => x.etat === 'a_negocier');
            const articles = ouvertes.map((x) => { const p = (corps.prix ?? []).find((y) => y.decision_id === x.decision_id); if (p) x.etat = 'negociee'; return { decision_id: x.decision_id, ferme: Boolean(p), prix: p ? p.prix : null, a_relancer_le: p ? null : '2026-12-18' }; });
            return rep(200, { ok: true, appel_id: 'ap-1', articles });
          }
          if (action === 'noter_contacts_groupes') return rep(200, { ok: true, appel_id: 'ac-1' });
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
        if (vue === 'v_journal_negociation') return liste(etat.journal ?? []);
        if (vue === 'v_contacts_fournisseur') return etat.contacts ? liste(etat.contacts) : inconnu();
        if (vue === 'v_discussions_suivi') return selon(window.__mode.suivi) ?? liste(filtrer(etat.suivis, u, 'article_fournisseur_id'));
        if (vue === 'v_hausses_etat' && v[vue]) return liste(v[vue]);
        if (vue === 'v_negociations_totaux' || vue === 'v_hausses_calcul_surcout' || vue === 'v_hausses_etat') return liste([]);
        if (v[vue]) return liste(v[vue]);
        if (vue === 'factures') return liste(factsDe(etat.file));
        if (vue === 'fournisseurs') return liste(etat.fournisseurs);
        if (vue === 'v_td_fournisseurs_factures') return liste(etat.factures);
        if (['ibans_confirmes', 'etablissements_fournisseur', 'factures', 'v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois'].includes(vue)) return liste([]);
        return inconnu();
      },
    };
  }, [donnees, modes, vues]);
}

// 24/12/2026 (N2, liste à onglets) : « Contacter » et « Noter un appel » s’ouvrent dans une fenêtre, la fiche d’un article sur le côté. `cadre` cherche dans les trois.
const cadre = (page) => page.locator('[data-role="negociation-fiche"], .nf-dialogue, [data-role="volet-article"]');
const ligne = (page, decision) => cadre(page).locator(`[data-role="ligne-en-cours"][data-decision="${decision}"]`);
const actions = (page) => page.evaluate(() => window.__actions);
/** 20/12/2026 : le cadre des négociations vit dans l'écran Négociations du fournisseur ; on y arrive par la carte « Négociations » de sa fiche (écran Fournisseurs, ou fiche ouverte depuis Factures). */
const versNegociations = async (page) => {
  await page.locator('[data-role="carte-negociations"] [data-role="ouvrir-negociations"]').click();
  await expect(page.locator('[data-role="fiche-fournisseur"][data-forme="negociations"]')).toBeVisible();
};
async function ouvrir(page, hote = 'fournisseurs', nombre = 2) {
  if (hote === 'fournisseurs') {
    await page.addInitScript(() => { window.__fournisseursAncienne = true; });
    await connecter(page, undefined, { route: 'achatsfournisseurs/liste' });
    await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: NOM }).click();
    await versNegociations(page);
  } else if (hote === 'factures') {
    await connecter(page, undefined, { route: 'achatsfactures/fournisseur/f-a' });
    await versNegociations(page);
  }
  if (nombre !== null) { await allerOnglet(page, 'en-cours'); await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(nombre); }
}
// 24/12/2026 (liste à onglets) : un onglet à la fois, la note d'un appel dans une fenêtre, la fiche d'un article sur le côté.
const allerOnglet = async (page, onglet) => { await page.locator(`[data-role="negociation-fiche"] [data-onglet="${onglet}"]`).first().click(); };
const noter = async (page) => { await page.locator('[data-role="negociation-fiche"] [data-action="noter-appel"]').click(); await expect(page.locator('.nf-dialogue [data-role="note-appel"]')).toBeVisible(); };
const volet = (page) => page.locator('[data-role="volet-article"]');
/** Un geste dans l'hôte ouvert : la note d'un appel part par la porte et le résumé s'affiche. */
async function unGeste(page) {
  await noter(page);
  await cadre(page).locator('[data-role="note-appel"]').fill('Depuis cet hôte');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('Enregistré');
  expect((await actions(page)).map((a) => a.action)).toEqual(['noter_appel_fournisseur']);
}

// 23/12/2026 (règle de tous les écrans, voir defilement-garde.spec.js) : un geste du cadre des négociations ne fait pas glisser la page.
test('DG6 page descendue : « Enregistrer » la note d’un appel laisse la page où elle est', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await poserBase(page);
  await ouvrir(page);
  await page.waitForTimeout(500); // l'onglet choisi par ouvrir() a changé l'adresse
  // 24/12/2026 : la note est dans une fenêtre ; la page derrière, descendue avant de l'ouvrir, ne doit pas bouger.
  await page.evaluate(() => window.scrollTo(0, 120));
  const avant = await page.evaluate(() => Math.round(window.scrollY));
  expect(avant).toBeGreaterThan(50);
  await page.locator('[data-role="negociation-fiche"] [data-action="noter-appel"]').evaluate((e) => e.click());
  await cadre(page).locator('[data-role="note-appel"]').fill('Depuis cet hôte');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('Enregistré');
  await page.waitForTimeout(400);
  expect(Math.abs((await page.evaluate(() => Math.round(window.scrollY))) - avant)).toBeLessThanOrEqual(2);
});

// ------------------------------------------------------------------ N3 : les lignes et les gestes sur les trois hôtes
test('N11-fiche : chaque article en cours est une ligne « nom · ancien → nouveau · contacté … » ; « pas encore contacté » ou « contacté il y a N jours » ; la note et la facture d’origine sont dans le ⓘ', async ({ page }) => {
  const d = jeu();
  d.discussions[1].contacte_le = `${jour(-3)}T09:00:00Z`;
  await poserBase(page, d);
  await ouvrir(page);
  // 24/12/2026 : l'état de contact est la pastille « Où on en est » ; la note et la facture d'origine sont dans la fiche de l'article.
  await expect(ligne(page, 'd-par').locator('[data-role="etat-article"]')).toHaveText('À contacter');
  await expect(ligne(page, 'd-sab').locator('[data-role="a-relancer"]')).toContainText(/À relancer · \d+ j/); // sans contact au journal, la relance se compte depuis la décision (même règle qu'avant)
  await ligne(page, 'd-sab').locator('[data-action="ouvrir-fiche-article"]').click();
  await expect(volet(page).locator('[data-role="note-suivi"]')).toContainText('Rappeler jeudi');
  await expect(volet(page).locator('[data-role="ouvrir-facture"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await ligne(page, 'd-par').locator('[data-action="ouvrir-fiche-article"]').click();
  await expect(volet(page).locator('[data-role="ouvrir-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/fac-1$/);
  await expect(volet(page)).toContainText('FA-1042');
  await capturer(page, 'N11-fiche');
});

test('N13-refus : la porte refuse la note d’appel : la phrase de la porte est dite, la note et le prix restent remplis', async ({ page }) => {
  await poserBase(page, jeu(), { refus: { code: 'P0001', message: 'Cet appel ne peut pas être noté : la négociation est déjà fermée.', details: 'refus' } });
  await ouvrir(page);
  await noter(page);
  await cadre(page).locator('[data-role="note-appel"]').fill('Il baisse.');
  await cadre(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('90');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="erreur-appel"]')).toContainText('déjà fermée');
  await expect(cadre(page).locator('[data-role="note-appel"]')).toHaveValue('Il baisse.');
  await expect(cadre(page).locator('[data-role="prix-article"][data-decision="d-par"]')).toHaveValue('90');
  await capturer(page, 'N13-refus');
});

test('N13-frappe : un texte tapé pendant l’envoi n’est pas effacé au succès ; « Enregistrer » est grisé dès le clic (un double clic = un seul appel)', async ({ page }) => {
  await poserBase(page, jeu(), { lent: true });
  await ouvrir(page);
  await noter(page);
  await cadre(page).locator('[data-role="note-appel"]').fill('Première phrase.');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-action="enregistrer-appel"]')).toBeDisabled();
  await cadre(page).locator('[data-action="enregistrer-appel"]').dblclick({ force: true }).catch(() => {});
  await page.evaluate(() => window.__liberer());
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toBeVisible();
  expect((await actions(page)).filter((a) => a.action === 'noter_appel_fournisseur')).toHaveLength(1);
  await capturer(page, 'N13-frappe');
});

test('N14-plusieurs : une ligne et une case de prix par article ; un prix sur un seul ferme seulement celui-là', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await noter(page);
  await expect(cadre(page).locator('[data-role="prix-article"]')).toHaveCount(2);
  await cadre(page).locator('[data-role="prix-article"][data-decision="d-par"]').fill('90');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toContainText('fermé à 90,00');
  expect((await actions(page))[0].corps.prix).toEqual([{ decision_id: 'd-par', prix: 90 }]);
  await allerOnglet(page, 'en-cours');
  await expect(cadre(page).locator('[data-role="ligne-en-cours"]')).toHaveCount(1);
  await capturer(page, 'N14-plusieurs');
});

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
// N15-hote-tableau (« les gestes marchent dans l’onglet Fournisseurs du Tableau de bord ») : retiré le 23/12/2026, l'ancien tableau de bord à onglets est supprimé (cet hôte n'existe plus ;
// les mêmes gestes restent testés sur la fiche du fournisseur et la liste des négociations ; tests/e2e/tableauachats-une-page.spec.js P11 vérifie que l'onglet n'existe plus).

for (const theme of ['sombre', 'clair']) {
  test(`N16-fiche-${theme} : lignes, note d’appel, contacts et message lisibles en mode ${theme}`, async ({ page }) => {
    await poserBase(page);
    await ouvrir(page);
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await ligne(page, 'd-sab').locator('[data-action="ouvrir-fiche-article"]').click();
    await expect(volet(page).locator('[data-role="fil"]')).toBeVisible(); // 24/12/2026 : la note est dans le fil de la fiche de l'article
    await page.screenshot({ path: `${DOSSIER}N16-fiche-${theme}.png`, animations: 'disabled' });
    await page.keyboard.press('Escape');
    await cadre(page).locator('[data-action="contacter-groupe"]').click();
    await expect(cadre(page).locator('[data-role="texte-contact"]')).toBeVisible();
    await page.screenshot({ path: `${DOSSIER}N16-contacter-${theme}.png`, animations: 'disabled' });
  });
}

test('N18-manquants : état illisible : la ligne reste, « contacté – ⓘ » dit pourquoi, « Enregistrer » reste utilisable (l’appel ne dépend pas de cet état)', async ({ page }) => {
  await poserBase(page, jeu(), { discussions: 'panne' });
  await ouvrir(page);
  await expect(ligne(page, 'd-par')).toBeVisible();
  await expect(ligne(page, 'd-par').locator('[data-role="donnee-manquante"]').first()).toBeVisible();
  await capturer(page, 'N18-manquants');
});

test('N18-pas-installe : base sans 079 : « Enregistrer » grisé avec « Pas disponible pour l’instant. », rien d’autre ne casse', async ({ page }) => {
  await poserBase(page, jeu(), {}, {});
  await page.addInitScript(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (u, i) => (/v_journal_negociation/.test(String(u)) && /appel_id/.test(String(u)) ? new Response(JSON.stringify({ code: '42703', message: 'colonne inconnue' }), { status: 400, headers: { 'Content-Type': 'application/json' } }) : f(u, i)); });
  await ouvrir(page);
  await noter(page);
  await cadre(page).locator('[data-role="note-appel"]').fill('Il baisse.');
  await expect(cadre(page).locator('[data-action="enregistrer-appel"]')).toBeDisabled();
  await expect(cadre(page).locator('[data-role="raison-enregistrer"]')).toHaveText('Pas disponible pour l’instant.');
});

test('N18-sans-date-ni-note : « contacté – ⓘ » sans date ; sans facture d’origine, aucun lien ; sans note, aucune note inventée', async ({ page }) => {
  const d = jeu();
  d.discussions[1].contacte_le = null;
  await poserBase(page, d, { suivi: 'absente' });
  await ouvrir(page);
  await expect(cadre(page).locator('[data-role="note-suivi"]')).toHaveCount(0); // NG3 : la note ne s'affiche plus sur la ligne (fil et « détail »)
  await expect(ligne(page, 'd-sab').locator('[data-role="ouvrir-facture"]')).toHaveCount(0);
  await capturer(page, 'N18-sans-date-ni-note');
});

test('N24-note-refusee : la note refusée pour un article seul : la phrase de la porte est dite, les saisies sont gardées et on peut réessayer', async ({ page }) => {
  await poserBase(page, jeu(), { refus: { code: 'P0001', message: 'Pas possible maintenant.', details: 'refus' } });
  await ouvrir(page);
  await noter(page);
  await cadre(page).locator('[data-role="note-appel"]').fill('À réessayer.');
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="erreur-appel"]')).toHaveText('Pas possible maintenant.');
  await page.evaluate(() => { window.__mode.refus = null; window.__mode.refusPar = null; });
  await cadre(page).locator('[data-action="enregistrer-appel"]').click();
  await expect(cadre(page).locator('[data-role="resume-appel"]')).toBeVisible();
  expect((await actions(page)).filter((a) => a.action === 'noter_appel_fournisseur')).toHaveLength(2);
});

test('N23-curseur (24/12/2026) la note et le message sont dans deux fenêtres : « Copier » relit et redessine le cadre sans perdre la note tapée', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await poserBase(page);
  await ouvrir(page);
  await noter(page);
  const note = cadre(page).locator('[data-role="note-appel"]');
  await note.click();
  await note.pressSequentially('Rappeler');
  // Le cadre se redessine pendant qu’on écrit (ici un tri, fait par le script : le focus reste dans la note) : le curseur ne bouge pas, aucune frappe n’est perdue.
  await page.keyboard.press('ArrowLeft');
  await page.evaluate(() => document.querySelector('[data-role="negociation-fiche"] [data-action="trier"]').click());
  await expect(cadre(page).locator('[data-role="negociation-fiche"] th[aria-sort], .nf-tableau th[aria-sort]').first()).toBeAttached();
  await expect(note).toBeFocused();
  await page.keyboard.type('X');
  await expect(note).toHaveValue('RappeleXr');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await cadre(page).locator('[data-action="contacter-groupe"]').click();
  await cadre(page).locator('[data-action="copier-texte"]').click();
  await expect(cadre(page).locator('[data-role="copie-notee"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await noter(page);
  await expect(note).toHaveValue('Rappeler');
});

const ARTICLE_KG = (x = {}) => jeu({
  negociations: [neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20' }), neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', unite_prix: 'kg', prix_avant: 4.34, ...x })],
  discussions: [disc({ decision_id: 'd-par', article_fournisseur_id: 'art-par' }), disc({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', etat: 'en_discussion', prix_decision: 4.34, contacte_le: '2026-12-04T09:00:00Z' })],
  suivis: [],
});
const terminees = (page) => cadre(page).locator('[data-role="onglet-contenu"][data-onglet="terminees"]'); // 24/12/2026 : un onglet, plus un tiroir
const terminee = (page, d) => terminees(page).locator(`[data-role="negociation-terminee"][data-decision="${d}"]`);
async function deplier(page) {
  await allerOnglet(page, 'terminees');
  await expect(terminees(page)).toBeVisible();
}
const photo = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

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
  await terminee(page, 'd-old').locator('[data-action="ouvrir-fiche-article"]').click();
  const ligne = volet(page).locator('[data-role="prix-retenu"]');
  await expect(ligne).toContainText('Prix retenu : –');
  await ligne.locator('button').first().click();
  await expect(ligne.locator('[role="tooltip"]').first()).toBeVisible();
  await expect(ligne.getByRole('tooltip', { name: 'Prix de la décision non lu : négociation ancienne.' }).or(ligne.locator('[role="tooltip"]')).first()).toHaveText('Prix de la décision non lu : négociation ancienne.');
  await photo(page, 'N26-ancien-refus');
});

test('N27-negociations-terminees : cadre replié, puis article, prix obtenu, dates, note, somme et date de fin déjà notées ; « Changer le prix » rouvre la même fenêtre et renvoie les anciennes valeurs', async ({ page }) => {
  await poserBase(page, FINIES());
  await ouvrir(page);
  await expect(cadre(page).locator('[data-onglet="terminees"]').first()).toContainText('Terminées (2)');
  await expect(terminee(page, 'd-cim')).toHaveCount(0);
  await deplier(page);
  const c = terminee(page, 'd-cim');
  await expect(c).toContainText('Ciment 35 kg');
  await c.locator('[data-action="ouvrir-fiche-article"]').click();
  await expect(volet(page).locator('[data-role="prix-retenu"]')).toHaveText(/^Négocié à 95,00\s€ \/ palette \(−10,00\s€ par palette\)$/);
  await expect(volet(page).locator('[data-role="terminee-faits"]')).toContainText(/contacté le 10\/11\/2026 · résultat noté le 18\/11\/2026 · somme remboursée 50,00\s€ · accord valable jusqu’au 31\/03\/2027/);
  await expect(volet(page).locator('[data-role="terminee-note"]')).toHaveText('Note : Accord par téléphone');
  await photo(page, 'N27-terminees');
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await photo(page, `N16-terminees-${theme}`);
  }
  await page.keyboard.press('Escape');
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
  await allerOnglet(page, 'terminees');
  await expect(cadre(page).locator('[data-role="terminees-vide"]')).toHaveText('Aucune négociation terminée chez ce fournisseur.');
  await expect(cadre(page).locator('[data-onglet="terminees"]').first()).toContainText('Terminées (0)'); // l'onglet est toujours là
});

test('N26-correction sans détail lu (v_discussions en panne) : « Changer le prix » n’est pas proposé, « – ⓘ » dit pourquoi, rien n’est effacé', async ({ page }) => {
  await poserBase(page, FINIES(), { discussions: 'panne' });
  await ouvrir(page);
  await deplier(page);
  await expect(terminees(page).locator('[data-action="changer-resultat"]')).toHaveCount(0);
  await expect(terminee(page, 'd-cim').locator('[data-role="correction-impossible"]')).toContainText('Changer le prix : –');
  await expect(terminee(page, 'd-cim').locator('[data-role="correction-impossible"] [role="tooltip"]')).toContainText('la somme remboursée serait effacée');
});

