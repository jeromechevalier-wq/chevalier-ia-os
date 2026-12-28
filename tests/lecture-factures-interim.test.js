// Règle propre à deux sociétés d'intérim (une seule règle, 22/12/2026) : consigne pour l'IA, blocs « une personne, une semaine » rangés comme des bons « INT », contrôles, cadres jaunes, écran, assistant.
// Aucun appel réseau ; tout est INVENTÉ (personnes, chantiers, contrats, montants autour de 100 €). Les SIREN ne sont pas écrits ici : ils sont pris dans la règle.
// Ces tests servent à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt. Pour la consigne : (a) la phrase voulue y est ; (b) une réponse inventée conforme garde ses valeurs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, consigneAvec, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleLignes, PHRASES_BLOCS } from '../js/modules/achatsfactures/controles.js';
import { bonsDe, lectureQuiColle, intertitres, titreBon, aDesBonsLisibles, FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';
import { etiquetteBon } from '../js/modules/achatsfactures/reperes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'interim');
const [SIREN, SIREN2] = REGLE.sirens;
const espacer = (s) => `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6)}`;
const ESPACE = { siren: '999999999', noms: ['Client Exemple'] };
const CONSIGNE = consigneAvec(REGLE);
const CHANTIER = 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01';

/** Un client d'IA inventé : rend les réponses dans l'ordre ; un appel de plus fait échouer le test. */
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => {
    const r = reponses[vus.push(d) - 1];
    assert.ok(r !== undefined, 'appel IA de trop');
    return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: null, modele: d.modele };
  } };
};
const texteEnvoye = (d) => d.messages[0].content.find((x) => x.type === 'text')?.text ?? '';
const l = (designation, quantite, prix_unitaire_ht, total_ht, groupe) => ({ designation, reference: null, quantite, prix_unitaire_ht, total_ht, taux_tva: 20, bon_livraison: null, groupe });
const bloc = (plus = {}) => ({ interimaire: 'DUPONT MARTIN', qualification: 'COFFREUR N2 COEF 185', semaine: '2026.11', contrat: '0001', chantier: CHANTIER, heures: 10, total_ht: 110, ...plus });

// Une lecture inventée conforme : deux personnes, trois blocs (110 €, 100 €, 90 €), le deuxième coupé entre deux pages.
const LIGNES = () => [
  l('Hrs normales (12-13/03)', 10, 10, 100, 1), l('Prime de trajet', 2, 5, 10, 1),
  l('Hrs normales (16-20/03)', 8, 10, 80, 2), l('Prime de trajet', 4, 5, 20, 2),
  l('Hrs normales (12-13/03)', 9, 10, 90, 3), l('Remboursement frais', -1, null, null, 3),
];
const BLOCS = () => [bloc(), bloc({ semaine: '2026.12', heures: 8, total_ht: 100 }), bloc({ interimaire: 'DURAND LUC', qualification: 'MANOEUVRE', contrat: '0002', chantier: 'CHANTIER INVENTE', heures: 9, total_ht: 90 })];
const LU = (plus = {}) => ({
  fournisseur: 'Exemple Interim', siret: `${SIREN}00018`, siren: SIREN, numero: 'EX-900001', date: '2026-03-31', echeance: '2026-04-30', total_ht: 300, total_tva: 60, total_ttc: 360,
  destinataire: { nom: 'Client Exemple', siren: '999999999' }, lignes: LIGNES(), blocs: BLOCS(), ...plus,
});

const EN_TETE = (n, siren = SIREN) => ['EXEMPLE INTERIM', `Siret : ${espacer(siren)} 00018`, 'Facture', 'Numéro | EX-900001', 'Date | 31/03/2026', `Page ${n}`,
  'Commande / Référence | Nom / Qualification / Prestation | Qté ou Hres | Taux / P.Unit | Montant HT'];
const PAGES = (siren = SIREN) => [[
  ...EN_TETE(1, siren),
  'RUE DES LILAS;12 | DUPONT MARTIN : COFFREUR N2 COEF 185', 'AVENUE DU PORT 13000 | Semaine 2026.11', 'MARSEILLE 01',
  'Ctr:0001 | Hrs normales (12-13/03) | 10,00 | 10,00 | 100,00', 'Prime de trajet | 2,00 | 5,00 | 10,00',
  'DUPONT MARTIN Semaine 2026.11 | 10,00 | 110,00',
  'RUE DES LILAS;12 | DUPONT MARTIN : COFFREUR N2 COEF 185', 'AVENUE DU PORT 13000 | Semaine 2026.12', 'MARSEILLE 01',
  'Ctr:0001 | Hrs normales (16-20/03) | 8,00 | 10,00 | 80,00',
], [
  ...EN_TETE(2, siren),
  'Prime de trajet | 4,00 | 5,00 | 20,00', 'Semaine 2026.12 | 100,00', 'DUPONT | MARTIN | Semaine 2026.12 | 8,00 | 100,00',
  'CHANTIER INVENTE | DURAND LUC : MANOEUVRE', 'Semaine 2026.11',
  'Hrs normales (12-13/03) | 9,00 | 10,00 | 90,00', 'Remboursement frais | -1,00', 'Semaine 2026.11 | 90,00', 'DURAND LUC Semaine 2026.11 | 9,00 | 90,00',
  'CHANTIER INVENTE | 27,00 | 300,00',
  'Mention inventée | Nb Heures | Base exo | Base HT | Taux | Tva', '27,00 | 300,00 | 20,00 | 60,00', 'Total TTC | 360,00 Eur',
]];
const lireTexte = (reponse, { siren = SIREN, client = faux(reponse) } = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: PAGES(siren) }) }, client, espace: ESPACE });
const scan = (client, options = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client, espace: ESPACE, ...options });
/** Le crochet de la règle, seul, comme sur un scan (pas de texte). */
const ranger = (lu, { texte = '' } = {}) => {
  const f = mettreEnForme(lu, { espace: ESPACE });
  return REGLE.bonsDeLaLecture({ json: lu, lignes: f.lignes, groupes: f.releves.extras.map((e) => e.groupe), nbTableau: f.releves.nbTableau, texte, ht: f.scan.montant_ht });
};
const refuse = (r, code) => assert.deepEqual(r, { bons: [], avertissements: [code] });

describe('I1. Reconnaissance par les deux SIREN seulement', () => {
  test('I1.1 SIREN lu, SIRET écrit avec espaces ou collé : reconnu ; jamais par un nom ni un en-tête', () => {
    for (const s of [SIREN, SIREN2]) {
      assert.equal(regleDuFournisseur({ siren: s })?.id, 'interim');
      assert.equal(regleDuFournisseur({ texte: `Siret : ${espacer(s)} 00034` })?.id, 'interim');
      assert.equal(regleDuFournisseur({ texte: `N° Siret ${s} 00024` })?.id, 'interim');
      assert.equal(regleDuFournisseur({ texte: `TVA FR00${s}` }), null, 'collé à un n° de TVA : pas une reconnaissance');
    }
    assert.deepEqual([REGLE.motsNom, REGLE.entetes, REGLE.sirens.length], [[], [], 2]);
    for (const nom of ['Interim Nation 13', 'Epsilone', 'EPSILONE TRAVAIL TEMPORAIRE']) assert.equal(regleDuFournisseur({ nom, texte: nom }), null);
  });
  test('I1.2 sous un autre nom : reconnue par son SIREN ; le SIREN de l\'espace n\'est jamais reconnu ; un autre fournisseur reste lu par tout le monde', async () => {
    assert.equal((await lireTexte(LU({ fournisseur: 'EXEMPLE TRAVAIL TEMPORAIRE', siren: SIREN2, siret: `${SIREN2}00018` }), { siren: SIREN2 })).regle_fournisseur, 'interim');
    assert.equal(regleDuFournisseur({ siren: ESPACE.siren }), null);
    const client = faux(LU({ siren: '123456789', siret: '12345678900011' }));
    const lu = await scan(client);
    assert.deepEqual([client.vus.length, lu.regle_fournisseur, lu.scan.extraction.bons], [1, null, undefined]);
  });
});

describe('I2. Une rangée de détail = une ligne', () => {
  test('I2.1 (a) la consigne : libellé seul, nombres tels qu\'imprimés, rangée sans montant gardée, une prime n\'est pas un « frais »', () => {
    assert.match(CONSIGNE, /Chaque rangée de détail donne UNE ligne de "lignes" : "designation" = le libellé imprimé de la rangée seul, dates entre parenthèses comprises/);
    assert.match(CONSIGNE, /SANS le nom de la personne, SANS la semaine, SANS « Ctr: », SANS la qualification/);
    assert.match(CONSIGNE, /même si quantité × taux ne retombe pas sur le montant : ne corrige rien/);
    assert.match(CONSIGNE, /Une rangée sans taux ni montant \(par exemple « Remboursement frais »\) est gardée/);
    assert.match(CONSIGNE, /ne mets jamais "frais": true/);
  });
  test('I2.2 (b) désignation rendue telle que reçue, nombre imprimé jamais corrigé, « Remboursement frais » gardé sans montant', () => {
    const f = mettreEnForme(LU({ lignes: [l('DUPONT MARTIN S2026.11 - Hrs', 3, 10, 29, 1), l('Remboursement frais', -1, null, null, 1)] }), { espace: ESPACE });
    assert.deepEqual(f.lignes.map((x) => [x.designation, x.quantite, x.prix_unitaire_ht, x.montant_ht]), [['DUPONT MARTIN S2026.11 - Hrs', 3, 10, 29], ['Remboursement frais', -1, null, null]]);
  });
});

describe('I3. Les totaux ne sont jamais des lignes', () => {
  test('I3.1 (a) la consigne : fin de bloc décrite par son CONTENU, « Semaine | total » sans nom, total du chantier', () => {
    assert.match(CONSIGNE, /La rangée de fin de bloc n'est JAMAIS une ligne : c'est la dernière rangée du bloc, souvent en gras, faite du nom de l'en-tête du bloc suivi de « Semaine AAAA\.SS », puis d'un nombre d'heures et d'un total, sans taux/);
    assert.match(CONSIGNE, /La rangée « Semaine AAAA\.SS » suivie d'un total, sans nom, juste avant la rangée de fin de bloc, n'est JAMAIS une ligne/);
    assert.match(CONSIGNE, /Le total du chantier \([^)]*\) n'est JAMAIS une ligne/);
  });
  test('I3.2 (b) trois réponses conformes (un chantier, deux chantiers, un bloc coupé entre deux pages) : les bons blocs', () => {
    const un = ranger(LU({ total_ht: 110, total_tva: 22, total_ttc: 132, lignes: LIGNES().slice(0, 2), blocs: BLOCS().slice(0, 1) }));
    assert.deepEqual([un.bons.length, un.avertissements], [1, []]);
    const r = ranger(LU());
    assert.deepEqual([r.bons.map((b) => [b.premiere_ligne, b.derniere_ligne]), r.avertissements], [[[1, 2], [3, 4], [5, 6]], []]);
    assert.deepEqual([...new Set(r.bons.map((b) => b.chantier))], [CHANTIER, 'CHANTIER INVENTE']);
  });
  test('I3.3 réponse FAUSSE qui range la fin d\'un bloc comme une ligne : aucun bloc, un avertissement, jamais rangé en silence', async () => {
    const lignes = LIGNES(); lignes.splice(2, 0, l('DUPONT MARTIN Semaine 2026.11', 10, null, 110, 1));
    const lu = await lireTexte(LU({ lignes }), { client: faux(LU({ lignes }), LU({ lignes })) });
    assert.equal(lu.scan.extraction.bons, undefined);
    assert.ok(lu.avertissements.includes('ligne_total_de_bloc') && lu.avertissements.includes('somme_lignes_differente_ht'));
  });
});

test('I2.4 l\'unité « h » des rangées d\'heures : demandée par la consigne, gardée telle que lue ; jamais inventée par le code', async () => {
  assert.match(CONSIGNE, /"unite" = "h" sur chaque rangée d'heures \(libellé qui commence par « Hrs » ou « Heures »/);
  assert.match(CONSIGNE, /null sur toutes les autres rangées \(prime, indemnité, panier, repas, trajet/);
  const lu = await lireTexte(LU({ lignes: LIGNES().map((x) => ({ ...x, unite: x.designation.startsWith('Hrs') ? 'h' : null })) }));
  assert.deepEqual(lu.lignes.map((x) => x.unite), ['h', null, 'h', null, 'h', null]);
  assert.deepEqual([...new Set((await lireTexte(LU())).lignes.map((x) => x.unite))], [null]);
});

test('I4.1 contrat : jamais la référence d\'une ligne, rangé dans le bloc', async () => {
  assert.match(CONSIGNE, /"reference" reste null sur chaque ligne : « Ctr:NNNN » est le numéro de contrat du bloc/);
  const lu = await lireTexte(LU());
  assert.deepEqual([...new Set(lu.lignes.map((x) => x.reference_fournisseur))], [null]);
  assert.deepEqual(lu.scan.extraction.bons.map((b) => b.contrat), ['0001', '0001', '0002']);
});

describe('I5. Les blocs rangés dans `extraction.bons`', () => {
  test('I5.1 lecture complète d\'un PDF texte : la forme exacte d\'un bloc, `lignes_lues`, la règle notée ; la réponse de l\'IA n\'est pas recopiée', async () => {
    const lu = await lireTexte(LU());
    const ex = lu.scan.extraction;
    assert.deepEqual(ex.bons[0], { type: 'INT', numero: '2026.11 DUPONT MARTIN', date: null, commande: null, chantier: CHANTIER, premiere_ligne: 1, derniere_ligne: 2,
      interimaire: 'DUPONT MARTIN', qualification: 'COFFREUR N2 COEF 185', semaine: '2026.11', contrat: '0001', heures: 10, total_ht: 110 });
    assert.deepEqual([ex.lignes_lues, ex.regle_fournisseur, ex.avertissements, ex.blocs], [[100, 10, 80, 20, 90, null], 'interim', [], undefined]);
  });
  test('I5.2 numéro : 80 caractères au plus suffixe compris (limite de la base), la semaine jamais coupée ; deux blocs identiques : deux numéros', () => {
    const long = `${'A'.repeat(49)} ${'B'.repeat(50)}`;
    const blocs = BLOCS().map((b) => ({ ...b, interimaire: long, semaine: '2026.11' }));
    const { bons } = ranger(LU({ blocs }));
    assert.equal(new Set(bons.map((b) => b.numero)).size, 3);
    for (const b of bons) { assert.ok(b.numero.length <= 80 && b.numero.startsWith('2026.11 A') && b.numero === b.numero.trim()); assert.equal(b.interimaire, long); }
    assert.ok(bons[1].numero.endsWith(' (2)') && bons[2].numero.endsWith(' (3)'));
  });
  test('I5.3 textes ramenés sur une ligne et coupés ; heures ou total illisibles : null', () => {
    const { bons } = ranger(LU({ blocs: [bloc({ chantier: `RUE\nINVENTEE ${'x'.repeat(300)}`, qualification: 'q'.repeat(200), contrat: '9'.repeat(60), heures: 'dix', total_ht: '110,00' }), ...BLOCS().slice(1)] }));
    assert.deepEqual([bons[0].chantier.length, bons[0].chantier.startsWith('RUE INVENTEE x'), bons[0].qualification.length, bons[0].contrat.length, bons[0].heures, bons[0].total_ht], [200, true, 120, 40, null, 110]);
  });
  test('I5.4 les blocs collent aux lignes enregistrées (mêmes contrôles que `bons_de_extraction` de la base) ; lignes changées : plus rien', async () => {
    const lu = await lireTexte(LU());
    const lignes = lu.lignes.map((x, i) => ({ ...x, position: i + 1 }));
    assert.equal(bonsDe(lectureQuiColle(lu.scan.extraction, lignes), lignes.length).length, 3);
    assert.equal(lectureQuiColle(lu.scan.extraction, lignes.slice(1)), null);
  });
  test('I5.5 l\'équivalent de la requête de la PR : personne, semaine, chantier, heures et total retrouvés dans l\'analyse', async () => {
    const { scan: s } = await lireTexte(LU());
    const rendu = s.extraction.bons.filter((b) => b.type === 'INT').map((b) => [b.interimaire, b.semaine, b.chantier ?? null, b.heures, b.total_ht]);
    assert.deepEqual(rendu, [['DUPONT MARTIN', '2026.11', CHANTIER, 10, 110], ['DUPONT MARTIN', '2026.12', CHANTIER, 8, 100], ['DURAND LUC', '2026.11', 'CHANTIER INVENTE', 9, 90]]);
  });
});

describe('I6. Contrôles par le code, sans jamais corriger', () => {
  test('I6.a total d\'un bloc ≠ somme de ses lignes (plus de 5 centimes) : bloc gardé, avertissement ; total absent : pas de contrôle', () => {
    const avec = (total_ht) => ranger(LU({ total_ht: null, blocs: [bloc({ total_ht }), ...BLOCS().slice(1)] }));
    assert.deepEqual([avec(110.05).avertissements, avec(110.06).avertissements, avec(null).avertissements], [[], ['bloc_total_different'], []]);
    assert.deepEqual([avec(120).bons.length, avec(120).bons[0].total_ht], [3, 120]);
  });
  test('I6.b somme des blocs ≠ HT de la facture : blocs gardés, avertissement ; un total de bloc manquant : l\'addition n\'est pas faite', () => {
    assert.deepEqual([ranger(LU({ total_ht: 200 })).avertissements, ranger(LU({ total_ht: 200 })).bons.length], [['blocs_somme_differente'], 3]);
    assert.deepEqual(ranger(LU({ total_ht: 200, blocs: [bloc({ total_ht: null }), ...BLOCS().slice(1)] })).avertissements, []);
  });
  test('I6.c semaine illisible ou nom vide : aucun bloc (un bloc en moins décalerait les suivants)', () => {
    for (const plus of [{ semaine: '11' }, { semaine: '2026.54' }, { semaine: '2026.00' }, { semaine: null }, { semaine: 2026.1 }, { interimaire: ' ' }, { interimaire: null }, { interimaire: '---' }]) refuse(ranger(LU({ blocs: [bloc(plus), ...BLOCS().slice(1)] })), 'blocs_incoherents');
  });
  test('I6.d PDF texte : nom ou semaine absents du texte : aucun bloc ; prénom dans une cellule à part, accents et casse : trouvés ; scan : rien à comparer', async () => {
    const texte = PAGES().flat().join('\n');
    assert.equal(ranger(LU({ blocs: [bloc({ interimaire: 'Dupont Màrtin' }), ...BLOCS().slice(1)] }), { texte }).bons.length, 3);
    refuse(ranger(LU({ blocs: [bloc({ interimaire: 'DUPONT MARCEL' }), ...BLOCS().slice(1)] }), { texte }), 'bloc_non_verifie');
    refuse(ranger(LU({ blocs: [bloc({ semaine: '2026.13' }), ...BLOCS().slice(1)] }), { texte }), 'bloc_non_verifie');
    const lu = await lireTexte(LU({ blocs: [bloc({ interimaire: 'DUPONT MARCEL' }), ...BLOCS().slice(1)] }));
    assert.deepEqual([lu.scan.extraction.bons, lu.scan.extraction.lignes_lues, lu.avertissements], [undefined, undefined, ['bloc_non_verifie']]);
    assert.equal(ranger(LU({ blocs: [bloc({ interimaire: 'DUPONT MARCEL' }), ...BLOCS().slice(1)] })).bons.length, 3);
  });
  test('I6.e pas de clé `blocs`, ou une liste vide : rien, sans avertissement', () => {
    for (const blocs of [undefined, null, [], 'texte']) assert.deepEqual(ranger(LU({ blocs })), { bons: [], avertissements: [] });
  });
  test('I6.f une désignation qui porte la semaine ou le nom : aucun bloc ; « S11 » seul ne suffit pas', () => {
    const avec = (designation) => ranger(LU({ lignes: [l(designation, 10, 10, 100, 1), ...LIGNES().slice(1)] }));
    for (const d of ['Semaine 2026.11 - Hrs normales', 'Hrs normales S2026.11', 'dupont martin : hrs normales', 'Hrs normales - DURAND LUC']) refuse(avec(d), 'ligne_total_de_bloc');
    for (const d of ['Hrs normales S11', 'Prime DUPONT', 'PRIMES 2026.11']) assert.equal(avec(d).bons.length, 3, d);
  });
  test('I6.g blocs et lignes qui ne s\'accordent pas (rang absent, sauté, qui recule, bloc sans ligne, bloc en trop) : aucun bloc', () => {
    for (const rangs of [[1, 1, 2, null, 3, 3], [null, 1, 2, 2, 3, 3], [1, 1, 3, 3, 3, 3], [1, 2, 1, 2, 3, 3], [1, 1, 2, 2, 2, 2], [2, 2, 2, 2, 3, 3], [1, 1, 2, 2, 3, 4], [1, 1, 2, 2, 3, 0], [1, 1, 2, 2, 3, 2.5]]) {
      refuse(ranger(LU({ lignes: LIGNES().map((x, i) => ({ ...x, groupe: rangs[i] })) })), 'blocs_incoherents');
    }
    refuse(ranger(LU({ blocs: [null, ...BLOCS().slice(1)] })), 'blocs_incoherents');
  });
});

test('I7.1 le total du chantier : jamais une ligne, aucune clé ne le transporte ; la somme des blocs est comparée au HT', () => {
  assert.doesNotMatch(REGLE.consigne, /total_chantier/);
  assert.deepEqual(ranger(LU({ total_ht: 400 })).avertissements, ['blocs_somme_differente']);
});

test('I8.1 chantier : le texte de la colonne de gauche, nom et adresse ensemble ; absent : clé absente, jamais inventé', () => {
  assert.match(CONSIGNE, /"chantier" = le texte de la colonne de gauche de l'en-tête du bloc, tel qu'imprimé, ses rangées jointes par un espace, nom et adresse ensemble/);
  assert.match(CONSIGNE, /Ne choisis et n'invente jamais un chantier/);
  const { bons } = ranger(LU({ blocs: [bloc({ chantier: null }), ...BLOCS().slice(1)] }));
  assert.deepEqual([Object.hasOwn(bons[0], 'chantier'), bons[1].chantier], [false, CHANTIER]);
});

describe('I9. Cadres jaunes des rangées de détail', () => {
  const rangees = (p = PAGES()) => p.flatMap((pg, i) => pg.map((texte, k) => ({ page: i + 1, texte, k })));
  const lignes = () => LIGNES().map((x, i) => ({ position: i + 1, designation: x.designation, quantite: x.quantite, montant_ht: x.total_ht }));
  const cadres = (rs, ls = lignes()) => REGLE.cadresDeLignes({ rangees: rs, lignes: ls, cadreDeRangee: (r) => ({ page: r.page, texte: r.texte }) });
  test('I9.1 un cadre par rangée de détail, dans l\'ordre, même coupées entre deux pages ; jamais un total ni un en-tête', () => {
    assert.deepEqual([...cadres(rangees())].map(([p, c]) => [p, c.page, c.texte.split(' | ').at(-1)]), [[1, 1, '100,00'], [2, 1, '10,00'], [3, 1, '80,00'], [4, 2, '20,00'], [5, 2, '90,00'], [6, 2, '-1,00']]);
    assert.ok([...cadres(rangees()).values()].every((c) => !/Semaine|CHANTIER|Total/.test(c.texte)));
  });
  test('I9.2 vrai PDF : la règle commune seule n\'en pose pas autant ; autre SIREN : exactement la sortie d\'avant', async () => {
    const p = await lirePdf(pdf({ rangees: PAGES() }), { positions: true });
    const reperer = (siren, regles) => repererFacture({ pages: p.pages_positionnees, lignes: lignes(), extraction: { fournisseur: { siren } }, numero: 'EX-900001', ...(regles ? { regles } : {}) });
    const sans = REGLES_FOURNISSEURS.filter((r) => r.id !== 'interim');
    const n = (c) => c.filter((x) => x.nature === 'ligne').length;
    assert.equal(n(reperer(SIREN)), 6);
    assert.ok(n(reperer(SIREN, sans)) < 6);
    assert.deepEqual(reperer('123456789'), reperer('123456789', sans));
  });
  test('I9.3 preuve non tenue (rangée de détail en moins, montant différent, ligne en trop, autre facture à la suite, montant absent d\'un seul côté) : null', () => {
    const sansUne = rangees().filter((r) => !r.texte.startsWith('Prime de trajet | 4,00'));
    assert.equal(cadres(sansUne), null);
    assert.equal(cadres(rangees(), lignes().map((x) => (x.position === 2 ? { ...x, montant_ht: 11 } : x))), null);
    assert.equal(cadres(rangees(), [...lignes(), { position: 7, montant_ht: 5 }]), null);
    assert.equal(cadres(rangees([...PAGES(), PAGES()[1]])), null);
    assert.equal(cadres(rangees(), lignes().map((x) => (x.position === 6 ? { ...x, montant_ht: 5 } : x))), null);
  });
  test('I9.4 rangées de forme inattendue (OCR : nombres seuls, cellules en trop, en-tête illisible, cadre manquant) : null, jamais d\'erreur', () => {
    const changer = (de, vers) => rangees().map((r) => (r.texte.startsWith(de) ? { ...r, texte: vers } : r));
    assert.equal(cadres(changer('Prime de trajet | 2,00', '2,00 | 5,00 | 10,00')), null);
    assert.equal(cadres(changer('Prime de trajet | 2,00', 'Prime de trajet | 1,00 | 2,00 | 5,00 | 10,00')), null);
    assert.equal(cadres(changer('Commande', 'Comrnande')), null);
    assert.equal(cadres([]), null);
    assert.equal(REGLE.cadresDeLignes({ rangees: rangees(), lignes: lignes(), cadreDeRangee: () => null }), null);
    assert.equal(REGLE.cadresDeLignes({}), null);
  });
});

describe('I10. Le mécanisme commun du moteur', () => {
  /** Une lecture avec un crochet d'essai, posé sur une règle inventée (scan relu : `regles` est celle donnée). */
  const avecCrochet = async (crochet, plus = {}) => {
    const regle = { id: 'essai', sirens: ['123456782'], relireLesScans: true, consigne: 'Consigne essai', bonsDeLaLecture: crochet, avertissementsBons: ['code_essai', 'somme_lignes_differente_ht'], ...plus };
    const lu = LU({ siren: '123456782', siret: null });
    return scan(faux(lu, lu), { regles: [regle] });
  };
  const bon = (plus = {}) => ({ type: 'X', numero: 'N1', premiere_ligne: 1, derniere_ligne: 2, ...plus });
  test('I10.1 aucun mot propre à l\'intérim dans le moteur ni dans la règle commune des cadres', () => {
    for (const f of ['moteur.js', 'reperes.js']) {
      const code = readFileSync(new URL(`../functions/src/base/lecture-factures/${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(code, /interim|intérim|Ctr:|\bsemaine\b|\bblocs\b.*json/i, f);
      for (const s of REGLE.sirens) assert.ok(!code.includes(s));
    }
  });
  test('I10.2 le crochet reçoit la réponse, les lignes, les rangs et le HT ; ses bons valables sont rangés avec `lignes_lues`', async () => {
    let vu = null;
    const lu = await avecCrochet((x) => { vu = x; return { bons: [bon()], avertissements: ['code_essai', 'code_inconnu', 'somme_lignes_differente_ht'] }; });
    assert.deepEqual([Object.keys(vu).sort(), vu.groupes, vu.nbTableau, vu.texte, vu.ht, vu.json.blocs.length], [['groupes', 'ht', 'json', 'lignes', 'nbTableau', 'texte'], [1, 1, 2, 2, 3, 3], 6, '', 300, 3]);
    assert.deepEqual([lu.scan.extraction.bons, lu.scan.extraction.lignes_lues.length], [[bon()], 6]);
    assert.deepEqual(lu.avertissements, ['code_essai'], 'seuls les codes de la liste fermée, jamais un code du moteur');
  });
  test('I10.3 un seul défaut de forme : aucun bon rangé, rien n\'est touché', async () => {
    const fautes = [[], 'x', [null], [bon({ numero: '' })], [bon({ numero: ' N1' })], [bon({ numero: 'n'.repeat(81) })], [bon({ numero: 5 })], [bon({ premiere_ligne: 0 })], [bon({ derniere_ligne: 7 })], [bon({ premiere_ligne: 3 })],
      [bon({ derniere_ligne: 1.5 })], [bon(), bon({ premiere_ligne: 3, derniere_ligne: 4 })], [bon(), bon({ numero: 'N2', premiere_ligne: 2 })], [bon({ note: 'a\nb' })], [bon({ note: 'a'.repeat(201) })], [bon({ note: {} })],
      [bon({ note: NaN })], [bon({ note: true })], Array.from({ length: 301 }, (_, i) => bon({ numero: `N${i}` }))];
    for (const bons of fautes) {
      const lu = await avecCrochet(() => ({ bons, avertissements: [] }));
      assert.deepEqual([lu.ok, Object.hasOwn(lu.scan.extraction, 'bons'), Object.hasOwn(lu.scan.extraction, 'lignes_lues')], [true, false, false], JSON.stringify(bons).slice(0, 80));
    }
  });
  test('I10.4 un crochet en erreur, ou qui ne rend rien : la lecture reste, sans avertissement ; sans règle ou sans crochet : la sortie d\'avant', async () => {
    const sansCrochet = await avecCrochet(undefined);
    for (const crochet of [() => { throw new Error('essai'); }, () => null, () => ({})]) assert.deepEqual(await avecCrochet(crochet), sansCrochet);
    assert.deepEqual([sansCrochet.regle_fournisseur, sansCrochet.avertissements, sansCrochet.scan.extraction.bons], ['essai', [], undefined]);
  });
  test('I10.5 refus : les bons déjà relevés par la lecture de tout le monde restent exactement comme avant', async () => {
    const lignes = LIGNES().map((x) => ({ ...x, bon_livraison: 'B-1001' }));
    const regle = (crochet) => [{ id: 'essai', sirens: ['123456782'], relireLesScans: true, consigne: 'c', ...(crochet ? { bonsDeLaLecture: crochet } : {}) }];
    const lu = LU({ siren: '123456782', siret: null, lignes });
    const avant = await scan(faux(lu, lu), { regles: regle(null) });
    assert.equal(avant.scan.extraction.bons.length, 1);
    assert.deepEqual(await scan(faux(lu, lu), { regles: regle(() => ({ bons: [], avertissements: [] })) }), avant);
  });
  test('I10.6 scan reconnu : 2 appels, jamais 3 ; la SECONDE réponse va au crochet, la règle est notée', async () => {
    const client = faux(LU({ blocs: undefined }), LU());
    const lu = await scan(client);
    assert.deepEqual([client.vus.length, lu.appels.map((a) => a.etape), lu.regle_fournisseur, lu.scan.extraction.bons.length], [2, ['lecture', 'lecture_regle'], 'interim', 3]);
    assert.ok(!texteEnvoye(client.vus[0]).includes(REGLE.consigne) && texteEnvoye(client.vus[1]).includes(REGLE.consigne));
  });
  test('I10.7 relecture non gardée : le crochet n\'est pas appelé, aucun bloc, la première lecture reste', async () => {
    const lu = await scan(faux(LU(), LU({ total_ht: 200, total_ttc: 260 })));
    assert.deepEqual([lu.regle_fournisseur, lu.scan.extraction.bons, lu.scan.montant_ht, lu.avertissements], [null, undefined, 300, ['relecture_scan_non_retenue']]);
  });
});

describe('I11. Écran : le titre d\'un bloc', () => {
  const b = { type: 'INT', numero: '2026.11 DUPONT MARTIN (2)', date: null, commande: null, interimaire: 'DUPONT MARTIN', semaine: '2026.11', chantier: 'CHANTIER INVENTE', premiere_ligne: 1, derniere_ligne: 2 };
  test('I11.1 « NOM PRÉNOM · semaine AAAA.SS · Chantier : … » ; sans chantier ; sans nom : son numéro seul ; jamais « BL n° »', () => {
    assert.equal(titreBon(b), 'DUPONT MARTIN · semaine 2026.11 · Chantier : CHANTIER INVENTE');
    assert.equal(titreBon({ ...b, chantier: undefined }), 'DUPONT MARTIN · semaine 2026.11');
    assert.equal(titreBon({ ...b, interimaire: null }), '2026.11 DUPONT MARTIN (2)');
    assert.deepEqual([etiquetteBon(b), etiquetteBon({ ...b, interimaire: undefined })], ['DUPONT MARTIN · semaine 2026.11', '2026.11 DUPONT MARTIN (2)']);
  });
  test('I11.2 les blocs s\'affichent sans ajouter la règle à la liste des lectures par code ; l\'étape « Chantiers » prend le même titre', () => {
    assert.ok(!FOURNISSEURS_AVEC_BONS.regles.includes('interim'));
    assert.equal(aDesBonsLisibles({ fournisseur: 'Exemple', extraction: { regle_fournisseur: 'interim' } }), false);
    assert.deepEqual([...intertitres(bonsDe({ bons: [b] }, 2), 2)], [[1, ['DUPONT MARTIN · semaine 2026.11 · Chantier : CHANTIER INVENTE']]]);
    // 27/12/2026 (tableau unique) : l'étape n'écrit plus le titre d'un bon elle-même ; c'est le tableau « Les lignes » (ce même titre) qui le dessine à toutes les étapes.
    const lire = (f) => readFileSync(new URL(`../js/modules/achatsfactures/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(lire('affectation-etape.js'), /titreBon\(/);
    assert.match(lire('affectation-etape.js'), /function extension\(d\)/);
    assert.match(lire('examiner.js'), /const titres = intertitres\(bons, \(lignes \?\? \[\]\)\.length\);/);
    assert.match(lire('examiner.js'), /blocLignes\(etape\.ouverte\(\) \? etape\.extension\(d\) : null\)/);
  });
  test('I11.3 la lecture n\'enregistre aucun chantier : seul le texte est dans l\'analyse', async () => {
    const lu = await lireTexte(LU());
    assert.equal(lu.scan.extraction.bons[2].chantier, 'CHANTIER INVENTE');
    assert.doesNotMatch(JSON.stringify(lu), /chantier_id|chantierId/);
  });
});

describe('I12. Réglages : la règle est décrite', () => {
  test('I12.1 deux SIREN, pas de lecture par le code, chaque partie décrite ; la consigne sans son titre', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'interim');
    assert.deepEqual([d.reconnu_par, d.lecture_par_code, typeof REGLE.lire], [REGLE.sirens.map((s) => `SIREN ${espacer(s)}`), false, 'undefined']);
    for (const c of ['reconnaissance', 'scans_relus', 'blocs', 'interimaire', 'semaine', 'contrat', 'chantier', 'controles', 'cadres_lignes', 'consigne_ia']) assert.ok(d.regles.some((r) => r.code === c), c);
    assert.ok(REGLE.consigne.split('\n').slice(1).every((x) => x.startsWith('- ')));
    assert.equal(d.consigne_ia.length, REGLE.consigne.split('\n').length - 1);
  });
  test('I12.2 branchée entre les deux règles voisines ; le fichier montré à l\'écran la contient', () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.deepEqual(ids.slice(ids.indexOf('interim') - 1, ids.indexOf('interim') + 2), ['mycoop', 'interim', 'armafer']);
    assert.ok(readFileSync(new URL('../js/os/regles-lecture-donnees.js', import.meta.url), 'utf8').includes('"interim"'));
  });
});

describe('I13. Une phrase pour chaque code', () => {
  test('I13.1 les cinq codes de la règle ont chacun leur phrase, aucune de trop', () => assert.deepEqual(Object.keys(PHRASES_BLOCS).sort(), [...REGLE.avertissementsBons].sort()));
  for (const [code, phrase] of Object.entries(PHRASES_BLOCS)) {
    test(`I13.2 « ${code} » : le contrôle des lignes passe en alerte (orange), jamais en rouge, avec sa phrase`, () => {
      const k = controleLignes({ lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100, extraction: { lecture: 'ia', regle_fournisseur: 'interim', avertissements: [code] } }, [{ position: 1 }]);
      assert.equal(k.etat, 'alerte');
      assert.ok(k.phrase.includes(phrase) && !phrase.endsWith('.'));
    });
  }
});

test('I14.1 rien ne change pour les autres : la consigne de tout le monde, les titres « BL n° … » et un scan inconnu', async () => {
  assert.equal(consigneAvec(null), CONSIGNE_LECTURE);
  assert.doesNotMatch(CONSIGNE_LECTURE, /blocs|groupe/);
  assert.equal(titreBon({ type: 'BL', numero: '1', date: '2026-01-08', interimaire: 'X' }), 'BL n° 1 · 08/01');
  const lu = await scan(faux(LU({ siren: '123456782', siret: null })));
  assert.deepEqual([lu.regle_fournisseur, Object.hasOwn(lu.scan.extraction, 'bons'), Object.hasOwn(lu.scan.extraction, 'blocs'), lu.avertissements], [null, false, false, []]);
});

test('I15.1 chaque promesse de la consigne : clé `blocs`, rang `groupe`, une seule facture, bon de livraison vide ; envoyée telle quelle à l\'IA', async () => {
  assert.match(CONSIGNE, /Ajoute la clé "blocs" : la liste des blocs dans l'ordre du document/);
  assert.match(CONSIGNE, /Chaque ligne de "lignes" porte la clé "groupe" : le rang de son bloc dans "blocs"/);
  assert.match(CONSIGNE, /Lis seulement la facture dont le numéro est celui de la case « Numéro » de la première page/);
  assert.match(CONSIGNE, /"bon_livraison" reste null/);
  const client = faux(LU());
  await lireTexte(null, { client });
  assert.ok(client.vus.length === 1 && texteEnvoye(client.vus[0]).includes(REGLE.consigne));
});
