// Modules réservés au titulaire (16/12/2026, PR A) : le serveur. Champ facultatif `modules_jerome_seul` de reglages_maison/ecran.
//  MJ6  outils de l'assistant (règle Achats) ; MJ7 le VRAI gestionnaire HTTP du MCP (tools/list et tools/call) ; MJ10 un seul fichier du serveur écrit la fiche `ecran` ;
//  MJ12 verrou statique et services qui ne lisent que `modules` (Courrier, pont Trésorerie) ; MJ13 copies de la plateforme des clients ; MJ14 non-régression ;
//  MJ15 champ mal formé : une ligne de journal sans valeur (relecture Fable du 16/12).
// Tout en mémoire : aucun service Google, adresses inventées (exemple.test).
import './_fiche-essai.js';
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { creerGestionnaire } from '../functions/src/mcp/gestionnaire.js';
import { outilsDeLaMaison, reservesDeLaMaison, modulesActifsMaison, malFormesDeLaMaison, CODE_RESERVES_MAL_FORMES } from '../functions/src/mcp/outils-maison.js';
import { OUTILS } from '../functions/src/mcp/outils/index.js';
import { OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { empreinte, creerMagasin } from '../functions/src/securite/jetons.js';
import { creerLimiteur } from '../functions/src/securite/limites.js';
import { creerAccesMemoire } from '../functions/src/coeur/donnees.js';
import { viderCacheConfigurationMaison, lireReglageMaisonEcran, lireReglageDevisEcran } from '../functions/src/coeur/config.js';
import { creerServicePont } from '../functions/src/base/pont-tresorerie.js';
import { creerServiceCourrierActions } from '../functions/src/base/courrier-actions.js';
import { brancherFicheEssai, FICHE_ESSAI } from './_reglages-maison-essai.js';
import { collections as base, MAINTENANT } from './_donnees-essai.js';
import { fausseBase, fauxStockage, CONFIG } from './faux-courrier.js';

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-maison-essai';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const MODULES_ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const NOMS_ACHATS = OUTILS_ACHATS.map((o) => o.nom);
const OUTIL_LECTURE = OUTILS_ACHATS.find((o) => o.profils?.includes('lecture'))?.nom ?? NOMS_ACHATS[0];
const TITULAIRE = 'titulaire@exemple.test';
const AUTRE = 'secretaire@exemple.test';
// Jetons statiques (un par profil) et jetons OAuth (un par e-mail) : tous inventés.
const STATIQUES = { lecture: 'A', ecriture: 'B', complet: 'C', 'claude-code': 'D', 'agent-devis': 'E', 'assistant-devis': 'F' };
const jetonStatique = (profil) => `cia_${STATIQUES[profil].repeat(43)}`;
const OAUTH = { [`oa_${'1'.repeat(40)}`]: AUTRE, [`oa_${'2'.repeat(40)}`]: TITULAIRE, [`oa_${'3'.repeat(40)}`]: '  Titulaire@Exemple.TEST ' };
const oauthDe = (email) => Object.keys(OAUTH).find((k) => OAUTH[k] === email);

const arrets = [];
afterEach(async () => { while (arrets.length) await arrets.pop()(); });
beforeEach(() => viderCacheConfigurationMaison());

/**
 * Le VRAI gestionnaire HTTP du MCP. `ecran` : reglages_maison/ecran ; `comptesTitulaires` : injecté (par défaut la fiche de la maison des essais).
 * La connexion OAuth est simulée à sa sortie (verifierAcces rend { jeton, acteur, profil, email }, comme oauth/magasin.js) : seul ce chemin porte un e-mail.
 */
async function demarrer({ ecran, comptesTitulaires, journal = () => {} } = {}) {
  viderCacheConfigurationMaison();
  const collections = structuredClone(base);
  if (ecran) collections.reglages_maison = [{ id: 'ecran', ...structuredClone(ecran) }];
  const donnees = creerAccesMemoire(collections);
  const entrees = Object.entries(STATIQUES).map(([profil]) => ({ jeton: `essai-${profil}`, acteur: `essai-${profil}`, profil, empreinte: empreinte(jetonStatique(profil)), actif: true }));
  const magasin = creerMagasin({ lire: async () => JSON.stringify(entrees), dureeCacheMs: 0 });
  const oauth = {
    traiter: async () => false,
    verifierAcces: async (bearer) => (OAUTH[bearer] ? { jeton: `google_${bearer.slice(3, 9)}`, acteur: `google_${bearer.slice(3, 9)}`, profil: 'complet', email: OAUTH[bearer], actif: true } : null),
  };
  const gestionnaire = creerGestionnaire({
    magasin, donnees, oauth, limiteur: creerLimiteur({ donnees, maintenant: () => MAINTENANT.getTime() }), outilsAchats: OUTILS_ACHATS,
    ...(comptesTitulaires !== undefined ? { comptesTitulaires } : {}), maintenant: () => MAINTENANT.getTime(), journal,
  });
  const serveur = createServer((req, res) => {
    const m = [];
    req.on('data', (x) => m.push(x));
    req.on('end', () => {
      const texte = Buffer.concat(m).toString('utf8');
      try { req.body = texte ? JSON.parse(texte) : undefined; } catch { req.body = undefined; }
      gestionnaire(req, res);
    });
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok));
  arrets.push(() => new Promise((ok) => serveur.close(ok)));
  const racine = `http://127.0.0.1:${serveur.address().port}`;
  let n = 0;
  const rpc = async (corps, bearer) => fetch(`${racine}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, ...corps }),
  });
  const lister = async (bearer) => {
    const r = await rpc({ method: 'tools/list' }, bearer);
    assert.equal(r.status, 200, await r.clone().text());
    return (await r.json()).result.tools.map((t) => t.name);
  };
  const appeler = async (nom, bearer) => {
    const corps = await (await rpc({ method: 'tools/call', params: { name: nom, arguments: {} } }, bearer)).json();
    if (corps.error) return { isError: true, texte: corps.error.message };
    return { isError: !!corps.result.isError, texte: corps.result.content?.[0]?.text ?? '' };
  };
  return { lister, appeler, collections };
}

const ECRAN = (extra = {}) => ({ personnes: [{ email: TITULAIRE, nom: 'Titulaire' }, { email: AUTRE, nom: 'Autre' }], comptes_jerome_seul: [TITULAIRE], modules: MODULES_ACHATS, ...extra });
const RESERVE = ECRAN({ modules_jerome_seul: MODULES_ACHATS });

/** Sans aucun outil Achats, et l'appel d'un outil Achats refusé comme un outil inconnu. */
async function fermeAuxAchats(s, bearer, quoi) {
  const vus = await s.lister(bearer);
  assert.ok(NOMS_ACHATS.every((n) => !vus.includes(n)), `${quoi} : aucun outil Achats (${vus.join(', ')})`);
  const r = await s.appeler(OUTIL_LECTURE, bearer);
  assert.equal(r.isError, true, `${quoi} : l'appel doit être refusé`);
  assert.match(r.texte, /not found|introuvable|inconnu/i, quoi);
}

describe('MJ6 outils de l\'assistant (règle Achats)', () => {
  test('MJ6 un seul module Achats réservé : TOUS les outils Achats retirés pour un non-titulaire ; titulaire = liste d\'avant ; Devis réservé : seuls ses outils partent', () => {
    const MAISON = ['affaires', 'projets', 'devis', ...MODULES_ACHATS];
    const noms = (jeromeSeul, titulaire = false) => outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'present', brut: MAISON, jeromeSeul }, titulaire }).map((o) => o.nom);
    const tous = noms(undefined);
    assert.ok(NOMS_ACHATS.every((n) => tous.includes(n)));
    for (const id of MODULES_ACHATS) {
      const vus = noms([id]);
      assert.ok(NOMS_ACHATS.every((n) => !vus.includes(n)), `${id} réservé : aucun outil Achats`);
      assert.ok(vus.includes('lister_devis') && vus.includes('lister_affaires'), 'les autres modules restent');
      assert.deepEqual(noms([id], true), tous, 'titulaire : la liste d\'avant');
    }
    const sansDevis = noms(['devis']);
    assert.ok(!sansDevis.includes('lister_devis') && NOMS_ACHATS.every((n) => sansDevis.includes(n)));
    const sansAffaires = noms(['affaires']);
    assert.ok(!sansAffaires.includes('lister_affaires') && !sansAffaires.includes('lister_projets'), 'Projets dépend d\'Affaires : retiré aussi');
    assert.equal(outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage: { etat: 'absent', jeromeSeul: MODULES_ACHATS } }), OUTILS, 'sans le champ `modules` : OUTILS tel quel');
    for (const jeromeSeul of [undefined, null, [], 'achatsfactures', ['console', 'inconnu']]) assert.deepEqual(noms(jeromeSeul), tous, JSON.stringify(jeromeSeul));
    assert.deepEqual(reservesDeLaMaison({ etat: 'present', brut: MAISON, jeromeSeul: ['affaires'] }), ['affaires', 'projets']);
  });
});

describe('MJ7 assistant (MCP) par le vrai gestionnaire HTTP, maison avec les 5 modules Achats réservés', () => {
  test('MJ7 a) connexion OAuth d\'un non-titulaire, profil complet : aucun outil Achats, appel refusé', async () => {
    const s = await demarrer({ ecran: RESERVE, comptesTitulaires: [TITULAIRE] });
    await fermeAuxAchats(s, oauthDe(AUTRE), 'OAuth non titulaire');
  });

  test('MJ7 b) c) d) jetons statiques (lecture, complet, claude-code, agent-devis, assistant-devis) : jamais titulaires, même avec la liste qui contient tout le monde ; pour agent-devis et assistant-devis (qui n\'ont pas d\'outil Achats par leur profil), la preuve est l\'espion à 0', async () => {
    let appels = 0;
    const s = await demarrer({ ecran: RESERVE, comptesTitulaires: async () => { appels += 1; return [TITULAIRE, AUTRE]; } });
    for (const profil of ['lecture', 'complet', 'claude-code', 'agent-devis', 'assistant-devis']) await fermeAuxAchats(s, jetonStatique(profil), `jeton ${profil}`);
    assert.equal(appels, 0, 'un jeton statique ne déclenche même pas la lecture de la liste (seule preuve pour agent-devis et assistant-devis)');
  });

  test('MJ7 e) f) connexion OAuth du titulaire (aussi avec majuscules et espaces) : la liste EXACTE d\'aujourd\'hui, et l\'appel passe', async () => {
    const aujourdhui = await (await demarrer({ ecran: ECRAN(), comptesTitulaires: [TITULAIRE] })).lister(oauthDe(TITULAIRE));
    assert.deepEqual(aujourdhui, ['qui_suis_je', ...NOMS_ACHATS]);
    const s = await demarrer({ ecran: RESERVE, comptesTitulaires: [TITULAIRE] });
    for (const bearer of [oauthDe(TITULAIRE), oauthDe('  Titulaire@Exemple.TEST ')]) {
      assert.deepEqual(await s.lister(bearer), aujourdhui);
      const r = await s.appeler(OUTIL_LECTURE, bearer);
      assert.doesNotMatch(r.texte, /not found|introuvable|inconnu/i, 'l\'outil existe pour le titulaire');
    }
  });

  test('MJ7 g) fiche reglages_maison/maison illisible : fermé (comme a), même pour le titulaire', async () => {
    await brancherFicheEssai(null); // fiche absente = illisible : la liste par défaut (comptes_jerome_seul) est vide
    try {
      const s = await demarrer({ ecran: RESERVE });
      await fermeAuxAchats(s, oauthDe(TITULAIRE), 'fiche illisible');
      const panne = await demarrer({ ecran: RESERVE, comptesTitulaires: async () => { throw new Error('panne simulée'); } });
      await fermeAuxAchats(panne, oauthDe(TITULAIRE), 'liste en panne');
    } finally {
      await brancherFicheEssai(FICHE_ESSAI);
    }
  });

  test('MJ7 h) champ « modules » absent : réglage ignoré, liste d\'aujourd\'hui (sans le champ, les outils Achats n\'existent pas)', async () => {
    const sans = await (await demarrer({ ecran: { personnes: [], comptes_jerome_seul: [TITULAIRE] }, comptesTitulaires: [] })).lister(oauthDe(AUTRE));
    const avec = await (await demarrer({ ecran: { personnes: [], comptes_jerome_seul: [TITULAIRE], modules_jerome_seul: ['affaires', ...MODULES_ACHATS] }, comptesTitulaires: [] })).lister(oauthDe(AUTRE));
    assert.deepEqual(avec, sans);
    assert.ok(avec.includes('lister_affaires'), 'Affaires reste : le réglage est ignoré');
  });

  test('MJ7 i) aucun module réservé : comptesTitulaires n\'est JAMAIS appelé (espion), même pour une connexion OAuth', async () => {
    for (const ecran of [ECRAN(), ECRAN({ modules_jerome_seul: [] }), ECRAN({ modules_jerome_seul: 'achatsfactures' }), ECRAN({ modules_jerome_seul: ['devis'] })]) {
      let appels = 0;
      const s = await demarrer({ ecran, comptesTitulaires: async () => { appels += 1; return [TITULAIRE]; } });
      assert.deepEqual(await s.lister(oauthDe(TITULAIRE)), ['qui_suis_je', ...NOMS_ACHATS]);
      assert.deepEqual(await s.lister(oauthDe(AUTRE)), ['qui_suis_je', ...NOMS_ACHATS]);
      assert.equal(appels, 0, JSON.stringify(ecran.modules_jerome_seul));
    }
  });
});

describe('MJ10 la fiche ecran n\'est écrite que par la porte des « autres noms »', () => {
  /** Tous les fichiers .js de functions/src. */
  const fichiers = (dossier) => readdirSync(join(RACINE, dossier)).flatMap((n) => {
    const chemin = `${dossier}/${n}`;
    return statSync(join(RACINE, chemin)).isDirectory() ? fichiers(chemin) : chemin.endsWith('.js') ? [chemin] : [];
  });
  const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  // Une écriture de la fiche : une opération (set, update, delete) sur l'identifiant `ecran`, ou un appel d'écriture sur .doc('ecran').
  const ECRIT_ECRAN = [
    /type:\s*'(set|update|delete)'[^\n]*?id:\s*(DOCUMENT_ECRAN|'ecran'|"ecran")/,
    /\.doc\(\s*(DOCUMENT_ECRAN|'ecran'|"ecran")\s*\)\s*\.(set|update|delete|create)\(/,
    /reglages_maison\/ecran[^\n]*PATCH|PATCH[^\n]*reglages_maison\/ecran/,
  ];

  test('MJ10 liste fermée : seul functions/src/base/alias-client.js écrit reglages_maison/ecran', () => {
    const ecrivains = fichiers('functions/src').filter((f) => ECRIT_ECRAN.some((re) => re.test(sansCommentaires(lire(f)))));
    assert.deepEqual(ecrivains, ['functions/src/base/alias-client.js'], 'un nouveau fichier écrit la fiche ecran : vérifier qu\'il garde `modules_jerome_seul` (update par champ, jamais set), puis l\'ajouter ici');
    // L'écriture de la porte est un update par chemin pointé (jamais un set de toute la fiche quand elle existe).
    assert.match(lire('functions/src/base/alias-client.js'), /type: 'update', collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, donnees: \{ \[CHAMP_ALIAS\]: apres \}/);
  });
});

/** Les modules nés du gabarit (une ligne chacun) : leur service applique la réserve (module réservé = titulaire seul), par une lecture à lui des modules de la maison dans index.js. */
const SERVICES_NEUFS = [
  // gabarit:debut services
  'temoin',
  // gabarit:services
];

describe('MJ12 seuls l\'assistant et les compteurs lisent `modules_jerome_seul` ; Courrier et pont Trésorerie inchangés', () => {
  test('MJ12 verrou statique : le mot n\'apparaît dans functions/src que dans config.js, outils-maison.js, gestionnaire.js, compteurs-menu.js, index.js et assistant-branchement.js', () => {
    const PERMIS = ['functions/src/coeur/config.js', 'functions/src/mcp/outils-maison.js', 'functions/src/mcp/gestionnaire.js', 'functions/src/base/compteurs-menu.js', 'functions/src/index.js', 'functions/src/assistant-branchement.js',];
    const tous = (dossier) => readdirSync(join(RACINE, dossier)).flatMap((n) => {
      const chemin = `${dossier}/${n}`;
      return statSync(join(RACINE, chemin)).isDirectory() ? tous(chemin) : chemin.endsWith('.js') ? [chemin] : [];
    });
    const trouves = tous('functions/src').filter((f) => /\bjeromeSeul\b|modules_jerome_seul/.test(lire(f)));
    for (const f of trouves) assert.ok(PERMIS.includes(f), `${f} lit le réglage des modules réservés`);
    assert.ok(trouves.includes('functions/src/coeur/config.js') && trouves.includes('functions/src/mcp/outils-maison.js'));
    // La seconde adresse « /assistant » lit la réserve pour l'APPLIQUER, comme /mcp : un non-titulaire ne voit pas le module réservé.
    const branchement = lire('functions/src/assistant-branchement.js');
    assert.match(branchement, /const reserves = reservesDeLaMaison\(reglage\);\n  if \(reserves\.length && !\(await emailDans\(titulaires, email, 'normalisee'\)\)\) \{/);
    // Le Courrier, la porte, le pont, l'e-mail du lundi gardent la lecture à trois clés (aucune clé `jeromeSeul`).
    const idx = lire('functions/src/index.js');
    assert.match(idx, /const lireModulesActifsCourrier = async \(\) => \{\n  const r = await lireReglageDevisEcran\(donnees\);/);
    assert.match(idx, /lireReglage: \(\) => lireReglageDevisEcran\(donnees\)/);
    // Les lecteurs, et eux seuls : les compteurs du menu, les portes « Échéances » (E1-A), les gestes fermés de l'assistant (E5), les modules nés du gabarit, le service des Visites et les Visites par l'assistant (même réserve au titulaire, rejouée à chaque appel et au dépôt).
    assert.match(idx, /repertoire: serviceCrmsqlBase, lireReglage: \(\) => lireReglageMaisonEcran\(donnees\),/);
    assert.equal(idx.split('lireReglageMaisonEcran(').length - 1, 5 + SERVICES_NEUFS.length, 'index.js : lireReglageMaisonEcran( cinq fois (compteurs du menu, Échéances, gestes de l\'assistant, Visites et Visites par l\'assistant), plus une par module né du gabarit');
    for (const service of ['creerServiceCompteursMenu', 'creerServiceEcheances', 'creerGestesEcheances']) {
      const bloc = new RegExp(`= ${service}\\(\\{([\\s\\S]*?)\\n\\}\\);`).exec(idx);
      assert.ok(bloc, `${service} est branché`);
      assert.match(bloc[1], /lireReglageModules: \(\) => lireReglageMaisonEcran\(donnees\)/, service);
    }
    // La réserve est réellement appliquée par les gestes de l'assistant, avec la liste des titulaires (comportement : tests/mcp-echeances.test.js).
    assert.match(lire('functions/src/base/echeances-assistant.js'), /achatsReserves\(reservesDeLaMaison\(r\)\) && !\(await emailDans\(comptesTitulaires, /);
    assert.match(idx, /= creerGestesEcheances\(\{[\s\S]*?comptesTitulaires: comptesJeromeSeul,\n\}\);/);
    // Les modules nés du gabarit appliquent la même réserve (comportement : tests/temoin-service.test.js).
    for (const id of SERVICES_NEUFS) {
      const service = `creerService${id.charAt(0).toUpperCase()}${id.slice(1)}`;
      const bloc = new RegExp(`= ${service}\\(\\{([\\s\\S]*?)\\n\\}\\);`).exec(idx);
      assert.ok(bloc, `${service} est branché`);
      assert.match(bloc[1], /lireReglageModules: \(\) => lireReglageMaisonEcran\(donnees\)/, service);
      assert.match(bloc[1], /comptesTitulaires: comptesJeromeSeul,\n/, service);
      assert.ok(lire(`functions/src/base/${id}-base.js`).includes(`reservesDeLaMaison(r, allumes).includes(MODULE_${id.toUpperCase()}) && !(await emailDans(comptesTitulaires, `), id);
    }
    assert.match(idx, /moduleAllume: creerVisitesOuvertes\(\{ lireReglageModules: \(\) => lireReglageMaisonEcran\(donnees\), comptesTitulaires: comptesJeromeSeul, journal: /, 'Visites');
  });

  /** Les modules allumés, lus EXACTEMENT comme index.js (lireModulesActifsCourrier : verrouillé par le test statique ci-dessus). */
  const modulesLus = async (ecran) => {
    viderCacheConfigurationMaison();
    const r = await lireReglageDevisEcran(creerAccesMemoire({ reglages_maison: [{ id: 'ecran', ...structuredClone(ecran) }] }));
    if (r.etat === 'indisponible') throw new Error('modules_illisibles');
    return r.etat === 'present' ? modulesActifsMaison(r.brut) : [];
  };

  test('MJ12 Courrier (lecture, tri, règle, par le vrai service) et pont Trésorerie (vrai service), branchés sur la fiche qui porte le champ : résultats attendus, identiques à sans le champ', async () => {
    const SANS = { comptes_jerome_seul: [TITULAIRE], modules: ['achatsfactures', 'courrier', 'tresorerie'] };
    const AVEC = { ...SANS, modules_jerome_seul: ['achatsfactures', 'courrier', 'tresorerie'] };
    const [mSans, mAvec] = [await modulesLus(SANS), await modulesLus(AVEC)];
    assert.deepEqual(mAvec, mSans);
    assert.ok(mAvec.includes('courrier') && mAvec.includes('tresorerie') && mAvec.includes('achatsfactures'));
    // Le Courrier : le vrai service, qui relit la fiche à CHAQUE appel (lireModulesActifs: () => modulesLus(fiche)), comme index.js.
    const courrier = async (fiche) => {
      const service = creerServiceCourrierActions({ lireConfiguration: async () => CONFIG, ouvrirConnexion: fausseBase().ouvrir, lireModulesActifs: () => modulesLus(fiche), stockage: fauxStockage(), journal: () => {} });
      const ecran = { voie: 'navigateur', email: 'lea@exemple.test' };
      const essai = async (demande) => { try { const r = await service.executer(ecran, demande); return { ok: r.ok === true, cles: Object.keys(r).sort() }; } catch (e) { return { statut: e.statut, code: e.code }; } };
      return {
        lecture: await essai({ action: 'courrier_exporter' }),
        tri: await essai({ action: 'courrier_trier', piece_id: '00000000-0000-4000-8000-0000000000ff', etiquette: 'facture', tri_vu: null }),
        regle: await essai({ action: 'courrier_ajouter_regle', debut_objet: 'Facture du mois', etiquette: 'facture' }),
      };
    };
    const cAvec = await courrier(AVEC);
    assert.equal(cAvec.lecture.ok, true, `lecture du courrier (export) : ${JSON.stringify(cAvec.lecture)}`);
    assert.deepEqual(cAvec.tri, { statut: 404, code: 'piece_introuvable' }, 'tri d\'une pièce inconnue : refus exact');
    assert.equal(cAvec.regle.ok, true, `règle vers « Facture » acceptée (étiquette active : module Achats allumé malgré le champ) : ${JSON.stringify(cAvec.regle)}`);
    assert.deepEqual(cAvec, await courrier(SANS));
    // Le pont : un passage avec le jour J non réglé, branché sur la fiche.
    const passage = async (fiche) => {
      const appels = [];
      const ouvrir = async () => ({ liberer() {}, async interroger(sql) { appels.push(sql); return { rows: /tresorerie_pont_depart/.test(sql) ? [{ depart: null }] : [] }; } });
      const r = await creerServicePont({ lireConfiguration: async () => CONFIG, ouvrirConnexion: ouvrir, journal: () => {}, lireModulesActifs: () => modulesLus(fiche) }).passage();
      return { r, appels };
    };
    const pAvec = await passage(AVEC);
    assert.equal(pAvec.r.rien, 'jour_j_non_regle', 'le pont travaille (module allumé) malgré le champ');
    assert.ok(pAvec.appels.length > 0);
    assert.deepEqual(pAvec, await passage(SANS));
  });
});

describe('MJ15 champ `modules_jerome_seul` mal formé : une ligne de journal SANS valeur (code et nombre), le module reste visible', () => {
  test('MJ15 malFormesDeLaMaison compte les avertissements ; 0 si le champ est absent ou la fiche non lue', () => {
    const brut = ['affaires', ...MODULES_ACHATS];
    assert.equal(malFormesDeLaMaison({ etat: 'present', brut, jeromeSeul: MODULES_ACHATS }), 0);
    assert.equal(malFormesDeLaMaison({ etat: 'present', brut, jeromeSeul: undefined }), 0);
    assert.equal(malFormesDeLaMaison({ etat: 'absent', brut: undefined, jeromeSeul: 'x' }), 0);
    assert.equal(malFormesDeLaMaison({ etat: 'present', brut, jeromeSeul: 'achatsfactures' }), 1);
    assert.equal(malFormesDeLaMaison({ etat: 'present', brut, jeromeSeul: ['console', 'inconnu@exemple.test', 'achatsfactures'] }), 2);
  });

  test('MJ15 le vrai gestionnaire : une ligne { code, reservesMalFormes } sans valeur du champ ; aucune ligne si le champ est bien formé', async () => {
    const { journaliser } = await import('../functions/src/securite/journaux.js');
    const lignes = [];
    const s = await demarrer({ ecran: ECRAN({ modules_jerome_seul: ['valeur-secrete@exemple.test', 'console'] }), comptesTitulaires: [TITULAIRE], journal: (e) => journaliser(e, (l) => lignes.push(JSON.parse(l))) });
    assert.deepEqual(await s.lister(oauthDe(AUTRE)), ['qui_suis_je', ...NOMS_ACHATS], 'mal formé : rien de réservé');
    const mal = lignes.filter((l) => l.code === CODE_RESERVES_MAL_FORMES);
    assert.equal(mal.length, 1);
    assert.equal(mal[0].reservesMalFormes, 2);
    assert.ok(!JSON.stringify(lignes).includes('valeur-secrete') && !JSON.stringify(lignes).includes('@'), 'aucune valeur du champ dans le journal');
    const propres = [];
    const b = await demarrer({ ecran: RESERVE, comptesTitulaires: [TITULAIRE], journal: (e) => journaliser(e, (l) => propres.push(JSON.parse(l))) });
    await b.lister(oauthDe(AUTRE));
    assert.equal(propres.filter((l) => l.code === CODE_RESERVES_MAL_FORMES).length, 0);
  });
});

describe('MJ13 plateforme des clients (copies de functions-plateforme)', () => {
  test('MJ13 les copies de config.js et outils-maison.js rendent la même chose ; avec une base : jeromeSeul absent et zéro lecture', async () => {
    const copie = await import(new URL('../functions-plateforme/serveur/src/mcp/outils-maison.js', import.meta.url).href);
    const config = await import(new URL('../functions-plateforme/serveur/src/coeur/config.js', import.meta.url).href);
    const MAISON = ['affaires', 'projets', 'devis', ...MODULES_ACHATS];
    for (const [jeromeSeul, titulaire] of [[undefined, false], [MODULES_ACHATS, false], [MODULES_ACHATS, true], [['affaires'], false], ['x', false]]) {
      const reglage = { etat: 'present', brut: MAISON, jeromeSeul };
      const a = outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage, titulaire }).map((o) => o.nom);
      const b = copie.outilsDeLaMaison({ outils: OUTILS, outilsAchats: OUTILS_ACHATS, reglage, titulaire }).map((o) => o.nom);
      assert.deepEqual(b, a, JSON.stringify([jeromeSeul, titulaire]));
      assert.deepEqual(copie.reservesDeLaMaison(reglage), reservesDeLaMaison(reglage));
    }
    let lectures = 0;
    const donnees = { base: 'clients/essai', async document() { lectures += 1; return { modules: MODULES_ACHATS, modules_jerome_seul: MODULES_ACHATS }; } };
    config.viderCacheConfigurationMaison();
    assert.deepEqual(await config.lireReglageMaisonEcran(donnees), { etat: 'absent', brut: undefined, source: undefined, jeromeSeul: undefined });
    assert.deepEqual(await lireReglageMaisonEcran(donnees), { etat: 'absent', brut: undefined, source: undefined, jeromeSeul: undefined });
    assert.equal(lectures, 0);
  });
});

describe('MJ14 non-régression', () => {
  test('MJ14 lireReglageDevisEcran garde sa forme à trois clés ; lireReglageMaisonEcran lit la même fiche une seule fois', async () => {
    let lectures = 0;
    const fiche = { modules: ['devis'], source_devis: 'sql', modules_jerome_seul: ['devis'] };
    const donnees = { async document() { lectures += 1; return structuredClone(fiche); } };
    viderCacheConfigurationMaison();
    assert.deepEqual(await lireReglageMaisonEcran(donnees, { maintenant: () => 1_000 }), { etat: 'present', brut: ['devis'], source: 'sql', jeromeSeul: ['devis'] });
    assert.deepEqual(await lireReglageDevisEcran(donnees, { maintenant: () => 1_000 }), { etat: 'present', brut: ['devis'], source: 'sql' });
    assert.equal(lectures, 1, 'une seule lecture pour les deux');
    viderCacheConfigurationMaison();
    const sansModules = { async document() { return { modules_jerome_seul: ['devis'] }; } };
    assert.deepEqual(await lireReglageMaisonEcran(sansModules), { etat: 'absent', brut: undefined, source: undefined, jeromeSeul: ['devis'] });
    viderCacheConfigurationMaison();
    assert.deepEqual(await lireReglageDevisEcran(sansModules), { etat: 'absent', brut: undefined, source: undefined });
  });

  test('MJ14 maison sans le champ et CRM de Jérôme (sans `modules`) : mêmes outils qu\'avant, pour tous les jetons', async () => {
    const crm = await demarrer({ comptesTitulaires: [] });
    const ref = JSON.parse(readFileSync(new URL('./fixtures/tools-list-complet.json', import.meta.url), 'utf8')).map((t) => t.name);
    assert.deepEqual(await crm.lister(jetonStatique('complet')), ref, 'CRM de Jérôme : la liste figée du profil complet');
    assert.deepEqual(await crm.lister(oauthDe(AUTRE)), ref);
    const maison = await demarrer({ ecran: ECRAN(), comptesTitulaires: [] });
    for (const bearer of [jetonStatique('complet'), oauthDe(AUTRE), oauthDe(TITULAIRE)]) assert.deepEqual(await maison.lister(bearer), ['qui_suis_je', ...NOMS_ACHATS]);
  });
});
