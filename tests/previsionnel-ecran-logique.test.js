// Module Prévisionnel, PR 6 : la logique PURE de l'écran (js/modules/previsionnel/logique.js) et la forme de `previsionnel_lire_etat` que l'écran lit (4 mois, en-tête, motifs).
// Aucun réseau, aucune base : le vrai service du serveur tourne sur une fausse base en mémoire (tests/_previsionnel-fausse-base.js).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { lireClasseur, ecrireMontants } from '../functions/src/previsionnel/index.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import {
  montantCase, montantEuros, titreMois, nomMois, styleDeCase, largeursEnPourcent, construireRangees, messageAncienFichier, titreRecapitulatif, messageErreur, messageGeste, messageErreurFenetre, phraseCasesNonEcrites, verifierMetadonnees, verifierContenuExcel,
  estASaisir, texteDonneesIA, SEUIL_GROUPE, texteAutre,
} from '../js/modules/previsionnel/logique.js';

describe('P6 formats', () => {
  test('P6.5 une ligne sans montant sur les mois montrés mais avec un chiffre ailleurs (autre mois, total) ne se replie pas', () => {
    const rien = (n, autres) => ({ ligne: n, libelle: 'S' + n, calculee: false, ligne_id: 'l' + n, case: { valeur: null, manque: { code: 'mois_vide' } }, cases: { 1: { valeur: null, manque: { code: 'mois_vide' } }, 2: { valeur: null, manque: { code: 'mois_vide' } } }, autres });
    const rep = { mois: 2, mois_affiches: [1, 2], entete: { ligne: 1, derniere_ligne: 6 }, lignes: [2, 3, 4, 5].map((n) => rien(n, n === 3 ? { O: { v: 500, pct: false } } : {})) };
    const g = construireRangees(rep).map((r) => r.genre);
    assert.ok(g.includes('ligne') && !g.every((x) => x === 'groupe'), 'la ligne avec un total reste visible');
  });
  test('P6.2 autres colonnes du fichier : nombre, pourcentage, texte, numéro de compte, case vide', () => {
    assert.equal(texteAutre({ v: 90173700, pct: false }).replace(/\s/g, ' '), '901 737');
    assert.equal(texteAutre({ v: 12.5, pct: true }).replace(/\s/g, ' '), '12,5 %');
    assert.equal(texteAutre({ v: 100, pct: true }).replace(/\s/g, ' '), '100 %');
    assert.equal(texteAutre({ t: '% CA' }), '% CA');
    assert.equal(texteAutre({ v: 70613000, pct: false }, 'N°cte'), '706130');
    assert.equal(texteAutre(undefined), '');
    assert.equal(texteAutre({ v: Number.NaN }), '');
  });

  test('P6.2 montants : sans « € », sans décimales rondes, avec centimes seulement s\'il y en a', () => {
    assert.equal(montantCase(250000).replace(/\s/g, ' '), '2 500');
    assert.equal(montantCase(250050).replace(/\s/g, ' '), '2 500,50');
    assert.equal(montantCase(-30000), '-300');
    assert.equal(montantCase(null), null);
    assert.equal(montantEuros(290000).replace(/\s/g, ' '), '2 900 €');
    assert.equal(montantEuros(null), '–');
  });
  test('P6.2 mois : « Octobre 2026 », l\'année vient de l\'appelant', () => {
    assert.equal(titreMois(2026, 10), 'Octobre 2026');
    assert.equal(nomMois(2), 'février');
  });
  test('P6.2 styles : seulement des couleurs #RRGGBB venues du fichier ; tout le reste est ignoré', () => {
    assert.deepEqual(styleDeCase({ fond: '#D9E1F2', couleur: '#000000', gras: true }), { backgroundColor: '#D9E1F2', color: '#000000', fontWeight: '700' });
    assert.deepEqual(styleDeCase({ fond: 'red; background:url(x)', couleur: 'expression(1)' }), {});
    assert.deepEqual(styleDeCase(null), {});
  });
  test('P6.2 largeurs : pourcentages qui font 100, une colonne sans largeur prend la médiane', () => {
    const p = largeursEnPourcent(['A', 'B', 'C'], { A: 30, B: 10 });
    assert.equal(p.length, 3);
    assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 100) < 0.5);
    assert.ok(p.every((x) => x > 0));
  });
});

describe('P6 textes', () => {
  test('P6.11 ancien fichier : le ou les mois validés qui manquent, puis le nom du dernier fichier', () => {
    assert.equal(messageAncienFichier([9], 'prev.xlsx'), 'Le mois de septembre, déjà validé, n’y est pas. Ajoute plutôt la dernière version de prev.xlsx.');
    assert.match(messageAncienFichier([8, 9], 'prev.xlsx'), /Les mois de août et septembre, déjà validés, n’y sont pas/);
  });
  test('P6.10 récapitulatif : singulier et pluriel', () => {
    assert.equal(titreRecapitulatif(1), '1 case changée dans votre fichier');
    assert.equal(titreRecapitulatif(3), '3 cases changées dans votre fichier');
  });
  test('P6.6 erreurs : un compte non autorisé ne lit jamais « Reconnecte-toi » ; pas de « Réessayer » pour un refus de droit', () => {
    const e = Object.assign(new Error('x'), { codeServeur: 'previsionnel_droit_refuse', code: 'reconnexion' });
    assert.deepEqual([messageErreur(e).texte, messageErreur(e).reessayer, messageErreur(e).acces], ['Cet écran est réservé aux personnes autorisées.', false, false]);
    assert.equal(messageErreur(Object.assign(new Error('x'), { code: 'reconnexion' })).acces, true);
    assert.equal(messageErreur(new Error('x')).reessayer, true);
    const refus = Object.assign(new Error('Reconnecte-toi'), { codeServeur: 'personne_requise' });
    assert.equal(messageGeste(refus), 'Cet écran est réservé aux personnes autorisées.');
    assert.equal(messageErreurFenetre(refus), 'Cet écran est réservé aux personnes autorisées.');
    assert.equal(messageErreurFenetre(new Error('autre')), null);
    assert.equal(messageGeste(new Error('Fichier refusé')), 'Fichier refusé');
  });
  test('P6.7 téléchargement : phrase des cases non écrites', () => {
    assert.equal(phraseCasesNonEcrites(0), null);
    assert.equal(phraseCasesNonEcrites(1), '1 case n’a pas pu être écrite dans le fichier');
    assert.equal(phraseCasesNonEcrites(3), '3 cases n’ont pas pu être écrites dans le fichier');
  });
  test('P6.8 fichier : seulement un .xlsx de taille raisonnable, dont les deux premiers octets sont « PK »', () => {
    assert.match(verifierMetadonnees({ name: 'a.txt', size: 5000 }), /\.xlsx/);
    assert.match(verifierMetadonnees({ name: 'a.xlsx', size: 0 }), /vide/);
    assert.match(verifierMetadonnees({ name: 'a.xlsx', size: 11 * 1024 * 1024 }), /trop gros/);
    assert.equal(verifierMetadonnees({ name: 'a.xlsx', size: 5000 }), null);
    assert.equal(verifierContenuExcel(new Uint8Array([0x50, 0x4b])), null);
    assert.match(verifierContenuExcel(new Uint8Array([1, 2])), /pas un vrai fichier Excel/);
  });
  test('P6.7 « Données et IA » : le texte du brief, sans nom de personne', () => {
    const t = texteDonneesIA();
    assert.match(t, /Jamais envoyé/);
    assert.match(t, /sans aucun nom/);
    assert.match(t, /ChatGPT, Claude/);
  });
});

describe('P6 forme de previsionnel_lire_etat (ce que l\'écran lit)', () => {
  const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [['https', ''].join(':') + '//app.exemple.test'] };
  async function monter() {
    const base = fausseBase();
    const f = new Map();
    const stockage = { async ecrire(b, n, c) { f.set(n, Buffer.from(c)); }, async lire(b, n) { return f.has(n) ? { contenu: f.get(n) } : null; } };
    const s = creerServicePrevisionnel({ lireConfiguration: async () => validerConfiguration(JSON.stringify(SECRET)), ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: ['a@x.test'], comptesTitulaires: [] });
    const app = (action, d = {}) => s.executer({ voie: 'navigateur', email: 'a@x.test' }, { ...d, action });
    return app;
  }
  test('P6.2 sans fichier : { aucun_fichier: true } (l\'écran montre le cas vide)', async () => {
    const app = await monter();
    assert.equal((await app('previsionnel_lire_etat', {})).aucun_fichier, true);
  });
  test('P6.2 avec fichier : mois affichés (4 au plus, finissant au mois choisi), en-tête, cases par mois, styles', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 3 });
    assert.deepEqual(e.mois_affiches, [1, 2, 3]);
    assert.equal(e.mois, 3);
    assert.ok(e.entete.textes && e.entete.colonne_libelle && e.entete.derniere_ligne > e.entete.ligne);
    const l = e.lignes.find((x) => !x.calculee);
    for (const m of e.mois_affiches) assert.ok(l.cases[m] && 'valeur' in l.cases[m]);
    assert.ok(Object.keys(e.styles).length > 0);
    assert.deepEqual(e.mois_valides, []);
    await app('previsionnel_valider_mois', { annee: e.annee, mois: 1 });
    assert.deepEqual((await app('previsionnel_lire_etat', { mois: 3 })).mois_valides, [1]);
    // TOUTES les colonnes du fichier sont montrées (libellé, compte, les 12 mois, les autres) ; les styles : ces colonnes et les lignes de l'en-tête jusqu'à la dernière ; couleurs au format #RRGGBB
    const montrees = new Set(e.entete.colonnes);
    for (const c of [e.entete.colonne_libelle, e.entete.colonne_compte, ...Object.values(e.colonnes_mois)]) assert.ok(montrees.has(c), `colonne du fichier absente de l'écran : ${c}`);
    const ligneSuivie = e.lignes.find((x) => !x.calculee);
    for (const m of e.mois_affiches) assert.equal(ligneSuivie.autres[e.colonnes_mois[m]], undefined, 'un mois montré a sa case, pas une copie du fichier');
    const horsAffichage = Object.keys(e.colonnes_mois).map(Number).filter((m) => !e.mois_affiches.includes(m)).map((m) => e.colonnes_mois[m]);
    assert.equal(horsAffichage.length, 9, 'les 9 autres mois du fichier ne sont pas des cases à corriger');
    assert.ok(montrees.has(horsAffichage[0]) && ligneSuivie.autres[horsAffichage[0]] !== undefined || e.lignes.some((x) => Number.isFinite(x.autres[horsAffichage[0]]?.v)), 'un mois hors affichage est lu dans le fichier');
    assert.ok(Object.values(e.entete.textes).includes('Total') && e.lignes.some((x) => Number.isFinite(x.autres.O?.v)), 'la colonne Total est montrée avec ses chiffres');
    assert.ok(e.lignes.every((x) => x.autres && typeof x.autres === 'object'), 'chaque ligne porte ses autres colonnes (lues dans le fichier)');
    for (const [a, st] of Object.entries(e.styles)) {
      const [, col, lg] = /^([A-Z]+)(\d+)$/.exec(a);
      assert.ok(montrees.has(col) && Number(lg) >= e.entete.ligne && Number(lg) <= e.entete.derniere_ligne, `style hors tableau : ${a}`);
      for (const k of ['fond', 'couleur']) assert.ok(st[k] === undefined || /^#[0-9A-Fa-f]{6}$/.test(st[k]), `${a}.${k}`);
    }
    assert.ok(Object.keys(e.colonnes_mois).length === 12 && !Object.keys(e.styles).some((a) => !montrees.has(/^[A-Z]+/.exec(a)[0])));
    const e6 = await app('previsionnel_lire_etat', { mois: 6 });
    assert.deepEqual(e6.mois_affiches, [3, 4, 5, 6]);
  });
  test('P6.2 prochain mois à faire : un fichier déjà rempli jusqu\'en mars s\'ouvre sur avril, et un mois passé n\'a jamais « à saisir »', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', {});
    assert.equal(e.mois, 4, 'le fichier a des chiffres de janvier à mars : le mois à faire est avril');
    const passe = await app('previsionnel_lire_etat', { mois: 2 });
    const aSaisir = passe.lignes.filter((x) => !x.calculee && estASaisir(x.case));
    assert.equal(aSaisir.length, 0, 'un mois passé : rien à saisir (les cases vides disent seulement « aucun montant »)');
    assert.ok(passe.lignes.filter((x) => !x.calculee && x.case.valeur === null).every((x) => x.case.manque.code === 'mois_vide'));
  });
  test('P6.2 prochain mois à faire : un chiffre isolé en décembre ne rend pas toute l\'année « passée »', async () => {
    const app = await monter();
    const F = fabriquerClasseur();
    const une = lireClasseur(F.octets).lignes.find((l) => !l.calculee && l.valeurs?.[3] != null);
    const avecDecembre = ecrireMontants(F.octets, 12, [{ ligne: une.ligne, montant: 123400 }], { ecraser: true }).octets;
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: Buffer.from(avecDecembre).toString('base64') });
    const e = await app('previsionnel_lire_etat', {});
    assert.equal(e.mois, 4, 'une seule case en décembre : le mois à faire reste avril');
  });
  test('P6.4 donnée manquante : chaque case vide d\'un mois sans montant porte un motif (jamais vide), « à saisir » seulement pour le mois choisi', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 5 });
    const vides = e.lignes.filter((x) => !x.calculee).flatMap((x) => e.mois_affiches.map((m) => x.cases[m]).filter((c) => c.valeur === null));
    assert.ok(vides.length > 0);
    for (const c of vides) assert.ok(typeof c.manque?.motif === 'string' && c.manque.motif.length > 5, 'motif présent');
    const choisi = e.lignes.filter((x) => !x.calculee).map((x) => x.case.manque);
    assert.ok(choisi.every((q) => q && typeof q.code === 'string' && q.code !== 'mois_vide'), 'mois choisi : le code exact du motif');
    const autres = e.lignes.filter((x) => !x.calculee).flatMap((x) => e.mois_affiches.filter((mm) => mm !== e.mois).map((mm) => x.cases[mm]));
    assert.ok(autres.every((c) => c.valeur !== null || c.manque.code === 'mois_vide' || c.manque.code === 'ligne_douteuse'), 'autres mois vides : mois_vide');
    assert.equal(estASaisir({ valeur: null, manque: { code: 'sans_source', motif: 'x' } }), true, 'une ligne sans compte est « à saisir » (dessin B2)');
    assert.equal(estASaisir({ valeur: null, manque: { code: 'mois_vide', motif: 'x' } }), false);
    assert.equal(estASaisir({ valeur: null, manque: { code: 'balance_absente', motif: 'x' } }), true);
    assert.equal(estASaisir({ valeur: 100 }), false);
  });
  test('P6.2 rangées : les lignes sans montant qui se suivent (au moins 3) deviennent UN groupe ; aucune ligne ne disparaît', async () => {
    const app = await monter();
    await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: fabriquerClasseur().octets.toString('base64') });
    const e = await app('previsionnel_lire_etat', { mois: 6 });
    const rangees = construireRangees(e);
    const comptees = rangees.reduce((n, r) => n + (r.genre === 'ligne' ? 1 : r.genre === 'groupe' ? r.lignes.length : 0), 0);
    assert.equal(comptees, e.lignes.length, 'toutes les lignes du fichier restent (en ligne ou dans un groupe)');
    assert.ok(rangees.filter((r) => r.genre === 'groupe').every((g) => g.lignes.length >= SEUIL_GROUPE));
  });
});

describe('P6 regroupement des lignes sans montant', () => {
  const vide = { valeur: null, question_ouverte: false, manque: { code: 'mois_vide', motif: 'x' } };
  const aSaisir = { valeur: null, question_ouverte: false, manque: { code: 'balance_absente', motif: 'x' } };
  const ligne = (n, c, extra = {}) => ({ ligne: n, ligne_id: `id${n}`, calculee: false, cases: { 1: c, 2: c }, case: c, ...extra });
  const rep = (lignes, moisAffiches = [1, 2]) => ({ mois: 2, mois_affiches: moisAffiches, entete: { ligne: 1, derniere_ligne: 1 + lignes.length }, lignes });
  test('au moins 3 lignes sans montant de suite = un groupe', () => {
    const r = construireRangees(rep([ligne(2, vide), ligne(3, vide), ligne(4, vide), ligne(5, { valeur: 100 })]));
    assert.deepEqual(r.map((x) => x.genre), ['groupe', 'ligne']);
  });
  test('une ligne « à saisir » ne se replie jamais', () => {
    const r = construireRangees(rep([ligne(2, vide), ligne(3, aSaisir), ligne(4, vide), ligne(5, vide)]));
    assert.ok(r.every((x) => x.genre !== 'groupe'));
  });
  test('un seul mois montré : rien ne se replie', () => {
    const r = construireRangees(rep([ligne(2, vide), ligne(3, vide), ligne(4, vide)], [2]));
    assert.ok(r.every((x) => x.genre === 'ligne'));
  });
  test('un titre sans chiffre (pas de poste en base) ne part pas dans le groupe', () => {
    const r = construireRangees(rep([ligne(2, vide, { ligne_id: null }), ligne(3, vide), ligne(4, vide), ligne(5, vide)]));
    assert.equal(r[0].genre, 'ligne');
    assert.equal(r[1].genre, 'groupe');
  });
  test('montant illisible : montantCase rend null (l\'écran montre « – ⓘ »)', () => {
    assert.equal(montantCase(12.5), null);
    assert.equal(montantCase('12'), null);
  });
});

describe('P6 le module est branché sans passe-droit', () => {
  const lire = (c) => readFileSync(new URL(c, import.meta.url), 'utf8');
  test('P6.1 aucune lecture de table directe, aucun appel réseau, aucune couleur écrite dans le module', () => {
    for (const f of ['index.js', 'ecrans.js', 'donnees.js', 'ecran-tableau.js', 'depot.js', 'logique.js', 'etat.js']) {
      const src = lire(`../js/modules/previsionnel/${f}`).replace(/\/\/.*$/gm, '');
      assert.ok(!/fetch\(|XMLHttpRequest|actions-metier|\.lire\(|clientBase\(\)\.lire/.test(src), `${f} : aucun appel direct à une table ni au réseau`);
      assert.ok(!/#[0-9a-fA-F]{6}\b/.test(src.replace(/HEX = [^\n]*/, '')), `${f} : aucune couleur écrite en dur`);
    }
  });
  test('P6.1 le module est éteint par défaut, réservé, sans outil MCP ni collection', async () => {
    const { MODULES_DECLARES } = await import('../js/os/registre.js');
    const m = MODULES_DECLARES.find((x) => x.id === 'previsionnel');
    assert.ok(m && m.surReglage === true && m.seulJerome === true && m.outilsMcp.length === 0 && m.collections.length === 0 && m.dependances.length === 0);
    assert.equal(m.entreeMenu, 'previsionnel/tableau');
  });
});

describe('P9 les questions', () => {
  const rep = { mois: 3, annee: 2026, lignes: [{ ligne_id: 'a', libelle: 'Frais 1', compte: '606000', case: { valeur_lue: 100000, valeur: 90000, valeur_lue_genre: 'balance' } }, { ligne_id: 'b', libelle: 'Total', calculee: true }, { libelle: 'sans id' }],
    questions: [{ id: 'q1', type: 'roles', genre: 'autre', mois: null, annee: 2026 }, { id: 'q2', type: 'compte', objet: '655000', genre: 'compte_inconnu', mois: null },
      { id: 'q3', type: 'case', genre: 'correction_ou_nouveau_chiffre', mois: 3, ligne_id: 'a' }, { id: 'q4', type: 'case', genre: 'correction_ou_nouveau_chiffre', mois: 5 }, { id: 'q5', type: 'roles', genre: 'autre', mois: null, annee: 2025 }] };
  test('9.1 le cadre montre les questions de l\'application de l\'année affichée ; le redépôt a son cadre ; le compte unique vaut pour le titre ET pour la fenêtre « Valider »', async () => {
    const { questionsDuMois, titreQuestionsMois, nbQuestionsAffichees } = await import('../js/modules/previsionnel/logique.js');
    assert.deepEqual(questionsDuMois(rep).map((q) => q.id), ['q1', 'q2']);
    assert.equal(nbQuestionsAffichees(rep), 3, 'cadre (2) + redépôt montré (1) ; une question d\'un autre mois ou d\'une autre année n\'est pas comptée');
    assert.equal(titreQuestionsMois(1), '1 question avant de valider le mois : voir');
    assert.equal(titreQuestionsMois(2), '2 questions avant de valider le mois : voir');
    assert.deepEqual(questionsDuMois({}), []);
  });
  test('9.4 les lignes proposées pour un compte : celles du tableau, sans les lignes calculées', async () => {
    const { lignesPourCompte } = await import('../js/modules/previsionnel/logique.js');
    assert.deepEqual(lignesPourCompte(rep), [{ id: 'a', libelle: 'Frais 1', compte: '606000' }]);
  });
  test('9.7 l\'avertissement avant de valider dit les cases, les questions et le montant non rangé (accord au singulier sous 2 €)', async () => {
    const { avertissementsValidation } = await import('../js/modules/previsionnel/logique.js');
    assert.deepEqual(avertissementsValidation({}), []);
    const l = avertissementsValidation({ aSaisir: 1, questions: 2, nonRange: { comptes: 2, montant: 80000 } });
    assert.equal(l.length, 3);
    assert.match(l[2].replace(/\s/g, ' '), /2 comptes de la balance ne sont rangés sur aucune ligne : 800 € ne sont pas comptés\./);
    assert.match(avertissementsValidation({ nonRange: { comptes: 1, montant: 100 } })[0].replace(/\s/g, ' '), /1 compte de la balance n’est rangé sur aucune ligne : 1 € n’est pas compté\./);
    assert.equal(avertissementsValidation({ nonRange: { comptes: 0, montant: 0 } }).length, 0);
  });
});
