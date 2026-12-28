// Outils MCP du module Devis (24/10/2026, révisés le 25/10/2026) : lister_devis, lire_devis, brouillons, finaliser_devis, copie, changer_statut_devis, nouvelle_version_devis, archiver_devis, supprimer_devis, enregistrer_envoi_devis.
// De bout en bout par le protocole MCP, sur des données fictives en mémoire (aucun service Google, aucune donnée réelle).
// M1 liste filtrée sans marge ; M2 lecture ; M3 création d'un brouillon (totaux chiffrés à la main) ; M4 modification refusée hors brouillon ;
// M5 finalisation en deux temps ; M6 droits par profil ; M7 trace d'audit.
import './_fiche-essai.js';
import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { empreinteApercu } from '../functions/src/securite/codes.js';
import { canonique, sansId } from '../functions/src/coeur/canonique.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
import { EMETTEUR_ESSAI } from './jeu-finalisation.js';

const JETONS = { lecteur: `cia_${'L'.repeat(43)}`, biblio: `cia_${'H'.repeat(43)}`, agent: `cia_${'A'.repeat(43)}`, assistant: `cia_${'S'.repeat(43)}`, code: `cia_${'C'.repeat(43)}` };
const entree = (jeton, nom, profil, extra = {}) => ({ jeton: nom, acteur: nom, profil, empreinte: empreinte(jeton), actif: true, ...extra });
const EMAIL = ['client@exemple.test'];

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });

/** Début et durée des travaux posés directement sur le brouillon (sans passer par un outil : aucune ligne de journal en plus). La finalisation les exige (B4). */
const avecChantier = (s, id) => { Object.assign(s.doc('devis_devis', id), { chantier: { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } } }); return id; };

/** Un devis déjà enregistré (pour les tests de liste), avec un prix d'achat et une marge qui ne doivent jamais sortir de lister_devis. */
const devisEnregistre = (id, extra = {}) => ({
  id, racineId: id, version: 1, numero: null, statut: 'brouillon', affaireId: 'a1', organisationId: 'org1', personneId: null, objet: `Objet ${id}`, destinataires: EMAIL,
  modeMarge: 'majoration', marge: 20, tauxTvaDefaut: 20, regimeTva: 'assujetti', archive: false, creeLe: new Date('2026-10-01T08:00:00Z'), expireLe: '2026-12-30', chantier: { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } },
  sections: [{ id: `s-${id}`, titre: '', lignes: [{ id: `l-${id}`, libelle: 'Peinture', unite: 'm²', quantite: 10, prixAchat: 8 }] }], ...extra,
});

async function demarrer({ devis = [], jetonsExtra = {} } = {}) {
  const collections = structuredClone(base);
  Object.assign(collections, { devis_articles: [], devis_devis: devis.map((d) => structuredClone(d)), devis_compteurs: [], devis_parametres: [{ id: 'reglages', regimeTva: 'assujetti', marge: 20, modeMarge: 'majoration', entreprise: EMETTEUR_ESSAI }] });
  const donnees = creerAccesMemoire(collections);
  const horloge = { t: MAINTENANT.getTime() };
  const secret = JSON.stringify([entree(JETONS.lecteur, 'lecteur-essai', 'lecteur'), entree(JETONS.biblio, 'hermes-bibliothecaire', 'bibliothecaire'), entree(JETONS.agent, 'n8n-devis-essai', 'agent-devis'), entree(JETONS.assistant, 'assistant-devis-essai', 'assistant-devis'), entree(JETONS.code, 'claude-code-jerome', 'claude-code', jetonsExtra.code)]);
  const magasin = creerMagasin({ lire: async () => secret, dureeCacheMs: 0 });
  const limiteur = creerLimiteur({ donnees, maintenant: () => horloge.t });
  const gestionnaire = creerGestionnaire({ magasin, donnees, limiteur, maintenant: () => horloge.t, journal: () => {} });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      const texte = Buffer.concat(m).toString('utf8');
      try { req.body = texte ? JSON.parse(texte) : undefined; } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((fin) => serveur.listen(0, '127.0.0.1', fin));
  arrets.push(() => new Promise((fin) => serveur.close(fin)));
  const url = `http://127.0.0.1:${serveur.address().port}/mcp`;
  let n = 0;
  const appeler = async (jeton, nom, args = {}) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${JETONS[jeton]}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: nom, arguments: args } }),
    });
    const corps = await r.json();
    if (corps.error) return { isError: true, texte: corps.error.message };
    const texte = corps.result.content?.[0]?.text ?? '';
    let data;
    try { data = JSON.parse(texte); } catch { data = undefined; }
    return { isError: !!corps.result.isError, texte, data };
  };
  return { collections, appeler, horloge, doc: (nom, id) => collections[nom]?.find((d) => d.id === id) };
}
const ok = (r) => { assert.equal(r.isError, false, r.texte); return r.data; };
const refuse = (r, motif) => { assert.equal(r.isError, true, `devait être refusé : ${r.texte}`); if (motif) assert.match(r.texte, motif); };

/** Trois articles du bordereau : 50 € +20 % = 60 €, 30 € +20 % = 36 €, 100 € à marge 0 = 100 €. */
async function articlesDeBase(s) {
  const a = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Carrelage', prixAchat: 50, unite: 'm²', code: 'CAR' }));
  const b = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Plinthe', prixAchat: 30, unite: 'ml', code: 'PLI' }));
  const c = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Forfait pose', prixAchat: 100, unite: 'forfait', marge: 0, reference: 'POSE-1' }));
  return { a: a.id, b: b.id, c: c.id };
}
const lignesDeBase = (ids) => [{ articleId: ids.a, quantite: 10 }, { reference: 'pli', quantite: 5 }, { reference: 'pose-1', quantite: 1 }];

describe('M1 lister_devis : filtres, statut « expiré » calculé, jamais de marge ni de prix d’achat', () => {
  const devis = [
    devisEnregistre('d1', { objet: 'Cuisine Lilas', creeLe: new Date('2026-10-01T08:00:00Z') }),
    devisEnregistre('d2', { objet: 'Salle de bain', statut: 'en_attente_envoi', numero: 'DEV-2026-09-20-001', expireLe: '2026-10-01', creeLe: new Date('2026-09-20T08:00:00Z'), totaux: { totalHt: 80, ttc: 96, lignes: [], sections: [] } }),
    devisEnregistre('d3', { objet: 'Terrasse', statut: 'accepte', numero: 'DEV-2026-09-01-001', organisationId: 'org2', affaireId: 'a2', creeLe: new Date('2026-09-01T08:00:00Z'), totaux: { totalHt: 500, ttc: 600, lignes: [], sections: [] } }),
    devisEnregistre('d4', { objet: 'Ancien', archive: true, creeLe: new Date('2026-08-01T08:00:00Z') }),
  ];

  test('M1 la liste montre numéro, version, statut, objet, client et totaux ; un devis en attente dont la date est passée est « expire »', async () => {
    const s = await demarrer({ devis });
    const r = ok(await s.appeler('lecteur', 'lister_devis', {}));
    assert.deepEqual(r.devis.map((d) => d.id), ['d1', 'd2', 'd3'], 'du plus récent au plus ancien, archivés exclus');
    const d2 = r.devis.find((d) => d.id === 'd2');
    assert.equal(d2.statut, 'expire');
    assert.equal(d2.statutLibelle, 'Expiré');
    assert.equal(d2.numero, 'DEV-2026-09-20-001');
    assert.equal(d2.version, 1);
    assert.equal(d2.totalHT, 80);
    assert.equal(d2.totalTTC, 96);
    assert.deepEqual(d2.client, { type: 'organisation', id: 'org1', nom: 'Atelier des Lilas' });
    assert.equal(r.devis.find((d) => d.id === 'd1').totalHT, 96, 'un brouillon est recalculé : 10 × (8 € + 20 %)');
  });

  test('M1 les filtres statut, affaire, texte et limite', async () => {
    const s = await demarrer({ devis });
    const ids = async (args) => ok(await s.appeler('biblio', 'lister_devis', args)).devis.map((d) => d.id);
    assert.deepEqual(await ids({ statut: 'brouillon' }), ['d1']);
    assert.deepEqual(await ids({ statut: 'expire' }), ['d2']);
    assert.deepEqual(await ids({ statut: 'accepte' }), ['d3']);
    assert.deepEqual(await ids({ affaireId: 'a2' }), ['d3']);
    assert.deepEqual(await ids({ texte: 'salle bain' }), ['d2']);
    assert.deepEqual(await ids({ texte: 'boulangerie' }), ['d3'], 'le texte cherche aussi dans le nom du client');
    assert.deepEqual(await ids({ texte: 'dev-2026-09-01' }), ['d3'], 'et dans le numéro');
    assert.deepEqual(await ids({ archives: true, texte: 'ancien' }), ['d4']);
    const un = ok(await s.appeler('lecteur', 'lister_devis', { limite: 1 }));
    assert.equal(un.devis.length, 1);
    assert.equal(un.tronque, true);
    assert.equal(un.total, 3);
  });

  test('M1 la sortie ne contient ni prix d’achat ni marge', async () => {
    const s = await demarrer({ devis });
    const r = await s.appeler('lecteur', 'lister_devis', { archives: true });
    assert.doesNotMatch(r.texte, /prixAchat|marge|coefficient|modeMarge/i);
  });
});

describe('M2 lire_devis : un devis complet côté artisan', () => {
  test('M2 le lecteur lit lignes, prix de vente, totaux et ce qui manque avant de finaliser', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { destinataires: [], remise: { type: 'pourcentage', valeur: 10 } })] });
    const d = ok(await s.appeler('lecteur', 'lire_devis', { id: 'd1' }));
    assert.equal(d.id, 'd1');
    assert.equal(d.statut, 'brouillon');
    assert.deepEqual(d.affaire, { id: 'a1', titre: 'Site vitrine Atelier des Lilas' });
    assert.equal(d.client.nom, 'Atelier des Lilas');
    const ligne = d.sections[0].lignes[0];
    assert.equal(ligne.prixAchat, 8);
    assert.equal(ligne.prixVenteUnitaire, 9.6);
    assert.equal(ligne.totalHT, 96);
    assert.equal(d.sections[0].sousTotalHT, 96);
    assert.equal(d.totaux.totalBrutHT, 96);
    assert.equal(d.totaux.remiseHT, 9.6);
    assert.equal(d.totaux.totalHT, 86.4);
    assert.ok(!d.erreursFinalisation.some((e) => /destinataire/.test(e)), 'le destinataire n’est plus obligatoire (impression et remise en main propre)');
  });

  test('M2 acomptes : la liste normalisée (ancien acompte unique ou nouvelle liste) et un montant TTC par acompte', async () => {
    const s = await demarrer({ devis: [
      devisEnregistre('d1'),
      devisEnregistre('d2', { acompte: { type: 'pourcentage', valeur: 30, moment: 'signature' } }),
      devisEnregistre('d3', { acompte: { type: 'montant', valeur: 40, moment: 'debut_travaux' } }),
      devisEnregistre('d4', { acomptes: [{ type: 'pourcentage', valeur: 50, moment: 'signature' }, { type: 'montantHt', valeur: 10, moment: 'mi_travaux' }], acompte: null }),
    ] });
    const lire = async (id) => ok(await s.appeler('lecteur', 'lire_devis', { id }));
    const d1 = await lire('d1'); // TTC 115,20
    assert.deepEqual([d1.acomptes, d1.totaux.acomptesTTC, d1.totaux.acompteTTC, d1.totaux.resteAFacturerTTC], [[], [], null, null]);
    const d2 = await lire('d2');
    assert.deepEqual(d2.acomptes, [{ type: 'pourcentage', valeur: 30, moment: 'signature' }]);
    assert.deepEqual([d2.totaux.acomptesTTC, d2.totaux.acompteTTC, d2.totaux.resteAFacturerTTC], [[34.56], 34.56, 80.64]);
    assert.deepEqual((await lire('d3')).acomptes, [{ type: 'montantTtc', valeur: 40, moment: 'debut_travaux' }]);
    const d4 = await lire('d4');
    assert.equal(d4.acomptes.length, 2);
    assert.deepEqual([d4.totaux.acomptesTTC, d4.totaux.acompteTTC, d4.totaux.resteAFacturerTTC], [[57.6, 12], 69.6, 45.6]);
    assert.doesNotMatch(JSON.stringify(d4), /"acompte":\{/); // l'ancien champ n'est plus rempli par l'éditeur (null)
  });

  test('M2 des acomptes au-dessus du TTC sont refusés à la finalisation (erreursFinalisation, aperçu de finaliser_devis)', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { acomptes: [{ type: 'montantTtc', valeur: 100, moment: 'signature' }, { type: 'montantTtc', valeur: 100, moment: 'mi_travaux' }] })] });
    const d = ok(await s.appeler('lecteur', 'lire_devis', { id: 'd1' }));
    assert.ok(d.erreursFinalisation.some((e) => /^Acompte n° 2 : .*dépasse le total TTC/.test(e)), d.erreursFinalisation.join(' | '));
    assert.deepEqual(d.totaux.acomptesTTC, [100], 'le second acompte ne tient pas dans le TTC : il n’est pas compté');
    refuse(await s.appeler('code', 'finaliser_devis', { id: 'd1' }), /Acompte n° 2/);
    assert.equal(s.doc('devis_devis', 'd1').statut, 'brouillon');
  });

  test('M2 un devis inconnu est refusé', async () => {
    const s = await demarrer();
    refuse(await s.appeler('lecteur', 'lire_devis', { id: 'inconnu' }), /introuvable/i);
  });
});

describe('M3 creer_devis_brouillon : lignes tirées des articles, totaux justes, jamais de numéro', () => {
  test('M3 10 × 60 + 5 × 36 + 100 = 880 brut, remise 10 % = 792 HT (TVA 20 % : 950,40 TTC)', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', objet: ' Pose  de carrelage ', destinataires: EMAIL, lignes: lignesDeBase(ids), remise: { type: 'pourcentage', valeur: 10 } }));
    avecChantier(s, r.id);
    assert.equal(r.statut, 'brouillon');
    assert.equal(r.numero, null);
    assert.equal(r.lignes, 3);
    assert.equal(r.totalHT, 792);
    assert.equal(r.totalTTC, 950.4);
    const d = s.doc('devis_devis', r.id);
    assert.equal(d.statut, 'brouillon');
    assert.equal(d.numero, null);
    assert.equal(d.version, 1);
    assert.equal(d.objet, 'Pose de carrelage');
    assert.equal(d.organisationId, 'org1', 'le client vient de l’affaire');
    assert.deepEqual(d.destinataires, EMAIL);
    assert.deepEqual(d.sections[0].lignes.map((l) => [l.libelle, l.quantite, l.prixAchat]), [['Carrelage', 10, 50], ['Plinthe', 5, 30], ['Forfait pose', 1, 100]]);
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: r.id }));
    assert.equal(lu.totaux.totalBrutHT, 880);
    assert.equal(lu.totaux.remiseHT, 88);
    assert.equal(lu.totaux.totalHT, 792);
    assert.deepEqual(lu.erreursFinalisation, [], 'prêt à finaliser');
  });

  test('13e creer_devis_brouillon sans marge applique la marge globale des réglages (20 par défaut) ; marge: 0 explicite donne 0 ; devis existants inchangés', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const lignes = [{ articleId: ids.a, quantite: 1 }];
    const defaut = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes }));
    assert.equal(s.doc('devis_devis', defaut.id).marge, 20, 'ancien document sans margeDevis : 20');
    const saved = s.collections.devis_parametres.splice(0);
    const sansDoc = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes }));
    assert.equal(s.doc('devis_devis', sansDoc.id).marge, 20, 'document de réglages absent : 20');
    s.collections.devis_parametres.push(...saved);
    Object.assign(s.collections.devis_parametres[0], { marge: 30, margeDevis: 15 });
    const reglee = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes }));
    assert.equal(s.doc('devis_devis', reglee.id).marge, 15, 'la marge globale, pas celle des articles (30)');
    const zero = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes, marge: 0 }));
    assert.equal(s.doc('devis_devis', zero.id).marge, 0);
    assert.equal(s.doc('devis_devis', defaut.id).marge, 20, 'le devis déjà créé ne bouge pas');
    const lu = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.deepEqual([lu.reglages.marge, lu.reglages.margeDevis], [30, 15]);
    assert.equal(lu.reglages.gestionDechets, true, 'le réglage « Gestion des déchets » est lisible par l’assistant (actif par défaut)');
    s.collections.devis_parametres[0].gestionDechets = false;
    assert.equal(ok(await s.appeler('lecteur', 'lire_reglages_devis', {})).reglages.gestionDechets, false);
  });

  test('M3 sections, destinataire repris de la fiche, et refus sans écriture : article inconnu ou désactivé, quantité nulle, référence ambiguë, remise trop forte, affaire inconnue', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const ok1 = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a2', personneId: 'p2', sections: [{ titre: 'Sol', lignes: [{ articleId: ids.a, quantite: 2 }] }, { titre: 'Finitions', lignes: [{ reference: 'PLI', quantite: 4 }] }] }));
    const d = s.doc('devis_devis', ok1.id);
    assert.deepEqual(d.sections.map((x) => x.titre), ['Sol', 'Finitions']);
    assert.deepEqual(d.destinataires, ['elodie@exemple.test'], 'sans adresse donnée, la première adresse de la fiche du client');
    const avant = s.collections.devis_devis.length;
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: 'nope', quantite: 1 }] }), /introuvable/i);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ reference: 'zzz', quantite: 1 }] }), /Aucun article actif/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.a, reference: 'CAR', quantite: 1 }] }), /OU/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.a, quantite: 0 }] }));
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.a, quantite: 1.2345 }] }));
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', organisationId: 'org1', personneId: 'p1' }), /un seul client/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.a }] }), /supérieur à zéro/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: lignesDeBase(ids), remise: { type: 'pourcentage', valeur: 100 } }), /100 % exclu/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: lignesDeBase(ids), remise: { type: 'montant', valeur: 5000 } }), /dépasser le total/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: ['pas-un-mail'] }), /invalide/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'inconnue' }), /introuvable/i);
    ok(await s.appeler('biblio', 'creer_article', { libelle: 'Autre plinthe', prixAchat: 12, code: 'PLI2', reference: 'PLI' }));
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ reference: 'pli', quantite: 1 }] }), /Plusieurs articles/);
    ok(await s.appeler('biblio', 'desactiver_article', { id: ids.b }));
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.b, quantite: 1 }] }), /désactivé/);
    assert.equal(s.collections.devis_devis.length, avant, 'aucun refus n’écrit');
  });
});

describe('M4 modifier_devis_brouillon : seulement un brouillon', () => {
  test('M4 modification d’un brouillon (lignes ajoutées, remise retirée, objet) puis refus sur un devis finalisé', async () => {
    const s = await demarrer({ devis: [devisEnregistre('f1', { statut: 'en_attente_envoi', numero: 'DEV-2026-10-01-001', totaux: { totalHt: 96, ttc: 115.2, lignes: [], sections: [] } })] });
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 10 }], remise: { type: 'pourcentage', valeur: 10 } }));
    assert.equal(r.totalHT, 540);
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, ajouterLignes: [{ reference: 'PLI', quantite: 5 }, { reference: 'POSE-1', quantite: 1 }], objet: 'Carrelage' }));
    assert.equal(m.totalHT, 792, '880 brut - 10 %');
    assert.deepEqual(m.champsModifies.sort(), ['objet', 'sections']);
    const m2 = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, remise: null }));
    assert.equal(m2.totalHT, 880);
    assert.equal(s.doc('devis_devis', r.id).remise, null);
    const m3 = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, lignes: [{ articleId: ids.c, quantite: 2 }] }));
    assert.equal(m3.totalHT, 200, 'lignes remplace tout le contenu');
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, lignes: [{ articleId: ids.a, quantite: 1 }], ajouterLignes: [{ articleId: ids.a, quantite: 1 }] }), /pas les deux/);
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id }), /Aucun champ/);
    const avant = JSON.stringify(s.doc('devis_devis', 'f1'));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'f1', objet: 'Autre' }), /n’est plus un brouillon/);
    refuse(await s.appeler('code', 'modifier_devis_brouillon', { id: 'f1', ajouterLignes: [{ articleId: ids.a, quantite: 1 }] }), /n’est plus un brouillon/);
    assert.equal(JSON.stringify(s.doc('devis_devis', 'f1')), avant, 'un devis finalisé ne bouge pas');
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'inconnu', objet: 'x' }), /introuvable/i);
  });
});

describe('M5 finaliser_devis : aperçu sans écriture, puis écriture avec le bon code', () => {
  async function brouillonPret(s) {
    const ids = await articlesDeBase(s);
    const cree = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', objet: 'Carrelage', destinataires: EMAIL, lignes: lignesDeBase(ids), remise: { type: 'pourcentage', valeur: 10 } }));
    // La finalisation exige le début et la durée des travaux : l'assistant les donne avec modifier_devis_brouillon (B4).
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: cree.id, chantier: { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } } }));
    return cree;
  }

  test('M5 le premier appel ne finalise rien (aperçu et code) ; le second, avec le code, attribue le numéro et fige les totaux', async () => {
    const s = await demarrer();
    const { id } = await brouillonPret(s);
    const avant = JSON.stringify(s.doc('devis_devis', id));
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id }));
    assert.equal(apercu.apercu, true);
    assert.equal(apercu.finalise, false);
    assert.equal(apercu.totalHT, 792);
    assert.equal(apercu.totalTTC, 950.4);
    assert.match(apercu.numero, /attribué/);
    assert.ok(apercu.code);
    assert.equal(JSON.stringify(s.doc('devis_devis', id)), avant, 'l’aperçu n’écrit rien');
    assert.equal(s.collections.devis_compteurs.length, 0, 'aucun numéro consommé');
    refuse(await s.appeler('code', 'finaliser_devis', { id, codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
    assert.equal(s.doc('devis_devis', id).statut, 'brouillon');
    const second = ok(await s.appeler('code', 'finaliser_devis', { id }));
    const f = ok(await s.appeler('code', 'finaliser_devis', { id, codeConfirmation: second.code }));
    assert.equal(f.finalise, true);
    assert.equal(f.numero, 'DEV-2026-10-05-001');
    assert.equal(f.totalHT, 792);
    const d = s.doc('devis_devis', id);
    assert.equal(d.statut, 'en_attente_envoi');
    assert.equal(d.numero, 'DEV-2026-10-05-001');
    assert.equal(d.totaux.totalHt, 792);
    assert.equal(d.sections[0].lignes[0].prixVente, 60, 'prix figé');
    assert.equal(s.collections.devis_compteurs[0].valeur, 1);
    refuse(await s.appeler('code', 'finaliser_devis', { id, codeConfirmation: second.code }), /déjà finalisé/);
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id }));
    assert.equal(lu.numero, 'DEV-2026-10-05-001');
    assert.equal(lu.statut, 'en_attente_envoi');
    assert.equal(lu.erreursFinalisation, undefined);
  });

  test('M5 un devis sans ligne est refusé, avec la liste des erreurs, sans code ni écriture ; sans adresse e-mail il est accepté', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', lignes: [{ articleId: ids.a, quantite: 1 }] })); // organisation sans e-mail : aucun destinataire
    avecChantier(s, r.id);
    const avant = JSON.stringify(s.collections.devis_devis);
    const rep = await s.appeler('code', 'finaliser_devis', { id: r.id });
    ok(rep); // sans adresse e-mail le devis peut être finalisé : l'aperçu est montré (c'est la finalisation qui exigera l'accord)
    assert.equal(JSON.stringify(s.collections.devis_devis), avant); // l'aperçu n'écrit rien
    assert.equal(rep.data.finalise, false);
    const vide = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL }));
    refuse(await s.appeler('code', 'finaliser_devis', { id: vide.id }), /au moins une ligne/);
  });

  test('M5 si le devis change après l’aperçu, le code ne vaut plus', async () => {
    const s = await demarrer();
    const { id } = await brouillonPret(s);
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id }));
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id, objet: 'Changé après l’aperçu' }));
    refuse(await s.appeler('code', 'finaliser_devis', { id, codeConfirmation: apercu.code }), /a changé depuis l’aperçu|a changé depuis l'aperçu/);
    assert.equal(s.doc('devis_devis', id).statut, 'brouillon');
  });
});

describe('B mentions légales (31/10/2026) : l’assistant', () => {
  test('B4 B5 modifier_devis_brouillon accepte le début et la durée des travaux et la date de validité ; l’adresse du chantier n’est pas touchée ; un format faux est refusé', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { chantier: { adresse: { ligne1: '2 rue du Chantier', codePostal: '75011', ville: 'Paris' } } })] });
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { debutTravaux: '2026-12-01', dureeEstimee: { valeur: 2.5, unite: 'semaine' } }, expireLe: '2027-02-01' }));
    assert.deepEqual(m.champsModifies.sort(), ['chantier', 'expireLe']);
    const d = s.doc('devis_devis', 'd1');
    assert.deepEqual(d.chantier, { adresse: { ligne1: '2 rue du Chantier', codePostal: '75011', ville: 'Paris' }, debutTravaux: '2026-12-01', dureeEstimee: { valeur: 2.5, unite: 'semaine' } });
    assert.equal(d.expireLe, '2027-02-01');
    // Un seul des deux : l'autre reste.
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { debutTravaux: '2026-12-15' } }));
    assert.deepEqual(s.doc('devis_devis', 'd1').chantier.dureeEstimee, { valeur: 2.5, unite: 'semaine' });
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { debutTravaux: '15/12/2026' } }));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { dureeEstimee: { valeur: 0, unite: 'jour' } } }));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { dureeEstimee: { valeur: 2, unite: 'siècle' } } }));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', expireLe: 'bientôt' }));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', expireLe: '2027-02-31' }), /illisible/); // un jour qui n'existe pas
    for (const jour of ['2027-13-01', '2027-02-32', '2027-00-10']) refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', expireLe: jour }), /illisible/); // hors calendrier : le même refus clair, pas une panne
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', chantier: { adresse: 'x' } }));
    assert.equal(s.doc('devis_devis', 'd1').expireLe, '2027-02-01', 'un refus n’écrit rien');
  });
  test('B4 changer le client ET donner le chantier dans le même appel : le début et la durée ne se perdent pas', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { chantier: undefined, personneId: null, organisationId: 'org1' })] });
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', personneId: 'p1', chantier: { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } } }));
    assert.ok(m.champsModifies.includes('chantier'));
    const d = s.doc('devis_devis', 'd1');
    assert.equal(d.personneId, 'p1');
    assert.equal(d.chantier.debutTravaux, '2026-11-15');
    assert.deepEqual(d.chantier.dureeEstimee, { valeur: 3, unite: 'semaine' });
  });
  test('B1 B2 B3 B4 B5 finaliser_devis refuse avec les mêmes phrases que l’écran ; lire_devis les annonce avant ; rien n’est écrit', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { organisationId: null, personneId: null, chantier: undefined, expireLe: '2026-09-01', sections: [{ id: 's', titre: '', lignes: [{ id: 'l', libelle: 'Peinture', unite: 'm²', quantite: 10, prixAchat: 8 }] }] })] });
    s.doc('devis_parametres', 'reglages').entreprise = { nom: 'Atelier' };
    const phrases = ['Complète le numéro SIRET dans Réglages > Devis > Mon entreprise.', 'Complète l\'adresse de l\'entreprise dans Réglages > Devis > Mon entreprise.', 'Complète l\'assurance dans Réglages > Devis > Mon entreprise : il reste des crochets.',
      'Choisis le client de ce devis.', 'Indique la date de début des travaux.', 'Indique la durée estimée des travaux.', 'est déjà dépassée'];
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'd1' }));
    for (const p of phrases) assert.ok(lu.erreursFinalisation.some((e) => e.includes(p)), `lire_devis : ${p}`);
    const avant = JSON.stringify(s.collections);
    const r = await s.appeler('code', 'finaliser_devis', { id: 'd1' });
    for (const p of phrases) refuse(r, new RegExp(p.replace(/[.()]/g, '\\$&')));
    assert.equal(JSON.stringify(s.collections.devis_devis), JSON.stringify(JSON.parse(avant).devis_devis), 'rien n’a été écrit');
    assert.equal(s.collections.devis_compteurs.length, 0, 'aucun numéro consommé');
  });
});

describe('M6b profil agent-devis', () => {
  test('M6b agent-devis : le premier appel de finaliser_devis rend l’aperçu et un code sans rien finaliser ; les outils non accordés sont refusés sans écrire', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { destinataires: EMAIL })] });
    const avant = JSON.stringify(s.collections.devis_devis);
    const apercu = ok(await s.appeler('agent', 'finaliser_devis', { id: 'd1' }));
    assert.equal(apercu.apercu, true);
    assert.equal(apercu.finalise, false);
    assert.ok(apercu.code);
    assert.match(apercu.consigne, /accord explicite de l'utilisateur/);
    assert.match(apercu.consigne, /ne demande jamais le code/);
    assert.equal(JSON.stringify(s.collections.devis_devis), avant, 'l’aperçu n’écrit rien');
    for (const outil of ['changer_statut_devis', 'supprimer_devis', 'restaurer_depuis_audit', 'recalculer_montants_affaires', 'modifier_lignes_devis', 'nouvelle_version_devis']) refuse(await s.appeler('agent', outil, { id: 'd1' }));
    assert.equal(JSON.stringify(s.collections.devis_devis), avant, 'aucun refus n’écrit');
    ok(await s.appeler('agent', 'modifier_devis_brouillon', { id: 'd1', objet: 'Par l’agent' }));
  });
});

describe('M6c profil assistant-devis', () => {
  test('5 assistant-devis : modifier les lignes, annuler, finaliser (aperçu + code), nouvelle version ; journal au nom du jeton ; outils non accordés refusés', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { destinataires: EMAIL })] });
    avecChantier(s, 'd1');
    const lire = async () => ok(await s.appeler('assistant', 'lire_devis', { id: 'd1' }));
    s.horloge.t += 60_000; // le journal ordonne par date : une minute entre deux modifications
    ok(await s.appeler('assistant', 'modifier_lignes_devis', { id: 'd1', operations: [{ action: 'modifier', ligne: '1.1', attendu: 'Peinture', quantite: 12 }] }));
    assert.equal(s.doc('devis_devis', 'd1').sections[0].lignes[0].quantite, 12);
    s.horloge.t += 60_000; // le journal ordonne par date : une minute entre deux modifications
    ok(await s.appeler('assistant', 'modifier_lignes_devis', { id: 'd1', operations: [{ action: 'ajouterSection', titre: 'Options' }] }));
    assert.equal(s.doc('devis_devis', 'd1').sections.length, 2);
    s.horloge.t += 60_000;
    ok(await s.appeler('assistant', 'annuler_derniere_modification_devis', { id: 'd1' }));
    assert.equal(s.doc('devis_devis', 'd1').sections.length, 1, 'la section ajoutée est annulée');
    s.horloge.t += 60_000; // le journal ordonne par date : une minute entre deux modifications
    ok(await s.appeler('assistant', 'modifier_lignes_devis', { id: 'd1', operations: [{ action: 'supprimer', ligne: '1.1', attendu: 'Peinture' }] }));
    assert.equal(s.doc('devis_devis', 'd1').sections[0].lignes.length, 0);
    s.horloge.t += 60_000;
    ok(await s.appeler('assistant', 'annuler_derniere_modification_devis', { id: 'd1' }));
    assert.equal(s.doc('devis_devis', 'd1').sections[0].lignes.length, 1);
    assert.ok(await lire());
    const apercu = ok(await s.appeler('assistant', 'finaliser_devis', { id: 'd1' }));
    assert.equal(apercu.apercu, true);
    assert.ok(apercu.code);
    ok(await s.appeler('assistant', 'finaliser_devis', { id: 'd1', codeConfirmation: apercu.code }));
    assert.notEqual(s.doc('devis_devis', 'd1').statut, 'brouillon');
    refuse(await s.appeler('assistant', 'modifier_lignes_devis', { id: 'd1', operations: [{ action: 'ajouterSection', titre: 'X' }] }));
    const v2 = ok(await s.appeler('assistant', 'nouvelle_version_devis', { id: 'd1' }));
    const nouveau = s.collections.devis_devis.find((d) => d.racineId === 'd1' && d.version === 2);
    assert.ok(nouveau && nouveau.statut === 'brouillon', JSON.stringify(v2));
    refuse(await s.appeler('assistant', 'nouvelle_version_devis', { id: nouveau.id }));
    for (const outil of ['changer_statut_devis', 'supprimer_devis', 'restaurer_depuis_audit', 'archiver_devis', 'marquer_test', 'demarquer_test', 'modifier_reglages_devis', 'recalculer_montants_affaires']) refuse(await s.appeler('assistant', outil, { id: 'd1' }));
    const lignes = s.collections.crm_audit.filter((l) => l.collection === 'devis_devis');
    assert.ok(lignes.length >= 5 && lignes.every((l) => l.acteur === 'assistant-devis-essai' && l.via === 'mcp'));
  });
});

describe('M6 droits par profil', () => {
  test('M6 le lecteur lit mais ne crée, ne modifie ni ne finalise ; le bibliothécaire écrit des brouillons mais ne finalise pas ; Claude Code finalise', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { destinataires: EMAIL })] });
    const avant = JSON.stringify(s.collections.devis_devis);
    for (const outil of ['creer_devis_brouillon', 'modifier_devis_brouillon', 'finaliser_devis']) refuse(await s.appeler('lecteur', outil, { id: 'd1', affaireId: 'a1' }));
    refuse(await s.appeler('biblio', 'finaliser_devis', { id: 'd1' }));
    assert.equal(JSON.stringify(s.collections.devis_devis), avant, 'aucun refus n’écrit');
    ok(await s.appeler('lecteur', 'lister_devis', {}));
    ok(await s.appeler('lecteur', 'lire_devis', { id: 'd1' }));
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', objet: 'Modifié par Hermes' }));
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id: 'd1' }));
    assert.equal(ok(await s.appeler('code', 'finaliser_devis', { id: 'd1', codeConfirmation: apercu.code })).finalise, true);
  });
});

describe('M7 trace d’audit', () => {
  test('M7 chaque écriture laisse sa ligne (acteur, outil, canal mcp) ; la finalisation aussi, et elle ne se défait pas avec restaurer_depuis_audit', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 1 }] }));
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, objet: 'Suivi', chantier: { debutTravaux: '2026-11-15', dureeEstimee: { valeur: 3, unite: 'semaine' } } })); // le chantier voyage dans la même modification : une seule ligne de journal
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id: r.id }));
    const f = ok(await s.appeler('code', 'finaliser_devis', { id: r.id, codeConfirmation: apercu.code }));
    const lignes = s.collections.crm_audit.filter((l) => l.collection === 'devis_devis' && l.docId === r.id);
    assert.deepEqual(lignes.map((l) => [l.outil, l.action]).sort(), [['creer_devis_brouillon', 'creer'], ['devisFinaliser', 'modifier'], ['modifier_devis_brouillon', 'modifier']].sort());
    assert.deepEqual(lignes.map((l) => l.acteur).sort(), ['claude-code-jerome', 'hermes-bibliothecaire', 'hermes-bibliothecaire']);
    assert.ok(lignes.every((l) => l.via === 'mcp'));
    const fin = lignes.find((l) => l.outil === 'devisFinaliser');
    assert.equal(fin.operationId, f.operationId);
    assert.ok(s.doc('crm_audit_avant', fin.id), 'copie avant/après gardée');
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: f.operationId, apercu: false }), /ne se défait pas/);
    assert.equal(s.doc('devis_devis', r.id).statut, 'en_attente_envoi');
    const creation = lignes.find((l) => l.outil === 'creer_devis_brouillon');
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: creation.operationId }), /n’est plus un brouillon/);
    const neuf = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL }));
    const op = s.collections.crm_audit.find((l) => l.docId === neuf.id).operationId;
    assert.equal(ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: op })).apercu, true, 'la création d’un brouillon reste restaurable (aperçu)');
  });
});

describe('Relecture : garde-fous supplémentaires', () => {
  const prets = async (s) => {
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', objet: 'X', destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 1 }] }));
    avecChantier(s, r.id);
    return r;
  };

  test('R1 un devis finalisé à l’écran après sa création ne se restaure pas, même avec forcer', async () => {
    const s = await demarrer();
    const r = await prets(s);
    const creation = s.collections.crm_audit.find((l) => l.docId === r.id && l.outil === 'creer_devis_brouillon');
    s.doc('devis_devis', r.id).statut = 'en_attente_envoi'; // finalisation faite à l’écran
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: creation.operationId, apercu: false, forcer: true }), /n’est plus un brouillon/);
    assert.ok(s.doc('devis_devis', r.id), 'le devis est toujours là');
    assert.equal(s.doc('devis_devis', r.id).statut, 'en_attente_envoi');
  });

  test('R2 changer de client d’un brouillon recalcule les adresses ; les deux clients ensemble sont refusés', async () => {
    const s = await demarrer();
    s.collections.crm_organisations.find((o) => o.id === 'org1').adresses = [{ id: 'x', libelle: 'Siège', adresse: '1 rue des Lilas', parDefaut: true }];
    s.collections.crm_organisations.find((o) => o.id === 'org2').adresses = [{ id: 'y', libelle: 'Siège', adresse: '2 rue du Pain', parDefaut: true }];
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL }));
    assert.equal(s.doc('devis_devis', r.id).adresses.commanditaire.texte, '1 rue des Lilas');
    assert.equal(s.doc('devis_devis', r.id).adresses.chantier.texte, '1 rue des Lilas');
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, organisationId: 'org2', personneId: 'p2' }), /un seul client/);
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, organisationId: 'org2' }));
    const d = s.doc('devis_devis', r.id);
    assert.equal(d.organisationId, 'org2');
    assert.equal(d.personneId, null);
    assert.equal(d.adresses.commanditaire.texte, '2 rue du Pain');
    assert.equal(d.adresses.facturation.texte, '2 rue du Pain');
    assert.equal(d.adresses.chantier.texte, '2 rue du Pain', 'le chantier suivait l’ancien client');
    assert.deepEqual(d.destinataires, EMAIL, 'les destinataires déjà choisis restent');
  });

  test('R3 l’empreinte de l’aperçu ne dépend pas de l’ordre des clés', () => {
    const a = { id: 'd1', objet: 'x', sections: [{ id: 's', lignes: [{ id: 'l', quantite: 1, prixAchat: 2 }] }] };
    const b = { sections: [{ lignes: [{ prixAchat: 2, quantite: 1, id: 'l' }], id: 's' }], objet: 'x', id: 'autre' };
    const e = (d) => empreinteApercu([JSON.stringify({ devis: canonique(sansId(d)) })]);
    assert.equal(e(a), e(b));
  });

  test('R3 un réglage qui joue sur le figeage (régime de TVA) change le code : il ne vaut plus', async () => {
    const s = await demarrer();
    const r = await prets(s);
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id: r.id }));
    s.doc('devis_parametres', 'reglages').regimeTva = 'franchise';
    refuse(await s.appeler('code', 'finaliser_devis', { id: r.id, codeConfirmation: apercu.code }), /a changé/);
    assert.equal(s.doc('devis_devis', r.id).statut, 'brouillon');
  });

  test('R4 un code faux ne coûte aucune écriture ; le plafond est réservé après un code valable (le code est alors consommé : nouvel aperçu)', async () => {
    const s = await demarrer({ jetonsExtra: { code: { limites: { ecrituresParHeure: 1 } } } });
    const r1 = await prets(s);
    const r2 = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ reference: 'car', quantite: 2 }] }));
    avecChantier(s, r2.id);
    const a1 = ok(await s.appeler('code', 'finaliser_devis', { id: r1.id }));
    refuse(await s.appeler('code', 'finaliser_devis', { id: r1.id, codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
    const a1b = ok(await s.appeler('code', 'finaliser_devis', { id: r1.id }));
    ok(await s.appeler('code', 'finaliser_devis', { id: r1.id, codeConfirmation: a1b.code })); // la seule écriture permise : le faux code n'en a pas coûté
    assert.notEqual(a1.code, undefined);
    const a2 = ok(await s.appeler('code', 'finaliser_devis', { id: r2.id }));
    refuse(await s.appeler('code', 'finaliser_devis', { id: r2.id, codeConfirmation: a2.code }), /Plafond atteint/);
    assert.equal(s.doc('devis_devis', r2.id).statut, 'brouillon');
    s.horloge.t += 2 * 3_600_000; // le plafond se libère
    const a3 = ok(await s.appeler('code', 'finaliser_devis', { id: r2.id }));
    assert.equal(ok(await s.appeler('code', 'finaliser_devis', { id: r2.id, codeConfirmation: a3.code })).finalise, true);
  });

  test('R5 le journal de la finalisation porte l’identifiant du jeton', async () => {
    const s = await demarrer();
    const r = await prets(s);
    const a = ok(await s.appeler('code', 'finaliser_devis', { id: r.id }));
    const f = ok(await s.appeler('code', 'finaliser_devis', { id: r.id, codeConfirmation: a.code }));
    const ligne = s.collections.crm_audit.find((l) => l.operationId === f.operationId);
    assert.equal(ligne.jeton, 'claude-code-jerome');
    assert.equal(ligne.acteur, 'claude-code-jerome');
  });

  test('R7 le moteur refuse la modification si le devis n’est plus un brouillon au moment d’écrire (exigerStatut)', async () => {
    const { executerEcritures } = await import('../functions/src/coeur/ecriture.js');
    const s = await demarrer({ devis: [devisEnregistre('f1', { statut: 'en_attente_envoi' })] });
    const donnees = creerAccesMemoire(s.collections);
    await assert.rejects(() => executerEcritures({ donnees, ctx: { acteur: 'x', jeton: 'x', via: 'mcp', maintenant: MAINTENANT }, outil: 'essai', operations: [{ type: 'modifier', collection: 'devis_devis', id: 'f1', patch: { objet: 'Z' }, exigerStatut: 'brouillon' }] }), /n'a plus le statut/);
    assert.notEqual(s.doc('devis_devis', 'f1').objet, 'Z');
  });
});

// ---------------------------------------------------------------- Révision du MCP Devis (25/10/2026) : copie, envois, statut, nouvelle version, archive, suppression, restauration
const TOTAUX = { totalHt: 96, ttc: 115.2, lignes: [], sections: [] };
const finalise = (id, statut, extra = {}) => devisEnregistre(id, { statut, numero: 'DEV-2026-10-01-001', finaliseLe: new Date('2026-10-02T08:00:00Z'), totaux: TOTAUX, destinataires: EMAIL, ...extra });
const auditDe = (s, id) => s.collections.crm_audit.filter((l) => l.collection === 'devis_devis' && l.docId === id);

describe('N1 copie : e-mails en copie d’un brouillon, mêmes règles que l’écran', () => {
  test('N1 création avec copie, lecture, remplacement, retrait, et journal', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, copie: [' compta@exemple.test ', 'patron@exemple.test'], lignes: [{ articleId: ids.a, quantite: 1 }] }));
    assert.deepEqual(s.doc('devis_devis', r.id).copie, ['compta@exemple.test', 'patron@exemple.test'], 'espaces ôtés');
    assert.deepEqual(ok(await s.appeler('lecteur', 'lire_devis', { id: r.id })).copie, ['compta@exemple.test', 'patron@exemple.test']);
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, copie: ['autre@exemple.test'] }));
    assert.deepEqual(m.champsModifies, ['copie']);
    assert.deepEqual(s.doc('devis_devis', r.id).copie, ['autre@exemple.test'], 'la liste remplace l’actuelle');
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, copie: [] }));
    assert.deepEqual(s.doc('devis_devis', r.id).copie, []);
    assert.equal(auditDe(s, r.id).filter((l) => l.outil === 'modifier_devis_brouillon').length, 2);
    const sans = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1' }));
    assert.deepEqual(s.doc('devis_devis', sans.id).copie, [], 'sans copie donnée : liste vide');
  });

  test('N1 refus sans écriture : adresse invalide, doublon, adresse déjà destinataire, trop d’adresses', async () => {
    const s = await demarrer({ devis: [devisEnregistre('d1', { destinataires: EMAIL, copie: [] })] });
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', copie: ['pas-un-mail'] }), /copie invalide/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', copie: ['a@exemple.test', 'A@exemple.test'] }), /deux fois en copie/);
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, copie: ['CLIENT@exemple.test'] }), /déjà destinataire/);
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', copie: ['client@exemple.test'] }), /déjà destinataire/);
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', copie: Array.from({ length: 11 }, (_, i) => `x${i}@exemple.test`) }));
    assert.equal(s.collections.devis_devis.length, 1, 'aucun refus ne crée de devis');
    assert.deepEqual(s.doc('devis_devis', 'd1').copie, [], 'ni ne modifie');
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', copie: ['c@exemple.test'] }));
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'd1', destinataires: ['c@exemple.test'] }), /déjà destinataire/);
    assert.deepEqual(s.doc('devis_devis', 'd1').destinataires, EMAIL);
  });
});

describe('N2 lister_devis et lire_devis : champs récents, sans prix d’achat ni chemin de stockage', () => {
  test('N2 archive, dates, envois, copie et état du PDF sont lisibles ; le chemin du fichier ne sort jamais', async () => {
    const envoi = { date: new Date('2026-10-04T09:00:00Z'), destinataires: EMAIL, copie: ['cc@exemple.test'] };
    const d = finalise('e1', 'accepte', {
      envoyeLe: new Date('2026-10-04T09:00:00Z'), accepteLe: new Date('2026-10-06T09:00:00Z'), archive: true, archiveLe: new Date('2026-10-07T09:00:00Z'), copie: ['cc@exemple.test'], envois: [envoi, { ...envoi, date: new Date('2026-10-05T09:00:00Z') }],
      pdf: { statut: 'ok', chemin: 'devis/a1/e1/secret-chemin.pdf', sha256: 'abcdef', nom: 'Devis DEV.pdf', genereLe: new Date('2026-10-02T09:00:00Z'), tentatives: 1 },
    });
    const s = await demarrer({ devis: [d] });
    const liste = ok(await s.appeler('lecteur', 'lister_devis', { archives: true }));
    const l = liste.devis[0];
    assert.equal(l.archive, true);
    assert.ok(l.archiveLe);
    assert.ok(l.envoyeLe);
    assert.equal(l.nombreEnvois, 2);
    assert.equal(l.pdf.statut, 'ok');
    assert.equal(l.pdf.nom, 'Devis DEV.pdf');
    assert.doesNotMatch(JSON.stringify(liste), /prixAchat|marge|coefficient|modeMarge|secret-chemin|abcdef/i);
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'e1' }));
    assert.deepEqual(lu.copie, ['cc@exemple.test']);
    assert.equal(lu.envois.length, 2);
    assert.deepEqual(lu.envois[0].destinataires, EMAIL);
    assert.deepEqual(lu.envois[0].copie, ['cc@exemple.test']);
    assert.ok(lu.envoyeLe && lu.archiveLe);
    assert.equal(lu.pdf.statut, 'ok');
    assert.doesNotMatch(JSON.stringify(lu), /secret-chemin|abcdef/, 'ni chemin de stockage ni empreinte du PDF');
  });

  test('N2 un vieux devis sans copie ni envois rend des listes vides et un PDF nul', async () => {
    const s = await demarrer({ devis: [devisEnregistre('o1')] });
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'o1' }));
    assert.deepEqual(lu.copie, []);
    assert.deepEqual(lu.envois, []);
    assert.equal(lu.pdf, null);
    assert.equal(lu.archiveLe, null);
  });
});

describe('N3 changer_statut_devis : aperçu puis code, mêmes transitions que l’écran, non restaurable', () => {
  test('N3 marquer_envoye : exécution directe (sans code), journal écrit, non restaurable ; accepter exige un aperçu et un code', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi'), finalise('f2', 'envoye')] });
    const r = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'marquer_envoye' }));
    assert.equal(r.change, true);
    assert.equal(r.statut, 'envoye');
    assert.equal(r.apercu, undefined);
    const d = s.doc('devis_devis', 'f1');
    assert.equal(d.statut, 'envoye');
    assert.ok(d.envoyeLe);
    const ligne = auditDe(s, 'f1')[0];
    assert.equal(ligne.outil, 'devisChangerStatut');
    assert.equal(ligne.via, 'mcp');
    assert.equal(ligne.operationId, r.operationId);
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'marquer_envoye' }), /pas possible/, 'déjà envoyé');
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false }), /nouvelle_version_devis/);
    assert.equal(s.doc('devis_devis', 'f1').statut, 'envoye');
    const avant = JSON.stringify(s.doc('devis_devis', 'f2'));
    const a = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f2', action: 'accepter' }));
    assert.equal(a.apercu, true);
    assert.equal(a.statutApres, 'accepte');
    assert.equal(JSON.stringify(s.doc('devis_devis', 'f2')), avant, 'l’aperçu n’écrit rien');
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'f2', action: 'accepter', codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
  });

  test('N3 accepter : les autres versions vivantes passent à « Remplacé » (annoncé dans l’aperçu) ; refuser ; refus hors transition sans code', async () => {
    const s = await demarrer({ devis: [
      finalise('v1', 'envoye', { envoyeLe: new Date('2026-10-03T08:00:00Z') }),
      finalise('v2', 'en_attente_envoi', { racineId: 'v1', version: 2 }),
      finalise('r1', 'envoye'),
      finalise('g1', 'en_attente_envoi', { racineId: 'g1' }),
      finalise('b1', 'brouillon', { racineId: 'b1' }),
    ] });
    const a = ok(await s.appeler('code', 'changer_statut_devis', { id: 'v1', action: 'accepter' }));
    assert.deepEqual(a.remplaceraAussi.map((v) => v.id), ['v2']);
    assert.match(a.consigne, /Remplacé/);
    const r = ok(await s.appeler('code', 'changer_statut_devis', { id: 'v1', action: 'accepter', codeConfirmation: a.code }));
    assert.equal(r.statut, 'accepte');
    assert.deepEqual(r.remplaces, ['v2']);
    assert.equal(s.doc('devis_devis', 'v2').statut, 'remplace');
    assert.ok(s.doc('devis_devis', 'v1').accepteLe);
    assert.equal(auditDe(s, 'v2')[0].outil, 'devisChangerStatut', 'la version remplacée a sa ligne aussi');
    const b = ok(await s.appeler('code', 'changer_statut_devis', { id: 'r1', action: 'refuser' }));
    ok(await s.appeler('code', 'changer_statut_devis', { id: 'r1', action: 'refuser', codeConfirmation: b.code }));
    assert.equal(s.doc('devis_devis', 'r1').statut, 'refuse');
    assert.ok(s.doc('devis_devis', 'r1').refuseLe);
    const codes = (s.collections.mcp_codes ?? []).length;
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'b1', action: 'accepter' }), /pas possible pour un devis « Brouillon »/);
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'v1', action: 'refuser' }), /pas possible/);
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'inconnu', action: 'accepter' }), /introuvable/i);
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'g1', action: 'supprimer' }));
    assert.equal((s.collections.mcp_codes ?? []).length, codes, 'aucun code n’est émis pour une transition impossible');
  });

  test('N3 5 signé depuis Finalisé : même aperçu et même code ; les autres versions vivantes passent à « Remplacé » ; brouillon, signé et remplacé restent refusés', async () => {
    const s = await demarrer({ devis: [
      finalise('f1', 'en_attente_envoi', { racineId: 'f1' }),
      finalise('f0', 'envoye', { racineId: 'f1', version: 0 }),
      finalise('b1', 'brouillon', { racineId: 'b1' }),
      finalise('s1', 'accepte', { racineId: 's1' }),
      finalise('x1', 'remplace', { racineId: 'x1' }),
    ] });
    const a = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'accepter' }));
    assert.equal(a.apercu, true);
    assert.equal(a.statutActuel, 'en_attente_envoi');
    assert.equal(a.statutApres, 'accepte');
    assert.deepEqual(a.remplaceraAussi.map((v) => v.id), ['f0']);
    const r = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'accepter', codeConfirmation: a.code }));
    assert.equal(r.statut, 'accepte');
    assert.equal(s.doc('devis_devis', 'f1').statut, 'accepte');
    assert.equal(s.doc('devis_devis', 'f0').statut, 'remplace');
    for (const id of ['b1', 's1', 'x1']) refuse(await s.appeler('code', 'changer_statut_devis', { id, action: 'accepter' }), /pas possible pour un devis/);
  });

  test('N3 le code d’une action ne vaut pas pour une autre ; le devis modifié entre-temps invalide le code ; droits : Claude Code seulement', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'envoye')] });
    const a = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'accepter' }));
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'refuser', codeConfirmation: a.code }), /aucun aperçu/);
    const b = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'accepter' }));
    s.doc('devis_devis', 'f1').objet = 'Changé entre-temps';
    refuse(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'accepter', codeConfirmation: b.code }), /a changé/);
    assert.equal(s.doc('devis_devis', 'f1').statut, 'envoye');
    for (const jeton of ['lecteur', 'biblio']) refuse(await s.appeler(jeton, 'changer_statut_devis', { id: 'f1', action: 'accepter' }));
  });

  test('N3 le changement de statut ne se restaure pas : le message propose la nouvelle version', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'envoye')] });
    const a = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'refuser' }));
    const r = ok(await s.appeler('code', 'changer_statut_devis', { id: 'f1', action: 'refuser', codeConfirmation: a.code }));
    assert.match(r.detail, /nouvelle_version_devis/);
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false }), /nouvelle_version_devis/);
    assert.equal(s.doc('devis_devis', 'f1').statut, 'refuse');
  });
});

describe('N4 nouvelle_version_devis', () => {
  test('N4 depuis un devis envoyé : nouveau brouillon v2 du même numéro, journal écrit, et la restauration le supprime', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'envoye', { envois: [{ date: new Date('2026-10-04T09:00:00Z'), destinataires: EMAIL, copie: [] }], pdf: { statut: 'ok', chemin: 'x.pdf' } })] });
    const r = ok(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'f1' }));
    assert.equal(r.statut, 'brouillon');
    assert.equal(r.version, 2);
    assert.equal(r.numero, 'DEV-2026-10-01-001');
    const d = s.doc('devis_devis', r.id);
    assert.equal(d.racineId, 'f1');
    assert.equal(d.envois, undefined, 'l’historique des envois reste sur la version envoyée');
    assert.equal(d.pdf, undefined);
    assert.equal(s.doc('devis_devis', 'f1').statut, 'envoye', 'la version de départ ne change pas');
    const ligne = auditDe(s, r.id)[0];
    assert.equal(ligne.outil, 'devisNouvelleVersion');
    assert.equal(ligne.action, 'creer');
    assert.equal(ligne.via, 'mcp');
    assert.equal(ligne.acteur, 'hermes-bibliothecaire');
    const apercu = ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId }));
    assert.equal(apercu.apercu, true);
    assert.equal(s.doc('devis_devis', r.id).version, 2, 'l’aperçu n’écrit rien');
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false }));
    assert.equal(s.doc('devis_devis', r.id), undefined, 'le brouillon est supprimé');
    assert.ok(s.doc('devis_devis', 'f1'));
  });

  test('N4 refusé depuis un brouillon, un devis signé ou inconnu, et quand un brouillon de la racine existe déjà ; le lecteur ne peut pas', async () => {
    const s = await demarrer({ devis: [devisEnregistre('b1'), finalise('a1', 'accepte'), finalise('f1', 'en_attente_envoi')] });
    refuse(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'b1' }), /encore un brouillon/);
    refuse(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'a1' }), /pas de nouvelle version/);
    refuse(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'inconnu' }), /introuvable/i);
    refuse(await s.appeler('lecteur', 'nouvelle_version_devis', { id: 'f1' }));
    ok(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'f1' }));
    refuse(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'f1' }), /brouillon existe déjà/);
    assert.equal(s.collections.devis_devis.length, 4);
  });
});

describe('N10 recalculer_montants_affaires', () => {
  test('N10 réservé à Claude Code ; aperçu sans écriture, faux code refusé, bon code : seuls les champs calculés changent ; relancé : plus rien à corriger', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi', { totaux: { ht: 96, ttc: 115.2 } })] });
    refuse(await s.appeler('biblio', 'recalculer_montants_affaires', {}));
    refuse(await s.appeler('lecteur', 'recalculer_montants_affaires', {}));
    const avant = JSON.stringify(s.doc('crm_affaires', 'a1'));
    const apercu = ok(await s.appeler('code', 'recalculer_montants_affaires', {}));
    assert.equal(apercu.apercu, true);
    assert.equal(apercu.aCorriger, 1);
    assert.deepEqual([apercu.affaires[0].affaireId, apercu.affaires[0].apres.nature], ['a1', 'propose']);
    assert.equal(JSON.stringify(s.doc('crm_affaires', 'a1')), avant, 'l’aperçu n’écrit rien');
    refuse(await s.appeler('code', 'recalculer_montants_affaires', { codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
    assert.equal(JSON.stringify(s.doc('crm_affaires', 'a1')), avant);
    const second = ok(await s.appeler('code', 'recalculer_montants_affaires', {})); // un faux code brûle l'aperçu : on en demande un autre
    const r = ok(await s.appeler('code', 'recalculer_montants_affaires', { codeConfirmation: second.code }));
    assert.deepEqual([r.change, r.corrigees, r.restantes], [true, 1, 0]);
    const a = s.doc('crm_affaires', 'a1');
    assert.equal(a.montantDevisNature, 'propose');
    assert.equal(typeof a.montantDevisHt, 'number');
    assert.deepEqual(Object.keys(a).filter((k) => !Object.keys(JSON.parse(avant)).includes(k)).sort(), ['montantDevisDetail', 'montantDevisHt', 'montantDevisNature']);
    assert.equal(a.montant, JSON.parse(avant).montant, 'le montant saisi est intact');
    assert.equal(ok(await s.appeler('code', 'recalculer_montants_affaires', {})).aCorriger, 0);
  });
});

describe('K20b recalculer_usage_articles (outil)', () => {
  test('K20b réservé à Claude Code ; aperçu sans écriture, faux code refusé, bon code : seule la collection d’usage change ; relancé : plus rien à corriger', async () => {
    const ligneA = { genre: 'ligne', id: 'l1', articleId: 'art-1', libelle: 'Article', unite: 'u', quantite: 1, prixAchat: 10 };
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi', { sections: [{ id: 's1', titre: 'T', lignes: [ligneA] }] })] });
    s.collections.devis_usage_articles = [];
    refuse(await s.appeler('biblio', 'recalculer_usage_articles', {}));
    refuse(await s.appeler('lecteur', 'recalculer_usage_articles', {}));
    const devisAvant = JSON.stringify(s.collections.devis_devis);
    const apercu = ok(await s.appeler('code', 'recalculer_usage_articles', {}));
    assert.equal(apercu.apercu, true);
    assert.equal(apercu.aCorriger, 1);
    assert.deepEqual(apercu.articles, [{ articleId: 'art-1', avant: 0, apres: 1 }]);
    assert.deepEqual(s.collections.devis_usage_articles, [], 'l’aperçu n’écrit rien');
    refuse(await s.appeler('code', 'recalculer_usage_articles', { codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
    assert.deepEqual(s.collections.devis_usage_articles, []);
    const second = ok(await s.appeler('code', 'recalculer_usage_articles', {}));
    const r = ok(await s.appeler('code', 'recalculer_usage_articles', { codeConfirmation: second.code }));
    assert.deepEqual([r.change, r.ecrits], [true, 1]);
    assert.deepEqual(s.collections.devis_usage_articles.map((u) => [u.id, u.nombre]), [['art-1', 1]]);
    assert.equal(JSON.stringify(s.collections.devis_devis), devisAvant, 'aucun devis n’est touché');
    assert.equal(ok(await s.appeler('code', 'recalculer_usage_articles', {})).aCorriger, 0);
  });
});

describe('K21b rechercher_article_par_phrase : le compteur d’usage départage deux articles à score égal', () => {
  test('K21b « le tableau » : à égalité, le plus utilisé passe devant ; la décision et les scores ne changent pas ; un compteur illisible ne casse rien', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const avant = ok(await chercherPhrase(s, 'le tableau'));
    assert.deepEqual(avant.candidats.map((c) => c.articleId), [ids.t2, ids.t4], 'sans compteur : ordre alphabétique');
    s.collections.devis_usage_articles = [{ id: ids.t4, articleId: ids.t4, nombre: 5, derniereUtilisationLe: new Date('2026-10-30T10:00:00Z') }, { id: 'sans-nombre', articleId: 'sans-nombre' }];
    const apres = ok(await chercherPhrase(s, 'le tableau'));
    assert.deepEqual(apres.candidats.map((c) => c.articleId), [ids.t4, ids.t2], 'le plus utilisé d’abord');
    assert.equal(apres.decision, avant.decision);
    assert.deepEqual(apres.candidats.map((c) => c.score).sort((a, b) => a - b), avant.candidats.map((c) => c.score).sort((a, b) => a - b));
    assert.match(apres.question, /^Tu veux « Tableau électrique 4 rangées »/, 'la question cite le plus utilisé en premier');
  });
});

describe('K22b rechercher_article_par_phrase : une question de précision ne liste aucun article', () => {
  test('K22b 5 articles proches : etape « precision », candidats vides, une seule question qui sépare le groupe ; la phrase complétée redonne les candidats', async () => {
    const s = await demarrer();
    for (const t of ['simple', 'double', 'étanche', 'triple', 'murale']) ok(await s.appeler('biblio', 'creer_article', { libelle: `Prise ${t} 16 A`, prixAchat: 5, unite: 'u' }));
    const r = ok(await chercherPhrase(s, 'prise'));
    assert.equal(r.decision, 'proposer');
    assert.equal(r.etape, 'precision');
    assert.deepEqual(r.candidats, [], 'le serveur ne renvoie que la question');
    assert.equal(r.precision.nombreArticles, 5);
    assert.equal(r.precision.mots.length, 3);
    assert.match(r.question, /^Il y a 5 articles qui correspondent : /);
    assert.doesNotMatch(r.question, /«/);
    const suite = ok(await chercherPhrase(s, 'prise étanche'));
    assert.equal(suite.etape, 'article');
    assert.equal(suite.candidats[0].libelle, 'Prise étanche 16 A');
    assert.equal(suite.candidats[0].prixVenteHT, 6);
  });
});

describe('K9 K10 K11 un mot qui désigne plusieurs articles : la réponse ne l’apprend pas, mais apprend la phrase entière', () => {
  /** Quatre prises, une interrupteur : « prise » désigne les prises (mot validé à l'écran, `cibles`, sans article). */
  async function monde() {
    const s = await demarrer();
    const creer = async (libelle) => ok(await s.appeler('biblio', 'creer_article', { libelle, prixAchat: 5, unite: 'u' })).id;
    const ids = { simple: await creer('Prise simple 16 A'), double: await creer('Prise double 16 A'), etanche: await creer('Prise étanche 16 A'), inter: await creer('Interrupteur étanche') };
    s.collections.devis_vocabulaire = [{ ...regleVocabulaire('prise', '', { origine: 'manuelle', validePar: 'humain', valideLe: '2026-10-30' }), articleId: '', cibles: ['simple', 'double', 'etanche'].map((k) => ({ genre: 'article', id: ids[k], libelle: '' })) }];
    return { s, ids };
  }
  const instantane = (s) => JSON.stringify([s.collections.devis_vocabulaire, s.collections.crm_audit ?? []]);

  test('K9 « prise » : l’utilisateur choisit l’un des articles du mot (confirme ou autre) : rien n’est écrit, aucune contradiction, aucune suggestion', async () => {
    const { s, ids } = await monde();
    const avant = instantane(s);
    for (const reponse of ['confirme', 'autre']) {
      const r = ok(await repondre(s, 'prise', reponse, ids.double));
      assert.equal(r.rien, true);
      assert.match(r.message, /plusieurs articles ou une famille/);
    }
    assert.equal(ok(await repondre(s, 'prise', 'aucun')).rien, true);
    assert.equal(instantane(s), avant, 'ni compteur, ni suggestion, ni ligne de journal');
    assert.equal(s.doc('devis_vocabulaire', 'prise').suggestion, undefined);
  });

  test('K9b un mot à 8 articles (au-delà des 5 candidats) : une confirmation pour un article non cité n’est pas refusée avec le mauvais message, elle n’écrit rien', async () => {
    const s = await demarrer();
    const ids = [];
    for (let i = 1; i <= 8; i += 1) ids.push(ok(await s.appeler('biblio', 'creer_article', { libelle: `Fixation modèle ${i}`, prixAchat: 1, unite: 'u' })).id);
    s.collections.devis_vocabulaire = [{ ...regleVocabulaire('fixation', '', { validePar: 'humain' }), cibles: ids.map((id) => ({ genre: 'article', id, libelle: '' })) }];
    const avant = instantane(s);
    const r = ok(await repondre(s, 'fixation', 'confirme', ids[7]));
    assert.equal(r.rien, true);
    assert.match(r.message, /plusieurs articles ou une famille/);
    assert.equal(instantane(s), avant);
    // un mot sans article ET sans cibles (état entre deux écrans) n'est pas réorienté non plus
    s.collections.devis_vocabulaire.push({ ...regleVocabulaire('cheville', ''), articleId: '' });
    assert.equal(ok(await repondre(s, 'cheville', 'confirme', ids[0])).rien, true);
    assert.equal(s.doc('devis_vocabulaire', 'cheville').articleId, '');
  });

  test('K10 confirmer l’article proposé pour « prise étanche » crée le mot « prise etanche » (UN article, à confirmer) ; le mot « prise » n’est pas modifié', async () => {
    const { s, ids } = await monde();
    const marqueur = JSON.stringify(s.doc('devis_vocabulaire', 'prise'));
    const r = ok(await chercherPhrase(s, 'prise étanche'));
    assert.equal(r.decision, 'proposer');
    assert.deepEqual(r.candidats.map((c) => c.articleId), [ids.etanche]);
    assert.deepEqual(r.portee.marqueurs, ['prise']);
    ok(await repondre(s, 'prise étanche', 'confirme', ids.etanche));
    const neuf = s.doc('devis_vocabulaire', 'prise_etanche');
    assert.deepEqual([neuf.articleId, neuf.statut, neuf.confirmations, neuf.origine], [ids.etanche, 'a_confirmer', 1, 'apprise_question']);
    assert.equal(JSON.stringify(s.doc('devis_vocabulaire', 'prise')), marqueur);
  });

  test('K11 la sortie ne contient jamais de prix d’achat ni de marge ; un ouvrage de la portée porte typeAffiche', async () => {
    const { s, ids } = await monde();
    const ouvrage = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Prise sous plan', type: 'ouvrage', composants: [{ articleId: ids.simple, quantite: 2 }] })).id;
    s.collections.devis_vocabulaire[0].cibles.push({ genre: 'article', id: ouvrage, libelle: '' });
    const r = ok(await chercherPhrase(s, 'prise'));
    assert.doesNotMatch(JSON.stringify(r), /prixAchat|marge/i);
    const vue = ok(await chercherPhrase(s, 'prise sous plan'));
    assert.equal(vue.candidats[0].articleId, ouvrage);
    assert.equal(vue.candidats[0].typeAffiche, 'ouvrage'); // le mot du métier par défaut (V3 couvre un autre mot)
  });

  test('K16 les descriptions des deux outils disent la portée, la question de précision et qu’un mot à plusieurs articles ne s’apprend pas ; jamais de texte à coller chez l’assistant', async () => {
    const { OUTILS_LECTURE } = await import('../functions/src/mcp/outils/lecture.js');
    const { OUTILS_ECRITURE } = await import('../functions/src/mcp/outils/ecriture.js');
    const recherche = OUTILS_LECTURE.find((o) => o.nom === 'rechercher_article_par_phrase').description;
    assert.match(recherche, /`portee` dit de quoi on parle/);
    assert.match(recherche, /`etape` vaut `precision` ou `famille`.*pose exactement `question`.*rappelle cet outil avec la phrase complétée/s);
    assert.match(recherche, /ne liste jamais les articles/);
    assert.match(recherche, /Le mot affiché à l'utilisateur est donné par lire_reglages_devis\.$/);
    const reponse = OUTILS_ECRITURE.find((o) => o.nom === 'enregistrer_reponse_vocabulaire').description;
    assert.match(reponse, /plusieurs articles ne s'apprend pas : la réponse n'écrit rien/);
    assert.match(reponse, /n'appelle pas cet outil \(confirme et autre sont refusés\) : rappelle rechercher_article_par_phrase/);
    assert.doesNotMatch(`${recherche} ${reponse}`, /instructions personnalisées/i);
  });

  test('K2f une FAMILLE dans l’espace (document `devis_parametres/familles`) : « prise étanche » la trouve ; « tableau » (deux familles) pose UNE question de famille sans lister d’article ; aucune réponse n’écrit rien', async () => {
    const s = await demarrer();
    s.collections.devis_parametres.push({ id: 'familles', liste: [{ id: 'f-prises', nom: 'Prises', actif: true, parentId: 'famille-1' }, { id: 'f-tab-elec', nom: 'Tableaux électriques', actif: true, parentId: 'famille-1' }, { id: 'f-tab-com', nom: 'Tableaux de communication', actif: true, parentId: 'famille-1' }] });
    const creer = async (libelle, familleId) => ok(await s.appeler('biblio', 'creer_article', { libelle, prixAchat: 5, unite: 'u', familleId })).id;
    const ids = { simple: await creer('Prise simple 16 A', 'f-prises'), etanche: await creer('Prise étanche 16 A', 'f-prises'), te: await creer('Tableau électrique 2 rangées', 'f-tab-elec'), tc: await creer('Tableau de communication 6 prises', 'f-tab-com') };
    const famille = (cle, liste) => ({ ...regleVocabulaire(cle, '', { validePar: 'humain' }), cibles: liste.map((id) => ({ genre: 'famille', id, libelle: '' })) });
    s.collections.devis_vocabulaire = [famille('prise', ['f-prises']), famille('tableau', ['f-tab-elec', 'f-tab-com'])];
    const prise = ok(await chercherPhrase(s, 'prise étanche'));
    assert.deepEqual(prise.candidats.map((c) => c.articleId), [ids.etanche]);
    assert.equal(prise.question, 'C’est bien « Prise étanche 16 A » ?');
    const tableau = ok(await chercherPhrase(s, 'un tableau'));
    assert.deepEqual([tableau.decision, tableau.etape, tableau.candidats], ['demander', 'famille', []], 'aucun article cité');
    assert.deepEqual(tableau.choixFamilles.map((f) => f.id), ['f-tab-elec', 'f-tab-com']);
    assert.match(tableau.question, /^Tu parles de « .*Tableaux électriques » ou de « .*Tableaux de communication » \?$/);
    const avant = JSON.stringify(s.collections.devis_vocabulaire);
    // La phrase de la question de famille a la clé du mot : la garde « plusieurs articles au choix » répond d'abord (rien n'est écrit, pas une erreur).
    for (const reponse of ['confirme', 'autre', 'aucun']) assert.match(ok(await repondre(s, 'un tableau', reponse, reponse === 'aucun' ? undefined : ids.te)).message, /plusieurs articles ou une famille|aucune règle apprise/);
    assert.equal(JSON.stringify(s.collections.devis_vocabulaire), avant, 'rien n’est écrit');
    const suite = ok(await chercherPhrase(s, 'tableau électrique'));
    assert.equal(suite.etape, 'article');
    assert.equal(suite.candidats[0].articleId, ids.te);
    assert.doesNotMatch(JSON.stringify(tableau), /prixAchat|marge/i);
  });

  test('K24 (1.7) familles de départ renommées et désactivées : lire_reglages_devis rend les noms et états choisis ; creer_article refuse une famille désactivée (ou dont le parent l’est), sauf si l’article y est déjà', async () => {
    const s = await demarrer();
    const tout = [{ id: 'famille-1', nom: 'Supports', actif: true }, { id: 'famille-5', nom: 'Engins', actif: false }];
    s.collections.devis_parametres.push({ id: 'familles', liste: tout });
    const r = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.deepEqual(r.familles.find((f) => f.id === 'famille-1'), { id: 'famille-1', nom: 'Supports', actif: true });
    assert.deepEqual(r.familles.find((f) => f.id === 'famille-5'), { id: 'famille-5', nom: 'Engins', actif: false });
    assert.equal(r.familles.find((f) => f.id === 'famille-2').nom, 'Main d’œuvre', 'les autres gardent leur nom d’origine');
    const creer = (familleId, libelle = 'Bétonnière') => s.appeler('biblio', 'creer_article', { libelle, prixAchat: 5, unite: 'u', familleId });
    const dans = ok(await creer('famille-1', 'Vis'));
    assert.ok(dans.id, 'une famille renommée reste utilisable par son identifiant');
    for (const refusee of ['famille-5', 'famille-5-1']) {
      const refus = await creer(refusee);
      assert.equal(refus.isError ?? refus.erreur ?? true, true, `${refusee} est refusée`);
      assert.match(JSON.stringify(refus), /désactivée/);
    }
    assert.equal(s.collections.devis_articles.some((a) => a.libelle === 'Bétonnière'), false, 'rien n’est écrit');
    // Un article déjà rangé dans la famille désactivée peut être modifié sans la quitter.
    s.collections.devis_articles.push({ id: 'ancien', libelle: 'Pelle', type: 'materiel', familleId: 'famille-5', prixAchat: 9, unite: 'u', actif: true });
    const maj = ok(await s.appeler('biblio', 'modifier_article', { id: 'ancien', libelle: 'Pelle large', familleId: 'famille-5' }));
    assert.ok(maj);
    assert.equal(s.collections.devis_articles.find((a) => a.id === 'ancien').libelle, 'Pelle large');
  });

  test('K22c après une question de précision, ni « autre » ni « confirme » ne s’enregistrent (aucun article n’a été cité : la règle courte « prise » ne se crée pas) ; « aucun » reste permis ; la phrase complétée s’apprend', async () => {
    const s = await demarrer();
    const ids = [];
    for (const t of ['simple', 'double', 'étanche', 'triple', 'murale']) ids.push(ok(await s.appeler('biblio', 'creer_article', { libelle: `Prise ${t} 16 A`, prixAchat: 5, unite: 'u' })).id);
    assert.equal(ok(await chercherPhrase(s, 'prise')).etape, 'precision');
    refuse(await repondre(s, 'prise', 'autre', ids[2]), /question de précision/);
    refuse(await repondre(s, 'prise', 'confirme', ids[2]), /question de précision/);
    assert.equal(s.collections.devis_vocabulaire, undefined, 'rien n’est écrit');
    assert.equal(ok(await repondre(s, 'prise', 'aucun')).rien, true);
    assert.equal(ok(await chercherPhrase(s, 'prise étanche')).etape, 'article');
    ok(await repondre(s, 'prise étanche', 'confirme', ids[2]));
    assert.equal(s.doc('devis_vocabulaire', 'prise_etanche').articleId, ids[2]);
    assert.equal(s.doc('devis_vocabulaire', 'prise'), undefined);
  });
});

describe('N5 archiver_devis', () => {
  test('N5 archive un devis signé, le désarchive, refuse le reste ; la restauration défait l’archivage même sur un devis finalisé', async () => {
    const s = await demarrer({ devis: [finalise('s1', 'accepte'), finalise('e1', 'envoye'), finalise('f1', 'en_attente_envoi'), devisEnregistre('b1')] });
    refuse(await s.appeler('biblio', 'archiver_devis', { id: 'e1', archive: true }), /signé ou refusé/);
    refuse(await s.appeler('biblio', 'archiver_devis', { id: 'b1', archive: true }), /signé ou refusé/);
    refuse(await s.appeler('biblio', 'archiver_devis', { id: 's1', archive: false }), /pas archivé/);
    refuse(await s.appeler('lecteur', 'archiver_devis', { id: 's1', archive: true }));
    refuse(await s.appeler('biblio', 'archiver_devis', { id: 's1' }));
    const r = ok(await s.appeler('biblio', 'archiver_devis', { id: 's1', archive: true }));
    assert.equal(r.archive, true);
    assert.equal(s.doc('devis_devis', 's1').archive, true);
    assert.ok(s.doc('devis_devis', 's1').archiveLe);
    assert.equal(ok(await s.appeler('lecteur', 'lister_devis', {})).devis.some((d) => d.id === 's1'), false, 'archivé : exclu de la liste');
    refuse(await s.appeler('biblio', 'archiver_devis', { id: 's1', archive: true }), /déjà archivé/);
    const ligne = auditDe(s, 's1')[0];
    assert.equal(ligne.outil, 'devisArchiver');
    assert.equal(ligne.operationId, r.operationId);
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false }));
    assert.equal(s.doc('devis_devis', 's1').archive, false, 'le devis signé redevient non archivé');
    assert.equal(s.doc('devis_devis', 's1').statut, 'accepte');
    const d = ok(await s.appeler('biblio', 'archiver_devis', { id: 's1', archive: true }));
    const des = ok(await s.appeler('biblio', 'archiver_devis', { id: 's1', archive: false }));
    assert.equal(s.doc('devis_devis', 's1').archive, false);
    assert.notEqual(d.operationId, des.operationId);
    assert.equal(ok(await s.appeler('biblio', 'archiver_devis', { id: 'f1', archive: true })).archive, true, 'un devis finalisé jamais envoyé s’archive');
  });

  test('N5 une restauration de force ne remet pas un ancien statut si le devis a changé de statut depuis', async () => {
    const s = await demarrer({ devis: [finalise('r1', 'refuse')] });
    const r = ok(await s.appeler('biblio', 'archiver_devis', { id: 'r1', archive: true }));
    s.doc('devis_devis', 'r1').statut = 'accepte'; // statut changé depuis (ici : à la main, pour le test)
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false, forcer: true }), /statut de ce devis a changé/);
    assert.equal(s.doc('devis_devis', 'r1').archive, true);
  });
});

describe('N6 enregistrer_envoi_devis : historique des envois, les deux dates sont gardées', () => {
  test('N6 deux envois : envoyeLe garde le premier, envois en compte deux ; refus hors statut « Envoyé » ; restauration du dernier', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi'), finalise('e1', 'envoye', { envoyeLe: new Date('2026-10-03T08:00:00Z') })] });
    refuse(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'f1', destinataires: EMAIL }), /Marque d.abord le devis comme envoyé/);
    refuse(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: ['pas-un-mail'] }), /pas valide/);
    refuse(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: [] }));
    refuse(await s.appeler('lecteur', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL }));
    assert.equal(s.doc('devis_devis', 'e1').envois, undefined, 'les refus n’écrivent rien');
    const premier = s.doc('devis_devis', 'e1').envoyeLe.getTime();
    const r1 = ok(await s.appeler('biblio', 'enregistrer_envoi_devis', { id: 'e1', destinataires: EMAIL, copie: ['cc@exemple.test', 'CLIENT@exemple.test'] }));
    assert.equal(r1.nombreEnvois, 1);
    assert.deepEqual(r1.dernierEnvoi, { destinataires: EMAIL, copie: ['cc@exemple.test'] }, 'une adresse déjà destinataire est ôtée de la copie');
    s.horloge.t += 86_400_000;
    const r2 = ok(await s.appeler('code', 'enregistrer_envoi_devis', { id: 'e1', destinataires: ['autre@exemple.test'] }));
    assert.equal(r2.nombreEnvois, 2);
    const d = s.doc('devis_devis', 'e1');
    assert.equal(d.envoyeLe.getTime(), premier, 'la date du premier envoi ne bouge pas');
    assert.equal(d.envois.length, 2);
    assert.notEqual(new Date(d.envois[0].date).getTime(), new Date(d.envois[1].date).getTime(), 'chaque envoi garde sa date');
    assert.equal(d.statut, 'envoye');
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'e1' }));
    assert.equal(lu.envois.length, 2);
    assert.equal(auditDe(s, 'e1').filter((l) => l.outil === 'devisEnregistrerEnvoi').length, 2);
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r2.operationId, apercu: false }));
    assert.equal(s.doc('devis_devis', 'e1').envois.length, 1, 'le dernier envoi est retiré, pas le premier');
  });
});

describe('N7 supprimer_devis : tous les statuts, aperçu puis code, documents de l’affaire et fichiers intacts, restaurable', () => {
  const lien = (id) => `https://chevalier-ia-os.web.app/#/devis/pdf/${id}/brouillon`;

  test('N7 aperçu sans écriture, mauvais code refusé, puis suppression ; le document « Devis brouillon » de l’affaire RESTE (comme les autres) ; le devis se restaure', async () => {
    const s = await demarrer({ devis: [devisEnregistre('b1', { destinataires: EMAIL })] });
    s.doc('crm_affaires', 'a1').documents.push({ libelle: 'Devis brouillon – Objet – 05-10-2026 10h00.pdf', url: lien('b1'), ajouteLe: '2026-10-05T08:00:00Z' });
    const documentsAvant = s.doc('crm_affaires', 'a1').documents.length;
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 'b1' }));
    assert.equal(a.apercu, true);
    assert.equal(a.supprime, false);
    assert.equal(a.documentPdfBrouillonRetire, undefined, 'l’aperçu ne parle plus de retirer un document');
    assert.equal(a.totalHT, 96);
    assert.ok(a.code);
    assert.ok(s.doc('devis_devis', 'b1'), 'l’aperçu ne supprime rien');
    assert.equal(s.doc('crm_affaires', 'a1').documents.length, documentsAvant);
    refuse(await s.appeler('code', 'supprimer_devis', { id: 'b1', codeConfirmation: 'FAUX-CODE' }), /code incorrect/);
    assert.ok(s.doc('devis_devis', 'b1'));
    const b = ok(await s.appeler('code', 'supprimer_devis', { id: 'b1' }));
    const r = ok(await s.appeler('code', 'supprimer_devis', { id: 'b1', codeConfirmation: b.code }));
    assert.equal(r.supprime, true);
    assert.equal(r.documentAffaireRetire, undefined);
    assert.equal(r.fichierBrouillon, undefined);
    const affaireAvant = JSON.stringify(s.doc('crm_affaires', 'a1'));
    assert.equal(s.doc('devis_devis', 'b1'), undefined);
    assert.equal(s.doc('crm_affaires', 'a1').documents.length, documentsAvant, 'aucun document de l’affaire n’est retiré');
    assert.ok(s.doc('crm_affaires', 'a1').documents.some((d) => d.url === lien('b1')), 'le document « Devis brouillon » reste');
    assert.ok(s.doc('crm_affaires', 'a1').documents.some((d) => d.url === 'https://exemple.test/devis'), 'les autres documents restent');
    assert.equal(JSON.stringify(s.doc('crm_affaires', 'a1')), affaireAvant, 'l’affaire est strictement inchangée');
    const lignes = s.collections.crm_audit.filter((l) => l.operationId === r.operationId);
    assert.deepEqual(lignes.map((l) => [l.outil, l.collection, l.action]).sort(), [['devisSupprimer', 'devis_devis', 'supprimer']]);
    assert.ok(lignes.every((l) => s.doc('crm_audit_avant', l.id)), 'copies avant gardées');
    refuse(await s.appeler('code', 'supprimer_devis', { id: 'b1', codeConfirmation: b.code }), /introuvable/i, 'le devis n’existe plus');
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false }));
    assert.equal(s.doc('devis_devis', 'b1').statut, 'brouillon', 'le brouillon est de retour avec le même identifiant');
    assert.equal(s.doc('crm_affaires', 'a1').documents.length, documentsAvant, 'et le document de l’affaire est toujours là');
  });

  test('N7 droits : Claude Code seulement ; un devis inconnu est refusé sans code ; un devis modifié après l’aperçu invalide le code', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'en_attente_envoi'), devisEnregistre('b1')] });
    const codes = (s.collections.mcp_codes ?? []).length;
    refuse(await s.appeler('code', 'supprimer_devis', { id: 'inconnu' }), /introuvable/i);
    for (const jeton of ['lecteur', 'biblio']) refuse(await s.appeler(jeton, 'supprimer_devis', { id: 'b1' }));
    assert.equal((s.collections.mcp_codes ?? []).length, codes);
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 'b1' }));
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'b1', objet: 'Changé après l’aperçu' }));
    refuse(await s.appeler('code', 'supprimer_devis', { id: 'b1', codeConfirmation: a.code }), /a changé/);
    assert.ok(s.doc('devis_devis', 'b1'));
    assert.ok(s.doc('devis_devis', 'f1'));
  });

  test('B4 un devis signé se supprime : l’aperçu porte l’avertissement (client, numéro jamais réutilisé, chiffre d’affaires) puis le code ; l’empreinte inclut les versions', async () => {
    const s = await demarrer({ devis: [finalise('s1', 'accepte')] });
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 's1' }));
    assert.equal(a.apercu, true);
    assert.equal(a.statut, 'accepte');
    assert.match(a.avertissement, /appartient au client/);
    assert.match(a.avertissement, /ne sera jamais réutilisé/);
    assert.match(a.avertissement, /chiffre d'affaires/);
    assert.match(a.avertissement, /archiver_devis/);
    assert.match(a.consigne, /avertissement/i);
    assert.deepEqual(a.versionsSupprimees.map((v) => v.id), ['s1']);
    // Une version 2 apparaît après l'aperçu : le code n'est plus valable (l'empreinte porte la liste des versions).
    s.collections.devis_devis.push(devisEnregistre('s2', { racineId: 's1', version: 2, numero: 'DEV-2026-10-01-001' }));
    refuse(await s.appeler('code', 'supprimer_devis', { id: 's1', codeConfirmation: a.code }), /a changé/);
    assert.ok(s.doc('devis_devis', 's1'));
    const b = ok(await s.appeler('code', 'supprimer_devis', { id: 's1' }));
    assert.equal(b.versionsSupprimees.length, 2);
    const r = ok(await s.appeler('code', 'supprimer_devis', { id: 's1', codeConfirmation: b.code }));
    assert.equal(r.supprime, true);
    assert.equal(r.versionsSupprimees, 2);
    assert.equal(s.doc('devis_devis', 's1'), undefined);
    assert.equal(s.doc('devis_devis', 's2'), undefined);
  });

  test('B4 le plafond compte une suppression par version : un devis à deux versions avec un plafond de 1 est refusé DÈS L’APERÇU (aucun code, rien supprimé)', async () => {
    const s = await demarrer({ devis: [finalise('s1', 'remplace', { version: 1 }), finalise('s2', 'refuse', { racineId: 's1', version: 2 })], jetonsExtra: { code: { limites: { suppressionsParJour: 1 } } } });
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 's2' }));
    assert.equal(a.depassePlafond, true);
    assert.equal(a.code, undefined);
    assert.ok(s.doc('devis_devis', 's1') && s.doc('devis_devis', 's2'), 'rien n’est supprimé');
  });

  test('N7 plafond de suppressions atteint : aucun code n’est émis (depassePlafond), le devis reste', async () => {
    const s = await demarrer({ devis: [devisEnregistre('b1'), devisEnregistre('b2')], jetonsExtra: { code: { limites: { suppressionsParJour: 1 } } } });
    const a1 = ok(await s.appeler('code', 'supprimer_devis', { id: 'b1' }));
    ok(await s.appeler('code', 'supprimer_devis', { id: 'b1', codeConfirmation: a1.code }));
    const codes = (s.collections.mcp_codes ?? []).length;
    const a2 = ok(await s.appeler('code', 'supprimer_devis', { id: 'b2' }));
    assert.equal(a2.depassePlafond, true);
    assert.equal(a2.code, undefined);
    assert.equal((s.collections.mcp_codes ?? []).length, codes, 'aucun code stocké');
    assert.ok(s.doc('devis_devis', 'b2'));
  });

  test('N7 recréer un devis supprimé est refusé si sa racine a déjà un brouillon de même version (pas deux devis au même numéro)', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'envoye')] });
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 'f1' }));
    const sup = ok(await s.appeler('code', 'supprimer_devis', { id: 'f1', codeConfirmation: a.code }));
    s.collections.devis_devis.push(devisEnregistre('intrus', { racineId: 'f1', version: 1, numero: 'DEV-2026-10-01-001' }));
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId, apercu: false }), /ne peut pas être recréé.*nouvelle_version_devis/);
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId, apercu: false, forcer: true }), /ne peut pas être recréé/);
    assert.equal(s.doc('devis_devis', 'f1'), undefined);
  });

  test('B5 un devis supprimé puis rétabli ne se restaure pas une seconde fois, même avec forcer (le statut a pu changer entre-temps)', async () => {
    const s = await demarrer({ devis: [finalise('e1', 'envoye')] });
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 'e1' }));
    const sup = ok(await s.appeler('code', 'supprimer_devis', { id: 'e1', codeConfirmation: a.code }));
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId, apercu: false }));
    s.doc('devis_devis', 'e1').statut = 'accepte';
    refuse(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId, apercu: false, forcer: true }), /existe déjà/);
    assert.equal(s.doc('devis_devis', 'e1').statut, 'accepte');
  });

  test('B5 restaurer_depuis_audit d’un devis signé supprimé : il revient avec son numéro, son identifiant et son statut, et le montant de l’affaire est recalculé', async () => {
    const s = await demarrer({ devis: [finalise('s1', 'accepte', { totaux: { ht: 100, tva: 20, ttc: 120 } })] });
    const rc = ok(await s.appeler('code', 'recalculer_montants_affaires', {}));
    ok(await s.appeler('code', 'recalculer_montants_affaires', { codeConfirmation: rc.code }));
    const avantRecalcul = s.doc('crm_affaires', 'a1').montantDevisHt;
    const a = ok(await s.appeler('code', 'supprimer_devis', { id: 's1' }));
    const sup = ok(await s.appeler('code', 'supprimer_devis', { id: 's1', codeConfirmation: a.code }));
    assert.equal(s.doc('devis_devis', 's1'), undefined);
    const ap = ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId }));
    assert.equal(ap.apercu, true);
    assert.deepEqual([...new Set(ap.lignes.map((l) => l.collection))], ['devis_devis'], 'seul le devis est restauré, jamais une copie de l’affaire');
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: sup.operationId, apercu: false }));
    const revenu = s.doc('devis_devis', 's1');
    assert.equal(revenu.statut, 'accepte');
    assert.equal(revenu.numero, 'DEV-2026-10-01-001', 'le numéro est gardé');
    assert.equal(s.doc('crm_affaires', 'a1').montantDevisNature, 'accepte', 'le devis signé compte de nouveau');
    assert.equal(s.doc('crm_affaires', 'a1').montantDevisHt, 100);
    assert.equal(avantRecalcul, 100);
  });

  test('N7 supprimer un brouillon n’appelle jamais le stockage : même branché, aucun fichier n’est touché ; l’empreinte du journal ne dépend plus du document', async () => {
    const { supprimer } = await import('../functions/src/coeur/devis.js');
    const s = await demarrer({ devis: [devisEnregistre('b1')] });
    s.doc('crm_affaires', 'a1').documents.push({ libelle: 'Devis brouillon – Objet – 05-10-2026 10h00.pdf', url: lien('b1') });
    const appels = [];
    const stockage = new Proxy({}, { get: (_, nom) => async () => { appels.push(String(nom)); } });
    const r = await supprimer({ donnees: creerAccesMemoire(s.collections), ctx: { acteur: 'x', jeton: 'x', via: 'mcp', maintenant: MAINTENANT }, devisId: 'b1', stockage, espace: '' });
    assert.equal(r.ok, true);
    assert.deepEqual(appels, []);
    assert.equal(s.doc('devis_devis', 'b1'), undefined);
    assert.ok(s.doc('crm_affaires', 'a1').documents.some((d) => d.url === lien('b1')), 'le document de l’affaire reste');
    assert.equal(s.collections.crm_audit_avant.some((l) => l.collection === 'devis_devis' && l.docId === 'b1'), true, 'la copie « avant » est gardée');
  });
});

describe('N8 journal et restauration des devis : couverture', () => {
  test('N8 lire_audit retrouve les opérations sur un devis (collection devis_devis) ; création, modification et nouvelle version se restaurent', async () => {
    const s = await demarrer({ devis: [finalise('e1', 'envoye')] });
    const nv = ok(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'e1' }));
    const mod = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: nv.id, objet: 'V2' }));
    const audit = ok(await s.appeler('lecteur', 'lire_audit', { docId: nv.id }));
    assert.deepEqual(audit.lignes.map((l) => l.outil).sort(), ['devisNouvelleVersion', 'modifier_devis_brouillon']);
    assert.ok(audit.lignes.every((l) => l.collection === 'devis_devis'));
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: mod.operationId, apercu: false }));
    assert.notEqual(s.doc('devis_devis', nv.id).objet, 'V2', 'la modification est défaite');
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: nv.operationId, apercu: false }));
    assert.equal(s.doc('devis_devis', nv.id), undefined);
  });
});

describe('N9 lire_reglages_devis et journal du bordereau', () => {
  test('N9 le lecteur lit les réglages du module Devis et les familles d’articles ; sans document, ce sont les valeurs par défaut', async () => {
    const s = await demarrer();
    const r = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.equal(r.reglages.marge, 20);
    assert.equal('modeMarge' in r.reglages, false, 'le mode de calcul de la marge n’est jamais montré à l’assistant (30/10/2026)');
    assert.doesNotMatch(JSON.stringify(r), /modeMarge|majoration|marge_vente/);
    assert.equal(r.reglages.regimeTva, 'assujetti');
    assert.ok(r.reglages.dureeValiditeJours > 0);
    assert.ok(Array.isArray(r.familles) && r.familles.length >= 7, 'au moins les sept familles de départ');
    assert.ok(r.familles.every((f) => f.id && f.nom));
    s.collections.devis_parametres.length = 0;
    const defaut = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.equal(typeof defaut.reglages.marge, 'number', 'document absent : valeurs par défaut');
  });

  test('A5 lire_reglages_devis renvoie le texte d’assurance et « Attestation et mentions », jamais les coordonnées bancaires ni le paiement (10/11/2026)', async () => {
    const s = await demarrer();
    Object.assign(s.doc('devis_parametres', 'reglages'), { mentionEmetteur: 'Attestation de TVA réduite', mentionTvaReduite: 'Taux réduit appliqué', entreprise: { nom: 'Atelier', assuranceTexte: 'Décennale chez X', coordonneesBancaires: 'Banque\nIBAN', paiement: { modes: ['Virement'], iban: 'FR76 0000 0000 0000' } } });
    const r = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.equal(r.reglages.mentionEmetteur, 'Attestation de TVA réduite');
    assert.equal(r.reglages.mentionTvaReduite, 'Taux réduit appliqué');
    assert.equal(r.reglages.entreprise.assuranceTexte, 'Décennale chez X');
    assert.equal('coordonneesBancaires' in r.reglages.entreprise, false, 'coordonnées bancaires jamais montrées');
    assert.equal('paiement' in r.reglages.entreprise, false, 'paiement et IBAN jamais montrés');
    assert.equal(JSON.stringify(r).includes('FR76'), false);
    assert.equal(r.reglages.entreprise.nom, 'Atelier');
    // Le PDF et l'écran, eux, lisent toujours la base : le document n'a pas changé.
    assert.equal(s.doc('devis_parametres', 'reglages').entreprise.coordonneesBancaires, 'Banque\nIBAN');
  });

  test('A5 un espace aux quatre anciens champs d’assurance : l’assistant lit le texte reconstruit (assuranceTexte), sans rien écrire', async () => {
    const s = await demarrer();
    Object.assign(s.doc('devis_parametres', 'reglages'), { entreprise: { nom: 'Atelier', assurance: { garantie: 'Décennale', assureur: 'Assureur SA' } } });
    const r = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.equal(r.reglages.entreprise.assuranceTexte, 'Assurance professionnelle : Décennale, souscrite auprès de Assureur SA.');
    assert.equal(s.doc('devis_parametres', 'reglages').entreprise.assuranceTexte, undefined, 'rien n’est écrit en base');
  });

  test('N9 un article créé par l’assistant a sa ligne de journal (devis_articles) et se restaure', async () => {
    const s = await demarrer();
    const a = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Peinture', prixAchat: 12, unite: 'm²', code: 'PEI' }));
    const ligne = s.collections.crm_audit.find((l) => l.docId === a.id);
    assert.equal(ligne.collection, 'devis_articles');
    assert.equal(ligne.outil, 'creer_article');
    const audit = ok(await s.appeler('lecteur', 'lire_audit', { docId: a.id }));
    assert.equal(audit.lignes.length, 1);
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: a.operationId ?? ligne.operationId, apercu: false }));
    assert.equal(s.doc('devis_articles', a.id), undefined);
  });
});

describe('3f nom interne du devis par l’assistant (MCP)', () => {
  test('3f creer / modifier / lister / lire : le nom est enregistré nettoyé, se change, s’efface avec une chaîne vide ; trop long refusé', async () => {
    const s = await demarrer({ devis: [devisEnregistre('f1', { statut: 'en_attente_envoi', numero: 'DEV-2026-10-01-001', totaux: { totalHt: 96, ttc: 115.2, lignes: [], sections: [] } })] });
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', nom: '  Variante   basse ', objet: 'Cuisine', destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 1 }] }));
    assert.equal(s.doc('devis_devis', r.id).nom, 'Variante basse');
    assert.equal(s.doc('devis_devis', r.id).objet, 'Cuisine', 'l’objet (imprimé) reste distinct');
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, nom: 'Été 2027' }));
    assert.deepEqual(m.champsModifies, ['nom']);
    assert.equal(ok(await s.appeler('lecteur', 'lire_devis', { id: r.id })).nom, 'Été 2027');
    assert.equal(ok(await s.appeler('lecteur', 'lister_devis', {})).devis.find((d) => d.id === r.id).nom, 'Été 2027');
    ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, nom: '' }));
    assert.equal(s.doc('devis_devis', r.id).nom, '');
    const trop = await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, nom: 'x'.repeat(81) });
    assert.equal(trop.isError, true, 'un nom de plus de 80 caractères est refusé');
    assert.equal(s.doc('devis_devis', r.id).nom, '', 'rien n’a été écrit');
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'f1', nom: 'x' }), /brouillon/i); // un devis finalisé ne se renomme pas
  });
});

describe('SA devis sans affaire (28/10/2026, finalisation sans affaire le 07/11/2026) : un devis vit et se finalise sans affaire, l’aperçu avertit', () => {
  test('SA1 creer_devis_brouillon sans affaireId : brouillon créé sans affaire ni client ; lister_devis et lire_devis le montrent', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { objet: 'Sans affaire', lignes: [{ articleId: ids.a, quantite: 2 }] }));
    const d = s.doc('devis_devis', r.id);
    assert.equal(d.statut, 'brouillon');
    assert.equal(d.affaireId, null);
    assert.equal(d.organisationId, null);
    assert.equal(r.totalHT, 120);
    assert.equal(ok(await s.appeler('lecteur', 'lister_devis', {})).devis.find((x) => x.id === r.id).affaireId, null);
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: r.id }));
    assert.ok(!lu.erreursFinalisation.some((e) => /affaire/i.test(e)), 'l’affaire n’est plus une erreur de finalisation');
    assert.match(lu.avertissement, /n'a pas d'affaire/, 'Affaires actif (contexte de Jérôme) : avertissement non bloquant');
    refuse(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'inconnue' }), /Affaire/); // une affaire donnée mais inconnue reste refusée
  });

  test('SA2 finaliser_devis sans affaire : aperçu avec code ET avertissement, rien d’écrit ; le code finalise ; avec une affaire, pas d’avertissement ; modifier_devis_brouillon avec affaireId reprend le client', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { organisationId: 'org1', destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 1 }] }));
    avecChantier(s, r.id);
    const avant = JSON.stringify(s.collections.devis_devis);
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id: r.id }));
    assert.ok(apercu.code, 'un code est émis malgré l’absence d’affaire');
    assert.match(apercu.avertissement, /n'a pas d'affaire : il n'apparaîtra dans aucune fiche d'affaire ni dans son montant\. Tu pourras lui choisir une affaire plus tard\. \(le choix de l'affaire se fait pour l'instant sur l'écran du devis, pas encore par l'assistant\) Propose à l'utilisateur de choisir une affaire/);
    assert.equal(JSON.stringify(s.collections.devis_devis), avant, 'l’aperçu n’écrit rien');
    assert.equal(s.collections.devis_compteurs.length, 0, 'aucun numéro consommé');
    const fait = ok(await s.appeler('code', 'finaliser_devis', { id: r.id, codeConfirmation: apercu.code }));
    assert.equal(fait.finalise, true);
    assert.equal(s.doc('devis_devis', r.id).affaireId ?? null, null, 'finalisé sans affaire');
  });

  test('SA2b avec une affaire : l’aperçu ne porte aucun champ avertissement ; modifier_devis_brouillon avec affaireId reprend le client du devis sans client', async () => {
    const s = await demarrer();
    const ids = await articlesDeBase(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { destinataires: EMAIL, lignes: [{ articleId: ids.a, quantite: 1 }] }));
    avecChantier(s, r.id);
    refuse(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, affaireId: 'inconnue' }), /Affaire/);
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, affaireId: 'a1' }));
    assert.ok(m.champsModifies.includes('affaireId'));
    assert.equal(s.doc('devis_devis', r.id).affaireId, 'a1');
    assert.equal(s.doc('devis_devis', r.id).organisationId, 'org1', 'le client de l’affaire est repris puisque le devis n’en avait pas');
    const apercu = ok(await s.appeler('code', 'finaliser_devis', { id: r.id }));
    assert.equal('avertissement' in apercu, false);
    assert.equal('avertissement' in ok(await s.appeler('lecteur', 'lire_devis', { id: r.id })), false);
    assert.equal(ok(await s.appeler('code', 'finaliser_devis', { id: r.id, codeConfirmation: apercu.code })).finalise, true);
  });
});

// ---------------------------------------------------------------- Dictionnaire de vocabulaire, PR 2 (28/10/2026) : rechercher_article_par_phrase et prixVente des lignes
/** Catalogue inventé (marge 20 % en majoration) : prise double 12 €, prise blanche 6 €, tableaux 2 et 4 rangées 180 € et 300 €, interrupteur 4,80 €. */
async function catalogueVocabulaire(s) {
  const creer = async (libelle, prixAchat, extra = {}) => ok(await s.appeler('biblio', 'creer_article', { libelle, prixAchat, unite: 'u', ...extra })).id;
  return {
    double: await creer('Prise double 16 A', 10), blanche: await creer('Prise 16 A blanche', 5), t2: await creer('Tableau électrique 2 rangées', 150),
    t4: await creer('Tableau électrique 4 rangées', 250), inter: await creer('Interrupteur va-et-vient', 4),
  };
}
const regleVocabulaire = (cle, articleId, extra = {}) => ({ id: cle.replaceAll(' ', '_'), expression: cle, cle, articleId, articleLibelle: '', statut: 'active', origine: 'manuelle', confirmations: 0, contradictions: 0, conflit: false, ...extra });
const chercherPhrase = (s, phrase, extra = {}, profil = 'lecteur') => s.appeler(profil, 'rechercher_article_par_phrase', { phrase, ...extra });

describe('V1 rechercher_article_par_phrase : décision, candidats, prix de vente sans prix d’achat', () => {
  test('V1a collection de règles absente puis vide : décisions fondées sur le catalogue seul (utiliser, proposer, demander)', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    assert.equal(s.collections.devis_vocabulaire, undefined, 'départ : la collection n’existe pas');
    for (const vide of [false, true]) {
      if (vide) s.collections.devis_vocabulaire = [];
      const exact = ok(await chercherPhrase(s, 'Interrupteur va-et-vient'));
      assert.equal(exact.decision, 'utiliser');
      assert.equal(exact.question, '');
      assert.equal(exact.candidats[0].articleId, ids.inter);
      assert.equal(exact.candidats[0].prixVenteHT, 4.8);
      assert.equal(exact.candidats[0].pourquoi, 'libelle_exact');
      assert.equal(exact.candidats[0].regleId, null);
      const prop = ok(await chercherPhrase(s, 'le tableau'));
      assert.equal(prop.decision, 'proposer');
      assert.deepEqual(prop.candidats.map((c) => c.articleId).sort(), [ids.t2, ids.t4].sort());
      assert.match(prop.question, /Tableau électrique 2 rangées/);
      assert.match(prop.question, /Tableau électrique 4 rangées/);
      const dem = ok(await chercherPhrase(s, 'gaine annelée'));
      assert.equal(dem.decision, 'demander');
      assert.equal(dem.cle, 'gaine annelee');
      assert.deepEqual(dem.candidats, []);
      assert.match(dem.question, /gaine annelee/);
    }
  });

  test('V1b deux règles posées dans la base : la règle active donne « utiliser » (score 1), la règle à confirmer reste une question ; quantité et prix extraits', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const sans = ok(await chercherPhrase(s, '3 prises doubles'));
    assert.equal(sans.decision, 'proposer', 'sans règle : une question');
    assert.equal(sans.quantite, 3);
    s.collections.devis_vocabulaire = [regleVocabulaire('prise double', ids.double), regleVocabulaire('tableau', ids.t2, { statut: 'a_confirmer' })];
    const r = ok(await chercherPhrase(s, '3 prises doubles'));
    assert.equal(r.decision, 'utiliser');
    assert.equal(r.quantite, 3);
    assert.equal(r.cle, 'prise double');
    assert.equal(r.candidats[0].articleId, ids.double);
    assert.equal(r.candidats[0].score, 1);
    assert.equal(r.candidats[0].pourquoi, 'regle_active');
    assert.equal(r.candidats[0].regleId, 'prise_double');
    const prix = ok(await chercherPhrase(s, '3 prises doubles à 25 €'));
    assert.equal(prix.prixVente, 25);
    assert.equal(prix.quantite, 3);
    assert.equal(prix.prixIncertain, false);
    assert.equal(prix.decision, 'utiliser');
    const aConfirmer = ok(await chercherPhrase(s, 'le tableau'));
    assert.equal(aConfirmer.decision, 'proposer', 'une règle à confirmer n’autorise pas à se passer de question');
    assert.equal(aConfirmer.candidats[0].pourquoi, 'regle_a_confirmer');
    const incertain = ok(await chercherPhrase(s, 'prise double 2'));
    assert.ok(incertain.decision !== 'utiliser' || !incertain.quantiteIncertaine, 'un nombre de fin deviné ne donne jamais « utiliser »');
  });

  test('V1c un nombre de fin deviné est signalé et cité dans la question', async () => {
    const s = await demarrer();
    await catalogueVocabulaire(s);
    const r = ok(await chercherPhrase(s, 'interrupteur va-et-vient 4'));
    assert.equal(r.quantiteIncertaine, true);
    assert.equal(r.quantite, 4);
    assert.equal(r.decision, 'proposer');
    assert.match(r.question, /4/);
  });

  test('V1d le prix de vente sort, jamais le prix d’achat ni la marge (même pour un ouvrage et avec une marge propre à l’article)', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    ok(await s.appeler('biblio', 'creer_article', { libelle: 'Forfait pose prise', prixAchat: 100, unite: 'forfait', marge: 0 }));
    ok(await s.appeler('biblio', 'creer_article', { libelle: 'Ouvrage prise complète', unite: 'u', type: 'ouvrage', composants: [{ articleId: ids.double, quantite: 2 }] }));
    for (const phrase of ['prise', 'forfait pose prise', 'ouvrage prise complète', 'tableau']) {
      const r = ok(await chercherPhrase(s, phrase));
      const brut = JSON.stringify(r);
      assert.doesNotMatch(brut, /prixAchat|marge|deboursSec|debours/i, `${phrase} : aucun prix d’achat ni marge dans la sortie`);
      for (const c of r.candidats) assert.deepEqual(Object.keys(c).filter((k) => k !== 'typeAffiche').sort(), ['articleId', 'libelle', 'pourquoi', 'prixVenteHT', 'regleId', 'score', 'unite']); // typeAffiche : le mot du métier d'un ouvrage (V3)
    }
    assert.equal(ok(await chercherPhrase(s, 'forfait pose prise')).candidats[0].prixVenteHT, 100, 'marge propre 0 : prix de vente = 100');
    assert.equal(ok(await chercherPhrase(s, 'ouvrage prise complète')).candidats[0].prixVenteHT, 24, '2 × 12 € (composants à marge de l’espace)');
  });

  test('V1e limite : 3 candidats par défaut, 1 à 5, tronqués APRÈS la décision (elle ne change pas), jamais sous les articles cités par la question ; 0, 6 et une phrase de 301 caractères sont refusés', async () => {
    const s = await demarrer();
    // Libellés qui ne se séparent pas par un mot (« 1a » mêle chiffre et lettre) : pas de question de précision, la limite s'applique (voir K22b pour le cas des 5 articles proches).
    for (let i = 1; i <= 5; i += 1) ok(await s.appeler('biblio', 'creer_article', { libelle: `Câble gris ${i}a`, prixAchat: i, unite: 'm' }));
    const defaut = ok(await chercherPhrase(s, 'câble'));
    assert.equal(defaut.candidats.length, 3);
    assert.equal(defaut.decision, 'proposer');
    const un = ok(await chercherPhrase(s, 'câble', { limite: 1 }));
    assert.equal(un.candidats.length, 3, 'la question cite 3 articles : ils sont tous rendus malgré limite 1');
    for (const c of un.candidats) assert.ok(un.question.includes(c.libelle), `${c.libelle} cité par la question`);
    assert.equal(un.decision, defaut.decision);
    assert.equal(un.question, defaut.question);
    assert.equal(ok(await chercherPhrase(s, 'câble', { limite: 3 })).candidats.length, 3);
    assert.equal(ok(await chercherPhrase(s, 'câble', { limite: 5 })).candidats.length, 5, 'au-delà des articles cités, limite tronque');
    refuse(await chercherPhrase(s, 'câble', { limite: 0 }));
    refuse(await chercherPhrase(s, 'câble', { limite: 6 }));
    refuse(await chercherPhrase(s, 'x'.repeat(301)));
    refuse(await chercherPhrase(s, ''));
    ok(await chercherPhrase(s, 'x'.repeat(300)));
  });

  test('V1f un article désactivé n’est jamais proposé, même visé par une règle ; la lecture n’écrit rien (ni base ni audit) ; les trois profils lisent', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    ok(await s.appeler('biblio', 'desactiver_article', { id: ids.double }));
    s.collections.devis_vocabulaire = [regleVocabulaire('prise double', ids.double)];
    const avant = JSON.stringify([s.collections.crm_audit, s.collections.devis_articles, s.collections.devis_vocabulaire]);
    for (const profil of ['lecteur', 'biblio', 'code']) {
      const r = ok(await chercherPhrase(s, 'prise double', {}, profil));
      assert.ok(!r.candidats.some((c) => c.articleId === ids.double), `${profil} : article désactivé absent`);
    }
    assert.equal(JSON.stringify([s.collections.crm_audit, s.collections.devis_articles, s.collections.devis_vocabulaire]), avant, 'aucune écriture');
  });
});

describe('V2 prixVente d’une ligne de brouillon : la marge s’ajuste, le prix d’achat ne bouge pas', () => {
  test('V2a création : 10 € d’achat vendus 25 € (marge 150 %), le prix d’achat reste 10 ; sans prixVente rien ne change', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.double, quantite: 3, prixVente: 25 }, { articleId: ids.blanche, quantite: 2 }] }));
    assert.equal(r.totalHT, 87, '3 × 25 + 2 × 6');
    const d = ok(await s.appeler('lecteur', 'lire_devis', { id: r.id }));
    const [l1, l2] = d.sections[0].lignes;
    assert.equal(l1.prixAchat, 10, 'le prix d’achat d’un article qui en a un n’est pas modifié');
    assert.equal(l1.prixVenteUnitaire, 25);
    assert.equal(l1.marge, 150);
    assert.equal(l2.prixVenteUnitaire, 6, 'sans prixVente : marge de l’espace, comme avant');
    assert.equal(l2.prixAchat, 5);
    assert.equal(s.doc('devis_articles', ids.double).prixAchat, 10, 'l’article du bordereau est intact');
  });

  test('V2b modification : remplacer, sections et ajouterLignes acceptent prixVente ; un ouvrage garde son débours', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const ouvrage = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Ouvrage prise complète', unite: 'u', type: 'ouvrage', composants: [{ articleId: ids.double, quantite: 2 }] }));
    const r = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.blanche, quantite: 1 }] }));
    const m1 = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, ajouterLignes: [{ articleId: ids.double, quantite: 2, prixVente: 20 }] }));
    assert.equal(m1.totalHT, 46, '6 + 2 × 20');
    const m2 = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: r.id, sections: [{ titre: 'Prises', lignes: [{ articleId: ouvrage.id, quantite: 1, prixVente: 30 }] }] }));
    assert.equal(m2.totalHT, 30);
    const d = ok(await s.appeler('lecteur', 'lire_devis', { id: r.id }));
    assert.equal(d.sections[0].lignes[0].prixAchat, 20, 'ouvrage : débours sec des composants, inchangé (2 × 10)');
    assert.equal(d.sections[0].lignes[0].prixVenteUnitaire, 30);
  });

  test('V2c refus clairs, sans écriture : prix invalide, article texte, article sans prix d’achat, prix impossible en marge sur le prix de vente', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const texte = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Note de chantier', prixAchat: 0, unite: '', type: 'texte' }));
    const gratuit = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Article sans coût', prixAchat: 0, unite: 'u' }));
    const essai = (ligne, extra = {}) => s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [ligne], ...extra });
    refuse(await essai({ articleId: ids.double, quantite: 1, prixVente: -1 }));
    refuse(await essai({ articleId: ids.double, quantite: 1, prixVente: 12.345 }), /2 décimales/);
    refuse(await essai({ articleId: texte.id, prixVente: 10 }), /texte/);
    refuse(await essai({ articleId: gratuit.id, quantite: 1, prixVente: 10 }), /prix d'achat/);
    const ok0 = ok(await essai({ articleId: ids.double, quantite: 1, prixVente: 0 }));
    assert.equal(ok0.totalHT, 0, 'en calcul artisan, 0 € est un prix possible (marge -100 %)');
  });

  test('V2e lire_devis et la création ne disent jamais le mode de calcul ; un brouillon créé suit le mode des réglages sans qu’on le donne', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    s.doc('devis_parametres', 'reglages').modeMarge = 'marge_vente';
    const cree = ok(await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.double, quantite: 1 }], modeMarge: 'majoration' }));
    assert.equal(s.doc('devis_devis', cree.id).modeMarge, 'marge_vente', 'le mode des réglages s’applique ; un modeMarge donné par l’assistant est ignoré');
    const lu = ok(await s.appeler('biblio', 'lire_devis', { id: cree.id }));
    assert.doesNotMatch(JSON.stringify(lu), /modeMarge|majoration|marge_vente/);
    assert.doesNotMatch(JSON.stringify(cree), /modeMarge|majoration|marge_vente/);
  });

  test('V2f lire_devis : ni le mode de calcul, ni « HT » seul dans les erreurs de finalisation et les mentions ; lire_audit ne montre pas modeMarge', async () => {
    const d = devisEnregistre('dv-voix', { modeMarge: 'marge_vente', marge: 10, remise: { type: 'montant', valeur: 5000 },
      sections: [{ id: 's1', titre: '', lignes: [{ id: 'l1', libelle: 'Peinture', unite: 'm²', quantite: 1, prixAchat: 8, marge: 100 }] }] });
    const s = await demarrer({ devis: [d] });
    const lu = ok(await s.appeler('lecteur', 'lire_devis', { id: 'dv-voix' }));
    const texte = JSON.stringify(lu.erreursFinalisation);
    assert.doesNotMatch(texte, /comptable|artisan|majoration|marge_vente/i);
    assert.doesNotMatch(texte, /\bHT\b/, 'la remise dépasse le total : le message dit « hors taxes »');
    assert.match(texte, /hors taxes/);
    assert.match(texte, /Cette marge est impossible/);
    assert.doesNotMatch(JSON.stringify(lu), /modeMarge/);
    const modif = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: 'dv-voix', objet: 'Autre objet' }));
    assert.doesNotMatch(JSON.stringify(modif), /modeMarge|marge_vente/);
    const audit = ok(await s.appeler('lecteur', 'lire_audit', { docId: 'dv-voix' }));
    assert.doesNotMatch(JSON.stringify(audit), /modeMarge/);
  });

  test('V2d en calcul comptable (réglages), un prix de vente de 0 € est impossible : refus sans écriture, sans dire le mode à l’assistant', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    s.doc('devis_parametres', 'reglages').modeMarge = 'marge_vente';
    const avant = JSON.stringify(s.collections.devis_devis);
    const r = await s.appeler('biblio', 'creer_devis_brouillon', { affaireId: 'a1', destinataires: EMAIL, lignes: [{ articleId: ids.double, quantite: 1, prixVente: 0 }] });
    refuse(r, /impossible/);
    assert.doesNotMatch(JSON.stringify(r), /comptable|artisan|majoration|marge_vente|mode/i);
    assert.equal(JSON.stringify(s.collections.devis_devis), avant, 'aucun brouillon créé');
  });
});

// ---------------------------------------------------------------- Dictionnaire de vocabulaire, PR 3 (28/10/2026) : enregistrer_reponse_vocabulaire (apprentissage)
const JOUR_MS = 86_400_000;
const repondre = (s, phrase, reponse, articleId, profil = 'biblio') => s.appeler(profil, 'enregistrer_reponse_vocabulaire', { phrase, reponse, ...(articleId ? { articleId } : {}) });
const lignesVocabulaire = (s) => (s.collections.crm_audit ?? []).filter((l) => l.outil === 'enregistrer_reponse_vocabulaire');

describe('V3 enregistrer_reponse_vocabulaire : l’apprentissage, sans code (la phrase est recalculée)', () => {
  test('V3a un « confirme » crée une règle à confirmer ; le même jour une 2e fois ne change rien ; un autre jour elle devient active et sert sans question', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    assert.equal(ok(await chercherPhrase(s, 'le tableau')).decision, 'proposer');
    const a = ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    assert.equal(a.regleId, 'tableau');
    assert.equal(a.statut, 'a_confirmer');
    assert.equal(a.confirmations, 1);
    const regle = s.doc('devis_vocabulaire', 'tableau');
    assert.equal(regle.articleId, ids.t2);
    assert.equal(regle.origine, 'apprise_question');
    assert.equal(regle.cle, 'tableau');
    assert.deepEqual(regle.exemples, ['le tableau']);
    assert.equal(regle.derniereConfirmationLe, '2026-10-05');
    assert.equal(regle.via, 'mcp');
    assert.ok(regle.creeLe && regle.creePar);
    assert.equal(ok(await chercherPhrase(s, 'le tableau')).decision, 'proposer', 'une règle à confirmer ne sert pas seule');
    // Le même jour : rien (règle inchangée, pas de nouvelle ligne de journal).
    const lignesAvant = lignesVocabulaire(s).length;
    const copie = JSON.stringify(regle);
    const b = ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    assert.equal(b.rien, true);
    assert.equal(JSON.stringify(s.doc('devis_vocabulaire', 'tableau')), copie);
    assert.equal(lignesVocabulaire(s).length, lignesAvant);
    // Un autre jour : deuxième confirmation, la règle devient active.
    s.horloge.t += JOUR_MS;
    const c = ok(await repondre(s, 'un tableau', 'confirme', ids.t2));
    assert.equal(c.statut, 'active');
    assert.equal(c.confirmations, 2);
    assert.deepEqual(s.doc('devis_vocabulaire', 'tableau').exemples, ['le tableau', 'un tableau']);
    const suite = ok(await chercherPhrase(s, 'le tableau'));
    assert.equal(suite.decision, 'utiliser');
    assert.equal(suite.candidats[0].articleId, ids.t2);
    assert.doesNotMatch(JSON.stringify([a, b, c]), /prixAchat|marge/i);
  });

  test('V3b « autre » : sans règle, crée une règle corrective à confirmer ; sur une règle active, la contredit sans la modifier (suggestion à la 2e) ; refusé quand aucune question n’a dû être posée', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    assert.equal(ok(await chercherPhrase(s, 'gaine annelée')).decision, 'demander');
    const a = ok(await repondre(s, 'gaine annelée', 'autre', ids.inter));
    assert.equal(a.statut, 'a_confirmer');
    assert.equal(s.doc('devis_vocabulaire', 'gaine_annelee').origine, 'apprise_correction');
    // Règle active + nombre de fin deviné (« tableau 7 ») : la décision reste une question, l'utilisateur choisit un article hors liste.
    s.collections.devis_vocabulaire.push(regleVocabulaire('tableau', ids.t2));
    const q = ok(await chercherPhrase(s, 'tableau 7'));
    assert.equal(q.decision, 'proposer');
    assert.equal(q.quantiteIncertaine, true);
    const b = ok(await repondre(s, 'tableau 7', 'autre', ids.inter));
    assert.equal(b.conflit, false, 'le serveur n’écrit plus jamais conflit: true');
    assert.equal(b.contradictions, 1);
    const ancienne = s.doc('devis_vocabulaire', 'tableau');
    assert.equal(ancienne.conflit, false);
    assert.equal('suggestion' in ancienne, false, '1re contradiction : seulement les compteurs');
    assert.equal(ancienne.articleId, ids.t2, 'la règle garde son article : la revue tranche');
    // « utiliser » : aucune question n'a été posée, « autre » est refusé.
    refuse(await repondre(s, 'Interrupteur va-et-vient', 'autre', ids.t2), /Aucune question/);
    // Un article qui faisait partie des propositions est un « confirme », pas un « autre ».
    refuse(await repondre(s, 'une prise', 'autre', ids.blanche), /utiliser la réponse « confirme »/);
  });

  test('V3c « aucun » n’écrit rien (ni règle ni ligne de journal)', async () => {
    const s = await demarrer();
    await catalogueVocabulaire(s);
    const avant = JSON.stringify([s.collections.devis_vocabulaire, s.collections.crm_audit, s.collections.crm_audit_avant]);
    const r = ok(await repondre(s, 'gaine annelée', 'aucun'));
    assert.equal(r.rien, true);
    assert.equal(JSON.stringify([s.collections.devis_vocabulaire, s.collections.crm_audit, s.collections.crm_audit_avant]), avant);
  });

  test('V3d refus : article hors des candidats (anti-empoisonnement), articleId absent, article inconnu ou désactivé, phrase sans mot, lecteur', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const avant = JSON.stringify(s.collections.devis_vocabulaire ?? []);
    refuse(await repondre(s, 'gaine annelée', 'confirme', ids.t2), /n’aurait pas été proposé/);
    refuse(await repondre(s, 'le tableau', 'confirme', ids.inter), /n’aurait pas été proposé/);
    refuse(await repondre(s, 'le tableau', 'confirme'), /articleId est obligatoire/);
    refuse(await repondre(s, 'gaine annelée', 'autre'), /articleId est obligatoire/);
    refuse(await repondre(s, 'le tableau', 'confirme', 'inconnu'), /introuvable/i);
    ok(await s.appeler('biblio', 'desactiver_article', { id: ids.inter }));
    refuse(await repondre(s, 'gaine annelée', 'autre', ids.inter), /désactivé/);
    refuse(await repondre(s, 'le', 'confirme', ids.t2), /Aucun mot à retenir/);
    refuse(await repondre(s, 'le tableau', 'confirme', ids.t2, 'lecteur'));
    assert.equal(JSON.stringify(s.collections.devis_vocabulaire ?? []), avant, 'aucune règle écrite par un refus');
  });

  test('V3e un mot trop général (3 lettres ou moins) ne devient jamais actif seul, même confirmé deux jours de suite', async () => {
    const s = await demarrer();
    const vis = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Vis inox 4x40', prixAchat: 1, unite: 'u' })).id;
    assert.equal(ok(await repondre(s, 'des vis', 'confirme', vis)).statut, 'a_confirmer');
    s.horloge.t += JOUR_MS;
    const r = ok(await repondre(s, 'les vis', 'confirme', vis));
    assert.equal(r.confirmations, 2);
    assert.equal(r.statut, 'a_confirmer', 'clé trop générale : la revue seule peut l’activer');
  });

  test('V3f une confirmation vers un autre article contredit la règle (conflit si elle était active), jamais deux règles pour un mot', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    s.horloge.t += JOUR_MS;
    const r = ok(await repondre(s, 'le tableau', 'confirme', ids.t4));
    assert.equal(r.contradictions, 1);
    assert.equal(r.conflit, false, 'elle était à confirmer, pas active');
    assert.equal(r.statut, 'a_confirmer');
    assert.equal(s.collections.devis_vocabulaire.length, 1);
    assert.equal(s.doc('devis_vocabulaire', 'tableau').articleId, ids.t2);
    s.horloge.t += JOUR_MS;
    s.doc('devis_vocabulaire', 'tableau').statut = 'active'; // la revue l'a activée
    const c = ok(await repondre(s, 'le tableau', 'confirme', ids.t4));
    assert.equal(c.conflit, false, 'un mot actif n’est plus mis en conflit : il reçoit une suggestion à la 2e contradiction');
    assert.equal(c.contradictions, 2);
    assert.equal(s.doc('devis_vocabulaire', 'tableau').suggestion.articleId, ids.t4);
  });

  test('V3g exemples : 5 au plus, sans doublon, 200 caractères au plus', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const phrases = ['le tableau', 'un tableau', 'mon tableau', 'ce tableau', 'les tableaux', 'tableau svp', 'tableau merci'];
    for (const p of phrases) {
      ok(await repondre(s, p, 'confirme', ids.t2));
      s.horloge.t += JOUR_MS;
    }
    const exemples = s.doc('devis_vocabulaire', 'tableau').exemples;
    assert.deepEqual(exemples, phrases.slice(-5));
    // Une phrase de 300 caractères (« merci » est un mot vide : la clé reste « tableau ») est tronquée à 200.
    const longue = `tableau ${'merci '.repeat(48)}`.trim();
    ok(await repondre(s, longue, 'confirme', ids.t2));
    const apres = s.doc('devis_vocabulaire', 'tableau').exemples;
    assert.ok(apres.length <= 5 && apres.every((e) => e.length <= 200));
    assert.equal(apres.at(-1).length, 200);
  });

  test('V3h plafonds : 300 règles à confirmer = création refusée ; 500 actives = activation refusée sans réécrire la règle', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const remplir = (n, statut) => Array.from({ length: n }, (_, i) => regleVocabulaire(`mot ${statut} ${i}`, ids.inter, { statut }));
    s.collections.devis_vocabulaire = remplir(300, 'a_confirmer');
    refuse(await repondre(s, 'le tableau', 'confirme', ids.t2), /Dictionnaire plein/);
    assert.equal(s.collections.devis_vocabulaire.length, 300);
    s.collections.devis_vocabulaire = [...remplir(500, 'active'), regleVocabulaire('tableau', ids.t2, { statut: 'a_confirmer', confirmations: 1, derniereConfirmationLe: '2026-10-04' })];
    const avant = JSON.stringify(s.doc('devis_vocabulaire', 'tableau'));
    refuse(await repondre(s, 'le tableau', 'confirme', ids.t2), /Dictionnaire plein/);
    assert.equal(JSON.stringify(s.doc('devis_vocabulaire', 'tableau')), avant, 'la règle n’est pas réécrite');
  });

  test('V3i le journal garde la trace (canal mcp, copie avant) et restaurer_depuis_audit défait la règle', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    const r = ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    const ligne = lignesVocabulaire(s)[0];
    assert.equal(ligne.operationId, r.operationId);
    assert.equal(ligne.collection, 'devis_vocabulaire');
    assert.equal(ligne.docId, 'tableau');
    assert.equal(ligne.via, 'mcp');
    assert.equal(ligne.acteur, 'hermes-bibliothecaire');
    assert.ok(s.collections.crm_audit_avant.length > 0, 'copie avant/après gardée');
    // Deuxième jour : la règle devient active ; restaurer cette opération la remet à confirmer.
    s.horloge.t += JOUR_MS;
    const b = ok(await repondre(s, 'un tableau', 'confirme', ids.t2));
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: b.operationId, apercu: false }));
    assert.equal(s.doc('devis_vocabulaire', 'tableau').statut, 'a_confirmer');
    assert.equal(s.doc('devis_vocabulaire', 'tableau').confirmations, 1);
    // Restaurer la création supprime la règle.
    ok(await s.appeler('code', 'restaurer_depuis_audit', { operationId: r.operationId, apercu: false, forcer: true }));
    assert.equal(s.doc('devis_vocabulaire', 'tableau'), undefined);
  });

  test('V3j règle active vers un article désactivé : une confirmation vers un autre article la réoriente, repart à confirmer (1 confirmation, 0 contradiction, pas de conflit)', async () => {
    const s = await demarrer();
    const ids = await catalogueVocabulaire(s);
    s.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids.t4, { confirmations: 3 })];
    ok(await s.appeler('biblio', 'desactiver_article', { id: ids.t4 }));
    const r = ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    assert.equal(r.statut, 'a_confirmer');
    assert.equal(r.confirmations, 1);
    assert.equal(r.contradictions, 0);
    assert.equal(r.conflit, false);
    const regle = s.doc('devis_vocabulaire', 'tableau');
    assert.equal(regle.articleId, ids.t2);
    assert.equal(s.collections.devis_vocabulaire.length, 1);
    const ligne = lignesVocabulaire(s)[0];
    assert.equal(ligne.action, 'modifier');
  });
});

describe('R1 R2 validation humaine : un mot validé n’est jamais modifié par l’apprentissage', () => {
  const lieu = async (s) => { const ids = await catalogueVocabulaire(s); return ids; };
  test('R1 « autre » sur un mot actif (validé par un humain, par les réponses, ou sans champ) : 1re = compteurs seuls, 2e = suggestion écrite dans le document', async () => {
    for (const validation of [{ validePar: 'humain', valideLe: '2026-09-01' }, { validePar: 'reponses', valideLe: '2026-09-01' }, {}]) {
      const s = await demarrer();
      const ids = await lieu(s);
      s.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids.t2, { articleLibelle: 'Tableau électrique 2 rangées', ...validation })];
      assert.equal(ok(await chercherPhrase(s, 'tableau')).decision, 'utiliser');
      const un = ok(await repondre(s, 'tableau', 'autre', ids.inter));
      assert.deepEqual([un.statut, un.conflit, un.contradictions], ['active', false, 1]);
      assert.equal(s.doc('devis_vocabulaire', 'tableau').suggestion, undefined);
      ok(await repondre(s, 'tableau', 'autre', ids.inter));
      const doc = s.doc('devis_vocabulaire', 'tableau');
      assert.deepEqual([doc.articleId, doc.statut, doc.conflit, doc.contradictions], [ids.t2, 'active', false, 2]);
      assert.equal(doc.suggestion.articleId, ids.inter);
      assert.equal(doc.suggestion.articleLibelle, 'Interrupteur va-et-vient');
      assert.equal(doc.suggestion.contradictions, 2);
      assert.match(doc.suggestion.le, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(['humain', 'reponses', undefined].includes(doc.validePar));
      assert.equal(doc.valideLe, validation.valideLe);
    }
  });
  test('R2 suggestion en attente : rechercher_article_par_phrase propose les deux articles (0,50) ; traitée ou malformée : le mot est utilisé comme avant', async () => {
    const s = await demarrer();
    const ids = await lieu(s);
    const base = regleVocabulaire('tableau', ids.t2);
    const suggestion = { articleId: ids.inter, articleLibelle: 'Interrupteur va-et-vient', contradictions: 2, le: '2026-10-30' };
    s.collections.devis_vocabulaire = [{ ...base, suggestion }];
    const q = ok(await chercherPhrase(s, 'tableau'));
    assert.equal(q.decision, 'proposer');
    const deux = q.candidats.filter((c) => [ids.inter, ids.t2].includes(c.articleId));
    assert.equal(deux.length, 2);
    const suggere = deux.find((c) => c.articleId === ids.inter);
    assert.deepEqual([suggere.pourquoi, suggere.score], ['suggestion_en_attente', 0.5]);
    s.collections.devis_vocabulaire = [{ ...base, suggestion, suggestionTraiteeLe: '2026-10-30' }];
    assert.equal(ok(await chercherPhrase(s, 'tableau')).decision, 'utiliser');
    for (const mauvaise of [null, 'x', { articleId: ids.inter }]) {
      s.collections.devis_vocabulaire = [{ ...base, suggestion: mauvaise }];
      assert.equal(ok(await chercherPhrase(s, 'tableau')).decision, 'utiliser');
    }
  });
  test('R1 la suggestion s’efface (null) après 3 confirmations de l’article d’origine à 3 jours différents', async () => {
    const s = await demarrer();
    const ids = await lieu(s);
    s.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids.t2, { suggestion: { articleId: ids.inter, articleLibelle: 'Interrupteur va-et-vient', contradictions: 2, le: '2026-10-01' } })];
    for (let i = 1; i <= 3; i += 1) {
      s.horloge.t += JOUR_MS;
      ok(await repondre(s, 'tableau', 'confirme', ids.t2));
      const sg = s.doc('devis_vocabulaire', 'tableau').suggestion;
      if (i < 3) assert.equal(sg.confirmationsDepuis, i); else assert.equal(sg, null);
    }
  });
  test('R1 mot validé par un humain dont l’article est désactivé : il reste intact et reçoit tout de suite une suggestion ; sans validePar il est réorienté comme avant', async () => {
    const s = await demarrer();
    const ids = await lieu(s);
    s.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids.t4, { validePar: 'humain', valideLe: '2026-09-01' })];
    ok(await s.appeler('biblio', 'desactiver_article', { id: ids.t4 }));
    ok(await repondre(s, 'le tableau', 'confirme', ids.t2));
    const doc = s.doc('devis_vocabulaire', 'tableau');
    assert.deepEqual([doc.articleId, doc.statut, doc.confirmations, doc.validePar], [ids.t4, 'active', 0, 'humain']);
    assert.equal(doc.suggestion.articleId, ids.t2);
    const s2 = await demarrer();
    const ids2 = await lieu(s2);
    s2.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids2.t4, { validePar: 'reponses' })];
    ok(await s2.appeler('biblio', 'desactiver_article', { id: ids2.t4 }));
    ok(await repondre(s2, 'le tableau', 'confirme', ids2.t2));
    assert.deepEqual([s2.doc('devis_vocabulaire', 'tableau').articleId, s2.doc('devis_vocabulaire', 'tableau').statut], [ids2.t2, 'a_confirmer']);
  });
  test('R1 « autre » sur un mot actif est accepté même quand l’article choisi figurait parmi les candidats (aucune question posée)', async () => {
    const s = await demarrer();
    const ids = await lieu(s);
    s.collections.devis_vocabulaire = [regleVocabulaire('tableau', ids.t2)];
    assert.equal(ok(await chercherPhrase(s, 'tableau')).decision, 'utiliser');
    const r = ok(await repondre(s, 'tableau', 'autre', ids.t4));
    assert.equal(r.contradictions, 1);
    assert.equal(s.doc('devis_vocabulaire', 'tableau').articleId, ids.t2);
  });
  test('R1 l’activation par 2 confirmations pose valideLe, validePar « reponses » et revoirLe dans le document écrit', async () => {
    const s = await demarrer();
    const ids = await lieu(s);
    ok(await repondre(s, 'un tableau', 'confirme', ids.t2));
    s.horloge.t += JOUR_MS;
    ok(await repondre(s, 'un tableau', 'confirme', ids.t2));
    const doc = s.doc('devis_vocabulaire', 'tableau');
    assert.equal(doc.statut, 'active');
    assert.equal(doc.validePar, 'reponses');
    assert.match(doc.valideLe, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(doc.revoirLe, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(doc.revoirLe > doc.valideLe);
  });
});

// ---------------------------------------------------------------- Devis fluide, PR A1 : numéros partout et récapitulatif court (libellés inventés)
const devisAvecSections = () => devisEnregistre('n1', {
  sections: [
    { id: 'sA', titre: 'Cuisine', lignes: [{ id: 'lA1', libelle: 'Prise double', unite: 'u', quantite: 3, prixAchat: 8 }, { id: 'sautA', type: 'saut' }, { id: 'lA2', libelle: 'Plan de travail', unite: 'ml', quantite: 3.5, prixAchat: 40 }] },
    { id: 'sB', titre: 'Salle de bain', lignes: [{ id: 'lB1', libelle: 'Carrelage mural', unite: 'm²', quantite: 10, prixAchat: 20 }] },
  ],
});

describe('N1 lire_devis : numero et id de chaque section et ligne, calculés', () => {
  test('N1 la vue complète donne numero + id partout ; le numéro du devis reste le numéro du devis', async () => {
    const s = await demarrer({ devis: [devisAvecSections()] });
    const d = ok(await s.appeler('lecteur', 'lire_devis', { id: 'n1' }));
    assert.equal(d.numero, null, 'le numéro du devis (DEV-…) ne change pas de sens');
    assert.deepEqual(d.sections.map((x) => [x.numero, x.id]), [['1', 'sA'], ['2', 'sB']]);
    assert.deepEqual(d.sections[0].lignes.map((l) => [l.numero, l.id]), [['1.1', 'lA1'], [undefined, 'sautA'], ['1.2', 'lA2']], 'un saut de page n’a pas de numéro');
    assert.equal(d.sections[1].lignes[0].numero, '2.1');
    assert.equal(s.doc('devis_devis', 'n1').sections[0].numero, undefined, 'le numéro n’est jamais stocké');
  });
  test('N1 la réponse de creer_devis_brouillon, modifier_devis_brouillon et nouvelle_version_devis donne la structure courte dans une nouvelle clé `sections`', async () => {
    const s = await demarrer({ devis: [finalise('f1', 'envoye')] });
    const ids = await articlesDeBase(s);
    const c = ok(await s.appeler('biblio', 'creer_devis_brouillon', { sections: [{ titre: 'Sol', lignes: [{ articleId: ids.a, quantite: 10 }, { reference: 'pli', quantite: 5 }] }, { titre: 'Pose', lignes: [{ reference: 'pose-1', quantite: 1 }] }] }));
    assert.equal(c.numero, null);
    assert.equal(c.lignes, 3, 'le compteur de lignes reste un nombre');
    assert.deepEqual(c.sections.map((x) => [x.numero, x.titre]), [['1', 'Sol'], ['2', 'Pose']]);
    assert.deepEqual(c.sections[0].lignes.map((l) => [l.numero, l.intitule, l.quantite]), [['1.1', 'Carrelage', '10 m²'], ['1.2', 'Plinthe', '5 ml']]);
    assert.ok(c.sections[0].lignes.every((l) => l.id), 'chaque ligne porte son identifiant');
    assert.doesNotMatch(JSON.stringify(c.sections), /prixAchat|marge/i);
    const m = ok(await s.appeler('biblio', 'modifier_devis_brouillon', { id: c.id, ajouterLignes: [{ reference: 'pli', quantite: 2 }] }));
    assert.ok(Array.isArray(m.champsModifies));
    assert.deepEqual(m.sections.at(-1).lignes.map((l) => l.numero), ['2.1', '2.2']);
    const v = ok(await s.appeler('biblio', 'nouvelle_version_devis', { id: 'f1' }));
    assert.match(v.numero, /^DEV-/);
    assert.deepEqual(v.sections.map((x) => x.numero), ['1']);
  });
});

describe('N2 lire_devis format recapitulatif : numéro, intitulé, quantité, jamais de prix d’achat ni de marge', () => {
  test('N2 la structure courte et la phrase des totaux avec « hors taxes » en toutes lettres ; clés techniques inchangées', async () => {
    const s = await demarrer({ devis: [devisAvecSections()] });
    const r = ok(await s.appeler('lecteur', 'lire_devis', { id: 'n1', format: 'recapitulatif' }));
    assert.deepEqual(r.sections.map((x) => [x.numero, x.titre]), [['1', 'Cuisine'], ['2', 'Salle de bain']]);
    assert.deepEqual(r.sections[0].lignes.map((l) => [l.numero, l.intitule, l.quantite]), [['1.1', 'Prise double', '3 u'], ['1.2', 'Plan de travail', '3,5 ml']]);
    assert.doesNotMatch(JSON.stringify(r), /prixAchat|marge|coefficient|prixVenteUnitaire/i);
    const complet = ok(await s.appeler('lecteur', 'lire_devis', { id: 'n1' }));
    assert.equal(r.totalHT, complet.totaux.totalHT);
    assert.equal(r.totalTTC, complet.totaux.totalTTC);
    assert.match(r.phraseTotaux, /^Total hors taxes : [\d ]+,\d\d €\. Total TTC : [\d ]+,\d\d €\.$/);
    assert.doesNotMatch(r.phraseTotaux, /\bHT\b/);
  });
  test('N2 avecPrix ajoute seulement le prix de vente unitaire et le total hors taxes de la ligne', async () => {
    const s = await demarrer({ devis: [devisAvecSections()] });
    const r = ok(await s.appeler('lecteur', 'lire_devis', { id: 'n1', format: 'recapitulatif', avecPrix: true }));
    const l = r.sections[0].lignes[0];
    assert.deepEqual(Object.keys(l).sort(), ['id', 'intitule', 'numero', 'prixVenteUnitaire', 'quantite', 'totalHT']);
    assert.equal(l.prixVenteUnitaire, 9.6);
    assert.equal(l.totalHT, 28.8);
    assert.doesNotMatch(JSON.stringify(r), /prixAchat|marge|coefficient|modeMarge/i);
  });
  test('N2 cas vide : un devis sans ligne le dit, total à 0,00 € ; cas d’erreur : devis inconnu', async () => {
    const s = await demarrer({ devis: [devisEnregistre('vide', { sections: [] })] });
    const r = ok(await s.appeler('lecteur', 'lire_devis', { id: 'vide', format: 'recapitulatif' }));
    assert.equal(r.message, "Ce devis n'a encore aucune ligne.");
    assert.deepEqual(r.sections, []);
    assert.match(r.phraseTotaux, /Total hors taxes : 0,00 €/);
    refuse(await s.appeler('lecteur', 'lire_devis', { id: 'inconnu', format: 'recapitulatif' }), /introuvable/i);
  });
});

describe('N3 descriptions : une phrase à la fin, rien de réécrit', () => {
  test('N3 modifier_devis_brouillon dit qu’il aplatit les sous-sections ; lire_devis annonce le récapitulatif ; creer_devis_brouillon annonce `sections`', async () => {
    const { OUTILS_ECRITURE } = await import('../functions/src/mcp/outils/ecriture.js');
    const { lire_devis } = await import('../functions/src/mcp/outils/lecture.js');
    const desc = (n) => OUTILS_ECRITURE.find((o) => o.nom === n).description;
    assert.match(desc('modifier_devis_brouillon'), /sous-sections faites à l'écran sont perdues/);
    assert.match(desc('creer_devis_brouillon'), /`sections` : la structure courte/);
    assert.match(lire_devis.description, /format: 'recapitulatif'/);
  });
});

describe('V3 le mot du métier : les réponses de l’assistant portent typeAffiche, l’identifiant ouvrage ne change pas', () => {
  const choisir = (s, mot) => Object.assign(s.collections.devis_parametres[0], mot);
  const creerOuvrage = async (s) => {
    const composant = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Carreau', prixAchat: 10, unite: 'u' })).id;
    return ok(await s.appeler('biblio', 'creer_article', { libelle: 'Salle de bain complète', unite: 'u', type: 'ouvrage', composants: [{ articleId: composant, quantite: 10 }] })).id;
  };

  test('V3 lister_articles et chercher_article : typeAffiche seulement sur un ouvrage, type reste « ouvrage »', async () => {
    const s = await demarrer();
    choisir(s, { motOuvrage: 'ensemble' });
    const id = await creerOuvrage(s);
    const liste = ok(await s.appeler('lecteur', 'lister_articles', {})).articles;
    const ouvrage = liste.find((a) => a.id === id);
    assert.equal(ouvrage.type, 'ouvrage');
    assert.equal(ouvrage.typeAffiche, 'ensemble');
    assert.equal('typeAffiche' in liste.find((a) => a.libelle === 'Carreau'), false);
    const trouve = ok(await s.appeler('lecteur', 'chercher_article', { texte: 'salle bain' })).articles[0];
    assert.deepEqual([trouve.type, trouve.typeAffiche], ['ouvrage', 'ensemble']);
  });

  test('V3 rechercher_article_par_phrase : le candidat ouvrage porte typeAffiche, et « ensemble salle de bain » le trouve', async () => {
    const s = await demarrer();
    choisir(s, { motOuvrage: 'prestation' });
    const id = await creerOuvrage(s);
    const r = ok(await s.appeler('lecteur', 'rechercher_article_par_phrase', { phrase: 'prestation salle de bain' }));
    assert.equal(r.candidats[0].articleId, id);
    assert.equal(r.candidats[0].typeAffiche, 'prestation');
    assert.doesNotMatch(JSON.stringify(r), /prixAchat|marge/i);
  });

  test('V3 lire_devis (complet et récapitulatif) : une ligne issue d’un ouvrage porte typeAffiche, une ligne simple non', async () => {
    const d = devisEnregistre('dv');
    d.sections[0].lignes.push({ id: 'l-ouv', libelle: 'Salle de bain', unite: 'u', quantite: 1, prixAchat: 100, ouvrage: { articleId: 'x', composants: [] } });
    const s = await demarrer({ devis: [d] });
    choisir(s, { motOuvrage: 'lot' });
    const plein = ok(await s.appeler('lecteur', 'lire_devis', { id: 'dv' })).sections[0].lignes;
    assert.equal(plein.find((l) => l.id === 'l-ouv').typeAffiche, 'lot');
    assert.equal('typeAffiche' in plein.find((l) => l.id === 'l-dv'), false);
    const recap = ok(await s.appeler('lecteur', 'lire_devis', { id: 'dv', format: 'recapitulatif' })).sections[0].lignes;
    assert.equal(recap.find((l) => l.id === 'l-ouv').typeAffiche, 'lot');
    assert.equal('typeAffiche' in recap.find((l) => l.id === 'l-dv'), false);
  });

  test('V3 lire_reglages_devis : vocabulaire { ouvrage } et motOuvrage ; par défaut « ouvrage » ; document absent aussi', async () => {
    const s = await demarrer();
    assert.deepEqual(ok(await s.appeler('lecteur', 'lire_reglages_devis', {})).vocabulaire, { ouvrage: { singulier: 'ouvrage', pluriel: 'ouvrages', genre: 'masculin' } });
    choisir(s, { motOuvrage: 'autre', motOuvrageAutre: { singulier: 'chantier', pluriel: 'chantiers', genre: 'masculin' } });
    const r = ok(await s.appeler('lecteur', 'lire_reglages_devis', {}));
    assert.deepEqual(r.vocabulaire, { ouvrage: { singulier: 'chantier', pluriel: 'chantiers', genre: 'masculin' } });
    assert.equal(r.reglages.motOuvrage, 'autre');
    s.collections.devis_parametres.length = 0;
    assert.equal(ok(await s.appeler('lecteur', 'lire_reglages_devis', {})).vocabulaire.ouvrage.singulier, 'ouvrage');
    assert.equal(s.collections.devis_parametres.length, 0, 'lecture seule : rien n’est écrit');
  });

  test('V3 les descriptions disent toujours « ouvrage » et renvoient à lire_reglages_devis', async () => {
    const { OUTILS_LECTURE } = await import('../functions/src/mcp/outils/lecture.js');
    for (const nom of ['lister_articles', 'chercher_article', 'rechercher_article_par_phrase', 'lire_devis']) {
      const o = OUTILS_LECTURE.find((x) => x.nom === nom);
      assert.match(o.description, /Le mot affiché à l'utilisateur est donné par lire_reglages_devis\.$/, nom);
    }
    assert.match(OUTILS_LECTURE.find((x) => x.nom === 'lister_articles').description, /ouvrage/);
  });
});

describe('B2 le mot du métier dans les refus des outils d’articles', () => {
  test('B2.4 creer_article sur un espace au mot « lot » refuse avec la phrase au mot « lot » ; sans réglage, « ouvrage »', async () => {
    const s = await demarrer();
    const refus = (r) => { assert.equal(r.isError, true, r.texte); return r.texte; };
    const ouvrageVide = { libelle: 'Salle de bain', type: 'ouvrage', composants: [] };
    assert.match(refus(await s.appeler('biblio', 'creer_article', ouvrageVide)), /Un ouvrage a besoin d’au moins un composant/); // cas vide : pas de réglage de mot
    Object.assign(s.doc('devis_parametres', 'reglages'), { motOuvrage: 'lot' });
    const texte = refus(await s.appeler('biblio', 'creer_article', ouvrageVide));
    assert.match(texte, /Un lot a besoin d’au moins un composant/);
    assert.doesNotMatch(texte, /ouvrage/i);
    // Un lot ne peut pas en contenir un autre : le second refus cite aussi le mot « lot ».
    Object.assign(s.doc('devis_parametres', 'reglages'), { motOuvrage: 'prestation' });
    const a = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Carrelage', prixAchat: 50, unite: 'm²' }));
    const p = ok(await s.appeler('biblio', 'creer_article', { libelle: 'Pose', type: 'ouvrage', composants: [{ articleId: a.id, quantite: 1 }] }));
    const t = refus(await s.appeler('biblio', 'modifier_article', { id: a.id, type: 'ouvrage', composants: [{ articleId: p.id, quantite: 1 }] }));
    assert.match(t, /c’est déjà une prestation, et une prestation ne peut pas en contenir une autre/);
    assert.doesNotMatch(t, /ouvrage/i);
  });
});
