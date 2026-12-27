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

// ———————————————————————————————————————————————— 234 (E5a, 27/12/2026) : un contact peut être lié à une agence du fournisseur (critère 34a côté assistant)
describe('234 (E5a) : l’agence d’un contact par l’assistant', () => {
  const AG = id(701);
  const VUE_AGENCE = { ...VUE, v_contacts_fournisseur_agence: [...VUE.v_contacts_fournisseur, 'etablissement_id', 'agence_nom', 'agence_ville', 'agence_active'] };
  const FONCTIONS_234 = [...FONCTIONS_078,
    fonction('ajouter_contact_fournisseur_agence', ['p_fournisseur_id', 'p_nom', 'p_telephone', 'p_email', 'p_principal', 'p_etablissement_id', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'text', 'boolean', 'uuid', 'text', 'uuid']),
  ];
  const PHRASE_PAS_INSTALLEE = 'L’agence d’un contact n’est pas encore installée dans la base de cette maison : enregistre le contact sans agence.';
  function donneesAvecAgence() {
    const d = donnees();
    d.v_contacts_fournisseur_agence = [
      { ...d.v_contacts_fournisseur[0], etablissement_id: AG, agence_nom: 'Agence Essai', agence_ville: 'Ville Essai', agence_active: true },
      { ...d.v_contacts_fournisseur[1], etablissement_id: null, agence_nom: null, agence_ville: null, agence_active: null },
      { id: id(603), fournisseur_id: FO1, nom: 'Contact Ancienne Agence', telephone: null, email: null, principal: false, cree_le: '2026-12-03T10:00:00Z',
        etablissement_id: id(702), agence_nom: 'Agence Fermée', agence_ville: null, agence_active: false },
    ];
    return d;
  }
  const appelsDe = (appels) => (sql, valeurs) => {
    const m = sql.match(/public\."(ajouter_contact_fournisseur_agence|ajouter_contact_fournisseur|modifier_contact_fournisseur)"/);
    if (!m) return null;
    appels.push([m[1], valeurs]);
    return { rows: [{ valeur: C1 }] };
  };

  test('E5a-A1 les schémas acceptent agenceId (un identifiant ; null pour retirer à la modification), restent stricts, et les descriptions disent la règle en français simple', () => {
    for (const o of [ajouter_contact_fournisseur_achat, modifier_contact_fournisseur_achat]) {
      const s = z.strictObject(o.schema);
      const cle = o === ajouter_contact_fournisseur_achat ? { fournisseurId: FO1, nom: 'X' } : { contactId: C1 };
      assert.equal(s.safeParse({ ...cle, agenceId: AG }).success, true, `${o.nom} : un identifiant`);
      assert.equal(s.safeParse({ ...cle, agenceId: null }).success, true, `${o.nom} : null`);
      assert.equal(s.safeParse(cle).success, true, `${o.nom} : agenceId facultatif`);
      assert.equal(s.safeParse({ ...cle, agenceId: 'pas-un-uuid' }).success, false, `${o.nom} : pas un identifiant`);
      assert.equal(s.safeParse({ ...cle, agenceId: 12 }).success, false, `${o.nom} : un nombre`);
      assert.equal(s.safeParse({ ...cle, etablissement_id: AG }).success, false, `${o.nom} : le nom de la base n’est pas une clé de l’outil`);
      assert.ok(/agenceId/.test(o.description) && /agence de CE fournisseur/.test(o.description) && /lister_agences_achat/.test(o.description), `${o.nom} : la règle est dite`);
      assert.ok(!/etablissement|uuid|migration|234/.test(o.description), `${o.nom} : aucun mot technique`);
    }
    assert.ok(/agence = \{ agenceId, nom, ville, active \}/.test(lister_contacts_fournisseur_achat.description), 'lister dit ce qu’il rend');
    assert.equal(z.strictObject(lister_contacts_fournisseur_achat.schema).safeParse({ fournisseurId: FO1, agenceId: AG }).success, false, 'lister ne change pas de demande');
    assert.ok(/null pour retirer/.test(modifier_contact_fournisseur_achat.description));
  });

  test('E5a-A2 lister, base avec 234 : la vue neuve, mêmes contacts et même ordre, chacun avec son agence (ou null) ; base sans 234 : la vue de 078, sans la clé agence', async () => {
    const e = service({ base: fausseBase({ donnees: donneesAvecAgence(), colonnesEnPlus: VUE_AGENCE, fonctions: FONCTIONS_234 }) });
    const r = await lister_contacts_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1 }));
    assert.deepEqual(r.contacts.map((c) => c.contactId).sort(), [C1, C2, id(603)].sort(), 'les trois contacts du fournisseur');
    assert.deepEqual(r.contacts.find((c) => c.contactId === C1),
      { contactId: C1, fournisseurId: FO1, nom: 'Contact Essai', telephone: '04 00 00 00 01', email: 'contact@exemple.test', principal: true, agence: { agenceId: AG, nom: 'Agence Essai', ville: 'Ville Essai', active: true } });
    assert.equal(r.contacts[0].contactId, C1, 'le principal d’abord');
    assert.deepEqual(r.contacts.find((c) => c.contactId === C2).agence, null, 'sans agence : null (contact du fournisseur seul)');
    assert.deepEqual(r.contacts.find((c) => c.contactId === id(603)).agence, { agenceId: id(702), nom: 'Agence Fermée', ville: null, active: false }, 'agence désactivée : gardée en lecture, active = faux');
    assert.ok(e.base.tablesLues().includes('v_contacts_fournisseur_agence') && !e.base.tablesLues().includes('v_contacts_fournisseur') && !e.base.tablesLues().includes('contacts_fournisseur'));
    const vide = await lister_contacts_fournisseur_achat.executer(contexte(e.s, { fournisseurId: id(399) }));
    assert.deepEqual([vide.contacts, vide.message], [[], MESSAGE_AUCUN_CONTACT]);
    // Base sans 234 : la réponse d'avant, mot pour mot (aucune clé `agence`).
    const avant = service({ base: fausseBase({ donnees: donnees(), colonnesEnPlus: VUE, fonctions: FONCTIONS_078 }) });
    const r2 = await lister_contacts_fournisseur_achat.executer(contexte(avant.s, { fournisseurId: FO1 }));
    assert.deepEqual(r2.contacts[1], { contactId: C2, fournisseurId: FO1, nom: null, telephone: '04 00 00 00 02', email: null, principal: false });
    assert.ok(r2.contacts.every((c) => !('agence' in c)));
    assert.ok(avant.base.tablesLues().includes('v_contacts_fournisseur') && !avant.base.tablesLues().includes('v_contacts_fournisseur_agence'));
  });

  test('E5a-A3 ajouter et modifier avec agenceId : la même porte que l’écran (etablissement_id), qui = l’e-mail vérifié, voie de l’assistant ; null retire ; absent ne touche pas', async () => {
    const appels = [];
    const e = service({ base: fausseBase({ donnees: donneesAvecAgence(), colonnesEnPlus: VUE_AGENCE, fonctions: FONCTIONS_234, panne: appelsDe(appels) }) });
    const a = await ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, email: 'achats@exemple.test', agenceId: AG }));
    assert.deepEqual(a, { ok: true, contactId: C1 });
    await ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, nom: 'Sans Agence', agenceId: null }));
    await modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C2, agenceId: AG }));
    await modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C1, agenceId: null }));
    await modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C1, nom: 'Renommé' }));
    assert.deepEqual(appels.map(([n]) => n), ['ajouter_contact_fournisseur_agence', 'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'modifier_contact_fournisseur', 'modifier_contact_fournisseur']);
    assert.deepEqual(appels[0][1], [FO1, null, null, 'achats@exemple.test', false, AG, EMAIL]);
    assert.deepEqual(appels[1][1], [FO1, 'Sans Agence', null, null, false, EMAIL], 'agenceId null à l’ajout : sans agence, la fonction de 078');
    assert.deepEqual(JSON.parse(appels[2][1][1]), { etablissement_id: AG });
    assert.deepEqual(JSON.parse(appels[3][1][1]), { etablissement_id: null }, 'null : l’agence est retirée');
    assert.deepEqual(JSON.parse(appels[4][1][1]), { nom: 'Renommé' }, 'absent : on n’y touche pas');
    assert.ok(e.base.journal.some((j) => (j.valeurs ?? []).includes('assistant:claude')), 'par où = l’assistant');
    await assert.rejects(modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C2 })), (err) => err.code === 'rien_a_modifier' && err.message === MESSAGE_CONTACT_RIEN_A_MODIFIER);
    assert.ok(/l’agence/.test(MESSAGE_CONTACT_RIEN_A_MODIFIER));
    assert.equal(appels.length, 5);
  });

  test('E5a-A4 base sans 234 : une agence demandée est refusée avec une phrase (jamais ignorée en silence), rien n’est appelé ; sans agence, comme avant', async () => {
    const appels = [];
    const e = service({ base: fausseBase({ donnees: donnees(), colonnesEnPlus: VUE, fonctions: FONCTIONS_078, panne: appelsDe(appels) }) });
    await assert.rejects(ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, nom: 'X', agenceId: AG })),
      (err) => err.code === 'pas_installe' && err.message === PHRASE_PAS_INSTALLEE);
    await assert.rejects(modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C1, agenceId: null })),
      (err) => err.code === 'pas_installe' && err.message === PHRASE_PAS_INSTALLEE);
    assert.equal(appels.length, 0, 'aucune fonction des contacts appelée');
    assert.deepEqual(await ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, nom: 'X' })), { ok: true, contactId: C1 });
    assert.deepEqual(appels.map(([n]) => n), ['ajouter_contact_fournisseur']);
  });

  test('E5a-A5 (34a) un refus de la base (agence d’un autre fournisseur, désactivée, introuvable) arrive à l’assistant avec sa phrase', async () => {
    for (const [code, phrase] of [['agence_autre_fournisseur', 'Cette agence n’est pas une agence de ce fournisseur.'], ['agence_desactivee', 'Cette agence est désactivée : choisis-en une autre.'],
      ['agence_introuvable', 'Cette agence n’existe pas (ou plus) : recharge la page.']]) {
      const panne = (sql) => { if (/"(ajouter_contact_fournisseur_agence|modifier_contact_fournisseur)"/.test(sql)) throw Object.assign(new Error('texte interne'), { code: 'P0001', detail: code }); return null; };
      const e = service({ base: fausseBase({ donnees: donneesAvecAgence(), colonnesEnPlus: VUE_AGENCE, fonctions: FONCTIONS_234, panne }) });
      await assert.rejects(ajouter_contact_fournisseur_achat.executer(contexte(e.s, { fournisseurId: FO1, nom: 'X', agenceId: AG })), (err) => err.code === code && err.message === phrase, code);
      await assert.rejects(modifier_contact_fournisseur_achat.executer(contexte(e.s, { contactId: C1, agenceId: AG })), (err) => err.code === code && err.message === phrase, code);
    }
  });
});
