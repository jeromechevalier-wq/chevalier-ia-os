// A1 « Accepter ce nom » (22/12/2026, décision du propriétaire de 3 h 01) : la règle du contrôle « Destinataire » qui dit QUEL nom accepter, avec QUEL avertissement, ou
// pourquoi il n'y a pas de bouton. Un test par critère du brief (« DESTINATAIRE-accepter-ce-nom-cette-adresse », partie A1), nommé par son numéro.
// Identité, noms, adresses et numéros INVENTÉS (SIREN à clé de Luhn juste).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  controleDestinataire, controleDestinataireFacture, VERSION_REGLE, RISQUES_NOM, PHRASE_ADRESSE_AUTRE_NOM, PHRASE_AUTRE_FORME, PHRASE_NOM_DECLARE,
} from '../js/modules/achatsfactures/controles.js';
import { identiteDestinataire, aliasRanges, aliasSur, ALIAS_BORNE_LECTURE } from '../js/modules/achatscommun/identite-destinataire.js';
import { ALIAS_BORNE_TECHNIQUE, verifierAlias } from '../js/modules/achatscommun/alias-saisie.js';
import { AVERTISSEMENTS_NOM, BULLES_SANS_BOUTON, BULLE_TITRE_DESTINATAIRE, LIBELLE_ACCEPTER_NOM, messageRefusNom } from '../js/modules/achatsfactures/nom-entreprise.js';
import { lireIdentiteAchats, viderCacheConfigurationMaison, DUREE_CACHE_ECRAN_MS } from '../functions/src/coeur/config.js';

const ESPACE = '900000001';
const ADR = { rue: '2 rue des essais', cp: '00000' };
const IDENT = Object.freeze({ nom: 'Exemple', noms: ['SAS Exemple'], alias: [], siren: ESPACE, siret: null, adresseMots: ['villetest'], adresses: [ADR] });
const BONNE = '2 rue des Essais 00000 Villetest';
const VILLE = 'Zone artisanale 00000 Villetest';            // reconnue par un seul mot d'adresse (la ville) : pas exactement Mon espace
const AILLEURS = '9 chemin Inconnu 99999 Ailleurs';
const NOM = 'ENTREPRISE EXEMPLE BÂTIMENT';
const ctl = (destinataire, extra = {}, identite = IDENT) => controleDestinataire({ fournisseur: { nom: 'MATERIAUX INVENTES' }, destinataire: { siren: null, siret: null, ...destinataire }, ...extra }, identite);
const acc = (c) => [c.nomAAccepter, c.avertissement, c.risques, c.sansBouton];

describe('A1 : règle du contrôle (quel nom, quel avertissement)', () => {
  test('1 [A1] orange « nom lu différent », adresse de Mon espace, aucun risque : nom à accepter SANS avertissement (un clic, comme avant)', () => {
    const c = ctl({ nom: NOM, adresse: BONNE });
    assert.deepEqual([c.etat, c.phrase], ['alerte', PHRASE_ADRESSE_AUTRE_NOM]);
    assert.deepEqual(acc(c), [NOM, null, [], undefined]);
  });
  test('2 [A1] même cas, adresse reconnue par un seul mot d\'adresse : nom à accepter AVEC l\'avertissement « adresse » (texte validé, page 3)', () => {
    const c = ctl({ nom: NOM, adresse: VILLE });
    assert.deepEqual(acc(c), [NOM, 'adresse', ['adresse'], undefined]);
    assert.equal(AVERTISSEMENTS_NOM.adresse, 'L’adresse lue n’est pas celle de Mon espace. Vérifie sur le PDF que la facture est bien pour l’entreprise. Ce nom sera accepté sur toutes les factures.');
  });
  test('3 [A1] lecture marquée : avertissement « marque » ; nom du fournisseur LU ou de la FICHE : aucun nom, raison « vendeur », dans les trois états ; le vendeur passe avant la marque', () => {
    for (const marque of [{ inversion: { fournisseur_lu: {}, destinataire_lu: {} } }, { fournisseur_ecarte: { nom: 'SAS Exemple' } }, { fournisseur_doute: 'fournisseur_nom_du_client' }]) {
      assert.deepEqual(acc(ctl({ nom: NOM, adresse: BONNE }, marque)), [NOM, 'marque', ['marque'], undefined], Object.keys(marque)[0]);
    }
    const vendeur = { fournisseur: { nom: 'Entreprise Exemple Batiment' } };
    for (const [etat, d] of [['alerte', { nom: NOM, adresse: BONNE }], ['alerte', { nom: 'SCI Exemple', adresse: BONNE }], ['anomalie', { nom: NOM, adresse: AILLEURS }]]) {
      const v = d.nom === 'SCI Exemple' ? { fournisseur: { nom: 'SCI EXEMPLE' } } : vendeur;
      const c = ctl(d, { ...v, fournisseur_doute: 'x' });
      assert.deepEqual([c.etat, c.nomAAccepter, c.sansBouton, c.nomLuDestinataire], [etat, undefined, 'vendeur', d.nom], `vendeur lu (${etat})`);
    }
    // Fournisseur de la FICHE (corrigé à la main), dans les trois états.
    for (const d of [{ nom: NOM, adresse: BONNE }, { nom: NOM, adresse: VILLE }, { nom: NOM, adresse: AILLEURS }]) {
      const x = { fournisseur: { nom: 'Lecture Autre' }, destinataire: { siren: null, siret: null, ...d } };
      const c = controleDestinataireFacture({ fournisseur: 'Entreprise Exemple Bâtiment' }, x, IDENT);
      assert.deepEqual([c.nomAAccepter, c.sansBouton, c.nomLuDestinataire], [undefined, 'vendeur', NOM], d.adresse);
      assert.equal(controleDestinataireFacture({ fournisseur: 'Autre Vendeur' }, x, IDENT).nomAAccepter, NOM, 'un autre fournisseur sur la fiche : le bouton reste');
    }
  });
  test('4 [A1] rouge « Adressée à » : avertissement « rouge » ; rouge avec inversion calculée : aucun nom, raison « inverse » ; « Autre numéro » et rouge sans nom lu : rien', () => {
    const rouge = ctl({ nom: NOM, adresse: AILLEURS });
    assert.deepEqual([rouge.etat, rouge.phrase], ['anomalie', `Adressée à « ${NOM} »`]);
    assert.deepEqual(acc(rouge), [NOM, 'rouge', ['rouge'], undefined]);
    // Inversion calculée : le « fournisseur » lu est l'entreprise elle-même (son SIREN), le « destinataire » lu est quelqu'un d'autre.
    const x = { fournisseur: { nom: 'SAS Exemple', siren: ESPACE }, destinataire: { nom: 'VENDEUR INVENTE', adresse: AILLEURS, siren: null, siret: null } };
    const inv = controleDestinataireFacture({ fournisseur: null }, x, IDENT);
    assert.match(inv.phrase, /peut-être inversés : corrige le fournisseur$/);
    assert.deepEqual([inv.nomAAccepter, inv.sansBouton, inv.nomLuDestinataire], [undefined, 'inverse', 'VENDEUR INVENTE']);
    // Inversion corrigée (la personne a mis le vendeur comme fournisseur) : le contrôle est refait sur l'entreprise, vert, rien à accepter.
    const corrige = controleDestinataireFacture({ fournisseur: 'VENDEUR INVENTE' }, x, IDENT);
    assert.deepEqual([corrige.etat, corrige.nomAAccepter, corrige.nomLuDestinataire, corrige.sansBouton], ['ok', undefined, undefined, undefined]);
    const autreNumero = ctl({ nom: NOM, adresse: BONNE, siren: '900000019' });
    assert.deepEqual([autreNumero.etat, autreNumero.nomAAccepter, autreNumero.nomLuDestinataire], ['anomalie', undefined, undefined]);
    const inconnu = ctl({ nom: null, adresse: AILLEURS });
    assert.deepEqual([inconnu.phrase, inconnu.nomAAccepter, inconnu.nomLuDestinataire], ['Adressée à « inconnu »', undefined, undefined]);
  });
  test('4 bis [A1] relecture Fable B1 : inversion calculée HORS du rouge (vendeur lu à l\'adresse exacte ou dans la même ville) : état et phrase inchangés, aucun nom, raison « inverse » ; fournisseur corrigé : « vendeur »', () => {
    for (const [adresse, avant] of [[BONNE, null], [VILLE, 'adresse']]) {
      const x = { fournisseur: { nom: 'SAS Exemple', siren: ESPACE }, destinataire: { nom: 'VENDEUR INVENTE', adresse, siren: null, siret: null } };
      const brut = controleDestinataire(x, IDENT);
      assert.deepEqual([brut.etat, brut.nomAAccepter, brut.avertissement], ['alerte', 'VENDEUR INVENTE', avant], `sans la règle de la facture, le bouton serait proposé (${adresse})`);
      const c = controleDestinataireFacture({ fournisseur: null }, x, IDENT);
      assert.deepEqual([c.etat, c.phrase, c.nomAAccepter, c.avertissement, c.sansBouton, c.nomLuDestinataire], ['alerte', brut.phrase, undefined, undefined, 'inverse', 'VENDEUR INVENTE'], adresse);
      const corrige = controleDestinataireFacture({ fournisseur: 'VENDEUR INVENTE' }, x, IDENT);
      assert.deepEqual([corrige.nomAAccepter, corrige.sansBouton], [undefined, 'vendeur'], `corrigé (${adresse})`);
    }
  });
  test('C2 [A1] relecture Fable : un nom qui change à la normalisation (pleine largeur, ligature, exposant) n\'est pas un alias sûr ; accents et casse restent permis', () => {
    for (const mauvais of ['\uFF2D\uFF21\uFF34\uFF25\uFF32\uFF29\uFF21\uFF35\uFF38 INVENTES', 'O\uFB01CE EXEMPLE', 'EXEMPLE\u00B2 BATI']) assert.equal(aliasSur(mauvais), false, mauvais);
    for (const bon of ['ENTREPRISE EXEMPLE BÂTIMENT', 'Société Exemple', 'STE EXEMPLE 04']) assert.equal(aliasSur(bon), true, bon);
    assert.equal(verifierAlias('\uFF2D\uFF21\uFF34\uFF25\uFF32\uFF29\uFF21\uFF35\uFF38 INVENTES', { liste: [] }), 'alias_caracteres');
  });
  test('5 [A1] orange « autre forme juridique » : avertissement « forme » ; une fois accepté, la même facture est verte et le nom légal reste reconnu', () => {
    const c = ctl({ nom: 'SCI Exemple', adresse: BONNE });
    assert.deepEqual([c.etat, c.phrase], ['alerte', PHRASE_AUTRE_FORME]);
    assert.deepEqual(acc(c), ['SCI Exemple', 'forme', ['forme'], undefined]);
    const apres = { ...IDENT, alias: ['SCI Exemple'] };
    assert.deepEqual([ctl({ nom: 'SCI Exemple', adresse: BONNE }, {}, apres).etat, ctl({ nom: 'SCI Exemple', adresse: BONNE }, {}, apres).phrase], ['ok', PHRASE_NOM_DECLARE]);
    assert.equal(ctl({ nom: 'SAS Exemple', adresse: BONNE }, {}, apres).etat, 'ok', 'le nom légal reste reconnu');
  });
  test('5 bis [A1] plusieurs risques : l\'avertissement est le premier de l\'ordre marque, rouge, forme, adresse ; « risques » porte la liste entière', () => {
    assert.deepEqual(RISQUES_NOM, ['marque', 'rouge', 'forme', 'adresse']);
    assert.deepEqual(acc(ctl({ nom: NOM, adresse: VILLE }, { fournisseur_doute: 'x' })), [NOM, 'marque', ['marque', 'adresse'], undefined]);
    assert.deepEqual(acc(ctl({ nom: 'SCI Exemple', adresse: VILLE })), ['SCI Exemple', 'forme', ['forme', 'adresse'], undefined]);
    assert.deepEqual(acc(ctl({ nom: 'SCI Exemple', adresse: VILLE }, { fournisseur_ecarte: { nom: 'x' } })), ['SCI Exemple', 'marque', ['marque', 'forme', 'adresse'], undefined]);
    assert.deepEqual(acc(ctl({ nom: NOM, adresse: AILLEURS }, { inversion: {} })), [NOM, 'marque', ['marque', 'rouge'], undefined]);
  });
  test('Textes de l\'écran : bouton, bulles et phrase du titre (Acquitter 2 : la bulle du titre explique les deux gestes ; ailleurs, jamais « Acquitter »)', () => {
    assert.equal(LIBELLE_ACCEPTER_NOM, 'Accepter ce nom');
    assert.equal(BULLE_TITRE_DESTINATAIRE, 'Acquitter : c’est bon pour cette facture seulement. Accepter : c’est bon pour cette facture et pour toutes les suivantes.');
    assert.doesNotMatch(JSON.stringify([BULLES_SANS_BOUTON, AVERTISSEMENTS_NOM]), /acquitt|valider la facture|accepter la facture|Traitée/i);
    assert.doesNotMatch(BULLE_TITRE_DESTINATAIRE, /valider la facture|accepter la facture|Traitée/i);
    for (const r of RISQUES_NOM) assert.match(AVERTISSEMENTS_NOM[r], /Ce nom sera accepté sur toutes les factures\.$/, r);
    assert.equal(BULLES_SANS_BOUTON.inverse, 'Pas de bouton : la lecture a sans doute échangé le fournisseur et le destinataire. Corrige le fournisseur de la facture.');
    assert.equal(BULLES_SANS_BOUTON.droits, 'Seul le titulaire de l’espace peut accepter un nom.');
  });
  test('C5 [A1] relecture Fable : action inconnue (serveur pas encore republié) = « Pas disponible pour l’instant… », jamais « Réessaie » ; droits retirés = texte des droits', () => {
    assert.equal(messageRefusNom({ codeServeur: 'action_inconnue' }), 'Pas disponible pour l’instant : recharge la page dans un instant.');
    assert.equal(messageRefusNom({ code: 'action_inconnue' }), 'Pas disponible pour l’instant : recharge la page dans un instant.');
    assert.equal(messageRefusNom({ codeServeur: 'alias_reserve' }), 'Seul le titulaire de l’espace peut accepter un nom.');
    assert.equal(messageRefusNom({ codeServeur: 'alias_vendeur' }), 'Ce nom est celui du fournisseur de la facture : impossible de l’accepter.');
  });
});

describe('A1 : tous les noms acceptés sont lus (correctif des 10 noms)', () => {
  test('14 [A1] 12 noms acceptés dont une entrée mal formée en 3e place : une facture adressée au 12e nom est VERTE (contrôle ET identiteDestinataire) ; bornes', () => {
    const alias = Array.from({ length: 12 }, (_, i) => `Exemple Nom ${String.fromCharCode(65 + i)}${String.fromCharCode(65 + i)}`);
    alias[2] = 'Ωmega ✗';   // mal formée : ignorée, ne prend plus la place d'un vrai nom
    const fiche = { siren: ESPACE, raison_sociale: 'SAS Exemple', adresse_ligne1: '2 rue des Essais', code_postal: '00000' };
    const ancien = { alias, noms: Array.from({ length: 14 }, (_, i) => `Ancien ${i}`), adresse_mots: Array.from({ length: 14 }, (_, i) => `mot${i}`) };
    const identite = identiteDestinataire(fiche, ancien);
    assert.equal(identite.alias.length, 11);
    assert.ok(identite.alias.includes(alias[11]));
    const c = controleDestinataire({ destinataire: { nom: alias[11], adresse: AILLEURS, siren: null, siret: null } }, identite);
    assert.deepEqual([c.etat, c.phrase], ['ok', PHRASE_NOM_DECLARE]);
    assert.equal(ALIAS_BORNE_LECTURE, ALIAS_BORNE_TECHNIQUE, 'la borne de lecture est celle de la porte');
    assert.equal(aliasRanges(Array.from({ length: 600 }, (_, i) => `Exemple ${i} abc`)).length, ALIAS_BORNE_LECTURE);
    assert.equal(identite.noms.length, 11, 'noms : raison sociale + 10 au plus (inchangé)');
    assert.equal(identite.adresseMots.length, 10, 'adresse_mots : 10 au plus (inchangé)');
  });
  test('15 bis [A1] VERSION_REGLE vaut 18 (2 : doublon des gros fournisseurs ; 3 : le correctif des 10 noms peut changer des pastilles ; 4 : Contrôles 1 ; 5 : FOU1 ; 6 : agence du fournisseur obligatoire ; 7 : AG1a, SIRET à la clé fausse ; 8 : points acquittés ; 9 : DBL1, rejetée jamais comparée ; 10 : AG-C, dépôt dans une autre ville ; 12 : mots des totaux et des lignes ; 14 : saisie sans PDF ; 15 : nom écrit autrement ; 16 : SIREN déjà connu ; 17 : reconnu au seul nom ; 18 : IBAN acquitté jamais appris)', () => {
    assert.equal(VERSION_REGLE, 18);
  });
});

describe('A1 : l\'assistant voit la facture verte (cache de 60 s)', () => {
  test('15 [A1] après une acceptation, l\'identité lue par l\'assistant voit le nom au plus tard 60 s après, jamais avant l\'expiration du cache, toujours après', async () => {
    viderCacheConfigurationMaison();
    const docs = { identite: { siren: ESPACE, raison_sociale: 'SAS Exemple', adresse_ligne1: '2 rue des Essais', code_postal: '00000' }, ecran: { identite_destinataire: { alias: [] } } };
    const donnees = { document: async (_c, id) => structuredClone(docs[id] ?? null) };
    let t = Date.UTC(2026, 11, 22, 3, 0, 0);
    const maintenant = () => t;
    const x = { destinataire: { nom: NOM, adresse: BONNE, siren: null, siret: null } };
    const etat = async () => { const { fiche, ancien } = await lireIdentiteAchats(donnees, { maintenant }); return controleDestinataire(x, identiteDestinataire(fiche, ancien)).etat; };
    assert.equal(await etat(), 'alerte');
    docs.ecran.identite_destinataire.alias.push(NOM);   // le nom vient d'être accepté à l'écran
    t += 30_000;
    assert.equal(await etat(), 'alerte', 'pendant le cache : pas encore vert (au pire)');
    t += DUREE_CACHE_ECRAN_MS - 30_000 + 1;
    assert.equal(await etat(), 'ok', 'après 60 s : vert, toujours');
    assert.equal(DUREE_CACHE_ECRAN_MS, 60_000);
    viderCacheConfigurationMaison();
  });
});
