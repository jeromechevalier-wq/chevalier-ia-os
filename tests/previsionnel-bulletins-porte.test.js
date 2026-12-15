// Module Prévisionnel, PR 10 : le DÉPÔT d'un bulletin PDF par la porte (faux PostgreSQL en mémoire, faux client IA qui enregistre ce qu'il reçoit). Bulletins INVENTÉS, aucun réseau.
// Numéros = ceux du brief 10 (10.1 lecture par le code, 10.2 envoi filtré, 10.4 scan, 10.5 coût, 10.7 correction gardée, 10.9 doublon et autre mois).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { pdf } from './_pdf-essai.js';
import { readFileSync } from 'node:fs';
import { noteEnvoi } from '../js/modules/previsionnel/logique.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const ADRESSE = 'personne@exemple.test';
const F = fabriquerClasseur();
const b64 = (o) => Buffer.from(o).toString('base64');
const bulletin = (matricule, brut, patronal, periode = '01/10/2026 AU 31/10/2026') => pdf({ rangees: [[`PERIODE : ${periode}`, `MATRICULE | ${matricule}`, `SALAIRE BRUT | ${brut}`, `TOTAL PATRONAL | ${patronal}`]] });

function monter({ reponseIA = null, cle = 'cle-essai', avecModele = true } = {}) {
  const base = fausseBase();
  const fichiers = new Map();
  const stockage = { async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); }, async lire(b, nom) { return fichiers.has(nom) ? { contenu: fichiers.get(nom), contentType: 'x' } : null; }, cles: () => [...fichiers.keys()] };
  const recus = [];
  const journal = [];
  const creerClient = () => ({ completer: async (req) => { recus.push(req); if (reponseIA instanceof Error) throw reponseIA; return { texte: reponseIA ?? '{}', tronquee: false, modele: 'modele-essai', jetons_entree: 30, jetons_sortie: 8, cout_dollars: 0.0003, id: `gen-${recus.length}` }; } });
  const service = creerServicePrevisionnel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: [ADRESSE], comptesTitulaires: [], lireSecret: async () => cle, creerClient, ...(avecModele ? { modele: 'modele-essai' } : {}), journal: (e) => journal.push(e) });
  const ctx = {
    base, recus, journal, stockage,
    appeler: (action, demande = {}) => service.executer({ voie: 'navigateur', email: ADRESSE }, { ...demande, action }),
    depotFichier: () => ctx.appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(F.octets) }),
    depotBulletin: (octets, mois = 10, extra = {}) => ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'bulletin.pdf', contenu: b64(octets), annee: 2026, mois, ...extra }),
    etat: (mois = 10) => ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois }),
    ligne: async (libelle, mois = 10) => (await ctx.etat(mois)).lignes.find((l) => l.libelle === libelle),
    /** Dépose le fichier, dépose un bulletin du matricule, répond à la question : le salarié 1 (brut) et la charge sociale 1 (charges) sont reliés. */
    async relier(octets, { charges = true } = {}) {
      await ctx.depotFichier();
      const brut = (await ctx.ligne('Salarié 1')).ligne_id, ch = (await ctx.ligne('Charge sociale 1')).ligne_id;
      const r = await ctx.depotBulletin(octets);
      const q = (await ctx.etat()).questions.find((x) => x.type === 'matricule');
      await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut, ...(charges ? { ligne_charges_id: ch } : {}) } });
      return { brut, ch, r };
    },
  };
  return ctx;
}
const AMB = () => pdf({ rangees: [['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00', 'TOTAL PATRONAL | 1 000,50']] });

describe('Prévisionnel, dépôt d\'un bulletin (critères 10.x)', () => {
  test('10.1 nouveau salarié : une question ; reliée, le brut ET le patronal sont rangés par le code, sans IA ni coût ; le mois suivant il est reconnu seul', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const brut = (await ctx.ligne('Salarié 1')).ligne_id, ch = (await ctx.ligne('Charge sociale 1')).ligne_id;
    const r1 = await ctx.depotBulletin(bulletin('000099', '2 500,00', '1 000,50'));
    assert.equal(r1.lecture, 'sans_ligne');
    const q = (await ctx.etat()).questions.find((x) => x.type === 'matricule');
    assert.equal(q.objet, '000099');
    assert.equal(q.texte, 'Nouveau salarié : productif ou administratif ?');
    await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut, ligne_charges_id: ch } });
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 250000);
    assert.equal((await ctx.ligne('Charge sociale 1')).case.valeur, 100050, 'le patronal va sur la ligne <matricule>.charges');
    assert.equal(ctx.recus.length, 0, 'aucun appel à l\'IA');
    assert.equal(ctx.base.etat().couts.length, 0, 'aucun coût');
    const r2 = await ctx.depotBulletin(bulletin('000099', '2 600,00', '1 100,00', '01/11/2026 AU 30/11/2026'), 11);
    assert.equal(r2.lecture, 'lue');
    assert.equal((await ctx.ligne('Salarié 1', 11)).case.valeur, 260000);
    assert.equal((await ctx.ligne('Charge sociale 1', 11)).case.valeur, 110000);
    assert.equal((await ctx.etat()).documents.find((d) => d.genre === 'bulletin').lue, true, '« lu » une fois ses valeurs rangées');
  });

  test('10.5 repli IA, matricule connu : UN appel, UN coût (document, modèle), message filtré', async () => {
    const ctx = monter({ reponseIA: '{"salaire_brut": 2500}' });
    const { r: r0 } = await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    assert.equal(ctx.recus.length, 0, 'matricule inconnu : aucun appel');
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/11/2026 AU 30/11/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 600,00', 'TOTAL PATRONAL | 1 100,00']] }), 11);
    assert.equal(ctx.recus.length, 1, 'un seul appel');
    assert.deepEqual(JSON.parse(ctx.recus[0].messages.at(-1).content), { mois: '11/2026', salaire_brut: [151.67, 2600] }.mois ? { mois: '11/2026', salaire_brut: [151.67, 2600] } : null);
    const couts = ctx.base.etat().couts;
    assert.equal(couts.length, 1, 'un seul coût');
    assert.equal(couts[0].workflow, 'previsionnel');
    assert.equal(couts[0].piece_jointe, r.document_id);
    assert.equal(r0.lecture, 'sans_ligne');
  });

  test('10.5 le mois envoyé est celui du dépôt ; un bulletin d\'un autre mois n\'appelle pas l\'IA', async () => {
    const ctx = monter({ reponseIA: '{"salaire_brut": 2500}' });
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/09/2026 AU 30/09/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00']] }));
    assert.equal(r.etat, 'autre_mois');
    assert.equal(ctx.recus.length, 0);
    assert.equal(ctx.base.etat().couts.length, 0);
  });

  test('10.4 un scan : le document est gardé, « Lecture impossible », aucun appel IA, rien d\'écrit', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const r = await ctx.depotBulletin(pdf({ texte: '' }));
    assert.equal(r.ecrit, true);
    assert.equal(r.lecture, 'illisible');
    assert.equal(r.motif, 'Lecture impossible : dépose un PDF plus net ou saisis le montant.');
    assert.equal(ctx.recus.length, 0);
  });

  test('10.4 clé du module absente et plusieurs nombres : « La lecture automatique n’est pas réglée. », document gardé', async () => {
    const ctx = monter({ cle: '' });
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/11/2026 AU 30/11/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 600,00']] }), 11);
    assert.equal(r.lecture, 'illisible');
    assert.equal(r.motif, 'La lecture automatique n’est pas réglée.');
    assert.equal(ctx.recus.length, 0);
  });

  test('10.4 modèle par défaut (vide) + clé présente : message dans la réponse, 0 appel, 0 coût ; si le patronal est lu par le code et le brut ambigu, le message sort aussi', async () => {
    const ctx = monter({ avecModele: false, reponseIA: '{"salaire_brut": 2600}' });
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/11/2026 AU 30/11/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 600,00', 'TOTAL PATRONAL | 1 100,00']] }), 11);
    assert.equal(r.lecture, 'lue');
    assert.equal(r.cases_remplies, 1, 'seul le patronal est lu par le code');
    assert.equal(r.motif_ia, 'ia_non_regle');
    assert.match(noteEnvoi('bulletin.pdf', r), /La lecture automatique n’est pas réglée\./);
    assert.equal(ctx.recus.length, 0); assert.equal(ctx.base.etat().couts.length, 0);
    const r2 = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/12/2026 AU 31/12/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 600,00']] }), 12);
    assert.equal(r2.motif, 'La lecture automatique n’est pas réglée.');
    assert.equal(ctx.recus.length, 0); assert.equal(ctx.base.etat().couts.length, 0);
  });

  test('10.4 la porte du serveur ne passe jamais `modele` au service (le modèle vide par défaut reste en vigueur)', () => {
    const src = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    const bloc = src.slice(src.indexOf('const servicePrevisionnelPorte = creerServicePrevisionnel('), src.indexOf('});', src.indexOf('const servicePrevisionnelPorte = creerServicePrevisionnel(')));
    assert.ok(bloc.length > 100 && bloc.includes('lireSecret'));
    assert.doesNotMatch(bloc, /\bmodele\s*[:,}]|modeleBalance\s*:\s*['"]/);
  });

  test('10.4 panne de l\'IA : un seul essai, message propre, rien d\'écrit', async () => {
    const ctx = monter({ reponseIA: Object.assign(new Error('délai'), { name: 'TimeoutError' }) });
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/11/2026 AU 30/11/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 600,00']] }), 11);
    assert.equal(r.motif, 'Lecture automatique impossible pour ce bulletin : saisis le montant.');
    assert.equal(ctx.recus.length, 1);
    assert.equal((await ctx.ligne('Salarié 1', 11)).case.valeur, null);
  });

  test('C4 deux bulletins dans un PDF : gardé, « un bulletin par fichier », rien d\'écrit, aucune question', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const r = await ctx.depotBulletin(pdf({ rangees: [['MATRICULE : 000099', 'SALAIRE BRUT | 2 500,00', 'MATRICULE : 000100', 'SALAIRE BRUT | 2 600,00']] }));
    assert.equal(r.motif, 'Ce PDF contient plusieurs bulletins : dépose un bulletin par fichier.');
    assert.equal((await ctx.etat()).questions.some((q) => q.type === 'matricule'), false);
  });

  test('10.9 doublon : aucune valeur écrite avant le choix ; le choix relit le bulletin choisi ; un autre mois est gardé, jamais utilisé', async () => {
    const ctx = monter();
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const doublon = await ctx.depotBulletin(bulletin('000099', '2 700,00', '1 100,00'));
    assert.equal(doublon.etat, 'ecarte_doublon');
    assert.ok(doublon.avertissements.includes('doublon_bulletin'));
    assert.equal(ctx.base.etat().valeursLues.filter((v) => v.document_id === doublon.document_id).length, 0, 'rien d\'écrit pour un document non utilisé');
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 250000, 'le premier reste utilisé');
    await ctx.appeler('previsionnel_choisir_doublon', { document_id: doublon.document_id });
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 270000, 'le choix prend le second');
    assert.equal((await ctx.ligne('Charge sociale 1')).case.valeur, 110000);
    const ailleurs = await ctx.depotBulletin(bulletin('000099', '2 900,00', '1 200,00', '01/09/2026 AU 30/09/2026'));
    assert.equal(ailleurs.etat, 'autre_mois');
    assert.deepEqual(ailleurs.mois_reel, { annee: 2026, mois: 9 });
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 270000);
  });

  test('10.9 retirer le bulletin utilisé : le doublon écarté prend sa place et sa valeur', async () => {
    const ctx = monter();
    const { r } = await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const doublon = await ctx.depotBulletin(bulletin('000099', '2 700,00', '1 100,00'));
    await ctx.appeler('previsionnel_retirer_document', { document_id: r.document_id, confirme: true });
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 270000);
    assert.equal(doublon.etat, 'ecarte_doublon');
  });

  test('10.7 une correction à la main est gardée : un nouveau bulletin utilisé pose la question, il n\'écrase rien', async () => {
    const ctx = monter();
    const { brut, r: premier } = await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    await ctx.appeler('previsionnel_changer_montant', { ligne_id: brut, mois: 10, montant: 123400, ancienne_vue: 250000 });
    await ctx.appeler('previsionnel_retirer_document', { document_id: premier.document_id, confirme: true });
    await ctx.depotBulletin(bulletin('000099', '2 800,00', '1 000,50'));
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 123400, 'la correction reste');
    assert.ok((await ctx.etat()).questions.some((x) => x.genre === 'correction_ou_nouveau_chiffre'), 'une question pose le choix');
  });

  test('10.7 doublon choisi APRÈS une correction : la correction reste et la question « garder ou prendre le nouveau chiffre » se pose', async () => {
    const ctx = monter();
    const { brut } = await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    await ctx.appeler('previsionnel_changer_montant', { ligne_id: brut, mois: 10, montant: 123400, ancienne_vue: 250000 });
    const doublon = await ctx.depotBulletin(bulletin('000099', '2 800,00', '1 000,50'));
    await ctx.appeler('previsionnel_choisir_doublon', { document_id: doublon.document_id, confirme: true });
    assert.equal((await ctx.ligne('Salarié 1')).case.valeur, 123400);
    assert.ok((await ctx.etat()).questions.some((x) => x.genre === 'correction_ou_nouveau_chiffre'));
  });

  test('10.6 rien du bulletin n\'est gardé : ni nom, ni numéro de sécurité sociale, ni adresse (base, journal, noms de fichiers, messages IA)', async () => {
    const ctx = monter({ reponseIA: '{"salaire_brut": 2500}' });
    await ctx.relier(bulletin('000099', '2 500,00', '1 000,50'));
    const secrets = ['NOMFICTIF', 'PRENOMFICTIF', '1 85 05 75 123 456 78', '185057512345678', '12 RUE DU PONT FICTIF', 'RUE DU PONT'];
    const riche = (periode, brut) => pdf({ rangees: [[`PERIODE : ${periode}`, 'MATRICULE : 000099', 'NOM : NOMFICTIF PRENOMFICTIF', 'ADRESSE : 12 RUE DU PONT FICTIF', 'SECU : 1 85 05 75 123 456 78', 'CONTRAT : CDI', 'EMPLOI : MACON', `SALAIRE BRUT | 151,67 | ${brut}`, 'TOTAL PATRONAL | 1 100,00']] });
    await ctx.depotBulletin(riche('01/11/2026 AU 30/11/2026', '2 600,00'), 11);
    assert.equal(ctx.recus.length, 1);
    for (const q of ctx.recus) {
      assert.equal(q.moteurPdf, undefined, 'aucune pièce jointe ni plugin');
      assert.ok(q.messages.every((m) => typeof m.content === 'string'));
      const tout = JSON.stringify(q).toUpperCase();
      for (const x of secrets) assert.ok(!tout.includes(x), `« ${x} » ne part pas`);
    }
    const garde = JSON.stringify(ctx.base.etat()).toUpperCase() + JSON.stringify(ctx.journal).toUpperCase() + ctx.stockage.cles().join(',').toUpperCase();
    for (const x of secrets) assert.ok(!garde.includes(x), `« ${x} » n'est ni en base, ni dans le journal, ni dans un nom de fichier`);
    // un numéro de sécurité sociale SUR la rangée du brut : rien ne part
    const avant = ctx.recus.length;
    await ctx.depotBulletin(pdf({ rangees: [['PERIODE : 01/12/2026 AU 31/12/2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 700,00 | 1 85 05 75 123 456 78']] }), 12);
    assert.equal(ctx.recus.length, avant, 'la garde bloque l\'envoi');
  });
});
