// 048 (négociation des hausses, partie 1) : les négociations par l'assistant. lister_negociations_achat lit v_negociations et la ligne totale de
// v_negociations_totaux (calculées par la base) ; noter_resultat_negociation_achat passe par le service des Achats (la même porte que l'écran).
// Sans la vue (048 pas installée) : aucune erreur. Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test ; exemples à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { lister_negociations_achat, noter_resultat_negociation_achat, PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS, OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { COLONNES_NEGOCIATIONS, COLONNES_NEGOCIATIONS_TOTAUX, MESSAGE_NEGOCIATIONS_ABSENTES } from '../functions/src/base/assistant-achats.js';
import { TEXTES_MANQUANTS } from '../js/modules/achatscommun/negociations.js';
import { RAISONS_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { service, fausseBase, donneesDeBase, EMAIL, id } from './_achats-essai.js';

const D1 = id(801), D2 = id(802), D3 = id(803), D4 = id(804), RES = id(901);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const neg = (decision, x) => ({ decision_id: decision, article_fournisseur_id: id(600 + Number(decision.slice(-3)) % 100), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg',
  unite_prix: 'sac', etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: '2026-11-20', en_retard: false, prix_avant: '105', date_avant: '2026-11-12',
  prix_moyen_avant: '101', mois_couverts_avant: '12', prix_obtenu: null, date_fin: null, note: null, quantite_periode: '120', mois_couverts: '12',
  en_jeu_an: '1200', en_jeu_an_moyen: '720', genre_en_jeu: 'surcout', ...x });
function avecNegociations(lignes, totaux = null) {
  const d = donneesDeBase();
  d.v_negociations = lignes;
  const colonnesEnPlus = { v_negociations: [...COLONNES_NEGOCIATIONS] };
  if (totaux) { d.v_negociations_totaux = totaux; colonnesEnPlus.v_negociations_totaux = [...COLONNES_NEGOCIATIONS_TOTAUX]; }
  return fausseBase({ donnees: d, colonnesEnPlus });
}
const LIGNES = () => [
  neg(D1, {}),
  neg(D2, { etat: 'negociee', prix_obtenu: '95', genre_en_jeu: 'economies', fournisseur: 'Comptoir Provençal' }),
  neg(D3, { etat: 'terminee', fin_le: '2026-11-30', en_jeu_an: null, en_jeu_an_moyen: null, genre_en_jeu: null }),
  neg(D4, { etat: 'refusee' }),
];

describe('048 : les négociations par l’assistant', () => {
  test('NG-M1 lister : en cours par défaut (à négocier et négociée), libellés, prix et montants en nombres ; totaux de la maison', async () => {
    const base = avecNegociations(LIGNES(), [{ total: true, nb_a_negocier: 1, nb_negociees: 1, economies_an: '1200', economies_an_moyen: '720' },
      { total: false, nb_a_negocier: 1, nb_negociees: 0, economies_an: null, economies_an_moyen: null }]);
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    assert.deepEqual(r.negociations.map((n) => [n.decisionId, n.etat, n.libelleEtat]).sort(), [[D1, 'a_negocier', 'À négocier'], [D2, 'negociee', 'Négociée']].sort());
    const n = r.negociations.find((x) => x.decisionId === D1);
    assert.deepEqual([n.prixAvant, n.prixMoyenAvant, n.moisCouvertsAvant, n.enJeuAn, n.enJeuAnMoyen, n.genreEnJeu, n.unite, n.enRetard], [105, 101, 12, 1200, 720, 'surcout', 'sac', false]);
    assert.deepEqual(r.totaux, { economiesAn: 1200, economiesAnMoyen: 720, nbNegociees: 1, nbANegocier: 1 });
    assert.ok(!base.tablesLues().includes('resultats_decisions') && !base.tablesLues().includes('decisions_hausses'), 'les tables ne sont jamais lues en direct');
    const t = await lister_negociations_achat.executer(contexte(s, { filtre: 'terminee' }));
    assert.deepEqual(t.negociations.map((x) => [x.decisionId, x.raisonEnJeu]), [[D3, 'plus comptées depuis le 30/11']]);
    const toutes = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes' }));
    assert.equal(toutes.negociations.length, 4);
  });

  test('NG-M2 filtre fournisseur « contient » : jokers tapés gardés littéraux (C22)', async () => {
    const base = avecNegociations(LIGNES());
    const { s } = service({ base });
    const r = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: 'provençal' }));
    assert.deepEqual(r.negociations.map((x) => x.decisionId), [D2]);
    const joker = await lister_negociations_achat.executer(contexte(s, { filtre: 'toutes', fournisseur: '%' }));
    assert.deepEqual(joker.negociations, [], '« % » tapé n’est pas un joker');
    assert.equal(r.totaux, null, 'sans la vue des totaux : null, sans erreur');
  });

  test('NG-M3 sans la vue (048 pas installée) : aucune ligne, une phrase, aucune erreur ; filtre inconnu refusé', async () => {
    const { s, base } = service({ base: fausseBase() });
    const r = await lister_negociations_achat.executer(contexte(s, {}));
    assert.deepEqual([r.negociations, r.total, r.message], [[], 0, MESSAGE_NEGOCIATIONS_ABSENTES]);
    assert.ok(!base.tablesLues().includes('v_negociations'));
    await assert.rejects(s.listerNegociations({ email: EMAIL, filtre: 'contestee' }), (e) => e.code === 'filtre_inconnu');
  });

  test('NG-M4 « note que j’ai obtenu 95 € » : une seule fonction de la base, par la porte, qui = la personne, par où = assistant:claude ; rend resultatId', async () => {
    const base = avecNegociations(LIGNES());
    const vrai = base.ouvrir;
    base.ouvrir = async (...a) => { const cx = await vrai(...a); const lire = cx.interroger; return { ...cx, interroger: async (sql, v) => (sql.includes('"noter_resultat_decision"') ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: RES }] }) : lire(sql, v)) }; };
    const { s } = service({ base });
    const r = await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D1, resultat: 'obtenu', prixObtenu: 95 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r, { ok: true, decisionId: D1, resultat: 'obtenu', resultatId: RES });
    const appels = base.journal.filter((j) => j.sql.includes('"noter_resultat_decision"'));
    assert.equal(appels.length, 1);
    assert.deepEqual(appels[0].valeurs, [D1, 'obtenu', 95, null, null, EMAIL]);
    // Refusé : ni prix, ni date, ni note blanche.
    await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D4, resultat: 'refuse', note: 'Le fournisseur ne baisse pas' }));
    assert.deepEqual(base.journal.filter((j) => j.sql.includes('"noter_resultat_decision"'))[1].valeurs, [D4, 'refuse', null, null, 'Le fournisseur ne baisse pas', EMAIL]);
  });

  test('NG-M5 les outils : lecture pour les profils de lecture, écriture pour les profils d’écriture ; schéma strict ; la description demande l’accord', () => {
    assert.deepEqual(lister_negociations_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.deepEqual(noter_resultat_negociation_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(noter_resultat_negociation_achat.stricte, true);
    assert.equal(lister_negociations_achat.stricte, true);
    const schema = z.strictObject(noter_resultat_negociation_achat.schema);
    const bon = { decisionId: D1, resultat: 'obtenu', prixObtenu: 95, dateFin: '2027-03-31', note: 'Valable 3 mois' };
    assert.equal(schema.safeParse(bon).success, true);
    assert.equal(schema.safeParse({ decisionId: D1, resultat: 'refuse' }).success, true);
    for (const mauvais of [{ ...bon, resultat: 'avoir' }, { ...bon, prixObtenu: 0 }, { ...bon, dateFin: '31/03/2027' }, { ...bon, note: '' }, { ...bon, note: 'x'.repeat(20_001) },
      { ...bon, qui: 'pirate@exemple.test' }, { ...bon, decisionId: '1 or 1=1' }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais).slice(0, 80));
    }
    assert.match(noter_resultat_negociation_achat.description, /accord/);
    assert.match(noter_resultat_negociation_achat.description, /ne note jamais seul/);
    assert.match(noter_resultat_negociation_achat.description, /l'ancien reste dans l'historique/);
    const filtre = z.object(lister_negociations_achat.schema).shape.filtre;
    for (const f of ['en_cours', 'a_negocier', 'negociee', 'terminee', 'refusee', 'toutes']) assert.equal(filtre.safeParse(f).success, true, f);
    assert.equal(filtre.safeParse('contestee').success, false, 'partie 2 : pas encore');
    assert.equal(z.strictObject(lister_negociations_achat.schema).safeParse({ limite: 101 }).success, false);
    assert.ok(OUTILS_ACHATS.includes(lister_negociations_achat) && OUTILS_ACHATS.includes(noter_resultat_negociation_achat));
    assert.doesNotMatch(lister_negociations_achat.description + noter_resultat_negociation_achat.description, /changer_fournisseur|Changer de fournisseur/);
    // 051 (règle unique du 02/12/2026) : la date de fin est une information ; « terminee » = la décision a été remplacée (plus jamais « la date de fin est passée »).
    assert.match(lister_negociations_achat.description, /terminee \(« Terminée » : la décision a été remplacée\)/);
    assert.doesNotMatch(lister_negociations_achat.description + noter_resultat_negociation_achat.description, /la date de fin du prix obtenu est passée/);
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
