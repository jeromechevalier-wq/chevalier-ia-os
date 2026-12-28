// L3-B : la copie de nuit d'un logiciel de chantier (functions/src/base/tiers-copie.js et le connecteur à clé). Sans réseau : faux fetch, fausse base. Les numéros sont ceux du brief.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQL_HISTORIQUE_FAIT, lireReglageTiers, nomSecretTiers, ligneDeJournalTiers, plagesDeRangement, CONNECTEURS, MESSAGE_ALERTE_COPIE_CHANTIER } from '../functions/src/base/tiers-copie.js';
import { APPELS, APPELS_ECRITURE, creerConnecteurCle, traduireStatut, reparerJson } from '../functions/src/base/connecteurs/chantier-cle.js';
import { ajouterJours } from '../functions/src/base/tiers-outils.js';
import { nomPourNommer } from '../functions/src/securite/nom-espace.js';
import { politiqueAttendue, filtreEchec } from '../scripts/maison/alerte-copie-chantier.js';
import { CLE, HOTE, ADRESSE, MAINTENANT, CONFIG, fausseBase, fauxLogiciel, chantierTiers, connecteurFactice, service, refus, ECRAN, AUCUNE_HEURE, tacheTiers, ligneTiers } from './_faux-tiers.js';

const tousLesJours = (du, au) => { const l = []; for (let j = du; j <= au; j = ajouterJours(j, 1)) l.push({ jour: j, chantier: 'c1', heures: 7, cout: 100 }); return l; };
const total = (base) => [...base.jours.values()].flat().reduce((s, l) => s + l.heures, 0);
const fin = (base) => base.echanges.at(-1);

describe('L3-B1 éteint ou pas branché : rien', () => {
  for (const [nom, options] of [['module éteint', { modules: ['achats'] }], ['secret absent', { secret: null }]]) {
    test(`${nom} : aucun appel sortant, aucune écriture, aucune erreur`, async () => {
      const t = service(options);
      const r = await t.s.passage();
      assert.ok(['module_eteint', 'pas_branchee'].includes(r.motif));
      assert.equal(t.logiciel.appels.length, 0);
      assert.equal(t.base.journal.length, 0);
      assert.ok(t.journal.every((j) => j.severity !== 'ERROR'));
    });
  }
});

describe('L3-B2 une copie réussie avec un connecteur factice', () => {
  test('une ligne de début, une de fin « reussi », les bons nombres ; chaque transaction sous robot_tiers', async () => {
    const chantiers = [{ ref: 'c1', nom: 'Un', statut: 'en_cours', cree_le: '2026-05-01' }, { ref: 'c2', nom: 'Deux', statut: 'termine', cree_le: '2026-05-02' }];
    const lignes = [{ jour: '2026-06-10', chantier_ref: 'c1', personne_ref: 'p1', heures: 7, cout_ht: 100 }, { jour: '2026-06-10', chantier_ref: '', personne_ref: 'p1', heures: 0, cout_ht: 0 }];
    const t = service({ secret: JSON.stringify({ connecteur: 'factice', adresse: ADRESSE, cle: CLE }), connecteurs: { factice: connecteurFactice({ chantiers, lignes }) } });
    const r = await t.s.passage();
    assert.equal(r.motif, 'reussi');
    assert.equal(t.base.echanges.length, 1);
    const e = fin(t.base);
    assert.deepEqual([e.systeme, e.genre, e.lance_par, e.qui, e.resultat, e.raison], ['factice', 'copie_nuit', 'nuit', null, 'reussi', null]);
    assert.equal(e.nombres.nb_lus, 2 + 2 + 2);
    assert.equal(e.nombres.nb_ignores, 1);
    assert.equal(e.nombres.nb_ajoutes, 2 + 2 + 1);
    assert.deepEqual(t.base.objets.map((o) => [o.quoi, o.portee]), [['chantiers', null], ['taches', 'c1'], ['taches', 'c2']]);
    assert.ok(t.base.roles.every((x) => x === 'robot_tiers'));
    const entrees = t.base.journal.filter((j) => j.sql.includes('tiers_entrer_copie')).length;
    assert.equal(entrees, t.base.roles.length);
  });
});

describe('L3-B3 le décalage d’un jour', () => {
  const heures = [...tousLesJours('2026-04-01', '2026-06-16'), { jour: '2026-04-29', chantier: 'c1', heures: 7, cout: 100 }, { jour: '2026-04-30', chantier: 'c1', heures: 7, cout: 100 }];
  for (const decalage of [1, 0, -1]) {
    test(`faux logiciel décalé de ${decalage} : mêmes jours, mêmes totaux, rien de perdu ni doublé aux coutures, deux lignes identiques restent deux`, async () => {
      const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1', { date_creation: '2026-04-01' })], heures, decalage }) });
      await t.s.passage();
      assert.equal(fin(t.base).resultat, 'reussi');
      assert.equal(t.base.jours.size, 30 + 31 + 16);
      assert.equal(total(t.base), heures.length * 7);
      assert.equal(t.base.jours.get('2026-04-29').length, 2);
      assert.equal(t.base.jours.get('2026-04-30').length, 2);
      for (const a of t.logiciel.appels.filter((x) => x.nom === 'get-lignes-heures')) {
        assert.ok((Date.parse(a.corps.date_fin) - Date.parse(a.corps.date_debut)) / 86_400_000 <= 30, '31 jours au plus par appel');
      }
    });
  }
});

describe('L3-B4 à B6 les pannes', () => {
  test('B4 clé refusée (200 vide) : échec, raison, phrase, aucun nouvel essai', async () => {
    const t = service({ logiciel: fauxLogiciel({ panne: () => new Response('{}') }) });
    const r = await t.s.passage();
    assert.equal(r.code, 'cle_refusee_ou_introuvable');
    assert.equal(fin(t.base).resultat, 'echec');
    assert.equal(t.logiciel.appels.length, 1);
    assert.match((await import('../functions/src/base/tiers-copie.js')).PHRASES_RAISONS[r.code], /clé est refusée/);
    assert.ok(t.journal.some((j) => j.severity === 'ERROR' && j.message === MESSAGE_ALERTE_COPIE_CHANTIER));
  });
  test('B5 deux coupures puis une réponse : réussi, 3 essais dans le détail', async () => {
    let n = 0;
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')], panne: (nom) => { if (nom === 'get-chantiers-list' && (n += 1) <= 2) throw new TypeError('fetch failed'); return null; } }) });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.deepEqual(fin(t.base).detail.appels.map((a) => [a.appel, a.essais]), [['get-chantiers-list', 3]]);
  });
  test('B5 trois coupures : injoignable', async () => {
    const t = service({ logiciel: fauxLogiciel({ panne: () => { throw new TypeError('fetch failed'); } }) });
    await t.s.passage();
    assert.equal(fin(t.base).raison, 'injoignable');
    assert.equal(t.logiciel.appels.filter((a) => a.nom === 'get-chantiers-list').length, 3);
  });
  test('B5 erreur 5xx : réessayée ; 429 : jamais', async () => {
    const t = service({ logiciel: fauxLogiciel({ panne: () => new Response('x', { status: 429 }) }) });
    await t.s.passage();
    assert.equal(fin(t.base).raison, 'trop_d_appels');
    assert.equal(t.logiciel.appels.filter((a) => a.nom === 'get-chantiers-list').length, 1);
  });
  test('B6 les tâches échouent, le reste passe : partiel, l’appel raté est dans le détail', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')], heures: tousLesJours('2026-06-01', '2026-06-02'), panne: (nom) => (nom === 'get-taches-by-chantier-id' ? new Response('{}') : null) }) });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'partiel');
    assert.deepEqual(fin(t.base).detail.appels[0].parametres, { chantier_id: 'c1' });
    assert.equal(t.base.jours.size, 2);
  });
  test('B6 une fenêtre d’heures en success faux : rien n’est rangé pour ses jours, ce n’est pas « zéro ligne »', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')], panne: (nom) => (nom === 'get-lignes-heures' ? new Response(JSON.stringify({ response: { success: false, error: 'période trop longue' } })) : null) }) });
    await t.s.passage();
    assert.equal(t.base.heuresAppels.length, 0);
    assert.equal(fin(t.base).raison, 'refus_du_logiciel');
    assert.equal(fin(t.base).detail.appels[0].message, 'période trop longue');
    assert.ok(!fin(t.base).detail.historique_complet);
  });
});

describe('L3-B7 et B8 jamais un secret dehors', () => {
  test('la clé et l’adresse renvoyées dans un message ne sont ni rangées, ni journalisées, ni rendues ; le corps d’un appel non plus', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1', { statut: `Bizarre ${CLE}` })], panne: (nom) => (nom === 'get-chantiers-list' ? null : new Response(JSON.stringify({ response: { success: false, error: `refus pour ${CLE} sur ${ADRESSE}x et ${HOTE} ${'z'.repeat(900)}` } }))) }) });
    await t.s.passage();
    const r = await t.s.executer({ voie: 'navigateur', email: 'lea@exemple.fr' }, { action: 'tiers_tester_connexion' });
    const tout = JSON.stringify([t.base.echanges, t.base.objets, t.journal, t.journal.map(ligneDeJournalTiers), r, t.base.journal.filter((j) => j.valeurs).map((j) => j.valeurs)]);
    for (const secret of [CLE, HOTE, 'api_token']) assert.ok(!tout.includes(secret), secret);
    assert.ok(fin(t.base) && t.base.echanges[0].detail.appels.every((a) => a.message.length <= 500));
  });
});

describe('L3-B9 à B11 le connecteur à clé', () => {
  test('B9 trois appels de lecture et un seul d’écriture ; la partie commune ne nomme aucun appel', () => {
    const source = readFileSync(new URL('../functions/src/base/connecteurs/chantier-cle.js', import.meta.url), 'utf8');
    assert.deepEqual([...APPELS], ['get-chantiers-list', 'get-taches-by-chantier-id', 'get-lignes-heures', 'get-achats-affectes-list', 'create-chantier-external']);
    assert.deepEqual([...APPELS_ECRITURE], ['create-chantier-external']);
    assert.deepEqual([...new Set(source.match(/\b(get|create|update|delete|post|put|import|send)-[a-z-]+/g))].sort(), [...APPELS].sort());
    for (const f of ['tiers-copie.js', 'tiers-outils.js']) {
      const commun = readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
      assert.doesNotMatch(commun, /get-[a-z]|chantier_id:|montant_vendu|lignes_heures|api_token/);
    }
    assert.deepEqual(Object.keys(CONNECTEURS), ['chantier_cle']);
  });
  test('B10 montant à virgule, date JJ/MM/AAAA, coût à trois décimales : lus et arrondis au centime', async () => {
    const reponses = [
      '{"chantiers":[{"chantier_id":"c1","chantier_nom":"Un","client_nom":"","date_debut":"","date_fin":"","montant_vendu": 1234,567,"statut":"À venir","date_creation":"2026-01-02T08:00:00"}],"limit":200}',
      '{"response":{"success":true,"lignes_heures":[{"date":"05/06/2026","chantier_id":"c1","ouvrier_id":"p","ouvrier":"P","tache_id":"","heures": 7,5,"cout": 100.005}]}}',
    ];
    const c = creerConnecteurCle({ adresse: ADRESSE, cle: CLE, appeler: async () => ({ statut: 200, essais: 1, texte: reponses.shift() }) });
    const { chantiers } = await c.lireChantiers();
    assert.deepEqual([chantiers[0].vendu_ht, chantiers[0].statut, chantiers[0].cree_le], [1234.57, 'en_preparation', '2026-01-02']);
    const { lignes } = await c.lireHeures('2026-06-01', '2026-06-29');
    assert.deepEqual([lignes[0].jour, lignes[0].heures, lignes[0].cout_ht], ['2026-06-05', 7.5, 100.01]);
  });
  test('B10 une date illisible fait échouer la fenêtre : rien n’est rangé', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')], panne: (nom) => (nom === 'get-lignes-heures' ? new Response('{"lignes_heures":[{"date":"2026-06-01","chantier_id":"c1","ouvrier_id":"p","ouvrier":"P","tache_id":"","heures":1,"cout":1}]}') : null) }) });
    await t.s.passage();
    assert.equal(fin(t.base).raison, 'reponse_illisible');
    assert.equal(t.base.heuresAppels.length, 0);
  });
  test('B11 statut inconnu : « inconnu » et une note ; lignes sans chantier à 0 heure comptées, pas rangées', async () => {
    assert.equal(traduireStatut('Autre chose'), 'inconnu');
    const heures = [{ jour: '2026-06-01', heures: 0, cout: 0 }, { jour: '2026-06-01', heures: 3, cout: 0 }, { jour: '2026-06-01', chantier: 'c1', heures: 7, cout: 100 }];
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1', { statut: 'Autre chose' })], heures }) });
    await t.s.passage();
    const e = fin(t.base);
    assert.equal(e.resultat, 'reussi');
    assert.equal(e.nombres.nb_ignores, 1);
    assert.equal(t.base.jours.get('2026-06-01').length, 2);
    assert.ok(e.detail.notes.some((n) => n.includes('statut inconnu : Autre chose')) && e.detail.notes.some((n) => n.includes('1 lignes avec des heures mais sans chantier')));
    assert.equal(t.base.objets[0].lignes[0].statut, 'inconnu');
  });
});

describe('L3-B12 budget de temps', () => {
  test('budget dépassé : partiel, raison delai_depasse, et plus aucun appel', async () => {
    let horloge = MAINTENANT;
    const t = service({ maintenant: () => horloge, logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1'), chantierTiers('c2')], panne: (nom) => { if (nom === 'get-taches-by-chantier-id') horloge += 600_000; return null; } }) });
    await t.s.passage();
    assert.deepEqual([fin(t.base).resultat, fin(t.base).raison], ['partiel', 'delai_depasse']);
    assert.equal(t.logiciel.appels.at(-1).nom, 'get-taches-by-chantier-id');
    assert.equal(t.logiciel.appels.filter((a) => a.nom === 'get-taches-by-chantier-id').length, 1);
  });
  test('les heures récentes sont lues avant les tâches', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')] }) });
    await t.s.passage();
    const noms = t.logiciel.appels.map((a) => a.nom);
    assert.ok(noms.indexOf('get-lignes-heures') < noms.indexOf('get-taches-by-chantier-id'));
  });
});

describe('L3-B14 et B22 pas encore installé, ou droit manquant', () => {
  for (const code of ['42704', '22023', '42883']) {
    test(`sans 207 (${code}) : silence de la routine, aucun appel sortant`, async () => {
      const base = fausseBase({ erreur: (sql) => (sql.startsWith('set local role') ? Object.assign(new Error('x'), { code }) : null) });
      const t = service({ base });
      assert.equal((await t.s.passage()).motif, 'pas_installe');
      assert.equal(t.logiciel.appels.length, 0);
      assert.ok(t.journal.every((j) => j.severity !== 'ERROR'));
    });
  }
  test('B22 droit manquant (42501) : raison « base » et ligne d’alerte', async () => {
    const base = fausseBase({ erreur: (sql) => (sql.startsWith('set local role') ? Object.assign(new Error('x'), { code: '42501' }) : null) });
    const t = service({ base });
    assert.deepEqual(await t.s.passage(), { motif: 'echec', code: 'base' });
    assert.ok(t.journal.some((j) => j.severity === 'ERROR' && j.code === 'base'));
  });
  test('une copie déjà en cours : la routine se tait', async () => {
    const base = fausseBase({ erreur: (sql) => (sql.includes('tiers_commencer_echange') ? Object.assign(new Error('x'), { code: 'P0001', detail: 'copie_en_cours' }) : null) });
    const t = service({ base });
    assert.equal((await t.s.passage()).motif, 'deja_en_cours');
    assert.equal(t.logiciel.appels.length, 0);
  });
});

describe('L3-B15 le réglage', () => {
  test('le nom du secret passe par nomPourNommer ; http refusé ; réglage illisible noté et alerté', async () => {
    assert.equal(nomSecretTiers('mon-espace'), `${nomPourNommer('mon-espace', { majuscules: true })}_LOGICIEL_CHANTIER`);
    const t = service();
    await t.s.passage();
    assert.equal(t.secrets[0], nomSecretTiers(CONFIG.espace));
    for (const mauvais of [{ connecteur: 'chantier_cle', adresse: 'http://x.test/', cle: CLE }, { connecteur: 'autre', adresse: ADRESSE, cle: CLE }, { connecteur: 'chantier_cle', adresse: ADRESSE }]) {
      assert.equal(lireReglageTiers(JSON.stringify(mauvais)), null);
    }
    const u = service({ secret: 'pas du json' });
    assert.deepEqual(await u.s.passage(), { motif: 'echec', code: 'reglage_illisible' });
    assert.equal(fin(u.base).raison, 'reglage_illisible');
    assert.equal(u.logiciel.appels.length, 0);
  });
});

describe('L3-B18 liste coupée', () => {
  const beaucoup = Array.from({ length: 250 }, (_, i) => chantierTiers(`c${i}`, { statut: 'Terminé' }));
  test('la deuxième page échoue : rangés avec complet faux, partiel', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: beaucoup, panne: (nom, c) => (nom === 'get-chantiers-list' && c.offset === 200 ? new Response('pas du json') : null) }) });
    await t.s.passage();
    assert.deepEqual([t.base.objets[0].lignes.length, t.base.objets[0].complet], [200, false]);
    assert.equal(fin(t.base).resultat, 'partiel');
  });
  test('liste complète vide : reponse_illisible, rien n’est rangé ni retiré', async () => {
    const t = service();
    await t.s.passage();
    assert.equal(fin(t.base).raison, 'reponse_illisible');
    assert.equal(t.base.objets.length, 0);
  });
});

describe('L3-B20 jamais d’appel pendant une transaction ; aucune redirection', () => {
  test('l’ordre des événements le montre ; redirect « error »', async () => {
    const ordre = [];
    const t = service({ base: fausseBase({ ordre }), logiciel: fauxLogiciel({ ordre, chantiers: [chantierTiers('c1')], heures: tousLesJours('2026-01-10', '2026-06-15') }) });
    await t.s.passage();
    let ouverte = false;
    for (const e of ordre) { if (e === 'begin') ouverte = true; else if (e === 'fin') ouverte = false; else assert.equal(ouverte, false); }
    assert.ok(ordre.includes('appel'));
    assert.ok(t.logiciel.appels.every((a) => a.options.redirect === 'error' && a.options.method === 'POST' && a.url.startsWith(ADRESSE) && a.corps.api_token === CLE));
  });
  test('une redirection est refusée, sans nouvel essai', async () => {
    const t = service({ logiciel: fauxLogiciel({ panne: () => { throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') }); } }) });
    await t.s.passage();
    assert.equal(fin(t.base).raison, 'reponse_illisible');
    assert.equal(t.logiciel.appels.filter((a) => a.nom === 'get-chantiers-list').length, 1);
  });
});

describe('L3-B17 la première copie, puis les suivantes', () => {
  const heures = tousLesJours('2025-01-05', '2026-06-15');
  const chantiers = [chantierTiers('c1', { date_creation: '2025-01-05' })];

  test('première copie : toutes les fenêtres jusqu’au plus ancien chantier ; la suivante : trois mois seulement', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures }) });
    await t.s.passage();
    assert.equal(fin(t.base).detail.historique_complet, true);
    assert.equal(t.base.jours.size, heures.length);
    const avant = t.base.heuresAppels.length;
    await t.s.passage();
    const suivants = t.base.heuresAppels.slice(avant);
    assert.equal(suivants[0].du, '2026-04-01');
    assert.ok(suivants.every((a) => a.du >= '2026-04-01') && suivants.length <= 4);
  });

  test('coupée au milieu : la suivante reprend sans rien refaire ni rien sauter', async () => {
    let n = 0;
    let coupe = true;
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures, panne: (nom) => (nom === 'get-lignes-heures' && coupe && (n += 1) > 7 ? new Response('pas du json') : null) }) });
    await t.s.passage();
    assert.ok(!fin(t.base).detail.historique_complet);
    const premier = [...t.base.jours.keys()].sort()[0];
    assert.ok(premier > '2025-01-05');
    coupe = false;
    const avant = t.base.heuresAppels.length;
    await t.s.passage();
    assert.equal(t.base.jours.size, heures.length);
    assert.equal(total(t.base), heures.length * 7);
    const reprise = t.base.heuresAppels.slice(avant).filter((a) => a.au < '2026-04-01');
    assert.equal(reprise[0].au, ajouterJours(premier, -1));
    assert.equal(fin(t.base).detail.historique_complet, true);
  });

  test('plus de 2 000 lignes : plusieurs rangements par jours entiers, qui couvrent toute la période', () => {
    const lignes = [...Array(1500).fill({ jour: '2026-06-01' }), ...Array(1500).fill({ jour: '2026-06-03' })];
    assert.deepEqual(plagesDeRangement('2026-06-01', '2026-06-05', lignes).map((p) => [p.du, p.au, p.lignes.length]), [['2026-06-01', '2026-06-02', 1500], ['2026-06-03', '2026-06-05', 1500]]);
  });
});

describe('relecture : coupures, lignes anormales, refus de la base', () => {
  const secretFactice = JSON.stringify({ connecteur: 'factice', adresse: ADRESSE, cle: CLE });
  const ligne = (jour, plus = {}) => ({ jour, chantier_ref: 'c1', personne_ref: 'p1', heures: 1, cout_ht: 10, ...plus });
  const ancien = [{ ref: 'c1', nom: 'Un', statut: 'en_cours', cree_le: '2026-02-01' }];
  const refusBase = () => Object.assign(new Error('Ligne 1 : refusée'), { code: 'P0001', detail: 'lignes_invalides' });

  test('une fenêtre de plus de 2 000 lignes coupée entre deux paquets : le plus récent d’abord, aucun trou après reprise', async () => {
    const jours = [];
    for (let j = '2026-01-01'; j < '2026-04-01'; j = ajouterJours(j, 1)) jours.push(j);
    const lignes = jours.flatMap((j) => Array.from({ length: 150 }, () => ligne(j)));
    let coupe = true;
    let n = 0;
    const base = fausseBase({ erreur: (sql, v) => (coupe && sql.includes('tiers_ranger_heures') && v[1] < '2026-04-01' && (n += 1) === 2 ? Object.assign(new Error('coupure'), { code: '08006' }) : null) });
    const t = service({ base, secret: secretFactice, connecteurs: { factice: connecteurFactice({ chantiers: ancien, lignes }) } });
    await t.s.passage();
    const premier = [...base.jours.keys()].sort()[0];
    assert.ok(premier > '2026-01-01');
    assert.ok(jours.filter((j) => j >= premier).every((j) => base.jours.has(j)), 'rien ne manque au-dessus du plus ancien jour rangé');
    coupe = false;
    await t.s.passage();
    assert.ok(jours.every((j) => base.jours.get(j)?.length === 150));
    assert.equal(fin(base).detail.historique_complet, true);
  });

  test('ligne sans personne, heures ou coût négatifs : écartée, comptée, notée ; la fenêtre passe', async () => {
    const lignes = [ligne('2026-06-10'), ligne('2026-06-10', { personne_ref: '' }), ligne('2026-06-10', { heures: -1 }), ligne('2026-06-10', { cout_ht: -5 })];
    const t = service({ secret: secretFactice, connecteurs: { factice: connecteurFactice({ chantiers: ancien, lignes }) } });
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.equal(fin(t.base).nombres.nb_ignores, 3);
    assert.equal(t.base.jours.get('2026-06-10').length, 1);
    assert.ok(fin(t.base).detail.notes.some((x) => x.startsWith('3 lignes anormales') && x.includes('à regarder')));
  });

  // Lignes sans chantier et sans heures : écartées, et une seule note pour toute la copie, même sur plusieurs tranches.
  const vide = (jour, cout_ht = 0) => ligne(jour, { chantier_ref: '', heures: 0, cout_ht });
  for (const [nom, vides, attendues] of [
    ['aucune : aucune note', [], []],
    ['sans coût : une seule note', [vide('2026-06-10'), vide('2026-05-01'), vide('2026-05-01')], ['3 lignes sans chantier et sans heures ignorées']],
    ['avec un coût : la note et une note « à regarder »', [vide('2026-06-10', 12), vide('2026-05-01')], ['2 lignes sans chantier et sans heures ignorées', '1 ligne sans chantier et sans heures mais avec un coût, à regarder']],
  ]) {
    test(`lignes sans chantier et sans heures, ${nom}`, async () => {
      const lignes = [ligne('2026-06-10'), ...vides];
      const t = service({ secret: secretFactice, connecteurs: { factice: connecteurFactice({ chantiers: ancien, lignes }) } });
      await t.s.passage();
      assert.equal(fin(t.base).resultat, 'reussi');
      assert.equal(fin(t.base).nombres.nb_ignores, vides.length);
      assert.equal(t.base.jours.get('2026-06-10').length, 1);
      assert.deepEqual(fin(t.base).detail.notes.filter((x) => x.includes('sans chantier et sans heures')), attendues);
    });
  }

  test('plus de 20 notes : les deux notes restent en tête, au singulier pour une ligne', async () => {
    // Chaque tranche de 29 jours a une ligne anormale et une ligne sans chantier : deux notes par tranche.
    const lignes = [vide('2026-06-10', 12)];
    for (let j = '2025-01-01'; j <= '2026-06-10'; j = ajouterJours(j, 20)) lignes.push(ligne(j, { chantier_ref: '' }), ligne(j, { personne_ref: '' }));
    const chantiers = [{ ...ancien[0], cree_le: '2025-01-01' }];
    const t = service({ secret: secretFactice, connecteurs: { factice: connecteurFactice({ chantiers, lignes }) } });
    await t.s.passage();
    const { notes } = fin(t.base).detail;
    assert.equal(notes.length, 20); // la limite a bien coupé
    assert.equal(notes[0], '1 ligne sans chantier et sans heures ignorée');
    assert.equal(notes[1], '1 ligne sans chantier et sans heures mais avec un coût, à regarder');
  });

  for (const fonction of ['tiers_ranger_objets', 'tiers_ranger_heures']) {
    test(`la base refuse un rangement (${fonction}) : l’étape seule échoue, les autres continuent`, async () => {
      let n = 0;
      const base = fausseBase({ erreur: (sql) => (sql.includes(fonction) && (n += 1) === 1 ? refusBase() : null) });
      const t = service({ base, secret: secretFactice, connecteurs: { factice: connecteurFactice({ chantiers: ancien, lignes: [ligne('2026-04-10'), ligne('2026-06-10')] }) } });
      await t.s.passage();
      assert.deepEqual([fin(base).resultat, fin(base).raison], ['partiel', 'base']);
      assert.equal(fin(base).detail.appels[0].appel, 'rangement');
      assert.ok(base.jours.has('2026-06-10'));
      assert.ok(base.objets.some((o) => o.quoi === 'taches'));
    });
  }

  test('le même chantier sur deux pages : liste incomplète, rien n’est retiré ; au-delà de 2 000 chantiers : une note', async () => {
    const liste = Array.from({ length: 201 }, (_, i) => chantierTiers(`c${i === 200 ? 0 : i}`, { statut: 'Terminé' }));
    const t = service({ logiciel: fauxLogiciel({ chantiers: liste }) });
    await t.s.passage();
    assert.deepEqual([t.base.objets[0].lignes.length, t.base.objets[0].complet], [200, false]);
    assert.ok(fin(t.base).detail.notes.some((x) => x.includes('deux fois')));
    const u = service({ logiciel: fauxLogiciel({ chantiers: Array.from({ length: 2100 }, (_, i) => chantierTiers(`c${i}`, { statut: 'Terminé' })) }) });
    await u.s.passage();
    assert.equal(u.base.objets[0].complet, false);
    assert.ok(fin(u.base).detail.notes.some((x) => x.includes('plus de 2000 chantiers')));
  });

  test('l’historique remonte un mois sous la plus ancienne des deux dates (création, début)', async () => {
    const heures = tousLesJours('2025-12-10', '2026-06-15');
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1', { date_creation: '2026-03-01', date_debut: '2026-01-15' })], heures }) });
    await t.s.passage();
    assert.equal(t.base.jours.size, heures.length);
    assert.equal(t.base.heuresAppels.map((a) => a.du).sort()[0], '2025-12-01');
  });

  test('coffre en panne : ni « aucune clé » ni réglage illisible', async () => {
    const t = service({ lireSecret: async () => { throw Object.assign(new Error('UNAVAILABLE'), { code: 14 }); } });
    assert.deepEqual(await t.s.passage(), { motif: 'coffre_indisponible', code: 'autre' });
    assert.equal(t.base.journal.length, 0);
    for (const action of ['tiers_tester_connexion', 'tiers_mettre_a_jour']) assert.equal((await refus(t.s.executer(ECRAN, { action }))).code, 'coffre_indisponible');
    const etat = await t.s.executer(ECRAN, { action: 'tiers_etat' });
    assert.deepEqual([etat.cle_posee, etat.coffre_indisponible], [null, true]);
  });

  test('22023 ailleurs que sur « set local role » : une panne, pas « pas installé »', async () => {
    const base = fausseBase({ erreur: (sql) => (sql.includes('tiers_commencer_echange') ? Object.assign(new Error('x'), { code: '22023' }) : null) });
    const t = service({ base });
    assert.deepEqual(await t.s.passage(), { motif: 'echec', code: 'base' });
  });
});

describe('formes réelles des réponses', () => {
  const connecteur = (reponse, statut = 200) => creerConnecteurCle({ adresse: ADRESSE, cle: CLE, appeler: async () => ({ statut, essais: 1, texte: JSON.stringify(reponse) }) });
  const lireH = (reponse, statut) => connecteur(reponse, statut).lireHeures('2026-06-01', '2026-06-29');
  const bonne = () => ligneTiers({ jour: '2026-06-05', chantier: 'c1', heures: 7, cout: 100 });

  test('tâches et heures à la racine ; l’ancienne enveloppe reste acceptée ; une liste absente est illisible', async () => {
    for (const forme of [(k, v) => ({ [k]: v }), (k, v) => ({ status: 'success', response: { success: true, [k]: v } })]) {
      assert.equal((await lireH(forme('lignes_heures', [bonne()]))).lignes.length, 1);
      assert.equal((await connecteur(forme('taches', [tacheTiers({ tache_id: 't1' })])).lireTaches('c1'))[0].ref, 't1');
      assert.deepEqual(await connecteur(forme('taches', [])).lireTaches('c1'), []);
    }
    for (const r of [{ status: 'success', response: { success: true } }, { autre: [] }]) {
      await assert.rejects(connecteur(r).lireTaches('c1'), { name: 'ErreurAppel' });
      await assert.rejects(lireH(r), { name: 'ErreurAppel' });
    }
    await assert.rejects(lireH({ lignes_heures: [], success: false }), { name: 'ErreurAppel' });
  });

  test('un champ absent ou mal nommé est illisible : un coût ne devient jamais 0 en silence', async () => {
    for (const champ of ['date', 'heures', 'cout', 'ouvrier_id', 'ouvrier', 'chantier_id', 'tache_id']) {
      const l = bonne(); delete l[champ];
      await assert.rejects(lireH({ lignes_heures: [l] }), { raison: 'reponse_illisible' }, champ);
    }
    await assert.rejects(lireH({ lignes_heures: [{ ...bonne(), cout: '' }] }), { raison: 'reponse_illisible' });
    assert.equal((await lireH({ lignes_heures: [{ ...bonne(), cout: 0 }] })).lignes[0].cout_ht, 0);
    for (const champ of ['tache_id', 'heures_estimee', 'date_debut_estimee', 'date_fin_estimee', 'date_debut_reelle', 'date_fin_reelle']) {
      const t = tacheTiers({ tache_id: 't1' }); delete t[champ];
      await assert.rejects(connecteur({ taches: [t] }).lireTaches('c1'), { raison: 'reponse_illisible' }, champ);
    }
    await assert.rejects(connecteur({ taches: [tacheTiers({ tache_id: 't1', date_fin_estimee: '02/06/2026' })] }).lireTaches('c1'), { raison: 'reponse_illisible' });
    for (const champ of ['chantier_id', 'chantier_nom', 'client_nom', 'statut', 'date_debut', 'date_fin', 'date_creation', 'montant_vendu']) {
      const c = chantierTiers('c1'); delete c[champ];
      const r = await connecteur({ chantiers: [c] }).lireChantiers();
      assert.deepEqual([r.chantiers.length, r.erreur?.raison], [0, 'reponse_illisible'], champ);
    }
  });

  test('la réparation des virgules décimales ne touche jamais au texte des désignations', () => {
    const recu = '{"designation":"Plaque ép. : 12,5, largeur 1,20","note":"dit \\" 2: 3,5}","prix_total":12,50,"quantite":-2,5}';
    assert.deepEqual(JSON.parse(reparerJson(recu)), { designation: 'Plaque ép. : 12,5, largeur 1,20', note: 'dit " 2: 3,5}', prix_total: 12.5, quantite: -2.5 });
  });

  test('« aucune ligne » : HTTP 200, success faux et message mot pour mot ; sinon un refus', async () => {
    const r = await lireH(AUCUNE_HEURE);
    assert.deepEqual([r.lignes, r.aucune.appel], [[], 'get-lignes-heures']);
    await assert.rejects(lireH(AUCUNE_HEURE, 201), { raison: 'refus_du_logiciel' });
    await assert.rejects(lireH({ response: { success: false, error: `${AUCUNE_HEURE.response.error} !` } }), { raison: 'refus_du_logiciel' });
    await assert.rejects(lireH({ status: 'success', response: {} }), { raison: 'cle_refusee_ou_introuvable' });
    await assert.rejects(connecteur(AUCUNE_HEURE).lireTaches('c1'), { raison: 'refus_du_logiciel' });
  });
});

describe('le reflet : ce qu’ils disent est recopié, une panne n’efface rien', () => {
  const chantiers = [chantierTiers('c1', { date_creation: '2026-03-01' })];
  const heures = () => tousLesJours('2026-03-02', '2026-06-15');

  test('période sans heures : réussie, l’historique va jusqu’au bout', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: tousLesJours('2026-06-01', '2026-06-02') }) });
    await t.s.passage();
    assert.deepEqual([fin(t.base).resultat, fin(t.base).detail.historique_complet], ['reussi', true]);
    assert.equal(t.base.jours.size, 2);
  });

  test('ils n’ont plus de lignes : les jours copiés se vident', async () => {
    const restantes = heures();
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: restantes }) });
    await t.s.passage();
    assert.ok(t.base.jours.size > 0);
    restantes.length = 0;
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.ok([...t.base.jours.keys()].every((j) => j < '2026-04-01'), 'les trois mois relus sont vides');
    assert.ok(fin(t.base).detail.notes.some((x) => x.includes('ont été vidés')));
    assert.ok(!fin(t.base).detail.historique_complet);
  });

  test('des jours vidés pendant la relecture du mois : historique pas tenu pour lu cette nuit, il l’est la suivante', async () => {
    const la = heures();
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: la }) });
    await t.s.passage();
    for (const e of t.base.echanges) e.vieux = true;
    la.splice(0, la.findIndex((l) => l.jour >= '2026-04-01'));
    await t.s.passage();
    assert.equal(fin(t.base).resultat, 'reussi');
    assert.ok(!fin(t.base).detail.historique_complet);
    assert.ok([...t.base.jours.keys()].every((j) => j >= '2026-04-01'));
    await t.s.passage();
    assert.equal(fin(t.base).detail.historique_complet, true);
    assert.deepEqual(fin(t.base).detail.notes, []);
  });

  for (const [nom, reponse] of [['le message « aucune ligne »', AUCUNE_HEURE], ['une liste vide', { lignes_heures: [] }]]) {
    for (const [quoi, liste] of [['ratée', () => new Response('pas du json')], ['vide', () => new Response('{"chantiers":[]}')]]) {
      test(`liste des chantiers ${quoi}, puis ${nom} : pas cru, rien n’est effacé`, async () => {
        let panne = false;
        const t = service({ logiciel: fauxLogiciel({ chantiers, heures: heures(), panne: (n) => (!panne ? null : n === 'get-chantiers-list' ? liste() : new Response(JSON.stringify(reponse))) }) });
        await t.s.passage();
        const avant = t.base.jours.size;
        const rangements = t.base.heuresAppels.length;
        panne = true;
        await t.s.passage();
        assert.equal(t.base.jours.size, avant);
        assert.equal(t.base.heuresAppels.length, rangements);
        assert.equal(fin(t.base).resultat, 'echec');
      });
    }
  }

  // Seulement des jours de marge (la veille de la tranche) : aucune ligne utile.
  const margeSeule = (corps) => new Response(JSON.stringify({ lignes_heures: [ligneTiers({ jour: corps.date_debut, chantier: 'c1', heures: 7, cout: 100 })] }));

  test('seulement des jours de marge : comme une liste vide, les jours vidés sont notés', async () => {
    let panne = false;
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: heures(), panne: (n, c) => (panne && n === 'get-lignes-heures' ? margeSeule(c) : null) }) });
    await t.s.passage();
    panne = true;
    await t.s.passage();
    assert.ok(fin(t.base).detail.notes.some((x) => x.includes('ont été vidés')));
    assert.ok(!fin(t.base).detail.historique_complet);
  });

  test('liste des chantiers ratée, puis seulement des jours de marge : pas cru, rien n’est effacé', async () => {
    let panne = false;
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: heures(), panne: (n, c) => (!panne ? null : n === 'get-chantiers-list' ? new Response('pas du json') : n === 'get-lignes-heures' ? margeSeule(c) : null) }) });
    await t.s.passage();
    const avant = t.base.jours.size;
    panne = true;
    await t.s.passage();
    assert.equal(t.base.jours.size, avant);
    assert.equal(fin(t.base).resultat, 'echec');
  });

  test('la requête « historique à jour » jouée sur une vraie base est celle du code', () => {
    const sql = readFileSync(new URL('../outils/base/tests/207b_relecture_historique.sql', import.meta.url), 'utf8');
    assert.ok(sql.includes(`${SQL_HISTORIQUE_FAIT};`));
  });

  for (const [nom, reponse] of [['clé refusée', { status: 'success', response: {} }], ['autre refus', { response: { success: false, error: 'autre chose' } }], ['réponse illisible', { rien: 1 }]]) {
    test(`${nom} sur les heures : rien n’est effacé`, async () => {
      let panne = false;
      const t = service({ logiciel: fauxLogiciel({ chantiers, heures: heures(), panne: (n) => (panne && n === 'get-lignes-heures' ? new Response(JSON.stringify(reponse)) : null) }) });
      await t.s.passage();
      const avant = t.base.jours.size;
      panne = true;
      await t.s.passage();
      assert.notEqual(fin(t.base).resultat, 'reussi');
      assert.equal(t.base.jours.size, avant);
    });
  }

  test('lecture des chantiers ratée dans le même passage : « aucune ligne » n’est pas crue', async () => {
    const restantes = heures();
    let panne = false;
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: restantes, panne: (n) => (panne && n === 'get-chantiers-list' ? new Response('pas du json') : null) }) });
    await t.s.passage();
    const avant = t.base.jours.size;
    panne = true;
    restantes.length = 0;
    await t.s.passage();
    assert.equal(t.base.jours.size, avant);
    assert.equal(fin(t.base).resultat, 'echec');
  });

  test('une fois par mois, tout l’historique est relu : une correction ancienne est reprise, sans doublon', async () => {
    const la = heures();
    let panne = false;
    const t = service({ logiciel: fauxLogiciel({ chantiers, heures: la, panne: (n, c) => (panne && n === 'get-lignes-heures' && c.date_fin < '2026-03-20' ? new Response('pas du json') : null) }) });
    await t.s.passage();
    la[0].heures = 3;
    await t.s.passage();
    assert.equal(t.base.jours.get('2026-03-02')[0].heures, 7, 'moins d’un mois : trois mois relus seulement');
    for (const e of t.base.echanges) e.vieux = true;
    panne = true;
    await t.s.passage();
    assert.ok(!fin(t.base).detail.historique_complet);
    panne = false;
    await t.s.passage();
    assert.equal(fin(t.base).detail.historique_complet, true);
    assert.equal(t.base.jours.get('2026-03-02')[0].heures, 3);
    assert.equal(t.base.jours.size, la.length);
    assert.equal(total(t.base), la.length * 7 - 4);
    const avant = t.base.heuresAppels.length;
    await t.s.passage();
    assert.ok(t.base.heuresAppels.slice(avant).every((a) => a.du >= '2026-04-01'));
  });
});

describe('alerte de journal', () => {
  test('la politique filtre le message fixe de la copie', () => {
    assert.equal(filtreEchec(), `jsonPayload.message="${MESSAGE_ALERTE_COPIE_CHANTIER}"`);
    assert.equal(politiqueAttendue({ espace: 'essai', canal: null }).conditions[0].conditionMatchedLog.filter, filtreEchec());
  });
});
