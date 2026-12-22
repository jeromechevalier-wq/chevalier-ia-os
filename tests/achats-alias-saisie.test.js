// PR AL (15/12/2026) : la règle de SAISIE des « autres noms » du client (js/modules/achatscommun/alias-saisie.js), la même à l'écran et dans la porte, et la mémoire de l'écran
// après une écriture (remplacerAliasEcran, AL.13). Aucun réseau. Noms INVENTÉS (« STE EXEMPLE 04 », « MATÉRIAUX DU SUD »…). Chaque test commence par le numéro du critère du brief AL.
import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifierAlias, doublonDe, texteAlias, nomRange, sirenLisible, TEXTES_ALIAS, ALIAS_LONGUEUR_MAX } from '../js/modules/achatscommun/alias-saisie.js';
import * as SAISIE from '../js/modules/achatscommun/alias-saisie.js';
import { aliasSur, aliasRanges } from '../js/modules/achatscommun/identite-destinataire.js';
import { chargerIdentiteEspace } from '../js/modules/achatscommun/identite-espace.js';
import { controleDestinataire } from '../js/modules/achatsfactures/controles.js';
import { remplirComptesMaison, viderComptesMaison, identiteEcranBrut, remplacerAliasEcran } from '../js/os/comptes-maison.js';

const LISTE = ['STE EXEMPLE 04', 'EXEMPLE MANOSQUE'];
const FOURNISSEURS = ['MATERIAUX DU SUD SAS', '', 'SARL', 'Négoce Exemple'];

describe('AL.6 les quatre erreurs, dans l\'ordre E, B, D, C ; textes exacts', () => {
  test('AL.6 B trop court : « S4 », et « SARL » seul (une forme juridique seule)', () => {
    assert.equal(verifierAlias('S4', { liste: LISTE }), 'alias_trop_court');
    assert.equal(verifierAlias('SARL', { liste: LISTE }), 'alias_trop_court');
    assert.equal(verifierAlias('S.A.R.L.', { liste: LISTE }), 'alias_trop_court');
    assert.equal(verifierAlias('AB', { liste: [] }), 'alias_trop_court');
    assert.equal(TEXTES_ALIAS.alias_trop_court, '⚠ Au moins 3 lettres ou chiffres, dont 2 lettres.');
  });
  test('AL.6 E caractères refusés : « EXEMPLE + FILS », « & », lettres grecques ; E passe avant B', () => {
    for (const s of ['EXEMPLE + FILS', 'A & B Exemple', 'Ωmega Sud', '+']) assert.equal(verifierAlias(s, { liste: LISTE }), 'alias_caracteres', s);
    assert.equal(TEXTES_ALIAS.alias_caracteres, '⚠ Lettres, chiffres, espaces et ponctuation simple seulement (pas de « + », « & », lettres grecques…).');
  });
  test('AL.6 D déjà dans la liste : « Ste-Exemple 04 » cite le nom tel qu\'il est écrit dans la liste ; « SARL EXEMPLE 04 » et « EXEMPLE 04 » ne sont pas des doublons', () => {
    assert.equal(verifierAlias('Ste-Exemple 04', { liste: LISTE }), 'alias_deja');
    assert.equal(doublonDe('Ste-Exemple 04', { liste: LISTE }), 'STE EXEMPLE 04');
    assert.equal(texteAlias('alias_deja', 'STE EXEMPLE 04'), '⚠ Ce nom est déjà dans la liste (« STE EXEMPLE 04 »).');
    assert.equal(verifierAlias('SARL EXEMPLE 04', { liste: ['EXEMPLE 04'] }), null);
    assert.equal(verifierAlias('EXEMPLE 04', { liste: ['SARL EXEMPLE 04'] }), null);
    assert.equal(verifierAlias('STE EXEMPLE 04', { liste: ['EXEMPLE 04'] }), null, '« STE » n\'est pas une forme juridique : deux noms différents');
  });
  test('AL.6 C nom d\'un fournisseur (serveur seulement) : forme ignorée ; un fournisseur au nom essentiel vide est ignoré', () => {
    assert.equal(verifierAlias('MATÉRIAUX DU SUD', { liste: LISTE, nomsFournisseurs: FOURNISSEURS }), 'alias_fournisseur');
    assert.equal(verifierAlias('Materiaux-du-Sud', { liste: LISTE, nomsFournisseurs: FOURNISSEURS }), 'alias_fournisseur');
    assert.equal(verifierAlias('MATÉRIAUX DU SUD', { liste: LISTE }), null, 'sans liste de fournisseurs (l\'écran) : pas de contrôle C');
    assert.equal(verifierAlias('EXEMPLE NOUVEAU', { liste: LISTE, nomsFournisseurs: FOURNISSEURS }), null);
    assert.equal(TEXTES_ALIAS.alias_fournisseur, '⚠ Ce nom est celui d’un fournisseur : impossible, sinon ses factures seraient prises pour les tiennes.');
  });
  test('AL.6 ordre : un nom à la fois trop court et refusé dit « caractères » ; un doublon qui est aussi un fournisseur dit « déjà dans la liste »', () => {
    assert.equal(verifierAlias('Ω4', { liste: [] }), 'alias_caracteres');
    assert.equal(verifierAlias('STE EXEMPLE 04', { liste: LISTE, nomsFournisseurs: ['Ste Exemple 04'] }), 'alias_deja');
  });
  test('AL.6 propriété : tout nom accepté par verifierAlias passe aliasRanges (B et E reprennent exactement aliasSur)', () => {
    const serie = ['STE EXEMPLE 04', 'Exemple', 'ab1', 'A1', 'Éts Exemple', 'Ex-emple (04)', "L'Exemple", 'Exemple/Sud', 'X Y Z', '12A', 'AB12', 'Ω', 'A+B C', 'SAS', 'SAS Exemple',
      '   espaces   autour   ', 'Ex.', 'École Été', 'Ñandu Sud', 'ÆON Sud', 'ok', 'Z9z', '123', 'ÀB', 'a b'];
    let acceptes = 0;
    for (const s of serie) {
      const code = verifierAlias(s, { liste: [] });
      if (code === null) { acceptes++; assert.deepEqual(aliasRanges([s]), [nomRange(s)], s); }
      else if (['alias_caracteres', 'alias_trop_court'].includes(code)) assert.ok(!aliasSur(nomRange(s)) || code === 'alias_trop_court', s);
    }
    assert.ok(acceptes >= 10);
  });
  test('AL.6 modification : le nom modifié ne compte pas comme doublon de lui-même', () => {
    assert.equal(verifierAlias('Ste Exemple 04', { liste: LISTE, ancien: 'STE EXEMPLE 04' }), null);
    assert.equal(verifierAlias('Exemple-Manosque', { liste: LISTE, ancien: 'STE EXEMPLE 04' }), 'alias_deja');
  });
  test('AL.6 plus de 120 caractères (avant rangement) ou pas un texte : demande_invalide, jamais coupé', () => {
    assert.equal(ALIAS_LONGUEUR_MAX, 120);
    assert.equal(verifierAlias('E'.repeat(121), { liste: [] }), 'demande_invalide');
    assert.equal(verifierAlias(`${'E'.repeat(118)}   `, { liste: [] }), 'demande_invalide');
    assert.equal(verifierAlias('E'.repeat(120), { liste: [] }), null);
    for (const v of [null, undefined, 12, ['x'], { nom: 'x' }]) assert.equal(verifierAlias(v, { liste: [] }), 'demande_invalide');
    assert.equal(texteAlias('demande_invalide'), '120 caractères au plus.');
  });
  test('AL.6 textes par code : codes techniques, code inconnu ou absent ; plus de maximum (B7, 22/12/2026 : plus de limite de 10 noms)', () => {
    assert.equal(SAISIE.ALIAS_MAX, undefined);
    assert.equal(texteAlias('alias_trop_nombreux'), 'Le nom n’a pas pu être enregistré. Réessaie dans un instant.');
    assert.equal(texteAlias('alias_reserve'), 'Seul le titulaire de l’espace peut changer ces noms.');
    assert.equal(texteAlias('alias_liste_changee'), 'La liste a changé entre-temps : recharge la page.');
    assert.equal(texteAlias('alias_verification_impossible'), 'Le nom n’a pas pu être vérifié : réessaie dans un instant.');
    for (const c of ['alias_ecriture_impossible', 'inconnu', null, undefined, 'toString']) assert.equal(texteAlias(c), 'Le nom n’a pas pu être enregistré. Réessaie dans un instant.', String(c));
  });
  test('AL.6 le nom rangé : espaces réduits et bords retirés, rien d\'autre', () => {
    assert.equal(nomRange('  Ste   Exemple 04 '), 'Ste Exemple 04');
  });
  test('AL.6 fichier pur : seuls les imports de controles.js et identite-destinataire.js', () => {
    const imports = [...readFileSync(new URL('../js/modules/achatscommun/alias-saisie.js', import.meta.url), 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(imports, ['../achatsfactures/controles.js', './identite-destinataire.js']);
  });
});

describe('AL.2 SIREN par groupes de 3', () => {
  test('AL.2 « 123456789 » s\'écrit « 123 456 789 » ; autre chose reste tel quel', () => {
    assert.equal(sirenLisible('123456789'), '123 456 789');
    assert.equal(sirenLisible('123 456 789'), '123 456 789');
    assert.equal(sirenLisible('12345'), '12345');
    assert.equal(sirenLisible(''), '');
  });
});

describe('AL.13 effet immédiat : la mémoire de l\'écran prend la liste rendue par la porte', () => {
  afterEach(() => viderComptesMaison());
  const SIREN = '987654324';
  const FICHE = { raison_sociale: 'Société Exemple SARL', siren: SIREN, adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '' };
  const facture = (nom) => ({ destinataire: { nom, siren: null, siret: null, adresse: null } });

  test('AL.13 seule `alias` change dans identite_destinataire ; champ absent : créé avec `alias` seul', () => {
    remplirComptesMaison({ personnes: [], identite_destinataire: { nom: 'Société Exemple SARL', siren: SIREN, noms: ['EXEMPLE'], adresse_mots: ['rue'], alias: ['ANCIEN NOM'] } });
    remplacerAliasEcran(['STE EXEMPLE 04']);
    assert.deepEqual(identiteEcranBrut(), { nom: 'Société Exemple SARL', siren: SIREN, noms: ['EXEMPLE'], adresse_mots: ['rue'], alias: ['STE EXEMPLE 04'] });
    viderComptesMaison();
    remplirComptesMaison({ personnes: [] });
    remplacerAliasEcran(['STE EXEMPLE 04']);
    assert.deepEqual(identiteEcranBrut(), { alias: ['STE EXEMPLE 04'] });
  });
  test('AL.13 après l\'ajout, chargerIdentiteEspace voit le nouvel alias : la case « Destinataire » d\'une facture « STE EXEMPLE 04 » sans SIREN passe au vert ; après le retrait, plus vert', async () => {
    remplirComptesMaison({ personnes: [] });
    const avant = await chargerIdentiteEspace(async () => FICHE);
    assert.notEqual(controleDestinataire(facture('STE EXEMPLE 04'), avant).etat, 'ok');
    remplacerAliasEcran(['STE EXEMPLE 04']);
    const apres = await chargerIdentiteEspace(async () => FICHE);
    assert.deepEqual([...apres.alias], ['STE EXEMPLE 04']);
    assert.equal(controleDestinataire(facture('STE EXEMPLE 04'), apres).etat, 'ok');
    remplacerAliasEcran([]);
    assert.notEqual(controleDestinataire(facture('STE EXEMPLE 04'), await chargerIdentiteEspace(async () => FICHE)).etat, 'ok');
  });
});
