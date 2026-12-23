// Étape 3 des hausses (écran 3b) : la date au clavier, l'état de la date et du prix de référence, le corps des appels. Logique pure ; les nombres sont ceux des dessins MH3 (données inventées).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireJourCourt, jourCourt } from '../js/modules/achatscommun/jour-court.js';
import * as R from '../js/modules/achatscommun/reference-negociation.js';
import { negociationFinie } from '../js/modules/tableauachats/hausses-logique.js';
import { alarmesParArticle, prixConvenuDuBandeau, discussionTerminee, sansNouvelleNegociation } from '../js/modules/achatscommun/a-negocier.js';
import { fausseProposition, ACHATS_ENDUIT, ACHATS_PANNEAU } from './_fausse-proposition.js';

const base = { achats: ACHATS_ENDUIT, aujourdhui: '2026-12-22' };
const demander = (corps, m = base) => fausseProposition(m, corps).corps;
const depart = (m = base) => R.creerEtatReference({ articleId: 'art-1', proposition: demander({ article_fournisseur_id: 'art-1' }, m) });
/** Ce que fait champs-reference.js, sans réseau. Rend les corps envoyés. */
function proposer(etat, m = base) {
  const n = R.lancerDemande(etat), envoyes = [];
  const dabord = R.demanderPrixDeLaBase(etat), tapee = etat.prixTape !== null;
  if (dabord) { const c = R.corpsProposition(etat, { avecPrix: false }); envoyes.push(c); R.recevoirProposition(etat, n, demander(c, m), { suite: tapee }); }
  if (tapee) { const c = R.corpsProposition(etat); envoyes.push(c); R.recevoirProposition(etat, n, demander(c, m), { tape: true }); }
  return envoyes;
}

test('ON-8 la date au clavier : JJ/MM/AA, 1 chiffre et 4 chiffres acceptés ; impossible, illisible : refusés ; vide : null', () => {
  assert.equal(lireJourCourt('12/06/26'), '2026-06-12');
  assert.equal(lireJourCourt('1/6/26'), '2026-06-01');
  assert.equal(lireJourCourt(' 01/06/2026 '), '2026-06-01');
  assert.equal(lireJourCourt('29/02/28'), '2028-02-29');
  for (const t of ['31/02/26', '29/02/26', 'abc', '12-06-26', '12/13/26', '00/06/26', '12/06/126', '12/06/1926']) assert.equal(lireJourCourt(t), undefined, t);
  assert.equal(lireJourCourt('  '), null);
  assert.equal(jourCourt('2026-06-12'), '12/06/26');
  assert.equal(jourCourt(null), '');
  const etat = depart();
  for (const t of ['31/02/26', 'abc', '']) { assert.equal(R.poserDate(etat, t), false); assert.equal(etat.erreurs.date, R.TEXTES_REFERENCE.dateIllisible); assert.equal(R.peutConfirmer(etat), false); }
});

test('ON-2 et ON-6 la proposition de départ peut partir telle quelle : la facture et la date affichées, jamais le prix s’il n’est pas tapé', () => {
  const etat = depart();
  assert.equal(R.peutConfirmer(etat), true);
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-3', date_reference: '2026-06-12' });
  assert.deepEqual([etat.proposition.total_euros, etat.proposition.enjeu_an, etat.prixPropose], [300, 640, 100]);
});

test('ON-3 date changée : l’appel part sans facture ; la facture et le prix suivent', () => {
  const etat = depart();
  assert.equal(R.poserDate(etat, '01/05/26'), true);
  assert.equal(R.peutConfirmer(etat), false);
  assert.deepEqual(proposer(etat), [{ article_fournisseur_id: 'art-1', date_reference: '2026-05-01' }]);
  assert.deepEqual([etat.factureId, etat.prixPropose, etat.proposition.total_euros], ['fac-2', 96, 780]);
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-2', date_reference: '2026-05-01' });
});

test('ON-4 prix tapé : la facture reste, l’origine est « tape » ; la date changée ensuite ne le change pas ; case vidée ou prix proposé retapé : le prix proposé revient', () => {
  const etat = depart();
  R.poserPrix(etat, '98,00');
  assert.deepEqual(proposer(etat), [{ article_fournisseur_id: 'art-1', facture_id: 'fac-3', date_reference: '2026-06-12', prix_reference: 98, origine_prix: 'tape' }]);
  assert.deepEqual([etat.proposition.total_euros, etat.prixPropose], [450, 100]);
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-3', date_reference: '2026-06-12', prix_reference: 98, origine_prix: 'tape' });
  R.poserDate(etat, '01/05/26');
  const corps = proposer(etat);
  assert.equal(corps.length, 2); // le prix de la base d'abord (pour « Vide la case pour revenir à 96,00 € »), puis le prix tapé sur la même facture
  assert.deepEqual(corps[1], { article_fournisseur_id: 'art-1', facture_id: 'fac-2', date_reference: '2026-05-01', prix_reference: 98, origine_prix: 'tape' });
  assert.deepEqual([etat.prixTape, etat.prixPropose], [98, 96]);
  R.poserPrix(etat, ''); proposer(etat);
  assert.deepEqual([etat.prixTape, etat.proposition.prix_reference], [null, 96]);
  R.poserPrix(etat, '96'); assert.equal(etat.prixTape, null);
  for (const t of ['abc', '0', '-3']) { assert.equal(R.poserPrix(etat, t), false, t); assert.ok(etat.erreurs.prix); assert.equal(R.peutConfirmer(etat), false); }
});

test('ON-5 une réponse ou un refus en retard est ignoré ; pendant la frappe et la recherche, rien ne peut partir', () => {
  const etat = depart();
  R.noterFrappe(etat, 'date', true); assert.equal(R.peutConfirmer(etat), false); R.noterFrappe(etat, 'date', false); assert.equal(R.peutConfirmer(etat), true);
  R.poserDate(etat, '01/05/26'); const vieux = R.lancerDemande(etat);
  R.poserDate(etat, '12/06/26'); const neuf = R.lancerDemande(etat);
  assert.equal(R.recevoirProposition(etat, vieux, demander({ date_reference: '2026-05-01' })), false);
  assert.equal(R.recevoirRefus(etat, vieux, new Error('panne')), false);
  assert.equal(R.peutConfirmer(etat), false);
  assert.equal(R.recevoirProposition(etat, neuf, demander({ date_reference: '2026-06-12' })), true);
  assert.equal(etat.factureId, 'fac-3');
  const enVol = R.lancerDemande(etat); R.poserDate(etat, 'abc'); // une date illisible annule aussi la recherche en cours
  assert.equal(R.recevoirProposition(etat, enVol, demander({})), false);
  assert.equal(R.peutConfirmer(etat), false);
});

test('ON-7 aucune hausse : rien à confirmer ; un prix seul ne lance rien ; la date, puis le prix : 225 et 300', () => {
  const m = { ...base, achats: ACHATS_PANNEAU };
  const etat = depart(m);
  assert.deepEqual([etat.aucuneHausse, etat.date, etat.prixPropose, R.peutConfirmer(etat)], [true, null, null, false]);
  assert.equal(R.poserPrix(etat, '95'), false);
  R.poserPrix(etat, ''); R.poserDate(etat, '05/05/26'); proposer(etat, m);
  assert.deepEqual([etat.factureId, etat.prixPropose], ['pan-2', 100]);
  R.poserPrix(etat, '95,00'); proposer(etat, m);
  assert.deepEqual([etat.proposition.total_euros, etat.proposition.enjeu_an], [225, 300]);
  assert.equal(R.peutConfirmer(etat), true);
});

test('ON-9 aucun achat depuis : sous la date ; aucun achat avant : bouton éteint tant qu’aucun prix n’est tapé ; avoir de 0 € : permis', () => {
  const etat = depart();
  R.poserDate(etat, '20/12/26');
  const r = fausseProposition(base, R.corpsProposition(etat)).corps;
  R.recevoirRefus(etat, R.lancerDemande(etat), Object.assign(new Error(r.message), { code: r.code }));
  assert.equal(etat.erreurs.date, 'Aucun achat de cet article depuis le 20/12/26.');
  R.poserDate(etat, '01/01/26'); proposer(etat);
  assert.equal(etat.proposition.etat, 'sans_prix'); assert.equal(R.peutConfirmer(etat), false);
  R.poserPrix(etat, '96'); proposer(etat); assert.equal(R.peutConfirmer(etat), true);
  R.poserDate(etat, '18/09/26'); R.poserPrix(etat, ''); proposer(etat);
  assert.equal(etat.proposition.total_euros, 0); assert.equal(R.peutConfirmer(etat), true);
});

test('ON-10 une panne se dit et n’éteint pas la saisie ; la date suivante la fait disparaître', () => {
  const etat = depart();
  R.poserDate(etat, '01/05/26'); R.recevoirRefus(etat, R.lancerDemande(etat), new Error('Connexion impossible, réessaie.'));
  assert.equal(etat.erreurs.autre, 'Connexion impossible, réessaie.'); assert.equal(etat.date, '2026-05-01'); assert.equal(R.peutConfirmer(etat), false);
  R.poserDate(etat, '01/05/26'); proposer(etat); assert.equal(etat.erreurs.autre, null); assert.equal(R.peutConfirmer(etat), true);
});

test('ON-11 négociation finie : accord ou refus notés ; jamais une négociation ouverte ou inconnue', () => {
  assert.deepEqual(['accord', 'refusee', 'a_negocier', 'en_discussion', 'terminee'].map((e) => negociationFinie({ etat_discussion: e })), [true, true, false, false, false]);
  assert.equal(negociationFinie(null), false);
});

// ------------------------------------------------------------------ Étape 3c : le bandeau d'une facture
const alarme = (x = {}) => alarmesParArticle([{ ligne_id: 'l1', article_fournisseur_id: 'art-1', position: 1, genre: 'negocie', prix_reference: 102, fixe_le: '2026-09-03', prix_facture: 104, quantite_facturee: 25, ...x }])[0];
const LIGNE = [{ id: 'l1', quantite: '25.000' }];
test('ON-13 le prix convenu du bandeau : négocié seulement, et seulement si le bandeau compte comme la facture', () => {
  assert.deepEqual(prixConvenuDuBandeau(alarme(), LIGNE), { prix: 102, le: '2026-09-03', plafond: 104 });
  assert.equal(prixConvenuDuBandeau(alarme({ genre: 'accepte' }), LIGNE), null);
  assert.equal(prixConvenuDuBandeau(alarme({ quantite_facturee: 24.5 }), LIGNE), null, 'coefficient proche de 1 : autre unité quand même');
  for (const lignes of [[], null, [{ id: 'l1', quantite: null }]]) assert.equal(prixConvenuDuBandeau(alarme(), lignes), null, 'ligne introuvable : pas vérifiable, pas repris');
  assert.equal(prixConvenuDuBandeau(alarme({ prix_reference: null }), LIGNE), null);
});
test('ON-13 et ON-15 le prix de la facture lu par la base doit être entre le prix convenu et le prix du bandeau', () => {
  const c = { prix: 102, plafond: 104 };
  assert.deepEqual([104, 103, 102, 104.00005].map((p) => R.convenuDansLUnite({ facture_prix: p }, c)), [true, true, true, true]);
  assert.deepEqual([5.2, 2080, null].map((p) => R.convenuDansLUnite({ facture_prix: p }, c)), [false, false, false]);
});
test('ON-13 l’état avec un prix convenu : origine « prix_convenu » dans la proposition et l’envoi ; tapé puis vidé : il revient ; autre unité à une autre date : écarté pour cette date seulement', () => {
  const convenu = { prix: 102, le: '2026-09-03' };
  const envoi = { prix_reference: 102, origine_prix: 'prix_convenu' };
  const etat = R.creerEtatReference({ articleId: 'art-1', prixConvenu: convenu, proposition: demander({ facture_id: 'fac-4', ...envoi }) });
  assert.deepEqual([etat.prixPropose, etat.prixTape, etat.proposition.total_euros, R.peutConfirmer(etat)], [102, null, 50, true]);
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-4', date_reference: '2026-09-18', ...envoi });
  R.poserPrix(etat, '102'); assert.equal(etat.prixTape, null, 'le prix convenu retapé reste convenu');
  R.poserPrix(etat, '98'); proposer(etat);
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-4', date_reference: '2026-09-18', prix_reference: 98, origine_prix: 'tape' });
  R.poserPrix(etat, ''); assert.deepEqual(proposer(etat), [{ article_fournisseur_id: 'art-1', facture_id: 'fac-4', date_reference: '2026-09-18', ...envoi }]);
  R.poserDate(etat, '12/06/26'); assert.deepEqual(proposer(etat), [{ article_fournisseur_id: 'art-1', date_reference: '2026-06-12', ...envoi }]);
  R.poserDate(etat, '01/05/26');
  const n = R.lancerDemande(etat), autre = { ...demander({ date_reference: '2026-05-01', ...envoi }), unite: 'KG' };
  assert.equal(R.ecarterConvenu(etat, n - 1, autre), false, 'réponse en retard : rien');
  assert.equal(R.ecarterConvenu(etat, n, autre), true);
  assert.deepEqual(R.corpsProposition(etat, { avecPrix: false }), { article_fournisseur_id: 'art-1', date_reference: '2026-05-01' });
  R.recevoirProposition(etat, n, demander({ date_reference: '2026-05-01' }));
  assert.deepEqual(R.corpsReference(etat), { facture_id: 'fac-2', date_reference: '2026-05-01' });
  R.poserDate(etat, '12/06/26'); assert.equal(R.convenuDe(etat).prix, 102);
});
test('ON-11 du bandeau : terminée = accord ou refus ; base pas à jour : la même facture ne peut pas en rouvrir une', () => {
  assert.deepEqual([null, { etat: 'a_negocier' }, { etat: 'accord' }, { etat: 'refusee' }].map(discussionTerminee), [false, false, true, true]);
  assert.deepEqual(['f1', 'f2', null].map((f) => sansNouvelleNegociation({ etat: 'accord', facture_origine_id: f }, 'f1')), [true, false, false]);
});
