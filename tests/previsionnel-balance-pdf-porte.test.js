// Prévisionnel PR 11 : la balance PDF DÉPOSÉE par la porte (functions/src/base/previsionnel-base.js + previsionnel-gestes.js), contre le faux PostgreSQL en mémoire.
// Vérifie : lecture par le code (aucun appel IA), repli IA avec origine gardée en base, coût écrit sous la voie robot_lecture, doublon et autre mois sans appel IA, scan, migration 086 absente.
// Données INVENTÉES, aucun vrai PDF, aucun vrai appel à une IA (faux client).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { ADRESSE, TITULAIRE } from './_previsionnel-scenarios.js';
import { fabriquerClasseur } from './_previsionnel-classeur.js';
import { balancePdf } from './_previsionnel-balance-pdf.js';
import { motifDeCase, MOTIFS } from '../functions/src/base/previsionnel-gestes.js';

const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] };
const CONFIG = validerConfiguration(JSON.stringify(SECRET));
const E = 100;
const b64 = (o) => Buffer.from(o).toString('base64');
const CLASSEUR = fabriquerClasseur().octets;
const LIGNES = [['601000', 'Achats 1', 3000 * E, 200 * E], ['700000', 'Produit 1', 100 * E, 8000 * E]];

function monter({ cle = 'cle-essai', migration086 = true, reponse = null } = {}) {
  const base = fausseBase({ migration086 });
  const fichiers = new Map();
  const stockage = {
    async ecrire(bucket, nom, contenu) { fichiers.set(nom, Buffer.from(contenu)); },
    async lire(bucket, nom) { const f = fichiers.get(nom); return f ? { contenu: f, contentType: 'application/octet-stream' } : null; },
  };
  const appelsIA = [];
  const secretsLus = [];
  const faux = { async completer({ modele, messages }) {
    appelsIA.push({ modele, messages });
    const m = JSON.parse(messages.at(-1).content);
    const r = reponse ? reponse(m) : { rangees: m.rangees.map((x) => ({ compte: x.compte, debit: x.nombres[0] ?? null, credit: x.nombres[1] ?? null })) };
    return { texte: JSON.stringify(r), jetons_entree: 300, jetons_sortie: 60, cout_dollars: 0.004, duree_ms: 5, tronquee: false, id: `gen-${appelsIA.length}`, modele: 'modele-essai/servi' };
  } };
  const service = creerServicePrevisionnel({
    lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: [ADRESSE], comptesTitulaires: [TITULAIRE],
    lireSecret: async (nom) => { secretsLus.push(nom); if (cle === null) throw new Error('secret absent'); return cle; }, creerClientBalance: () => faux, modeleBalance: 'modele-essai', journal: () => {},
  });
  const appeler = (action, demande = {}) => service.executer({ voie: 'navigateur', email: ADRESSE }, { ...demande, action });
  return { base, appelsIA, secretsLus, appeler, async preparer() { await appeler('previsionnel_deposer_fichier', { nom: 'prevision-2026.xlsx', contenu: b64(CLASSEUR) }); },
    deposer: (octets, nom, mois = 1) => appeler('previsionnel_deposer_document', { genre: 'balance', nom, contenu: b64(octets), annee: 2026, mois }) };
}
const pdfJanvier = (extra = {}) => balancePdf({ lignes: LIGNES, tiers: [['401000', 'Fournisseur 1', 100 * E, 900 * E]], pagesNb: 2, periode: 'du 01/01/2026 au 31/01/2026', ...extra });

describe('PR 11 : la porte lit une balance PDF', () => {
  test('11.1 par le code : une balance PDF lisible remplit les cases comme une balance Excel, lecteur « code », aucun appel IA, aucune clé lue', async () => {
    const c = monter();
    await c.preparer();
    const d = await c.deposer(pdfJanvier().octets, 'balance-janvier.pdf');
    assert.equal(d.lecture, 'lue');
    assert.equal(d.lecteur, 'code');
    assert.ok(d.cases_remplies >= 2);
    assert.equal(d.total.statut, 'egal');
    assert.deepEqual(d.comptes_non_lus, []);
    assert.equal(c.appelsIA.length, 0);
    assert.deepEqual(c.secretsLus, [], 'la clé n\'est pas lue quand le code suffit');
    assert.deepEqual(c.base.couts(), []);
    const ex = await c.appeler('previsionnel_exporter', {});
    assert.ok(ex.valeurs_lues.length >= 2 && ex.valeurs_lues.every((v) => v.lecteur === 'code'));
    const e = await c.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
    assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, (8000 - 100) * E);
  });

  test('11.2 filtre + 11.4 coût : le repli IA lit les rangées ambiguës, l\'origine « ia » reste en base, le coût est écrit sous robot_lecture avec l\'identifiant du document', async () => {
    const c = monter();
    await c.preparer();
    const d = await c.deposer(pdfJanvier({ ambigus: ['601000', '700000'] }).octets, 'balance-janvier.pdf');
    assert.equal(d.lecture, 'lue');
    assert.equal(d.lecteur, 'ia');
    assert.equal(c.appelsIA.length, 1);
    const envoye = JSON.parse(c.appelsIA[0].messages.at(-1).content);
    assert.deepEqual(envoye.rangees.map((r) => r.compte).sort(), ['601000', '700000']);
    const tout = JSON.stringify(c.appelsIA[0].messages);
    for (const interdit of ['Achats', 'Produit', 'Fournisseur', '401000']) assert.ok(!tout.includes(interdit), interdit);
    assert.deepEqual(c.secretsLus, ['ESPACEESSAI_OPENROUTER_PREVISIONNEL']);
    const ex = await c.appeler('previsionnel_exporter', {});
    assert.ok(ex.valeurs_lues.length >= 2 && ex.valeurs_lues.every((v) => v.lecteur === 'ia' && v.modele === 'modele-essai/servi'), 'l\'origine de la lecture reste en base');
    const doc = ex.documents.find((x) => x.nom === 'balance-janvier.pdf');
    const couts = c.base.couts();
    assert.equal(couts.length, 1);
    assert.equal(couts[0].piece_jointe, doc.id);
    assert.equal(couts[0].workflow, 'previsionnel');
    assert.equal(couts[0].modele, 'modele-essai/servi');
    assert.equal(couts[0].jetons_entree, 300);
    assert.equal(couts[0].cout_eur, 0.004 * 0.9);
    assert.equal(couts[0].cle_openrouter, 'espaceessai - previsionnel');
    assert.equal(couts[0].source_ref, 'gen-1');
    const e = await c.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
    assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, (8000 - 100) * E);
  });

  test('11.2 filtre : une valeur lue par l\'IA, corrigée à la main, n\'est pas écrasée : la valeur lue reste, la correction s\'ajoute', async () => {
    const c = monter();
    await c.preparer();
    await c.deposer(pdfJanvier({ ambigus: ['700000'] }).octets, 'balance-janvier.pdf');
    const e = await c.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
    const l = e.lignes.find((x) => x.compte === '700000');
    await c.appeler('previsionnel_changer_montant', { ligne_id: l.ligne_id, mois: 1, montant: 777700, ancienne_vue: l.case.valeur });
    const ex = await c.appeler('previsionnel_exporter', {});
    const lue = ex.valeurs_lues.find((v) => v.ligne_id === l.ligne_id);
    assert.equal(lue.lecteur, 'ia');
    assert.equal(lue.montant, (8000 - 100) * E, 'la valeur lue est gardée telle quelle');
    assert.equal(ex.changements.at(-1).nouvelle, 777700);
  });

  test('11.4 coût : sans clé, rien ne part, aucun coût, les comptes non lus sont dits ; la ligne reste', async () => {
    const c = monter({ cle: null });
    await c.preparer();
    const d = await c.deposer(pdfJanvier({ ambigus: ['700000'] }).octets, 'balance-janvier.pdf');
    assert.equal(c.appelsIA.length, 0);
    assert.deepEqual(c.base.couts(), []);
    assert.equal(d.motif_ia, 'ia_non_regle');
    assert.deepEqual(d.comptes_non_lus, ['700000']);
    const e = await c.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
    assert.ok(e.lignes.some((l) => l.compte === '700000'), 'la ligne ne disparaît pas');
  });

  test('11.4 coût : le même fichier redéposé ne refait aucun appel et n\'ajoute aucune ligne de coût', async () => {
    const c = monter();
    await c.preparer();
    const octets = pdfJanvier({ ambigus: ['700000'] }).octets;
    await c.deposer(octets, 'balance-janvier.pdf');
    assert.equal(c.base.couts().length, 1);
    // le même fichier redéposé sous un autre nom : aucun nouvel appel
    await c.deposer(octets, 'balance-janvier-bis.pdf');
    assert.equal(c.appelsIA.length, 1, 'aucun doublon d\'appel');
    assert.equal(c.base.couts().length, 1);
  });

  test('doublon : une seconde balance PDF du même mois (autre contenu) est écartée et lue par le code seul, sans appel IA', async () => {
    const c = monter();
    await c.preparer();
    await c.deposer(pdfJanvier().octets, 'balance-janvier.pdf');
    const d = await c.deposer(pdfJanvier({ ambigus: ['700000'], totalFaux: 100 }).octets, 'balance-janvier-corrigee.pdf');
    assert.equal(d.etat, 'ecarte_doublon');
    assert.ok(d.avertissements.includes('doublon_balance'));
    assert.equal(c.appelsIA.length, 0, 'un document écarté ne coûte pas un appel IA');
    assert.deepEqual(c.base.couts(), []);
  });

  test('autre mois : une balance PDF dont la période n\'est pas celle du mois demandé est gardée, sans appel IA', async () => {
    const c = monter();
    await c.preparer();
    const d = await c.deposer(pdfJanvier({ ambigus: ['700000'], periode: 'du 01/01/2026 au 31/05/2026' }).octets, 'balance-mai.pdf', 1);
    assert.equal(d.etat, 'autre_mois');
    assert.deepEqual(d.mois_reel, { annee: 2026, mois: 5 });
    assert.equal(c.appelsIA.length, 0);
    const ex = await c.appeler('previsionnel_exporter', {});
    const doc = ex.documents.find((x) => x.nom === 'balance-mai.pdf');
    const m = await c.appeler('previsionnel_lire_mois_document', { document_id: doc.id });
    assert.deepEqual(m.mois_reel, { annee: 2026, mois: 5 }, 'le mois réel d\'un PDF est lu par le code');
  });

  test('scan : un PDF sans texte est gardé, rien n\'est envoyé, le message dit de demander l\'Excel ou de saisir', async () => {
    const c = monter();
    await c.preparer();
    const { pdfPositions } = await import('./_previsionnel-balance-pdf.js');
    const d = await c.deposer(pdfPositions([[], []]), 'scan.pdf');
    assert.equal(d.lecture, 'illisible');
    assert.equal(d.motif, 'Lecture impossible : demande la balance en Excel ou saisis les montants.');
    assert.equal(c.appelsIA.length, 0);
    assert.deepEqual(c.secretsLus, []);
  });

  test('migration 086 pas installée : la balance PDF est gardée comme avant, sans lecture ni appel IA', async () => {
    const c = monter({ migration086: false });
    await c.preparer();
    const d = await c.deposer(pdfJanvier({ ambigus: ['700000'] }).octets, 'balance-janvier.pdf');
    assert.equal(d.lecture, 'gardee');
    assert.equal(c.appelsIA.length, 0);
  });

  test('un compte qui n\'a aucune ligne reliée dans le prévisionnel n\'est pas perdu : il est compté dans comptes_sans_ligne', async () => {
    const c = monter();
    await c.preparer();
    const d = await c.deposer(balancePdf({ lignes: [...LIGNES, ['690000', 'Charge inconnue', 500 * E, 0]], tiers: [], pagesNb: 1, periode: 'du 01/01/2026 au 31/01/2026' }).octets, 'balance-janvier.pdf');
    assert.equal(d.lecture, 'lue');
    assert.ok(d.comptes_sans_ligne >= 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------- relecture Fable de la PR 1110
const LIGNES_FEV = [['601000', 'Achats 1', 5000 * E, 300 * E], ['700000', 'Produit 1', 150 * E, 12000 * E]];
const pdfFevrier = (extra = {}) => balancePdf({ lignes: LIGNES_FEV, tiers: [], pagesNb: 1, periode: 'du 01/01/2026 au 28/02/2026', ...extra });
const pdfJanv = (extra = {}) => balancePdf({ lignes: LIGNES, tiers: [], pagesNb: 1, periode: 'du 01/01/2026 au 31/01/2026', ...extra });
const valeursDeLaLigne = async (c, compte, mois) => {
  const e = await c.appeler('previsionnel_lire_etat', { annee: 2026, mois });
  const l = e.lignes.find((x) => x.compte === compte);
  const ex = await c.appeler('previsionnel_exporter', {});
  return { caseDuMois: l.cases[mois], lues: ex.valeurs_lues.filter((v) => v.ligne_id === l.ligne_id && v.mois === mois) };
};

describe('B1 : un compte « non lu » ne donne jamais une valeur lue fausse', () => {
  test('B1 lu en janvier, non lu en février : février ne reçoit rien pour sa ligne (il recevrait le cumul moins zéro) ; les autres lignes sont remplies', async () => {
    const c = monter({ cle: null });
    await c.preparer();
    await c.deposer(pdfJanv().octets, 'balance-janvier.pdf', 1);
    const avant = (await valeursDeLaLigne(c, '601000', 2)).caseDuMois.valeur;   // la valeur du fichier du prévisionnel, que la balance ne doit pas remplacer
    const f = await c.deposer(pdfFevrier({ ambigus: ['601000'] }).octets, 'balance-fevrier.pdf', 2);
    assert.deepEqual(f.comptes_non_lus, ['601000']);
    assert.ok(f.avertissements.some((a) => a.includes('ne sont pas remplies')), 'le dépôt dit que des lignes ne sont pas remplies');
    const x = await valeursDeLaLigne(c, '601000', 2);
    assert.deepEqual(x.lues, [], 'aucune valeur lue écrite pour la ligne du compte non lu');
    assert.equal(x.caseDuMois.valeur, avant, 'la case n\'a pas reçu le cumul de la balance');
    const autre = await valeursDeLaLigne(c, '700000', 2);
    assert.equal(autre.caseDuMois.valeur, (12000 - 150) * E - (8000 - 100) * E, 'les lignes sans compte non lu sont remplies');
    const janvier = await valeursDeLaLigne(c, '601000', 1);
    assert.equal(janvier.caseDuMois.valeur, (3000 - 200) * E, 'janvier garde sa valeur');
  });

  test('B1 non lu en janvier, lu en février : février ne reçoit PAS le cumul (il le prendrait pour le mois)', async () => {
    const c = monter({ cle: null });
    await c.preparer();
    const j = await c.deposer(pdfJanv({ ambigus: ['601000'] }).octets, 'balance-janvier.pdf', 1);
    assert.deepEqual(j.comptes_non_lus, ['601000']);
    const avant = (await valeursDeLaLigne(c, '601000', 2)).caseDuMois.valeur;
    await c.deposer(pdfFevrier().octets, 'balance-fevrier.pdf', 2);
    const x = await valeursDeLaLigne(c, '601000', 2);
    assert.deepEqual(x.lues, [], 'février ne reçoit pas le cumul de janvier-février');
    assert.equal(x.caseDuMois.valeur, avant);
    assert.notEqual(x.caseDuMois.valeur, (5000 - 300) * E, 'ce n\'est surtout pas le cumul');
    const janvier = await valeursDeLaLigne(c, '601000', 1);
    assert.deepEqual(janvier.lues, []);
  });

  test('B1 « Garder celui-ci » : un document gardé de côté qui a un compte non lu, une fois gardé, ne remplit pas la ligne de ce compte', async () => {
    const c = monter({ cle: null });
    await c.preparer();
    await c.deposer(pdfJanv().octets, 'balance-a.pdf', 1);
    const b = await c.deposer(pdfJanv({ lignes: [['601000', 'Achats 1', 3100 * E, 200 * E], LIGNES[1]], ambigus: ['601000'] }).octets, 'balance-b.pdf', 1);
    assert.equal(b.etat, 'ecarte_doublon');
    assert.deepEqual(b.comptes_non_lus, ['601000']);
    assert.equal((await valeursDeLaLigne(c, '601000', 1)).caseDuMois.valeur, (3000 - 200) * E, 'le document utilisé donne sa valeur');
    await c.appeler('previsionnel_choisir_doublon', { document_id: b.document_id, confirme: true });
    const x = await valeursDeLaLigne(c, '601000', 1);
    assert.deepEqual(x.lues.filter((v) => v.document_id === b.document_id), [], 'le document gardé n\'a écrit aucune valeur pour ce compte');
    assert.notEqual(x.caseDuMois.valeur, (3100 - 200) * E, 'ce n\'est pas le montant du document gardé, qui n\'a pas lu ce compte');
    assert.equal((await valeursDeLaLigne(c, '700000', 1)).caseDuMois.valeur, (8000 - 100) * E);
  });

  test('B1 une case vide d\'une ligne qui porte un compte non lu dit « Compte non lu dans la balance PDF : saisis le montant. » (« – ⓘ »)', () => {
    const motif = motifDeCase({ ligne: { compte: '601000' }, c: null, balances: { courant: { id: 'x' }, precedent: null }, mois: 1, questionOuverte: false, comptesQuestion: new Set(), nonLu: true });
    assert.equal(motif, 'Compte non lu dans la balance PDF : saisis le montant.');
    assert.equal(motif, MOTIFS.compte_non_lu);
    assert.notEqual(motifDeCase({ ligne: { compte: '601000' }, c: null, balances: { courant: { id: 'x' }, precedent: null }, mois: 1, questionOuverte: false, comptesQuestion: new Set() }), motif);
  });
});

describe('Après une panne de l\'IA', () => {
  const montePanne = () => {
    let n = 0;
    return monter({ reponse: (m) => { n += 1; if (n === 1) throw new Error('panne'); return { rangees: m.rangees.map((x) => ({ compte: x.compte, debit: x.nombres[0] ?? null, credit: x.nombres[1] ?? null })) }; } });
  };
  test('#6 le même fichier redéposé : la lecture automatique est refaite pour les comptes non lus ; ensuite « retire le document puis redépose-le »', async () => {
    const c = montePanne();
    await c.preparer();
    const octets = pdfJanv({ ambigus: ['700000'] }).octets;
    const d1 = await c.deposer(octets, 'balance-janvier.pdf', 1);
    assert.equal(d1.motif_ia, 'ia_indisponible');
    assert.deepEqual(d1.comptes_non_lus, ['700000']);
    assert.deepEqual((await valeursDeLaLigne(c, '700000', 1)).lues, []);
    const d2 = await c.deposer(octets, 'balance-janvier-bis.pdf', 1);
    assert.equal(d2.relu, true);
    assert.deepEqual(d2.comptes_non_lus, []);
    assert.equal(c.appelsIA.length, 2, 'un seul nouvel appel');
    const x = await valeursDeLaLigne(c, '700000', 1);
    assert.equal(x.caseDuMois.valeur, (8000 - 100) * E);
    assert.equal(x.lues[0].lecteur, 'ia', 'l\'origine « ia » est gardée');
    const d3 = await c.deposer(octets, 'balance-janvier-ter.pdf', 1);
    assert.ok(d3.avertissements.includes('relire_inutile'));
    assert.equal(c.appelsIA.length, 2, 'plus rien à relire : aucun appel');
  });

  test('11.4 coût : un appel en panne est noté (étape « lecture-balance-echec », coût vide), puis l\'appel réussi ajoute sa ligne', async () => {
    const c = montePanne();
    await c.preparer();
    const octets = pdfJanv({ ambigus: ['700000'] }).octets;
    await c.deposer(octets, 'balance-janvier.pdf', 1);
    assert.equal(c.base.couts().length, 1);
    assert.equal(c.base.couts()[0].etape, 'lecture-balance-echec');
    assert.equal(c.base.couts()[0].cout_eur, null);
    assert.equal(c.base.couts()[0].jetons_entree, null);
    await c.deposer(octets, 'balance-janvier-bis.pdf', 1);
    assert.deepEqual(c.base.couts().map((x) => x.etape), ['lecture-balance-echec', 'lecture-balance']);
  });
});

describe('Un coût déjà payé est noté même si le geste est annulé', () => {
  test('11.4 coût : la transaction est annulée APRÈS l\'appel à l\'IA : la ligne de coût est quand même écrite (dans une transaction à part)', async () => {
    const c = monter();
    await c.preparer();
    const octets = pdfJanv({ ambigus: ['700000'] }).octets;
    // la base tombe au moment de ranger les valeurs lues, donc après l'appel à l'IA
    c.base.mettrePanne('erreur_base');
    let erreur = null;
    try { await c.deposer(octets, 'balance-janvier.pdf', 1); } catch (e) { erreur = e; }
    c.base.mettrePanne(null);
    assert.equal(c.appelsIA.length, 1, 'l\'IA a été appelée avant la panne');
    assert.ok(erreur, 'le geste est refusé (transaction annulée)');
    assert.equal(c.base.couts().length, 1, 'le coût de l\'appel déjà fait est écrit quand même');
    assert.equal(c.base.couts()[0].etape, 'lecture-balance');
  });
});
