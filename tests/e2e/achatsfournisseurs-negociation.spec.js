// Négociation des hausses, partie 1, PR B2 (01/12/2026, dessins v2 validés par Jérôme, diapos 3 et 4) : le cadre « À négocier chez ce fournisseur » dans LA fiche commune du fournisseur (écran
// Fournisseurs) et ses quatre ⓘ. Un test par point (le nom commence par son numéro), une capture par point.
//  B4-1 le cadre : deux montants, légende des lettres en pastilles, une ligne par article (dernier prix daté, prix moyen, moins cher ailleurs avec sa lettre, deux surcoûts) ;
//  B4-2 « Préparer l'appel » (de retour le 07/12/2026, encart sous les boutons) et « Économies obtenues chez ce fournisseur » ; B4-3 cas vide ; B4-4 cas d'erreur + « Réessayer » ;
//  B4-5 donnée manquante dite (calculs absents, prix moyen inconnu) ; B4-6 le cadre se lit seul : la fiche et la liste s'affichent d'abord, rien ne bouge sans besoin ;
//  B5-1 à B5-4 les quatre ⓘ (surcoût au dernier prix, au prix moyen, économies au dernier prix, au prix moyen) : calcul ligne par ligne, total de la base, légende.
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Fournisseurs et montants inventés. Ordinateur seulement (pas de version téléphone, décision du 01/12/2026).
// Captures : par défaut tests/e2e/captures/achatsfournisseurs-negociation/ ; la variable CAPTURES_NEGOCIATION_B2 les range ailleurs (elles ne se commitent jamais).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { IBAN } from '../fixtures/achats/fournisseurs.js';

const DOSSIER = process.env.CAPTURES_NEGOCIATION_B2 ? `${process.env.CAPTURES_NEGOCIATION_B2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/achatsfournisseurs-negociation/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const CONNEXION = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hook.exemple.test', '/actions') } });
const ROUTE = 'achatsfournisseurs/liste';
const esp = (s) => String(s).replace(/[  ]/g, ' ');

const NOM_A = 'Établissements Marchand Matériaux du Sud';
const NOM_B = 'Comptoir Provençal des Matériaux de Construction';
const NOM_C = 'Négoce Durance Bois, Béton et Agrégats';
const fourn = (id, nom, siren) => ({ fournisseur_id: id, siren, nom, iban: IBAN, nb_factures: 2, derniere_facture_le: '2026-11-20T09:00:00Z', a_une_facture_acceptee: true, vu_seulement_sur_refusee: false,
  facture_a_confirmer: null, revoque_le: null, motif_revocation: null, confirme_pour_autre_siren: false, vu_chez_autre_siren: false });
const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: 'f-a', fournisseur: NOM_A, designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null, prix_obtenu: null,
  date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-12-01', jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: '2026-11-20',
  prix_moyen_avant: 103, mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100,
  reference_decision_id: 'ref-1', ...x });
const calc = (x) => ({ fournisseur_id: 'f-a', fournisseur: NOM_A, mois_couverts: 12, periode_mois: 12, nb_achats_periode: 3, ...x });

/** Le jeu des dessins : A (ce fournisseur) a 2 articles à négocier (700 € et 220 €) et 1 négocié (1 200 € et 720 €) ; B est le moins cher des deux, C pour le sable au prix moyen. */
function jeu(x = {}) {
  return {
    fournisseurs: [['f-a', NOM_A, '999000111'], ['f-b', NOM_B, '999000222'], ['f-c', NOM_C, '999000333']].map(([id, nom, siren]) => ({ id, siren, nom, statut: 'actif' })),
    file: [fourn('f-a', NOM_A, '999000111'), fourn('f-b', NOM_B, '999000222'), fourn('f-c', NOM_C, '999000333')],
    negociations: [
      neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20', reference_fournisseur: 'PAR20', unite_prix: 'palette' }),
      neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', reference_fournisseur: 'SAB04', unite_prix: 'tonne', prix_avant: 106, date_avant: '2026-11-22', prix_moyen_avant: 102, quantite_periode: 80,
        quantite_an: 80, surcout_an: 400, surcout_an_moyen: 120, en_jeu_an: 400, en_jeu_an_moyen: 120, reference_decision_id: 'ref-2' }),
      neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment CEM II 35 kg', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, saisi_le: '2026-12-02T09:00:00Z', prix_avant: 105, date_avant: '2026-11-18', prix_moyen_avant: 101,
        quantite_periode: 120, quantite_an: 120, economies_an: 1200, economies_an_moyen: 720, surcout_an: null, surcout_an_moyen: null, en_jeu_an: 1200, en_jeu_an_moyen: 720 }),
    ],
    totaux: [{ fournisseur_id: 'f-a', fournisseur: NOM_A, total: false, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 1200, economies_an_moyen: 720, nb_sans_economies: 0 },
      { fournisseur_id: null, fournisseur: null, total: true, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 1200, economies_an_moyen: 720, nb_sans_economies: 0 }],
    calculs: [
      calc({ article_fournisseur_id: 'art-par', article_reference_id: 'g1', quantite_periode: 50, article_moins_cher_id: 'art-parB', fournisseur_moins_cher: NOM_B, prix_dernier: 108, prix_moins_cher: 102, ecart_unitaire: 6, surcout_an: 300, prix_moyen: 103,
        article_moins_cher_moyen_id: 'art-parB', fournisseur_moins_cher_moyen: NOM_B, prix_moyen_moins_cher: 101, ecart_unitaire_moyen: 2, surcout_an_moyen: 100, unite: 'palette' }),
      calc({ article_fournisseur_id: 'art-sab', article_reference_id: 'g2', quantite_periode: 80, article_moins_cher_id: 'art-sabB', fournisseur_moins_cher: NOM_B, prix_dernier: 106, prix_moins_cher: 101, ecart_unitaire: 5, surcout_an: 400, prix_moyen: 102,
        article_moins_cher_moyen_id: 'art-sabC', fournisseur_moins_cher_moyen: NOM_C, prix_moyen_moins_cher: 100.5, ecart_unitaire_moyen: 1.5, surcout_an_moyen: 120, unite: 'tonne' }),
    ],
    factures: [['f-a', NOM_A, 38400], ['f-b', NOM_B, 21700], ['f-c', NOM_C, 9800]].map(([id, nom, m], i) => ({ facture_id: `ff-${i}`, fournisseur_id: id, fournisseur: nom, date_ref: jour(-20 - i), montant_ht: m })),
    ...x,
  };
}

/** Pose la connexion et le faux réseau. `window.__mode` : negociations ('panne' | 'absente'), calculs ('panne' | 'absente'), factures ('panne'), totaux ('panne'), journal ('panne' ; absent si le jeu n'en a pas) ; `window.__lectures` compte les lectures par vue. */
async function poserBase(page, donnees = jeu(), modes = {}) {
  await page.addInitScript(() => { window.__fournisseursAncienne = true; }); // ces tests décrivent l'ancienne fiche dans la page (repli sans onglets) : crochet des émulateurs
  await ecrireDocument('base_parametres/connexion', CONNEXION());
  await page.addInitScript(([d, m]) => {
    const etat = JSON.parse(JSON.stringify(d));
    window.__requetes = [];
    window.__lectures = {};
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
      claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const vue = u.pathname.replace('/rest/v1/', '');
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep(200, 'ticket-1');
        if (u.pathname.startsWith('/rest/v1/')) window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        if (vue === 'fournisseurs_a_verifier') return liste(etat.file);
        if (vue === 'ibans_confirmes') return liste([]);
        if (vue === 'fournisseurs') return liste(etat.fournisseurs);
        if (vue === 'etablissements_fournisseur') return liste([]);
        if (vue === 'factures') return liste([]);
        if (vue === 'ibans_faux') return inconnu();
        if (vue === 'v_hausses_a_traiter') return liste([]);
        if (vue === 'v_negociations') return selon(window.__mode.negociations) ?? liste(filtrer(etat.negociations, u, 'fournisseur_id'));
        if (vue === 'v_negociations_totaux') return selon(window.__mode.totaux) ?? liste(etat.totaux);
        if (vue === 'v_hausses_calcul_surcout') return selon(window.__mode.calculs) ?? liste(filtrer(etat.calculs, u, 'article_fournisseur_id'));
        if (vue === 'v_journal_negociation') return selon(window.__mode.journal) ?? (etat.journal ? liste(filtrer(etat.journal, u, 'article_fournisseur_id')) : inconnu());
        if (vue === 'v_avoirs_envisageables') return selon(window.__mode.avoirs) ?? (etat.avoirs ? liste(filtrer(etat.avoirs, u, 'fournisseur_id').filter((x) => !u.searchParams.get('rang') || x.rang === 1)) : inconnu());
        if (vue === 'v_td_fournisseurs_factures') return selon(window.__mode.factures) ?? liste(etat.factures);
        if (vue === 'v_reglages_achats') return inconnu();
        if (vue === 'v_hausses_surcout_fournisseurs' || vue === 'v_hausses_surcout_mois') return liste([]);
        if (vue.startsWith('mode_emploi_')) return rep(404, { code: '42P01', message: 'relation inconnue' });
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [donnees, modes]);
}
const ouvrirFiche = async (page, nom) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.locator('tr.ligne-liste').first()).toBeVisible();
  await page.locator('tr.ligne-liste [data-action="ouvrir-fiche"]', { hasText: nom }).click();
};
const cadre = (page) => page.locator('[data-role="negociation-fiche"]');
const lignesCadre = (page) => cadre(page).locator('[data-role="ligne-negociation"]');
const ouvrirBulle = async (page, role) => {
  const d = cadre(page).locator(`[data-role="${role}"]`);
  await d.locator('summary').click();
  await expect(d.locator('[data-role="bulle-calcul"]')).toBeVisible();
  return d;
};

test('B4-1 le cadre « À négocier chez ce fournisseur » : deux montants, légende des lettres en pastilles, une ligne par article avec ses deux surcoûts', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('h3')).toHaveText('À négocier chez ce fournisseur');
  await expect(lignesCadre(page)).toHaveCount(2);
  const resume = cadre(page).locator('[data-role="negociation-resume"]');
  await expect(resume).toContainText('2 articles · surcoût sur un an :');
  await expect(resume.locator('[data-role="surcout-dernier-total"]')).toContainText(/≈\s*700\s*€\s*au dernier prix/);
  await expect(resume.locator('[data-role="surcout-moyen-total"]')).toContainText(/≈\s*220\s*€\s*au prix moyen sur 12 mois/);
  // La légende : A = ce fournisseur, puis B et C, classés par dépense, chaque lettre en pastille (la feuille de style commune est chargée).
  const legende = cadre(page).locator('[data-role="legende-fournisseurs"]');
  await expect(legende).toContainText('classés par dépense sur 12 mois');
  await expect(legende.locator('.nf-legende-ligne')).toHaveCount(3);
  await expect(legende.locator('.nf-legende-ligne').first()).toContainText('(ce fournisseur)');
  await expect(legende.locator('.cg-lettre')).toHaveText(['A', 'B', 'C']);
  const pastille = await legende.locator('.cg-lettre').first().evaluate((e) => ({ fond: getComputedStyle(e).backgroundColor, rayon: getComputedStyle(e).borderRadius }));
  expect(pastille.fond).not.toBe('rgba(0, 0, 0, 0)');
  expect(pastille.rayon).not.toBe('0px');
  const parpaing = lignesCadre(page).filter({ hasText: 'Parpaing creux 20' });
  await expect(parpaing.locator('[data-role="dernier-prix"]')).toContainText(/108,00\s*€/);
  await expect(parpaing.locator('[data-role="dernier-prix"]')).toContainText('le 20/11');
  await expect(parpaing.locator('[data-role="prix-moyen"]')).toContainText(/103,00\s*€/);
  await expect(parpaing.locator('[data-role="moins-cher"]')).toContainText(/102,00\s*€ chez B/);
  await expect(parpaing.locator('[data-role="moins-cher"]')).toContainText(/moyen : 101,00\s*€ chez B/);
  await expect(parpaing.locator('[data-role="surcout-dernier"]')).toContainText(/≈\s*300\s*€/);
  await expect(parpaing.locator('[data-role="surcout-moyen"]')).toContainText(/≈\s*100\s*€/);
  await expect(parpaing).toContainText('à négocier depuis le 01/12');
  await expect(lignesCadre(page).filter({ hasText: 'Sable 0/4' }).locator('[data-role="moins-cher"]')).toContainText(/moyen : 100,50\s*€ chez C/);
  await expect(cadre(page).locator('th').filter({ hasText: 'Prix moyen sur 12 mois' })).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await cadre(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'B4-1-cadre-fiche');
});

test('B4-2 « Préparer l’appel » de retour (décision du 06/12/2026), sans nouvel onglet ni route ; « Économies obtenues chez ce fournisseur » : deux montants et l’article négocié', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('button[data-action="preparer-appel"]')).toHaveText('Préparer l’appel');
  const eco = cadre(page).locator('[data-role="economies-fiche"]');
  await expect(eco).toContainText('Économies obtenues chez ce fournisseur :');
  await expect(eco.locator('[data-role="economies-dernier-total"]')).toContainText(/≈\s*1\s*200\s*€\/an\s*au dernier prix/);
  await expect(eco.locator('[data-role="economies-moyen-total"]')).toContainText(/≈\s*720\s*€\/an\s*au prix moyen sur 12 mois/);
  await expect(cadre(page).locator('[data-role="negociees-liste"]')).toContainText(/1 article négocié : Ciment CEM II 35 kg, 105,00\s*€ → 95,00\s*€ le 02\/12\./);
  await cadre(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'B4-2-appel-et-economies');
});

test('B4-3 cas vide : un fournisseur sans négociation dit « Aucun article à négocier chez ce fournisseur » et « Aucun prix convenu pour l’instant », sans montant ni légende inventés', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_B);
  await expect(cadre(page).locator('[data-role="negociation-vide"]')).toHaveText('Aucun article à négocier chez ce fournisseur.');
  await expect(cadre(page).locator('[data-role="economies-vide"]')).toHaveText('Aucun prix convenu chez ce fournisseur pour l’instant.');
  await expect(cadre(page).locator('[data-action="preparer-appel"]')).toBeDisabled();
  await expect(cadre(page).locator('[data-role="legende-fournisseurs"]')).toHaveCount(0);
  await capturer(page, info, 'B4-3-cas-vide');
});

test('B4-4 cas d’erreur : la lecture des négociations échoue, le cadre le dit avec « Réessayer » (la fiche reste), puis se redessine sur place', async ({ page }, info) => {
  await poserBase(page, jeu(), { negociations: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toContainText('Les négociations n’ont pas pu être lues.');
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText(NOM_A); // la fiche reste entière
  await capturer(page, info, 'B4-4-erreur');
  await page.evaluate(() => { window.__mode.negociations = null; });
  await cadre(page).locator('[data-action="reessayer-negociation"]').click();
  await expect(lignesCadre(page)).toHaveCount(2);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
});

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
test('B4-5 donnée manquante : calculs absents, prix moyen inconnu : chaque case montre « – ⓘ » et sa bulle dit pourquoi ; jamais une ligne cachée, une phrase dans la case ni un montant inventé', async ({ page }, info) => {
  const d = jeu();
  d.negociations[1] = { ...d.negociations[1], prix_moyen_avant: null, surcout_an_moyen: null, en_jeu_an_moyen: null };
  d.totaux[0] = { ...d.totaux[0], surcout_a_negocier_an_moyen: null };
  await poserBase(page, d, { calculs: 'absente' });
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  const sable = lignesCadre(page).filter({ hasText: 'Sable 0/4' });
  // « Moins cher ailleurs » : le calcul n'a pas pu être lu, aux deux prix : UNE seule bulle pour cette cause (pas de « moyen : … » qui la répète).
  await attendreTiretInfo(sable.locator('[data-role="moins-cher"]'), 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  await attendreTiretInfo(sable.locator('[data-role="prix-moyen"]'), 'Prix moyen inconnu : pas assez d’achats sur la période pour le calculer.');
  await attendreTiretInfo(sable.locator('[data-role="surcout-moyen"]'), /^Pas assez de données pour le calculer.*\.$/);
  expect(await sable.locator('[data-role="surcout-moyen"]').innerText()).not.toContain('€');
  expect(await sable.innerText()).not.toMatch(/pas disponible|inconnu|pas assez de données|voir tout/i); // plus de phrase dans une case, plus de « voir tout »
  // Le résumé sous le titre (cas 2 : hors règle) garde sa phrase.
  await expect(cadre(page).locator('[data-role="negociation-sans-montant"]')).toHaveText('1 article sans montant : pas assez de données pour le calculer');
  await sable.locator('[data-role="prix-moyen"] button[data-role="info"]').hover();
  await expect(sable.locator('[data-role="surcout-dernier"]')).toContainText(/≈\s*400\s*€/);
  await expect(cadre(page).locator('[data-role="surcout-dernier-total"]')).toContainText(/≈\s*700\s*€/);
  await cadre(page).scrollIntoViewIfNeeded();
  await capturer(page, info, 'B4-5-donnee-manquante');
});

test('B4-5b total sans montant : « – ⓘ » (la bulle dit pourquoi) puis le ⓘ du calcul, qui reste ; le résumé « N articles sans montant : … » garde sa phrase', async ({ page }, info) => {
  const d = jeu();
  d.negociations = d.negociations.map((n) => ({ ...n, prix_moyen_avant: null, surcout_an_moyen: null, en_jeu_an_moyen: null }));
  d.totaux[0] = { ...d.totaux[0], surcout_a_negocier_an_moyen: null };
  await poserBase(page, d);
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  const total = cadre(page).locator('[data-role="surcout-moyen-total"]');
  await attendreTiretInfo(total, /^Pas assez de données pour le calculer.*\.$/);
  await expect(total.locator('[data-role="voir-calcul-surcout-moyen-total"]')).toHaveCount(1); // le ⓘ du calcul ligne par ligne est gardé
  expect((await total.innerText()).replace(/\s+/g, ' ')).not.toMatch(/pas assez de données|voir tout/i); // plus de phrase dans la case
  await expect(cadre(page).locator('[data-role="surcout-dernier-total"]')).toContainText(/≈\s*700\s*€/); // l'autre total ne change pas
  await expect(cadre(page).locator('[data-role="negociation-sans-montant"]')).toHaveText('2 articles sans montant : pas assez de données pour le calculer');
  await cadre(page).scrollIntoViewIfNeeded();
  await total.locator('[data-role="donnee-manquante"] button[data-role="info"]').hover();
  await capturer(page, info, 'B4-5b-total-sans-montant');
});

test('B4-6 la liste et la fiche s’affichent d’abord : le cadre dit « Lecture des négociations… » puis se remplit sur place, une seule lecture par vue', async ({ page }, info) => {
  await poserBase(page);
  await page.addInitScript(() => { const f = window.__accesBase.fetchImpl; window.__accesBase.fetchImpl = async (u, i) => { if (String(u).includes('/v_negociations?') || String(u).endsWith('/v_negociations')) await new Promise((r) => { (window.__attentes ??= []).push(r); }); return f(u, i); }; window.__liberer = () => (window.__attentes ?? []).splice(0).forEach((r) => r()); });
  await ouvrirFiche(page, NOM_A);
  await expect(page.locator('[data-role="fiche-titre"]')).toHaveText(NOM_A);
  await expect(cadre(page).locator('[data-role="negociation-lecture"]')).toHaveText('Lecture des négociations…');
  await page.evaluate(() => window.__liberer());
  await expect(lignesCadre(page)).toHaveCount(2);
  const lectures = await page.evaluate(() => window.__lectures);
  expect(lectures.v_negociations).toBe(2); // une lecture partagée par le menu et la liste, une pour le cadre de la fiche (07/12/2026)
  expect(lectures.v_negociations_totaux).toBe(1); // le cadre de la fiche seul (la liste lit les statuts)
  expect(lectures.v_hausses_calcul_surcout).toBe(1);
  expect(lectures.v_td_fournisseurs_factures).toBe(2); // une pour la colonne « Total dépensé » de la liste, une pour les lettres du cadre de la fiche
  await capturer(page, info, 'B4-6-lecture-puis-cadre');
});

test('B5-1 ⓘ du surcoût au dernier prix : le calcul ligne par ligne, le total de la base, « mêmes chiffres que dans Prix et hausses » et la légende des lettres', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  const bulle = await ouvrirBulle(page, 'voir-calcul-surcout-dernier-total');
  await expect(bulle.locator('[data-role="voir-calcul-surcout-dernier-total-titre"]')).toContainText(/Surcoût au dernier prix ≈\s*700\s*€\/an/);
  const lignes = bulle.locator('[data-role="ligne-bulle"]');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0)).toContainText(/Parpaing creux 20 : \(108,00\s*€ − 102,00\s*€ chez B\) × 50 palettes × 12 ÷ 12 = 300\s*€/);
  await expect(lignes.nth(1)).toContainText(/Sable 0\/4 : \(106,00\s*€ − 101,00\s*€ chez B\) × 80 tonnes × 12 ÷ 12 = 400\s*€/);
  await expect(bulle.locator('[data-role="total-bulle"]')).toContainText(/Total : 700\s*€\./);
  await expect(bulle.locator('[data-role="note-bulle"]')).toHaveText('Les mêmes chiffres que dans Prix et hausses.');
  await expect(bulle.locator('[data-role="legende-bulle"]')).toContainText(`A = ${NOM_A} (ce fournisseur) · B = ${NOM_B} · C = ${NOM_C}`);
  await bulle.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B5-1-bulle-surcout-dernier');
});

test('B5-2 ⓘ du surcoût au prix moyen : le moins cher peut être un autre fournisseur (C pour le sable), dit dans la bulle', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  const bulle = await ouvrirBulle(page, 'voir-calcul-surcout-moyen-total');
  await expect(bulle.locator('[data-role="voir-calcul-surcout-moyen-total-titre"]')).toContainText(/Surcoût au prix moyen sur 12 mois ≈\s*220\s*€\/an/);
  const lignes = bulle.locator('[data-role="ligne-bulle"]');
  await expect(lignes.nth(0)).toContainText(/Parpaing creux 20 : \(103,00\s*€ − 101,00\s*€ chez B\) × 50 palettes × 12 ÷ 12 = 100\s*€/);
  await expect(lignes.nth(1)).toContainText(/Sable 0\/4 : \(102,00\s*€ − 100,50\s*€ chez C\) × 80 tonnes × 12 ÷ 12 = 120\s*€/);
  await expect(bulle.locator('[data-role="total-bulle"]')).toContainText(/Total : 220\s*€\./);
  await expect(bulle.locator('[data-role="note-bulle"]')).toContainText('le moins cher peut être un autre fournisseur');
  await bulle.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B5-2-bulle-surcout-moyen');
});

test('B5-3 ⓘ des économies au dernier prix : (dernier prix au moment de la décision − prix convenu) × quantité, avec les dates, total de la base', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  const bulle = await ouvrirBulle(page, 'voir-calcul-economies-dernier-total');
  await expect(bulle.locator('[data-role="voir-calcul-economies-dernier-total-titre"]')).toContainText(/Économies au dernier prix ≈\s*1\s*200\s*€\/an/);
  await expect(bulle.locator('[data-role="ligne-bulle"]').first()).toContainText(/Ciment CEM II 35 kg : \(105,00\s*€ le 18\/11 − 95,00\s*€ obtenu le 02\/12\) × 120 palettes × 12 ÷ 12 = 1\s*200\s*€/);
  await expect(bulle.locator('[data-role="total-bulle"]')).toContainText(/Total : 1\s*200\s*€\./);
  await bulle.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B5-3-bulle-economies-dernier');
});

test('B5-4 ⓘ des économies au prix moyen : (prix moyen au jour où le résultat a été noté − prix convenu) × quantité ; les deux bulles s’ouvrent sans JavaScript (HTML natif)', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  const bulle = await ouvrirBulle(page, 'voir-calcul-economies-moyen-total');
  await expect(bulle.locator('[data-role="voir-calcul-economies-moyen-total-titre"]')).toContainText(/Économies au prix moyen sur 12 mois ≈\s*720\s*€\/an/);
  await expect(bulle.locator('[data-role="ligne-bulle"]').first()).toContainText(/Ciment CEM II 35 kg : \(101,00\s*€ − 95,00\s*€ obtenu le 02\/12\) × 120 palettes × 12 ÷ 12 = 720\s*€/);
  await expect(bulle.locator('[data-role="total-bulle"]')).toContainText(/Total : 720\s*€\./);
  // Les quatre ⓘ sont de vrais <details> : un clic sur le <summary> suffit, aucun script de la page n'est nécessaire.
  expect(await cadre(page).locator('details.cs-calcul[data-role^="voir-calcul-"]').count()).toBeGreaterThanOrEqual(4);
  await bulle.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B5-4-bulle-economies-moyen');
});

const CAPTURES_JOURNAL = fileURLToPath(new URL('./captures/vue-negociations/', import.meta.url));
const ev = (x) => ({ id: 'j0', article_fournisseur_id: 'art-par', type: 'contact', ecrit_le: '2026-12-04T09:00:00Z', auteur: 'compta@exemple.test', texte: null, prix_obtenu: null, somme_remboursee: null, date_fin: null, ...x });

test('N32-journal-absent la fiche se dessine comme avant sans la table du journal (base sans la migration) ou quand sa lecture tombe en panne : pas d’historique, pas d’erreur', async ({ page }) => {
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  await expect(cadre(page).locator('[data-role="economies-fiche"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__lectures.v_journal_negociation ?? 0)).toBeGreaterThan(0); // lu par la liste et par la fiche
  await expect(cadre(page).locator('[data-role="negociation-historique"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
  await cadre(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${CAPTURES_JOURNAL}N32-fiche-sans-journal.png`, animations: 'disabled' });
});

test('N32-journal-panne la lecture du journal tombe en panne : la fiche reste entière, sans historique ni erreur', async ({ page }) => {
  await poserBase(page, jeu({ journal: [ev({})] }), { journal: 'panne' });
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => window.__lectures.v_journal_negociation ?? 0)).toBeGreaterThan(0);
  await expect(cadre(page).locator('[data-role="negociation-historique"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="negociation-erreur"]')).toHaveCount(0);
});

test('N32-historique avec le journal : une ligne par événement, rangées par article, auteur lu dans les données, du plus récent au plus ancien', async ({ page }) => {
  await poserBase(page, jeu({ journal: [
    ev({ id: 'j4', article_fournisseur_id: 'art-cim', type: 'resultat', ecrit_le: '2026-12-05T09:00:00Z', prix_obtenu: 95, texte: 'accord par téléphone' }),
    ev({ id: 'j3', type: 'suivi', ecrit_le: '2026-12-04T11:00:00Z', texte: 'rappeler lundi' }),
    ev({ id: 'j2', type: 'suivi', ecrit_le: '2026-12-04T10:00:00Z', texte: 'devis demandé' }),
    ev({ id: 'j1' }),
  ] }));
  await ouvrirFiche(page, NOM_A);
  const historique = cadre(page).locator('[data-role="negociation-historique"]');
  await expect(historique.locator('[data-role="historique-article"]')).toHaveCount(2);
  const lignes = (await historique.locator('[data-role="historique-ligne"]').allTextContents()).map(esp);
  expect(lignes).toEqual([
    'Résultat noté par Compta le 05/12/2026 : prix retenu 95,00 € · note : accord par téléphone',
    'Note de Compta le 04/12/2026 : rappeler lundi',
    'Note de Compta le 04/12/2026 : devis demandé',
    'Compta a contacté le fournisseur le 04/12/2026',
  ]);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await historique.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${CAPTURES_JOURNAL}N32-fiche-avec-journal.png`, animations: 'disabled' });
});

// « Avoir envisageable » (migration 066) : les chiffres viennent de la base ; l'écran les montre avec le détail dans le ⓘ.
const ligneAvoir = (x) => ({ decision_id: 'd-par', fournisseur_id: 'f-a', unite_prix: 'palette', prix_reference: 100, depuis: `${new Date().getFullYear()}-11-05`, raison: null, total: 280, nb_factures: 2, rang: 1, reference_source: 'factures', reference_date: `${new Date().getFullYear()}-10-02`, reference_numero: 'FA-1002',
  ligne_id: 'l1', facture_id: 'fa1', numero: 'FA-1101', date_facture: `${new Date().getFullYear()}-11-05`, prix_facture: 108, quantite: 10, ecart_unitaire: 8, montant: 80, ...x });
const AVOIRS = () => [ligneAvoir({}), ligneAvoir({ rang: 2, ligne_id: 'l2', facture_id: 'fa2', numero: 'FA-1203', date_facture: `${new Date().getFullYear()}-12-02`, prix_facture: 110, quantite: 20, ecart_unitaire: 10, montant: 200 }),
  ligneAvoir({ decision_id: 'd-sab', prix_reference: null, depuis: null, raison: 'refusee', total: null, nb_factures: null, ligne_id: null })];
const rogner = async (page, info, nom) => { await page.waitForTimeout(400); await cadre(page).screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' }); };

test('AV-1 « Avoir envisageable » : par article et total du fournisseur, détail ligne par ligne dans le ⓘ ; une facture refusée dit « – » et pourquoi ; le ⓘ dit d’où vient le prix d’avant', async ({ page }, info) => {
  await page.setViewportSize({ width: 1230, height: 1100 });
  await poserBase(page, jeu({ avoirs: AVOIRS() }));
  await ouvrirFiche(page, NOM_A);
  const par = cadre(page).locator('[data-role="avoir-article"][data-decision="d-par"]');
  await expect(par).toContainText(/Avoir envisageable : 280\s*€ \(2 factures depuis la hausse de novembre\)/);
  await attendreTiretInfo(cadre(page).locator('[data-role="avoir-article"][data-decision="d-sab"]'), /facture en hausse a été refusée : rien n’a été payé/);
  const total = cadre(page).locator('[data-role="avoir-fournisseur"]');
  await expect(total).toContainText(/Avoir envisageable chez ce fournisseur : 280\s*€ · 1 article sans calcul/);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await rogner(page, info, 'AV-1-avoir');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await par.locator('[data-role="voir-avoir"] summary').click();
  await expect(par.locator('[data-role="ligne-avoir"]')).toHaveCount(2);
  await expect(par.locator('[data-role="ligne-avoir"]').first()).toContainText(/FA-1101 du 05\/11\/\d{4} : prix 108,00\s*€, écart 8,00\s*€.*× 10 palette = 80\s*€/);
  await expect(par.locator('[data-role="origine-prix"]')).toContainText(/Prix d’avant : 100,00\s*€, repris des anciennes factures \(facture FA-1002 du 02\/10/);
  await expect(par.locator('[data-role="a-demander"]')).toHaveText('À demander au fournisseur : rien ne dit qu’il l’accordera.');
  await rogner(page, info, 'AV-1-detail');
});

test('AV-2 base sans le calcul : « – » avec son ⓘ sans jargon, le cadre garde ses lignes', async ({ page }, info) => {
  await page.setViewportSize({ width: 1230, height: 1100 });
  await poserBase(page);
  await ouvrirFiche(page, NOM_A);
  await expect(lignesCadre(page)).toHaveCount(2);
  await attendreTiretInfo(cadre(page).locator('[data-role="avoir-article"][data-decision="d-par"]'), 'Ce calcul n’est pas encore disponible dans cet espace.');
  await attendreTiretInfo(cadre(page).locator('[data-role="avoir-fournisseur"]'), 'Ce calcul n’est pas encore disponible dans cet espace.');
  await rogner(page, info, 'AV-2-sans-calcul');
});

test('2 la fiche dit « sans nouvelles depuis » par article : « ⚠ … à relancer » à partir de 7 jours (N2-11), la note remet à zéro, plus aucun « 14 jours »', async ({ page }, info) => {
  const donnees = jeu();
  donnees.negociations[0] = { ...donnees.negociations[0], depuis: jour(-37), en_retard: true };
  donnees.negociations[1] = { ...donnees.negociations[1], depuis: jour(-50), en_retard: true };
  donnees.journal = [{ id: 'j1', decision_id: 'd-sab', article_fournisseur_id: 'art-sab', type: 'suivi', ecrit_le: `${jour(-3)}T09:00:00Z`, auteur: 'personne@exemple.test', texte: 'relance faite' }];
  await poserBase(page, donnees);
  await ouvrirFiche(page, NOM_A);
  const de = (nom) => lignesCadre(page).filter({ hasText: nom }).locator('[data-role="sans-nouvelles"]');
  await expect(de('Parpaing creux 20')).toContainText('sans nouvelles depuis ⚠ 37 jours · à relancer · dernière décision le');
  await expect(de('Sable 0/4')).toContainText('sans nouvelles depuis 3 jours · dernière note le');
  await expect(cadre(page)).not.toContainText('14 jours');
  await capturer(page, info, '2-fiche');
});
