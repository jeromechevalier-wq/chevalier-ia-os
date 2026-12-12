// Module Prévisionnel, PR 10 : le DÉPÔT d'un bulletin PDF par la porte (faux PostgreSQL en mémoire, faux client IA qui enregistre ce qu'il reçoit). Bulletins INVENTÉS, aucun réseau.
// Numéros = ceux du brief 10 (10.1 lecture par le code, 10.2 envoi filtré, 10.4 scan, 10.5 coût, 10.7 correction gardée, 10.9 doublon et autre mois).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { pdf } from './_pdf-essai.js';

const CONFIG = validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
const ADRESSE = 'personne@exemple.test';
const F = fabriquerClasseur();
const b64 = (o) => Buffer.from(o).toString('base64');
const bulletin = (matricule, brut, patronal, periode = '01/10/2026 AU 31/10/2026') => pdf({ rangees: [[`PERIODE : ${periode}`, `MATRICULE | ${matricule}`, `SALAIRE BRUT | ${brut}`, `TOTAL PATRONAL | ${patronal}`]] });

function monter({ reponseIA = null, cle = 'cle-essai' } = {}) {
  const base = fausseBase();
  const fichiers = new Map();
  const stockage = { async ecrire(b, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); }, async lire(b, nom) { return fichiers.has(nom) ? { contenu: fichiers.get(nom), contentType: 'x' } : null; } };
  const recus = [];
  const creerClient = () => ({ completer: async (req) => { recus.push(req); if (reponseIA instanceof Error) throw reponseIA; return { texte: reponseIA ?? '{}', tronquee: false, modele: 'modele-essai', jetons_entree: 30, jetons_sortie: 8, cout_dollars: 0.0003, id: `gen-${recus.length}` }; } });
  const service = creerServicePrevisionnel({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: [ADRESSE], comptesTitulaires: [], lireSecret: async () => cle, creerClient, modele: 'modele-essai' });
  const ctx = {
    base, recus,
    appeler: (action, demande = {}) => service.executer({ voie: 'navigateur', email: ADRESSE }, { ...demande, action }),
    depotFichier: () => ctx.appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(F.octets) }),
    depotBulletin: (octets, mois = 10, extra = {}) => ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'bulletin.pdf', contenu: b64(octets), annee: 2026, mois, ...extra }),
  };
  return ctx;
}
const ligneDe = async (ctx, libelle, mois = 10) => (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois })).lignes.find((l) => l.libelle === libelle);

describe('Prévisionnel, dépôt d\'un bulletin (critères 10.x)', () => {
  test('10.1 matricule connu : le brut et le patronal sont rangés par le code, sans IA, sans coût', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const e0 = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 });
    const brut = e0.lignes.find((l) => l.libelle === 'Salarié 1').ligne_id;
    const charges = e0.lignes.filter((l) => /Charges|charges/.test(l.rubrique ?? '')).at(0)?.ligne_id ?? null;
    // un premier dépôt : matricule inconnu, une question
    const r1 = await ctx.depotBulletin(bulletin('000099', '2 500,00', '1 000,50'));
    assert.equal(r1.lecture, 'sans_ligne');
    const q = (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 })).questions.find((x) => x.type === 'matricule');
    assert.ok(q, 'une question « Nouveau salarié »');
    assert.equal(q.objet, '000099');
    assert.equal(q.texte, 'Nouveau salarié : productif ou administratif ?');
    await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut, ...(charges ? { ligne_charges_id: charges } : {}) } });
    const l = await ligneDe(ctx, 'Salarié 1');
    assert.equal(l.case.valeur, 250000);
    assert.equal(l.case.origine, 'document');
    assert.equal(ctx.recus.length, 0, 'aucun appel à l\'IA');
    assert.equal(ctx.base.etat().couts.length, 0, 'aucun coût');
    // le mois suivant, la même personne est reconnue seule
    const r2 = await ctx.depotBulletin(bulletin('000099', '2 600,00', '1 100,00', '01/11/2026 AU 30/11/2026'), 11);
    assert.equal(r2.lecture, 'lue');
    assert.equal((await ligneDe(ctx, 'Salarié 1', 11)).case.valeur, 260000);
  });

  test('10.5 repli IA : le coût est écrit après la transaction, sous la voie robot_lecture, avec le document', async () => {
    const ctx = monter({ reponseIA: '{"salaire_brut": 2500}' });
    await ctx.depotFichier();
    const brut = (await ligneDe(ctx, 'Salarié 1')).ligne_id;
    const amb = pdf({ rangees: [['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00']] });
    const r = await ctx.depotBulletin(amb);
    const q = (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 })).questions.find((x) => x.type === 'matricule');
    await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut } });
    assert.equal(ctx.recus.length >= 1, true);
    const envoye = JSON.parse(ctx.recus[0].messages.at(-1).content);
    assert.deepEqual(envoye, { mois: '10/2026', salaire_brut: [151.67, 2500] });
    const couts = ctx.base.etat().couts;
    assert.ok(couts.length >= 1);
    assert.equal(couts[0].workflow, 'previsionnel');
    assert.equal(couts[0].piece_jointe, r.document_id);
    assert.equal((await ligneDe(ctx, 'Salarié 1')).case.valeur, 250000);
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

  test('10.4 clé du module absente et plusieurs nombres : « La lecture automatique n\'est pas réglée. », document gardé', async () => {
    const ctx = monter({ cle: '' });
    await ctx.depotFichier();
    const r = await ctx.depotBulletin(pdf({ rangees: [['PERIODE : OCTOBRE 2026', 'MATRICULE : 000099', 'SALAIRE BRUT | 151,67 | 2 500,00']] }));
    assert.equal(r.lecture, 'illisible');
    assert.equal(r.motif, 'La lecture automatique n\'est pas réglée.');
    assert.equal(ctx.recus.length, 0);
  });

  test('10.9 le même salarié et le même mois deux fois : « Lequel garder ? » ; un autre mois est gardé, jamais utilisé', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const brut = (await ligneDe(ctx, 'Salarié 1')).ligne_id;
    await ctx.depotBulletin(bulletin('000099', '2 500,00', '1 000,50'));
    const q = (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 })).questions.find((x) => x.type === 'matricule');
    await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut } });
    const doublon = await ctx.depotBulletin(bulletin('000099', '2 700,00', '1 100,00'));
    assert.equal(doublon.etat, 'ecarte_doublon');
    assert.ok(doublon.avertissements.includes('doublon_bulletin'));
    assert.equal((await ligneDe(ctx, 'Salarié 1')).case.valeur, 250000, 'le premier reste utilisé');
    await ctx.appeler('previsionnel_choisir_doublon', { document_id: doublon.document_id });
    assert.equal((await ligneDe(ctx, 'Salarié 1')).case.valeur, 270000, 'le choix prend le second');
    const ailleurs = await ctx.depotBulletin(bulletin('000099', '2 900,00', '1 200,00', '01/09/2026 AU 30/09/2026'));
    assert.equal(ailleurs.etat, 'autre_mois');
    assert.deepEqual(ailleurs.mois_reel, { annee: 2026, mois: 9 });
    assert.equal((await ligneDe(ctx, 'Salarié 1')).case.valeur, 270000);
  });

  test('10.7 une correction à la main est gardée : le nouveau bulletin pose la question, il n\'écrase rien', async () => {
    const ctx = monter();
    await ctx.depotFichier();
    const brut = (await ligneDe(ctx, 'Salarié 1')).ligne_id;
    const premier = await ctx.depotBulletin(bulletin('000099', '2 500,00', '1 000,50'));
    const q = (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 })).questions.find((x) => x.type === 'matricule');
    await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_brut_id: brut } });
    await ctx.appeler('previsionnel_changer_montant', { ligne_id: brut, mois: 10, montant: 123400, ancienne_vue: 250000 });
    await ctx.appeler('previsionnel_retirer_document', { document_id: premier.document_id, confirme: true });
    await ctx.depotBulletin(bulletin('000099', '2 800,00', '1 000,50'));
    const l = await ligneDe(ctx, 'Salarié 1');
    assert.equal(l.case.valeur, 123400, 'la correction reste');
    const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 10 });
    assert.ok(e.questions.some((x) => x.genre === 'correction_ou_nouveau_chiffre'), 'une question pose le choix');
  });
});
