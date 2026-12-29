// Gabarit « onglets à deux niveaux » (dessin validé par Jérôme le 05/12/2026) : la logique pure, sans serveur ni navigateur. Premier usage : Factures (route d'essai achatsfactures/dev).
// Un test par point du brief (le nom commence par son numéro) : 1 clic sur une ligne, 2 deux factures du même fournisseur, 3 rangée pleine, 4 fournisseur sans fiche, 5 fermetures,
// 6 adresses et bouton Retour, 7 style et règles de la maison (ordinateur seulement, aucun prénom, aucun mot propre à Factures dans js/os/).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes, cleDeChose, nomAffiche, normaliserIdentifiant } from '../js/os/postes.js';
import { appliquerRoute, posteDeRoute, posteDeChose, repartir, creerPostesDeEcran, POSTES_DE_CHOSE } from '../js/os/postes-coque.js';
import { routeDepuisHash } from '../js/os/router.js';
import { posteDeLigne, adresseFournisseur, adresseSansFiche, nomLuPourAdresse, noterFicheCreee, titreSousFacture } from '../js/modules/achatsfactures/onglets-liens.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const lienDe = (r) => `#/${r}`;
const ENTREES = [{ chemin: 'achatsfactures/liste', libelle: 'Factures' }, { chemin: 'achatsfactures/liste/a-examiner', libelle: 'Factures à valider' }];
const CTX = (extra = {}) => ({ entrees: ENTREES, sousEntree: [], accueil: null, lienDe, ...extra });
const LIGNE = (id, fo = { id: 'fo1', nom: 'Négoce Matériaux du Verdon' }) => ({ id, numero: `F${id}`, fournisseur: 'NEGOCE MATERIAUX DU VERDON', fiche_fournisseur: fo });

/** Simule un clic sur une ligne : la ligne dit quel onglet ouvrir (demande), la coque l'applique. */
function cliquer(m, f) {
  const p = posteDeLigne(f);
  return appliquerRoute(m, decodeURIComponent(p.adresse), CTX({ demande: { poste: { cle: p.cle, type: p.type, titre: p.titre }, adresse: lienDe(p.adresse) } }));
}
function avecListe() {
  const m = creerMagasinPostes();
  appliquerRoute(m, 'achatsfactures/liste', CTX()); // la liste : une PAGE, aucun onglet (le menu = une page, 06/12/2026)
  return m;
}

describe('1 clic sur une ligne : onglet du fournisseur, sous-onglet de la facture actif', () => {
  test('1 UN onglet du haut pour le fournisseur (la liste Factures est une page, sans onglet), sous-onglets « Fiche fournisseur » puis la facture, la facture est active', () => {
    const m = avecListe();
    const r = cliquer(m, LIGNE('f1'));
    assert.equal(r.action, 'ouvert');
    assert.deepEqual(m.liste().map((p) => p.cle), [cleDeChose('fournisseur', 'fo1')]);
    const a = m.actif();
    assert.equal(a.titre, 'Négoce Matériaux du Verdon');
    assert.deepEqual(a.fiche, { titre: 'Fiche fournisseur', adresse: '#/achatsfactures/fournisseur/fo1', icone: 'building-2' });
    assert.deepEqual(a.sous, [{ cle: 'facture:f1', titre: 'Facture', adresse: '#/achatsfactures/fournisseur/fo1/f1', icone: 'file-text' }]);
    assert.equal(a.sousActif, 'facture:f1');
    assert.equal(a.adresse, '#/achatsfactures/fournisseur/fo1/f1');
    assert.equal(a.etiquette, null);
  });
  test('1 la route d’une fiche seule (Négociations, Hausses) ouvre le même onglet, « Fiche fournisseur » active, sans facture', () => {
    const m = avecListe();
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1', CTX());
    const a = m.actif();
    assert.equal(a.sousActif, null);
    assert.deepEqual(a.sous, []);
    assert.equal(a.adresse, '#/achatsfactures/fournisseur/fo1');
  });
  test('1 un onglet ordinaire n’a aucun champ de sous-onglets (copie identique à celle d’avant)', () => {
    const m = creerMagasinPostes();
    m.ouvrir({ cle: 'chose:x:1', type: 'x', titre: 'X', adresse: '#/x/1' });
    assert.deepEqual(Object.keys(m.actif()).sort(), ['adresse', 'cle', 'etat', 'titre', 'type']);
  });
});

describe('2 deux factures du même fournisseur : un seul onglet principal', () => {
  test('2 la 2e facture est un sous-onglet de plus ; un clic sur une facture déjà ouverte retrouve son sous-onglet sans le dupliquer ni perdre son titre', () => {
    const m = avecListe();
    cliquer(m, LIGNE('f1'));
    m.renommerSous(cleDeChose('fournisseur', 'fo1'), 'facture:f1', 'Facture F2026-0396');
    cliquer(m, LIGNE('f2'));
    assert.equal(m.liste().length, 1) // la liste Factures est une page, sans onglet;
    const a = m.actif();
    assert.deepEqual(a.sous.map((s) => s.cle), ['facture:f1', 'facture:f2']);
    assert.equal(a.sousActif, 'facture:f2');
    cliquer(m, LIGNE('f1'));
    const b = m.actif();
    assert.deepEqual(b.sous.map((s) => [s.cle, s.titre]), [['facture:f1', 'Facture F2026-0396'], ['facture:f2', 'Facture']]);
    assert.equal(b.sousActif, 'facture:f1');
    assert.equal(b.adresse, '#/achatsfactures/fournisseur/fo1/f1');
  });
  test('2 deux fournisseurs différents = deux onglets du haut', () => {
    const m = avecListe();
    cliquer(m, LIGNE('f1'));
    cliquer(m, LIGNE('f3', { id: 'fo2', nom: 'Autre fournisseur' }));
    assert.equal(m.liste().length, 2) // la liste Factures est une page, sans onglet;
  });
});

describe('3 rangée pleine : « ▾ N autres », noms coupés à 12 caractères', () => {
  test('3 la répartition (la même que la barre du haut) garde le sous-onglet actif visible et range les autres dans « N autres »', () => {
    const largeurs = [140, 130, 130, 130, 130];
    const r = repartir(largeurs, 4, 480, 70);
    assert.ok(r.visibles.includes(4));
    assert.equal(r.visibles.length + r.caches.length, 5);
    assert.ok(r.caches.length >= 1);
    assert.deepEqual(repartir(largeurs, 0, 1000, 70), { visibles: [0, 1, 2, 3, 4], caches: [] });
  });
  test('3 un nom d’élément est coupé à 12 caractères suivis de « … » ; le nom complet reste au survol (title) ; pas de ligne de rappel du fournisseur', () => {
    assert.equal(nomAffiche('Facture F2026-0396'), 'Facture F202…');
    const barre = sansComm(lire('js/os/barre-sous-postes.js'));
    assert.match(barre, /nomAffiche/);
    assert.match(barre, /title: complet/);
    assert.doesNotMatch(barre, /rappel/i);
  });
});

describe('4 facture sans fiche fournisseur', () => {
  const SANS = { id: 'f9', numero: 'FA-T-5512', fournisseur: 'TEST Matériaux Essai SARL', fiche_fournisseur: null };
  test('4 le clic ouvre l’onglet nommé d’après le NOM LU sur la facture, avec l’étiquette « fiche à créer » et la facture en sous-onglet', () => {
    const m = avecListe();
    cliquer(m, SANS);
    const a = m.actif();
    assert.equal(a.titre, 'TEST Matériaux Essai SARL');
    assert.equal(a.type, 'fournisseur-sans-fiche');
    assert.equal(a.etiquette, 'fiche à créer');
    assert.equal(a.fiche.titre, 'Fiche fournisseur');
    assert.equal(a.sousActif, 'facture:f9');
  });
  test('4 un onglet par nom lu : deux factures du même nom (casse ou espaces différents) = un onglet ; deux noms = deux onglets', () => {
    const m = avecListe();
    cliquer(m, SANS);
    cliquer(m, { ...SANS, id: 'f10', fournisseur: '  test matériaux   ESSAI sarl ' });
    assert.equal(m.liste().length, 1) // la liste Factures est une page, sans onglet;
    assert.deepEqual(m.actif().sous.map((s) => s.cle), ['facture:f9', 'facture:f10']);
    cliquer(m, { ...SANS, id: 'f11', fournisseur: 'Ferronnerie du Verdon' });
    assert.equal(m.liste().length, 2) // la liste Factures est une page, sans onglet;
  });
  test('4 aucun nom lisible : l’onglet « Fournisseur inconnu », sans étiquette, partagé par toutes ces factures', () => {
    const m = avecListe();
    for (const [id, nom] of [['f20', null], ['f21', '   '], ['f22', '///']]) cliquer(m, { ...SANS, id, fournisseur: nom });
    assert.equal(m.liste().length, 1) // la liste Factures est une page, sans onglet;
    const a = m.actif();
    assert.equal(a.titre, 'Fournisseur inconnu');
    assert.equal(a.etiquette, null);
    assert.equal(a.sous.length, 3);
    assert.equal(adresseSansFiche('', 'f20'), 'achatsfactures/fournisseur-sans-fiche/_inconnu/f20');
  });
  test('4 la clé que calcule le module est celle que calcule la coque, adresse rechargée comprise (nom avec accent, « / », « % »)', () => {
    for (const nom of ['TEST Matériaux Essai SARL', 'SARL A/B Négoce', '100% Bois', 'Ça & Là']) {
      const p = posteDeLigne({ ...SANS, fournisseur: nom });
      const decodee = decodeURIComponent(p.adresse); // le routeur décode l'adresse une fois avant d'appeler la coque
      const c = posteDeRoute(decodee, CTX());
      assert.equal(c.cle, p.cle, nom);
      assert.equal(c.type, p.type);
      assert.equal(c.titre, nomLuPourAdresse(nom));
    }
  });
  test('4 fiche créée : l’onglet du nom lu cède sa place EXACTE (une autre fiche reste après lui), ses 3 factures sont reprises dans le même ordre avec leurs titres, étiquette partie', () => {
    const m = avecListe();
    for (const id of ['f9', 'f10', 'f11']) cliquer(m, { ...SANS, id, numero: `FQ-${id}` });
    for (const id of ['f9', 'f10', 'f11']) m.renommerSous(m.actif().cle, `facture:${id}`, `FQ-${id}`);
    const cleAncienne = m.actif().cle;
    cliquer(m, LIGNE('f1')); // un autre onglet, APRÈS le provisoire
    assert.deepEqual(m.liste().map((x) => x.cle), [cleAncienne, cleDeChose('fournisseur', 'fo1')]);
    const p = { cle: cleDeChose('fournisseur', 'fo9'), type: 'fournisseur', titre: 'TEST Matériaux Essai SARL', adresse: 'achatsfactures/fournisseur/fo9' };
    appliquerRoute(m, p.adresse, CTX({ demande: { poste: { cle: p.cle, type: p.type, titre: p.titre }, adresse: lienDe(p.adresse), remplacer: cleAncienne } }));
    assert.deepEqual(m.liste().map((x) => x.cle), [p.cle, cleDeChose('fournisseur', 'fo1')], 'même place : avant l’autre fiche, pas en fin de barre');
    const a = m.actif();
    assert.equal(a.cle, p.cle);
    assert.equal(a.etiquette, null);
    assert.equal(a.sousActif, null, 'la fiche est affichée');
    assert.deepEqual(a.sous.map((x) => [x.cle, x.titre, x.adresse]), ['f9', 'f10', 'f11'].map((id) => [`facture:${id}`, `FQ-${id}`, `#/achatsfactures/fournisseur/fo9/${id}`]));
    assert.equal(m.trouver(cleAncienne), null);
  });
  test('4 fiche créée depuis une facture ouverte (page Examiner) : la facture reste affichée, les autres sont reprises', () => {
    const m = avecListe();
    for (const id of ['f9', 'f10']) cliquer(m, { ...SANS, id });
    const cleAncienne = m.actif().cle;
    const p = { cle: cleDeChose('fournisseur', 'fo9'), type: 'fournisseur', titre: 'TEST Matériaux Essai SARL', adresse: 'achatsfactures/fournisseur/fo9/f10' };
    appliquerRoute(m, p.adresse, CTX({ demande: { poste: { cle: p.cle, type: p.type, titre: p.titre }, adresse: lienDe(p.adresse), remplacer: cleAncienne } }));
    assert.equal(m.actif().sousActif, 'facture:f10');
    assert.deepEqual(m.actif().sous.map((x) => x.cle), ['facture:f9', 'facture:f10']);
    assert.equal(m.actif().etiquette, null);
  });
  test('4 fiche déjà ouverte ailleurs : l’onglet du nom lu se ferme, l’onglet existant est retrouvé avec les factures reprises', () => {
    const m = avecListe();
    cliquer(m, LIGNE('f1', { id: 'fo9', nom: 'TEST Matériaux Essai SARL' }));
    cliquer(m, SANS);
    const cleAncienne = m.actif().cle;
    const p = { cle: cleDeChose('fournisseur', 'fo9'), type: 'fournisseur', titre: 'TEST Matériaux Essai SARL', adresse: 'achatsfactures/fournisseur/fo9' };
    appliquerRoute(m, p.adresse, CTX({ demande: { poste: { cle: p.cle, type: p.type, titre: p.titre }, adresse: lienDe(p.adresse), remplacer: cleAncienne } }));
    assert.deepEqual(m.liste().map((x) => x.cle), [p.cle]);
    assert.deepEqual(m.actif().sous.map((x) => x.cle), ['facture:f1', 'facture:f9']);
  });
  test('4 rouvrir une facture du nom lu après la création retrouve l’onglet de la fiche (la liste affichée garde ses anciennes données)', () => {
    const m = avecListe();
    cliquer(m, SANS);
    noterFicheCreee(SANS.fournisseur, { id: 'fo9', nom: 'TEST Matériaux Essai SARL' });
    const p = posteDeLigne({ ...SANS, id: 'f12' });
    assert.equal(p.type, 'fournisseur');
    assert.equal(p.cle, cleDeChose('fournisseur', 'fo9'));
    assert.equal(p.adresse, 'achatsfactures/fournisseur/fo9/f12');
    assert.equal(posteDeLigne({ ...SANS, id: 'f13', fournisseur: 'Autre nom' }).type, 'fournisseur-sans-fiche');
  });
  test('4 le geste passe par l’écran : `ouvrirOnglet({ remplacerParCelui })` pose la demande avec l’onglet à remplacer ; `sousOuverts` donne les factures de l’onglet', () => {
    const m = avecListe();
    cliquer(m, SANS);
    let dernier = null;
    const ecran = creerPostesDeEcran({
      magasin: m, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer: (x) => { dernier = x; }, adresseActuelle: () => false, redessiner: () => {}, appliquer: () => {},
    });
    const poste = ecran.posteDeEcran(decodeURIComponent(posteDeLigne(SANS).adresse));
    assert.deepEqual(poste.sousOuverts().map((x) => x.cle), ['facture:f9']);
    poste.ouvrirOnglet({ cle: cleDeChose('fournisseur', 'fo9'), type: 'fournisseur', titre: 'X', adresse: 'achatsfactures/fournisseur/fo9', remplacerParCelui: true });
    assert.equal(dernier, 'achatsfactures/fournisseur/fo9');
    assert.equal(ecran.prendreDemande().remplacer, m.actif().cle);
  });
  test('4 une adresse déjà ouverte avec une autre casse garde le titre posé (« ACME » reste « ACME » pour « acme »)', () => {
    const m = avecListe();
    appliquerRoute(m, 'achatsfactures/fournisseur-sans-fiche/ACME/f1', CTX());
    appliquerRoute(m, 'achatsfactures/fournisseur-sans-fiche/acme/f2', CTX());
    assert.equal(m.liste().length, 1) // la liste Factures est une page, sans onglet;
    assert.equal(m.actif().titre, 'ACME');
  });
  test('4 « Créer la fiche » réutilise la porte existante : aucune action métier nouvelle, `creer_agence` seulement', () => {
    const ecran = sansComm(lire('js/modules/achatsfactures/onglet-fournisseur.js'));
    assert.match(ecran, /creerFournisseur\(saisis\)/);
    assert.match(ecran, /fenetreAgence\(/);
    assert.doesNotMatch(ecran, /appelerActionMetier/);
    assert.match(sansComm(lire('js/modules/achatsfactures/donnees-appli.js')), /appelerActionMetier\('creer_agence'/);
  });
});

describe('5 fermetures sans confirmation', () => {
  function prepare() {
    const m = avecListe();
    cliquer(m, LIGNE('f1'));
    cliquer(m, LIGNE('f2'));
    cliquer(m, LIGNE('f3'));
    return { m, cle: cleDeChose('fournisseur', 'fo1') };
  }
  test('5 fermer le sous-onglet actif : retour à la facture voisine (gauche, sinon droite), à la fiche s’il n’y en a plus', () => {
    const { m, cle } = prepare();
    assert.deepEqual(m.cibleFermetureSous(cle, 'facture:f3'), { adresse: '#/achatsfactures/fournisseur/fo1/f2', cle: 'facture:f2' });
    assert.deepEqual(m.cibleFermetureSous(cle, 'facture:f1'), { adresse: '#/achatsfactures/fournisseur/fo1/f2', cle: 'facture:f2' });
    m.fermerSous(cle, 'facture:f3');
    assert.equal(m.actif().sousActif, 'facture:f2');
    m.fermerSous(cle, 'facture:f2');
    m.fermerSous(cle, 'facture:f1');
    const a = m.actif();
    assert.equal(a.sousActif, null);
    assert.equal(a.adresse, '#/achatsfactures/fournisseur/fo1');
    assert.deepEqual(m.cibleFermetureSous(cle, 'facture:f1'), null);
  });
  test('5 fermer un sous-onglet qui n’est pas actif ne change pas le sous-onglet actif ; sous-onglet inconnu : rien', () => {
    const { m, cle } = prepare();
    assert.equal(m.fermerSous(cle, 'facture:f1').resultat, 'ferme');
    assert.equal(m.actif().sousActif, 'facture:f3');
    assert.equal(m.fermerSous(cle, 'facture:zzz').resultat, 'inconnu');
    assert.equal(m.actif().sous.length, 2);
  });
  test('5 fermer l’onglet principal ferme le fournisseur ET ses sous-onglets : plus aucun onglet actif (la coque revient à la dernière page affichée)', () => {
    const { m, cle } = prepare();
    const r = m.fermer(cle);
    assert.equal(r.resultat, 'ferme');
    assert.equal(r.actif, null);
    assert.equal(m.dernierePage(), 'achatsfactures/liste');
    assert.equal(m.trouver(cle), null);
  });
  test('5 « Fiche fournisseur » n’a pas de croix, aucune confirmation n’est demandée (ni dans la barre, ni dans la coque)', () => {
    const barre = sansComm(lire('js/os/barre-sous-postes.js'));
    assert.match(barre, /const croix = s\.fiche \? null/);
    assert.doesNotMatch(barre, /confirm\(|fenetreAction|Quitter sans enregistrer/);
    const shell = sansComm(lire('js/os/shell.js'));
    const bloc = shell.slice(shell.indexOf('creerBarreSousPostes({'), shell.indexOf('const zone ='));
    assert.doesNotMatch(bloc, /confirm\(|confirmer|fenetreAction/);
  });
});

describe('6 adresses, signets, bouton Retour', () => {
  test('6 les adresses rangées par la coque sont REJOUÉES comme le fait le navigateur (décodage du routeur) : même clé, même onglet, aucun nouvel onglet — noms « ACME 100% », « A%2FB », « %41CME »', () => {
    for (const nom of ['ACME 100%', 'A%2FB', '%41CME', 'Ça & Là #1', '50 % ? oui']) {
      const route = `achatsfactures/fournisseur-sans-fiche/${nom}/f1`;
      const c = posteDeChose(route, lienDe);
      assert.ok(c, nom);
      const m = avecListe();
      appliquerRoute(m, route, CTX());
      for (const adresse of [c.adresse, c.fiche.adresse, c.sous.adresse]) {
        const rejouee = routeDepuisHash(adresse); // ne lève jamais : l'adresse est bien encodée
        const c2 = posteDeChose(rejouee, lienDe);
        assert.equal(c2?.cle, c.cle, `${nom} : ${adresse}`);
        const avant = m.liste().length;
        appliquerRoute(m, rejouee, CTX());
        assert.equal(m.liste().length, avant, `${nom} : aucun nouvel onglet`);
      }
    }
  });
  test('6 le module ne fabrique jamais de « % » ni de caractère de contrôle ou d’inversion de sens dans le nom d’une adresse', () => {
    assert.equal(nomLuPourAdresse('ACME 100%'), 'ACME 100');
    assert.equal(nomLuPourAdresse('A%2FB'), 'A2FB');
    assert.equal(nomLuPourAdresse('Ab\u202ecd\u0007e'), 'Ab cd e');
  });
  test('B le sous-onglet d’une facture s’appelle son NUMÉRO seul (la petite icône facture remplace le mot) ; sans numéro la date, sinon « Facture »', () => {
    assert.equal(titreSousFacture({ numero: 'FA-2026-0412' }), 'FA-2026-0412');
    assert.equal(titreSousFacture({ numero: '  ', date_facture: '2026-11-20' }), '20/11/2026');
    assert.equal(titreSousFacture({}), 'Facture');
    const t = POSTES_DE_CHOSE.find((x) => x.type === 'fournisseur');
    assert.equal(t.fiche.icone, 'building-2');
    assert.equal(t.element.icone, 'file-text');
    const barre = sansComm(lire('js/os/barre-sous-postes.js'));
    assert.match(barre, /icone\(s\.icone/);
    assert.match(barre, /libelle: s\.titre\.trim\(\) === '' \? 'Sans titre' : s\.titre/, 'les noms sont entiers dans « ▾ N autres »');
  });
  test('6 chaque sous-onglet a une adresse normale ; l’ancienne adresse fournisseur/<id>/<facture> ouvre le bon onglet principal ET le bon sous-onglet', () => {
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f7', CTX());
    const a = m.actif();
    assert.equal(a.cle, cleDeChose('fournisseur', 'fo1'));
    assert.equal(a.sousActif, 'facture:f7');
    assert.equal(a.fiche.adresse, '#/achatsfactures/fournisseur/fo1');
    assert.equal(adresseFournisseur('fo1', 'f7'), 'achatsfactures/fournisseur/fo1/f7');
  });
  test('6 Retour du navigateur = l’adresse d’avant : un sous-onglet déjà ouvert redevient actif (même onglet, titre gardé) au lieu d’en rouvrir un', () => {
    const m = avecListe();
    cliquer(m, LIGNE('f1'));
    cliquer(m, LIGNE('f2'));
    const cle = cleDeChose('fournisseur', 'fo1');
    m.renommerSous(cle, 'facture:f1', 'Facture F1');
    const r = appliquerRoute(m, 'achatsfactures/fournisseur/fo1/f1', CTX());
    assert.equal(r.action, 'active');
    assert.equal(m.actif().sousActif, 'facture:f1');
    assert.equal(m.actif().sous.find((s) => s.cle === 'facture:f1').titre, 'Facture F1');
    const r2 = appliquerRoute(m, 'achatsfactures/fournisseur/fo1', CTX()); // la fiche
    assert.equal(r2.action, 'active');
    assert.equal(m.actif().sousActif, null);
    assert.equal(m.liste().length, 1);
  });
  test('6 un article : une ligne de table à DEUX éléments (article lu, facture), UN onglet père de type article ; les autres lignes sont inchangées', () => {
    const fiche = posteDeRoute('achatsarticles/article/r1', CTX());
    const lu = posteDeRoute('achatsarticles/lu/r1/a1', CTX());
    const facture = posteDeRoute('achatsfactures/article/r1/f9', CTX());
    assert.equal(fiche.type, 'article');
    assert.equal(lu.cle, fiche.cle);
    assert.equal(facture.cle, fiche.cle);
    assert.equal(posteDeChose('achatsarticles/lu/r1/a1', lienDe).sous.cle, 'lu:a1');
    assert.equal(posteDeChose('achatsfactures/article/r1/f9', lienDe).sous.cle, 'facture:f9');
    const m = creerMagasinPostes();
    appliquerRoute(m, 'achatsarticles/article/r1', CTX());
    appliquerRoute(m, 'achatsarticles/lu/r1/a1', CTX());
    appliquerRoute(m, 'achatsfactures/article/r1/f9', CTX());
    assert.equal(m.liste().filter((p) => p.cle === fiche.cle).length, 1, 'un seul onglet père');
    assert.deepEqual(m.trouver(fiche.cle).sous.map((s) => s.cle), ['lu:a1', 'facture:f9']);
    assert.equal(m.actif().sousActif, 'facture:f9');
  });
  test('6 le routeur ne change pas : js/os/router.js est intact et le mécanisme est une ligne de table (POSTES_DE_CHOSE)', () => {
    assert.doesNotMatch(sansComm(lire('js/os/router.js')), /sous-onglet|fournisseur-sans-fiche/);
    const fichesNeuves = [ // une ligne par module né du gabarit
      // gabarit:debut fiches
      'temoin',
      // gabarit:fiches
    ];
    assert.equal(POSTES_DE_CHOSE.filter((t) => t.fiche).length, 9 + fichesNeuves.length); // 27/12/2026 : + la ligne d'une fiche témoin (module d'exemple). 26/12/2026 : + la ligne d'une visite (module Visites). 25/12/2026 : + la fiche d'une échéance, + la fiche d'un salarié (E2) ; la ligne de l'article seul (07/12/2026) + deux lignes de fournisseur + une ligne de chantier + une ligne d'article + la ligne « Nouvel article » du rapprochement (rang 4, 05/12/2026)
    assert.equal(posteDeChose('achatsfactures/liste', lienDe), null);
  });
  test('6 un chantier : une ligne de table, fiche dans un module et factures dans un autre, UN onglet père de type chantier', () => {
    const fiche = posteDeRoute('achatschantiers/chantier/c1', CTX());
    const facture = posteDeRoute('achatsfactures/chantier/c1/f9', CTX());
    assert.equal(fiche.type, 'chantier');
    assert.equal(facture.cle, fiche.cle);
    assert.equal(fiche.fiche.titre, 'Fiche chantier');
    assert.equal(facture.sous.cle, 'facture:f9');
    assert.equal(facture.fiche.adresse, fiche.fiche.adresse);
  });
  test('6 adresses mal formées (segment vide, trop long) : jamais d’exception, règle ordinaire', () => {
    for (const route of ['achatsfactures/fournisseur-sans-fiche', 'achatsfactures/fournisseur-sans-fiche//f1', 'achatsfactures/fournisseur-sans-fiche/a/b/c', 'achatsfactures/fournisseur-sans-fiche/ ']) {
      assert.doesNotThrow(() => posteDeRoute(route, CTX()), route);
      assert.notEqual(posteDeRoute(route, CTX())?.type, 'fournisseur-sans-fiche', route);
    }
  });
  test('6 le nom d’une chose connue par son nom se compare sans tenir compte de la casse ni des espaces', () => {
    assert.equal(normaliserIdentifiant('  Négoce   DU Verdon '), 'négoce du verdon');
  });
});

describe('7 style et règles de la maison', () => {
  test('7 la rangée réutilise les variables de la barre du haut : aucune couleur ni taille en dur, aucune règle @media, actif = trait jaune + fond + graisse', () => {
    const css = lire('css/os.css');
    const debut = css.indexOf('Rangée des SOUS-ONGLETS');
    const fin = css.indexOf('Application de module (mode-appli)', debut);
    assert.ok(debut > 0 && fin > debut);
    const bloc = css.slice(debut, fin).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(bloc, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(bloc, /\brgba?\(/);
    assert.doesNotMatch(bloc, /@media/);
    assert.doesNotMatch(bloc, /font-size: *\d+px|font-weight: *[5-9]00\b|bold/);
    assert.match(bloc, /\.sous-poste-cadre\.actif \{[^}]*--accent-trait[^}]*--panneau[^}]*--poids-moyen/);
    assert.match(lire('css/tokens.css'), /--h-sous-postes: *\d+px/);
  });
  test('7 ordinateur seulement et aucun mot propre à un module dans js/os/ ; aucun prénom ; textes bruts', () => {
    for (const f of ['js/os/barre-sous-postes.js', 'js/os/postes.js']) {
      const code = sansComm(lire(f));
      assert.doesNotMatch(code, /innerHTML|localStorage|sessionStorage|facture|fournisseur/i, f);
    }
    const coque = sansComm(lire('js/os/postes-coque.js'));
    assert.equal((coque.match(/achatsfactures/g) ?? []).length, 15, // 20/12/2026 : + l'entrée « Factures » qu'allume une facture ouverte (5 éléments « facture » de POSTES_DE_CHOSE)
      'les seules adresses de module de la coque sont les lignes des tables POSTES_DE_CHOSE et FAMILLES_DE_TRAVAIL');
    for (const f of ['js/os/barre-sous-postes.js', 'js/modules/achatsfactures/onglet-fournisseur.js']) assert.doesNotMatch(sansComm(lire(f)), /\b(Jérôme|Ingrid|Charles|Sandrine)\b/, f);
  });
});

describe('8 rang 4 : le rapprochement d’articles (onglet « Nouvel article interne » et sous-onglet de l’article)', () => {
  const ECRAN = (m, redessine = []) => creerPostesDeEcran({ magasin: m, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer: () => {}, adresseActuelle: () => false, redessiner: () => redessine.push(1), appliquer: () => {} });
  test('8 l’adresse d’un nouvel article ouvre « Nouvel article interne » (étiquette « à créer », fiche « Rapprochement »), sans sous-onglet', () => {
    const m = avecListe();
    appliquerRoute(m, 'achatsarticles/rapprochement/a1.a2', CTX());
    const a = m.actif();
    assert.equal(a.type, 'article-a-creer');
    assert.equal(a.titre, 'Nouvel article interne');
    assert.equal(a.fiche.titre, 'Rapprochement');
    assert.equal(a.etiquette, 'à créer');
    assert.deepEqual(a.sous, []);
  });
  test('8 l’adresse d’un rapprochement vers un article ouvre l’onglet de l’article, sous-onglet « Rapprochement » actif ; fermerSous le retire et laisse la fiche', () => {
    const m = avecListe();
    appliquerRoute(m, 'achatsarticles/article/r1', CTX());
    appliquerRoute(m, 'achatsarticles/rapprochement/r1/a1.a2', CTX());
    assert.equal(m.liste().filter((p) => p.type === 'article').length, 1); // le même onglet, pas un doublon
    assert.deepEqual(m.actif().sous.map((s) => s.cle), ['rapprochement:a1.a2']);
    assert.equal(m.actif().sousActif, 'rapprochement:a1.a2');
    const redessine = [];
    const poste = ECRAN(m, redessine).posteDeEcran('achatsarticles/rapprochement/r1/a1.a2');
    poste.fermerSous();
    assert.deepEqual(m.liste().find((p) => p.type === 'article').sous, []);
    assert.equal(redessine.length, 1);
    poste.fermerSous(); // déjà fermé : sans effet, sans erreur
  });
  test('8 fermerSous sur l’onglet « Nouvel article interne » (sans sous-onglet) ne fait rien et ne lève rien', () => {
    const m = avecListe();
    appliquerRoute(m, 'achatsarticles/rapprochement/a1.a2', CTX());
    const poste = ECRAN(m).posteDeEcran('achatsarticles/rapprochement/a1.a2');
    poste.fermerSous();
    assert.equal(m.actif().type, 'article-a-creer');
  });
});
