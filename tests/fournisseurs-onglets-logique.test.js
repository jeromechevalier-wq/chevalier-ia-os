// PR « Fournisseurs sur les onglets à deux niveaux » (05/12/2026) : tests logiques, sans serveur ni navigateur.
//  P1/P3 un clic de ligne ouvre le MÊME poste que Factures (même clé, même adresse) ; P6 l'ancienne adresse mène à l'onglet ; P7 repli sans coque ; P2 un titre jamais vide, texte brut.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { posteDeFournisseur, adresseFournisseur } from '../js/modules/achatscommun/onglet-fournisseur-liens.js';
import { posteDeLigne } from '../js/modules/achatsfactures/onglets-liens.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

describe('Fournisseurs sur les onglets', () => {
  test('P3 la liste des fournisseurs et la liste des factures visent la même clé (même onglet) et la même adresse de fiche', () => {
    const depuisListe = posteDeFournisseur('fo1', 'Point Q Matériaux');
    const depuisFacture = posteDeLigne({ id: 'a1', fiche_fournisseur: { id: 'fo1', nom: 'Point Q Matériaux' } });
    assert.equal(depuisFacture.cle, depuisListe.cle);
    assert.equal(depuisFacture.type, depuisListe.type);
    assert.equal(depuisFacture.titre, depuisListe.titre);
    assert.equal(depuisListe.adresse, 'achatsfactures/fournisseur/fo1');
  });

  test('P2 le titre n’est jamais vide ni interprété ; l’identifiant est encodé', () => {
    for (const nom of [null, undefined, '', '   ', 12]) assert.equal(posteDeFournisseur('fo1', nom).titre, 'Fournisseur');
    assert.equal(posteDeFournisseur('fo1', '  <b>Gras</b>  ').titre, '<b>Gras</b>');
    assert.equal(adresseFournisseur('a/b c'), 'achatsfactures/fournisseur/a%2Fb%20c');
  });

  test('P1 ecrans.js passe ctx.poste à l’écran et redirige l’ancienne adresse vers l’onglet (P6)', () => {
    const ecrans = sansComm(lire('js/modules/achatsfournisseurs/ecrans.js'));
    assert.match(ecrans, /export function afficher\(conteneur, segs, ctx = \{\}\)/);
    assert.match(ecrans, /ctx\?\.poste/);
    assert.match(ecrans, /rendreEcran\(conteneur, \{ ficheInitiale: fiche, ongletInitial: onglet, poste, negociation, etatAdresse, etatDansAdresse: true \}\)/); // chantier « Négociations » : l'adresse donne aussi le filtre
    assert.match(ecrans, /remplacerAdresse\(negociation \? ROUTE_NEGOCIATIONS : ROUTE_LISTE\)/); // la liste se monte, l'adresse redevient celle de la liste…
    assert.match(ecrans, /poste\.ouvrirOnglet\(posteDeFournisseur\(fiche, null\)\)/); // …puis l'onglet s'ouvre, jamais de redirection d'un module à l'autre pendant l'affichage
    assert.doesNotMatch(ecrans, /naviguer\(adresseFournisseur/);
    assert.match(ecrans, /ongletsPossibles\(\)/); // seulement si Factures est actif
  });

  test('P1 le clic de ligne, le clic du nom et « Ouvrir sa fiche » passent par poste.ouvrirOnglet avec posteDeFournisseur', () => {
    const ecran = sansComm(lire('js/modules/achatsfournisseurs/ecran.js'));
    assert.match(ecran, /poste\.ouvrirOnglet\(posteDeFournisseur\(id,/);
    assert.match(ecran, /import \{ posteDeFournisseur \} from '\.\.\/achatscommun\/onglet-fournisseur-liens\.js'/);
    assert.match(ecran, /if \(poste\?\.ouvrirOnglet && ongletsPossibles\(\)\) \{ aller\(id\); return; \}/); // « Ouvrir sa fiche »
    assert.match(ecran, /poste\?\.ouvrirOnglet && ongletsPossibles\(\)/);
    assert.equal((ecran.match(/aller\(f\.fournisseurId\)/g) ?? []).length, 3); // ligne + nom + carte du Kanban (07/12/2026)
  });

  test('P7 le repli reste : l’ancienne fiche dans la page (retour-liste, adresse liste/<id>) n’est pas retirée', () => {
    const ecran = sansComm(lire('js/modules/achatsfournisseurs/ecran.js'));
    assert.match(ecran, /allerParAdresse\(id, options\)/);
    assert.match(ecran, /dataset: \{ action: 'retour-liste' \}/);
    assert.match(ecran, /creerFicheFournisseur/);
    assert.match(ecran, /console\.warn\('Fournisseurs : onglet non ouvert'/); // une erreur de la coque ne tue pas l'écran
  });

  test('P5 les critères (recherche, filtres) sont gardés dans l’onglet et repris au retour', () => {
    const ecran = sansComm(lire('js/modules/achatsfournisseurs/ecran.js'));
    assert.match(ecran, /let criteres = criteresDepart\(poste\?\.etat\)/);
    assert.match(ecran, /criteres: JSON\.parse\(JSON\.stringify\(criteres\)\), deplies: \[\.\.\.deplies\], defilement/);
  });

  test('le crochet de l’ancienne fiche ne marche qu’avec les émulateurs', () => {
    const ecrans = sansComm(lire('js/modules/achatsfournisseurs/ecrans.js'));
    assert.match(ecrans, /MODE_EMULATEURS && window\.__fournisseursAncienne === true/);
  });

  test('aucun prénom dans le module (règle « jamais de prénom »)', () => {
    for (const f of ['js/modules/achatsfournisseurs/ecran.js', 'js/modules/achatsfournisseurs/ecrans.js']) assert.doesNotMatch(lire(f), /Jérôme|Charles|Ingrid/);
  });
});
