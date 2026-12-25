// Module Trésorerie, PR 5 : la logique pure des écrans « Sociétés » et « Dépenses qui reviennent » (js/modules/tresorerie/logique-societes.js) et l'archive des modules. Aucun réseau, aucune horloge,
// données inventées (« Société A », 100 / 1 000 €). Les règles métier (fusion, date d'après, lignes à créer) sont dans la base : tests/outils/base/tests/84_tresorerie_societes.sql.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  filtrerSocietes, filtrerRepetitions, nomSimple, societeProche, phrasesFusion, phraseRythme, phraseLignesCreees, ROUTE_SOCIETES, ROUTE_REPETITIONS, ACTIONS_ECRITURE_PR5, ACTIONS_LECTURE_PR5,
} from '../js/modules/tresorerie/logique-societes.js';
import { resumeHistorique } from '../js/modules/tresorerie/logique-fenetres.js';
import { ACTIONS_TRESORERIE } from '../functions/src/base/tresorerie-base.js';

const racine = new URL('..', import.meta.url);
const lire = (f) => readFileSync(new URL(f, racine), 'utf8');
const S = [
  { id: 's1', nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur_nom: 'Fournisseur A', nb_lignes: 3, nb_repetitions: 1 },
  { id: 's2', nom: 'Société B', sens: 'client', famille: 'normal', salaires: false, fournisseur_nom: null, nb_lignes: 1, nb_repetitions: 0 },
  { id: 's3', nom: 'Société C', sens: 'fournisseur', famille: 'cotisations', salaires: true, fournisseur_nom: null, nb_lignes: 0, nb_repetitions: 2 },
];

describe('T-PR5.40 la liste des sociétés', () => {
  test('filtre par sens et recherche sans casse, accents ni espaces ; cherche aussi le fournisseur relié', () => {
    assert.equal(filtrerSocietes(S, { sens: 'tous' }).length, 3);
    assert.deepEqual(filtrerSocietes(S, { sens: 'client' }).map((s) => s.id), ['s2']);
    assert.deepEqual(filtrerSocietes(S, { texte: 'SOCIETE  a' }).map((s) => s.id), ['s1']);
    assert.deepEqual(filtrerSocietes(S, { texte: 'fournisseur a' }).map((s) => s.id), ['s1']);
    assert.deepEqual(filtrerSocietes(S, { texte: 'zzz' }), []);
    assert.deepEqual(filtrerSocietes(null), []);
  });
  test('un nom proche : même nom sans casse, accents, espaces ni ponctuation ; jamais la société en cours de modification', () => {
    assert.equal(nomSimple(' Société-A. '), 'societea');
    assert.equal(societeProche('SOCIETE a', S)?.id, 's1');
    assert.equal(societeProche('Société A', S, 's1'), null);
    assert.equal(societeProche('Société D', S), null);
    assert.equal(societeProche('   ', S), null);
  });
  test('les phrases de la fusion : déplacé, quitte la liste, sens différent, rien sur la famille, marque Salaires gardée', () => {
    const p = phrasesFusion(S[0], S[2]);
    assert.match(p[0], /0 facture \(plus les retirées\) et 2 dépenses qui reviennent de « Société C » passent à « Société A »/);
    assert.match(p[1], /ne se défait pas/);
    assert.ok(!p.some((x) => /famille/i.test(x)), 'SF-4 : la famille n’est plus dite');
    assert.ok(p.some((x) => /Salaires/.test(x)));
    assert.ok(phrasesFusion(S[0], S[1]).some((x) => /client et l’autre un fournisseur/.test(x)));
    assert.deepEqual(phrasesFusion(null, S[0]), []);
    assert.match(p[0], /\(plus les retirées\)/);
    const deux = phrasesFusion({ ...S[0], fournisseur_nom: 'Fournisseur A' }, { ...S[1], fournisseur_nom: 'Fournisseur B' });
    assert.ok(deux.some((x) => /« Fournisseur B » est retiré/.test(x)), 'les deux sociétés reliées : le lien de l’absorbée est retiré, dit');
  });
});

describe('T-PR5.41 les dépenses qui reviennent', () => {
  const R = [
    { societe_nom: 'Société A', arretee: false }, { societe_nom: 'Société B', arretee: true }, { societe_nom: 'Société C', arretee: false },
  ];
  test('En cours (défaut), Arrêtées, Toutes ; recherche par société', () => {
    assert.equal(filtrerRepetitions(R).length, 2);
    assert.equal(filtrerRepetitions(R, { etat: 'arretees' }).length, 1);
    assert.equal(filtrerRepetitions(R, { etat: 'toutes' }).length, 3);
    assert.equal(filtrerRepetitions(R, { etat: 'toutes', texte: 'b' }).length, 1);
  });
  test('le rythme dit le dernier jour du mois pour un 29 à 31', () => {
    assert.equal(phraseRythme('mois', 15), 'le 15 de chaque mois');
    assert.equal(phraseRythme('trimestre', 31), 'le 31 (ou le dernier jour du mois) de chaque trimestre');
    assert.equal(phraseRythme('annee', 1), 'le 1 de chaque année');
    assert.equal(phraseRythme('semaine', 1), '');
    assert.equal(phraseRythme('mois', null), '');
  });
  test('« n lignes créées » : singulier, pluriel, rien', () => {
    assert.equal(phraseLignesCreees(1), '1 ligne créée dans le tableau.');
    assert.equal(phraseLignesCreees(3), '3 lignes créées dans le tableau.');
    assert.equal(phraseLignesCreees(0), '');
  });
  test('l\'historique sait dire les nouvelles actions', () => {
    for (const action of ['creer_societe', 'modifier_societe', 'fusionner_societes', 'repetition', 'arreter_repetition', 'modifier_repetition']) assert.notEqual(resumeHistorique({ action, avant: null, apres: null }), 'Modifiée', action);
    assert.match(resumeHistorique({ action: 'generer_ligne', apres: { date_echeance: '2026-12-15' } }), /15\/12\/26/);
  });
});

describe('T-PR5.42 les routes, les actions et la coque', () => {
  test('deux routes de plus, dans le registre, avec leur icône', () => {
    assert.equal(ROUTE_SOCIETES, 'tresorerie/societes');
    assert.equal(ROUTE_REPETITIONS, 'tresorerie/repetitions');
    const registre = lire('js/os/registre.js');
    assert.match(registre, /route: 'tresorerie\/societes', libelle: 'Sociétés'/);
    assert.match(registre, /route: 'tresorerie\/repetitions', libelle: 'Dépenses qui reviennent'/);
  });
  test('les actions de l\'écran sont dans la liste fermée du serveur, et SEULEMENT là (jamais n8n ni l\'assistant)', () => {
    for (const a of [...Object.values(ACTIONS_ECRITURE_PR5), ...Object.values(ACTIONS_LECTURE_PR5)]) assert.ok(ACTIONS_TRESORERIE.includes(a), a);
    const porte = lire('functions/src/base/porte-base.js');
    assert.ok(!/tresorerie_/.test(porte), 'aucun nom « tresorerie_ » dans porte-base.js');
  });
  test('les nouveaux fichiers sont préchargés avec le module et aucun ne contient un prénom, une adresse ou une valeur réelle', () => {
    const liste = lire('js/os/prechargement-liste.js');
    for (const f of ['ecran-societes.js', 'ecran-repetitions.js', 'fenetres-societes.js', 'logique-societes.js']) {
      assert.ok(liste.includes(`js/modules/tresorerie/${f}`), f);
      const code = lire(`js/modules/tresorerie/${f}`);
      assert.ok(!/@(?!exemple\.test)\w+\.\w+/.test(code), `${f} : aucune adresse`);
      assert.ok(!/fetch\(|firebase|firestore/i.test(code), `${f} : aucun appel réseau direct`);
    }
  });
  test('la migration 084 n\'est pas installée par ce dépôt : fichier seul, jamais appelé par un script de déploiement', () => {
    const m = lire('outils/base/migrations/084_tresorerie_societes_repetitions.sql');
    assert.match(m, /INSTALLÉE/);
    assert.match(m, /JOUER 102 APRÈS 084/, 'l\'en-tête renvoie au correctif 102 de la reprise 7 bis');
    assert.ok(!/drop table|delete from|truncate/i.test(m), 'rien n\'est supprimé');
  });
  test('102 rejoue la reprise 7 bis de 084 sur Cloud SQL : « forcé » levé puis remis et vérifié, même espace, rien de supprimé', () => {
    const m = lire('outils/base/migrations/102_tresorerie_reprise_repetitions.sql');
    assert.match(m, /PAS ENCORE INSTALLÉE/);
    for (const t of ['tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances']) assert.ok(m.includes(`'${t}'`), `${t} dans la liste`);
    assert.match(m, /no force row level security/);
    assert.match(m, /%I force row level security/);
    assert.match(m, /not \(c\.relrowsecurity and c\.relforcerowsecurity\)/, 'contrôle final du « forcé »');
    assert.match(m, /l\.espace_id = v_r\.espace_id/, 'la ligne rattachée est du même espace');
    assert.match(m, /raise warning/);
    assert.ok(!/drop table|delete from|truncate|security definer/i.test(m), 'rien n\'est supprimé, aucune fonction security definer');
  });
});

describe('T-PR5.43 l\'historique d\'une ligne se trie par le vrai numéro d\'ordre, pas par son texte', () => {
  test('« order by h.ordre » (le nom « ordre » désigne aussi la colonne de sortie en texte : 10 passait avant 2)', async () => {
    const { SQL_HISTORIQUE } = await import('../functions/src/base/tresorerie-base.js');
    assert.match(SQL_HISTORIQUE, /order by h\.ordre desc/);
  });
});
