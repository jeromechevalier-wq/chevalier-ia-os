// A64 (30/11/2026) : factures d'achat de TEST par l'assistant. Lister et lire rendent `test: true` quand la base connaît la vue v_factures_test (036) ;
// sans elle, rien ne change (pas de champ, pas d'erreur). Marquer et démarquer passent par le service des Achats (la même porte que l'écran).
// Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { OUTILS_ACHATS, marquer_test_facture_achat, demarquer_test_facture_achat, PROFILS_ECRITURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, donneesDeBase, EMAIL, F1, F2, F3, COLONNES_VUE_TEST } from './_achats-essai.js';

const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
const appelsTest = (base) => base.journal.filter((j) => j.sql.includes('"marquer_test_facture"'));
const avecVue = (vue = []) => { const d = donneesDeBase(); d.v_factures_test = vue; return fausseBase({ donnees: d, colonnesEnPlus: COLONNES_VUE_TEST }); };

describe('A64 : factures de test par l’assistant', () => {
  test('A64-11 lister et lire : test vrai seulement pour une facture de test', async () => {
    const e = service({ base: avecVue([{ facture_id: F2, marquee: true, par_fournisseur: false }]) });
    const liste = await e.s.listerFactures({ email: EMAIL });
    const parId = new Map(liste.factures.map((f) => [f.id, f]));
    assert.equal(parId.get(F2)?.test, true);
    assert.equal('test' in (parId.get(F1) ?? {}), false, 'une vraie facture n’a pas de champ test');
    const lue = await e.s.lireFacture({ email: EMAIL, factureId: F2 });
    assert.equal(lue.facture.test, true);
    const vraie = await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.equal('test' in vraie.facture, false);
  });

  test('A64-11 et A64-12 base sans la vue (036 pas installée) : aucun champ test, aucune erreur, vue jamais lue', async () => {
    const e = service({ base: fausseBase() });
    const liste = await e.s.listerFactures({ email: EMAIL });
    assert.ok(liste.factures.length > 0);
    assert.ok(liste.factures.every((f) => !('test' in f)));
    await e.s.lireFacture({ email: EMAIL, factureId: F2 });
    assert.ok(!e.base.tablesLues().includes('v_factures_test'));
  });

  test('A64-11 deux outils d’écriture, profils d’écriture, noms distincts des outils du mode test des fiches', () => {
    const noms = OUTILS_ACHATS.map((o) => o.nom);
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat ; 107 (R-C1) : + acquitter_ecart_lecture, prendre_en_compte_erreur ; 092 (R-B2) : + les six outils du registre des erreurs connues ; 091 (R-A) : + lire_ecarts_lecture, changer_cause_ecart_lecture ; 090 (SIA, PR B) : + choisir_nature_article_achat ; 090 (SIA, PR A) : + lire_suggestions_articles_achat, lancer_suggestions_articles_achat ; 088 (R0) : + lire_reglages_ia (lecture seule) ; 079 (N2) : + noter_appel_negociation_achat, annuler_contact_negociation_achat ; 078 (N1) : + lister_contacts_fournisseur_achat, ajouter_contact_fournisseur_achat, modifier_contact_fournisseur_achat, retirer_contact_fournisseur_achat ; H5 : + rechercher_achats ; M16 (074 et 075) : + corriger_facture_achat, corriger_ligne_facture_achat, ajouter_ligne_facture_achat, remettre_valeur_lue_facture_achat, lire_corrections_achat ; 053 (note de suivi) : + noter_suivi_negociation_achat ; 052 (« À négocier », PR 3b) : 21 − 3 outils de contestation + mettre_a_negocier_facture_achat et noter_contact_negociation_achat ; avant : + 051 : lister_contestations_achat, contester_prix_achat, noter_resultat_contestation_achat, accepter_prix_facture_achat ; avant : // + 043 : lister_hausses_achat et decider_hausse_achat ; + idée 33 (049) : surcout_fournisseurs_achat ; + 048 : lister_negociations_achat et noter_resultat_negociation_achat ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    for (const o of [marquer_test_facture_achat, demarquer_test_facture_achat]) {
      assert.ok(noms.includes(o.nom));
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS]);
      assert.equal(o.stricte, true);
      assert.doesNotMatch(o.description, /essai/i);
    }
    assert.ok(!noms.includes('marquer_test') && !noms.includes('demarquer_test'));
  });

  test('A64-11 marquer puis démarquer : une seule fonction de la base, par la porte, avec la voie de l’assistant', async () => {
    const base = avecVue();
    const e = service({ base });
    const r1 = await marquer_test_facture_achat.executer(contexte(e.s, { factureId: F2 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.equal(r1.ok, true);
    assert.equal(r1.test, true);
    assert.equal(r1.factureId, F2);
    assert.deepEqual(base.donnees.v_factures_test.map((l) => l.facture_id), [F2]);
    const r2 = await demarquer_test_facture_achat.executer(contexte(e.s, { factureId: F2 }));
    assert.equal(r2.test, false);
    assert.deepEqual(base.donnees.v_factures_test, []);
    const appels = appelsTest(base);
    assert.equal(appels.length, 2);
    assert.deepEqual(appels.map((a) => a.valeurs[1]), [true, false]);
    assert.ok(appels.every((a) => a.valeurs[2] === EMAIL), 'qui = l’adresse de la personne');
  });

  test('A64-11 et A64-4 facture d’un fournisseur de test : démarquer refusé avec une phrase claire', async () => {
    const base = avecVue([{ facture_id: F3, marquee: false, par_fournisseur: true }]);
    const e = service({ base });
    await assert.rejects(demarquer_test_facture_achat.executer(contexte(e.s, { factureId: F3 })), (err) => /fournisseur de test/.test(err.message) && !/sql|select|P0001/i.test(err.message));
    assert.deepEqual(base.donnees.v_factures_test.map((l) => l.facture_id), [F3]);
  });
});
