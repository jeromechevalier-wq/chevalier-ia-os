// Règle propre à un fournisseur de gros œuvre (factures de situation de travaux, code spécifique voulu par le propriétaire le 22/12/2026) : consigne pour l'IA, relecture d'un scan reconnu
// par son SIREN lu, clés et avertissements déclarés par la règle, cadres jaunes des postes du PDF texte. Aucun appel réseau ; tout est INVENTÉ (postes, adresses, numéros, montants à 100 €).
// Le SIREN n'est jamais écrit ici : il est pris dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
// Pour A2 à A8, deux sortes de tests : (a) la phrase voulue est dans `consigneAvec(regle)` ; (b) `mettreEnForme` d'une réponse inventée conforme garde les valeurs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, consigneAvec, lectureDeclaree, regleDuScanLu, RELECTURE_SCAN_MIN_MS } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleLignes, PHRASE_ANNULEE_REMPLACEE, PHRASE_RELECTURE_NON_RETENUE, PHRASE_RELECTURE_AUTRE_NUMERO, MENTION_RELECTURE_IMPOSSIBLE } from '../js/modules/achatsfactures/controles.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'armafer');
const SIREN = REGLE.sirens[0];
const ESPACES = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} 00018`;
const ESPACE = { siren: '999999999', noms: ['Client Exemple'] };
const CONSIGNE = consigneAvec(REGLE);

/** Un client d'IA inventé : rend les réponses dans l'ordre ; un appel de plus fait échouer le test. Une réponse `Error` est levée. */
const faux = (...reponses) => {
  const vus = [];
  return {
    vus,
    completer: async (d) => {
      const r = reponses[vus.push(d) - 1];
      assert.ok(r !== undefined, 'appel IA de trop');
      if (r instanceof Error) throw r;
      return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: null, modele: d.modele };
    },
  };
};
const texteEnvoye = (d) => d.messages[0].content.find((x) => x.type === 'text')?.text ?? '';

// Une lecture inventée conforme : trois postes à 100 €, 100 € et 300 €, autoliquidation (TVA 0).
const LU = (plus = {}) => ({
  fournisseur: 'Exemple Gros Oeuvre', siret: `${SIREN}00018`, siren: SIREN, numero: 'FA00000999', date: '2026-06-01', echeance: '2026-07-01',
  total_ht: 500, total_tva: 0, total_ttc: 500, destinataire: { nom: 'Client Exemple', siren: '999999999' },
  lignes: [
    { designation: 'Mur essai', quantite: 10, unite: 'm²', prix_unitaire_ht: 10, total_ht: 100, taux_tva: 0 },
    { designation: 'Dallage essai', quantite: 10, unite: 'm²', prix_unitaire_ht: 10, total_ht: 100, taux_tva: 0 },
    { designation: 'Poteau essai', quantite: 0.3, unite: 'm3', prix_unitaire_ht: 1000, total_ht: 300, taux_tva: 0 },
  ],
  ...plus,
});
const AUTRE = (plus = {}) => LU({ fournisseur: 'Autre Exemple', siret: '12345678900011', siren: '123456789', ...plus });

const scan = (client, options = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client, espace: ESPACE, ...options });

// La mise en page « maison » en texte (inventée, même FORME que les vraies factures ; sans le signe euro, que la police du PDF d'essai n'écrit pas) : titres de section, blocs de 3 ou 4 rangées, montants coupés en morceaux, « Sub total » par page.
const PAGE1 = [
  'EXEMPLE GROS OEUVRE | Facture',
  '1 rue Inventee',
  'CLIENT EXEMPLE',
  'Adresse | travaux | : | 1 chemin Imaginaire, 00000 Villessai',
  'Numéro | Date | Date d\'échéance | Mode de règlement',
  'FA00000999 | 01/06/2026 | 01/07/2026 | Virement',
  'Description | Avancement | Montant HT | TVA',
  'Infrastructures',
  'Mur essai',
  'T= 10,00m² | /10,00 | = 100,00',
  'Avancement | 100 | % = | 10,00 | m² | 100 | % | 100,00 | 00,00',
  'Dallage essai',
  'T= 20,00m² | / | 10,00 | = | 200,00 | ',
  'Facture mai 50 | % = 10,00m²',
  'Avancement | 100 | % = | 10,00 | m² | 100% | 1 | 00,00 | 00,00',
  'Sub total | 200,00 | 00,00',
  `EURL essai | - | N° Siret ${ESPACES} | - | RCS essai`,
];
const PAGE2 = [
  'Superstructures',
  'RDC',
  'Poteau essai',
  'T= | 1 | . | 00 | m3 | / | 1 | 000,00 |  | = | 1 | 000,00 | ',
  'Avancement 30% = 0,30m3 | 30% | 300 | ,00 | 00,00',
  'Sub total | 300,00 | 00,00',
  'T.V.A Autoliquidation article 283 du code général des impôts',
  'Total HT | 500,00 | ',
  'Total TVA | 000.00 | ',
  'Total HT | 500,00 | ',
  'Net à payer | 500,00 | ',
  `EURL essai | - | N° Siret ${ESPACES} | - | RCS essai`,
];
const MAISON = [PAGE1, PAGE2];

describe('A1. Reconnaissance par le SIREN seulement', () => {
  test('A1.1 SIREN lu, écrit avec espaces (SIRET) ou collé : reconnu ; jamais par le nom ni par l\'en-tête', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'armafer');
    assert.equal(regleDuFournisseur({ texte: `N° Siret ${ESPACES}` })?.id, 'armafer');
    assert.equal(regleDuFournisseur({ texte: `SIRET ${SIREN}00018` })?.id, 'armafer');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: 'Armafer Construction' }), null);
    assert.equal(regleDuFournisseur({ texte: 'ARMAFER Construction | Facture' }), null);
  });
  test('A1.2 SIREN collé à « FR 92 » (n° de TVA) : pas une reconnaissance ; un autre fournisseur ne devient jamais celui-ci', () => {
    assert.equal(regleDuFournisseur({ texte: `TVA FR 92${SIREN}` }), null);
    assert.notEqual(regleDuFournisseur({ siren: '123456789' })?.id, 'armafer');
  });
});

describe('A2. Type et numéro', () => {
  test('A2.1 (a) la consigne dit où lire le numéro et comment lire un avoir', () => {
    assert.match(CONSIGNE, /case « Numéro » du tableau/);
    assert.match(CONSIGNE, /Un avoir \(titre « AVOIR » ou « Avoir », numéro qui commence par « AV »\) : totaux et montants des lignes NÉGATIFS/);
  });
  test('A2.2 (b) facture « FA… » et « F-AAAA-MM-n » : facture ; avoir en négatif : avoir ; date et échéance lues', () => {
    const f = mettreEnForme(LU(), { espace: ESPACE });
    assert.deepEqual([f.scan.type_document, f.scan.numero, f.scan.date_facture, f.scan.extraction.echeance], ['facture', 'FA00000999', '2026-06-01', '2026-07-01']);
    assert.equal(mettreEnForme(LU({ numero: 'F-2026-09-1' }), { espace: ESPACE }).scan.type_document, 'facture');
    const avoir = mettreEnForme(LU({ numero: 'AV00000001', total_ht: -100, total_ttc: -100, lignes: [{ designation: 'Mur essai', total_ht: -100, taux_tva: 0 }] }), { espace: ESPACE });
    assert.deepEqual([avoir.scan.type_document, avoir.scan.montant_ht, avoir.lignes[0].montant_ht], ['avoir', 100, -100]);
  });
});

describe('A3. Totaux : la case du bas, jamais « Sub total »', () => {
  test('A3.1 (a) la consigne : total dans la case du bas ; « Sub total » ni ligne ni total ; case absente : un seul Sub total = le total, plusieurs = null', () => {
    assert.match(CONSIGNE, /« Sub total » est le total de ce qui est au-dessus de lui \(une page ou une section\) : jamais une ligne, jamais le total de la facture/);
    assert.match(CONSIGNE, /"total_ht" = « Total HT », "total_tva" = « Total TVA », "total_ttc" = « Net à payer » ou « Total TTC »/);
    assert.match(CONSIGNE, /un seul « Sub total » sur toute la facture est le total HT ; s'il y en a plusieurs, mets "total_ht" à null \(n'additionne rien\)/);
  });
  test('A3.2 (b) trois jeux inventés (une page, deux pages, une section au milieu) : le total de la case est gardé tel quel ; total null reste null', () => {
    for (const total of [100, 500, 700]) assert.equal(mettreEnForme(LU({ total_ht: total, total_ttc: total }), { espace: ESPACE }).scan.montant_ht, total);
    assert.equal(mettreEnForme(LU({ total_ht: null }), { espace: ESPACE }).scan.montant_ht, null);
  });
});

describe('A4. Lignes : un poste = une ligne, montant restant', () => {
  test('A4.1 (a) la consigne : quantité de « Avancement », prix du « T= », montant de la colonne Montant HT (le restant), jamais le total du poste', () => {
    assert.match(CONSIGNE, /"quantite" = la quantité de la rangée « Avancement N % = <quantité> »/);
    assert.match(CONSIGNE, /"prix_unitaire_ht" = le prix de la rangée « T= <quantité> \/ <prix> = <total> »/);
    assert.match(CONSIGNE, /"total_ht" = le montant de la colonne Montant HT : le montant restant facturé ce mois-ci, jamais le total du poste écrit après « T= »/);
    assert.match(CONSIGNE, /Recopie chaque montant tel qu'imprimé, même si quantité × prix ne retombe pas sur lui : ne corrige rien/);
  });
  test('A4.2 (b) une ligne dont le montant imprimé ne colle pas à quantité × prix : lue telle quelle (jamais corrigée)', () => {
    const f = mettreEnForme(LU({ total_ht: 97, total_ttc: 97, lignes: [{ designation: 'Mur essai', quantite: 10, prix_unitaire_ht: 10, total_ht: 97, taux_tva: 0 }] }), { espace: ESPACE });
    assert.deepEqual([f.lignes[0].quantite, f.lignes[0].prix_unitaire_ht, f.lignes[0].montant_ht], [10, 10, 97]);
  });
});

describe('A5. Désignation : l\'intitulé du poste seul', () => {
  test('A5.1 (a) la consigne : jamais le titre de section, jamais « T= … », « Avancement … » ni « Facture <mois> … »', () => {
    assert.match(CONSIGNE, /"designation" = l'intitulé du poste seul, tel qu'imprimé, sans « T= … », sans « Avancement … », sans « Facture <mois> … »/);
    assert.match(CONSIGNE, /titre de section : jamais une ligne, et jamais ajouté à la désignation des postes/);
  });
  test('A5.2 (b) la mise en forme ne touche jamais la désignation lue (le code ne retire ni n\'ajoute de titre : c\'est la consigne qui le demande à l\'IA)', () => {
    const f = mettreEnForme(LU(), { espace: ESPACE });
    assert.deepEqual(f.lignes.map((l) => l.designation), ['Mur essai', 'Dallage essai', 'Poteau essai']);
  });
});

describe('A6. Clés et avertissements déclarés par la règle (mécanisme commun)', () => {
  test('A6.1 seules les clés déclarées sont copiées (texte d\'une ligne, longueur bornée) ; une clé non déclarée ou un code hors liste : jetés', () => {
    const r = lectureDeclaree(REGLE, { adresse_travaux: '1 chemin\nImaginaire,   00000 Villessai', chantier_choisi: 'X', avertissements: ['annulee_remplacee', 'texte libre', 'relecture_scan_non_retenue', 3] });
    assert.deepEqual(r, { cles: { adresse_travaux: '1 chemin Imaginaire, 00000 Villessai' }, avertissements: ['annulee_remplacee'] });
    assert.equal(lectureDeclaree(REGLE, { adresse_travaux: 'a'.repeat(300) }).cles.adresse_travaux.length, 200);
    assert.deepEqual(lectureDeclaree(REGLE, { adresse_travaux: { rue: 'x' } }).cles, {});
  });
  test('A6.2 sans règle, ou une règle qui ne déclare rien : rien ; une clé déjà posée ou du moteur n\'est jamais remplacée', () => {
    assert.deepEqual(lectureDeclaree(null, { adresse_travaux: 'x', avertissements: ['annulee_remplacee'] }), { cles: {}, avertissements: [] });
    assert.deepEqual(lectureDeclaree(REGLES_FOURNISSEURS.find((x) => x.id === 'durance'), { adresse_travaux: 'x', avertissements: ['annulee_remplacee'] }), { cles: {}, avertissements: [] });
    const piege = { clesLues: [{ cle: 'fournisseur', max: 10 }, { cle: 'regle_fournisseur', max: 10 }, { cle: 'lignes_lues', max: 10 }] };
    assert.deepEqual(lectureDeclaree(piege, { fournisseur: 'x', regle_fournisseur: 'x', lignes_lues: 'x' }, { fournisseur: {} }).cles, {});
    const sensibles = ['inversion', 'fournisseur_doute', 'iban', 'depot', 'relecture'];
    assert.deepEqual(lectureDeclaree({ clesLues: sensibles.map((cle) => ({ cle, max: 50 })) }, Object.fromEntries(sensibles.map((k) => [k, 'x']))).cles, {});
  });
  test('A6.2b une règle ne peut jamais laisser l\'IA donner un code que le moteur pose lui-même', () => {
    const piege = { avertissementsIa: ['relecture_scan_non_retenue', 'relecture_scan_impossible', 'somme_lignes_differente_ht', 'fournisseur_est_le_client', 'xml_ignore:x', 'annulee_remplacee'] };
    assert.deepEqual(lectureDeclaree(piege, { avertissements: piege.avertissementsIa }).avertissements, ['annulee_remplacee']);
  });
  test('A6.3 aucune migration, la liste des relevés de la relecture par code inchangée', async () => {
    const { RELEVES_140 } = await import('../functions/src/base/relecture-facture.js');
    assert.deepEqual([...RELEVES_140], ['bons', 'prix_catalogue', 'eco_unitaires', 'lignes_lues', 'contact_fournisseur', 'remises_par_unite', 'frais_imprimes', 'totaux_imprimes', 'prix_nets_imprimes', 'mentions_imprimees']);
  });
  test('A6.4 lecture d\'un PDF texte reconnu : l\'adresse des travaux et l\'avertissement fermé sont rangés dans l\'analyse ; un autre fournisseur : jamais', async () => {
    const lire = (rangees, reponse) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client: faux(reponse), espace: ESPACE });
    const plus = { adresse_travaux: '1 chemin Imaginaire, 00000 Villessai', avertissements: ['annulee_remplacee', 'autre'], chantier_choisi: 'X' };
    const lu = await lire(MAISON, LU(plus));
    assert.deepEqual([lu.regle_fournisseur, lu.scan.extraction.adresse_travaux, lu.scan.extraction.chantier_choisi], ['armafer', '1 chemin Imaginaire, 00000 Villessai', undefined]);
    assert.ok(lu.avertissements.includes('annulee_remplacee'));
    assert.ok(!lu.avertissements.includes('autre'));
    const autre = await lire([['AUTRE EXEMPLE | Facture', 'Total HT | 500,00']], AUTRE(plus));
    assert.deepEqual([autre.regle_fournisseur, Object.hasOwn(autre.scan.extraction, 'adresse_travaux'), autre.avertissements.includes('annulee_remplacee')], [null, false, false]);
  });
});

describe('A7. Autoliquidation', () => {
  test('A7.1 (a) la consigne : taux 0 avec la mention et une TVA à 0, même si « Autoliquidé 20 % » ; sans la mention, aucun taux inventé', () => {
    assert.match(CONSIGNE, /mets "taux_tva": 0 sur chaque ligne et "total_tva": 0, même si une colonne imprime « Autoliquidé 20 % » ; sans cette mention, ne mets pas de taux que la facture n'imprime pas/);
  });
  test('A7.2 (b) taux 0 lu : gardé à 0 ; facture sans la mention (taux absent) : reste vide', () => {
    assert.deepEqual(mettreEnForme(LU(), { espace: ESPACE }).lignes.map((l) => l.taux_tva), [0, 0, 0]);
    const sans = LU({ lignes: LU().lignes.map(({ taux_tva: _t, ...l }) => l) });
    assert.deepEqual(mettreEnForme(sans, { espace: ESPACE }).lignes.map((l) => l.taux_tva), [null, null, null]);
  });
});

describe('A8. Pages d\'un autre émetteur et annexe « Avancement » : ignorées', () => {
  test('A8.1 (a) la consigne ne fait lire que les pages qui portent l\'en-tête du fournisseur', () => {
    assert.match(CONSIGNE, /Ne lis que les pages de la facture de ce fournisseur \(celles qui portent son en-tête\) : les pages d'un autre émetteur \(situation de travaux du client, délégation de paiement, certificat de paiement\) et une annexe « Avancement » qui suit la facture ne sont pas lues/);
  });
  test('A8.2 (b) un paquet inventé (situation d\'un autre émetteur avant, annexe après) lu comme la seule facture : une ligne, le total de la facture', () => {
    const f = mettreEnForme(LU({ numero: 'F-2026-09-1', lignes: [{ designation: 'Avancement travaux essai', quantite: 1, prix_unitaire_ht: 500, total_ht: 500, taux_tva: 0 }] }), { espace: ESPACE });
    assert.deepEqual([f.lignes.length, f.scan.montant_ht], [1, 500]);
  });
});

describe('A9. Mention « annulé et remplacé »', () => {
  test('A9.1 la consigne demande l\'avertissement `annulee_remplacee`, sans autre texte', () => {
    assert.match(CONSIGNE, /mets "annulee_remplacee" si la facture porte la mention « annulé et remplacé » \(même écrite à la main\) ; sinon une liste vide ; aucun autre texte/);
  });
  test('A9.2 seuls les codes de la liste fermée sont acceptés (jamais un texte libre de l\'IA)', () => {
    assert.deepEqual([...REGLE.avertissementsIa], ['annulee_remplacee']);
    assert.deepEqual(lectureDeclaree(REGLE, { avertissements: ['Annulée et remplacée par une autre', 'ANNULEE_REMPLACEE'] }).avertissements, []);
  });
});

// Les lignes telles que la lecture les range, pour le repérage.
const LIGNES = [100, 100, 300].map((montant_ht, i) => ({ position: i + 1, designation: ['Mur essai', 'Dallage essai', 'Poteau essai'][i], montant_ht }));
const EXTRACTION = { numero: 'FA00000999', lignes_lues: [100, 100, 300], lecture: 'ia', regle_fournisseur: 'armafer', fournisseur: { siren: SIREN } };
const sansRegle = REGLES_FOURNISSEURS.filter((r) => r.id !== 'armafer');
const reperer = async (lignes = LIGNES, extraction = EXTRACTION, regles = undefined) => {
  const p = await lirePdf(pdf({ rangees: MAISON }), { positions: true });
  return { p, cadres: repererFacture({ pages: p.pages_positionnees, lignes, extraction, numero: extraction.numero, ...(regles ? { regles } : {}) }) };
};

describe('A10. Cadres jaunes des postes du PDF texte', () => {
  test('A10.1 preuve tenue : un cadre par poste, de l\'intitulé à la rangée « Avancement » (plusieurs rangées), dans l\'ordre, sur la bonne page', async () => {
    const { cadres } = await reperer();
    const deLigne = cadres.filter((c) => c.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(deLigne.map((c) => [c.position, c.page]), [[1, 1], [2, 1], [3, 2]]);
    const pas = 12 / 842;   // une rangée du PDF d'essai
    assert.ok(deLigne[0].hauteur > pas * 2, 'poste 1 : trois rangées');
    assert.ok(deLigne[1].hauteur > pas * 3, 'poste 2 : quatre rangées');
    assert.ok(deLigne[1].y >= deLigne[0].y + deLigne[0].hauteur - 0.0001, 'jamais deux cadres sur la même rangée');
  });
  test('A10.2 un titre de section et un « Sub total » n\'ont jamais de cadre ; la TVA est hors du cadre (colonne Montant HT comprise)', async () => {
    const { p, cadres } = await reperer();
    const rangs = p.pages_positionnees.flatMap((pg, i) => pg.map((r) => ({ page: i + 1, texte: r.map((m) => m.t).join(' | '), y: Math.min(...r.map((m) => m.cadre.y)), x2: Math.max(...r.map((m) => m.cadre.x + m.cadre.l)) })));
    const deLigne = cadres.filter((c) => c.nature === 'ligne');
    const couvert = (r) => deLigne.some((c) => c.page === r.page && r.y >= c.y - 0.0001 && r.y <= c.y + c.hauteur);
    for (const t of ['Infrastructures', 'Superstructures', 'RDC']) assert.ok(!couvert(rangs.find((r) => r.texte === t)), `titre « ${t} » hors cadre`);
    assert.ok(rangs.filter((r) => /^Sub total/.test(r.texte)).every((r) => !couvert(r)), 'Sub total hors cadre');
    const avancement = rangs.find((r) => /^Avancement \| 100 \| % = \| 10,00/.test(r.texte));
    assert.ok(deLigne[0].x + deLigne[0].largeur < avancement.x2 - 0.001, 'la TVA n\'est pas dans le cadre');
  });
  test('A10.3 une ligne de moins, un montant différent : repli, exactement la règle commune', async () => {
    for (const v of [LIGNES.slice(0, -1), LIGNES.map((l) => (l.position === 2 ? { ...l, montant_ht: 101 } : l))]) {
      const sans = { numero: 'FA00000999', fournisseur: { siren: SIREN } };
      const { cadres: avec } = await reperer(v, sans);
      const { cadres: commun } = await reperer(v, sans, sansRegle);
      assert.deepEqual(avec, commun);
    }
  });
  test('A10.4 facture d\'un autre SIREN : sortie identique à celle d\'avant ; un avoir (lignes négatives) garde ses cadres', async () => {
    const autre = { ...EXTRACTION, fournisseur: { siren: '123456789' } };
    assert.deepEqual((await reperer(LIGNES, autre)).cadres, (await reperer(LIGNES, autre, sansRegle)).cadres);
    const negatives = LIGNES.map((l) => ({ ...l, montant_ht: -l.montant_ht }));
    assert.equal((await reperer(negatives, { ...EXTRACTION, lignes_lues: [-100, -100, -300] })).cadres.filter((c) => c.nature === 'ligne').length, 3);
  });
});

describe('A11. Relecture d\'un scan reconnu par son SIREN lu', () => {
  test('A11.1 scan dont la lecture donne le SIREN : relu UNE fois avec la consigne du fournisseur (2 appels, jamais 3), étape de coût distincte', async () => {
    const client = faux(LU(), LU({ adresse_travaux: '1 chemin Imaginaire, 00000 Villessai' }));
    const lu = await scan(client);
    assert.equal(client.vus.length, 2);
    assert.ok(!texteEnvoye(client.vus[0]).includes(REGLE.consigne));
    assert.ok(texteEnvoye(client.vus[1]).includes(REGLE.consigne));
    assert.deepEqual(lu.appels.map((a) => a.etape), ['lecture', 'lecture_regle']);
    assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.scan.extraction.regle_fournisseur, lu.scan.extraction.adresse_travaux], [true, 'armafer', 'armafer', '1 chemin Imaginaire, 00000 Villessai']);
  });
  test('A11.2 scan d\'un autre fournisseur, ou sans SIREN lu : un seul appel, lecture d\'avant', async () => {
    for (const r of [AUTRE(), LU({ siret: null, siren: null })]) {
      const client = faux(r);
      const lu = await scan(client);
      assert.deepEqual([client.vus.length, lu.regle_fournisseur, Object.hasOwn(lu.scan.extraction, 'adresse_travaux')], [1, null, false]);
    }
  });
  test('A11.3 seconde lecture différente (total pris sur un « Sub total », autre numéro, autre date) : la première reste, avertissement fermé', async () => {
    const fausses = [LU({ total_ht: 200, total_ttc: 200 }), LU({ numero: 'FA00000998' }), LU({ date: '2026-06-02' }),
      LU({ total_ht: -500, total_ttc: -500, lignes: LU().lignes.map((l) => ({ ...l, total_ht: -l.total_ht })) })];   // le même en-tête lu comme un avoir : un autre type
    for (const seconde of fausses) {
      const lu = await scan(faux(LU(), seconde));
      assert.deepEqual([lu.regle_fournisseur, lu.scan.type_document, lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht], [null, 'facture', 'FA00000999', '2026-06-01', 500]);
      assert.ok(lu.avertissements.includes('relecture_scan_non_retenue'));
    }
  });
  test('A11.4 échec TECHNIQUE du second appel (erreur, 429, réponse coupée ou illisible) : attrapé, la première lecture et son coût restent, code `relecture_scan_impossible` (pas « non retenue »)', async () => {
    const e429 = Object.assign(new Error('trop de demandes'), { statut: 429 });
    for (const echec of [new Error('réseau'), e429]) {
      const lu = await scan(faux(LU(), echec));
      assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.appels.length], [true, null, 1]);
      assert.ok(lu.avertissements.includes('relecture_scan_impossible'));
      assert.ok(!lu.avertissements.includes('relecture_scan_non_retenue'));
    }
    for (const reponse of [{ texte: 'pas du JSON' }, { texte: '{"numero":', tronquee: true }]) {
      const c = { vus: [], completer: async (d) => (c.vus.push(d) === 1 ? { texte: JSON.stringify(LU()), cout_dollars: 0, id: null, modele: d.modele } : { ...reponse, cout_dollars: 0, id: null, modele: d.modele }) };
      const lu = await scan(c);
      assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.appels.length], [true, null, 2]);
      assert.ok(lu.avertissements.includes('relecture_scan_impossible'));
      assert.ok(!lu.avertissements.includes('relecture_scan_non_retenue'));
    }
  });
  test('A11.5 première lecture fausse (lignes ≠ total), seconde juste : la seconde est gardée', async () => {
    const lu = await scan(faux(LU({ total_ht: 200, total_ttc: 200 }), LU()));
    assert.deepEqual([lu.regle_fournisseur, lu.scan.montant_ht], ['armafer', 500]);
    assert.ok(!lu.avertissements.includes('relecture_scan_autre_numero'));
  });
  test('A11.5b seconde lecture gardée avec un AUTRE numéro que la première (PDF à plusieurs documents possible) : gardée, avec un avertissement', async () => {
    const lu = await scan(faux(LU({ numero: 'FA00000997', total_ht: 200, total_ttc: 200 }), LU()));
    assert.deepEqual([lu.regle_fournisseur, lu.scan.numero], ['armafer', 'FA00000999']);
    assert.ok(lu.avertissements.includes('relecture_scan_autre_numero'));
  });
  test('A11.5c option `relireScans: false` (relecture de l\'identité seule) : jamais de second appel', async () => {
    const client = faux(LU());
    const lu = await scan(client, { relireScans: false });
    assert.deepEqual([client.vus.length, lu.regle_fournisseur], [1, null]);
    assert.match(readFileSync(new URL('../functions/src/base/relecture-identite.js', import.meta.url), 'utf8'), /relireScans: false/);
  });
  test('A11.6 inversion, fournisseur écarté ou douteux : jamais de relecture', () => {
    const forme = mettreEnForme(LU(), { espace: ESPACE });
    assert.equal(regleDuScanLu(forme)?.id, 'armafer');
    for (const k of ['inversion', 'fournisseur_ecarte', 'fournisseur_doute']) assert.equal(regleDuScanLu({ scan: { extraction: { ...forme.scan.extraction, [k]: k === 'fournisseur_doute' ? 'x' : {} } } }), null);
    assert.equal(regleDuScanLu(forme, REGLES_FOURNISSEURS.map((r) => (r.id === 'armafer' ? { ...r, relireLesScans: false } : r))), null);
  });
  test('A11.7 délai partagé : la relecture prend le reste du délai d\'un scan ; s\'il reste moins que le minimum, pas de second appel (écran)', async () => {
    const court = faux(LU());
    const lu = await scan(court, { delais: { seul: RELECTURE_SCAN_MIN_MS - 1 } });
    assert.deepEqual([court.vus.length, lu.regle_fournisseur, lu.avertissements.includes('relecture_scan_non_retenue')], [1, null, false]);
    const long = faux(LU(), LU());
    await scan(long, { delais: { seul: 300_000 } });
    assert.equal(long.vus.length, 2);
    assert.ok(long.vus[1].delaiMs <= 300_000 && long.vus[1].delaiMs > 290_000);
  });
  test('A11.8 aucun mot propre à un fournisseur dans le moteur ni dans la règle commune des cadres', () => {
    for (const f of ['moteur.js', 'reperes.js']) {
      const code = readFileSync(new URL(`../functions/src/base/lecture-factures/${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(code, /armafer|Armafer|ARMAFER|adresse_travaux|annulee_remplacee/);
      assert.ok(!code.includes(SIREN));
    }
  });
});

describe('A12. Réglages : la règle est décrite', () => {
  test('A12.1 Réglages › Lecture IA montre la reconnaissance, les scans relus, l\'adresse des travaux, l\'avoir, les cadres ; pas de lecture par le code', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'armafer');
    assert.deepEqual(d.reconnu_par, [`SIREN ${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)}`]);
    assert.equal(d.lecture_par_code, false);
    for (const code of ['reconnaissance', 'scans_relus', 'adresse_travaux', 'avoir', 'cadres_lignes', 'consigne_ia']) assert.ok(d.regles.some((r) => r.code === code), code);
    assert.ok(d.consigne_ia.length >= 8);
    assert.equal(typeof REGLE.lire, 'undefined');
  });
  test('A12.2 le fichier des règles montré à l\'écran contient la règle (refait par le script, voir lecture-ia-regles.test.js)', () => {
    assert.ok(readFileSync(new URL('../js/os/regles-lecture-donnees.js', import.meta.url), 'utf8').includes('armafer'));
  });
});

describe('A13. Rien ne change pour les autres', () => {
  test('A13.1 la règle est branchée avant celle des factures électroniques ; un scan d\'un fournisseur inconnu donne exactement la lecture d\'avant (sans clé de plus)', async () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.equal(ids.indexOf('armafer'), ids.indexOf('fournisseur-facturx') - 1);
    const lu = await scan(faux(AUTRE({ adresse_travaux: 'x', avertissements: ['annulee_remplacee'] })));
    assert.deepEqual(Object.keys(lu.scan.extraction).filter((k) => ['adresse_travaux', 'chantier_choisi'].includes(k)), []);
    assert.ok(!lu.avertissements.includes('annulee_remplacee'));
  });
});

describe('A14. Chaque promesse de la consigne a son test ; les réponses fausses ne sont jamais rangées comme justes en silence', () => {
  test('A14.1 PDF texte reconnu : la consigne envoyée à l\'IA est celle du fournisseur', async () => {
    const client = faux(LU());
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: MAISON }) }, client, espace: ESPACE });
    assert.equal(client.vus.length, 1);
    assert.ok(texteEnvoye(client.vus[0]).includes(REGLE.consigne));
    assert.equal(lu.regle_fournisseur, 'armafer');
  });
  test('A14.2 réponse fausse : un « Sub total » pris pour le total → avertissement « somme des lignes » (jamais juste en silence)', async () => {
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees: MAISON }) }, client: faux(LU({ total_ht: 200, total_ttc: 200 }), LU({ total_ht: 200, total_ttc: 200 })), espace: ESPACE });   // le modèle principal se trompe : le secours aussi
    assert.ok(lu.avertissements.includes('somme_lignes_differente_ht'));
  });
  test('A14.3 réponse fausse sur un scan relu : titre accolé ET total d\'une section → la relecture n\'est pas gardée', async () => {
    const fausse = LU({ total_ht: 200, total_ttc: 200, lignes: LU().lignes.map((l) => ({ ...l, designation: `Infrastructures - ${l.designation}` })) });
    const lu = await scan(faux(LU(), fausse));
    assert.deepEqual(lu.lignes.map((l) => l.designation), ['Mur essai', 'Dallage essai', 'Poteau essai']);
    assert.ok(lu.avertissements.includes('relecture_scan_non_retenue'));
  });
});

describe('A15. Essai sur les vraies factures (hors dépôt) : la mécanique de l\'IA simulée', () => {
  test('A15.1 une IA simulée qui répète la même lecture : la relecture est gardée, rien ne change dans les valeurs, la règle est posée', async () => {
    const avant = await scan(faux(AUTRE()));
    const apres = await scan(faux(LU(), LU()));
    assert.deepEqual([apres.scan.montant_ht, apres.lignes.length, apres.regle_fournisseur], [500, 3, 'armafer']);
    assert.equal(avant.regle_fournisseur, null);
  });
});

describe('A16. Écran : l\'adresse des travaux n\'est pas affichée', () => {
  test('A16.1 aucun écran des factures ne lit `adresse_travaux`', () => {
    for (const f of ['controles.js', 'lignes-facture.js']) assert.doesNotMatch(readFileSync(new URL(`../js/modules/achatsfactures/${f}`, import.meta.url), 'utf8'), /adresse_travaux/);
  });
});

describe('A17. Contrôle « Lignes » : les deux nouveaux avertissements ont leur phrase', () => {
  const huit = Array.from({ length: 8 }, (_, i) => ({ position: i + 1 }));
  const juste = (avertissements) => ({ lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100, extraction: { lecture: 'ia', regle_fournisseur: 'armafer', avertissements } });
  test('A17.1 « annulee_remplacee » : alerte avec sa phrase', () => {
    const k = controleLignes(juste(['annulee_remplacee']), huit);
    assert.equal(k.etat, 'alerte');
    assert.ok(k.phrase.includes(PHRASE_ANNULEE_REMPLACEE));
    assert.equal(PHRASE_ANNULEE_REMPLACEE, 'la facture porte la mention « annulé et remplacé » : vérifier la version à garder');
  });
  test('A17.2 « relecture_scan_non_retenue » : alerte avec sa phrase', () => {
    const k = controleLignes(juste(['relecture_scan_non_retenue']), huit);
    assert.equal(k.etat, 'alerte');
    assert.ok(k.phrase.includes(PHRASE_RELECTURE_NON_RETENUE));
    assert.equal(PHRASE_RELECTURE_NON_RETENUE, 'relecture avec la règle du fournisseur non retenue : la première lecture est gardée');
  });
  test('A17.3 « relecture_scan_impossible » (échec technique) : pas d\'alerte quand l\'addition tombe juste, une mention en petit', () => {
    const k = controleLignes(juste(['relecture_scan_impossible']), huit);
    assert.equal(k.etat, 'ok');
    assert.ok(k.phrase.includes(MENTION_RELECTURE_IMPOSSIBLE));
  });
  test('A17.4 « relecture_scan_autre_numero » : alerte avec sa phrase', () => {
    const k = controleLignes(juste(['relecture_scan_autre_numero']), huit);
    assert.equal(k.etat, 'alerte');
    assert.ok(k.phrase.includes(PHRASE_RELECTURE_AUTRE_NUMERO));
  });
});
