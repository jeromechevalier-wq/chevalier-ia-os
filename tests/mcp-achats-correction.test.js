// M16 serveur (11/12/2026) : les outils de l'assistant pour la correction à la main (lire la valeur corrigée ET la valeur lue, corriger, remettre, historique).
// Faux `pg` en mémoire (tests/_achats-essai.js), adresses en exemple.test. Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, lire_facture_achat, lister_factures_achat, lire_corrections_achat,
  corriger_facture_achat, corriger_ligne_facture_achat, ajouter_ligne_facture_achat, remettre_valeur_lue_facture_achat,
} from '../functions/src/mcp/outils/achats.js';
import {
  COLONNES_CORRECTIONS, COLONNES_CORRECTIONS_ETAT, COLONNES_CORRECTIONS_MOIS, COLONNES_LIGNE, MESSAGE_AUCUNE_CORRECTION, MESSAGE_NON_CONSERVE, MESSAGE_RIEN_LU, minuitAParis,
} from '../functions/src/base/assistant-achats.js';
import { CHAMPS_ENTETE, CHAMPS_LIGNE, PHRASES_AVERTISSEMENTS, MESSAGE_CORRECTION_PAS_INSTALLEE } from '../functions/src/base/achats-correction.js';
import { avecSirenAffiche, sirenDe, controlerFacture } from '../functions/partage/achats-controles.js';
import { service, fausseBase, donneesDeBase, FONCTIONS, EMAIL, F1, F2, id } from './_achats-essai.js';

const LIGNE = id(401);
const VALEURS_LUES = ['reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva'].map((c) => `valeur_lue_${c}`);
const VUES = {
  v_factures_corrections_etat: [...COLONNES_CORRECTIONS_ETAT],
  lignes_facture_detail: ['id', 'facture_id', ...COLONNES_LIGNE, 'ajoutee_a_la_main', 'champs_corriges', 'ligne_vide', ...VALEURS_LUES],
  v_corrections_facture: [...COLONNES_CORRECTIONS],
  v_corrections_du_mois: [...COLONNES_CORRECTIONS_MOIS],
};
const fonction = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONCTIONS_M16 = [...FONCTIONS,
  fonction('corriger_champ', ['p_facture_id', 'p_champ', 'p_valeur', 'p_motif_type', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'text', 'text', 'uuid']),
  fonction('corriger_ligne', ['p_ligne_id', 'p_champ', 'p_valeur', 'p_appliquer_meme_code', 'p_motif_type', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'boolean', 'text', 'text', 'uuid']),
  fonction('revenir_valeur_lue', ['p_facture_id', 'p_ligne_id', 'p_champ', 'p_lot_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid', 'text', 'uuid']),
];

function donneesCorrigees() {
  const d = donneesDeBase();
  d.factures[0].montant_ht = 110; // la vue factures rend la valeur corrigée
  d.v_factures_corrections_etat = [
    { facture_id: F1, fournisseur_siren_affiche: '732829320', fournisseur_siret_affiche: '73282932000074', siren_saisi_a_la_main: true, nb_corrections_en_vigueur: 3, lecture_corrigee: true },
    { facture_id: F2, fournisseur_siren_affiche: null, fournisseur_siret_affiche: null, siren_saisi_a_la_main: false, nb_corrections_en_vigueur: 0, lecture_corrigee: false },
  ];
  d.lignes_facture_detail = [
    { id: LIGNE, facture_id: F1, position: 1, designation: 'Ciment gris', quantite: 1, unite: 'u', prix_unitaire_ht: 100, montant_ht: 100, taux_tva: 20, ajoutee_a_la_main: false, champs_corriges: ['ligne_designation'], ligne_vide: false, valeur_lue_designation: 'Cirnent' },
    { id: id(402), facture_id: F1, position: 2, designation: 'Port', montant_ht: 10, ajoutee_a_la_main: true, champs_corriges: [], ligne_vide: false },
  ];
  const base = { facture_id: F1, ligne_id: null, genre: 'correction', en_vigueur: true, qui: EMAIL, quand: '2026-12-10T10:00:00Z', par_ou: 'ecran', lot_id: null, fournisseur: 'Matériaux Essai' };
  d.v_corrections_facture = [
    { ...base, correction_id: id(501), champ: 'montant_ht', valeur_lue: '100', valeur: '110' },
    { ...base, correction_id: id(502), ligne_id: LIGNE, champ: 'ligne_designation', valeur_lue: 'Cirnent', valeur: 'Ciment gris' },
    { ...base, correction_id: id(503), champ: 'fournisseur', valeur_lue: null, valeur: 'Matériaux Essai', par_ou: null, en_vigueur: false },
  ];
  d.v_corrections_du_mois = [{ mois: '2026-12-01', fournisseur: 'Matériaux Essai', champ: 'montant_ht', par_ou: 'ecran', nb_corrections: 1, nb_retours_valeur_lue: 0, nb_lignes_ajoutees: 0 }];
  return d;
}
const aJour = (donnees = donneesCorrigees(), plus = {}) => service({ base: fausseBase({ donnees, colonnesEnPlus: VUES, fonctions: FONCTIONS_M16, ...plus }) });
const contexte = (s, args, acteur = 'claude-ai-essai') => ({ email: EMAIL, args, acteur, achats: () => s });

describe('M16 : la correction à la main par l’assistant', () => {
  test('13 lire_facture_achat rend la valeur corrigée et la valeur lue, la liste des corrections et les lignes ajoutées à la main ; lister ne rend que le repère « corrigée »', async () => {
    const e = aJour();
    const r = await lire_facture_achat.executer(contexte(e.s, { factureId: F1 }));
    assert.equal(r.facture.montantHt, 110);
    assert.equal(r.facture.corrigee, true);
    assert.deepEqual(r.corrections.map((c) => [c.champ, c.valeurLue, c.valeur]), [['montant_ht', '100', '110'], ['ligne_designation', 'Cirnent', 'Ciment gris']], 'seulement celles en vigueur');
    assert.equal(r.lignes[0].ligneId, LIGNE);
    assert.equal(r.lignes[0].designation, 'Ciment gris');
    assert.deepEqual(r.lignes[0].valeursLues, { designation: 'Cirnent' });
    assert.equal(r.lignes[1].ajouteeALaMain, true);
    assert.ok(!('valeursLues' in r.lignes[1]));
    const liste = await lister_factures_achat.executer(contexte(e.s, {}));
    assert.equal(liste.factures.find((f) => f.id === F1).corrigee, true);
    assert.ok(!('corrigee' in liste.factures.find((f) => f.id === F2)));
    assert.ok(!('corrections' in liste.factures.find((f) => f.id === F1)));
  });

  test('13 cas vide : facture sans correction = listes vides ; base pas à jour = réponse comme avant, aucune vue demandée', async () => {
    const d = donneesCorrigees();
    d.v_corrections_facture = [];
    const r = await aJour(d).s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.deepEqual(r.corrections, []);
    const ancienne = service({ base: fausseBase() });
    const a = await ancienne.s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.deepEqual(a.corrections, []);
    assert.ok(!('siren' in a.facture) && !('ligneId' in a.lignes[0]));
    await ancienne.s.listerFactures({ email: EMAIL });
    for (const v of Object.keys(VUES)) assert.ok(!ancienne.base.tablesLues().includes(v), v);
    const h = await ancienne.s.lireCorrections({ email: EMAIL });
    assert.deepEqual([h.corrections, h.message], [[], MESSAGE_CORRECTION_PAS_INSTALLEE]);
  });

  test('13 lire_corrections_achat : filtres fermés, plafond, « – » expliqué pour une ancienne correction, « aucune correction sur cette période »', async () => {
    const e = aJour();
    const r = await lire_corrections_achat.executer(contexte(e.s, {}));
    assert.equal(r.total, 3);
    const vieille = r.corrections.find((c) => c.champ === 'fournisseur');
    assert.deepEqual([vieille.valeurLue, vieille.parOu, vieille.explication], ['–', '–', MESSAGE_NON_CONSERVE]);
    assert.deepEqual(r.parMois[0], { mois: '2026-12-01', fournisseur: 'Matériaux Essai', champ: 'montant_ht', parOu: 'ecran', corrections: 1, retoursValeurLue: 0, lignesAjoutees: 0 });
    assert.equal((await lire_corrections_achat.executer(contexte(e.s, { champ: 'montant_ht' }))).total, 1);
    const rien = await lire_corrections_achat.executer(contexte(e.s, { fournisseur: 'introuvable' }));
    assert.deepEqual([rien.corrections, rien.message], [[], MESSAGE_AUCUNE_CORRECTION]);
    const schema = z.strictObject(lire_corrections_achat.schema);
    for (const mauvais of [{ table: 'factures' }, { champ: 'statut' }, { limite: 201 }, { depuis: 'hier' }, { email: 'pirate@exemple.test' }]) assert.equal(schema.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    assert.equal(schema.safeParse({ depuis: '2026-12-01', jusqua: '2026-12-31', fournisseur: 'essai', champ: 'ligne_designation', limite: 200 }).success, true);
  });

  test('13 les bons et les prix imprimés restent après la correction d’un montant et l’ajout d’une ligne à la main', async () => {
    const d = donneesCorrigees();
    d.factures[0].extraction = { ...d.factures[0].extraction, lignes_lues: [90], prix_catalogue: { 1: 120 }, bons: [{ type: 'BL', numero: 'BL-1', premiere_ligne: 1, derniere_ligne: 1 }] };
    d.lignes_facture_detail[0].valeur_lue_montant_ht = 90; // lu 90, corrigé 100
    d.lignes_facture_detail[1].valeur_lue_montant_ht = null; // ajoutée à la main
    const r = await aJour(d).s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.equal(r.bons?.[0].numero, 'BL-1');
    assert.equal(r.lignes[0].prixCatalogueHt, 120);
    assert.ok(!('prixCatalogueHt' in r.lignes[1]));
  });

  test('13 valeur lue absente : « – », l’IA n’avait rien lu ; les jours demandés sont ceux de Paris', async () => {
    const d = donneesCorrigees();
    d.v_corrections_facture = [{ ...d.v_corrections_facture[0], valeur_lue: null }];
    const r = await aJour(d).s.lireCorrections({ email: EMAIL });
    assert.deepEqual([r.corrections[0].valeurLue, r.corrections[0].explication], ['–', MESSAGE_RIEN_LU]);
    assert.equal(minuitAParis('2026-12-01'), '2026-11-30T23:00:00.000Z');
    assert.equal(minuitAParis('2026-07-01'), '2026-06-30T22:00:00.000Z');
    assert.equal(minuitAParis('2026-03-29'), '2026-03-28T23:00:00.000Z'); // le jour du passage à l'heure d'été
    assert.equal(minuitAParis('2026-03-29', 1), '2026-03-29T22:00:00.000Z');
    assert.equal(minuitAParis('2026-12-31', 1), '2026-12-31T23:00:00.000Z');
  });

  test('14 quatre outils d’écriture et un de lecture : profils, schémas stricts, prudence dite, champs alignés sur le serveur', () => {
    const ecritures = [corriger_facture_achat, corriger_ligne_facture_achat, ajouter_ligne_facture_achat, remettre_valeur_lue_facture_achat];
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat ; 107 (R-C1) : + acquitter_ecart_lecture, prendre_en_compte_erreur ; 092 (R-B2) : + les six outils du registre des erreurs connues ; 091 (R-A) : + lire_ecarts_lecture, changer_cause_ecart_lecture ; 090 (SIA, PR B) : + choisir_nature_article_achat ; 090 (SIA, PR A) : + lire_suggestions_articles_achat, lancer_suggestions_articles_achat ; 088 (R0) : + lire_reglages_ia (lecture seule) ; 078 (N1) : + les 4 outils des contacts d'un fournisseur ; 079 (N2) : + noter_appel_negociation_achat, annuler_contact_negociation_achat ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    for (const o of ecritures) {
      assert.ok(OUTILS_ACHATS.includes(o), o.nom);
      assert.match(o.nom, /_achat$/);
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS]);
      assert.equal(o.stricte, true);
      assert.match(o.description, /montre à la personne la valeur lue et la valeur proposée, et demande son accord/, o.nom);
    }
    assert.deepEqual(lire_corrections_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    assert.match(lire_corrections_achat.description, /Lecture seule/);
    assert.deepEqual(corriger_facture_achat.schema.champ.options, [...CHAMPS_ENTETE]);
    assert.deepEqual(corriger_ligne_facture_achat.schema.champ.options, [...CHAMPS_LIGNE]);
    assert.equal(z.strictObject(corriger_facture_achat.schema).safeParse({ factureId: F1, champ: 'montant_ht', valeur: 100, motif: 'x' }).success, false);
  });

  test('14 les outils passent par les portes avec la voie de l’assistant ; numéro, SIREN, SIRET : où cliquer, rien d’écrit ; les avertissements ont leur phrase', async () => {
    const appels = [];
    const panne = (sql, valeurs) => {
      const m = sql.match(/public\."(corriger_champ|corriger_ligne|revenir_valeur_lue)"/);
      if (!m) return null;
      appels.push([m[1], valeurs]);
      return { rows: [{ valeur: { ok: true, avertissements: ['ht_tva_ttc_ecart'], lignes_touchees: 1 } }] };
    };
    const e = aJour(donneesCorrigees(), { panne });
    const r = await corriger_facture_achat.executer(contexte(e.s, { factureId: F1, champ: 'montant_ht', valeur: 100 }));
    assert.deepEqual(r.aDire, [PHRASES_AVERTISSEMENTS.ht_tva_ttc_ecart]);
    await corriger_ligne_facture_achat.executer(contexte(e.s, { ligneId: LIGNE, champ: 'ligne_designation', valeur: 'Ciment', appliquerMemeCode: true }));
    await remettre_valeur_lue_facture_achat.executer(contexte(e.s, { factureId: F1, ligneId: LIGNE, champ: 'ligne_designation' }));
    assert.deepEqual(appels, [
      ['corriger_champ', [F1, 'montant_ht', '100', EMAIL]],
      ['corriger_ligne', [LIGNE, 'ligne_designation', 'Ciment', true, EMAIL]],
      ['revenir_valeur_lue', [F1, LIGNE, 'ligne_designation', null, EMAIL]],
    ]);
    assert.ok(e.base.journal.some((j) => (j.valeurs ?? []).includes('assistant:claude')));
    for (const champ of ['numero', 'siren', 'siret']) {
      await assert.rejects(corriger_facture_achat.executer(contexte(e.s, { factureId: F1, champ, valeur: champ === 'siret' ? '73282932000074' : '732829320' })),
        (err) => err.code === 'champ_ecran_seulement' && /clique sur le crayon/.test(err.message) && err.name === 'ErreurAchats', champ);
    }
    assert.equal(appels.length, 3, 'rien d’autre n’a été appelé');
    // La base de cette maison n'a pas encore « ajouter une ligne ».
    await assert.rejects(ajouter_ligne_facture_achat.executer(contexte(e.s, { factureId: F1 })), (err) => err.code === 'pas_installe');
  });

  test('15 les outils restent sans import de base/ (le dossier mcp/ est copié chez les clients)', () => {
    const texte = readFileSync(new URL('../functions/src/mcp/outils/achats.js', import.meta.url), 'utf8');
    assert.ok(!/^import .*(base\/|partage\/achats-)/m.test(texte));
  });

  test('17 le SIREN et le SIRET affichés (corrigés, sinon lus) : une seule aide, lue par lire_facture_achat et ses contrôles', async () => {
    const lue = { fournisseur_siren: '123456789', extraction: { iban: 'x', fournisseur: { nom: 'N', siret: '12345678900011' } } };
    assert.equal(avecSirenAffiche(lue, undefined), lue);
    assert.equal(avecSirenAffiche(lue, { siren_saisi_a_la_main: false }), lue);
    const neuf = avecSirenAffiche(lue, { siren_saisi_a_la_main: true, fournisseur_siren_affiche: '732829320', fournisseur_siret_affiche: null });
    assert.deepEqual([neuf.fournisseur_siren, sirenDe(neuf.extraction), neuf.extraction.fournisseur.siret, neuf.extraction.fournisseur.nom], ['732829320', '732829320', null, 'N']);
    assert.equal(lue.extraction.fournisseur.siret, '12345678900011', 'la lecture n’est pas modifiée');
    // Numéro différent du numéro lu : la réponse de l'annuaire (sur l'ancien) est retirée de la copie ; identique : gardée.
    const avecAnnuaire = { ...lue, extraction: { ...lue.extraction, annuaire: { interroge: true, disponible: true, trouve: true, actif: true } } };
    const autre = avecSirenAffiche(avecAnnuaire, { siren_saisi_a_la_main: true, fournisseur_siren_affiche: '732829320', fournisseur_siret_affiche: '73282932000074' });
    assert.ok(!('annuaire' in autre.extraction) && 'annuaire' in avecAnnuaire.extraction);
    assert.ok(!controlerFacture(autre, [], []).some((c) => c.phrase === 'Non contrôlé : numéro saisi à la main'), '12/12/2026 : plus de contrôle dans l’annuaire, donc plus de « non contrôlé » pour un numéro saisi à la main');
    assert.equal(controlerFacture(autre, [], []).find((c) => c.id === 'siret').phrase, 'SIRET saisi à la main : 73282932000074');
    const meme = avecSirenAffiche(avecAnnuaire, { siren_saisi_a_la_main: true, fournisseur_siren_affiche: '123456789', fournisseur_siret_affiche: '12345678900011' });
    assert.ok('annuaire' in meme.extraction);
    const e = aJour();
    const r = await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.deepEqual([r.facture.siren, r.facture.siret], ['732829320', '73282932000074']);
    assert.ok(e.base.journal.some((j) => j.sql.includes('"fournisseur_siren"') && (j.valeurs ?? []).includes('732829320')), 'les factures du même fournisseur sont cherchées avec le SIREN corrigé');
    assert.ok(!JSON.stringify(r).includes('12345678900011') || r.agence?.siret === '12345678900011');
  });
});
