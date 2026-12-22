// AD3 (22/12/2026) : la PASSE de l'agence trouvée d'après le dépôt (functions/src/base/agence-depot.js), lancée par la routine de lecture, et l'essai chiffré qui la mesure.
// Ce que fait la base (porte proposer_agence_facture corrigée par 152, vue factures_agence_trouvee) est prouvé par outils/base/tests/152_agence_depot_suite.sql ; ici, une FAUSSE base
// en mémoire qui répond aux requêtes de la passe par leur texte (mêmes règles que la porte : même valeur, même raison et même preuve = rien ; facture qui compte = refus).
// Données INVENTÉES (Fournisseur A, Ville A, exemple.test, 100 €) ; numéros dérivés de IDENT (aucun numéro de 9 ou 14 chiffres écrit) ; aucun réseau, aucune IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AGENCES_PAR_PASSAGE, BUDGET_AGENCES_MS, TOUR_AGENCES_MS, SQL_AGENCES_INSTALLEES, SQL_CANDIDATS_PASSE, SQL_CANDIDATS_ESSAI, SQL_DEPOTS_PAR_SIRET, SQL_PROPOSER,
  SQL_DEPOT_MESURABLE, SQL_CODE_POSTAL_AGENCE, sqlAgences, creerPasseAgences, mesurerAgencesEssai, mesurerAgencesEssaiBorne, declencheurDe, CLES_ESSAI_DEPOT, REFUS_DURABLES,
} from '../functions/src/base/agence-depot.js';
import { villeComparable as villeComparableLecture, codesPostauxDe } from '../functions/src/base/lecture-factures/moteur.js';
import { memeVille, villeComparable, lieuDeAdresse, RAISONS_AGENCE } from '../js/modules/achatsfactures/agences.js';
import { RPC_INTERDITES_N8N, RPC_PERMISES_N8N, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { IDENT } from './_donnees-achatsfactures.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const SIREN = IDENT.siren;
const SIRET = IDENT.siret;
const FA = '00000000-0000-4000-8000-0000000000fa';
const FB = '00000000-0000-4000-8000-0000000000fb';
const A1 = '00000000-0000-4000-8000-0000000000a1';
const A2 = '00000000-0000-4000-8000-0000000000a2';
const fid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const depot = (code_postal, ville, adresse = null) => ({ adresse, code_postal, ville, source: 'code' });
const ROBOT = { voie: 'robot_regles', utilisateur: 'robot:regles' };

/**
 * Une fausse base : `factures` = [{ id, fournisseur_id, source_nom, extraction, decision (accepter | refuser | null), rouverte, archivee }] ; `agences` ; `installee` (149 + 152).
 * Elle note chaque requête et chaque transaction ; la porte suit les règles de 149/152 utiles ici.
 */
function fausseBase({ factures = [], agences = [], installee = true, codePostal = true, mesurable = true, refusPour = {}, panne = false, horloge = null, coutRequeteMs = 0 } = {}) {
  const props = [];   // { facture_id, agence_id, raison, preuve, declencheur }
  const requetes = [];
  const transactions = [];
  const stable = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
  const aCle = (f) => f.extraction && typeof f.extraction === 'object' && Object.hasOwn(f.extraction, 'depot');
  const aTraiter = (f) => !f.archivee && f.decision !== 'accepter' && f.decision !== 'refuser' && !f.rouverte;
  const examinee = (f) => props.some((p) => p.facture_id === f.id);
  const reduite = (f) => ({ depot: f.extraction?.depot ?? null, fournisseur: { siret: f.extraction?.fournisseur?.siret ?? null, siren: f.extraction?.fournisseur?.siren ?? null, adresse: f.extraction?.fournisseur?.adresse ?? null } });
  const cx = {
    interroger: async (sql, v = []) => {
      requetes.push([sql, v]);
      if (horloge) horloge.t += coutRequeteMs;
      if (panne) throw new Error('connexion perdue');
      if (sql === SQL_AGENCES_INSTALLEES) return { rows: [{ installe: installee }] };
      if (sql === SQL_DEPOT_MESURABLE) return { rows: [{ ok: mesurable }] };
      if (sql === SQL_CODE_POSTAL_AGENCE) return { rows: [{ oui: codePostal }] };
      if (sql === SQL_CANDIDATS_PASSE) {
        const [limite, curseur, deja, exclues] = v;
        return { rows: factures.filter((f) => aTraiter(f) && aCle(f) && examinee(f) === deja && (curseur === null || f.id > curseur) && !exclues.includes(f.id))
          .sort((a, b) => a.id.localeCompare(b.id)).slice(0, limite)
          .map((f) => ({ facture_id: f.id, fournisseur_id: f.fournisseur_id, source_nom: f.source_nom ?? null, extraction: reduite(f), examinee: deja })) };
      }
      if (sql === SQL_CANDIDATS_ESSAI) {
        return { rows: factures.filter(aTraiter).sort((a, b) => a.id.localeCompare(b.id)).map((f) => ({ facture_id: f.id, fournisseur_id: f.fournisseur_id, depot_cherche: aCle(f), extraction: reduite(f) })) };
      }
      if (sql === sqlAgences(true) || sql === sqlAgences(false)) {
        const avec = sql === sqlAgences(true);
        return { rows: agences.filter((a) => v[0].includes(a.fournisseur_id)).map((a) => ({ ...a, code_postal: avec ? a.code_postal ?? null : null, fournisseur_siren: SIREN })) };
      }
      if (sql === SQL_DEPOTS_PAR_SIRET) {
        return { rows: factures.filter((f) => v[0].includes(f.fournisseur_id) && f.extraction?.depot && String(f.extraction?.fournisseur?.siret ?? '').length === 14)
          .map((f) => ({ fournisseur_id: f.fournisseur_id, siret: f.extraction.fournisseur.siret, code_postal: f.extraction.depot.code_postal, ville: f.extraction.depot.ville })) };
      }
      if (sql === SQL_PROPOSER) {
        const [facture_id, agence_id, raison, preuveTexte, declencheur] = v;
        const f = factures.find((x) => x.id === facture_id);
        if (refusPour[facture_id]) return { rows: [{ r: { ecrite: false, refus: refusPour[facture_id] } }] };
        if (f.decision === 'accepter') return { rows: [{ r: { ecrite: false, refus: 'deja_choisie_par_une_personne' } }] };
        const preuve = preuveTexte === null ? null : JSON.parse(preuveTexte);
        const der = props.filter((p) => p.facture_id === facture_id).at(-1);
        if (der && der.agence_id === agence_id && der.raison === raison && stable(der.preuve) === stable(preuve)) return { rows: [{ r: { ecrite: false, refus: 'meme_proposition' } }] };
        props.push({ facture_id, agence_id, raison, preuve, declencheur });
        return { rows: [{ r: { ecrite: true, proposition_id: fid(9000 + props.length), agence_id } }] };
      }
      throw new Error(`requête inattendue : ${sql.slice(0, 60)}`);
    },
  };
  const acces = { dansTransaction: async (config, robot, lectureSeule, fn) => { transactions.push({ robot, lectureSeule }); try { return await fn(cx); } catch (e) { if (process.env.DEBUG_AD3) console.error(e); throw e; } } };
  return { acces, cx, props, requetes, transactions, ecritures: () => requetes.filter(([s]) => s === SQL_PROPOSER).length };
}

const facture = (n, extra = {}) => ({ id: fid(n), fournisseur_id: FA, source_nom: 'lecture:courrier', decision: null, ...extra });
const AGENCES = [
  { id: A1, fournisseur_id: FA, siret: SIRET, ville: 'Ville A', code_postal: '04000', actif: true, fusionne_dans: null },
  { id: A2, fournisseur_id: FA, siret: null, ville: 'Ville B', code_postal: null, actif: true, fusionne_dans: null },
];

describe('AD3 : la passe de l’agence trouvée', () => {
  test('AD3-1 même ville : la règle de agences.js est celle de la lecture (moteur.js), sur les mêmes cas', () => {
    const cas = ["Saint-Martin-d'Exemple", 'Saint Martin dExemple', 'Villeneuve-Exemple Cedex 3', 'Villeneuve-Exemple', 'BOURG SUR RIVIERE France', 'Bourg-sur-Rivière',
      'St Exemple', 'Ste Exemple', 'VILLE-A Cedex', '  ville   a  ', "L’Exemple", '', null];
    for (const c of cas) assert.equal(villeComparable(c), villeComparableLecture(c), String(c));
    for (const [a, b] of [["Saint-Martin-d'Exemple", 'Saint Martin dExemple'], ['Villeneuve-Exemple Cedex 3', 'Villeneuve-Exemple'], ['BOURG SUR RIVIERE France', 'Bourg-sur-Rivière'], ['Ville A', 'Ville B']]) {
      assert.equal(memeVille(a, b), villeComparableLecture(a) !== '' && villeComparableLecture(a) === villeComparableLecture(b), `${a} / ${b}`);
    }
  });

  test('AD3 découpage de l’adresse : même résultat que codesPostauxDe de la lecture (CS, BP, TSA, Cedex)', () => {
    for (const adresse of ['CS 40099 - 04999 VILLE-A Cedex', 'BP 12345 04000 Ville A', 'TSA 10001, 04000 Ville A', '1 rue Exemple, 04000 Ville A', 'Cedex 12345 04100 Ville B']) {
      assert.equal(lieuDeAdresse(adresse)?.code_postal ?? null, codesPostauxDe(adresse)[0] ?? null, adresse);
    }
  });

  test('AD3-7 routine à la lecture : la passe propose par la seule porte, sur la voie du robot des règles, et journalise seulement ce qui est écrit', async () => {
    const b = fausseBase({ factures: [facture(1, { extraction: { depot: depot('04000', 'VILLE A', '1 rue Exemple'), fournisseur: { siren: SIREN } } }),
      facture(2, { source_nom: 'relecture:depot', extraction: { depot: depot('04999', 'Ville E'), fournisseur: { siren: SIREN } } })], agences: AGENCES });
    const journal = [];
    const p = creerPasseAgences({ acces: b.acces, robot: ROBOT, journal: (e) => journal.push(e) });
    const bilan = await p.passer({});
    assert.deepEqual({ etat: bilan.etat, examinees: bilan.examinees, ecrites: bilan.ecrites }, { etat: 'ok', examinees: 2, ecrites: 2 });
    assert.deepEqual(b.props.map((x) => [x.facture_id, x.agence_id, x.raison, x.declencheur]), [[fid(1), A1, 'depot_une_agence', 'lecture'], [fid(2), null, 'depot_sans_agence', 'rattrapage']]);
    assert.deepEqual(b.props[0].preuve, { code_postal: '04000', ville: 'VILLE A', adresse: '1 rue Exemple' });
    assert.ok(b.transactions.every((t) => t.robot === ROBOT), 'toujours la voie du robot des règles');
    assert.equal(b.transactions[0].lectureSeule, true, 'la lecture des candidates est en lecture seule');
    assert.ok(b.transactions.slice(1).every((t) => t.lectureSeule === false), 'une courte transaction par proposition');
    assert.equal(journal.length, 1);
    assert.deepEqual({ ...journal[0], dureeMs: 0 }, { action: 'agences_depot', statut: 'ok', code: 'agences_proposees', ecrites: 2, restants: 0, dureeMs: 0 });
    assert.ok(!JSON.stringify(journal).includes('Ville'), 'aucune valeur de facture au journal');
    // Le passage suivant, sans rien de neuf : aucune ligne, aucun journal.
    const j2 = []; const p2 = creerPasseAgences({ acces: b.acces, robot: ROBOT, journal: (e) => j2.push(e) });
    const bilan2 = await p2.passer({});
    assert.equal(bilan2.ecrites, 0); assert.equal(bilan2.inchangees, 2); assert.equal(j2.length, 0); assert.equal(b.props.length, 2);
    // Le déclencheur : relecture pour une facture déjà examinée.
    assert.equal(declencheurDe({ examinee: true, source_nom: 'lecture:courrier' }), 'relecture');
    assert.equal(declencheurDe({ examinee: false, source_nom: 'relecture:fond' }), 'rattrapage');
  });

  test('AD3-7 refus nommé et panne : journalisés par leur code, jamais bloquants ; la routine appelle la passe juste après rattraperCases, avant la lecture', async () => {
    const b = fausseBase({ factures: [facture(1, { extraction: { depot: depot('04000', 'Ville A') } }), facture(2, { extraction: { depot: null, fournisseur: { siret: SIRET } } })],
      agences: AGENCES, refusPour: { [fid(1)]: 'proposition_figee' } });
    const journal = [];
    const p = creerPasseAgences({ acces: b.acces, robot: ROBOT, journal: (e) => journal.push(e) });
    const bilan = await p.passer({});
    assert.deepEqual(bilan.refus, { proposition_figee: 1 });
    assert.equal(bilan.ecrites, 1);
    assert.deepEqual(journal.map((e) => e.code), ['agences_proposees', 'agences_refus']);
    assert.deepEqual(journal[1].refus, { proposition_figee: 1 });
    // Refus durable : la facture n'est plus reprise par cette instance (elle ne bloque pas les autres).
    await p.passer({});
    assert.ok(b.requetes.filter(([s]) => s === SQL_CANDIDATS_PASSE).at(-1)[1][3].includes(fid(1)));
    // Panne de la base : rien d'écrit, jamais d'exception, une ligne de journal « lecture_en_echec » (un code, aucune valeur).
    const casse = fausseBase({ panne: true });
    const jc = [];
    assert.equal((await creerPasseAgences({ acces: casse.acces, robot: ROBOT, journal: (e) => jc.push(e) }).passer({})).etat, 'erreur');
    assert.deepEqual(jc.map((e) => [e.action, e.statut, e.code]), [['agences_depot', 'erreur', 'lecture_en_echec']]);
    // Refus durables : aussi les refus de forme et l'agence désactivée (même refus à chaque passage sinon).
    for (const r of ['preuve_invalide', 'raison_invalide', 'declencheur_invalide', 'agence_inactive', 'proposition_figee']) assert.ok(REFUS_DURABLES.includes(r), r);
    // La routine : à côté de rattraperCases, avant relierLignes et la lecture ; voie du robot des règles ; try/catch.
    const source = lire('functions/src/base/lecture-courrier.js');
    assert.match(source, /await rattraperCases\(config, debut\);\n\s*await proposerAgences\(config\);\n\s*await relierLignes\(config, debut\);/);
    assert.match(source, /creerPasseAgences\(\{ acces, robot: \{ voie: 'robot_regles', utilisateur: UTILISATEUR_ROBOT_REGLES \}, maintenant, journal \}\)/);
    assert.match(source, /async function proposerAgences\(config\) \{\n\s*try \{ await passeAgences\.passer\(config\); \} catch/);
  });

  test('AG1a AG-8 SIRET lu à la clé fausse, sans dépôt : la passe range « siret_secours », preuve { regle: 3 } sans siret, même vu avec deux villes ; preuve acceptée par la porte (152)', async () => {
    const faux = SIRET.slice(0, 13) + String((+SIRET[13] + 1) % 10);
    const autres = [facture(10, { decision: 'accepter', extraction: { depot: depot('04000', 'Ville A'), fournisseur: { siret: faux } } }), facture(11, { decision: 'accepter', extraction: { depot: depot('04100', 'Ville B'), fournisseur: { siret: faux } } })];
    const b = fausseBase({ factures: [...autres, facture(1, { extraction: { depot: null, fournisseur: { siret: faux } } })], agences: [AGENCES[0]] });
    await creerPasseAgences({ acces: b.acces, robot: ROBOT, journal: () => {} }).passer({});
    assert.deepEqual(b.props.map((x) => [x.facture_id, x.agence_id, x.raison, x.preuve]), [[fid(1), A1, 'siret_secours', { regle: 3 }]]);
    // La porte : le siret n'est obligatoire que pour la règle 1.
    assert.match(lire('outils/base/migrations/152_agence_depot_suite.sql').replace(/\s+/g, ' '), /\(p_preuve ->> 'regle'\) <> '1' and coalesce\(jsonb_typeof\(p_preuve -> 'siret'\), 'null'\) = 'null'/);
  });

  test('AD3-7 D5 : les villes par SIRET sont lues en UNE requête par passage, seulement quand une facture sans dépôt porte un SIRET', async () => {
    const autres = [facture(10, { extraction: { depot: depot('04000', 'Ville A'), fournisseur: { siret: SIRET } } }), facture(11, { decision: 'accepter', extraction: { depot: depot('04100', 'Ville B'), fournisseur: { siret: SIRET } } })];
    const b = fausseBase({ factures: [...autres, facture(1, { extraction: { depot: null, fournisseur: { siret: SIRET } } }), facture(2, { extraction: { depot: null, fournisseur: { siret: SIRET } } })], agences: AGENCES });
    await creerPasseAgences({ acces: b.acces, robot: ROBOT }).passer({});
    assert.equal(b.requetes.filter(([s]) => s === SQL_DEPOTS_PAR_SIRET).length, 1);
    assert.deepEqual(b.props.filter((x) => x.facture_id <= fid(2)).map((x) => x.raison), ['siret_plusieurs_villes', 'siret_plusieurs_villes']);
    assert.deepEqual(b.props.find((x) => x.facture_id === fid(1)).preuve, { siret: SIRET });
    const sansBesoin = fausseBase({ factures: [facture(1, { extraction: { depot: depot('04000', 'Ville A') } })], agences: AGENCES });
    await creerPasseAgences({ acces: sansBesoin.acces, robot: ROBOT }).passer({});
    assert.equal(sansBesoin.requetes.filter(([s]) => s === SQL_DEPOTS_PAR_SIRET).length, 0);
  });

  test('AD3-7 plafond de temps : un passage qui dépasse BUDGET_AGENCES_MS s’arrête, le suivant reprend là où il s’est arrêté', async () => {
    assert.equal(BUDGET_AGENCES_MS, 20_000); assert.equal(AGENCES_PAR_PASSAGE, 100); assert.equal(TOUR_AGENCES_MS, 30 * 60_000);
    const horloge = { t: 0 };
    const factures = Array.from({ length: 5 }, (_, i) => facture(i + 1, { extraction: { depot: depot('04000', 'Ville A') } }));
    const b = fausseBase({ factures, agences: AGENCES, horloge, coutRequeteMs: 4_000 });
    const p = creerPasseAgences({ acces: b.acces, robot: ROBOT, maintenant: () => horloge.t });
    const un = await p.passer({});
    assert.ok(un.examinees > 0 && un.examinees < 5, `premier passage partiel (${un.examinees})`);
    assert.equal(un.restants, 5 - un.examinees);
    const deux = await p.passer({});
    assert.ok(deux.examinees > 0);
    let n = 0; while (b.props.length < 5 && n++ < 5) await p.passer({});
    assert.deepEqual(b.props.map((x) => x.facture_id), factures.map((f) => f.id), 'chaque facture une seule fois, dans l’ordre');
  });

  test('AD3-6 clé depot absente ou nulle : clé absente = rien ; null = examinée', async () => {
    const b = fausseBase({ factures: [facture(1, { extraction: { fournisseur: { siren: SIREN } } }), facture(2, { extraction: { depot: null, fournisseur: { siret: SIRET } } })], agences: AGENCES });
    await creerPasseAgences({ acces: b.acces, robot: ROBOT }).passer({});
    assert.deepEqual(b.props.map((x) => [x.facture_id, x.raison]), [[fid(2), 'siret_secours']]);
    assert.deepEqual(b.props[0].preuve, { regle: 1, siret: SIRET });
    assert.match(SQL_CANDIDATS_PASSE.replace(/\s+/g, ' '), /s\.extraction \? 'depot'/);
  });

  test('AD3-8 pas d’écriture de l’agence ; n8n refusé', () => {
    const source = lire('functions/src/base/agence-depot.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const fonctions = [...source.matchAll(/public\.([a-z_]+)\s*\(/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(fonctions)].sort(), ['agence_depot_suite', 'fournisseur_facture_ia', 'proposer_agence_facture', 'scan_affiche_facture'].sort());
    assert.ok(!/creer_agence|modifier_agence|changer_agence|choisir_agence_facture|decider_facture|factures_compter|valider_cases/.test(source));
    assert.ok(!/\binsert into|\bupdate public\.|\bdelete from/i.test(source), 'aucune écriture directe');
    assert.ok(!/openrouter|creerClientIA|lireSecret|fetch\(/i.test(source), 'aucun appel d’IA ni réseau');
    for (const rpc of ['creer_agence_avec_code_postal', 'proposer_agence_facture']) {
      assert.ok(RPC_INTERDITES_N8N.includes(rpc), `${rpc} interdite à n8n`);
      assert.ok(!RPC_PERMISES_N8N.includes(rpc), `${rpc} jamais permise à n8n`);
    }
  });

  test('AD3-15 listes de lectures ; AD3-16 n8n inchangé', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('factures_agence_trouvee'));
    assert.ok(LECTURES_ASSISTANT.includes('factures_agence_trouvee'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('factures_agence_trouvee'));
    assert.ok(!LECTURES_NAVIGATEUR.includes('propositions_ia') && !LECTURES_ASSISTANT.includes('propositions_ia'), 'la table reste fermée');
    assert.ok(LECTURES_NAVIGATEUR.includes('factures_cases_ia'), 'la vue 104 reste lue comme avant');
    const migration = lire('outils/base/migrations/152_agence_depot_suite.sql');
    assert.ok(!/create or replace view public\.factures_cases_ia/i.test(migration), '152 ne redéfinit pas factures_cases_ia');
    assert.match(migration, /grant select on public\.factures_agence_trouvee to porte;/);
  });

  test('AD3-9 repli sans 152 : « non installée », aucune requête d’écriture', async () => {
    const b = fausseBase({ factures: [facture(1, { extraction: { depot: depot('04000', 'Ville A') } })], agences: AGENCES, installee: false });
    const journal = [];
    const bilan = await creerPasseAgences({ acces: b.acces, robot: ROBOT, journal: (e) => journal.push(e) }).passer({});
    assert.equal(bilan.etat, 'non_installee');
    assert.deepEqual(b.requetes.map(([s]) => s), [SQL_AGENCES_INSTALLEES]);
    assert.equal(b.ecritures(), 0); assert.equal(journal.length, 0);
    assert.match(SQL_AGENCES_INSTALLEES, /agence_depot_suite\(\)/);
    assert.match(SQL_AGENCES_INSTALLEES, /proposer_agence_facture\(uuid, uuid, text, jsonb, text\)/);
  });

  test('AD3-10 reprise bornée : 100 par passage, les jamais-examinées d’abord, puis le tour ; deux passages = aucune ligne de plus', async () => {
    const horloge = { t: 0 };
    const factures = Array.from({ length: 130 }, (_, i) => facture(i + 1, { extraction: { depot: depot('04000', 'Ville A') } }));
    const b = fausseBase({ factures, agences: AGENCES });
    const p = creerPasseAgences({ acces: b.acces, robot: ROBOT, maintenant: () => horloge.t });
    const un = await p.passer({});
    assert.equal(un.examinees, 100); assert.equal(b.props.length, 100);
    assert.deepEqual(b.props.map((x) => x.facture_id), factures.slice(0, 100).map((f) => f.id));
    const deux = await p.passer({});
    assert.equal(b.props.length, 130, 'les 30 jamais examinées au passage suivant');
    assert.equal(deux.ecrites, 30);
    // La place qui reste (70) sert au tour des déjà examinées (le premier tour d'une instance est dû tout de suite) : aucune ligne de plus (même valeur, raison et preuve).
    assert.equal(deux.examinees, 100); assert.equal(deux.inchangees, 70);
    const trois = await p.passer({});
    assert.equal(trois.examinees, 0, 'le tour suivant attend 30 minutes');
    horloge.t += TOUR_AGENCES_MS;
    const quatre = await p.passer({});
    assert.equal(quatre.examinees, 60, 'le tour reprend après son curseur, jusqu’à la fin');
    assert.equal(quatre.inchangees, 60);
    horloge.t += TOUR_AGENCES_MS;
    const cinq = await p.passer({});
    assert.equal(cinq.examinees, 100, 'puis revient au début, 100 au plus');
    assert.deepEqual(b.requetes.filter(([s]) => s === SQL_CANDIDATS_PASSE).at(-1)[1].slice(0, 3), [100, null, true]);
    assert.equal(b.props.length, 130);
    // Les comptages de l'installation existent.
    const comptage = lire('outils/base/scripts/152-comptage.sql');
    assert.match(comptage, /begin transaction read only;/); assert.match(comptage, /rollback;/);
  });

  test('AD3-17 facture rouverte sautée ; une facture qui compte ou rejetée non plus', async () => {
    const b = fausseBase({ factures: [facture(1, { rouverte: true, extraction: { depot: depot('04000', 'Ville A') } }), facture(2, { decision: 'accepter', extraction: { depot: depot('04000', 'Ville A') } }),
      facture(3, { decision: 'refuser', extraction: { depot: depot('04000', 'Ville A') } }), facture(4, { archivee: true, extraction: { depot: depot('04000', 'Ville A') } })], agences: AGENCES });
    const bilan = await creerPasseAgences({ acces: b.acces, robot: ROBOT }).passer({});
    assert.equal(bilan.examinees, 0); assert.equal(b.ecritures(), 0);
    const sql = SQL_CANDIDATS_PASSE.replace(/\s+/g, ' ');
    assert.match(sql, /r\.decision = 'rouverte'/);
    assert.match(sql, /order by d\.rang desc limit 1\), ''\) not in \('accepter', 'refuser'\)/);
    // Relecture du 22/12 : les filtres sur la facture passent AVANT le scan affiché ; le fournisseur n'est calculé que pour les lignes rendues.
    assert.ok(sql.indexOf('i.id > $2::uuid') < sql.indexOf("s.extraction ? 'depot'"));
    assert.match(SQL_DEPOTS_PAR_SIRET.replace(/\s+/g, ' '), /where \(i\.fournisseur_id = any\(\$1::uuid\[\]\) or i\.etablissement_id in .* or i\.fournisseur_siren in /);
    assert.match(sql, /i\.archive_le is null/);
  });

  test('AD3-18 pas de doublon avec une clé nulle (adresse null) : deux passages, une seule ligne', async () => {
    const b = fausseBase({ factures: [facture(1, { extraction: { depot: depot('04999', 'Ville E', null) } })], agences: AGENCES });
    const horloge = { t: 0 };
    const p = creerPasseAgences({ acces: b.acces, robot: ROBOT, maintenant: () => horloge.t });
    await p.passer({}); horloge.t += TOUR_AGENCES_MS; await p.passer({});
    assert.equal(b.props.length, 1);
    assert.deepEqual(b.props[0].preuve, { code_postal: '04999', ville: 'Ville E', adresse: null });
  });

  test('AD3-11 bis essai = passe : sur le même jeu, les comptes par raison de l’essai égalent ce que la passe écrit', async () => {
    const jeu = () => [
      facture(1, { extraction: { depot: depot('04000', 'Ville A') } }), facture(2, { extraction: { depot: depot('04999', 'Ville E') } }),
      facture(3, { extraction: { depot: null, fournisseur: { siret: SIRET } } }), facture(4, { extraction: { depot: null } }),
      facture(5, { fournisseur_id: FB, extraction: { depot: depot('04000', 'Ville A') } }), facture(6, { extraction: { fournisseur: { siren: SIREN } } }),
      facture(7, { rouverte: true, extraction: { depot: depot('04000', 'Ville A') } }), facture(8, { decision: 'accepter', extraction: { depot: depot('04000', 'Ville A') } }),
    ];
    const passe = fausseBase({ factures: jeu(), agences: AGENCES });
    await creerPasseAgences({ acces: passe.acces, robot: ROBOT }).passer({});
    const ecrites = Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, 0]));
    for (const p of passe.props) ecrites[p.raison] += 1;
    const essai = fausseBase({ factures: jeu(), agences: AGENCES });
    const m = await mesurerAgencesEssai(essai.cx);
    assert.equal(m.mesure, true);
    assert.deepEqual({ ...m.comptes, sans_depot_lu: 0 }, ecrites);
    assert.equal(m.comptes.sans_depot_lu, 1, 'la facture sans clé « depot »');
    assert.deepEqual(Object.keys(m.comptes).sort(), [...RAISONS_AGENCE, 'sans_depot_lu'].sort());
    assert.equal(essai.ecritures(), 0, 'l’essai n’écrit rien');
    // Sans la colonne code_postal (149 pas installée) : la lecture des agences se fait sans elle ; sans les fonctions de 074 et 104 : non mesuré.
    const sansCp = fausseBase({ factures: jeu(), agences: AGENCES, codePostal: false });
    await mesurerAgencesEssai(sansCp.cx);
    assert.ok(sansCp.requetes.some(([s]) => s === sqlAgences(false)) && !sansCp.requetes.some(([s]) => s === sqlAgences(true)));
    // Essai BORNÉ : une erreur ou un dépassement des 10 s rendent « non mesuré » sans faire tomber l'essai ; le délai de chaque requête est remis comme avant.
    const borne = (cx0, opts) => mesurerAgencesEssaiBorne({ interroger: async (sql, v) => {
      if (/^(savepoint|release|rollback to|set local)/.test(sql)) { sqlsBorne.push(sql); return { rows: [] }; }
      if (/current_setting\('statement_timeout'\)/.test(sql)) return { rows: [{ v: '0' }] };
      if (/set_config\('statement_timeout'/.test(sql)) { sqlsBorne.push(`remis ${v[0]}`); return { rows: [] }; }
      return cx0.interroger(sql, v);
    } }, opts);
    let sqlsBorne = [];
    const ok = await borne(fausseBase({ factures: jeu(), agences: AGENCES }).cx);
    assert.equal(ok.mesure, true);
    assert.deepEqual(sqlsBorne, ['savepoint ad3_essai_depot', 'set local statement_timeout = 10000', 'release savepoint ad3_essai_depot', 'remis 0']);
    sqlsBorne = [];
    const ko = await borne(fausseBase({ panne: true }).cx);
    assert.deepEqual([ko.mesure, ko.raison, ko.comptes.depot_une_agence], [false, 'erreur', 0]);
    assert.ok(sqlsBorne.includes('rollback to savepoint ad3_essai_depot'));
    const horloge = { t: 0 };
    const lent = await borne(fausseBase({ factures: jeu(), agences: AGENCES, horloge, coutRequeteMs: 6_000 }).cx, { maintenant: () => horloge.t });
    assert.deepEqual([lent.mesure, lent.raison], [false, 'delai']);
    const vieille = fausseBase({ mesurable: false });
    assert.deepEqual(await mesurerAgencesEssai(vieille.cx), { mesure: false, comptes: Object.fromEntries(CLES_ESSAI_DEPOT.map((k) => [k, 0])) });
  });
});
