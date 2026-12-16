// Module Achats « Fournisseurs » (refonte PR A15-2) : règles pures. Une ligne par fournisseur, ses IBAN avec leur état (LA fonction commune `etatIban`, mots du lexique IBAN).
// I10 une ligne par fournisseur (IBAN montré, « + N autres », état du plus à risque) ; I11 cadre des IBAN suspects ; I12 cible des gestes ; B2 compteur, B3 tri, B4 recherche,
// B5 filtre par état ; I18 export (une ligne par IBAN, sans l'IBAN) ; D format de l'IBAN ; E dates ; A34 ligne de résumé du cadre replié ; A35 fournisseurs sans IBAN.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import {
  CRITERES_FOURNISSEURS_VIDES, dateFr, dateJourFichier, filtrerFournisseurs, fournisseursDepuis, ibanLisible, ibanValide, lignesIban,
  lireTriFournisseurs, normaliserIban, pastillesFournisseurs, retirerCritereFournisseur, texteAutres, texteCompteur, trierFournisseurs, TRI_FOURNISSEURS_DEFAUT,
  valeursFournisseurs, TEXTE_SANS_NOM, nombreFiltresFournisseurs, colonneFiltreeFournisseur, triApresClicColonneFournisseur, CRITERES_TRI_FOURNISSEURS,
} from '../js/modules/achatsfournisseurs/logique.js';
import { valeurSurcout } from '../js/modules/achatscommun/surcout-fournisseurs-detail.js';
import { cellulesSurcoutCsv, BOM, construireCsv, ENTETES_FOURNISSEURS, formaterCellule, fournisseursCsv, nomFichierFournisseurs, nombreCsv, protegerFormule, TEXTE_RIEN_A_EXPORTER } from '../js/modules/achatsfournisseurs/csv.js';
import { ibansLusSurLesFactures } from '../js/modules/achatsfournisseurs/logique.js';
import { readFileSync } from 'node:fs';
import { IBAN, IBAN2, IBAN3, IBAN_NL, IBAN_BE, ligne } from './fixtures/achats/fournisseurs.js';
import { verifierNouveauFournisseur, corpsNouveauFournisseur, messageCree, texteAnnuaire, creerGestesFournisseur, numeroValide, MESSAGES_NOUVEAU } from '../js/modules/achatscommun/nouveau-fournisseur.js';

const depuis = (file, fiches = []) => fournisseursDepuis(lignesIban(file), fiches);






describe('B2. compteur et pluriels', () => {
  test('B2a. 0', () => { assert.equal(texteCompteur([]), '0 fournisseur'); });
  test('B2b. 1 et 2', () => {
    const r = depuis([ligne({ fournisseur_id: 'a', siren: '100000001' }), ligne({ fournisseur_id: 'b', siren: '100000002', iban: IBAN2, vu_chez_autre_siren: true }), ligne({ fournisseur_id: 'c', siren: '100000003', iban: IBAN3 })]);
    assert.equal(texteCompteur(r), '3 fournisseurs');
  });
  test('B2c. avec un filtre : « k sur N »', () => {
    const r = depuis([ligne({ fournisseur_id: 'a', siren: '100000001' }), ligne({ fournisseur_id: 'b', siren: '100000002', iban: IBAN2 })]);
    assert.equal(texteCompteur(r, 1), '1 sur 2 fournisseurs');
  });
  test('B2d. le compteur ne dit plus rien des IBAN (aucun état à compter)', () => {
    assert.equal(texteCompteur([{ ibans: [{}, {}] }, { ibans: [] }]), '2 fournisseurs');
  });

});

describe('B3. tri', () => {
  const lignes = depuis([
    ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Électro', nb_factures: 5, derniere_facture_le: '2026-10-01T09:00:00Z' }),
    ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'béton', iban: IBAN2, nb_factures: 1, derniere_facture_le: '2026-11-20T09:00:00Z' }),
  ], [{ id: 'c', siren: '100000003', nom: 'Chaux' }]);
  const noms = (l) => l.map((x) => x.nom);
  test('B3a. défaut : ceux qui ont un IBAN d’abord, puis la dernière facture la plus récente ; inversable', () => {
    assert.deepEqual(noms(trierFournisseurs(lignes, TRI_FOURNISSEURS_DEFAUT)), ['béton', 'Électro', 'Chaux']);
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'defaut', sens: 'desc' })), ['Chaux', 'Électro', 'béton']);
  });
  test('B3b. nom sans accents', () => { assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'nom', sens: 'asc' })), ['béton', 'Chaux', 'Électro']); });
  test('B3c. nombre de factures : le fournisseur sans donnée reste en dernier dans les deux sens', () => {
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'factures', sens: 'desc' })), ['Électro', 'béton', 'Chaux']);
    assert.deepEqual(noms(trierFournisseurs(lignes, { critere: 'factures', sens: 'asc' })), ['béton', 'Électro', 'Chaux']);
  });
  test('B3d. ne modifie pas la liste reçue ; tri mémorisé relu, inconnu = défaut', () => {
    const avant = [...lignes]; trierFournisseurs(lignes, { critere: 'nom', sens: 'desc' }); assert.deepEqual(lignes, avant);
    assert.deepEqual(lireTriFournisseurs('nom:desc'), { critere: 'nom', sens: 'desc' });
    assert.deepEqual(lireTriFournisseurs('pirate:asc'), TRI_FOURNISSEURS_DEFAUT); assert.deepEqual(lireTriFournisseurs(null), TRI_FOURNISSEURS_DEFAUT);
  });
});

describe('B4. recherche', () => {
  const lignes = depuis([ligne({ nom: 'Électro Sud' }), ligne({ fournisseur_id: 'k', nom: 'Chaux & Fils', siren: '552100554', iban: IBAN2, nb_factures: 1, derniere_facture_le: '2026-10-01T09:00:00Z' })]);
  const trouve = (q) => filtrerFournisseurs(lignes, { ...CRITERES_FOURNISSEURS_VIDES, recherche: q }).map((l) => l.nom);
  test('B4a. nom sans casse ni accents', () => { assert.deepEqual(trouve('electro'), ['Électro Sud']); assert.deepEqual(trouve('SUD élec'), ['Électro Sud']); });
  test('B4b. SIREN', () => { assert.deepEqual(trouve('552100'), ['Chaux & Fils']); });
  test('B4c. un de ses IBAN, avec ou sans espaces', () => { assert.deepEqual(trouve(IBAN), ['Électro Sud']); assert.deepEqual(trouve('FR14 2004 1010'), ['Chaux & Fils']); });
  test('B4d. rien de trouvé, et recherche vide = tout', () => { assert.deepEqual(trouve('zzzz'), []); assert.equal(trouve('  ').length, 2); });
});


describe('A39-2 vue table (29/11/2026) : un filtre par colonne, tri par l’en-tête', () => {
  const lignes = fournisseursDepuis(lignesIban([
    ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Électro Sud', nb_factures: 5 }),
    ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'Chaux', iban: IBAN2, nb_factures: 1 }),
  ], []), [{ id: 'z', siren: '100000009', nom: null }]);
  const noms = (c) => filtrerFournisseurs(lignes, { ...CRITERES_FOURNISSEURS_VIDES, ...c }).map((l) => l.nom ?? '(sans nom)');
  test('A39-2-2a Fournisseur (valeurs) : un fournisseur sans nom a un libellé ; IBAN (contient, avec ou sans espaces) ; Factures (de … à …, bornes comprises)', () => {
    assert.deepEqual(valeursFournisseurs(lignes), ['Chaux', 'Électro Sud', TEXTE_SANS_NOM]);
    assert.deepEqual(noms({ fournisseurs: ['Chaux'] }), ['Chaux']);
    assert.deepEqual(noms({ fournisseurs: [TEXTE_SANS_NOM] }), ['(sans nom)']);
    assert.deepEqual(noms({ iban: IBAN2.slice(0, 4) + ' ' + IBAN2.slice(4, 8).toLowerCase() }), ['Chaux']);
    assert.deepEqual(noms({ facturesDe: '1', facturesA: '1' }), ['Chaux']); // sans IBAN ni facture : ne passe pas
    assert.deepEqual(noms({ facturesDe: '2' }), ['Électro Sud']);
  });
  test('A39-2-2b compte, pastilles (ordre des colonnes), retrait, entonnoir en couleur', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, fournisseurs: ['Chaux'], iban: 'FR14', facturesDe: '2', facturesA: '' };
    assert.equal(nombreFiltresFournisseurs(c), 3);
    assert.deepEqual(pastillesFournisseurs(c).map((p) => p.libelle), ['Fournisseur : Chaux', 'IBAN contient « FR14 »', 'Au moins 2 factures']);
    assert.deepEqual(pastillesFournisseurs(c).reduce((x, p) => retirerCritereFournisseur(x, p), c), { ...CRITERES_FOURNISSEURS_VIDES });
    for (const col of ['fournisseur', 'iban', 'factures']) assert.equal(colonneFiltreeFournisseur(c, col), true);
    for (const col of ['fournisseur', 'iban', 'factures']) assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, col), false);
    assert.equal(nombreFiltresFournisseurs({ recherche: '', etats: ['suspect'] }), 0); // ancienne forme des critères (filtre d’état retiré) : ignorée, rien ne casse
  });
  test('A39-2-3 chaque colonne se trie (IBAN : hors du menu) ; un second clic inverse le sens', () => {
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'defaut', sens: 'asc' }, 'nom'), { critere: 'nom', sens: 'asc' });
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'nom', sens: 'asc' }, 'nom'), { critere: 'nom', sens: 'desc' });
    assert.deepEqual(triApresClicColonneFournisseur({ critere: 'nom', sens: 'asc' }, 'factures'), { critere: 'factures', sens: 'desc' });
    assert.equal(CRITERES_TRI_FOURNISSEURS.find((c) => c.id === 'iban').menu, false);
    assert.equal(CRITERES_TRI_FOURNISSEURS.some((c) => c.id === 'etat'), false);
    const n = (t) => trierFournisseurs(lignes, t).map((l) => l.nom ?? '(sans nom)');
    assert.deepEqual(n({ critere: 'nom', sens: 'asc' }), ['Chaux', 'Électro Sud', '(sans nom)']);
    assert.equal(n({ critere: 'iban', sens: 'asc' }).at(-1), '(sans nom)');
    assert.deepEqual(lireTriFournisseurs('etat:desc'), TRI_FOURNISSEURS_DEFAUT); // l’ancien tri par état n’existe plus : le tri de départ
  });
});

describe('I18. export des fournisseurs : une ligne par fournisseur, sans l’IBAN, colonne « État » vide', () => {
  const lignes = depuis([
    ligne({ nom: 'A;B "chez" lui\nligne', nb_factures: 3 }), ligne({ iban: IBAN2, nb_factures: 1, derniere_facture_le: '2026-11-19T09:00:00Z' }),
    ligne({ fournisseur_id: 'q', siren: '100000002', nom: '=CMD()', iban: IBAN3 }),
  ], [{ id: 'k', nom: 'Chaux', siren: '552100554' }]);
  const csv = fournisseursCsv(lignes);
  const rangs = csv.replace(BOM, '').split('\r\n').filter(Boolean);
  test('I18a. en-têtes (N3-B : « Remarque » en dernière colonne) ; UNE ligne par fournisseur (12/12/2026)', () => {
    assert.equal(rangs[0], ENTETES_FOURNISSEURS.join(';'));
    assert.deepEqual([...ENTETES_FOURNISSEURS], ['Fournisseur', 'SIREN', 'État', 'Nombre de factures', 'Dernière facture', 'Total dépensé HT (€)', 'Surcoût sur un an au dernier prix (€)', 'Surcoût sur un an au prix moyen (€)', 'Remarque', 'Nom court', 'Articles en négociation', 'Sans nouvelles depuis (jours)', 'Articles à décider', 'Articles terminés', 'Avoir envisageable (€)', 'Hausse sur un an (€)', 'À relancer (jours)']); // 062 : « Nom court », puis les négociations, ajoutés À LA FIN
    assert.equal(rangs.length, 1 + 3); // un fournisseur = une ligne
  });
  test('I18b. colonne « État » gardée mais vide ; nombre de factures vide pour un fournisseur sans IBAN lu', () => {
    assert.ok(csv.includes(';4;19/11/2026')); assert.ok(csv.includes(';2;18/11/2026'));
    assert.doesNotMatch(csv, /IBAN vérifié|IBAN suspect|IBAN à vérifier/);
    // N3-B (cas 3 du 02/12/2026) : sans lecture du surcoût (F4), les deux colonnes de chiffres restent vides et « Remarque » dit pourquoi, une seule fois.
    assert.match(csv, /Chaux;552100554;;;;;;;"Total dépensé : pas disponible pour l’instant ; Surcoût : pas disponible pour l’instant";;;;;;;;\r\n/);
  });
  test('I18c. échappement des « ; », guillemets, retours à la ligne et formules ; aucun IBAN dans le fichier', () => {
    assert.ok(csv.includes('"A;B ""chez"" lui\nligne"')); assert.ok(csv.includes("'=CMD()"));
    for (const i of [IBAN, IBAN2, IBAN3]) assert.ok(!csv.includes(i));
    assert.doesNotMatch(csv, /FR\d\d|DE\d\d/);
  });
  test('I18d. nom du fichier, et date du jour à Paris', () => {
    assert.equal(nomFichierFournisseurs('2026-11-23'), 'fournisseurs-2026-11-23.csv');
    assert.equal(dateJourFichier(new Date('2026-11-22T23:30:00Z')), '2026-11-23'); // minuit passé à Paris
    assert.equal(dateJourFichier(new Date('2026-07-01T12:00:00Z')), '2026-07-01');
    assert.equal(TEXTE_RIEN_A_EXPORTER, 'Rien à exporter');
  });
  test('B6f. cellules : accents tels quels, guillemets doublés, tout début de formule protégé, nombre négatif sans apostrophe, vide pour null et nombre invalide', () => {
    assert.equal(formaterCellule('Électricité é à ç'), 'Électricité é à ç');
    assert.equal(formaterCellule('dit "ok"'), '"dit ""ok"""');
    assert.equal(formaterCellule('a;b'), '"a;b"');
    for (const t of ['=1+1', '+33', '-5', '@SOMME(A1)', '\tx', '\rx']) assert.equal(protegerFormule(t), `'${t}`);
    assert.equal(formaterCellule('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
    assert.equal(protegerFormule('Normal -tiret'), 'Normal -tiret');
    assert.equal(formaterCellule(-100), '-100,00'); assert.equal(formaterCellule(1234.5), '1234,50'); assert.equal(nombreCsv(0), '0,00');
    for (const v of [null, undefined, NaN, '']) assert.equal(formaterCellule(v), '');
  });
  test('B6g. fichier : BOM, séparateur « ; », fin de ligne Windows ; liste vide = seulement les en-têtes', () => {
    assert.equal(construireCsv(['A', 'B'], [['x', 1.5]]), `${BOM}A;B\r\nx;1,50\r\n`);
    assert.equal(fournisseursCsv([]), `${BOM}${ENTETES_FOURNISSEURS.join(';')}\r\n`);
  });
});

describe('D. format de l\'IBAN', () => {
  test('D1. des IBAN valides de plusieurs pays, avec ou sans espaces et casse', () => {
    for (const i of [IBAN, IBAN2, 'DE89370400440532013000', 'GB82WEST12345698765432', 'ES9121000418450200051332', 'IT60X0542811101000000123456', 'NL91ABNA0417164300', 'BE68539007547034', 'CH9300762011623852957', 'LU280019400644750000']) assert.equal(ibanValide(i), true, i);
    assert.equal(ibanValide('fr76 3000 6000 0112 3456 7890 189'), true);
    assert.equal(normaliserIban('fr76 3000-6000'), 'FR7630006000');
  });
  test('D2. clé fausse, longueur fausse, pays inconnu, vide, trop court : invalide', () => {
    for (const i of ['FR7630006000011234567890188', 'FR76300060000112345678901', 'ZZ7630006000011234567890189', '', '1234']) assert.equal(ibanValide(i), false, i);
    assert.equal(normaliserIban(''), null); assert.equal(normaliserIban(null), null);
  });
  test('D3. affichage par groupes de 4', () => { assert.equal(ibanLisible('FR7630006000011234567890189'), 'FR76 3000 6000 0112 3456 7890 189'); });
});

describe('E. dates', () => {
  test('E1. une date sans heure est écrite telle quelle (jamais décalée) ; un horodatage est converti en date de Paris ; vide = tiret', () => {
    assert.equal(dateFr('2026-11-05'), '05/11/2026');
    assert.equal(dateFr('2026-11-22T23:30:00Z'), '23/11/2026');
    assert.equal(dateFr(null), '—');
  });
});


describe('A35. les fournisseurs sans IBAN sont aussi dans la liste', () => {
  const fiches = [{ id: 'fo', siren: '830825741', nom: 'Point P' }, { id: 'fo-sans', siren: '900000009', nom: 'Bois Sans Iban' }];
  test('A35-3a. une fiche sans aucun IBAN donne une ligne : aucun IBAN, rangée après les autres', () => {
    const r = fournisseursDepuis(lignesIban([ligne()]), fiches);
    assert.deepEqual(r.map((f) => f.cle), ['fo', 'fo-sans']);
    const sans = r[1];
    assert.deepEqual(sans.ibans, []); assert.equal(sans.montre, null); assert.equal(sans.autres, 0);
    assert.equal(sans.nbFactures, null); assert.equal(sans.nom, 'Bois Sans Iban'); assert.equal(sans.siren, '900000009');
  });
  test('A35-3b. un fournisseur qui a des IBAN n’est jamais en double ; sans fiches, rien ne change', () => {
    assert.equal(fournisseursDepuis(lignesIban([ligne()]), [fiches[0]]).length, 1);
    assert.equal(fournisseursDepuis(lignesIban([ligne()])).length, 1);
    assert.equal(fournisseursDepuis([], fiches).length, 2);
  });
  test('A35-3c. compteur, recherche, filtre, tri et export comptent le fournisseur sans IBAN', () => {
    const r = fournisseursDepuis(lignesIban([ligne()]), fiches);
    assert.equal(texteCompteur(r), '2 fournisseurs');
    assert.deepEqual(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, recherche: 'bois' }).map((f) => f.cle), ['fo-sans']);
    assert.deepEqual(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, recherche: '900000009' }).map((f) => f.cle), ['fo-sans']);
    assert.deepEqual(trierFournisseurs(r, { critere: 'nom', sens: 'asc' }).map((f) => f.cle), ['fo-sans', 'fo']);
    assert.deepEqual(trierFournisseurs(r, { critere: 'factures', sens: 'desc' }).map((f) => f.cle), ['fo', 'fo-sans']); // nombre inconnu : en dernier
    const lignesCsv = fournisseursCsv(r).split('\r\n').filter(Boolean);
    assert.equal(lignesCsv.length, 3);
    assert.equal(lignesCsv[2], 'Bois Sans Iban;900000009;;;;;;;"Total dépensé : pas disponible pour l’instant ; Surcoût : pas disponible pour l’instant";;;;;;;;'); // trois dernières colonnes vides : nom court, négociations
  });
});

// A48 et A49 (29/11/2026, migration 028) : IBAN saisi à la main (RIB reçu à part) et « + Fournisseur » avant toute facture. IBAN et SIREN d'essai inventés (banque 199xx).
describe('A49 nouveau fournisseur (sans IBAN depuis le 12/12/2026)', () => {
  test('A49-2 saisie de « + Fournisseur » : SIREN ou SIRET obligatoire et clé contrôlée, nom obligatoire, e-mail contrôlé ; plus d’IBAN ni de case', () => {
    const bon = { numero: '123 456 782', nom: ' Matériaux Essai ', ville: 'Valmoran', email: '' };
    assert.equal(verifierNouveauFournisseur(bon), null);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '' }), MESSAGES_NOUVEAU.numero);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '12345' }), MESSAGES_NOUVEAU.longueur);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '123456789' }), MESSAGES_NOUVEAU.siren);
    assert.equal(verifierNouveauFournisseur({ ...bon, numero: '12345678200011' }), MESSAGES_NOUVEAU.siret);
    assert.equal(verifierNouveauFournisseur({ ...bon, nom: '  ' }), MESSAGES_NOUVEAU.nom);
    assert.equal(verifierNouveauFournisseur({ ...bon, email: 'pas-un-email' }), MESSAGES_NOUVEAU.email);
    assert.equal(verifierNouveauFournisseur({ ...bon, iban: 'FR7619901000010000000000114', verifie: true }), null, 'un IBAN ou une case de vérification en trop n’est plus contrôlé');
    assert.deepEqual(Object.keys(MESSAGES_NOUVEAU).filter((k) => /iban|case/.test(k)), []);
    assert.ok(numeroValide('356000000') && numeroValide('35600000000048'), 'La Poste');
  });
  test('A49-3 corps de creer_fournisseur : chiffres seuls, facultatifs vides absents, jamais d’IBAN ni de case ; message sans état d’IBAN', () => {
    assert.deepEqual(corpsNouveauFournisseur({ numero: '123 456 782', nom: ' Matériaux Essai ', ville: '', email: '' }), { siren: '123456782', nom: 'Matériaux Essai' });
    assert.deepEqual(corpsNouveauFournisseur({ numero: '123456782', nom: 'X', ville: ' Valmoran ', email: 'compta@exemple.test', iban: 'fr76 1990 2000 0200 0000 0000 203', verifie: true }),
      { siren: '123456782', nom: 'X', ville: 'Valmoran', email: 'compta@exemple.test' });
    assert.throws(() => corpsNouveauFournisseur({ numero: '', nom: 'X' }), { message: MESSAGES_NOUVEAU.numero });
    assert.equal(messageCree('X'), 'Fournisseur ajouté : X');
  });
  test('A49-2 annuaire : jamais bloquant (panne, numéro invalide, Supabase → « ne répond pas ») ; trouvé : pré-remplissage ; établissement fermé signalé', async () => {
    const appels = [];
    const g = creerGestesFournisseur({ actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); if (corps.numero === '123456782') return { ok: true, disponible: true, trouve: true, nom: 'MATERIAUX ESSAI', ville: 'VALMORAN', actif: false }; throw new Error('panne'); } } });
    const r = await g.chercher('123 456 782');
    assert.equal(r.nom, 'MATERIAUX ESSAI');
    assert.match(texteAnnuaire(r), /pré-remplis/);
    assert.match(texteAnnuaire(r), /fermé/);
    assert.deepEqual(await g.chercher('12345678200029'), { disponible: false }); // SIRET de clé fausse : aucun appel
    assert.deepEqual(appels, [['chercher_entreprise', { numero: '123456782' }]]);
    assert.deepEqual(await creerGestesFournisseur({ actions: { appelerActionMetier: async () => { throw new Error('panne'); } } }).chercher('123456782'), { disponible: false });
    assert.match(texteAnnuaire({ disponible: false }), /ne répond pas/);
    assert.match(texteAnnuaire({ disponible: true, trouve: false }), /pas dans l’annuaire/);
    const supa = creerGestesFournisseur({ supabase: true, actions: { appelerActionMetier: async () => { throw new Error('jamais'); } } });
    assert.deepEqual(await supa.chercher('123456782'), { disponible: false });
    await assert.rejects(supa.creer({ numero: '123456782', nom: 'X' }), /Pas encore possible/);
  });
});


// Idée 33 (PR B, 01/12/2026) : la colonne « Surcoût sur un an » de la liste : tri, filtre, pastilles, export. Le montant vient d'une fonction injectée (les fonctions restent pures).
describe('S33. colonne « Surcoût sur un an » : tri, filtre, pastilles, export', () => {
  const r = fournisseursDepuis(lignesIban([ligne({ fournisseur_id: 'a', siren: '100000001', nom: 'Aciers' }), ligne({ fournisseur_id: 'b', siren: '100000002', nom: 'Béton' }),
    ligne({ fournisseur_id: 'c', siren: '100000003', nom: 'Chaux' }), ligne({ fournisseur_id: 'd', siren: '100000004', nom: 'Dalles' })], []));
  const montants = { a: 1234.5, b: 120, c: 0, d: null };
  const valeur = (f) => montants[f.cle] ?? null;
  const cles = (l) => l.map((f) => f.cle);

  test('S33-1 le tri « surcoût » va du plus gros au plus petit, un fournisseur sans montant toujours en dernier (dans les deux sens)', () => {
    assert.ok(CRITERES_TRI_FOURNISSEURS.some((c) => c.id === 'surcout'));
    assert.deepEqual(cles(trierFournisseurs(r, { critere: 'surcout', sens: 'desc' }, valeur)), ['a', 'b', 'c', 'd']);
    assert.deepEqual(cles(trierFournisseurs(r, { critere: 'surcout', sens: 'asc' }, valeur)), ['c', 'b', 'a', 'd']);
  });
  test('S33-2 le filtre « de … à … € » ne garde jamais un fournisseur sans montant ; un montant de 0 € (donné par la fonction) est gardé par « de 0 »', () => {
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '100' }, valeur)), ['a', 'b']);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutA: '200' }, valeur)), ['b', 'c']);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '0' }, valeur)), ['a', 'b', 'c']);
    assert.equal(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '5000' }, valeur).length, 0);
  });
  test('S33-2b avec le vrai montant de la vue : « 0 € (le moins cher) » n’a pas de montant, « de 0 » ne le garde pas ; un vrai surcoût est gardé', () => {
    const vue = (x) => ({ fournisseur_id: 'x', nb_articles: 2, nb_articles_groupe: 2, nb_articles_compares: 2, nb_plus_chers: 2, nb_plus_chers_moyen: 2, surcout_periode: 300, surcout_an: 300, surcout_periode_moyen: 100, surcout_an_moyen: 100, periode_mois: 12, mois_couverts: 12, ...x });
    const lignesReelles = { a: vue({}), b: vue({ nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }) };
    assert.equal(valeurSurcout(lignesReelles.b), null);
    assert.ok(valeurSurcout(lignesReelles.a) > 0);
    const reel = (f) => (lignesReelles[f.cle] ? valeurSurcout(lignesReelles[f.cle]) : null);
    assert.deepEqual(cles(filtrerFournisseurs(r, { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '0' }, reel)), ['a']);
  });
  test('S33-3 l’entonnoir de la colonne, le nombre de filtres, les pastilles et leur retrait suivent le filtre', () => {
    const c = { ...CRITERES_FOURNISSEURS_VIDES, surcoutDe: '100', surcoutA: '500' };
    assert.equal(colonneFiltreeFournisseur(c, 'surcout'), true);
    assert.equal(colonneFiltreeFournisseur(CRITERES_FOURNISSEURS_VIDES, 'surcout'), false);
    assert.equal(nombreFiltresFournisseurs(c), 2);
    const libelles = pastillesFournisseurs(c).map((p) => p.libelle);
    assert.equal(libelles.length, 2); assert.ok(libelles[0].startsWith('Surcoût d’au moins') && libelles[1].startsWith('Surcoût d’au plus'));
    assert.deepEqual(retirerCritereFournisseur(c, { cle: 'surcoutDe' }), { ...c, surcoutDe: '' });
  });
  test('S33-4 B7-export le fichier CSV : deux colonnes de chiffres (montant exact, virgule), VIDES quand le montant manque ; la raison en toutes lettres dans « Remarque », la dernière colonne', () => {
    const lignesVue = { a: { fournisseur_id: 'a', nb_articles: 3, nb_articles_groupe: 3, nb_articles_compares: 3, nb_plus_chers: 2, nb_plus_chers_moyen: 2, surcout_periode: 1200, surcout_an: 1234.5, surcout_periode_moyen: 600, surcout_an_moyen: 640, periode_mois: 12, mois_couverts: 12 } };
    const surcouts = { lues: true, ligneDe: (f) => lignesVue[f.cle] ?? null, periodeMois: 12 };
    const [a, , , d] = r;
    assert.deepEqual(cellulesSurcoutCsv(a, surcouts), [1234.5, 640, '']); // des nombres : le fichier les écrit avec deux décimales et la virgule ; rien à remarquer
    assert.deepEqual(cellulesSurcoutCsv(d, surcouts), ['', '', 'Surcoût : aucun achat sur 12 mois']); // F3 : colonnes vides, la raison (une seule fois) dans « Remarque »
    assert.deepEqual(cellulesSurcoutCsv(a, null), ['', '', 'Surcoût : pas disponible pour l’instant']); // F4 : lecture impossible
    // Relecture de la PR 911 : un zéro CONNU (« 0 € (le moins cher) », F1) écrit 0 dans la colonne (la remarque garde ses mots) ; vide seulement si la valeur manque.
    const moinsCher = { lues: true, ligneDe: () => ({ ...lignesVue.a, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: 0, surcout_an: 0, surcout_periode_moyen: 0, surcout_an_moyen: 0 }), periodeMois: 12 };
    assert.deepEqual(cellulesSurcoutCsv(a, moinsCher), [0, 0, 'Surcoût : 0 € (le moins cher)']);
    assert.match(fournisseursCsv([a], moinsCher), /;0,00;0,00;"Total dépensé : pas disponible pour l’instant ; Surcoût : 0 € \(le moins cher\)";;;;;;;;\r\n/);
    // Un seul des deux montants n'a pas de surcoût : la remarque dit lequel.
    const unSeul = { lues: true, ligneDe: () => ({ ...lignesVue.a, nb_plus_chers_moyen: 0, surcout_periode_moyen: null, surcout_an_moyen: null }), periodeMois: 12 };
    const [dernierU, moyenU, remarqueU] = cellulesSurcoutCsv(a, unSeul);
    assert.equal(dernierU, 1234.5); assert.equal(moyenU, 0); assert.equal(remarqueU, 'Surcoût au prix moyen : 0 € (le moins cher)'); assert.doesNotMatch(remarqueU, /dernier prix/); // un zéro connu : 0 dans la colonne
    for (const c of [cellulesSurcoutCsv(d, surcouts), cellulesSurcoutCsv(a, null), cellulesSurcoutCsv(a, unSeul)]) for (const v of c.slice(0, 2)) assert.ok(v === '' || typeof v === 'number', 'jamais de texte dans une colonne de chiffres');
    const csvComplet = fournisseursCsv([a], surcouts);
    assert.match(csvComplet, /;1234,50;640,00;Total dépensé : pas disponible pour l’instant;;;;;;;;\r\n/);
  });
});

// B1 (12/12/2026, relecture Fable) : la liste lit les IBAN sur les FACTURES (même règle que la fiche), plus la file « à vérifier » qui cachait les IBAN déjà vérifiés.
describe('B1. IBAN avec vérification active en base : toujours affiché', () => {
  const fiches = [{ id: 'fo', siren: '830825741', nom: 'Point P' }, { id: 'vide', siren: '900000009', nom: 'Sans IBAN' }];
  const fac = (id, iban, o = {}) => ({ id, fournisseur_siren: '830825741', iban_normalise: iban, statut: 'a_valider', date_facture: '2026-11-18', created_at: '2026-11-18T09:00:00Z', ...o });
  test('B1a. un IBAN lu sur une facture est affiché, même si une vérification active existe en base (rien d’autre n’est lu)', () => {
    const [f] = fournisseursDepuis(lignesIban(ibansLusSurLesFactures([fac('f1', IBAN), fac('f2', IBAN)], fiches)), fiches).filter((x) => x.fournisseurId === 'fo');
    assert.equal(f.montre.iban, IBAN); assert.equal(f.nbFactures, 2); assert.equal(f.ibans.length, 1);
  });
  test('B1b. même règle que la fiche : une facture refusée ne compte pas ; deux IBAN = « + 1 autre » ; sans facture, « – »', () => {
    const lues = ibansLusSurLesFactures([fac('f1', IBAN), fac('f2', IBAN2, { date_facture: '2026-11-25' }), fac('f3', IBAN3, { statut: 'refusee' })], fiches);
    assert.deepEqual(lues.map((l) => l.iban), [IBAN, IBAN2].map((i) => normaliserIban(i)).sort((a, b) => (lues.findIndex((l) => l.iban === a) - lues.findIndex((l) => l.iban === b))));
    const r = fournisseursDepuis(lignesIban(lues), fiches);
    assert.equal(r.find((x) => x.fournisseurId === 'fo').autres, 1);
    assert.equal(r.find((x) => x.fournisseurId === 'vide').montre, null);
  });
  test('B1c. la liste ne lit jamais la file « à vérifier » ni les vérifications d’IBAN', () => {
    const src = readFileSync(new URL('../js/modules/achatsfournisseurs/donnees.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /fournisseurs_a_verifier|ibans_confirmes|ibans_faux|ibans_saisis/);
  });
});

// PR LF-b (spec 13) : « Ce fournisseur vend » de la fiche fournisseur, règles pures (js/modules/achatscommun/fiche-fournisseur-logique.js).
describe('LF-b « Ce fournisseur vend » : fenêtre, ligne d’effet, refus', async () => {
  const { fenetreVend, texteEffetVend, messageRefusVend, TEXTES_VEND } = await import('../js/modules/achatscommun/fiche-fournisseur-logique.js');
  test('LF-b fenêtre vers « Autre chose » : N, M, note fixe ; N = 0 et M > 0 : « Aucune ligne ne quitte… » ; tout à 0 : pas de fenêtre ; illisible : notes seules', () => {
    const f = fenetreVend('services', { articles_listes: 2, articles_ranges: 1, articles_retires_par_reglage: 0 });
    assert.equal(f.phrase, '2 lignes déjà reçues de ce fournisseur vont quitter la liste des Articles.');
    assert.deepEqual(f.notes, ['1 reste dans la liste : déjà rangée dans un article interne (défais d’abord le rapprochement).', TEXTES_VEND.noteRester]);
    assert.equal(fenetreVend('services', { articles_listes: 0, articles_ranges: 3 }).phrase, 'Aucune ligne ne quitte la liste des Articles.');
    assert.equal(fenetreVend('services', { articles_listes: 0, articles_ranges: 0, articles_retires_par_reglage: 5 }), null);
    assert.deepEqual(fenetreVend('services', null), { titre: 'Passer ce fournisseur sur « Autre chose » ?', phrase: null, notes: [TEXTES_VEND.noteRester], illisible: true, n: null });
    assert.equal(fenetreVend('materiaux', { articles_retires_par_reglage: 0, articles_listes: 9 }), null);
    assert.deepEqual(fenetreVend('materiaux', null).notes, [TEXTES_VEND.noteRevenir]);
  });
  test('LF-b ligne d’effet et refus : « Réglage enregistré » sans nombre ; le message de la porte seulement s’il porte un code', () => {
    assert.equal(texteEffetVend('services', 1), '1 ligne retirée de la liste des Articles');
    assert.equal(texteEffetVend('materiaux', 4), '4 lignes revenues dans la liste des Articles');
    assert.equal(texteEffetVend('services', 0), 'Réglage enregistré');
    assert.equal(messageRefusVend(new Error('TypeError: x is undefined')), 'Le réglage n’a pas pu être enregistré. Réessaie.');
    assert.equal(messageRefusVend(Object.assign(new Error('Seule une personne change ce réglage.'), { code: 'personne_obligatoire' })), 'Seule une personne change ce réglage.');
    assert.equal(messageRefusVend({ code: 'champ_non_modifiable', message: 'x' }), 'Pas encore installé dans la base de cette maison.');
    assert.doesNotMatch(Object.values(TEXTES_VEND).join(' '), /\b(frais|charges?)\b/i);
  });
});
