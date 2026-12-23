// 048 + 052 (« À négocier », PR 3b) : les négociations par l'assistant. lister_negociations_achat lit v_discussions (les cinq états, la facture d'origine, le prix convenu,
// la somme remboursée), puis v_negociations pour les mêmes décisions (article, fournisseur, unité, prix d'avant, « en jeu sur un an »), et la ligne totale de
// v_negociations_totaux (calculées par la base) ; noter_resultat_negociation_achat passe par le service des Achats (la même porte que l'écran).
// Sans 052 : v_negociations seule, l'état déduit, les champs nouveaux à null et une phrase ; sans 048 : aucune erreur. Faux `pg` en mémoire (tests/_achats-essai.js) ;
// adresses en exemple.test ; exemples à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { lister_negociations_achat, noter_resultat_negociation_achat, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS, OUTILS_ACHATS,
  noter_appel_negociation_achat, annuler_contact_negociation_achat, decider_hausse_achat, mettre_a_negocier_facture_achat, accepter_hausses_achat } from '../functions/src/mcp/outils/achats.js';
import { COLONNES_JOURNAL_NEGOCIATION, COLONNES_NEGOCIATIONS, COLONNES_NEGOCIATIONS_TOTAUX, COLONNES_DISCUSSIONS, COLONNES_DISCUSSIONS_SUIVI, MESSAGE_FOURNISSEUR_TROP_LARGE, MESSAGE_NEGOCIATIONS_ABSENTES, MESSAGE_A_NEGOCIER_ABSENT, MESSAGE_TERMINEES_SANS_052, FILTRES_NEGOCIATIONS } from '../functions/src/base/assistant-achats.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE, TEXTES_MANQUANTS } from '../js/modules/achatscommun/negociations.js';
import { RAISONS_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { service, fausseBase, donneesDeBase, EMAIL, id, F1, FONCTIONS } from './_achats-essai.js';
import { readFileSync } from 'node:fs';

const D1 = id(801), D2 = id(802), D3 = id(803), D4 = id(804), D5 = id(805), RES = id(901);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const neg = (decision, x) => ({ decision_id: decision, article_fournisseur_id: id(600 + Number(decision.slice(-3)) % 100), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg',
  unite_prix: 'sac', etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-11-20', en_retard: false, prix_avant: '105', date_avant: '2026-11-12',
  prix_moyen_avant: '101', mois_couverts_avant: '12', prix_obtenu: null, date_fin: null, note: null, quantite_periode: '120', mois_couverts: '12',
  en_jeu_an: '1200', en_jeu_an_moyen: '720', genre_en_jeu: 'surcout', jours_depuis: 13, decide_par: EMAIL, saisi_par: null, ...x });
/** Une ligne de v_discussions (052) : la même décision que `neg`, avec la facture d'origine (105 € facturés, prix de référence 100 €, 10 unités : écart 50 €). */
const disc = (decision, x) => ({ decision_id: decision, article_fournisseur_id: id(600 + Number(decision.slice(-3)) % 100), etat: 'a_negocier', decision_archivee_le: null,
  decide_par: EMAIL, decide_le: '2026-11-20T09:00:00Z', prix_decision: '105', contacte_le: null, contacte_par: null, facture_origine_id: F1, facture_origine_numero: 'FA-1042', facture_origine_date: '2026-11-12',
  prix_facture_origine: '105', quantite_origine: '10', ecart_demande: '50', prix_reference_garde: '100', resultat: null, prix_obtenu: null, somme_remboursee: null, ...x });
function avecNegociations(lignes, totaux = null, discussions = null) {
  const d = donneesDeBase();
  d.v_negociations = lignes;
  const colonnesEnPlus = { v_negociations: [...COLONNES_NEGOCIATIONS] };
  if (totaux) { d.v_negociations_totaux = totaux; colonnesEnPlus.v_negociations_totaux = [...COLONNES_NEGOCIATIONS_TOTAUX]; }
  if (discussions) { d.v_discussions = discussions; colonnesEnPlus.v_discussions = [...COLONNES_DISCUSSIONS]; }
  return fausseBase({ donnees: d, colonnesEnPlus });
}
/** Les cinq états d'une base avec 052 : à négocier, en discussion (le plus en jeu), accord (95 € et 50 € remboursés), refusée, terminée. */
const LIGNES = () => [
  neg(D1, {}),
  neg(D2, { en_jeu_an: '2000', en_jeu_an_moyen: '1500', fournisseur: 'Aciers Alpins', designation: 'Treillis soudé' }),
  neg(D3, { etat: 'negociee', prix_obtenu: '95', genre_en_jeu: 'economies', fournisseur: 'Comptoir Provençal', en_jeu_an: '600', en_jeu_an_moyen: '480', date_fin: '2027-03-31', note: 'Valable 3 mois' }),
  neg(D4, { etat: 'refusee' }),
  neg(D5, { etat: 'terminee', fin_le: '2026-11-30', en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null, decision_archivee_le: '2026-11-30T09:00:00Z' }),
];
const DISCUSSIONS = () => [
  disc(D1, {}),
  disc(D2, { etat: 'en_discussion', contacte_le: '2026-11-25T10:00:00Z', contacte_par: EMAIL }),
  disc(D3, { etat: 'accord', resultat: 'obtenu', prix_obtenu: '95', somme_remboursee: '50', contacte_le: '2026-11-25T10:00:00Z', contacte_par: EMAIL }),
  disc(D4, { etat: 'refusee', resultat: 'refuse', facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, prix_facture_origine: null, quantite_origine: null, ecart_demande: null, prix_reference_garde: null }),
  disc(D5, { etat: 'terminee', decision_archivee_le: '2026-11-30T09:00:00Z' }),
];
const TOTAUX = () => [{ total: true, nb_a_negocier: 2, nb_negociees: 1, economies_an: '600', economies_an_moyen: '480' },
  { total: false, nb_a_negocier: 1, nb_negociees: 0, economies_an: null, economies_an_moyen: null }];

describe('048 + 052 : « À négocier » par l’assistant', () => {
  test('3 N2-11 sans nouvelles depuis : la plus récente de la décision, d’un contact ou d’une note ; à relancer à partir de 7 jours (6 : pas encore) ; sans journal : null avec sa raison', async () => {
    const d = donneesDeBase();
    d.v_negociations = [neg(D1, { depuis: '2026-10-01' }), neg(D2, { depuis: '2026-10-01' })];
    d.v_discussions = [disc(D1, {}), disc(D2, { etat: 'en_discussion' })];
    const colonnesEnPlus = { v_negociations: [...COLONNES_NEGOCIATIONS], v_discussions: [...COLONNES_DISCUSSIONS] };
    const lire = async (avecJournal) => {
      const donnees = { ...d, ...(avecJournal ? { v_journal_negociation: [{ id: id(1), decision_id: D2, type: 'suivi', ecrit_le: '2026-12-01T09:00:00Z' }] } : {}) };
      const base = fausseBase({ donnees, colonnesEnPlus: { ...colonnesEnPlus, ...(avecJournal ? { v_journal_negociation: [...COLONNES_JOURNAL_NEGOCIATION] } : {}) } });
      const { s } = service({ base, maintenant: () => Date.parse('2026-12-07T09:00:00Z') });
      const r = await lister_negociations_achat.executer(contexte(s, {}));
      return new Map(r.negociations.map((n) => [n.decisionId, n]));
    };
    const avec = await lire(true);
    assert.deepEqual([avec.get(D1).aRelancer, avec.get(D1).joursSansNouvelles, avec.get(D1).derniereNouvelleLe], [true, 67, '2026-10-01']);
    assert.deepEqual([avec.get(D2).aRelancer, avec.get(D2).joursSansNouvelles, avec.get(D2).derniereNouvelleLe], [false, 6, '2026-12-01']);
    const sans = await lire(false);
    assert.deepEqual([sans.get(D1).aRelancer, sans.get(D1).joursSansNouvelles, sans.get(D1).raisonSansNouvelles], [null, null, BULLE_SANS_NOUVELLES_ILLISIBLE]);
  });

  test('NG-M1 lister avec 052 : en cours par défaut (à négocier, en discussion, accord), trié par « en jeu », facture d’origine, prix convenu, somme remboursée, contact ; totaux de la maison', async () => {
    const base = avecNegociations(LIGNES(), TOTAUX(), DISCUSSIONS());
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    assert.deepEqual(r.negociations.map((n) => [n.decisionId, n.etat, n.libelleEtat]), [[D2, 'en_discussion', 'En négociation'], [D1, 'a_negocier', 'À négocier'], [D3, 'accord', 'Terminé']],
      'les trois états en cours, le plus en jeu d’abord');
    const n = r.negociations.find((x) => x.decisionId === D1);
    assert.deepEqual([n.prixAvant, n.prixMoyenAvant, n.moisCouvertsAvant, n.enJeuAn, n.enJeuAnMoyen, n.genreEnJeu, n.unite], [105, 101, 12, 1200, 720, 'surcout', 'sac']);
    assert.deepEqual(n.factureOrigine, { factureId: F1, numero: 'FA-1042', date: '2026-11-12' });
    assert.deepEqual([n.prixReference, n.prixFacture, n.quantite, n.ecartDemande, n.prixConvenu, n.sommeRemboursee, n.contacteLe, n.contactePar], [100, 105, 10, 50, null, null, null, null]);
    const accord = r.negociations.find((x) => x.decisionId === D3);
    assert.deepEqual([accord.prixConvenu, accord.sommeRemboursee, accord.dateFin, accord.note, accord.contacteLe, accord.contactePar, accord.enJeuAn], [95, 50, '2027-03-31', 'Valable 3 mois', '2026-11-25T10:00:00Z', EMAIL, 600]);
    assert.deepEqual(r.totaux, { economiesAn: 600, economiesAnMoyen: 480, nbNegociees: 1, nbANegocier: 2 });
    assert.deepEqual([r.total, r.incomplet, r.message], [3, false, '3 négociation(s) pour ce filtre.']);
    for (const t of ['resultats_decisions', 'decisions_hausses', 'v_discussions_resultats', 'v_contestations']) assert.ok(!base.tablesLues().includes(t), `${t} n’est jamais lue`);
    // v_discussions d'abord, puis v_negociations pour les mêmes décisions seulement.
    const lectures = base.tablesLues().filter((t) => t === 'v_discussions' || t === 'v_negociations');
    assert.equal(lectures[0], 'v_discussions');
    // Les cinq états et « toutes ».
    for (const [filtre, attendu] of [['a_negocier', [D1]], ['en_discussion', [D2]], ['accord', [D3]], ['refusee', [D4]], ['terminee', [D5]]]) {
      const x = await lister_negociations_achat.executer(contexte(s, { filtre }));
      assert.deepEqual(x.negociations.map((l) => l.decisionId), attendu, filtre);
    }
    const toutes = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    assert.equal(toutes.negociations.length, 5);
    const refusee = toutes.negociations.find((x) => x.decisionId === D4);
    assert.deepEqual([refusee.factureOrigine, refusee.prixReference, refusee.prixFacture, refusee.quantite, refusee.ecartDemande], [null, null, null, null, null], 'une ligne venue d’une hausse : pas de facture d’origine');
    const t = await lister_negociations_achat.executer(contexte(s, { filtre: 'terminee' }));
    assert.deepEqual(t.negociations.map((x) => [x.decisionId, x.raisonEnJeu]), [[D5, 'plus comptées depuis le 30/11']]);
    // Une liste coupée le dit (jamais en silence).
    const coupe = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', limite: 2 }));
    assert.deepEqual([coupe.negociations.length, coupe.total, coupe.incomplet], [2, 5, true]);
  });

  test('NG-A4 « par qui » et ce que l’ancien outil donnait : misANegocierPar, resultatNotePar, joursDepuis, ecartUnitaire, ecartPct (prix facturé contre prix de référence, null s’il en manque un)', async () => {
    const lignes = LIGNES().map((l) => (l.decision_id === D3 ? { ...l, saisi_par: 'marc@exemple.test', jours_depuis: 20 } : l));
    const { s } = service({ base: avecNegociations(lignes, null, DISCUSSIONS()) });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    const parId = new Map(r.negociations.map((x) => [x.decisionId, x]));
    const d1 = parId.get(D1), d3 = parId.get(D3), d4 = parId.get(D4);
    assert.deepEqual([d1.misANegocierPar, d1.resultatNotePar, d1.joursDepuis], [EMAIL, null, 13]);
    assert.deepEqual([d3.resultatNotePar, d3.joursDepuis], ['marc@exemple.test', 20]);
    assert.deepEqual([d1.ecartUnitaire, d1.ecartPct], [5, 5], '105 € facturés contre 100 € de référence');
    assert.deepEqual([d4.ecartUnitaire, d4.ecartPct], [null, null], 'sans facture d’origine : null');
    for (const nom of ['joursDepuis', 'misANegocierPar', 'resultatNotePar', 'ecartUnitaire', 'ecartPct']) assert.match(lister_negociations_achat.description, new RegExp(nom), nom);
    // Sans 052 : « qui » vient de v_negociations.
    const sans = await lister_negociations_achat.executer(contexte(service({ base: avecNegociations(lignes) }).s, { filtre: 'toutes' }));
    const s3 = sans.negociations.find((x) => x.decisionId === D3);
    assert.deepEqual([s3.misANegocierPar, s3.resultatNotePar, s3.joursDepuis, s3.ecartPct], [EMAIL, 'marc@exemple.test', 20, null]);
  });

  test('NG-A5 D1 fournisseur : plus de 1000 lignes → incomplet et une phrase ; un fournisseur sans aucune décision garde les totaux de la maison', async () => {
    const beaucoup = Array.from({ length: 1000 }, (_, i) => neg(id(5000 + i), {}));
    const base = avecNegociations([...beaucoup, ...LIGNES()], TOTAUX(), DISCUSSIONS());
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: 'matériaux du sud', limite: 100 }));
    assert.equal(r.incomplet, true);
    assert.ok(r.message.includes(MESSAGE_FOURNISSEUR_TROP_LARGE), r.message);
    assert.equal(MESSAGE_FOURNISSEUR_TROP_LARGE, 'Plus de 1000 lignes pour ce fournisseur : précise le fournisseur.');
    const vide = await lister_negociations_achat.executer(contexte(service({ base: avecNegociations(LIGNES(), TOTAUX(), DISCUSSIONS()) }).s, { filtre: 'toutes', fournisseur: 'inconnu' }));
    assert.deepEqual([vide.negociations, vide.total, vide.incomplet], [[], 0, false]);
    assert.deepEqual(vide.totaux, { economiesAn: 600, economiesAnMoyen: 480, nbNegociees: 1, nbANegocier: 2 }, 'les totaux sont ceux de toute la maison');
  });

  test('NG-D2 un refus dont la décision est archivée est « Terminée » avec sa raison ; un accord sans économie dit pourquoi', async () => {
    const lignes = [neg(D4, { etat: 'refusee', decision_archivee_le: '2026-11-25T09:00:00Z', reference_decision_id: id(77), en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: 'surcout' }),
      neg(D3, { etat: 'negociee', prix_avant: '105', prix_obtenu: '105', genre_en_jeu: 'economies', en_jeu_an: null, en_jeu_an_moyen: null })];
    const dis = [disc(D4, { etat: 'terminee', resultat: 'refuse', decision_archivee_le: '2026-11-25T09:00:00Z' }),
      disc(D3, { etat: 'accord', resultat: 'obtenu', prix_obtenu: '105', somme_remboursee: '50' })];
    const { s } = service({ base: avecNegociations(lignes, null, dis) });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    const parId = new Map(r.negociations.map((x) => [x.decisionId, x]));
    assert.deepEqual([parId.get(D4).etat, parId.get(D4).libelleEtat], ['terminee', 'Terminé'], 'l’état vient de v_discussions : un refus remplacé est terminé');
    assert.equal(parId.get(D4).enJeuAn, null);
    assert.ok(parId.get(D4).raisonEnJeu, 'une raison, jamais un montant muet');
    assert.deepEqual([parId.get(D3).etat, parId.get(D3).prixConvenu, parId.get(D3).sommeRemboursee, parId.get(D3).enJeuAn], ['accord', 105, 50, null]);
    assert.equal(parId.get(D3).raisonEnJeu, TEXTES_MANQUANTS.pasDEconomie);
  });

  test('NG-M2 filtre fournisseur « contient » (avec 052) : jokers tapés gardés littéraux (C22) ; aucun fournisseur : aucune ligne', async () => {
    const base = avecNegociations(LIGNES(), null, DISCUSSIONS());
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: 'provençal' }));
    assert.deepEqual(r.negociations.map((x) => x.decisionId), [D3]);
    assert.deepEqual([r.total, r.incomplet], [1, false]);
    const joker = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: '%' }));
    assert.deepEqual([joker.negociations, joker.total], [[], 0], '« % » tapé n’est pas un joker');
    assert.equal(r.totaux, null, 'sans la vue des totaux : null, sans erreur');
    const alpins = await lister_negociations_achat.executer(contexte(s, { fournisseur: 'alpins' }));
    assert.deepEqual(alpins.negociations.map((x) => x.decisionId), [D2], 'le filtre d’état et le fournisseur se combinent');
  });

  test('NG-M3 sans la vue (048 pas installée) : aucune ligne, une phrase, aucune erreur ; filtres de l’ancienne façon refusés', async () => {
    const { s, base } = service({ base: fausseBase() });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    assert.deepEqual([r.negociations, r.total, r.message], [[], 0, MESSAGE_NEGOCIATIONS_ABSENTES]);
    assert.ok(!base.tablesLues().includes('v_negociations'));
    for (const mauvais of ['contestee', 'negociee', 'avoir_obtenu']) await assert.rejects(s.listerNegociations({ email: EMAIL, filtre: mauvais }), (e) => e.code === 'filtre_inconnu', mauvais);
    assert.deepEqual([...FILTRES_NEGOCIATIONS], ['en_cours', 'a_negocier', 'en_discussion', 'accord', 'refusee', 'terminee', 'toutes']);
  });

  test('NG-M8 note de suivi (053) : avec la vue, noteSuivi, noteSuiviLe et noteSuiviPar sont rendus pour la ligne qui en a une ; sans la vue, les trois valent null et la vue n’est jamais lue', async () => {
    const d = donneesDeBase();
    d.v_negociations = LIGNES(); d.v_negociations_totaux = TOTAUX(); d.v_discussions = DISCUSSIONS();
    d.v_discussions_suivi = [{ decision_id: D1, note_suivi: '3 déc. e-mail envoyé', note_suivi_le: '2026-12-03T09:00:00Z', note_suivi_par: EMAIL }];
    const base = fausseBase({ donnees: d, colonnesEnPlus: { v_negociations: [...COLONNES_NEGOCIATIONS], v_negociations_totaux: [...COLONNES_NEGOCIATIONS_TOTAUX], v_discussions: [...COLONNES_DISCUSSIONS], v_discussions_suivi: [...COLONNES_DISCUSSIONS_SUIVI] } });
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    const n1 = r.negociations.find((x) => x.decisionId === D1);
    assert.deepEqual([n1.noteSuivi, n1.noteSuiviLe, n1.noteSuiviPar, n1.etat], ['3 déc. e-mail envoyé', '2026-12-03T09:00:00Z', EMAIL, 'a_negocier'], 'la note n’a pas changé l’état');
    const n2 = r.negociations.find((x) => x.decisionId === D2);
    assert.deepEqual([n2.noteSuivi, n2.noteSuiviLe, n2.noteSuiviPar], [null, null, null]);
    // Base sans 053 : la vue n'existe pas, rien ne casse.
    const sans = avecNegociations(LIGNES(), TOTAUX(), DISCUSSIONS());
    const { s: s2 } = service({ base: sans });
    const r2 = await lister_negociations_achat.executer(contexte(s2, {}));
    assert.ok(r2.negociations.length > 0);
    for (const n of r2.negociations) assert.deepEqual([n.noteSuivi, n.noteSuiviLe, n.noteSuiviPar], [null, null, null]);
    assert.ok(!sans.tablesLues().includes('v_discussions_suivi'), 'la vue absente n’est jamais lue');
  });

  test('NG-M9 note de suivi (053) : dès qu\'un résultat est noté, noteSuivi, noteSuiviLe et noteSuiviPar valent null (la note du résultat est `note`) ; la description le dit', async () => {
    const d = donneesDeBase();
    d.v_negociations = LIGNES(); d.v_negociations_totaux = TOTAUX(); d.v_discussions = DISCUSSIONS();
    d.v_discussions_suivi = [{ decision_id: D1, note_suivi: 'e-mail envoyé', note_suivi_le: '2026-12-03T09:00:00Z', note_suivi_par: EMAIL },
      { decision_id: D3, note_suivi: 'ancienne note de suivi, avant l’accord', note_suivi_le: '2026-12-01T09:00:00Z', note_suivi_par: EMAIL }];
    const base = fausseBase({ donnees: d, colonnesEnPlus: { v_negociations: [...COLONNES_NEGOCIATIONS], v_negociations_totaux: [...COLONNES_NEGOCIATIONS_TOTAUX], v_discussions: [...COLONNES_DISCUSSIONS], v_discussions_suivi: [...COLONNES_DISCUSSIONS_SUIVI] } });
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    const sans = r.negociations.find((x) => x.decisionId === D3);
    assert.ok(['accord', 'refusee', 'terminee'].includes(sans.etat) && (sans.prixConvenu !== null || sans.etat !== 'a_negocier'), 'D3 est une ligne avec résultat');
    assert.deepEqual([sans.noteSuivi, sans.noteSuiviLe, sans.noteSuiviPar], [null, null, null]);
    assert.equal(r.negociations.find((x) => x.decisionId === D1).noteSuivi, 'e-mail envoyé', 'sans résultat, la note reste');
    assert.match(lister_negociations_achat.description, /dès qu'un résultat est noté/);
  });

  test('NG-M3b sans 052 (v_negociations seule) : l’état est déduit, les champs nouveaux sont null, une phrase dit que « À négocier » n’est pas encore installé ; aucune lecture de v_discussions', async () => {
    const base = avecNegociations(LIGNES(), TOTAUX());
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    assert.deepEqual(r.negociations.map((n) => [n.decisionId, n.etat, n.libelleEtat]).sort(), [[D1, 'a_negocier', 'À négocier'], [D2, 'a_negocier', 'À négocier'], [D3, 'accord', 'Terminé']].sort());
    assert.match(r.message, new RegExp(`^${MESSAGE_A_NEGOCIER_ABSENT}`));
    assert.match(r.message, /3 négociation\(s\)/);
    const n = r.negociations.find((x) => x.decisionId === D3);
    assert.deepEqual([n.factureOrigine, n.prixReference, n.prixFacture, n.quantite, n.ecartDemande, n.sommeRemboursee, n.contacteLe, n.contactePar], [null, null, null, null, null, null, null, null]);
    assert.equal(n.prixConvenu, 95, 'le prix convenu vient de v_negociations');
    assert.ok(!base.tablesLues().includes('v_discussions'), 'la vue absente n’est jamais lue');
    const toutes = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    assert.deepEqual(new Map(toutes.negociations.map((x) => [x.decisionId, x.etat])), new Map([[D1, 'a_negocier'], [D2, 'a_negocier'], [D3, 'accord'], [D4, 'refusee'], [D5, 'terminee']]));
    const accord = await lister_negociations_achat.executer(contexte(s, { filtre: 'accord' }));
    assert.deepEqual(accord.negociations.map((x) => x.decisionId), [D3]);
    const discussion = await lister_negociations_achat.executer(contexte(s, { filtre: 'en_discussion' }));
    assert.deepEqual([discussion.negociations, discussion.total], [[], 0], 'sans 052 personne n’est « en discussion »');
    assert.deepEqual(r.totaux, { economiesAn: 600, economiesAnMoyen: 480, nbNegociees: 1, nbANegocier: 2 });
  });

  test('R5c sans 052, le filtre « terminee » dit qu’une ligne terminée peut n’apparaître que sous « toutes » (un refus dont la décision est archivée) ; les autres filtres ne le disent pas ; avec 052 la phrase n’existe pas', async () => {
    const { s } = service({ base: avecNegociations(LIGNES(), TOTAUX()) });
    const terminee = await lister_negociations_achat.executer(contexte(s, { filtre: 'terminee' }));
    assert.ok(terminee.message.includes(MESSAGE_TERMINEES_SANS_052), terminee.message);
    assert.match(MESSAGE_TERMINEES_SANS_052, /certaines lignes terminées n.apparaissent que sous le filtre « toutes »/);
    for (const filtre of ['en_cours', 'accord', 'refusee', 'toutes']) assert.ok(!(await lister_negociations_achat.executer(contexte(s, { filtre }))).message.includes(MESSAGE_TERMINEES_SANS_052), filtre);
    const avec = service({ base: avecNegociations(LIGNES(), TOTAUX(), DISCUSSIONS()) });
    assert.ok(!(await lister_negociations_achat.executer(contexte(avec.s, { filtre: 'terminee' }))).message.includes(MESSAGE_TERMINEES_SANS_052), 'avec 052');
  });

  test('NG-M4 « note que j’ai obtenu 95 € » : une seule fonction de la base, par la porte, qui = la personne, par où = assistant:claude ; rend resultatId', async () => {
    const base = avecNegociations(LIGNES(), null, DISCUSSIONS());
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (sql.includes('"noter_resultat_decision"') ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: RES }] }) : lire(sql, v)) }; };
    const { s } = service({ base });
    const r = await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D1, prixConvenu: 95 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, decisionId: D1, resultat: 'obtenu', resultatId: RES });
    const appels = base.journal.filter((j) => j.sql.includes('"noter_resultat_decision"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0].valeurs, [D1, 'obtenu', 95, null, null, EMAIL]);
    // 079 : plus de refus ; « le fournisseur ne baisse pas » = le prix qu'on va payer, noté comme un accord.
    await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D4, prixConvenu: 100, note: 'Le fournisseur ne baisse pas' }));
    assert.deepEqual(base.journal.filter((j) => j.sql.includes('"noter_resultat_decision"'))[1].valeurs, [D4, 'obtenu', 100, null, 'Le fournisseur ne baisse pas', EMAIL]);
  });

  test('NG-M5 les outils : lecture pour les profils de lecture, écriture pour les profils d’écriture ; schéma strict (prixConvenu, sommeRemboursee) ; les descriptions demandent l’accord', () => {
    assert.deepEqual(lister_negociations_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(noter_resultat_negociation_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(noter_resultat_negociation_achat.stricte, true);
    assert.equal(lister_negociations_achat.stricte, true);
    const schema = z.strictObject(noter_resultat_negociation_achat.schema);
    const bon = { decisionId: D1, prixConvenu: 95, sommeRemboursee: 50, dateFin: '2027-03-31', note: 'Valable 3 mois' };
    assert.equal(schema.safeParse(bon).success, true);
    assert.equal(schema.safeParse({ decisionId: D1, prixConvenu: 95 }).success, true, 'la somme est facultative');
    // 079 (N2-12) : plus de « resultat » (ni refus) ; le prix convenu est obligatoire.
    for (const mauvais of [{ decisionId: D1, resultat: 'refuse' }, { ...bon, resultat: 'obtenu' }, { decisionId: D1 }, { ...bon, prixConvenu: 0 }, { ...bon, sommeRemboursee: 0 }, { ...bon, sommeRemboursee: -5 }, { ...bon, dateFin: '31/03/2027' }, { ...bon, note: '' },
      { ...bon, note: 'x'.repeat(20_001) }, { ...bon, qui: 'pirate@exemple.test' }, { ...bon, decisionId: '1 or 1=1' }, { decisionId: D1, prixObtenu: 95 }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais).slice(0, 80));
    }
    assert.match(noter_resultat_negociation_achat.description, /accord/);
    assert.match(noter_resultat_negociation_achat.description, /ne note jamais seul/);
    assert.match(noter_resultat_negociation_achat.description, /l'ancien reste dans l'historique/);
    assert.doesNotMatch(noter_resultat_negociation_achat.description, /plus bas que prixAvant|pas déjà passée/, 'les anciennes règles ne sont plus dites : la base fait foi');
    const filtre = z.object(lister_negociations_achat.schema).shape.filtre;
    for (const f of ['en_cours', 'a_negocier', 'en_discussion', 'accord', 'refusee', 'terminee', 'toutes']) assert.equal(filtre.safeParse(f).success, true, f);
    for (const f of ['contestee', 'negociee', 'avoir_obtenu']) assert.equal(filtre.safeParse(f).success, false, f);
    assert.equal(z.strictObject(lister_negociations_achat.schema).safeParse({ limite: 101 }).success, false);
    assert.ok(OUTILS_ACHATS.includes(lister_negociations_achat) && OUTILS_ACHATS.includes(noter_resultat_negociation_achat));
    assert.doesNotMatch(lister_negociations_achat.description + noter_resultat_negociation_achat.description, /changer_fournisseur|Changer de fournisseur/);
    // Règle unique : la date de fin est une information (« Accord valable jusqu'au ») ; « terminee » = la décision a été remplacée.
    for (const o of [lister_negociations_achat, noter_resultat_negociation_achat]) {
      assert.match(o.description, /terminee \(« Terminé » : la décision a été remplacée\)/, o.nom);
      assert.match(o.description, /Accord valable jusqu'au/, o.nom);
      assert.match(o.description, /une simple information affichée, elle ne change rien/, o.nom);
      assert.doesNotMatch(o.description, /la date de fin du prix obtenu est passée/, o.nom);
    }
    assert.match(z.object(noter_resultat_negociation_achat.schema).shape.dateFin.description, /une information affichée, elle ne change rien/);
    assert.match(lister_negociations_achat.description, /les lignes les plus récentes/, 'le tri « plus récentes d’abord » quand la liste est coupée est dit');
    assert.match(lister_negociations_achat.description, /nbANegocier compte aussi les lignes « En négociation »/);
  });

  test('NG-M6 les mots des données manquantes viennent du fichier commun (mêmes mots que l’écran)', async () => {
    const lignes = [neg(D2, { etat: 'negociee', quantite_periode: '0', en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: 'economies' }),
      neg(D3, { etat: 'terminee', terminee_sans_resultat: true, en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null })];
    const { s } = service({ base: avecNegociations(lignes) });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    const parId = new Map(r.negociations.map((x) => [x.decisionId, x]));
    assert.equal(parId.get(D2).raisonEnJeu, TEXTES_MANQUANTS.economiesSansAchat);
    assert.equal(parId.get(D3).raisonEnJeu, TEXTES_MANQUANTS.termineeSansResultat);
  });
  test('NG-M7 le surcoût absent d’une ligne « à négocier » ou « refusée » a toujours une raison en français (jamais enJeuAn null muet)', async () => {
    const sans = { en_jeu_an: null, en_jeu_an_moyen: null, surcout_an: null, surcout_an_moyen: null };
    const lignes = [neg(D1, { ...sans, reference_decision_id: null }),
      neg(D2, { ...sans, reference_decision_id: id(77) }),
      neg(D3, { ...sans, etat: 'refusee', decision_archivee_le: '2026-11-25T09:00:00Z', reference_decision_id: id(77) }),
      neg(D4, { ...sans, etat: 'refusee', prix_moyen_avant: null, reference_decision_id: id(77) })];
    const { s } = service({ base: avecNegociations(lignes) });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    const parId = new Map(r.negociations.map((x) => [x.decisionId, x]));
    assert.equal(parId.get(D1).enJeuAn, null);
    assert.equal(parId.get(D1).raisonEnJeu, TEXTES_MANQUANTS.nonRapproche);
    assert.equal(parId.get(D1).raisonEnJeuMoyen, TEXTES_MANQUANTS.nonRapproche);
    assert.equal(parId.get(D2).raisonEnJeu, RAISONS_SURCOUT.C1.texte);
    assert.equal(parId.get(D2).raisonEnJeuMoyen, RAISONS_SURCOUT.C3.texte);
    assert.equal(parId.get(D3).raisonEnJeu, TEXTES_MANQUANTS.decisionRemplacee);
    assert.equal(parId.get(D4).raisonEnJeuMoyen, RAISONS_SURCOUT.C4.texte);
    for (const x of r.negociations) assert.ok(x.enJeuAn !== null || x.raisonEnJeu, `${x.decisionId} : un montant ou une raison`);
  });
});

describe('079 (N2) : noter un appel et annuler un contact par l’assistant ; plus de refus proposé', () => {
  const FOU = id(701), APPEL = id(951);
  const FONCTIONS_079 = [...FONCTIONS,
    { nom: 'noter_appel_fournisseur', ensemble: false, composite: false, vide: false, noms: ['p_fournisseur_id', 'p_note', 'p_prix', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'jsonb', 'text', 'uuid'] },
    { nom: 'annuler_contacts_groupes', ensemble: false, composite: false, vide: true, noms: ['p_decision_ids', 'p_qui', 'p_appel_id', 'p_qui_id'], modes: [], types: ['uuid[]', 'text', 'uuid', 'uuid'] },
  ];
  /** Une base avec 079 : chaque appel à `nom` est noté et rend `rendu`. */
  const baseAvec = (nom, rendu, fonctions = FONCTIONS_079) => {
    const base = fausseBase({ fonctions });
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (sql.includes(`"${nom}"`) ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: rendu }] }) : lire(sql, v)) }; };
    return base;
  };

  test('N2-13 noter_appel_negociation_achat : une seule fonction de la base, par la porte, qui = la personne, par où = assistant:claude ; rend le résumé par article', async () => {
    const base = baseAvec('noter_appel_fournisseur', { appel_id: APPEL, articles: [{ decision_id: D1, ferme: true, prix: 102, a_relancer_le: null }, { decision_id: D2, ferme: false, prix: null, a_relancer_le: '2026-12-18' }] });
    const { s } = service({ base });
    const r = await noter_appel_negociation_achat.executer(contexte(s, { fournisseurId: FOU, note: 'Baisse sur le ciment, rien sur le treillis', prix: [{ decisionId: D1, prix: 102 }] },
      { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, fournisseurId: FOU, appelId: APPEL, articles: [{ decisionId: D1, ferme: true, prixConvenu: 102, aRelancerLe: null }, { decisionId: D2, ferme: false, prixConvenu: null, aRelancerLe: '2026-12-18' }] });
    const appels = base.journal.filter((j) => j.sql.includes('"noter_appel_fournisseur"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0].valeurs, [FOU, 'Baisse sur le ciment, rien sur le treillis', JSON.stringify([{ decision_id: D1, prix: 102 }]), EMAIL]);
    // Une note seule : pas de prix envoyé.
    await noter_appel_negociation_achat.executer(contexte(s, { fournisseurId: FOU, note: 'Rappeler lundi' }));
    assert.deepEqual(base.journal.filter((j) => j.sql.includes('"noter_appel_fournisseur"'))[1].valeurs, [FOU, 'Rappeler lundi', null, EMAIL]);
    // Schéma strict ; profils d'écriture ; ajouté à la fin des outils.
    const schema = z.strictObject(noter_appel_negociation_achat.schema);
    assert.equal(schema.safeParse({ fournisseurId: FOU, prix: [{ decisionId: D1, prix: 120 }] }).success, true, 'un prix plus cher passe');
    for (const m of [{ fournisseurId: FOU, note: '' }, { fournisseurId: FOU, prix: [{ decisionId: D1, prix: 0 }] }, { fournisseurId: FOU, prix: [{ decisionId: D1, prix: 5, qui: 'x' }] },
      { fournisseurId: FOU, note: 'ok', email: 'pirate@exemple.test' }, { note: 'ok' }]) assert.equal(schema.safeParse(m).success, false, JSON.stringify(m));
    for (const o of [noter_appel_negociation_achat, annuler_contact_negociation_achat]) {
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS]);
      assert.equal(o.stricte, true);
    }
    assert.deepEqual(OUTILS_ACHATS.slice(-2), [noter_appel_negociation_achat, annuler_contact_negociation_achat]);
    assert.match(noter_appel_negociation_achat.description, /obtiens son accord/);
    assert.match(noter_appel_negociation_achat.description, /Un prix plus cher que le dernier payé est accepté/);
  });

  test('N2-09 annuler_contact_negociation_achat : annuler_contacts_groupes avec UNE décision, par la porte ; base sans 079 : la phrase « pas encore installée »', async () => {
    const base = baseAvec('annuler_contacts_groupes', null);
    const { s } = service({ base });
    const r = await annuler_contact_negociation_achat.executer(contexte(s, { decisionId: D1 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, decisionId: D1 });
    assert.deepEqual(base.journal.filter((j) => j.sql.includes('"annuler_contacts_groupes"'))[0].valeurs, [[D1], EMAIL]);
    const { s: sans } = service({ base: fausseBase() });
    await assert.rejects(annuler_contact_negociation_achat.executer(contexte(sans, { decisionId: D1 })), /La note d’appel n’est pas encore installée/);
    await assert.rejects(noter_appel_negociation_achat.executer(contexte(sans, { fournisseurId: FOU, note: 'x' })), /La note d’appel n’est pas encore installée/);
  });

  test('N2-14 plus aucune description ne propose de noter un refus ; la relance dit 7 jours partout ; le filtre « refusee » reste, décrit comme ancien', () => {
    const toutes = OUTILS_ACHATS.map((o) => `${o.description} ${JSON.stringify(Object.keys(o.schema ?? {}))}`).join(' ');
    assert.doesNotMatch(toutes, /Le fournisseur refuse|ou refuse \(|accord ou refus|ou un refus du fournisseur/);
    assert.equal('resultat' in noter_resultat_negociation_achat.schema, false);
    assert.match(noter_resultat_negociation_achat.description, /Il n'y a pas de refus à noter/);
    assert.match(decider_hausse_achat.description, /une négociation déjà terminée, une NOUVELLE est créée/);
    assert.doesNotMatch(mettre_a_negocier_facture_achat.description, /un refus noté/);
    assert.match(lister_negociations_achat.description, /anciennes négociations terminées sans nouveau prix/);
    assert.doesNotMatch(toutes, /30 jours/);
    const ici = new URL('../', import.meta.url);
    assert.doesNotMatch(readFileSync(new URL('js/modules/achatsarticles/vue-negociations.js', ici), 'utf8'), /30 jours/);
    assert.match(readFileSync(new URL('docs/modules-achats.md', ici), 'utf8'), /à partir de 7 jours/);
  });
});

describe('118 (NG1) : accepter les N hausses d’un coup par l’assistant (NG-12k)', () => {
  const A1 = id(711), A2 = id(712), A3 = id(713), DEC1 = id(961), DEC2 = id(962);
  const HAUSSES = [{ articleFournisseurId: A1, dateDernier: '2026-11-20', prixDernier: 112 }, { articleFournisseurId: A2, dateDernier: '2026-11-21', prixDernier: 112.5 }];
  /** Une base avec 118 : chaque appel à accepter_hausses est noté ; `panne` (une erreur Postgres) est levée à la place de la réponse. */
  const baseAvec118 = (rendu, panne = null) => {
    const base = fausseBase({ fonctions: FONCTIONS });
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => {
      const cx = await vrai(...a); const lire = cx.interroger;
      return { ...cx, interroger: async (sql, v) => {
        if (!sql.includes('"accepter_hausses"')) return lire(sql, v);
        base.journal.push({ sql, valeurs: v });
        if (panne) throw panne;
        return { rows: [{ valeur: rendu }] };
      } };
    };
    return base;
  };
  const refusDe = (detail, hint) => Object.assign(new Error('texte interne de pg : facture 1234 secrète'), { code: 'P0001', detail, ...(hint ? { hint } : {}) });

  test('NG-12k accepter_hausses_achat : une seule fonction de la base, par la porte, qui = la personne, par où = assistant:claude ; rend nb et decisionIds dans l’ordre ; un lot compte UNE écriture du jeton', async () => {
    const base = baseAvec118({ decision_ids: [DEC1, DEC2], nb: 2 });
    const { s } = service({ base });
    let reservees = 0;
    const r = await accepter_hausses_achat.executer(contexte(s, { hausses: HAUSSES }, { acteur: 'claude-ai-essai', reserverEcriture: async () => { reservees += 1; } }));
    assert.deepEqual(r, { ok: true, nb: 2, decisionIds: [DEC1, DEC2] });
    assert.equal(reservees, 1, 'un lot de N articles compte une écriture, comme noter_appel_negociation_achat');
    const appels = base.journal.filter((j) => j.sql.includes('"accepter_hausses"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(JSON.parse(appels[0].valeurs[0]), [{ article_fournisseur_id: A1, date_prix_vu: '2026-11-20', prix_vu: 112 }, { article_fournisseur_id: A2, date_prix_vu: '2026-11-21', prix_vu: 112.5 }]);
    assert.equal(appels[0].valeurs[1], EMAIL);
    const reglage = base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(reglage.valeurs[1], EMAIL);
    assert.equal(reglage.valeurs[4], 'assistant:claude');
    assert.ok(base.journal.some((j) => j.sql === 'set local role porte'), 'rôle porte');
  });

  test('NG-12k le refus prix_change rend l’identifiant de l’article à l’assistant, avec la phrase du lot ; rien d’autre de la base', async () => {
    const { s } = service({ base: baseAvec118(null, refusDe('prix_change', A3)) });
    await assert.rejects(accepter_hausses_achat.executer(contexte(s, { hausses: HAUSSES })), (e) => {
      assert.equal(e.code, 'prix_change');
      assert.equal(e.articleFournisseurId, A3);
      assert.match(e.message, /Le prix d’un des articles a changé depuis l’affichage : relis-les\. Article en cause : /);
      assert.ok(e.message.endsWith(`Article en cause : ${A3}.`));
      assert.doesNotMatch(e.message, /secrète|pg/);
      return true;
    });
    // Sans article en cause (hint absent ou illisible) : la phrase seule, aucune propriété inventée.
    for (const hint of [null, 'pas un identifiant']) {
      const { s: s2 } = service({ base: baseAvec118(null, refusDe('pas_en_hausse', hint)) });
      await assert.rejects(accepter_hausses_achat.executer(contexte(s2, { hausses: HAUSSES })), (e) => e.code === 'pas_en_hausse' && !('articleFournisseurId' in e) && !/Article en cause/.test(e.message));
    }
  });

  test('NG-12k base sans 118 : « pas encore installé » ; compte non autorisé ou jeton sans e-mail : refusé avant la base', async () => {
    const { s } = service({ base: fausseBase({ fonctions: FONCTIONS.filter((f) => f.nom !== 'accepter_hausses') }) });
    await assert.rejects(accepter_hausses_achat.executer(contexte(s, { hausses: HAUSSES })), /Accepter plusieurs hausses d’un coup n’est pas encore installé/);
    const base = baseAvec118({ decision_ids: [], nb: 0 });
    const { s: s2 } = service({ base });
    await assert.rejects(accepter_hausses_achat.executer({ ...contexte(s2, { hausses: HAUSSES }), email: '' }));
    assert.equal(base.journal.filter((j) => j.sql.includes('"accepter_hausses"')).length, 0);
  });

  test('NG-12k l’outil : profils d’écriture, strict, juste après decider_hausse_achat ; 1 à 25 articles, les mêmes noms que decider_hausse_achat ; la description demande l’accord, avertit « négociation CLOSE » et dit ce que compte nb', () => {
    assert.deepEqual(accepter_hausses_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(accepter_hausses_achat.stricte, true);
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    assert.equal(noms.indexOf('accepter_hausses_achat'), noms.indexOf('decider_hausse_achat') + 1);
    const schema = z.strictObject(accepter_hausses_achat.schema);
    const bon = { hausses: HAUSSES };
    assert.equal(schema.safeParse(bon).success, true);
    assert.equal(schema.safeParse({ hausses: Array.from({ length: 25 }, (_, i) => ({ ...HAUSSES[0], articleFournisseurId: id(2000 + i) })) }).success, true);
    for (const mauvais of [{}, { hausses: [] }, { hausses: Array.from({ length: 26 }, (_, i) => ({ ...HAUSSES[0], articleFournisseurId: id(2000 + i) })) },
      { ...bon, qui: 'pirate@exemple.test' }, { ...bon, email: 'pirate@exemple.test' }, { hausses: [{ ...HAUSSES[0], decision: 'acceptee' }] }, { hausses: [{ ...HAUSSES[0], prixDernier: 0 }] },
      { hausses: [{ ...HAUSSES[0], dateDernier: '20/11/2026' }] }, { hausses: [{ ...HAUSSES[0], articleFournisseurId: '1 or 1=1' }] }, { hausses: [(({ prixDernier, ...x }) => x)(HAUSSES[0])] }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    }
    const d = accepter_hausses_achat.description;
    assert.match(d, /accord/);
    assert.match(d, /TOUT OU RIEN/);
    assert.match(d, /1 à 25 hausses/);
    assert.match(d, /la CLÔT, sans retour possible/);
    assert.match(d, /liste ces articles à part et obtiens l'accord de la personne AVANT d'appeler/);
    assert.match(d, /nb = le nombre d'articles du lot \(pas le nombre de lignes écrites/);
    assert.match(d, /restaurer_depuis_audit ne l'annule pas/);
  });
});

