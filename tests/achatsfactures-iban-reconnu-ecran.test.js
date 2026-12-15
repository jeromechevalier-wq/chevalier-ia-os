// A2-3 (15/12/2026) : « IBAN reconnu : L'ÉCRAN », la partie sans navigateur. La lecture dit si la vue est LISIBLE (sans elle, aucun bouton), le « par … » est le même partout,
// les phrases de refus sont celles du brief, et l'IBAN n'est jamais écrit en entier. Tout est inventé (SIREN, IBAN, adresses en exemple.fr).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lireIbansReconnusEtat } from '../js/modules/achatsfactures/donnees.js';
import { parQui, prenomDe } from '../js/modules/achatscommun/qui-quand.js';
import { estAdresseCourriel, afficherIbanMasque, messageRefusIban, ERREUR_PAR_DEFAUT, MESSAGES_REFUS } from '../js/modules/achatsfactures/iban-reconnu.js';

const S = '500000005';
const IBAN = 'FR7630006000011234567890189';
const ligne = { id: '00000000-0000-4000-8000-000000000001', fournisseur_siren: S, fournisseur_tva_ue: null, iban_normalise: IBAN, facture_id: 'f1', cree_le: '2026-12-15T10:30:00Z', cree_par: 'test@exemple.fr', par_ou: 'ecran' };
function client({ lignes = [ligne], statut = 'acceptee', tronque = false, panne = false, panneOrigines = false, supabase = false } = {}) {
  return {
    estSupabase: () => supabase,
    async lire(table) {
      if (panne) throw new Error('lecture');
      if (table === 'v_ibans_reconnus') return { lignes, tronque, message: '' };
      if (table === 'factures') { if (panneOrigines) throw new Error('lecture'); return { lignes: lignes.map((l) => ({ id: l.facture_id, statut })), tronque: false, message: '' }; }
      return { lignes: [], tronque: false, message: '' };
    },
  };
}

describe('A23.10 lireIbansReconnusEtat : « lisible » décide du bouton', () => {
  test('vue lue : la liste et lisible vrai', async () => {
    const r = await lireIbansReconnusEtat(client(), { siren: S });
    assert.equal(r.lisible, true);
    assert.equal(r.liste.length, 1);
  });
  test('vue lue, aucune reconnaissance : liste vide MAIS lisible vrai (le bouton peut s’afficher)', async () => {
    assert.deepEqual(await lireIbansReconnusEtat(client({ lignes: [] }), { siren: S }), { liste: [], lisible: true });
  });
  test('base Supabase, panne, lecture coupée ou statuts d’origine illisibles : lisible faux (aucun bouton)', async () => {
    for (const c of [client({ supabase: true }), client({ panne: true }), client({ tronque: true }), client({ panneOrigines: true })]) {
      const r = await lireIbansReconnusEtat(c, { siren: S });
      assert.equal(r.lisible, false);
      assert.deepEqual(r.liste, []);
    }
  });
  test('sans clé de fournisseur : rien à lire (aucune lecture)', async () => {
    assert.deepEqual(await lireIbansReconnusEtat(client(), null), { liste: [], lisible: true });
  });
});

describe('A23.2 le « par … » : le même mot que les autres écrans (parQui)', () => {
  test('toi, ou le début de l’adresse', () => {
    assert.equal(parQui('Test@Exemple.fr', 'test@exemple.fr'), 'par toi');
    assert.equal(parQui('autre.nom@exemple.fr', 'test@exemple.fr'), `par ${prenomDe('autre.nom@exemple.fr')}`);
  });
  test('estAdresseCourriel : une valeur qui n’est pas une adresse donne « – ⓘ » (jamais un nom inventé)', () => {
    assert.equal(estAdresseCourriel('test@exemple.fr'), true);
    for (const v of [null, '', 'inconnu', 'n8n']) assert.equal(estAdresseCourriel(v), false);
  });
});

describe('A23.1 et A23.6 mise en forme et refus', () => {
  test('l’IBAN masqué du contrôle prend la forme du dessin ; une valeur absente donne null (la case montre « – ⓘ »)', () => {
    assert.equal(afficherIbanMasque('FR76 •••• 0189'), 'FR76 •••• •••• •••• 0189');
    assert.equal(afficherIbanMasque('—'), null);
    assert.equal(afficherIbanMasque('FR7630006000011234567890189'), null); // jamais une valeur non masquée telle quelle
    assert.equal(afficherIbanMasque(undefined), null);
  });
  test('les codes de refus de la porte ont leur phrase ; tout le reste : la phrase par défaut', () => {
    for (const code of ['iban_non_reconnaissable', 'fournisseur_non_identifie', 'facture_refusee', 'facture_de_test']) assert.equal(messageRefusIban({ code }), MESSAGES_REFUS[code]);
    assert.equal(messageRefusIban({ code: 'reseau' }), ERREUR_PAR_DEFAUT);
    assert.equal(messageRefusIban(new Error('x')), 'Impossible d’enregistrer. Réessaie.');
    assert.equal(messageRefusIban(undefined), ERREUR_PAR_DEFAUT);
  });
});
