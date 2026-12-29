// Contrôles 1 (22/12/2026) : « obligatoire ou non ». Critères CO-1 à CO-22 du brief « Acquitter un point à vérifier » (§2, PR 1).
// Trois marques remplacent l'ancien gris « à confirmer » : `manque` (orange, une information obligatoire manque), `nonFait` (gris, contrôle non fait :
// panne, facture pas lue, réglage vide) et `suit` (gris, même cause qu'une autre ligne : un seul point). La facture est verte si et seulement si
// aucun point n'est allumé ET aucun contrôle n'est « non fait ». DÉPÔT PUBLIC : valeurs inventées (SIREN et SIRET à clé de Luhn valide, exemples à 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  controlerFacture, synthese, pointsAffiches, alertesAffichees, fusionnerMemeCause, VERSION_REGLE, PHRASE_PANNE, PHRASE_PAS_ENCORE_LUE, numerosDe,
} from '../js/modules/achatsfactures/controles.js';
import { niveauPastille, calculerPastilles, etatDePastille } from '../js/modules/achatsfactures/pastilles.js';
import { lecturesDoublon, memesDoublonLues } from '../js/modules/achatsfactures/lectures-page.js';
import { EN_TETE, EXPLICATIONS, ACTIFS } from '../js/modules/achatsfactures/explications.js';
import { IDENT, IBAN_D, IBAN_E } from './_donnees-achatsfactures.js';

const DEST = { nom: 'ENTREPRISE TEST', siret: IDENT.siret, siren: IDENT.siren, adresse: null };
const SIRET = '50000000500008';
const SIREN = SIRET.slice(0, 9);
/** Une facture « à traiter » où tout est lu : ses contrôles sont verts (IBAN absent : gris « information », qui n'empêche pas le vert). */
const saine = (o = {}, e = {}) => ({
  id: 'f1', statut: 'a_valider', type_document: 'facture', fournisseur: 'Fournisseur Exemple', fournisseur_siren: SIREN, numero: 'F-100', numero_normalise: 'F-100',
  date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_etat: 'lues', lignes_somme_ht: 100, iban_normalise: null, extraction_erreur: null,
  extraction: { fournisseur: { nom: 'Fournisseur Exemple', siret: SIRET, siren: SIREN, adresse: null }, destinataire: DEST, numero: 'F-100', date_facture: '2026-11-20', montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban: null, ...e },
  ...o,
});
const UNE_LIGNE = [{ position: 1 }];
const tous = (f, { memes = [], lignes = UNE_LIGNE, identite = IDENT, options } = {}) => controlerFacture(f, memes, lignes, identite, options);
const ligne = (c, id) => c.find((x) => x.id === id);
const pastille = (f, opts) => niveauPastille(tous(f, opts), f);
/** Une facture qui compte (déjà passée), du même fournisseur. */
const compte = (id, o = {}) => ({ id, statut: 'acceptee', fournisseur: 'Fournisseur Exemple', fournisseur_siren: SIREN, numero: `F-${id}`, numero_normalise: `F-${id}`, montant_ttc: 120, date_facture: '2026-10-01', iban_normalise: null, ...o });

describe('CO-1 à CO-6 : les informations obligatoires', () => {
  test('CO-1 Totaux : un montant manquant → orange, `manque`, « HT, TVA ou TTC non lu : obligatoire » ; pastille orange « À vérifier »', () => {
    const f = saine({ montant_ttc: null }, { montant_ttc: null });
    assert.deepEqual(ligne(tous(f), 'totaux'), { id: 'totaux', titre: 'Total de la facture', nom: 'Total de la facture', etat: 'alerte', manque: true, phrase: 'HT, TVA ou TTC non lu : obligatoire' });
    const p = pastille(f);
    assert.equal(p.niveau, 'danger'); assert.equal(p.rouge, false); assert.match(p.texte, /^À vérifier : Total de la facture : HT, TVA ou TTC non lu : obligatoire/);
  });
  test('CO-2 Fournisseur non lu → orange `manque` ; « Ni SIREN ni SIRET sur la facture » reste rouge, phrase inchangée', () => {
    const sansBloc = ligne(tous(saine({ fournisseur_siren: null }, { fournisseur: null })), 'siret');
    assert.deepEqual([sansBloc.etat, sansBloc.manque, sansBloc.phrase], ['alerte', true, 'Fournisseur non lu : obligatoire']);
    const sansNumero = ligne(tous(saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null } })), 'siret');
    assert.deepEqual([sansNumero.etat, sansNumero.phrase], ['anomalie', 'Ni SIREN ni SIRET sur la facture']);
  });
  test('CO-3 SIREN valide sans SIRET → vert « SIREN lu : … » avec sa précision d’origine ; doute sur les numéros → orange, mots d’aujourd’hui', () => {
    const fo = { nom: 'Fournisseur Exemple', siret: null, siren: SIREN, adresse: null };
    const vert = ligne(tous(saine({}, { fournisseur: fo, origine_identifiant: 'siren_pied' })), 'siret');
    assert.deepEqual([vert.etat, vert.phrase], ['ok', `SIREN lu : ${SIREN} (lu dans les mentions légales)`]);
    const doute = ligne(tous(saine({}, { fournisseur: fo, origine_identifiant: 'siren_pied', avertissements: ['identifiants_differents'] })), 'siret');
    assert.equal(doute.etat, 'alerte'); assert.match(doute.phrase, /^SIREN seul : agence à vérifier \(lu dans les mentions légales\)/);
    assert.equal(pastille(saine({}, { fournisseur: fo })).niveau, 'ok', 'SIREN seul valide : la facture peut être verte');
  });
  test('CO-4 Fournisseur de l’UE avec n° de TVA : la ligne reste grise sans marque ; le reste vert → pastille VERTE', () => {
    const f = saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null, tva_ue: 'PL1234567890' } });
    const s = ligne(tous(f), 'siret');
    assert.equal(s.etat, 'indisponible'); assert.equal(s.manque, undefined); assert.equal(s.nonFait, undefined); assert.equal(s.suit, undefined);
    assert.equal(pastille(f).niveau, 'ok');
  });
  test('CO-5 Destinataire non lu → orange `manque` ; réglage vide → gris `reglage`, pastille grise jamais verte ; réglage illisible → `panne`', () => {
    const nonLu = ligne(tous(saine({}, { destinataire: null })), 'destinataire');
    assert.deepEqual([nonLu.etat, nonLu.manque, nonLu.phrase], ['alerte', true, 'Destinataire non lu : obligatoire']);
    const reglage = tous(saine(), { identite: null });
    assert.deepEqual([ligne(reglage, 'destinataire').etat, ligne(reglage, 'destinataire').nonFait], ['indisponible', 'reglage']);
    const p = niveauPastille(reglage, saine());
    assert.deepEqual([p.niveau, p.nonFait, p.texte], ['neutre', 'reglage', ligne(reglage, 'destinataire').phrase]);
    assert.equal(pointsAffiches(reglage).length, 0, 'un réglage vide n’est jamais un point');
    const illisible = ligne(tous(saine(), { identite: { illisible: true } }), 'destinataire');
    assert.deepEqual([illisible.etat, illisible.nonFait, illisible.phrase], ['indisponible', 'panne', PHRASE_PANNE]);
  });
  test('CO-6 « Numéro et date » : les quatre cas ; la ligne est la 4e ; facture pas lue : la phrase du problème', () => {
    const nd = (o, e) => ligne(tous(saine(o, e)), 'numero_date');
    assert.deepEqual([nd().etat, nd().phrase], ['ok', 'N° F-100 du 20/11/2026']);
    assert.deepEqual([nd({ numero: null, numero_normalise: null }, { numero: null }).phrase, nd({ numero: null, numero_normalise: null }, { numero: null }).manque], ['N° de facture non lu : obligatoire', true]);
    assert.deepEqual([nd({ date_facture: null }, { date_facture: null }).phrase, nd({ date_facture: null }, { date_facture: null }).manque], ['Date de facture non lue : obligatoire', true]);
    assert.equal(nd({ numero: null, numero_normalise: null, date_facture: null }, { numero: null, date_facture: null }).phrase, 'N° et date de facture non lus : obligatoires');
    assert.deepEqual(tous(saine()).map((c) => c.id), ['totaux', 'siret', 'destinataire', 'numero_date', 'doublon', 'iban', 'lignes']);
    const pasLue = ligne(tous(saine({ extraction: null })), 'numero_date');
    assert.deepEqual([pasLue.etat, pasLue.nonFait, pasLue.phrase], ['indisponible', 'pas_lue', 'Facture non analysée']);
  });
});

describe('CO-7 : même cause, un seul point', () => {
  test('CO-7a pas de SIREN → UN point (ligne SIRET), le Doublon est gris `suit: siret`', () => {
    const c = tous(saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null } }));
    assert.deepEqual([ligne(c, 'doublon').etat, ligne(c, 'doublon').suit, ligne(c, 'doublon').phrase], ['indisponible', 'siret', 'Non contrôlé : voir la ligne « SIRET du fournisseur »']);
    assert.deepEqual(pointsAffiches(c).map((p) => p.code), ['siret']);
    assert.equal(alertesAffichees(c).length, 1, 'une seule alerte déclarée (plus de seconde alerte « Doublon »)');
  });
  test('CO-7b numéro non lu → UN point (ligne « Numéro et date »), Doublon `suit: numero_date`', () => {
    const c = tous(saine({ numero: null, numero_normalise: null, montant_ttc: null }, { numero: null, montant_ttc: null }));
    assert.equal(ligne(c, 'doublon').suit, 'numero_date');
    assert.ok(!pointsAffiches(c).some((p) => p.code === 'doublon'));
  });
  test('CO-7c total HT non lu → UN point (ligne Totaux), Lignes `suit: totaux`', () => {
    const c = tous(saine({ montant_ht: null }, { montant_ht: null }));
    assert.deepEqual([ligne(c, 'lignes').suit, ligne(c, 'lignes').phrase], ['totaux', 'Non contrôlé : voir la ligne « Total de la facture »']);
    assert.deepEqual(pointsAffiches(c).map((p) => p.code), ['totaux']);
  });
  test('CO-7d garde : si la ligne désignée n’est pas un point, la ligne redevient un point à elle, avec sa phrase seule', () => {
    const r = fusionnerMemeCause([
      { id: 'totaux', titre: 'Totaux', etat: 'ok', phrase: 'ok' },
      { id: 'lignes', titre: 'Lignes', etat: 'indisponible', suit: 'totaux', phrase: 'Non contrôlé : voir la ligne « Total de la facture »', phraseSeule: 'Non contrôlé : total HT non lu' },
    ]);
    assert.equal(r[1].etat, 'alerte'); assert.equal(r[1].manque, true); assert.equal(r[1].suit, undefined); assert.equal(r[1].phrase, 'Non contrôlé : total HT non lu');
  });
});

describe('CO-8 à CO-10 : IBAN, « Doublon probable », Lignes', () => {
  const avecIban = (iban, memes, options) => { const f = saine({ iban_normalise: iban }, { iban }); return { f, c: tous(f, { memes, options }) }; };
  test('CO-8 IBAN : les gris d’information laissent la facture verte ; « IBAN différent » → orange et compté ; reconnu → vert', () => {
    for (const [nom, iban, memes] of [['aucun', null, []], ['rien à comparer', IBAN_D, []], ['vu une fois', IBAN_D, [compte('a', { iban_normalise: IBAN_D })]], ['masqué', 'FR76 **** **** **** **** **** 189', []]]) {
      const { f, c } = avecIban(iban, memes);
      assert.equal(ligne(c, 'iban').etat, 'indisponible', nom);
      assert.equal(niveauPastille(c, f).niveau, 'ok', `${nom} : verte`);
    }
    const connus = [compte('a', { iban_normalise: IBAN_D }), compte('b', { iban_normalise: IBAN_D })];
    const diff = avecIban(IBAN_E, connus);
    assert.equal(ligne(diff.c, 'iban').etat, 'alerte');
    assert.equal(niveauPastille(diff.c, diff.f).niveau, 'danger');
    assert.equal(synthese(diff.c), '1 point à vérifier');
    assert.ok(!alertesAffichees(diff.c).some((a) => a.code === 'iban'), 'l’IBAN ne demande toujours aucun motif (sansMotif)');
    const cle = avecIban('FR7630006000011234567890188', []);
    assert.equal(niveauPastille(cle.c, cle.f).niveau, 'danger', 'clé incorrecte : orange dans la liste aussi');
    const reconnu = avecIban(IBAN_E, connus, { ibansReconnus: [{ id: 'r1', iban: IBAN_E, reconnu_le: '2026-12-01', reconnu_par: 'essai@exemple.test', par_ou: 'ecran' }] });
    assert.equal(niveauPastille(reconnu.c, reconnu.f).niveau, 'ok');
  });
  test('CO-9 « Doublon probable » gris → pastille VERTE, la remarque reste dans le détail', () => {
    const f = saine();
    const c = tous(f, { memes: [compte('a', { montant_ht: 100 })], options: { contenu: { voisines: [compte('a', { montant_ht: 100 })], lignesVoisines: null } } });
    assert.equal(ligne(c, 'doublon_contenu').etat, 'indisponible');
    const p = niveauPastille(c, f);
    assert.equal(p.niveau, 'ok');
  });
  test('CO-10 Lignes : non lues et annoncées mais absentes → orange `manque` ; illisibles et état inconnu → gris `panne`', () => {
    assert.deepEqual([ligne(tous(saine({ lignes_etat: 'non_lues' })), 'lignes').phrase, ligne(tous(saine({ lignes_etat: 'non_lues' })), 'lignes').manque], ['Lignes non lues : obligatoire', true]);
    assert.deepEqual([ligne(tous(saine(), { lignes: [] }), 'lignes').phrase, ligne(tous(saine(), { lignes: [] }), 'lignes').manque], ['Lignes annoncées mais absentes : obligatoire', true]);
    assert.equal(ligne(tous(saine(), { lignes: null }), 'lignes').nonFait, 'panne');
    assert.equal(ligne(tous(saine({ lignes_etat: undefined })), 'lignes').nonFait, 'panne');
  });
});

describe('CO-11 à CO-14 : panne, facture pas lue, règle du vert, parité', () => {
  test('CO-11 Panne : gris « Contrôle non fait : recharge la page », l’ancienne raison dans la bulle ; pastille grise avec ce texte ; ni point ni verte', () => {
    const f = saine();
    const c = tous(f, { lignes: null });
    const l = ligne(c, 'lignes');
    assert.deepEqual([l.etat, l.phrase, l.bulle], ['indisponible', PHRASE_PANNE, 'Non contrôlé : lignes illisibles, réessayer']);
    assert.deepEqual([niveauPastille(c, f).niveau, niveauPastille(c, f).texte], ['neutre', PHRASE_PANNE]);
    assert.equal(pointsAffiches(c).length, 0);
  });
  test('CO-12 Facture pas lue : toutes les lignes grises avec la phrase du problème, aucun point ; la liste dit la phrase du problème', () => {
    for (const [f, phrase] of [[saine({ extraction: null }), 'Facture non analysée'], [saine({ extraction_erreur: 'echec' }), 'Lecture automatique en échec'], [saine({ extraction_erreur: 'pdf_trop_gros' }), 'PDF trop gros : non lu']]) {
      const c = tous(f);
      assert.ok(c.every((x) => x.etat === 'indisponible' && x.nonFait === 'pas_lue'));
      assert.deepEqual([...new Set(c.map((x) => x.phrase))], [phrase]);
      assert.equal(pointsAffiches(c).length, 0);
      assert.deepEqual([niveauPastille(c, f).niveau, niveauPastille(c, f).texte], ['neutre', phrase]);
    }
  });
  test('CO-12 bis « Facture pas encore lue » est réservé à la lecture différée (relecture Fable)', () => {
    const f = saine({ extraction: null, extraction_erreur: 'lecture non branchée', created_at: new Date().toISOString() });
    const p = niveauPastille(tous(f), f);
    assert.deepEqual([p.niveau, p.nonFait, p.texte], ['neutre', 'pas_lue', PHRASE_PAS_ENCORE_LUE]);
  });
  test('CO-12 ter facture pas lue : un « Doublon » orange ou rouge garde son résultat, comme avant Contrôles 1 (relecture Fable)', () => {
    // Même numéro qu'une facture qui compte, PDF trop gros : rouge gardé.
    const rouge = ligne(tous(saine({ extraction_erreur: 'pdf_trop_gros' }), { memes: [compte('100')] }), 'doublon');
    assert.deepEqual([rouge.etat, rouge.autreId], ['anomalie', '100']);
    // Facture saisie à la main SANS PDF (migration 121 : aucune analyse, aucun numéro) : « Doublon possible : même TTC et même date » gardé, la facture n'est jamais verte.
    const main = saine({ extraction: null, numero: null, numero_normalise: null, montant_ttc: 120, date_facture: '2026-11-20' });
    const voisine = { ...compte('200'), statut: 'a_valider', montant_ttc: 120, date_facture: '2026-11-20' };
    const c = tous(main, { memes: [voisine] });
    const d = ligne(c, 'doublon');
    assert.deepEqual([d.etat, d.phrase, d.autreId], ['alerte', 'Doublon possible : même TTC et même date que le n° F-200', '200']);
    assert.ok(c.filter((x) => x.id !== 'doublon').every((x) => x.etat === 'indisponible' && x.nonFait === 'pas_lue'));
    assert.equal(niveauPastille(c, main).niveau, 'danger');
    // Sans doublon : tout gris, comme CO-12.
    assert.ok(tous(main).every((x) => x.etat === 'indisponible'));
  });
  test('CO-13 La règle du vert : verte si et seulement si aucun point ET aucun non fait ; « Rien de spécial » n’existe plus', () => {
    const v = (id, etat, o = {}) => ({ id, titre: id, etat, phrase: 'p', ...o });
    const f = saine();
    const cas = [
      [[v('a', 'ok'), v('b', 'indisponible')], 'ok'],
      [[v('a', 'ok'), v('b', 'indisponible', { suit: 'a' })], 'ok'],
      [[v('a', 'alerte')], 'danger'],
      [[v('a', 'anomalie')], 'danger'],
      [[v('a', 'ok'), v('b', 'indisponible', { nonFait: 'panne' })], 'neutre'],
      [[v('a', 'ok'), v('b', 'indisponible', { nonFait: 'reglage' })], 'neutre'],
      [[v('a', 'alerte'), v('b', 'indisponible', { nonFait: 'panne' })], 'danger'],
      [[], 'neutre'],
    ];
    for (const [c, attendu] of cas) {
      const p = niveauPastille(c, f);
      assert.equal(p.niveau, attendu, JSON.stringify(c));
      assert.notEqual(p.texte, 'Rien de spécial');
    }
    assert.ok(!readFileSync(new URL('../js/modules/achatsfactures/pastilles.js', import.meta.url), 'utf8').includes('Rien de spécial'));
  });
  test('CO-14 Parité fiche / liste : même niveau, et la synthèse de la fiche compte les mêmes points que la pastille', () => {
    const cas = [saine({ montant_ttc: null }, { montant_ttc: null }), saine({}, { destinataire: null }), saine({ date_facture: null }, { date_facture: null }), saine({ lignes_etat: 'non_lues' }),
      saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null } }), saine({ extraction: null }), saine()];
    cas.forEach((f, i) => {
      const id = `x${i}`;
      const g = { ...f, id, fournisseur: `Fournisseur ${i}` };
      const liste = calculerPastilles([g], { [id]: 1 }, true, true, IDENT)[id];
      const fiche = niveauPastille(controlerFacture(g, [], UNE_LIGNE, IDENT), g);
      assert.equal(liste.niveau, fiche.niveau, `cas ${i}`);
      assert.equal(liste.texte, fiche.texte, `cas ${i}`);
      const n = pointsAffiches(controlerFacture(g, [], UNE_LIGNE, IDENT)).length;
      assert.equal((liste.points ?? []).length, n, `cas ${i}`);
      if (n) assert.match(synthese(controlerFacture(g, [], UNE_LIGNE, IDENT)), new RegExp(`^${n} point`));
    });
  });
});

describe('CO-16, CO-18, CO-19 : explications, version, alertes déclarées', () => {
  test('CO-16 Fenêtre d’explications : les phrases du §2.5 ; ni « motif » ni « bloquant »', () => {
    assert.deepEqual(EN_TETE.slice(0, 4), ['Vert : tout va bien.', 'Orange ou rouge : à regarder. Rien n’est bloqué.', 'Gris : contrôle non fait, ou information pas obligatoire.',
      'Obligatoire : numéro et date, total de la facture, SIREN du fournisseur, destinataire, agence du fournisseur, lignes. Tant qu’il en manque un, la facture n’est pas verte dans la liste.']);
    assert.ok(ACTIFS.some((a) => a.id === 'numero_date'));
    assert.doesNotMatch(readFileSync(new URL('../js/modules/achatsfactures/explications.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''), /motif|bloquant/i);
    assert.doesNotMatch(JSON.stringify([EN_TETE, EXPLICATIONS]), /motif|bloquant/i);
  });
  test('CO-18 VERSION_REGLE = 18 (3 : « Accepter ce nom » ; 4 : Contrôles 1 ; 5 : FOU1 ; 6 : agence obligatoire ; 7 : AG1a, SIRET à la clé fausse ; 8 : points acquittés ; 9 : DBL1, rejetée jamais comparée ; 10 : AG-C, dépôt dans une autre ville ; 11 : hors du total HT, titre « pas une facture » ; 12 : mots des totaux et des lignes ; 14 : saisie sans PDF ; 15 : nom écrit autrement ; 16 : SIREN déjà connu ; 17 : reconnu au seul nom ; 18 : IBAN acquitté jamais appris) ; `etatDePastille` : non fait → non_controle, verte → aucun', () => {
    assert.equal(VERSION_REGLE, 18);
    assert.equal(etatDePastille({ niveau: 'neutre', nonFait: 'panne', texte: PHRASE_PANNE }).etat, 'non_controle');
    assert.equal(etatDePastille({ niveau: 'ok', texte: 'Contrôles automatiques : tout va bien' }).etat, 'aucun');
  });
  test('CO-19 Alertes déclarées : les quatre cas neufs en demandent une ; une panne, l’IBAN et « même contenu » non ; « pas de SIREN » une seule', () => {
    const codes = (f, o) => alertesAffichees(tous(f, o)).map((a) => a.code);
    assert.deepEqual(codes(saine({}, { destinataire: null })), ['destinataire']);
    assert.deepEqual(codes(saine({ lignes_etat: 'non_lues' })), ['lignes']);
    assert.deepEqual(codes(saine({ date_facture: null }, { date_facture: null })), ['numero_date']);
    assert.deepEqual(codes(saine({ montant_ttc: null }, { montant_ttc: null })), ['totaux']);
    assert.deepEqual(codes(saine(), { lignes: null }), [], 'une panne ne demande plus de motif');
    assert.deepEqual(codes(saine({ iban_normalise: IBAN_E }, { iban: IBAN_E }), { memes: [compte('a', { iban_normalise: IBAN_D }), compte('b', { iban_normalise: IBAN_D })] }), []);
    assert.deepEqual(codes(saine({ fournisseur_siren: null }, { fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null } })), ['siret']);
  });
});

describe('CO-21 et CO-22 : numéro corrigé, mots interdits', () => {
  test('CO-21 un numéro corrigé vers celui d’une autre facture allume « Doublon » en ROUGE sur les deux factures (143 garde l’ancienne clé)', () => {
    // F-100 corrigée en F-129 alors qu'une autre facture porte déjà F-129 : la clé (numero_normalise) reste « F-100 », le numéro affiché est « F-129 ».
    const corrigee = { ...saine({ id: 'c', numero: 'F-129', numero_normalise: 'F-100' }, { numero: 'F-100' }), statut: 'acceptee' };
    const autre = saine({ id: 'o', numero: 'F-129', numero_normalise: 'F-129' }, { numero: 'F-129' });
    assert.deepEqual(numerosDe(corrigee), ['F-100', 'F-129']);
    const vuDeLAutre = ligne(tous(autre, { memes: [corrigee] }), 'doublon');
    assert.deepEqual([vuDeLAutre.etat, vuDeLAutre.autreId, vuDeLAutre.phrase], ['anomalie', 'c', 'N° F-129 déjà porté par une facture qui compte']);
    const autreQuiCompte = { ...autre, statut: 'acceptee' };
    const aTraiter = { ...corrigee, statut: 'a_valider' };
    const vuDeLaCorrigee = ligne(tous(aTraiter, { memes: [autreQuiCompte] }), 'doublon');
    assert.deepEqual([vuDeLaCorrigee.etat, vuDeLaCorrigee.autreId], ['anomalie', 'o']);
    // La liste (index des numéros) trouve la même chose que la fiche.
    const p = calculerPastilles([autre, corrigee], { o: 1, c: 1 }, true, true, IDENT);
    assert.equal(p.o.rouge, true);
    assert.ok(p.o.points.some((x) => x.message === 'Doublon : N° F-129 déjà porté par une facture qui compte'));
    // Relecture Fable : correspondance par l'ANCIENNE clé (F-100) : une vraie nouvelle F-100 lit « N° F-100 », jamais le numéro affiché de l'autre (F-129).
    const nouvelle = saine({ id: 'n' });
    const parAncienneCle = ligne(tous(nouvelle, { memes: [corrigee] }), 'doublon');
    assert.deepEqual([parAncienneCle.etat, parAncienneCle.autreId, parAncienneCle.phrase], ['anomalie', 'c', 'N° F-100 déjà porté par une facture qui compte']);
    // Relecture Fable : la lecture ciblée (fournisseur de 500 factures ou plus) lit AUSSI le numéro affiché de la facture, et `memesDoublonLues` garde ce qu'elle trouve.
    const lectures = lecturesDoublon(aTraiter);
    assert.deepEqual(lectures.map((l) => l.filtres.find(([c]) => c === 'numero_normalise')), [['numero_normalise', 'eq', 'F-100'], ['numero_normalise', 'eq', 'F-129'], ['numero_normalise', 'is', null]]);
    assert.equal(lectures.at(-1).cleVide, true);
    const memes = memesDoublonLues([autreQuiCompte], aTraiter, [{ ...compte('v'), numero: 'F-129', numero_normalise: null }]);
    assert.deepEqual(memes.map((a) => a.id), ['o', 'v']);
    const parFiche = ligne(tous(aTraiter, { memes: null, options: { memesDoublon: memes } }), 'doublon');
    assert.deepEqual([parFiche.etat, parFiche.autreId, parFiche.phrase], ['anomalie', 'o', 'N° F-129 déjà porté par une facture qui compte']);
  });
  test('CO-22 aucune phrase rendue par `controlerFacture` ne contient « accept », « valider » ni « Traitée »', () => {
    const connus = [compte('a', { iban_normalise: IBAN_D }), compte('b', { iban_normalise: IBAN_D })];
    const cas = [
      tous(saine()), tous(saine({ montant_ttc: null }, { montant_ttc: null })), tous(saine({ numero: null, numero_normalise: null, date_facture: null }, { numero: null, date_facture: null })),
      tous(saine(), { memes: [compte('x', { numero: 'F-100', numero_normalise: 'F-100' })] }), tous(saine(), { memes: [{ ...compte('x', { numero: 'F-100', numero_normalise: 'F-100' }), statut: 'a_valider' }] }),
      tous(saine({ iban_normalise: IBAN_D }, { iban: IBAN_D }), { memes: connus }), tous(saine({ iban_normalise: IBAN_D }, { iban: IBAN_D }), { memes: [connus[0]] }),
      tous(saine({ iban_normalise: IBAN_E }, { iban: IBAN_E }), { memes: connus }), tous(saine({ iban_normalise: IBAN_D }, { iban: IBAN_D })),
      tous(saine(), { memes: [compte('a', { montant_ht: 100, montant_ttc: 120, date_facture: '2026-11-20' })], options: { contenu: { voisines: [compte('a', { montant_ht: 100 })], lignesVoisines: new Map([['a', [{ reference_fournisseur: '12345678', designation: 'x', quantite: 1, montant_ht: 100 }]]]), lignes: [{ reference_fournisseur: '12345678', designation: 'x', quantite: 1, montant_ht: 100 }] } } }),
      tous(saine(), { lignes: null }), tous(saine({ extraction: null })), tous(saine(), { identite: null }), tous(saine({}, { destinataire: null })),
    ];
    for (const c of cas) for (const x of c) for (const texte of [x.phrase, x.bulle].filter(Boolean)) assert.doesNotMatch(texte, /accept|valider|Traitée/i, `${x.id} : ${texte}`);
  });
});
