// Module Trésorerie, PR 7 : la logique PURE de l'écran pour l'Excel, l'impression et la section « Sauvegarde » (js/modules/tresorerie/logique-excel.js, export-excel.js). Aucun navigateur.
// Préfixe T-PR7.L. Le DOM de `exporterExcel` est remplacé par de faux appels (donnees, verifier, enregistrer, signaler).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ACTION_EXPORTER_EXCEL, TYPE_XLSX, TEXTES_EXCEL, texteCopie, messageExport, MESSAGE_EXPORT_DEFAUT, MESSAGES_EXPORT, octetsDeBase64, nomSur, lireReponseExcel, titreImpression, OCTETS_MAX,
} from '../js/modules/tresorerie/logique-excel.js';
import { TEXTES, MESSAGES_ERREUR } from '../js/modules/tresorerie/logique.js';
import { ACTIONS_TRESORERIE, OCTETS_EXCEL_MAX } from '../functions/src/base/tresorerie-base.js';
import { fabriquerClasseurTresorerie, TYPE_XLSX as TYPE_XLSX_SERVEUR } from '../functions/src/base/tresorerie-excel.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';

const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);
const reponse = (sur = {}) => ({ ok: true, nom: '2026-12-15 tresorerie.xlsx', mime: TYPE_XLSX, contenu: ZIP.toString('base64'), nb_mois: 12, ...sur });
const code = (codeServeur) => Object.assign(new Error('x'), { codeServeur });

describe('T-PR7.L1 la porte et les noms', () => {
  test('T-PR7.L1 l\'action de l\'écran est celle du serveur', () => {
    assert.equal(ACTION_EXPORTER_EXCEL, 'tresorerie_exporter_excel');
    assert.ok(ACTIONS_TRESORERIE.includes(ACTION_EXPORTER_EXCEL));
  });
  test('T-PR7.L1 `donnees.exporterExcel()` appelle la porte, sans paramètre', async () => {
    const appels = [];
    const d = creerDonnees({ client: { action: async (nom, corps) => { appels.push([nom, corps]); return reponse(); } } });
    await d.exporterExcel();
    assert.deepEqual(appels, [['tresorerie_exporter_excel', {}]]);
  });
  test('T-PR7.L1 le type du fichier est celui du serveur', () => {
    assert.equal(TYPE_XLSX, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.equal(TYPE_XLSX, TYPE_XLSX_SERVEUR);
    assert.equal(OCTETS_MAX, OCTETS_EXCEL_MAX);
  });
});

describe('T-PR7.L2 la copie de secours', () => {
  test('T-PR7.L2 sans date : « jamais faite » (le texte de la PR 3, inchangé)', () => {
    for (const v of [null, undefined, '', 'hier', '2026-12-15T10:00:00Z']) assert.equal(texteCopie(v), TEXTES.copie, String(v));
    assert.equal(TEXTES.copie, 'Copie de secours : jamais faite');
  });
  test('T-PR7.L2 avec une date « AAAA-MM-JJ » : « faite le 15/12/26 » (jamais une date inventée)', () => {
    assert.equal(texteCopie('2026-12-15'), 'Copie de secours : faite le 15/12/26');
    assert.equal(texteCopie('2027-01-02'), 'Copie de secours : faite le 02/01/27');
  });
});

describe('T-PR7.L3 les erreurs lisent leur phrase en français', () => {
  test('T-PR7.L3 un 403 « droit refusé » dit sa phrase, jamais « Réessaie »', () => {
    assert.equal(messageExport(code('tresorerie_droit_refuse')), MESSAGES_ERREUR.tresorerie_droit_refuse);
    assert.doesNotMatch(messageExport(code('tresorerie_droit_refuse')), /Réessaie/);
  });
  test('T-PR7.L3 non installée, base injoignable, porte non branchée : leur phrase', () => {
    for (const c of ['non_installe', 'base_injoignable', 'porte_non_branchee']) assert.equal(messageExport(code(c)), MESSAGES_ERREUR[c]);
  });
  test('T-PR7.L3 « trop gros » parle du fichier, pas du tableau', () => {
    assert.match(messageExport(code('trop_de_lignes')), /fichier Excel/);
    assert.notEqual(messageExport(code('trop_de_lignes')), MESSAGES_ERREUR.trop_de_lignes);
  });
  test('T-PR7.L3 un code inconnu, une erreur sans code ou un objet vide : une phrase simple, jamais le détail ni le code', () => {
    for (const e of [code('detail_interne_42'), new Error('100,00 € Société A'), {}, null, undefined, code(42)]) {
      const m = messageExport(e);
      assert.equal(m, MESSAGE_EXPORT_DEFAUT);
      assert.doesNotMatch(m, /100|Société|detail|42/);
    }
  });
  test('T-PR7.L3 aucune phrase ne contient « CRM », de prénom ni d\'adresse web', () => {
    const PRENOMS = /\b(Jérôme|Jerome|Gilles|Jana|Yana|Ingrid|Sandrine|Charles|Marie|Pierre|Paul|Jean|Sophie|Julien|Nicolas|Thomas|Laurent|Céline|Isabelle)\b/i;
    for (const m of [...Object.values(MESSAGES_EXPORT), MESSAGE_EXPORT_DEFAUT, ...Object.values(TEXTES_EXCEL)]) { assert.doesNotMatch(m, /CRM|https?:|www\./i, m); assert.doesNotMatch(m, PRENOMS, m); }
  });
});

describe('T-PR7.L4 lire la réponse de la porte', () => {
  test('T-PR7.L4 une réponse valide rend le nom et les octets', () => {
    const f = lireReponseExcel(reponse());
    assert.equal(f.nom, '2026-12-15 tresorerie.xlsx');
    assert.ok(f.octets instanceof Uint8Array);
    assert.equal(f.octets[0], 0x50);
    assert.equal(f.octets.length, ZIP.length);
  });
  test('T-PR7.L4 le vrai fichier du serveur passe la lecture et reste un zip', () => {
    const vrai = fabriquerClasseurTresorerie({ lignes: [], prevision: { saisie: null, a_payer_fin_mois: 0, a_recevoir_fin_mois: 0, dont_en_retard: 0, nb_sans_date: 0, nb_a_recevoir_sans_date: 0, semaines: [] }, aujourdhui: '2026-12-15' });
    const f = lireReponseExcel(reponse({ contenu: vrai.octets.toString('base64') }));
    assert.deepEqual([...f.octets.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    assert.equal(f.octets.length, vrai.octets.length);
  });
  for (const [nom, mauvaise] of [['ok absent', { ok: undefined }], ['mauvais type', { mime: 'text/html' }], ['contenu vide', { contenu: '' }], ['contenu absent', { contenu: undefined }],
    ['pas du base64', { contenu: 'https://exemple.test/fichier.xlsx' }], ['pas un zip', { contenu: Buffer.from('<html>erreur</html>' + ' '.repeat(40)).toString('base64') }], ['trop court', { contenu: Buffer.from('PK').toString('base64') }]]) {
    test(`T-PR7.L4 réponse refusée : ${nom} (jamais un fichier cassé téléchargé)`, () => {
      assert.throws(() => lireReponseExcel(reponse(mauvaise)), (e) => e.codeServeur === 'fichier_illisible');
    });
  }
  test('T-PR7.L4 une réponse nulle est refusée', () => {
    assert.throws(() => lireReponseExcel(null), (e) => e.codeServeur === 'fichier_illisible');
  });
  test('T-PR7.L4 le nom est nettoyé : jamais de dossier ni de caractère interdit ; sans « .xlsx » : le nom par défaut', () => {
    assert.equal(nomSur('../../etc/passwd.xlsx'), '.._.._etc_passwd.xlsx');
    assert.equal(nomSur('a:b*c?.xlsx'), 'a_b_c_.xlsx');
    for (const mauvais of ['', null, 'fichier.exe', 'x'.repeat(200) + '.xlsx']) assert.equal(nomSur(mauvais), 'tresorerie.xlsx');
  });
  test('T-PR7.L4 `octetsDeBase64` refuse un texte qui n\'est pas du base64', () => {
    assert.throws(() => octetsDeBase64('abc def'));
    assert.deepEqual([...octetsDeBase64('UEs=')], [0x50, 0x4b]);
  });
});

describe('T-PR7.L5 titre de l\'impression', () => {
  test('T-PR7.L5 « Trésorerie : <ce qui est affiché> », puis les filtres entre parenthèses, puis « , le JJ/MM/AA » (date de la base)', () => {
    assert.equal(titreImpression('DÉCEMBRE 26', { aujourdhui: '2026-12-15' }), 'Trésorerie : DÉCEMBRE 26, le 15/12/26');
    assert.equal(titreImpression('Prévision', { aujourdhui: '2026-12-15' }), 'Trésorerie : Prévision, le 15/12/26');
    assert.equal(titreImpression('DÉCEMBRE 26', { filtres: ['À payer', 'PAR : CHQ'], aujourdhui: '2026-12-15' }), 'Trésorerie : DÉCEMBRE 26 (À payer, PAR : CHQ), le 15/12/26');
    assert.equal(titreImpression('DÉCEMBRE 26', { filtres: [null, 'PAR : VIR, CHQ'], aujourdhui: '2026-12-15' }), 'Trésorerie : DÉCEMBRE 26 (PAR : VIR, CHQ), le 15/12/26');
  });
  test('T-PR7.L5 sans date lisible ou sans rien d\'affiché : jamais de « , le » vide', () => {
    assert.equal(titreImpression('DÉCEMBRE 26'), 'Trésorerie : DÉCEMBRE 26');
    assert.equal(titreImpression('DÉCEMBRE 26', { aujourdhui: 'hier' }), 'Trésorerie : DÉCEMBRE 26');
    assert.equal(titreImpression(''), 'Trésorerie');
  });
  test('T-PR7.L5 « Totaux de l\'onglet entier » est dit quand un filtre est actif', () => {
    assert.equal(TEXTES_EXCEL.totauxEntier, 'Totaux de l’onglet entier');
  });
});

describe('T-PR7.L6 le geste d\'export (lu dans le code ; l\'essai réel est dans le fichier e2e)', () => {
  test('T-PR7.L6 le fichier de l\'export ne contient aucune adresse de serveur en dur ni aucun secret', () => {
    const src = readFileSync(new URL('../js/modules/tresorerie/export-excel.js', import.meta.url), 'utf8') + readFileSync(new URL('../js/modules/tresorerie/logique-excel.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /https?:\/\/|apikey|Bearer|localStorage|sessionStorage/i);
  });
  test('T-PR7.L6 l\'écran ne fabrique aucun fichier lui-même : ni zip, ni XML, ni feuille', () => {
    const src = readFileSync(new URL('../js/modules/tresorerie/export-excel.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\[Content_Types\]|<worksheet|JSZip|ecrireZip/i);
  });
  test('T-PR7.L6 le fichier n\'est jamais lu par lien : la réponse n\'a ni « url » ni « lien »', () => {
    const src = readFileSync(new URL('../js/modules/tresorerie/export-excel.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\.url\b|\.lien\b|window\.open|location\.href/);
  });
});
