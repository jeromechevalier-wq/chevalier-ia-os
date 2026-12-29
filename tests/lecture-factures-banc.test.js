// PR 7a : banc d'essai (critère 7a.4), conversion dollar/euro (taux fixe 0,9 du 03/12/2026) et client IA. Appel IA simulé : jamais le vrai service.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { lancerBanc, tableauCandidat, comparer } from '../outils/lecture-factures/banc.js';
import { dollarsEnEuros, texteEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from '../functions/src/base/lecture-factures/conversion.js';
import { creerClientIA, jsonDeReponse } from '../functions/src/base/lecture-factures/client-ia.js';

const ATTENDU = { fournisseur: 'Fournisseur Exemple SARL', numero: 'FA-2026-0042', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120,
  lignes: [{ designation: 'Tube cuivre 16 mm', quantite: 10, total_ht: 60 }, { designation: 'Raccord laiton', quantite: 4, total_ht: 40 }] };
const LU = { ...ATTENDU, total_tva: 19, lignes: [{ designation: 'tube cuivre 16 mm', quantite: 10, total_ht: 60 }] };

const faux = (journal) => async (url, opts) => {
  journal.push({ url, opts });
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(LU)}\n\`\`\`` } }], usage: { prompt_tokens: 1000, completion_tokens: 200, cost: 100 } }) };
};

describe('PR 7a : banc d\'essai et conversion', () => {
  test('7a.4 un tableau par candidat : champs, lignes, temps, coût en euros ; candidat à confirmer sauté', async () => {
    const journal = [];
    const client = creerClientIA({ cle: 'cle-fausse-de-test', fetchImpl: faux(journal) });
    const fichiers = [{ nom: 'a.pdf', octets: pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR' }), attendu: ATTENDU },
      { nom: 'b.pdf', octets: pdf({ texte: 'Facture FA-2026-0042 Fournisseur Exemple SARL Total TTC 120,00 EUR', joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX() }] }), attendu: ATTENDU },
      { nom: 'c.pdf', octets: new TextEncoder().encode('pas un pdf'), attendu: null }];
    const candidats = [{ id: 'x', libelle: 'Candidat X', modele: 'exemple/modele-x', moteur_pdf: null }, { id: 'y', libelle: 'Candidat Y', modele: 'exemple/modele-y', moteur_pdf: 'mistral-ocr' },
      { id: 'z', libelle: 'Candidat Z', modele: 'à confirmer', a_confirmer: true }];
    const sorties = [];
    await lancerBanc({ candidats, fichiers, client, ecrire: (t) => sorties.push(t) });
    assert.equal(sorties.length, 3, 'un tableau par candidat');
    assert.match(sorties[0], /### Candidat X/);
    assert.match(sorties[0], /\| Facture \| Format \| Champs justes \| Lignes justes \| Temps \| Coût \|/);
    assert.match(sorties[0], /\| a\.pdf \| pdf_texte \| 5\/6 \| 1\/2 \|/);
    assert.match(sorties[0], /environ 90,00 € \(prix affiché en dollars, converti\)/);
    assert.match(sorties[0], /\| c\.pdf \| type_non_enregistre \| non essayé/);
    assert.match(sorties[0], /\*\*Total\*\* \| 3 factures \| 10\/12 \| 2\/4 \|/);
    assert.match(sorties[2], /Sauté : identifiant du modèle à confirmer/);
    assert.equal(journal.length, 4, '2 factures x 2 candidats ; c.pdf et le candidat à confirmer : aucun appel');
    assert.equal(JSON.parse(journal[2].opts.body).plugins[0].pdf.engine, 'mistral-ocr');
    // Jamais un prix en dollars seul ni la clé dans une sortie.
    for (const s of sorties) { assert.ok(!/\$/.test(s)); assert.ok(!s.includes('cle-fausse-de-test')); }
  });

  test('7a.4 sans référence : « – » plutôt qu\'un faux zéro', () => {
    assert.deepEqual(comparer({ numero: 'x' }, null), { champs_justes: null, champs_total: null, lignes_justes: null, lignes_total: null });
    const t = tableauCandidat({ libelle: 'C', modele: 'm' }, [{ fichier: 'a.pdf', format: 'pdf_texte', champs_justes: null, lignes_justes: null, temps_ms: 1500, cout_dollars: null, erreur: null }]);
    assert.match(t, /\| a\.pdf \| pdf_texte \| – \| – \| 1,5 s \| – \|/);
  });

  test('7a.4 conversion : 100 dollars donnent environ 90 euros (taux fixe 0,9, daté du 03/12/2026)', () => {
    assert.equal(TAUX_DOLLAR_EN_EURO, 0.9);
    assert.equal(TAUX_DOLLAR_EN_EURO_DATE, '2026-12-03');
    assert.equal(dollarsEnEuros(100), 90);
    assert.equal(texteEuros(100), 'environ 90,00 € (prix affiché en dollars, converti)');
    assert.equal(texteEuros(null), '–');
  });

  test('7a.4 le coût vient du champ d\'usage de la réponse ; erreur du service sans la clé ; aucun taux dans le client', async () => {
    const mauvais = creerClientIA({ cle: 'cle-secrete-xyz', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) });
    await assert.rejects(mauvais.completer({ modele: 'm', messages: [] }), (e) => /401/.test(e.message) && !e.message.includes('cle-secrete-xyz'));
    const bon = creerClientIA({ cle: 'k', fetchImpl: faux([]) });
    const r = await bon.completer({ modele: 'm', messages: [] });
    assert.equal(r.cout_dollars, 100);
    assert.equal(r.jetons_entree, 1000);
    assert.throws(() => creerClientIA({ cle: '' }));
    assert.equal(jsonDeReponse('rien'), null);
    assert.ok(!/0[.,]9|TAUX/.test(readFileSync(new URL('../functions/src/base/lecture-factures/client-ia.js', import.meta.url), 'utf8')));
  });

  test('7a.4 le banc ne contient aucune clé ni facture réelle ; seuls le service de lecture de Courrier (PR 7b) et la lecture des PDF du Prévisionnel (bulletins PR 10, balances PR 11) importent le moteur de lecture (rien d\'autre n\'est branché)', () => {
    const cands = JSON.parse(readFileSync(new URL('../outils/lecture-factures/candidats.json', import.meta.url), 'utf8')).candidats;
    assert.equal(cands.length, 6);
    assert.ok(cands.filter((c) => c.a_confirmer).length >= 1);
    // Tout functions/src (PR 7b : plus seulement quatre fichiers) : hors du dossier lecture-factures lui-même, SEUL base/lecture-courrier.js l'importe.
    const racine = new URL('../functions/src/', import.meta.url);
    const tous = [];
    const parcourir = (dossier) => { for (const e of readdirSync(dossier, { withFileTypes: true })) { const c = join(dossier, e.name); if (e.isDirectory()) parcourir(c); else if (e.name.endsWith('.js')) tous.push(c); } };
    parcourir(fileURLToPath(racine));
    const importeurs = tous.filter((f) => !f.includes(`${sep}lecture-factures${sep}`) && /lecture-factures\//.test(readFileSync(f, 'utf8'))).map((f) => f.slice(fileURLToPath(racine).length));
    // PR 10 et PR 11 (Prévisionnel) : bulletins et balances PDF réutilisent le lecteur de PDF, le client OpenRouter et le taux de conversion (aucun moteur d'extraction de factures).
    // Relecture d'identité (migration 111) : le même moteur, seulement pour relire le SIREN (et l'erreur d'appel pour le lot).
    // Relecture à fond (RF-1 et RF-2, migration 089) : elle rappelle le MÊME moteur que la lecture de Courrier pour refaire l'extraction d'une facture déjà là (jamais un second moteur).
    // PR 12d-1 (rattrapage en lot, TEMPORAIRE) : base/factures-reperes-lot.js importe le tri de format, le client d'IA et le module pur reperes-ia.js.
    // Relecture d'une facture déjà lue (« Relire ») : elle reconnaît les règles de fournisseurs qui lisent leurs bons dans le fichier électronique (documentsRelus).
    // PR 12c-1 (repères des factures) : la règle pure de recherche et la lecture des positions du PDF sont importées par le rangement des repères et par le rattrapage.
    // Rapprochement des BL, PR A (migration 139) : base/lecture-bl.js réutilise le lecteur de PDF (nombre de pages), le client OpenRouter, le modèle des scans et le taux (aucun moteur d'extraction de factures).
    // Relire par le code toute facture (B6b, migration 140) : base/relecture-code-lot.js importe le MÊME moteur (sans client d'IA : la porte reste fermée, aucun appel payant).
    // B6a (« refaire les cadres ») : le lecteur de PDF (positions), la règle pure de recherche et le motif des éco-contributions, comme le rattrapage (aucune IA).
    // AD1b (relecture « dépôt seulement ») : le MÊME moteur (client d'IA fermé pour les lecteurs par code) et son appel court du dépôt ; l'erreur d'appel pour le lot.
    // C3 (lot d'un fournisseur) : base/lot-fournisseur.js importe SEULEMENT le motif des éco-contributions (aucun moteur, aucun client d'IA).
    // C3d (un scan rangé relu une fois avec sa consigne) : base/relecture-scan-lot.js n'importe QUE l'erreur d'appel du même moteur (le client d'IA lui est donné par le lanceur).
    // Les cadres des scans, en lot depuis le Mac : base/cadres-scans-lot.js importe l'OCR, l'appel de vision et le motif des éco-contributions, comme le rattrapage de l'écran.
    // T56 (cadres des scans à la réception) : base/cadres-scans-reception.js importe l'OCR, le client d'IA et le motif des éco-contributions, comme le lot du Mac ; base/cadres-scans-marques.js n'importe rien (un dossier de la réserve porte ce nom).
    // Suggestions de comptes (migration 232) : base/suggestions-comptes-client.js ne reprend QUE la liste des refus de configuration du client d'IA (STATUTS_REFUS), base/suggestions-comptes.js QUE le taux de conversion (aucun moteur de lecture).
    // Sauvegarde du client : sauvegarde-client/depot.js n'importe rien du moteur ; il cite le dossier de la réserve dont il ne copie PAS les marques (vérifié ci-dessous).
    assert.deepEqual(importeurs, ['base/cadres-scans-lot.js', 'base/cadres-scans-marques.js', 'base/cadres-scans-reception.js', 'base/factures-reperes-lot.js', 'base/factures-reperes-rattrapage.js', 'base/factures-reperes-refaire.js', 'base/factures-reperes.js', 'base/lecture-bl.js', 'base/lecture-courrier.js', 'base/lot-fournisseur.js', 'base/previsionnel-balance-pdf.js', 'base/previsionnel-bulletins.js', 'base/relecture-code-lot.js', 'base/relecture-depot-lot.js', 'base/relecture-depot.js', 'base/relecture-facture.js', 'base/relecture-fond-routine.js', 'base/relecture-fond.js', 'base/relecture-identite-lot.js', 'base/relecture-identite.js', 'base/relecture-scan-lot.js', 'base/suggestions-articles.js', 'base/suggestions-comptes-client.js', 'base/suggestions-comptes.js', 'sauvegarde-client/depot.js']);
    assert.doesNotMatch(readFileSync(new URL('sauvegarde-client/depot.js', racine), 'utf8'), /(from|import\s*\()\s*['"][^'"]*lecture-factures/);
  });
});
