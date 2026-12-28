// La liste ouverte par la ligne jaune du rapport (203, 25/12/2026) : la logique, les mots, les adresses, la porte. Les chiffres de la base : outils/base/tests/203_rapport_categories_factures.sql ;
// l'écran : e2e/tableauachats-rapport-a-choisir.spec.js. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  FONCTION_LISTE, ROUTE_A_CHOISIR, adresseAChoisir, adresseRapport, parametresAChoisir, construireAChoisir, adresseACategoriser, moisChoisi,
} from '../js/modules/tableauachats/rapport-logique.js';
import * as M from '../js/modules/tableauachats/rapport-mots.js';
import { RPC_NAVIGATEUR, RPC_ASSISTANT, RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { estEcriture } from '../js/os/supabase.js';
import { SCHEMA_FACTURES, requeteDeValeurs } from '../js/modules/achatsfactures/adresse-schema.js';

const f = (id, plus = {}) => ({ facture_id: id, numero: id, fournisseur_affiche: 'Fournisseur Bleu', date_facture: '2026-11-18', date_ref: '2026-11-18', type_document: 'facture', statut: 'a_valider',
  montant_ht: 800, montant_ligne: 800, montant_reste: null, sans_ligne: false, ...plus });

describe('R5b la liste « Catégorie à choisir »', () => {
  test('R5b-1 adresses, tri, total au centime, « sans date », les trois phrases et leur cumul, réponse illisible', () => {
    assert.deepEqual(adresseAChoisir('2026-11-01'), { chemin: 'tableauachats/rapports/a-choisir', requete: 'mois=2026-11' });
    assert.deepEqual(adresseRapport('2026-11-01'), { chemin: 'tableauachats/rapports', requete: 'mois=2026-11' });
    assert.equal(ROUTE_A_CHOISIR, adresseAChoisir('2026-11-01').chemin);
    assert.deepEqual(parametresAChoisir('2026-11-01'), { p_mois: '2026-11-01', p_ligne: 'a_choisir' });
    assert.equal(moisChoisi('2027-01', '2026-12-25'), '2026-11-01');
    const x = construireAChoisir([
      f('b', { date_facture: '2026-11-07', date_ref: '2026-11-07', montant_ht: 950, montant_ligne: 140.1, montant_reste: 140.1, fournisseur_affiche: 'Fournisseur Vert' }),
      f('a'),
      f('c', { date_facture: null, date_ref: '2026-11-03', montant_ht: 100.2, montant_ligne: 100.2 }),
      f('d', { date_facture: '2026-11-12', date_ref: '2026-11-12', montant_ht: 300, montant_ligne: 300, sans_ligne: true }),
      f('e', { date_facture: null, date_ref: '2026-11-02', montant_ht: 500, montant_ligne: 100, montant_reste: 100 }),
      f('g', { date_facture: '2026-11-01', date_ref: '2026-11-01', montant_ht: 500, montant_ligne: 300, montant_reste: 100 }), // lignes non rangées + écart : pas de phrase
      f('h', { date_facture: '2026-11-01', date_ref: '2026-11-01', montant_ht: -100.1, montant_ligne: -100.1, type_document: 'avoir', fournisseur_affiche: 'Fournisseur Vert' }),
    ]);
    assert.deepEqual(x.lignes.map((l) => l.id), ['a', 'd', 'b', 'c', 'e', 'g', 'h']);
    assert.equal(x.total, 1640.2);
    assert.deepEqual(x.lignes.map((l) => l.raisons), [[], ['sans_ligne'], ['ecart'], ['sans_date'], ['ecart', 'sans_date'], [], []]);
    assert.equal(x.lignes[3].date, null);
    assert.equal(x.lignes.at(-1).aChoisir, -100.1);
    assert.equal(M.RAISONS_A_CHOISIR.sans_ligne, 'Aucune ligne lue sur la facture');
    assert.equal(M.RAISONS_A_CHOISIR.ecart, 'Les lignes sont rangées, mais il reste un écart avec le total');
    assert.equal(M.RAISONS_A_CHOISIR.sans_date, 'Comptée au jour où elle est arrivée');
    assert.equal(M.pastilleAChoisir('2026-11-01'), 'Catégorie à choisir · Novembre 2026');
    assert.equal(M.phraseRienAChoisir('2026-11-01'), 'Aucune catégorie à choisir pour novembre 2026.');
    assert.deepEqual(construireAChoisir([]), { lignes: [], total: 0 });
    for (const faux of [null, { erreur: 1 }, [null], [f('a', { montant_ligne: null })], [f('a', { montant_ligne: 'x' })], [f('a', { montant_ht: null })], [f('a', { date_ref: null })],
      [f('a', { date_facture: 'hier' })], [f('')], [f('a'), f('a')], [f('a', { fournisseur_affiche: null })]]) {
      assert.throws(() => construireAChoisir(faux), /reponse_illisible/, JSON.stringify(faux));
    }
  });

  test('R5b-2 la porte : ouverte au navigateur, interdite à n8n, pas à l’assistant ; 84 outils inchangés ; une lecture, pas une écriture', () => {
    assert.equal(FONCTION_LISTE, 'rapport_categories_factures');
    assert.ok(RPC_NAVIGATEUR.includes(FONCTION_LISTE));
    assert.ok(RPC_INTERDITES_N8N.includes(FONCTION_LISTE));
    assert.ok(!RPC_PERMISES_N8N.includes(FONCTION_LISTE));
    assert.ok(!RPC_ASSISTANT.includes(FONCTION_LISTE));
    assert.equal(OUTILS_ACHATS.length, 95); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat
    assert.equal(estEcriture(`/rest/v1/rpc/${FONCTION_LISTE}`, {}), false);
  });

  test('R5b-3 l’ancienne adresse (filtre « Catégories » de la liste des factures) est inchangée', () => {
    const defauts = Object.fromEntries(SCHEMA_FACTURES.map((c) => [c.cle, c.defaut]));
    const a = adresseACategoriser('2026-11-01');
    assert.equal(a.chemin, 'achatsfactures/liste');
    assert.equal(a.requete, 'tri=date&sens=desc&date_du=2026-11-01&date_au=2026-11-30&categories_faites=a_faire');
    assert.equal(a.requete, requeteDeValeurs({ ...defauts, tri: 'date', sens: 'desc', du: '2026-11-01', au: '2026-11-30', avCategories: 'a_faire' }));
  });
});
