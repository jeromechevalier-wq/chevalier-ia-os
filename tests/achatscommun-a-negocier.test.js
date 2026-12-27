// « À négocier » (PR 2, l'écran d'une facture, 03/12/2026) : la LOGIQUE PURE du bandeau et de la fenêtre « Résultat » (js/modules/achatscommun/a-negocier.js) et les lectures
// (a-negocier-donnees.js, faux client). Un test par critère du brief : son nom commence par le numéro (F1 à F10). Scénario : Ciment CEM II 35 kg (réf. CIM35) chez A,
// prix de référence 95,00 €, facture FA-1042 du 04/12 à 100,00 € les 10 palettes : +5,00 € par palette, +50,00 €. Aucune donnée réelle : fournisseurs et adresses inventés.
import { hausseUtilisable as hausseDemi } from '../js/modules/achatscommun/a-negocier.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  estConvenuDepasse, titreConvenu, bulleConvenu, enDepassement, enDiscussion, bandeauxFacture, titreAlarme, phraseAlarme, phraseSuivie, pastilleEtat, phraseDeja, mentionLigne, peutMettreANegocier, peutNoterResultat, peutChanger,
  direPasBloquee, ligneEtatNegociation, petitsBandeaux, TEXTES, RAISONS_ETAT, contexteResultat, controlerResultat, corpsResultat, lireSaisie, libelleSomme, libellePrixConvenu, corpsLigne, alarmesParArticle,
} from '../js/modules/achatscommun/a-negocier.js';
import { lireDiscussionsArticles, VUE_DISCUSSIONS, COLONNES_DISCUSSIONS } from '../js/modules/achatscommun/a-negocier-donnees.js';
import { LECTURES_NAVIGATEUR } from '../functions/src/base/porte-base.js';

const sp = (s) => String(s).replace(/[\u00a0\u202f]/g, ' ');
const MOI = 'achats@exemple.fr';
const A = 'Établissements Marchand Matériaux du Sud';
const dep = (x = {}) => enDepassement({
  ligne_id: 'l1', facture_id: 'fa1042', position: 1, numero: 'FA-1042', date_facture: '2026-12-04', statut_facture: 'a_valider', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a',
  fournisseur: A, designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', genre: 'negocie', prix_reference: 95, fixe_le: '2026-12-02', fixe_par: MOI,
  date_fin: null, prix_facture: 100, quantite_facturee: 10, ecart_unitaire: 5, ecart_montant: 50, ecart_pct: 5.26, ...x,
});
const disc = (x = {}) => enDiscussion({
  decision_id: 'd1', article_fournisseur_id: 'art-ciment', etat: 'a_negocier', decision_archivee_le: null, decide_par: MOI, decide_le: '2026-12-04T09:00:00Z', prix_decision: 100, contacte_le: null,
  contacte_par: null, facture_origine_id: 'fa1042', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-12-04', ligne_origine_id: 'l1', prix_facture_origine: 100, quantite_origine: 10,
  ecart_demande: 50, prix_reference_garde: 95, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x,
});
const bande = (d, dis, id = 'fa1042') => bandeauxFacture(d, dis, id)[0];

test('F1 sans négociation : bandeau rouge, titre, phrase avec les chiffres, deux boutons, quelle que soit l’origine du prix de référence', () => {
  for (const genre of ['negocie', 'accepte']) {
    const b = bande([dep({ genre })], []);
    assert.equal(b.genre, 'rouge');
    assert.equal(titreAlarme(b.alarme), 'Plus cher que le prix de référence · Ciment CEM II 35 kg (réf. CIM35)');
    assert.equal(sp(phraseAlarme(b.alarme, { lettre: 'A', moi: MOI })), 'Le prix de référence est de 95,00 € chez A (fixé par toi le 02/12). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
    assert.equal(peutMettreANegocier(b), true);
  }
  assert.deepEqual(bande([dep()], []).alarme.nbLignes, 1);
  const autre = phraseAlarme(bande([dep({ fixe_par: 'compta@exemple.fr', date_fin: '2026-11-30' })], []).alarme, { lettre: '', moi: MOI });
  assert.match(sp(autre), /chez Établissements Marchand Matériaux du Sud \(fixé par Compta le 02\/12, valable jusqu’au 30\/11\/2026\)\./);
});

test('F2 négociation née de CETTE facture : bandeau orange, pastille « À négocier · par … le … », phrase « Mis de côté », « Noter le résultat » et « Accepter » restent', () => {
  const b = bande([dep()], [disc()]);
  assert.deepEqual([b.genre, b.variante], ['orange', 'ici']);
  const p = pastilleEtat(b.discussion, MOI);
  assert.equal(p.libelle, 'À négocier · par toi le 04/12');
  assert.equal(TEXTES.misDeCote, 'Mis de côté : tu contacteras le fournisseur depuis ses négociations.');
  assert.equal(TEXTES.ficheFournisseur, 'Fiche du fournisseur'); // N5 : l'ancien « Voir dans les négociations »
  assert.equal(peutMettreANegocier(b), false);
  assert.equal(peutNoterResultat(b), true);
  assert.equal(sp(phraseSuivie(b.alarme, { lettre: 'A' })), 'Ciment CEM II 35 kg : prix de référence 95,00 € chez A, facturé 100,00 € · +50,00 € sur cette facture.');
  const ec = bande([dep()], [disc({ etat: 'en_discussion', contacte_le: '2026-12-05T10:00:00Z', contacte_par: MOI })]);
  const pec = pastilleEtat(ec.discussion, MOI);
  assert.deepEqual([pec.libelle, pec.detail], ['En négociation', 'contacté par toi le 05/12']);
});

test('F3 article déjà dans la table depuis une AUTRE facture (ou sans facture) : le bandeau le dit, pas de second « À négocier »', () => {
  const autre = bande([dep()], [disc({ facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01' })]);
  assert.deepEqual([autre.genre, autre.variante, peutMettreANegocier(autre)], ['orange', 'ailleurs', false]);
  assert.equal(phraseDeja(autre.discussion), 'Déjà à négocier depuis la facture n° FA-0987 du 01/12.');
  assert.equal(phraseDeja(disc({ etat: 'en_discussion', contacte_le: '2026-12-05T10:00:00Z', facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null })), 'En négociation depuis le 05/12.');
  assert.equal(phraseDeja(disc({ facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null, decide_le: '2026-12-01T09:00:00Z' })), 'Déjà à négocier depuis le 01/12.');
});

test('F4 résultat noté : pastille « Terminé · … » (2c, un seul mot ; avec « remboursé »), lien « changer » ; accord et la facture sonne encore : rouge avec ses deux boutons', () => {
  const accord = disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 50 });
  assert.deepEqual([pastilleEtat(accord).libelle, sp(pastilleEtat(accord).detail)], ['Terminé', 'Négocié à 97,00 € (−3,00 € par unité) · remboursé 50,00 €']);
  assert.deepEqual([pastilleEtat(disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97 })).libelle, sp(pastilleEtat(disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97 })).detail)], ['Terminé', 'Négocié à 97,00 € (−3,00 € par unité)']);
  assert.deepEqual([pastilleEtat(disc({ etat: 'refusee', resultat: 'refuse' })).libelle, sp(pastilleEtat(disc({ etat: 'refusee', resultat: 'refuse' })).detail)], ['Terminé', 'Prix retenu : 100,00 €']);
  const b = bande([dep({ prix_reference: 97 })], [accord]);
  // B2, changé par l'étape 3c (23/12/2026) : accord né de CETTE facture ou d'une AUTRE : « À négocier » crée une nouvelle négociation.
  assert.deepEqual([b.genre, peutMettreANegocier(b), peutChanger(b), b.accordIci], ['rouge', true, true, true]);
  const ailleurs = bande([dep({ prix_reference: 97 })], [disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01' })]);
  assert.deepEqual([ailleurs.genre, peutMettreANegocier(ailleurs), ailleurs.accordIci], ['rouge', true, false]);
  // D3 : un résultat né d'une autre facture le dit
  assert.deepEqual([pastilleEtat(ailleurs.discussion, MOI, 'fa1042').libelle, sp(pastilleEtat(ailleurs.discussion, MOI, 'fa1042').detail)], ['Terminé', 'Négocié à 97,00 € (−3,00 € par unité) · depuis la facture n° FA-0987']);
  assert.deepEqual([pastilleEtat(disc({ etat: 'refusee', resultat: 'refuse', facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987' }), MOI, 'fa1042').libelle, sp(pastilleEtat(disc({ etat: 'refusee', resultat: 'refuse', facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987' }), MOI, 'fa1042').detail)], ['Terminé', 'Prix retenu : 100,00 € · depuis la facture n° FA-0987']);
  assert.equal(pastilleEtat(accord, MOI, 'fa1042').libelle.includes('depuis'), false);
  assert.equal(pastilleEtat(disc({ etat: 'terminee' }), MOI, 'fa1042').libelle, 'Terminé');
  const r = bande([dep()], [disc({ etat: 'refusee', resultat: 'refuse' })]);
  assert.deepEqual([r.genre, r.variante, peutChanger(r), peutNoterResultat(r), peutMettreANegocier(r)], ['orange', 'refus', true, false, true]);
  // une négociation remplacée (terminée) ne compte pas : bandeau rouge sans pastille
  assert.equal(bande([dep()], [disc({ etat: 'terminee', decision_archivee_le: '2026-12-05T00:00:00Z' })]).discussion, null);
});

test('F5 un bandeau par article ; plusieurs lignes : somme des écarts, prix le plus haut ; « La facture n’est pas bloquée » seulement « à valider »', () => {
  const deux = [dep(), dep({ ligne_id: 'l2', position: 2, prix_facture: 102, ecart_unitaire: 7, ecart_montant: 35, quantite_facturee: 5 }), dep({ ligne_id: 'l3', article_fournisseur_id: 'art-sable', designation: 'Sable 0/4', reference_fournisseur: 'SAB04' })];
  const l = bandeauxFacture(deux, [], 'fa1042');
  assert.equal(l.length, 2);
  assert.equal(l[0].alarme.nbLignes, 2);
  assert.equal(l[0].alarme.ecart_montant, 85);
  assert.equal(l[0].alarme.prix_facture, 102);
  assert.equal(corpsLigne(l[0].alarme).ligne_id, 'l2');
  assert.match(sp(phraseAlarme(l[0].alarme)), /jusqu’à 102,00 € sur 2 lignes/);
  assert.equal(direPasBloquee('a_valider'), true);
  assert.equal(direPasBloquee('acceptee'), false);
  assert.equal(TEXTES.controleEnCours, 'Contrôle du prix en cours…');
  assert.equal(alarmesParArticle([]).length, 0);
});

test('F6 fenêtre « Résultat » : mots du § 8, prix pré-rempli (référence, sinon dernier prix payé), unité exacte, écart rappelé, résultat en cours repris pour « changer »', () => {
  const a = bande([dep()], [disc()]).alarme;
  const c = contexteResultat(disc(), a, 'fa1042');
  assert.deepEqual([c.prixPropose, c.unite, c.ecart, c.avecFacture, c.dernierPrix], ['100,00', 'palette', 50, true, 100]);
  assert.equal(libellePrixConvenu(c.unite), 'Prix convenu pour les prochaines factures (€ HT / palette)');
  assert.equal(libelleSomme(true), 'Somme remboursée sur cette facture (€ HT)');
  assert.equal(libelleSomme(false), 'Somme remboursée (€ HT)');
  assert.equal(contexteResultat(disc({ prix_reference_garde: null }), null).prixPropose, '100,00'); // pas de référence : le dernier prix payé
  assert.equal(c.entete, `Facture FA-1042 du 04/12 · Ciment CEM II 35 kg (réf. CIM35) · ${A}`);
  const chg = contexteResultat(disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 40 }), a);
  assert.deepEqual(chg.resultatEnCours, { resultat: 'obtenu', prix: '97,00', somme: '40,00', dateFin: '', note: '' });
  assert.equal(chg.prixPropose, '97,00');
  assert.deepEqual(corpsResultat({ decisionId: 'd1', resultat: 'obtenu', prix: '97,50', somme: '', dateFin: '2027-03-31', note: ' ok ' }), { decision_id: 'd1', resultat: 'obtenu', prix_obtenu: 97.5, date_fin: '2027-03-31', note: 'ok' });
  assert.deepEqual(corpsResultat({ decisionId: 'd1', resultat: 'refuse', prix: '97', somme: '10', dateFin: '2027-03-31', note: '' }), { decision_id: 'd1', resultat: 'refuse' });
});

test('F7 avertissements (jamais un refus) et refus ; somme vide ou 0 : la clé n’est pas envoyée ; négative ou illisible : refus, rien n’est envoyé', () => {
  const ctx = contexteResultat(disc(), bande([dep()], [disc()]).alarme);
  const ok = (etat, jour = '2026-12-05') => controlerResultat({ resultat: 'obtenu', prix: '95', somme: '', dateFin: '', ...etat }, ctx, jour);
  assert.deepEqual(ok({ prix: '105' }).erreurs, {});
  assert.equal(ok({ prix: '105' }).avertissements.prix, 'Attention, le prix que tu renseignes est plus haut que le dernier prix payé.');
  assert.equal(ok({ prix: '100' }).avertissements.prix, undefined);
  assert.match(sp(ok({ somme: '60' }).avertissements.somme), /plus grande que l’écart \(50,00 €\)/);
  assert.deepEqual(ok({ somme: '60' }).erreurs, {});
  assert.equal(ok({ dateFin: '2026-12-01' }).avertissements.date, 'Attention, cette date est déjà passée.');
  assert.equal(ok({ dateFin: '2026-12-31' }).avertissements.date, undefined);
  for (const [prix, attendu] of [['', /Indique le prix convenu/], ['abc', /pas lisible/], ['0', /plus grand que 0/], ['-3', /plus grand que 0/]]) assert.match(ok({ prix }).erreurs.prix, attendu, prix);
  assert.equal(ok({ somme: '-5' }).erreurs.somme, 'La somme remboursée ne peut pas être négative.');
  assert.match(ok({ somme: 'abc' }).erreurs.somme, /pas lisible/);
  for (const somme of ['', '0', '0,00', '  ']) {
    assert.deepEqual(ok({ somme }).erreurs, {}, `« ${somme} »`);
    assert.equal(Object.hasOwn(corpsResultat({ decisionId: 'd1', resultat: 'obtenu', prix: '95', somme }), 'somme_remboursee'), false, `somme « ${somme} » : pas de clé`);
  }
  assert.equal(corpsResultat({ decisionId: 'd1', resultat: 'obtenu', prix: '95', somme: '40' }).somme_remboursee, 40);
  assert.ok(controlerResultat({ resultat: '' }, ctx).erreurs.choix);
  assert.deepEqual(controlerResultat({ resultat: 'refuse', prix: 'abc', somme: '-1' }, ctx).erreurs, {});
  assert.equal(lireSaisie('1 200,50 €'), 1200.5);
});

test('F8 « Les lignes » : la mention sous le prix en rouge est « réf. 95,00 € » (plus « négocié »), avec remise « net … · réf. … »', () => {
  const d = dep();
  assert.equal(sp(mentionLigne(d, { prix_unitaire_ht: 100, unite: 'palette' })), 'réf. 95,00 €');
  assert.equal(sp(mentionLigne(d, { prix_unitaire_ht: 111.11, unite: 'palette' })), 'net 100,00 € · réf. 95,00 €');
  assert.equal(sp(mentionLigne(dep({ genre: 'accepte' }), { prix_unitaire_ht: 100, unite: 'palette' })), 'réf. 95,00 €');
});

test('F9 données manquantes et pannes : l’état de la négociation dit pourquoi, une phrase vraie par cas ; lecture de v_discussions : absente (sans 052) sans erreur, panne qui remonte', async () => {
  assert.deepEqual(ligneEtatNegociation('ok'), { type: 'rien', texte: '' });
  assert.deepEqual(ligneEtatNegociation('chargement'), { type: 'chargement', texte: '…' });
  assert.equal(ligneEtatNegociation('absente').texte, RAISONS_ETAT.pasInstalle);
  assert.equal(ligneEtatNegociation('panne').texte, RAISONS_ETAT.panne);
  assert.notEqual(RAISONS_ETAT.pasInstalle, RAISONS_ETAT.panne);
  assert.match(RAISONS_ETAT.pasInstalle, /^Pas disponible pour l’instant : /);
  const appels = [];
  const client = (reponse) => ({ lire: async (vue, o) => { appels.push([vue, o]); if (reponse instanceof Error) throw reponse; return reponse; } });
  const r = await lireDiscussionsArticles(['a1', 'a1', 'a2', ''], client({ lignes: [{ decision_id: 'd1' }] }));
  assert.deepEqual(r, { lignes: [{ decision_id: 'd1' }], absente: false });
  assert.equal(appels[0][0], VUE_DISCUSSIONS);
  assert.deepEqual(appels[0][1].filtres, [['article_fournisseur_id', 'in', ['a1', 'a2']]]);
  assert.deepEqual(appels[0][1].colonnes, [...COLONNES_DISCUSSIONS]);
  assert.ok(appels[0][1].tri.length > 0, 'tri obligatoire');
  assert.deepEqual(await lireDiscussionsArticles([], client({ lignes: [] })), { lignes: [], absente: false });
  const inconnue = Object.assign(new Error('relation inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
  assert.deepEqual(await lireDiscussionsArticles(['a1'], client(inconnue)), { lignes: [], absente: true });
  await assert.rejects(lireDiscussionsArticles(['a1'], client(Object.assign(new Error('panne'), { statut: 500 }))), /panne/);
  await assert.rejects(lireDiscussionsArticles(['a1'], client({ lignes: [], tronque: true })), /incomplète/);
  assert.ok(LECTURES_NAVIGATEUR.includes('v_discussions'), 'v_discussions ouverte à l’écran');
  assert.ok(LECTURES_NAVIGATEUR.includes('v_discussions_resultats'), 'v_discussions_resultats : ouverte à l’écran (PR 3a : la sauvegarde des résultats la lit)');
});

test('F10 cohérence : plus de « contest », « prix négocié », « prix accepté », « Montant obtenu » dans le module Factures ni dans a-negocier*.js et la fenêtre « Résultat »', () => {
  const racine = new URL('../js/modules/', import.meta.url);
  const fichiers = readdirSync(new URL('achatsfactures/', racine)).filter((n) => n.endsWith('.js')).map((n) => new URL(`achatsfactures/${n}`, racine));
  for (const n of ['a-negocier.js', 'a-negocier-donnees.js', 'fenetre-resultat.js']) fichiers.push(new URL(`achatscommun/${n}`, racine));
  for (const f of fichiers) {
    const t = readFileSync(f, 'utf8');
    // a-negocier*.js importe les aides neutres de contestations.js : seuls les chemins d'import sont permis
    const sansImports = t.split('\n').filter((l) => !/^\s*(import|export) .*from '.*contestations/.test(l) && !/^\/\/ Les lignes d'UNE facture/.test(l)).join('\n');
    assert.doesNotMatch(sansImports, /contest|prix négocié|prix accepté|Montant obtenu/i, f.pathname);
  }
});

test('B1 « changer » reprend la date de fin et la note lues dans v_negociations ; sans elles le contexte est vide (jamais inventé)', () => {
  const accord = disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 20 });
  const c = contexteResultat(accord, null, 'fa1042', { date_fin: '2027-03-31T00:00:00Z', note: 'Accord par téléphone' });
  assert.deepEqual([c.resultatEnCours.dateFin, c.resultatEnCours.note, c.resultatEnCours.resultat], ['2027-03-31', 'Accord par téléphone', 'obtenu']);
  const v = contexteResultat(accord, null, 'fa1042');
  assert.deepEqual([v.resultatEnCours.dateFin, v.resultatEnCours.note], ['', '']);
  assert.equal(contexteResultat(disc(), null, 'fa1042').resultatEnCours, null);
});
test('C4 aucun choix ni note : « Enregistrer » sans choix → « Choisis le résultat, ou écris une note. » ; le prix reste proposé', () => {
  assert.deepEqual(controlerResultat({ resultat: '', prix: '95,00', somme: '' }, contexteResultat(disc(), null, 'fa1042')).erreurs, { choix: 'Choisis le résultat, ou écris une note.' });
  assert.equal(contexteResultat(disc(), null, 'fa1042').prixPropose, '100,00');
});
test('D2 négociation née d’une autre facture : libellé « Somme remboursée (€ HT) », écart rappelé = celui de la facture d’origine, nommée', () => {
  const d = disc({ facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01', ecart_demande: 80 });
  const c = contexteResultat(d, null, 'fa1042');
  assert.deepEqual([c.avecFacture, c.ecart, sp(c.rappel)], [false, 80, 'Écart sur la facture n° FA-0987 du 01/12 : +80,00 €']);
  assert.equal(libelleSomme(c.avecFacture), 'Somme remboursée (€ HT)');
  assert.equal(sp(contexteResultat(disc(), null, 'fa1042').rappel), 'Écart sur la facture : +50,00 €');
});
test('C1 petits bandeaux : la négociation née de la facture pour un article SANS alarme, avec sa ligne de v_negociations ; les articles qui sonnent sont écartés', () => {
  const alarmes = bauxDe();
  const neg = [{ decision_id: 'd1', designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', fournisseur: A, unite_prix: 'palette' }];
  const p = petitsBandeaux([disc({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97 })], [], neg);
  assert.deepEqual([p.length, p[0].cle, p[0].article.designation], [1, 'art-ciment', 'Ciment CEM II 35 kg']);
  assert.equal(petitsBandeaux([disc()], alarmes, neg).length, 0);
  assert.equal(petitsBandeaux([disc()], [], [])[0].article, null);
  const accepte = petitsBandeaux([disc({ etat: 'terminee', decision_archivee_le: '2026-12-05T00:00:00Z' })], [], neg)[0];
  assert.equal(peutChanger({ discussion: accepte.discussion }), false);
});
function bauxDe() { return bandeauxFacture([dep()], [], 'fa1042'); }

test('EP8-1 prix convenu dépassé : titre et bulle du dessin validé ; un prix accepté et une négociation ouverte gardent leur bandeau', () => {
  const x = { prix_reference: 100, prix_facture: 140, fixe_le: '2026-09-03', ecart_unitaire: 40, ecart_montant: 400, unite_prix: 'C62' };
  const b = bande([dep(x)], []);
  assert.equal(estConvenuDepasse(b), true);
  assert.equal(sp(titreConvenu(b.alarme)), 'Au-dessus du prix convenu de 100,00 € : 40,00 €');
  assert.equal(sp(titreConvenu(b.alarme, { avecNom: true })), 'Au-dessus du prix convenu de 100,00 € : 40,00 € · Ciment CEM II 35 kg (réf. CIM35)');
  assert.equal(sp(bulleConvenu(b.alarme)), 'Prix convenu le 03/09/26 après négociation. Soit 400,00 € de plus sur cette facture (10 unités).');
  assert.equal(sp(bulleConvenu(bande([dep({ ...x, fixe_le: null, quantite_facturee: null, date_fin: '2026-11-30' })], []).alarme)), 'Prix convenu après négociation. Soit 400,00 € de plus sur cette facture. Accord valable jusqu’au 30/11/26.');
  assert.equal(estConvenuDepasse(bande([dep({ ...x, genre: 'accepte' })], [])), false);
  assert.equal(estConvenuDepasse(bande([dep(x)], [disc()])), false);
});

test('arrondi des demis : la hausse de 0,16 € à 0,21 € s’écrit 31,3 %', () => {
  assert.equal(hausseDemi({ prix_premier: '0.16', prix_dernier: '0.21', date_premier: '2026-01-05', date_dernier: '2026-03-05' }).pct, 31.3);
});
