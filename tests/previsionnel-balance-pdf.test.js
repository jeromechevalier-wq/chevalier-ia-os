// Prévisionnel PR 11 : lire une balance PDF (critères 11.1 à 11.4). Balances FABRIQUÉES (comptes inventés 6xxxxx / 7xxxxx, montants à partir de 100 €), AUCUN vrai PDF, AUCUN vrai appel à une IA
// (un faux client enregistre ce qu'il reçoit). Le code lit d'abord ; l'IA n'est qu'un repli, avec une garde, et chaque appel est noté dans `couts_ia`.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { balancePdf, comptesDeLaBalance, pdfPositions, COLONNES_X, montantTexte } from './_previsionnel-balance-pdf.js';
import { lireBalanceDePdf, lireParLeCode, creerContexteBalance, nomSecretPrevisionnel, MODELE_BALANCE, DELAI_IA_MS, MESSAGE_PDF_ILLISIBLE, MESSAGE_TROP_LONGUE } from '../functions/src/base/previsionnel-balance-pdf.js';
import { gardeRangee, gardeMessage } from '../functions/src/previsionnel/garde-balance.js';
import { lireBalancePdf, finaliserBalancePdf, MESSAGE_SCAN } from '../functions/src/previsionnel/balance-pdf.js';
import { TAUX_DOLLAR_EN_EURO } from '../functions/src/base/lecture-factures/conversion.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

/** Un faux client d'IA : enregistre chaque message reçu, répond ce qu'on lui dit (une fonction du message, ou un objet). */
function fauxClient(reponse = () => ({ rangees: [] }), { cout = 0.002 } = {}) {
  const recus = [];
  return {
    recus,
    client: { async completer({ modele, messages }) {
      recus.push({ modele, messages });
      const message = JSON.parse(messages.at(-1).content);
      const r = typeof reponse === 'function' ? reponse(message) : reponse;
      return { texte: JSON.stringify(r), jetons_entree: 400, jetons_sortie: 90, cout_dollars: cout, duree_ms: 10, tronquee: false, id: `gen-essai-${recus.length}`, modele: 'modele-essai/servi' };
    } },
  };
}
const contexteAvec = (faux, { cle = 'cle-essai' } = {}) => creerContexteBalance({ lireSecret: async () => cle, creerClient: () => faux.client, modele: 'modele-essai', espace: 'espace-essai' });
const sansIA = () => creerContexteBalance({ lireSecret: async () => { throw new Error('la clé ne doit pas être lue'); }, creerClient: () => { throw new Error('aucun client IA ne doit être créé'); }, espace: 'espace-essai' });
const E = 100;

describe('11.1 par le code : une balance PDF de 10 pages est lue sans aucun appel à une IA', () => {
  test('11.1 par le code : tous les comptes 6 et 7, débit et crédit, la période, le total contrôlé ; aucun compte de tiers', async () => {
    const b = balancePdf();
    assert.equal(b.pages, 10);
    const ctx = sansIA();
    const r = await lireBalanceDePdf(b.octets, ctx, { piece: 'doc-1', iaPermise: true });
    assert.equal(r.statut, 'ok');
    assert.equal(r.lecteur, 'code');
    assert.deepEqual(r.periode, { debut: { annee: 2026, mois: 1, jour: 1 }, fin: { annee: 2026, mois: 3, jour: 31 } });
    const attendus = comptesDeLaBalance();
    assert.equal(r.comptes.length, attendus.length, 'tous les comptes 6 et 7 sont lus');
    for (const [compte, , debit, credit] of attendus) {
      const lu = r.comptes.find((c) => c.compte === compte);
      assert.ok(lu, `compte ${compte} lu`);
      assert.equal(lu.debit, debit, `débit de ${compte}`);
      assert.equal(lu.credit, credit, `crédit de ${compte}`);
      assert.equal(lu.solde, compte[0] === '6' ? debit - credit : credit - debit);
    }
    assert.ok(r.comptes.every((c) => /^[67]/.test(c.compte)), 'jamais un compte de tiers ni de banque');
    assert.equal(r.controle.statut, 'egal');
    assert.deepEqual(r.nonLus, []);
    assert.equal(ctx.appels.length, 0, 'aucun appel à une IA');
    assert.deepEqual(reseau, []);
  });

  test('11.1 par le code : un crédit absent dans la colonne du débit (cellule vide) ne décale pas les colonnes', async () => {
    const lignes = [['601000', 'Achats 1', 500 * E, 0], ['602000', 'Achats 2', 0, 300 * E], ['701000', 'Produit 1', 0, 900 * E]];
    const b = balancePdf({ lignes, tiers: [], pagesNb: 1 });
    const r = await lireBalanceDePdf(b.octets, sansIA(), { piece: 'd', iaPermise: false });
    assert.deepEqual(r.comptes.map((c) => [c.compte, c.debit, c.credit]), [['601000', 500 * E, 0], ['602000', 0, 300 * E], ['701000', 0, 900 * E]]);
  });

  test('11.1 par le code : une page sans titres de colonnes garde les colonnes de la page d\'avant', async () => {
    const b = balancePdf({ sansTitresPage: 4 });
    const r = await lireBalanceDePdf(b.octets, sansIA(), { piece: 'd' });
    assert.equal(r.comptes.length, comptesDeLaBalance().length);
    assert.equal(r.controle.statut, 'egal');
  });

  test('11.1 par le code : un sous-total (compte plus court qui commence un autre) est écarté', () => {
    const lignes = [['601000', 'Achats 1', 500 * E, 0], ['6010', 'Sous-total', 500 * E, 0], ['701000', 'Produit 1', 0, 900 * E]];
    const lecture = lireBalancePdf([[[[30, 'Compte'], [90, 'Libellé'], [330, 'Débit'], [430, 'Crédit']].map(([x, t]) => ({ x, w: 20, t })), ...lignes.map(([c, l, d, k]) => [{ x: 30, w: 30, t: c }, { x: 90, w: 40, t: l }, ...(d ? [{ x: 330, w: 30, t: montantTexte(d) }] : []), ...(k ? [{ x: 430, w: 30, t: montantTexte(k) }] : [])])]]);
    const f = finaliserBalancePdf(lecture, []);
    assert.deepEqual(f.comptes.map((c) => c.compte), ['601000', '701000']);
  });
});

describe('11.2 filtre : l\'IA ne reçoit que des numéros de comptes 6 et 7 et des nombres', () => {
  const AMBIGUS = ['610010', '610020', '710010'];
  const reponseDe = (message) => ({ rangees: message.rangees.map((r) => ({ compte: r.compte, debit: r.compte[0] === '6' ? r.nombres[0] : null, credit: r.compte[0] === '7' ? r.nombres[0] : null })) });

  test('11.2 filtre : seules les rangées que le code ne sait pas ranger partent, sans libellé ni rangée d\'un autre compte', async () => {
    const b = balancePdf({ ambigus: AMBIGUS });
    const faux = fauxClient(reponseDe);
    const r = await lireBalanceDePdf(b.octets, contexteAvec(faux), { piece: 'doc-2', iaPermise: true });
    assert.equal(faux.recus.length, 1, 'un seul appel');
    const [{ messages }] = faux.recus;
    const envoye = JSON.parse(messages.at(-1).content);
    assert.deepEqual(Object.keys(envoye).sort(), ['colonnes', 'rangees']);
    assert.deepEqual(envoye.rangees.map((x) => x.compte).sort(), [...AMBIGUS].sort());
    for (const x of envoye.rangees) {
      assert.deepEqual(Object.keys(x).sort(), ['compte', 'nombres']);
      assert.ok(x.nombres.every((n) => typeof n === 'number'));
    }
    const tout = JSON.stringify(messages);
    for (const interdit of ['Charge', 'Produit', 'Fournisseur', 'Client 1', 'Banque', '401000', '411000', '512000', 'Balance generale', 'Periode', 'TOTAL']) assert.ok(!tout.includes(interdit), `« ${interdit} » ne part pas`);
    assert.equal(messages.length, 2, 'une consigne et le message');
    assert.equal(r.lecteur, 'ia');
    assert.deepEqual(r.comptesIA.sort(), [...AMBIGUS].sort());
    assert.equal(r.modele, 'modele-essai/servi');
    assert.equal(r.comptes.length, comptesDeLaBalance().length, 'tous les comptes sont lus, ceux du repli compris');
    assert.equal(r.controle.statut, 'egal');
  });

  test('11.2 filtre : sans repli à faire, le faux client n\'est jamais appelé', async () => {
    const faux = fauxClient();
    const r = await lireBalanceDePdf(balancePdf().octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.equal(faux.recus.length, 0);
    assert.equal(r.lecteur, 'code');
  });

  test('11.2 filtre : le repli n\'est pas tenté si le document ne sera pas utilisé (iaPermise faux)', async () => {
    const faux = fauxClient(reponseDe);
    const r = await lireBalanceDePdf(balancePdf({ ambigus: AMBIGUS }).octets, contexteAvec(faux), { piece: 'd', iaPermise: false });
    assert.equal(faux.recus.length, 0);
    assert.deepEqual(r.nonLus.sort(), [...AMBIGUS].sort());
    assert.equal(r.controle.statut, 'incomplet');
  });

  // Une écriture, un test : la rangée du compte du repli (ou sa voisine) porte une donnée personnelle → RIEN ne part, la rangée reste « non lue ».
  const PIEGES = {
    'un numéro de sécurité sociale (13 chiffres)': 'Dupont 1 85 03 04 123 456',
    'un numéro de sécurité sociale (15 chiffres avec clé)': '2 85 03 04 123 456 78',
    'un IBAN': 'FR76 3000 6000 0112 3456 7890 189',
    'une date de naissance complète': 'ne le 12/03/1985',
    'une date écrite en lettres': 'ne le 12 mars 1985',
    'une date en chiffres séparés par des espaces': 'ne le 12 03 1985',
    'un numéro de 13 chiffres collés': 'ref 1234567890123',
    'un IBAN d\'un autre pays': 'SE45 5000 0000 0583 9825 7466',
    'un IBAN écrit avec des espaces insécables': 'FR76\u00a03000\u00a06000\u00a00112\u00a03456\u00a07890\u00a0189',
    'un numéro de sécurité sociale écrit avec des espaces fines insécables': '2\u202f85\u202f03\u202f04\u202f123\u202f456\u202f78',
  };
  for (const [nom, texte] of Object.entries(PIEGES)) {
    test(`11.2 filtre : ${nom} dans le libellé du compte du repli : rien ne part`, async () => {
      const lignes = comptesDeLaBalance().map((l) => (l[0] === '610010' ? [l[0], texte, l[2], l[3]] : l));
      const faux = fauxClient(reponseDe);
      const r = await lireBalanceDePdf(balancePdf({ lignes, ambigus: AMBIGUS }).octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
      assert.equal(faux.recus.length, 0, 'aucun appel');
      assert.equal(r.motifIA, 'garde');
      assert.deepEqual(r.nonLus.sort(), [...AMBIGUS].sort());
      assert.equal(r.controle.statut, 'incomplet');
    });
  }
  test('11.2 filtre : la donnée personnelle dans la rangée VOISINE (collée au compte du repli) bloque aussi', async () => {
    const lignes = comptesDeLaBalance().map((l) => (l[0] === '610000' ? [l[0], 'FR76 3000 6000 0112 3456 7890 189', l[2], l[3]] : l));
    const faux = fauxClient(reponseDe);
    const r = await lireBalanceDePdf(balancePdf({ lignes, ambigus: ['610010'] }).octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.equal(faux.recus.length, 0);
    assert.equal(r.motifIA, 'garde');
  });

  test('11.2 filtre : la garde du message refuse une clé inconnue, un compte de tiers, un libellé, trop de nombres', () => {
    const bon = { colonnes: ['debit', 'credit'], rangees: [{ compte: '601000', nombres: [100, 20.5] }] };
    assert.equal(gardeMessage(bon).ok, true);
    assert.equal(gardeMessage({ ...bon, libelle: 'x' }).ok, false);
    assert.equal(gardeMessage({ ...bon, rangees: [{ compte: '401000', nombres: [1] }] }).ok, false);
    assert.equal(gardeMessage({ ...bon, rangees: [{ compte: '601000', nombres: [1], libelle: 'Achats' }] }).ok, false);
    assert.equal(gardeMessage({ ...bon, rangees: [{ compte: '601000', nombres: [1, 2, 3, 4, 5, 6, 7, 8, 9] }] }).ok, false);
    assert.equal(gardeMessage({ ...bon, rangees: [{ compte: '601000', nombres: [1.234] }] }).ok, false);
    assert.equal(gardeMessage({ ...bon, rangees: [{ compte: '601000', nombres: ['Dupont'] }] }).ok, false);
    assert.equal(gardeRangee({ texte: '601000 Achats 1 3 000,00' }).ok, true);
  });

  test('11.2 filtre : une réponse de l\'IA qui invente un nombre ou un compte est ignorée (la rangée reste non lue)', async () => {
    const faux = fauxClient((m) => ({ rangees: [{ compte: m.rangees[0].compte, debit: 987654.32, credit: null }, { compte: '999999', debit: 1, credit: null }, ...m.rangees.slice(1).map((r) => ({ compte: r.compte, debit: r.nombres[0], credit: null }))] }));
    const r = await lireBalanceDePdf(balancePdf({ ambigus: AMBIGUS }).octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.ok(r.nonLus.includes(AMBIGUS[0]), 'le compte au nombre inventé reste non lu');
    assert.ok(!r.comptes.some((c) => c.compte === '999999'));
    assert.equal(r.comptesIA.length, AMBIGUS.length - 1);
  });

  test('11.2 filtre : clé absente, refus, panne : le code a lu ce qu\'il pouvait, le reste est dit « non lu »', async () => {
    const octets = balancePdf({ ambigus: AMBIGUS }).octets;
    const sansCle = await lireBalanceDePdf(octets, creerContexteBalance({ lireSecret: async () => '', creerClient: () => { throw new Error('non'); }, espace: 'espace-essai' }), { piece: 'd', iaPermise: true });
    assert.equal(sansCle.motifIA, 'ia_non_regle');
    const refus = await lireBalanceDePdf(octets, creerContexteBalance({ lireSecret: async () => 'k', creerClient: () => ({ completer: async () => { throw Object.assign(new Error('refus'), { statut: 402 }); } }), espace: 'espace-essai' }), { piece: 'd', iaPermise: true });
    assert.equal(refus.motifIA, 'ia_refus');
    const panne = await lireBalanceDePdf(octets, creerContexteBalance({ lireSecret: async () => 'k', creerClient: () => ({ completer: async () => { throw new Error('délai'); } }), espace: 'espace-essai' }), { piece: 'd', iaPermise: true });
    assert.equal(panne.motifIA, 'ia_indisponible');
    for (const x of [sansCle, refus, panne]) { assert.deepEqual(x.nonLus.sort(), [...AMBIGUS].sort()); assert.equal(x.comptes.length, comptesDeLaBalance().length - AMBIGUS.length); }
  });
});

describe('11.3 total : le total des lignes lues est comparé au total imprimé', () => {
  test('11.3 total : un total imprimé qui ne tombe pas juste donne un avertissement, rien n\'est corrigé', async () => {
    const r = await lireBalanceDePdf(balancePdf({ totalFaux: 12345 }).octets, sansIA(), { piece: 'd' });
    assert.equal(r.controle.statut, 'ecart');
    assert.match(r.controle.texte, /ne correspond pas au total imprimé/);
    assert.ok(r.avertissements.includes(r.controle.texte));
    assert.equal(r.comptes.length, comptesDeLaBalance().length, 'les lignes lues restent telles quelles');
  });
  test('11.3 total : un total qui tombe juste est dit conforme ; pas de total imprimé : la lecture « n\'est pas contrôlée »', async () => {
    assert.equal((await lireBalanceDePdf(balancePdf().octets, sansIA(), { piece: 'd' })).controle.statut, 'egal');
    const sans = await lireBalanceDePdf(balancePdf({ total: false }).octets, sansIA(), { piece: 'd' });
    assert.equal(sans.controle.statut, 'absent');
    assert.match(sans.controle.texte, /n'est pas contrôlée/);
  });
  test('11.3 total : un compte illisible est nommé, jamais deviné ; le total n\'est pas contrôlé', async () => {
    const octets = pdfPositions([[
      [[COLONNES_X.compte, 'Balance'], [COLONNES_X.libelle, 'du 01/01/2026 au 31/01/2026']],
      [[COLONNES_X.compte, 'Compte'], [COLONNES_X.libelle, 'Libellé'], [COLONNES_X.debit, 'Débit'], [COLONNES_X.credit, 'Crédit']],
      [[COLONNES_X.compte, '601000'], [COLONNES_X.libelle, 'Achats 1'], [COLONNES_X.debit, '1 2x3,00']],
      [[COLONNES_X.compte, '701000'], [COLONNES_X.libelle, 'Produit 1'], [COLONNES_X.credit, '900,00']],
    ]]);
    const r = await lireBalanceDePdf(octets, sansIA(), { piece: 'd', iaPermise: true });
    assert.deepEqual(r.nonLus, ['601000']);
    assert.deepEqual(r.comptes.map((c) => c.compte), ['701000']);
    assert.equal(r.controle.statut, 'incomplet');
    assert.ok(r.avertissements.some((a) => a.includes('601000')));
  });
});

describe('11.4 coût : chaque appel à une IA est noté pour une ligne couts_ia', () => {
  test('11.4 coût : l\'appel fait est noté avec le document, le modèle, les jetons et le coût converti en euros', async () => {
    const faux = fauxClient((m) => ({ rangees: m.rangees.map((r) => ({ compte: r.compte, debit: r.nombres[0], credit: null })) }), { cout: 0.01 });
    const ctx = contexteAvec(faux);
    await lireBalanceDePdf(balancePdf({ ambigus: ['610010'] }).octets, ctx, { piece: 'doc-cout', iaPermise: true });
    assert.equal(ctx.appels.length, 1);
    const [a] = ctx.appels;
    assert.equal(a.piece, 'doc-cout');
    assert.equal(a.modele, 'modele-essai/servi');
    assert.equal(a.jetons_entree, 400);
    assert.equal(a.jetons_sortie, 90);
    assert.equal(a.cout_eur, 0.01 * TAUX_DOLLAR_EN_EURO);
    assert.equal(a.taux_usd_eur, TAUX_DOLLAR_EN_EURO);
    assert.equal(a.id, 'gen-essai-1');
  });
  test('11.4 coût : un appel refusé ou en panne est noté aussi (étape « lecture-balance-echec », coût et jetons vides) ; aucun appel, aucune ligne', async () => {
    const ctx = creerContexteBalance({ lireSecret: async () => 'k', creerClient: () => ({ completer: async () => { throw new Error('délai'); } }), espace: 'espace-essai' });
    await lireBalanceDePdf(balancePdf({ ambigus: ['610010'] }).octets, ctx, { piece: 'd', iaPermise: true });
    assert.equal(ctx.appels.length, 1);
    const [a] = ctx.appels;
    assert.equal(a.etape, 'lecture-balance-echec');
    assert.equal(a.piece, 'd');
    assert.equal(a.cout_eur, null);
    assert.equal(a.jetons_entree, null);
    assert.equal(a.jetons_sortie, null);
    assert.match(a.id, /^previsionnel\//);
    const sans = sansIA();
    await lireBalanceDePdf(balancePdf().octets, sans, { piece: 'd', iaPermise: true });
    assert.equal(sans.appels.length, 0);
  });
  test('11.4 coût : le nom du secret est celui du module, par espace (majuscules, sans tiret)', () => {
    assert.equal(nomSecretPrevisionnel('espaceessai'), 'ESPACEESSAI_OPENROUTER_PREVISIONNEL');
    assert.equal(nomSecretPrevisionnel('espace-essai'), 'ESPACEESSAI_OPENROUTER_PREVISIONNEL');
  });
  test('11.4 coût : sans modèle précisé, l\'appel part avec le modèle du module (celui que Jérôme doit valider)', async () => {
    const recus = [];
    const ctx = creerContexteBalance({ lireSecret: async () => 'k', creerClient: () => ({ completer: async (a) => { recus.push(a.modele); return { texte: '{"rangees":[]}', jetons_entree: 1, jetons_sortie: 1, cout_dollars: 0, tronquee: false, id: 'g', modele: a.modele }; } }), espace: 'espace-essai' });
    assert.equal(ctx.modele, MODELE_BALANCE);
    await lireBalanceDePdf(balancePdf({ ambigus: ['610010'] }).octets, ctx, { piece: 'd', iaPermise: true });
    assert.deepEqual(recus, [MODELE_BALANCE]);
  });
  test('11.4 coût : un seul essai, de 8 secondes au plus (la base coupe une requête à 10 secondes)', async () => {
    const delais = [];
    const ctx = creerContexteBalance({ lireSecret: async () => 'k', creerClient: () => ({ completer: async (a) => { delais.push(a.delaiMs); throw new Error('délai'); } }), espace: 'espace-essai' });
    await lireBalanceDePdf(balancePdf({ ambigus: ['610010'] }).octets, ctx, { piece: 'd', iaPermise: true });
    assert.deepEqual(delais, [DELAI_IA_MS]);
    assert.ok(DELAI_IA_MS <= 8_000);
  });
});

describe('Cas limites : scan, PDF abîmé, colonnes introuvables, trop de pages', () => {
  test('scan (aucun texte) : rien n\'est envoyé, message « Lecture impossible : demande la balance en Excel ou saisis les montants. »', async () => {
    const faux = fauxClient();
    const octets = pdfPositions([[], [], []]);
    const r = await lireBalanceDePdf(octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.equal(r.statut, 'illisible');
    assert.equal(r.motif, 'scan');
    assert.equal(r.message, 'Lecture impossible : demande la balance en Excel ou saisis les montants.');
    assert.equal(r.message, MESSAGE_SCAN);
    assert.equal(faux.recus.length, 0);
  });
  test('un fichier qui n\'est pas un PDF lisible : lecture impossible, jamais une erreur', async () => {
    const r = await lireBalanceDePdf(new Uint8Array(Buffer.from('%PDF-1.4\nxxxx\n%%EOF')), sansIA(), { piece: 'd' });
    assert.equal(r.statut, 'illisible');
    assert.equal(r.message, MESSAGE_PDF_ILLISIBLE);
  });
  test('des pages sans titres de colonnes ni comptes : colonnes introuvables, dit', async () => {
    const octets = pdfPositions([[[[30, 'Rapport sans tableau'], [200, 'du 01/01/2026 au 31/01/2026']]]]);
    const r = await lireParLeCode(octets);
    assert.equal(r.statut, 'illisible');
    assert.equal(r.motif, 'colonnes');
  });
  test('plus de 80 pages : lecture impossible, dit', async () => {
    const pages = Array.from({ length: 81 }, () => [[[30, 'page']]]);
    const r = await lireParLeCode(pdfPositions(pages));
    assert.equal(r.statut, 'illisible');
    assert.equal(r.message, MESSAGE_TROP_LONGUE);
  });
  test('un compte qui apparaît deux fois : la dernière rangée est gardée, avec un avertissement', async () => {
    const lignes = [['601000', 'Achats 1', 500 * E, 0], ['601000', 'Achats 1 bis', 700 * E, 0]];
    const r = await lireBalanceDePdf(balancePdf({ lignes, tiers: [], pagesNb: 1, total: false }).octets, sansIA(), { piece: 'd' });
    assert.equal(r.comptes.find((c) => c.compte === '601000').debit, 700 * E);
    assert.ok(r.avertissements.some((a) => a.includes('plusieurs fois')));
  });
});

// ---------------------------------------------------------------------------------------------------------------- relecture Fable de la PR 1110
const C = COLONNES_X;
const rang = (...cellules) => cellules;
const pdfDe = (rangees) => pdfPositions([rangees]);
const TITRES_NORMAUX = rang([C.compte, 'Compte'], [C.libelle, 'Libellé'], [C.debit, 'Débit'], [C.credit, 'Crédit']);
const entete1 = [rang([C.compte, 'Balance'], [C.libelle, 'du 01/01/2026 au 31/10/2026'])];

describe('B2 : le repli IA ne sert que pour des colonnes reconnues mais ambiguës', () => {
  test('B2 : la mise en page du dessin B4 (titres sur deux lignes, colonne « Sld 31/10/2026 ») : aucun repli, rien n\'est envoyé, les comptes non lus sont nommés', async () => {
    const octets = pdfDe([
      ...entete1,
      rang([C.debit, 'Débiteur'], [C.credit, 'Créditeur']),
      rang([C.compte, 'N° Compte'], [C.libelle, 'Intitulé'], [C.debit, 'Sld 31/10/2026'], [C.credit + 60, 'Sld 31/12/2025']),
      rang([C.compte, '601000'], [C.libelle, 'Achats de matières premières'], [C.debit + 5, '310 000,00'], [C.credit + 60, '350 000,00']),
      rang([C.compte, '611000'], [C.libelle, 'Sous-traitance générale'], [C.debit + 5, '92 000,00'], [C.credit + 60, '101 000,00']),
      rang([C.compte, '701000'], [C.libelle, 'Ventes'], [C.credit, '900 000,00']),
    ]);
    const faux = fauxClient(reponseVide);
    const r = await lireParLeCode(octets);
    assert.equal(r.statut, 'illisible');
    assert.equal(r.motif, 'colonnes');
    assert.deepEqual(r.nonLus, ['601000', '611000', '701000'], 'les comptes que le code n\'a pas pu lire sont nommés');
    const complet = await lireBalanceDePdf(octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.equal(complet.statut, 'illisible');
    assert.equal(faux.recus.length, 0, 'aucun repli : le faux client n\'est jamais appelé');
  });

  test('B2 : un morceau numérique en fin de libellé (« Loyer 2026 ») n\'est jamais pris pour un montant', async () => {
    const octets = pdfDe([...entete1, TITRES_NORMAUX,
      rang([C.compte, '613200'], [C.libelle, 'Loyer'], [C.libelle + 90, '2026'], [C.debit, '1 000,00']),
      rang([C.compte, '706000'], [C.libelle, 'Prestations'], [C.libelle + 100, '12'], [C.credit, '500,00'])]);
    const faux = fauxClient(reponseVide);
    const r = await lireBalanceDePdf(octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.deepEqual(r.comptes.map((c) => [c.compte, c.debit, c.credit]), [['613200', 100000, 0], ['706000', 0, 50000]]);
    assert.equal(faux.recus.length, 0);
    assert.deepEqual(r.nonLus, []);
  });

  test('B2 : au-delà de 40 rangées ambiguës, aucune n\'est envoyée : toutes restent non lues, sans appel', async () => {
    const lignes = Array.from({ length: 41 }, (_, n) => [`6${String(10000 + n * 10)}`.slice(0, 6), `Charge ${n}`, (100 + n) * 100, 0]);
    const ambigus = lignes.map((l) => l[0]);
    const faux = fauxClient(reponseDe41);
    const r = await lireBalanceDePdf(balancePdf({ lignes, tiers: [], pagesNb: 2, ambigus }).octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.equal(faux.recus.length, 0);
    assert.deepEqual(r.nonLus.sort(), [...ambigus].sort());
    assert.equal(r.comptes.length, 0);
    const quarante = lignes.slice(0, 40).map((l) => l[0]);
    const fauxOk = fauxClient(reponseDe41);
    const ok = await lireBalanceDePdf(balancePdf({ lignes: lignes.slice(0, 40), tiers: [], pagesNb: 2, ambigus: quarante }).octets, contexteAvec(fauxOk), { piece: 'd', iaPermise: true });
    assert.equal(fauxOk.recus.length, 1, '40 rangées : un appel');
    assert.equal(ok.comptes.length, 40);
  });

  test('B2 : un même compte lu deux fois en repli n\'est envoyé qu\'une fois', async () => {
    const octets = pdfDe([...entete1, TITRES_NORMAUX,
      rang([C.compte, '601000'], [C.libelle, 'Achats'], [C.milieu, '100,00']),
      rang([C.compte, '601000'], [C.libelle, 'Achats (report)'], [C.milieu, '300,00']),
      rang([C.compte, '701000'], [C.libelle, 'Ventes'], [C.credit, '900,00'])]);
    const faux = fauxClient((m) => ({ rangees: m.rangees.map((r) => ({ compte: r.compte, debit: r.nombres[0], credit: null })) }));
    const r = await lireBalanceDePdf(octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    const envoye = JSON.parse(faux.recus[0].messages.at(-1).content);
    assert.deepEqual(envoye.rangees, [{ compte: '601000', nombres: [300] }]);
    assert.deepEqual(r.comptes.find((c) => c.compte === '601000'), { compte: '601000', classe: 6, debit: 30000, credit: 0, solde: 30000 });
  });

  test('B2 : la valeur rendue par l\'IA doit être EXACTEMENT un des nombres envoyés (pas un arrondi)', async () => {
    const octets = pdfDe([...entete1, TITRES_NORMAUX, rang([C.compte, '601000'], [C.libelle, 'Achats'], [C.milieu, '100,00']), rang([C.compte, '701000'], [C.libelle, 'Ventes'], [C.credit, '900,00'])]);
    const faux = fauxClient(() => ({ rangees: [{ compte: '601000', debit: 100.004, credit: null }] }));
    const r = await lireBalanceDePdf(octets, contexteAvec(faux), { piece: 'd', iaPermise: true });
    assert.deepEqual(r.nonLus, ['601000']);
  });
});

describe('Détails de lecture par le code', () => {
  test('une rangée qui commence par un montant (« 650 000,00 ») n\'est pas le compte 650', () => {
    const lecture = lireBalancePdf([[
      [{ x: C.compte, w: 30, t: 'Compte' }, { x: C.debit, w: 20, t: 'Débit' }, { x: C.credit, w: 20, t: 'Crédit' }],
      [{ x: C.compte, w: 40, t: '650 000,00' }, { x: C.debit, w: 30, t: '1 000,00' }],
      [{ x: C.compte, w: 30, t: '601000' }, { x: C.debit, w: 30, t: '200,00' }]]]);
    assert.deepEqual([...lecture.lus.keys()], ['601000']);
  });
  test('un signe moins écrit derrière le nombre (« 234,56- ») est un nombre négatif', () => {
    const lecture = lireBalancePdf([[
      [{ x: C.compte, w: 30, t: 'Compte' }, { x: C.debit, w: 20, t: 'Débit' }, { x: C.credit, w: 20, t: 'Crédit' }],
      [{ x: C.compte, w: 30, t: '601000' }, { x: C.debit, w: 30, t: '234,56-' }]]]);
    assert.deepEqual(lecture.lus.get('601000'), { compte: '601000', debit: -23456, credit: 0 });
  });
  test('le total imprimé : « Total général » seulement ; « Totalisation » ou un total à libellé chiffré ne sont pas LE total', () => {
    const base = [[{ x: C.compte, w: 30, t: 'Compte' }, { x: C.debit, w: 20, t: 'Débit' }, { x: C.credit, w: 20, t: 'Crédit' }], [{ x: C.compte, w: 30, t: '601000' }, { x: C.debit, w: 30, t: '200,00' }]];
    const avec = (t) => lireBalancePdf([[...base, [{ x: C.compte, w: 40, t }, { x: C.debit, w: 30, t: '999,00' }, { x: C.credit, w: 30, t: '999,00' }]]]).imprimes;
    assert.deepEqual(avec('Total général').general, { debit: 99900, credit: 99900 });
    assert.deepEqual(avec('TOTAUX').general, { debit: 99900, credit: 99900 });
    assert.equal(avec('Totalisation').general, null);
    assert.equal(avec('Total 2026 reporté').general, null, 'un libellé qui porte un chiffre n\'est pas LE total');
    assert.deepEqual(avec('Total classe 6').classes.get(6), { debit: 99900, credit: 99900 });
  });
  test('les sous-totaux des classes 1 à 5 ne sont pas comptés deux fois dans le total général', async () => {
    const octets = pdfDe([...entete1, TITRES_NORMAUX,
      rang([C.compte, '40'], [C.libelle, 'Fournisseurs (sous-total)'], [C.debit, '500,00'], [C.credit, '800,00']),
      rang([C.compte, '401000'], [C.libelle, 'Fournisseur 1'], [C.debit, '500,00'], [C.credit, '800,00']),
      rang([C.compte, '601000'], [C.libelle, 'Achats'], [C.debit, '1 000,00']),
      rang([C.compte, '701000'], [C.libelle, 'Ventes'], [C.credit, '700,00']),
      rang([C.compte, 'TOTAL GENERAL'], [C.debit, '1 500,00'], [C.credit, '1 500,00'])]);
    const r = await lireBalanceDePdf(octets, sansIA(), { piece: 'd' });
    assert.equal(r.controle.statut, 'egal', r.controle.texte);
  });
});

const reponseVide = () => ({ rangees: [] });
const reponseDe41 = (m) => ({ rangees: m.rangees.map((r) => ({ compte: r.compte, debit: r.nombres[0], credit: null })) });
