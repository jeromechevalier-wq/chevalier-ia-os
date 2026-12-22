// B3 (22/12/2026) : le contact du fournisseur lu sur la facture, partie pure (états, « déjà connu », corps de la porte, nature d'un échec). Sans navigateur. Contacts d'exemple inventés.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { etatContact, contactDejaConnu, corpsAjoutContact, natureEchec, explicationContact, phraseRefus, TEXTES_CONTACT_LU } from '../js/modules/achatsfactures/contact-lu.js';

const LU = Object.freeze({ nom: 'Contact exemple', fonction: 'chargé de clientèle', telephone: '04 00 00 00 00', email: 'contact@exemple.test' });

describe('K4.1 contact-lu.js', () => {
  test('K4.1a trois états : lu, pas écrit (clé à null), pas cherché (clé absente) ; aucune supposition', () => {
    assert.deepEqual(etatContact({ contact_fournisseur: LU }), { etat: 'lu', contact: LU });
    assert.deepEqual(etatContact({ contact_fournisseur: null }), { etat: 'pas_ecrit', contact: null });
    assert.deepEqual(etatContact({ contact_fournisseur: { nom: ' ', telephone: null } }), { etat: 'pas_ecrit', contact: null });
    assert.deepEqual(etatContact({ numero: 'A1' }), { etat: 'pas_cherche', contact: null });
    assert.deepEqual(etatContact(null), { etat: 'pas_cherche', contact: null });
    assert.deepEqual(etatContact({ contact_fournisseur: { fonction: 'commercial' } }), { etat: 'pas_ecrit', contact: null }, 'R3 : une fonction seule n\'est pas un contact');
    assert.equal(explicationContact('pas_ecrit'), 'Pas de contact écrit sur cette facture.');
    assert.equal(explicationContact('pas_cherche'), 'Le contact n’a pas été cherché sur cette facture.');
    assert.equal(explicationContact('lu'), null);
  });
  test('K4.1b déjà connu : même e-mail sans la casse, OU mêmes chiffres de téléphone ; jamais « à peu près »', () => {
    assert.equal(contactDejaConnu(LU, [{ nom: 'Autre', email: 'CONTACT@Exemple.test', telephone: null }]), true);
    assert.equal(contactDejaConnu(LU, [{ nom: 'Autre', email: null, telephone: '04.00.00.00.00' }]), true);
    assert.equal(contactDejaConnu(LU, [{ nom: 'Contact exemple', email: 'autre@exemple.test', telephone: '04 00 00 00 01' }]), false, 'même nom mais autre e-mail et autre téléphone : pas le même');
    assert.equal(contactDejaConnu(LU, [{ nom: null, email: 'contact@exemple.tes', telephone: null }]), false);
    assert.equal(contactDejaConnu(LU, []), false);
    assert.equal(contactDejaConnu(LU, null), false);
  });
  test('K4.1c seul un nom lu : un contact qui porte exactement ce nom (majuscules, accents et espaces ignorés)', () => {
    const nom = { nom: 'Contact Exemplé' };
    assert.equal(contactDejaConnu(nom, [{ nom: 'CONTACT  EXEMPLE', email: 'x@exemple.test' }]), true);
    assert.equal(contactDejaConnu(nom, [{ nom: 'Contact Exemple Bis' }]), false);
    assert.equal(contactDejaConnu(nom, [{ nom: 'Contact' }]), false);
  });
  test('K4.1d corps de la porte : les valeurs LUES, ni fonction ni principal', () => {
    assert.deepEqual(corpsAjoutContact('fo1', LU), { fournisseur_id: 'fo1', nom: 'Contact exemple', telephone: '04 00 00 00 00', email: 'contact@exemple.test' });
    assert.deepEqual(corpsAjoutContact('fo1', { nom: 'Contact exemple' }), { fournisseur_id: 'fo1', nom: 'Contact exemple', telephone: null, email: null });
  });
  test('K4.1e un échec : doublon (on relit), refus de la porte (sa phrase), sinon panne (« Réessayer »)', () => {
    assert.equal(natureEchec({ code: 'contact_en_double' }), 'doublon');
    for (const code of ['telephone_invalide', 'email_invalide', 'trop_de_contacts', 'texte_trop_long', 'pas_installe']) assert.equal(natureEchec({ code }), 'refus', code);
    for (const code of ['reseau', 'refus', 'reconnexion', 'reponse_inattendue', null]) assert.equal(natureEchec({ code }), 'panne', String(code));
    assert.equal(natureEchec(null), 'panne');
  });
  test('K4.1f textes fixes du dessin, sans prénom', () => {
    assert.equal(TEXTES_CONTACT_LU.bouton, '+ Ajouter aux contacts du fournisseur');
    assert.equal(TEXTES_CONTACT_LU.deja, '✓ Déjà dans les contacts du fournisseur');
    assert.equal(TEXTES_CONTACT_LU.panne, '✕ Le contact n’a pas pu être ajouté. Rien n’est perdu : réessaie.');
    assert.equal(TEXTES_CONTACT_LU.titre, 'Contact du fournisseur (lu sur la facture)');
  });

  test('K4.1g refus d\'une valeur imprimée (téléphone, e-mail, nom trop long) : la phrase de la porte dit aussi quoi faire ; les autres refus restent tels quels', () => {
    assert.equal(phraseRefus({ code: 'telephone_invalide', message: 'Ce numéro de téléphone n’est pas valide.' }), 'Ce numéro de téléphone n’est pas valide. Ajoute-le à la main dans les Négociations du fournisseur.');
    assert.equal(phraseRefus({ code: 'trop_de_contacts', message: 'Ce fournisseur a déjà 10 contacts.' }), 'Ce fournisseur a déjà 10 contacts.');
  });
});
