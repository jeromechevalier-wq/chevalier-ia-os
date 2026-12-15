// « L'application Factures » (27/11/2026, maquette v3) : logique pure (js/modules/achatsfactures/logique-appli.js), lectures et actions avec un FAUX client (donnees-appli.js),
// et verrous écrits : durées des animations (les mêmes dans le code et la feuille de style), écouteurs du clavier retirés à la sortie du plein écran, règle générale dans les consignes.
// Aucun réseau, aucune donnée réelle. L'écran lui-même est vu dans un navigateur : tests/e2e/achatsfactures-appli.spec.js (un test par critère).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  DUREES, COURBE_ENTREE, VUES_APPLI, initiales, masquerIban, ibanLisible, sirenFacture, jourParis, fournisseursDuVolet, fournisseurDeFacture, etatFournisseurFacture,
  verifierChantierFiche, verifierChantierCreation, corpsCreationChantier, STATUT_NOUVEAU_CHANTIER, champsChantierModifies, semaineIso, chiffresTableau, libelleMois, delaiLisible, bilanDuJour, texteBilan, correspond,
  preparerModeEmploi, plusSelonModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi, OBJET_DU_VOLET,
} from '../js/modules/achatsfactures/logique-appli.js';
import { creerDonneesAppli } from '../js/modules/achatsfactures/donnees-appli.js';
// Le TEST (pas l'écran) lit le module Chantiers : il vérifie que la copie de logique-appli.js reste identique à l'original.
import { verifierChantier as verifierChantierOrigine, corpsCreationChantier as corpsCreationOrigine } from '../js/modules/achatschantiers/logique.js';
import { PHRASE_CODE_CHANTIER } from '../js/modules/achatscommun/cles-metier.js';
import { ibansDuFournisseur } from '../js/modules/achatscommun/fiche-fournisseur-logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const MAINTENANT = new Date('2026-11-27T10:00:00Z');
const IBAN_A = 'FR7630006000011234567890189';
const IBAN_B = 'FR1420041010050500013M02606';


describe('5, 6 et 8 fournisseurs du volet et fournisseur d\'une facture', () => {
  const lu = {
    fournisseurs: [{ id: 'fo2', siren: '500000021', nom: 'Zinc et Fer', statut: 'actif' }, { id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux', statut: 'actif' }],
    agences: [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }, { id: 'ag9', fournisseur_id: 'fo1', siret: null, nom_agence: 'Ancienne', ville: 'Valmoran', actif: false, fusionne_dans: 'ag1' }],
    factures: [
      { id: 'a', fournisseur_siren: '500000005', date_facture: '2026-11-20', statut: 'a_valider', email_expediteur: null, iban_normalise: null },
      { id: 'b', fournisseur_siren: '500000005', date_facture: '2026-10-02', statut: 'acceptee', email_expediteur: 'compta@point-q.example', iban_normalise: IBAN_A },
    ],
  };
  test('A46-1 l’adresse d’une agence est celle lue sur sa facture la plus récente (analyse lue) ; sinon null', () => {
    const avec = { ...lu, factures: [...lu.factures,
      { id: 'c', fournisseur_siren: '500000005', etablissement_id: 'ag1', date_facture: '2026-11-21', statut: 'a_valider', extraction: { fournisseur: { adresse: ' 3 rue des essais\n75000 Valmoran ' } } },
      { id: 'd', fournisseur_siren: '500000005', etablissement_id: 'ag1', date_facture: '2026-09-01', statut: 'a_valider', extraction: { fournisseur: { adresse: 'Ancienne adresse' } } }] };
    const [pq] = fournisseursDuVolet(avec, MAINTENANT);
    assert.equal(pq.agences[0].adresseLue, '3 rue des essais, 75000 Valmoran');
    const [sans] = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(sans.agences[0].adresseLue, null);
    assert.equal(fournisseursDuVolet({ ...lu, factures: null }, MAINTENANT)[0].agences[0].adresseLue, null);
  });
  test('6 une fiche par fournisseur, triée par nom : agences (sans les fusionnées), IBAN vu sur les factures, nombre de factures, dernière facture ; l’e-mail n’est JAMAIS repris d’une facture (PR A d’Achats, A.5)', () => {
    const [pq, zf] = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(pq.nom, 'Point Q Matériaux');
    assert.deepEqual(pq.agences.map((a) => a.id), ['ag1']);
    assert.equal(pq.iban, IBAN_A);
    assert.deepEqual(pq.ibans.map((i) => i.iban), [IBAN_A]);
    assert.equal(pq.nbFactures, 2);
    assert.equal(pq.derniere, '2026-11-20');
    assert.equal(pq.email, null, 'la facture « b » porte une adresse d’envoi : elle n’est plus prise comme e-mail du fournisseur');
    assert.equal(pq.changement, undefined, 'plus de « IBAN changé »');
    assert.equal(zf.nbFactures, 0);
    assert.equal(zf.iban, null);
    assert.deepEqual(zf.ibans, []);
  });
  test('6 lectures facultatives en échec : « non lu » au lieu d\'un chiffre inventé', () => {
    const [pq] = fournisseursDuVolet({ ...lu, factures: null }, MAINTENANT).filter((x) => x.id === 'fo1');
    assert.equal(pq.ibansLus, false);
    assert.equal(pq.nbFactures, null);
    assert.equal(pq.derniere, null);
    assert.equal(pq.iban, null);
  });
  test('6 l\'IBAN montré est celui de la facture non refusée la plus récente ; un IBAN vu seulement sur une facture refusée n\'est pas montré', () => {
    const refusee = { id: 'r', fournisseur_siren: '500000005', date_facture: '2026-11-25', statut: 'refusee', email_expediteur: null, iban_normalise: IBAN_B };
    const [pq] = fournisseursDuVolet({ ...lu, factures: [...lu.factures, refusee] }, MAINTENANT).filter((x) => x.id === 'fo1');
    assert.equal(pq.iban, IBAN_A);
    assert.deepEqual(pq.ibans.map((i) => i.iban), [IBAN_A]);
  });

  test('C6 SIREN non lu : repli sur l\'agence reliée (agence → fournisseur), puis sur le nom exact ; sinon « non reconnu », jamais « nouveau » ; un SIREN lu mais inconnu ne se rattrape pas par le nom', () => {
    const liste = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, etablissement_id: 'ag1', fournisseur: 'Nom mal lu' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, fournisseur: ' point q MATERIAUX ' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: { fournisseur: { nom: 'Zinc et Fer', siret: null, siren: null } } }, liste).id, 'fo2');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Point Q' }, liste), null); // nom EXACT seulement
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999', fournisseur: 'Point Q Matériaux' }, liste), null); // même nom, autre SIREN : pas la même entreprise
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999', etablissement_id: 'ag1' }, liste).id, 'fo1'); // l'agence reliée fait foi
    const homonymes = [...liste, { ...liste[0], id: 'fo3', siren: '500000039' }];
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, fournisseur: liste[0].nom }, homonymes), null); // deux fournisseurs du même nom : on ne devine pas
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: '500000005' }, liste).etat, 'connu');
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: '999999999' }, liste), { etat: 'nouveau', fournisseur: null });
    assert.deepEqual(etatFournisseurFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Inconnu au bataillon' }, liste), { etat: 'non-reconnu', fournisseur: null });
    assert.equal(etatFournisseurFacture({ fournisseur_siren: null, extraction: null, fournisseur: 'Zinc et Fer' }, liste).fournisseur.id, 'fo2');
  });
  test('5 et 8 le fournisseur d\'une facture se trouve par son SIREN (colonne, sinon lecture automatique) ; SIREN inconnu, ou ni SIREN ni nom : null', () => {
    const liste = fournisseursDuVolet(lu, MAINTENANT);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '500000005' }, liste).id, 'fo1');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: { fournisseur: { siret: '50000002100005' } } }, liste).id, 'fo2');
    assert.equal(fournisseurDeFacture({ fournisseur_siren: '999999999' }, liste), null);
    assert.equal(fournisseurDeFacture({ fournisseur_siren: null, extraction: null }, liste), null);
    assert.equal(sirenFacture({ fournisseur_siren: '123456789' }), '123456789');
  });
  test('I4 (13/12/2026) un IBAN masqué ou tronqué sur une facture n’est pas un IBAN du fournisseur (même règle que le contrôle de la facture)', () => {
    const f = (id, iban) => ({ id, statut: 'a_valider', iban_normalise: iban, date_facture: '2026-11-01' })
    assert.deepEqual(ibansDuFournisseur([f('1', 'FR763000370866'), f('2', 'FR76XXXXXXXXXXXXXXXXXXXXX189')]), [])
    assert.deepEqual(ibansDuFournisseur([f('1', 'FR763000370866'), f('2', IBAN_A)]).map((x) => x.iban), [IBAN_A])
  })
  test('6 petits outils : initiales, IBAN masqué (jamais entier dans une liste), IBAN lisible, recherche sans accents', () => {
    assert.equal(initiales('Point Q Matériaux'), 'PM');
    assert.equal(initiales('Électricité du Sud'), 'ÉS');
    assert.equal(initiales(''), '?');
    assert.equal(masquerIban(IBAN_A), 'FR76 •••• 0189');
    assert.equal(masquerIban(null), '—');
    assert.equal(ibanLisible('fr76 3000 6000011234567890189'), 'FR76 3000 6000 0112 3456 7890 189');
    assert.equal(correspond('Électro Services', 'electro'), true);
    assert.equal(correspond('Électro Services', 'bois'), false);
  });
});

describe('6 fiche chantier : seulement ce qui a changé part au serveur', () => {
  const origine = { id: 'c1', nom: 'Villa Orvaline', code: 'CH-1', client: 'Client fictif', adresse: null };
  test('6 contrôle de forme (nom obligatoire, longueurs) et champs modifiés (un texte vidé = null) ; A40 : le code n\'est ni contrôlé ni envoyé', () => {
    assert.equal(verifierChantierFiche({ nom: ' ', code: 'CH-1', client: '', adresse: '' }), 'Le nom du chantier est obligatoire.');
    assert.equal(verifierChantierFiche({ nom: 'A', code: '', client: '', adresse: '' }), null);
    assert.match(verifierChantierFiche({ nom: 'x'.repeat(201), code: 'C', client: '', adresse: '' }), /trop long/);
    assert.equal(verifierChantierFiche({ nom: 'Villa', code: 'CH-1', client: '', adresse: '' }), null);
    assert.deepEqual(champsChantierModifies(origine, { nom: 'Villa Orvaline', code: 'CH-1', client: 'Client fictif', adresse: '' }), {});
    assert.deepEqual(champsChantierModifies(origine, { nom: ' Villa Neuve ', code: 'CH-1', client: '', adresse: '2 rue des essais' }), { nom: 'Villa Neuve', client: null, adresse: '2 rue des essais' });
    assert.deepEqual(champsChantierModifies(origine, { nom: 'Villa Orvaline', code: 'CH-2', client: 'Client fictif', adresse: '' }), {}, 'A40 : un code changé ne part jamais');
  });
});

describe('2 et 10 tableau de bord des factures et bilan de fin de pile', () => {
  const f = (o) => ({ fournisseur: 'Point Q Matériaux', statut: 'acceptee', montant_ttc: 120, type_document: 'facture', archivee_le: null, created_at: '2026-11-20T08:00:00Z', date_decision: '2026-11-22T08:00:00Z', ...o });
  const factures = [
    f({ id: 1 }), f({ id: 2, fournisseur: 'Zinc et Fer', montant_ttc: 1000, date_decision: '2026-11-27T09:00:00Z', created_at: '2026-11-26T09:00:00Z' }),
    f({ id: 3, statut: 'refusee', date_decision: '2026-11-27T09:30:00Z' }), f({ id: 4, statut: 'a_valider', date_decision: null }), f({ id: 5, statut: 'a_valider', date_decision: null, archivee_le: '2026-11-01T00:00:00Z' }),
    f({ id: 6, date_decision: '2026-10-30T08:00:00Z', montant_ttc: 999 }), f({ id: 7, type_document: 'avoir', montant_ttc: 20, date_decision: '2026-11-23T08:00:00Z' }),
  ];
  test('2 chiffres du mois : à valider (hors archives), validées, refusées, montant (avoir en négatif), délai moyen, top 3, quatre semaines', () => {
    const c = chiffresTableau(factures, MAINTENANT);
    assert.equal(c.mois, '2026-11');
    assert.equal(libelleMois(c.mois), 'Novembre 2026');
    assert.equal(c.aValider, 1);
    assert.equal(c.accepteesMois, 3);
    assert.equal(c.refuseesMois, 1);
    assert.equal(c.centimesMois, 12000 + 100000 - 2000);
    assert.deepEqual(c.top3, [{ nom: 'Zinc et Fer', centimes: 100000 }, { nom: 'Point Q Matériaux', centimes: 10000 }]);
    assert.deepEqual(c.semaines.map((s) => s.libelle), ['S45', 'S46', 'S47', 'S48']);
    assert.deepEqual(c.semaines.map((s) => s.centimes), [0, 0, 12000, 100000 - 2000]); // le 22/11 est un dimanche (S47), l'avoir du 23/11 un lundi (S48)
    assert.ok(Math.abs(c.delaiMoyenJours - (2 + 1 + 3) / 3) < 1e-9);
  });
  test('2 cas vide : tout à zéro, délai « — » (jamais un nombre inventé)', () => {
    const c = chiffresTableau([], MAINTENANT);
    assert.deepEqual([c.aValider, c.accepteesMois, c.refuseesMois, c.centimesMois, c.delaiMoyenJours, c.top3.length], [0, 0, 0, 0, null, 0]);
    assert.equal(delaiLisible(null), '—');
    assert.equal(delaiLisible(1.8), '1,8 jour');
    assert.equal(delaiLisible(2), '2 jours');
  });
  test('2 semaine ISO et jour de Paris', () => {
    assert.deepEqual(semaineIso('2026-11-27'), { annee: 2026, semaine: 48 });
    assert.deepEqual(semaineIso('2027-01-01'), { annee: 2026, semaine: 53 });
    assert.equal(jourParis('2026-11-27T23:30:00Z'), '2026-11-28');
    assert.equal(jourParis('2026-11-27'), '2026-11-27');
    assert.equal(jourParis(null), null);
  });
  test('10 bilan du jour : décisions du jour seulement, phrase au singulier et au pluriel, rien de traité', () => {
    const b = bilanDuJour(factures, MAINTENANT);
    assert.deepEqual(b, { acceptees: 1, refusees: 1, centimes: 100000 });
    assert.match(texteBilan(b), /^2 factures traitées aujourd’hui · 1 validée \(1[\s ]000,00[\s ]€\) · 1 refusée$/u);
    assert.equal(texteBilan({ acceptees: 0, refusees: 0, centimes: 0 }), 'Aucune facture traitée aujourd’hui.');
    assert.match(texteBilan({ acceptees: 2, refusees: 0, centimes: 24000 }, 'pendant cette séance'), /^2 factures traitées pendant cette séance · 2 validées/);
  });
});

describe('lectures et actions du volet (faux client : aucune table nouvelle, seulement des actions qui existent)', () => {
  function faux({ panne = [] } = {}) {
    const lectures = []; const appels = [];
    const tables = {
      fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux', statut: 'actif' }],
      etablissements_fournisseur: [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }],
      factures: [], chantiers: [{ id: 'c2', nom: 'Zed', archive: false }, { id: 'c1', nom: 'Alpha', archive: true }],
      articles_fournisseur: [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'R-1', designation: 'Ciment', unite: 'sac' }],
    };
    const client = { lire: async (table, options) => { lectures.push({ table, options }); if (panne.includes(table)) throw new Error('panne'); return { lignes: tables[table] ?? [], tronque: false, message: '' }; } };
    const actions = { appelerActionMetier: async (action, champs) => { appels.push({ action, champs }); return { ok: true, agence_id: 'ag2' }; } };
    return { d: creerDonneesAppli({ client, actions }), lectures, appels };
  }
  test('3 fournisseurs : tables déjà lues par les écrans Achats, colonnes nommées et tri ; agences et factures facultatifs (échec = vide ou null) ; plus aucune table d’IBAN', async () => {
    const { d, lectures } = faux();
    const lu = await d.lireFournisseurs();
    assert.equal(lu.fournisseurs.length, 1);
    assert.equal(lu.agences.length, 1);
    assert.equal(lu.ibans, undefined);
    assert.equal(lu.faux, undefined);
    for (const l of lectures) { assert.ok(Array.isArray(l.options.colonnes) && l.options.colonnes.length > 0 && !l.options.colonnes.includes('*'), l.table); assert.ok(l.options.tri?.length, l.table); }
    assert.ok(!lectures.some((l) => /^ibans_/.test(l.table)), 'aucune lecture des tables d’IBAN');
    const panne = await faux({ panne: ['factures'] }).d.lireFournisseurs();
    assert.equal(panne.factures, null);
    await assert.rejects(() => faux({ panne: ['fournisseurs'] }).d.lireFournisseurs());
  });

  test('3 chantiers non archivés seulement ; articles avec le nom de leur fournisseur', async () => {
    const { d } = faux();
    assert.deepEqual((await d.lireChantiers()).map((c) => c.id), ['c2']);
    assert.deepEqual(await d.lireArticles(), [{ id: 'ar1', fournisseur_id: 'fo1', reference: 'R-1', designation: 'Ciment', unite: 'sac', fournisseur: 'Point Q Matériaux' }]);
  });
  test('6, 7, 8 et PC2 écritures : `creer_agence`, `creer_chantier` (statut « en préparation », code vide non envoyé), `modifier_chantier` (rien d\'envoyé si rien n\'a changé) ; jamais d\'identité dans le corps', async () => {
    const { d, appels } = faux();
    await d.creerFournisseur({ nom_fournisseur: ' Zinc et Fer ', siret: '500 000 021 00005', siren: '', nom_agence: 'Agence Sud', ville: 'Valmoran' });
    await d.creerChantier({ nom: ' Villa Fictive ', code: '', client: ' Client Fictif ', adresse: '' });
    assert.equal(d.gestesIban, undefined, 'plus de geste IBAN');
    const origine = { id: 'c1', nom: 'Villa', code: 'CH-1', client: null, adresse: null };
    assert.equal(await d.enregistrerChantier(origine, { nom: 'Villa', code: 'CH-1', client: '', adresse: '' }), false);
    assert.equal(await d.enregistrerChantier(origine, { nom: 'Villa 2', code: 'CH-1', client: '', adresse: '' }), true);
    assert.deepEqual(appels, [
      { action: 'creer_agence', champs: { nom_fournisseur: 'Zinc et Fer', siret: '50000002100005', nom_agence: 'Agence Sud', ville: 'Valmoran' } },
      { action: 'creer_chantier', champs: { nom: 'Villa Fictive', statut: 'en_preparation', client: 'Client Fictif' } },
      { action: 'modifier_chantier', champs: { id: 'c1', champs: { nom: 'Villa 2' } } },
    ]);
    assert.doesNotMatch(JSON.stringify(appels), /email|uid|utilisateur/);
  });
});

describe('verrous écrits', () => {
  const css = lire('css/achatsfactures-appli.css');
  const appli = lire('js/modules/achatsfactures/appli.js');
  test('11 durées des animations : les mêmes dans le code (DUREES) et dans la feuille de style, celles de la maquette', () => {
    assert.deepEqual({ ...DUREES }, { tampon: 350, sortie: 700, passer: 550, entree: 450, annuler: 3200, pulse: 500, fin: 500 });
    assert.equal(COURBE_ENTREE, 'cubic-bezier(.2,.8,.2,1)');
    assert.match(css, /\.af-sort-valide \.af-tampon-v, \.af-sort-refuse \.af-tampon-r \{ animation: af-tampon \.35s ease forwards; \}/);
    assert.match(css, /@keyframes af-tampon \{ to \{ opacity: 1; transform: rotate\(-12deg\) scale\(1\); \} \}/);
    assert.match(css, /\.af-tampon \{[^}]*transform: rotate\(-12deg\) scale\(1\.6\)/);
    assert.match(css, /animation: af-sort-gauche \.7s ease forwards/);
    assert.match(css, /\.af-sort-passe \.af-carte \{ animation: af-sort-bas \.55s ease forwards; \}/);
    assert.match(css, /\.af-carte\.af-entre \{ animation: af-entre \.45s cubic-bezier\(\.2,\.8,\.2,1\); \}/);
    assert.match(css, /\.af-pastille\.af-pulse \{ animation: af-pulse \.5s ease; \}/);
    assert.match(css, /@keyframes af-pulse \{ 40% \{ transform: scale\(1\.18\); \} \}/);
    assert.match(css, /\.af-fin \{[^}]*animation: af-entre \.5s ease/);
  });
  test('11 animations réduites : la feuille les coupe et le code n\'attend pas', () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation: none !important/);
    assert.match(lire('js/modules/achatsfactures/pile.js'), /if \(reduireAnimations\(\) \|\| !courant\) \{ puis\(\); return; \}/);
  });
  test('11 feuille de l\'appli : aucune couleur écrite en dur (seulement les variables des thèmes), aucune taille ni poids de texte en dur', () => {
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(css, /rgba?\(/);
    assert.doesNotMatch(css, /font-size: *\d+px|font-weight: *[5-9]00\b|font: *[^;}]*?\b\d+px\b/);
  });
  test('9 plein écran : chaque écouteur posé à l\'entrée du mode est retiré à la sortie, et l\'arrêt de l\'écran sort du mode', () => {
    for (const evenement of ['keydown', 'fullscreenchange']) {
      const poses = [...appli.matchAll(new RegExp(`document\\.addEventListener\\('${evenement}', (\\w+)(, true)?\\)`, 'g'))].map((m) => `${m[1]}${m[2] ?? ''}`);
      const retires = [...appli.matchAll(new RegExp(`document\\.removeEventListener\\('${evenement}', (\\w+)(, true)?\\)`, 'g'))].map((m) => `${m[1]}${m[2] ?? ''}`);
      assert.equal(poses.length, 1, evenement);
      assert.deepEqual(retires, poses, evenement);
    }
    assert.match(appli, /arrets\.push\(\(\) => \{ sortirFocus\(\{ sansFocus: true \}\); pile\.arreter\(\); volet\.arreter\(\); \}\);/);
    assert.doesNotMatch(appli, /window\.addEventListener/);
  });
  test('C1 double clic sur « Annuler » : le message fermé ne rejoue pas son action, et la pile garde les annulations en cours ; le bilan de la séance ne descend jamais sous zéro', () => {
    const pile = lire('js/modules/achatsfactures/pile.js');
    assert.match(lire('js/os/ui.js'), /let joue = false;[^\n]*\n  let ferme = false;/);
    assert.match(lire('js/os/ui.js'), /onclick: \(\) => \{ if \(joue\) return; joue = true; fermer\(\); action\.surClic\(\); \}/);
    assert.match(pile, /if \(annulations\.includes\(id\) \|\| !traitees\.has\(id\)\) return;\n    annulations\.push\(id\);/);
    assert.match(pile, /seance\.acceptees = Math\.max\(0, seance\.acceptees - 1\)/);
    assert.match(pile, /seance\.refusees = Math\.max\(0, seance\.refusees - 1\)/);
  });
  test('C5 volet : l\'écouteur de la touche Échap et le blocage du défilement posés à l\'ouverture sont retirés à la fermeture et à l\'arrêt de l\'écran', () => {
    const volet = lire('js/modules/achatsfactures/volet.js');
    assert.equal([...volet.matchAll(/document\.addEventListener\('keydown', surTouche, true\)/g)].length, 1);
    assert.match(volet, /const liberer = \(\) => \{ document\.removeEventListener\('keydown', surTouche, true\); document\.documentElement\.classList\.remove\(CLASSE_PAGE_FIGEE\); \};/);
    assert.match(volet, /remplir\(corps\);\n    liberer\(\);/);
    assert.match(volet, /arreter: \(\) => \{ vivant = false; ficheFournisseur\.liberer\(\); liberer\(\); \}/);
    assert.match(css, /html\.af-volet-ouvert \{ overflow: hidden; \}/);
    assert.match(css, /\.af-haut \{[^}]*padding-top: var\(--af-encoche\)/);
    assert.match(css, /--af-encoche: env\(safe-area-inset-top, 0px\)/);
  });
  test('1 routes de l\'appli et coque : pile, tableau, réglages ; la coque cache son menu sur ces trois écrans seulement', () => {
    assert.deepEqual([...VUES_APPLI], ['pile', 'tableau', 'reglages']);
    const coque = lire('js/os/shell.js');
    assert.match(coque, /export const PAGES_APPLICATION = \['achatsfactures\/pile', 'achatsfactures\/tableau', 'achatsfactures\/reglages'\];/);
    assert.match(coque, /coquille\.classList\.toggle\('mode-appli', modeAppli\);/);
    assert.match(lire('css/os.css'), /\.coquille\.mode-appli \.menu, \.coquille\.mode-appli \.barre-haut, \.coquille\.mode-appli \.voile-menu \{ display: none; \}/);
  });
  test('12 la règle générale des applications de module est écrite dans docs/consignes-ui.md', () => {
    const doc = lire('docs/consignes-ui.md');
    const debut = doc.indexOf('## Applications de module : le même haut de page partout (27/11/2026)');
    assert.ok(debut > 0, 'titre de la règle absent');
    const regle = doc.slice(debut, doc.indexOf('\n## ', debut + 5));
    assert.ok(/en haut à gauche[^\n]*🏠 › nom de l’appli/i.test(regle), 'maison › nom de l’appli, en haut à gauche');
    assert.ok(/en haut à droite[^\n]*icône statistiques[^\n]*roue dentée/i.test(regle), 'statistiques puis roue dentée, en haut à droite');
    assert.ok(regle.includes('ne montrent QUE cette appli'), 'menu et réglages : seulement cette appli');
  });
});

// PR 2b (27/11/2026) : le « + » et les champs cadenassés (avec leur phrase) sont lus dans le MODE D'EMPLOI de la base (migration 013) ; la base fait foi.
// Sans mode d'emploi (ancienne base, migrations pas appliquées, porte pas republiée : 403), l'écran reste exactement comme avant.
describe('Mode d’emploi de la base (PR 2b)', () => {
  const PHRASE = 'Phrase fictive du cadenas, écrite par la base.';
  const OBJETS = [{ objet: 'chantiers', creer: true, phrase_sans_creer: null }, { objet: 'fournisseurs', creer: false, phrase_sans_creer: 'Phrase fictive : on ne crée pas ici.' }];
  const CHAMPS = [
    { objet: 'chantiers', champ: 'nom', modifiable: 'non', phrase_cadenas: PHRASE, archive_le: null },
    { objet: 'chantiers', champ: 'code', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
    { objet: 'chantiers', champ: 'client', modifiable: 'non', phrase_cadenas: PHRASE, archive_le: '2026-11-27T00:00:00Z' }, // archivée : ignorée
    { objet: 'chantiers', champ: 'statut', modifiable: 'oui', phrase_cadenas: null, archive_le: null },
  ];
  const LIGNES = [
    { cle: 'nom', champBase: 'nom', libelle: 'Nom', valeur: 'A', modifiable: true }, { cle: 'code', champBase: 'code', libelle: 'Code', valeur: 'B', modifiable: true },
    { cle: 'client', champBase: 'client', libelle: 'Client', valeur: 'C', modifiable: true }, { cle: 'statut', champBase: 'statut', libelle: 'Statut', valeur: 'D' },
    { cle: 'resume', libelle: 'Résumé', valeur: 'E' },
  ];

  test('MD2 la base fait foi : un champ « non » est fermé avec sa phrase ; « oui » ne rouvre jamais un champ que l’écran ne sait pas écrire ; le « + » suit la base', () => {
    const mode = preparerModeEmploi(OBJETS, CHAMPS);
    const l = lignesSelonModeEmploi(mode, 'chantiers', LIGNES);
    assert.deepEqual(l.map((x) => [x.cle, !!x.modifiable, x.cadenas ?? null]), [['nom', false, PHRASE], ['code', false, PHRASE_CODE_CHANTIER], ['client', true, null], ['statut', false, null], ['resume', false, null]]);
    assert.deepEqual(plusSelonModeEmploi(mode, 'fournisseurs', true), { montrer: false, phrase: 'Phrase fictive : on ne crée pas ici.' });
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', true), { montrer: true, phrase: null }, 'la base autorise, et l’écran a « + Chantier » (28/11/2026) : il apparaît');
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', false), { montrer: false, phrase: null }, 'une liste sans « + » à l’écran (Articles) : rien n’apparaît, même si la base autorise');
    assert.deepEqual(plusSelonModeEmploi(mode, 'articles_fournisseur', true), { montrer: true, phrase: null }, 'pas de ligne pour cette table : comme avant');
    assert.equal(OBJET_DU_VOLET.articles, 'articles_fournisseur');
  });

  test('MD3 sans mode d’emploi : les lignes et le « + » restent exactement comme avant', () => {
    for (const mode of [null, preparerModeEmploi([], []), preparerModeEmploi(null, null)]) {
      // A40 : seul le code d'un chantier change (figé dans l'écran, avec ou sans mode d'emploi) ; une liste sans code revient intacte (même objet).
      const sansCode = LIGNES.filter((l) => l.cle !== 'code');
      assert.equal(lignesSelonModeEmploi(mode, 'chantiers', sansCode), sansCode, 'même objet, rien de changé');
      assert.deepEqual(lignesSelonModeEmploi(mode, 'chantiers', LIGNES).map((l) => [l.cle, !!l.modifiable, l.cadenas ?? null]).find((x) => x[0] === 'code'), ['code', false, PHRASE_CODE_CHANTIER]);
      assert.deepEqual(plusSelonModeEmploi(mode, 'fournisseurs', true), { montrer: true, phrase: null });
    }
  });

  test('MD3 lecture : tables nommées, colonnes nommées, tables du volet seulement ; table absente, 403 « lecture refusée », tables vides ou lecture coupée = null, sans erreur', async () => {
    const lectures = [];
    const client = (comportement) => ({ lire: async (table, options) => { lectures.push({ table, options }); return comportement(table); } });
    const avec = creerDonneesAppli({ client: client((t) => ({ lignes: t === 'mode_emploi_objets' ? OBJETS : CHAMPS, tronque: false })), actions: {} });
    const mode = await avec.lireModeEmploi();
    assert.equal(mode.get('fournisseurs').creer, false);
    assert.deepEqual(lectures.map((x) => x.table).sort(), ['mode_emploi_champs', 'mode_emploi_objets']);
    for (const x of lectures) {
      assert.ok(x.options.colonnes.length && x.options.tri.length, 'colonnes et tri nommés');
      assert.deepEqual(x.options.filtres, [['objet', 'in', ['fournisseurs', 'chantiers', 'articles_fournisseur']]]);
    }
    const erreur = (statut) => Object.assign(new Error('refus'), { statut });
    for (const comportement of [() => { throw erreur(404); }, () => { throw erreur(403); }, () => ({ lignes: [], tronque: false }), () => ({ lignes: OBJETS, tronque: true })]) {
      assert.equal(await creerDonneesAppli({ client: client(comportement), actions: {} }).lireModeEmploi(), null);
    }
    // définitif (absent : 403, 404, vide) ou passager (réseau, lecture coupée : l'écran réessaiera à l'ouverture suivante)
    const essai = async (comportement) => creerDonneesAppli({ client: client(comportement), actions: {} }).lireModeEmploi({ essai: true });
    assert.deepEqual(await essai(() => { throw erreur(403); }), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => { throw erreur(404); }), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => ({ lignes: [], tronque: false })), { mode: null, definitif: true });
    assert.deepEqual(await essai(() => { throw new Error('réseau'); }), { mode: null, definitif: false });
    assert.deepEqual(await essai(() => { throw erreur(401); }), { mode: null, definitif: false }, 'badge périmé : passager');
    assert.deepEqual(await essai(() => ({ lignes: OBJETS, tronque: true })), { mode: null, definitif: false });
  });

  test('MD2 « tant_que_vide » ouvert tant que la valeur est vide ; une saisie ne garde que les champs que la base laisse modifier (fiche ouverte avant l’arrivée du mode d’emploi)', () => {
    const mode = preparerModeEmploi(OBJETS, [...CHAMPS, { objet: 'chantiers', champ: 'adresse', modifiable: 'tant_que_vide', phrase_cadenas: PHRASE, archive_le: null }]);
    const lignes = [{ cle: 'adresse', champBase: 'adresse', libelle: 'Adresse', valeur: '—', modifiable: true }];
    assert.equal(lignesSelonModeEmploi(mode, 'chantiers', lignes)[0].modifiable, true, 'vide : se remplit');
    assert.deepEqual(lignesSelonModeEmploi(mode, 'chantiers', [{ ...lignes[0], valeur: '1 rue fictive' }]).map((l) => [l.modifiable, l.cadenas]), [[false, PHRASE]], 'rempli : cadenassé');
    assert.deepEqual(saisieSelonModeEmploi(mode, 'chantiers', LIGNES, { nom: 'Saisi', code: 'X', client: 'Y' }), { client: 'Y' }, 'le nom cadenassé et le code (A40) ne sont jamais envoyés');
    assert.deepEqual(saisieSelonModeEmploi(null, 'chantiers', LIGNES, { nom: 'Saisi', code: 'X' }), { nom: 'Saisi' }, 'sans mode d’emploi : comme avant, sauf le code (A40, figé dans l’écran)');
  });
});

// Bouton « + Chantier » du volet (28/11/2026) : la logique copiée du module Chantiers, et les verrous écrits du volet. L'écran est vu dans tests/e2e/achatsfactures-appli.spec.js (PC1 à PC5).
describe('« + Chantier » dans le volet (PC1 à PC5)', () => {
  const volet = lire('js/modules/achatsfactures/volet.js');
  const SAISIES = [
    { nom: ' Villa Fictive ', code: '', client: '', adresse: '' },
    { nom: 'Villa', code: ' CH-9 ', client: ' Client ', adresse: ' 1 rue Fictive ' },
    { nom: '   ', code: '', client: '', adresse: '' },
    { nom: 'x'.repeat(201), code: '', client: '', adresse: '' },
    { nom: 'Villa', code: 'c'.repeat(41), client: '', adresse: '' },
    { nom: 'Villa', code: '', client: 'k'.repeat(201), adresse: '' },
    { nom: 'Villa', code: '', client: '', adresse: 'a'.repeat(301) },
  ];
  const complet = (c) => ({ ...c, statut: 'en_preparation', budget_ht: '', date_debut: '', date_fin_prevue: '' });

  test('PC2 contrôle de création : le code peut rester vide (la base l’attribue), le nom est obligatoire ; identique au module Chantiers (verifierChantier(c, true))', () => {
    assert.equal(verifierChantierCreation({ nom: 'Villa', code: '', client: '', adresse: '' }), null);
    assert.match(verifierChantierCreation({ nom: ' ', code: '', client: '', adresse: '' }), /obligatoire/);
    assert.match(verifierChantierCreation({ nom: 'Villa', code: 'c'.repeat(41), client: '', adresse: '' }), /code est trop long/, 'A40 : le code se saisit à la création, sa longueur est contrôlée');
    for (const c of SAISIES) assert.equal(verifierChantierCreation(c), verifierChantierOrigine(complet(c), true), JSON.stringify(c).slice(0, 60));
  });

  test('PC2 corps de `creer_chantier` : statut « en préparation », seulement les champs remplis ; identique au module Chantiers', () => {
    assert.equal(STATUT_NOUVEAU_CHANTIER, 'en_preparation');
    assert.deepEqual(corpsCreationChantier({ nom: ' Villa ', code: '', client: '', adresse: '' }), { nom: 'Villa', statut: 'en_preparation' });
    assert.deepEqual(corpsCreationChantier({ nom: 'Villa', code: ' CH-9 ', client: '', adresse: '' }), { nom: 'Villa', statut: 'en_preparation', code: 'CH-9' }, 'A40 : le code tapé à la création part');
    for (const c of SAISIES.slice(0, 2)) assert.deepEqual(corpsCreationChantier(c), corpsCreationOrigine(complet(c)));
  });

  test('PC1 / V8 le « + » suit la liste active : « + Fournisseur », « + Chantier », « + Article » (A18 : un article de référence, par une fenêtre) ; vrai sans mode d’emploi ; la phrase de la base quand elle dit non', () => {
    assert.match(volet, /const PLUS = \{ fournisseurs: \['nouveau-fournisseur', 'Fournisseur'\], chantiers: \['nouveau-chantier', 'Chantier'\], articles: \['nouvel-article', 'Article interne'\] \};/);
    assert.match(volet, /plusSelonModeEmploi\(modeEmploi, OBJET_DU_VOLET\[quoi\], !!PLUS\[quoi\]\)/);
    assert.match(volet, /const sansPlus = \(quoi\) => \{ if \(!PLUS\[quoi\]\) return null;/);
    // A49 : « + Fournisseur » ouvre la fenêtre commune derrière la porte ; chez Supabase, le formulaire d'avant.
    assert.match(volet, /onclick: \(\) => \(onglet === 'articles' \? void nouvelArticle\(\) : onglet === 'fournisseurs' && peutModifierFiches\(\) \? void nouveauFournisseur\(\) : ouvrirNouveau\(null, onglet\)\)/);
    assert.doesNotMatch(volet, /appelerActionMetier/, 'aucune écriture directe dans le volet : tout passe par donnees-appli.js');
    const mode = preparerModeEmploi([{ objet: 'chantiers', creer: false, phrase_sans_creer: 'Phrase fictive.' }], []);
    assert.deepEqual(plusSelonModeEmploi(mode, 'chantiers', true), { montrer: false, phrase: 'Phrase fictive.' });
    assert.deepEqual(plusSelonModeEmploi(null, 'chantiers', true), { montrer: true, phrase: null });
  });

  test('PC3 après la création : la liste est relue, la fiche s’ouvre par `chantier_id`, l’application est prévenue', () => {
    const bloc = volet.slice(volet.indexOf('function dessinerNouveauChantier'), volet.indexOf('// ------------------------------------------------------------ ouverture, fermeture'));
    assert.match(bloc, /await donnees\(\)\.creerChantier\(v\)/);
    assert.match(bloc, /await charger\('chantiers', true\)/);
    assert.match(bloc, /String\(x\.id\) === String\(id\)/);
    assert.match(bloc, /surEcriture\(\);/);
    assert.ok(bloc.indexOf("charger('chantiers', true)") < bloc.indexOf('surEcriture()'));
    assert.match(volet, /cache\[quoi\] = \{ etat: 'chargement', lignes: avant, perime: false \};\n    if \(vue !== 'nouveau'\) dessiner\(\);/, 'PC6 : la relecture ne refait jamais le formulaire de création');
    assert.match(bloc, /jeton === jetonNouveau/, 'PC7 : la fin d’un envoi n’agit que sur son formulaire');
    assert.match(bloc, /lignes\.find\(\(x\) => x\.nom === v\.nom\)/, 'PC3 bis : sans chantier_id, par le nom exact');
  });

  test('PC5 cas vide : la phrase de la liste des chantiers parle du bouton « + Chantier »', () => {
    assert.match(volet, /chantiers: 'Aucun chantier pour l’instant\. Ajoute le premier avec le bouton « \+ Chantier »\.'/);
  });
});




// ─── PR A18 (migration 021) : fiche fournisseur (nom, e-mail), agences, articles de référence ───
describe('V6 V7 V8 V10 A18 : logique et lectures des fiches modifiables', async () => {
  const L = await import('../js/modules/achatsfactures/logique-appli.js');
  test('V6 champsFournisseurModifies : seulement ce qui a changé ; l’e-mail compare la valeur SAISIE ; vidé = null ; contrôle du nom et de l’e-mail', () => {
    const fo = { id: 'fo1', nom: 'Point Q Matériaux', emailSaisi: null };
    assert.deepEqual(L.champsFournisseurModifies(fo, { nom: ' Point  Q Matériaux ', email: '' }), {}, 'rien n’a changé (espaces rangés)');
    assert.deepEqual(L.champsFournisseurModifies(fo, { nom: 'Point Q', email: 'compta@exemple.test' }), { nom: 'Point Q', email: 'compta@exemple.test' });
    assert.deepEqual(L.champsFournisseurModifies({ ...fo, emailSaisi: 'compta@exemple.test' }, { email: '' }), { email: null });
    assert.deepEqual(L.champsFournisseurModifies(fo, { email: 'compta@exemple.test' }), { email: 'compta@exemple.test' }, 'un champ cadenassé (absent de la saisie) n’est jamais envoyé');
    assert.equal(L.verifierFournisseurFiche({ nom: '  ', email: '' }), 'Le nom est obligatoire.');
    assert.equal(L.verifierFournisseurFiche({ nom: 'x'.repeat(201), email: '' }), 'Le nom est trop long (200 caractères au maximum).');
    assert.equal(L.verifierFournisseurFiche({ nom: 'Point Q', email: 'pas-une-adresse' }), 'Cette adresse e-mail n’est pas valide.');
    assert.equal(L.verifierFournisseurFiche({ nom: 'Point Q', email: 'compta@exemple.test' }), null);
  });
  test('V6 fournisseursDuVolet : seulement l’e-mail saisi (jamais celui d’une facture, A.5) ; emailsLus transmis', () => {
    const base = { fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q' }], agences: [], ibans: [], faux: [], factures: [{ id: 'f1', fournisseur_siren: '500000005', date_facture: '2026-11-01', email_expediteur: 'factures@pointq.exemple.test' }] };
    const [sans] = fournisseursDuVolet(base, MAINTENANT);
    assert.deepEqual([sans.emailSaisi, sans.emailFacture, sans.email, sans.emailsLus], [null, undefined, null, false]);
    const [avec] = fournisseursDuVolet({ ...base, emailsLus: true, fournisseurs: [{ ...base.fournisseurs[0], email: ' compta@exemple.test ' }] }, MAINTENANT);
    assert.deepEqual([avec.emailSaisi, avec.email, avec.emailsLus], ['compta@exemple.test', 'compta@exemple.test', true]);
  });
  test('V7 agences : contrôle (SIRET de 14 chiffres, du SIREN du fournisseur, refusé sans SIREN ; sans SIRET, le nom) ; seulement ce qui a changé ; le SIRET rempli ne part jamais', () => {
    const opt = { sirenFournisseur: '500000005' };
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '' }, opt), 'Sans SIRET, indique le nom de l’agence.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '123' }, opt), 'Le SIRET doit avoir 14 chiffres.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '50000002100005' }, opt), 'Le SIRET doit commencer par le SIREN du fournisseur.');
    assert.equal(L.verifierAgence({ nom_agence: 'Agence', ville: '', siret: '50000000500016' }, { sirenFournisseur: null }), 'Ce fournisseur n’a pas de SIREN connu : ajoute l’agence sans SIRET.');
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '500 000 005 00016' }, opt), null);
    assert.equal(L.verifierAgence({ nom_agence: '', ville: 'Valmoran', siret: '' }, { ...opt, siretSaisissable: false }), null, 'SIRET déjà rempli : l’agence reste identifiable');
    const a = { id: 'ag1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran' };
    assert.deepEqual(L.champsAgenceModifies(a, { nom_agence: 'Agence Nord', ville: ' Valmoran ', siret: '' }), {});
    assert.deepEqual(L.champsAgenceModifies(a, { nom_agence: 'Agence Nord-Est', ville: '', siret: '50000000500099' }), { nom_agence: 'Agence Nord-Est', ville: null }, 'le SIRET rempli ne part jamais');
    assert.deepEqual(L.champsAgenceModifies({ ...a, siret: null }, { nom_agence: 'Agence Nord', ville: 'Valmoran', siret: '500 000 005 00016' }), { siret: '50000000500016' });
    assert.deepEqual(L.corpsAjoutAgence('fo1', { nom_agence: ' Agence  Sud ', ville: '', siret: '' }), { fournisseur_id: 'fo1', nom_agence: 'Agence Sud' });
  });
  test('V8 articles de référence : mêmes textes que l’écran Articles ; nom déjà pris (sans accents ni majuscules) ; sa propre fiche ne compte pas', () => {
    const refs = [{ id: 'r1', nom: 'Ciment gris 35 kg' }, { id: 'r2', nom: 'Sable' }];
    assert.equal(L.verifierNouvelleReference({ nom: ' ', unite: 'sac' }, refs), 'Écris un nom pour l’article interne.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: ' ' }, refs), 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).');
    assert.equal(L.verifierNouvelleReference({ nom: 'CIMENT  gris 35 KG', unite: 'sac' }, refs), 'Ce nom est déjà pris par un autre article interne.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Ciment gris 35 kg' }, refs, 'r1'), null);
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: 't' }, refs), null);
  });
  test('C2.11 « + Article » d’une facture : la liste de la base ; rien de choisi ou hors liste → « Choisis l’unité dans la liste. » ; un code de la liste passe ; repli : textes d’avant', () => {
    const refs = [{ id: 'r1', nom: 'Ciment gris 35 kg' }];
    const unites = ['u', 'kg', 'sac', 'planche'];
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: '' }, refs, null, unites), 'Choisis l’unité dans la liste.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: 'MTR' }, refs, null, unites), 'Choisis l’unité dans la liste.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: 'sac' }, refs, null, unites), null);
    assert.equal(L.verifierNouvelleReference({ nom: 'CIMENT gris 35 kg', unite: 'sac' }, refs, null, unites), 'Ce nom est déjà pris par un autre article interne.');
    assert.equal(L.verifierNouvelleReference({ nom: 'Gravier', unite: 'x'.repeat(41) }, refs, null, null), 'L’unité est trop longue (40 caractères au maximum).');
  });
  test('C2.11 lireUnites : la fonction liste_unites de la base, sans argument (lecture seule)', async () => {
    const appels = [];
    const d = creerDonneesAppli({ client: { appeler: async (nom, args) => { appels.push([nom, args]); return ['u', 'planche']; } }, actions: {} });
    assert.deepEqual(await d.lireUnites(), ['u', 'planche']);
    assert.deepEqual(appels, [['liste_unites', {}]]);
    const v = readFileSync(new URL('../js/modules/achatsfactures/volet.js', import.meta.url), 'utf8');
    assert.match(v, /menuUniteAchat\(\{ unites, attributs: attributsUnite \}\)/, 'le même menu que l’écran Articles');
    assert.match(v, /dataset: \{ champ: 'unite-reference' \}/);
  });
  test('V8 referenceExistaitDeja (relecture Fable PR 809) : identifiant déjà lu avant l’envoi, ou relu avec une autre unité = existait ; nouveau = non', () => {
    const avant = [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac' }];
    assert.equal(L.referenceExistaitDeja('r1', 'sac', avant, null), true);
    assert.equal(L.referenceExistaitDeja('r9', 't', avant, [...avant, { id: 'r9', nom: 'Gravier', unite_reference: 'kg' }]), true, 'créé ailleurs entre-temps avec une autre unité');
    assert.equal(L.referenceExistaitDeja('r9', ' T ', avant, [...avant, { id: 'r9', nom: 'Gravier', unite_reference: 't' }]), false);
    assert.equal(L.referenceExistaitDeja('r9', 't', avant, null), false, 'relecture impossible : on ne devine pas');
    assert.equal(L.referenceExistaitDeja(null, 't', avant, null), false);
  });
  function fauxClient({ supabase = false, emailAbsent = false } = {}) {
    const lectures = []; const appels = [];
    const tables = {
      fournisseurs: [{ id: 'fo1', siren: '500000005', nom: 'Point Q', statut: 'actif', email: 'compta@exemple.test' }],
      articles_reference: [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac', actif: true }],
    };
    const client = {
      estSupabase: () => supabase,
      lire: async (table, options) => {
        lectures.push({ table, colonnes: options.colonnes });
        if (emailAbsent && options.colonnes.includes('email')) throw Object.assign(new Error('Colonne inconnue'), { statut: 400 });
        return { lignes: (tables[table] ?? []).map((l) => Object.fromEntries(options.colonnes.map((c) => [c, l[c] ?? null]))), tronque: false };
      },
    };
    const actions = { appelerActionMetier: async (action, champs) => { appels.push({ action, champs }); return { ok: true, article_reference_id: 'r9', agence_id: 'ag9' }; } };
    return { d: creerDonneesAppli({ client, actions }), lectures, appels };
  }
  test('V10 e-mail lu à part : colonne absente (base sans 021) → la liste se lit quand même, emailsLus faux ; Supabase : jamais demandé', async () => {
    const ok = fauxClient();
    const lu = await ok.d.lireFournisseurs();
    assert.equal(lu.emailsLus, true);
    assert.equal(lu.fournisseurs[0].email, 'compta@exemple.test');
    const absent = fauxClient({ emailAbsent: true });
    const lu2 = await absent.d.lireFournisseurs();
    assert.equal(lu2.fournisseurs.length, 1, 'pas d’erreur');
    assert.equal(lu2.emailsLus, false);
    assert.ok(!Object.hasOwn(lu2.fournisseurs[0], 'email'));
    const supa = fauxClient({ supabase: true });
    const lu3 = await supa.d.lireFournisseurs();
    assert.equal(lu3.emailsLus, false);
    assert.ok(!supa.lectures.some((l) => l.colonnes.includes('email')), 'Supabase : colonne jamais demandée');
    assert.equal(supa.d.peutModifierFiches(), false);
    assert.equal(ok.d.peutModifierFiches(), true);
  });
  test('V6 V7 V8 écritures : seulement ce qui a changé, actions de la porte ; articles de référence : corps identiques à ceux de l’écran Articles', async () => {
    const { d, appels } = fauxClient();
    const fo = { id: 'fo1', nom: 'Point Q', emailSaisi: null };
    assert.equal(await d.enregistrerFournisseur(fo, { nom: 'Point Q', email: '' }), false);
    assert.equal(await d.enregistrerFournisseur(fo, { nom: 'Point Q', email: 'compta@exemple.test' }), true);
    assert.equal(await d.enregistrerAgence({ id: 'ag1', siret: '50000000500008', nom_agence: 'Nord', ville: 'Valmoran' }, { nom_agence: 'Nord', ville: 'Valmoran', siret: '' }), false);
    await d.enregistrerAgence({ id: 'ag1', siret: null, nom_agence: 'Nord', ville: 'Valmoran' }, { nom_agence: 'Nord', ville: 'Valmoran', siret: '50000000500016' });
    await d.ajouterAgence('fo1', { nom_agence: 'Sud', ville: 'Valmoran', siret: '' });
    await d.creerReference(' Gravier  fin ', ' t ');
    await d.renommerReference('r1', ' Ciment  gris ');
    assert.deepEqual(appels, [
      { action: 'modifier_fournisseur', champs: { id: 'fo1', champs: { email: 'compta@exemple.test' } } },
      { action: 'modifier_agence', champs: { id: 'ag1', champs: { siret: '50000000500016' } } },
      { action: 'ajouter_agence', champs: { fournisseur_id: 'fo1', nom_agence: 'Sud', ville: 'Valmoran' } },
      { action: 'creer_article_reference', champs: { nom: 'Gravier fin', unite_reference: 't' } },
      { action: 'renommer_reference', champs: { article_reference_id: 'r1', nom: 'Ciment gris' } },
    ]);
    assert.deepEqual(await d.lireReferences(), [{ id: 'r1', nom: 'Ciment', unite_reference: 'sac', actif: true }]);
  });
});


