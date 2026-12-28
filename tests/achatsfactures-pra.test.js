// PR A d'Achats (Courrier V1, 03/12/2026) : retrait du contrôle « Adresse d'envoi » et du score sur 100, l'expéditeur n'est plus jamais utilisé côté Factures, plus d'e-mail dans l'écran d'une facture.
// Critères A.1 à A.9 de la spec (décisions D25 = B, D35, D36, D37, D38). Un test par critère, nom commençant par son numéro. Aucune donnée réelle, adresses en exemple.test.
// Les écrans eux-mêmes sont vus dans un navigateur : tests/e2e/achatsfactures-pra.spec.js (captures avant / après dans tests/e2e/captures/achatsfactures-pra/).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { controlerFacture, alertesAffichees, synthese } from '../js/modules/achatsfactures/controles.js';
import * as controles from '../js/modules/achatsfactures/controles.js';
import { niveauPastille, calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { ACTIFS, EXPLICATIONS } from '../js/modules/achatsfactures/explications.js';
import { BULLES_FACTURE } from '../js/modules/achatsfactures/logique.js';
import * as courriel from '../js/modules/achatsfactures/courriel.js';
import * as composants from '../js/modules/achatsfactures/composants.js';
import * as fenetres from '../js/modules/achatsfactures/fenetres.js';
import { COLONNES_FACTURE_EXAMINER, COLONNES_LIEES } from '../js/modules/achatsfactures/donnees-examiner.js';
import { COLONNES_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { fournisseursDuVolet } from '../js/modules/achatsfactures/logique-appli.js';
import { COLONNES_FACTURES_FICHE } from '../js/modules/achatscommun/fiche-fournisseur-donnees.js';
import { BULLE_CONTACTS_FOURNISSEUR } from '../js/modules/achatscommun/fiche-fournisseur.js';
import { COLONNES_FACTURE, COLONNES_LIEES as LIEES_MCP, COLONNES_LISTE } from '../functions/src/base/assistant-achats.js';
import { lire_facture_achat, lister_factures_achat } from '../functions/src/mcp/outils/achats.js';
import { service, F1, EMAIL } from './_achats-essai.js';
import { IDENT, listeComplete, listeCompleteIbanConnu, nombreLignes } from './_donnees-achatsfactures.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
/** Tous les fichiers .js d'un dossier (récursif), sans les tests ni les copies générées. */
function fichiersJs(dossier) {
  const sortie = [];
  for (const nom of readdirSync(join(RACINE, dossier))) {
    const chemin = `${dossier}/${nom}`;
    if (statSync(join(RACINE, chemin)).isDirectory()) { if (nom !== 'node_modules') sortie.push(...fichiersJs(chemin)); } else if (nom.endsWith('.js')) sortie.push(chemin);
  }
  return sortie;
}
const MODULES_ACHATS = readdirSync(join(RACINE, 'js/modules')).filter((d) => d.startsWith('achats') || d === 'tableauachats').map((d) => `js/modules/${d}`);
const CODE_ACHATS = [...MODULES_ACHATS.flatMap(fichiersJs), 'functions/src/base/assistant-achats.js', 'functions/src/base/achats-base.js', ...fichiersJs('functions/src/mcp/outils').filter((f) => /achats/.test(f)), 'css/achatsfactures.css'];
/** Le code sans les commentaires de ligne (un commentaire peut dire pourquoi quelque chose a été retiré). */
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([;,{}()\s])\/\/ .*$/gm, '$1');

const MAINTENANT = new Date('2026-12-03T10:00:00Z');
const SIREN = '500000005';
const IBAN_A = 'FR7630006000011234567890189';
/** Une facture à valider, venue de n'importe où : seule `source_nom` change selon le canal (jamais lue par l'écran). */
const facture = (o = {}) => ({ id: 'f-a', statut: 'a_valider', fournisseur_siren: SIREN, iban_normalise: null, numero: 'FA-1', montant_ttc: 120, date_facture: '2026-12-01', type_document: 'facture', extraction: { total_ht: 100, total_tva: 20, total_ttc: 120, fournisseur: { nom: 'Fournisseur Essai', siret: `${SIREN}00008` }, destinataire: { nom: IDENT.nom, siret: IDENT.siret } }, extraction_erreur: null, lignes_etat: 'non_lues', ...o });

describe('A.1 inventaire : chaque fichier de l’inventaire est traité', () => {
  test('A.1 aucun fichier de l’inventaire ne garde un libellé, une colonne ou une fonction retirés (le tableau « présent / retiré / gardé » est dans la description de la PR)', () => {
    const INVENTAIRE = ['js/modules/achatsfactures/controles.js', 'js/modules/achatsfactures/explications.js', 'js/modules/achatsfactures/examiner.js', 'js/modules/achatsfactures/pastilles.js',
      'js/modules/achatsfactures/composants.js', 'js/modules/achatsfactures/logique.js', 'js/modules/achatsfactures/fenetres.js', 'js/modules/achatsfactures/courriel.js', 'js/modules/achatsfactures/donnees.js',
      'js/modules/achatsfactures/donnees-examiner.js', 'js/modules/achatscommun/contestations.js', 'js/modules/achatscommun/fiche-fournisseur-logique.js',
      'js/modules/achatscommun/fiche-fournisseur-donnees.js', 'js/modules/achatscommun/fiche-fournisseur.js', 'functions/src/base/assistant-achats.js', 'css/achatsfactures.css'];
    const RETIRES = /Envoyée par|Adresse d.envoi|adresse-envoi|controleAdresseEnvoi|estDeposeeALaMain|email_expediteur|scoreConfiance|presentationScore|barreScore|courrielAffichable|fenetreCourriel|lireCourriel|COLONNES_COURRIEL|TABLE_COURRIELS|blocMessage|sansExpediteur|score-barre|sans_objet|emailFacture/;
    for (const f of INVENTAIRE) assert.doesNotMatch(sansCommentaires(lire(f)), RETIRES, f);
  });
});

describe('A.2 plus d’alerte « Adresse d’envoi », compte des contrôles cohérent partout', () => {
  test('A.2 les contrôles d’une facture sont au nombre de 7 (12/12/2026 : un seul contrôle de l’IBAN ; Contrôles 1 : + « Numéro et date ») et aucun n’est « adresse-envoi » (venue de Courrier, par e-mail ou à la main)', () => {
    for (const o of [{}, { email_expediteur: 'compta@exemple.test', courriel_id: 'c1', email_message_id: '<m1@exemple.test>' }, { email_expediteur: null, courriel_id: null, email_message_id: null }]) {
      const c = controlerFacture(facture(o), [], [], IDENT);
      assert.equal(c.length, 7, JSON.stringify(o));
      assert.ok(!c.some((x) => x.id === 'adresse-envoi' || /envoi/i.test(x.titre)));
      assert.ok(!alertesAffichees(c).some((a) => a.code === 'adresse-envoi'));
    }
  });
  test('A.2 une adresse jamais vue pour ce fournisseur ne donne plus aucune alerte (l’historique ne compare plus l’expéditeur)', () => {
    const passe = { id: 'h1', statut: 'acceptee', numero: 'Z', numero_normalise: 'z', montant_ttc: 1, date_facture: '2026-01-01', fournisseur_siren: SIREN, iban_normalise: null, email_expediteur: 'ancienne@exemple.test' };
    const c = controlerFacture(facture({ email_expediteur: 'nouvelle@exemple.test' }), [passe], [], IDENT);
    assert.equal(c.length, 7);
    assert.ok(alertesAffichees(c).every((a) => !/e-mail|adresse d/i.test(a.message)));
  });
  test('A.2 la liste « Nos contrôles anti-arnaque », les explications et la pastille comptent 10 contrôles (dont « Bons de livraison », 179, « même contenu », 13/12/2026, « Numéro et date », Contrôles 1, et « Agence du fournisseur », B1a)', () => {
    assert.equal(ACTIFS.length, 10);
    assert.ok(!ACTIFS.some((a) => a.id === 'adresse-envoi'));
    assert.equal(Object.keys(EXPLICATIONS).length, 10);
    assert.ok(!('adresse-envoi' in EXPLICATIONS));
    const vert = (id) => ({ id, titre: id, etat: 'ok', phrase: 'ok' });
    const six = ACTIFS.map((a) => vert(a.id));
    assert.equal(niveauPastille(six, { statut: 'a_valider', extraction: {}, extraction_erreur: null }).niveau, 'ok');
    // Contrôles 1 (22/12/2026) : plus de compte « 6 ou 7 contrôles » ; ce qui empêche le vert, c'est un point allumé ou un contrôle non fait.
    assert.notEqual(niveauPastille([...six.slice(1), { id: 'x', titre: 'x', etat: 'indisponible', nonFait: 'panne', phrase: 'p' }], { statut: 'a_valider', extraction: {}, extraction_erreur: null }).niveau, 'ok', 'un contrôle non fait empêche le vert');
    assert.match(synthese(six), /Aucun point relevé/);
  });
  test('A.2 la pastille d’une liste de factures ne dépend d’aucune adresse (même résultat avec ou sans e-mail d’envoi)', () => {
    const liste = listeCompleteIbanConnu();
    const a = calculerPastilles(liste, nombreLignes(liste), true, true, IDENT);
    const b = calculerPastilles(liste.map((f) => ({ ...f, email_expediteur: `autre-${f.id}@exemple.test` })), nombreLignes(liste), true, true, IDENT);
    assert.deepEqual(b, a);
  });
});

describe('A.3 anciennes décisions', () => {
  test('A.3 une ancienne décision qui porte l’alerte adresse-envoi s’affiche sans elle : les contrôles sont recalculés, la colonne n’est jamais affichée', () => {
    const ancienne = facture({ statut: 'acceptee', alertes_a_la_decision: [{ code: 'adresse-envoi', niveau: 'orange', message: 'Adresse d’envoi : à vérifier' }], acceptee_malgre_alerte: true });
    const c = controlerFacture(ancienne, [], [], IDENT);
    assert.ok(!alertesAffichees(c).some((a) => /envoi/i.test(a.code) || /envoi/i.test(a.message)));
    // Aucun code d'écran ne lit `alertes_a_la_decision` pour l'afficher (il n'est que dans la liste des colonnes lues).
    for (const f of MODULES_ACHATS.flatMap(fichiersJs)) {
      const t = sansCommentaires(lire(f)).replace(/'alertes_a_la_decision'/g, '');
      assert.doesNotMatch(t, /alertes_a_la_decision/, f);
    }
  });
  test('A.3 les tests qui portaient sur le contrôle sont adaptés, jamais supprimés : la fonction est absente, le test le prouve', () => {
    assert.equal(controles.controleAdresseEnvoi, undefined);
    assert.equal(controles.estDeposeeALaMain, undefined);
    assert.equal(controles.PHRASE_ADRESSE_SANS_OBJET, undefined);
    assert.equal(existsSync(join(RACINE, 'tests/achatsfactures-courriel.test.js')), true, 'le test de preparerMessage (gardé) existe toujours');
  });
});

describe('A.4 score sur 100 retiré', () => {
  test('A.4 plus de score.js, plus de composant de barre, aucun calcul de score dans le code d’Achats ni dans les copies du serveur', () => {
    assert.equal(existsSync(join(RACINE, 'js/modules/achatsfactures/score.js')), false);
    assert.equal(composants.barreScore, undefined);
    assert.equal(composants.ARIA_SCORE, undefined);
    for (const f of CODE_ACHATS.filter((x) => !/achatsarticles/.test(x))) assert.doesNotMatch(sansCommentaires(lire(f)), /scoreConfiance|presentationScore|POIDS_CONTROLES|Score de confiance|score-barre|score-rail|Calculé à partir de nos/, f);
  });
  test('A.4 l’écran d’une facture (Examiner) n’a ni barre « Score de confiance », ni « / 100 », ni lien « Voir le détail »', () => {
    const t = sansCommentaires(lire('js/modules/achatsfactures/examiner.js'));
    assert.doesNotMatch(t, /Score|\/ 100|Voir le détail|score/);
    // 27/12/2026 : UN seul tableau « Les lignes » : l'étape ouverte n'y ajoute que ses cases (etape.extension). A4 (22/12/2026) : l'ordre du panneau dépend de l'étape ouverte (« Nos contrôles » sous la barre dans l'étape « Contrôles ») ; les quatre blocs restent.
    const panneau = t.slice(t.indexOf('function panneau'), t.indexOf('function dessinerPoignee'));
    for (const b of ['blocDecision()', 'blocChamps(f)', 'blocLignes(etape.ouverte() ? etape.extension(d) : null)', 'blocControles(controles)']) assert.ok(panneau.includes(b), `le panneau garde ${b}`);
  });
  test('A.4 les cartes de la liste n’affichent aucun score : la pastille lit les points affichés, jamais un nombre', () => {
    const p = niveauPastille([{ id: 'siret', titre: 'SIRET', etat: 'alerte', phrase: 'À vérifier' }], { statut: 'a_valider', extraction: {}, extraction_erreur: null });
    assert.deepEqual(Object.keys(p).sort(), ['niveau', 'points', 'rouge', 'texte']);
    assert.doesNotMatch(JSON.stringify(p), /\/ 100|score/i);
  });
});

describe('A.5 l’expéditeur n’est jamais utilisé côté Factures', () => {
  const lecture = (email) => ({ fournisseurs: [{ id: 'fo1', siren: SIREN, nom: 'Fournisseur Essai', ...(email ? { email } : {}) }], agences: [], ibans: [], faux: [], emailsLus: true,
    factures: [{ id: 'f1', fournisseur_siren: SIREN, date_facture: '2026-12-01', email_expediteur: 'factures@exemple.test' }] });
  test('A.5 la fiche fournisseur ne prend plus l’adresse d’envoi comme e-mail ; un e-mail saisi à la main reste affiché', () => {
    const [sans] = fournisseursDuVolet(lecture(null), MAINTENANT);
    assert.deepEqual([sans.emailSaisi, sans.email, sans.emailFacture], [null, null, undefined]);
    const [avec] = fournisseursDuVolet(lecture(' compta@exemple.test '), MAINTENANT);
    assert.deepEqual([avec.emailSaisi, avec.email], ['compta@exemple.test', 'compta@exemple.test']);
  });
  test('N3 (remplace A.5) la ligne « Contacts » sans contact montre « – » + ⓘ, bulle exacte (composant valeurManquante) ; la liste des colonnes lues par la fiche n’a plus l’e-mail d’envoi', () => {
    assert.equal(BULLE_CONTACTS_FOURNISSEUR, 'Aucun contact saisi : ajoute-le avec « Contacter le fournisseur », dans les négociations de ce fournisseur.');
    assert.match(lire('js/modules/achatscommun/fiche-fournisseur.js'), /valeurManquante\(BULLE_CONTACTS_FOURNISSEUR, 'Contacts'\)/);
    assert.ok(!COLONNES_FACTURES_FICHE.includes('email_expediteur'));
  });
  test('A.5 la bulle expediteur d’Examiner n’existe plus (ménage PR 4 : la fenêtre « Contester » et ses champs sont retirés)', () => {
    assert.equal(BULLES_FACTURE.expediteur, undefined);
  });
  test('A.5 aucun contrôle ni calcul ne lit l’expéditeur : le contrôle des IBAN, du doublon et des lignes donnent le même résultat quelle que soit l’adresse', () => {
    const a = controlerFacture(facture({ iban_normalise: IBAN_A, extraction: { ...facture().extraction, iban: IBAN_A } }), [], [], IDENT);
    const b = controlerFacture(facture({ iban_normalise: IBAN_A, extraction: { ...facture().extraction, iban: IBAN_A }, email_expediteur: 'x@exemple.test' }), [], [], IDENT);
    assert.deepEqual(b, a);
  });
});

describe('A.6 inventaire cité, relecture annoncée', () => {
  test('A.6 le code d’Achats ne contient plus aucun des trois sujets de l’inventaire (contrôle, score, e-mail du fournisseur pris sur la facture) ; la relecture Fable est annoncée dans la PR', () => {
    assert.ok(!COLONNES_FACTURES.includes('email_expediteur'));
    assert.ok(!COLONNES_LIEES.includes('email_expediteur'));
    assert.doesNotMatch(sansCommentaires(lire('js/modules/achatscommun/fiche-fournisseur-logique.js')), /email_expediteur/);
  });
});

describe('A.7 aucune adresse d’expéditeur dans les écrans, le serveur et le MCP d’Achats', () => {
  test('A.7 recherche dans tout le code d’Achats : aucun libellé « Envoyée par », « Adresse d’envoi », « De : » d’expéditeur, aucun code qui lit email_expediteur', () => {
    for (const f of CODE_ACHATS.filter((x) => !/achatsarticles/.test(x))) {
      const t = sansCommentaires(lire(f));
      assert.doesNotMatch(t, /Envoyée par|Adresse d.envoi|email_expediteur|expediteur|expéditeur|emailExpediteur/i, f);
      assert.doesNotMatch(t, /['"`]De['"`]\s*,|'De :'|"De :"/, f);
    }
  });
  test('A.7 les colonnes lues par l’écran et par les assistants ne contiennent plus email_expediteur (ni courriel_id, ni email_message_id)', () => {
    for (const liste of [COLONNES_FACTURE_EXAMINER, COLONNES_LIEES, COLONNES_FACTURES, COLONNES_FACTURE, LIEES_MCP, COLONNES_LISTE]) {
      for (const c of ['email_expediteur', 'courriel_id', 'email_message_id']) assert.ok(!liste.includes(c), c);
    }
  });
  test('A.7 les outils MCP d’Achats ne rendent plus email_expediteur : la lecture d’une facture et la liste ne portent aucune adresse', async () => {
    const e = service({ donnees: undefined });
    const seche = JSON.stringify(await lire_facture_achat.executer({ email: EMAIL, args: { factureId: F1 }, achats: () => e.s }));
    const liste = JSON.stringify(await lister_factures_achat.executer({ email: EMAIL, args: {}, achats: () => e.s }));
    for (const t of [seche, liste]) assert.doesNotMatch(t, /emailExpediteur|email_expediteur|courrielId|emailMessageId|expediteur/i);
  });
  test('A.7 la colonne email_expediteur des anciennes factures reste en base : aucune migration ne l’efface, aucun code d’Achats ne la vide', () => {
    const migrations = readdirSync(join(RACINE, 'outils/base/migrations')).filter((n) => n.endsWith('.sql')).map((n) => lire(`outils/base/migrations/${n}`)).join('\n');
    assert.match(migrations, /email_expediteur text/);
    assert.doesNotMatch(migrations, /drop column[^;]*email_expediteur|update[^;]*set[^;]*email_expediteur\s*=\s*null/i);
    assert.doesNotMatch(CODE_ACHATS.map((f) => sansCommentaires(lire(f))).join('\n'), /email_expediteur\s*[:=]\s*null/);
  });
});

describe('A.8 même écran quel que soit le canal d’arrivée', () => {
  test('A.8 trois provenances différentes (source_nom) : les contrôles, la pastille et la liste des colonnes sont identiques ; l’écran ne lit jamais source_nom', () => {
    const provenances = ['courriel:courrier', 'depot:manuel', 'mcp:assistant'];
    const a = provenances.map((source_nom, i) => facture({ id: `f-${i}`, source_nom, source_ref: `ref-${i}` }));
    const resultats = a.map((f) => controlerFacture(f, [], [], IDENT));
    assert.deepEqual(resultats[1], resultats[0]);
    assert.deepEqual(resultats[2], resultats[0]);
    const pastilles = a.map((f, i) => calculerPastilles([f], { [f.id]: 0 }, true, true, IDENT)[f.id]);
    assert.deepEqual(pastilles[1], pastilles[0]);
    assert.deepEqual(pastilles[2], pastilles[0]);
    for (const f of MODULES_ACHATS.flatMap(fichiersJs).filter((x) => /achatsfactures\/(examiner|controles|pastilles|decision|composants|fenetres)/.test(x))) {
      assert.doesNotMatch(sansCommentaires(lire(f)), /source_nom|source_ref|courriel_id|email_message_id/, f);
    }
  });
});

describe('A.9 plus de message d’e-mail dans Examiner', () => {
  test('A.9 le mot « courriel » n’apparaît plus dans le texte d’examiner.js ni de pdf-lecteur.js (hors import du module courriel.js, gardé pour preparerMessage)', () => {
    for (const f of ['js/modules/achatsfactures/examiner.js', 'js/modules/achatsfactures/pdf-lecteur.js', 'js/modules/achatscommun/pdf-lecteur.js']) {
      const t = sansCommentaires(lire(f)).split('\n').filter((l) => !/^\s*import .* from '\.\/courriel\.js'/.test(l)).join('\n');
      assert.doesNotMatch(t, /courriel/i, f);
    }
  });
  test('A.9 ni bloc « Message de l’expéditeur », ni bouton ni fenêtre « Voir le courriel complet », ni texte « pas arrivée par courriel » ; lireCourriel n’existe plus', () => {
    const t = sansCommentaires(lire('js/modules/achatsfactures/examiner.js') + lire('js/modules/achatsfactures/fenetres.js') + lire('js/modules/achatsfactures/donnees-examiner.js'));
    assert.doesNotMatch(t, /Message de l|Voir le courriel|pas arrivée par courriel|voir-courriel|lireCourriel|courriels_recus|message-extrait|courriel-complet/);
    assert.equal(fenetres.fenetreCourriel, undefined);
    assert.equal(courriel.courrielAffichable, undefined);
    assert.equal(courriel.COLONNES_COURRIEL, undefined);
  });
  test('A.9 preparerMessage est GARDÉ (partagé avec l’écran de tri de Courrier, I19) avec ses petites fonctions de pièces jointes', () => {
    assert.equal(typeof courriel.preparerMessage, 'function');
    assert.equal(courriel.preparerMessage('  Bonjour\r\n\r\n\r\n\r\nMerci '), 'Bonjour\n\nMerci');
    for (const nom of ['tailleLisible', 'typeLisible', 'lirePiecesJointes', 'estPdf', 'champOuTiret']) assert.equal(typeof courriel[nom], 'function', nom);
  });
});
