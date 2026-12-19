// Négociations, PR NGmsg (19/12/2026) : le message de négociation (facture avant et après, référence, retour au prix d'avant, demande d'avoir). Dessin validé « NGmsg v2 ».
// Logique pure, données inventées (Fournisseur A, « Entreprise Test »). L'avoir vient de `modeleAvoirs` : jamais recalculé dans le message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { texteContactGroupe } from '../js/modules/achatscommun/negociation-fournisseur-contact.js';
import { modeleAvoirs, TEXTES_AVOIR } from '../js/modules/achatscommun/negociation-fournisseur-avoir.js';
import { factureDuJour, facturesDeHausse, detailEcran, TEXTES_MESSAGE } from '../js/modules/achatscommun/negociation-message.js';
import { lireFacturesHausse } from '../js/modules/achatscommun/negociation-message-donnees.js';
import { texteContact } from '../js/modules/achatscommun/a-negocier.js';
import { formater } from '../js/modules/achatscommun/formats-prix.js';

const plat = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
const F = (numero, date, prix, quantite) => ({ numero, date, prix, quantite });
/** Un article cité : sa décision, sa ligne de négociation, sa hausse lue et ses deux factures. */
function article(id, designation, reference, { premier, dernier, dp, dd, avant, apres, ligne = {}, hausse = {} } = {}) {
  return {
    id, ligne: { designation, reference_fournisseur: reference, unite_prix: 'unité', facture_origine_id: null, prix_reference_garde: null, article_fournisseur_id: `art-${id}`, ...ligne },
    hausse: premier === undefined ? null : { prix_premier: premier, date_premier: dp, prix_dernier: dernier, date_dernier: dd, variation_pct: Math.round(((dernier - premier) / premier) * 1000) / 10, ...hausse },
    factures: { avant: avant ?? null, apres: apres ?? null },
  };
}
const A1 = () => article('d1', 'Enduit de façade gris 25 kg', 'EF-2504', { premier: 21.95, dernier: 32.37, dp: '2026-02-12', dd: '2026-04-14', avant: F('FA-2025-0412', '2026-02-12', 21.95, 40), apres: F('FA-2026-0877', '2026-04-14', 32.37, 40) });
const A2 = () => article('d2', 'Panneau isolant 120 × 40', 'PI-120', { premier: 30.79, dernier: 34.7, dp: '2026-05-05', dd: '2026-09-18', avant: F('FA-2026-0530', '2026-05-05', 30.79, 25), apres: F('FA-2026-1204', '2026-09-18', 34.7, 25) });
const A3 = () => article('d3', 'Tuile plate, nature', 'TP-96', { premier: 9.01, dernier: 9.54, dp: '2026-05-05', dd: '2026-09-18', avant: F('FA-2026-0545', '2026-05-05', 9.01, 120), apres: F('FA-2026-1210', '2026-09-18', 9.54, 120) });
/** Ce que lit lireAvoirsFournisseur : un total par négociation (rang 1) et le détail ligne par ligne. */
function avoirs({ d1 = 416.8, d2 = 97.75, d3 = 95.4, raison = null, lecture = 'ok' } = {}) {
  const t = (id, total, ecart, q, nb = 1) => (total === 'aucun' ? [] : [{ decision_id: id, total: total === null ? null : String(total), nb_factures: nb, depuis: '2026-04-14', unite_prix: 'unité', prix_reference: 20, raison, rang: 1, ligne_id: `l-${id}`, numero: 'FA', date_facture: '2026-04-14', prix_facture: 30, quantite: q, ecart_unitaire: ecart, montant: total }]);
  const brut = [...t('d1', d1, 10.42, 40), ...t('d2', d2, 3.91, 25), ...t('d3', d3, 0.53, 90, 2), ...(d3 && d3 !== 'aucun' ? t('d3', d3, 0.53, 90, 2).map((x) => ({ ...x, ligne_id: 'l-d3-bis' })) : [])];
  return { lecture, detailComplet: true, totaux: brut.map(({ ligne_id, numero, date_facture, prix_facture, quantite, ecart_unitaire, montant, ...x }) => x), lignes: brut };
}
const modele = (arts, av = avoirs()) => modeleAvoirs(arts.map((a) => ({ id: a.id, nom: a.id })), av);
const message = (arts, { av = avoirs(), entreprise = 'Entreprise Test' } = {}) => plat(texteContactGroupe(arts, { entreprise, avoirs: modele(arts, av) }));

test('NGmsg.1 un article : désignation, « Réf. », facture avant et après, « Soit … », retour au prix d’avant, demande d’avoir avec son calcul ; plus de « en parler »', () => {
  const t = message([A1()]);
  assert.equal(t, [
    'Bonjour,', '',
    'Nous avons relevé une hausse sur cet article :',
    'Enduit de façade gris 25 kg (Réf. EF-2504)',
    '• Facture avant : FA-2025-0412 du 12/02/2026 · 21,95 € HT l’unité · 40 unités',
    '• Facture après : FA-2026-0877 du 14/04/2026 · 32,37 € HT l’unité · 40 unités',
    'Soit +47,5 % (de 21,95 € à 32,37 € HT l’unité).', '',
    'Pouvons-nous revenir à 21,95 € HT l’unité ?',
    'Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse : 416,80 € HT (écart de 10,42 € × 40 unités) ?', '',
    'Cordialement,', 'Entreprise Test'].join('\n'));
  assert.ok(!/en parler|\bBL\b|bon de livraison|ailleurs|concurren/i.test(t));
});

test('NGmsg.2 trois articles : un tableau en texte simple aligné, une ligne de total, UNE demande de retour, UNE demande d’avoir avec le total', () => {
  const t = message([A1(), A2(), A3()]);
  const lignes = t.split('\n');
  const enTete = lignes.find((l) => l.startsWith('Article (réf.)'));
  assert.ok(enTete, 'un en-tête de tableau');
  for (const mot of ['Facture avant', 'Facture après', 'Var.', 'Avoir']) assert.ok(enTete.includes(mot), mot);
  // colonnes alignées : chaque en-tête commence au même caractère que la valeur de sa colonne, sur toutes les lignes du tableau
  const ligneEnduit = lignes.find((l) => l.startsWith('Enduit'));
  const ligneTuile = lignes.find((l) => l.startsWith('Tuile'));
  assert.equal(ligneEnduit.indexOf('FA-2025-0412'), enTete.indexOf('Facture avant'));
  assert.equal(ligneEnduit.indexOf('FA-2026-0877'), enTete.indexOf('Facture après'));
  assert.equal(ligneTuile.indexOf('FA-2026-1210'), enTete.indexOf('Facture après'));
  assert.equal(ligneEnduit.indexOf('+47,5 %'), enTete.indexOf('Var.'));
  assert.equal(ligneEnduit.length, ligneTuile.length, 'la colonne « Avoir » est alignée à droite');
  assert.ok(lignes.some((l) => /^\s*Total de l’avoir demandé : 609,95 € HT$/.test(l)));
  assert.equal(t.match(/Pouvons-nous revenir/g).length, 1);
  assert.ok(t.includes('Pouvons-nous revenir, pour ces 3 articles, aux prix de la facture « avant » ?'));
  assert.equal(t.match(/Pouvez-vous établir un avoir/g).length, 1);
  assert.ok(t.includes('Pouvez-vous établir un avoir de 609,95 € HT correspondant à l’écart facturé depuis la hausse ?'));
  assert.ok(t.includes('(2 factures)'), 'l’avoir de la tuile couvre deux factures');
  assert.equal(t.match(/Cordialement,/g).length, 1);
  assert.ok(t.endsWith('Cordialement,\nEntreprise Test'));
});

test('NGmsg.3 le total du message est celui de modeleAvoirs (le même que « Avoir possible » du bloc privé) ; décocher un article le retire du total, recocher le remet', () => {
  const tous = [A1(), A2(), A3()];
  const m = modele(tous);
  assert.equal(m.total, 609.95);
  assert.ok(message(tous).includes(`${formater(m.total, 'prix')} HT`.replace(/[\u202f\u00a0]/g, ' ')));
  const sans3 = [A1(), A2()];
  const t2 = message(sans3);
  assert.equal(modele(sans3).total, 514.55);
  assert.ok(t2.includes('Total de l’avoir demandé : 514,55 € HT'));
  assert.ok(!t2.includes('Tuile') && !t2.includes('TP-96') && !t2.includes('609,95'));
  assert.ok(t2.includes('pour ces 2 articles'));
  assert.ok(message(tous).includes('Tuile plate'), 'recoché : il revient');
  // un seul article restant : le texte d'un article, son total
  assert.ok(message([A2()]).includes(': 97,75 € HT (écart de 3,91 € × 25 unités) ?'));
});

test('NGmsg.4 référence absente : aucune mention « Réf. », aucun tiret ni trou (un article, puis tous) ; à l’écran « Réf. – ⓘ »', () => {
  const sansRef = (a) => ({ ...a, ligne: { ...a.ligne, reference_fournisseur: null } });
  const un = message([sansRef(A2())]);
  assert.ok(un.includes('\nPanneau isolant 120 × 40\n'));
  assert.ok(!/Réf\.|\(\s*\)|—/.test(un));
  const tous = message([sansRef(A1()), sansRef(A2()), sansRef(A3())]);
  assert.ok(!/Réf\./.test(tous));
  assert.ok(tous.includes('Tuile plate, nature  '), 'la désignation seule, sans trou');
  const d = detailEcran(sansRef(A1()), modele([A1()]));
  assert.equal(d.reference, null);
  assert.equal(d.refPourquoi, TEXTES_MESSAGE.refAbsente);
  assert.equal(detailEcran(A1(), modele([A1()])).reference, 'EF-2504');
});

test('NGmsg.5 quantité de la facture « après » absente : la quantité est omise, la cellule d’avoir est vide, AUCUN total, la demande d’avoir reste sans montant ; l’écran dit pourquoi', () => {
  const a3 = A3();
  a3.factures.apres = F('FA-2026-1210', '2026-09-18', 9.54, null);
  const av = avoirs({ d3: null });
  const t = message([A1(), A2(), a3], { av });
  assert.ok(t.includes('18/09/2026 · 9,54 €\n') || /18\/09\/2026 · 9,54 €$/m.test(t), 'quantité omise : « 9,54 € »');
  assert.ok(!/Total de l’avoir/.test(t));
  assert.ok(t.includes('Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse ?'));
  assert.ok(!/avoir de \d/.test(t));
  const ligneTuile = t.split('\n').find((l) => l.startsWith('Tuile plate'));
  assert.ok(!/€\s*$/.test(ligneTuile), 'cellule d’avoir vide pour cet article');
  const d = detailEcran(a3, modele([a3], av));
  assert.equal(d.avoir.texte, null);
  assert.equal(d.avoir.pourquoi, TEXTES_MESSAGE.quantiteAbsente);
  // un seul article, quantité absente : phrases à puces, « 9,54 € HT l'unité » sans « × »
  const seul = message([a3], { av });
  assert.ok(/Facture après : FA-2026-1210 du 18\/09\/2026 · 9,54 € HT l’unité$/m.test(seul));
  assert.ok(seul.includes('Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse ?'));
});

test('NGmsg.6 avoir non calculable pour tous (sans prix d’avant, facture refusée, vue absente) : phrase d’avoir sans montant, ni colonne « Avoir » ni total ; l’écran donne la raison du modèle', () => {
  for (const [av, raison] of [[avoirs({ raison: 'sans_reference' }), TEXTES_AVOIR.sansReference], [avoirs({ raison: 'refusee' }), TEXTES_AVOIR.refusee], [avoirs({ lecture: 'absente' }), TEXTES_AVOIR.absente]]) {
    const arts = [A1(), A2()];
    const t = message(arts, { av });
    const entete = t.split('\n').find((l) => l.startsWith('Article (réf.)'));
    assert.ok(!entete.includes('Avoir'), 'pas de colonne Avoir');
    assert.ok(!/Total de l’avoir|avoir de \d/.test(t));
    assert.ok(t.includes('Pouvez-vous établir un avoir correspondant à l’écart facturé depuis la hausse ?'));
    assert.equal(detailEcran(arts[0], modele(arts, av)).avoir.pourquoi, raison);
  }
});

test('NGmsg.7 plusieurs factures le même jour : la plus récente est citée ; à égalité de jour, le plus grand identifiant ; un prix ou un numéro illisible ne compte pas', () => {
  const l = (facture_id, numero, extra = {}) => ({ ligne_id: `l${facture_id}`, facture_id, numero, date_prix: '2026-02-12', article_fournisseur_id: 'a', quantite: 10, montant_ht: 100, prix_net: 10, ...extra });
  const lignes = [l('7', 'FA-7'), l('12', 'FA-12'), l('9', 'FA-9'), { ...l('3', 'FA-3'), date_prix: '2026-02-11' }];
  assert.equal(factureDuJour(lignes, 'a', '2026-02-12').numero, 'FA-12');
  assert.equal(factureDuJour(lignes, 'a', '2026-02-11').numero, 'FA-3');
  assert.equal(factureDuJour(lignes, 'a', '2026-02-13'), null);
  assert.equal(factureDuJour(lignes, 'autre', '2026-02-12'), null);
  assert.equal(factureDuJour([l('12', null), l('7', 'FA-7')], 'a', '2026-02-12').numero, 'FA-7', 'sans numéro : la suivante');
  assert.equal(factureDuJour([l('12', 'FA-12', { prix_net: null, montant_ht: null })], 'a', '2026-02-12'), null);
  assert.equal(factureDuJour([l('1', 'FA-1', { prix_net: null, montant_ht: 90, quantite: 3 })], 'a', '2026-02-12').prix, 30, 'prix = montant ÷ quantité à défaut de prix net');
  assert.deepEqual(facturesDeHausse(lignes, 'a', { date_premier: '2026-02-11', date_dernier: '2026-02-12' }).avant.numero, 'FA-3');
});

test('NGmsg.8 prix identique, baisse : la voie d’avant (« Le dernier prix de … »), sans demande de retour ni d’avoir', () => {
  const egal = article('d1', 'Vis', null, { premier: 5, dernier: 5, dp: '2026-02-12', dd: '2026-04-14', avant: F('FA-1', '2026-02-12', 5, 10), apres: F('FA-2', '2026-04-14', 5, 10), ligne: { prix_avant: 5 } });
  const baisse = article('d2', 'Clou', null, { premier: 5, dernier: 4, dp: '2026-02-12', dd: '2026-04-14', avant: F('FA-1', '2026-02-12', 5, 10), apres: F('FA-2', '2026-04-14', 4, 10), ligne: { prix_avant: 4 } });
  for (const a of [egal, baisse]) {
    const t = message([a]);
    assert.ok(!/avoir|revenir|Facture avant/.test(t), t);
    assert.equal(t, plat(texteContact(a.ligne, { hausse: a.hausse, entreprise: 'Entreprise Test' })));
  }
  assert.ok(message([egal]).includes('Le dernier prix de Vis est de 5,00 € HT l’unité.'));
});

test('NGmsg.9 facture « avant » ou « après » introuvable : l’article sort du tableau mais reste cité, la demande de retour reste avec le prix d’avant ; un seul article : phrases sans la facture manquante', () => {
  const sansAvant = A3();
  sansAvant.factures.avant = null;
  const t = message([A1(), A2(), sansAvant]);
  assert.ok(!/^Tuile.*FA-/m.test(t), 'pas dans le tableau');
  assert.ok(t.includes('• Tuile plate, nature (Réf. TP-96) : de 9,01 € à 9,54 € HT l’unité (+5,9 %)') || /• Tuile plate, nature \(Réf\. TP-96\) : de 9,01 € à 9,54 € HT l’unité \(\+5,[0-9] %\)/.test(t));
  assert.ok(t.includes('pour ces 3 articles, aux prix d’avant la hausse'));
  const seul = message([sansAvant]);
  assert.ok(seul.includes('Pouvons-nous revenir à 9,01 € HT l’unité ?'));
  assert.ok(!/Facture avant/.test(seul) && /Facture après/.test(seul));
  assert.ok(detailEcran(sansAvant, modele([sansAvant])).factureManque);
  assert.equal(detailEcran(A1(), modele([A1()])).factureManque, null);
});

test('NGmsg.10 dix articles : le tableau reste aligné et le total est la somme du modèle ; désignation très longue coupée par « … » dans le tableau, entière pour l’article seul', () => {
  const longue = 'Mortier de collage calage et sous-enduit maite G00 sac 25 kg grande contenance';
  const arts = Array.from({ length: 10 }, (_, i) => article(`d${i}`, i === 0 ? longue : `Article ${i}`, `R${i}`, { premier: 10, dernier: 11, dp: '2026-02-12', dd: '2026-04-14', avant: F(`FA-A${i}`, '2026-02-12', 10, 5), apres: F(`FA-B${i}`, '2026-04-14', 11, 5) }));
  const brut = arts.map((a) => ({ decision_id: a.id, total: '5', nb_factures: 1, depuis: '2026-04-14', unite_prix: 'unité', prix_reference: 10, raison: null, rang: 1, ligne_id: `l${a.id}`, numero: 'x', date_facture: '2026-04-14', prix_facture: 11, quantite: 5, ecart_unitaire: 1, montant: 5 }));
  const av = { lecture: 'ok', detailComplet: true, totaux: brut, lignes: brut };
  const t = message(arts, { av });
  assert.ok(t.includes('Total de l’avoir demandé : 50,00 € HT'));
  assert.ok(t.includes('pour ces 10 articles'));
  const lignes = t.split('\n');
  const premiere = lignes.find((l) => l.startsWith('Mortier'));
  assert.ok(premiere.includes('…') && !premiere.includes('contenance'));
  assert.equal(lignes.filter((l) => /^Article \d/.test(l)).length, 9);
  const seul = message([arts[0]], { av });
  assert.ok(seul.includes(`${longue} (Réf. R0)`));
});

test('NGmsg.11 unités différentes : l’unité suit chaque article ; entreprise inconnue : rien après « Cordialement, » ; aucune écriture, aucun mot « BL »', () => {
  const sac = article('d1', 'Ciment', 'CI-1', { premier: 10, dernier: 12, dp: '2026-02-12', dd: '2026-04-14', avant: F('FA-1', '2026-02-12', 10, 8), apres: F('FA-2', '2026-04-14', 12, 8), ligne: { unite_prix: 'sac' } });
  const m2 = article('d2', 'Carrelage', 'CA-1', { premier: 20, dernier: 22, dp: '2026-02-12', dd: '2026-04-14', avant: F('FA-3', '2026-02-12', 20, 3), apres: F('FA-4', '2026-04-14', 22, 3), ligne: { unite_prix: 'm2' } });
  const t = plat(texteContactGroupe([sac, m2], { entreprise: '', avoirs: modeleAvoirs([{ id: 'd1', nom: 'a' }, { id: 'd2', nom: 'b' }], { lecture: 'ok', detailComplet: true, totaux: [], lignes: [] }) }));
  assert.ok(t.endsWith('Cordialement,'));
  const seulSac = plat(texteContactGroupe([sac], { entreprise: '', avoirs: modeleAvoirs([{ id: 'd1', nom: 'a' }], { lecture: 'absente', totaux: [], lignes: [] }) }));
  assert.ok(seulSac.includes('Pouvons-nous revenir à 10,00 € HT le sac ?') && seulSac.includes('8 sacs'));
  const source = readFileSync(new URL('../js/modules/achatscommun/negociation-message.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source.replace(/\/\/.*$/gm, ''), /bon de livraison|\bBL\b|appelerActionMetier|\.ecrire\(|fetch\(/i);
});

test('NGmsg.12 un article avec facture d’origine garde sa phrase « Votre facture … » ; la référence et la demande d’avoir s’y ajoutent seulement si l’avoir se calcule', () => {
  const origine = article('d1', 'Ciment', 'CI-1', { ligne: { facture_origine_id: 'f1', facture_origine_numero: 'FA-9', facture_origine_date: '2026-03-02', prix_facture_origine: 12, unite_prix: 'sac', prix_reference_garde: 10, quantite_origine: 8, ecart_demande: 16 } });
  const t = message([origine]);
  assert.ok(t.includes('Votre facture FA-9 du 02/03 compte le Ciment (Réf. CI-1) à 12,00 € HT le sac.'));
  assert.ok(t.includes('Pouvons-nous en parler ?'));
  assert.ok(t.includes('avoir correspondant à l’écart facturé depuis la hausse : 416,80 € HT'));
  const sansAvoir = message([origine], { av: avoirs({ d1: null }) });
  assert.ok(!/avoir/.test(sansAvoir));
});

test('NGmsg.lecture : UNE seule lecture groupée de v_td_prix_lignes pour tous les articles ; vue absente, panne ou lecture tronquée : aucune facture, jamais d’erreur', async () => {
  const lectures = [];
  const lignes = [
    { ligne_id: '1', facture_id: '10', numero: 'FA-10', date_prix: '2026-02-12', article_fournisseur_id: 'a', quantite: 4, montant_ht: 40, prix_net: 10 },
    { ligne_id: '2', facture_id: '11', numero: 'FA-11', date_prix: '2026-04-14', article_fournisseur_id: 'a', quantite: 4, montant_ht: 48, prix_net: 12 },
    { ligne_id: '3', facture_id: '12', numero: 'FA-12', date_prix: '2026-04-14', article_fournisseur_id: 'b', quantite: 2, montant_ht: 10, prix_net: 5 },
  ];
  const client = { lire: async (vue, o) => { lectures.push([vue, o]); return { lignes, tronque: false }; } };
  const hausse = { date_premier: '2026-02-12', date_dernier: '2026-04-14' };
  const r = await lireFacturesHausse([{ articleId: 'a', hausse }, { articleId: 'b', hausse }], client);
  assert.equal(lectures.length, 1);
  assert.equal(lectures[0][0], 'v_td_prix_lignes');
  assert.deepEqual(lectures[0][1].filtres[0], ['article_fournisseur_id', 'in', ['a', 'b']]);
  assert.ok(lectures[0][1].colonnes.every((c) => /^[a-z_]+$/.test(c)) && !lectures[0][1].colonnes.includes('*'));
  assert.equal(r.get('a').avant.numero, 'FA-10');
  assert.equal(r.get('a').apres.numero, 'FA-11');
  assert.equal(r.get('b').avant, null);
  assert.equal(r.get('b').apres.numero, 'FA-12');
  assert.equal((await lireFacturesHausse([], client)).size, 0);
  assert.equal(lectures.length, 1, 'aucun article en hausse : aucune lecture');
  assert.equal((await lireFacturesHausse([{ articleId: 'a', hausse }], { lire: async () => { throw new Error('panne'); } })).size, 0);
  assert.equal((await lireFacturesHausse([{ articleId: 'a', hausse }], { lire: async () => ({ lignes, tronque: true }) })).size, 0);
});

test('NGmsg.ancien : sans `avoirs`, la fenêtre d’un seul article garde le texte d’avant', () => {
  const l = { designation: 'Article un', unite_prix: 'palette', prix_avant: 100, facture_origine_id: null, prix_reference_garde: null };
  assert.equal(texteContactGroupe([{ ligne: l }], { entreprise: 'Entreprise Test' }), texteContact(l, { entreprise: 'Entreprise Test' }));
});
