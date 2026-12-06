// Colonne « Total dépensé » de l'écran Fournisseurs : logique pure (aucun réseau, aucun écran). Un test par critère, le nom commence par son numéro.
//  T1 la somme HT des factures acceptées, avoirs retirés (négatifs), arrondie au centime ; T2 la période (du … au …, bornes comprises) ; T3 les cases : lecture, non lu, non calculable, 0 €,
//  jamais une ligne qui disparaît ; T4 le texte de période sous l'en-tête ; T5 le tri (plus grand d'abord, montant absent en dernier dans les deux sens) ; T6 le filtre « période » (pastilles, compteur, retrait) ;
//  T7 le fichier CSV : colonne de chiffres vide + « Remarque » quand le total manque.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { totauxDepenses, celluleTotal, valeurTotal, textePeriodeTotal, trierFournisseurs, CRITERES_FOURNISSEURS_VIDES, colonneFiltreeFournisseur, nombreFiltresFournisseurs,
  pastillesFournisseurs, retirerCritereFournisseur, periodeInversee, triApresClicColonneFournisseur, lireTriFournisseurs, jourSaisi, totauxPeriode, periodeTotalEffective, bulleNonComptees } from '../js/modules/achatsfournisseurs/logique.js';
import { fournisseursCsv } from '../js/modules/achatsfournisseurs/csv.js';

const f = (fournisseur_id, date_ref, montant_ht) => ({ facture_id: `${fournisseur_id}-${date_ref}`, fournisseur_id, date_ref, montant_ht });
const FACTURES = [f('a', '2026-01-10', 1000), f('a', '2026-03-05', '250.5'), f('a', '2026-03-06', -100), f('b', '2025-12-01', 40), f('b', '2026-06-30', 60.005), f('c', '2026-02-02', 'abc'), f('c', '2026-03-03', 5)];

describe('T1. somme HT, avoirs retirés', () => {
  test('T1a. la somme par fournisseur, l’avoir (négatif) retiré, arrondie au centime', () => {
    const t = totauxDepenses(FACTURES);
    assert.equal(t.get('a'), 1150.5);
    assert.equal(t.get('b'), 100.01);
  });
  test('T1b. un montant illisible rend le total de CE fournisseur non calculable (null), jamais un 0 inventé ; les autres restent justes', () => {
    const t = totauxDepenses(FACTURES);
    assert.equal(t.get('c'), null);
    assert.equal(t.get('a'), 1150.5);
  });
  test('T1c. un fournisseur sans facture n’est pas dans la Map ; les lignes sans fournisseur sont ignorées', () => {
    const t = totauxDepenses([...FACTURES, f(null, '2026-01-01', 99), f('', '2026-01-01', 99)]);
    assert.equal(t.has('z'), false);
    assert.equal([...t.keys()].length, 3);
    assert.deepEqual([...totauxDepenses([]).keys()], []);
    assert.deepEqual([...totauxDepenses(undefined).keys()], []);
  });
  test('T1d. un avoir plus gros que les factures donne un total négatif écrit tel quel ; l’identifiant numérique et texte se confondent', () => {
    assert.equal(totauxDepenses([f(7, '2026-01-01', 10), f('7', '2026-01-02', -30)]).get('7'), -20);
  });
});

describe('T2. la période suit le champ du filtre', () => {
  test('T2a. bornes comprises (du … au …)', () => {
    const t = totauxDepenses(FACTURES, { periodeDe: '2026-03-05', periodeA: '2026-06-30' });
    assert.equal(t.get('a'), 150.5); // 250,5 - 100 ; la facture du 10/01 est avant
    assert.equal(t.get('b'), 60.01);
    assert.equal(t.has('c'), false); // c n'a aucune facture sur la période (le 02/02 et le 03/03 sont avant) : l'écran écrit 0 €, et son montant illisible ne compte pas
  });
  test('T2b. une seule borne', () => {
    assert.equal(totauxDepenses(FACTURES, { periodeDe: '2026-03-06' }).get('a'), -100);
    assert.equal(totauxDepenses(FACTURES, { periodeA: '2025-12-31' }).get('b'), 40);
  });
  test('T2c. fournisseur sans facture sur la période : absent de la Map (l’écran écrit 0 €) ; bornes inversées : personne', () => {
    assert.equal(totauxDepenses(FACTURES, { periodeDe: '2027-01-01' }).has('a'), false);
    assert.deepEqual([...totauxDepenses(FACTURES, { periodeDe: '2026-06-01', periodeA: '2026-01-01' }).keys()], []);
  });
  test('T2d. une date illisible dans le filtre est ignorée (toutes les factures) ; une facture sans date n’entre pas dans une période posée', () => {
    assert.equal(totauxDepenses(FACTURES, { periodeDe: 'hier' }).get('a'), 1150.5);
    const t = totauxDepenses([f('a', null, 10), f('a', '2026-01-01', 5)], { periodeDe: '2025-01-01' });
    assert.equal(t.get('a'), 5);
    assert.equal(totauxDepenses([f('a', null, 10)]).get('a'), 10);
  });
  test('T2e. une date avec heure (horodatage) compte sur son jour écrit', () => {
    assert.equal(totauxDepenses([f('a', '2026-03-05T23:30:00Z', 10)], { periodeDe: '2026-03-05', periodeA: '2026-03-05' }).get('a'), 10);
  });
});

describe('T3. la case d’un fournisseur', () => {
  const t = totauxDepenses(FACTURES);
  test('T3a. en lecture (undefined) : « … » ; lecture en échec (null) : non lu', () => {
    assert.deepEqual(celluleTotal(undefined, 'a'), { etat: 'lecture', montant: null });
    assert.deepEqual(celluleTotal(null, 'a'), { etat: 'non-lu', montant: null });
    assert.deepEqual(celluleTotal('panne', 'a'), { etat: 'non-lu', montant: null });
  });
  test('T3d. plafond de pages (trop) et période à l’envers (bornes) : « – », jamais un 0 trompeur ; periodeInversee ne se déclenche qu’avec deux dates lisibles', () => {
    assert.deepEqual(celluleTotal('trop', 'a'), { etat: 'trop', montant: null });
    assert.deepEqual(celluleTotal('bornes', 'a'), { etat: 'bornes', montant: null });
    assert.equal(periodeInversee({ periodeDe: '2026-06-01', periodeA: '2026-01-01' }), true);
    for (const c of [{ periodeDe: '2026-01-01', periodeA: '2026-06-01' }, { periodeDe: '2026-01-01', periodeA: '2026-01-01' }, { periodeDe: '2026-06-01' }, {}, undefined]) assert.equal(periodeInversee(c), false);
  });
  test('T3b. un fournisseur sans facture : 0 € (un zéro CONNU) ; non calculable : non-calculable ; sinon le montant', () => {
    assert.deepEqual(celluleTotal(t, 'z'), { etat: 'montant', montant: 0, sansDate: 0, apres: 0 });
    assert.deepEqual(celluleTotal(t, 'c'), { etat: 'non-calculable', montant: null });
    assert.deepEqual(celluleTotal(t, 'a'), { etat: 'montant', montant: 1150.5, sansDate: 0, apres: 0 });
    assert.deepEqual(celluleTotal(t, 7), { etat: 'montant', montant: 0, sansDate: 0, apres: 0 });
  });
  test('T3c. valeurTotal : un nombre, ou null quand rien n’est lu', () => {
    assert.equal(valeurTotal(t, 'a'), 1150.5);
    assert.equal(valeurTotal(t, 'c'), null);
    assert.equal(valeurTotal(undefined, 'a'), null);
    assert.equal(valeurTotal(null, 'a'), null);
  });
});

describe('T4. la ligne grise sous l’en-tête', () => {
  test('T4a. par défaut : « 12 derniers mois » ; « toutes les factures » seulement si on le choisit ; deux dates : « du … au … » ; une seule borne', () => {
    assert.equal(textePeriodeTotal(CRITERES_FOURNISSEURS_VIDES), '12 derniers mois');
    assert.equal(textePeriodeTotal({ periodeToutes: true }), 'toutes les factures');
    assert.equal(textePeriodeTotal({ periodeDe: '2025-12-01', periodeA: '2026-12-06' }), 'du 01/12/2025 au 06/12/2026');
    assert.equal(textePeriodeTotal({ periodeDe: '2025-12-01', periodeA: '' }), 'depuis le 01/12/2025');
    assert.equal(textePeriodeTotal({ periodeA: '2026-12-06' }), 'jusqu’au 06/12/2026');
    assert.equal(textePeriodeTotal({ periodeDe: 'n’importe quoi' }), '12 derniers mois');
    assert.equal(textePeriodeTotal(undefined), '12 derniers mois');
  });
});

describe('T5. le tri par l’en-tête', () => {
  const lignes = [{ fournisseurId: 'a', nom: 'A' }, { fournisseurId: 'b', nom: 'B' }, { fournisseurId: 'c', nom: 'C' }, { fournisseurId: 'z', nom: 'Z' }];
  const t = totauxDepenses(FACTURES);
  const vt = (l) => valeurTotal(t, l.fournisseurId);
  const ordre = (tri) => trierFournisseurs(lignes, tri, () => null, vt).map((l) => l.nom).join('');
  test('T5a. premier clic : du plus grand au plus petit (les 0 € comptent, le montant non calculable est en dernier) ; second clic : l’inverse, le non calculable toujours en dernier', () => {
    const tri1 = triApresClicColonneFournisseur({ critere: 'defaut', sens: 'asc' }, 'total');
    assert.deepEqual(tri1, { critere: 'total', sens: 'desc' });
    assert.equal(ordre(tri1), 'ABZC');
    const tri2 = triApresClicColonneFournisseur(tri1, 'total');
    assert.deepEqual(tri2, { critere: 'total', sens: 'asc' });
    assert.equal(ordre(tri2), 'ZBAC');
  });
  test('T5b. le tri se mémorise (« total:desc ») ; le tri par défaut n’a pas changé', () => {
    assert.deepEqual(lireTriFournisseurs('total:desc'), { critere: 'total', sens: 'desc' });
    assert.deepEqual(lireTriFournisseurs('defaut:asc'), { critere: 'defaut', sens: 'asc' });
  });
  test('T5c. sans fonction de total (écran sans lecture) : l’ordre d’avant, sans plantage', () => {
    assert.equal(trierFournisseurs(lignes, { critere: 'total', sens: 'desc' }).map((l) => l.nom).join(''), 'ABCZ');
  });
});

describe('T6. le filtre « période des factures »', () => {
  const c = { ...CRITERES_FOURNISSEURS_VIDES, periodeDe: '2025-12-01', periodeA: '2026-12-06' };
  test('T6a. la colonne est « filtrée » (entonnoir en couleur) ; le compteur de filtres et les pastilles les comptent', () => {
    assert.equal(colonneFiltreeFournisseur(c, 'total'), true);
    assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, 'total'), false);
    assert.equal(nombreFiltresFournisseurs(c), 2);
    assert.deepEqual(pastillesFournisseurs(c).map((p) => p.libelle), ['Total dépensé : depuis le 01/12/2025', 'Total dépensé : jusqu’au 06/12/2026']);
  });
  test('T6b. retirer une pastille vide la borne', () => {
    const p = pastillesFournisseurs(c);
    assert.equal(retirerCritereFournisseur(c, p[0]).periodeDe, '');
    assert.equal(retirerCritereFournisseur(c, p[1]).periodeA, '');
    assert.equal(retirerCritereFournisseur(c, p[1]).periodeDe, '2025-12-01');
  });
  test('T6c. jourSaisi ne garde que AAAA-MM-JJ', () => {
    assert.equal(jourSaisi('2026-12-06'), '2026-12-06');
    for (const v of ['', null, undefined, '06/12/2026', '2026-1-6', 5]) assert.equal(jourSaisi(v), null);
  });
});

describe('T7. le fichier CSV', () => {
  const four = (id, nom) => ({ fournisseurId: id, nom, siren: '900000001', ibans: [], nbFactures: 2, derniere: '2026-03-05' });
  const t = totauxDepenses(FACTURES);
  const lecture = { lus: true, valeurDe: (x) => valeurTotal(t, x.fournisseurId), periode: 'toutes les factures' };
  test('T7a. le montant exact (deux décimales, virgule) dans la colonne de chiffres ; 0 écrit 0,00 pour un fournisseur sans facture', () => {
    const csv = fournisseursCsv([four('a', 'Alpha'), four('z', 'Zéro')], null, lecture);
    assert.match(csv, /Total dépensé HT \(€\)/);
    assert.match(csv, /Alpha;900000001;;;;1150,50;/);
    assert.match(csv, /Zéro;900000001;;;;0,00;/);
  });
  test('T7c. fournisseur à deux IBAN : le total n’est écrit que sur la première ligne (pas de double compte dans Excel), la seconde le dit dans « Remarque » ; sans `totaux`, la remarque dit aussi « pas disponible »', () => {
    const deux = { ...four('a', 'Alpha'), ibans: [{ etat: 'verifie', nbFactures: 1, derniere: '2026-03-05' }, { etat: 'a_verifier', nbFactures: 1, derniere: '2026-01-10' }] };
    const rangs = fournisseursCsv([deux], null, lecture).split('\r\n');
    assert.match(rangs[1], /;1150,50;/);
    assert.doesNotMatch(rangs[2], /1150,50/);
    assert.match(rangs[2], /Total dépensé : voir la première ligne de ce fournisseur/);
    assert.match(fournisseursCsv([four('a', 'Alpha')]), /Total dépensé : pas disponible pour l’instant/);
  });
  test('T7b. non calculable ou non lu : colonne vide et « Remarque » le dit ; période posée : écrite dans la remarque', () => {
    const csv = fournisseursCsv([four('c', 'Charlie')], null, lecture);
    assert.match(csv, /Charlie;900000001;;;;;[^\r]*Total dépensé : pas disponible pour l’instant/);
    const horsLecture = fournisseursCsv([four('a', 'Alpha')], null, { lus: false });
    assert.match(horsLecture, /Alpha;900000001;;;;;[^\r]*Total dépensé : pas disponible pour l’instant/);
    const avecPeriode = fournisseursCsv([four('a', 'Alpha')], null, { ...lecture, periode: 'du 01/12/2025 au 06/12/2026' });
    assert.match(avecPeriode, /Total dépensé : factures du 01\/12\/2025 au 06\/12\/2026/);
  });
});

// ------------------------------------------------------------------ 12 derniers mois par défaut (décision de Jérôme du 06/12/2026)
const MIDI = new Date('2026-12-06T12:00:00Z'); // « aujourd'hui » des essais
const DONNEES_12M = [f('a', '2026-11-30', 100), f('a', '2025-12-06', 10), f('a', '2025-12-05', 1000), f('a', '2024-01-01', 5000), f('b', '2026-12-07', 7), f('b', null, 50), f('d', '', 20), f('e', '2023-05-05', 9)];

describe('T8. la fenêtre des 12 mois glissants (défaut)', () => {
  test('T8a. aujourd’hui − 12 mois à aujourd’hui, bornes comprises ; la facture d’il y a 12 mois et un jour est hors fenêtre ; le 29/02 se replie sur le 28/02', () => {
    assert.deepEqual(periodeTotalEffective(CRITERES_FOURNISSEURS_VIDES, MIDI), { mode: 'defaut', de: '2025-12-06', a: '2026-12-06' });
    const t = totauxPeriode(DONNEES_12M, CRITERES_FOURNISSEURS_VIDES, MIDI);
    assert.equal(t.get('a'), 110); // 100 + 10 ; le 05/12/2025 (1 000) et 2024 (5 000) sont hors fenêtre
    assert.equal(t.has('e'), false); // rien depuis 2023 : l’écran écrit 0 €
  });
  test('T8b. une facture datée dans le futur (après aujourd’hui) n’est pas comptée', () => {
    assert.equal(totauxPeriode(DONNEES_12M, CRITERES_FOURNISSEURS_VIDES, MIDI).has('b'), false); // la seule facture datée de b est du 07/12/2026
  });
  test('T8c. la fenêtre glisse avec le jour : un mois plus tard, la facture du 06/12/2025 sort', () => {
    assert.equal(totauxPeriode(DONNEES_12M, CRITERES_FOURNISSEURS_VIDES, new Date('2027-01-06T12:00:00Z')).get('a'), 100);
  });
});

describe('T9. période choisie ou « Toutes les factures »', () => {
  test('T9a. des dates choisies remplacent le défaut', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, periodeDe: '2024-01-01', periodeA: '2024-12-31' };
    assert.equal(periodeTotalEffective(c, MIDI).mode, 'choisie');
    assert.equal(totauxPeriode(DONNEES_12M, c, MIDI).get('a'), 5000);
  });
  test('T9b. « Toutes les factures » (choix explicite) compte tout, sans limite de date, factures sans date comprises', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, periodeToutes: true };
    const t = totauxPeriode(DONNEES_12M, c, MIDI);
    assert.equal(t.get('a'), 6110);
    assert.equal(t.get('b'), 57);
    assert.equal(t.get('e'), 9);
    assert.equal(textePeriodeTotal(c, MIDI), 'toutes les factures');
  });
  test('T9c. des dates gagnent sur « Toutes » si les deux sont posés (jamais de période contradictoire)', () => {
    assert.equal(periodeTotalEffective({ periodeToutes: true, periodeA: '2025-01-01' }, MIDI).mode, 'choisie');
  });
  test('T9d. « Toutes » est un filtre actif : pastille, compteur, entonnoir de la colonne ; le défaut n’en est pas un ; le retrait revient au défaut', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, periodeToutes: true };
    assert.equal(nombreFiltresFournisseurs(CRITERES_FOURNISSEURS_VIDES), 0);
    assert.equal(nombreFiltresFournisseurs(c), 1);
    assert.equal(colonneFiltreeFournisseur(c, 'total'), true);
    assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, 'total'), false);
    const p = pastillesFournisseurs(c);
    assert.equal(p[0].libelle, 'Total dépensé : toutes les factures');
    assert.equal(retirerCritereFournisseur(c, p[0]).periodeToutes, false);
  });
});

describe('T10. facture sans date lisible', () => {
  test('T10a. non comptée dans une période (défaut ou dates), et comptée À PART pour le ⓘ ; fournisseur n’ayant que des factures sans date : 0 € + ⓘ, jamais une ligne qui disparaît', () => {
    const t = totauxPeriode(DONNEES_12M, CRITERES_FOURNISSEURS_VIDES, MIDI);
    assert.equal(t.sansDate.get('b'), 1);
    assert.equal(t.sansDate.get('d'), 1);
    assert.deepEqual(celluleTotal(t, 'd'), { etat: 'montant', montant: 0, sansDate: 1, apres: 0 });
    assert.equal(celluleTotal(t, 'a').sansDate, 0);
  });
  test('T10b. avec « Toutes les factures », plus rien n’est laissé de côté : aucune mention', () => {
    const t = totauxPeriode(DONNEES_12M, { ...CRITERES_FOURNISSEURS_VIDES, periodeToutes: true }, MIDI);
    assert.equal(t.sansDate.size, 0);
  });
  test('T10c. la bulle dit pourquoi et quoi faire (singulier et pluriel)', () => {
    assert.match(bulleNonComptees({ sansDate: 1 }), /^1 facture de ce fournisseur sans date lisible n’est pas comptée/);
    assert.match(bulleNonComptees({ sansDate: 2 }), /^2 factures .* ne sont pas comptées/);
    assert.match(bulleNonComptees({ sansDate: 1 }), /Toutes les factures/);
  });
});

describe('T10d. facture datée après aujourd’hui', () => {
  test('T10d. non comptée par défaut ET signalée à part (ⓘ) ; avec « Toutes » elle est comptée, sans mention ; la bulle le dit', () => {
    const t = totauxPeriode(DONNEES_12M, CRITERES_FOURNISSEURS_VIDES, MIDI);
    assert.equal(t.apres.get('b'), 1);
    assert.equal(celluleTotal(t, 'b').apres, 1);
    assert.match(bulleNonComptees({ sansDate: 1, apres: 1 }), /sans date lisible.*datée après aujourd’hui/);
    assert.equal(totauxPeriode(DONNEES_12M, { ...CRITERES_FOURNISSEURS_VIDES, periodeToutes: true }, MIDI).apres.size, 0);
    assert.equal(totauxPeriode(DONNEES_12M, { ...CRITERES_FOURNISSEURS_VIDES, periodeA: '2026-06-01' }, MIDI).apres.size, 0);
  });
});

describe('T11. le fichier CSV suit la période de l’écran', () => {
  const four = (id, nom) => ({ fournisseurId: id, nom, siren: '900000001', ibans: [], nbFactures: 2, derniere: '2026-03-05' });
  const lecture = (c) => { const t = totauxPeriode(DONNEES_12M, c, MIDI); return { lus: true, valeurDe: (x) => valeurTotal(t, x.fournisseurId), periode: textePeriodeTotal(c, MIDI), sansDateDe: (x) => t.sansDate.get(String(x.fournisseurId)) ?? 0 }; };
  test('T11a. par défaut : le montant des 12 derniers mois et la remarque « factures des 12 derniers mois »', () => {
    const csv = fournisseursCsv([four('a', 'Alpha')], null, lecture(CRITERES_FOURNISSEURS_VIDES));
    assert.match(csv, /Alpha;900000001;;;;110,00;/);
    assert.match(csv, /Total dépensé : factures des 12 derniers mois/);
  });
  test('T11b. « Toutes les factures » : le montant de toute la vie, sans remarque de période ; période choisie : « factures du … au … »', () => {
    const csv = fournisseursCsv([four('a', 'Alpha')], null, lecture({ ...CRITERES_FOURNISSEURS_VIDES, periodeToutes: true }));
    assert.match(csv, /Alpha;900000001;;;;6110,00;/);
    assert.doesNotMatch(csv, /factures des 12 derniers mois/);
    assert.match(fournisseursCsv([four('a', 'Alpha')], null, lecture({ ...CRITERES_FOURNISSEURS_VIDES, periodeDe: '2024-01-01', periodeA: '2024-12-31' })), /factures du 01\/01\/2024 au 31\/12\/2024/);
  });
  test('T11c. facture sans date : la remarque du fichier le dit', () => {
    assert.match(fournisseursCsv([four('b', 'Bravo')], null, lecture(CRITERES_FOURNISSEURS_VIDES)), /1 facture sans date lisible non comptée/);
  });
});
