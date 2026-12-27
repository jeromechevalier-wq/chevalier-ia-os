// TEST ANTI-COPIE (27/12/2026) : les petits morceaux que chaque module recopiait vivent dans la boîte à outils (js/os/formats-communs.js et js/os/outils-ecran.js).
// Pour chaque morceau M1 à M7, on cherche son motif dans js/ et on compare à la liste d'exceptions écrite ICI.
//   - un fichier qui a le motif sans être dans la liste : ROUGE (une copie neuve ; utilise la brique) ;
//   - un fichier de la liste qui n'a plus le motif : ROUGE aussi (retire sa ligne et baisse `max` : la liste ne fait que raccourcir) ;
//   - `max` : le nombre maximum d'exceptions du morceau. Le faire monter est un écart à une décision écrite : PR en brouillon, relecture obligatoire, jamais fusionnée seule.
// Les motifs sont ceux des compteurs de départ (mêmes textes que `git grep` dans js/). À la création, la liste contient tout l'existant.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

// Les raisons d'une exception.
const BRIQUE = 'la brique';
const SERVEUR = 'copié vers le serveur';   // scripts/preparer-fonctions.js le recopie tel quel : il ne peut pas importer la boîte à outils
const A_PASSER = 'pas encore passé';       // passera sur la brique s'il rend exactement la même chose ; sinon sa raison deviendra « rend autre chose »
const AUTRE = 'rend autre chose';          // regardé (PR 1B : Visites, Échéances, Rentabilité) : la brique ne rend pas exactement la même chose, la copie reste ; le détail est écrit sur la ligne
const RAISONS = [BRIQUE, SERVEUR, A_PASSER, AUTRE];

const MORCEAUX = [
  {
    id: 'M1',
    quoi: 'Charger la feuille de style du module',
    motif: /function ajouterFeuille[A-Za-z]*\(/,
    brique: 'chargerFeuille (js/os/outils-ecran.js)',
    max: 29,
    exceptions: {
      'js/modules/achatsarticles/ecrans.js': A_PASSER,
      'js/modules/achatschantiers/ecrans.js': A_PASSER,
      'js/modules/achatscommun/chantier-gestes.js': A_PASSER,
      'js/modules/achatsfactures/ecrans.js': A_PASSER,
      'js/modules/achatsfournisseurs/ecrans.js': A_PASSER,
      'js/modules/automatisations/ecrans.js': A_PASSER,
      'js/modules/courrier/ecrans.js': A_PASSER,
      'js/modules/devis/index.js': A_PASSER,
      'js/modules/devisbase/ecrans.js': A_PASSER,
      'js/modules/mcp/ecrans.js': A_PASSER,
      'js/modules/pilotage/ecrans.js': A_PASSER,
      'js/modules/previsionnel/ecrans.js': A_PASSER,
      'js/modules/rdv/ecrans.js': A_PASSER,
      'js/modules/reseauxsociaux/carte-ecran.js': A_PASSER,
      'js/modules/reseauxsociaux/ecrans.js': A_PASSER,
      'js/modules/reseauxsociaux/idees-ecran.js': A_PASSER,
      'js/modules/reseauxsociaux/import-ecran.js': A_PASSER,
      'js/modules/reseauxsociaux/inspirations-ecran.js': A_PASSER,
      'js/modules/reseauxsociaux/posts-ecran.js': A_PASSER,
      'js/modules/reseauxsociaux/relations-ecran.js': A_PASSER,
      'js/modules/tableauachats/decision-fiche.js': A_PASSER,
      'js/modules/tableauachats/ecrans.js': A_PASSER,
      'js/modules/tableauachats/une-page.js': A_PASSER,
      'js/modules/tableaudebord/ecrans.js': A_PASSER,
      'js/modules/tresorerie/feuille.js': A_PASSER,
      'js/modules/veille/ecrans.js': A_PASSER,
      'js/os/case-fiche/case-fiche.js': A_PASSER,
      'js/os/feuille-excel.js': A_PASSER,
      'js/os/historique-gabarit.js': A_PASSER,
    },
  },
  {
    id: 'M2',
    quoi: 'Rond de chargement écrit à la main',
    motif: "class: 'rond-chargement'",
    brique: 'chargement (js/os/outils-ecran.js)',
    max: 52,
    exceptions: {
      'js/main.js': A_PASSER,
      'js/modules/achatsarticles/ecran.js': A_PASSER,
      'js/modules/achatsarticles/fiche-article.js': A_PASSER,
      'js/modules/achatsarticles/rapprochement.js': A_PASSER,
      'js/modules/achatschantiers/composants.js': A_PASSER,
      'js/modules/achatschantiers/fiche-chantier.js': A_PASSER,
      'js/modules/achatscommun/courbe-groupe.js': A_PASSER,
      'js/modules/achatscommun/pdf-lecteur.js': A_PASSER,
      'js/modules/achatsfactures/composants.js': A_PASSER,
      'js/modules/achatsfactures/ecran-historique.js': A_PASSER,
      'js/modules/achatsfactures/onglet-fournisseur.js': A_PASSER,
      'js/modules/achatsfournisseurs/ecran.js': A_PASSER,
      'js/modules/console/detail.js': A_PASSER,
      'js/modules/console/ecran.js': A_PASSER,
      'js/modules/courrier/acces.js': A_PASSER,
      'js/modules/crm/accueil.js': A_PASSER,
      'js/modules/crm/affaires.js': A_PASSER,
      'js/modules/crm/organisations.js': A_PASSER,
      'js/modules/crm/personnes.js': A_PASSER,
      'js/modules/devis/bordereau.js': A_PASSER,
      'js/modules/devis/editeur-ecran.js': A_PASSER,
      'js/modules/devis/index.js': A_PASSER,
      'js/modules/devis/liste-ecran.js': A_PASSER,
      'js/modules/devis/onglet-affaire.js': A_PASSER,
      'js/modules/devis/pdf-attente.js': A_PASSER,
      'js/modules/devis/pdf-indicateur.js': A_PASSER,
      'js/modules/devis/relances-ecran.js': A_PASSER,
      'js/modules/devis/statistiques-ecran.js': A_PASSER,
      'js/modules/devis/vocabulaire-ecran.js': A_PASSER,
      'js/modules/devisbase/ecran.js': A_PASSER,
      'js/modules/devisbase/reglages-familles.js': A_PASSER,
      'js/modules/pilotage/ecran.js': A_PASSER,
      'js/modules/previsionnel/acces.js': A_PASSER,
      'js/modules/previsionnel/panneau-document.js': A_PASSER,
      'js/modules/projets/modeles.js': A_PASSER,
      'js/modules/projets/paiements.js': A_PASSER,
      'js/modules/projets/projets.js': A_PASSER,
      'js/modules/rdv/fiche.js': A_PASSER,
      'js/modules/rdv/liste.js': A_PASSER,
      'js/modules/rentabilite/envoyer.js': AUTRE, // « Lecture des achats… » : le bloc n'a pas d'attribut data-etat
      'js/modules/reseauxsociaux/commun.js': A_PASSER,
      'js/modules/tableauachats/ecran.js': A_PASSER,
      'js/modules/tresorerie/acces.js': A_PASSER,
      'js/modules/visites/ecran-visite.js': AUTRE, // le rond seul dans une case de photo, avec role et aria-label, sans bloc ni texte
      'js/os/base-reglages-ecran.js': A_PASSER,
      'js/os/ecrans-differes.js': A_PASSER,
      'js/os/espace.js': A_PASSER,
      'js/os/historique-gabarit.js': A_PASSER,
      'js/os/identite-legale-ecran.js': A_PASSER,
      'js/os/journal.js': A_PASSER,
      'js/os/mon-espace.js': A_PASSER,
      'js/os/outils-ecran.js': BRIQUE,
    },
  },
  {
    id: 'M2b',
    quoi: 'Rond de chargement, forme « bloc » strictement identique',
    motif: "class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' })",
    brique: 'chargement (js/os/outils-ecran.js)',
    max: 20,
    exceptions: {
      'js/modules/achatsarticles/ecran.js': A_PASSER,
      'js/modules/achatsarticles/fiche-article.js': A_PASSER,
      'js/modules/achatsarticles/rapprochement.js': A_PASSER,
      'js/modules/achatschantiers/composants.js': A_PASSER,
      'js/modules/achatschantiers/fiche-chantier.js': A_PASSER,
      'js/modules/achatsfactures/composants.js': A_PASSER,
      'js/modules/achatsfactures/ecran-historique.js': A_PASSER,
      'js/modules/achatsfactures/onglet-fournisseur.js': A_PASSER,
      'js/modules/achatsfournisseurs/ecran.js': A_PASSER,
      'js/modules/courrier/acces.js': A_PASSER,
      'js/modules/devisbase/ecran.js': A_PASSER,
      'js/modules/devisbase/reglages-familles.js': A_PASSER,
      'js/modules/previsionnel/acces.js': A_PASSER,
      'js/modules/tableauachats/ecran.js': A_PASSER,
      'js/modules/tresorerie/acces.js': A_PASSER,
      'js/os/base-reglages-ecran.js': A_PASSER,
      'js/os/historique-gabarit.js': A_PASSER,
      'js/os/identite-legale-ecran.js': A_PASSER,
      'js/os/mon-espace.js': A_PASSER,
      'js/os/outils-ecran.js': BRIQUE,
    },
  },
  {
    id: 'M3',
    quoi: 'Date « jj/mm/aaaa » par découpe',
    motif: '.slice(8, 10)}/${',
    brique: 'dateFr (js/os/formats-communs.js)',
    max: 16,
    exceptions: {
      'js/modules/achatscommun/negociation-carnets-ecran.js': A_PASSER,
      'js/modules/achatscommun/negociation-fournisseur-avoir.js': A_PASSER,
      'js/modules/achatscommun/negociation-fournisseur-ecran.js': A_PASSER,
      'js/modules/achatscommun/negociation-fournisseur-simple.js': A_PASSER,
      'js/modules/achatscommun/negociation-fournisseur.js': A_PASSER,
      'js/modules/achatscommun/negociations.js': SERVEUR,
      'js/modules/achatscommun/qui-quand.js': SERVEUR,
      'js/modules/achatsfournisseurs/logique.js': SERVEUR,
      'js/modules/devis/document.js': SERVEUR,
      'js/modules/devis/editeur-ecran.js': A_PASSER,
      'js/modules/devis/liste.js': A_PASSER,
      'js/modules/devis/logique.js': SERVEUR,
      'js/modules/tableauachats/rapport-a-choisir.js': A_PASSER,
      'js/modules/tresorerie/logique-reprise.js': A_PASSER,
      'js/os/formats-communs.js': BRIQUE,
      'js/os/lecture-ia-logique.js': A_PASSER,
    },
  },
  {
    id: 'M4',
    quoi: 'Montant en euros (format monnaie)',
    motif: "style: 'currency', currency: 'EUR'",
    brique: 'euros (js/os/formats-communs.js)',
    max: 16,
    exceptions: {
      'js/modules/achatsarticles/formats.js': SERVEUR,
      'js/modules/achatsarticles/logique.js': SERVEUR,
      'js/modules/achatscommun/chantiers-logique.js': SERVEUR,
      'js/modules/achatscommun/creation-tiers.js': A_PASSER,
      'js/modules/achatscommun/factures-fournisseur.js': A_PASSER,
      'js/modules/achatscommun/formats-prix.js': SERVEUR,
      'js/modules/achatscommun/recherche-achats.js': A_PASSER,
      'js/modules/achatsfactures/controles.js': SERVEUR,
      'js/modules/achatsfactures/historique-facture-logique.js': SERVEUR,
      'js/modules/achatsfactures/logique.js': SERVEUR,
      'js/modules/achatsfactures/meme-facture-logique.js': A_PASSER,
      'js/modules/crm/logique.js': SERVEUR,
      'js/modules/devisbase/logique.js': A_PASSER,
      'js/modules/rentabilite/fiche-logique.js': AUTRE, // sans montant (null), cette fonction plante là où la brique écrit « — » : entrée acceptée différente
      'js/os/formats-communs.js': BRIQUE,
      'js/os/objectifs.js': A_PASSER,
    },
  },
  {
    id: 'M5',
    quoi: 'Retirer « [400] » d’un message du serveur',
    motif: '\\[\\d{3}\\]',
    brique: 'sansCodeHttp ou messageRefus (js/os/formats-communs.js)',
    max: 14,
    exceptions: {
      'js/modules/achatscommun/chantier-client-logique.js': A_PASSER,
      'js/modules/automatisations/donnees.js': A_PASSER,
      'js/modules/crm/fichiers-donnees.js': A_PASSER,
      'js/modules/devis/donnees.js': A_PASSER,
      'js/modules/devisbase/logique.js': A_PASSER,
      'js/modules/echeances/salaries-repertoire.js': AUTRE, // retire aussi les espaces écrits après le « [400] », et corrige l'erreur elle-même avant de la relancer
      'js/modules/rdv/donnees.js': A_PASSER,
      'js/modules/reseauxsociaux/logique.js': SERVEUR,
      'js/modules/tableaudebord/donnees.js': A_PASSER,
      'js/modules/veille/donnees.js': A_PASSER,
      'js/os/base-reglages.js': A_PASSER,
      'js/os/formats-communs.js': BRIQUE,
      'js/os/mode-test-donnees.js': A_PASSER,
      'js/os/mon-espace-donnees.js': A_PASSER,
    },
  },
  {
    id: 'M6',
    quoi: 'Reconnaître un identifiant',
    motif: '[0-9a-f]{8}-[0-9a-f]{4}-',
    brique: 'estIdentifiant (js/os/formats-communs.js)',
    max: 6,
    exceptions: {
      'js/modules/achatsfactures/upload.js': SERVEUR,
      'js/modules/regles/donnees.js': A_PASSER,
      'js/os/actions-metier.js': A_PASSER,
      'js/os/formats-communs.js': BRIQUE,
      'js/os/supabase.js': A_PASSER,
      'js/os/village-jeu-regles.js': SERVEUR,
    },
  },
  {
    id: 'M7',
    quoi: 'Bouton « Réessayer »',
    motif: "dataset: { action: 'reessayer' }",
    brique: 'carteErreur (js/os/outils-ecran.js)',
    max: 34,
    exceptions: {
      'js/modules/achatsarticles/ecran.js': A_PASSER,
      'js/modules/achatsarticles/fiche-article.js': A_PASSER,
      'js/modules/achatsarticles/rapprochement.js': A_PASSER,
      'js/modules/achatschantiers/composants.js': A_PASSER,
      'js/modules/achatschantiers/ecran.js': A_PASSER,
      'js/modules/achatschantiers/fiche-chantier.js': A_PASSER,
      'js/modules/achatscommun/document-etiquettes.js': A_PASSER,
      'js/modules/achatsfactures/composants.js': A_PASSER,
      'js/modules/achatsfactures/ecran-historique.js': A_PASSER,
      'js/modules/achatsfactures/ecran.js': A_PASSER,
      'js/modules/achatsfactures/saisie-main.js': A_PASSER,
      'js/modules/achatsfournisseurs/ecran.js': A_PASSER,
      'js/modules/console/ecran.js': A_PASSER,
      'js/modules/courrier/acces.js': A_PASSER,
      'js/modules/devis/vocabulaire-ecran.js': A_PASSER,
      'js/modules/devisbase/ecran.js': A_PASSER,
      'js/modules/echeances/commun.js': AUTRE, // le bouton seul, posé dans les cartes du module (« pas installé », accès à la base, texte « ech-texte-manque »)
      'js/modules/pilotage/ecran.js': A_PASSER,
      'js/modules/previsionnel/acces.js': A_PASSER,
      'js/modules/rentabilite/heures.js': AUTRE, // le même bouton sert aussi à la carte « accès » (data-etat="acces"), que la brique ne sait pas rendre
      'js/modules/rentabilite/liste.js': AUTRE, // le même bouton sert aussi à la carte « accès » (data-etat="acces"), que la brique ne sait pas rendre
      'js/modules/rentabilite/reglages-tiers.js': AUTRE, // carte « rentabilite-panne », bouton sans icône et jamais grisé (occupe: false)
      'js/modules/rentabilite/reglages.js': AUTRE, // carte « rentabilite-panne », bouton sans icône et jamais grisé (occupe: false)
      'js/modules/rentabilite/taux.js': AUTRE, // carte « rentabilite-panne », bouton sans icône et jamais grisé (occupe: false)
      'js/modules/tableauachats/ecran.js': A_PASSER,
      'js/modules/tresorerie/acces.js': A_PASSER,
      'js/modules/visites/gestes.js': AUTRE, // petit bouton sans icône sous un message « erreur », dans une fenêtre
      'js/os/base-reglages-ecran.js': A_PASSER,
      'js/os/deploiement-ecran.js': A_PASSER,
      'js/os/identite-legale-ecran.js': A_PASSER,
      'js/os/lecture-ia-ecran.js': A_PASSER,
      'js/os/lecture-ia-regles.js': A_PASSER,
      'js/os/mon-espace.js': A_PASSER,
      'js/os/outils-ecran.js': BRIQUE,
    },
  },
];

/** Tous les fichiers de `<racine>/js`, en chemins « js/… » (barres obliques partout). */
function fichiersDeJs(racine) {
  return readdirSync(join(racine, 'js'), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? e.path, e.name).slice(racine.length).split(/[\\/]/).filter(Boolean).join('/'))
    .sort();
}
const contient = (texte, motif) => (typeof motif === 'string' ? texte.includes(motif) : motif.test(texte));

/** Le contrôle : rend la liste des fautes (vide = tout va bien). `racine` : le dossier qui contient `js/` ; `morceaux` : motifs, exceptions et maximums. */
function controler(racine, morceaux = MORCEAUX) {
  const base = racine.endsWith('/') || racine.endsWith('\\') ? racine : `${racine}/`;
  const textes = fichiersDeJs(base).map((chemin) => [chemin, readFileSync(join(base, chemin), 'utf8')]);
  const fautes = [];
  for (const m of morceaux) {
    const trouves = textes.filter(([, texte]) => contient(texte, m.motif)).map(([chemin]) => chemin);
    const listes = Object.keys(m.exceptions);
    for (const chemin of trouves) {
      if (!listes.includes(chemin)) fautes.push(`${m.id} copie neuve : ${chemin} recopie « ${m.quoi} ». Utilise la brique : ${m.brique}.`);
    }
    for (const chemin of listes) {
      if (!trouves.includes(chemin)) fautes.push(`${m.id} exception périmée : ${chemin} n'a plus le motif. Retire sa ligne de tests/pas-de-copie.test.js et baisse « max ».`);
    }
    if (listes.length > m.max) fautes.push(`${m.id} trop d'exceptions : ${listes.length} pour ${m.max} au plus. La liste ne fait que raccourcir.`);
  }
  return fautes;
}

describe('C1.3 le test anti-copie', () => {
  test('C1.3 le dépôt est propre : chaque fichier qui porte un motif est une exception connue, et aucune exception n’est périmée', () => {
    assert.deepEqual(controler(RACINE), []);
  });

  test('C1.3 chaque exception a une raison connue, et la boîte à outils y figure comme « la brique »', () => {
    for (const m of MORCEAUX) {
      for (const [chemin, raison] of Object.entries(m.exceptions)) assert.ok(RAISONS.includes(raison), `${m.id} ${chemin} : raison inconnue « ${raison} »`);
      const briques = Object.entries(m.exceptions).filter(([, raison]) => raison === BRIQUE).map(([chemin]) => chemin);
      for (const chemin of briques) assert.match(chemin, /^js\/os\/(formats-communs|outils-ecran)\.js$/, `${m.id} : seule la boîte à outils est « la brique »`);
      // M1 : la brique s'appelle chargerFeuille, elle ne porte donc pas le motif « function ajouterFeuille ».
      assert.equal(briques.length, m.id === 'M1' ? 0 : 1, `${m.id} : une brique, une seule`);
    }
  });

  test('C1.3 les maximums d’exceptions sont ceux de la création (27/12/2026) ou plus bas : ils ne montent jamais', () => {
    const DEPART = { M1: 32, M2: 57, M2b: 22, M3: 20, M4: 16, M5: 15, M6: 8, M7: 35 };
    assert.deepEqual(MORCEAUX.map((m) => m.id), Object.keys(DEPART));
    for (const m of MORCEAUX) {
      assert.ok(m.max <= DEPART[m.id], `${m.id} : max ${m.max} dépasse le nombre de départ ${DEPART[m.id]}`);
      assert.ok(Object.keys(m.exceptions).length <= m.max, `${m.id} : plus d'exceptions que le maximum`);
    }
  });

  describe('C1.3 essai dans un dossier temporaire', () => {
    const COPIE_M1 = "function ajouterFeuille() {\n  if (document.querySelector('link[data-essai]')) return;\n}\n";
    const m1 = MORCEAUX.find((m) => m.id === 'M1');
    /** Un faux dépôt : `fichiers` = { 'js/…': contenu }. */
    function fauxDepot(fichiers) {
      const racine = mkdtempSync(join(tmpdir(), 'pas-de-copie-'));
      for (const [chemin, contenu] of Object.entries(fichiers)) {
        mkdirSync(join(racine, ...chemin.split('/').slice(0, -1)), { recursive: true });
        writeFileSync(join(racine, ...chemin.split('/')), contenu);
      }
      return racine;
    }
    const regle = (exceptions, max) => [{ ...m1, exceptions, max }];

    test('C1.3 cas faux : une copie neuve de M1 est refusée, et le message nomme le fichier et la brique', () => {
      const racine = fauxDepot({ 'js/modules/essai/ecrans.js': COPIE_M1, 'js/modules/essai/logique.js': 'export const un = 1;\n' });
      const fautes = controler(racine, regle({}, 0));
      assert.equal(fautes.length, 1);
      assert.match(fautes[0], /^M1 copie neuve : js\/modules\/essai\/ecrans\.js /);
      assert.match(fautes[0], /chargerFeuille \(js\/os\/outils-ecran\.js\)/);
    });
    test('C1.3 cas faux, avec les vraies exceptions du dépôt : la copie neuve est refusée aussi', () => {
      const racine = fauxDepot({ 'js/modules/essai/ecrans.js': COPIE_M1 });
      assert.ok(controler(racine).includes(`M1 copie neuve : js/modules/essai/ecrans.js recopie « ${m1.quoi} ». Utilise la brique : ${m1.brique}.`));
    });
    test('C1.3 cas juste : la même copie, inscrite comme exception, passe ; un fichier sans motif ne compte pas', () => {
      const racine = fauxDepot({ 'js/modules/essai/ecrans.js': COPIE_M1, 'js/modules/essai/logique.js': "import { chargerFeuille } from '../../os/outils-ecran.js';\n" });
      assert.deepEqual(controler(racine, regle({ 'js/modules/essai/ecrans.js': A_PASSER }, 1)), []);
    });
    test('C1.3 cas vide : un dossier js/ sans fichier ne lève aucune faute', () => {
      const racine = fauxDepot({});
      mkdirSync(join(racine, 'js'));
      assert.deepEqual(controler(racine, regle({}, 0)), []);
    });
    test('C1.3 une exception dont le fichier n’a plus le motif est refusée (la liste raccourcit)', () => {
      const racine = fauxDepot({ 'js/modules/essai/ecrans.js': "import { chargerFeuille } from '../../os/outils-ecran.js';\n" });
      const fautes = controler(racine, regle({ 'js/modules/essai/ecrans.js': A_PASSER }, 1));
      assert.equal(fautes.length, 1);
      assert.match(fautes[0], /^M1 exception périmée : js\/modules\/essai\/ecrans\.js /);
    });
    test('C1.3 plus d’exceptions que le maximum : refusé', () => {
      const racine = fauxDepot({ 'js/modules/essai/a.js': COPIE_M1, 'js/modules/essai/b.js': COPIE_M1 });
      const fautes = controler(racine, regle({ 'js/modules/essai/a.js': A_PASSER, 'js/modules/essai/b.js': A_PASSER }, 1));
      assert.deepEqual(fautes, ['M1 trop d\'exceptions : 2 pour 1 au plus. La liste ne fait que raccourcir.']);
    });
  });
});
