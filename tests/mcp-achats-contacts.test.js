// 078 (fiche fournisseur, N1, 11/12/2026) : les contacts d'un fournisseur par l'assistant (lister, ajouter, modifier, retirer).
// Faux `pg` en mémoire (tests/_achats-essai.js), données inventées en exemple.test. Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  OUTILS_ACHATS, PROFILS_LECTURE_ACHATS, PROFILS_ECRITURE_ACHATS, lister_agences_achat,
  lister_contacts_fournisseur_achat, ajouter_contact_fournisseur_achat, modifier_contact_fournisseur_achat, retirer_contact_fournisseur_achat,
} from '../functions/src/mcp/outils/achats.js';
import { MESSAGE_AUCUN_CONTACT, MESSAGE_CONTACT_RIEN_A_MODIFIER } from '../functions/src/base/assistant-achats.js';
import { MESSAGE_CONTACTS_PAS_INSTALLES } from '../functions/src/base/achats-base.js';
import { service, fausseBase, donneesDeBase, FONCTIONS, EMAIL, INTRUS, FO1, id } from './_achats-essai.js';

const C1 = id(601);
const C2 = id(602);
const VUE = { v_contacts_fournisseur: ['id', 'fournisseur_id', 'nom', 'telephone', 'email', 'principal', 'cree_le'] };
const fonction = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONCTIONS_078 = [...FONCTIONS,
  fonction('ajouter_contact_fournisseur', ['p_fournisseur_id', 'p_nom', 'p_telephone', 'p_email', 'p_principal', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'text', 'boolean', 'text', 'uuid']),
  fonction('modifier_contact_fournisseur', ['p_id', 'p_champs', 'p_qui', 'p_qui_id'], ['uuid', 'jsonb', 'text', 'uuid']),
  fonction('retirer_contact_fournisseur', ['p_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid']),
  fonction('remettre_contact_fournisseur', ['p_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'uuid']),
];
function donnees() {
  const d = donneesDeBase();
  d.v_contacts_fournisseur = [
    { id: C1, fournisseur_id: FO1, nom: 'Contact Essai', telephone: '04 00 00 00 01', email: 'contact@exemple.test', principal: true, cree_le: '2026-12-01T10:00:00Z' },
    { id: C2, fournisseur_id: FO1, nom: null, telephone: '04 00 00 00 02', email: null, principal: false, cree_le: '2026-12-02T10:00:00Z' },
  ];
  return d;
}
const contexte = (s, args, acteur = 'claude-ai-essai') => ({ email: EMAIL, args, acteur, achats: () => s });

describe('078 (N1) : les contacts d’un fournisseur par l’assistant', () => {
  test('N1-15 les 4 outils sont à la fin de la liste (avant les 2 de 079), profils de lecture et d’écriture, schémas stricts, aucun nom ni numéro réel dans les descriptions', () => {
    const nouveaux = [lister_contacts_fournisseur_achat, ajouter_contact_fournisseur_achat, modifier_contact_fournisseur_achat, retirer_contact_fournisseur_achat];
    assert.deepEqual(OUTILS_ACHATS.slice(-6, -2), nouveaux); // 079 (N2) : les 2 outils de l'appel viennent après
    assert.deepEqual(lister_contacts_fournisseur_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    for (const o of nouveaux.slice(1)) assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS], o.nom);
    for (const o of nouveaux) {
      assert.equal(o.stricte, true, o.nom);
      assert.equal(z.strictObject(o.schema).safeParse({ email: 'pirate@exemple.test', fournisseurId: FO1, contactId: C1 }).success, false, `${o.nom} : pas de « qui » dans la demande`);
      assert.ok(!/\b0[1-9](?:[ .]?\d{2}){4}\b/.test(o.description), `${o.nom} : aucun numéro de téléphone`);
    }
    assert.ok(/lister_contacts_fournisseur_achat/.test(lister_agences_achat.description), 'lister_agences_achat dit où trouver les contacts');
    assert.equal(z.object(modifier_contact_fournisseur_achat.schema).safeParse({ contactId: C1, principal: false }).success, false, 'on ne retire pas le principal');
    assert.equal(z.object(ajouter_contact_fournisseur_achat.schema).safeParse({ fournisseurId: FO1, nom: 'x'.repeat(201) }).success, false);
  });

  test('N1-15 lister rend les contacts du fournisseur, principal d’abord ; aucun contact : liste vide et message ; base sans 078 : « pas encore installés »', async () => {
    const e = service({ base: fausseBase({ donnees: donnees(), colonnesEnPlus: VUE, fonctions: FONCTIONS_078 }) });
    const r = await lister_contacts_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1 }));
    assert.deepEqual(r.contacts.map((c) => [c.contactId, c.principal]), [[C1, true], [C2, false]]);
    assert.deepEqual(r.contacts[1], { contactId: C2, fournisseurId: FO1, nom: null, telephone: '04 00 00 00 02', email: null, principal: false });
    assert.ok(r.avertissement);
    assert.ok(e.base.tablesLues().includes('v_contacts_fournisseur') && !e.base.tablesLues().includes('contacts_fournisseur'));
    const vide = await lister_contacts_fournisseur_achat.executer(contexte(e.s, { fournisseurId: id(399) }));
    assert.deepEqual([vide.contacts, vide.message], [[], MESSAGE_AUCUN_CONTACT]);
    const sans = service({ base: fausseBase({ donnees: donnees() }) });
    const r2 = await lister_contacts_fournisseur_achat.executer(contexte(sans.s, { fournisseurId: FO1 }));
    assert.deepEqual([r2.contacts, r2.message], [[], MESSAGE_CONTACTS_PAS_INSTALLES]);
  });

  test('N1-15 ajouter, modifier, retirer : les portes de la base avec qui = l’e-mail vérifié et la voie de l’assistant ; base sans 078 : « pas encore installés »', async () => {
    const appels = [];
    const panne = (sql, valeurs) => {
      const m = sql.match(/public\."(ajouter_contact_fournisseur|modifier_contact_fournisseur|retirer_contact_fournisseur)"/);
      if (!m) return null;
      appels.push([m[1], valeurs]);
      return { rows: [{ valeur: C1 }] };
    };
    const e = service({ base: fausseBase({ donnees: donnees(), colonnesEnPlus: VUE, fonctions: FONCTIONS_078, panne }) });
    const a = await ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, nom: 'Nouveau Contact', email: 'nouveau@exemple.test' }));
    assert.deepEqual(a, { ok: true, contactId: C1 });
    await modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C2, telephone: null, principal: true }));
    await retirer_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C2 }));
    assert.deepEqual(appels.map(([n]) => n), ['ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur']);
    assert.deepEqual(appels[0][1], [FO1, 'Nouveau Contact', null, 'nouveau@exemple.test', false, EMAIL]);
    assert.equal(appels[1][1][0], C2);
    assert.deepEqual(JSON.parse(appels[1][1][1]), { telephone: null, principal: true });
    assert.deepEqual(appels[2][1], [C2, EMAIL]);
    assert.ok(e.base.journal.some((j) => (j.valeurs ?? []).includes('assistant:claude')), 'par où = l’assistant');
    await assert.rejects(modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C2 })), (err) => err.code === 'rien_a_modifier' && err.message === MESSAGE_CONTACT_RIEN_A_MODIFIER);
    assert.equal(appels.length, 3, 'rien d’autre n’a été appelé');
    const sans = service({ base: fausseBase({ donnees: donnees() }) });
    await assert.rejects(ajouter_contact_fournisseur_achat.executer(contexte(sans.s, { fournisseurId: FO1, nom: 'X' })),
      (err) => err.code === 'pas_installe' && err.message === MESSAGE_CONTACTS_PAS_INSTALLES);
  });

  test('N1-15 (relecture M3) un compte que la maison n’autorise pas : acces_refuse pour les 3 écritures (et la lecture), sans ouvrir la base', async () => {
    const e = service({ base: fausseBase({ donnees: donnees(), colonnesEnPlus: VUE, fonctions: FONCTIONS_078 }), comptes: [EMAIL] });
    const intrus = (args) => ({ email: INTRUS, args, acteur: 'claude-ai-essai', achats: () => e.s });
    for (const [o, args] of [[ajouter_contact_fournisseur_achat, { fournisseurId: FO1, nom: 'X' }], [modifier_contact_fournisseur_achat, { contactId: C1, nom: 'X' }],
      [retirer_contact_fournisseur_achat, { contactId: C1 }], [lister_contacts_fournisseur_achat, { fournisseurId: FO1 }]]) {
      await assert.rejects(o.executer(intrus(args)), (err) => err.code === 'acces_refuse', o.nom);
    }
    assert.equal(e.ouvertures.n, 0, 'la base n’a jamais été ouverte');
  });
});
