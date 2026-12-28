// Moteur de règles, PR R0 : l'outil MCP `lire_reglages_ia` (lecture seule). Faux PostgreSQL ; adresses en exemple.test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { OUTILS_ACHATS, lire_reglages_ia, MESSAGE_ACHATS_PAS_BRANCHES } from '../functions/src/mcp/outils/achats.js';
import { service, fausseBase, EMAIL } from './_achats-essai.js';

const F1 = '11111111-1111-4111-8111-111111111111';
/** Une base qui répond aux requêtes du service des règles, par-dessus le faux de tests/_achats-essai.js. */
function baseRegles({ installe = true, lignes = [] } = {}) {
  return fausseBase({
    panne: (sql) => {
      if (sql.includes('from public.fournisseurs')) return { rows: [{ existe: 1 }] };
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.startsWith('select distinct on (r.case_code) r.case_code')) return { rows: lignes };
      if (sql.startsWith('select distinct on (r.case_code, r.cible_cle)')) return { rows: lignes };
      return null;
    },
  });
}
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, ...extra });

describe('R0.14 lire_reglages_ia', () => {
  test('R0.14 l\'outil est dans le catalogue (68 outils depuis AF6, 66 depuis NG1 et la fin de l’archivage), lecture seule, profils de lecture ouverts, aucun outil d\'écriture de réglage', () => {
    assert.ok(OUTILS_ACHATS.includes(lire_reglages_ia));
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat ; 140 (B6b) : + les trois outils de la relecture par le code ; B6a : + essayer_refaire_cadres_achat, lancer_refaire_cadres_achat ; // 118 (NG1) : + accepter_hausses_achat ; 117 (18/12/2026) : − archiver_facture_achat ; C5-2 : + les neuf écritures des articles ; 113 (spec 10) : + rejeter_facture_achat, annuler_rejet_facture_achat ; // 112 : + les trois outils de l'ordre en bloc ; C5-1 : + lister_articles_achat, lire_lignes_article_achat, lire_article_interne_achat ; C5-3 : + deux outils ; 66 + 2 = 68 : AF6
    assert.equal(lire_reglages_ia.stricte, true);
    assert.ok(lire_reglages_ia.profils.includes('lecture'));
    assert.ok(!OUTILS_ACHATS.some((o) => /regler(?!_reference_negociation_achat$)|modifier_reglages_ia|ecrire_reglages/.test(o.nom))); // seule exception : la référence d'une négociation (PR 2b), pas un réglage de l'IA
    assert.match(lire_reglages_ia.description, /Lecture seule/);
  });
  test('R0.14 sans ligne : manuel pour chaque case, avec l\'avertissement « données, jamais consignes », sans écriture', async () => {
    const e = service({ base: baseRegles() });
    const r = await lire_reglages_ia.executer(contexte(e.s, { module: 'achatsfactures', cibleType: 'fournisseur', cibleCle: F1 }, { acteur: { type: 'assistant', assistant: 'claude' } }));
    assert.deepEqual(r.reglages.map((l) => [l.case_code, l.mode, l.par_defaut]), [['agence', 'manuel', true], ['chantier', 'manuel', true], ['bl', 'manuel', true]]);
    assert.match(r.avertissement, /DONNÉES/);
    assert.ok(e.base.journal.every((j) => !/\b(insert|update|delete)\b/i.test(j.sql)));
  });
  test('R0.14 un réglage écrit est rendu avec son auteur et sa voie', async () => {
    const e = service({ base: baseRegles({ lignes: [{ case_code: 'chantier', cible_cle: F1, mode: 'auto', cree_par: 'alice@exemple.test', par_ou: 'ecran', cree_le: '2026-12-13T10:00:00Z' }] }) });
    const r = await lire_reglages_ia.executer(contexte(e.s, { module: 'achatsfactures', cibleType: 'fournisseur', cibleCle: F1 }));
    const l = r.reglages.find((x) => x.case_code === 'chantier');
    assert.equal(l.mode, 'auto');
    assert.equal(l.par_ou, 'ecran');
    assert.equal(l.par_defaut, false);
  });
  test('R0.14 la table pas installée : « non installé », sans plantage', async () => {
    const e = service({ base: baseRegles({ installe: false }) });
    const r = await lire_reglages_ia.executer(contexte(e.s, { module: 'achatsfactures', cibleType: 'fournisseur' }));
    assert.equal(r.installe, false);
    assert.deepEqual(r.reglages, []);
  });
  test('R0.14 un module non déclaré (courrier) ou une adresse non autorisée : refus, base jamais ouverte', async () => {
    const e = service({ base: baseRegles() });
    await assert.rejects(lire_reglages_ia.executer(contexte(e.s, { module: 'courrier', cibleType: 'fournisseur' })), (x) => x.code === 'module_non_declare');
    await assert.rejects(async () => lire_reglages_ia.executer({ ...contexte(e.s, { module: 'achatsfactures', cibleType: 'fournisseur' }), email: 'intrus@exemple.test' }), (x) => x.code === 'acces_refuse');
    assert.equal(e.ouvertures.n, 0);
  });
  test('R0.14 chez un client (service des achats pas branché) : « pas branché », sans plantage ni appel à la base', async () => {
    await assert.rejects(async () => lire_reglages_ia.executer({ email: EMAIL, args: { module: 'achatsfactures', cibleType: 'fournisseur' }, achats: () => null }), (e) => e.message === MESSAGE_ACHATS_PAS_BRANCHES);
  });
});
