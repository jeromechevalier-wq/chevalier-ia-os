// Acquitter 2 (22/12/2026) : les acquittements dans l'écran « Historique » des Achats, CINQUIÈME journal de la porte `historique_achats` (functions/src/base/historique-achats.js) et leurs mots
// (js/modules/achatsfactures/logique-historique.js). Faux PostgreSQL ; données INVENTÉES (exemple.test, « Fournisseur A », 100 €). Sur une vraie base jetable : outils/base/tester-historique-achats.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceHistoriqueAchats, ACTION_HISTORIQUE_ACHATS, SQL_AUJOURDHUI_ACHATS, SQL_HISTORIQUE_ACHATS, SQL_HISTORIQUE_ACHATS_142, SQL_DECISIONS_DES_FACTURES, SQL_CORRECTIONS_DES_FACTURES,
  VUE_JOURNAL_ACQUITTEMENTS, validerHistoriqueAchats, morceauxDuCurseur } from '../functions/src/base/historique-achats.js';
import { motsHistorique, quiHistorique, typesDe, texteRechercheHistorique, FILTRES_HISTORIQUE_ACHATS, TITRES_CONTROLES } from '../js/modules/achatsfactures/logique-historique.js';
import { CONTROLES_ACQUITTABLES } from '../js/modules/achatsfactures/controles.js';

const F1 = '11111111-1111-4111-8111-111111111111';
const NAV = { voie: 'navigateur', email: 'gestion@exemple.test' };
const DEMANDE = { action: ACTION_HISTORIQUE_ACHATS, du: '2026-12-22', au: '2026-12-22' };
/** Une ligne brute de la lecture 1. */
const brute = (source, n, minute, sur = {}) => ({ cle: `${source}:${n}`, source, quand: `2026-12-22 10:${minute}`, quand_us: String(Date.UTC(2026, 11, 22, 10, Number(minute)) * 1000), rang: String(n), facture_id: F1,
  qui: 'gestion@exemple.test', par_ou: 'ecran', action: { decision: 'accepter', correction: 'correction', affectation: 'affecter', agence: 'changer_agence', acquittement: 'acquitter_point' }[source],
  fournisseur: 'Fournisseur A', numero: 'FA-100', montant_ttc: '100.00', type_document: 'facture', facture_trouvee: true, ...sur });
const POINT = brute('acquittement', 7, '30', { controle: 'lignes', etat_constate: 'alerte', constat: 'Somme des lignes ≠ total HT (écart 2,00 €)', raison_acquittement: 'Remise en pied de page' });

function fausseBase({ page = [], installee = true } = {}) {
  const sqls = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs = []) {
      sqls.push(sql);
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [{ relation: 'factures', colonne: 'id', type: 'uuid' }, ...(installee ? [{ relation: VUE_JOURNAL_ACQUITTEMENTS, colonne: 'id', type: 'uuid' }] : [])] };
      if (sql === SQL_CATALOGUE_FONCTIONS || /^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_AUJOURDHUI_ACHATS) return { rows: [{ aujourdhui: '2026-12-22' }] };
      if (sql === SQL_HISTORIQUE_ACHATS || sql === SQL_HISTORIQUE_ACHATS_142) {
        const [us, source, rang] = [valeurs[2], valeurs[3], valeurs[4]];
        const ordre = page.filter((r) => sql === SQL_HISTORIQUE_ACHATS_142 || r.source !== 'acquittement')
          .sort((a, b) => Number(BigInt(b.quand_us) - BigInt(a.quand_us)) || (a.source < b.source ? 1 : a.source > b.source ? -1 : Number(BigInt(b.rang) - BigInt(a.rang))));
        const avant = (r) => us == null || BigInt(r.quand_us) < BigInt(us) || (r.quand_us === String(us) && (r.source < source || (r.source === source && BigInt(r.rang) < BigInt(rang))));
        return { rows: ordre.filter(avant).slice(0, valeurs[5]) };
      }
      if (sql === SQL_DECISIONS_DES_FACTURES || sql === SQL_CORRECTIONS_DES_FACTURES) return { rows: [] };
      throw new Error(`requête inattendue : ${sql.slice(0, 60)}`);
    },
    liberer() {},
  });
  return { sqls, s: creerServiceHistoriqueAchats({ lireConfiguration: async () => ({ espace: 'espace-essai' }), ouvrirConnexion: ouvrir, journal: () => {} }) };
}

describe('Acquitter 2 : les acquittements dans l’Historique', () => {
  test('AH-1 chaque geste : qui, quand, par où, le contrôle, l’état, le constat, la raison', async () => {
    const [e] = (await fausseBase({ page: [POINT] }).s.executer(NAV, DEMANDE)).entrees;
    assert.deepEqual([e.qui, e.quand, e.par_ou, e.controle, e.etat_constate, e.constat, e.raison_acquittement], ['gestion@exemple.test', '2026-12-22 10:30', 'ecran', 'lignes', 'alerte', POINT.constat, 'Remise en pied de page']);
    assert.equal(motsHistorique(e).phrase, 'Point acquitté · Lignes de la facture · À vérifier : « L’addition des lignes ne donne pas le total hors taxe (2,00 € de différence) » · raison : « Remise en pied de page »');
    assert.equal(motsHistorique({ ...e, raison_acquittement: null, etat_constate: 'anomalie' }).phrase, 'Point acquitté · Lignes de la facture · Anomalie : « L’addition des lignes ne donne pas le total hors taxe (2,00 € de différence) »');
    assert.equal(motsHistorique({ ...e, controle: 'document', etat_constate: 'indisponible', constat: 'x' }).phrase, 'Document : déclaré « c’est bien une facture »');
    for (const c of CONTROLES_ACQUITTABLES) assert.ok(TITRES_CONTROLES[c], c);
    assert.deepEqual(typesDe(e), ['acquittements']);
    assert.ok(FILTRES_HISTORIQUE_ACHATS[0].options().some((o) => o.libelle === 'Points acquittés'));
    assert.match(texteRechercheHistorique(e), /remise en pied de page/i);
    assert.notEqual(quiHistorique({ ...e, par_ou: 'assistant' }).texte ?? JSON.stringify(quiHistorique({ ...e, par_ou: 'assistant' })), quiHistorique(e).texte ?? JSON.stringify(quiHistorique(e)), 'par où : écran ou assistant');
  });
  test('AH-2 une annulation y figure avec le constat rallumé', async () => {
    const [e] = (await fausseBase({ page: [{ ...POINT, action: 'annuler_acquittement', raison_acquittement: null }] }).s.executer(NAV, DEMANDE)).entrees;
    assert.equal(motsHistorique(e).phrase, 'Acquittement annulé · Lignes de la facture · À vérifier : « L’addition des lignes ne donne pas le total hors taxe (2,00 € de différence) »');
  });
  test('AH-3 le SQL : la cinquième branche a les mêmes bornes, le même tri et le même curseur que les autres ; ordre des colonnes identique partout', () => {
    const branches = SQL_HISTORIQUE_ACHATS_142.split(' union all ');
    assert.equal(branches.length, 5); assert.equal(SQL_HISTORIQUE_ACHATS.split(' union all ').length, 4);
    const forme = (b) => [...b.matchAll(/ as (\w+)[,\s]/g)].map((m) => m[1]).slice(0, 29);
    for (const b of branches.slice(1)) assert.deepEqual(forme(b.slice(b.indexOf('select'))), forme(branches[0].slice(branches[0].lastIndexOf('(select') + 1)));
    const derniere = branches[4];
    assert.match(derniere, /from public\.v_factures_points_acquittes_journal x where/);
    for (const m of ['x.cree_le', 'x.rang', "'acquittement'"]) assert.ok(derniere.includes(m), m);
  });
  test('AH-4 aucun bouton sur ces lignes : ni « défaisable », ni geste', async () => {
    const { entrees } = await fausseBase({ page: [POINT, { ...POINT, cle: 'acquittement:8', rang: '8', action: 'annuler_acquittement' }] }).s.executer(NAV, DEMANDE);
    for (const e of entrees) assert.deepEqual([e.defaisable, e.defait, e.geste], [false, false, null]);
  });
  test('AH-5 base sans 142 : l’historique marche, la vue n’est pas demandée', async () => {
    const b = fausseBase({ page: [POINT, brute('decision', 1, '10')], installee: false });
    const { entrees } = await b.s.executer(NAV, DEMANDE);
    assert.deepEqual(entrees.map((e) => e.id), ['decision:1']);
    assert.ok(!b.sqls.some((s) => s.includes('points_acquittes')));
  });
  test('AH-6 personne inconnue : « – ⓘ » (la bulle), jamais un nom inventé', () => {
    for (const qui of [null, '', 'n8n']) assert.equal(quiHistorique({ ...POINT, qui }).personne, null); // l'écran pose alors « – ⓘ » (le même chemin que les quatre autres journaux)
    const m = motsHistorique({ ...POINT, controle: null, constat: null, etat_constate: null, raison_acquittement: null });
    assert.equal(m.phrase, 'Point acquitté · Point', 'jamais « null » ni « undefined » à l’écran');
  });
  test('A2-4 une page qui mélange les cinq journaux : ni doublon ni trou à la page suivante ; un curseur des quatre anciens journaux marche toujours', async () => {
    const page = ['decision', 'correction', 'affectation', 'agence', 'acquittement'].flatMap((source, i) => [brute(source, i + 1, '30'), brute(source, i + 11, '20')]);
    const vus = [];
    let avant = null;
    for (let tour = 0; tour < 9; tour += 1) {
      const r = await fausseBase({ page }).s.executer(NAV, { ...DEMANDE, limite: 3, ...(avant ? { avant } : {}) });
      vus.push(...r.entrees.map((e) => e.id)); avant = r.curseur;
      if (r.fini) break;
    }
    assert.equal(vus.length, 10); assert.equal(new Set(vus).size, 10);
    for (const s of ['decision', 'correction', 'affectation', 'agence', 'acquittement']) {
      const c = `1766397600000000|${s}|12`;
      assert.equal(validerHistoriqueAchats({ du: DEMANDE.du, au: DEMANDE.au, avant: c }).avant, c);
      assert.deepEqual(morceauxDuCurseur(c), ['1766397600000000', s, '12']);
    }
  });
});
