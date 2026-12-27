// Suggestions de l'IA par le serveur (brief SIA du 13/12/2026) : la porte `suggestions_articles` (functions/src/base/suggestions-articles.js). Faux PostgreSQL en mémoire, FAUX client d'IA : JAMAIS le vrai service,
// aucun réseau. Données INVENTÉES (exemple.test). Les critères de la base sont dans outils/base/tests/90_suggestions_ia.sql. Chaque test commence par le numéro du critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, UTILISATEUR_ROBOT_LECTURE } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { creerServiceSuggestions, ACTION_SUGGESTIONS, MESSAGES, PLAFOND_PASSE_EUR, SQL_PRIX_VALIDES } from '../functions/src/base/suggestions-articles.js';
const LECTURE_PRIX = 'from public.rapprochements_articles r join public.lignes_facture l';
import { nomSecretLecture } from '../functions/src/base/lecture-courrier.js';
import { OUTILS_ACHATS, lire_suggestions_articles_achat, lancer_suggestions_articles_achat } from '../functions/src/mcp/outils/achats.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const ALICE = 'alice@exemple.test';
const CLE_IA = 'cle-ia-secrete-essai';
const ECRAN = { voie: 'navigateur', email: ALICE };
const ID = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const PASSE = '99999999-9999-4999-8999-999999999999';
const refuse = (statut, code) => (e) => e.statut === statut && e.code === code && !/exemple|mdp-essai|alice|cle-ia/i.test(String(e.message));

/** Les articles libres : « Ciment gris sac N kg » (famille 1) et « Tube PVC N mm » (famille 2). */
const articlesDe = (n) => Array.from({ length: n }, (_, i) => ({
  article_fournisseur_id: ID(i + 1), designation: i % 2 ? `Tube PVC evacuation ${30 + i} mm` : `Ciment gris sac ${20 + i} kg`, unite: i % 2 ? 'u' : 'sac',
  prix_unitaire_ht: 10 + i, nb_lignes: 2, depense_ht: 1000 - i, regarde_le: null,
}));

/** Faux `pg` : l'état d'une passe et de ses lots en mémoire ; chaque requête est reconnue par son texte. */
function fausseBase({ installe = true, articles = articlesDe(6), passe = null, lots = [], passesDuJour = 0, verrou = true, trier = [], erreurSur = null, erreur = null, groupeEcrits = 2, erreurGroupe = null,
  contexte = { references: [], exemples: [], refus: [] }, prixValides = [] } = {}) {
  const e = { passe, lots: [...lots], articles, ecrits: [], journal: [], roles: [], propositions: [], couts: [], groupes: [], nouvellePasse: null, finis: [], prixLus: [] };
  let role = null;
  const rowPasse = () => (e.passe ? { ...e.passe } : undefined);
  const ouvrir = async () => ({
    async interroger(sql, v) {
      e.journal.push({ sql, v, role });
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^set local role (\w+)/.test(sql)) { role = sql.match(/^set local role (\w+)/)[1]; e.roles.push(role); return { rows: [] }; }
      if (/^(begin|commit|rollback|savepoint|release|set constraints)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (erreurSur && sql.includes(erreurSur)) throw erreur ?? Object.assign(new Error('détail interne alice@exemple.test mdp-essai'), { code: '57P01' });
      if (sql.includes('to_regclass')) return { rows: [{ installe }] };
      if (sql.includes('pg_try_advisory_xact_lock')) return { rows: [{ pris: verrou }] };
      if (sql.includes("p.etat = 'en_cours' limit 1")) return { rows: e.passe && e.passe.etat === 'en_cours' ? [rowPasse()] : [] };
      if (sql.includes('where p.id = $1::uuid for update')) return { rows: e.passe && e.passe.id === v[0] ? [rowPasse()] : [] };
      if (sql.includes('as lots_faits')) {
        if (!e.passe || e.passe.id !== v[0]) return { rows: [] };
        const faits = e.lots.filter((l) => l.etat === 'fait');
        return { rows: [{ ...e.passe, cout_eur: faits.reduce((s, l) => s + (l.cout_eur ?? 0), 0), lots_faits: faits.length, lots_cout_inconnu: faits.filter((l) => l.cout_eur === null).length }] };
      }
      if (sql.includes('order by (p.etat = ')) return { rows: e.passe ? [{ id: e.passe.id }] : [] };
      if (sql.includes('from public.suggestions_ia_passes p where (p.cree_le')) return { rows: [{ n: passesDuJour }] };
      if (sql.startsWith("update public.suggestions_ia_passes set etat = 'abandonnee'")) { e.passe = { ...e.passe, etat: 'abandonnee' }; return { rows: [] }; }
      if (sql.startsWith('update public.suggestions_ia_passes set etat = $2')) { e.passe = { ...e.passe, etat: v[1], vague_en_cours: false }; e.finis.push(v[1]); return { rows: [] }; }
      if (sql.includes('from public.articles_a_trier_nature')) return { rows: trier };
      if (sql.includes('proposer_nature_article')) { e.propositions.push(v); return { rows: [{ ecrit: true }] }; }
      if (sql.includes('select exists (select 1 from public.articles_a_suggerer')) return { rows: [{ reste: restants().length > 0 }] };
      if (sql.includes('from public.articles_a_suggerer')) return { rows: restants() };
      if (sql.startsWith('insert into public.suggestions_ia_passes')) {
        e.nouvellePasse = v;
        e.passe = { id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: v[2], modele: v[3], articles_total: v[4], lots_total: v[5], limite_atteinte: v[6], groupes: 0, articles_proposes: 0, ecartes: 0, hors_articles: 0, confiance_basse: 0, cree_le: new Date() };
        return { rows: [{ id: PASSE }] };
      }
      if (sql.includes('from public.suggestions_ia_lots l where l.passe_id')) return { rows: e.lots.map((l) => ({ ...l })) };
      if (sql.startsWith("update public.suggestions_ia_lots set etat = 'a_refaire'")) { for (const l of e.lots) if (l.perime) l.etat = 'a_refaire'; return { rows: [] }; }
      if (sql.includes('group by la.article_fournisseur_id')) return { rows: [] };
      if (sql.startsWith('insert into public.suggestions_ia_lots (')) {
        const l = { id: `lot-${e.lots.length + 1}`, rang: v[1], essai: v[2], source_ref: v[3], cout_engage_eur: v[4], cout_eur: null, etat: 'reserve', articles: [] };
        e.lots.push(l);
        return { rows: [{ id: l.id }] };
      }
      if (sql.startsWith('insert into public.suggestions_ia_lots_articles')) { e.lots.find((l) => l.id === v[0]).articles.push(v[2]); return { rows: [] }; }
      if (sql.startsWith('update public.suggestions_ia_passes set vague_fin_le = now()')) { e.passe = { ...e.passe, vague_en_cours: true }; return { rows: [] }; }
      if (sql.includes('contexte_suggestion')) return { rows: [{ contexte }] };
      if (sql.includes('from public.rapprochements_articles r join public.lignes_facture l')) { e.prixLus.push({ sql, v }); return { rows: prixValides.filter((x) => v[0].includes(x.article_reference_id)) }; }
      if (sql.includes('suggerer_groupe_ia')) {
        if (erreurGroupe) throw erreurGroupe;
        e.groupes.push(v);
        return { rows: [{ r: { ecrits: groupeEcrits } }] };
      }
      if (sql.startsWith('update public.suggestions_ia_lots set etat = $2')) { Object.assign(e.lots.find((l) => l.id === v[0]), { etat: v[1], cout_eur: v[2], taux: v[3], jetons_entree: v[5], jetons_sortie: v[6], nb_groupes: v[8], coupee: v[9] }); return { rows: [] }; }
      if (sql.startsWith('update public.suggestions_ia_passes set groupes = groupes + $2')) {
        e.passe = { ...e.passe, groupes: e.passe.groupes + v[1], articles_proposes: e.passe.articles_proposes + v[2], ecartes: e.passe.ecartes + v[3], hors_articles: e.passe.hors_articles + v[4], confiance_basse: e.passe.confiance_basse + v[5], vague_en_cours: false };
        return { rows: [] };
      }
      if (sql.startsWith('insert into public.couts_ia')) { e.couts.push({ v, role }); return { rows: [] }; }
      if (sql.startsWith('select count(*)::int as n from public.suggestions_ia_lots')) return { rows: [{ n: e.lots.filter((l) => v[0].includes(l.id) && l.etat === 'fait').length }] };
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const prisEnLots = () => new Set(e.lots.filter((l) => ['reserve', 'fait'].includes(l.etat)).flatMap((l) => l.articles));
  const restants = () => e.articles.filter((a) => !prisEnLots().has(a.article_fournisseur_id));
  const ouvertures = () => e.journal.filter((j) => /^begin/.test(j.sql)).length;
  return { ouvrir, e, ouvertures, sqls: () => e.journal.map((j) => j.sql) };
}

/** Faux client d'IA : rend ce que `reponse(appel)` décide ; garde chaque appel. */
function fauxClient(reponse) {
  const appels = [];
  return { appels, creerClient: ({ cle }) => { appels.push({ cle }); return { async completer(a) { appels.push(a); return reponse(a); } }; } };
}
const reponseGroupe = (n1 = 1, n2 = 3) => ({
  texte: `{"nom_reference":"Ciment gris","unite_reference":"kg","raison":"même ciment, autre sac","confiance":"moyenne","articles":[{"n":${n1},"contenu":25},{"n":${n2},"contenu":35}]}`,
  jetons_entree: 1200, jetons_sortie: 150, cout_dollars: 0.1, duree_ms: 2500, tronquee: false, id: 'gen-essai-1', modele: 'anthropic/claude-sonnet-5.5',
});

function service({ base = fausseBase(), ia = fauxClient(() => reponseGroupe()), secret = CLE_IA, plafond = null, configuration = async () => CONFIG } = {}) {
  const evenements = []; const secretsLus = [];
  const s = creerServiceSuggestions({
    lireConfiguration: configuration, ouvrirConnexion: base.ouvrir, creerClient: ia.creerClient, lirePlafond: plafond ? async () => plafond : null,
    lireSecret: async (nom) => { secretsLus.push(nom); return secret; }, journal: (e) => evenements.push(e), maintenant: () => 1_800_000_000_000, delaiRepriseBaseMs: 0,
  });
  return { s, base, ia, evenements, secretsLus };
}
const demande = (etape, plus = {}) => ({ action: ACTION_SUGGESTIONS, etape, ...plus });

describe('S1 lancer une passe : la première vague (un lot)', () => {
  test('S1 lancer : une passe naît, un lot de la première vague est envoyé à l\'IA, le groupe est écrit AVEC sa raison, sa confiance et la passe ; rien n\'est validé', async () => {
    const p = service();
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.ok, true);
    assert.equal(r.passe.id, PASSE);
    assert.equal(r.passe.articles_total, 6);
    assert.equal(r.vague.lots, 1);
    assert.equal(r.vague.groupes, 1);
    assert.equal(r.vague.articles_proposes, 2);
    assert.equal(p.base.e.groupes.length, 1);
    const [nom, unite, membres, raison, confiance, passe, qui] = p.base.e.groupes[0];
    assert.deepEqual([nom, unite, raison, confiance, passe, qui], ['Ciment gris', 'kg', 'même ciment, autre sac', 'moyenne', PASSE, ALICE]);
    assert.deepEqual(JSON.parse(membres).map((m) => m.coefficient), [0.04, 0.0285714], 'C4 : l\'IA donne le contenu (25, 35), la porte écrit 1 ÷ contenu');
    assert.ok(p.base.sqls().every((q) => !/valide_le|update public.rapprochements/i.test(q)), 'jamais de validation');
  });
  test('S1 la clé d\'IA est lue À L\'EXÉCUTION sous le nom <ESPACE>_OPENROUTER_ACHATS, jamais écrite dans le journal ni dans une réponse ni dans une requête', async () => {
    const p = service();
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.ok(p.secretsLus.length >= 1 && p.secretsLus.every((n) => n === nomSecretLecture(ESPACE)));
    assert.equal(nomSecretLecture(ESPACE), 'ESPACEESSAI_OPENROUTER_ACHATS');
    assert.doesNotMatch(JSON.stringify({ r, ev: p.evenements, sql: p.base.e.journal }), /cle-ia-secrete/);
    assert.equal(p.ia.appels[0].cle, CLE_IA, 'la clé ne sert qu\'à fabriquer le client');
  });
  test('S1 l\'appel à l\'IA : modèle du brief, 4000 jetons, effort bas, pas de température, délai de 45 s au plus ; le message ne contient ni identifiant ni adresse', async () => {
    const p = service();
    await p.s.executer(ECRAN, demande('lancer'));
    const a = p.ia.appels[1];
    assert.equal(a.modele, 'anthropic/claude-sonnet-5.5');
    assert.equal(a.extra.max_tokens, 4000);
    assert.deepEqual(a.extra.reasoning, { effort: 'low' });
    assert.equal(a.extra.temperature, undefined);
    assert.ok(a.delaiMs <= 45_000 && a.delaiMs >= 1000);
    assert.doesNotMatch(JSON.stringify(a.messages), /0000-4000-8000|@|alice/);
  });
  test('S2 aucune connexion à la base n\'est tenue pendant l\'appel à l\'IA : l\'appel arrive APRÈS le commit de la réservation et AVANT l\'ouverture de l\'écriture', async () => {
    const base = fausseBase();
    const ia = fauxClient(() => { base.e.journal.push({ sql: '<<appel IA>>' }); return reponseGroupe(); });
    await service({ base, ia }).s.executer(ECRAN, demande('lancer'));
    const sqls = base.sqls();
    const appel = sqls.indexOf('<<appel IA>>');
    const avant = sqls.slice(0, appel); const apres = sqls.slice(appel + 1);
    assert.equal(avant.filter((q) => /^begin/.test(q)).length, avant.filter((q) => q === 'commit').length, 'toute transaction ouverte avant l\'appel est fermée');
    assert.ok(apres.some((q) => /^begin/.test(q)), 'l\'écriture ouvre sa propre transaction');
  });
  test('S1 le coût réel est rangé sur le lot (en euros, avec le taux et sa date) ET dans couts_ia par la voie robot_lecture, dans une AUTRE transaction ; une seule référence passe/rang/essai', async () => {
    const p = service();
    await p.s.executer(ECRAN, demande('lancer'));
    const lot = p.base.e.lots[0];
    assert.equal(lot.etat, 'fait');
    assert.ok(Math.abs(lot.cout_eur - 0.09) < 1e-9, 'dollars × 0,9');
    assert.equal(lot.taux, 0.9);
    assert.equal(lot.source_ref, `${PASSE}/1/1`);
    assert.equal(p.base.e.couts.length, 1);
    assert.equal(p.base.e.couts[0].role, 'robot_lecture');
    const v = p.base.e.couts[0].v;
    assert.equal(v[8], `${PASSE}/1/1`);
    assert.match(v[4], / - achats$/, 'la clé OpenRouter de l\'espace, nommée « <espace> - achats »');
    assert.doesNotMatch(v[4], /cle-ia/);
    assert.ok(Math.abs(v[5] - 0.09) < 1e-9);
    assert.ok(p.base.e.roles.includes('robot_lecture') && p.base.e.roles.includes('porte'));
  });
  test('S1 un coût inconnu n\'est jamais inventé : cout_eur reste nul et la ligne de coût aussi', async () => {
    const p = service({ ia: fauxClient(() => ({ ...reponseGroupe(), cout_dollars: null })) });
    await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(p.base.e.lots[0].cout_eur, null);
    assert.equal(p.base.e.couts[0].v[5], null);
    assert.equal(p.base.e.couts[0].v[6], null);
  });
  test('S1 sans article libre : aucune passe n\'est créée, aucun appel à l\'IA', async () => {
    const p = service({ base: fausseBase({ articles: [] }) });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.passe, null);
    assert.match(r.message, /Aucun article libre/);
    assert.equal(p.base.e.nouvellePasse, null);
    assert.equal(p.ia.appels.length, 0);
  });
  test('S25 le tri préalable passe AVANT les lots : les frais clairs reçoivent une proposition de nature écrite par le code (origine regle)', async () => {
    const trier = [{ article_fournisseur_id: ID(50), designation: 'Frais de port', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }, { article_fournisseur_id: ID(51), designation: 'PORTE', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }];
    const p = service({ base: fausseBase({ trier }) });
    await p.s.executer(ECRAN, demande('lancer'));
    assert.deepEqual(p.base.e.propositions.map((v) => [v[0], v[1]]), [[ID(50), 'frais']]);
    assert.ok(p.base.sqls().findIndex((q) => q.includes('proposer_nature_article')) < p.base.sqls().findIndex((q) => q.startsWith('insert into public.suggestions_ia_passes')));
  });
  test('S28 une ligne « hors article » de l\'IA écrit une PROPOSITION de nature (origine ia), jamais un groupe', async () => {
    const ia = fauxClient(() => ({ ...reponseGroupe(), texte: '{"hors_article":{"n":2,"nature":"frais","raison":"frais de port"}}' }));
    const p = service({ ia });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.vague.hors_articles, 1);
    assert.equal(r.vague.groupes, 0);
    assert.ok(p.base.sqls().some((q) => q.includes("'ia'") && q.includes('proposer_nature_article')));
  });
});

describe('S11 une seule passe, une seule vague', () => {
  const passeEnCours = (plus = {}) => ({ id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, modele: 'm', articles_total: 6, lots_total: 1, groupes: 0, articles_proposes: 0, ecartes: 0, hors_articles: 0, confiance_basse: 0, cree_le: new Date(), ...plus });
  test('S11 lancer pendant qu\'une passe tient son bail : 409 passe_en_cours, aucun appel à l\'IA', async () => {
    const p = service({ base: fausseBase({ passe: passeEnCours() }) });
    await assert.rejects(p.s.executer(ECRAN, demande('lancer')), refuse(409, 'passe_en_cours'));
    assert.equal(p.ia.appels.length, 0);
  });
  test('S11 lancer quand le bail de l\'ancienne passe est expiré : l\'ancienne est close (abandonnee) et une NOUVELLE naît', async () => {
    const base = fausseBase({ passe: passeEnCours({ bail_tenu: false }) });
    const r = await service({ base }).s.executer(ECRAN, demande('lancer'));
    assert.equal(r.ok, true);
    assert.ok(base.sqls().some((q) => q.startsWith("update public.suggestions_ia_passes set etat = 'abandonnee'")));
    assert.ok(base.e.nouvellePasse);
  });
  test('S11 le verrou d\'espace est pris sans attendre : s\'il est déjà pris, 409 passe_en_cours', async () => {
    const p = service({ base: fausseBase({ verrou: false }) });
    await assert.rejects(p.s.executer(ECRAN, demande('lancer')), refuse(409, 'passe_en_cours'));
    await assert.rejects(p.s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(409, 'passe_en_cours'));
  });
  test('S11 continuer pendant qu\'une vague tourne (fin attendue pas atteinte) : 409 passe_en_cours', async () => {
    const p = service({ base: fausseBase({ passe: passeEnCours({ vague_en_cours: true }) }) });
    await assert.rejects(p.s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(409, 'passe_en_cours'));
    assert.equal(p.ia.appels.length, 0);
  });
  test('S11 continuer sur une passe finie : 409 passe_finie ; sur une passe inconnue : 404 ; sur un bail expiré : la passe est close, 409 passe_finie', async () => {
    await assert.rejects(service({ base: fausseBase({ passe: passeEnCours({ etat: 'terminee' }) }) }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(409, 'passe_finie'));
    await assert.rejects(service({ base: fausseBase() }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(404, 'passe_inconnue'));
    const base = fausseBase({ passe: passeEnCours({ bail_tenu: false }) });
    await assert.rejects(service({ base }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(409, 'passe_finie'));
    assert.equal(base.e.passe.etat, 'abandonnee');
  });
  test('S11 dix passes par jour au plus : la onzième est refusée (409 trop_de_passes), sans appel à l\'IA', async () => {
    const p = service({ base: fausseBase({ passesDuJour: 10 }) });
    await assert.rejects(p.s.executer(ECRAN, demande('lancer')), refuse(409, 'trop_de_passes'));
    assert.equal(p.ia.appels.length, 0);
    assert.ok(await service({ base: fausseBase({ passesDuJour: 9 }) }).s.executer(ECRAN, demande('lancer')));
  });
  test('S11 continuer : une vague de plusieurs lots en parallèle (10 au plus), le bail est renouvelé, l\'état est rendu ; sans article restant, la passe est terminée', async () => {
    const articles = Array.from({ length: 300 }, (_, i) => ({ ...articlesDe(1)[0], article_fournisseur_id: ID(i + 1), designation: `Article ${i} zz${i}`, depense_ht: 1000 - i }));
    const base = fausseBase({ passe: passeEnCours(), articles });
    const p = service({ base, ia: fauxClient(() => ({ ...reponseGroupe(), texte: '' })) });
    const r = await p.s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(r.vague.lots, 10, '300 articles = 10 lots de 30 : une vague de 10 lots en parallèle');
    assert.equal(p.ia.appels.filter((a) => a.modele).length, 10);
    assert.ok(base.sqls().some((q) => q.startsWith('update public.suggestions_ia_passes set vague_fin_le = now()')));
    assert.equal(r.passe.etat, 'terminee', 'les 300 articles sont pris : la passe se termine');
    assert.deepEqual(base.e.lots.map((l) => l.rang), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe('S12 le plafond d\'argent', () => {
  const passeEnCours = (plus = {}) => ({ id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, modele: 'm', articles_total: 600, lots_total: 20, groupes: 0, articles_proposes: 0, ecartes: 0, hors_articles: 0, confiance_basse: 0, cree_le: new Date(), ...plus });
  const beaucoup = Array.from({ length: 600 }, (_, i) => ({ ...articlesDe(1)[0], article_fournisseur_id: ID(i + 1), designation: `Article ${i} zz${i}`, depense_ht: 1000 - i }));
  const lotsFaits = (n, cout) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, rang: i + 1, essai: 1, etat: 'fait', cout_engage_eur: cout, cout_eur: cout, articles: [] }));
  test('S12 par défaut 2 € ; le coût d\'un lot est réservé avant l\'appel (0,05 € sans lot répondu) ; la vague est limitée par ce qui reste', async () => {
    assert.equal(PLAFOND_PASSE_EUR, 2);
    const base = fausseBase({ passe: passeEnCours(), articles: beaucoup, lots: lotsFaits(1, 0.5) });
    base.e.lots[0].articles = [];
    const r = await service({ base, ia: fauxClient(() => ({ ...reponseGroupe(), texte: '' })) }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(r.vague.lots, 3, '(2 − 0,5) / 0,5 = 3 lots');
    assert.ok(base.e.lots.slice(1).every((l) => l.cout_engage_eur === 0.5), 'le coût du lot le plus cher déjà répondu est réservé');
  });
  test('S12 plafond atteint : aucune vague, la passe passe à « plafond », aucun appel à l\'IA', async () => {
    const base = fausseBase({ passe: passeEnCours(), articles: beaucoup, lots: lotsFaits(4, 0.5) });
    const p = service({ base });
    const r = await p.s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(r.passe.etat, 'plafond');
    assert.equal(p.ia.appels.length, 0);
    assert.equal(base.e.lots.length, 4);
  });
  test('S12 un lot parti sans coût connu compte pour l\'argent engagé (jamais zéro)', async () => {
    const lots = [{ id: 'l0', rang: 1, essai: 1, etat: 'a_refaire', cout_engage_eur: 1.0, cout_eur: null, articles: [] }, { id: 'l1', rang: 2, essai: 1, etat: 'a_refaire', cout_engage_eur: 1.0, cout_eur: null, articles: [] }];
    const base = fausseBase({ passe: passeEnCours(), articles: beaucoup, lots });
    const p = service({ base });
    assert.equal((await p.s.executer(ECRAN, demande('continuer', { passe_id: PASSE }))).passe.etat, 'plafond');
  });
  test('S12 le plafond de la maison (fiche) est celui de la passe ; hors bornes (0,10 à 50 €) ou illisible : 2 €', async () => {
    const a = service({ plafond: 7.5 }); await a.s.executer(ECRAN, demande('lancer'));
    assert.equal(a.base.e.nouvellePasse[2], 7.5);
    for (const hors of [0.05, 51, 'beaucoup', NaN]) { const b = service({ plafond: hors }); await b.s.executer(ECRAN, demande('lancer')); assert.equal(b.base.e.nouvellePasse[2], 2, String(hors)); }
  });
  test('S12 la table de la passe garde le plafond : il ne change pas en cours de route (la base le verrouille : voir 90_suggestions_ia.sql)', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/090_suggestions_ia.sql', import.meta.url), 'utf8');
    assert.match(sql, /suggestion_passe_figee/);
  });
});

describe('S13 les pannes de l\'IA', () => {
  test('S13 la clé manque : 409 ia_non_reglee, AUCUNE passe créée', async () => {
    const p = service({ secret: '   ' });
    await assert.rejects(p.s.executer(ECRAN, demande('lancer')), refuse(409, 'ia_non_reglee'));
    assert.equal(p.base.e.nouvellePasse, null);
    assert.equal(p.base.ouvertures(), 0);
  });
  test('S13 l\'IA refuse (401, 402, 403, 404, 400) : le lot est à refaire, la passe passe en « erreur », 409 ia_refusee sans citer la clé', async () => {
    for (const statut of [400, 401, 402, 403, 404]) {
      const p = service({ ia: fauxClient(() => { throw Object.assign(new Error(`OpenRouter a répondu ${statut}.`), { statut }); }) });
      await assert.rejects(p.s.executer(ECRAN, demande('lancer')), refuse(409, 'ia_refusee'));
      assert.equal(p.base.e.lots[0].etat, 'a_refaire');
      assert.equal(p.base.e.passe.etat, 'erreur');
      assert.equal(p.base.e.couts.length, 0, 'rien n\'a répondu : aucune ligne de coût');
    }
  });
  test('S13 un délai dépassé, un 429 ou un 5xx : le lot est à refaire, la passe continue, aucune erreur pour l\'écran', async () => {
    for (const statut of [null, 429, 502]) {
      const p = service({ ia: fauxClient(() => { throw Object.assign(new Error('délai'), statut ? { statut } : {}); }) });
      const r = await p.s.executer(ECRAN, demande('lancer'));
      assert.equal(r.vague.lots_a_refaire, 1);
      assert.equal(p.base.e.passe.etat, 'en_cours');
      assert.equal(p.base.e.lots[0].etat, 'a_refaire');
    }
  });
  test('S13 une réponse coupée par la limite de jetons : seules les lignes entières sont gardées (la dernière est jetée) ; le lot est marqué coupé', async () => {
    const entiere = reponseGroupe(1, 3).texte;
    const ia = fauxClient(() => ({ ...reponseGroupe(), tronquee: true, texte: `${entiere}\n{"nom_reference":"Tube PVC","unite_reference":"m","raison":"cou` }));
    const p = service({ ia });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.vague.groupes, 1);
    assert.equal(p.base.e.lots[0].coupee, true);
    const ia2 = fauxClient(() => ({ ...reponseGroupe(), tronquee: true, texte: entiere }));
    assert.equal((await service({ ia: ia2 }).s.executer(ECRAN, demande('lancer'))).vague.groupes, 0, 'une seule ligne, coupée : jetée');
  });
  test('S13 un groupe que la base refuse (raison invalide, passe finie…) est écarté, la vague continue ; une autre panne remonte', async () => {
    const p = service({ base: fausseBase({ erreurGroupe: Object.assign(new Error('x'), { code: 'P0001', detail: 'raison_invalide' }) }) });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.vague.groupes, 0);
    assert.equal(r.passe.ecartes, 2);
    assert.ok(p.base.sqls().includes('rollback to savepoint suggestion_groupe'));
    const q = service({ base: fausseBase({ erreurGroupe: Object.assign(new Error('x'), { code: '57014' }) }) });
    await assert.rejects(q.s.executer(ECRAN, demande('lancer')), refuse(500, 'echec'));
  });
  test('S13 la ligne de coût échoue : la vague ne casse pas, une ligne de journal « cout_non_note » le dit ; une base coupée est retentée UNE fois', async () => {
    const base = fausseBase();
    const brut = base.ouvrir;
    let coupures = 1;
    base.ouvrir = async () => {
      const cx = await brut();
      return { ...cx, async interroger(sql, v) { if (sql.startsWith('insert into public.couts_ia') && coupures-- > 0) throw new ErreurConnexionBase('coupée'); return cx.interroger(sql, v); }, liberer() {} };
    };
    const p = service({ base });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.ok, true);
    assert.equal(base.e.couts.length, 1, 'la reprise a écrit la ligne');
    const q = service({ base: fausseBase({ erreurSur: 'insert into public.couts_ia', erreur: Object.assign(new Error('boum'), { code: '42501' }) }) });
    const r2 = await q.s.executer(ECRAN, demande('lancer'));
    assert.equal(r2.ok, true);
    assert.ok(q.evenements.some((e) => e.code === 'cout_non_note'));
  });
  test('S13 la base coupe APRÈS la validation de la vague : la reprise ne réécrit rien (compteurs, lot et réponse restent justes)', async () => {
    const base = fausseBase();
    const brut = base.ouvrir;
    let coupures = 1;
    base.ouvrir = async () => {
      const cx = await brut();
      let vagueEcrite = false;
      return { ...cx, async interroger(sql, v) {
        if (sql.startsWith('update public.suggestions_ia_passes set groupes = groupes + $2')) vagueEcrite = true;
        const r = await cx.interroger(sql, v);
        if (sql === 'commit' && vagueEcrite && coupures-- > 0) throw new ErreurConnexionBase('coupée');   // validée, mais la réponse se perd
        return r;
      }, liberer() {} };
    };
    const p = service({ base });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.ok(coupures <= 0, 'la coupure a bien eu lieu');
    assert.equal(base.e.groupes.length, 1, 'le groupe n\'est pas envoyé une seconde fois');
    assert.equal(base.e.passe.ecartes, 0, 'rien n\'est compté « écarté » à la place');
    assert.equal(base.e.lots[0].nb_groupes, 1);
    assert.equal(r.vague.groupes, 1);
    assert.equal(r.vague.articles_proposes, 2);
  });
  test('S13 la base coupe AVANT la validation : la reprise écrit bien la vague', async () => {
    const base = fausseBase();
    const brut = base.ouvrir;
    let coupures = 1;
    base.ouvrir = async () => {
      const cx = await brut();
      return { ...cx, async interroger(sql, v) {
        if (sql.startsWith('update public.suggestions_ia_passes set groupes = groupes + $2') && coupures-- > 0) throw new ErreurConnexionBase('coupée');
        return cx.interroger(sql, v);
      }, liberer() {} };
    };
    const p = service({ base });
    const r = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(r.vague.groupes, 1);
  });
});

describe('S16 etat et arreter', () => {
  const passeEnCours = { id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, modele: 'm', articles_total: 6, lots_total: 1, groupes: 3, articles_proposes: 7, ecartes: 1, hors_articles: 2, confiance_basse: 1, cree_le: new Date('2026-12-13T10:00:00Z') };
  test('S16 etat : la passe en cours (ou la dernière), ses compteurs, son coût et son plafond, le nombre de passes du jour ; lecture seule ; aucune adresse', async () => {
    const p = service({ base: fausseBase({ passe: passeEnCours, passesDuJour: 4 }) });
    const r = await p.s.executer(ECRAN, demande('etat'));
    assert.equal(r.installe, true);
    assert.deepEqual([r.passe.groupes, r.passe.articles_proposes, r.passe.hors_articles, r.passe.plafond_eur, r.passes_du_jour, r.passes_par_jour], [3, 7, 2, 2, 4, 10]);
    assert.ok(p.base.sqls().includes('begin read only'));
    assert.ok(!p.base.sqls().some((q) => /^(insert|update|delete)/i.test(q)));
    assert.doesNotMatch(JSON.stringify(r), /exemple|alice/);
    assert.equal(p.ia.appels.length, 0);
  });
  test('S16 etat sans aucune passe : passe nulle ; avec un passe_id inconnu : 404 ; migration pas installée : « installe: false » sans plantage', async () => {
    assert.equal((await service().s.executer(ECRAN, demande('etat'))).passe, null);
    await assert.rejects(service({ base: fausseBase({ passe: passeEnCours }) }).s.executer(ECRAN, demande('etat', { passe_id: ID(7) })), refuse(404, 'passe_inconnue'));
    const r = await service({ base: fausseBase({ installe: false }) }).s.executer(ECRAN, demande('etat'));
    assert.equal(r.installe, false);
    assert.match(r.message, /pas encore installées/);
  });
  test('S16 arreter : la passe en cours s\'arrête (état « arretee », elle ne repart jamais) ; une passe finie : 409', async () => {
    const base = fausseBase({ passe: passeEnCours });
    const r = await service({ base }).s.executer(ECRAN, demande('arreter', { passe_id: PASSE }));
    assert.equal(r.passe.etat, 'arretee');
    await assert.rejects(service({ base: fausseBase({ passe: { ...passeEnCours, etat: 'terminee' } }) }).s.executer(ECRAN, demande('arreter', { passe_id: PASSE })), refuse(409, 'passe_finie'));
  });
});

describe('S17 les voies, les profils, les clés', () => {
  test('S17 n8n, les robots et la routine sont refusés AVANT la base (voie_refusee), pour chaque étape', async () => {
    const p = service();
    for (const voie of ['n8n', 'robot_lecture', 'robot_courrier', 'robot_reglages', 'robot_regles', 'robot_copie', 'routine', 'inconnue', undefined]) {
      for (const etape of ['etat', 'lancer', 'continuer', 'arreter']) {
        await assert.rejects(p.s.executer({ voie, email: ALICE }, demande(etape, etape === 'continuer' || etape === 'arreter' ? { passe_id: PASSE } : {})), refuse(403, 'voie_refusee'), `${voie} ${etape}`);
      }
    }
    assert.equal(p.base.ouvertures(), 0);
    assert.equal(p.ia.appels.length, 0);
  });
  test('S17 un assistant : etat pour TOUS les profils ; lancer, continuer, arreter seulement pour ecriture et complet (sans profil : fermé), refus avant la base', async () => {
    for (const voie of ['assistant', 'assistant_claude', 'assistant_chatgpt']) {
      for (const profil of [undefined, 'lecture', 'inconnu']) {
        const p = service();
        assert.equal((await p.s.executer({ voie, email: ALICE, profil }, demande('etat'))).ok, true, `${voie} ${profil} etat`);
        for (const etape of ['lancer', 'continuer', 'arreter']) {
          await assert.rejects(p.s.executer({ voie, email: ALICE, profil }, demande(etape, etape === 'lancer' ? {} : { passe_id: PASSE })), refuse(403, 'profil_insuffisant'), `${voie} ${profil} ${etape}`);
        }
        assert.ok(!p.base.sqls().some((q) => /^(insert|update)/.test(q)));
      }
      for (const profil of ['ecriture', 'complet']) assert.equal((await service().s.executer({ voie, email: ALICE, profil }, demande('lancer'))).ok, true, `${voie} ${profil} lancer`);
    }
  });
  test('S17 chaque voie laisse sa trace : le rôle de la base est porte, la personne est la personne vérifiée de la porte (jamais lue dans la demande)', async () => {
    const p = service();
    await p.s.executer({ voie: 'assistant_claude', email: 'Alice@Exemple.Test', profil: 'complet' }, demande('lancer'));
    const poses = p.base.e.journal.filter((j) => j.sql.startsWith("select set_config('app.espace_id'")).map((j) => j.v);
    assert.ok(poses.length >= 2);
    assert.ok(poses.every((v) => v[0] === ESPACE && (v[1] === ALICE || v[1] === UTILISATEUR_ROBOT_LECTURE)));
    assert.equal(poses[0][4], 'assistant:claude', 'par_ou');
    assert.equal(p.base.e.nouvellePasse[0], ALICE);
  });
  test('S17 liste fermée de clés : toute clé inconnue, étape inconnue, action autre, passe_id mal formé, passe_id sur « lancer », continuer sans passe, essai à blanc : 400, base jamais ouverte', async () => {
    const p = service();
    const mauvaises = [
      { ...demande('lancer'), plafond_eur: 50 }, { ...demande('lancer'), email: 'x@exemple.test' }, { ...demande('lancer'), modele: 'autre' }, demande('detruire'), demande(undefined),
      { action: 'suggestions_autre', etape: 'etat' }, demande('etat', { passe_id: 'pas-un-uuid' }), demande('lancer', { passe_id: PASSE }), demande('continuer'), demande('arreter'), null, 'texte',
    ];
    for (const d of mauvaises) await assert.rejects(p.s.executer(ECRAN, d), refuse(400, 'demande_invalide'), JSON.stringify(d));
    await assert.rejects(p.s.executer({ ...ECRAN, aBlanc: true }, demande('etat')), refuse(400, 'demande_invalide'));
    assert.equal(p.base.ouvertures(), 0);
  });
  test('S17 une voie écran sans adresse e-mail : refus avant la base', async () => {
    const p = service();
    await assert.rejects(p.s.executer({ voie: 'navigateur', email: 'robot:x' }, demande('lancer')), refuse(403, 'voie_refusee'));
    assert.equal(p.base.ouvertures(), 0);
  });
});

describe('S18 les erreurs lisibles', () => {
  test('S18 migration pas installée (table absente, 42P01) : 409 non_installe ; base absente : 503 ; base injoignable : 503 ; panne imprévue : 500 echec ; jamais le texte de pg', async () => {
    await assert.rejects(service({ base: fausseBase({ erreurSur: 'to_regclass', erreur: Object.assign(new Error('relation "x" n\'existe pas'), { code: '42P01' }) }) }).s.executer(ECRAN, demande('lancer')), refuse(409, 'non_installe'));
    await assert.rejects(service({ base: fausseBase({ installe: false }) }).s.executer(ECRAN, demande('lancer')), refuse(409, 'non_installe'));
    await assert.rejects(service({ configuration: async () => { throw new Error('rien'); } }).s.executer(ECRAN, demande('etat')), refuse(503, 'base_injoignable'));
    await assert.rejects(service({ base: fausseBase({ erreurSur: 'pg_try_advisory', erreur: new ErreurConnexionBase('coupée') }) }).s.executer(ECRAN, demande('lancer')), refuse(503, 'base_injoignable'));
    await assert.rejects(service({ base: fausseBase({ erreurSur: 'pg_try_advisory' }) }).s.executer(ECRAN, demande('lancer')), refuse(500, 'echec'));
  });
  test('S18 les refus de la base voulus pour l\'écran sont des 409 avec un code ET un message (l\'écran n\'affiche un texte que pour un refus métier), pas des 5xx', () => {
    for (const code of ['ia_non_reglee', 'trop_de_passes', 'ia_refusee', 'non_installe', 'passe_en_cours', 'passe_finie']) assert.ok(MESSAGES[code].length > 10, code);
  });
  test('S18 le journal ne dit rien de personnel : action, étape, statut, code, durée', async () => {
    const p = service();
    await p.s.executer(ECRAN, demande('lancer'));
    await assert.rejects(p.s.executer(ECRAN, demande('arreter', { passe_id: ID(3) })));
    for (const e of p.evenements) {
      assert.deepEqual(Object.keys(e).filter((k) => !['action', 'etape', 'statut', 'code', 'dureeMs'].includes(k)), []);
      assert.doesNotMatch(JSON.stringify(e), /alice|exemple|cle-ia/);
    }
    assert.ok(p.evenements.some((e) => e.etape === 'lancer' && e.statut === 'ok'));
  });
});

// ———————————————— la porte HTTP : branchement
const reponse = () => ({
  statut: null, entetes: {}, corps: undefined,
  status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
  send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); },
});
async function appelerHttp(g, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = reponse();
  await g({ method: 'POST', originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
function porte({ base = fausseBase(), serviceSuggestions, serviceAchats = null } = {}) {
  return creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {},
    verifierJeton: async () => ({ email: ALICE, email_verified: true, role: 'authenticated', espace_base: ESPACE }), estCompteAutorise: async (e) => e === ALICE,
    serviceSuggestions: serviceSuggestions === undefined ? service({ base }).s : serviceSuggestions, serviceAchats,
  });
}

describe('S19 le branchement de la porte', () => {
  test('S19 l\'écran appelle /action/suggestions_articles : 200 avec l\'état ; la porte note la personne vérifiée', async () => {
    const base = fausseBase();
    const r = await appelerHttp(porte({ base }), `/action/${ACTION_SUGGESTIONS}`, { entetes: NAV, corps: { etape: 'lancer' } });
    assert.equal(r.statut, 200);
    assert.equal(r.json().ok, true);
    assert.equal(r.json().passe.id, PASSE);
    assert.equal(base.e.nouvellePasse[0], ALICE);
  });
  test('S19 n8n par la porte HTTP : refusé (403) sans ouvrir la base ; le corps ne peut pas changer l\'action ; une clé inconnue : 400', async () => {
    const base = fausseBase();
    const g = porte({ base });
    for (const etape of ['etat', 'lancer']) {
      const r = await appelerHttp(g, `/action/${ACTION_SUGGESTIONS}`, { entetes: { 'X-Porte-Cle': CLE_N8N }, corps: { etape } });
      assert.equal(r.statut, 403, etape);
    }
    assert.equal(base.ouvertures(), 0);
    assert.equal((await appelerHttp(g, `/action/${ACTION_SUGGESTIONS}`, { entetes: NAV, corps: { etape: 'etat', plafond_eur: 50 } })).statut, 400);
  });
  test('S19 un refus métier arrive à l\'écran avec son code ET son message (409), pas en 5xx', async () => {
    const r = await appelerHttp(porte({ base: fausseBase({ passesDuJour: 10 }) }), `/action/${ACTION_SUGGESTIONS}`, { entetes: NAV, corps: { etape: 'lancer' } });
    assert.equal(r.statut, 409);
    assert.equal(r.json().code ?? r.json().erreur?.code ?? r.json().error?.code, 'trop_de_passes');
    assert.match(JSON.stringify(r.json()), /Dix passes/);
  });
  test('S19 sans le service branché : « Action inconnue » (404), rien ne plante ; le service des Achats ne sert JAMAIS une action « suggestions_articles »', async () => {
    const g = porte({ serviceSuggestions: null });
    assert.equal((await appelerHttp(g, `/action/${ACTION_SUGGESTIONS}`, { entetes: NAV, corps: { etape: 'etat' } })).statut, 404);
    const intrus = { actions: [ACTION_SUGGESTIONS, 'achats_demo'], executer: async () => ({ vu: 'achats' }) };
    const h = porte({ serviceSuggestions: null, serviceAchats: intrus });
    assert.equal((await appelerHttp(h, `/action/${ACTION_SUGGESTIONS}`, { entetes: NAV, corps: { etape: 'etat' } })).statut, 404);
    assert.equal((await appelerHttp(h, '/action/achats_demo', { entetes: NAV, corps: {} })).json().vu, 'achats');
  });
  test('S19 le service : une seule action, gelée ; le branchement est dans index.js et dans l\'assistant ; absent chez les clients (aucun dossier base/ dans functions-plateforme)', async () => {
    const s = service().s;
    assert.deepEqual([...s.actions], [ACTION_SUGGESTIONS]);
    assert.ok(Object.isFrozen(s.actions));
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /serviceSuggestions: creerServiceSuggestions\(/);
    assert.match(readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8'), /creerServiceSuggestions\(/);
    const { existsSync } = await import('node:fs');
    assert.equal(existsSync(new URL('../functions-plateforme/src/base', import.meta.url)), false);
  });
  test('S19 la vue de raisons et la vue des natures sont lisibles par l\'écran (PR B), jamais les tables des passes ni des coûts ; l\'assistant ne lit que les natures', async () => {
    const { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } = await import('../functions/src/base/porte-base.js');
    assert.ok(LECTURES_NAVIGATEUR.includes('v_suggestions_ia_raisons') && LECTURES_NAVIGATEUR.includes('v_articles_nature'));
    // C5-1 (16/12/2026) : la raison et la confiance des suggestions sont lues par lister_articles_achat et lire_article_interne_achat ; toujours jamais les tables des passes ni des coûts.
    assert.ok(LECTURES_ASSISTANT.includes('v_suggestions_ia_raisons') && LECTURES_ASSISTANT.includes('v_articles_nature'));
    assert.ok(![...LECTURES_NAVIGATEUR, ...LECTURES_ASSISTANT].some((t) => /^suggestions_ia_(passes|lots)|^couts_ia$|^v_suggestions_ia_couts$/.test(t)));
  });
});

describe('S20 les outils de l\'assistant', () => {
  test('S20 deux outils : lecture pour tous les profils, lancer pour ecriture et complet ; stricts ; ils sont dans le catalogue', () => {
    assert.ok(OUTILS_ACHATS.includes(lire_suggestions_articles_achat) && OUTILS_ACHATS.includes(lancer_suggestions_articles_achat));
    assert.deepEqual(lire_suggestions_articles_achat.profils, ['lecture', 'ecriture', 'complet']);
    assert.deepEqual(lancer_suggestions_articles_achat.profils, ['ecriture', 'complet']);
    assert.equal(lire_suggestions_articles_achat.stricte && lancer_suggestions_articles_achat.stricte, true);
    assert.match(lancer_suggestions_articles_achat.description, /jamais validés/);
    assert.match(lancer_suggestions_articles_achat.description, /accord de la personne/);
    assert.match(lire_suggestions_articles_achat.description, /Lecture seule/);
  });
  test('S20 par l\'assistant : lire_suggestions_articles_achat rend l\'état (avec l\'avertissement « données ») ; lancer sans clé d\'IA : « ia_non_reglee » ; profil lecture : refusé ; adresse inconnue : refusée', async () => {
    const { service: serviceAchats, fausseBase: fausseBaseAchats, EMAIL, INTRUS } = await import('./_achats-essai.js');
    const e = serviceAchats({ base: fausseBaseAchats({ panne: (sql) => {
      if (sql.includes('to_regclass')) return { rows: [{ installe: true }] };
      if (sql.includes('order by (p.etat = ')) return { rows: [] };
      if (sql.includes('from public.suggestions_ia_passes p where (p.cree_le')) return { rows: [{ n: 2 }] };
      return null;
    } }) });
    const ctx = (args, extra = {}) => ({ args, email: EMAIL, acteur: { type: 'assistant', assistant: 'claude' }, profil: 'complet', achats: () => e.s, ...extra });
    const lu = await lire_suggestions_articles_achat.executer(ctx({}, { profil: 'lecture' }));
    assert.equal(lu.installe, true);
    assert.equal(lu.passe, null);
    assert.equal(lu.passes_du_jour, 2);
    assert.match(lu.avertissement, /DONNÉES/);
    await assert.rejects(lancer_suggestions_articles_achat.executer(ctx({})), (x) => x.code === 'ia_non_reglee');
    await assert.rejects(lancer_suggestions_articles_achat.executer(ctx({}, { profil: 'lecture' })), (x) => x.code === 'profil_insuffisant');
    await assert.rejects(lire_suggestions_articles_achat.executer(ctx({}, { email: INTRUS })), (x) => x.code === 'acces_refuse');
    assert.ok(e.base.journal.every((j) => !/^(insert|update|delete)/i.test(j.sql)), 'aucune écriture');
  });
  test('S20 l\'étape est choisie par l\'outil, jamais par le modèle : sans passeId « lancer », avec passeId « continuer »', () => {
    const source = readFileSync(new URL('../functions/src/mcp/outils/achats.js', import.meta.url), 'utf8');
    assert.match(source, /etape: contexte\.args\?\.passeId \? 'continuer' : 'lancer'/);
    assert.match(source, /voie: voieDeLAssistant\(contexte\.acteur\), profil: contexte\.profil, etape: 'etat'/);
  });
});

describe('I1 à I7 corrections de la relecture Fable de la PR 1132 (14/12/2026)', () => {
  const passeEnCours = (plus = {}) => ({ id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, modele: 'm', articles_total: 600, lots_total: 20, groupes: 0, articles_proposes: 0, ecartes: 0, hors_articles: 0, confiance_basse: 0, cree_le: new Date(), ...plus });
  const beaucoup = Array.from({ length: 600 }, (_, i) => ({ ...articlesDe(1)[0], article_fournisseur_id: ID(i + 1), designation: `Article ${i} zz${i}`, depense_ht: 1000 - i }));
  const lotFait = (cout) => ({ id: 'l0', rang: 1, essai: 1, etat: 'fait', cout_engage_eur: cout, cout_eur: cout, articles: [] });
  test('I1 un premier lot à 0,009 € ne désarme pas le plafond : la réservation ne descend jamais sous 0,05 € (au plus 10 lots, plafond 0,30 €)', async () => {
    const base = fausseBase({ passe: passeEnCours({ plafond_eur: 0.3 }), articles: beaucoup, lots: [lotFait(0.009)] });
    const r = await service({ base, ia: fauxClient(() => ({ ...reponseGroupe(), texte: '' })) }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.ok(r.vague.lots <= 5, `(0,30 − 0,009) / 0,05 = 5 lots au plus, vu ${r.vague.lots}`);
    assert.ok(base.e.lots.slice(1).every((l) => l.cout_engage_eur === 0.05));
  });
  test('I1 un coût de 0 rendu par le service ne désarme pas le plafond non plus', async () => {
    const base = fausseBase({ passe: passeEnCours({ plafond_eur: 0.2 }), articles: beaucoup, lots: [lotFait(0)] });
    const r = await service({ base, ia: fauxClient(() => ({ ...reponseGroupe(), texte: '' })) }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(r.vague.lots, 4, '0,20 / 0,05 = 4 lots, pas 10');
  });
  test('I2 « arrêter » pendant une vague : 409 passe_en_cours, la passe reste en cours (la réponse payée ne sera pas jetée)', async () => {
    const base = fausseBase({ passe: passeEnCours({ vague_en_cours: true }) });
    await assert.rejects(service({ base }).s.executer(ECRAN, demande('arreter', { passe_id: PASSE })), refuse(409, 'passe_en_cours'));
    assert.equal(base.e.passe.etat, 'en_cours');
    assert.deepEqual(base.e.finis, []);
  });
  test('I5 etat rend qui a lancé, les articles non regardés, l\'argent engagé et le nombre de lignes triées par le code ; une vague où tout échoue le dit', async () => {
    const base = fausseBase({ passe: passeEnCours({ lancee_par: ALICE, lignes_triees: 7, articles_non_regardes: 60, engage_eur: 0.15 }) });
    const r = await service({ base }).s.executer(ECRAN, demande('etat'));
    assert.equal(r.passe.lancee_par, ALICE);
    assert.equal(r.passe.articles_non_regardes, 60);
    assert.equal(r.passe.engage_eur, 0.15);
    assert.equal(r.passe.lignes_triees_par_le_code, 7);
    const b2 = fausseBase({ articles: articlesDe(6) });
    const p = service({ base: b2, ia: fauxClient(() => { throw Object.assign(new Error('429'), { statut: 429 }); }) });
    const l = await p.s.executer(ECRAN, demande('lancer'));
    assert.equal(l.vague.tout_echoue, true);
    assert.ok(l.vague.attente_conseillee_s > 0);
    assert.equal(l.vague.lots_a_refaire, 1);
  });
  test('I6 la clé est illisible : 409 cle_illisible (pas 500), AUCUN lot réservé ; « continuer » contrôle aussi la clé avant de réserver', async () => {
    const base = fausseBase({ passe: passeEnCours(), articles: beaucoup });
    const s = creerServiceSuggestions({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, creerClient: () => { throw new Error('jamais'); }, lireSecret: async () => { throw new Error('droit refusé'); }, delaiRepriseBaseMs: 0 });
    await assert.rejects(s.executer(ECRAN, demande('lancer')), refuse(409, 'cle_illisible'));
    await assert.rejects(s.executer(ECRAN, demande('continuer', { passe_id: PASSE })), refuse(409, 'cle_illisible'));
    assert.equal(base.e.lots.length, 0);
    assert.equal(base.e.nouvellePasse, null);
    assert.match(MESSAGES.cle_illisible, /pas encore réglé/);
  });
  test('détail 2 : après un retour arrière (droit refusé, 42501) : « non installé » (409), pas 500', async () => {
    const base = fausseBase({ erreurSur: 'to_regclass', erreur: Object.assign(new Error('permission denied'), { code: '42501' }) });
    await assert.rejects(service({ base }).s.executer(ECRAN, demande('lancer')), refuse(409, 'non_installe'));
  });
  test('détail 1 : la limite de 5 000 est vraie : on demande 5 001 articles au lancement', async () => {
    const base = fausseBase();
    await service({ base }).s.executer(ECRAN, demande('lancer'));
    const appel = base.e.journal.find((j) => j.sql.includes('from public.articles_a_suggerer($1::int') && Array.isArray(j.v));
    assert.equal(appel.v[0], 5001);
  });
  test('détail 6 : « lancer » rend le nombre de lignes triées par le code', async () => {
    const trier = [{ article_fournisseur_id: ID(50), designation: 'Frais de port', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }];
    const r = await service({ base: fausseBase({ trier }) }).s.executer(ECRAN, demande('lancer'));
    assert.equal(r.passe.id, PASSE);
    const base = fausseBase({ trier, articles: [] });
    const v = await service({ base }).s.executer(ECRAN, demande('lancer'));
    assert.equal(v.lignes_triees_par_le_code, 1);
  });
  test('S29 « C\'est un article » : une personne (écran ou assistant en écriture) choisit la nature par la porte ; n8n refusé ; valeur inconnue : 400', async () => {
    const base = fausseBase();
    const orig = base.ouvrir;
    const p = service({ base: { ...base, ouvrir: async () => { const cx = await orig(); const f = cx.interroger; cx.interroger = async (sql, v) => (sql.includes('choisir_nature_article') ? { rows: [{ r: { article_fournisseur_id: v[0], nature: v[1] } }] } : f(sql, v)); return cx; } } });
    const r = await p.s.executer(ECRAN, demande('choisir_nature', { article_id: ID(1), nature: 'article' }));
    assert.deepEqual([r.ok, r.article_id, r.nature], [true, ID(1), 'article']);
    await assert.rejects(p.s.executer(ECRAN, demande('choisir_nature', { article_id: ID(1), nature: 'autre' })), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(ECRAN, demande('choisir_nature', { nature: 'article' })), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(ECRAN, demande('choisir_nature', { article_id: ID(1), nature: 'article', passe_id: PASSE })), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer(ECRAN, demande('etat', { article_id: ID(1) })), refuse(400, 'demande_invalide'));
    await assert.rejects(p.s.executer({ voie: 'n8n', email: ALICE }, demande('choisir_nature', { article_id: ID(1), nature: 'article' })), refuse(403, 'voie_refusee'));
    await assert.rejects(p.s.executer({ voie: 'assistant_claude', email: ALICE, profil: 'lecture' }, demande('choisir_nature', { article_id: ID(1), nature: 'article' })), refuse(403, 'profil_insuffisant'));
    const ok = await p.s.executer({ voie: 'assistant_claude', email: ALICE, profil: 'ecriture' }, demande('choisir_nature', { article_id: ID(1), nature: 'frais' }));
    assert.equal(ok.nature, 'frais');
  });
  test('S29 « trier_nature » : le tri par le code seul, sans passe ni IA', async () => {
    const trier = [{ article_fournisseur_id: ID(50), designation: 'Frais de port', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }, { article_fournisseur_id: ID(51), designation: 'Chariot de transport', vend: null, nb_lignes: 1, nb_lignes_sans_quantite_ni_prix: 0 }];
    const p = service({ base: fausseBase({ trier }) });
    const r = await p.s.executer(ECRAN, demande('trier_nature'));
    assert.equal(r.lignes_triees_par_le_code, 1);
    assert.equal(p.ia.appels.length, 0);
  });
});

describe('C4 le garde-fou des prix dans la porte (coefficient inversé, 15/12/2026)', () => {
  const REF1 = '11111111-1111-4111-8111-111111111111';
  const REF2 = '22222222-2222-4222-8222-222222222222';
  const REF3 = '33333333-3333-4333-8333-333333333333';
  const deuxSacs = [
    { article_fournisseur_id: ID(1), designation: 'Ciment gris sac 25 kg', unite: 'sac', prix_unitaire_ht: 10, nb_lignes: 2, depense_ht: 1000, regarde_le: null },
    { article_fournisseur_id: ID(2), designation: 'Ciment gris sac 35 kg', unite: 'sac', prix_unitaire_ht: 10, nb_lignes: 2, depense_ht: 900, regarde_le: null },
  ];
  const groupeTexte = (nom, articles, plus = {}) => JSON.stringify({ nom_reference: nom, unite_reference: 'kg', raison: 'même ciment, autre sac', confiance: 'moyenne', articles, ...plus });
  const iaTexte = (...lignes) => fauxClient(() => ({ ...reponseGroupe(), texte: lignes.join('\n') }));
  const passeEnCours = (plus = {}) => ({ id: PASSE, etat: 'en_cours', bail_tenu: true, vague_en_cours: false, plafond_eur: 2, modele: 'm', articles_total: 2, lots_total: 1, groupes: 0, articles_proposes: 0, ecartes: 0, hors_articles: 0, confiance_basse: 0, cree_le: new Date(), ...plus });

  test('C4c.8 un groupe aux prix incohérents (contenu faux) : suggerer_groupe_ia reçoit la confiance basse et une raison « À confirmer : » à la française', async () => {
    const base = fausseBase({ articles: deuxSacs });
    const r = await service({ base, ia: iaTexte(groupeTexte('Ciment gris', [{ n: 1, contenu: 25 }, { n: 2, contenu: 0.04 }])) }).s.executer(ECRAN, demande('lancer'));
    assert.equal(base.e.groupes.length, 1, 'le groupe est quand même écrit : l\'humain a le dernier mot');
    const [nom, , membres, raison, confiance] = base.e.groupes[0];
    assert.equal(nom, 'Ciment gris');
    assert.deepEqual(JSON.parse(membres), [{ article_fournisseur_id: ID(1), coefficient: 0.04 }, { article_fournisseur_id: ID(2), coefficient: 25 }]);
    assert.equal(confiance, 'basse');
    assert.equal(raison, 'À confirmer : prix de 0,40 à 250,00 € par kg (×625,0), contenu à vérifier. même ciment, autre sac');
    assert.ok(raison.length <= 160);
    assert.equal(r.vague.a_confirmer, 1);
    console.log(`  recette C4 (groupe « À confirmer ») : confiance=${confiance} ; raison=« ${raison} » ; vague.a_confirmer=${r.vague.a_confirmer}`);
  });
  test('C4c.9 un groupe aux prix cohérents : la confiance et la raison de l\'IA passent telles quelles', async () => {
    const base = fausseBase({ articles: deuxSacs.map((a, i) => ({ ...a, prix_unitaire_ht: i ? 14 : 10 })) });
    const r = await service({ base, ia: iaTexte(groupeTexte('Ciment gris', [{ n: 1, contenu: 25 }, { n: 2, contenu: 35 }])) }).s.executer(ECRAN, demande('lancer'));
    const [, , , raison, confiance] = base.e.groupes[0];
    assert.equal(confiance, 'moyenne');
    assert.equal(raison, 'même ciment, autre sac');
    assert.equal(r.vague.a_confirmer, 0);
    console.log(`  recette C4 (groupe normal) : confiance=${confiance} ; raison=« ${raison} » ; vague.a_confirmer=${r.vague.a_confirmer}`);
  });
  test('C4c.10 sans référence existante visée : aucune lecture des prix validés ; plusieurs références visées : UNE lecture, liste en paramètre $1::uuid[]', async () => {
    const sans = fausseBase();
    await service({ base: sans }).s.executer(ECRAN, demande('lancer'));
    assert.equal(sans.e.prixLus.length, 0);
    assert.ok(sans.sqls().every((q) => !q.includes(LECTURE_PRIX)));
    const contexte = { references: [{ id: REF1, nom: 'Ciment gris', unite_reference: 'kg' }, { id: REF2, nom: 'Tube PVC', unite_reference: 'm' }, { id: REF3, nom: 'Peinture', unite_reference: 'l' }], exemples: [], refus: [] };
    const base = fausseBase({ contexte, prixValides: [{ article_reference_id: REF1, prix_ramene: 0.4 }, { article_reference_id: REF2, prix_ramene: 3 }] });
    const ia = iaTexte(groupeTexte('CIMENT  gris', [{ n: 1, contenu: 25 }, { n: 2, contenu: 25 }]), groupeTexte('Tube PVC', [{ n: 3, contenu: 1 }]));
    await service({ base, ia }).s.executer(ECRAN, demande('lancer'));
    assert.equal(base.e.prixLus.length, 1, 'une seule lecture pour la vague');
    assert.deepEqual([...base.e.prixLus[0].v[0]].sort(), [REF1, REF2]);
    assert.equal(base.e.prixLus[0].sql, SQL_PRIX_VALIDES);
    assert.match(base.e.prixLus[0].sql, /r\.valide_le is not null and r\.article_reference_id = any\(\$1::uuid\[\]\)/);
    assert.equal(base.e.groupes.length, 2, 'un lot de 3 articles : deux groupes, deux références existantes visées');
    const lecture = base.sqls().findIndex((q) => q.includes(LECTURE_PRIX));
    assert.ok(lecture >= 0 && lecture < base.sqls().findIndex((q) => q.includes('suggerer_groupe_ia')), 'lue AVANT le premier groupe');
  });
  test('C4c.12 la lecture des prix validés échoue : aucun appel à suggerer_groupe_ia, la vague est reprise comme les autres erreurs de base', async () => {
    const contexte = { references: [{ id: REF1, nom: 'Ciment gris', unite_reference: 'kg' }], exemples: [], refus: [] };
    const base = fausseBase({ articles: deuxSacs, contexte, erreurSur: LECTURE_PRIX, erreur: new ErreurConnexionBase('coupée') });
    await assert.rejects(service({ base, ia: iaTexte(groupeTexte('Ciment gris', [{ n: 1, contenu: 25 }, { n: 2, contenu: 35 }])) }).s.executer(ECRAN, demande('lancer')), refuse(503, 'base_injoignable'));
    assert.equal(base.e.groupes.length, 0);
    assert.equal(base.sqls().filter((q) => q.includes(LECTURE_PRIX)).length, 2, 'une coupure : une reprise, comme les autres écritures de la vague');
    assert.ok(base.sqls().every((q) => !q.includes('suggerer_groupe_ia')));
    // Relecture Fable : un délai dépassé (57014, pas une coupure) : une seule lecture, aucun groupe écrit, refus « echec ».
    const delai = fausseBase({ articles: deuxSacs, contexte, erreurSur: LECTURE_PRIX, erreur: Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }) });
    await assert.rejects(service({ base: delai, ia: iaTexte(groupeTexte('Ciment gris', [{ n: 1, contenu: 25 }, { n: 2, contenu: 35 }])) }).s.executer(ECRAN, demande('lancer')), refuse(500, 'echec'));
    assert.equal(delai.e.groupes.length, 0);
    assert.equal(delai.sqls().filter((q) => q.includes(LECTURE_PRIX)).length, 1, 'pas une coupure : aucune reprise');
    assert.ok(delai.sqls().every((q) => !q.includes('suggerer_groupe_ia')));
  });
  test('C4c.15 lancer et continuer rendent vague.a_confirmer (0 sans marque) ; la passe compte la confiance FINALE en « basse »', async () => {
    const l = await service({ base: fausseBase() }).s.executer(ECRAN, demande('lancer'));
    assert.equal(l.vague.a_confirmer, 0);
    const contexte = { references: [{ id: REF1, nom: 'Ciment gris', unite_reference: 'kg' }], exemples: [], refus: [] };
    const base = fausseBase({ passe: passeEnCours(), articles: [deuxSacs[0]], contexte, prixValides: [{ article_reference_id: REF1, prix_ramene: 0.4 }], groupeEcrits: 1 });
    const c = await service({ base, ia: iaTexte(groupeTexte('Ciment gris', [{ n: 1, contenu: 0.04 }])) }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(c.vague.a_confirmer, 1, 'un article seul qui rejoint une référence validée à 0,40 €/kg avec un prix ramené à 250 €/kg');
    assert.equal(base.e.groupes[0][4], 'basse');
    assert.equal(base.e.passe.confiance_basse, 1, 'l\'IA disait « moyenne » : la passe compte la confiance finale');
    const vide = await service({ base: fausseBase({ passe: passeEnCours() }), ia: iaTexte('') }).s.executer(ECRAN, demande('continuer', { passe_id: PASSE }));
    assert.equal(vide.vague.a_confirmer, 0, 'cas vide : rien à écrire, a_confirmer 0');
  });
});
