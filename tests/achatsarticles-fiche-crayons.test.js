// PR C3-2a (15/12/2026) : la fiche de l'article interne avec ses crayons (nom, unité de référence, notes). Logique pure + contrôles du code (aucun réseau, aucun écran).
// Chaque nom de test commence par le numéro du critère du brief (C3a.1 à C3a.7). L'écran est vérifié par tests/e2e/achatsarticles-fiche-crayons.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AIDE_UNITE_REFERENCE, MESSAGE_UNITE_LIEE_VENTE as MESSAGE_ECRAN, RAISON_PAS_DISPONIBLE, BULLE_AUCUNE_NOTE, BULLE_NOTES_NON_LUES, TEXTE_NOM_VIDE, TEXTE_PAS_ENREGISTRE,
  compteurNote, controleNom, texteRevalider, controleNote, echecDefinitif, lienAvantChangementUnite, messageEcriture, nomSaisi, notesAffichees, phrasesConfirmationUnite, rognerNote, suiteNote, uniteReferenceChangee,
} from '../js/modules/achatsarticles/fiche-crayons-logique.js';
import { MESSAGE_UNITE_LIEE_VENTE as MESSAGE_PORTE, rognerNoteArticle } from '../functions/src/base/achats-base.js';
import { ErreurAction } from '../js/os/actions-metier.js';
import { ErreurBase } from '../js/os/supabase.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');

test('C3a.1 nom : vide refusé avant l’envoi (« Indique un nom. »), espaces rangés comme la porte', () => {
  assert.equal(controleNom('   '), TEXTE_NOM_VIDE);
  assert.equal(TEXTE_NOM_VIDE, 'Indique un nom.');
  assert.equal(controleNom('Colle'), null);
  assert.equal(nomSaisi('  Colle   à  bois '), 'Colle à bois');
  const fiche = lire('js/modules/achatsarticles/fiche-article.js');
  assert.match(fiche, /estNomDejaPris\(e\) \? TEXTE_NOM_DEJA_PRIS/);
  assert.match(fiche, /if \(nom === modele\.nom\) \{ fermer\(\); return; \}/); // Entrée sans changement : aucun appel
});

test('C3a.2 unité : aide exacte, refus de vente identique à la porte, phrases de confirmation (pluriels, 1 article, décisions)', () => {
  assert.equal(AIDE_UNITE_REFERENCE, 'L’unité dans laquelle on compare les prix. Elle ne change pas l’unité écrite sur les factures.');
  assert.equal(MESSAGE_ECRAN, MESSAGE_PORTE);
  assert.equal(MESSAGE_ECRAN, 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.');
  // 097 : `articles` compte les liens en cours (validés ET suggérés) : 5 liens dont 2 suggestions = 3 articles validés (les suggestions ne sont pas comptées deux fois).
  assert.deepEqual(phrasesConfirmationUnite({ ancienne: 'unité', nouvelle: 'm²', impact: { articles: 5, suggestions_ia: 2, decisions: 1 } }), [
    'Changer l’unité de référence de l’unité « unité » à « m² » ? Les prix ramenés de cet article s’afficheront par m² : vérifie le coefficient de chacun des 3 articles validés.',
    '2 suggestions de l’IA en attente gardent leur coefficient : vérifie-les avant de les accepter.',
    '1 décision de prix en cours garde son prix décidé dans l’unité d’avant (« unité »).',
  ]);
  assert.deepEqual(phrasesConfirmationUnite({ ancienne: 'kg', nouvelle: 't', impact: { articles: 1, suggestions_ia: 0, decisions: 0 } }), [
    'Changer l’unité de référence de l’unité « kg » à « t » ? Les prix ramenés de cet article s’afficheront par t : vérifie le coefficient de l’article validé.',
  ]);
  // Jamais « de unité à » ni « au unité » (relecture Fable, point 5).
  for (const p of phrasesConfirmationUnite({ ancienne: 'unité', nouvelle: 'unité', impact: { articles: 2, suggestions_ia: 0 } })) assert.doesNotMatch(p, /de unité|au unité|« au /);
  assert.equal(texteRevalider(3), '3 coefficients datent d’avant le changement d’unité : « Enregistrer » les confirme.');
  assert.equal(texteRevalider(0), '');
  // Lien validé avant le changement d'unité : marqué ; après, ou jamais changé : rien.
  assert.equal(lienAvantChangementUnite('2026-03-01T10:00:00Z', '2026-12-15T09:00:00Z'), true);
  assert.equal(lienAvantChangementUnite('2026-12-16T10:00:00Z', '2026-12-15T09:00:00Z'), false);
  assert.equal(lienAvantChangementUnite('2026-03-01T10:00:00Z', null), false);
  assert.equal(lienAvantChangementUnite(null, '2026-12-15T09:00:00Z'), false);
  // La confirmation lit l'impact AVANT l'envoi ; un article relié à la vente n'a pas de confirmation.
  const fiche = lire('js/modules/achatsarticles/fiche-article.js');
  assert.ok(fiche.indexOf('const r = await lireImpact(id);') < fiche.indexOf('await changerUniteReference(id, code);'));
  assert.match(fiche, /if \(Number\(r\.impact\.ventes\) > 0\) \{[^}]*montrer\(MESSAGE_UNITE_LIEE_VENTE\); return; \}/);
  // unite_reference_impact est une LECTURE : la charger ne vide pas les instantanés (PERF1-P1).
  assert.match(lire('js/os/supabase.js'), /'unite_reference_impact'/);
});

test('C3a.2 (suite) fenêtre « Groupe » : l’unité relue est comparée avant d’écrire (point 6 de la relecture de C3-1)', () => {
  const ref = { id: 'r1', unite_reference: 'u' };
  assert.equal(uniteReferenceChangee([{ reference: { id: 'r1', unite_reference: 'm2' } }], ref), true);
  assert.equal(uniteReferenceChangee([{ reference: { id: 'r1', unite_reference: 'U' } }], ref), false);
  assert.equal(uniteReferenceChangee([{ reference: { id: 'r2', unite_reference: 'm2' } }], ref), false);
  assert.equal(uniteReferenceChangee([], null), false);
  assert.match(lire('js/modules/achatsarticles/ecran-association.js'), /if \(uniteReferenceChangee\(fraiches, referenceOuverture\)\) \{ erreur = MESSAGE_UNITE_CHANGEE_FENETRE;/);
});

test('C3a.3 notes : rognées comme la base, vide et trop longue refusées, compteur, plus récente d’abord, archivées cachées, « par toi »', () => {
  for (const t of [' a ', '\n\ta ', ' a\r\n']) assert.equal(rognerNote(t), rognerNoteArticle(t));
  assert.equal(controleNote(' \n '), 'La note est vide.');
  assert.equal(controleNote('x'.repeat(2001)), 'La note est trop longue (2 000 caractères au plus).');
  assert.equal(controleNote('x'.repeat(2000)), null);
  assert.equal(compteurNote('a'.repeat(1500)), '1 500 / 2 000');
  const lignes = [
    { id: 'n1', texte: 'Ancienne', cree_le: '2026-12-01T09:00:00Z', cree_par: 'moi@exemple.test', archive_le: null },
    { id: 'n2', texte: 'Récente', cree_le: '2026-12-10T09:00:00Z', cree_par: 'autre.personne@exemple.test', archive_le: null },
    { id: 'n3', texte: 'Archivée', cree_le: '2026-12-11T09:00:00Z', cree_par: 'moi@exemple.test', archive_le: '2026-12-12T09:00:00Z' },
  ];
  const vues = notesAffichees(lignes, 'moi@exemple.test');
  assert.deepEqual(vues.map((n) => n.texte), ['Récente', 'Ancienne']);
  assert.equal(suiteNote(vues[1]), '01/12 · par toi');
  assert.match(BULLE_AUCUNE_NOTE, /^Aucune note : clique sur ✎ pour écrire ce qui a été fait sur ce regroupement/);
});

test('C3a.4 « Ranger dans » : le bloc Notes existe seulement pour un article interne existant', () => {
  const code = lire('js/modules/achatsarticles/ecran-association.js');
  assert.match(code, /const notesRanger = reference\?\.id \? blocNotesArticle\(\{ refId: reference\.id/);
  assert.match(code, /messageExistante, notesRanger\?\.element\]\.filter\(Boolean\)/);
});

test('C3a.5 échec définitif (base sans 097, Supabase) contre panne passagère ; phrases des pannes', () => {
  assert.equal(echecDefinitif(new ErreurAction('Pas disponible', 'pas_installe')), true);
  assert.equal(echecDefinitif(new ErreurAction('Supabase', 'non_disponible')), true);
  assert.equal(echecDefinitif(new ErreurBase('Demande refusée', 'requete', 400)), true);
  assert.equal(echecDefinitif(new ErreurBase('Introuvable', 'requete', 404)), true);
  assert.equal(echecDefinitif(new ErreurBase('Reconnecte-toi', 'reconnexion', 403)), false);
  assert.equal(echecDefinitif(new ErreurBase('Panne', 'serveur', 500)), false);
  assert.equal(echecDefinitif(new TypeError('Failed to fetch')), false);
  assert.equal(RAISON_PAS_DISPONIBLE, 'Pas disponible sur cette base pour l’instant.');
  assert.equal(BULLE_NOTES_NON_LUES, 'Les notes n’ont pas pu être lues. Réessaie plus tard.');
  assert.equal(messageEcriture(new ErreurAction('La base a un souci, réessaie dans un instant.', 'erreur_base')), TEXTE_PAS_ENREGISTRE);
  assert.equal(messageEcriture(new TypeError('')), TEXTE_PAS_ENREGISTRE);
  assert.equal(messageEcriture(new ErreurAction('La note est vide.', 'note_vide')), 'La note est vide.');
});

test('C3a.6 « Modifier » remplacé par « Gérer les articles du groupe » (bouton secondaire, même fenêtre)', () => {
  const fiche = lire('js/modules/achatsarticles/fiche-article.js');
  assert.doesNotMatch(fiche, /'modifier-groupe'/);
  assert.match(fiche, /class: 'bouton bouton-secondaire', dataset: \{ action: 'gerer-groupe' \}, onclick: modifierGroupe \}, 'Gérer les articles du groupe'\)/);
  assert.match(fiche, /naviguer\(adresseModifierGroupe\(id\)\)/);
});

test('C3a.7 cohérence : le volet de l’application Factures dit où se change l’unité de référence ; plus aucun « se choisit à la création »', () => {
  const volet = lire('js/modules/achatsfactures/volet.js');
  assert.match(volet, /PHRASE_UNITE = 'L’unité de référence se change sur la fiche de l’article interne \(✎\)\.'/);
  assert.match(volet, /unite: 'Unité de référence non renseignée : elle se change sur la fiche de l’article interne \(✎\)\.'/);
  for (const f of ['js/modules/achatsfactures/volet.js', 'js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsarticles/ecran-association.js']) assert.doesNotMatch(lire(f), /se choisit à la création/, f);
});

test('C3a.6 (suite) fenêtre « Groupe » : un lien d’avant le changement d’unité, resté coché, est renvoyé même sans changement de coefficient', async () => {
  const { etatAssociation } = await import('../js/modules/achatsarticles/association.js');
  const x = (id) => ({ article: { id, designation: id }, rapprochement: { article_fournisseur_id: id, article_reference_id: 'r1', coefficient: 1, valide_le: '2026-03-01T10:00:00Z' }, reference: { id: 'r1' } });
  const xs = [x('a'), x('b')];
  const saisies = { a: { coche: true, coefficient: '1' }, b: { coche: true, coefficient: '1' } };
  assert.deepEqual(etatAssociation(xs, saisies, [], [], 'r1').aEnvoyer, []);
  assert.deepEqual(etatAssociation(xs, saisies, [], [], 'r1', ['a']).aEnvoyer.map((l) => [l.id, l.coefficient]), [['a', 1]]);
});
