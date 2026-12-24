// Gabarit « document → étiquettes » (PR G, spec Courrier V1, 03/12/2026) : la logique pure (document-etiquettes-logique.js) et les verrous statiques.
// Un test par critère du brief : son nom commence par le numéro (G.n). Le rendu dans un vrai navigateur, avec un faux lecteur et une capture par critère,
// est dans tests/e2e/document-etiquettes.spec.js. Exemples inventés (Facture, BL, Sans suite ; « d'après la règle n° 3 »).
import { PRENOMS_COMMUNS as PRENOMS } from './_prenoms-communs.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TEXTES, OPTIONS_GABARIT, optionsConnues, etiquettesValides, propositionValide, raisonSansProposition, etatInitial, choisir, etiquetteAValider, validerPossible,
  debutValidation, validationReussie, validationEchouee, messageErreur, lienSur, resultatValide, ligneProposition, etatNavigation, sensDeTouche, renduVide, champLibreValide, champLibreVisible,
} from '../js/modules/achatscommun/document-etiquettes-logique.js';

const RACINE = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');
const FICHIERS_GABARIT = ['js/modules/achatscommun/document-etiquettes.js', 'js/modules/achatscommun/document-etiquettes-logique.js', 'css/document-etiquettes.css'];
const ETIQUETTES = [{ id: 'facture', libelle: 'Facture' }, { id: 'bl', libelle: 'BL' }, { id: 'sans_suite', libelle: 'Sans suite' }];
const PROPOSITION = { etiquette: 'facture', raison: 'd’après la règle n° 3' };
const SANS = { etiquette: null, raison: 'aucune règle ne correspond à l’objet' };

/** Tous les fichiers .js sous un dossier (récursif). */
function fichiersJs(dossier) {
  const r = [];
  for (const nom of readdirSync(join(RACINE, dossier))) {
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) r.push(...fichiersJs(chemin));
    else if (nom.endsWith('.js')) r.push(chemin);
  }
  return r;
}

test('G.2 proposition donnée : « Proposé : » + pastille + raison ; sans proposition : « Proposé : Pas de proposition » + la raison donnée ; jamais une case vide', () => {
  const avec = ligneProposition(etatInitial(), PROPOSITION, ETIQUETTES);
  assert.deepEqual(avec, { prefixe: 'Proposé :', etiquette: 'Facture', sansProposition: false, raison: true });
  assert.equal(propositionValide(PROPOSITION).raison, 'd’après la règle n° 3');
  const sans = ligneProposition(etatInitial(), SANS, ETIQUETTES);
  assert.deepEqual(sans, { prefixe: 'Proposé :', etiquette: null, sansProposition: true, raison: true });
  assert.equal(TEXTES.pasDeProposition, 'Pas de proposition');
  assert.equal(raisonSansProposition(SANS), 'aucune règle ne correspond à l’objet');
  // Pas de proposition du tout (option absente) : la ligne dit quand même « Pas de proposition », et la raison manquante a son texte (« – » + ⓘ à l'écran).
  assert.equal(ligneProposition(etatInitial(), null, ETIQUETTES).sansProposition, true);
  assert.equal(raisonSansProposition(null), null);
  assert.ok(TEXTES.raisonSansPropositionAbsente.length > 10 && TEXTES.raisonAbsente.length > 10);
  // Une étiquette proposée absente de la liste garde un libellé (le sien, sinon un libellé neutre, jamais l'identifiant brut) : jamais vide.
  assert.equal(ligneProposition(etatInitial(), { etiquette: 'technique', libelle: 'Technique' }, ETIQUETTES).etiquette, 'Technique');
  assert.equal(ligneProposition(etatInitial(), { etiquette: 'technique_42' }, ETIQUETTES).etiquette, 'Étiquette sans nom');
});

test('G.3 aucun champ, aucune option, aucun texte de note chiffrée de fiabilité : l’option est ignorée (interface et source)', () => {
  const interdit = /score|confiance|fiabilit[ée] chiffr|%/i;
  for (const cle of OPTIONS_GABARIT) assert.doesNotMatch(cle, /score|confiance|note/i);
  assert.deepEqual(Object.keys(optionsConnues({ titre: 'Document', score: 87, confiance: 0.9, noteConfiance: 87 })), ['titre']);
  for (const t of Object.values(TEXTES)) assert.doesNotMatch(t, interdit);
  for (const f of FICHIERS_GABARIT) assert.doesNotMatch(lire(f), /score|confiance/i, `${f} parle d'une note de fiabilité`);
});

test('G.4 « Corriger » : les étiquettes DONNÉES seulement ; un choix s’affiche (« Choisi : BL ») sans rien valider ; l’étiquette proposée ou déjà rangée ne change rien', () => {
  assert.deepEqual(etiquettesValides(ETIQUETTES).map((e) => e.libelle), ['Facture', 'BL', 'Sans suite']);
  assert.deepEqual(etiquettesValides([{ id: '', libelle: 'Vide' }, null, { id: 'x' }]), [{ id: 'x', libelle: 'x' }]);
  const source = lire('js/modules/achatscommun/document-etiquettes.js') + lire('js/modules/achatscommun/document-etiquettes-logique.js');
  for (const mot of ['Autre…', 'Autre...', "'Facture'", "'BL'", "'Sans suite'"]) assert.ok(!source.includes(mot), `écrit en dur : ${mot}`);
  const e = choisir(etatInitial(), 'bl', PROPOSITION);
  assert.equal(e.choix, 'bl');
  assert.deepEqual(ligneProposition(e, PROPOSITION, ETIQUETTES), { prefixe: 'Choisi :', etiquette: 'BL', sansProposition: false, raison: false });
  assert.equal(e.rangee, null, 'un choix ne range rien');
  // L'étiquette déjà proposée : aucun changement.
  assert.deepEqual(choisir(etatInitial(), 'facture', PROPOSITION), etatInitial());
  // Déjà rangée : la même étiquette ne change rien, « Valider » reste grisé.
  const range = etatInitial({ etiquette: 'facture', texte: 'Rangé dans Factures' });
  const meme = choisir(range, 'facture', PROPOSITION);
  assert.equal(meme.choix, null);
  assert.equal(validerPossible(meme, PROPOSITION), false);
});

test('G.5 « Valider » grisé sans proposition ni choix ; il envoie le choix, sinon la proposition ; une validation en cours bloque un second envoi', () => {
  assert.equal(validerPossible(etatInitial(), SANS), false);
  assert.equal(validerPossible(etatInitial(), null), false);
  assert.equal(etiquetteAValider(etatInitial(), PROPOSITION), 'facture');
  assert.equal(validerPossible(etatInitial(), PROPOSITION), true);
  const choix = choisir(etatInitial(), 'sans_suite', SANS);
  assert.equal(etiquetteAValider(choix, SANS), 'sans_suite');
  assert.equal(validerPossible(choix, SANS), true);
  assert.equal(etiquetteAValider(choisir(etatInitial(), 'bl', PROPOSITION), PROPOSITION), 'bl');
  const enCours = debutValidation(choix);
  assert.equal(validerPossible(enCours, SANS), false, 'double clic : rien n’est envoyé deux fois');
  // Sans rappel « Valider » donné : le bouton reste grisé (jamais de « Validé. » sans écriture).
  assert.equal(validerPossible(etatInitial(), PROPOSITION, { rappel: false }), false);
});

test('G.6 après validation : texte et lien donnés, « Valider » grisé jusqu’à un nouveau choix ; un échec garde « Valider » cliquable et ne range rien', () => {
  const ok = validationReussie(debutValidation(etatInitial()), 'facture', { texte: 'Rangé dans Factures › À valider', lien: { libelle: 'Voir la facture', href: '#/achatsfactures/examiner/f1' } });
  assert.equal(ok.rangee, 'facture');
  assert.deepEqual(ok.resultat, { texte: 'Rangé dans Factures › À valider', lien: { libelle: 'Voir la facture', href: '#/achatsfactures/examiner/f1' } });
  assert.equal(validerPossible(ok, PROPOSITION), false);
  const nouveau = choisir(ok, 'bl', PROPOSITION);
  assert.equal(validerPossible(nouveau, PROPOSITION), true);
  assert.equal(etiquetteAValider(nouveau, PROPOSITION), 'bl');
  // Échec : message sous les boutons, rien de rangé, « Valider » de nouveau cliquable.
  const ko = validationEchouee(debutValidation(etatInitial()), messageErreur(new Error('Cette étiquette n’est plus active : choisis-en une autre.')));
  assert.equal(ko.erreur, 'Cette étiquette n’est plus active : choisis-en une autre.');
  assert.equal(ko.rangee, null);
  assert.equal(ko.resultat, null);
  assert.equal(validerPossible(ko, PROPOSITION), true);
  assert.equal(messageErreur({}), TEXTES.erreurValider);
  assert.equal(messageErreur(''), TEXTES.erreurValider);
  // Résultat sans texte : « Validé. » ; lien gardé seulement si son adresse est sûre.
  assert.deepEqual(resultatValide(null), { texte: 'Validé.', lien: null });
  assert.equal(resultatValide({ texte: 'x', lien: { libelle: 'Voir', href: 'javascript:alert(1)' } }).lien, null);
});

test('G.7 navigateur « N sur M » : texte, flèches grisées aux bouts ou sans rappel, absent sans navigateur ; touches ← → hors saisie et hors menu', () => {
  const f = () => {};
  assert.deepEqual(etatNavigation({ position: 1, total: 7, precedent: f, suivant: f }), { texte: '1 sur 7', precedent: false, suivant: true });
  assert.deepEqual(etatNavigation({ position: 7, total: 7, precedent: f, suivant: f }), { texte: '7 sur 7', precedent: true, suivant: false });
  assert.deepEqual(etatNavigation({ position: 3, total: 7, precedent: f }), { texte: '3 sur 7', precedent: true, suivant: false });
  assert.equal(etatNavigation(null), null);
  assert.equal(etatNavigation({ position: 0, total: 7 }), null);
  assert.equal(etatNavigation({ position: 8, total: 7 }), null);
  assert.equal(sensDeTouche({ key: 'ArrowLeft' }), 'precedent');
  assert.equal(sensDeTouche({ key: 'ArrowRight' }), 'suivant');
  assert.equal(sensDeTouche({ key: 'ArrowRight' }, { saisieActive: true }), null);
  assert.equal(sensDeTouche({ key: 'ArrowRight' }, { menuOuvert: true }), null);
  assert.equal(sensDeTouche({ key: 'ArrowRight', metaKey: true }), null);
  assert.equal(sensDeTouche({ key: 'Enter' }), null);
  assert.equal(sensDeTouche({ key: 'ArrowRight', repeat: true }), null, 'touche gardée enfoncée : un seul passage');
});

test('G.7 (I2) pendant un « Valider » en cours : flèches ‹ › grisées et touches ← → ignorées', () => {
  const f = () => {};
  assert.deepEqual(etatNavigation({ position: 3, total: 7, precedent: f, suivant: f }, { enCours: true }), { texte: '3 sur 7', precedent: false, suivant: false });
  assert.equal(sensDeTouche({ key: 'ArrowRight' }, { enCours: true }), null);
  assert.equal(sensDeTouche({ key: 'ArrowLeft' }, { enCours: true }), null);
});

test('G.6 (I1) étiquette rangée différente de la proposition : « Choisi : <rangée> », sans l’ancienne proposition ni sa raison', () => {
  const corrige = validationReussie(debutValidation(choisir(etatInitial(), 'bl', PROPOSITION)), 'bl', { texte: 'Rangé dans BL' });
  assert.deepEqual(ligneProposition(corrige, PROPOSITION, ETIQUETTES), { prefixe: 'Choisi :', etiquette: 'BL', sansProposition: false, raison: false });
  // Pièce ouverte déjà rangée ailleurs que la proposition (ou sans proposition) : même affichage.
  assert.deepEqual(ligneProposition(etatInitial({ etiquette: 'sans_suite', texte: 'Rangé dans Sans suite' }), PROPOSITION, ETIQUETTES).prefixe, 'Choisi :');
  assert.equal(ligneProposition(etatInitial({ etiquette: 'sans_suite' }), SANS, ETIQUETTES).etiquette, 'Sans suite');
  // Rangée = proposée : « Proposé : Facture » et sa raison restent.
  assert.deepEqual(ligneProposition(etatInitial({ etiquette: 'facture' }), PROPOSITION, ETIQUETTES), { prefixe: 'Proposé :', etiquette: 'Facture', sansProposition: false, raison: true });
});

test('G.8 un lecteur qui ne rend rien donne le cas vide', () => {
  for (const r of [null, undefined, '', '   ']) assert.equal(renduVide(r), true);
  for (const r of ['Bonjour', 0]) assert.equal(renduVide(r), false);
});

test('G.9 le gabarit n’écrit nulle part : ni requête réseau, ni stockage, ni base ; seul le rappel journaliser reçoit les événements', () => {
  const source = FICHIERS_GABARIT.filter((f) => f.endsWith('.js')).map(lire).join('\n');
  for (const motif of [/fetch\s*\(/, /XMLHttpRequest/, /localStorage/, /sessionStorage/, /indexedDB/, /ecrirePreference|lirePreference/, /acces-base|actions-metier|firebase|supabase/i, /navigator\.sendBeacon/]) {
    assert.doesNotMatch(source, motif, `le gabarit ne doit pas utiliser ${motif}`);
  }
  const imports = [...source.matchAll(/^import [^;]*? from '([^']+)'/gms)].map((m) => m[1]);
  assert.deepEqual([...new Set(imports)].sort(), ['../../os/ui.js', './document-etiquettes-logique.js']);
  for (const type of ['ouverture', 'choix', 'validation']) assert.match(source, new RegExp(`journal\\(\\{ type: '${type}'`));
});

test('G.10 boutons aux classes communes, « Valider » seul bouton jaune, aucune taille spéciale', () => {
  const source = lire('js/modules/achatscommun/document-etiquettes.js');
  assert.equal((source.match(/bouton-principal/g) || []).length, 1, 'une seule mention du bouton jaune (Valider)');
  assert.match(source, /'bouton-principal' : 'bouton-secondaire'/);
  for (const m of source.matchAll(/class: [`']bouton (bouton-petit [^`']*)[`']/g)) assert.match(m[1], /^bouton-petit (bouton-secondaire|\$\{possible)/);
  const css = lire('css/document-etiquettes.css');
  assert.doesNotMatch(css, /\.bouton|min-height|height\s*:/, 'aucune taille de bouton dans la feuille du gabarit');
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgb\(/i, 'aucune couleur en dur');
});

test('G.11 textes donnés posés en texte : aucun innerHTML ni insertAdjacentHTML ; adresse de lien non sûre refusée', () => {
  const source = lire('js/modules/achatscommun/document-etiquettes.js');
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.equal(lienSur('javascript:alert(1)'), null);
  assert.equal(lienSur('data:text/html,<script>'), null);
  assert.equal(lienSur('//ailleurs.test/x'), null);
  assert.equal(lienSur('#/achatsfactures/liste'), '#/achatsfactures/liste');
  assert.equal(lienSur('https://exemple.test/f'), 'https://exemple.test/f');
});

test('G.12 branché seulement sur Courrier (PR 8) : aucun autre fichier n’importe le gabarit, index.html inchangé', () => {
  // PR 8 (03/12/2026) : l'écran de tri du Courrier monte le gabarit ; le navigateur « N sur M » de l'Examiner partage ses classes et ses textes (navigateur-documents.js). Rien d'autre.
  const miens = new Set([...FICHIERS_GABARIT, 'js/modules/courrier/ecran-tri.js', 'js/modules/achatscommun/navigateur-documents.js', 'js/os/prechargement-liste.js']); // prechargement-liste.js : liste GÉNÉRÉE des fichiers de chaque module (elle nomme le gabarit sans l'importer)
  for (const f of [...fichiersJs('js'), ...fichiersJs('functions/src')]) {
    if (miens.has(f)) continue;
    assert.doesNotMatch(lire(f), /document-etiquettes/, `${f} mentionne le gabarit`);
  }
  assert.doesNotMatch(lire('index.html'), /document-etiquettes/);
  // Le registre ne cite jamais le gabarit (il déclare les écrans du module Courrier, pas le composant).
  assert.doesNotMatch(lire('js/os/registre.js'), /document-etiquettes/);
});

test('G.13 aucun prénom, aucun vouvoiement dans les textes fixes ; aucune règle pour petit écran (pas de version téléphone)', () => {
  const textes = Object.values(TEXTES).join(' \n ');
  assert.doesNotMatch(textes, /\b(vous|votre|vos|Écrivez|Choisissez|Réessayez|Cliquez)\b/i);
  for (const f of FICHIERS_GABARIT) {
    const t = lire(f);
    for (const p of PRENOMS) assert.ok(!new RegExp(`\\b${p}\\b`).test(t), `${f} contient le prénom ${p}`);
  }
  assert.doesNotMatch(lire('css/document-etiquettes.css'), /@media/);
  assert.ok(!readdirSync(join(RACINE, 'tests/e2e')).filter((f) => f.startsWith('document-etiquettes')).some((f) => /telephone/.test(lire(`tests/e2e/${f}`).replace(/\/\/.*$/gm, ''))));
});

test('M.1 champ libre : visible seulement quand l’étiquette à valider est l’une des siennes (proposée ou choisie) ; absent si autre étiquette, rien à valider, ou déjà rangée', () => {
  const champ = champLibreValide({ etiquettes: ['sans_suite'], libelle: 'Pourquoi ?' });
  const vu = (etat, proposition) => champLibreVisible(etat, proposition, champ);
  const depart = etatInitial();
  assert.equal(vu(depart, { etiquette: 'sans_suite' }), true);
  assert.equal(vu(depart, PROPOSITION), false);
  assert.equal(vu(depart, SANS), false);
  const choisi = choisir(depart, 'sans_suite', PROPOSITION);
  assert.equal(vu(choisi, PROPOSITION), true);
  assert.equal(vu(debutValidation(choisi), PROPOSITION), true, 'pendant la validation : là, grisé');
  assert.equal(vu(choisir(choisi, 'bl', PROPOSITION), PROPOSITION), false);
  assert.equal(vu(validationReussie(choisi, 'sans_suite', {}), PROPOSITION), false);
  const rangee = etatInitial({ etiquette: 'facture', texte: 'Rangé' });
  assert.equal(vu(rangee, { etiquette: 'sans_suite' }), false);
  assert.equal(vu(choisir(rangee, 'sans_suite', PROPOSITION), PROPOSITION), true);
  assert.equal(champLibreVisible(choisi, PROPOSITION, null), false);
});

test('M.1 option « champLibre » : facultative, mal formée = rien ; longueur 500 par défaut, de 1 à 2 000', () => {
  assert.ok(OPTIONS_GABARIT.includes('champLibre'));
  const c = champLibreValide({ etiquettes: ['sans_suite', null, ' '], libelle: 'Pourquoi ?', precision: '(facultatif)' });
  assert.deepEqual([c.etiquettes, c.libelle, c.precision, c.longueurMax, c.compteur(53, 500)], [['sans_suite'], 'Pourquoi ?', '(facultatif)', 500, '53 sur 500']);
  for (const mal of [undefined, null, 'x', {}, { etiquettes: [], libelle: 'x' }, { etiquettes: ['a'] }, { etiquettes: ['a'], libelle: ' ' }, ...[0, -1, 1.5, 2001, '500'].map((longueurMax) => ({ etiquettes: ['a'], libelle: 'x', longueurMax }))]) assert.equal(champLibreValide(mal), null);
});
