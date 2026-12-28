// Fiche fournisseur, négociation simplifiée (N3, 11/12/2026) : le modèle pur de l'écran (sans navigateur) et les portes des contacts et de l'appel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lirePrixSaisi, corpsAppel, etatEnregistrer, avertissementsPrix, resumeAppel, historiqueParAppel, lienTel, lienMail, corpsAjoutContact, modeleContacts, TEXTES_SIMPLE } from '../js/modules/achatscommun/negociation-fournisseur-simple.js';
import { lignesEnCours, lignesNouvellesHausses } from '../js/modules/achatscommun/negociation-fournisseur-simple.js';
import { creerGestesNegociation } from '../js/modules/achatscommun/negociation-fournisseur-gestes.js';

const esp = (t) => String(t).replace(/[\u00a0\u202f]/g, ' ');
const rangees = [{ id: 'd1', nom: 'Parpaing creux' }, { id: 'd2', nom: 'Sable' }];

test('N3-u1 le prix saisi : virgule ou point, vide = pas de prix, zéro ou texte = refusé', () => {
  assert.deepEqual(lirePrixSaisi('28,5'), { prix: 28.5 });
  assert.deepEqual(lirePrixSaisi(''), { vide: true });
  for (const mauvais of ['abc', '0', '-3']) assert.deepEqual(lirePrixSaisi(mauvais), { invalide: true });
});

test('N3-u2 le corps de la porte « noter l’appel » : la note nettoyée et SEULEMENT les prix saisis (jamais « refus »)', () => {
  const c = corpsAppel({ fournisseurId: 'f', note: '  Bonjour ', rangees, saisies: new Map([['d1', '28,5'], ['d2', '']]) });
  assert.deepEqual(c, { fournisseur_id: 'f', note: 'Bonjour', prix: [{ decision_id: 'd1', prix: 28.5 }] });
  assert.doesNotMatch(JSON.stringify(c), /refus|perdu/i);
});

test('N3-u3 « Enregistrer » : grisé sans note ni prix (avec sa raison), grisé si la base n’a pas 079, actif dès un prix', () => {
  const vide = etatEnregistrer({ note: '', rangees, saisies: new Map() });
  assert.equal(vide.actif, false);
  assert.equal(vide.raison, 'Écris ce qu’il t’a dit ou un prix.');
  assert.equal(etatEnregistrer({ note: 'a', rangees, saisies: new Map(), disponible: false }).raison, 'Pas disponible pour l’instant.');
  assert.equal(etatEnregistrer({ note: '', rangees, saisies: new Map([['d1', '3']]) }).actif, true);
});

test('N3-u4 l’avertissement de fermeture : un par article dont le prix est saisi, avec le prix', () => {
  const a = avertissementsPrix(rangees, new Map([['d1', '28']]));
  assert.equal(a.length, 1);
  assert.equal(esp(a[0].texte), '⚠ En enregistrant, la négociation du Parpaing creux sera fermée à 28,00 €. Il ne sera plus dans tes négociations.');
  assert.deepEqual(avertissementsPrix(rangees, new Map([['d1', '']])), []);
});

test('N3-u5 le résumé d’un appel : la date « à relancer le » est LUE dans la réponse de la porte, jamais recalculée', () => {
  const r = resumeAppel({ ok: true, appel_id: 'a', articles: [{ decision_id: 'd1', ferme: true, prix: 28, a_relancer_le: null }, { decision_id: 'd2', ferme: false, prix: null, a_relancer_le: '2026-12-18' }] }, rangees, 'Fournisseur');
  assert.deepEqual(r.phrases.map(esp), ['Parpaing creux : fermé à 28,00 €.', 'Sable : en cours ; à relancer le 18/12 s’il ne rappelle pas.']);
  assert.equal(r.plusRien, false);
  assert.match(readFileSync(new URL('../js/modules/achatscommun/negociation-fournisseur-simple.js', import.meta.url), 'utf8'), /a_relancer_le/);
});

test('N3-u6 l’historique : UNE ligne par appel (même appel_id sur 2 articles), un contact annulé et son annulation sont ignorés', () => {
  const ev = [
    { id: 1, decision_id: 'd1', type: 'suivi', appel_id: 'a1', ecrit_le: '2026-12-04T10:00:00Z', texte: 'note', auteur: 'x@y.fr' },
    { id: 2, decision_id: 'd2', type: 'suivi', appel_id: 'a1', ecrit_le: '2026-12-04T10:00:00Z', texte: 'note', auteur: 'x@y.fr' },
    { id: 3, decision_id: 'd1', type: 'contact', appel_id: 'a0', ecrit_le: '2026-12-03T10:00:00Z', annule: true },
    { id: 4, decision_id: 'd1', type: 'contact_annule', ecrit_le: '2026-12-03T11:00:00Z', annule_id: 3 },
  ];
  const h = historiqueParAppel(ev, [{ decision_id: 'd1', designation: 'Parpaing' }, { decision_id: 'd2', designation: 'Sable' }]);
  assert.equal(h.length, 1);
  assert.equal(h[0].cle, 'suivi:a1');
});

test('N3-u7 contacts : le principal d’abord, liens tel: et mailto: seulement s’ils sont valables, corps d’ajout nettoyé', () => {
  assert.equal(lienTel('04 00 00 00 01'), 'tel:0400000001');
  assert.equal(lienTel('abc'), null);
  assert.equal(lienMail('a@b.fr'), 'mailto:a@b.fr');
  assert.equal(lienMail('x'), null);
  assert.deepEqual(corpsAjoutContact('f', { nom: ' A ', telephone: '', email: 'a@b.fr', principal: true }), { fournisseur_id: 'f', nom: 'A', email: 'a@b.fr', principal: true });
  const m = modeleContacts({ lecture: 'ok', lignes: [{ id: '1', nom: 'A', principal: false }, { id: '2', nom: 'B', principal: true }] });
  assert.equal(m.lu, true);
  assert.deepEqual(m.contacts.map((c) => c.nom), ['B', 'A']);
  assert.equal(modeleContacts({ lecture: 'panne', lignes: [] }).lu, false);
});

test('N3-u8 aucun texte de l’écran ne dit « refus », « refusé », « perdu » ni « Terminer »', () => {
  assert.doesNotMatch(JSON.stringify(TEXTES_SIMPLE), /refus|perdu|Terminer/i);
});

test('N3-u9 les portes : une porte par action, le corps est transmis tel quel (contacts, appel, copie groupée, nouvelle hausse)', async () => {
  const appels = [];
  const g = creerGestesNegociation({ actions: () => ({ appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true, appel_id: 'ap-1', articles: [] }; } }) });
  await g.ajouterContact({ fournisseur_id: 'f', nom: 'A' });
  await g.modifierContact({ id: 'c', champs: { principal: true } });
  await g.retirerContact({ id: 'c' });
  await g.remettreContact({ id: 'c' });
  await g.noterAppel({ fournisseur_id: 'f', note: 'n' });
  await g.noterContactsGroupes({ decision_ids: ['d1'] });
  await g.annulerContactsGroupes({ decision_ids: ['d1'], appel_id: 'ac-1' });
  assert.deepEqual(appels.map((a) => a[0]), ['ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur', 'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes']);
  assert.deepEqual(appels[6][1], { decision_ids: ['d1'], appel_id: 'ac-1' });
});

test('N3-u10 une porte absente de la base (pas_installe) dit « Pas disponible pour l’instant. »', async () => {
  const g = creerGestesNegociation({ actions: () => ({ appelerActionMetier: async () => { const e = new Error('x'); e.code = 'pas_installe'; throw e; } }) });
  await assert.rejects(() => g.noterAppel({ fournisseur_id: 'f' }), /Pas disponible pour l’instant\./);
});

test('132 Négociations : « ancien -> nouveau » part du PRIX D\u2019AVANT (v_hausses_passage), jamais du premier prix de la période : 10 -> 12 -> 12 et 12 -> 10 -> 11', () => {
  // Lignes « en cours » : détails des prix lus par lireDetailsHausse (prix_avant joint à v_hausses_etat).
  const details = { prix: new Map([
    ['p', { nb_dates: 3, prix_premier: 10, prix_dernier: 12, prix_avant: 10 }],
    ['z', { nb_dates: 3, prix_premier: 12, prix_dernier: 11, prix_avant: 10 }],
    ['m', { nb_dates: 3, prix_premier: 10, prix_dernier: 10, prix_avant: null }],
  ]) };
  const modele = { aNegocier: [{ id: 'd-p', articleId: 'p', nom: 'Persiste', unite: 'u' }, { id: 'd-z', articleId: 'z', nom: 'Zigzag', unite: 'u' }, { id: 'd-m', articleId: 'm', nom: 'Pareil', unite: 'u' }] };
  const l = lignesEnCours({ modele, lignes: new Map(), discussions: null, details });
  const de = (nom) => l.find((x) => x.nom === nom);
  assert.equal(de('Persiste').ancien, 10); assert.equal(de('Persiste').nouveau, 12);
  assert.equal(de('Zigzag').ancien, 10); // avec le premier prix, « 12 -> 11 » aurait été une baisse
  assert.equal(de('Pareil').ancien, null); // aucun prix différent : pas d'ancien prix (la ligne reste, « – »)
  // Nouvelles hausses : l'état de v_hausses_etat porte le prix d'avant joint (joindreAvant).
  const hausseEtat = new Map([['p', { prix_premier: 10, prix_dernier: 12, prix_avant: 10, nb_dates: 3 }], ['z', { prix_premier: 12, prix_dernier: 11, prix_avant: 10, nb_dates: 3 }], ['m', { prix_premier: 10, prix_dernier: 10, prix_avant: null, nb_dates: 3 }]]);
  const nv = lignesNouvellesHausses({ statuts: { a_decider: [{ id: 'p' }, { id: 'z' }, { id: 'm' }] }, hausseEtat, lignes: [], noms: new Map([['p', 'Persiste'], ['z', 'Zigzag'], ['m', 'Pareil']]), articles: [] });
  const nde = (nom) => nv.find((x) => x.nom === nom);
  assert.equal(nde('Persiste').ancien, 10); assert.equal(nde('Persiste').nouveau, 12);
  assert.equal(nde('Zigzag').ancien, 10); assert.equal(nde('Pareil').ancien, null);
});

test('132 (relecture C2) : prix d’avant illisible (panne ou vue absente) : raison « pas lu », jamais « pas de prix d’avant »', async () => {
  const { montantArticle, RAISONS_MONTANT } = await import('../js/modules/achatscommun/hausse-an.js');
  const details = { avantsLus: false, prix: new Map([['a1', { prix_dernier: 12, prix_avant: null }]]), negos: [], quantites: new Map([['a1', 10]]), moisCouverts: 12 };
  assert.deepEqual(montantArticle('a_decider', 'a1', details), { raison: RAISONS_MONTANT.nonLu });
  assert.deepEqual(montantArticle('a_decider', 'a1', { ...details, avantsLus: true }), { raison: RAISONS_MONTANT.avant });
});

test('lienTel : « +33 (0)6 … » ne compose pas le 0 entre parenthèses après l’indicatif', () => {
  assert.equal(lienTel('+33 (0)6 12 34 56 78'), 'tel:+33612345678');
  assert.equal(lienTel('(0)6 12 34 56 78'), 'tel:0612345678');
});
