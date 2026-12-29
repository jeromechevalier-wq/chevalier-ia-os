// Module Achats « Tableau de bord 2 » (PR 9) : verrous du code (lecture seule, aucun réseau écrit, colonnes nommées, pas d'import de Pilotage, ECharts du dépôt),
// CSV sans donnée bancaire, conversion des lignes lues (portée de lire.test.ts), déclaration dans le registre, Réglages > Sauvegarde, et les textes de chaque état de l'écran.
// Les écrans sont aussi vus dans un navigateur : tests/e2e/tableauachats.spec.js.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { moduleDeclare, reglagesDesModules } from '../js/os/registre.js';
import * as C from '../js/modules/tableauachats/colonnes.js';
import { BOM, construireCsv, csvDe, echapper, fichierArticles, fichierChantiers, fichierDecisionsHausses, fichierFactures, fichierFournisseurs, fichierLignesAchat, formaterCellule, nomFichier, nombreCsv, protegerFormule } from '../js/modules/tableauachats/csv.js';
import { ORDRE_PRIX_LIGNES, FILTRES_ETAT } from '../js/modules/tableauachats/prix.js';
import { FILTRES_RAPIDES } from '../js/modules/achatsarticles/selection.js';

const RACINE = new URL('..', import.meta.url).pathname;
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const DOSSIER = 'js/modules/tableauachats';
const FICHIERS = readdirSync(join(RACINE, DOSSIER)).filter((f) => f.endsWith('.js')).map((f) => `${DOSSIER}/${f}`);
const NOM_VALIDE = /^[a-z_][a-z0-9_]*$/;

describe('S1 lecture seule : tout passe par la couche d\'accès, rien n\'est écrit', () => {
  test('S1 le module compte tous ses fichiers : une seule liste (« Prix et hausses » ; les cinq autres onglets sont supprimés avec l’ancien tableau de bord, 23/12/2026), aucun onglet Pareto, un fichier par rôle', () => {
    assert.ok(FICHIERS.length >= 18, `${FICHIERS.length} fichiers`);
    const ecran = lire(`${DOSSIER}/ecran.js`);
    assert.deepEqual([...ecran.matchAll(/\{ cle: '(\w+)', libelle: '([^']+)' \}/g)].map((m) => m[1]), ['prix']);
    assert.doesNotMatch(sansComm(ecran), /pareto/i, 'l\'onglet Pareto 80/20 n\'existe plus dans l\'appli d\'origine');
  });
  test('S1 aucun appel réseau, aucune écriture (ni action métier, ni appel de fonction de la base), aucune adresse https écrite ; 043 : seul hausses.js écrit', () => {
    for (const f of FICHIERS) {
      const t = lire(f);
      assert.doesNotMatch(t, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b/, f);
      const code = sansComm(t);
      if (f.endsWith('/hausses.js')) {
        // 043 (idée 13) : la seule écriture du module, une décision sur une hausse, par la porte et rien d'autre.
        assert.deepEqual([...code.matchAll(/appelerActionMetier\('(\w+)'/g)].map((m) => m[1]), ['decider_hausse'], f); // lot 2 de SIMPLIF-FICHE (19/12/2026) : la négociation (résultat, contact, suivi) est sur l'écran Négociations, plus sur la carte ni la fiche. Avant : 048 : + le résultat d'une négociation ; PR 3a (03/12) : le contact avec le fournisseur remplace le résultat d'une contestation (une seule notion « À négocier »)
        assert.doesNotMatch(code, /clientBase|\.appeler\s*\(|\.lienPdf\s*\(|\.demanderTicket\s*\(|method:\s*'|firebase|firestore|localStorage|sessionStorage|https?:\/\//i, f);
        assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/, f);
        continue;
      }
      if (f.endsWith('/rapport-donnees.js')) {
        // 195 : le rapport par catégorie lit par UNE fonction de la base, en lecture seule (stable, verrouillée par le test SQL 195) ; aucun autre appel.
        assert.deepEqual([...code.matchAll(/\.appeler\s*\(([^,)]*)/g)].map((m) => m[1]), ['FONCTION_RAPPORT', 'FONCTION_LISTE'], f); // 203 : + les factures de la ligne jaune (stable, test SQL 203)
        assert.doesNotMatch(code, /actionsBase|\.lienPdf\s*\(|\.demanderTicket\s*\(|method:\s*'|firebase|firestore|localStorage|sessionStorage|https?:\/\/|Chevalier|Jérôme|Jerome|Charles/i, f);
        continue;
      }
      assert.doesNotMatch(code, /actionsBase|\.appeler\s*\(|\.lienPdf\s*\(|\.demanderTicket\s*\(|method:\s*'(POST|PATCH|PUT|DELETE)'|firebase|firestore|localStorage|sessionStorage/i, f);
      assert.doesNotMatch(code, /https?:\/\//, f);
      assert.doesNotMatch(code, /Chevalier|Jérôme|Jerome|Charles|Hermes|Claude Code/, f);
    }
  });
  test('S1 seul donnees.js parle à la base, par clientBase().lire ; il n\'importe que la couche d\'accès de la coque', () => {
    for (const f of FICHIERS) {
      const code = sansComm(lire(f));
      if (f.endsWith('/donnees.js')) continue;
      if (f.endsWith('/ecran.js') || f.endsWith('/une-page.js')) { assert.doesNotMatch(code, /clientBase/, f); continue; } // l'écran ne fait que vérifier l'accès (verifierAcces), comme les autres écrans Achats
      if (f.endsWith('/une-page-donnees.js')) { assert.deepEqual([...new Set([...code.matchAll(/base\.(\w+)\(/g)].map((m) => m[1]))], ['lire'], f); continue; } // 23/12/2026 : les lectures du tableau de bord en une page (lecture seule)
      if (f.endsWith('/rapport.js') || f.endsWith('/rapport-a-choisir.js')) { assert.doesNotMatch(code, /clientBase/, f); continue; } // 195 : comme les autres écrans, il ne fait que vérifier l'accès
      if (f.endsWith('/rapport-donnees.js')) { assert.deepEqual([...code.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['../../os/acces-base.js', './rapport-logique.js'], f); continue; } // 195 : la lecture du rapport
      if (f.endsWith('/hausses.js')) { assert.doesNotMatch(code, /clientBase/, f); continue; } // 043 : écrit par actionsBase (vérifié plus haut), ne lit jamais
      assert.doesNotMatch(code, /acces-base|clientBase/, `${f} ne lit pas la base`);
    }
    const d = sansComm(lire(`${DOSSIER}/donnees.js`));
    assert.deepEqual([...d.matchAll(/base\.(\w+)\(/g)].map((m) => m[1]), Array(16).fill('lire'), '10 lectures (A87 comprise) + « plus de validation » (une seule écriture du code pour la vue du comptage et celle des points acquittés, lues seulement interrupteur allumé) + 043 : état des hausses et historique des décisions + 044 : cartes et hausses à traiter + 048 : les dépenses des fournisseurs de l\'écran Négociations');
    // 044 (plan C8) : le compteur du menu COMPTE les hausses à traiter, sans lire les lignes (une seule fois, par la couche d'accès).
    assert.deepEqual([...d.matchAll(/clientBase\(\)\.(\w+)\(/g)].map((m) => m[1]), ['compter']);
    // C12 (047) : le calcul du surcoût en deux montants est lu par la lecture commune des modules Achats (achatscommun/calcul-surcout-donnees.js, même couche d'accès).
    assert.deepEqual([...d.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).sort(), ['../../os/acces-base.js', '../achatscommun/a-negocier-donnees.js', '../achatscommun/a-negocier.js', '../achatscommun/calcul-surcout-donnees.js', '../achatscommun/contestations-donnees.js', '../achatscommun/negociations-donnees.js', '../achatscommun/noms-courts.js', './colonnes.js', './formats.js', './fournisseurs.js', './negociations-logique.js', './prix.js']);
  });
  test('S1 aucune importation d\'un autre module : ni Pilotage, ni un autre module Achats ; seulement achatscommun, la barre commune des listes et la coque', () => {
    for (const f of FICHIERS) {
      const t = lire(f);
      assert.doesNotMatch(t, /modules\/pilotage|from '[^']*\/pilotage\//, f);
      for (const m of t.matchAll(/from '([^']+)'/g)) {
        if (!m[1].startsWith('.')) continue;
        const resolu = join('/', DOSSIER, m[1]).slice(1);
        if (resolu.startsWith('js/modules/')) assert.ok(resolu.startsWith(`${DOSSIER}/`) || resolu.startsWith('js/modules/achatscommun/') || resolu === 'js/modules/crm/barre-liste.js'
          || resolu === 'js/modules/crm/recherche-texte.js' /* la comparaison commune des recherches (22/12/2026), fichier pur sans import */, `${f} importe ${m[1]}`);
      }
    }
  });
});

describe('S2 les lectures : vues et colonnes nommées, tri stable, plafond dit à l\'écran', () => {
  const COLS = Object.entries(C).filter(([k]) => k.startsWith('COLONNES_'));
  const VUES = Object.entries(C).filter(([k]) => k.startsWith('VUE_'));
  test('S2 quatorze vues (dix en v_td_*, dont AF2 : v_td_factures_chantiers, 043 : v_hausses_etat et v_decisions_hausses ; 044 : v_hausses_a_traiter et v_hausses_cartes), plus UNE table (A87 : rapprochements_articles, trois colonnes, déjà ouverte au navigateur par la porte), quinze listes de colonnes valides (aucune étoile, aucun doublon)', () => {
    assert.equal(VUES.length, 14);
    assert.equal(COLS.length, 15);
    for (const [k, v] of VUES) assert.match(v, /^(v_td_[a-z_]+|v_hausses_etat|v_decisions_hausses|v_hausses_a_traiter|v_hausses_cartes)$/, k);
    const TABLES = Object.entries(C).filter(([k]) => k.startsWith('TABLE_'));
    assert.deepEqual(TABLES, [['TABLE_RAPPROCHEMENTS', 'rapprochements_articles']]);
    assert.deepEqual(C.COLONNES_RAPPROCHEMENTS, ['article_fournisseur_id', 'article_reference_id', 'valide_le']);
    for (const [k, cols] of COLS) {
      assert.ok(cols.length > 0, k);
      assert.equal(new Set(cols).size, cols.length, `${k} : doublon`);
      for (const c of cols) assert.match(c, NOM_VALIDE, `${k} : ${c}`);
    }
  });
  test('S2 les colonnes lues par chaque conversion existent dans la liste lue (rien n\'est lu sans être nommé)', () => {
    const lignes = C.enLignePrix(Object.fromEntries(C.COLONNES_PRIX_LIGNES.map((c) => [c, null])));
    assert.deepEqual(Object.keys(lignes).sort(), [...C.COLONNES_PRIX_LIGNES].sort());
    const attrs = C.enAttributs(Object.fromEntries(C.COLONNES_PRIX_ARTICLES.map((c) => [c, null])));
    assert.deepEqual(Object.keys(attrs).sort(), [...C.COLONNES_PRIX_ARTICLES].sort());
    const pont = C.enPont(Object.fromEntries(C.COLONNES_PRIX_PONTS.map((c) => [c, null])));
    assert.deepEqual(Object.keys(pont).sort(), [...C.COLONNES_PRIX_PONTS].sort());
  });
  test('S2 les tris sont donnés (la base le demande pour paginer sans doublon) ; les lignes d\'achat : plus récentes d\'abord', () => {
    const d = lire(`${DOSSIER}/donnees.js`);
    assert.equal([...d.matchAll(/tri: /g)].length, 16); // dont « plus de validation » (comptage et points acquittés, interrupteur allumé seulement) ; 10 (A87 comprise) + 043 : état des hausses et historique des décisions + 044 : cartes et hausses à traiter + 048 : les dépenses des fournisseurs de l'écran Négociations
    assert.deepEqual(ORDRE_PRIX_LIGNES, [{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }]);
    assert.doesNotMatch(d, /filtres: \[/, 'aucun filtre « ou » : la couche d\'accès n\'en a pas');
  });
  test('S2 (18/12/2026, fin de l’archivage) : plus de filtre « refusée puis archivée » : factureVisible n’existe plus, toutes les factures restent', () => {
    assert.equal('factureVisible' in C, false);
  });
  test('S2 (A87) état d’un rapprochement : validé si valide_le, sinon suggéré ; « Poids € » : A, B ou C (inconnu = C) ; vue absente ≠ panne passagère', () => {
    assert.deepEqual(C.enEtatRapprochement({ article_fournisseur_id: 'a', article_reference_id: 'r', valide_le: '2026-11-30T10:00:00Z' }), { article_fournisseur_id: 'a', article_reference_id: 'r', etat: 'valide' });
    assert.deepEqual(C.enEtatRapprochement({ article_fournisseur_id: 'a', article_reference_id: 'r', valide_le: null }), { article_fournisseur_id: 'a', article_reference_id: 'r', etat: 'suggere' });
    assert.deepEqual(C.enPoids({ article_fournisseur_id: 'a', poids: 'B' }), { article_fournisseur_id: 'a', classe: 'B' });
    assert.equal(C.enPoids({ article_fournisseur_id: 'a', poids: 'Z' }).classe, 'C');
    assert.equal(C.poidsAbsentDeLaBase({ statut: 404 }), true);
    assert.equal(C.poidsAbsentDeLaBase({ codeServeur: 'lecture_refusee' }), true);
    assert.equal(C.poidsAbsentDeLaBase({ statut: 500 }), false);
    assert.equal(C.poidsAbsentDeLaBase(null), false);
  });
  test('S2 (A87, relecture Fable B1) règle d’Articles : une suggestion non validée seule pour sa référence n’est pas une suggestion (« À rapprocher ») ; un validé seul reste', () => {
    const e = C.etatsRapprochements([
      { article_fournisseur_id: 'v-seul', article_reference_id: 'r1', valide_le: '2026-11-01T00:00:00Z' }, // validé, seul pour r1 : reste « validé »
      { article_fournisseur_id: 's-seul', article_reference_id: 'r2', valide_le: null }, // suggestion seule pour r2 : ignorée
      { article_fournisseur_id: 'v2', article_reference_id: 'r3', valide_le: '2026-11-01T00:00:00Z' }, { article_fournisseur_id: 's2', article_reference_id: 'r3', valide_le: null }, // vraie suggestion
    ]);
    assert.deepEqual([...e.entries()].sort(), [['s2', 'suggere'], ['v-seul', 'valide'], ['v2', 'valide']]);
  });
  test('S2 les messages de plafond de plusieurs lectures se réunissent sans doublon ni vide', () => {
    assert.equal(C.messages({ message: '' }, { message: 'A' }, { message: 'A' }, { message: 'B' }), 'A B');
    assert.equal(C.messages({ message: '' }, { message: '' }), '');
  });
  test('S2 les nombres lus (texte ou nombre) deviennent des nombres ; un illisible devient nul ; les booléens ne sont vrais que s\'ils le sont', () => {
    const f = C.enFactureTableau({ montant_ht: '12.5', nb_alertes: null, jours_attente: 'abc', acceptee_malgre_alerte: undefined, sans_chantier: 'oui', date_future: true, chantier: null });
    assert.equal(f.montant_ht, 12.5);
    assert.equal(f.nb_alertes, 0);
    assert.equal(f.jours_attente, null);
    assert.equal(f.acceptee_malgre_alerte, null);
    assert.equal(f.sans_chantier, false);
    assert.equal(f.date_future, true);
    assert.equal(f.chantier, '');
  });
});

describe('S3 export : un fichier par tableau, jamais de donnée bancaire', () => {
  test('S3 virgule décimale, point-virgule, BOM, fin de ligne Excel ; formules neutralisées ; guillemets doublés', () => {
    assert.equal(nombreCsv(1234.5), '1234,50');
    assert.equal(protegerFormule('=SOMME(A1)'), '\'=SOMME(A1)');
    assert.equal(protegerFormule('-12'), '\'-12');
    assert.equal(echapper('a;b'), '"a;b"');
    assert.equal(echapper('il dit "oui"'), '"il dit ""oui"""');
    assert.equal(formaterCellule(null), '');
    assert.equal(formaterCellule(NaN), '');
    assert.equal(formaterCellule(3), '3,00');
    const t = construireCsv(['A', 'B'], [['x', 1.5], ['y;z', null]]);
    assert.ok(t.startsWith(BOM));
    assert.equal(t, `${BOM}A;B\r\nx;1,50\r\n"y;z";\r\n`);
  });
  test('S3 les six fichiers : colonnes fixes, une ligne par ligne affichée, aucun IBAN, aucune adresse e-mail, aucune colonne bancaire', () => {
    const f = [{ date_ref: '2026-11-03', fournisseur: 'Aciers Essai SAS', numero: 'F-1', chantier: 'Maison Essai', statut_fr: 'Acceptée', montant_ht: 120.5, nb_alertes: 2 }];
    const fichiers = [fichierFactures(f), fichierChantiers([{ chantier: 'M', client: 'C', budget_ht: 10, accepte_ht: 5, en_attente_ht: 1, pct_budget_consomme: 50 }]),
      fichierArticles([{ fournisseur: 'F', reference_fournisseur: 'R', designation: 'D', depense: 1, prix_premier: 1, prix_dernier: 2, variation_pct: 100, nb_achats: 2 }]),
      fichierLignesAchat([{ date_prix: '2026-11-03', fournisseur: 'F', agence: 'A', chantier: 'C', designation: 'D', quantite: 1, prix_net: 2, montant_ht: 2, rapprochement: 'Aucun' }]),
      fichierFournisseurs([{ nom: 'F', siren: '999000111', nb_agences: 1, nb_factures: 2, total_ht: 3, nb_lignes: 4, derniere_facture: '2026-11-03', part_pct: 5 }])];
    assert.equal(fichiers.length, 5);
    for (const fi of fichiers) {
      assert.equal(fi.lignes.length, 1);
      for (const l of fi.lignes) assert.equal(l.length, fi.entetes.length, fi.nom);
      assert.doesNotMatch(csvDe(fi), /iban|@|\bbic\b|rib/i, fi.nom);
      assert.match(nomFichier(fi.nom, '2026-11-25'), /^tableau-achats-[a-z-]+-2026-11-25\.csv$/);
    }
    assert.equal(csvDe(fichiers[0]), `${BOM}Date;Fournisseur;Numéro;Chantier;Statut;Montant HT;Alertes\r\n03/11/2026;Aciers Essai SAS;F-1;Maison Essai;Acceptée;120,50;2,00\r\n`);
  });
  test('S3 le fichier des décisions sur les hausses : aucune adresse e-mail (les personnes par leur prénom), aucune donnée bancaire', () => {
    const fi = fichierDecisionsHausses([{ decide_le: '2026-11-30T10:00:00Z', fournisseur: 'Aciers Essai SAS', reference_fournisseur: 'R1', designation: 'Rail', decision: 'acceptee',
      prix_decision: 20, date_prix_decision: '2026-11-20', decide_par: 'gestion@exemple.fr', par_ou: 'ecran', archive_le: '2026-11-30T11:00:00Z', archive_par: 'bob@exemple.test' }]);
    assert.equal(fi.lignes.length, 1);
    assert.equal(fi.lignes[0].length, fi.entetes.length);
    assert.doesNotMatch(csvDe(fi), /iban|@|\bbic\b|rib/i, fi.nom);
    assert.match(nomFichier(fi.nom, '2026-11-25'), /^tableau-achats-[a-z-]+-2026-11-25\.csv$/);
  });
});

describe('S4 déclaration, Réglages > Sauvegarde et textes de l\'écran', () => {
  test('S4 le registre déclare la section « reglages-export-tableauachats » ; elle apparaît dans l\'élément « Achats » des Réglages', () => {
    const m = moduleDeclare('tableauachats');
    assert.deepEqual(m.reglages.sections, [{ id: 'reglages-export-tableauachats', libelle: 'Sauvegarde du tableau de bord' }]);
    const [item] = reglagesDesModules(['tableauachats']);
    assert.ok(item.sections.some((s) => s.id === 'reglages-export-tableauachats'));
    assert.match(lire(`${DOSSIER}/export.js`), /id: 'reglages-export-tableauachats'/);
    assert.match((lire(`${DOSSIER}/index.js`) + lire(`${DOSSIER}/ecrans.js`)), /export function reglages\(page, ctx\)/); // depuis le 26/11/2026 : ctx sert à la sauvegarde complète des achats
  });
  test('S4 la ligne du tableau de bord 2 n\'est plus dans « Bouton Exporter à faire » du fichier A-FAIRE', () => {
    const a = lire('.github/A-FAIRE.md').split('\n').find((l) => l.includes('Exporter mes données') && l.includes('Fournisseurs fait'));
    assert.ok(a);
    assert.match(a, /Tableau de bord 2 fait/);
    assert.doesNotMatch(a.replace(/Tableau de bord 2 fait/, ''), /Tableau de bord 2/);
  });
  test('S4 les états de l\'écran sont tous prévus : accès à régler, chargement, erreur de lecture avec « Réessayer », plafond dit, plein écran (l\'export est dans les Réglages)', () => {
    const e = lire(`${DOSSIER}/ecran.js`);
    assert.match(e, /dataset: \{ role: 'achats-etat', etat \}/);
    assert.match(e, /dataset: \{ etat: 'chargement' \}/);
    assert.match(e, /dataset: \{ etat: 'erreur' \}/);
    assert.match(e, /dataset: \{ action: 'reessayer' \}/);
    assert.match(e, /dataset: \{ role: 'plafond' \}/);
    assert.match(e, /dataset: \{ action: 'plein-ecran' \}/);
    assert.doesNotMatch(e, /dataset: \{ action: 'exporter' \}/); // lot C : plus de bouton « Exporter » sur l'écran…
    assert.match(lire(`${DOSSIER}/export.js`), /action: 'exporter-prix-hausse'/); // … les prix se téléchargent dans les Réglages
    assert.match(e, /Les chiffres n’ont pas pu être lus\. Réessaie dans un instant\./);
    // 23/12/2026 : l'onglet « Fournisseurs et agences » est supprimé (son message d'erreur aussi) ; le tableau de bord en une page a les mêmes états.
    const u = lire(`${DOSSIER}/une-page.js`);
    for (const m of [/carteAcces\(/, /chargement\(/, /blocErreur\(TEXTE_ERREUR/, /dataset: \{ role: 'plafond' \}/, /dataset: \{ role: 'actualisation-ratee' \}/, /dataset: \{ role: 'tdb-vide' \}/]) assert.match(u, m);
  });
  test('S4 les graphiques : ECharts du dépôt chargé à la demande, thème lu dans les variables CSS, aucun réseau', () => {
    // D16 (30/11/2026) : le graphique est dans le code commun des Achats (achatscommun/graphique.js), réexporté par composants.js.
    const c = lire(`${DOSSIER}/composants.js`), g = lire('js/modules/achatscommun/graphique.js');
    assert.match(c, /export \{ graphique \} from '\.\.\/achatscommun\/graphique\.js'/);
    assert.match(g, /import\('\.\.\/\.\.\/\.\.\/assets\/vendor\/echarts\/echarts\.esm\.min\.js'\)/);
    assert.match(c, /getComputedStyle/);
    assert.doesNotMatch(c + g, /cdn|unpkg|jsdelivr|cloudflare/i);
    const e = lire(`${DOSSIER}/ecran.js`);
    assert.match(e, /attributeFilter: \['data-theme'\]/, 'le thème clair ou sombre redessine les graphiques');
  });
  test('S4 la feuille de style n\'a aucune couleur écrite en dur (clair ET sombre par les variables) et garde le téléphone sans défilement horizontal', () => {
    const css = sansComm(lire('css/tableauachats.css'));
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    assert.match(css, /@media \(max-width: 767px\)/);
    assert.match(css, /display: block; width: 100%; box-sizing: border-box/);
  });
});

describe('A87 les pastilles de « Prix et hausses » restent celles de l’écran Articles', () => {
  test('A87-1 mêmes identifiants, mêmes mots, même ordre et même étincelle que FILTRES_RAPIDES d’Articles (pas de copie qui dérive)', () => {
    assert.deepEqual(FILTRES_ETAT.map((f) => [f.id, f.libelle, f.etincelle]), FILTRES_RAPIDES.map((f) => [f.id, f.libelle, f.etincelle]));
  });
  test('A87-1 le style des pastilles est commun (css/os.css), pas recopié dans les feuilles des modules', () => {
    const os = sansComm(lire('css/os.css'));
    assert.match(os, /\.filtre-rapide \{/);
    assert.match(os, /\.filtre-rapide\[aria-pressed='true'\]/);
    assert.doesNotMatch(sansComm(lire('css/achatsarticles.css')), /(^|\n)\.filtre-rapide \{/);
    assert.doesNotMatch(sansComm(lire('css/tableauachats.css')), /\.filtre-rapide \{[^}]*border:/);
  });
});

// N3-B (règle de Jérôme du 02/12/2026, docs/consignes-ui.md) : « – » suivi d'un ⓘ sur Prix et hausses. Un test par critère ; les écrans sont vus dans tests/e2e/tableauachats.spec.js.
describe('N3-B Prix et hausses : la donnée manquante est « – ⓘ »', () => {
  const prix = sansComm(lire(`${DOSSIER}/onglet-prix.js`));
  test('P1 « Moins cher » et « Plus cher » sans prix : le composant commun, avec la raison de RAISONS_VIDE et le nom de la colonne ; plus de « — » ni de raison au survol seulement', () => {
    assert.match(prix, /function cellulePrix\(point, raisonVide, libelle\) \{\s*if \(!point\) return valeurManquante\(raisonVide, libelle\);/);
    assert.match(prix, /cellulePrix\(g\.moins_cher, RAISONS_VIDE\[g\.raison_vide\] \?\? RAISONS_VIDE\.unites, 'Moins cher'\)/);
    assert.match(prix, /cellulePrix\(g\.plus_cher, RAISONS_VIDE\[g\.raison_vide\] \?\? RAISONS_VIDE\.seul, 'Plus cher'\)/);
  });
  test('P2 « Écart » sans valeur : valeurManquante(RAISONS_VIDE…, « Écart »)', () => {
    assert.match(prix, /if \(g\.ecart_pct === null\) return valeurManquante\(RAISONS_VIDE\[g\.raison_vide\] \?\? RAISONS_VIDE\.seul, 'Écart'\);/);
  });
  test('P3 « Var. » non calculable : valeurManquante avec « Variation non calculable : une seule date d’achat sur la sélection. »', () => {
    assert.match(prix, /export const TEXTE_VARIATION_NON_CALCULABLE = 'Variation non calculable : une seule date d’achat sur la sélection\.';/);
    assert.match(prix, /if \(pct === null\) return valeurManquante\(TEXTE_VARIATION_NON_CALCULABLE, 'Var\.'\);/);
  });
  test('P4 le badge « Peu de données » est GARDÉ, écrit en toutes lettres, avec sa bulle (ligne du tableau ET carte d’un article) ; jamais remplacé par « – »', () => {
    assert.equal(prix.match(/badgeAvecBulle\('Peu de données', /g).length, 2);
    assert.match(prix, /badgeAvecBulle\('Peu de données', TEXTE_PEU_DE_DONNEES, \{ classe: 'ta-badge-peu', role: 'badge-peu' \}\)/);
    const commun = sansComm(lire('js/modules/achatscommun/donnee-manquante.js'));
    assert.match(commun, /const info = iconeInfo\(bulle, texte\);/); // le MÊME ⓘ que partout
    assert.match(commun, /e\.stopPropagation\(\);/); // le clic n'ouvre pas la ligne ni la carte
    assert.match(commun, /badge-avec-bulle\$\{classe \? ` \$\{classe\}` : ''\}`, title: bulle,/); // le survol des mots montre encore l'explication
    assert.doesNotMatch(commun.slice(commun.indexOf('export function badgeAvecBulle')), /valeurManquante/);
  });
  test('P5 nombres des trois filtres d’état illisibles : « – » dans chaque bouton, UN seul ⓘ posé après les trois boutons (jamais un bouton dans un bouton)', () => {
    assert.match(prix, /etats \? String\(comptes\[f\.id\]\) : '–'\)/);
    assert.equal(prix.match(/iconeInfo\(TEXTE_ETATS_INDISPONIBLES/g).length, 1);
    assert.match(prix, /remplir\(zonePastilles, \.\.\.boutonsEtat, infoEtats, poids\.element,/);
    assert.match(prix, /const infoEtats = etats \? null : /); // seulement quand les nombres manquent
  });
  test('P6 carte d’un article en hausse, chiffres des cartes illisibles : la boîte du surcoût reste et dit « Surcoût sur un an : – ⓘ »', () => {
    assert.match(prix, /export const TEXTE_SURCOUT_NON_LU = 'Pas disponible pour l’instant : le calcul n’a pas pu être lu\.';/);
    // Relecture de la PR 910 : « – ⓘ » seulement quand AUCUN montant n'est disponible (vue de calcul lue et sans montant, ou en panne) ; pendant sa lecture : « … ».
    assert.match(prix, /const sansCartes = enHausse && !donnees\.cartes;/);
    assert.match(prix, /const aUnMontant = !!m && Boolean\(m\.dernier \|\| m\.moyen\);/);
    assert.match(prix, /if \(sansCartes && donnees\.calculs !== undefined && !aUnMontant\) return h\('div', \{ class: 'ta-surcout', dataset: \{ role: 'surcout', etat: 'non-lu' \} \}, surcoutNonLu\(TEXTE_SURCOUT_NON_LU\)\);/);
    assert.match(prix, /if \(!p && !moyenSeul && !sansCartes\) return null;/); // cartes en panne + un montant du calcul : la boîte montre les deux montants
    const vue = sansComm(lire('js/modules/achatscommun/calcul-surcout-vue.js'));
    assert.match(vue, /TEXTE_SURCOUT_SANS_VALEUR = 'Surcoût sur un an : '/);
    assert.match(vue, /TEXTE_SURCOUT_SANS_VALEUR, valeurManquante\(bulle, 'Surcoût sur un an'\)/);
  });
  test('B1-verrou onglet-prix.js ne rend plus aucun tiret seul (« — » ou « – ») hors du nombre d’un bouton de filtre, et n’écrit plus une raison dans un `title` de case', () => {
    assert.doesNotMatch(prix, /'—'/);
    assert.equal(prix.match(/'–'/g).length, 1); // le nombre manquant d'un bouton de filtre (cas 7), suivi du ⓘ unique
    assert.doesNotMatch(prix, /class: 'ta-neutre', title:/);
  });
});
