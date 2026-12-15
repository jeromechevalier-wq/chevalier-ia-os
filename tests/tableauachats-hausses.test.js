// 043 (idée 13, proposition A) : la zone de décision d'une carte de « Prix et hausses » (logique pure, js/modules/tableauachats/hausses-logique.js),
// l'export « Décisions sur les hausses » (csv.js, export.js) et sa tolérance à une base sans la vue. L'écran est vu dans tests/e2e/tableauachats.spec.js (H-1 à H-5).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { clotNegociation, BOUTONS_DECISION, CLASSES_PASTILLE, LIBELLES_DECISION, TEXTE_RETIRE_FILTRES, aNegocier, apresDecision, corpsDecision, etatZone, filtresBloquent, jjmm, jourParis, memePrix, parQui, phraseRetour, prenomDe, prixEnvoye, textePastille } from '../js/modules/tableauachats/hausses-logique.js';
import { filtresParDefaut } from '../js/modules/tableauachats/filtrage.js';
import { fichierDecisionsHausses, LIBELLES_DECISION_CSV } from '../js/modules/tableauachats/csv.js';
import { csvDe } from '../js/modules/tableauachats/csv.js';

const MOI = 'gestion@exemple.fr';
const base = (x = {}) => ({
  article_fournisseur_id: 'a1', en_hausse: true, a_traiter: true, date_premier: '2026-01-10', prix_premier: 20, date_dernier: '2026-11-20', prix_dernier: 26, prix_decision: null, date_prix_decision: null,
  article_reference_id: 'r1', coefficient: 2, reference_decision: null, coefficient_decision: null, decision: null, decide_par: null, decide_le: null, ...x,
});
const decidee = (x = {}) => base({ a_traiter: false, decision: 'a_negocier', prix_decision: 26, date_prix_decision: '2026-11-20', reference_decision: 'r1', coefficient_decision: 2, decide_par: MOI, decide_le: '2026-11-30T09:00:00Z', ...x });
const carte = (x = {}) => ({ date_premier: '2026-01-10', prix_premier: 20, date_dernier: '2026-11-20', prix_dernier: 26, unite: 'm²', ...x });
const DEFAUT = filtresParDefaut();

describe('H-1 boutons et pastilles', () => {
  test('H-1 C8-14 deux boutons (« Changer de fournisseur » retiré à la demande de Jérôme le 30/11/2026), une couleur par décision ; l\'ancienne décision se lit toujours', () => {
    assert.deepEqual(BOUTONS_DECISION.map((b) => b.libelle), ['✓ Accepter le nouveau prix', 'À négocier']);
    assert.equal(LIBELLES_DECISION.changer_fournisseur, '⇄ Changer de fournisseur');
    assert.deepEqual(CLASSES_PASTILLE, { acceptee: 'ta-hausse-acceptee', a_negocier: 'ta-hausse-negocier', changer_fournisseur: 'ta-hausse-changer' });
  });
  test('H-1 (060) pas de ligne dans la base : « sans_achat » ; pas en hausse : « À négocier » seul, jamais « Accepter le nouveau prix » (voir tests/tableauachats-negocier-tout-article.test.js)', () => {
    assert.equal(etatZone({ hausse: null, carte: carte(), filtres: DEFAUT }).genre, 'sans_achat');
    assert.equal(etatZone({ hausse: base({ en_hausse: false, a_traiter: false }), carte: carte(), filtres: DEFAUT }).genre, 'negocier_seul');
  });
  test('H-1 en hausse sans décision : les trois boutons, sans phrase', () => {
    const e = etatZone({ hausse: base(), carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(e.genre, 'boutons');
    assert.equal(e.phrase, null);
    assert.equal(e.actuelle, null);
  });
});

describe('H-1 la carte et la base voient la même fenêtre (relecture Fable)', () => {
  test('H-1 premier achat différent (la carte a coupé un achat de la base, ou l\'inverse) : pas de boutons, même avec le même dernier prix', () => {
    assert.equal(etatZone({ hausse: base(), carte: carte({ date_premier: '2026-02-01' }), filtres: DEFAUT }).genre, 'filtres');
    assert.equal(etatZone({ hausse: base(), carte: carte({ prix_premier: 30 }), filtres: DEFAUT }).genre, 'filtres', 'la carte montrerait une baisse sous des boutons de hausse');
    assert.equal(etatZone({ hausse: base(), carte: carte({ prix_premier: 20.00004 }), filtres: DEFAUT }).genre, 'boutons', 'tolérance de 0,0001 comme la base');
  });
});

describe('H-2 la pastille : qui et quand', () => {
  test('H-2 « par toi » pour la personne connectée (sans tenir compte des majuscules), « par <prénom> » pour un autre', () => {
    assert.equal(parQui(MOI, 'Gestion@Exemple.fr'), 'par toi');
    assert.equal(parQui('achats@exemple.test', MOI), 'par Achats');
    assert.equal(parQui('', MOI), 'par quelqu’un');
    assert.equal(prenomDe('c.leroy2@exemple.test'), 'C');
  });
  test('H-2 décision en cours, rien à revoir : la pastille « À négocier · par toi le 30/11 »', () => {
    const e = etatZone({ hausse: decidee(), carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(e.genre, 'pastille');
    assert.equal(textePastille(e.pastille), 'À négocier · par toi le 30/11');
    assert.equal(e.pastille.classe, 'ta-hausse-negocier');
    const autre = etatZone({ hausse: decidee({ decision: 'changer_fournisseur', decide_par: 'achats@exemple.test' }), carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(textePastille(autre.pastille), '⇄ Changer de fournisseur · par Achats le 30/11');
  });
  test('H-2 « changer » rouvre les boutons, la décision en cours marquée', () => {
    const e = etatZone({ hausse: decidee(), carte: carte(), filtres: DEFAUT, moi: MOI, ouvert: true });
    assert.equal(e.genre, 'boutons');
    assert.equal(e.actuelle, 'a_negocier');
  });
  test('H-2 la date est celle de Paris (23 h 30 UTC le 30/11 = 01/12 à Paris)', () => {
    assert.equal(jourParis('2026-11-30T23:30:00Z'), '2026-12-01');
    assert.equal(jjmm('2026-11-30T23:30:00Z'), '01/12');
    assert.equal(jourParis('2026-11-02'), '2026-11-02');
    assert.equal(jourParis('n’importe quoi'), '');
  });
});

describe('H-3 de nouveau à décider : la phrase au-dessus des boutons', () => {
  test('H-3 le prix a remonté : « Le prix a remonté depuis la décision du 30/11 (26,00 € → 28,00 € / m²) »', () => {
    const h = decidee({ a_traiter: true, prix_dernier: 28, date_dernier: '2026-11-25' });
    const e = etatZone({ hausse: h, carte: carte({ date_dernier: '2026-11-25', prix_dernier: 28 }), filtres: DEFAUT, moi: MOI });
    assert.equal(e.genre, 'boutons');
    assert.match(e.phrase.replace(/[\u00a0\u202f]/g, ' '), /^Le prix a remonté depuis la décision du 30\/11 \(26,00 € → 28,00 € \/ m²\)$/);
    assert.equal(e.actuelle, null, 'à revoir : aucune décision mise en avant');
  });
  test('H-3 rapprochement changé, puis décision d\'une autre période', () => {
    assert.match(phraseRetour(decidee({ a_traiter: true, coefficient: 3 })), /rapprochement de l’article a changé/);
    assert.match(phraseRetour(decidee({ a_traiter: true, article_reference_id: 'r2' })), /rapprochement de l’article a changé/);
    assert.match(phraseRetour(decidee({ a_traiter: true })), /sorti de la période/); // plan C8 : la période de l'espace (12 ou 24 mois), plus « 12 derniers mois » en dur
    assert.equal(phraseRetour(decidee()), null);
    assert.equal(phraseRetour(base()), null);
  });
});

describe('B2 de nouveau à décider : le prix de référence est cité (accord obtenu, prix accepté) ; les autres cas gardent leur phrase', () => {
  const sp = (t) => t.replace(/[\u00a0\u202f]/g, ' ');
  test('B2 (1) accord en cours et conditions d\'aujourd\'hui : « Le dernier prix (… / m²) dépasse le prix de référence du 02/12 (95,00 €) »', () => {
    const h = decidee({ a_traiter: true, prix_dernier: 98, date_dernier: '2026-12-04', article_reference_id: 'r1', reference_decision: 'r1', coefficient: 1, coefficient_decision: 1 });
    const accord = { etat: 'a_negocier', etat_discussion: 'accord', prix_obtenu: 95, saisi_le: '2026-12-02T10:00:00Z' };
    assert.equal(sp(phraseRetour(h, 'm²', accord)), 'Le dernier prix (98,00 € / m²) dépasse le prix de référence du 02/12 (95,00 €)');
    assert.match(sp(phraseRetour(h, 'm²', { ...accord, etat_discussion: 'en_discussion' })), /^Le prix a remonté depuis la décision/, 'pas un accord : la phrase d\'avant');
    assert.match(sp(phraseRetour(decidee({ a_traiter: true, prix_dernier: 98, date_dernier: '2026-12-01' }), 'm²', accord)), /^Le prix a remonté depuis la décision/, 'un achat d\'avant le résultat : la phrase d\'avant');
  });
  test('B2 (2) décision « Prix accepté » et dernier prix au-dessus : la même phrase avec le prix accepté et sa date ; « À négocier » garde « Le prix a remonté… »', () => {
    const acceptee = decidee({ decision: 'acceptee', a_traiter: true, prix_dernier: 28, date_dernier: '2026-11-25' });
    assert.equal(sp(phraseRetour(acceptee, 'm²')), 'Le dernier prix (28,00 € / m²) dépasse le prix de référence du 30/11 (26,00 €)');
    assert.match(sp(phraseRetour(decidee({ a_traiter: true, prix_dernier: 28, date_dernier: '2026-11-25' }), 'm²')), /^Le prix a remonté depuis la décision du 30\/11/);
    assert.match(phraseRetour(decidee({ decision: 'acceptee', a_traiter: true, coefficient: 3 })), /rapprochement de l’article a changé/, 'les autres cas gardent leur phrase');
  });
});

describe('H-4 « Retire les filtres pour décider »', () => {
  test('H-4 une autre période ou un filtre Chantier empêche de décider ; la période par défaut non', () => {
    assert.equal(filtresBloquent(DEFAUT), false);
    assert.equal(filtresBloquent({}), false);
    assert.equal(filtresBloquent({ ...DEFAUT, chantier: { type: 'liste', choix: ['M'] } }), true);
    assert.equal(filtresBloquent({ periode: { ...DEFAUT.periode, du: '2025-01-01' } }), true);
    const e = etatZone({ hausse: base(), carte: carte(), filtres: { periode: { ...DEFAUT.periode, du: '2025-01-01' } }, moi: MOI });
    assert.equal(e.genre, 'filtres');
    assert.equal(TEXTE_RETIRE_FILTRES, 'Retire les filtres pour décider');
  });
  test('H-4 la carte ne montre pas le même dernier achat que la base : pas de boutons (rien n\'est décidé sur un prix qu\'on ne voit pas)', () => {
    assert.equal(etatZone({ hausse: base(), carte: carte({ prix_dernier: 25 }), filtres: DEFAUT }).genre, 'filtres');
    assert.equal(etatZone({ hausse: base(), carte: carte({ date_dernier: '2026-11-19' }), filtres: DEFAUT }).genre, 'filtres');
    assert.equal(etatZone({ hausse: base(), carte: null, filtres: DEFAUT }).genre, 'filtres');
    assert.equal(etatZone({ hausse: base({ prix_dernier: 0.01854 }), carte: carte({ prix_dernier: 0.018543 }), filtres: DEFAUT }).genre, 'boutons', 'tolérance de 0,0001');
  });
  test('H-4 une décision en cours reste visible sous un filtre (sans « changer »)', () => {
    const e = etatZone({ hausse: decidee(), carte: carte(), filtres: { ...DEFAUT, chantier: { type: 'liste', choix: ['M'] } }, moi: MOI });
    assert.equal(e.genre, 'pastille', 'rien à revoir : la pastille, même filtrée');
    const f = etatZone({ hausse: decidee(), carte: carte(), filtres: { ...DEFAUT, chantier: { type: 'liste', choix: ['M'] } }, moi: MOI, ouvert: true });
    assert.equal(f.genre, 'filtres');
    assert.equal(f.pastille.decision, 'a_negocier');
  });
});

describe('H-5 l\'appel et son résultat', () => {
  test('H-5 le corps : article, choix, date et prix VUS (prix arrondi à 4 décimales), jamais d\'identité', () => {
    const c = corpsDecision(base({ prix_dernier: 0.018543219 }), 'acceptee');
    assert.deepEqual(c, { article_fournisseur_id: 'a1', decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 0.0185 });
    assert.equal(prixEnvoye(26), 26);
    assert.ok(memePrix(26, 26.00004));
    assert.ok(!memePrix(26, 26.001));
  });
  test('H-5 après une réussite : plus à décider, la décision et la personne sont celles du geste', () => {
    const apres = apresDecision(base(), 'changer_fournisseur', { moi: MOI, id: 'd9', maintenant: new Date('2026-11-30T10:00:00Z') });
    assert.equal(apres.a_traiter, false);
    assert.equal(apres.decision, 'changer_fournisseur');
    assert.equal(apres.decision_id, 'd9');
    assert.equal(apres.prix_decision, 26);
    assert.equal(apres.coefficient_decision, 2);
    const e = etatZone({ hausse: apres, carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(textePastille(e.pastille), '⇄ Changer de fournisseur · par toi le 30/11');
  });
  test('H-5 la pastille « À négocier » de la barre : décision en cours À négocier, pas à revoir', () => {
    const s = aNegocier([decidee({ article_fournisseur_id: 'x' }), decidee({ article_fournisseur_id: 'y', a_traiter: true }), decidee({ article_fournisseur_id: 'z', decision: 'acceptee' }), base({ article_fournisseur_id: 'w' })]);
    assert.deepEqual([...s], ['x']);
    assert.equal(aNegocier(null).size, 0);
  });
});

describe('H-6 l\'export « Décisions sur les hausses »', () => {
  test('H-6 tout l\'historique, libellés de l\'écran, jours de Paris ; un fichier vide garde ses en-têtes', () => {
    const f = fichierDecisionsHausses([
      { decide_le: '2026-11-30T23:30:00Z', fournisseur: 'Aciers Essai', reference_fournisseur: 'R1', designation: 'Rail', decision: 'a_negocier', prix_decision: 26, date_prix_decision: '2026-11-20', libelle_reference: 'Rail 3 m', unite_reference: 'm', coefficient_decision: 2, decide_par: MOI, par_ou: 'ecran', archive_le: null, archive_par: null },
      { decide_le: '2026-11-02T08:00:00Z', decision: 'acceptee', prix_decision: 20, date_prix_decision: '2026-11-01', archive_le: '2026-11-30T23:30:00Z', archive_par: MOI },
    ]);
    assert.equal(f.nom, 'decisions-hausses');
    assert.equal(f.lignes.length, 2);
    for (const l of f.lignes) assert.equal(l.length, f.entetes.length);
    assert.equal(f.lignes[0][0], '01/12/2026');
    assert.equal(f.lignes[0][4], 'À négocier');
    assert.equal(f.lignes[1][13], '01/12/2026', 'date de remplacement au jour de Paris');
    assert.equal(f.lignes[0][11], 'Gestion', 'la personne par son prénom, jamais son e-mail');
    assert.equal(f.lignes[0][14], '', 'pas remplacée : vide');
    assert.equal(f.lignes[1][14], 'Gestion');
    assert.deepEqual([f.lignes[0][9], f.lignes[0][10]], [2, 0.5], 'C3-2b : le coefficient brut, puis le contenu (1 ÷ coefficient)');
    assert.doesNotMatch(csvDe(f), /@/, 'aucune adresse e-mail dans le fichier');
    const vide = fichierDecisionsHausses([]);
    assert.equal(vide.lignes.length, 0);
    assert.match(csvDe(vide), /^﻿Décidé le;Fournisseur;/);
  });
});

describe('C13 le bouton dit l\'action, la pastille dit l\'état (Jérôme, 01/12/2026)', () => {
  test('C13 bouton « ✓ Accepter le nouveau prix », pastille « ✓ Prix accepté · … », export « Prix accepté »', () => {
    assert.equal(BOUTONS_DECISION.find((b) => b.decision === 'acceptee').libelle, '✓ Accepter le nouveau prix');
    assert.equal(BOUTONS_DECISION.find((b) => b.decision === 'a_negocier').libelle, 'À négocier');
    const e = etatZone({ hausse: decidee({ decision: 'acceptee' }), carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(e.genre, 'pastille');
    assert.equal(textePastille(e.pastille), '✓ Prix accepté · par toi le 30/11');
    assert.equal(LIBELLES_DECISION.a_negocier, 'À négocier', 'l\'état « À négocier » ne change pas');
    assert.equal(LIBELLES_DECISION_CSV.acceptee, 'Prix accepté');
    assert.equal(LIBELLES_DECISION_CSV.a_negocier, 'À négocier');
    const f = fichierDecisionsHausses([{ decide_le: '2026-11-02T08:00:00Z', decision: 'acceptee', prix_decision: 20, date_prix_decision: '2026-11-01' }]);
    assert.equal(f.lignes[0][4], 'Prix accepté');
  });
});

test('2 négociation inconnue (pas lue) : une décision « À négocier » est tenue pour ouverte, à revoir ou non ; une négociation lue et terminée ne l’est pas', () => {
  assert.equal(clotNegociation(decidee(), null), true);
  assert.equal(clotNegociation(decidee({ a_traiter: true }), null), true);
  assert.equal(clotNegociation(decidee({ decision: 'acceptee' }), null), false);
  assert.equal(clotNegociation(base(), null), false);
  assert.equal(clotNegociation(decidee({ a_traiter: true }), { etat_discussion: 'accord' }), false);
});
