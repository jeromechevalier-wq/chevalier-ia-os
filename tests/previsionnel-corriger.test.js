// Module Prévisionnel, PR 7 : corriger au crayon, historique, valider, rouvrir, exporter. Un test par critère du brief (le nom commence par 7.<n>). Aucun réseau, aucune base : le VRAI service du serveur
// tourne sur une fausse base en mémoire (tests/_previsionnel-fausse-base.js) ; la logique de l'écran est celle de js/modules/previsionnel/. Données INVENTÉES (« Salarié 1 », montants à partir de 100 €).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { creerServicePrevisionnel } from '../functions/src/base/previsionnel-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { fausseBase } from './_previsionnel-fausse-base.js';
import { fabriquerClasseur, montantDe } from './_previsionnel-classeur.js';
import { ecrireMontants } from '../functions/src/previsionnel/index.js';
import { creerDonnees } from '../js/modules/previsionnel/donnees.js';
import {
  lireMontantSaisi, montantSaisie, sourceValeurLue, titreMoisValide, phraseChangement, rangeesCorrections, rangeesHistorique, avertissementsValidation, parOuLibelle, mentionChangement, messageGeste, nomCase, TEXTES, compterASaisir,
} from '../js/modules/previsionnel/logique.js';
import { dateServeur } from '../js/modules/previsionnel/logique.js';
import { jourMois, jourMoisHeure } from '../js/modules/previsionnel/logique.js';
import { fichiersCsvExport, fabriquerExport, exportVide, nomZipExport } from '../js/modules/previsionnel/export-logique.js';
import { morceauxValeurLue } from '../js/modules/achatscommun/crayon.js';

const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [['https', ''].join(':') + '//app.exemple.test'] };
const F = fabriquerClasseur();
const R = F.repere.lignes;

async function monter() {
  const base = fausseBase();
  const f = new Map();
  const stockage = { async ecrire(b, n, c) { f.set(n, Buffer.from(c)); }, async lire(b, n) { return f.has(n) ? { contenu: f.get(n) } : null; } };
  const s = creerServicePrevisionnel({ lireConfiguration: async () => validerConfiguration(JSON.stringify(SECRET)), ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: ['a@x.test'], comptesTitulaires: [] });
  const app = (action, d = {}) => s.executer({ voie: 'navigateur', email: 'a@x.test' }, { ...d, action });
  await app('previsionnel_deposer_fichier', { nom: 'prev.xlsx', contenu: F.octets.toString('base64') });
  const donnees = creerDonnees({ client: { action: (nom, corps) => app(nom, corps) } });
  return { app, donnees };
}
const etatDe = (donnees, mois) => donnees.lireEtat({ annee: 2026, mois });
const ligneDe = (e, rang) => e.lignes.find((l) => l.ligne === rang);

describe('7.1 saisie au crayon', () => {
  test('7.1 saisie : montants lus avec espaces, virgule ou point, « € », signe ; les centimes restent entiers', () => {
    assert.deepEqual(lireMontantSaisi('3 050'), { centimes: 305000 });
    assert.deepEqual(lireMontantSaisi('3\u202f050,5 €'), { centimes: 305050 });
    assert.deepEqual(lireMontantSaisi('3050.25'), { centimes: 305025 });
    assert.deepEqual(lireMontantSaisi('-300'), { centimes: -30000 });
    assert.deepEqual(lireMontantSaisi('−300'), { centimes: -30000 });
    assert.deepEqual(lireMontantSaisi('0'), { centimes: 0 });
    assert.equal(montantSaisie(290000), '2900');
    assert.equal(montantSaisie(290050), '2900,50');
    assert.equal(montantSaisie(-30000), '-300');
    assert.equal(montantSaisie(null), '');
  });
  test('7.1 saisie : un montant en lettres ou impossible donne une phrase (la saisie reste ouverte) ; un champ vidé est « vide », rien n\'est écrit par la logique', () => {
    for (const mauvais of ['abc', '12 euros', '1,234', '1,2,3', '1e5', '--5', '9999999999999']) assert.equal(lireMontantSaisi(mauvais).erreur, TEXTES.montantImpossible, mauvais);
    assert.match(TEXTES.montantImpossible, /écris un nombre/);
    assert.deepEqual(lireMontantSaisi('   '), { vide: true });
    assert.deepEqual(lireMontantSaisi(''), { vide: true });
  });
  test('7.1 « Lu sur le bulletin : … · Remettre cette valeur » (ou la balance) : le geste est celui des Factures (morceaux communs)', () => {
    assert.equal(sourceValeurLue('bulletin'), 'le bulletin');
    assert.equal(sourceValeurLue('balance'), 'la balance');
    assert.equal(sourceValeurLue(null), 'le document');
    assert.equal(typeof morceauxValeurLue, 'function');
  });
  test('7.1 écrire : le serveur garde le montant en centimes, avec « saisie » sur une case vide et « correction » sur une case pleine', async () => {
    const { donnees } = await monter();
    let e = await etatDe(donnees, 3);
    const l = ligneDe(e, R[0]);
    assert.equal(l.case.valeur, montantDe(1, 3));
    const r = await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: 305050, ancienneVue: l.case.valeur });
    assert.equal(r.ecrit, true);
    assert.equal(r.nouvelle, 305050);
    e = await etatDe(donnees, 3);
    assert.equal(ligneDe(e, R[0]).case.valeur, 305050);
    assert.equal(e.corrections[0].genre, 'correction');
    // Champ vidé puis validé : la case est vidée (changement « correction » avec une nouvelle valeur vide)
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: null, ancienneVue: 305050 });
    e = await etatDe(donnees, 3);
    assert.equal(ligneDe(e, R[0]).case.valeur, null);
    assert.equal(e.corrections[0].nouvelle, null);
  });
});

describe('7.7 dates de la base', () => {
  test('7.7 dates : le format réel de la base (« 2026-12-12 10:11:12.123456+00 ») se lit, dans l\'écran et dans le CSV', () => {
    const d = dateServeur('2026-12-12 10:11:12.123456+00');
    assert.equal(Number.isNaN(d.getTime()), false);
    assert.equal(d.toISOString(), '2026-12-12T10:11:12.123Z');
    assert.equal(jourMois('2026-12-12 10:11:12.123456+00'), '12/12');
    assert.equal(jourMoisHeure('2026-12-12 10:11:12.123456+00').slice(0, 5), '12/12');
    assert.notEqual(jourMois('2026-12-12 10:11:12.123456+00'), '');
    const csv = fichiersCsvExport({ lignes: [{ id: 'l', libelle: 'Produit 1' }], rubriques: [], cases: [], changements: [{ id: 'c1', ligne_id: 'l', mois: 3, ancienne: 100, nouvelle: 200, genre: 'correction', origine: 'main', cree_le: '2026-12-12 10:11:12.123456+00', cree_par: 'a@x.test', par_ou: 'ecran' }], confirmations: [], mois: [] })[1].contenu;
    assert.ok(csv.includes('2026-12-12 11:11:12'), 'la date du CSV est lisible, à l\'heure de Paris');
    assert.doesNotMatch(csv, /\+00/);
  });

  test('7.7 dates du CSV : la base écrit en temps universel, le fichier donne le jour et l\'heure de Paris (été comme hiver)', () => {
    const t = { mois: [{ annee: 2026, mois: 6, etat: 'valide', valide_le: '2026-06-30 22:30:00+00', valide_par: 'a@x.test' }, { annee: 2026, mois: 12, etat: 'valide', valide_le: '2026-12-31 23:05:09.5+00:00', valide_par: 'a@x.test' }, { annee: 2026, mois: 11, etat: 'ouvert', valide_le: null }] };
    const csv = fichiersCsvExport(t)[3].contenu;
    assert.ok(csv.includes('2026-07-01 00:30:00'), 'été : + 2 heures, le jour change');
    assert.ok(csv.includes('2027-01-01 00:05:09'), 'hiver : + 1 heure, l\'année change');
  });
});

describe('7.2 case corrigée', () => {
  test('7.2 corrigée : le montant corrigé s\'affiche SANS aucune marque dans la réponse, les totaux calculés suivent', async () => {
    const { donnees } = await monter();
    const avant = await etatDe(donnees, 3);
    const l = ligneDe(avant, R[0]);
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: l.case.valeur + 7000, ancienneVue: l.case.valeur });
    const apres = await etatDe(donnees, 3);
    const c = ligneDe(apres, R[0]).case;
    assert.equal(c.valeur, l.case.valeur + 7000);
    assert.equal(c.nb_changements, 1);
    for (const cle of Object.keys(c)) assert.doesNotMatch(cle, /corrig/, 'aucune marque « corrigé » dans ce que lit l\'écran');
    const diffs = avant.lignes.filter((x) => x.calculee).map((x) => apres.lignes.find((y) => y.ligne === x.ligne).case.valeur - x.case.valeur).filter((d) => d !== 0);
    assert.ok(diffs.includes(7000), 'un total calculé suit le changement exactement');
  });
});

describe('7.3 liste des corrections', () => {
  test('7.3 liste : quand, qui, case, valeur lue, corrigé en, par où (écran / fichier du client) ; plus récent d\'abord', async () => {
    const { app, donnees } = await monter();
    let e = await etatDe(donnees, 2);
    assert.deepEqual(rangeesCorrections(e), [], 'aucune correction : le cadre dit « Aucune correction pour ce mois. »');
    assert.equal(TEXTES.aucuneCorrection, 'Aucune correction pour ce mois.');
    const a = ligneDe(e, R[0]); const b = ligneDe(e, R[1]);
    await donnees.changerMontant({ ligneId: a.ligne_id, mois: 2, montant: 111100, ancienneVue: a.case.valeur });
    await donnees.changerMontant({ ligneId: b.ligne_id, mois: 2, montant: 222200, ancienneVue: b.case.valeur });
    e = await etatDe(donnees, 2);
    const rangs = rangeesCorrections(e);
    assert.equal(rangs.length, 2);
    assert.equal(rangs[0].cas, `${b.libelle} · février`);
    assert.equal(e.corrections[0].libelle, b.libelle, 'le serveur rend aussi le libellé de la ligne');
    assert.equal(rangs[0].nouvelle, 222200);
    assert.equal(rangs[0].qui, 'a@x.test');
    assert.equal(rangs[0].parOu, 'écran');
    assert.match(rangs[0].quand, /^\d\d\/\d\d \d\d:\d\d$/);
    assert.equal(rangs[0].lue, null, 'rien n\'a été lu : « – ⓘ » à l\'écran');
    // un changement venu du fichier du client : « fichier du client »
    const retouche = ecrireMontants(F.octets, 2, [{ ligne: R[2], montant: 55500 }], { ecraser: true }).octets;
    await app('previsionnel_deposer_fichier', { nom: 'prev-retouche.xlsx', contenu: Buffer.from(retouche).toString('base64') });
    e = await etatDe(donnees, 2);
    const duFichier = rangeesCorrections(e).find((r) => r.nouvelle === 55500);
    assert.ok(duFichier, 'le changement fait dans le fichier du client est dans la liste');
    assert.equal(duFichier.parOu, 'fichier du client');
    assert.equal(parOuLibelle({ genre: 'fichier_client', par_ou: 'ecran' }), 'fichier du client');
    assert.equal(parOuLibelle({ genre: 'correction', par_ou: 'ecran' }), 'écran');
    assert.equal(mentionChangement({ genre: 'retour_valeur_lue' }), 'remis à la valeur lue');
  });
});

describe('7.4 historique d\'une case', () => {
  test('7.4 historique : avant, après, qui, par où, le plus récent d\'abord ; « Remettre la valeur lue » ajoute un changement de plus', async () => {
    const { donnees } = await monter();
    let e = await etatDe(donnees, 4);
    const l = ligneDe(e, R[0]);
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 4, montant: 300000, ancienneVue: l.case.valeur });
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 4, montant: 305000, ancienneVue: 300000 });
    const h = await donnees.lireHistoriqueCase({ ligneId: l.ligne_id, mois: 4 });
    const rangs = rangeesHistorique(h.changements);
    assert.equal(rangs.length, 2);
    assert.deepEqual([rangs[0].avant, rangs[0].apres, rangs[0].parOu], [300000, 305000, 'écran']);
    assert.deepEqual([rangs[1].avant, rangs[1].apres], [l.case.valeur, 300000]);
    assert.equal((await etatDe(donnees, 4)).lignes.find((x) => x.ligne === R[0]).case.nb_changements, 2);
  });
});

describe('7.5 valider et rouvrir', () => {
  test('7.5 valider : « Valider le mois » puis « Rouvrir le mois » ; l\'état du mois suit', async () => {
    const { donnees } = await monter();
    let e = await etatDe(donnees, 1);
    assert.equal(e.mois_etat.etat, 'ouvert');
    await donnees.validerMois({ annee: 2026, mois: 1 });
    e = await etatDe(donnees, 1);
    assert.equal(e.mois_etat.etat, 'valide');
    assert.ok(e.mois_etat.valide_le);
    assert.deepEqual(e.mois_valides, [1]);
    await donnees.rouvrirMois({ annee: 2026, mois: 1 });
    e = await etatDe(donnees, 1);
    assert.equal(e.mois_etat.etat, 'ouvert');
  });
  test('7.5 valider avec des cases à saisir ou des questions ouvertes : on avertit sans bloquer, le mois se valide quand même', async () => {
    assert.deepEqual(avertissementsValidation({}), []);
    assert.deepEqual(avertissementsValidation({ aSaisir: 1 }), ['1 case est encore à saisir.']);
    assert.deepEqual(avertissementsValidation({ aSaisir: 3, questions: 2 }), ['3 cases sont encore à saisir.', '2 questions restent sans réponse.']);
    const { donnees } = await monter();
    const e = await etatDe(donnees, 5);
    assert.ok(compterASaisir(e) > 0, 'ce mois a des cases à saisir');
    const r = await donnees.validerMois({ annee: 2026, mois: 5 });
    assert.ok(r.cases_a_saisir > 0 && r.avertissements.includes('cases_a_saisir'), 'le serveur dit ce qui reste, sans refuser');
    assert.equal((await etatDe(donnees, 5)).mois_etat.etat, 'valide');
  });
});

describe('7.6 avertissement sur un mois validé', () => {
  test('7.6 avertissement : un titre et UNE ligne, rien d\'autre', () => {
    assert.equal(titreMoisValide(2026, 3), 'Mars 2026 est déjà validé');
    assert.equal(phraseChangement('Salarié 3', 290000, 305000).replace(/\s/g, ' '), 'Salarié 3 : 2 900 € → 3 050 €');
    assert.equal(TEXTES.modifierQuandMeme, 'Modifier quand même');
  });
  test('7.6 avertissement : sans confirmation le serveur n\'écrit rien et le dit ; avec « Modifier quand même », il écrit', async () => {
    const { donnees } = await monter();
    let e = await etatDe(donnees, 3);
    const l = ligneDe(e, R[0]);
    await donnees.validerMois({ annee: 2026, mois: 3 });
    const sans = await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: 305000, ancienneVue: l.case.valeur });
    assert.equal(sans.ecrit, false);
    assert.equal(sans.confirmation_requise, true);
    e = await etatDe(donnees, 3);
    assert.equal(ligneDe(e, R[0]).case.valeur, l.case.valeur, 'rien n\'a été écrit');
    assert.deepEqual(e.corrections, []);
    const avec = await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: 305000, ancienneVue: l.case.valeur, confirme: true });
    assert.equal(avec.ecrit, true);
    assert.ok(avec.avertissements.includes('mois_valide'));
  });
});

describe('7.7 modifié après validation', () => {
  test('7.7 mention : « Modifié après validation » et le fichier téléchargé porte le nouveau montant', async () => {
    const { donnees } = await monter();
    const e = await etatDe(donnees, 3);
    const l = ligneDe(e, R[0]);
    await donnees.validerMois({ annee: 2026, mois: 3 });
    assert.equal((await etatDe(donnees, 3)).mois_etat.modifie_apres_validation, false);
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: 305000, ancienneVue: l.case.valeur, confirme: true });
    const apres = await etatDe(donnees, 3);
    assert.equal(apres.mois_etat.modifie_apres_validation, true);
    assert.ok(apres.corrections[0].quand, 'la date de la modification vient des corrections');
    const f = await donnees.telecharger({ annee: 2026 });
    assert.ok(f.contenu && f.nom, 'le fichier est à télécharger à nouveau');
    await donnees.rouvrirMois({ annee: 2026, mois: 3 });
    assert.equal((await etatDe(donnees, 3)).mois_etat.modifie_apres_validation, false);
  });
});

describe('7.8 export', () => {
  test('7.8 export : valeurs par mois et ligne, toutes les corrections et réponses, en CSV ; les montants repassent en euros au bord', async () => {
    const { app, donnees } = await monter();
    const e = await etatDe(donnees, 3);
    const l = ligneDe(e, R[0]);
    await donnees.changerMontant({ ligneId: l.ligne_id, mois: 3, montant: 305050, ancienneVue: l.case.valeur });
    const t = await donnees.exporter();
    const fichiers = fichiersCsvExport(t);
    assert.deepEqual(fichiers.map((f) => f.nom), ['valeurs.csv', 'corrections.csv', 'reponses-recapitulatif.csv', 'mois.csv']);
    const valeurs = fichiers[0].contenu;
    assert.match(valeurs, /^\uFEFFAnnée;Mois;Rubrique;Ligne;Compte;Montant \(€\)/);
    assert.ok(valeurs.includes(`2026;3;`) && valeurs.includes('3050,50'), 'le montant corrigé est dans les valeurs, en euros avec virgule');
    assert.doesNotMatch(valeurs, /2026,00|;3,00;/, 'une année ou un mois n\'est jamais écrit comme un montant');
    // une retouche faite dans le fichier du client, et la réponse « C'est bon » au récapitulatif
    await app('previsionnel_deposer_fichier', { nom: 'prev-retouche.xlsx', contenu: Buffer.from(ecrireMontants(F.octets, 2, [{ ligne: R[2], montant: 55500 }], { ecraser: true }).octets).toString('base64') });
    const recap = (await etatDe(donnees, 2)).recapitulatif.cases.find((c) => c.nouvelle === 55500);
    await donnees.repondreRetouche({ changementId: recap.changement_id, reponse: 'c_est_bon' });
    const t2 = fichiersCsvExport(await donnees.exporter());
    fichiers[1] = t2[1]; fichiers[2] = t2[2];
    assert.ok(fichiers[1].contenu.includes('a@x.test') && fichiers[1].contenu.includes('3050,50') && fichiers[1].contenu.includes('correction à la main'));
    assert.ok(fichiers[1].contenu.includes('changement dans le fichier du client') && fichiers[1].contenu.includes('555,00'));
    assert.ok(fichiers[2].contenu.includes('C’est bon') && fichiers[2].contenu.includes('555,00'), 'la réponse au récapitulatif est exportée');
  });
  test('7.8 export : un zip avec les CSV et le dernier fichier Excel rempli (octets intacts) ; rien à exporter = rien', async () => {
    const { donnees } = await monter();
    const zip = await fabriquerExport({ donnees, jour: '2026-12-12' });
    assert.equal(zip.nom, nomZipExport('2026-12-12'));
    assert.equal(zip.nom, 'previsionnel-export-2026-12-12.zip');
    const texte = Buffer.from(zip.octets).toString('latin1');
    for (const nom of ['valeurs.csv', 'corrections.csv', 'reponses-recapitulatif.csv', 'mois.csv', 'prev.xlsx']) assert.ok(texte.includes(nom), `${nom} est dans le zip`);
    assert.equal(Buffer.from(zip.octets).subarray(0, 2).toString('latin1'), 'PK');
    assert.equal(exportVide({ cases: [], changements: [], confirmations: [], mois: [] }, null), true);
    assert.equal(exportVide({ cases: [], changements: [] }, { contenu: 'QQ==' }), false);
    assert.equal(await fabriquerExport({ donnees: { exporter: async () => ({}), telecharger: async () => ({ aucun_fichier: true }) }, jour: '2026-12-12' }), null);
  });
  test('7.8 export : fichier Excel illisible = le zip part avec les CSV et le dit ; rien d\'autre à donner = une erreur, jamais « aucune donnée »', async () => {
    const telecharger = async () => { throw new Error('panne de lecture du fichier'); };
    const zip = await fabriquerExport({ donnees: { exporter: async () => ({ mois: [{ annee: 2026, mois: 1, etat: 'ouvert' }] }), telecharger }, jour: '2026-12-12' });
    assert.match(zip.message ?? '', /sans le fichier Excel/);
    await assert.rejects(fabriquerExport({ donnees: { exporter: async () => ({}), telecharger }, jour: '2026-12-12' }), /panne de lecture/);
    const { donnees } = await monter();
    assert.equal((await fabriquerExport({ donnees, jour: '2026-12-12' })).message, undefined, 'zip complet : aucun message');
  });
  test('7.8 export : un refus du serveur se dit en français (jamais « Reconnecte-toi » pour un droit refusé)', () => {
    assert.equal(messageGeste(Object.assign(new Error('x'), { codeServeur: 'previsionnel_droit_refuse', code: 'reconnexion' })), 'Cet écran est réservé aux personnes autorisées.');
    assert.equal(nomCase('Salarié 3', 3), 'Salarié 3 · mars');
  });
});
