// Négociation des hausses, partie 2 (PR 2, les écrans, 02/12/2026) : la LOGIQUE PURE de l'alarme « plus cher que le prix de référence » et de la contestation
// (js/modules/achatscommun/contestations.js), les lectures (contestations-donnees.js, faux client), le nombre jaune du menu (UN seul calcul), les lignes « Contestation » de
// l'écran Négociations, la phrase du retour « à traiter », la sauvegarde. Un test par critère du brief : son nom commence par le numéro du critère (E1 à E13, B, X2, X3).
// Scénario des dessins : Ciment CEM II 35 kg (réf. CIM35) chez A, négocié 95,00 € le 02/12, facture FA-1042 du 04/12 à 100,00 € les 10 palettes : +5,00 € par palette, +50,00 €.
// Aucune donnée réelle : fournisseurs inventés, adresses en exemple.fr.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enDepassement, enContestation, alarmesParArticle, titreAlarme, phraseAlarme, aideAlarme, peutContester, mentionLigne, confirmationAccepter, messagePrixAccepte, corpsLigne,
  titreContester, champsContester, texteSuggere, texteEcart, pastilleContestation, phraseContestee, enteteResultat, ligneResultat, phrasePrixReste, montantPropose,
  erreurResultatContestation, avertissementMontant, corpsResultatContestation, bandeauxFacture, depassementsParLigne, ecartPourcent, pastilleTableau, sousPastilleTableau, factureDe,
  textesPrixContestation, textePrixObtenuContestation, articleUnite, quantiteUnite, TEXTES_CONTESTATION,
  proposeAccepter, direPasBloquee,
} from '../js/modules/achatscommun/contestations.js';
import * as contestationsDonnees from '../js/modules/achatscommun/contestations-donnees.js';
import { lireDepassementsFacture, lireContestationsFacture, lireContestations, lireTousResultatsContestations, actionContestation } from '../js/modules/achatscommun/contestations-donnees.js';
import { compterNegociations } from '../js/modules/achatscommun/negociations-donnees.js';
import { recompterNegociations, CLE_COMPTEUR_NEGOCIATIONS } from '../js/modules/achatscommun/periode-base.js';
import { ETATS_ECRAN, ETATS_ECRAN_EN_COURS, ETATS_CONTESTATION, LIBELLES_ETAT, LIBELLES_ETAT_CONTESTATION, ETATS_EN_COURS, ETATS_DISCUSSION, LIBELLES_ETAT_DISCUSSION } from '../js/modules/achatscommun/negociations.js';
import * as logiqueTable from '../js/modules/tableauachats/negociations-logique.js';
import {
  enNegociation, joindreDiscussion, criteresDeDepart, filtrerNegociations, trierNegociations, compteursListe, texteCompteur, pastillesFiltres, pastilleEtat, sousPastille,
  aBoutonNoter, texteBoutonNoter, textesPrixObtenu, enJeuDe, fichierNegociations, texteLignesFermees, textePied, etatsDansLOrdre, TEXTES, EXPLICATION, COLONNES,
} from '../js/modules/tableauachats/negociations-logique.js';
import { phraseRetour, etatZone, jjmm, parQui, prixEnvoye } from '../js/modules/tableauachats/hausses-logique.js';
import * as quiQuand from '../js/modules/achatscommun/qui-quand.js';
import { TEXTE_PRINCIPE, TEXTE_DATE_FIN_INFORMATION } from '../js/modules/tableauachats/fenetre-resultat-logique.js';
import { fichierContestations, fichierResultatsContestations } from '../js/modules/tableauachats/csv.js';
import { readFileSync, readdirSync } from 'node:fs';

const sp = (s) => String(s).replace(/[  ]/g, ' ');
const MOI = 'achats@exemple.fr';
const A = 'Établissements Marchand Matériaux du Sud';
const dep = (x = {}) => enDepassement({
  ligne_id: 'l1', facture_id: 'fa1042', position: 1, numero: 'FA-1042', date_facture: '2026-12-04', statut_facture: 'a_valider', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a',
  fournisseur: A, designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', decision_id: 'd1', resultat_id: 'r1', genre: 'negocie', prix_reference: 95,
  fixe_le: '2026-12-02', fixe_par: MOI, date_fin: null, prix_facture: 100, quantite_facturee: 10, ecart_unitaire: 5, ecart_montant: 50, ecart_pct: 5.26, ...x,
});
const cont = (x = {}) => enContestation({
  contestation_id: 'c1', ligne_id: 'l1', facture_id: 'fa1042', numero: 'FA-1042', date_facture: '2026-12-04', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a', fournisseur: A,
  designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', prix_negocie: 95, negocie_le: '2026-12-02', prix_facture: 100, quantite: 10, ecart_unitaire: 5,
  ecart_pct: 5.26, montant_demande: 50, conteste_par: MOI, conteste_le: '2026-12-04T09:00:00Z', depuis: '2026-12-04', jours_depuis: 3, resultat_id: null, resultat: null, montant_obtenu: null,
  note: null, saisi_par: null, saisi_le: null, etat: 'contestee', ...x,
});
const alarme = (x) => alarmesParArticle([dep(x)])[0];

// ------------------------------------------------------------------ E1 : le bandeau rouge, prix négocié
test('E1 bandeau rouge, prix négocié : titre, phrase « Tu avais négocié… », pourquoi « contester », deux boutons', () => {
  const a = alarme();
  assert.equal(titreAlarme(a), 'Plus cher que le prix négocié · Ciment CEM II 35 kg (réf. CIM35)');
  assert.equal(sp(phraseAlarme(a, { lettre: 'A', moi: MOI })), 'Tu avais négocié 95,00 € le 02/12 avec A. Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  assert.equal(aideAlarme(a), 'On « conteste » (et non « négocie ») parce qu’un prix avait déjà été convenu avec ce fournisseur.');
  assert.equal(peutContester(a), true);
});
test('E1 négocié par quelqu’un d’autre : « Un prix de … avait été négocié … (par <nom lu dans les données>) » ; sans lettre : le nom entier du fournisseur', () => {
  const a = alarme({ fixe_par: 'compta@exemple.fr' });
  assert.equal(sp(phraseAlarme(a, { lettre: 'A', moi: MOI })), 'Un prix de 95,00 € avait été négocié le 02/12 avec A (par Compta). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  assert.match(sp(phraseAlarme(alarme(), { lettre: '', moi: MOI })), new RegExp(`avec ${A}\\.`), 'dépenses illisibles : le nom entier, pas de lettre inventée');
});
test('E1 la date de fin est une simple information : « (accord valable jusqu’au 31/03/2027) », passée ou non, le bandeau et « Contester » sont les mêmes', () => {
  for (const fin of ['2027-03-31', '2026-11-30']) {
    const a = alarme({ date_fin: fin });
    assert.match(sp(phraseAlarme(a, { lettre: 'A', moi: MOI })), new RegExp(`Tu avais négocié 95,00 € le 02/12 avec A \\(accord valable jusqu’au ${fin.slice(8)}/${fin.slice(5, 7)}/${fin.slice(0, 4)}\\)\\. Cette facture compte 100,00 €`));
    assert.equal(peutContester(a), true);
  }
});
test('E1 cas vide et cas d’erreur des lectures : rien au-dessus → aucun bandeau ; vue absente (051 pas installée) → rien, sans erreur ; panne → l’erreur remonte', async () => {
  assert.deepEqual(bandeauxFacture([], [], 'a_valider'), []);
  const absent = { lire: async () => { throw Object.assign(new Error('absente'), { statut: 404 }); }, compter: async () => { throw Object.assign(new Error('absente'), { codeServeur: 'relation_inconnue' }); } };
  assert.deepEqual(await lireDepassementsFacture('fa1042', absent), { lignes: [], absente: true });
  assert.deepEqual(await lireContestationsFacture('fa1042', absent), { lignes: [], absente: true });
  assert.deepEqual(await lireContestations(absent), []);
  assert.deepEqual(await lireTousResultatsContestations(absent), []);
  assert.equal(await compterNegociations({ compter: async (vue) => { if (vue === 'v_contestations_a_traiter') return absent.compter(); return 0; } }), 0, 'vue des contestations absente : elles comptent pour 0, sans erreur');
  const panne = { lire: async () => { throw Object.assign(new Error('panne'), { statut: 500 }); } };
  await assert.rejects(lireDepassementsFacture('fa1042', panne), /panne/);
  await assert.rejects(lireContestationsFacture('fa1042', { lire: async () => ({ lignes: [], tronque: true }) }), /incomplète/);
  assert.equal(TEXTES_CONTESTATION.controleImpossible, 'Le contrôle du prix négocié n’a pas pu être fait : recharge la page.');
});
test('E1 la vue des lignes au-dessus du prix est TOUJOURS lue avec la facture (jamais en entier), colonnes nommées, tri', async () => {
  const appels = [];
  const c = { lire: async (vue, o) => { appels.push({ vue, o }); return { lignes: [] }; } };
  await lireDepassementsFacture('fa1042', c);
  await lireContestationsFacture('fa1042', c);
  assert.deepEqual(appels.map((x) => [x.vue, x.o.filtres]), [['v_lignes_prix_reference', [['facture_id', 'eq', 'fa1042']]], ['v_contestations', [['facture_id', 'eq', 'fa1042']]]]);
  assert.ok(appels.every((x) => Array.isArray(x.o.colonnes) && x.o.colonnes.length > 5 && Array.isArray(x.o.tri)));
  assert.deepEqual(await lireDepassementsFacture('', c), { lignes: [], absente: false });
});

// ------------------------------------------------------------------ E1 b : le bandeau rouge, prix accepté (X7)
test('E1b bandeau rouge, prix ACCEPTÉ (X7) : « Plus cher que le prix accepté », « Tu avais accepté … chez B », un seul bouton (pas de « Contester »)', () => {
  const a = alarme({ genre: 'accepte', designation: 'Enduit de façade 25 kg', reference_fournisseur: 'END25', unite_prix: 'sac', prix_reference: 104, fixe_le: '2026-11-25', prix_facture: 106,
    ecart_unitaire: 2, ecart_montant: 20, ecart_pct: 1.92, fournisseur_id: 'fo-b', fournisseur: 'Comptoir Provençal des Matériaux de Construction' });
  assert.equal(titreAlarme(a), 'Plus cher que le prix accepté · Enduit de façade 25 kg (réf. END25)');
  assert.equal(sp(phraseAlarme(a, { lettre: 'B', moi: MOI })), 'Tu avais accepté 104,00 € le 25/11 chez B. Cette facture compte 106,00 € : +2,00 € par sac, +20,00 € sur la facture.');
  assert.equal(sp(phraseAlarme({ ...a, fixe_par: 'carla@exemple.fr' }, { lettre: 'B', moi: MOI })).split('. Cette')[0], 'Un prix de 104,00 € avait été accepté le 25/11 chez B (par Carla)');
  assert.equal(aideAlarme(a), 'Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ».');
  assert.equal(peutContester(a), false);
  assert.equal(bandeauxFacture([a.ligne], [], 'a_valider')[0].genre, 'rouge');
});

// ------------------------------------------------------------------ B : UN bandeau par ARTICLE (décision de Jérôme du 02/12, remplace X1)
test('B (X1) un bandeau par ARTICLE : le même article sur plusieurs lignes au-dessus du prix → une alarme, montant = la somme, « accepter » envoie la ligne la plus chère', () => {
  const lignes = [dep(), dep({ ligne_id: 'l2', position: 2, prix_facture: 102, quantite_facturee: 5, ecart_unitaire: 7, ecart_montant: 35, ecart_pct: 7.37 }),
    dep({ ligne_id: 'l9', position: 3, article_fournisseur_id: 'art-autre', designation: 'Autre article', reference_fournisseur: null, prix_facture: 96, ecart_unitaire: 1, ecart_montant: 10, ecart_pct: 1.05 })];
  const alarmes = alarmesParArticle(lignes);
  assert.equal(alarmes.length, 2, 'deux articles → deux alarmes (pas trois lignes)');
  const a = alarmes[0];
  assert.deepEqual([a.nbLignes, a.memePrix, a.prix_facture, a.quantite, a.ecart_montant, a.ecart_unitaire], [2, false, 102, 15, 85, 7]);
  assert.equal(sp(phraseAlarme(a, { lettre: 'A', moi: MOI })), 'Tu avais négocié 95,00 € le 02/12 avec A. Cette facture compte jusqu’à 102,00 € sur 2 lignes : jusqu’à +7,00 € par palette, +85,00 € sur la facture.');
  assert.deepEqual(corpsLigne(a), { ligne_id: 'l2', prix_facture: 102 });
  assert.equal(sp(texteEcart(a)), '+85,00 € HT sur 2 lignes (15 palettes)');
  // Deux lignes au MÊME prix : « sur 2 lignes », sans « jusqu’à ».
  const b = alarmesParArticle([dep(), dep({ ligne_id: 'l2', position: 2, quantite_facturee: 5, ecart_montant: 25 })])[0];
  assert.equal(sp(phraseAlarme(b, { lettre: 'A', moi: MOI })), 'Tu avais négocié 95,00 € le 02/12 avec A. Cette facture compte 100,00 € sur 2 lignes : +5,00 € par palette, +75,00 € sur la facture.');
  assert.equal(sp(texteEcart(b)), '+5,00 € × 15 palettes = +75,00 € HT');
  // Une seule contestation pour l'article : un seul bandeau orange.
  assert.deepEqual(bandeauxFacture(lignes, [cont({ montant_demande: 85, prix_facture: 102, quantite: 15 })], 'a_valider').map((x) => x.genre), ['orange', 'rouge']);
});

// ------------------------------------------------------------------ E2 : le prix en rouge dans « Les lignes »
test('E2 la mention sous le prix d’une ligne : « négocié 95,00 € », « accepté 104,00 € » ; avec une remise ou une autre unité : « net … · négocié … »', () => {
  assert.equal(sp(mentionLigne(dep(), { prix_unitaire_ht: 100, unite: 'palette' })), 'négocié 95,00 €');
  assert.equal(sp(mentionLigne(dep({ genre: 'accepte', prix_reference: 104, prix_facture: 106 }), { prix_unitaire_ht: 106, unite: 'sac' })), 'accepté 104,00 €');
  assert.equal(sp(mentionLigne(dep(), { prix_unitaire_ht: 111.11, unite: 'palette' })), 'net 100,00 € · négocié 95,00 €');
  assert.equal(sp(mentionLigne(dep({ unite_prix: 'kg', prix_reference: 3.8, prix_facture: 3.9 }), { prix_unitaire_ht: 97.5, unite: 'sac' })), 'net 3,90 € / kg · négocié 3,80 € / kg');
  const m = depassementsParLigne([dep(), dep({ ligne_id: 'l2' })]);
  assert.deepEqual([...m.keys()], ['l1', 'l2']);
  assert.equal(depassementsParLigne(null).size, 0);
});

// ------------------------------------------------------------------ E3 : la fenêtre « Contester la facture FA-1042 »
test('E3 la fenêtre « Contester » : titre, champs dans l’ordre du dessin, donnée manquante dite (agence pas choisie ; plus de champ « Envoyée par », A.5), corps de l’action', () => {
  const a = alarme();
  assert.equal(titreContester(a), 'Contester la facture FA-1042');
  const champs = champsContester(a, { lettre: 'A', agence: 'Agence Nord · Ville-A', expediteur: 'factures@marchand-materiaux.example' }); // un ancien appelant peut encore passer `expediteur` : il est ignoré
  assert.deepEqual(champs.map((c) => c.libelle), ['Fournisseur', 'Agence', 'Article fournisseur', 'Prix négocié', 'Prix facturé', 'Écart']);
  assert.deepEqual(champs.map((c) => sp(c.valeur)), [`A · ${A}`, 'Agence Nord · Ville-A', 'Ciment CEM II 35 kg (réf. CIM35)', '95,00 € HT le 02/12/2026', '100,00 € HT',
    '+5,00 € × 10 palettes = +50,00 € HT']);
  assert.equal(champs.find((c) => c.cle === 'prix-facture').attention, true);
  const vides = champsContester(a, {});
  assert.deepEqual([vides[1].valeur, vides[1].pourquoi], [null, 'L’agence se choisit dans « Ta décision ».']);
  assert.equal(TEXTES_CONTESTATION.sansExpediteur, undefined);
  assert.ok(!vides.some((c) => c.cle === 'expediteur'));
  assert.equal(vides[0].valeur, A, 'sans lettre : le nom entier');
  assert.deepEqual(corpsLigne(a), { ligne_id: 'l1', prix_facture: 100 });
  assert.equal(TEXTES_CONTESTATION.rienEnvoye, 'Rien n’est envoyé : copie le texte et envoie-le toi-même.');
  assert.equal(TEXTES_CONTESTATION.noterContestation, '✓ Noter la contestation');
});
test('E3 le texte suggéré : celui du dessin, mot pour mot, avec les vraies valeurs ; signé du nom de l’entreprise s’il est connu, sinon rien après « Cordialement, »', () => {
  const t = sp(texteSuggere(alarme(), {}));
  assert.equal(t, ['Bonjour,', '', 'Votre facture FA-1042 du 04/12/2026 compte le Ciment CEM II 35 kg (réf. CIM35) à 100,00 € HT la palette.',
    'Le 02/12/2026, nous avions convenu d’un prix de 95,00 € HT la palette.', '', 'L’écart est de 50,00 € HT sur cette facture (10 palettes × 5,00 €).',
    'Merci de nous envoyer un avoir de 50,00 € HT ou une facture corrigée.', '', 'Cordialement,'].join('\n'));
  assert.ok(sp(texteSuggere(alarme(), { entreprise: 'Entreprise Exemple SARL' })).endsWith('Cordialement,\nEntreprise Exemple SARL'));
  assert.deepEqual(['palette', 'sac', '', 'u', 'big bag'].map(articleUnite), ['la palette', 'le sac', 'l’unité', 'l’unité', 'par big bag']);
  assert.deepEqual([quantiteUnite(10, 'palette'), quantiteUnite(1, 'palette'), quantiteUnite(250, 'kg'), quantiteUnite(3, 'sac'), quantiteUnite(2, '')], ['10 palettes', '1 palette', '250 kg', '3 sacs', '2']);
});
test('E3 la porte : une porte par action, la personne ne vient jamais du corps', async () => {
  const appels = [];
  const actions = { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } };
  await actionContestation('contester_prix_ligne', corpsLigne(alarme()), actions);
  assert.deepEqual(appels, [['contester_prix_ligne', { ligne_id: 'l1', prix_facture: 100 }]]);
  assert.deepEqual(Object.keys(appels[0][1]).sort(), ['ligne_id', 'prix_facture']);
});

// ------------------------------------------------------------------ E4 : le bandeau orange « ⚑ Contestée »
test('E4 bandeau orange : pastille « ⚑ Contestée · par toi le 04/12 », phrase, « La facture n’est pas bloquée » ; la contestation est retrouvée par facture ET article', () => {
  const c = cont();
  const p = pastilleContestation(c, MOI);
  assert.deepEqual([p.libelle, p.classe, p.etat], ['⚑ Contestée · par toi le 04/12', 'negocier', 'contestee']);
  assert.equal(pastilleContestation(cont({ conteste_par: 'compta@exemple.fr' }), MOI).libelle, '⚑ Contestée · par Compta le 04/12');
  assert.equal(sp(phraseContestee(c, { lettre: 'A' })), 'Ciment CEM II 35 kg : négocié 95,00 € avec A, facturé 100,00 € · +50,00 € sur cette facture. Résultat pas encore noté.');
  assert.equal(TEXTES_CONTESTATION.pasBloquee, 'La facture n’est pas bloquée : tu peux l’accepter ou la refuser comme d’habitude.');
  // Les lignes ont été relues (NOUVEL identifiant de ligne) : la contestation reste rattachée par l'article.
  const b = bandeauxFacture([dep({ ligne_id: 'l-nouvelle' })], [c], 'a_valider');
  assert.deepEqual(b.map((x) => [x.genre, x.alarme?.ligne.ligne_id, x.contestation.contestation_id]), [['orange', 'l-nouvelle', 'c1']]);
});
test('X3 la contestation reste sur une facture acceptée (bandeau orange, « accepter le nouveau prix » encore proposé) ou refusée (orange, sans ce bouton)', () => {
  const acceptee = bandeauxFacture([dep({ statut_facture: 'acceptee' })], [cont()], 'acceptee')[0];
  assert.deepEqual([acceptee.genre, Boolean(acceptee.alarme)], ['orange', true]);
  const refusee = bandeauxFacture([], [cont()], 'refusee')[0];
  assert.deepEqual([refusee.genre, refusee.alarme], ['orange', null]);
});

// ------------------------------------------------------------------ E5 : « ✓ Accepter le nouveau prix »
test('E5 (X4) accepter le nouveau prix : la phrase de la confirmation, le corps, le message ; ensuite la contestation notée reste en petit (sa pastille seule)', () => {
  const a = alarme();
  assert.equal(sp(confirmationAccepter(a)), '100,00 € devient le prix de référence de cet article, à la place de 95,00 €. Tu seras prévenu si une facture le dépasse.');
  assert.equal(sp(messagePrixAccepte(a)), 'Nouveau prix accepté : 100,00 €');
  assert.deepEqual(corpsLigne(a), { ligne_id: 'l1', prix_facture: 100 });
  assert.equal(TEXTES_CONTESTATION.accepterPrix, '✓ Accepter le nouveau prix');
  // Après le geste : plus de ligne au-dessus du prix ; la contestation déjà notée reste, en petit.
  assert.deepEqual(bandeauxFacture([], [cont()], 'a_valider').map((x) => x.genre), ['petit']);
  assert.deepEqual(bandeauxFacture([], [], 'a_valider'), [], 'sans contestation : le bandeau disparaît');
});

// ------------------------------------------------------------------ E6 : la fenêtre « Résultat de la contestation » et ses pastilles
test('E6 la fenêtre « Résultat de la contestation » : en-tête, ligne, montant proposé d’office (l’écart), contrôles, avertissement, corps', () => {
  const c = cont();
  assert.equal(enteteResultat(c), `Facture FA-1042 · Ciment CEM II 35 kg · ${A}`);
  assert.equal(sp(ligneResultat(c, MOI)), 'Contestée par toi le 04/12 · négocié 95,00 €, facturé 100,00 € · écart +50,00 € HT');
  assert.equal(montantPropose(c), '50,00');
  assert.equal(sp(phrasePrixReste(c)), 'Le prix négocié (95,00 €) reste le même dans les deux cas. Pour le remplacer, utilise « Accepter le nouveau prix ».');
  for (const montant of ['', '0', '0,00', 'abc']) assert.equal(erreurResultatContestation({ resultat: 'avoir_obtenu', montant }), 'Indique le montant obtenu, ou choisis « Refusé ».', montant);
  assert.equal(erreurResultatContestation({ resultat: 'avoir_obtenu', montant: '50,00' }), null);
  assert.equal(erreurResultatContestation({ resultat: 'refuse', montant: '' }), null);
  assert.equal(erreurResultatContestation({ resultat: '', montant: '50' }), 'Choisis le résultat de la contestation.');
  assert.equal(sp(avertissementMontant({ resultat: 'avoir_obtenu', montant: '60' }, c)), 'Plus grand que l’écart (50,00 €) : vérifie');
  assert.equal(avertissementMontant({ resultat: 'avoir_obtenu', montant: '50,00' }, c), null);
  assert.equal(avertissementMontant({ resultat: 'refuse', montant: '60' }, c), null);
  assert.deepEqual(corpsResultatContestation({ contestationId: 'c1', resultat: 'avoir_obtenu', montant: '50,00', note: '  Avoir promis au téléphone ' }), { contestation_id: 'c1', resultat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis au téléphone' });
  assert.deepEqual(corpsResultatContestation({ contestationId: 'c1', resultat: 'refuse', montant: '50', note: '' }), { contestation_id: 'c1', resultat: 'refuse' });
  assert.equal(corpsResultatContestation({ contestationId: 'c1', resultat: 'avoir_obtenu', montant: '1 234,56', note: 'x'.repeat(5000) }).note.length, 5000, 'la note n’a pas de limite côté écran');
});
test('E6 (X2) les pastilles du résultat : verte « 🤝 Avoir obtenu : 50,00 € · par toi le 09/12 », orange « ✗ Refusé · le fournisseur maintient 100,00 € · par toi le 09/12 »', () => {
  const avoir = cont({ etat: 'avoir_obtenu', resultat: 'avoir_obtenu', montant_obtenu: 50, saisi_par: MOI, saisi_le: '2026-12-09T10:00:00Z' });
  const refus = cont({ etat: 'refusee', resultat: 'refuse', saisi_par: MOI, saisi_le: '2026-12-09T10:00:00Z' });
  assert.deepEqual([sp(pastilleContestation(avoir, MOI).libelle), pastilleContestation(avoir, MOI).classe], ['🤝 Avoir obtenu : 50,00 € · par toi le 09/12', 'acceptee']);
  assert.deepEqual([sp(pastilleContestation(refus, MOI).libelle), pastilleContestation(refus, MOI).classe], ['✗ Refusé · le fournisseur maintient 100,00 € · par toi le 09/12', 'negocier']);
  // X2 : le bandeau garde la forme orange ; la phrase ne dit plus « Résultat pas encore noté ».
  assert.equal(sp(phraseContestee(avoir, { lettre: 'A' })), 'Ciment CEM II 35 kg : négocié 95,00 € avec A, facturé 100,00 € · +50,00 € sur cette facture.');
  assert.equal(bandeauxFacture([dep()], [avoir], 'a_valider')[0].genre, 'orange');
  assert.equal(TEXTES_CONTESTATION.changer, 'changer');
});

// ------------------------------------------------------------------ E7 : l'écran « Négociations » montre aussi les contestations
const neg = (x) => joindreDiscussion(enNegociation({ decision_id: 'd0', article_fournisseur_id: 'a0', fournisseur_id: 'fo-a', fournisseur: A, designation: 'Sable 0/4', etat: 'a_negocier', depuis: '2026-12-01', jours_depuis: 6,
  prix_avant: 106, date_avant: '2026-11-22', prix_moyen_avant: 101, mois_couverts_avant: 12, mois_couverts: 12, en_jeu_an: 400, en_jeu_an_moyen: 120, genre_en_jeu: 'surcout', reference_decision_id: 'ref', ...x }), null, 'absente');
const brute = (x = {}) => ({ contestation_id: 'c1', ligne_id: 'l1', facture_id: 'fa1042', numero: 'FA-1042', date_facture: '2026-12-04', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a', fournisseur: A,
  designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', prix_negocie: 95, negocie_le: '2026-12-02', prix_facture: 100, quantite: 10, ecart_unitaire: 5, ecart_pct: 5.26,
  montant_demande: 50, conteste_par: MOI, conteste_le: '2026-12-04T09:00:00Z', depuis: '2026-12-04', jours_depuis: 3, etat: 'contestee', ...x });
const TREILLIS = brute({ contestation_id: 'c2', facture_id: 'fa7731', numero: 'FA-7731', date_facture: '2026-11-27', article_fournisseur_id: 'art-treillis', fournisseur_id: 'fo-d', fournisseur: 'Société Alpine d’Aciers et Treillis Soudés',
  designation: 'Treillis soudé ST25', reference_fournisseur: null, prix_negocie: 98, negocie_le: '2026-11-20', prix_facture: 100, quantite: 20, ecart_unitaire: 2, ecart_pct: 2.04, montant_demande: 40, depuis: '2026-11-27',
  jours_depuis: 10, resultat: 'avoir_obtenu', montant_obtenu: 40, saisi_par: MOI, saisi_le: '2026-11-30T10:00:00Z', note: 'Avoir reçu par courrier', etat: 'avoir_obtenu' });
// PR 3a (03/12/2026) : « contestation » et « négociation » ne sont plus qu'une seule notion « À négocier ». Les quatre tests E7 d'origine décrivaient l'écran à deux types (colonne et filtre « Type »,
// états « Contestée » et « Avoir obtenu », lignes de contestation dans la table) : leur règle a changé, ils sont donc RÉÉCRITS ci-dessous (même numéro, même sujet, nouvelle règle), jamais supprimés.
test('E7 (réécrit PR 3a) une contestation n’est plus une ligne de la table : une seule notion, pas de colonne ni de filtre « Type », cinq états à cinq mots', () => {
  for (const mort of ['TYPES', 'enLigneContestation', 'libelleType', 'aLienChanger']) assert.equal(logiqueTable[mort], undefined, `${mort} n’existe plus`);
  assert.ok(!COLONNES.some((c) => c.id === 'type' || c.libelle === 'Type'), 'plus de colonne « Type »');
  assert.deepEqual([...ETATS_DISCUSSION], ['a_negocier', 'en_discussion', 'accord', 'refusee', 'terminee']);
  assert.deepEqual(ETATS_DISCUSSION.map((e) => LIBELLES_ETAT_DISCUSSION[e]), ['À négocier', 'En discussion', 'Négociation terminée', 'Négociation terminée', 'Négociation terminée']);
  const l = neg({ decision_id: 'd1' });
  assert.deepEqual([pastilleEtat(l).libelle, pastilleEtat(l).classe], ['À négocier', 'ta-hausse-negocier']);
  assert.deepEqual([aBoutonNoter(l), texteBoutonNoter(l)], [true, 'Noter le résultat']);
  assert.deepEqual(textesPrixObtenu(l).montant, null, 'rien de noté : pas de prix convenu inventé');
  const mots = JSON.stringify([...ETATS_DISCUSSION.map((e) => LIBELLES_ETAT_DISCUSSION[e]), TEXTES]);
  assert.doesNotMatch(mots, /Contest|Avoir obtenu|Négociée/, 'les mots de l’ancienne notion ne sont plus à l’écran');
});
test('E7 (réécrit PR 3a) le filtre État a 5 états (« en cours » = À négocier, En discussion, Accord obtenu) ; le filtre Type n’existe plus ; recherche par le numéro de la facture d’origine', () => {
  const lignes = [neg({ decision_id: 'd1' }), neg({ decision_id: 'd2', etat: 'negociee', prix_obtenu: 95, en_jeu_an: 1200, genre_en_jeu: 'economies' }), neg({ decision_id: 'd3', etat: 'refusee', en_jeu_an: 150 }),
    neg({ decision_id: 'd4', etat: 'terminee', decision_archivee_le: '2026-12-05T10:00:00Z', fin_le: '2026-12-05', en_jeu_an: null })];
  const cles = (l) => l.map((x) => x.decision_id);
  const depart = criteresDeDepart();
  assert.deepEqual(depart.etats, ['a_negocier', 'en_discussion', 'accord']);
  assert.deepEqual(cles(filtrerNegociations(lignes, depart)), ['d1', 'd2']);
  assert.deepEqual(cles(filtrerNegociations(lignes, { etats: ['refusee'] })), ['d3']);
  assert.deepEqual(cles(filtrerNegociations(lignes, { etats: ['terminee', 'refusee'] })), ['d3', 'd4']);
  assert.deepEqual(cles(filtrerNegociations(lignes, { types: ['contestation'] })), ['d1', 'd2', 'd3', 'd4'], 'un critère « types » n’existe plus : il ne filtre rien');
  assert.equal(pastillesFiltres(depart)[0].libelle, 'État : en cours (À négocier, En discussion) et Négociation terminée');
  assert.equal(pastillesFiltres({ etats: ['terminee', 'refusee'] })[0].libelle, 'État : Négociation terminée (sans nouveau prix), Négociation terminée (remplacée)');
  assert.deepEqual(etatsDansLOrdre(['refusee', 'accord', 'a_negocier']), ['a_negocier', 'accord', 'refusee']);
  assert.deepEqual(cles(trierNegociations(filtrerNegociations(lignes, depart), { critere: 'en_jeu', sens: 'desc' })), ['d2', 'd1']);
  assert.equal(texteLignesFermees({ etats: ['terminee', 'refusee'] }, 3), '3 lignes fermées');
  assert.equal(texteLignesFermees({ etats: ['a_negocier'] }, 1), null);
  assert.equal(textePied(7, 3, depart), '3 lignes · 4 autres cachées par le filtre État');
});
test('E7 (réécrit PR 3a) l’en-tête compte « à traiter » (À négocier + En discussion) et « en cours » (+ Accord obtenu) ; l’export n’a plus de colonne « Type » ni « Facture contestée »', () => {
  const lignes = [...['d1', 'd2', 'd3', 'd4'].map((d) => neg({ decision_id: d })), neg({ decision_id: 'd5', etat: 'negociee' }), neg({ decision_id: 'd6', etat: 'negociee' }), neg({ decision_id: 'd7', etat: 'refusee' })];
  assert.equal(texteCompteur(compteursListe(lignes)), '4 à traiter · 6 en cours');
  const f = fichierNegociations([neg({ decision_id: 'd1' }), neg({ decision_id: 'd2', etat: 'refusee' })], new Map([['fo-a', { lettre: 'A' }]]), '2026-12-07');
  for (const nom of ['Type', 'Facture contestée', 'Prix négocié']) assert.ok(!f.entetes.includes(nom), `plus de colonne « ${nom} »`);
  assert.deepEqual(f.lignes.map((l) => l[f.entetes.indexOf('État')]), ['À négocier', 'Négociation terminée (sans nouveau prix)']);
  assert.ok(f.entetes.includes('Prix convenu') && f.entetes.includes('Somme remboursée') && f.entetes.includes('Facture d’origine'));
  assert.ok(f.lignes.every((l) => l.length === f.entetes.length));
});
test('E7 (réécrit PR 3a) cas vide et cas d’erreur : plus aucune phrase « contestation » à l’écran, et une base sans « À négocier » (052) est dite par la bulle « pas disponible »', () => {
  assert.doesNotMatch(String(TEXTES.videAide ?? ''), /contest/i);
  assert.equal(TEXTES.contestationsIllisibles, undefined);
  assert.doesNotMatch(EXPLICATION, /contest/i);
  const ecran = readFileSync(new URL('../js/modules/tableauachats/negociations.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ecran, /contestationsIllisibles|neg-avis-contestations|lireContestations/);
  const donnees = readFileSync(new URL('../js/modules/tableauachats/donnees.js', import.meta.url), 'utf8');
  assert.equal(donnees.match(/lireContestations\(/g).length, 1, 'seule la sauvegarde (Réglages) lit encore les contestations : l’écran ne les lit plus');
  assert.match(donnees.slice(donnees.indexOf('export async function lireContestationsSauvegarde')), /^[^]*lireContestations\(clientBase\(\)\)/);
});

// ------------------------------------------------------------------ E8 : le nombre jaune du menu « Négociations » (UN seul calcul)
const fauxCompteur = (nombres) => { const lus = []; return { lus, compter: async (vue, col) => { lus.push(`${vue}.${col}`); const n = nombres[vue]; if (n instanceof Error) throw n; return n; } }; };
const absente = () => Object.assign(new Error('absente'), { statut: 404 });
// PR 3a : le nombre jaune ne compte plus que « À négocier » + « En discussion » (v_negociations_a_traiter) ; les deux tests E8 d'origine (4 + 1 contestation) sont réécrits.
test('E8 (réécrit PR 3a) le nombre jaune = les négociations à traiter (4), les contestations ne comptent plus, par les DEUX chemins (ouverture du menu, et après un geste)', async () => {
  const c = fauxCompteur({ v_negociations_a_traiter: 4, v_contestations_a_traiter: 1 });
  assert.equal(await compterNegociations(c), 4);
  assert.deepEqual(c.lus, ['v_negociations_a_traiter.decision_id'], 'la vue des contestations n’est plus lue');
  const dits = [];
  await recompterNegociations({ c: fauxCompteur({ v_negociations_a_traiter: 4, v_contestations_a_traiter: 1 }), annoncer: (cle, n) => dits.push([cle, n]) });
  assert.deepEqual(dits, [[CLE_COMPTEUR_NEGOCIATIONS, 4]], 'après un geste : le même nombre');
  // UN seul calcul : recompterNegociations appelle compterNegociations et ne compte plus rien lui-même.
  const source = readFileSync(new URL('../js/modules/achatscommun/periode-base.js', import.meta.url), 'utf8');
  const corps = source.slice(source.indexOf('export async function recompterNegociations'), source.indexOf('/** Règle la période'));
  assert.match(corps, /await compterNegociations\(c\)/);
  assert.doesNotMatch(corps, /\.compter\(/);
});
test('E8 (réécrit PR 3a) base sans 048 : rien (jamais un faux 0) ; une panne : compteur inconnu ; une vue de contestations absente ou en panne ne change plus rien', async () => {
  assert.equal(await compterNegociations(fauxCompteur({ v_negociations_a_traiter: 4, v_contestations_a_traiter: absente() })), 4);
  assert.equal(await compterNegociations(fauxCompteur({ v_negociations_a_traiter: 4, v_contestations_a_traiter: new Error('panne') })), 4);
  assert.equal(await compterNegociations(fauxCompteur({ v_negociations_a_traiter: absente(), v_contestations_a_traiter: 1 })), null);
  const dits = [];
  await recompterNegociations({ c: fauxCompteur({ v_negociations_a_traiter: new Error('panne'), v_contestations_a_traiter: 1 }), annoncer: (cle, n) => dits.push(n) });
  await recompterNegociations({ c: fauxCompteur({ v_negociations_a_traiter: absente(), v_contestations_a_traiter: 1 }), annoncer: (cle, n) => dits.push(n) });
  assert.deepEqual(dits, [null, null]);
  assert.equal(await compterNegociations(fauxCompteur({ v_negociations_a_traiter: 0, v_contestations_a_traiter: 2 })), 0, 'des contestations sans résultat ne comptent plus : rien à traiter = 0');
});

// ------------------------------------------------------------------ E9 : la phrase retirée en partie 1 revient
test('E9 « Le prix obtenu devient le prix négocié. Si une facture arrive plus chère, Factures te le signale. »', () => {
  assert.equal(TEXTE_PRINCIPE, 'Le prix obtenu devient le prix négocié. Si une facture arrive plus chère, Factures te le signale.');
  assert.doesNotMatch(readFileSync(new URL('../.github/A-FAIRE.md', import.meta.url), 'utf8'), /phrase retirée de la fenêtre « Résultat de la négociation »/);
});

// ------------------------------------------------------------------ E10 : le retour « à traiter » sur la carte de Prix et hausses
test('E10 (X5, réécrit PR 3a : « prix de référence » au lieu de « prix négocié », état « accord ») la carte revenue « à traiter » parce que le dernier prix dépasse le prix NÉGOCIÉ : la phrase, avant les trois autres ; les boutons sont là', () => {
  const hausse = { article_fournisseur_id: 'art-ciment', en_hausse: true, a_traiter: true, decision: 'a_negocier', decide_le: '2026-11-19T09:00:00Z', decide_par: MOI, prix_decision: 105, prix_dernier: 100,
    date_dernier: '2026-12-04', prix_premier: 97, date_premier: '2026-05-10', article_reference_id: 'ref', reference_decision: 'ref', coefficient: 1, coefficient_decision: 1 };
  const negociee = { etat_discussion: 'accord', prix_obtenu: 95, saisi_le: '2026-12-02T10:00:00Z' };
  assert.equal(sp(phraseRetour(hausse, 'palette', negociee)), 'Le dernier prix (100,00 € / palette) dépasse le prix de référence du 02/12 (95,00 €)');
  assert.equal(phraseRetour({ ...hausse, prix_dernier: 95.004 }, 'palette', negociee), 'La décision du 19/11 portait sur un prix sorti de la période', 'au centime : 95,004 € ne dépasse pas 95,00 €');
  // Les trois autres phrases ne changent pas (le prix ACCEPTÉ dépassé garde la sienne).
  assert.equal(sp(phraseRetour({ ...hausse, decision: 'acceptee', prix_decision: 100, prix_dernier: 103 }, 'palette', null)), 'Le dernier prix (103,00 € / palette) dépasse le prix de référence du 19/11 (100,00 €)', 'PR 3a (B2) : le prix accepté est le prix de référence, la phrase le dit');
  assert.match(phraseRetour({ ...hausse, reference_decision: 'autre' }, 'palette'), /^Le rapprochement de l’article a changé/);
  assert.equal(phraseRetour({ ...hausse, a_traiter: false }, 'palette', negociee), null);
  const carte = { unite: 'palette', date_dernier: hausse.date_dernier, prix_dernier: 100, date_premier: hausse.date_premier, prix_premier: 97 };
  const z = etatZone({ hausse, carte, filtres: {}, moi: MOI, negociation: negociee });
  assert.deepEqual([z.genre, sp(z.phrase), z.actuelle], ['boutons', 'Le dernier prix (100,00 € / palette) dépasse le prix de référence du 02/12 (95,00 €)', null]);
  assert.equal(etatZone({ hausse: { ...hausse, en_hausse: false }, carte, filtres: {}, negociation: negociee }).genre, 'rien', 'etatZone ne change pas : rien si l’article n’est pas « en hausse »');
});

// ------------------------------------------------------------------ E11 : la sauvegarde du module
test('E11 la sauvegarde : deux tables de plus, « Contestations » et « Résultats des contestations » (le module passe de 3 à 5 tables, la sauvegarde complète de 7 à 9)', () => {
  const index = (readFileSync(new URL('../js/modules/tableauachats/index.js', import.meta.url), 'utf8') + readFileSync(new URL('../js/modules/tableauachats/ecrans.js', import.meta.url), 'utf8'));
  const tables = [...index.matchAll(/zoneSauvegardesAchats\(page, \{ module: 'tableauachats', table: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(tables, ['Tableau de bord', 'Décisions sur les hausses', 'Résultats des négociations', 'Contestations', 'Résultats des contestations']);
  const toutes = ['achatschantiers', 'achatsfournisseurs', 'achatsarticles', 'achatsfactures', 'tableauachats']
    .flatMap((m) => [...(readFileSync(new URL(`../js/modules/${m}/index.js`, import.meta.url), 'utf8') + readFileSync(new URL(`../js/modules/${m}/ecrans.js`, import.meta.url), 'utf8')).matchAll(/zoneSauvegardesAchats\(page, \{ module: '\w+', table: '([^']+)'/g)].map((x) => x[1]));
  assert.equal(toutes.length, 9, toutes.join(', '));
  const f = fichierContestations([{ ...brute(), ...TREILLIS }]);
  assert.equal(f.nom, 'contestations');
  assert.ok(f.lignes.every((l) => l.length === f.entetes.length));
  assert.deepEqual([f.lignes[0][f.entetes.indexOf('Facture')], f.lignes[0][f.entetes.indexOf('Montant demandé')], f.lignes[0][f.entetes.indexOf('État')], f.lignes[0][f.entetes.indexOf('Montant obtenu')]], ['FA-7731', 40, 'Avoir obtenu', 40]);
  assert.ok(!JSON.stringify(f.lignes).includes('@'), 'aucune adresse e-mail dans la sauvegarde');
  const r = fichierResultatsContestations([{ saisi_le: '2026-11-30T10:00:00Z', fournisseur: A, designation: 'Treillis', resultat: 'avoir_obtenu', montant_obtenu: 40, montant_demande: 40, saisi_par: MOI, par_ou: 'ecran', archive_le: null }]);
  assert.equal(r.nom, 'resultats-contestations');
  assert.deepEqual([r.lignes[0][r.entetes.indexOf('Résultat')], r.lignes[0][r.entetes.indexOf('Montant obtenu')]], ['Avoir ou facture corrigée obtenu', 40]);
  assert.deepEqual(fichierContestations([]).lignes, []);
});

// ------------------------------------------------------------------ E12 : rien d'autre ne bouge
test('E12 rien d’autre ne bouge : les fonctions déplacées donnent les mêmes résultats ; une contestation n’entre pas dans les lectures des négociations ni des économies', () => {
  assert.equal(jjmm, quiQuand.jjmm); assert.equal(parQui, quiQuand.parQui); assert.equal(prixEnvoye, quiQuand.prixEnvoye);
  assert.deepEqual([jjmm('2026-12-02'), parQui('Gestion@exemple.fr', 'gestion@exemple.fr'), parQui('compta@exemple.fr', MOI), prixEnvoye(1.23456)], ['02/12', 'par toi', 'par Compta', 1.2346]);
  // Un avoir obtenu ne compte pas dans « Économies obtenues » : aucun fichier des économies (fiche fournisseur, case Dirigeant, totaux) ne lit les contestations.
  for (const f of ['negociation-fournisseur.js', 'negociation-fournisseur-donnees.js', 'negociation-fournisseur-vue.js', 'fiche-fournisseur.js', 'fiche-fournisseur-donnees.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../js/modules/achatscommun/${f}`, import.meta.url), 'utf8'), /contestation/i, f);
  }
  // Modules indépendants : Factures n'importe rien du Tableau de bord, et l'inverse.
  for (const [dossier, interdit] of [['achatsfactures', 'tableauachats'], ['tableauachats', 'achatsfactures'], ['achatscommun', 'tableauachats']]) {
    for (const f of readdirSync(new URL(`../js/modules/${dossier}/`, import.meta.url)).filter((n) => n.endsWith('.js'))) {
      assert.doesNotMatch(readFileSync(new URL(`../js/modules/${dossier}/${f}`, import.meta.url), 'utf8'), new RegExp(`from '\\.\\./${interdit}/`), `${dossier}/${f}`);
    }
  }
});

// ------------------------------------------------------------------ E13 : la date de fin n'est plus qu'une information
test('E13 (réécrit PR 3a : « Accord valable jusqu’au », état « Accord obtenu ») la date de fin est une information : le Gravillon « jusqu’au 30/11 », lu le 07/12, reste « en cours », garde sa pastille et ses économies', () => {
  const g = neg({ decision_id: 'dg', designation: 'Gravillon 4/6', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 99, date_fin: '2026-11-30', saisi_le: '2026-10-02T10:00:00Z', fin_le: null,
    economies_an: 480, en_jeu_an: 480, en_jeu_an_moyen: 240, genre_en_jeu: 'economies', quantite_periode: 120 });
  assert.equal(sp(pastilleEtat(g).libelle), 'Négociation terminée');
  assert.deepEqual([sp(textesPrixObtenu(g).montant), textesPrixObtenu(g).suite], ['99,00 €', 'accord valable jusqu’au 30/11/2026']);
  assert.deepEqual([enJeuDe(g).genre, sp(enJeuDe(g).montant)], ['economies', '≈ 480 €']);
  assert.deepEqual(filtrerNegociations([g], criteresDeDepart()).map((l) => l.decision_id), ['dg'], 'elle reste dans le filtre « en cours »');
  assert.equal(TEXTE_DATE_FIN_INFORMATION, 'Pour mémoire seulement : après cette date, le prix de référence ne change pas tout seul et les alertes continuent.');
  // 06/12 (PR 2c) : la date de fin n’est plus saisie ; la fenêtre ne la propose plus mais RENVOIE celle déjà notée.
  const fenetre = readFileSync(new URL('../js/modules/achatscommun/fenetre-resultat.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fenetre, /date-fin-information|res-date-fin/);
  assert.match(fenetre, /dateFin: en\?\.dateFin/);
});

// ------------------------------------------------------------------ Corrections après relecture (PR 3 du chantier N2, 02/12/2026)
test('C3 (réécrit PR 3a : « prix de référence », état « accord ») « Le dernier prix dépasse le prix de référence » : seulement si le dernier achat est daté APRÈS la négociation ET que le rapprochement est le même ; sinon la raison existante', () => {
  const hausse = { article_fournisseur_id: 'art-ciment', en_hausse: true, a_traiter: true, decision: 'a_negocier', decide_le: '2026-11-19T09:00:00Z', decide_par: MOI, prix_decision: 105, prix_dernier: 100,
    date_dernier: '2026-12-04', prix_premier: 97, date_premier: '2026-05-10', article_reference_id: 'ref', reference_decision: 'ref', coefficient: 1, coefficient_decision: 1 };
  const negociee = { etat_discussion: 'accord', prix_obtenu: 95, saisi_le: '2026-12-02T10:00:00Z' };
  const PHRASE = 'Le dernier prix (100,00 € / palette) dépasse le prix de référence du 02/12 (95,00 €)';
  assert.equal(sp(phraseRetour(hausse, 'palette', negociee)), PHRASE, 'dernier achat le 04/12, négocié le 02/12, même rapprochement : la phrase');
  assert.equal(sp(phraseRetour({ ...hausse, date_dernier: '2026-12-03' }, 'palette', negociee)), PHRASE, 'le lendemain de la négociation : la phrase');
  // Le dernier achat est du jour même de la négociation, ou d'avant : pas cette phrase (la raison existante).
  for (const jour of ['2026-12-02', '2026-11-28']) {
    assert.equal(phraseRetour({ ...hausse, date_dernier: jour }, 'palette', negociee), 'La décision du 19/11 portait sur un prix sorti de la période', `dernier achat le ${jour} : pas la phrase du prix de référence`);
  }
  // Le jour de la négociation est celui de PARIS : notée le 02/12 à 23 h 30 UTC = le 03/12 à Paris ; un achat du 03/12 n'est pas « après ».
  assert.doesNotMatch(String(phraseRetour({ ...hausse, date_dernier: '2026-12-03' }, 'palette', { ...negociee, saisi_le: '2026-12-02T23:30:00Z' })), /dépasse le prix de référence/);
  // Le rapprochement a changé (autre article de référence, ou autre coefficient) : les unités ne se comparent plus → la phrase du rapprochement.
  assert.match(phraseRetour({ ...hausse, article_reference_id: 'autre' }, 'palette', negociee), /^Le rapprochement de l’article a changé depuis la décision du 19\/11/);
  assert.match(phraseRetour({ ...hausse, coefficient: 2 }, 'palette', negociee), /^Le rapprochement de l’article a changé depuis la décision du 19\/11/);
  // Article sans groupe des deux côtés (rien = rien) : même rapprochement, la phrase sort.
  assert.equal(sp(phraseRetour({ ...hausse, article_reference_id: null, reference_decision: null, coefficient: null, coefficient_decision: null }, 'palette', negociee)), PHRASE);
  // Sans date de résultat lisible : on ne peut pas dire « après » → pas la phrase.
  assert.doesNotMatch(String(phraseRetour(hausse, 'palette', { ...negociee, saisi_le: null })), /dépasse le prix de référence/);
});
test('C5 « La facture n’est pas bloquée : tu peux l’accepter ou la refuser… » : seulement sur une facture « à valider », jamais sur une facture déjà acceptée ou refusée', () => {
  assert.equal(direPasBloquee('a_valider'), true);
  assert.equal(direPasBloquee('acceptee'), false);
  assert.equal(direPasBloquee('refusee'), false);
  assert.equal(direPasBloquee(undefined), false);
  // « À négocier » (03/12/2026) : le bandeau d'une facture est dessiné par bandeau-prix.js avec les textes de a-negocier.js ; la phrase n'est posée que par direPasBloquee.
  const ecran = readFileSync(new URL('../js/modules/achatsfactures/bandeau-prix.js', import.meta.url), 'utf8');
  assert.match(ecran, /direPasBloquee\(statut\) \? h\('p', \{ class: 'ct-bandeau-aide'[^\n]*TEXTES\.pasBloquee\) : null/, 'le bandeau ne pose la phrase que par direPasBloquee');
  assert.equal(ecran.match(/TEXTES\.pasBloquee/g).length, 1, 'un seul endroit écrit cette phrase');
});
test('C6 après « Avoir obtenu » : le bandeau montre le résultat SANS « ✓ Accepter le nouveau prix » ; après « Refusée », et tant que rien n’est noté, le bouton reste', () => {
  const avoir = cont({ etat: 'avoir_obtenu', resultat: 'avoir_obtenu', montant_obtenu: 50, saisi_par: MOI, saisi_le: '2026-12-09T10:00:00Z' });
  const refus = cont({ etat: 'refusee', resultat: 'refuse', saisi_par: MOI, saisi_le: '2026-12-09T10:00:00Z' });
  const de = (c, statut = 'a_valider', deps = [dep()]) => bandeauxFacture(deps, c ? [c] : [], statut)[0];
  assert.deepEqual([de(avoir).genre, proposeAccepter(de(avoir))], ['orange', false], 'avoir obtenu : pas de bouton');
  assert.deepEqual([de(refus).genre, proposeAccepter(de(refus))], ['orange', true], 'refusée : le bouton reste (accepter ou renégocier)');
  assert.deepEqual([de(cont()).genre, proposeAccepter(de(cont()))], ['orange', true], 'contestée, résultat pas encore noté : le bouton reste');
  assert.deepEqual([de(null).genre, proposeAccepter(de(null))], ['rouge', true], 'bandeau rouge : le bouton reste');
  assert.equal(proposeAccepter(de(avoir, 'acceptee', [dep({ statut_facture: 'acceptee' })])), false, 'facture acceptée, avoir obtenu : pas de bouton non plus');
  assert.equal(proposeAccepter(de(refus, 'refusee', [])), false, 'facture refusée : aucune ligne au-dessus, pas de bouton (comme avant)');
  assert.equal(proposeAccepter(null), false);
  // « À négocier » (03/12/2026) : le bouton « Accepter le nouveau prix » est posé UNE seule fois et partout (il reste même après un accord : décision de la spec § 4).
  const ecran = readFileSync(new URL('../js/modules/achatsfactures/bandeau-prix.js', import.meta.url), 'utf8');
  assert.equal(ecran.match(/TEXTES\.accepterPrix/g).length, 1, 'un seul endroit pose ce bouton');
  assert.doesNotMatch(ecran, /proposeAccepter/, 'plus de règle « pas de bouton après un accord »');
});
test('C7 (réécrit PR 3a) un seul calcul du nombre jaune : compterContestations reste retirée et plus aucun fichier ne compte la vue des contestations (compterNegociations ne lit que v_negociations_a_traiter)', () => {
  assert.equal('compterContestations' in contestationsDonnees, false);
  const dossiers = ['../js/modules/achatscommun/', '../js/modules/achatsfactures/', '../js/modules/tableauachats/'];
  const compteurs = [];
  for (const d of dossiers) for (const f of readdirSync(new URL(d, import.meta.url)).filter((x) => x.endsWith('.js'))) {
    const source = readFileSync(new URL(d + f, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /compterContestations\(/, `${f} n’appelle pas compterContestations`);
    if (/\.compter\(VUE_CONTESTATIONS_A_TRAITER/.test(source)) compteurs.push(f);
  }
  assert.deepEqual(compteurs, [], 'la vue des contestations à traiter n’est plus comptée nulle part (code mort à retirer en PR 4)');
});
test('C8 une seule parenthèse dans la phrase du bandeau rouge : « (par <nom>, accord valable jusqu’au 31/03/2027) », jamais deux à la suite', () => {
  const a = alarme({ fixe_par: 'compta@exemple.fr', date_fin: '2027-03-31' });
  const phrase = sp(phraseAlarme(a, { lettre: 'A', moi: MOI }));
  assert.equal(phrase, 'Un prix de 95,00 € avait été négocié le 02/12 avec A (par Compta, accord valable jusqu’au 31/03/2027). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  assert.doesNotMatch(phrase, /\) \(/);
  // Les trois autres formes ne changent pas : la personne seule, la date de fin seule, ni l'une ni l'autre.
  assert.match(sp(phraseAlarme(alarme({ fixe_par: 'compta@exemple.fr' }), { lettre: 'A', moi: MOI })), /avec A \(par Compta\)\. Cette facture/);
  assert.match(sp(phraseAlarme(alarme({ date_fin: '2026-11-30' }), { lettre: 'A', moi: MOI })), /^Tu avais négocié 95,00 € le 02\/12 avec A \(accord valable jusqu’au 30\/11\/2026\)\. Cette facture/);
  assert.match(sp(phraseAlarme(alarme({ fixe_par: null }), { lettre: 'A', moi: MOI })), /^Un prix de 95,00 € avait été négocié le 02\/12 avec A\. Cette facture/);
  // Prix ACCEPTÉ : jamais de date de fin, la parenthèse de la personne seule.
  assert.match(sp(phraseAlarme(alarme({ genre: 'accepte', fixe_par: 'compta@exemple.fr', date_fin: '2026-11-30' }), { lettre: 'B', moi: MOI })), /chez B \(par Compta\)\. Cette facture/);
});
test('C9 R3 la phrase sous un prix ACCEPTÉ dépassé : facture « à valider » → « …accepte d’abord la facture, puis va dans « Hausses de prix ». » ; facture déjà acceptée → « …va dans « Hausses de prix ». »', () => {
  assert.equal(TEXTES_CONTESTATION.pourNegocier, 'Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ».');
  assert.equal(aideAlarme(alarme({ genre: 'accepte' }), 'a_valider'), TEXTES_CONTESTATION.pourNegocier);
  // R3 : la facture n'est plus « à valider » : on ne lui dit pas de l'accepter d'abord.
  assert.equal(aideAlarme(alarme({ genre: 'accepte', statut_facture: 'acceptee' }), 'acceptee'), 'Pour négocier ce prix : va dans « Hausses de prix ».');
  assert.equal(aideAlarme(alarme({ genre: 'accepte' }), 'refusee'), 'Pour négocier ce prix : va dans « Hausses de prix ».');
  assert.equal(aideAlarme(alarme(), 'acceptee'), TEXTES_CONTESTATION.pourquoiContester, 'prix négocié : la même phrase quel que soit le statut');
  // « À négocier » (03/12/2026) : ces phrases (« On conteste… », « Pour négocier ce prix… ») ne sont plus dites par la page d'une facture ; la logique reste pour l'écran Négociations (retrait à la PR 4).
  assert.doesNotMatch(readFileSync(new URL('../js/modules/achatsfactures/bandeau-prix.js', import.meta.url), 'utf8'), /aideAlarme|pourquoiContester|pourNegocier/, 'le bandeau de la facture ne les dit plus');
  assert.equal(aideAlarme(alarme({ genre: 'accepte' })), TEXTES_CONTESTATION.pourNegocier);
  assert.equal(aideAlarme(alarme()), TEXTES_CONTESTATION.pourquoiContester, 'prix négocié : la phrase « On conteste… » ne change pas');
});
test('C12 aucun prénom en dur : « (par <nom>) » vient de l’adresse lue dans les données, jamais du code', () => {
  assert.equal(parQui('camille.essai@exemple.fr', MOI), 'par Camille');
  assert.equal(parQui(MOI, MOI), 'par toi');
  for (const f of ['../js/modules/achatscommun/contestations.js', '../js/modules/achatsfactures/bandeau-prix.js', '../js/modules/achatscommun/qui-quand.js']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8').replace(/prenom\.nom@… » → « Prenom »/, ''), /par (Bruno|Camille|Alice|Carla|Ingrid)\b/, `${f} : pas de prénom en dur`);
  }
});
test('R4 pendant le contrôle du prix : « Contrôle du prix en cours… », sur UNE ligne (jamais rien, jamais « rien à signaler » ; N3-A : plus de place réservée pour un bandeau entier)', () => {
  assert.equal(TEXTES_CONTESTATION.controleEnCours, 'Contrôle du prix en cours…');
  const ecran = readFileSync(new URL('../js/modules/achatsfactures/bandeau-prix.js', import.meta.url), 'utf8');
  assert.match(ecran, /if \(!prix && enCours\)/);
  assert.match(ecran, /data(set)?: \{ role: 'controle-prix-en-cours' \}/);
  // N3-A (02/12/2026) : la zone d'attente ne réserve plus de hauteur (sans alarme, la page remontait de 184 px au retour du contrôle).
  const css = readFileSync(new URL('../css/achatscommun.css', import.meta.url), 'utf8');
  assert.match(css, /\.ct-controle-en-cours \{/);
  assert.doesNotMatch(css, /\.ct-controle-en-cours \{[^}]*(min-)?height/, 'aucune hauteur réservée : une seule ligne');
});
