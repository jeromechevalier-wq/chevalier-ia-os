// Devis 0.2.0, PR 3c-2 (28/11/2026) : règles pures du bloc « Composants de l'ouvrage » et de la fiche d'un ouvrage (fiche-logique.js, logique.js), sans navigateur.
// Règle du 28/11/2026 : aucun calcul de prix d'ouvrage dans le navigateur ; ces tests le verrouillent aussi par la lecture des fichiers.
// Données fictives : « Prise double » (100 € d'achat, marge 20 → 120,00 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as L from '../js/modules/devisbase/logique.js';
import * as F from '../js/modules/devisbase/fiche-logique.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const article = (x = {}) => L.preparerArticle({ id: 'a1', libelle: 'Prise double', unite: 'u', type: 'fourniture', prixAchat: '100.00', marge: '20', prixVente: '120.00', actif: true, ...x });
const CATALOGUE = [
  article(),
  article({ id: 'a2', libelle: 'Prise simple', prixVente: '60.00' }),
  article({ id: 'a3', libelle: 'Prise étanche désactivée', actif: false }),
  article({ id: 'o1', libelle: 'Pose de prises', type: 'ouvrage', prixAchat: null }),
  article({ id: 'o2', libelle: 'Prise en ouvrage', type: 'ouvrage', prixAchat: null }),
  article({ id: 't1', libelle: 'Prise : mention', type: 'texte', prixAchat: null }),
];

describe('O1 fiche d\'un ouvrage : champs cachés, aide, création', () => {
  test('O1 Prix d\'achat HT et Marge (%) cachés pour un ouvrage, jamais envoyés ; un article simple garde tous ses champs', () => {
    assert.ok(!F.champsVisibles('ouvrage').includes('prixAchat'));
    assert.ok(!F.champsVisibles('ouvrage').includes('marge'));
    assert.ok(F.champsVisibles('ouvrage').includes('unite'));
    assert.deepEqual(F.champsCaches('ouvrage'), ['prixAchat', 'marge']);
    assert.deepEqual(F.champsCaches('fourniture'), []);
    assert.deepEqual(F.champsCaches('texte'), ['unite', 'prixAchat']);
    const cree = F.articleACreer({ libelle: 'Pose de prises', familleId: 'f3', unite: 'u', prixAchat: '100', marge: '20' }, 'ouvrage');
    assert.ok(!('prixAchat' in cree) && !('marge' in cree) && !('type' in cree));
    assert.equal(cree.libelle, 'Pose de prises');
    const patch = F.patchArticle({ libelle: 'Pose', prixAchat: '5', marge: '9' }, article({ type: 'ouvrage', prixAchat: null }), 'ouvrage');
    assert.ok(!('prixAchat' in patch) && !('marge' in patch));
  });
  test('O1 un ouvrage enregistré reste affiché comme ouvrage, même si l\'on choisit une autre famille (le serveur refuse le changement)', () => {
    assert.equal(F.typeAffiche('fourniture', 'ouvrage'), 'ouvrage');
    assert.equal(F.typeAffiche('ouvrage', 'fourniture'), 'ouvrage');
    assert.equal(F.typeAffiche('fourniture', ''), 'fourniture');
    assert.equal(F.AIDE_COMPOSANTS_APRES, 'Tu ajouteras ses composants juste après l’enregistrement.');
  });
  test('O1 « Les ouvrages arrivent plus tard. » a disparu de l\'écran', () => {
    assert.ok(!('MESSAGE_OUVRAGE' in F));
    for (const f of readdirSync(new URL('../js/modules/devisbase/', import.meta.url))) assert.doesNotMatch(lire(`js/modules/devisbase/${f}`), /ouvrages arrivent plus tard/i, f);
  });
});

describe('O2 recherche d\'un composant', () => {
  test('O2 actifs seulement, ni ouvrage ni texte, ni l\'ouvrage lui-même, ni un composant déjà là ; 8 au plus ; saisie vide : rien', () => {
    const ids = (r) => r.map((a) => a.id);
    assert.deepEqual(ids(F.resultatsComposants(CATALOGUE, 'Prise', 'o1')), ['a1', 'a2']);
    assert.deepEqual(ids(F.resultatsComposants(CATALOGUE, 'prise', 'o1', ['a1'])), ['a2']);
    assert.deepEqual(ids(F.resultatsComposants(CATALOGUE, 'etanche', 'o1')), []);
    assert.deepEqual(F.resultatsComposants(CATALOGUE, '   ', 'o1'), []);
    const beaucoup = Array.from({ length: 12 }, (_, i) => article({ id: `p${i}`, libelle: `Prise ${i}` }));
    assert.equal(F.resultatsComposants(beaucoup, 'Prise', 'o1').length, F.MAX_RESULTATS_COMPOSANTS);
    assert.equal(F.MAX_RESULTATS_COMPOSANTS, 8);
  });
  test('O2 chaque résultat : unité · prix de vente rendu par le service ; aucun résultat : la phrase de 0.1.0', () => {
    assert.equal(F.detailResultat(CATALOGUE[0]), `u · ${L.euros(120)}`);
    assert.equal(F.detailResultat(article({ unite: 'm2', prixVente: null })), 'm² · —');
    assert.equal(F.MESSAGE_AUCUN_COMPOSANT_TROUVE, 'Aucun article actif ne correspond (un ouvrage ne peut pas en contenir un autre).');
  });
});

describe('O3 quantité', () => {
  test('O3 « 2 » et « 2,000 » sont pareils (aucun appel) ; une saisie illisible ou vide n\'est jamais pareille', () => {
    assert.equal(F.memeQuantite('2,000', 2), true);
    assert.equal(F.memeQuantite(' 2 ', '2.000'), true);
    assert.equal(F.memeQuantite('2,5', 2), false);
    assert.equal(F.memeQuantite('abc', 2), false);
    assert.equal(F.memeQuantite('', 2), false);
  });
  test('O3 affichage : virgule française, 3 décimales au plus', () => {
    assert.equal(F.texteQuantite(2.5), '2,5');
    assert.equal(F.texteQuantite('1.000'), '1');
    assert.equal(F.texteQuantite(null), '');
  });
});

describe('O5 et O6 : affichage des nombres du service, sans calcul', () => {
  test('O5 le résumé montre les nombres reçus tels quels, dans l\'ordre et avec les mots de 0.1.0 ; « — » si absent', () => {
    const lignes = F.lignesResume({ prixAchat: 999, prixVente: 999, margeBrute: 0, tauxMarge: 22.73 });
    assert.deepEqual(lignes.map((l) => l[1]), ['Prix de vente HT', 'Déboursé sec HT', 'Marge brute HT', 'Taux de marge']);
    assert.equal(lignes[0][2], L.euros(999));
    assert.equal(lignes[1][2], L.euros(999));
    assert.equal(lignes[3][2], L.pourcent(22.73));
    assert.deepEqual(F.lignesResume(null).map((l) => l[2]), ['—', '—', '—', '—']);
  });
  test('O5 preparerArticle garde l\'objet `ouvrage` en nombres, sans le recalculer ; prix d\'achat montré = celui du service ; un article simple est inchangé', () => {
    const o = L.preparerArticle({ id: 'o1', libelle: 'Pose', type: 'ouvrage', prixAchat: null, prixVente: '999.00', ouvrage: { prixAchat: '999.00', prixVente: '999.00', margeBrute: '0', tauxMarge: '0', nombreComposants: 2, alertes: ['A'] } });
    assert.deepEqual(o.ouvrage, { prixAchat: 999, prixVente: 999, margeBrute: 0, tauxMarge: 0, nombreComposants: 2, alertes: ['A'] });
    assert.equal(L.prixAchatMontre(o), 999);
    assert.equal(L.prixAchatMontre(article()), 100);
    assert.ok(!('ouvrage' in article()));
    const csv = L.articlesCsv([o], []);
    assert.match(csv, /999/);
  });
  test('O6 mention en rouge : « (article désactivé) » si inactif, « (article introuvable) » sans libellé, sinon rien', () => {
    assert.equal(F.mentionComposant({ libelle: 'Prise', actif: false }), '(article désactivé)');
    assert.equal(F.mentionComposant({ libelle: '', actif: true }), '(article introuvable)');
    assert.equal(F.mentionComposant({ libelle: 'Prise', actif: true }), '');
  });
  test('O5 test statique : calculerOuvrage et erreursOuvrage absents de js/modules/devisbase/ ; prixVenteArticle absent de composition-ouvrage.js', () => {
    for (const f of readdirSync(new URL('../js/modules/devisbase/', import.meta.url))) {
      assert.doesNotMatch(sansCommentaires(lire(`js/modules/devisbase/${f}`)), /calculerOuvrage|erreursOuvrage/, f);
    }
    assert.doesNotMatch(lire('js/modules/devisbase/composition-ouvrage.js'), /prixVenteArticle/);
  });
});

describe('O10 et O14 : une porte, une file', () => {
  test('O14 le bloc ne parle au service que par donnees.js (aucun nom d\'action, aucun appel réseau)', () => {
    const t = lire('js/modules/devisbase/composition-ouvrage.js');
    assert.doesNotMatch(t, /httpsCallable|firebase-|['"`](ajouter|modifier|retirer)_composant['"`]|['"`]lire_ouvrage['"`]/);
    assert.match(t, /D\.ajouterComposant\(/);
    assert.match(t, /D\.modifierComposant\(/);
    assert.match(t, /D\.retirerComposant\(/);
  });
  test('O10 une file : chaque geste part avec l\'attendu rendu par le précédent ; Enregistrer de la fiche attend la file', () => {
    const t = lire('js/modules/devisbase/composition-ouvrage.js');
    assert.match(t, /function enchainer\(/);
    assert.match(t, /poserAttendu\(r\.article\.modifieLe\)/);
    assert.match(lire('js/modules/devisbase/fiche-article.js'), /await composition\?\.attendre\(\)/);
  });
  test('O4 retrait par retirerAvecAnnulation, tel quel (confirmation, puis « Annuler ») ; js/os/retrait.js n\'est pas modifié ici', () => {
    const t = lire('js/modules/devisbase/composition-ouvrage.js');
    assert.match(t, /retirerAvecAnnulation\(/);
    assert.match(t, /titre: 'Retirer ce composant \?'/);
    assert.match(t, /messageFait: 'Composant retiré'/);
    assert.equal(F.MESSAGE_ECHEC_RETRAIT, 'Le composant n’a pas pu être retiré.');
  });
});

describe('O16 article enregistré qui devient ouvrage : avertissement (relecture Fable)', () => {
  test('O16.1 la phrase dit le prix d\'achat effacé et le passage sans retour, seulement pour un article enregistré, non ouvrage, qui passe en type ouvrage', () => {
    assert.equal(F.avertissementOuvrage(article(), 'ouvrage'), `Cet article devient un ouvrage : son prix d’achat (${L.euros(100)}) sera effacé, et il ne pourra plus redevenir un article simple.`);
    assert.equal(F.avertissementOuvrage(article({ prixAchat: null }), 'ouvrage'), 'Cet article devient un ouvrage : il ne pourra plus redevenir un article simple.');
    assert.equal(F.avertissementOuvrage(null, 'ouvrage'), '', 'création : l\'aide habituelle');
    assert.equal(F.avertissementOuvrage(article({ type: 'ouvrage', prixAchat: null }), 'ouvrage'), '', 'déjà un ouvrage');
    assert.equal(F.avertissementOuvrage(article(), 'fourniture'), '');
    assert.equal(F.avertissementOuvrage(article(), 'texte'), '');
    assert.deepEqual([F.TITRE_TRANSFORMER, F.LIBELLE_TRANSFORMER], ['Transformer en ouvrage ?', 'Transformer en ouvrage']);
  });
});
