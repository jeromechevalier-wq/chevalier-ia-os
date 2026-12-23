// Ce que le papier montre à côté du tableau (23/12/2026) : déjà facturé, taxes de bas de page, « dont écotaxe », hors du total HT, montant mal lu, numéro de client, titre, chantier en tête.
// Tout est INVENTÉ (noms, numéros, montants). Ces tests gardent de casser ; la qualité se juge sur de vraies factures, hors du dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, defautsLecture, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';
import { chantierEntete, completerParLePapier, montantParProduit, horsTotalHt, numeroDansLeTexte, titreNonFacture } from '../functions/src/base/lecture-factures/completer-papier.js';
import { DELAIS_IA_ECRAN, ANNUAIRE_ECRAN } from '../functions/src/base/lecture-courrier.js';
import { jsonDeReponse } from '../functions/src/base/lecture-factures/client-ia.js';
import * as ecran from '../js/modules/achatsfactures/logique.js';
import { controlerFacture, controleTotaux, controleLignes, constatDe } from '../js/modules/achatsfactures/controles.js';
import { IDENT } from './_donnees-achatsfactures.js';

const L = (designation, total_ht, o = {}) => ({ designation, quantite: null, prix_unitaire_ht: null, total_ht, taux_tva: 20, ...o });
const BASE = { fournisseur: 'Exemple Matériaux', numero: 'F-1001', date: '2026-03-02', total_ht: 1000, total_tva: 200, total_ttc: 1200, siren: null, lignes: [L('Article', 1000)] };
const json = (o) => ({ ...BASE, ...o });
const montants = (f) => f.lignes.map((l) => l.montant_ht);
const faux = (...reponses) => { const vus = []; return { vus, completer: async (d) => { vus.push(d); const r = reponses[Math.min(vus.length, reponses.length) - 1]; if (r instanceof Error) throw r; return { texte: JSON.stringify(r), cout_dollars: 0 }; } }; };
const TEXTE = 'Facture F-1001 Exemple Materiaux client 4444 total 1200 EUR chantier Villa Imaginaire';
const lire = (client, o = {}, texte = TEXTE) => lireFacture({ fichier: { nom: 'f.pdf', octets: new Uint8Array(pdf({ texte })) }, client, ...o });

describe('PA. Ce que le papier montre à côté du tableau', () => {
  test('PA-1 « déjà facturé » : retiré par une ligne en moins, avec son libellé, seulement si la somme fait alors le total HT', () => {
    const deja_facture = [{ designation: 'Cumul précédent', total_ht: 3000 }];
    const f = mettreEnForme(json({ lignes: [L('Avancement', 4000)], deja_facture }));
    assert.deepEqual(montants(f), [4000, -3000]);
    assert.deepEqual([f.lignes[1].designation, f.lignes[1].quantite, f.lignes[1].prix_unitaire_ht], ['Cumul précédent', null, null]);
    assert.deepEqual(f.scan.extraction.lignes_a_cote, [{ designation: 'Cumul précédent', montant_ht: -3000 }]);
    assert.deepEqual(montants(mettreEnForme(json({ deja_facture }))), [1000], 'les lignes sont déjà justes : rien');
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Avancement', 4000.01)], deja_facture }))), [4000.01], 'un centime d\'écart : rien');
    assert.deepEqual(montants(mettreEnForme(json({ total_ht: -1000, total_tva: -200, total_ttc: -1200, lignes: [L('Avancement', 4000)], deja_facture }))), [4000], 'jamais un avoir');
  });

  test('PA-2 taxes de bas de page : celles qui manquent, au centime ; une taxe déjà dans les lignes n\'est pas ajoutée deux fois', () => {
    const taxes_pied = [{ designation: 'Montant taxe affectée', total_ht: 5.5 }, { designation: 'Montant Eco-Participation', total_ht: 30 }];
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Article', 964.5)], taxes_pied }))), [964.5, 5.5, 30]);
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Article', 970), L('Taxe', 5.5)], total_ht: 1005.5, taxes_pied }))), [970, 5.5, 30]);
    assert.deepEqual(montants(mettreEnForme(json({ taxes_pied }))), [1000]);
    assert.equal(completerParLePapier({ lignes: [{ montant_ht: 90 }], ht: 100, plus: [{ montant_ht: 10 }, { montant_ht: 4 }, { montant_ht: 6 }] }).ajoutees.length, 1, 'le plus petit changement');
    assert.equal(completerParLePapier({ lignes: [{ montant_ht: 90 }], ht: 100, plus: [{ montant_ht: 3 }, { montant_ht: 7 }, { montant_ht: 4 }, { montant_ht: 6 }] }), null, 'deux explications différentes : on ne choisit pas');
  });

  test('PA-3 « dont écotaxe » : retirée si les lignes sont alors justes (HT ou facture en TTC) ; sinon gardée', () => {
    const dont = L('dont écotaxe (10 x 0,20)', 2);
    const f = mettreEnForme(json({ lignes: [L('Article', 1000), dont] }));
    assert.deepEqual([montants(f), f.scan.extraction.taxes_comprises], [[1000], [{ designation: 'dont écotaxe (10 x 0,20)', montant_ht: 2 }]]);
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Article', 1200), { ...L('Ecotaxe', 2), deja_comprise: true }] }))), [1200], 'facture imprimée en TTC');
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Article', 998), dont] }))), [998, 2], 'la taxe s\'ajoute vraiment');
    assert.deepEqual(montants(mettreEnForme(json({ lignes: [L('Article', 1000), L('Ecotaxe', 2)] }))), [1000, 2], 'rien ne dit « dont »');
  });

  test('PA-3b facture de situation : « 65 % × 1 000 € » fait 650 €, au moteur et à l\'écran ; sans « % », ou avec un autre montant, le contrôle parle toujours', () => {
    const l = (o = {}) => ({ quantite: 65, unite: '%', prix_unitaire_ht: 1000, montant_ht: 650, ...o });
    for (const juste of [l(), l({ quantite: 0.65 })]) assert.deepEqual([montantParProduit(juste), ecran.produitDifferent(juste)], [null, null]);
    for (const faux of [l({ unite: 'U' }), l({ montant_ht: 700 })]) assert.ok(montantParProduit(faux) !== null && ecran.produitDifferent(faux) !== null, JSON.stringify(faux));
  });

  test('PA-4 taxe ou débours hors du total HT : comptes justes, au moteur et à l\'écran ; un total HT mal lu reste une anomalie', () => {
    const debours = [L('Prestation', 1000), L('Débours', 50, { taux_tva: 0 })];
    const f = mettreEnForme(json({ total_ttc: 1250, lignes: debours, siren: '732829320' }));
    assert.deepEqual(defautsLecture(f).filter((d) => ['comptes', 'lignes'].includes(d)), []);
    const g = mettreEnForme(json({ total_ttc: 1250, taxes_pied: [{ designation: 'Taxe professionnelle', total_ht: 50 }] }));
    assert.deepEqual([montants(g), g.scan.extraction.hors_total_ht], [[1000], { montant: 50, designation: 'Taxe professionnelle' }]);
    assert.ok(!defautsLecture(g).includes('comptes'));
    const t = { montant_ht: 1000, montant_tva: 200, montant_ttc: 1250 };
    assert.equal(controleTotaux(t, false, f.lignes).etat, 'ok');
    assert.equal(controleTotaux({ ...t, hors_total_ht: g.scan.extraction.hors_total_ht }).etat, 'ok');
    assert.equal(controleTotaux({ ...t, montant_ttc: 1251, hors_total_ht: g.scan.extraction.hors_total_ht }).etat, 'anomalie');
    assert.equal(controleTotaux(t, false, [{ montant_ht: 1000 }, { designation: 'Sable', montant_ht: 50, taux_tva: 20 }]).etat, 'anomalie', 'une ligne ordinaire ne prouve rien');
    assert.equal(controleTotaux(t).etat, 'anomalie');
    const fiche = (lignes) => controleLignes({ type_document: 'facture', lignes_etat: 'somme_ecart', montant_ht: 1000, montant_tva: 200, montant_ttc: 1250, lignes_somme_ht: 1050, extraction: { avertissements: [] } }, lignes);
    assert.equal(fiche(f.lignes).etat, 'ok');
    assert.notEqual(fiche([{ montant_ht: 1000 }, { designation: 'Sable', montant_ht: 50, taux_tva: 20 }]).etat, 'ok');
    // Relecture du 23/12 : un sous-total lu comme total HT (la TVA imprimée porte sur HT + X) n'est jamais vert, ni par une ligne, ni par une case du bas de page.
    const sousTotal = { montant_ht: 1000, montant_tva: 210, montant_ttc: 1260 };
    assert.equal(controleTotaux(sousTotal, false, [{ montant_ht: 1000 }, { designation: 'Eco-contribution', montant_ht: 50, taux_tva: 20 }]).etat, 'anomalie');
    assert.equal(horsTotalHt({ ht: 1000, tva: 210, ttc: 1260 }, [{ montant_ht: 1000 }, { designation: 'Débours', montant_ht: 50, taux_tva: 0 }]), null);
    const h = mettreEnForme(json({ total_tva: 210, total_ttc: 1260, taxes_pied: [{ designation: 'Eco-contribution', total_ht: 50 }] }));
    assert.deepEqual([h.scan.extraction.hors_total_ht, defautsLecture(h).includes('comptes')], [undefined, true]);
  });

  test('PA-4b le moteur et l\'écran jugent « hors du total HT » avec le même texte de fonction', () => {
    assert.equal(ecran.horsTotalHt.toString(), horsTotalHt.toString());
  });

  test('PA-5 montant mal lu : refait par quantité × prix si la somme fait alors le total HT, valeur lue gardée ; sinon rien, et l\'écran nomme la ligne', () => {
    const lignes = [L('Gravier', 580, { quantite: 6, prix_unitaire_ht: 130 }), L('Transport', 220)];
    const f = mettreEnForme(json({ lignes }));
    assert.deepEqual([montants(f), f.scan.extraction.montants_recalcules], [[780, 220], [{ position: 1, lu: 580, montant: 780 }]]);
    assert.deepEqual(montants(mettreEnForme(json({ total_ht: 990, lignes }))), [580, 220]);
    const c = controleLignes({ type_document: 'facture', lignes_etat: 'somme_ecart', montant_ht: 990, montant_tva: 198, montant_ttc: 1188, lignes_somme_ht: 800, extraction: { avertissements: [] } },
      [{ position: 1, quantite: 6, prix_unitaire_ht: 130, montant_ht: 580 }, { position: 2, montant_ht: 220 }]);
    assert.match(c.phrase, /Regarde d’abord la ligne 1 : quantité × prix n’y donne pas le montant\./);
    assert.equal(constatDe(c).constat, constatDe({ ...c, phrase: c.phrase.replace(/ ; quantité.*$/, '') }).constat, 'un point déjà acquitté le reste : les lignes nommées ne sont pas dans le constat');
    assert.doesNotMatch(constatDe(c).constat, /quantité × prix/);
  });

  test('PA-6 numéro = numéro de client : un appel court le relit ; l\'ancien reste noté ; sans réponse sûre, plus de numéro', async () => {
    const lu = json({ numero: '4444', numero_client: '4444', siren: '732829320' });
    const dejaPorte = async () => false;
    const a = faux(lu, { numero: 'F-1001', numero_client: '4444' });
    const r = await lire(a, { numeroDejaPorte: dejaPorte });
    assert.deepEqual([a.vus.length, r.scan.numero, r.scan.extraction.numero, r.scan.extraction.numero_ecarte, r.appels.at(-1).etape], [2, 'F-1001', 'F-1001', '4444', 'numero_secours']);
    assert.ok(r.avertissements.includes('numero_relu'));
    const invente = await lire(faux(lu, { numero: 'ZZ-9', numero_client: '4444' }), { numeroDejaPorte: dejaPorte });
    assert.equal(invente.scan.numero, null, 'un numéro absent du texte n\'est jamais gardé');
    const panne = await lire(faux(lu, new Error('panne')), { numeroDejaPorte: dejaPorte });
    assert.deepEqual([panne.ok, panne.scan.numero], [true, '4444']);
    const confirme = await lire(faux(json({ numero_client: 'F-1001', siren: '732829320' }), { numero: 'F-1001', numero_client: '4444' }), { numeroDejaPorte: dejaPorte });
    assert.deepEqual([confirme.scan.numero, confirme.scan.extraction.numero_client], ['F-1001', '4444'], 'c\'est le numéro de client qui était mal lu');
    const relecture = faux(lu);
    const b = await lire(relecture);
    assert.deepEqual([relecture.vus.length, b.scan.numero, b.avertissements.includes('numero_a_verifier')], [1, '4444', true], 'sans l\'option : aucun appel de plus');
    const tard = faux(lu);
    const t = await lire(tard, { numeroDejaPorte: dejaPorte, delais: { numeroAvant: -1 } });
    assert.deepEqual([tard.vus.length, t.scan.numero, t.avertissements.includes('numero_a_verifier')], [1, '4444', true], 'lecture déjà trop longue (écran) : aucun appel de plus');
    assert.ok(DELAIS_IA_ECRAN.numeroAvant + DELAIS_IA_ECRAN.numero + 3_000 + ANNUAIRE_ECRAN.delaiMs <= 115_000);
  });

  test('PA-7 numéro déjà porté par une autre facture : relu ; gardé et signalé si rien de mieux ; aucun appel quand rien n\'est suspect', async () => {
    const lu = json({ numero: '4444', siren: '732829320' });
    const porte = async (s) => s.numero === '4444';
    assert.equal((await lire(faux(lu, { numero: 'F-1001', numero_client: null }), { numeroDejaPorte: porte })).scan.numero, 'F-1001');
    const echange = await lire(faux({ ...lu, numero_client: 'F-1001' }, { numero: 'F-1001', numero_client: '4444' }), { numeroDejaPorte: porte });
    assert.deepEqual([echange.scan.numero, echange.scan.extraction.numero_client], ['F-1001', '4444'], 'les deux numéros étaient échangés');
    const reste = await lire(faux(lu, { numero: '4444', numero_client: null }), { numeroDejaPorte: porte });
    assert.deepEqual([reste.scan.numero, reste.avertissements.includes('numero_a_verifier')], ['4444', true]);
    const sain = faux(json({ siren: '732829320' }));
    await lire(sain, { numeroDejaPorte: porte });
    assert.equal(sain.vus.length, 1);
    assert.deepEqual([numeroDansLeTexte('F-1001', 'n° F 1001 du'), numeroDansLeTexte('1001', 'n° 21001')], [true, false]);
  });

  test('PA-8 titre d\'un papier qui n\'est pas une facture : un seul contrôle, gris ; jamais une vraie facture', () => {
    for (const t of ['Devis', 'DEVIS N° D-12', 'PROFORMA', 'Facture proforma n° 3', 'Commande client', 'Bon de livraison', 'Accusé de réception de commande', 'Confirmation de commande']) assert.equal(titreNonFacture(t), true, t);
    for (const t of ['Facture', 'FACTURE N° 12', 'Facture sur devis n° 3', 'Facture bon de livraison 12', 'Avoir', 'Relevé', 'Devis facturé', '', null]) assert.equal(titreNonFacture(t), false, String(t));
    assert.equal(titreNonFacture('Devis', [['Devis | n° 3', 'Facture n° 12']]), false, 'le texte porte aussi un titre de facture');
    assert.equal(titreNonFacture('Devis', [['Exemple']]), false, 'le titre n\'est pas dans le texte');
    const f = { id: 'd1', statut: 'a_valider', type_document: 'facture', lignes_etat: 'lues', lignes_somme_ht: 1000, numero: 'D-12', date_facture: '2026-03-02', fournisseur: 'Exemple', montant_ht: 1000, montant_tva: 200, montant_ttc: 1200, extraction: { titre_document: 'Devis', avertissements: ['titre_non_facture'] } };
    const c = controlerFacture(f, [], [], IDENT);
    assert.deepEqual([c.length, c[0].etat, c[0].nonFacture], [1, 'indisponible', true]);
    assert.match(c[0].bulle, /« Devis »/);
    assert.ok(controlerFacture({ ...f, extraction: { ...f.extraction, avertissements: [] } }, [], [], IDENT).length > 1);
  });

  test('PA-9 chantier en tête : un seul nom sûr, rangé sous la clé déjà connue ; rien au moindre doute', async () => {
    assert.deepEqual(chantierEntete({ chantiers_entete: ['Villa  Imaginaire', 'VILLA IMAGINAIRE'] }), { adresse_travaux: 'Villa Imaginaire' });
    for (const x of [null, [], ['Villa A', 'Villa B'], ['12345'], [{ nom: 'x' }], 'Villa']) assert.deepEqual(chantierEntete({ chantiers_entete: x }), {}, JSON.stringify(x));
    assert.deepEqual(chantierEntete({ chantiers_entete: ['Client Exemple'] }, { destinataire: 'CLIENT EXEMPLE' }), {});
    assert.deepEqual(chantierEntete({ chantiers_entete: ['Villa Absente'] }, { texte: TEXTE }), {});
    const r = await lire(faux(json({ siren: '732829320', chantiers_entete: ['Villa Imaginaire'] })));
    assert.equal(r.scan.extraction.adresse_travaux, 'Villa Imaginaire');
  });

  test('PA-10 la consigne commune demande chaque clé ; une virgule de trop dans la réponse ne fait plus échouer la lecture', () => {
    for (const c of ['numero_client', 'titre_document', 'deja_facture', 'taxes_pied', 'deja_comprise', 'chantiers_entete']) assert.ok(CONSIGNE_LECTURE.includes(`"${c}"`), c);
    assert.deepEqual(jsonDeReponse('{"a":[{"b":"x,]"},],}'), { a: [{ b: 'x,]' }] });
    assert.equal(jsonDeReponse('{"a":[1,,2]}'), null);
  });

  test('PA-11 l\'appel sur le numéro est réservé à l\'arrivée d\'une facture', () => {
    const code = readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8');
    assert.equal(code.split('numeroDejaPorte: numeroDejaPorte(config, scan.facture_id)').length, 2);
  });
});
