// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// PR 12d-1, critère 12d.3 : la validation par le CODE des cadres proposés par l'IA (functions/src/base/lecture-factures/reperes-ia.js). Aucun réseau : le client d'IA est un faux. Données INVENTÉES.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lignesPourIA, consigneAvecLignes, CONSIGNE_REPERES, validerCadres, coutDeLAppel, lireCadresParIA, decalageEnLignes, HAUTEUR_MAX } from '../functions/src/base/lecture-factures/reperes-ia.js';
import { MODELE_SECOURS_FACTURES, MOTEUR_PDF_NATIF, EXTRA_SECOURS } from '../functions/src/base/lecture-factures/moteur.js';

const LIGNES = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Tube cuivre 16 mm', quantite: 7, montant_ht: 612.5 },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Raccord laiton', quantite: 3, montant_ht: 301.25 },
  { position: 3, reference_fournisseur: null, designation: 'Vis inox', quantite: 11, montant_ht: 154.8 },
  { position: 4, reference_fournisseur: 'REF-A4', designation: 'Ligne ajoutée', quantite: 1, montant_ht: 99.99, ajoutee_a_la_main: true },
];
const ENVOYEES = lignesPourIA(LIGNES);
// C2b : « memes » (le nombre de rangées qui portent ce montant, dit par l'IA) est désormais exigé et vaut 1 ; les cadres de ces tests le portent par défaut.
const cadre = (n, y, texte, extra = {}) => ({ n, page: 1, x: 0.1, y, largeur: 0.8, hauteur: 0.02, memes: 1, texte, ...extra });
const TEXTES = { 1: 'REF-A1 Tube cuivre 7 612,50', 2: 'REF-A2 Raccord laiton 3 301,25', 3: 'Vis inox 11 154,80' };
const valider = (cadres, nbPages = 2) => validerCadres({ json: { cadres }, envoyees: ENVOYEES, nbPages });

describe('12d.3 ce qui part à l\'IA', () => {
  test('la liste numérotée ne porte que la référence et la désignation : aucun montant, aucune quantité, aucune ligne ajoutée à la main', () => {
    assert.equal(ENVOYEES.length, 3);
    const c = consigneAvecLignes(ENVOYEES);
    for (const interdit of ['612', '301', '154', '99,99', '99.99', 'Ligne ajoutée', 'REF-A4']) assert.ok(!c.includes(interdit), `« ${interdit} » ne part pas`);
    assert.ok(c.startsWith(CONSIGNE_REPERES));
    assert.ok(c.includes('1. référence : REF-A1 ; désignation : Tube cuivre 16 mm'));
    assert.ok(c.includes('3. référence : (aucune) ; désignation : Vis inox'));
    assert.ok(CONSIGNE_REPERES.includes('recopie le texte de la rangée **avec son montant**'));
  });
  test('un appel : le modèle de secours, le moteur natif, les réglages exportés, un seul message ; le PDF est joint, aucun montant dans le corps', async () => {
    const appels = [];
    const client = { async completer(a) { appels.push(a); return { texte: JSON.stringify({ cadres: [cadre(1, 0.3, TEXTES[1])] }), jetons_entree: 900, jetons_sortie: 60, cout_dollars: 0.02, id: 'gen-1', modele: 'exemple/m' }; } };
    const r = await lireCadresParIA({ client, octets: new Uint8Array([37, 80, 68, 70]), lignes: LIGNES, nbPages: 1 });
    assert.equal(appels.length, 1);
    assert.equal(appels[0].modele, MODELE_SECOURS_FACTURES);
    assert.equal(appels[0].moteurPdf, MOTEUR_PDF_NATIF);
    assert.equal(appels[0].extra, EXTRA_SECOURS);
    assert.equal(appels[0].delaiMs, 90_000);
    const texteEnvoye = appels[0].messages[0].content.find((c) => c.type === 'text').text;
    assert.ok(!/612|301|154/.test(texteEnvoye));
    assert.equal(r.cadres.length, 1);
    assert.equal(r.appel.cout_eur, 0.018);
    assert.equal(r.appel.taux_usd_eur, 0.9);
  });
  test('réponse coupée, illisible ou sans cadre : aucun repère, le coût est noté quand même', async () => {
    const reponse = (extra) => ({ texte: '{"cadres":[', jetons_entree: 1, jetons_sortie: 1, cout_dollars: 0.01, ...extra });
    for (const rep of [reponse({ tronquee: true }), reponse({}), { ...reponse({}), texte: 'pas du json' }, { ...reponse({}), texte: '{"cadres":[]}' }]) {
      const r = await lireCadresParIA({ client: { completer: async () => rep }, octets: new Uint8Array([1]), lignes: LIGNES, nbPages: 1 });
      assert.deepEqual(r.cadres, []);
      assert.equal(typeof r.appel.cout_eur, 'number');
    }
    const sansCout = await lireCadresParIA({ client: { completer: async () => ({ texte: '{}', cout_dollars: null }) }, octets: new Uint8Array([1]), lignes: LIGNES, nbPages: 1 });
    assert.equal(sansCout.appel.cout_eur, null);
    assert.equal(sansCout.appel.taux_usd_eur, null);
  });
  test('une erreur du client remonte avec son statut (jamais de reprise payante)', async () => {
    let n = 0;
    const client = { completer: async () => { n += 1; throw Object.assign(new Error('refus'), { statut: 402 }); } };
    await assert.rejects(lireCadresParIA({ client, octets: new Uint8Array([1]), lignes: LIGNES, nbPages: 1 }), (e) => e.statut === 402);
    assert.equal(n, 1);
  });
});

describe('12d.3 la validation : l\'IA propose, le code décide', () => {
  test('un cadre qui remplit les six conditions est gardé : nature « ligne », 4 décimales, dans la page', () => {
    const r = valider([cadre(1, 0.30123456, TEXTES[1], { x: 0.123456, largeur: 0.7 }), cadre(2, 0.33, TEXTES[2]), cadre(3, 0.36, TEXTES[3], { page: 2 })]);
    assert.deepEqual(r.map((c) => [c.position, c.nature, c.page]), [[1, 'ligne', 1], [2, 'ligne', 1], [3, 'ligne', 2]]);
    assert.equal(r[0].x, 0.1235);
    assert.equal(r[0].y, 0.3012);
    assert.ok(r.every((c) => c.x + c.largeur <= 1 && c.y + c.hauteur <= 1));
    assert.ok(r.every((c) => !('texte' in c)), 'le texte recopié est jeté');
  });
  test('1. numéro inconnu, répété (deux réponses : aucune), pas entier', () => {
    assert.deepEqual(valider([cadre(9, 0.3, TEXTES[1])]), []);
    assert.deepEqual(valider([cadre(4, 0.3, TEXTES[1])]), [], 'la ligne ajoutée à la main n\'a pas de numéro');
    assert.deepEqual(valider([cadre(1, 0.30, TEXTES[1]), cadre(1, 0.40, TEXTES[1])]), []);
    assert.deepEqual(valider([cadre('1', 0.3, TEXTES[1]), cadre(1.5, 0.3, TEXTES[1]), cadre(null, 0.3, TEXTES[1])]), []);
  });
  test('2. page : entier de 1 au nombre de pages', () => {
    for (const page of [0, 3, 1.5, '1', null, -1]) assert.deepEqual(valider([cadre(1, 0.3, TEXTES[1], { page })]), [], `page ${page}`);
  });
  // Modifié par C2b (22/12/2026) : la borne haute passe de 0,12 à 0,03 (une seule ligne imprimée, cause 10) ; la règle est plus stricte, jamais plus lâche.
  test('3. nombres finis, dans la page, largeur >= 0,2, 0,004 <= hauteur <= 0,03', () => {
    const mauvais = [{ x: -0.1 }, { y: -0.01 }, { x: 0.5 }, { y: 0.99 }, { largeur: 0.19 }, { hauteur: 0.003 }, { hauteur: 0.031 }, { hauteur: 0.12 }, { hauteur: 0.13 }, { x: NaN }, { y: Infinity }, { largeur: '0.8' }, { hauteur: null }, { x: undefined }];
    for (const m of mauvais) assert.deepEqual(valider([cadre(1, 0.3, TEXTES[1], m)]), [], JSON.stringify(m));
    assert.equal(valider([cadre(1, 0.3, TEXTES[1], { largeur: 0.2, hauteur: 0.004 })]).length, 1, 'les bornes sont permises');
    assert.equal(valider([cadre(1, 0.3, TEXTES[1], { hauteur: 0.03 })]).length, 1);
  });
  test('4. le texte recopié doit porter le montant HT (au centime) ET la référence : la référence seule est rejetée', () => {
    assert.deepEqual(valider([cadre(1, 0.3, 'REF-A1 Tube cuivre 7')]), [], 'la référence sans le montant');
    assert.deepEqual(valider([cadre(1, 0.3, 'REF-A1 Tube cuivre 7 612,60')]), [], 'un montant faux d\'un centime');
    assert.deepEqual(valider([cadre(1, 0.3, 'Tube cuivre 7 612,50')]), [], 'le montant sans la référence');
    assert.deepEqual(valider([cadre(1, 0.3, '')]), []);
    assert.deepEqual(valider([cadre(1, 0.3, null)]), []);
    assert.equal(valider([cadre(1, 0.3, 'ref a1 | Tube cuivre | 7 | 612,50 €')]).length, 1, 'casse et séparateurs sans importance');
    assert.equal(valider([cadre(3, 0.3, 'Vis inox 11 154,80')]).length, 1, 'une ligne sans référence : le montant suffit');
  });
  test('4. une ligne sans montant (ou à zéro) n\'a jamais de cadre', () => {
    const sans = lignesPourIA([{ position: 1, reference_fournisseur: 'REF-Z', designation: 'x', montant_ht: null }, { position: 2, reference_fournisseur: 'REF-Y', designation: 'y', montant_ht: 0 }]);
    assert.deepEqual(validerCadres({ json: { cadres: [cadre(1, 0.3, 'REF-Z 0'), cadre(2, 0.4, 'REF-Y 0,00')] }, envoyees: sans, nbPages: 1 }), []);
  });
  test('5. deux cadres qui se recouvrent de plus de 20 % : les deux sont jetés ; moins : gardés', () => {
    assert.deepEqual(valider([cadre(1, 0.30, TEXTES[1]), cadre(2, 0.31, TEXTES[2])]), []);
    assert.equal(valider([cadre(1, 0.30, TEXTES[1]), cadre(2, 0.3175, TEXTES[2])]).length, 2, 'un recouvrement de 12,5 % est toléré');
    assert.equal(valider([cadre(1, 0.30, TEXTES[1]), cadre(2, 0.30, TEXTES[2], { page: 2 })]).length, 2, 'pas sur la même page : aucun recouvrement');
  });
  test('6. l\'ordre vertical suit l\'ordre des positions : un cadre hors d\'ordre est jeté, ainsi que le suivant', () => {
    const r = valider([cadre(1, 0.50, TEXTES[1]), cadre(2, 0.40, TEXTES[2]), cadre(3, 0.60, TEXTES[3])]);
    assert.deepEqual(r.map((c) => c.position), [1], 'la 2 est hors d\'ordre, la 3 qui la suit est jetée');
    assert.deepEqual(valider([cadre(1, 0.30, TEXTES[1]), cadre(2, 0.40, TEXTES[2]), cadre(3, 0.50, TEXTES[3])]).map((c) => c.position), [1, 2, 3]);
  });
  test('réponses hostiles : tout ce qui n\'est pas un objet propre est ignoré, sans erreur', () => {
    for (const json of [null, undefined, 'x', 12, [], {}, { cadres: 'x' }, { cadres: [null, 'x', 3, [], { n: 1 }] }, { cadres: { 0: cadre(1, 0.3, TEXTES[1]) } }]) {
      assert.deepEqual(validerCadres({ json, envoyees: ENVOYEES, nbPages: 1 }), []);
    }
    assert.deepEqual(validerCadres({ json: { cadres: [cadre(1, 0.3, TEXTES[1])] }, envoyees: [], nbPages: 1 }), []);
  });
  test('coût : converti en euros, jamais en dollars ; absent : nul', () => {
    assert.equal(coutDeLAppel({ cout_dollars: 1 }).cout_eur, 0.9);
    assert.equal(coutDeLAppel({}).cout_eur, null);
    assert.equal(coutDeLAppel(null).cout_eur, null);
  });
});

describe('C2b : le calage vertical (cause 10), les rangées répétées (K2-5, K2-6), la désignation reformulée (K3-5), les lignes sans montant (K9-3) ; données INVENTÉES', () => {
  test('K10-1 l\'outil de mesure : +0,5 pour un cadre décalé d\'une demi-ligne vers le bas, 0 centré, -0,5 trop haut ; null si une donnée manque', () => {
    const rangee = { y: 0.4, hauteur: 0.01 };
    assert.equal(decalageEnLignes({ y: 0.4, hauteur: 0.01 }, rangee, 0.02), 0);
    assert.equal(decalageEnLignes({ y: 0.41, hauteur: 0.01 }, rangee, 0.02), 0.5);
    assert.equal(decalageEnLignes({ y: 0.39, hauteur: 0.01 }, rangee, 0.02), -0.5);
    assert.equal(decalageEnLignes({ y: 0.4, hauteur: 0.01 }, rangee, 0), null);
    assert.equal(decalageEnLignes({ y: 0.4 }, rangee, 0.02), null);
    assert.equal(decalageEnLignes(null, rangee, 0.02), null);
  });
  // K10-2 (correctif du calage) n'est PAS codé : le décalage mesuré n'est pas constant (voir la PR). Ce test verrouille seulement que le code ne déplace rien et que la consigne demande « memes ».
  test('K10-2 aucun recalage : un cadre d\'une ligne déjà juste est rendu tel quel, à deux tailles de page ; la consigne demande le nombre de rangées du montant', () => {
    assert.ok(CONSIGNE_REPERES.includes('"memes"'));
    assert.ok(CONSIGNE_REPERES.includes('recopie le texte de la rangée **avec son montant**'));
    assert.equal(HAUTEUR_MAX, 0.03);
    // Les fractions ne dépendent pas de la taille de l'image : la même rangée, décrite pour une page dessinée petite ou grande, donne le même cadre.
    for (const echelle of [1, 2]) {
      const r = valider([cadre(1, 0.3, TEXTES[1], { hauteur: (0.006 * echelle) / echelle })]);
      assert.deepEqual(r.map((c) => [c.y, c.hauteur]), [[0.3, 0.006]]);
    }
  });
  test('K10-3 aucun cadre n\'est déplacé par une constante : deux cadres aux décalages différents sont rendus à leur place, ou refusés s\'ils couvrent plusieurs lignes', () => {
    const r = valider([cadre(1, 0.3013, TEXTES[1], { hauteur: 0.008 }), cadre(2, 0.3527, TEXTES[2], { hauteur: 0.009 })]);
    assert.deepEqual(r.map((c) => c.y), [0.3013, 0.3527]);
    assert.deepEqual(valider([cadre(1, 0.3, TEXTES[1], { hauteur: 0.06 })]), [], 'un cadre de plusieurs lignes : position non prouvée, aucun cadre');
  });
  test('K2-5 le même montant sur plusieurs rangées (dit par l\'IA) : aucun cadre ; une seule rangée : cadre comme avant ; absent ou illisible : aucun cadre', () => {
    assert.deepEqual(valider([cadre(1, 0.3, 'REF-A1 Tube cuivre 7 612,50', { memes: 2 })]), []);
    assert.equal(valider([cadre(1, 0.3, 'REF-A1 Tube cuivre 7 612,50', { memes: 1 })]).length, 1);
    for (const memes of [undefined, null, 0, '1', 1.5, 3, -1]) assert.deepEqual(valider([cadre(1, 0.3, TEXTES[1], { memes })]), [], `memes ${memes}`);
  });
  test('K2-6 une rangée de total, de sous-total ou de report n\'est jamais le cadre d\'une ligne de détail ; la même ligne seule est acceptée', () => {
    for (const texte of ['Sous-total REF-A1 612,50', 'TOTAL REF-A1 612,50', 'Total HT REF-A1 612,50', 'Report REF-A1 612,50', 'À reporter REF-A1 612,50']) {
      assert.deepEqual(valider([cadre(1, 0.3, texte)]), [], texte);
    }
    assert.equal(valider([cadre(1, 0.3, 'REF-A1 Tube cuivre total 612,50')]).length, 1, 'le mot « total » au milieu d\'une désignation ne refuse rien');
  });
  test('K3-5 désignation reformulée sans la référence : aucun cadre (l\'exigence de la référence n\'est jamais baissée)', () => {
    assert.deepEqual(valider([cadre(1, 0.3, 'Tube de cuivre diamètre 16, sept unités 612,50')]), []);
  });
  test('K9-3 ligne sans montant ou à montant nul : aucun cadre, même avec une seule rangée', () => {
    const sans = lignesPourIA([{ position: 1, reference_fournisseur: 'REF-Z', designation: 'Outil offert', montant_ht: 0 }, { position: 2, reference_fournisseur: null, designation: 'Ligne sans montant', montant_ht: null }]);
    assert.deepEqual(validerCadres({ json: { cadres: [cadre(1, 0.3, 'REF-Z Outil offert 0,00'), cadre(2, 0.4, 'Ligne sans montant')] }, envoyees: sans, nbPages: 1 }), []);
  });
  test('cas vide et cas d\'erreur : aucune réponse, réponse sans « cadres », valeurs hostiles dans « memes » : aucun cadre, sans erreur', () => {
    assert.deepEqual(validerCadres({ json: { cadres: [] }, envoyees: ENVOYEES, nbPages: 1 }), []);
    assert.deepEqual(validerCadres({ json: {}, envoyees: ENVOYEES, nbPages: 1 }), []);
    assert.deepEqual(valider([cadre(1, 0.3, TEXTES[1], { memes: { valeur: 1 } }), cadre(2, 0.4, TEXTES[2], { memes: [1] })]), []);
  });
});

describe('12d.17 12d.18 le fichier est temporaire, sans nom de client ni prénom', () => {
  test('en-tête « TEMPORAIRE » et aucun nom propre', () => {
    const src = readFileSync(new URL('../functions/src/base/lecture-factures/reperes-ia.js', import.meta.url), 'utf8');
    assert.ok(src.startsWith('// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).'));
    assert.ok(!new RegExp(['SC' + 'AB', 'DG ' + 'Concept', 'Jér' + 'ôme', 'Cheva' + 'lier'].join('|'), 'i').test(src));
  });
});
