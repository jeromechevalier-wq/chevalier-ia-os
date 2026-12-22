// M16 écran : la logique pure de la correction à la main (aucun écran, aucun réseau). Les parcours sont dans e2e/achatsfactures-corrections.spec.js.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { lireSaisie, versSaisie, inchange, demandeReouverture, avertissements, lignesHistorique, correctionsCsv, phraseErreur, lectureDeLigne, phraseRouvrir, PHRASE_ACCEPTEE, PHRASE_SOUCI, PHRASE_CHANGEE, BULLE_NON_CONSERVE } from '../js/modules/achatsfactures/corrections-logique.js';
import { lectureQuiColle } from '../js/modules/achatsfactures/lignes-facture.js';
import { ligneBloquee, permisSurLigneBloquee } from '../js/modules/achatscommun/correction-suivis.js';
import { lireEtatCorrection, lireCorrections } from '../js/modules/achatsfactures/corrections-donnees.js';
import { lireSirensCorriges } from '../js/modules/achatsfactures/corrections-sirens.js';

const ligne = (o) => ({ id: 'l1', position: 1, reference_fournisseur: null, designation: 'Ciment', unite: 'u', article_fournisseur_id: null, montant_ht: 100, ...o });

describe('M16 saisie', () => {
  test('7 erreurs de format refusées ; virgule, date française et valeurs négatives d’une ligne acceptées', () => {
    assert.deepEqual(lireSaisie('date_facture', '5/3/2026'), { valeur: '2026-03-05' });
    assert.ok(lireSaisie('date_facture', '31/02/2026').erreur);
    assert.deepEqual(lireSaisie('ligne_quantite', '-2'), { valeur: '-2' });
    assert.deepEqual(lireSaisie('montant_ht', '1 234,50 €'), { valeur: '1234.50' });
    assert.ok(lireSaisie('montant_ht', '-1').erreur);
    assert.ok(lireSaisie('ligne_remise_pct', '120').erreur);
    assert.ok(lireSaisie('siren', '123').erreur);
    assert.deepEqual(lireSaisie('numero', '  '), { valeur: null });
    assert.equal(versSaisie('date_facture', '2026-03-05'), '05/03/2026');
    assert.equal(inchange('montant_ht', '100.00', 100), true);
  });
  test('8 « 1.234 » est ambigu : seule la virgule sépare les décimales ; un SIRET retapé avec ou sans espaces est inchangé', () => {
    for (const t of ['1.234', '12.50', '1.234,50']) assert.match(lireSaisie('montant_ht', t).erreur, /virgule/, t);
    assert.deepEqual(lireSaisie('montant_ht', '1 234,5'), { valeur: '1234.5' });
    assert.equal(inchange('siren', lireSaisie('siren', '500 000 005 00008').valeur, '50000000500008'), true);
    assert.equal(inchange('siren', '50000000500008', '500 000 005 00008'), true);
    assert.equal(inchange('siren', '500000005', '50000000500008'), false);
  });
  // A4 « fiche sans Rouvrir » (22/12/2026, FS-6) : sur une facture qui compte, seuls le code et l'unité d'une ligne demandent encore de la rouvrir (la base les refuse
  // jusqu'à B1b) ; fournisseur, numéro, SIREN, SIRET et type se corrigent directement (143). Sur une facture rejetée : tout ce qui demandait avant d'annuler le rejet.
  test('8 FS-6 facture qui compte : seuls le code et l’unité demandent de rouvrir ; rejetée : fournisseur, numéro, SIREN, type, code et unité ; un prix, jamais', () => {
    for (const c of ['ligne_reference', 'ligne_unite']) assert.equal(demandeReouverture({ statut: 'acceptee' }, c), true, c);
    for (const c of ['fournisseur', 'numero', 'siren', 'siret', 'type_document', 'montant_ht', 'ligne_prix_unitaire_ht', 'ligne_designation']) assert.equal(demandeReouverture({ statut: 'acceptee' }, c), false, c);
    for (const c of ['fournisseur', 'numero', 'siren', 'siret', 'type_document', 'ligne_reference', 'ligne_unite']) assert.equal(demandeReouverture({ statut: 'refusee' }, c), true, c);
    for (const c of ['montant_ht', 'ligne_prix_unitaire_ht', 'ligne_designation']) assert.equal(demandeReouverture({ statut: 'refusee' }, c), false, c);
    assert.equal(PHRASE_ACCEPTEE, 'Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés.');
    assert.equal(demandeReouverture({ statut: 'a_valider' }, 'numero'), false);
    assert.equal(phraseRouvrir('Code', 'Unité'), 'Pour changer « Code » et « Unité », rouvre d’abord la facture.');
  });
});

describe('M16 lignes bloquées (même règle que la base)', () => {
  const lignes = [ligne({ reference_fournisseur: 'CI-25' }), ligne({ id: 'l2', reference_fournisseur: 'ci 25' }), ligne({ id: 'l3', reference_fournisseur: 'SA-10' })];
  const suivis = { discussions: [{ ligne_origine_id: 'l1', article_fournisseur_id: 'a1', etat: 'a_negocier' }] };
  test('9 la ligne d’origine et celles du même code sont bloquées ; les autres non', () => {
    assert.deepEqual(lignes.map((l) => ligneBloquee(l, lignes, suivis)), [true, true, false]);
  });
  test('9 un accord, un prix accepté, un suivi archivé ou un résultat noté ne bloquent pas', () => {
    for (const o of [{ etat: 'accord' }, { etat: 'accepte' }, { etat: 'a_negocier', resultat_id: 'r' }, { etat: 'a_negocier', decision_archivee_le: '2026-12-01' }]) {
      assert.equal(ligneBloquee(lignes[0], lignes, { discussions: [{ ligne_origine_id: 'l1', ...o }] }), false, JSON.stringify(o));
    }
  });
  test('9 sur une ligne bloquée : la TVA toujours ; la désignation seulement avec un code ou un article', () => {
    assert.equal(permisSurLigneBloquee(lignes[0], 'ligne_taux_tva'), true);
    assert.equal(permisSurLigneBloquee(lignes[0], 'ligne_designation'), true);
    assert.equal(permisSurLigneBloquee(ligne(), 'ligne_designation'), false);
    assert.equal(permisSurLigneBloquee(lignes[0], 'ligne_prix_unitaire_ht'), false);
  });
});

describe('M16 bons de livraison et prix imprimés', () => {
  const extraction = { lignes_lues: [100, 200] };
  test('15 « la lecture qui colle » compare la valeur LUE et ignore les lignes ajoutées : une correction ne fait rien disparaître', () => {
    const lignes = [ligne({ montant_ht: 150, valeur_lue_montant_ht: 100 }), ligne({ position: 2, montant_ht: 200, valeur_lue_montant_ht: undefined }), ligne({ position: 3, montant_ht: 50, ajoutee_a_la_main: true })];
    assert.equal(lectureQuiColle(extraction, lignes), extraction);
    assert.equal(lectureQuiColle(extraction, [ligne({ montant_ht: 150 }), ligne({ position: 2, montant_ht: 200 })]), null);
  });
});

describe('M16 avertissements et historique', () => {
  test('7 sans correction, rien ; avec, la somme (c’est la base qui juge, avoirs compris) et HT + TVA', () => {
    const f = { montant_ht: 650, montant_tva: 120, montant_ttc: 720, lignes_etat: 'somme_ecart', lignes_somme_ht: 600 };
    assert.deepEqual(avertissements({ f, fiche: { nb_corrections_en_vigueur: 0 } }), []);
    const a = avertissements({ f, fiche: { nb_corrections_en_vigueur: 1 } });
    assert.deepEqual(a.map((x) => x.code), ['somme_lignes_ne_fait_pas_ht', 'ht_tva_ttc_ecart']);
    assert.match(a[0].texte, /600,00.*650,00/);
    assert.doesNotMatch(a[0].texte, /enregistrer/i);
    // Un avoir dont la base dit « lues » : aucun avertissement, même si les lignes sont négatives.
    const avoir = { montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'avoir', lignes_etat: 'lues', lignes_somme_ht: -100 };
    assert.deepEqual(avertissements({ f: avoir, fiche: { nb_corrections_en_vigueur: 1 } }), []);
  });
  test('11 historique : le plus récent d’abord, la correction annulée est marquée, une ancienne dit « non conservé »', () => {
    const h = [
      { correction_id: 'v', champ: 'numero', valeur: 'A', genre: 'correction', en_vigueur: false, quand: null, par_ou: null, rang: 0 },
      { correction_id: 'c', champ: 'numero', valeur: 'B', valeur_lue: 'A', genre: 'correction', en_vigueur: false, quand: '2026-12-11T09:00:00Z', par_ou: 'ecran', rang: 1 },
      { correction_id: 'r', champ: 'numero', genre: 'retour_lue', valeur_lue: 'A', en_vigueur: false, quand: '2026-12-11T10:00:00Z', par_ou: 'ecran', rang: 2 },
    ];
    const r = lignesHistorique(h, []);
    assert.deepEqual(r.map((x) => x.id), ['r', 'c', 'v']);
    assert.equal(r[1].remise, true);
    assert.equal(r[2].lueManque, BULLE_NON_CONSERVE);
  });
  test('14 export : une formule tapée dans une désignation reste du texte', () => {
    const csv = correctionsCsv([{ champ: 'numero', valeur: '=1+1', valeur_lue: 'A', genre: 'correction', par_ou: 'ecran', en_vigueur: true, facture_id: 'f' }], new Map([['f', 'N-1']]));
    assert.match(csv, /N-1/);
    assert.doesNotMatch(csv, /[;,]=1\+1/);
  });
  test('13 les erreurs en phrases : facture changée, base en souci, refus de la base tel quel', () => {
    assert.equal(phraseErreur({ code: 'reseau' }), PHRASE_SOUCI);
    assert.equal(phraseErreur({ code: 'correction_invalide', message: 'Refus précis.' }), 'Refus précis.');
  });
  test('3 ligne ajoutée à la main : aucune valeur lue', () => {
    assert.deepEqual(lectureDeLigne({ ajoutee_a_la_main: true, champs_corriges: [] }, 'ligne_designation'), { corrigee: false, lue: null, ajoutee: true });
  });
});

describe('M16 lectures : une base sans la correction à la main ne casse rien', () => {
  const absente = { lire: async () => { throw Object.assign(new Error('x'), { statut: 404, codeServeur: 'relation_inconnue' }); } };
  test('13 vue absente : « absente » ; autre panne : « panne » ; les listes restent', async () => {
    assert.deepEqual(await lireEtatCorrection(absente, 'f1'), { disponible: 'absente', fiche: null });
    assert.equal((await lireEtatCorrection({ lire: async () => { throw new Error('panne'); } }, 'f1')).disponible, 'panne');
    assert.equal((await lireSirensCorriges(absente)).size, 0);
    assert.equal((await lireCorrections(absente, 'f1', { disponible: 'absente', fiche: null })).lignes, null);
  });
});
