// Module Trésorerie, T1a : la SAUVEGARDE COMPLÈTE (functions/src/base/tresorerie-excel.js pour le fichier, tresorerie-base.js pour les lectures et la porte, js/modules/tresorerie pour l'écran).
// Aucune base réelle, aucun réseau, aucune horloge : faux PostgreSQL, fichier ROUVERT avec le lecteur de classeur du Prévisionnel. Données INVENTÉES (« Société A », alice@exemple.test, 100 / 1 000 €).
// Préfixe T1.X (le fichier et la porte) et T1.L (l'écran, sans navigateur). La base est prouvée par outils/base/tests/99_tresorerie_sauvegarde.sql (T1.B).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';
import { decoderEntites } from '../functions/src/excel-commun/xml.js';
import { colVersNum } from '../functions/src/excel-commun/formules.js';
import { cellule } from '../functions/src/excel-commun/feuille.js';
import { construirePrevision, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES } from '../functions/src/base/tresorerie-prevision.js';
import {
  enCentimes, creerServiceTresorerie, lireDonneesSauvegarde, complementsDepuis, SQL_NOTES_INSTALLEES, SQL_ACCES, SQL_AUJOURDHUI, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE, SQL_ECHEANCES, SQL_SAUVEGARDE_INSTALLEE, SQL_SAUVEGARDE_RETIREES, SQL_SAUVEGARDE_HISTORIQUE,
  SQL_SAUVEGARDE_SOCIETES, SQL_SAUVEGARDE_REPETITIONS, SQL_SAUVEGARDE_SOLDES, SQL_RETIREES, SQL_HISTORIQUE, SAUVEGARDE_MAX, MESSAGES_TRESORERIE, SAUVEGARDE_REGLES_ATTENDUES, fabriquerExcelDepuis,
} from '../functions/src/base/tresorerie-base.js';
import {
  fabriquerClasseurTresorerie, texteChangement, ONGLETS_SAUVEGARDE, TEXTES_SAUVEGARDE, ACTIONS_EN_CLAIR, parOuEnClair, nomFichierSauvegarde, nomFichierExcel,
} from '../functions/src/base/tresorerie-excel.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';
import { messageExport, TEXTES_EXCEL, TYPE_XLSX } from '../js/modules/tresorerie/logique-excel.js';

const AUJ = '2026-12-15';
const L = (n, sur = {}) => ({ echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01',
  montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
  urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur });
const LIGNES = () => [L(1, { date_echeance: '2026-09-30', date_saisie: '2026-09-30' }), L(2, { nom: 'Société B', urgent: true, montant_signe: -100000 }), L(3, { nom: 'Société E', sens: 'client', montant_signe: 100000 }),
  L(4, { nom: '=Société piège', regle_le: '2026-12-03' }), L(5, { numero: null, date_piece: null, date_echeance: null, date_saisie: null, montant_signe: null, moyen: null })];
const RESUME = { solde_saisi: '100000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '100.00', recu_depuis: '50.00', solde_calcule: '99950.00', a_payer_fin_mois: '2000.00', nb_sans_date: 1, a_recevoir_fin_mois: '1000.00', dont_en_retard: '200.00', va_rester: '98950.00', fin_mois: '2026-12-31' };
const SEMAINES = [{ rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '1000.00', a_recevoir: '0.00', solde_fin: '98950.00' }];
const PREVISION = () => construirePrevision({ aujourdhui: AUJ, resume: RESUME, semaines: SEMAINES, lignes: [] }, enCentimes);
// L'empreinte de RÉFÉRENCE du fichier sans compléments (au départ celle d'avant T1a, calculée sur main, même entrée) : le bouton « Excel » et la pièce jointe du lundi ne changent pas d'un octet.
// Recalculée le 16/12/2026 pour UN seul changement voulu : l'en-tête de la 8e colonne passe de « PAR » à « RÉGLÉ PAR » (ancienne : 04361de4…80e7).
// Recalculée le 16/12/2026 (PR « Trésorerie A ») pour UN seul changement voulu : les mots de l'onglet Prévision suivent l'écran, « Encaissé depuis cette saisie » et « Encore à encaisser
// d'ici la fin du mois » (test T-PR7.X5 : mêmes mots qu'à l'écran) (ancienne : 1c49d904…9353).
// Recalculée le 16/12/2026 (PR « Trésorerie E ») pour les seuls mots : « à encaisser », « ENCAISSÉ », onglet « Solde à venir » (ancienne : f498219f…7759).
// Recalculée le 30/12/2026 pour UN seul changement voulu : la colonne « NOTE » après « N° FACTURE » (migration 252) (ancienne : 1d1e245a…7237).
const EMPREINTE_REFERENCE_16_12 = 'e2a7e9afe00a85b47ec22cf2c28f28388ed3626df5a476cd9694aa26ac507524';

// Les lignes brutes de la base (dates et montants en texte, comme les rend `pg`) pour les cinq lectures.
const BRUT = () => ({
  retirees: [{ nom: 'Société A', numero: 'A-9', date_piece: '2026-11-02', montant: '100.00', signe: -1, commentaire_retrait: 'doublon', retrait_auto: false, retiree_le: '2026-12-10' },
    { nom: '@Société piège', numero: null, date_piece: null, montant: null, signe: 1, commentaire_retrait: 'facture refusée', retrait_auto: true, retiree_le: '2026-12-01' }],
  historique: [{ quand: '2026-12-15 10:30', qui: 'alice@exemple.test', par_ou: 'ecran', action: 'changer_date', societe: 'Société A', numero: 'A-1',
    avant: { date_saisie: '2027-01-15', urgent: false }, apres: { date_saisie: '2027-01-20', montant_ttc: 1000.5, cle_mystere: 'x' } },
  { quand: '2026-12-14 04:17', qui: 'robot:routine', par_ou: 'robot:routine', action: 'generer_ligne', societe: null, numero: null, avant: null, apres: { date_echeance: '2027-01-15' } }],
  societes: [{ nom: 'Société B', sens: 'client', famille: 'normal', salaires: false, fournisseur: null, archivee_le: null }, { nom: 'Société A', sens: 'fournisseur', famille: 'tva', salaires: true, fournisseur: 'Fournisseur A', archivee_le: '2026-12-01' }],
  repetitions: [{ societe: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: '100.00', montant_prochain: null, moyen: 'prelevement', avoir: false, prochaine_le: '2027-01-15', arretee_le: null, archivee_le: null }],
  soldes: [{ date_solde: '2026-12-08', montant: '1000.00', qui: 'alice@exemple.test', saisi_le: '2026-12-08 09:00' }],
});
const complet = (brut = BRUT()) => fabriquerClasseurTresorerie({ lignes: LIGNES(), prevision: PREVISION(), aujourdhui: AUJ, complements: complementsDepuis(brut) });

function ouvrir(octets) {
  const cl = ouvrirClasseur(octets);
  const feuille = (nom) => {
    const f = cl.feuilles.find((x) => x.nom === nom);
    assert.ok(f, `onglet « ${nom} » absent`);
    const modele = cl.modeleDe(f);
    const brut = cl.texte(f.chemin);
    const lire = (ref) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const c = cellule(modele, colVersNum(m[1]), Number(m[2]));
      if (!c) return null;
      if (c.f) return { formule: c.f.texte };
      if (c.t === 'inlineStr') return { texte: decoderEntites(/<t[^>]*>([\s\S]*?)<\/t>/.exec(c.is ?? '')?.[1] ?? '') };
      return c.v === null ? null : { nombre: Number(c.v) };
    };
    return { lire, texte: (ref) => lire(ref)?.texte ?? null, nombre: (ref) => lire(ref)?.nombre ?? null, brut };
  };
  return { noms: cl.feuilles.map((f) => f.nom), feuille };
}
const jourDeSerie = (s) => new Date(Date.UTC(1899, 11, 30) + Number(s) * 86_400_000).toISOString().slice(0, 10);
/** Le texte de la case A1 de chaque feuille, lu directement dans le zip (les très grosses feuilles dépassent la limite du lecteur de classeur, faite pour les fichiers des clients). */
function premieresCases(octets) {
  const res = [];
  let p = 0;
  while (octets.readUInt32LE(p) === 0x04034b50) {
    const methode = octets.readUInt16LE(p + 8); const taille = octets.readUInt32LE(p + 18); const lNom = octets.readUInt16LE(p + 26); const lExtra = octets.readUInt16LE(p + 28);
    const nom = octets.subarray(p + 30, p + 30 + lNom).toString('utf8');
    const donnees = octets.subarray(p + 30 + lNom + lExtra, p + 30 + lNom + lExtra + taille);
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(nom)) {
      const xml = (methode === 8 ? inflateRawSync(donnees) : donnees).toString('utf8');
      res.push({ n: Number(/sheet(\d+)/.exec(nom)[1]), a1: decoderEntites(/<c r="A1"[^>]*><is><t[^>]*>([\s\S]*?)<\/t>/.exec(xml)?.[1] ?? ''), a2: decoderEntites(/<c r="A2"[^>]*><is><t[^>]*>([\s\S]*?)<\/t>/.exec(xml)?.[1] ?? '') });
    }
    p += 30 + lNom + lExtra + taille;
  }
  return res.sort((a, b) => a.n - b.n);
}

describe('T1.X1 le classeur complet', () => {
  test('T1.X1 les onglets des mois, « Prévision », puis les cinq onglets dans cet ordre', () => {
    const f = complet();
    const o = ouvrir(f.octets);
    assert.deepEqual(o.noms.slice(-6), ['Solde à venir', 'Retirées', 'Historique', 'Sociétés', 'Dépenses récurrentes', 'Soldes saisis']);
    assert.equal(o.noms[0], 'Janvier 2026');
    assert.deepEqual(f.onglets.slice(-5), Object.values(ONGLETS_SAUVEGARDE));
    assert.equal(f.nom, '2026-12-15 tresorerie (sauvegarde complète).xlsx');
    assert.equal(f.nom, nomFichierSauvegarde(AUJ));
  });
  test('T1.X1 des valeurs seulement : aucune formule dans aucun onglet ; un nom piégé reste du texte', () => {
    const o = ouvrir(complet().octets);
    for (const nom of o.noms) assert.doesNotMatch(o.feuille(nom).brut, /<f[ >]/, nom);
    assert.equal(o.feuille('Retirées').texte('A6'), '\'@Société piège');
    const r = o.feuille('Retirées');
    assert.equal(r.texte('A5'), 'Société A');
    assert.equal(r.nombre('E5'), -100);
    assert.equal(jourDeSerie(r.nombre('F5')), '2026-12-10');
    assert.equal(r.texte('G5'), 'doublon');
    assert.equal(r.texte('H6'), 'oui');
    assert.equal(r.texte('E6'), '–', 'montant absent : « – », jamais une case vide');
  });
  test('T1.X1 chaque onglet : titre, colonnes, lignes (sociétés et dépenses rangées par nom, archivées comprises)', () => {
    const o = ouvrir(complet().octets);
    const s = o.feuille('Sociétés');
    assert.equal(s.texte('A1'), 'Trésorerie : Sociétés');
    assert.equal(s.texte('A4'), 'SOCIÉTÉ');
    assert.deepEqual([s.texte('A5'), s.texte('A6')], ['Société A', 'Société B']);
    assert.deepEqual([s.texte('B5'), s.texte('C5'), s.texte('D5')], ['fournisseur', 'oui', 'Fournisseur A']);
    assert.equal(jourDeSerie(s.nombre('E5')), '2026-12-01');
    assert.equal(s.texte('E6'), '–');
    const d = o.feuille('Dépenses récurrentes');
    assert.deepEqual([d.texte('A5'), d.texte('C5'), d.texte('D5'), d.nombre('E5'), d.texte('F5'), d.texte('G5')], ['Société A', 'chaque mois', '15', 100, '–', 'prélèvement']);
    const so = o.feuille('Soldes saisis');
    assert.deepEqual([jourDeSerie(so.nombre('A5')), so.nombre('B5'), so.texte('C5'), so.texte('D5')], ['2026-12-08', 1000, 'alice@exemple.test', '08/12/2026 09:00']);
    const h = o.feuille('Historique');
    assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F'].map((c) => h.texte(`${c}5`)), ['15/12/2026 10:30', 'alice@exemple.test', 'à l’écran', 'date de paiement changée', 'Société A', 'A-1']);
    assert.deepEqual(['C', 'D', 'E', 'G'].map((c) => h.texte(`${c}6`)), ['automatique', 'ligne créée à l’avance par une dépense récurrente', '–', '–']);
  });
  test('SF-3 la feuille Sociétés n’a plus la colonne FAMILLE, les autres restent alignées', () => {
    const s = ouvrir(complet().octets).feuille('Sociétés');
    assert.deepEqual(['A', 'B', 'C', 'D', 'E'].map((c) => s.texte(`${c}4`)), ['SOCIÉTÉ', 'SENS', 'SALAIRES', 'FOURNISSEUR DES ACHATS', 'ARCHIVÉE LE']);
    assert.doesNotMatch(s.brut, /FAMILLE|>TVA<|>cotisations</);
    assert.ok(!s.texte('F4'));
  });
  test('SF-3 l’historique lisible ne dit plus la famille, même dans un objet imbriqué ; seule la famille changée : « – »', () => {
    assert.equal(texteChangement({ famille: 'tva' }), '–');
    assert.equal(texteChangement({ nom: 'Société A', famille: 'normal' }), 'nom : Société A');
    const fusion = texteChangement({ gardee: { nom: 'Société A', famille: 'tva' }, absorbee: { nom: 'Société B', famille: 'cotisations' } });
    assert.match(fusion, /Société A.*Société B/);
    assert.doesNotMatch(fusion, /famille|TVA|cotisations/i);
  });
  test('T1.X1 chaque action de la liste fermée de la base (migrations 082 à 087, puis 101, 199 et 200) a son mot en clair', () => {
    const sql = ['082_tresorerie.sql', '083_tresorerie_pont.sql', '084_tresorerie_societes_repetitions.sql', '087_tresorerie_reprise.sql', '101_tresorerie_doublons.sql', '199_tresorerie_montant_paye_fige.sql', '200_tresorerie_reporter_paiement.sql']
      .map((f) => readFileSync(new URL(`../outils/base/migrations/${f}`, import.meta.url), 'utf8')).join('\n');
    const listes = [...sql.matchAll(/tresorerie_historique_action_liste',\s*'action = any \(array\[([\s\S]*?)\]\)/g)];
    const derniere = listes.at(-1)[1];
    const actions = [...derniere.matchAll(/''([a-z_]+)''/g)].map((m) => m[1]);
    assert.ok(actions.length >= 28);
    assert.ok(actions.includes('reprise') && actions.includes('relier') && actions.includes('pas_doublon'), 'T2 : la dernière liste garde « reprise » et les deux gestes des doublons');
    assert.ok(actions.includes('figer_montant'), '199 : la dernière liste ajoute « figer_montant »');
    assert.ok(actions.includes('reporter'), '200 : la dernière liste ajoute « reporter »');
    for (const a of actions) assert.ok(Object.hasOwn(ACTIONS_EN_CLAIR, a), a);
    assert.equal(parOuEnClair('n8n:pont#3'), 'automatique', 'n8n est une voie automatique comme les robots');
    assert.equal(parOuEnClair('assistant:claude'), 'par l’assistant');
    assert.equal(parOuEnClair('autre_voie'), 'autre_voie');
  });
});

describe('T1.X8 le passage à la nouvelle année', () => {
  // La sauvegarde doit tout garder (brief T1 : « La sauvegarde contient TOUT ») : une facture payée l'an passé n'est dans aucun des onglets « Retirées », « Historique »… : seuls les mois la portent.
  const DEUX_JANVIER = '2027-01-02';
  const PAYEE_2026 = () => [L(1, { numero: 'F-PAYEE-2026', date_echeance: '2026-09-30', date_saisie: '2026-09-30', regle_le: '2026-09-30' }), L(2, { numero: 'F-2027', date_echeance: '2027-01-20', date_saisie: '2027-01-20' })];
  const fabriquer = (plus = {}) => ouvrir(fabriquerClasseurTresorerie({ lignes: PAYEE_2026(), prevision: PREVISION(), aujourdhui: DEUX_JANVIER, ...plus }).octets);
  const numeros = (cl) => cl.noms.filter((n) => / \d{4}$/.test(n)).map((n) => [n, cl.feuille(n).brut.includes('F-PAYEE-2026')]);

  test('T1.X8 la sauvegarde complète garde les mois des années passées (la facture payée en 2026 y est)', () => {
    const cl = fabriquer({ complements: complementsDepuis(BRUT()) });
    assert.equal(cl.noms[0], 'Janvier 2026');
    assert.deepEqual(numeros(cl).filter(([, dedans]) => dedans).map(([n]) => n), ['Septembre 2026']);
  });
  test('T1.X8 le bouton « Excel » et la pièce jointe du lundi ne changent pas : les mois de l\'année en cours', () => {
    assert.equal(fabriquer().noms[0], 'Janvier 2027');
  });
});

describe('T1.X2 sans compléments : le fichier d\'avant', () => {
  test('T1.X2 sans `complements` : octets identiques au classeur d\'avant T1a (empreinte)', () => {
    const f = fabriquerClasseurTresorerie({ lignes: LIGNES(), prevision: PREVISION(), aujourdhui: AUJ });
    assert.equal(createHash('sha256').update(f.octets).digest('hex'), EMPREINTE_REFERENCE_16_12);
    assert.equal(f.nom, nomFichierExcel(AUJ));
    assert.equal(ouvrir(f.octets).noms.at(-1), 'Solde à venir');
    const g = fabriquerClasseurTresorerie({ lignes: LIGNES(), prevision: PREVISION(), aujourdhui: AUJ, complements: undefined });
    assert.ok(g.octets.equals(f.octets));
  });
});

describe('T1.X3 les onglets vides', () => {
  test('T1.X3 rien à sauvegarder : chaque onglet dit « Aucun… » (jamais un onglet vide sans phrase)', () => {
    const f = fabriquerClasseurTresorerie({ lignes: [], prevision: PREVISION(), aujourdhui: AUJ, complements: complementsDepuis({}) });
    const o = ouvrir(f.octets);
    const attendu = { Retirées: 'Aucune ligne retirée', Historique: 'Aucun changement', Sociétés: 'Aucune société', 'Dépenses récurrentes': 'Aucune dépense récurrente', 'Soldes saisis': 'Aucun solde saisi' };
    for (const [nom, phrase] of Object.entries(attendu)) assert.equal(o.feuille(nom).texte('A5'), phrase, nom);
  });
});

describe('T1.X4 au-delà des bornes', () => {
  test('T1.X4 chaque onglet coupé dit « Seulement les N plus récents » en PREMIÈRE ligne, N juste ; à la borne pile, rien n\'est dit', () => {
    const fois = (n, ligne) => Array.from({ length: n }, (_, i) => ({ ...ligne, numero: `N-${i}` }));
    const b = BRUT();
    const brut = {
      retirees: fois(SAUVEGARDE_MAX.retirees + 1, b.retirees[0]), historique: fois(SAUVEGARDE_MAX.historique + 1, b.historique[1]),
      societes: fois(SAUVEGARDE_MAX.societes + 1, b.societes[0]), repetitions: fois(SAUVEGARDE_MAX.repetitions + 1, b.repetitions[0]), soldes: fois(SAUVEGARDE_MAX.soldes, b.soldes[0]),
    };
    const c = complementsDepuis(brut);
    assert.deepEqual(Object.values(SAUVEGARDE_MAX), [5_000, 5_000, 5_000, 5_000, 5_000], 'cinq bornes de 5 000 (mémoire de la fonction)');
    assert.equal(c.retirees.lignes.length, 5_000);
    assert.equal(c.historique.lignes.length, 5_000);
    assert.equal(c.soldes.tronque, false);
    const f = fabriquerClasseurTresorerie({ lignes: [], prevision: PREVISION(), aujourdhui: AUJ, complements: c });
    const cases = premieresCases(f.octets).slice(-5);
    const phrase = (quoi) => `Seulement les 5\u00a0000\u00a0${quoi} : le reste est dans l’application`;
    assert.deepEqual(cases.map((x) => x.a1), [phrase('lignes retirées les plus récentes'), phrase('changements les plus récents'), phrase('sociétés les plus récentes'),
      phrase('dépenses récurrentes les plus récentes'), 'Trésorerie : Soldes saisis']);
    assert.equal(cases[0].a2, 'Trésorerie : Retirées', 'le titre passe en deuxième ligne');
    assert.ok(f.octets.length < 12 * 1024 * 1024, `le fichier aux bornes tient sous 12 Mo (${f.octets.length} octets)`);
    assert.equal(TEXTES_SAUVEGARDE.tronque('soldes', 7), 'Seulement les 7\u00a0soldes saisis les plus récents : le reste est dans l’application');
    assert.equal(TEXTES_SAUVEGARDE.tronque('historique', 12345), 'Seulement les 12\u00a0345\u00a0changements les plus récents : le reste est dans l’application');
  });
  test('T1.X4 chaque lecture demande UNE ligne de plus que sa borne, du plus récent au plus ancien', () => {
    for (const [sql, max] of [[SQL_SAUVEGARDE_RETIREES, 5_000], [SQL_SAUVEGARDE_HISTORIQUE, 5_000], [SQL_SAUVEGARDE_SOCIETES, 5_000], [SQL_SAUVEGARDE_REPETITIONS, 5_000], [SQL_SAUVEGARDE_SOLDES, 5_000]]) {
      assert.match(sql, new RegExp(`limit ${max + 1}$`), sql);
      assert.match(sql, /order by [a-z._]+ desc/, sql);
      assert.doesNotMatch(sql, /\b(insert|update|delete|truncate|drop|alter)\b/i);
    }
    assert.notEqual(SQL_SAUVEGARDE_RETIREES, SQL_RETIREES, 'les requêtes de l\'écran ne sont pas réutilisées');
    assert.match(SQL_RETIREES, /limit 501$/, 'la requête de l\'écran ne change pas');
    assert.match(SQL_HISTORIQUE, /limit 201$/);
    assert.doesNotMatch(SQL_SAUVEGARDE_HISTORIQUE, /\$1/, 'TOUT l\'historique, pas celui d\'une ligne');
    assert.match(SQL_SAUVEGARDE_HISTORIQUE, /coalesce\(s\.nom, f\.fournisseur, fo\.nom, pe\.nom, og\.nom\)/);   // D2a : le nom de la fiche en face (même ordre que la vue de T1)
    assert.match(SQL_SAUVEGARDE_HISTORIQUE, /at time zone 'Europe\/Paris'/);
    assert.doesNotMatch(SQL_SAUVEGARDE_SOCIETES, /where s\.archive_le is null/, 'archivées comprises');
    assert.doesNotMatch(SQL_SAUVEGARDE_REPETITIONS, /where/, 'arrêtées et archivées comprises');
  });
});

describe('T1.X5 « Avant / Après » lisibles', () => {
  test('T1.X5 « champ : valeur » séparés par « ; », dates JJ/MM/AAAA, euros, oui / non, clé inconnue gardée', () => {
    assert.equal(texteChangement({ date_saisie: '2027-01-15', urgent: false }), 'date à payer : 15/01/2027 ; urgent : non');
    assert.equal(texteChangement({ montant_ttc: 1000.5 }), 'montant : 1 000,50 €');
    assert.equal(texteChangement({ montant: '100.00' }), 'montant : 100 €');
    assert.equal(texteChangement({ montant_ttc: -100 }), 'montant : -100 €');
    assert.equal(texteChangement({ cle_mystere: 'x' }), 'cle_mystere : x');
    assert.equal(texteChangement({ delegation: true, moyen: 'cheque', regle_le: null }), 'délégation : oui ; moyen : chèque ; payée le : vide');
    assert.equal(texteChangement({ arretee_le: '2026-12-15T09:30:00+00:00' }), 'arrêtée le : 15/12/2026 10:30', 'horodatage en heure de Paris');
    assert.equal(texteChangement([{ date_saisie: '2027-01-15', montant: 50 }, { date_saisie: '2027-02-15', montant: 50 }]), '1) date à payer : 15/01/2027 ; montant : 50 € | 2) date à payer : 15/02/2027 ; montant : 50 €');
    assert.equal(texteChangement(null), '–');
    assert.equal(texteChangement({}), '–');
    assert.equal(texteChangement({ id: 'a1', societe_id: 'b2', fournisseur_id: 'c3', echeance_id: 'd4', urgent: true }), 'urgent : oui', 'les identifiants ne sont pas écrits');
    assert.equal(texteChangement({ id: 'a1' }), '–');
    assert.equal(texteChangement({ numero: '2026-01-02', date_piece: '2026-01-02' }), 'numéro : 2026-01-02 ; date de la facture : 02/01/2026', 'seules les clés de date sont lues comme des dates');
    assert.equal(texteChangement({ archive: true, coche_le: '2026-12-01', coche_par: 'alice@exemple.test', ligne: 3, origine: 'achats', lot: 2 }),
      'archivée : oui ; cochée le : 01/12/2026 ; cochée par : alice@exemple.test ; ligne : 3 ; origine : achats ; lot : 2');
    const o = ouvrir(complet().octets).feuille('Historique');
    assert.equal(o.texte('G5'), 'date à payer : 15/01/2027 ; urgent : non');
    assert.equal(o.texte('H5'), 'date à payer : 20/01/2027 ; montant : 1 000,50 € ; cle_mystere : x');
  });
  test('T1.X5 le traducteur est écrit côté serveur (jamais une copie du traducteur de l\'écran, ni un import de js/)', () => {
    const src = readFileSync(new URL('../functions/src/base/tresorerie-excel.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from '[^']*js\/modules/);
    assert.doesNotMatch(src, /resumeHistorique/);
  });
});

// ————— La porte —————
const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const ADRESSE = 'alice@exemple.test';
const BRUT_SQL = () => { const b = BRUT(); return new Map([[SQL_SAUVEGARDE_RETIREES, b.retirees], [SQL_SAUVEGARDE_HISTORIQUE, b.historique], [SQL_SAUVEGARDE_SOCIETES, b.societes], [SQL_SAUVEGARDE_REPETITIONS, b.repetitions], [SQL_SAUVEGARDE_SOLDES, b.soldes]]); };
function fausseBase({ regles = SAUVEGARDE_REGLES_ATTENDUES } = {}) {
  const journal = [];
  const lectures = BRUT_SQL();
  const ouvrir = async () => ({
    async interroger(sql) {
      journal.push(sql);
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql === SQL_ACCES) return { rows: [{ ouvert: true }] };
      if (sql === SQL_NOTES_INSTALLEES) return { rows: [{ installee: false }] };   // 252 pas installée : aucune note
      if (sql === SQL_SAUVEGARDE_INSTALLEE) return { rows: [{ n: regles }] };
      if (sql === SQL_AUJOURDHUI) return { rows: [{ aujourdhui: AUJ }] };
      if (sql === SQL_ECHEANCES) return { rows: [{ ...L(1), montant_signe: '-100.00' }] };
      if (sql === SQL_ECARTS_INSTALLES) return { rows: [{ installee: false }] };   // 199 pas installée : aucune alerte
      if (sql === SQL_MEME_PAYEE_INSTALLEE) return { rows: [{ installee: false }] };   // 200 pas installée : aucune alerte
      if (sql === SQL_PREVISION) return { rows: [RESUME] };
      if (sql === SQL_PREVISION_SEMAINES) return { rows: SEMAINES };
      if (sql === SQL_PREVISION_LIGNES) return { rows: [] };
      if (lectures.has(sql)) return { rows: lectures.get(sql) };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  return { ouvrir, journal, metier: () => journal.filter((q) => !/^(begin|commit|rollback|set local role|select set_config)/.test(q) && q !== SQL_ACCES && q !== SQL_CATALOGUE_RELATIONS && q !== SQL_CATALOGUE_FONCTIONS) };
}
const service = (base = fausseBase()) => ({ base, s: creerServiceTresorerie({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, comptesTresorerie: [ADRESSE], comptesTitulaires: [], journal: () => {} }) });
const exporter = (p, corps) => p.s.executer({ voie: 'navigateur', email: ADRESSE }, { action: 'tresorerie_exporter_excel', ...corps });
const debut = (base) => base.journal.find((q) => q.startsWith('begin'));

describe('T1.X6 lireDonneesSauvegarde', () => {
  test('T1.X6 une seule transaction `repeatable read` en LECTURE SEULE ; la vérification de 099 vient AVANT toute lecture ; puis les lectures de l\'Excel et les cinq de la sauvegarde', async () => {
    const p = service();
    await exporter(p, { complet: true });
    assert.equal(debut(p.base), 'begin isolation level repeatable read read only');
    assert.equal(p.base.journal.filter((q) => q.startsWith('begin')).length, 1);
    assert.deepEqual(p.base.metier(), [SQL_SAUVEGARDE_INSTALLEE, SQL_AUJOURDHUI, SQL_ECHEANCES, SQL_NOTES_INSTALLEES, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE,
      SQL_SAUVEGARDE_RETIREES, SQL_SAUVEGARDE_HISTORIQUE, SQL_SAUVEGARDE_SOCIETES, SQL_SAUVEGARDE_REPETITIONS, SQL_SAUVEGARDE_SOLDES]);
  });
  for (const regles of [0, 2, 4, 5, 7]) {
    test(`T1.X6 règles incomplètes (compte = ${regles}) → « sauvegarde_pas_installee », aucune autre lecture faite`, async () => {
      const p = service(fausseBase({ regles }));
      await assert.rejects(exporter(p, { complet: true }), (e) => e.code === 'sauvegarde_pas_installee' && e.statut === 503 && e.message === MESSAGES_TRESORERIE.sauvegarde_pas_installee);
      assert.deepEqual(p.base.metier(), [SQL_SAUVEGARDE_INSTALLEE]);
    });
  }
  test('T1.X6 appelée seule (la copie de nuit, T1b, l\'appellera telle quelle) : vérifie, lit, rend les compléments', async () => {
    const base = fausseBase();
    const cx = await base.ouvrir();
    const lu = await lireDonneesSauvegarde(cx);
    assert.equal(lu.aujourdhui, AUJ);
    assert.deepEqual(Object.keys(lu.complements), ['retirees', 'historique', 'societes', 'repetitions', 'soldes']);
    assert.equal(base.journal[0], SQL_SAUVEGARDE_INSTALLEE);
  });
  test('T1.X6 la vérification lit pg_policies : les SIX tables (quatre de 085, deux de 099), la règle tresorerie_acces_ouvert, le robot de copie ; 6 attendu', () => {
    assert.equal(SAUVEGARDE_REGLES_ATTENDUES, 6);
    assert.match(SQL_SAUVEGARDE_INSTALLEE, /from pg_policies where schemaname = 'public' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%'/);
    assert.match(SQL_SAUVEGARDE_INSTALLEE, /tablename in \('tresorerie_societes', 'tresorerie_soldes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_repetitions'\)/);
  });
  test('T1.X6 `complet` demandé sans les compléments lus : erreur_base, jamais un fichier « complet » à moitié', () => {
    const lu = { aujourdhui: AUJ, rows: [], resume: RESUME, semaines: SEMAINES, lignes: [] };
    assert.throws(() => fabriquerExcelDepuis(lu, { complet: true }), (e) => e.code === 'erreur_base' && e.statut === 500);
    assert.equal(fabriquerExcelDepuis(lu).nom, nomFichierExcel(AUJ), 'sans `complet`, le fichier d\'avant');
  });
});

describe('T1.X7 `complet` booléen strict', () => {
  test('T1.X7a `complet: true` → complet (les cinq onglets de plus, le nom de la sauvegarde)', async () => {
    const r = await exporter(service(), { complet: true });
    assert.equal(r.nom, '2026-12-15 tresorerie (sauvegarde complète).xlsx');
    assert.equal(r.mime, TYPE_XLSX);
    assert.deepEqual(ouvrir(Buffer.from(r.contenu, 'base64')).noms.slice(-6), ['Solde à venir', ...Object.values(ONGLETS_SAUVEGARDE)]);
  });
  for (const corps of [{}, { complet: false }]) {
    test(`T1.X7b absent ou \`false\` → ancien (${JSON.stringify(corps)}) : aucune lecture de la sauvegarde, le fichier d'avant`, async () => {
      const p = service();
      const r = await exporter(p, corps);
      assert.equal(r.nom, '2026-12-15 tresorerie.xlsx');
      assert.equal(ouvrir(Buffer.from(r.contenu, 'base64')).noms.at(-1), 'Solde à venir');
      assert.deepEqual(p.base.metier(), [SQL_AUJOURDHUI, SQL_ECHEANCES, SQL_NOTES_INSTALLEES, SQL_PREVISION, SQL_PREVISION_SEMAINES, SQL_PREVISION_LIGNES, SQL_ECARTS_INSTALLES, SQL_MEME_PAYEE_INSTALLEE]);
    });
  }
  for (const v of ['true', 1, null, 0, 'oui', {}, []]) {
    test(`T1.X7c \`${JSON.stringify(v)}\` → 400 avant la base`, async () => {
      const p = service();
      await assert.rejects(exporter(p, { complet: v }), (e) => e.statut === 400 && e.code === 'demande_invalide');
      assert.equal(p.base.journal.length, 0);
    });
  }
  test('T1.X7c une autre clé que `complet` reste refusée', async () => {
    const p = service();
    await assert.rejects(exporter(p, { tout: true }), (e) => e.statut === 400 && e.code === 'demande_invalide');
  });
});

// ————— L'écran (sans navigateur) —————
describe('T1.L l\'écran envoie `complet` seulement depuis la section « Sauvegarde »', () => {
  test('T1.L1 `donnees.exporterExcel()` n\'envoie rien ; `exporterExcel({ complet: true })` envoie `{ complet: true }`', async () => {
    const appels = [];
    const d = creerDonnees({ client: { action: async (nom, corps) => { appels.push([nom, corps]); return {}; } } });
    await d.exporterExcel();
    await d.exporterExcel({ complet: true });
    await d.exporterExcel({ complet: 'true' });
    assert.deepEqual(appels, [['tresorerie_exporter_excel', {}], ['tresorerie_exporter_excel', { complet: true }], ['tresorerie_exporter_excel', {}]]);
  });
  test('T1.L2 le geste (export-excel.js, chargé seulement dans le navigateur : le parcours e2e le prouve en vrai) : `complet` passe jusqu\'aux données ; sans lui, l\'appel d\'avant', () => {
    const src = readFileSync(new URL('../js/modules/tresorerie/export-excel.js', import.meta.url), 'utf8');
    assert.match(src, /occupe = \(\) => \{\}, complet = false \} = \{\}\) \{/);
    assert.match(src, /complet === true \? donnees\.exporterExcel\(\{ complet: true \}\) : donnees\.exporterExcel\(\)/);
  });
  test('T1.L3 « pas installée » : la phrase en français, la même que le serveur', () => {
    const e = Object.assign(new Error('x'), { codeServeur: 'sauvegarde_pas_installee' });
    assert.equal(messageExport(e), 'La sauvegarde complète n’est pas encore installée sur la base : le bouton « Excel » du tableau marche toujours.');
    assert.equal(messageExport(e).replace(/’/g, '\''), MESSAGES_TRESORERIE.sauvegarde_pas_installee);
  });
  test('T1.L4 le texte de la section dit ce que contient la sauvegarde (plus « n\'y sont pas »)', () => {
    assert.match(TEXTES_EXCEL.sauvegardeAide, /lignes retirées, l’historique des modifications, les sociétés, les dépenses récurrentes et les soldes saisis/);
    assert.doesNotMatch(TEXTES_EXCEL.sauvegardeAide2, /n’y sont pas/);
  });
  test('T1.L5 le bouton de la section « Sauvegarde » demande `complet: true`, le bouton « Excel » du tableau non', () => {
    const src = readFileSync(new URL('../js/modules/tresorerie/export-excel.js', import.meta.url), 'utf8');
    const section = src.slice(src.indexOf('export function reglagesSauvegarde'));
    const barre = src.slice(src.indexOf('export function boutonFichierExcel'), src.indexOf('export function reglagesSauvegarde'));
    assert.match(section, /exporterExcel\(\{ complet: true,/);
    assert.doesNotMatch(barre, /complet/);
  });
});

test('plus aucun « dépense qui revient » dans les textes du serveur : fichier Excel, refus et descriptions de l’assistant', () => {
  for (const f of ['base/tresorerie-excel.js', 'base/tresorerie-base.js', 'mcp/outils/tresorerie.js']) {
    const code = readFileSync(new URL(`../functions/src/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');
    assert.doesNotMatch(code, /dépenses? qui revien/i, f);
  }
});
