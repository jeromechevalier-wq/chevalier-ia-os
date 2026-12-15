// Trésorerie, PR 10 : le MOTEUR de la reprise du classeur (functions/src/base/tresorerie-reprise.js), en fonctions pures. Un test par critère du brief 10 (nom : T-PR10.L<n>).
// Classeurs INVENTÉS (tests/_classeur-reprise.js) : « Société A », 100 €. Aucune base, aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fabriquerClasseurEssai, serie as d, PLAN_ESSAI, entete } from './_classeur-reprise.js';
import * as R from '../functions/src/base/tresorerie-reprise.js';

const AUJOURDHUI = '2026-12-15';

// Le classeur d'essai : un onglet de l'an dernier, deux de cette année, et la Prévision (jamais lue).
const novembre = () => [...entete(),
  ['Société A', 'FA-1', d('2025-10-01'), -100, d('2025-11-15'), null, null, 'VIR'],
  ['Société B', 'FB-9', d('2025-10-20'), -300, d('2025-11-30')],
  ['Société E', 'FE-1', d('2025-10-02'), -80, d('2025-11-10'), 'PAYE', d('2025-11-12'), 'CB'],
];
const janvier = () => [...entete(),
  ['Société A', 'FA-1', d('2025-10-01'), -100, d('2025-11-15'), null, null, 'VIR'],
  ['Société A', 'FA-2', d('2026-01-02'), -200, d('2026-01-20'), 'PAYE', d('2026-01-10'), 'VIR'],
  ['Société C', 'FC-1', d('2026-01-03'), 1000, d('2026-02-01')],
  ['Société A', 'AV-1', d('2026-01-04'), 50, null],
  ['Total', null, null, -300],
  [null, null, null, 150],
  ['certificat de paiement', 'CP-1', d('2026-01-05'), 500],
  ['Société D', 'FD-1', d('2026-01-05'), -70],
  ['Société E', 'FE-2', d('2026-01-05'), 'à voir'],
  ['Société F', 'FF-1', d('2026-01-05'), -40, null, 'BIZARRE'],
  ['Société G', 'FG-1', d('2026-01-05'), -30, null, 'PAYE'],
  ['Société H', 'FH-1', d('2026-01-06'), -60, 'demain', null, null, 'XXX'],
  ['Fusionnée', 'x', null, -1],
];
const fevrier = () => [...entete(),
  ['Societe A', 'FA-3', d('2026-02-01'), -10, d('2026-02-10'), 'A PAYER'],
  ['Soc. B', 'FB-9', d('2025-10-20'), -300, d('2025-11-30'), 'PAYE', d('2026-02-03'), 'VIR'],
  ['Société Dupont Isolation', 'X-1', d('2026-02-01'), -5],
  ['Société Dupond Isolation', 'X-2', d('2026-02-01'), -6],
];
const classeur = () => fabriquerClasseurEssai([
  { nom: 'Novembre 2025', lignes: novembre() },
  { nom: 'Janvier 2026', lignes: janvier(), fusions: ['A17:B17'] },
  { nom: 'Février 2026', lignes: fevrier() },
  { nom: 'Prévision', lignes: [['Solde', 12345]] },
]);
const plan = () => ({ ...PLAN_ESSAI(), sens_societes: { ...PLAN_ESSAI().sens_societes, 'Société Dupont Isolation': 'fournisseur', 'Société Dupond Isolation': 'fournisseur' } });
const faire = (options = {}) => { const lu = R.lireClasseurReprise(classeur(), plan()); return { lu, ...R.preparerReprise(lu, plan(), { aujourdhui: AUJOURDHUI, ...options }) }; };
const motifs = (aRelire) => aRelire.map((r) => r.motif);
const ligne = (lot, numero) => lot.lignes.find((l) => l.numero === numero);

test('T-PR10.L1 le plan de lecture : un plan incomplet est refusé avec la phrase qui dit quoi ajouter, jamais deviné', () => {
  assert.doesNotThrow(() => R.validerPlan(PLAN_ESSAI()));
  const sans = (cle) => { const p = PLAN_ESSAI(); delete p[cle]; return p; };
  assert.throws(() => R.validerPlan(sans('signes')), (e) => e.code === 'plan_invalide' && /positif|negatif/.test(e.message) && /devine/.test(e.message));
  assert.throws(() => R.validerPlan(sans('annee_debut')), (e) => e.code === 'plan_invalide');
  assert.throws(() => R.validerPlan(sans('zones')), (e) => e.code === 'plan_invalide');
  assert.throws(() => R.validerPlan({ ...PLAN_ESSAI(), secret: 1 }), (e) => e.code === 'plan_invalide' && /inconnue/.test(e.message));
  assert.throws(() => R.validerPlan({ ...PLAN_ESSAI(), onglets: [{ motif: '(', groupe_mois: 1, groupe_annee: 2 }] }), (e) => e.code === 'plan_invalide');
  const p = PLAN_ESSAI(); p.zones[0].colonnes.societe = '1';
  assert.throws(() => R.validerPlan(p), (e) => e.code === 'plan_invalide' && /lettre/.test(e.message));
  const q = PLAN_ESSAI(); delete q.zones[0].colonnes.montant;
  assert.throws(() => R.validerPlan(q), (e) => e.code === 'plan_invalide' && /montant/.test(e.message));
  assert.throws(() => R.validerPlan({ ...PLAN_ESSAI(), etats: { payes: [] } }), (e) => e.code === 'plan_invalide');
  for (const e of [(() => { try { R.validerPlan(null); } catch (x) { return x; } return null; })()]) assert.ok(!/undefined|\[object/.test(e.message));
});

test('T-PR10.L2b onglets en abréviation : « JAN 26 », « FEV 26 », « MAR 26 » sont lus (jan, fev, mar), jamais ignorés', () => {
  const p = PLAN_ESSAI(); p.onglets = [{ motif: '^([A-Za-zéû]+)\\.? (\\d{2})$', groupe_mois: 1, groupe_annee: 2 }];
  const ligne = (n) => [...entete(), ['Société A', `FA-${n}`, d('2026-01-05'), -10, null]];
  const octets = fabriquerClasseurEssai([{ nom: 'JAN 26', lignes: ligne(1) }, { nom: 'FEV 26', lignes: ligne(2) }, { nom: 'MAR 26', lignes: ligne(3) }]);
  const res = R.lireClasseurReprise(octets, p);
  assert.deepEqual(res.onglets.map((o) => o.mois), ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(res.onglets_ignores, []);
});

test('T-PR10.L2 la lecture : les onglets de mois sont lus (nom ou numéro de mois), la Prévision est mise de côté, la liste de droite est lue aussi', () => {
  const { lu } = faire();
  assert.deepEqual(lu.onglets.map((o) => o.mois), ['2025-11', '2026-01', '2026-02']);
  assert.deepEqual(lu.onglets_ignores, ['Prévision']);
  // Le plan peut aussi lire « 03-2026 » (mois en chiffres) et une zone à droite.
  const p = PLAN_ESSAI(); p.onglets = [{ motif: '^(\\d{2})-(\\d{4})$', groupe_mois: 1, groupe_annee: 2 }];
  const octets = fabriquerClasseurEssai([{ nom: '03-2026', lignes: [...entete(), ['Société A', 'FA-5', d('2026-03-01'), -10, null, null, null, null, null, 'Société B', 'FB-5', d('2026-03-02'), -20, d('2026-03-30')]] }]);
  const res = R.lireClasseurReprise(octets, p);
  assert.equal(res.lignes.length, 2);
  assert.deepEqual(res.lignes.map((x) => x.zone), ['tableau', 'liste de droite']);
  assert.equal(res.lignes[1].sens_defaut, 'fournisseur');
  assert.equal(res.lignes[1].onglet, '2026-03');
  const { lot } = R.preparerReprise(res, p, { aujourdhui: AUJOURDHUI });
  assert.equal(ligne(lot, 'FB-5').echeance, '2026-03-30');
  assert.equal(ligne(lot, 'FB-5').date_piece, '2026-03-02');
  assert.throws(() => R.lireClasseurReprise(Buffer.from('pas un classeur'), p), (e) => e.code === 'classeur_illisible' && /n.est pas un classeur/.test(e.message));
});

test('T-PR10.L3 sous-totaux, société « certificat de paiement », cellules fusionnées et texte à la place d’un montant : jamais repris, toujours listés', () => {
  const { lot, aRelire } = faire();
  assert.equal(motifs(aRelire).filter((m) => m === 'sous_total').length, 2);
  assert.ok(motifs(aRelire).includes('societe_certificat'));
  assert.ok(motifs(aRelire).includes('cellule_fusionnee'));
  assert.ok(motifs(aRelire).includes('montant_illisible'));
  for (const numero of ['CP-1', 'x', 'FE-2']) assert.equal(ligne(lot, numero), undefined, `${numero} n'est pas repris`);
  const cert = aRelire.find((r) => r.motif === 'societe_certificat');
  assert.equal(cert.gravite, 'a_completer');
  assert.equal(cert.montant, 50000);
  assert.equal(cert.onglet, '2026-01');
  assert.equal(typeof cert.ligne_excel, 'number');
});

test('T-PR10.L4 une même facture recopiée dans plusieurs onglets : la copie de l’onglet le plus récent gagne, les autres vont dans la liste à relire', () => {
  const { lot, aRelire } = faire();
  assert.equal(lot.lignes.filter((l) => l.numero === 'FA-1').length, 1);
  assert.equal(ligne(lot, 'FA-1').source, '2026-01');
  // La facture recopiée sans changement : une simple information.
  assert.equal(aRelire.find((r) => r.motif === 'doublon_onglet').numero, 'FA-1');
  // Non payée en novembre, payée en février : février gagne et la différence est à vérifier.
  assert.equal(ligne(lot, 'FB-9').etat, 'paye');
  assert.equal(ligne(lot, 'FB-9').source, '2026-02');
  assert.equal(aRelire.find((r) => r.motif === 'doublon_etats').gravite, 'a_verifier');
  // Sans numéro : société + montant + date reconnaissent la même facture.
  const octets = fabriquerClasseurEssai([
    { nom: 'Janvier 2026', lignes: [...entete(), ['Société A', null, d('2026-01-02'), -100, null]] },
    { nom: 'Février 2026', lignes: [...entete(), ['Société A', null, d('2026-01-02'), -100, null], ['Société A', null, d('2026-01-09'), -100, null]] },
  ]);
  const res = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: AUJOURDHUI });
  assert.equal(res.lot.lignes.length, 2, 'deux dates différentes = deux factures');
  assert.equal(motifs(res.aRelire).filter((m) => m === 'doublon_onglet').length, 1);
});

test('T-PR10.L5 les signes (spec §5) : facture fournisseur = à payer ; avoir fournisseur = à recevoir ; facture client = à recevoir ; avoir client = à payer', () => {
  assert.equal(R.signeDe('fournisseur', false), -1);
  assert.equal(R.signeDe('fournisseur', true), 1);
  assert.equal(R.signeDe('client', false), 1);
  assert.equal(R.signeDe('client', true), -1);
  const { lot } = faire();
  assert.equal(ligne(lot, 'FA-1').avoir, false);   // écrit en négatif chez un fournisseur = facture normale
  assert.equal(ligne(lot, 'AV-1').avoir, true);    // écrit en positif chez un fournisseur = avoir
  assert.equal(ligne(lot, 'FC-1').avoir, false);   // écrit en positif chez un client = facture normale
  const octets = fabriquerClasseurEssai([{ nom: 'Mars 2026', lignes: [...entete(), ['Société C', 'AC-1', d('2026-03-01'), -40]] }]);
  const res = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: AUJOURDHUI });
  assert.equal(res.lot.lignes[0].avoir, true);
  assert.equal(res.lot.totaux.a_payer, 4000, 'un avoir client se paie');
  // Les montants du lot sont toujours positifs (centimes) : le sens et l'avoir portent le signe.
  assert.ok(lot.lignes.every((l) => Number.isSafeInteger(l.montant) && l.montant >= 0));
  // Les totaux : FA-1 100 + FA-3 10 + FH-1 60 + X-1 5 + X-2 6 à payer ; FC-1 1 000 + AV-1 50 à recevoir ; FB-9 et FA-2 sont payées (hors totaux).
  assert.equal(lot.totaux.a_payer, 10000 + 1000 + 6000 + 500 + 600);
  assert.equal(lot.totaux.a_recevoir, 100000 + 5000);
  assert.equal(lot.totaux.nb_payees, 2);
});

test('T-PR10.L6 on ne devine jamais : sens inconnu, état inconnu, payé sans date de paiement = mis de côté (« à compléter ») avec la raison', () => {
  const { lot, aRelire } = faire();
  for (const [motif, numero] of [['sens_inconnu', 'FD-1'], ['etat_inconnu', 'FF-1'], ['paye_sans_date', 'FG-1']]) {
    const r = aRelire.find((x) => x.motif === motif && x.numero === numero);
    assert.ok(r, `${numero} listé (${motif})`);
    assert.equal(r.gravite, 'a_completer');
    assert.equal(ligne(lot, numero), undefined);
  }
  // Une date illisible et un moyen inconnu ne font pas perdre la ligne : reprise sans cette valeur, à vérifier.
  const h = ligne(lot, 'FH-1');
  assert.equal(h.echeance, null);
  assert.equal(h.moyen, null);
  assert.deepEqual(['date_illisible', 'moyen_inconnu'].map((m) => aRelire.find((r) => r.motif === m).gravite), ['a_verifier', 'a_verifier']);
});

test('T-PR10.L7 orthographes : un même nom écrit de deux façons est réuni (le plus écrit l’emporte), deux noms très proches sont signalés sans être réunis, « Société A » et « Société B » restent deux sociétés', () => {
  const { lot, aRelire } = faire();
  assert.equal(new Set(lot.lignes.filter((l) => /^Soci/.test(l.societe) && ['FA-1', 'FA-2', 'FA-3', 'AV-1'].includes(l.numero)).map((l) => l.societe)).size, 1, 'Societe A et Société A = une seule société');
  assert.equal(ligne(lot, 'FB-9').societe, 'Société B', 'l’alias du plan est appliqué');
  assert.ok(motifs(aRelire).includes('orthographes_reunies'));
  const proche = aRelire.filter((r) => r.motif === 'orthographe_proche');
  assert.equal(proche.length, 1);
  assert.match(proche[0].societe, /Dupont Isolation \/ Société Dupond Isolation|Dupond Isolation \/ Société Dupont Isolation/);
  assert.notEqual(ligne(lot, 'X-1').societe, ligne(lot, 'X-2').societe);
  assert.equal(R.nomSimple('Société É-1'), 'societee1');
});

test('T-PR10.L8 ce qu’on reprend : tout ce qui n’est pas payé (même ancien) et les lignes payées de l’année de départ ; une ligne payée plus ancienne est comptée, pas reprise', () => {
  const { lot, rapport } = faire();
  assert.equal(ligne(lot, 'FB-9').etat, 'paye');
  assert.equal(ligne(lot, 'FA-2').regle_le, '2026-01-10');
  assert.equal(ligne(lot, 'FB-9').regle_le, '2026-02-03');
  assert.equal(ligne(lot, 'FE-1'), undefined, 'payée en 2025 : pas reprise');
  assert.equal(rapport.payees_avant_annee_debut, 1);
  assert.equal(ligne(lot, 'FA-1').etat, 'a_payer');
  assert.equal(ligne(lot, 'FA-1').date_piece, '2025-10-01');
  assert.equal(ligne(lot, 'FA-1').moyen, 'virement');
  // Une facture non payée d'un onglet plus ancien que l'année de départ, absente des onglets récents, est reprise.
  const octets = fabriquerClasseurEssai([{ nom: 'Mars 2024', lignes: [...entete(), ['Société A', 'FA-0', d('2024-02-01'), -70, d('2024-03-01')]] }]);
  const res = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: AUJOURDHUI });
  assert.equal(res.lot.lignes.length, 1);
  assert.equal(res.lot.lignes[0].source, '2024-03');
});

test('T-PR10.L9 la preuve : total non payé repris = total attendu à l’euro ; un écart, une ligne laissée de côté ou l’absence de total attendu le disent', () => {
  const sans = faire();
  assert.equal(sans.rapport.preuve.statut, 'non_comparee');
  const t = sans.lot.totaux;
  const bon = faire({ attendu: { a_payer: t.a_payer, a_recevoir: t.a_recevoir } });
  assert.equal(bon.rapport.preuve.statut, 'incomplete', 'des lignes non payées restent de côté (à compléter) : la preuve n’est pas complète');
  assert.ok(bon.rapport.preuve.laisse_de_cote.nb >= 5);
  const ecart = faire({ attendu: { a_payer: t.a_payer + 100, a_recevoir: t.a_recevoir } });
  assert.equal(ecart.rapport.preuve.statut, 'ecart');
  assert.deepEqual(ecart.rapport.preuve.ecarts, { a_payer: -100, a_recevoir: 0 });
  // Un classeur propre : preuve « ok » seulement si tout est repris.
  const octets = fabriquerClasseurEssai([{ nom: 'Mars 2026', lignes: [...entete(), ['Société A', 'FA-1', d('2026-03-01'), -100.5], ['Société C', 'FC-1', d('2026-03-02'), 20]] }]);
  const propre = R.preparerReprise(R.lireClasseurReprise(octets, PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: AUJOURDHUI, attendu: { a_payer: 10050, a_recevoir: 2000 } });
  assert.equal(propre.rapport.preuve.statut, 'ok');
  assert.equal(propre.lot.totaux.a_payer, 10050, 'les centimes sont exacts');
  assert.equal(R.euroSaisiEnCentimes('1 234,56'), 123456);
  assert.equal(R.euroSaisiEnCentimes('100'), 10000);
  assert.equal(R.euroSaisiEnCentimes('12.5 €'), 1250);
  assert.equal(R.euroSaisiEnCentimes('douze'), null);
  assert.equal(R.enEuros(123456), '1234,56');
});

test('T-PR10.L10 le lot : empreinte stable (l’ordre des lignes ne compte pas), et un lot modifié, dédoublé ou aux totaux faux est refusé', () => {
  const { lot } = faire();
  const copie = JSON.parse(JSON.stringify(lot));
  assert.deepEqual(R.validerLot(copie).lignes.length, lot.lignes.length);
  const renverse = { ...JSON.parse(JSON.stringify(lot)), lignes: [...lot.lignes].reverse() };
  assert.equal(R.validerLot(renverse).empreinte, lot.empreinte);
  const refuse = (modifier, code = 'reprise_fichier_invalide') => {
    const l = JSON.parse(JSON.stringify(lot)); modifier(l);
    assert.throws(() => R.validerLot(l), (e) => e.name === 'LotInvalide' && e.code === code);
  };
  refuse((l) => { l.lignes[0].montant += 1; });                              // empreinte
  refuse((l) => { l.lignes[1].cle = l.lignes[0].cle; });                    // clé en double
  refuse((l) => { l.totaux.a_payer += 100; }, 'reprise_totaux');            // totaux faux
  refuse((l) => { l.lignes[0].sens = 'autre'; });
  refuse((l) => { l.lignes[0].montant = 1.5; });
  refuse((l) => { l.lignes[0].echeance = '2026-02-30'; });
  refuse((l) => { l.lignes[0].moyen = 'especes'; });
  refuse((l) => { l.lignes[0].societe = ' espace '; });
  refuse((l) => { l.extra = 1; });
  refuse((l) => { l.version = 2; });
  refuse((l) => { l.lignes = []; });
  refuse((l) => { l.lignes[0].etat = 'paye'; l.lignes[0].regle_le = null; });
  assert.throws(() => R.validerLot('texte'), (e) => e.name === 'LotInvalide');
  // La phrase de confirmation porte le nombre de lignes RÉELLEMENT nouvelles (compté par la base, pas par le fichier).
  assert.equal(R.phraseDeConfirmation(2), 'REPRENDRE 2 LIGNES');
  // Un lot refusé dit POURQUOI (le programme de lecture l'affiche).
  assert.throws(() => R.validerLot({ ...copie, lignes: [] }), (e) => e.name === 'LotInvalide' && /vide/.test(e.raison));
  assert.throws(() => R.validerLot({ ...copie, lignes: copie.lignes.map((l, i) => (i === 0 ? { ...l, societe: 'x'.repeat(201) } : l)) }), (e) => e.name === 'LotInvalide' && /nom de société/.test(e.raison));
  assert.throws(() => R.validerLot({ ...copie, lignes: copie.lignes.map((l, i) => (i === 0 ? { ...l, numero: 'n'.repeat(101) } : l)) }), (e) => e.name === 'LotInvalide' && /numéro de facture/.test(e.raison));
  assert.equal(R.identifiantReprise(lot.empreinte).length, 12);
});

test('T-PR10.L11 la liste à relire : un fichier tableur (CSV UTF-8, « ; »), « à compléter » en premier, montants en euros, aucune case lue comme une formule', () => {
  const { aRelire } = faire();
  const csv = R.listeARelireEnCsv([...aRelire, { motif: 'sans_societe', gravite: 'a_completer', onglet: '2026-03', ligne_excel: 9, societe: '=SOMME(A1:A9)', numero: '+1', montant: 12345, date_piece: '2026-03-01', echeance: null, etat: '@x', moyen: null }]);
  assert.ok(csv.startsWith('﻿Gravité;Pourquoi;Onglet;Ligne du classeur;Société;N° facture;Date de la facture;Montant;Échéance;État lu;Moyen lu\r\n'));
  const lignes = csv.split('\r\n').filter(Boolean);
  assert.equal(lignes.length, aRelire.length + 2);
  assert.match(lignes[1], /^À compléter;/);
  assert.match(lignes[lignes.length - 1], /^Information;|^À vérifier;/);
  const injectee = lignes.find((x) => x.includes('SOMME'));
  assert.ok(injectee.includes(";'=SOMME(A1:A9);") && injectee.includes(";'+1;") && injectee.includes(";'@x;"), 'une case qui commence par = + @ est protégée');
  assert.ok(injectee.includes(';123,45;') && injectee.includes(';01/03/2026;'));
  assert.ok(!/\$|dollar/i.test(csv));
});

test('T-PR10.L12 dates et montants : série Excel et texte JJ/MM/AAAA, dates qui n’existent pas refusées, centimes exacts', () => {
  assert.equal(R.lireDate(d('2026-02-28')), '2026-02-28');
  assert.equal(R.lireDate('05/03/2026'), '2026-03-05');
  assert.equal(R.lireDate('5.3.26'), '2026-03-05');
  assert.equal(R.lireDate('31/02/2026'), null);
  assert.equal(R.lireDate('demain'), null);
  assert.equal(R.lireDate(12), null);
  assert.equal(R.lireDate(null), null);
  assert.equal(R.versCentimes(100.1), 10010);
  assert.equal(R.versCentimes(0.29), 29);
  assert.equal(R.versCentimes(1234567.89), 123456789);
});

test('T-PR10.L13 le moteur ne fait rien d’autre que calculer : aucun fichier écrit, aucun réseau, aucune variable d’environnement, aucune adresse ni nom de client', () => {
  const source = readFileSync(fileURLToPath(new URL('../functions/src/base/tresorerie-reprise.js', import.meta.url)), 'utf8');
  for (const interdit of ['writeFile', 'appendFile', 'fetch(', 'process.env', 'http://', 'https://', 'nodemailer', 'pg.', 'Date.now', 'new Date()']) assert.ok(!source.includes(interdit), `« ${interdit} » ne doit pas être dans le moteur`);
  assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(source), 'aucune adresse e-mail');
});

// ————— Relecture Fable de la PR 1113 : sens inversé (B1), fusion de factures distinctes (B2), et les détails —————
const planSens = () => ({ ...PLAN_ESSAI(), sens_societes: {}, zones: [{ ...PLAN_ESSAI().zones[0], sens_par_defaut: 'client' }, PLAN_ESSAI().zones[1]] });
const uneFeuille = (lignes, nom = 'Janvier 2026') => fabriquerClasseurEssai([{ nom, lignes: [...entete(), ...lignes] }]);
const preparer = (octets, plan, options = {}) => R.preparerReprise(R.lireClasseurReprise(octets, plan), plan, { aujourdhui: AUJOURDHUI, ...options });

test('T-PR10.L14 B1 : une société classée client dans une zone et fournisseur dans une autre n\'est JAMAIS reprise (ni à l\'envers, ni au hasard) : ses lignes vont à compléter, les totaux ne les comptent pas', () => {
  const octets = uneFeuille([
    ['Société Z', 'ZC-1', null, 100, null, null, null, null, null, 'Société Z', 'ZF-1', null, -200],
    ['Société Y', 'YC-1', null, 300],
  ]);
  const { lot, aRelire, rapport } = preparer(octets, planSens(), { attendu: { a_payer: 20000, a_recevoir: 40000 } });
  assert.deepEqual(lot.lignes.map((l) => l.societe), ['Société Y']);
  assert.equal(motifs(aRelire).filter((m) => m === 'sens_conflit').length, 2);
  assert.ok(aRelire.filter((r) => r.motif === 'sens_conflit').every((r) => r.gravite === 'a_completer' && r.societe === 'Société Z' && r.non_paye === true));
  assert.equal(lot.totaux.a_recevoir, 30000);
  assert.equal(lot.totaux.a_payer, 0);
  assert.equal(rapport.preuve.statut, 'ecart');   // le total attendu (client 400) n'est pas atteint : la preuve ne ment pas
  assert.equal(rapport.preuve.laisse_de_cote.nb, 2);
  assert.match(R.MOTIFS.sens_conflit[1], /n’est pas reprise/);
  // La liste à relire dit la raison, en français.
  assert.match(R.listeARelireEnCsv(aRelire), /classée client dans une zone et fournisseur dans une autre/);
});

test('T-PR10.L15 B2 : sans numéro NI date, on ne fusionne JAMAIS : un loyer de 500 payé en janvier, payé en février, à payer en mars = 3 lignes', () => {
  const plan = { ...PLAN_ESSAI(), sens_societes: { Loyer: 'fournisseur' } };
  const octets = fabriquerClasseurEssai([
    { nom: 'Janvier 2026', lignes: [...entete(), ['Loyer', null, null, -500, null, 'PAYE', d('2026-01-10')]] },
    { nom: 'Février 2026', lignes: [...entete(), ['Loyer', null, null, -500, null, 'PAYE', d('2026-02-10')]] },
    { nom: 'Mars 2026', lignes: [...entete(), ['Loyer', null, null, -500]] },
  ]);
  const { lot, aRelire } = preparer(octets, plan);
  assert.equal(lot.lignes.length, 3);
  assert.deepEqual(lot.lignes.map((l) => l.etat), ['paye', 'paye', 'a_payer']);
  assert.equal(new Set(lot.lignes.map((l) => l.cle)).size, 3);
  assert.ok(!motifs(aRelire).some((m) => m.startsWith('doublon')));
  // Jamais « information : rien à faire » : chaque ligne sans repère est à vérifier.
  const sansRepere = aRelire.filter((r) => r.motif === 'sans_numero_ni_date');
  assert.equal(sansRepere.length, 3);
  assert.ok(sansRepere.every((r) => r.gravite === 'a_verifier'));
  // Deux lignes identiques DANS le même onglet, sans repère : deux lignes aussi.
  const deux = preparer(uneFeuille([['Loyer', null, null, -500], ['Loyer', null, null, -500]]), plan);
  assert.equal(deux.lot.lignes.length, 2);
});

test('T-PR10.L16 B2 : le signe (facture ou avoir) fait partie de la clé : une facture de 100 et son avoir de 100 (même date, ou même numéro) font 2 lignes', () => {
  const plan = { ...PLAN_ESSAI(), sens_societes: { 'Société A': 'fournisseur' } };
  const memeDate = preparer(uneFeuille([['Société A', null, d('2026-01-05'), -100], ['Société A', null, d('2026-01-05'), 100]]), plan);
  assert.equal(memeDate.lot.lignes.length, 2);
  assert.deepEqual(memeDate.lot.lignes.map((l) => l.avoir).sort(), [false, true]);
  assert.ok(!motifs(memeDate.aRelire).some((m) => m.startsWith('doublon')));
  const memeNumero = preparer(uneFeuille([['Société A', 'FA-1', d('2026-01-05'), -100], ['Société A', 'FA-1', d('2026-01-05'), 100]]), plan);
  assert.equal(memeNumero.lot.lignes.length, 2);
  // Et une vraie copie (même numéro, même signe) reste fusionnée.
  const copie2 = preparer(fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(), ['Société A', 'FA-1', d('2026-01-05'), -100]] }, { nom: 'Février 2026', lignes: [...entete(), ['Société A', 'FA-1', d('2026-01-05'), -100]] }]), plan);
  assert.equal(copie2.lot.lignes.length, 1);
});

test('T-PR10.L17 une date de paiement dans le futur : la ligne n\'est pas reprise (jamais cochée payée à l\'avance), à compléter', () => {
  const plan = { ...PLAN_ESSAI(), sens_societes: { 'Société A': 'fournisseur' } };
  const { lot, aRelire } = preparer(uneFeuille([['Société A', 'FA-1', d('2026-01-05'), -100, null, 'PAYE', d('2027-01-01')], ['Société A', 'FA-2', d('2026-01-05'), -100, null, 'PAYE', d('2026-12-15')]]), plan);
  assert.deepEqual(lot.lignes.map((l) => l.numero), ['FA-2']);   // payée aujourd'hui : acceptée
  const f = aRelire.find((r) => r.motif === 'paiement_futur');
  assert.ok(f && f.gravite === 'a_completer' && f.non_paye === true);
});

test('T-PR10.L18 un montant : jamais arrondi en silence (plus de deux décimales = à vérifier), le bruit de calcul est toléré', () => {
  const plan = { ...PLAN_ESSAI(), sens_societes: { 'Société A': 'fournisseur' } };
  assert.equal(R.centimesExacts(1.005), null);
  assert.equal(R.centimesExacts(12.345), null);
  assert.equal(R.centimesExacts(100.1), 10010);
  assert.equal(R.centimesExacts(0.1 + 0.2), 30);
  assert.equal(R.centimesExacts(1234.5), 123450);
  assert.equal(R.centimesExacts(NaN), null);
  const { lot, aRelire } = preparer(uneFeuille([['Société A', 'FA-1', d('2026-01-05'), -1.005], ['Société A', 'FA-2', d('2026-01-05'), -100.1]]), plan);
  assert.deepEqual(lot.lignes.map((l) => [l.numero, l.montant]), [['FA-2', 10010]]);
  const r = aRelire.find((x) => x.motif === 'montant_trop_precis');
  assert.ok(r && r.gravite === 'a_verifier');
});

test('T-PR10.L19 un classeur en dates 1904 est refusé avec une phrase (jamais lu avec quatre ans de décalage)', () => {
  const octets = fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(), ['Société A', 'FA-1', 40000, -100]] }], { date1904: true });
  assert.throws(() => R.lireClasseurReprise(octets, PLAN_ESSAI()), (e) => e.code === 'date1904' && /1904/.test(e.message));
  assert.doesNotThrow(() => R.lireClasseurReprise(uneFeuille([['Société A', 'FA-1', d('2026-01-05'), -100]]), PLAN_ESSAI()));
});

test('T-PR10.L20 la liste à relire (CSV) : un montant négatif légitime n\'est pas précédé d\'une apostrophe ; une formule piégée l\'est toujours', () => {
  const csv = R.listeARelireEnCsv([
    { motif: 'sans_societe', gravite: 'a_completer', onglet: '2026-01', ligne_excel: 5, societe: '=1+1', numero: '-cmd|calc', date_piece: null, montant: -1250, echeance: null, etat: '@SUM(A1)', moyen: '+33' },
    { motif: 'sans_societe', gravite: 'a_completer', onglet: '2026-01', ligne_excel: 6, societe: '-5', numero: '- 3', date_piece: null, montant: 400, echeance: null, etat: null, moyen: null },
  ]);
  assert.match(csv, /;-12,50;/);
  assert.ok(!csv.includes("'-12,50"));
  for (const piege of ["'=1+1", "'-cmd|calc", "'@SUM(A1)", "'+33"]) assert.ok(csv.includes(piege), piege);
});

test('T-PR10.L21 un « attendu » vide n\'est pas une preuve : « non comparée », jamais « ok »', () => {
  const plan = { ...PLAN_ESSAI(), sens_societes: { 'Société A': 'fournisseur' } };
  const octets = uneFeuille([['Société A', 'FA-1', d('2026-01-05'), -100]]);
  assert.equal(preparer(octets, plan, { attendu: {} }).rapport.preuve.statut, 'non_comparee');
  assert.equal(preparer(octets, plan, { attendu: { a_payer: null, a_recevoir: undefined } }).rapport.preuve.statut, 'non_comparee');
  assert.equal(preparer(octets, plan, { attendu: { a_payer: 10000, a_recevoir: 0 } }).rapport.preuve.statut, 'ok');
  assert.equal(preparer(octets, plan, { attendu: { a_payer: 10000 } }).rapport.preuve.statut, 'ok');
});
