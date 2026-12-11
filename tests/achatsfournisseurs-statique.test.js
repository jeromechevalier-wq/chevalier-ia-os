// Module Achats « Fournisseurs » (PR 5) : garde-fous lus dans le code (le dépôt est public, la base n'est jamais jointe que par la couche d'accès).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../', import.meta.url));
const DOSSIER = 'js/modules/achatsfournisseurs';
const lire = (c) => readFileSync(join(RACINE, c), 'utf8');
const FICHIERS = readdirSync(join(RACINE, DOSSIER)).filter((f) => f.endsWith('.js')).map((f) => `${DOSSIER}/${f}`);
const TOUT = FICHIERS.concat(['css/achatsfournisseurs.css']);

test('F2 aucun fichier du module n\'appelle le réseau directement (pas de fetch, même en commentaire) : tout passe par la couche d\'accès', () => {
  for (const f of FICHIERS) {
    assert.doesNotMatch(lire(f), /fetch\s*\(/, `${f} contient un appel direct au réseau`);
    assert.doesNotMatch(lire(f), /XMLHttpRequest|sendBeacon|WebSocket/, `${f} ouvre une connexion à la main`);
  }
});

test('F2 aucune adresse web, aucun nom de personne ou de client, aucun secret dans le module', () => {
  for (const f of TOUT) {
    const src = lire(f);
    assert.doesNotMatch(src, /https?:\/\//, `${f} contient une adresse web`);
    assert.doesNotMatch(src, /Jérôme|Chevalier|Charles|Claude Code/, `${f} cite une personne ou un outil`);
    assert.doesNotMatch(src, /eyJ[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9]{10,}/, `${f} ressemble à une clé`);
  }
});

test('F2 les lectures nomment leurs colonnes (jamais d\'étoile) et ne visent que la vue et les deux tables prévues ; les IBAN faux par LE lecteur commun des Achats (A15-1)', () => {
  const src = lire(`${DOSSIER}/donnees.js`);
  assert.doesNotMatch(src, /'\*'|"\*"|select\s*=\s*\*/);
  const tables = [...src.matchAll(/\.lire\(\s*([A-Z_]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(tables)].sort(), ['TABLE_CONFIRMATIONS', 'TABLE_FOURNISSEURS', 'VUE_A_VERIFIER', 'VUE_FACTURES_FOURNISSEURS']); // les négociations se lisent par achatscommun/statuts-fournisseurs.js (07/12/2026)
  assert.match(src, /import \{ avecTypeRetrait, estBaseSupabase, lireIbansFaux \} from '\.\.\/achatscommun\/ibans-faux\.js';/);
  assert.doesNotMatch(src, /async function lireIbansFaux/, 'pas de copie du lecteur des IBAN faux');
  assert.match(src, /VUE_A_VERIFIER\s*=\s*'fournisseurs_a_verifier'/);
  assert.match(src, /TABLE_CONFIRMATIONS\s*=\s*'ibans_confirmes'/);
  assert.match(src, /TABLE_FOURNISSEURS\s*=\s*'fournisseurs'/);
});

test('F5 / I12 les écritures sont les gestes IBAN communs des Achats (achatscommun/gestes-iban.js), jamais une écriture directe dans une table', () => {
  const src = lire(`${DOSSIER}/donnees.js`);
  assert.deepEqual([...src.matchAll(/appelerActionMetier\(\s*'([a-z_]+)'/g)], [], 'aucune action écrite à la main dans le module');
  assert.match(src, /import \{ creerGestesIban \} from '\.\.\/achatscommun\/gestes-iban\.js';/);
  assert.doesNotMatch(src, /\.(ecrire|inserer|modifier|supprimer|upsert|insert|update|delete)\(/);
  const commun = lire('js/modules/achatscommun/gestes-iban.js');
  const actions = [...commun.matchAll(/appeler\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(actions)].sort(), ['confirmer_iban', 'iban_faux', 'revoquer_iban', 'saisir_iban']); // + A48 : saisir_iban (028)
  for (const f of TOUT) assert.doesNotMatch(lire(f), /appelerActionMetier\(\s*'(confirmer_iban|revoquer_iban|iban_faux)'/, `${f} écrit un geste IBAN à la main`);
});

test('F1 l\'écran utilise la barre commune des écrans de liste et la carte d\'accès commune', () => {
  const src = lire(`${DOSSIER}/ecran.js`);
  assert.match(src, /from '\.\.\/crm\/barre-liste\.js'/);
  assert.match(src, /from '\.\.\/achatscommun\/etat\.js'/);
  assert.doesNotMatch(src, /type:\s*['"]search['"]/);
});

test('F10 le module exporte « reglages » et déclare sa section de sauvegarde dans le registre', () => {
  assert.match((lire(`${DOSSIER}/index.js`) + lire(`${DOSSIER}/ecrans.js`)), /export (function|const) reglages/);
  const reg = lire('js/os/registre.js');
  assert.match(reg, /reglages-export-achatsfournisseurs/);
  assert.match(lire(`${DOSSIER}/export.js`), /id:\s*'reglages-export-achatsfournisseurs'/);
});

test('F10 le fichier d\'export ne contient aucune colonne d\'IBAN', () => {
  const src = lire(`${DOSSIER}/csv.js`);
  const bloc = src.slice(src.indexOf('ENTETES_FOURNISSEURS = '), src.indexOf(']);', src.indexOf('ENTETES_FOURNISSEURS = ')));
  assert.ok(bloc.includes('Fournisseur'));
  assert.doesNotMatch(bloc, /IBAN/i);
});

// N3-B, 2e partie (règle du 02/12/2026, docs/consignes-ui.md) : « – » suivi d'un ⓘ sur le reste des écrans Achats (B4 à B9). Un test par critère ; les écrans sont vus
// dans tests/e2e (achatsfournisseurs*, achatsarticles, achatsfactures*, tableauachats*). Ces tests lisent le code : la logique garde ses mots, la VUE montre « – ⓘ ».
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const code = (c) => sansCommentaires(lire(c));
const TIRET_SEUL = /'[—–]'/;

test('B-commun UN seul fichier d’aide (achatscommun/donnee-manquante.js) et UNE seule phraseBulle ; ouManque : une valeur reste telle quelle, le « — » des fonctions de format (ou rien) devient le composant commun', async () => {
  const { ouManque, phraseBulle, TIRET_VIDE } = await import('../js/modules/achatscommun/donnee-manquante.js');
  assert.equal(TIRET_VIDE, '—');
  assert.equal(ouManque('12,00 €', 'Raison.', 'Prix'), '12,00 €');
  assert.equal(ouManque(0, 'Raison.', 'Prix'), 0);
  const element = { nodeType: 1 };
  assert.equal(ouManque(element, 'Raison.', 'Prix'), element); // un élément déjà construit est rendu tel quel
  assert.equal(phraseBulle('pas assez de données pour le calculer'), 'Pas assez de données pour le calculer.');
  assert.equal(phraseBulle('Déjà une phrase.'), 'Déjà une phrase.');
  const source = code('js/modules/achatscommun/donnee-manquante.js');
  assert.match(source, /return vide \? valeurManquante\(bulle, libelle\) : valeur;/);
  assert.match(source, /valeur\.trim\(\) === '' \|\| valeur\.trim\(\) === TIRET_VIDE/);
  // Plus de second fichier d'aide, plus de copie de phraseBulle : une seule définition dans tout js/, les autres fichiers l'importent.
  assert.equal(existsSync(join(RACINE, 'js/modules/achatscommun/tiret-manquant.js')), false);
  const fichiers = [];
  const parcourir = (d) => { for (const e of readdirSync(join(RACINE, d), { withFileTypes: true })) { if (e.isDirectory()) parcourir(`${d}/${e.name}`); else if (e.name.endsWith('.js')) fichiers.push(`${d}/${e.name}`); } };
  parcourir('js');
  assert.deepEqual(fichiers.filter((f) => /(const|function) phraseBulle\b/.test(lire(f))), ['js/modules/achatscommun/donnee-manquante.js']);
  assert.deepEqual(fichiers.filter((f) => lire(f).includes('tiret-manquant')), []);
  const neg = await import('../js/modules/tableauachats/negociations-logique.js');
  assert.equal(neg.phraseBulle, phraseBulle); // la même fonction, réexportée
});
test('B4-1 cadre « À négocier chez ce fournisseur » : une raison de manque devient « – ⓘ » (la raison entière dans la bulle), une information reste écrite ; plus de texte coupé ni de « voir tout »', async () => {
  const { estInformation, bulleDeRaison, BULLES_CADRE } = await import('../js/modules/achatscommun/negociation-fournisseur-vue.js');
  const { TEXTES } = await import('../js/modules/achatscommun/negociation-fournisseur.js');
  for (const t of [TEXTES.aucunMoinsCher, '0 € (au prix du moins cher)', 'moins de 1 €']) assert.equal(estInformation(t), true, t);
  for (const t of [TEXTES.rienAComparer, TEXTES.moinsCherIndisponible, 'pas assez de données pour le calculer (prix moyen inconnu)', '']) assert.equal(estInformation(t), false, t);
  assert.equal(bulleDeRaison(TEXTES.rienAComparer), 'Rien à comparer (article pas rapproché).');
  assert.equal(bulleDeRaison(TEXTES.moinsCherIndisponible), 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  assert.equal(bulleDeRaison('pas assez de données pour le calculer (prix moyen inconnu)'), 'Pas assez de données pour le calculer (prix moyen inconnu).');
  assert.equal(bulleDeRaison(''), BULLES_CADRE.sansRaison);
  for (const b of Object.values(BULLES_CADRE)) assert.match(b, /^[A-ZÉ].+\.$/);
  const vue = code('js/modules/achatscommun/negociation-fournisseur-vue.js');
  assert.match(vue, /estInformation\(t\) \? t : valeurManquante\(bulleDeRaison\(t\), libelle\)/);
  assert.doesNotMatch(vue, /voir tout|nf-voir|'prix inconnu'|'dépense non lue'/);
  // N3 (11/12/2026) : les cartes n'existent plus ; le dernier prix et le prix moyen d'un article sont dans le ⓘ « détail » de sa ligne « En cours » (même règle : « – ⓘ » et sa raison).
  const simple = code('js/modules/achatscommun/negociation-fournisseur-simple-vue.js');
  assert.match(simple, /x\.r\.dernier\.prix \?\? valeurManquante\(TEXTES_SIMPLE\.bullePayeInconnu, 'Dernier prix'\)/);
  assert.match(simple, /x\.r\.moyen\.prix \?\? valeurManquante\('Prix moyen inconnu : pas assez d’achats sur la période pour le calculer\.', 'Prix moyen'\)/);
  assert.doesNotMatch(vue, TIRET_SEUL);
  assert.doesNotMatch(simple, TIRET_SEUL);
});
test('B4-2 cas 2 (N3) : la phrase « N articles sans montant » est retirée avec les trois cases de chiffres ; le surcoût qui manque reste dit (« – ⓘ ») dans « Pour toi seulement »', () => {
  assert.doesNotMatch(code('js/modules/achatscommun/negociation-fournisseur-vue.js'), /articles sans montant/);
  assert.match(code('js/modules/achatscommun/negociation-fournisseur-simple-vue.js'), /modele\.surcout\.raisonDernier \?\? TEXTES\.sansRaison, 'Surcoût sur un an'/);
});
test('B4-3 cas 8 : dans les bulles de calcul et les phrases du cadre, plus aucun tiret seul : la raison en toutes lettres', async () => {
  const logique = code('js/modules/achatscommun/negociation-fournisseur.js');
  assert.doesNotMatch(logique, TIRET_SEUL);
  const { TEXTES, phraseNegociees, bullesEconomies } = await import('../js/modules/achatscommun/negociation-fournisseur.js');
  assert.equal(TEXTES.sansRaison, 'pas assez de données pour le calculer');
  assert.equal(phraseNegociees({ nbNegociees: 1, negociees: [{ nom: 'Ciment', prixAvant: null, prixObtenu: null, quand: null }] }), '1 article négocié : Ciment, prix inconnu → prix inconnu.');
  const b = bullesEconomies([], { mois: 12, totaux: {} });
  assert.equal(b.dernier.titre, 'Économies au dernier prix : pas assez de données pour le calculer');
  assert.doesNotMatch(`${b.dernier.titre} ${b.dernier.total} ${b.moyen.titre} ${b.moyen.total}`, /[—–]/);
});
test('B4-4 case « Économies obtenues » : cas vide = « – ⓘ » (la bulle dit pourquoi et quoi faire), la phrase du dessous reste ; un montant qui manque = « – ⓘ », suivi du ⓘ du calcul', async () => {
  const c = code('js/modules/tableauachats/case-economies.js');
  assert.match(c, /dataset: \{ role: 'economies-vide-chiffre' \} \}, valeurManquante\(BULLE_ECONOMIES_VIDE, 'Économies obtenues'\)\), h\('p', \{ class: 'ta-sous', dataset: \{ role: 'economies-vide' \} \}, modele\.sous\)/);
  assert.match(c, /celluleRaison\('pas assez de données pour le calculer', `economies-\$\{cle\}-raison`, `Économies \$\{libelle\}`\), ' ', infoBulle\(/);
  assert.doesNotMatch(c, TIRET_SEUL);
  assert.match(lire('js/modules/tableauachats/case-economies.js'), /BULLE_ECONOMIES_VIDE = 'Aucun prix convenu pour l’instant : note un résultat dans l’écran « Négociations » pour voir ici ce qu’il fait gagner\.'/);
});

test('B5 tuiles « chiffre » (Dirigeant, Pilotage) : sans chiffre = « – ⓘ » ; variation non calculable = « Variation : – ⓘ » ; la tuile vide d’un bloc (« Pas encore de données. ») ne change pas', () => {
  const c = code('js/modules/tableauachats/composants.js');
  assert.match(c, /sansChiffre: 'Pas de chiffre sur cette période\.'/);
  assert.match(c, /sansVariation: 'Variation non calculable : pas de chiffre sur la période précédente\.'/);
  assert.match(c, /dataset: \{ role: 'chiffre-manquant' \} \}, valeurManquante\(BULLES_TUILE\.sansChiffre, titre\)\)/);
  assert.match(c, /dataset: \{ role: 'variation-manquante' \} \}, 'Variation : ', valeurManquante\(BULLES_TUILE\.sansVariation, `Variation, \$\{titre\}`\)\)/);
  assert.match(c, /'Aucun résultat avec ces filtres\.' : 'Pas encore de données\.'/);
  assert.doesNotMatch(c, /'—'|'Variation non calculable\.'/);
});

test('B6 onglet « Fournisseurs et agences » : SIREN, Agences, Dernière facture et Part sans valeur = « – ⓘ » avec leur bulle ; plus de tiret seul', () => {
  const c = code('js/modules/tableauachats/onglet-fournisseurs.js');
  for (const [cle, libelle] of [['siren', 'SIREN'], ['agences', 'Agences'], ['derniere', 'Dernière facture'], ['part', 'Part']]) assert.match(c, new RegExp(`valeurManquante\\(BULLES_FOURNISSEURS\\.${cle}, '${libelle}'\\)`), cle);
  assert.match(c, /siren: 'SIREN inconnu : il n’a pas été lu sur les factures de ce fournisseur\.'/);
  assert.match(c, /part: 'Part non calculable : aucune dépense sur la sélection\.'/);
  assert.doesNotMatch(c, TIRET_SEUL);
  assert.match(c, /f\.siren \? `SIREN \$\{f\.siren\}` : 'SIREN inconnu'/); // dans la phrase du détail (cas 8) : en toutes lettres
});

test('B7-1 liste des Fournisseurs : « Factures », « SIREN » et « État » sans valeur = « – ⓘ » ; « Aucun IBAN lu » reste ÉCRIT, suivi d’un ⓘ ; la bulle de « Factures » dit ce qui est vrai', () => {
  const c = code('js/modules/achatsfournisseurs/ecran.js');
  for (const [cle, libelle] of [['factures', 'Factures'], ['siren', 'SIREN'], ['sansEtat', 'État']]) assert.match(c, new RegExp(`valeurManquante\\(BULLES_LISTE_FOURNISSEURS\\.${cle}, '${libelle}'\\)`), cle);
  // Décision A35 gardée : le signal « Aucun IBAN lu » se voit sans passer sur un ⓘ ; le ⓘ qui suit dit pourquoi.
  assert.match(c, /dataset: \{ role: 'sans-iban' \} \}, TEXTE_SANS_IBAN, ' ', iconeInfo\(BULLES_LISTE_FOURNISSEURS\.sansIban, 'IBAN'\)\)/);
  // nbFactures === null = fournisseur sans IBAN, ou IBAN connu seulement par une vérification : jamais « les factures n'ont pas pu être lues » (faux ici).
  assert.ok(lire('js/modules/achatsfournisseurs/ecran.js').includes("factures: 'Nombre de factures inconnu : aucune facture portant un IBAN n’a été lue pour ce fournisseur.'"));
  assert.doesNotMatch(c, /n’ont pas pu être lues/);
  assert.equal(c.match(TIRET_SEUL_G()).length, 1); // le seul tiret restant : un fournisseur sans nom, DANS le bouton du nom (pas de ⓘ dans un bouton)
  assert.match(c, /f\.nomCourt \|\| \(f\.nom \?\? '—'\)/); // 062 : nom court sinon vrai nom
});
test('B7-2 composant de fiche : une ligne NON modifiable sans valeur montre « – ⓘ » (`manque`) ; cas 9 : un champ modifiable vide ne change pas ; la sentinelle « — » des fiches reste', () => {
  const fiche = code('js/modules/achatscommun/fiche.js');
  assert.match(fiche, /const manque = l\.manque && !l\.modifiable && valeurVide\(l\.valeur\);/);
  assert.match(fiche, /manque \? valeurManquante\(l\.manque, l\.libelle\) : l\.valeur\)/);
  assert.equal(fiche.match(/l\.valeur === '—' \? '' : l\.valeur/g).length, 2); // les deux champs de saisie lisent toujours la sentinelle
  assert.match(code('js/modules/achatscommun/cles-metier.js'), /valeurVide = \(v\) => v === null \|\| v === undefined \|\| v === '—'/);
  assert.match(code('js/modules/achatscommun/fiche-fournisseur-logique.js'), /l\.valeur === '—'/);
});
test('B7-3 fiche du fournisseur : chaque ligne sans valeur choisit sa bulle selon ce qui s’est passé (vraiment absent, ou lecture en erreur) ; « Non lu » reste écrit ; Nom et E-mail (modifiables) n’ont pas de bulle', async () => {
  const c = code('js/modules/achatscommun/fiche-fournisseur.js');
  for (const cle of ['agences', 'iban', 'nb', 'derniere']) assert.match(c, new RegExp(`manque: bulleLigneFiche\\(fo, '${cle}'\\)`), cle);
  assert.match(c, /manque: BULLES_FICHE_FOURNISSEUR\.siren\b/);
  assert.doesNotMatch(c, /cle: 'nom'[^}]*manque:|cle: 'email'[^}]*manque:/);
  const { bulleLigneFiche, BULLES_FICHE_FOURNISSEUR: B, TEXTE_IBAN_NON_LU } = await import('../js/modules/achatscommun/fiche-fournisseur.js');
  const lu = { nbFactures: 0, ibansLus: true, agencesLues: true };
  // Tout a été lu : « vraiment absent ».
  assert.equal(bulleLigneFiche(lu, 'agences'), 'Aucune agence enregistrée pour ce fournisseur.');
  assert.equal(bulleLigneFiche(lu, 'iban'), 'Aucun IBAN lu sur les factures de ce fournisseur.');
  assert.equal(bulleLigneFiche(lu, 'derniere'), 'Pas de dernière facture : aucune facture lue pour ce fournisseur.');
  // Lecture en erreur : jamais « aucun… ».
  assert.equal(bulleLigneFiche({ ...lu, agencesLues: false }, 'agences'), 'Pas disponible pour l’instant : les agences n’ont pas pu être lues.');
  const sansFactures = { ...lu, nbFactures: null };
  for (const cle of ['nb', 'derniere', 'iban']) assert.equal(bulleLigneFiche(sansFactures, cle), 'Pas disponible pour l’instant : les factures n’ont pas pu être lues.', cle);
  assert.equal(bulleLigneFiche({ ...lu, ibansLus: false }, 'iban'), 'Pas disponible pour l’instant : les vérifications d’IBAN n’ont pas pu être lues.');
  for (const b of Object.values(B)) assert.match(b, /^[A-ZÉ].+\.$/);
  // « Non lu » (vérifications d'IBAN illisibles) reste ÉCRIT, suivi du ⓘ qui dit pourquoi.
  assert.equal(TEXTE_IBAN_NON_LU, 'Non lu');
  assert.match(c, /dataset: \{ role: 'iban-non-lu' \} \}, TEXTE_IBAN_NON_LU, ' ', iconeInfo\(BULLES_FICHE_FOURNISSEUR\.ibanNonLu, 'IBAN'\)\)/);
  // Le drapeau « agences lues » : posé par la lecture, porté par la logique ; un appelant qui ne dit rien garde le comportement d'avant (vrai).
  assert.match(code('js/modules/achatscommun/fiche-fournisseur-donnees.js'), /agencesLues: ag\.status === 'fulfilled' && !ag\.value\.tronque,/);
  const { fournisseursDuVolet } = await import('../js/modules/achatscommun/fiche-fournisseur-logique.js');
  const base = { fournisseurs: [{ id: 'f1', nom: 'Aciers Exemple', siren: '900000001' }], ibans: [], faux: [], factures: [] };
  assert.equal(fournisseursDuVolet(base)[0].agencesLues, true);
  assert.equal(fournisseursDuVolet({ ...base, agencesLues: false })[0].agencesLues, false);
  assert.deepEqual(fournisseursDuVolet({ ...base, agencesLues: false })[0].agences, []);
});
test('B8-1 liste des Articles : « Dernier prix HT » (lignes d’ARTICLES et de GROUPES) et « Acheté (12 mois) » sans valeur ; « Acheté » : « … » pendant la lecture, la raison du filtre « Poids € » sur une base sans Poids, « n’a pas pu être lu » seulement en erreur', async () => {
  const c = code('js/modules/achatsarticles/ecran.js');
  assert.match(c, /ouManque\(euros\(x\.stats\.dernierPrix\), BULLES_ARTICLES\.prix, 'Dernier prix HT'\)/); // lignes d'articles
  assert.match(c, /ouManque\(textePrixAssociation\(g\), BULLES_ARTICLES\.prixGroupe, 'Dernier prix HT'\)/); // lignes de groupes
  assert.match(c, /acheteOuManque\(texteAchete\(x\)\)/);
  assert.match(c, /acheteOuManque\(texteAcheteAssociation\(g\)\)/);
  assert.match(c, /const m = manqueAchete\(poidsEtat, TEXTE_POIDS_INDISPONIBLE\);/); // la MÊME raison que le filtre « Poids € » du même écran
  assert.match(c, /m\.attente \? h\('span', \{ class: 'aide', role: 'status', title: 'Lecture du « Poids »…', dataset: \{ role: 'achete-lecture' \} \}, '…'\)/);
  const L = await import('../js/modules/achatsarticles/logique.js');
  const { TEXTE_POIDS_INDISPONIBLE } = await import('../js/os/poids-euros.js');
  assert.equal(L.texteAchete({ poids: null }), '—'); assert.equal(L.texteAcheteAssociation({}), '—'); assert.equal(L.textePrixAssociation({ prixMin: null, prixMax: null }), '—');
  for (const etat of [null, undefined, 'calcul']) assert.deepEqual(L.manqueAchete(etat, TEXTE_POIDS_INDISPONIBLE), { attente: true });
  assert.deepEqual(L.manqueAchete('absent', TEXTE_POIDS_INDISPONIBLE), { attente: false, bulle: 'Pas encore possible avec cette base.' });
  assert.deepEqual(L.manqueAchete('erreur', TEXTE_POIDS_INDISPONIBLE), { attente: false, bulle: 'Pas disponible pour l’instant : le « Poids » n’a pas pu être lu.' });
  assert.equal(L.BULLES_ARTICLES.prix, 'Pas encore de prix : aucune ligne de facture acceptée pour cet article.');
  assert.equal(L.BULLES_ARTICLES.prixGroupe, 'Pas encore de prix : aucune ligne de facture acceptée pour les articles fournisseurs de cet article interne.'); // un groupe n'est pas « cet article »
});
test('B8-2 fenêtre « Groupe » : le surcoût qui manque (G2, G3, G4) = « Surcoût sur un an : – ⓘ » ; lecture en échec : « … n’a pas pu être lu » ; « se calculera après « Enregistrer » » (G1) et « 0 € » (G5) restent écrits', async () => {
  const { RAISONS_MANQUE_GROUPE, LIBELLE_SURCOUT_GROUPE, RAISONS_GROUPE } = await import('../js/modules/achatsarticles/association.js');
  assert.deepEqual([...RAISONS_MANQUE_GROUPE], ['G2', 'G3', 'G4']);
  assert.equal(LIBELLE_SURCOUT_GROUPE, 'Surcoût sur un an : ');
  for (const g of RAISONS_MANQUE_GROUPE) assert.ok(RAISONS_GROUPE[g].texte.startsWith(`${LIBELLE_SURCOUT_GROUPE}pas assez de données`), g); // la bulle porte les mêmes mots que la ligne d'avant
  const fenetre = code('js/modules/achatsarticles/ecran-association.js');
  assert.match(fenetre, /valeurManquante\(lectureEnEchec \? BULLE_SURCOUT_GROUPE_NON_LU : phraseBulle\(manqueGroupe\.court\), 'Surcoût sur un an'\)/);
  // Lecture du surcoût en ÉCHEC ≠ pas assez de données : la bulle dit « n'a pas pu être lu » (les mots de la carte de Prix et hausses).
  const { BULLE_SURCOUT_GROUPE_NON_LU } = await import('../js/modules/achatsarticles/association.js');
  assert.equal(BULLE_SURCOUT_GROUPE_NON_LU, 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.');
  assert.match(fenetre, /const lectureEnEchec = manqueGroupe\?\.code === 'G4' && cartesBase === null && surcoutEnEchec;/);
  assert.match(fenetre, /surcoutEnEchec = !\(m instanceof Map\);/);
  assert.match(fenetre, /cartesBase = null; surcoutEnEchec = true; actualiser\(\);/);
});

test('B9-1 page d’une facture : chaque champ lu et chaque case des lignes passe par ouManque (« Non lu sur la facture. ») ; « Remise » d’une ligne SANS remise n’est pas un manque : « — » comme avant', async () => {
  const c = code('js/modules/achatsfactures/examiner.js');
  assert.match(c, /const ligneChamp = \(libelle, valeur, cle, bulle = lecturePasFinie\(d\?\.f\)\?\.bulle \?\? BULLES_FACTURE\.nonLu\) => .*ouManque\(valeur, bulle, libelle\)/);
  for (const libelle of ['Réf.', 'Désignation', 'Qté', 'Total HT', 'TVA']) assert.match(c, new RegExp(`ouManque\\([^\\n]*'${libelle.replace('.', '\\.')}'\\)`), libelle);
  assert.match(c, /const nomPrix = deuxPrix \? 'Prix net HT' : 'Prix unitaire HT';/); // la colonne du prix suit ce qu'imprime la facture
  assert.match(c, /ouManque\(euros\(prix\), BULLES_FACTURE\.nonLu, nomPrix\)/);
  assert.match(c, /dataset: \{ libelle: 'Remise' \} \}, l\.remise_pct \? `\$\{nombre\(l\.remise_pct\)\} %` : '—'\)/); // pas un ⓘ par ligne
  const { BULLES_FACTURE } = await import('../js/modules/achatsfactures/logique.js');
  assert.equal(BULLES_FACTURE.nonLu, 'Non lu sur la facture.');
  assert.equal(BULLES_FACTURE.remise, undefined);
  assert.equal(BULLES_FACTURE.sansDecision, undefined);
  assert.equal(BULLES_FACTURE.delai, 'Aucune facture validée ce mois : pas de délai à calculer.'); // « ce mois », comme la tuile
  for (const b of Object.values(BULLES_FACTURE)) assert.match(b, /^[A-ZÉ].+\.$/);
});
test('B9-2 liste et Kanban des Factures : « N° », « Date », « Montant TTC » sans valeur = « – ⓘ » ; « Décidée le/par » d’une facture pas encore décidée est sans objet : « — » comme avant ; tuile du délai ; plus de fenêtre du courriel (PR A)', () => {
  const ecran = code('js/modules/achatsfactures/ecran.js');
  assert.match(ecran, /ouManque\(dateFr\(f\.date_facture\), bulleNonLue\(f\), 'Date'\)/);
  assert.match(ecran, /f\.numero \?\? ouManque\('—', bulleNonLue\(f\), 'N°'\)/);
  assert.match(ecran, /'N° ', f\.numero \?\? ouManque\('—', bulleNonLue\(f\), 'Numéro'\)/); // carte du Kanban
  assert.match(ecran, /ouManque\(eurosFacture\(f\.montant_ttc, f\), bulleNonLue\(f\), 'Montant TTC'\)/);
  assert.match(ecran, /h\('span', \{ class: 'aide' \}, ` par \$\{f\.decide_par\}`\) : null\] : '—'\)/);
  assert.doesNotMatch(ecran, /sansDecision/);
  assert.match(code('js/modules/achatsfactures/appli.js'), /ouManque\(delaiLisible\(c\.delaiMoyenJours\), BULLES_FACTURE\.delai, 'Délai moyen de validation'\)/);
  // PR A (D35-D38) : la fenêtre du courriel n'existe plus ; sa bulle non plus.
  assert.doesNotMatch(code('js/modules/achatsfactures/fenetres.js'), /BULLES_FACTURE\.courriel|fenetreCourriel/);
});
test('B9-3 volet de l’application Factures : une ligne de liste (un bouton) écrit sa raison en toutes lettres, jamais un tiret seul ; les fiches portent leur bulle sur les lignes non modifiables', () => {
  const c = code('js/modules/achatsfactures/volet.js');
  assert.equal((c.match(/\|\| '—'/g) ?? []).length, 0);
  assert.equal(c.match(/\|\| TEXTES_SANS_DETAIL\./g).length, 3);
  assert.match(c, /Object\.values\(TEXTES_SANS_DETAIL\)\.includes\(detail\) \? null : detail/); // l'infobulle de la ligne ne répète pas ce texte
  for (const cle of ['unite', 'article', 'code', 'statut']) assert.match(c, new RegExp(`manque: BULLES_VOLET\\.${cle}\\b`), cle);
  assert.doesNotMatch(c, /cle: 'nom'[^}]*manque:|cle: 'client'[^}]*manque:|cle: 'adresse'[^}]*manque:/); // cas 9 : champs à remplir
});
function TIRET_SEUL_G() { return /'[—–]'/g; }
