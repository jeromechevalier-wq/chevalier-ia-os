// Idée 33 (049) : le surcoût sur un an par fournisseur, par l'assistant (surcout_fournisseurs_achat). Il lit v_hausses_surcout_fournisseurs (sommes calculées par
// la base) et, pour UN fournisseur, v_hausses_surcout_mois et v_hausses_calcul_surcout ; mots et chiffres = ceux de l'écran (js/modules/achatscommun/surcout-fournisseurs.js).
// Sans 049 : un message, aucune erreur. Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test ; aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { surcout_fournisseurs_achat, OUTILS_ACHATS, PROFILS_LECTURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { MESSAGE_SURCOUT_FOURNISSEURS_ABSENT, MESSAGE_FOURNISSEUR_INCONNU } from '../functions/src/base/assistant-achats.js';
import { COLONNES_SURCOUT_FOURNISSEURS, COLONNES_SURCOUT_MOIS, RAISONS_SURCOUT_FOURNISSEUR, montantsFournisseur } from '../js/modules/achatscommun/surcout-fournisseurs.js';
import { COLONNES_CALCUL_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { service, fausseBase, donneesDeBase, EMAIL, id, FO1 } from './_achats-essai.js';

const BLEU = FO1, ROUGE = id(302), VERT = id(303), MUET = id(304);
const AB = id(611), AR = id(612), AV = id(613);
const contexte = (s, args) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {} });
const four = (x = {}) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1,
  nb_plus_chers_moyen: 1, surcout_periode: '1500.00', surcout_an: '2000.00', surcout_periode_moyen: '900.00', surcout_an_moyen: '1200.00', periode_mois: 24, mois_couverts: '9.00', ...x });
const LIGNES = [
  four(),
  four({ fournisseur_id: ROUGE, fournisseur: 'Fournisseur Rouge', surcout_periode: '630.00', surcout_an: '840.00', surcout_periode_moyen: '270.00', surcout_an_moyen: '360.00' }),
  four({ fournisseur_id: VERT, fournisseur: 'Fournisseur Vert', nb_articles: 2, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: null, surcout_an: null,
    surcout_periode_moyen: null, surcout_an_moyen: null, mois_couverts: null }),
];
const moisBleu = (mois, q) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', article_fournisseur_id: AB, article_reference_id: id(900), mois, nb_achats: 1, quantite: String(q),
  unite: 'm2', ecart_unitaire: '10', ecart_unitaire_moyen: '6', surcout_mois: String(q * 10), surcout_mois_moyen: String(q * 6), periode_mois: 24, mois_couverts: '9.00' });
const calculBleu = { article_fournisseur_id: AB, article_reference_id: id(900), fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', quantite_periode: '150', montant_periode: '15000',
  nb_achats_periode: 3, periode_mois: 24, mois_couverts: '9', article_moins_cher_id: AV, fournisseur_moins_cher: 'Fournisseur Vert', prix_dernier: '100', date_dernier: '2026-11-20',
  prix_moins_cher: '90', date_moins_cher: '2026-11-10', ecart_unitaire: '10', surcout_periode: '1500', surcout_an: '2000', prix_moyen: '100', article_moins_cher_moyen_id: AV,
  fournisseur_moins_cher_moyen: 'Fournisseur Vert', montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '100', prix_moyen_moins_cher: '94', ecart_unitaire_moyen: '6',
  surcout_periode_moyen: '900', surcout_an_moyen: '1200', unite: 'm2' };

/** Une base où 044, 047 et 049 sont installées (colonnesEnPlus) ; `sans049` : la vue est absente du catalogue. */
function base049({ sans049 = false, panne = null, lignes = LIGNES } = {}) {
  const d = donneesDeBase();
  d.fournisseurs = [...d.fournisseurs.map((f) => ({ ...f, nom: 'Fournisseur Bleu' })), { id: ROUGE, siren: '223456789', nom: 'Fournisseur Rouge', statut: 'actif' },
    { id: VERT, siren: '323456789', nom: 'Fournisseur Vert', statut: 'actif' }, { id: MUET, siren: '423456789', nom: 'Fournisseur Muet', statut: 'actif' }];
  d.v_reglages_achats = [{ periode_mois: 24 }];
  d.v_hausses_surcout_fournisseurs = lignes;
  d.v_hausses_surcout_mois = [moisBleu('2026-03-01', 50), moisBleu('2026-06-01', 60), moisBleu('2026-11-01', 40)];
  d.v_hausses_calcul_surcout = [calculBleu];
  d.articles_fournisseur = [{ id: AB, designation: 'Bloc béton 20', reference: 'BB20', unite: 'm2', fournisseur_id: BLEU }];
  const colonnesEnPlus = { v_reglages_achats: ['periode_mois'], v_hausses_calcul_surcout: [...COLONNES_CALCUL_SURCOUT], articles_fournisseur: ['id', 'designation', 'reference', 'unite', 'fournisseur_id'] };
  if (!sans049) Object.assign(colonnesEnPlus, { v_hausses_surcout_fournisseurs: [...COLONNES_SURCOUT_FOURNISSEURS], v_hausses_surcout_mois: [...COLONNES_SURCOUT_MOIS] });
  return fausseBase({ donnees: d, panne, colonnesEnPlus });
}
const esp = (x) => String(x).replace(/[  ]/g, ' ');

describe('Idée 33 (049) : le surcoût par fournisseur par l’assistant', () => {
  test('S33-A6a la liste : deux montants (dernier prix d’abord), raisons, du plus gros au plus petit, les vides en dernier ; tri « nulls last » demandé à la base', async () => {
    const { s, base } = service({ base: base049() });
    const r = await surcout_fournisseurs_achat.executer(contexte(s, {}));
    assert.deepEqual(r.fournisseurs.map((f) => f.fournisseurId), [BLEU, ROUGE, VERT]);
    const [b, ro, v] = r.fournisseurs;
    assert.deepEqual([b.fournisseur, b.surcoutAn, b.surcoutAnMoyen, b.surcoutPeriode, b.surcoutPeriodeMoyen, b.moisCouverts, b.nbPlusChers], ['Fournisseur Bleu', 2000, 1200, 1500, 900, 9, 1]);
    assert.equal(Object.hasOwn(b, 'raisonSurcoutAn'), false);
    assert.deepEqual([b.surcoutAnArrondi, b.surcoutAnMoyenArrondi], [2000, 1200]); // PR B : l'arrondi de l'écran, rendu par le serveur (l'assistant n'arrondit pas lui-même)
    assert.deepEqual([v.surcoutAnArrondi, v.surcoutAnMoyenArrondi], [null, null]);
    assert.deepEqual([ro.surcoutAn, ro.surcoutAnMoyen], [840, 360]);
    assert.deepEqual([v.surcoutAn, v.surcoutAnMoyen, v.raisonSurcoutAn, v.raisonSurcoutAnMoyen], [null, null, '0 € (le moins cher)', '0 € (le moins cher)']);
    assert.deepEqual([r.total, r.incomplet, r.periodeMois], [3, false, 24]);
    assert.equal(r.message, '3 fournisseur(s) avec des achats sur 24 mois.');
    assert.equal(Object.hasOwn(r, 'mois'), false, 'les mois seulement pour UN fournisseur');
    const sql = base.sqls().find((q) => q.includes('"v_hausses_surcout_fournisseurs"'));
    assert.match(sql, /order by "surcout_an" desc nulls last/i, 'les vides en dernier aussi dans la base');
    assert.doesNotMatch(sql, /select \*/, 'colonnes nommées');
    assert.ok(base.transactions.every((t) => t.lectureSeule), 'lecture seule');
    // Sans concurrent (aucun article comparé) : « pas de comparaison », jamais « le moins cher ».
    const { s: s2 } = service({ base: base049({ lignes: [LIGNES[2]].map((l) => ({ ...l, nb_articles_groupe: 0, nb_articles_compares: 0 })) }) });
    const r2 = await surcout_fournisseurs_achat.executer(contexte(s2, {}));
    assert.equal(r2.fournisseurs[0].raisonSurcoutAn, RAISONS_SURCOUT_FOURNISSEUR.F2.texte);
    // La limite coupe la liste et le dit.
    const r3 = await surcout_fournisseurs_achat.executer(contexte(s, { limite: 1 }));
    assert.deepEqual([r3.fournisseurs.length, r3.total, r3.incomplet], [1, 3, true]);
  });

  test('S33-A6b UN fournisseur (par son nom) : ses mois (0 sans achat) et les étapes du calcul, avec les noms des fournisseurs', async () => {
    const { s } = service({ base: base049() });
    const r = await surcout_fournisseurs_achat.executer(contexte(s, { fournisseur: 'bleu' }));
    assert.deepEqual(r.fournisseurs.map((f) => [f.fournisseurId, f.surcoutAn, f.surcoutAnMoyen]), [[BLEU, 2000, 1200]]);
    assert.equal(r.message, '1 fournisseur(s) trouvé(s), surcoût sur un an (achats sur 24 mois).');
    const parMois = Object.fromEntries(r.mois.map((m) => [m.mois, [m.surcout, m.surcoutMoyen]]));
    assert.deepEqual([parMois['2026-03'], parMois['2026-04'], parMois['2026-06'], parMois['2026-11']], [[500, 300], [0, 0], [600, 360], [400, 240]]);
    assert.equal(r.mois.reduce((t, m) => t + m.surcout, 0), 1500, 'Σ des mois = payé en trop sur la période');
    assert.equal(r.mois[0].mois <= '2026-03', true, 'le mois du premier achat est sur l’axe');
    assert.equal(r.calculSurcout.titre, 'Comment on arrive à ces deux montants');
    assert.equal(r.calculSurcout.etapes.length, 3);
    assert.equal(esp(r.calculSurcout.etapes[0].lignes[0]),
      'Bloc béton 20 : Fournisseur Bleu 100 € − Fournisseur Vert 90 € = 10 € (dernier prix) · Fournisseur Bleu 100 € − Fournisseur Vert 94 € = 6 € (prix moyen)');
    assert.equal(esp(r.calculSurcout.etapes[2].lignes.at(-1)), 'Sur un an : 1 500 € × 12 ÷ 9 ≈ 2 000 € · 900 € × 12 ÷ 9 ≈ 1 200 €');
    assert.match(r.calculSurcout.phrase, /ce que tu aurais payé en moins/);
    // Par identifiant : le même résultat.
    const parId = await surcout_fournisseurs_achat.executer(contexte(s, { fournisseurId: BLEU }));
    assert.deepEqual(parId.calculSurcout, r.calculSurcout);
  });

  test('S33-A6c base sans 049 : un message, aucune erreur, aucune lecture de la vue', async () => {
    const { s, base } = service({ base: base049({ sans049: true }) });
    const r = await surcout_fournisseurs_achat.executer(contexte(s, {}));
    assert.deepEqual([r.fournisseurs, r.total, r.message], [[], 0, MESSAGE_SURCOUT_FOURNISSEURS_ABSENT]);
    assert.ok(!base.tablesLues().includes('v_hausses_surcout_fournisseurs'));
  });

  test('S33-A6d l’outil : profils de lecture, schéma strict (limite 1 à 100, uuid), dans la liste des outils des Achats', () => {
    assert.deepEqual(surcout_fournisseurs_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.equal(surcout_fournisseurs_achat.stricte, true);
    assert.ok(OUTILS_ACHATS.includes(surcout_fournisseurs_achat));
    const schema = z.strictObject(surcout_fournisseurs_achat.schema);
    assert.equal(schema.safeParse({}).success, true);
    assert.equal(schema.safeParse({ fournisseur: 'bleu', limite: 100 }).success, true);
    for (const mauvais of [{ limite: 101 }, { limite: 0 }, { fournisseur: '' }, { fournisseurId: 'pas-un-uuid' }, { autre: 1 }]) {
      assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    }
    assert.match(surcout_fournisseurs_achat.description, /Lecture seule/);
    assert.match(surcout_fournisseurs_achat.description, /surcoutAnArrondi/); // PR B : la description promet l'arrondi de l'écran, donc le serveur le rend
    assert.match(surcout_fournisseurs_achat.description, /detail = une phrase/); // et dit à quoi sert le champ detail
  });

  test('S33-A6e les mêmes chiffres que l’écran : montantsFournisseur de la logique commune, sur le même jeu', async () => {
    const { s } = service({ base: base049() });
    const r = await surcout_fournisseurs_achat.executer(contexte(s, {}));
    for (const l of LIGNES) {
      const m = montantsFournisseur(l);
      const f = r.fournisseurs.find((x) => x.fournisseurId === l.fournisseur_id);
      assert.deepEqual([f.surcoutAn, f.surcoutAnMoyen], [m.dernier?.exact ?? null, m.moyen?.exact ?? null]);
    }
  });

  test('S33-A6f vue en panne : « pas disponible » (F4), pas d’erreur ; mois en panne : le détail le dit ; fournisseur inconnu ; fournisseur sans achat (F3)', async () => {
    const panneVue = (table) => (sql) => { if (sql.includes(`from public."${table}"`)) throw new Error('délai dépassé'); return null; };
    const { s } = service({ base: base049({ panne: panneVue('v_hausses_surcout_fournisseurs') }) });
    const r = await surcout_fournisseurs_achat.executer(contexte(s, {}));
    assert.deepEqual([r.fournisseurs, r.message], [[], `Surcoût par fournisseur : ${RAISONS_SURCOUT_FOURNISSEUR.F4.texte}.`]);
    const r1 = await surcout_fournisseurs_achat.executer(contexte(s, { fournisseurId: BLEU }));
    assert.deepEqual([r1.fournisseurs[0].surcoutAn, r1.fournisseurs[0].raisonSurcoutAn], [null, RAISONS_SURCOUT_FOURNISSEUR.F4.texte]);
    const { s: sMois } = service({ base: base049({ panne: panneVue('v_hausses_surcout_mois') }) });
    const rm = await surcout_fournisseurs_achat.executer(contexte(sMois, { fournisseurId: BLEU }));
    assert.equal(rm.fournisseurs[0].surcoutAn, 2000, 'les montants restent');
    assert.equal(rm.detail, `Le détail mois par mois : ${RAISONS_SURCOUT_FOURNISSEUR.F4.texte}.`);
    assert.equal(Object.hasOwn(rm, 'calculSurcout'), false);
    const { s: s2 } = service({ base: base049() });
    const inconnu = await surcout_fournisseurs_achat.executer(contexte(s2, { fournisseur: 'introuvable' }));
    assert.deepEqual([inconnu.fournisseurs, inconnu.message], [[], MESSAGE_FOURNISSEUR_INCONNU]);
    const muet = await surcout_fournisseurs_achat.executer(contexte(s2, { fournisseurId: MUET }));
    assert.deepEqual(muet.fournisseurs.map((f) => [f.fournisseur, f.surcoutAn, f.raisonSurcoutAn, f.raisonSurcoutAnMoyen]),
      [['Fournisseur Muet', null, 'aucun achat sur 24 mois', 'aucun achat sur 24 mois']]);
    await assert.rejects(surcout_fournisseurs_achat.executer(contexte(s2, { fournisseurId: 'x' })), /uuid/);
  });
});
