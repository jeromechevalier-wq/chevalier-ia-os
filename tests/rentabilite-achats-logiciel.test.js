// La LECTURE des achats affectés du logiciel de chantier (migration 224) : connecteur, copie, porte, écran (logique). Les numéros AL sont ceux du brief. Sans réseau, données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { APPELS, creerConnecteurCle } from '../functions/src/base/connecteurs/chantier-cle.js';
import { ajouterJours } from '../functions/src/base/tiers-outils.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { cartes, etatApresRetour, lignesAchats, titreNosFactures, totalAchats, totalDepuisRetour } from '../js/modules/rentabilite/fiche-logique.js';
import { creerDonnees } from '../js/modules/rentabilite/donnees.js';
import { fausseBase, fauxLogiciel, chantierTiers, achatTiers, service, ECRAN } from './_faux-tiers.js';

const NOM = 'get-achats-affectes-list';
const fin = (base) => base.echanges.at(-1);
const appelsAchats = (logiciel) => logiciel.appels.filter((a) => a.nom === NOM);
const jours = (a, b) => (Date.parse(b) - Date.parse(a)) / 86_400_000;
const connecteur = (reponse) => {
  const demandes = [];
  const c = creerConnecteurCle({ adresse: 'https://logiciel.exemple.test/api/', cle: 'cle-inventee-0123456789', appeler: async (nom, url, corps) => { demandes.push({ nom, corps }); return { statut: 200, texte: reponse, essais: 1 }; } });
  return { c, demandes };
};
const brut = (...a) => JSON.stringify({ achats_affectes: a });
// Aujourd'hui : 15/06/2026 (MAINTENANT). Chantier créé le 10/01/2026.
const chantiers = [chantierTiers('c1')];
const ACHATS = [
  { ref: 'a1', jour: '2025-01-01', total: 300 }, { ref: 'a2', jour: '2026-06-15', total: -100.005, quantite: -1.5 }, { ref: 'a3', jour: '2026-06-16', total: 200, categorie: 'Sous-traitants' },
];

describe('AL-1 le connecteur', () => {
  test('AL-1 une lecture de plus : quatre lectures, une écriture', () => {
    assert.equal(APPELS.length, 5);
    assert.equal(APPELS.filter((a) => a.startsWith('get-')).length, 4);
  });
  test('AL-1 tranche de 29 jours demandée avec un jour de marge ; la ligne est prise selon date_validation ; négatifs et décimales gardés', async () => {
    const { c, demandes } = connecteur(brut(
      achatTiers({ ref: 'avant', jour: '2026-05-31' }), achatTiers({ ref: 'x', jour: '2026-06-01', total: -100.005, quantite: -2.3456 }),
      achatTiers({ ref: 'fin', jour: '2026-06-29' }), achatTiers({ ref: 'apres', jour: '2026-06-30' })));
    const r = await c.lireAchats('2026-06-01', '2026-06-29');
    assert.deepEqual(demandes[0].corps, { date_debut: '2026-05-31', date_fin: '2026-06-30', api_token: 'cle-inventee-0123456789' });
    assert.equal(jours(demandes[0].corps.date_debut, demandes[0].corps.date_fin), 30);
    assert.deepEqual(r.lignes.map((l) => l.ref), ['x', 'fin']);
    assert.deepEqual([r.lignes[0].total_ht, r.lignes[0].quantite, r.lignes[0].date_validation, r.lignes[0].date_achat], [-100.005, -2.3456, '2026-06-01', '2026-06-02']);
  });
  test('AL-1 des montants à virgule (JSON invalide) sont réparés, sans arrondi', async () => {
    const { c } = connecteur(brut(achatTiers({ ref: 'x', jour: '2026-06-01', total: 123456 })).replace('123456', '-100,125'));
    assert.equal((await c.lireAchats('2026-06-01', '2026-06-29')).lignes[0].total_ht, -100.125);
  });
  test('AL-1 champ absent ou illisible : réponse illisible', async () => {
    const bon = achatTiers({ ref: 'x', jour: '2026-06-01' });
    const sans = { ...bon }; delete sans.prix_total;
    for (const mauvais of [sans, { ...bon, prix_total: '' }, { ...bon, prix_total: 'cent' }, { ...bon, date_validation: '2026-06-01' }, { ...bon, date: '31/02/2026' }, { ...bon, quantite: 'un' }, { ...bon, achat_affecte_id: '' }]) {
      const { c } = connecteur(brut(mauvais));
      await assert.rejects(c.lireAchats('2026-06-01', '2026-06-29'), (e) => e.raison === 'reponse_illisible', JSON.stringify(mauvais));
    }
    await assert.rejects(connecteur('{"response":{}}').c.lireAchats('2026-06-01', '2026-06-29'));
  });
});

describe('AL-2 la copie de nuit', () => {
  const lancer = async (options = {}) => {
    const t = service({ base: fausseBase({ avec224: true, ...options.base }), logiciel: fauxLogiciel({ chantiers, achats: ACHATS, ...options.logiciel }) });
    const r = options.aLaDemande ? await t.s.executer(ECRAN, { action: 'tiers_mettre_a_jour' }) : await t.s.passage();
    return { ...t, r };
  };
  test('AL-2 tout est relu depuis le 1er janvier de l\'année précédente jusqu\'à demain, avant les tâches, sans doublon ; marque « achats_complets »', async () => {
    const t = await lancer();
    const tranches = appelsAchats(t.logiciel);
    assert.equal(tranches.at(-1).corps.date_debut, '2024-12-31');
    assert.equal(tranches[0].corps.date_fin, '2026-06-17');
    assert.ok(tranches.every((a) => jours(a.corps.date_debut, a.corps.date_fin) <= 30));
    // Tranches jointives : ni trou ni recouvrement.
    for (let i = 1; i < t.base.achatsAppels.length; i += 1) assert.equal(t.base.achatsAppels[i].au, ajouterJours(t.base.achatsAppels[i - 1].du, -1));
    assert.deepEqual([...t.base.achats.keys()].sort(), ['a1', 'a2', 'a3']);
    assert.equal(t.base.achatsAppels.flatMap((a) => a.lignes).length, 3);
    const noms = t.logiciel.appels.map((a) => a.nom);
    assert.ok(noms.lastIndexOf(NOM) < noms.indexOf('get-taches-by-chantier-id'));
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.equal(fin(t.base).detail.achats_complets, true);
  });
  test('AL-2 un chantier plus ancien, ou un achat rangé plus ancien, fait remonter plus loin', async () => {
    const t = await lancer({ logiciel: { chantiers: [chantierTiers('c1', { date_creation: '2024-03-15' })] } });
    assert.equal(appelsAchats(t.logiciel).at(-1).corps.date_debut, '2024-01-31');
    const u = await lancer({ base: { premierAchat: '2023-05-02' } });
    assert.equal(appelsAchats(u.logiciel).at(-1).corps.date_debut, '2023-05-01');
  });
  // « Deux mois » comme pour les heures : depuis le 1er du mois d'il y a deux mois (moins le jour de marge).
  test('AL-2 « Mettre à jour » : les deux derniers mois, sans la marque', async () => {
    const t = await lancer({ aLaDemande: true });
    assert.equal(appelsAchats(t.logiciel).at(-1).corps.date_debut, '2026-03-31');
    assert.equal(fin(t.base).detail.achats_complets, undefined);
  });
  test('AL-2 une tranche en échec, ou une liste de chantiers coupée : pas de marque', async () => {
    let n = 0;
    const t = await lancer({ logiciel: { panne: (nom) => (nom === NOM && (n += 1) === 2 ? new Response('pas du json') : null) } });
    assert.equal(fin(t.base).resultat, 'partiel');
    assert.equal(fin(t.base).detail.achats_complets, undefined);
    const deux = await lancer({ logiciel: { chantiers: [chantierTiers('c1'), chantierTiers('c1')] } });
    assert.equal(fin(deux.base).detail.achats_complets, undefined);
  });
  test('AL-2 base sans la 224 : aucun appel d\'achats', async () => {
    const t = await lancer({ base: { avec224: false } });
    assert.equal(appelsAchats(t.logiciel).length, 0);
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.equal(fin(t.base).detail.achats_complets, undefined);
  });
});

describe('AL-3 « aucun achat »', () => {
  test('AL-3 sans chantiers lus, la liste vide n\'est pas crue : rien n\'est rangé ni retiré', async () => {
    const base = fausseBase({ avec224: true });
    base.achats.set('a1', { ref: 'a1', date_validation: '2026-06-10' });
    const t = service({ base, logiciel: fauxLogiciel({ chantiers: [] }) });
    await t.s.passage();
    assert.equal(base.achatsAppels.length, 0);
    assert.equal(base.achats.size, 1);
    assert.equal(fin(base).detail.achats_complets, undefined);
  });
  test('AL-3 des achats retirés par une liste vide sont notés, et la lecture n\'est pas tenue pour complète', async () => {
    const base = fausseBase({ avec224: true });
    base.achats.set('a1', { ref: 'a1', date_validation: '2026-06-10' });
    const t = service({ base, logiciel: fauxLogiciel({ chantiers }) });
    await t.s.passage();
    assert.equal(base.achats.size, 0);
    assert.equal(fin(base).resultat, 'partiel');
    assert.equal(fin(base).raison, 'autre');
    assert.match(fin(base).detail.notes.join(' '), /« aucun achat » reçu : 1 achats retirés/);
    assert.equal(fin(base).detail.achats_complets, undefined);
  });
});

describe('AL-3 retraits sans ligne utile', () => {
  test('AL-3 seulement des jours de marge : même chose qu\'une liste vide (note, « partiel », alerte)', async () => {
    const base = fausseBase({ avec224: true });
    base.achats.set('a1', { ref: 'a1', date_validation: '2026-06-10' });
    // Le seul achat reçu est au 17/06 : après « demain », donc dans la marge de la dernière tranche seulement.
    const t = service({ base, logiciel: fauxLogiciel({ chantiers, achats: [{ ref: 'marge', jour: '2026-06-17' }] }) });
    await t.s.passage();
    assert.equal(base.achats.size, 0);
    assert.equal(fin(base).resultat, 'partiel');
    assert.ok(t.journal.some((j) => j.severity === 'ERROR'));
  });
});

describe('AL-5 retour en autonome', () => {
  test('AL-5 le titre et la carte disent ce qui compte', () => {
    const source = { nb_achats: 2, achats_ht: 550, sous_traitance_ht: 0, nos_factures_ht: 120, nos_factures_nb: 1, nos_factures_depuis: '2026-12-26' };
    const carte = cartes({ chiffres: { mode: 'autonome', achats_ht: 670, nb_factures_comptees: 1 }, vendu: null, factures: [], achats: source }).find((k) => k.id === 'achats');
    assert.match(carte.detail, /2 achats du logiciel de chantier · 1 facture/);
    assert.equal(totalAchats({ achats_ht: 670 }, source).montant, 550);
    assert.equal(titreNosFactures(source), 'Nos factures (celles datées du 26/12 ou après comptent dans la marge)');
    assert.deepEqual([['2026-12-25', true], ['2026-12-26', true], ['2026-12-27', false]].map(([d, c]) => etatApresRetour(c, d, source.nos_factures_depuis)), ['avant', 'compte', 'a_valider']);
    assert.deepEqual(totalDepuisRetour(source), { libelle: 'Total qui compte · 1 facture', montant: 120 });
    assert.equal(titreNosFactures({}), 'Nos factures (non comptées dans la marge)');
  });
});

describe('AL-4 tout vide', () => {
  test('AL-4 aucun achat lu nulle part : pas de marque « lus en entier », nos factures comptent toujours', async () => {
    const t = service({ base: fausseBase({ avec224: true }), logiciel: fauxLogiciel({ chantiers, achats: [] }) });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.equal(fin(t.base).detail.achats_complets, undefined);
  });
});

describe('AL-1 le même identifiant deux fois', () => {
  const a = achatTiers({ ref: 'x', jour: '2026-06-01' });
  test('AL-1 contenu différent (y compris dans la marge) : illisible ; strictement identique : une fois', async () => {
    for (const autre of [{ ...a, prix_total: 999 }, achatTiers({ ref: 'x', jour: '2026-05-31' })]) {
      await assert.rejects(connecteur(brut(a, autre)).c.lireAchats('2026-06-01', '2026-06-29'), (e) => e.raison === 'reponse_illisible');
    }
    assert.equal((await connecteur(brut(a, a)).c.lireAchats('2026-06-01', '2026-06-29')).lignes.length, 1);
  });
  test('AL-1 dans deux tranches différentes : la copie le dit et ne se tient pas pour complète', async () => {
    const t = service({ base: fausseBase({ avec224: true }), logiciel: fauxLogiciel({ chantiers, achats: [{ ref: 'x', jour: '2026-06-10' }, { ref: 'x', jour: '2026-01-10' }] }) });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'partiel');
    assert.equal(fin(t.base).raison, 'reponse_illisible');
    assert.equal(fin(t.base).detail.achats_complets, undefined);
  });
});

describe('AL-8 la porte', () => {
  test('AL-8 deux vues ouvertes à l\'écran, fermées à n8n et à l\'assistant ; la table jamais', () => {
    for (const v of ['v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v), v);
      assert.ok(LECTURES_INTERDITES_N8N.includes(v), v);
      assert.ok(!LECTURES_ASSISTANT.includes(v), v);
    }
    assert.ok(!LECTURES_NAVIGATEUR.includes('achats_tiers'));
    assert.ok(!LECTURES_ASSISTANT.includes('achats_tiers'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('achats_tiers'));
  });
});

describe('AL-9 et AL-10 l\'écran (logique)', () => {
  const chiffres = { mode: 'relie', vendu_ht: '1000', achats_ht: '400.00', nb_factures_comptees: 0, main_oeuvre_ht: '0', heures: '0', marge_ht: '600.00', marge_pct: '60.0', marge_etat: 'ok' };
  const carte = (achats) => cartes({ chiffres, vendu: null, factures: [], recues: {}, achats }).find((c) => c.id === 'achats');
  test('AL-9 la carte Achats dit d\'où ils viennent ; source non lue : aucun détail', () => {
    assert.equal(carte({ nb_achats: 3, sous_traitance_ht: '200.00' }).detail.replace(/\s/g, ' '), '3 achats du logiciel de chantier · dont sous-traitance 200,00 €');
    assert.equal(carte(false).detail, '');
    assert.equal(carte(null).detail, '0 facture');
  });
  test('AL-9 lignes et total : avoirs négatifs, total de la base', () => {
    const [l] = lignesAchats([{ achat_ref: 'a', date_validation: '2026-06-10', quantite: '-1.5', prix_unitaire: '100', total_ht: '-150.00' }]);
    assert.deepEqual([l.date, l.quantite, l.total.replace(/\s/g, ' ')], ['10/06/2026', '-1,5', '-150,00 €']);
    assert.deepEqual(totalAchats(chiffres, { nb_achats: 1 }), { libelle: 'Total · 1 achat du logiciel de chantier', montant: 400 });
  });
  test('AL-10 base sans la 224 : aucune source, comme avant ; une panne est levée', async () => {
    const d = (erreur) => creerDonnees({ client: { lire: async () => { throw erreur; } }, actions: {} });
    assert.deepEqual(await d({ statut: 404 }).lireSourcesAchats(), []);
    await assert.rejects(d({ statut: 500 }).lireSourcesAchats());
    await assert.rejects(d({ statut: 403, codeServeur: 'lecture_refusee' }).lireSourcesAchats());
  });
});
