// « Relire le nom et le SIRET » : l'analyse du texte d'un PDF (lecture-factures/identite-vendeur.js). Le filet précédent (PR 1059) posait de faux SIREN : chaque piège a son cas ici.
// Données INVENTÉES seulement (numéros fabriqués dont la clé est juste, « Fournisseur Exemple », « Atelier Fictif »).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { chercherSirenVendeur, cleLuhn, cleTva } from '../functions/src/base/lecture-factures/identite-vendeur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { pdf } from './_pdf-essai.js';

const completer = (debut, longueur) => { for (let i = 0; ; i += 1) { const v = debut + String(i).padStart(longueur - debut.length, '0'); if (cleLuhn(v)) return v; } };
const V = completer('9000001', 9);   // le vendeur
const X = completer('9000002', 9);   // un tiers
const C = completer('9000003', 9);   // le client (notre entreprise)
const SIRET = completer(`${V}000`, 14);
const e = (n) => n.replace(/^(\d{3})(\d{3})(\d{3})(\d*)$/, (_, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' '));
const TVA = (s) => `FR ${cleTva(s)} ${e(s)}`;
const CLIENT = { sirens: [C], noms: ['Atelier Fictif'] };
const NOM = 'Fournisseur Exemple';
const chercher = (rangees, nom = NOM, client = CLIENT) => chercherSirenVendeur({ pages: [rangees], nom, client });
const refuse = (rangees, motif, nom, client) => { const r = chercher(rangees, nom, client); assert.equal(r.ok, false, `un SIREN a été rendu : ${JSON.stringify(r)}`); if (motif) assert.equal(r.motif, motif); assert.ok(r.message); return r; };
const corps = ['Facture n° F-2026-001 du 02/11/2026', 'Désignation | Quantité | Montant HT', 'Sable | 1 | 100,00 €', 'Total TTC | 120,00 €'];
const ENTETE = ['Fournisseur Exemple SAS', '12 rue des Essais', '04100 Ville Inventée', 'Tél : 04 00 00 00 00 - contact@exemple.test'];

describe('ce qui est permis', () => {
  test('SIRET et TVA du vendeur dans son en-tête : SIREN et SIRET rendus', () => {
    const r = chercher([...ENTETE, `SIRET : ${e(SIRET)}`, `TVA intracommunautaire : ${TVA(V)}`, ...corps]);
    assert.deepEqual(r, { ok: true, siren: V, siret: SIRET, preuves: ['siret', 'tva'] });
  });

  test('le pied de page en une ligne : nom, capital, adresse, RCS, TVA', () => {
    const r = chercher([...corps, `Fournisseur Exemple SAS au capital de 10 000 € - 12 rue des Essais - 04100 Ville Inventée - RCS Ville ${e(V)} - TVA ${TVA(V)}`]);
    assert.deepEqual(r, { ok: true, siren: V, siret: null, preuves: ['tva', 'rcs'] });
  });

  test('accents, espaces insécables et colonnes ne gênent pas', () => {
    const r = chercher(['FOURNISSEUR ÉXEMPLE | SARL', `Siret ${e(SIRET).replaceAll(' ', ' ')} | APE 4673A`, `N° TVA : ${TVA(V)}`, ...corps], 'Fournisseur Exemple SARL');
    assert.equal(r.ok, true);
    assert.equal(r.siret, SIRET);
  });

  test('le SIREN et la TVA du client écrits sur la facture ne gênent pas (ils sont écartés)', () => {
    const r = chercher([...ENTETE, `SIRET ${SIRET} - TVA ${TVA(V)}`, 'Facturé à :', 'Atelier Fictif', `SIREN ${C}`, `Votre TVA ${TVA(C)}`, ...corps]);
    assert.equal(r.siren, V);
  });

  test('« N° client » et « Code client » ne sont pas le bloc du client', () => {
    const r = chercher(['Fournisseur Exemple', `N° client : 4521 | Code client : 88`, '', '', `Fournisseur Exemple - SIRET ${SIRET} - TVA ${TVA(V)}`]);
    assert.equal(r.siren, V);
  });

  test('le même parcours depuis un vrai petit PDF', async () => {
    const lu = await lirePdf(pdf({ rangees: [[...ENTETE, `SIRET : ${e(SIRET)}`, `TVA : ${TVA(V)}`, ...corps]] }));
    assert.equal(chercherSirenVendeur({ pages: lu.rangs, nom: NOM, client: CLIENT }).siren, V);
  });
});

describe('au moindre doute : rien (les faux positifs de la PR 1059)', () => {
  const preuves = [`SIRET ${SIRET}`, `TVA ${TVA(V)}`];

  test('le SIREN de notre entreprise inconnu : rien', () => refuse([...ENTETE, ...preuves], 'sans_siren_client', NOM, { sirens: [], noms: [] }));
  test('un PDF image (sans texte) : rien', () => refuse([''], 'sans_texte'));
  test('aucun numéro écrit : rien', () => refuse([...ENTETE, ...corps], 'aucun_numero'));
  test('seul le numéro du client est écrit : rien', () => refuse([...ENTETE, `SIRET ${completer(`${C}000`, 14)}`, `TVA ${TVA(C)}`], 'aucun_numero'));

  for (const repere of ['Facturé à :', 'FACTURE A', 'Facturée à', 'Adresse de facturation', 'Adresse de livraison', 'Livré à :', 'Destinataire', 'Client :', 'CLIENT', 'Bill to', 'Doit :', 'A l’attention de', 'Votre n° de TVA', 'SIRET client']) {
    test(`le client d'un autre espace après « ${repere} » (avec ou sans accents) n'est jamais pris`, () => {
      refuse(['Fournisseur Exemple', repere, 'Autre Client SARL', '3 rue du Test', `SIRET ${completer(`${X}000`, 14)}`, `TVA ${TVA(X)}`, ...corps]);
    });
    test(`même quand le nom du fournisseur est juste au-dessus de « ${repere} »`, () => {
      refuse(['Fournisseur Exemple', repere, `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'bloc_client');
    });
  }

  test('un client sans repère, entre le nom du fournisseur et le numéro : le nom inconnu bloque', () => {
    refuse(['Fournisseur Exemple', '12 rue des Essais', 'Autre Client SARL', '3 rue du Test', `SIRET ${completer(`${X}000`, 14)}`, `TVA ${TVA(X)}`], 'nom_pas_a_cote');
  });
  test('un autre nom sur la ligne même du numéro : rien', () => {
    refuse(['Fournisseur Exemple', `Autre Client SARL - SIRET ${SIRET}`, `TVA ${TVA(V)} Autre Client`], 'nom_pas_a_cote');
  });
  test('un autre nom sur la ligne même du nom du fournisseur (deux colonnes) : rien', () => {
    refuse(['Fournisseur Exemple | Autre Client SARL', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
  });
  test('des mots inconnus qui contiennent un chiffre ne passent pas pour une adresse', () => {
    refuse(['Fournisseur Exemple', 'Autre Client 2000', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
    refuse(['Fournisseur Exemple', 'Garage 3 Frères', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
  });
  test('une société dont le nom commence comme une adresse ne passe pas', () => {
    refuse(['Fournisseur Exemple', 'Route Service SARL', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
    refuse(['Fournisseur Exemple', 'Parc Auto Inventé SAS', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
  });
  test('le nom de notre entreprise à côté du numéro : rien', () => {
    refuse(['Fournisseur Exemple', 'Atelier Fictif', `SIRET ${SIRET}`, `TVA ${TVA(V)}`], 'nom_pas_a_cote');
  });
  test('un affactureur ou un tiers loin du nom : rien', () => {
    refuse(['Fournisseur Exemple', ...corps, '', '', 'Créance cédée à notre factor', `Banque Inventée - SIRET ${completer(`${X}000`, 14)} - TVA ${TVA(X)}`]);
    refuse(['Fournisseur Exemple', ...corps, '', '', '', 'Assurance décennale', `SIRET ${SIRET} - TVA ${TVA(V)}`], 'bloc_client');
  });
  test('deux entreprises numérotées sur la facture : rien, même si la première a toutes ses preuves', () => {
    refuse([...ENTETE, ...preuves, ...corps, `Transport Inventé SIREN ${X}`], 'plusieurs_entreprises');
    refuse([...ENTETE, ...preuves, ...corps, `TVA ${TVA(X)}`], 'plusieurs_entreprises');
  });
  test('un seul numéro, sans contre-preuve : rien', () => {
    refuse([...ENTETE, `SIREN ${V}`], 'sans_contre_preuve');
    refuse([...ENTETE, `SIRET ${SIRET}`], 'sans_contre_preuve');
    refuse([...ENTETE, `TVA ${TVA(V)}`], 'sans_contre_preuve');
    refuse([...ENTETE, `SIREN ${V} - RCS Ville ${V}`], 'sans_contre_preuve');
  });
  test('un numéro de TVA à la clé fausse, ou un SIRET faux : rien', () => {
    const fausse = String((Number(cleTva(V)) + 1) % 97).padStart(2, '0');
    refuse([...ENTETE, `SIREN ${V}`, `TVA FR${fausse}${V}`], 'numero_faux');
    const faux = SIRET.slice(0, 13) + ((Number(SIRET[13]) + 1) % 10);
    refuse([...ENTETE, `SIRET ${faux}`, `TVA ${TVA(V)}`], 'numero_faux');
  });
  test('un numéro de facture ou un IBAN près du mot SIREN ou TVA ne prouve rien', () => {
    refuse([...ENTETE, `SIREN : voir au dos - Facture ${V}`, `TVA 20 % - Commande ${V}`], 'aucun_numero');
    refuse([...ENTETE, 'IBAN FR76 3000 6000 0112 3456 7890 189'], 'aucun_numero');
  });
  test('9 chiffres pris au milieu d’un numéro plus long : rien', () => refuse([...ENTETE, `SIREN ${V}123456`, `TVA ${TVA(V)}9`], 'aucun_numero'));
  test('le nom du fournisseur pas lu, ou trop court : rien (le numéro attend un nom)', () => {
    assert.equal(refuse([...ENTETE, ...preuves], 'sans_nom', null).siren, V);
    refuse([...ENTETE, ...preuves], 'sans_nom', 'SA');
  });
  test('le « fournisseur » lu est en fait notre entreprise : rien', () => refuse(['Atelier Fictif', ...preuves], 'nom_du_client', 'ATELIER FICTIF SARL'));
  test('le nom lu n’est pas dans le PDF, ou seulement en partie de mot : rien', () => {
    refuse(['Autre Enseigne', ...preuves], 'nom_pas_a_cote');
    refuse(['Fournisseur Exemplaire', ...preuves], 'nom_pas_a_cote');
  });
  test('le nom est trop loin du numéro, ou sur une autre page : rien', () => {
    refuse(['Fournisseur Exemple', ...Array(8).fill('12 rue des Essais'), ...preuves], 'nom_pas_a_cote');
    assert.equal(chercherSirenVendeur({ pages: [['Fournisseur Exemple'], preuves], nom: NOM, client: CLIENT }).ok, false);
  });
});
