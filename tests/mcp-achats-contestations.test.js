// 051 (négociation des hausses, partie 2) : le prix de référence et les contestations par l'assistant. lire_facture_achat rend les lignes de la facture
// au-dessus du prix de référence (v_lignes_prix_reference, toujours lue avec facture_id) ; lister_contestations_achat lit v_contestations ; contester_prix_achat,
// noter_resultat_contestation_achat et accepter_prix_facture_achat passent par le service des Achats (la même porte que l'écran).
// Sans les vues (051 pas installée) : aucune erreur. Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test ; exemples à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  lire_facture_achat, lister_contestations_achat, contester_prix_achat, noter_resultat_contestation_achat, accepter_prix_facture_achat, lister_negociations_achat,
  noter_resultat_negociation_achat, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS, OUTILS_ACHATS,
} from '../functions/src/mcp/outils/achats.js';
import {
  COLONNES_LIGNES_PRIX_REFERENCE, COLONNES_CONTESTATIONS, MESSAGE_CONTESTATIONS_ABSENTES, FILTRES_CONTESTATIONS, ETATS_CONTESTATION, LIBELLES_ETAT_CONTESTATION,
} from '../functions/src/base/assistant-achats.js';
import { LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import { service, fausseBase, donneesDeBase, EMAIL, id, F1, F2 } from './_achats-essai.js';

const L1 = id(701), L2 = id(702), C1 = id(811), C2 = id(812), C3 = id(813), RENDU = id(911);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
/** Une ligne de v_lignes_prix_reference : le scénario des dessins (négocié 95 €, facturé 100 €, 10 unités : +5 €, +50 €, +5,26 %). */
const depassement = (x = {}) => ({ ligne_id: L1, facture_id: F1, position: 1, article_fournisseur_id: id(601), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg',
  reference_fournisseur: 'CIM35', unite_prix: 'palette', genre: 'negocie', prix_reference: '95', fixe_le: '2026-12-02', fixe_par: EMAIL, date_fin: null, prix_facture: '100',
  quantite_facturee: '10', ecart_unitaire: '5.0000', ecart_montant: '50.00', ecart_pct: '5.26', ...x });
/** Une ligne de v_contestations. */
const contestation = (cid, x = {}) => ({ contestation_id: cid, facture_id: F1, numero: 'FA-1042', date_facture: '2026-12-04', article_fournisseur_id: id(601), fournisseur: 'Matériaux du Sud',
  designation: 'Ciment 35 kg', unite_prix: 'palette', prix_negocie: '95', negocie_le: '2026-12-02', prix_facture: '100', quantite: '10', ecart_unitaire: '5.0000', ecart_pct: '5.26',
  montant_demande: '50.00', conteste_par: EMAIL, conteste_le: '2026-12-04T09:00:00Z', depuis: '2026-12-04', jours_depuis: 3, resultat: null, montant_obtenu: null, note: null,
  saisi_par: null, saisi_le: null, etat: 'contestee', ...x });
function base051({ depassements = [], contestations = [] } = {}) {
  const d = donneesDeBase();
  d.v_lignes_prix_reference = depassements;
  d.v_contestations = contestations;
  return fausseBase({ donnees: d, colonnesEnPlus: { v_lignes_prix_reference: [...COLONNES_LIGNES_PRIX_REFERENCE], v_contestations: [...COLONNES_CONTESTATIONS] } });
}
/** Le faux `pg` répond à UNE fonction d'écriture de la base (et note l'appel). */
function avecFonction(base, fonction) {
  const vrai = base.ouvrir;
  base.ouvrir = async (...a) => {
    const cx = await vrai(...a);
    const lire = cx.interroger;
    return { ...cx, interroger: async (sql, v) => (sql.includes(`"${fonction}"`) ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: RENDU }] }) : lire(sql, v)) };
  };
  return () => base.journal.filter((j) => j.sql.includes(`"${fonction}"`));
}
/** La transaction qui a appelé `fonction` : [qui, par où, rôle]. */
const reglagesDe = (base, fonction) => {
  const i = base.journal.findIndex((j) => j.sql.includes(`"${fonction}"`));
  const avant = base.journal.slice(0, i).reverse();
  const reg = avant.find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs;
  return [reg[1], reg[4], avant.find((j) => j.sql.startsWith('set local role')).sql];
};
const CONTESTATIONS = () => [
  contestation(C1),
  contestation(C2, { numero: 'FA-7731', fournisseur: 'Aciers Alpins', designation: 'Treillis soudé', prix_negocie: '98', montant_demande: '40.00', etat: 'avoir_obtenu',
    resultat: 'avoir_obtenu', montant_obtenu: '40', note: 'Avoir reçu', saisi_par: EMAIL, conteste_le: '2026-11-28T09:00:00Z' }),
  contestation(C3, { numero: 'FA-0900', fournisseur: 'Comptoir Provençal', etat: 'refusee', resultat: 'refuse', conteste_le: '2026-11-20T09:00:00Z' }),
];

describe('051 : le prix de référence et les contestations par l’assistant', () => {
  test('S11 lire_facture_achat rend depassementsPrix : les lignes de CETTE facture au-dessus du prix de référence, en nombres ; aucun champ d’avant ne disparaît', async () => {
    const avant = await lire_facture_achat.executer(contexte(service({ base: fausseBase() }).s, { factureId: F1 }));
    const base = base051({ depassements: [depassement(), depassement({ ligne_id: L2, facture_id: F2, prix_facture: '120' })] });
    const { s } = service({ base });
    const r = await lire_facture_achat.executer(contexte(s, { factureId: F1 }));
    assert.deepEqual(r.depassementsPrix, [{ ligneId: L1, position: 1, articleFournisseurId: id(601), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg', reference: 'CIM35',
      unite: 'palette', genre: 'negocie', prixReference: 95, fixeLe: '2026-12-02', fixePar: EMAIL, dateFin: null, prixFacture: 100, quantiteFacturee: 10, ecartUnitaire: 5,
      ecartMontant: 50, ecartPct: 5.26 }]);
    // Lue avec facture_id (jamais en entier), et seulement la vue : les tables ne sont jamais lues en direct.
    const lecture = base.journal.find((j) => j.sql.includes('from public."v_lignes_prix_reference"'));
    assert.match(lecture.sql, /where "facture_id" = \$1/);
    assert.equal(lecture.valeurs[0], F1);
    for (const t of ['contestations', 'resultats_contestations', 'decisions_hausses', 'resultats_decisions', 'v_prix_reference']) assert.ok(!base.tablesLues().includes(t), t);
    // Rien ne se perd : tous les champs de la réponse d'avant sont encore là, avec les mêmes valeurs.
    for (const cle of Object.keys(avant)) assert.ok(cle in r, `le champ ${cle} est toujours rendu`);
    const { depassementsPrix, ...reste } = r;
    const { depassementsPrix: vide, ...resteAvant } = avant;
    assert.deepEqual(reste, resteAvant);
    assert.deepEqual(vide, []);
  });

  test('S11 lire_facture_achat : liste vide si rien ne dépasse, et liste vide sans la vue (051 pas installée), sans erreur ni lecture', async () => {
    const rien = base051({ depassements: [depassement({ facture_id: F2 })] });
    assert.deepEqual((await lire_facture_achat.executer(contexte(service({ base: rien }).s, { factureId: F1 }))).depassementsPrix, []);
    const sans = fausseBase();
    const r = await lire_facture_achat.executer(contexte(service({ base: sans }).s, { factureId: F1 }));
    assert.deepEqual(r.depassementsPrix, []);
    assert.ok(!sans.tablesLues().includes('v_lignes_prix_reference'), 'sans la vue au catalogue, aucune requête');
    // Un prix accepté dépassé est rendu avec son genre (l'assistant ne propose alors pas de contester).
    const accepte = base051({ depassements: [depassement({ genre: 'accepte', prix_reference: '104', prix_facture: '106', ecart_unitaire: '2', ecart_montant: '20.00', ecart_pct: '1.92', date_fin: null })] });
    const a = await lire_facture_achat.executer(contexte(service({ base: accepte }).s, { factureId: F1 }));
    assert.deepEqual([a.depassementsPrix[0].genre, a.depassementsPrix[0].prixReference, a.depassementsPrix[0].ecartMontant], ['accepte', 104, 20]);
  });

  test('S11 lister_contestations_achat : en cours par défaut (contestée), libellés, montants en nombres, fournisseurs nommés ; les filtres', async () => {
    const base = base051({ contestations: CONTESTATIONS() });
    const { s } = service({ base });
    const r = await lister_contestations_achat.executer(contexte(s, {}));
    assert.deepEqual(r.contestations.map((c) => [c.contestationId, c.etat, c.libelleEtat]), [[C1, 'contestee', 'Contestée']]);
    const c = r.contestations[0];
    assert.deepEqual([c.numero, c.fournisseur, c.designation, c.unite, c.prixNegocie, c.negocieLe, c.prixFacture, c.quantite, c.ecartUnitaire, c.ecartPct, c.montantDemande, c.joursDepuis,
      c.resultat, c.montantObtenu, c.contestePar],
    ['FA-1042', 'Matériaux du Sud', 'Ciment 35 kg', 'palette', 95, '2026-12-02', 100, 10, 5, 5.26, 50, 3, null, null, EMAIL]);
    assert.deepEqual([r.total, r.incomplet, r.message], [1, false, '1 contestation(s) pour ce filtre.']);
    assert.ok(!('lettre' in c), 'les fournisseurs sont nommés, pas de lettre');
    for (const t of ['contestations', 'resultats_contestations']) assert.ok(!base.tablesLues().includes(t), `${t} jamais lue en direct`);
    const avoir = await lister_contestations_achat.executer(contexte(s, { filtre: 'avoir_obtenu' }));
    assert.deepEqual(avoir.contestations.map((x) => [x.contestationId, x.libelleEtat, x.montantObtenu, x.note]), [[C2, 'Avoir obtenu', 40, 'Avoir reçu']]);
    const refusee = await lister_contestations_achat.executer(contexte(s, { filtre: 'refusee' }));
    assert.deepEqual(refusee.contestations.map((x) => [x.contestationId, x.libelleEtat, x.resultat]), [[C3, 'Refusée', 'refuse']]);
    assert.equal((await lister_contestations_achat.executer(contexte(s, { filtre: 'contestee' }))).contestations.length, 1);
    assert.equal((await lister_contestations_achat.executer(contexte(s, { filtre: 'toutes' }))).contestations.length, 3);
    // Filtre fournisseur « contient » : les jokers tapés restent littéraux.
    const f = await lister_contestations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: 'provençal' }));
    assert.deepEqual(f.contestations.map((x) => x.contestationId), [C3]);
    assert.deepEqual((await lister_contestations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: '%' }))).contestations, [], '« % » tapé n’est pas un joker');
    // Une liste coupée le dit (jamais en silence).
    const coupe = await lister_contestations_achat.executer(contexte(s, { filtre: 'toutes', limite: 2 }));
    assert.deepEqual([coupe.contestations.length, coupe.total, coupe.incomplet], [2, 3, true]);
  });

  test('S11 lister_contestations_achat sans la vue (051 pas installée) : aucune ligne, une phrase, aucune erreur ; filtre inconnu refusé', async () => {
    const { s, base } = service({ base: fausseBase() });
    const r = await lister_contestations_achat.executer(contexte(s, {}));
    assert.deepEqual([r.contestations, r.total, r.incomplet, r.message], [[], 0, false, MESSAGE_CONTESTATIONS_ABSENTES]);
    assert.ok(!base.tablesLues().includes('v_contestations'));
    await assert.rejects(s.listerContestations({ email: EMAIL, filtre: 'terminee' }), (e) => e.code === 'filtre_inconnu');
    assert.deepEqual([...FILTRES_CONTESTATIONS], ['en_cours', 'contestee', 'avoir_obtenu', 'refusee', 'toutes']);
    assert.deepEqual([...ETATS_CONTESTATION], ['contestee', 'avoir_obtenu', 'refusee'], 'trois états seulement (pas de « terminée »)');
    assert.deepEqual(Object.keys(LIBELLES_ETAT_CONTESTATION), [...ETATS_CONTESTATION]);
    for (const v of ['v_lignes_prix_reference', 'v_contestations']) assert.ok(LECTURES_ASSISTANT.includes(v), v);
  });

  test('S11 contester_prix_achat : une seule fonction de la base, par la porte, qui = la personne (jamais la demande), par où = assistant:claude ; rend contestationId', async () => {
    const base = base051();
    const appels = avecFonction(base, 'contester_prix_ligne');
    const { s } = service({ base });
    const r = await contester_prix_achat.executer(contexte(s, { ligneId: L1, prixFacture: 100 }, { acteur: 'claude-ai-compte' }));
    assert.deepEqual(r, { ok: true, ligneId: L1, contestationId: RENDU });
    assert.equal(appels().length, 1);
    assert.deepEqual(appels()[0].valeurs, [L1, 100, EMAIL]);
    assert.deepEqual(reglagesDe(base, 'contester_prix_ligne'), [EMAIL, 'assistant:claude', 'set local role porte'], 'qui et par où posés par le service, rôle porte');
  });

  test('S11 noter_resultat_contestation_achat : avoir obtenu 50 € puis refusé ; une seule fonction, par la porte ; rend resultatId', async () => {
    const base = base051();
    const appels = avecFonction(base, 'noter_resultat_contestation');
    const { s } = service({ base });
    const r = await noter_resultat_contestation_achat.executer(contexte(s, { contestationId: C1, resultat: 'avoir_obtenu', montantObtenu: 50 }, { acteur: 'chatgpt-compte' }));
    assert.deepEqual(r, { ok: true, contestationId: C1, resultat: 'avoir_obtenu', resultatId: RENDU });
    assert.deepEqual(appels()[0].valeurs, [C1, 'avoir_obtenu', 50, null, EMAIL]);
    assert.deepEqual(reglagesDe(base, 'noter_resultat_contestation'), [EMAIL, 'assistant:chatgpt', 'set local role porte']);
    await noter_resultat_contestation_achat.executer(contexte(s, { contestationId: C1, resultat: 'refuse', note: 'Le fournisseur maintient son prix' }));
    assert.deepEqual(appels()[1].valeurs, [C1, 'refuse', null, 'Le fournisseur maintient son prix', EMAIL]);
    // Une note blanche n'est pas envoyée.
    await s.noterResultatContestation({ email: EMAIL, contestationId: C1, resultat: 'refuse', note: '   ' });
    assert.deepEqual(appels()[2].valeurs, [C1, 'refuse', null, null, EMAIL]);
  });

  test('S11 accepter_prix_facture_achat : une seule fonction, par la porte ; rend decisionId ; un compte que la maison n’autorise pas ne lit ni n’écrit rien', async () => {
    const base = base051({ contestations: CONTESTATIONS() });
    const appels = avecFonction(base, 'accepter_prix_ligne');
    const { s } = service({ base });
    const r = await accepter_prix_facture_achat.executer(contexte(s, { ligneId: L1, prixFacture: 100 }, { acteur: 'claude-ai-compte' }));
    assert.deepEqual(r, { ok: true, ligneId: L1, decisionId: RENDU });
    assert.deepEqual(appels()[0].valeurs, [L1, 100, EMAIL]);
    assert.deepEqual(reglagesDe(base, 'accepter_prix_ligne'), [EMAIL, 'assistant:claude', 'set local role porte']);
    const intrus = service({ base: base051({ contestations: CONTESTATIONS() }), comptes: [] });
    for (const appel of [
      () => intrus.s.listerContestations({ email: EMAIL }), () => intrus.s.contesterPrix({ email: EMAIL, ligneId: L1, prixFacture: 100 }),
      () => intrus.s.noterResultatContestation({ email: EMAIL, contestationId: C1, resultat: 'refuse' }), () => intrus.s.accepterPrixFacture({ email: EMAIL, ligneId: L1, prixFacture: 100 }),
    ]) await assert.rejects(appel());
    assert.equal(intrus.ouvertures.n, 0, 'la base n’est jamais ouverte pour un compte non autorisé');
  });

  test('S11 les outils : profils, schéma strict, les descriptions demandent l’accord, disent que rien n’est envoyé, exemples à partir de 100 €, aucun prénom', () => {
    assert.deepEqual(lister_contestations_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    for (const o of [contester_prix_achat, noter_resultat_contestation_achat, accepter_prix_facture_achat]) {
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS], o.nom);
      assert.equal(o.stricte, true, o.nom);
      assert.match(o.description, /accord/, o.nom);
      assert.match(o.description, /jamais seul/, o.nom);
      assert.match(o.description, /RIEN n'est envoyé au fournisseur/, o.nom);
      assert.match(o.description, /restaurer_depuis_audit ne l'annule pas/, o.nom);
      assert.ok(OUTILS_ACHATS.includes(o), o.nom);
    }
    assert.equal(lister_contestations_achat.stricte, true);
    assert.ok(OUTILS_ACHATS.includes(lister_contestations_achat));
    assert.match(contester_prix_achat.description, /montre à la personne l'article, le prix négocié, le prix facturé et l'écart/);
    assert.match(noter_resultat_contestation_achat.description, /l'ancien reste dans l'historique/);
    assert.match(accepter_prix_facture_achat.description, /devient le prix de référence/);
    // Schémas stricts : rien d'autre que les clés prévues ; « qui » n'est jamais une clé.
    const contester = z.strictObject(contester_prix_achat.schema);
    assert.equal(contester.safeParse({ ligneId: L1, prixFacture: 100 }).success, true);
    for (const mauvais of [{ ligneId: L1 }, { ligneId: L1, prixFacture: 0 }, { ligneId: '1 or 1=1', prixFacture: 100 }, { ligneId: L1, prixFacture: 100, qui: 'pirate@exemple.test' },
      { ligneId: L1, prixFacture: '100' }]) assert.equal(contester.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    assert.equal(z.strictObject(accepter_prix_facture_achat.schema).safeParse({ ligneId: L1, prixFacture: 100, decision: 'acceptee' }).success, false);
    const noter = z.strictObject(noter_resultat_contestation_achat.schema);
    assert.equal(noter.safeParse({ contestationId: C1, resultat: 'avoir_obtenu', montantObtenu: 50, note: 'Avoir reçu' }).success, true);
    assert.equal(noter.safeParse({ contestationId: C1, resultat: 'refuse' }).success, true);
    for (const mauvais of [{ contestationId: C1, resultat: 'obtenu' }, { contestationId: C1, resultat: 'avoir_obtenu', montantObtenu: 0 }, { contestationId: C1, resultat: 'refuse', note: '' },
      { contestationId: C1, resultat: 'refuse', note: 'x'.repeat(20_001) }, { contestationId: C1, resultat: 'refuse', qui: 'pirate@exemple.test' }]) {
      assert.equal(noter.safeParse(mauvais).success, false, JSON.stringify(mauvais).slice(0, 80));
    }
    const filtre = z.object(lister_contestations_achat.schema).shape.filtre;
    for (const f of ['en_cours', 'contestee', 'avoir_obtenu', 'refusee', 'toutes']) assert.equal(filtre.safeParse(f).success, true, f);
    assert.equal(filtre.safeParse('terminee').success, false, 'une contestation n’est jamais « terminée »');
    assert.equal(z.strictObject(lister_contestations_achat.schema).safeParse({ limite: 101 }).success, false);
    // Exemples chiffrés à partir de 100 € ; aucun texte à coller chez l'assistant ; aucun prénom.
    const textes = [lire_facture_achat, lister_contestations_achat, contester_prix_achat, noter_resultat_contestation_achat, accepter_prix_facture_achat].map((o) => o.description).join(' ');
    assert.match(lire_facture_achat.description, /depassementsPrix/);
    assert.match(textes, /facturé 100 €/);
    assert.doesNotMatch(textes, /\b(Jérôme|Ingrid|Charles|Marchand)\b/);
    assert.doesNotMatch(textes, /instructions personnalisées/);
  });

  test('S11 les mots des négociations sont corrigés : « terminee » = la décision a été remplacée ; dateFin = une information qui ne change rien', () => {
    for (const o of [lister_negociations_achat, noter_resultat_negociation_achat]) {
      assert.match(o.description, /terminee \(« Terminée » : la décision a été remplacée\)/, o.nom);
      assert.match(o.description, /dateFin : une information affichée, elle ne change rien/, o.nom);
      assert.doesNotMatch(o.description, /la date de fin du prix obtenu est passée/, o.nom);
    }
    assert.match(z.object(noter_resultat_negociation_achat.schema).shape.dateFin.description, /une information affichée, elle ne change rien/);
    // Les 17 outils d'avant gardent leur nom (rien de perdu) ; 4 de plus.
    assert.deepEqual(OUTILS_ACHATS.map((o) => o.nom), ['lister_factures_achat', 'lire_facture_achat', 'lister_chantiers_achat', 'lister_agences_achat', 'valider_facture_achat', 'refuser_facture_achat',
      'archiver_facture_achat', 'relier_facture_achat_chantier', 'creer_agence_achat', 'ajouter_facture_achat', 'marquer_test_facture_achat', 'demarquer_test_facture_achat',
      'lister_hausses_achat', 'decider_hausse_achat', 'lister_negociations_achat', 'noter_resultat_negociation_achat',
      'lister_contestations_achat', 'contester_prix_achat', 'noter_resultat_contestation_achat', 'accepter_prix_facture_achat', 'surcout_fournisseurs_achat']);
  });
});
