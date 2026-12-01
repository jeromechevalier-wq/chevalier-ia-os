// PR A17 (29/11/2026) : les clés métier sous cadenas. La base les refuse (migration 020, test outils/base/tests/22_cles_metier.sql) ; l'écran est FIGÉ :
// la constante CHAMPS_SOUS_CADENAS (js/modules/achatscommun/cles-metier.js) dit ce que dit la base, comparée au fichier tests/fixtures/cles-metier.json (K9),
// lui-même comparé à la base par le test 22. Aucun réseau, aucune donnée réelle. L'écran lui-même : tests/e2e/achatsfactures-appli.spec.js (K10).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { CHAMPS_SOUS_CADENAS, PHRASE_SIREN, PHRASE_SIRET, PHRASE_ARTICLE_FOURNISSEUR, PHRASE_CODE_CHANTIER, champSousCadenas, cadenasFerme, valeurVide } from '../js/modules/achatscommun/cles-metier.js';
import { CHAMPS_SOUS_CADENAS as DEPUIS_LE_VOLET, preparerModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi } from '../js/modules/achatsfactures/logique-appli.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const FIXTURE = JSON.parse(lire('tests/fixtures/cles-metier.json'));
const sql = (t) => t.replaceAll('\'', '\'\''); // une phrase telle qu'elle s'écrit dans un fichier SQL

describe('K9 la constante de l’écran = ce que dit la base', () => {
  test('K9 CHAMPS_SOUS_CADENAS est exactement tests/fixtures/cles-metier.json ; le volet donne la même constante', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(CHAMPS_SOUS_CADENAS)), FIXTURE);
    assert.equal(DEPUIS_LE_VOLET, CHAMPS_SOUS_CADENAS);
    assert.ok(Object.isFrozen(CHAMPS_SOUS_CADENAS) && Object.isFrozen(CHAMPS_SOUS_CADENAS.articles_fournisseur.reference), 'figée');
  });

  test('K9 la migration 020 et le test 22 écrivent les mêmes phrases et les mêmes règles (la SIREN vient de 013, inchangée)', () => {
    const m020 = lire('outils/base/migrations/020_cles_metier.sql');
    const t22 = lire('outils/base/tests/22_cles_metier.sql');
    assert.ok(m020.includes(`'tant_que_vide',\n         '${sql(PHRASE_SIRET)}'`), 'SIRET dans 020');
    assert.ok(m020.includes(`'lu_sur_facture', 'non',\n         '${sql(PHRASE_ARTICLE_FOURNISSEUR)}'`), 'article dans 020');
    assert.match(m020, /unnest\(array\['fournisseur_id', 'reference', 'designation', 'unite'\]\)/);
    assert.ok(lire('outils/base/migrations/013_mode_d_emploi.sql').includes(`'${sql(PHRASE_SIREN)}'`), 'SIREN dans 013');
    for (const [objet, champs] of Object.entries(FIXTURE)) {
      for (const [champ, { modifiable, phrase }] of Object.entries(champs)) {
        assert.ok(t22.includes(`"${champ}": { "modifiable": "${modifiable}", "phrase": "${sql(phrase)}" }`), `${objet}.${champ} dans le test 22`);
      }
    }
    // Les déclencheurs posés par 020 suivent la même liste : SIRET et SIREN « tant_que_vide », l'article « toujours ».
    assert.match(m020, /on public\.etablissements_fournisseur\s+for each row execute function public\.cle_metier_garde\('tant_que_vide', 'siret'\)/);
    assert.match(m020, /on public\.articles_fournisseur\s+for each row execute function public\.cle_metier_garde\('toujours', 'fournisseur_id', 'reference', 'designation', 'unite'\)/);
    assert.match(m020, /on public\.fournisseurs\s+for each row execute function public\.cle_metier_garde\('tant_que_vide', 'siren'\)/);
    // A40 (29/11/2026) : le code des chantiers est cadenassé par 025 (pas par 020) ; la liste « en attente » du test 22 est vide.
    assert.doesNotMatch(m020, /on public\.chantiers/);
    const m025 = lire('outils/base/migrations/025_code_chantier_fige.sql');
    assert.match(m025, /on public\.chantiers\s+for each row execute function public\.cle_metier_garde\('toujours', 'code'\)/);
    assert.ok(m025.includes(`'calcule', 'non',\n         '${sql(PHRASE_CODE_CHANTIER)}'`), 'code du chantier dans 025');
    assert.match(t22, /v_attente text\[\] := array\[\]::text\[\]/);
  });

  test('K9 les phrases n’emploient que les mots permis (aucun mot technique à l’écran)', () => {
    for (const p of [PHRASE_SIREN, PHRASE_SIRET, PHRASE_ARTICLE_FOURNISSEUR, PHRASE_CODE_CHANTIER]) {
      assert.doesNotMatch(p, /clé métier|cle_metier|libellé/i, p);
      assert.ok(p.length >= 10 && p.endsWith('.'), p);
    }
  });
});

describe('K10 (logique) l’écran figé : cadenas avec ou sans mode d’emploi', () => {
  const FOURNISSEUR = [{ cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: 'Fournisseur fictif' }, { cle: 'siren', champBase: 'siren', libelle: 'SIREN', valeur: '500000005' }];
  const ARTICLE = ['fournisseur_id', 'reference', 'designation', 'unite'].map((c) => ({ cle: c, champBase: c, libelle: c, valeur: 'x', modifiable: true }));

  test('K10 sans mode d’emploi (maison de Jérôme, ancienne base) : SIREN rempli et article du fournisseur portent leur cadenas et la phrase figée', () => {
    for (const mode of [null, preparerModeEmploi([], [])]) {
      const f = lignesSelonModeEmploi(mode, 'fournisseurs', FOURNISSEUR);
      assert.deepEqual(f.map((l) => l.cadenas ?? null), [null, PHRASE_SIREN]);
      const a = lignesSelonModeEmploi(mode, 'articles_fournisseur', ARTICLE);
      assert.ok(a.every((l) => l.modifiable === false && l.cadenas === PHRASE_ARTICLE_FOURNISSEUR));
      const s = lignesSelonModeEmploi(mode, 'etablissements_fournisseur', [{ cle: 'siret-ag1', champBase: 'siret', libelle: 'SIRET', valeur: '50000000500008' }]);
      assert.equal(s[0].cadenas, PHRASE_SIRET);
    }
  });

  test('K10 « tant_que_vide » : un SIRET ou un SIREN vide reste sans cadenas (même objet rendu) ; rempli : cadenas', () => {
    const vides = [{ cle: 'siret-ag1', champBase: 'siret', libelle: 'SIRET', valeur: '—' }];
    assert.equal(lignesSelonModeEmploi(null, 'etablissements_fournisseur', vides), vides);
    assert.equal(lignesSelonModeEmploi(null, 'fournisseurs', [FOURNISSEUR[0], { ...FOURNISSEUR[1], valeur: '  ' }])[1].cadenas, undefined);
    assert.equal(cadenasFerme(champSousCadenas('etablissements_fournisseur', 'siret'), ''), false);
    assert.equal(cadenasFerme(champSousCadenas('etablissements_fournisseur', 'siret'), '50000000500008'), true);
    assert.equal(cadenasFerme(champSousCadenas('articles_fournisseur', 'unite'), '—'), true, '« non » : toujours fermé');
    assert.equal(cadenasFerme(null, 'x'), false);
    assert.ok(valeurVide(null) && valeurVide('—') && valeurVide(' ') && !valeurVide('0'));
    assert.equal(champSousCadenas('chantiers', 'code')?.modifiable, 'non', 'A40 : le code d’un chantier ne change jamais');
    assert.equal(cadenasFerme(champSousCadenas('chantiers', 'code'), '—'), true, 'A40 : fermé même vide (« Attribué automatiquement »)');
    assert.equal(champSousCadenas('fournisseurs', 'toString'), null);
  });

  test('K10 la constante l’emporte sur le mode d’emploi du jour (jamais un cadenas qui apparaît ou disparaît) ; le reste du mode d’emploi reste lu en direct', () => {
    const mode = preparerModeEmploi([{ objet: 'fournisseurs', creer: true }, { objet: 'articles_fournisseur', creer: false, phrase_sans_creer: 'Phrase fictive : pas de création.' }], [
      { objet: 'fournisseurs', champ: 'siren', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
      { objet: 'fournisseurs', champ: 'nom', modifiable: 'non', phrase_cadenas: 'Phrase fictive du nom, venue de la base.', archive_le: null },
      { objet: 'articles_fournisseur', champ: 'designation', modifiable: 'non', phrase_cadenas: 'Autre phrase fictive, venue de la base.', archive_le: null },
    ]);
    const f = lignesSelonModeEmploi(mode, 'fournisseurs', FOURNISSEUR);
    assert.deepEqual(f.map((l) => l.cadenas), ['Phrase fictive du nom, venue de la base.', PHRASE_SIREN]);
    assert.equal(lignesSelonModeEmploi(mode, 'articles_fournisseur', ARTICLE)[2].cadenas, PHRASE_ARTICLE_FOURNISSEUR);
    // Une saisie ne garde jamais un champ figé.
    assert.deepEqual(saisieSelonModeEmploi(null, 'articles_fournisseur', ARTICLE, { reference: 'X', designation: 'Y', autre: 'Z' }), {});
  });

  test('K10 le volet : SIRET de chaque agence par la règle des agences, bulle de la liste Articles, fiche article (Désignation, fournisseur) ; un seul composant de cadenas', () => {
    const volet = lire('js/modules/achatsfactures/volet.js');
    // A53 (29/11/2026) : la fiche fournisseur (et ses lignes SIRET) est déplacée dans achatscommun/fiche-fournisseur.js, la même sur l'écran Fournisseurs.
    assert.match(lire('js/modules/achatscommun/fiche-fournisseur.js'), /lignesSelonModeEmploi\(modeEmploi, 'etablissements_fournisseur'/);
    assert.match(volet, /creerFicheFournisseur\(\{ donnees, rechargerFournisseurs, dessiner: \(\) => dessiner\(\), surEcriture: \(\) => surEcriture\(\), vivant: \(\) => vivant, lireModeEmploi: \(\) => modeEmploi, racine: \(\) => corps \}\)/);
    // PR A18 : la bulle est sur le titre de la partie « Articles des fournisseurs » (l'onglet Articles a deux parties).
    assert.match(volet, /dataset: \{ role: 'partie-articles' \} \}, h\('h3', \{ class: 'af-titre-sec' \}, 'Articles des fournisseurs',\s*bulleCadenas\(PHRASE_ARTICLE_FOURNISSEUR, 'Articles', 'articles'\)/);
    assert.match(volet, /\{ cle: 'fournisseur', champBase: 'fournisseur_id', libelle: 'Fournisseur'/);
    assert.match(volet, /libelle: 'Désignation', valeur: x\.designation/);
    const fiche = lire('js/modules/achatscommun/fiche.js'); // A53 : fiche.js est déplacée dans achatscommun (la même sur l'écran Fournisseurs)
    assert.match(fiche, /import \{ bulleCadenas \} from '\.\.\/achatscommun\/cadenas\.js';/);
    // PR A18 : une seule bulle d'information reste dans la fiche, celle de « Modifier » grisé (ce n'est pas un cadenas).
    assert.deepEqual(fiche.match(/iconeInfo\([^)]*\)/g), ["iconeInfo(modifierBloque, 'Modifier')"], 'la fiche n’a plus sa propre copie du cadenas');
    const cadenas = lire('js/modules/achatscommun/cadenas.js');
    assert.match(cadenas, /b\.dataset\.role = 'cadenas'/);
    assert.match(cadenas, /icone\('lock', \{ taille: 14 \}\)/);
  });
});
