// Module Prévisionnel, PR 10 : lecture des bulletins de paie PAR LE CODE, l'IA seulement en repli, la garde d'avant envoi, le coût de chaque appel.
// Un test par critère 10.1 à 10.6 et 10.9 du brief (le numéro est au début du nom). Bulletins INVENTÉS (personne et montants fictifs), aucun réseau, aucun vrai service d'IA.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireBulletin, nombresDeRangee } from '../functions/src/previsionnel/bulletin.js';
import { gardeRangee, gardeMessage, contientNumeroSecu, contientIban, contientDateComplete } from '../functions/src/previsionnel/garde-bulletin.js';
import { lireBulletinPdf, lireMontants, creerContexteBulletins, essaiABlanc, ecrireCouts, nomSecretPrevisionnel, MESSAGE_LECTURE_IMPOSSIBLE } from '../functions/src/base/previsionnel-bulletins.js';

const NOM_FICTIF = 'Dupontel Marcelle';
const SIMPLE = [['BULLETIN DE PAIE | PERIODE : 01/10/2026 AU 31/10/2026', 'MATRICULE | 000099', `SALARIE | ${NOM_FICTIF}`, 'SALAIRE BRUT | 2 500,00', 'TOTAL PATRONAL | 1 000,50']];
const AMBIGU = [['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00', 'TOTAL PATRONAL | 1 000,50']];

/** Un faux client IA qui ENREGISTRE ce qu'il reçoit (jamais le vrai service). */
function fauxClient(reponse) {
  const recus = [];
  return { recus, completer: async (req) => { recus.push(req); if (reponse instanceof Error) throw reponse; return { texte: reponse, tronquee: false, modele: 'modele-essai', jetons_entree: 40, jetons_sortie: 10, cout_dollars: 0.0004, id: `gen-${recus.length}` }; } };
}
const contexte = (client, { cle = 'cle-essai' } = {}) => creerContexteBulletins({ lireSecret: async () => cle, creerClient: () => client, modele: 'modele-essai', espace: 'espace-essai' });

describe('Bulletins : lecture par le code', () => {
  test('10.1 le code lit le brut, le patronal, le mois et le matricule, sans appeler l\'IA', async () => {
    const client = fauxClient('{}');
    const ctx = contexte(client);
    const r = await lireBulletinPdf(pdf({ rangees: SIMPLE }), ctx, 'doc-1');
    assert.equal(r.statut, 'ok');
    assert.deepEqual(r.lecture.mois, { annee: 2026, mois: 10 });
    assert.equal(r.lecture.matricule, '000099');
    assert.deepEqual(r.montants, { brut: 250000, patronal: 100050 });
    assert.equal(r.lecteur, 'code');
    assert.equal(client.recus.length, 0, 'aucun appel à l\'IA');
    assert.equal(ctx.appels.length, 0, 'aucun coût noté');
  });
  test('10.1 les nombres se lisent à la française et à l\'anglaise, deux décimales', () => {
    assert.deepEqual(nombresDeRangee('SALAIRE BRUT | 2 500,00 | 12,5'), [250000]);
    assert.deepEqual(nombresDeRangee('2500.00 et 151,67'), [250000, 15167]);
  });
});

describe('Bulletins : repli IA, envoi filtré et coût', () => {
  test('10.2 le message envoyé ne contient que nos libellés, des nombres et le mois (jamais le texte du PDF ni un nom)', async () => {
    const client = fauxClient('{"salaire_brut": 2500.00}');
    const ctx = contexte(client);
    const r = await lireBulletinPdf(pdf({ rangees: AMBIGU }), ctx, 'doc-2');
    assert.equal(r.lecteur, 'ia');
    assert.equal(r.montants.brut, 250000);
    assert.equal(r.montants.patronal, 100050, 'le patronal vient du code');
    assert.equal(client.recus.length, 1);
    const envoye = client.recus[0].messages.at(-1).content;
    assert.deepEqual(JSON.parse(envoye), { mois: '10/2026', salaire_brut: [151.67, 2500] });
    assert.ok(!/MATRICULE|000099|PERIODE|BULLETIN/i.test(envoye), 'rien du texte du bulletin');
  });
  test('10.5 le coût de l\'appel est noté pour la ligne couts_ia, avec le document et le modèle', async () => {
    const ctx = contexte(fauxClient('{"salaire_brut": 2500}'));
    await lireBulletinPdf(pdf({ rangees: AMBIGU }), ctx, 'doc-3');
    assert.equal(ctx.appels.length, 1);
    assert.equal(ctx.appels[0].piece, 'doc-3');
    assert.equal(ctx.appels[0].modele, 'modele-essai');
    const requetes = [];
    await ecrireCouts({ interroger: async (sql, v) => { requetes.push({ sql, v }); return { rows: [] }; } }, 'espace-essai', ctx.appels);
    assert.equal(requetes.length, 1);
    assert.match(requetes[0].sql, /workflow|'previsionnel'/);
    assert.equal(requetes[0].v[0], 'doc-3');
    assert.match(requetes[0].v[6], /previsionnel$/);
  });
  test('10.6 la réponse de l\'IA n\'est pas gardée : un nombre qui n\'a pas été envoyé n\'écrit rien', async () => {
    const r = await lireMontants(lireBulletin([['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00']]), contexte(fauxClient('{"salaire_brut": 9999}')), 'd');
    assert.equal(r.montants.brut, null);
    assert.equal(r.motif, 'reponse_mal_formee');
  });
  test('10.4 une réponse illisible ou une panne : rien n\'est écrit, motif donné', async () => {
    const lecture = lireBulletin([['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00']]);
    assert.equal((await lireMontants(lecture, contexte(fauxClient('pas du JSON')), 'd')).motif, 'reponse_mal_formee');
    const panne = Object.assign(new Error('x'), { statut: 402 });
    const r = await lireMontants(lecture, contexte(fauxClient(panne)), 'd');
    assert.equal(r.montants.brut, null); assert.equal(r.motif, 'ia_refus');
  });
  test('10.4 un scan (aucun texte) : « Lecture impossible », sans appel IA', async () => {
    const client = fauxClient('{}');
    const r = await lireBulletinPdf(pdf({ texte: '' }), contexte(client), 'd');
    assert.equal(r.statut, 'illisible');
    assert.equal(client.recus.length, 0);
    assert.match(MESSAGE_LECTURE_IMPOSSIBLE, /^Lecture impossible : dépose un PDF plus net ou saisis le montant\.$/);
  });
  test('10.4 clé du module absente : le code seul lit, pas d\'IA, motif « non réglée »', async () => {
    const ctx = creerContexteBulletins({ lireSecret: async () => '', espace: 'espace-essai' });
    const r = await lireMontants(lireBulletin([['PERIODE : OCTOBRE 2026', 'SALAIRE BRUT | 151,67 | 2 500,00']]), ctx, 'd');
    assert.equal(r.motif, 'ia_non_regle');
    assert.equal(nomSecretPrevisionnel('espace-essai'), 'ESPACEESSAI_OPENROUTER_PREVISIONNEL');
  });
});

describe('Bulletins : la garde (un test par écriture)', () => {
  const rangeeAvec = (texte) => ({ texte, avant: '', apres: '' });
  test('10.3 numéro de sécurité sociale : refusé, même coupé par des espaces, des points, des tirets, ou sur deux rangées', () => {
    for (const t of ['1 85 05 75 123 456 78', '185057512345678', '2-85-12-2A-123-456-12', '1.85.05.75.123.456.78']) assert.equal(gardeRangee(rangeeAvec(`SALAIRE BRUT ${t}`)).ok, false, t);
    assert.equal(gardeRangee({ texte: '123 456 78', avant: 'SECU 1 85 05 75', apres: '' }).ok, false, 'coupé sur deux rangées');
    assert.equal(contientNumeroSecu('SALAIRE BRUT | 2 500,00 | 151,67'), false, 'la virgule coupe : un montant n\'est pas un numéro');
  });
  test('10.3 IBAN : refusé, avec ou sans espaces', () => {
    assert.equal(gardeRangee(rangeeAvec('FR76 3000 6000 0112 3456 7890 189')).ok, false);
    assert.equal(gardeRangee(rangeeAvec('FR7630006000011234567890189')).ok, false);
    assert.equal(contientIban('SALAIRE BRUT 2 500,00'), false);
  });
  test('10.3 date complète : refusée ; le mois seul passe', () => {
    for (const t of ['NE LE 12/03/1985', '12 MARS 1985', '1985-03-12', '12-03-85']) assert.equal(gardeRangee(rangeeAvec(t)).ok, false, t);
    assert.equal(contientDateComplete('PERIODE 10/2026'), false);
  });
  test('10.3 nom lu : refusé, sans accents ni espaces', () => {
    assert.equal(gardeRangee(rangeeAvec('SALAIRE BRUT DUPONTEL  MARCELLE 2 500,00'), NOM_FICTIF).ok, false);
    assert.equal(gardeRangee(rangeeAvec('SALAIRE BRUT 2 500,00'), NOM_FICTIF).ok, true);
  });
  test('10.3 message : libellé hors liste, nombre trop gros, mois mal formé ou nom : refusés', () => {
    assert.equal(gardeMessage({ mois: '10/2026', salaire_brut: [2500] }).ok, true);
    assert.equal(gardeMessage({ mois: '10/2026', nom: [1] }).ok, false);
    assert.equal(gardeMessage({ mois: '10/2026', salaire_brut: [12345678901] }).ok, false);
    assert.equal(gardeMessage({ mois: '10/2026', salaire_brut: [1.234] }).ok, false);
    assert.equal(gardeMessage({ mois: '2026-10', salaire_brut: [1] }).ok, false);
    assert.equal(gardeMessage({ mois: '10/2026', salaire_brut: ['2500'] }).ok, false);
  });
  test('10.3 une rangée source qui porte un numéro de sécurité sociale : RIEN ne part, même si le montant est lisible', async () => {
    const client = fauxClient('{"salaire_brut": 2500}');
    const lecture = lireBulletin([['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00 | 1 85 05 75 123 456 78']]);
    const r = await lireMontants(lecture, contexte(client), 'd');
    assert.equal(r.motif, 'garde');
    assert.equal(client.recus.length, 0, 'aucun appel');
  });
  test('10.3 essai à blanc : dit seulement « partirait ou non » et le nombre de rangées', async () => {
    assert.deepEqual(await essaiABlanc(pdf({ rangees: AMBIGU })), { partirait: true, rangees: 1 });
    assert.equal((await essaiABlanc(pdf({ rangees: SIMPLE }))).partirait, false);
    assert.deepEqual(Object.keys(await essaiABlanc(pdf({ rangees: AMBIGU }))).sort(), ['partirait', 'rangees']);
  });
});
