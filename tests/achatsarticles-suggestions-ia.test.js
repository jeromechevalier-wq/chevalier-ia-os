// Suggestions de l'IA par le serveur, PR B (écran), brief SIA du 13/12/2026 : la boucle des vagues, les textes, la lecture des natures (frais, charges) et de la raison, le geste « C'est un article ».
// Faux réseau et fausse porte en mémoire : aucun appel réel. Chaque test commence par le numéro du critère.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { creerClient, TAILLE_PAGE } from '../js/os/supabase.js';
import { lireDonnees } from '../js/modules/achatsarticles/donnees.js';
import { jouerPasse, resultatPasse, avancement, phraseAttente, phraseDejaEnCours, phraseCout, phraseErreurPasse, passeTenue, passeAbandonnee, TEXTE_RIEN_A_RAPPROCHER, TEXTE_UN_SEUL, TEXTE_LIMITE_5000 } from '../js/modules/achatsarticles/suggestions-ia.js';
import { phraseSansEtiquette, bulleEtatEtiquettes, phraseRapprochee, phraseRefusEtiquette, nomCrayonEtiquette, messageEtiquetteNonRemise, MESSAGE_ARTICLE_QUITTE_LISTE, MESSAGE_ETIQUETTE_REMISE, TITRE_FENETRE_ETIQUETTE, PHRASE_CHANGEMENT_IMPOSSIBLE, BULLE_AUCUNE_LIGNE_RELIEE, BULLE_ETIQUETTES_PANNE, BULLE_ETIQUETTES_ABSENTES, bulleRaisonLiens, BULLES_RAISON_LIENS, DELAI_LIENS_MS } from '../js/modules/achatscommun/nature-ligne.js';
import { TEXTE_PAS_UN_ARTICLE } from '../js/modules/achatsarticles/suggestions-ia.js';

// LF-a : mots de stockage jamais montrés (mots entiers, lettres accentuées comprises : « Télécharge » n'est pas « charge »).
const MOTS_CACHES = /(?<!\p{L})(frais|charges?)(?!\p{L})/iu;

const passe = ({ articles_regardes = 0, ...plus } = {}) => ({ id: 'p1', etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, articles_total: plus.articles_total ?? 100, articles_non_regardes: (plus.articles_total ?? 100) - articles_regardes, lots_total: 4, lots_faits: 0, groupes: 0, articles_proposes: 0, hors_articles: 0, confiance_basse: 0, cout_eur: 0, lots_cout_inconnu: 0, ...plus });
const sansPause = () => Promise.resolve();
const erreur = (code) => Object.assign(new Error(code), { code });

describe('T1 la boucle des vagues', () => {
  test('T1 lancer puis continuer jusqu\'à la fin : une vague par appel, l\'avancement est rendu à chaque retour', async () => {
    const vues = [];
    const api = { lancer: async () => ({ passe: passe({ articles_regardes: 30 }) }), continuer: async () => ({ passe: passe({ etat: 'terminee', articles_regardes: 100, lots_faits: 4 }) }), etat: async () => ({ passe: passe() }), arreter: async () => ({}) };
    const r = await jouerPasse({ api, surProgres: (p) => vues.push(100 - p.articles_non_regardes), pause: sansPause });
    assert.equal(r.issue, 'finie');
    assert.deepEqual(vues, [30, 100]);
  });
  test('T1 aucun article libre : issue « vide », aucun appel de plus', async () => {
    let n = 0;
    const r = await jouerPasse({ api: { lancer: async () => ({ passe: null }), continuer: async () => { n += 1; }, etat: async () => ({}), arreter: async () => ({}) }, pause: sansPause });
    assert.equal(r.issue, 'vide'); assert.equal(n, 0);
  });
  test('T1 « Arrêter » : la passe est arrêtée entre deux vagues (jamais au milieu)', async () => {
    let arret = false; let continuer = 0;
    const api = { lancer: async () => ({ passe: passe() }), continuer: async () => { continuer += 1; arret = true; return { passe: passe({ lots_faits: 1 }) }; }, arreter: async () => ({ passe: passe({ etat: 'arretee' }) }), etat: async () => ({}) };
    const r = await jouerPasse({ api, arretDemande: () => arret, pause: sansPause });
    assert.equal(continuer, 1); assert.equal(r.passe.etat, 'arretee');
  });
  test('T1 plafond atteint : la boucle s\'arrête avec l\'état « plafond » (une NOUVELLE demande relance)', async () => {
    const api = { lancer: async () => ({ passe: passe() }), continuer: async () => ({ passe: passe({ etat: 'plafond', articles_regardes: 40 }) }), etat: async () => ({}), arreter: async () => ({}) };
    assert.equal((await jouerPasse({ api, pause: sansPause })).passe.etat, 'plafond');
  });
});

describe('T2 les coupures', () => {
  test('T2 une demande déjà en cours (409 passe_en_cours au lancement) : l\'état est lu, issue « ailleurs », rien n\'est relancé', async () => {
    let continuer = 0;
    const api = { lancer: async () => { throw erreur('passe_en_cours'); }, etat: async () => ({ passe: passe({ lancee_par: 'a@x.invalid' }) }), continuer: async () => { continuer += 1; }, arreter: async () => ({}) };
    const r = await jouerPasse({ api, pause: sansPause });
    assert.equal(r.issue, 'ailleurs'); assert.equal(r.passe.id, 'p1'); assert.equal(continuer, 0);
  });
  test('T2 coupure du réseau : on lit l\'état (jamais « continuer » à l\'aveugle), on attend la fin de la vague, puis on continue', async () => {
    const appels = [];
    let k = 0;
    const api = {
      lancer: async () => ({ passe: passe() }),
      continuer: async () => { appels.push('continuer'); k += 1; if (k === 1) throw erreur('reseau'); return { passe: passe({ etat: 'terminee' }) }; },
      etat: async () => { appels.push('etat'); return { passe: passe({ vague_en_cours: appels.filter((a) => a === 'etat').length < 2 }) }; }, arreter: async () => ({}),
    };
    const r = await jouerPasse({ api, pause: sansPause });
    assert.deepEqual(appels.slice(0, 4), ['continuer', 'etat', 'etat', 'continuer']);
    assert.equal(r.issue, 'finie');
  });
  test('T2 une vague qui ne finit jamais : après 2 minutes de lecture, « interrompue » (la passe reste en base ; une nouvelle demande repart des articles pas encore regardés)', async () => {
    const api = { lancer: async () => ({ passe: passe() }), continuer: async () => { throw erreur('passe_en_cours'); }, etat: async () => ({ passe: passe({ vague_en_cours: true }) }), arreter: async () => ({}) };
    assert.equal((await jouerPasse({ api, pause: sansPause })).issue, 'interrompue');
  });
  test('T2 un autre refus (ia_non_reglee, trop_de_passes…) remonte avec son code ; chaque code a sa phrase', async () => {
    await assert.rejects(jouerPasse({ api: { lancer: async () => { throw erreur('ia_non_reglee'); } }, pause: sansPause }), { code: 'ia_non_reglee' });
    for (const c of ['ia_non_reglee', 'ia_refusee', 'trop_de_passes', 'non_installe', 'action_inconnue', 'passe_finie']) assert.ok(phraseErreurPasse(c), c);
    assert.equal(phraseErreurPasse('autre'), null);
    assert.match(phraseErreurPasse('action_inconnue'), /pas disponibles sur ce serveur/);
  });
  test('T2 bail tenu = une autre fenêtre travaille (bouton grisé) ; bail expiré = la passe s\'est arrêtée (nouvelle demande possible)', () => {
    assert.equal(passeTenue(passe()), true); assert.equal(passeAbandonnee(passe()), false);
    assert.equal(passeTenue(passe({ bail_tenu: false })), false); assert.equal(passeAbandonnee(passe({ bail_tenu: false })), true);
    assert.equal(passeTenue(passe({ etat: 'terminee' })), false);
  });
});

describe('T3 les textes', () => {
  test('T3 avancement : jamais plus que le total, nombres exacts', () => {
    assert.deepEqual(avancement({ ...passe(), articles_non_regardes: -5 }), { total: 100, regardes: 100, nonRepondus: 0, reste: 0 });
    assert.deepEqual(avancement(passe({ articles_regardes: 60 })), { total: 100, regardes: 60, nonRepondus: 0, reste: 40 });
    assert.deepEqual(avancement(passe({ etat: 'terminee', articles_regardes: 90 })), { total: 100, regardes: 90, nonRepondus: 10, reste: 0 });
  });
  test('T3 attente : étape k sur environ m, articles regardés sur le total, rien n\'est validé sans toi', () => {
    assert.match(phraseAttente(passe({ articles_regardes: 60, lots_faits: 1 })), /Étape 2 sur environ 4 : 60 articles regardés sur 100\. Rien n’est validé sans toi\./);
  });
  test('T3 déjà en cours : qui (moi = « toi »), quand, où elle en est', () => {
    const p = passe({ lancee_par: 'Alex.Dupont@exemple.invalid', cree_le: '2026-12-13T09:05:00Z', articles_regardes: 30 });
    assert.match(phraseDejaEnCours(p, 'alex.dupont@exemple.invalid'), /lancée par toi/);
    assert.match(phraseDejaEnCours(p, 'autre@exemple.invalid'), /Une demande est déjà en cours \(lancée par .+ à \d\d:\d\d\) : 30 articles regardés sur 100/);
    assert.match(phraseDejaEnCours(passe(), ''), /^Une demande est déjà en cours : 0 article regardé sur 100/);
  });
  test('T3 fin complète : groupes, articles, sans équivalent, confiance basse, « Vérifie-les », coût approximatif', () => {
    const r = resultatPasse(passe({ etat: 'terminee', articles_regardes: 100, groupes: 5, articles_proposes: 12, confiance_basse: 2, cout_eur: 0.1234 }));
    assert.match(r.lignes[0], /^L’IA a regardé tes 100 articles pas encore rapprochés\. Elle propose 5 articles internes \(12 articles fournisseurs\)\./);
    assert.match(r.lignes[0], /88 articles ont trouvé aucun équivalent|88 articles n’ont trouvé aucun équivalent/);
    assert.match(r.lignes[0], /2 propositions sont de confiance basse/);
    assert.equal(r.verifier, true);
    assert.match(phraseCout(r.cout), /^Coût de cette demande : environ 0,12 €$/);
  });
  test('T3 fin partielle : plafond (avec le montant), arrêt, articles non répondus, limite de 5 000, lignes laissées de côté : jamais omises', () => {
    const plaf = resultatPasse(passe({ etat: 'plafond', articles_regardes: 40, groupes: 1, articles_proposes: 2, hors_articles: 3 }));
    assert.ok(plaf.lignes.some((l) => /plafond de coût \(2,00 €\)\. Il reste 60 articles/.test(l)));
    assert.ok(plaf.lignes.includes('3 lignes qui ne sont pas des articles ont été laissées de côté : elles restent sur leur facture et ne se rapprochent pas.'));
    assert.ok(plaf.lignes.every((l) => !MOTS_CACHES.test(l)));
    assert.ok(resultatPasse(passe({ etat: 'arretee', articles_regardes: 30 })).lignes.some((l) => /La demande a été arrêtée : 70 articles n’ont pas été regardés/.test(l)));
    assert.ok(resultatPasse(passe({ etat: 'terminee', articles_regardes: 90 })).lignes.some((l) => /n’a pas répondu pour 10 articles/.test(l)));
    assert.ok(resultatPasse({ ...passe({ etat: 'terminee', articles_regardes: 100 }), limite_atteinte: true }).lignes.includes(TEXTE_LIMITE_5000));
  });
  test('T3 aucun groupe, un seul article, rien à rapprocher', () => {
    assert.match(resultatPasse(passe({ etat: 'terminee', articles_regardes: 100 })).lignes[0], /n’a trouvé aucun article interne/);
    assert.equal(resultatPasse(passe({ etat: 'terminee', articles_total: 1, articles_regardes: 1 })).lignes[0], TEXTE_UN_SEUL);
    assert.deepEqual(resultatPasse(null).lignes, [TEXTE_RIEN_A_RAPPROCHER]);
  });
  test('T3 (relecture I3) les frais signalés par l\'IA ne sont pas « à rapprocher » ; coût partiel dit partiel ; phrase des lignes laissées de côté même sans passe', () => {
    const r = resultatPasse(passe({ etat: 'terminee', articles_regardes: 100, groupes: 1, articles_proposes: 12, hors_articles: 10 }));
    assert.match(r.lignes[0], /78 articles n’ont trouvé aucun équivalent/);
    const part = resultatPasse(passe({ etat: 'terminee', articles_regardes: 100, lots_cout_inconnu: 3, cout_eur: 0.04 }));
    assert.equal(phraseCout(part.cout), 'Coût de cette demande : au moins 0,04 € (le prix de 3 appels n’est pas connu)');
    const nul = resultatPasse(passe({ etat: 'plafond', articles_regardes: 0, lots_cout_inconnu: 2, cout_eur: 0, engage_eur: 2 }));
    assert.equal(phraseCout(nul.cout), 'Coût de cette demande : non connu');
    assert.ok(nul.lignes[0].startsWith('L’IA n’a répondu pour aucun article'));
    assert.ok(resultatPasse(null, { triees: 40 }).lignes.some((l) => /^40 lignes qui ne sont pas des articles ont été laissées de côté/.test(l)));
    assert.ok(resultatPasse(null, { triees: 1 }).lignes.includes('1 ligne qui n’est pas un article a été laissée de côté : elle reste sur sa facture et ne se rapproche pas.'));
    assert.equal(TEXTE_PAS_UN_ARTICLE, 'Ce n’est pas un article ? Les lignes sans étiquette « Article » restent sur leur facture, pas dans cette liste.');
    assert.ok(!MOTS_CACHES.test(TEXTE_PAS_UN_ARTICLE));
  });
  test('T3 coût inconnu : jamais inventé, dit « non connu »', () => {
    const r = resultatPasse(passe({ etat: 'terminee', articles_regardes: 100, lots_cout_inconnu: 2, cout_eur: 0 }));
    assert.equal(r.cout.euros, null); assert.equal(phraseCout(r.cout), 'Coût de cette demande : non connu');
  });
});

describe('T4 frais et charges : lecture, exclusion, bulle', () => {
  const BASE = ['https', '://base-essai.invalid'].join('');
  const connexion = () => ({ adresseBase: BASE, clePublique: 'cle-inventee', espace: 'essai', webhooks: {} });
  function reseau(tables) {
    return async (url) => {
      const u = new URL(url); const nom = u.pathname.replace('/rest/v1/', '');
      const r = (status, corps, en = {}) => ({ ok: status < 300, status, headers: { get: (n) => en[n] ?? null }, json: async () => corps });
      if (!Object.hasOwn(tables, nom)) return r(404, { message: 'introuvable' });
      let l = tables[nom];
      for (const [cle, val] of u.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
        const [op, ...reste] = val.split('.'); const v = reste.join('.');
        if (op === 'in') { const liste = JSON.parse(`[${v.slice(1, -1)}]`); l = l.filter((x) => liste.includes(x[cle])); } else if (op === 'eq') l = l.filter((x) => String(x[cle]) === v);
      }
      const d = Number(u.searchParams.get('offset') ?? 0); const t = Number(u.searchParams.get('limit') ?? TAILLE_PAGE); const page = l.slice(d, d + t);
      return r(200, page, { 'Content-Range': `${page.length ? d : '*'}-${d + page.length - 1}/${l.length}` });
    };
  }
  const tables = (plus = {}) => ({
    fournisseurs: [{ id: 'f1', nom: 'Bois du Sud' }],
    articles_fournisseur: [{ id: 'a1', fournisseur_id: 'f1', reference: 'R1', designation: 'Planche', unite: 'u', created_at: '2026-01-02T10:00:00Z' }, { id: 'a2', fournisseur_id: 'f1', reference: null, designation: 'Frais de port', unite: 'u', created_at: '2026-01-03T10:00:00Z' }, { id: 'a3', fournisseur_id: 'f1', reference: null, designation: 'Colle', unite: 'u', created_at: '2026-01-04T10:00:00Z' }],
    articles_reference: [], rapprochements_articles: [],
    factures: [{ id: 'fa1', statut: 'acceptee', type_document: 'facture', date_facture: '2026-03-01', created_at: '2026-03-02T10:00:00Z' }],
    lignes_facture: [{ id: 'l1', article_fournisseur_id: 'a1', quantite: 1, montant_ht: 10, facture_id: 'fa1' }, { id: 'l2', article_fournisseur_id: 'a2', quantite: 1, montant_ht: 15, facture_id: 'fa1' }],
    ...plus,
  });
  const client = (t) => creerClient({ lireConnexion: connexion, obtenirBadge: async () => ({ jeton: 'b', claims: { role: 'authenticated', espace_base: 'essai' } }), fetchImpl: reseau(t) });
  test('T4 un article de nature frais ou charge n\'est plus listé ; ses lignes non plus ; le décompte est exact ; la raison est lue', async () => {
    const d = await lireDonnees(client(tables({ v_articles_nature: [{ article_fournisseur_id: 'a2', nature: 'frais', origine: 'regle', raison: 'frais de port' }], v_suggestions_ia_raisons: [{ article_fournisseur_id: 'a3', article_reference_id: 'r9', raison_ia: 'même colle', confiance_ia: 'haute' }] })));
    assert.deepEqual(d.articles.map((a) => a.id), ['a1', 'a3']);
    assert.ok(!d.lignes.some((l) => l.article_fournisseur_id === 'a2'));
    assert.equal(d.horsArticles, 1); assert.equal(d.naturesLues, true);
    assert.equal(d.raisons.get('a3').raison, 'même colle');
  });
  test('T4 (relecture B1) garderHorsArticles : les fiches et les exports gardent le frais ; la liste de l\'écran le masque', async () => {
    const t = tables({ v_articles_nature: [{ article_fournisseur_id: 'a2', nature: 'frais', origine: 'regle', raison: 'frais de port' }] });
    assert.ok(!(await lireDonnees(client(t))).articles.some((a) => a.id === 'a2'));
    const tout = await lireDonnees(client(t), { garderHorsArticles: true });
    assert.ok(tout.articles.some((a) => a.id === 'a2') && tout.lignes.some((l) => l.article_fournisseur_id === 'a2'));
  });
  test('T4 dans le doute c\'est un article : un article déjà rapproché reste listé, même classé frais', async () => {
    const d = await lireDonnees(client(tables({ v_articles_nature: [{ article_fournisseur_id: 'a1', nature: 'frais', origine: 'ia', raison: 'x' }], rapprochements_articles: [{ article_fournisseur_id: 'a1', article_reference_id: 'r1', coefficient: '1', valide_le: '2026-02-01T10:00:00Z', valide_par: 'x', suggere_par_ia: false }], articles_reference: [{ id: 'r1', nom: 'Planche', unite_reference: 'u', actif: true }] })));
    assert.ok(d.articles.some((a) => a.id === 'a1')); assert.equal(d.horsArticles, 0);
  });
  test('T4 vue absente (base Supabase ou migration pas installée) : l\'écran charge comme avant, rien n\'est caché', async () => {
    const d = await lireDonnees(client(tables()));
    assert.equal(d.articles.length, 3); assert.equal(d.horsArticles, 0); assert.equal(d.naturesLues, false); assert.equal(d.raisons.size, 0);
  });
  test('A-11 phraseSansEtiquette : la raison sous la case « Article » décochée, sans jamais les mots de stockage', () => {
    // tri automatique, mot du début de la désignation (les deux formes gardées en base)
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'libellé de frais : « port »' }), 'Pas un article d’après le tri automatique : la désignation commence par « port ».');
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'libellé de charge : « abonnement »' }), 'Pas un article d’après le tri automatique : la désignation commence par « abonnement ».');
    // réglage « Autre chose » du fournisseur (écrit par la vue de 110)
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'le fournisseur est réglé sur « Autre chose »' }), 'Pas un article : ce fournisseur est réglé sur « Autre chose » (fiche du fournisseur).');
    // autre raison du tri : telle quelle ; un mot caché qui resterait : la phrase seule
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'ligne sans quantité ni prix unitaire' }), 'Pas un article d’après le tri automatique : ligne sans quantité ni prix unitaire.');
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'ligne de frais divers' }), 'Pas un article d’après le tri automatique.');
    // (relecture Fable) le mot du début est lui-même un mot caché : la phrase seule
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'libellé de frais : « frais »' }), 'Pas un article d’après le tri automatique.');
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: 'libellé de charge : « charges »' }), 'Pas un article d’après le tri automatique.');
    // IA : texte libre affiché tel quel
    assert.equal(phraseSansEtiquette({ origine: 'ia', raison: 'éco-contribution.' }), 'Pas un article d’après l’IA : éco-contribution.');
    // IA : un mot caché dans sa raison (« jamais » à l'écran) : la phrase seule
    assert.equal(phraseSansEtiquette({ origine: 'ia', raison: 'frais de port' }), 'Pas un article d’après l’IA.');
    assert.equal(phraseSansEtiquette({ origine: 'ia', raison: 'Charge mensuelle' }), 'Pas un article d’après l’IA.');
    // choix d'une personne, ou aucune raison : rien de plus
    assert.equal(phraseSansEtiquette({ origine: 'personne', raison: 'peu importe' }), null);
    assert.equal(phraseSansEtiquette({ origine: 'regle', raison: null }), null);
    assert.equal(phraseSansEtiquette({}), null);
    for (const r of ['libellé de frais : « port »', 'libellé de charge : « abonnement »', 'libellé de frais : « frais »', 'le fournisseur est réglé sur « Autre chose »', 'frais fixes', 'charges']) {
      for (const origine of ['regle', 'ia']) {
        const p = phraseSansEtiquette({ origine, raison: r });
        assert.ok(p && !MOTS_CACHES.test(p), p);
      }
    }
  });
  test('A-2 bulle de la ligne d\'état « Étiquette « Article » : – ⓘ » (aucune quand tout est lu)', () => {
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 0, total: 3 }), null);
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 3, total: 3 }), BULLE_AUCUNE_LIGNE_RELIEE);
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 2, total: 5 }), '2 lignes de cette facture ne sont reliées à aucun article : pour elles, on ne peut pas dire si ce sont des articles.');
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 1, total: 5 }), '1 ligne de cette facture n’est reliée à aucun article : pour elle, on ne peut pas dire si c’est un article.');
    assert.equal(bulleEtatEtiquettes({ etat: 'panne', inconnues: 0, total: 2 }), BULLE_ETIQUETTES_PANNE);
    assert.equal(bulleEtatEtiquettes({ etat: 'absente', inconnues: 0, total: 2 }), BULLE_ETIQUETTES_ABSENTES);
    assert.equal(phraseRapprochee('Parpaing 20'), 'Cet article est rapproché de « Parpaing 20 » : défais d’abord ce rapprochement, puis retire l’étiquette.');
    assert.match(phraseRapprochee(''), /^Cet article est déjà rangé dans un article interne/);
  });
});

describe('T2 (relecture I1, I2) la boucle attend quand tout échoue et traite un 500 comme une coupure', () => {
  const sansPause = async () => {};
  const erreur = (code) => Object.assign(new Error(code), { code });
  test('I1 vague « tout_echoue » : une pause (attente conseillée, 60 s au plus) avant la vague suivante, jamais deux appels coup sur coup', async () => {
    const pauses = [];
    const etats = [{ etat: 'en_cours', id: 'p1' }, { etat: 'en_cours', id: 'p1' }, { etat: 'terminee', id: 'p1' }];
    let k = 0;
    const api = { lancer: async () => ({ passe: { etat: 'en_cours', id: 'p1' }, vague: { tout_echoue: true, attente_conseillee_s: 15 } }),
      continuer: async () => { k += 1; return { passe: etats[k], vague: { tout_echoue: k === 1, attente_conseillee_s: 500 } }; }, etat: async () => ({}), arreter: async () => ({}) };
    const r = await jouerPasse({ api, pause: async (ms) => { pauses.push(ms); } });
    assert.equal(r.issue, 'finie');
    assert.deepEqual(pauses, [15000, 60000]);
  });
  test('I2 un 500 ou un 504 (code « refus » ou « echec ») pendant une vague : on relit l\'état au lieu de s\'arrêter sur « la base a un souci »', async () => {
    for (const code of ['refus', 'echec', 'delai']) {
      let appelEtat = 0; let k = 0;
      const api = { lancer: async () => ({ passe: { etat: 'en_cours', id: 'p1' } }),
        continuer: async () => { k += 1; if (k === 1) throw erreur(code); return { passe: { etat: 'terminee', id: 'p1' } }; },
        etat: async () => { appelEtat += 1; return { passe: { etat: 'en_cours', id: 'p1', vague_en_cours: false } }; }, arreter: async () => ({}) };
      const r = await jouerPasse({ api, pause: sansPause });
      assert.equal(r.issue, 'finie', code); assert.ok(appelEtat >= 1, code);
    }
  });
  test('I1 rien à regarder : `triees` (lignes triées par le code) est rendu pour la phrase des lignes laissées de côté', async () => {
    const r = await jouerPasse({ api: { lancer: async () => ({ passe: null, lignes_triees_par_le_code: 40 }), etat: async () => ({}), continuer: async () => ({}), arreter: async () => ({}) }, pause: sansPause });
    assert.deepEqual([r.issue, r.triees], ['vide', 40]);
  });
});

describe('LF-d la raison précise des lignes non reliées (vue v_factures_liens_articles, 114)', () => {
  const lue = '2026-12-16T10:00:00Z';
  const t0 = Date.parse(lue);
  test('LF-d chaque raison de la vue a sa bulle, sans les mots cachés ni « acceptée » / « refusée »', () => {
    assert.equal(bulleRaisonLiens('fournisseur_inconnu'), 'Le fournisseur de cette facture n’est pas encore connu : ses lignes ne sont reliées à aucun article.');
    assert.equal(bulleRaisonLiens('ligne_sans_designation'), 'Une ligne sans désignation ne peut pas être reliée à un article.');
    assert.equal(bulleRaisonLiens('facture_rejetee'), 'Facture rejetée : ses lignes ne sont reliées à aucun article.');
    for (const texte of Object.values(BULLES_RAISON_LIENS)) assert.doesNotMatch(texte, /(?<!\p{L})(frais|charges?|accept\p{L}*|refus\p{L}*)(?!\p{L})/iu, texte);
  });
  test('LF-d « en_attente » : « dans quelques minutes » pour une facture lue il y a moins de 15 minutes, sinon null (la bulle générale : la cause n’est pas connue)', () => {
    assert.equal(bulleRaisonLiens('en_attente', { lueLe: lue, maintenant: t0 + 2 * 60 * 1000 }), 'Ces lignes vont être reliées à leurs articles dans quelques minutes : recharge la page.');
    assert.equal(bulleRaisonLiens('en_attente', { lueLe: lue, maintenant: t0 + DELAI_LIENS_MS + 1 }), null);
    assert.equal(bulleRaisonLiens('en_attente', { lueLe: null, maintenant: t0 }), BULLES_RAISON_LIENS.en_attente, 'date illisible : la promesse courte');
  });
  test('LF-d raison absente ou inconnue : null (la bulle générale de LF-a reste) ; bulleEtatEtiquettes prend la raison quand elle est connue', () => {
    for (const r of [null, undefined, '', 'autre_chose', 'toString']) assert.equal(bulleRaisonLiens(r), null, String(r));
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 3, total: 3, raisonLiens: null }), BULLE_AUCUNE_LIGNE_RELIEE);
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 3, total: 3, raisonLiens: 'en_attente', lueLe: lue, maintenant: t0 + 60 * 60 * 1000 }), BULLE_AUCUNE_LIGNE_RELIEE, 'en attente depuis longtemps : la bulle générale');
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 1, total: 3, raisonLiens: 'ligne_sans_designation' }), BULLES_RAISON_LIENS.ligne_sans_designation);
    assert.equal(bulleEtatEtiquettes({ etat: 'ok', inconnues: 0, total: 3, raisonLiens: 'en_attente' }), null, 'tout est relié : pas de ligne d’état');
    assert.equal(bulleEtatEtiquettes({ etat: 'panne', inconnues: 0, total: 3, raisonLiens: 'en_attente' }), BULLE_ETIQUETTES_PANNE);
  });
});

describe('LF-c textes du crayon ✎ « Article » de la liste Articles', () => {
  test('LF-c C-1 C-3 C-5 textes : nom du crayon, titre, messages, refus (phrase du serveur ou repli), jamais les mots de stockage', () => {
    assert.equal(nomCrayonEtiquette(' Planche sapin 27 '), 'Étiquette « Article » : Planche sapin 27');
    assert.equal(TITRE_FENETRE_ETIQUETTE, 'Étiquette de l’article');
    assert.equal(MESSAGE_ARTICLE_QUITTE_LISTE, 'Étiquette « Article » retirée : cet article quitte la liste. Il reste sur ses factures.');
    assert.equal(phraseRefusEtiquette({ code: 'personne_obligatoire', message: 'Seule une personne peut faire ce choix.' }), 'Seule une personne peut faire ce choix.');
    assert.equal(phraseRefusEtiquette({ code: 'reseau', message: 'fetch failed' }), PHRASE_CHANGEMENT_IMPOSSIBLE);
    assert.equal(phraseRefusEtiquette(null), PHRASE_CHANGEMENT_IMPOSSIBLE);
    assert.equal(messageEtiquetteNonRemise({ code: 'reseau' }), 'L’étiquette « Article » n’a pas pu être remise. Le changement n’a pas pu être fait.');
    for (const t of [MESSAGE_ARTICLE_QUITTE_LISTE, MESSAGE_ETIQUETTE_REMISE, TITRE_FENETRE_ETIQUETTE, nomCrayonEtiquette('x'), messageEtiquetteNonRemise(null)]) assert.doesNotMatch(t, MOTS_CACHES);
  });
});
