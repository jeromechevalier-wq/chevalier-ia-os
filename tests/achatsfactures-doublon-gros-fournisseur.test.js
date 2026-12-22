// Contrôles 0 (22/12/2026) : le contrôle « Doublon » d'un fournisseur de 500 factures ou plus. Avant : les trois lecteurs (liste, fiche, assistant) donnaient `null` aux contrôles
// (« Non contrôlé : factures précédentes illisibles, réessayer » pour toujours). Après : le « Doublon » ne lit que les factures de même numéro (sinon même TTC et même date), plus
// les factures du fournisseur dont la clé d'identité (`numero_normalise`) est VIDE et dont le numéro affiché a la même forme normalisée ; « IBAN » et « Doublon probable » gardent la limite.
// Données POSSIBLES en base : jamais deux factures de même SIREN et de même `numero_normalise` non vide (index unique de 004_factures.sql) ; `numero_normalise` suit la règle de
// `numeroNormalise`. DÉPÔT PUBLIC : fournisseurs, numéros et montants INVENTÉS (« Fournisseur A », « FA-100 »).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculerPastilles, niveauPastille, LIMITE_HISTORIQUE } from '../js/modules/achatsfactures/pastilles.js';
import { controlerFacture, numeroNormalise, cleDoublon, VERSION_REGLE } from '../js/modules/achatsfactures/controles.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { lecturesDoublon } from '../js/modules/achatsfactures/lectures-page.js';
import { IDENT, listeComplete } from './_donnees-achatsfactures.js';
import { fausseBase, donneesDeBase, service, EMAIL, id, AG_ACTIVE } from './_achats-essai.js';

// Contrôles 1 (22/12/2026) : la panne dit « Contrôle non fait : recharge la page » sur la ligne ; l'ancienne raison passe dans la bulle ⓘ (`bulle`).
const ILLISIBLES = 'Non contrôlé : factures précédentes illisibles, réessayer';
const PANNE = 'Contrôle non fait : recharge la page';
const TVA_UE = 'DE123456789';
// Une facture « à traiter » qui passe tous les contrôles de la liste d'essai (SIRET valide, totaux justes, lignes lues), renommée « Fournisseur A ».
const MODELE = listeComplete().find((f) => f.id === 'a1');
const SIREN = MODELE.fournisseur_siren;
/** Une facture du fournisseur A. `cleVide` : la colonne `numero_normalise` (clé d'identité) est vide, le numéro affiché est rempli (numéro corrigé vers un numéro déjà pris, 074). */
const fac = (idf, numero, o = {}) => {
  const { extr = {}, cleVide = false, ue = false, ...reste } = o;
  const f = { ...MODELE, id: idf, fournisseur: 'Fournisseur A', numero, numero_normalise: cleVide ? null : numeroNormalise(numero), montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_somme_ht: 100, date_facture: '2026-11-20', ...reste };
  const fournisseur = ue ? { nom: 'Fournisseur A', siret: null, siren: null, tva_ue: TVA_UE } : { ...MODELE.extraction.fournisseur, nom: 'Fournisseur A' };
  f.extraction = { ...MODELE.extraction, fournisseur, numero, montant_ht: f.montant_ht, montant_tva: f.montant_tva, montant_ttc: f.montant_ttc, date_facture: f.date_facture, ...extr };
  if (ue) f.fournisseur_siren = null;
  return f;
};
/** `n` factures déjà validées du même fournisseur, toutes de numéro, de TTC et de date différents de la facture contrôlée. */
const historique = (n, o = {}) => Array.from({ length: n }, (_, i) => fac(`h${i}`, `H-${i}`, { statut: 'acceptee', montant_ttc: 1000 + i, date_facture: '2026-01-15', date_decision: '2026-01-16T09:00:00Z', ...o }));
const CIBLE = (o = {}) => fac('cible', 'FA-100', o);
const doublonDe = (controles) => controles.find((c) => c.id === 'doublon');
/** Ce que la liste dit du « Doublon » (le point de la pastille, ou null s'il n'y en a pas). */
const pointDoublon = (p) => (p.points ?? []).find((x) => /^Doublon /.test(x.message))?.message ?? null;

/** Faux client de la base pour la fiche (mêmes règles que celui du plan de la page) : note chaque lecture ; `panne(options)` peut lever. */
function clientFiche(factures, { panne = null } = {}) {
  const appels = [];
  const passe = (l, [col, op, v]) => (op === 'eq' ? String(l[col]) === String(v) : op === 'neq' ? String(l[col]) !== String(v) : op === 'is' ? (v === null ? l[col] == null : l[col] === v)
    : op === 'ilike' ? String(l[col] ?? '').toLowerCase() === String(v).toLowerCase() : false);
  return {
    appels,
    client: {
      cleBase: () => 'base-essai',
      async lire(t, o = {}) {
        appels.push({ table: t, filtres: o.filtres ?? [] });
        if (panne) panne(o);
        let l = factures.filter((x) => (o.filtres ?? []).every((f) => passe(x, f)));
        const tronque = !!o.tailleLot && o.pagesMax === 1 && l.length > o.tailleLot;
        if (o.tailleLot) l = l.slice(0, o.tailleLot);
        return { lignes: l.map((x) => Object.fromEntries(o.colonnes.map((c) => [c, x[c] ?? null]))), tronque, message: '' };
      },
    },
  };
}
const ciblees = (appels) => appels.filter((a) => a.filtres.some(([c]) => c === 'numero_normalise' || c === 'montant_ttc'));
/** Ce que fait la fiche (examiner.js) : la lecture des 500, puis, si elle est coupée, les lectures ciblées (en échec : null). Rend les contrôles et les lectures faites. */
async function controlesDeLaFiche(factures, f, options = {}) {
  const { client, appels } = clientFiche(factures, options);
  const dn = creerDonneesExaminer({ client, actions: {} });
  const ue = f.fournisseur_siren ? null : f.extraction?.fournisseur?.tva_ue;
  const meme = ue ? await dn.listerMemeTvaUe(ue, f.fournisseur, f.id) : await dn.listerMemeFournisseur(SIREN, f.id);
  const memesDoublon = meme === null ? await dn.listerMemeCleDoublon(f).catch(() => null) : undefined;
  return { controles: controlerFacture(f, meme, [{ position: 1 }], IDENT, memesDoublon !== undefined ? { memesDoublon } : {}), appels, meme, memesDoublon };
}
/** La pastille de la liste pour la facture `idf` (lignes lues : une ligne par facture). */
const pastilleListe = (toutes, idf, complete = true) => calculerPastilles(toutes, Object.fromEntries(toutes.map((f) => [f.id, 1])), complete, true, IDENT)[idf];
/** Liste et fiche disent la même chose du « Doublon » (même point ou aucun) ; rend le contrôle de la fiche. */
async function memeChoseListeFiche(toutes, f) {
  const fiche = await controlesDeLaFiche(toutes, f);
  const d = doublonDe(fiche.controles);
  const attendu = d.etat === 'alerte' || d.etat === 'anomalie' ? (d.phrase.startsWith('Doublon') ? d.phrase : `Doublon : ${d.phrase}`) : null;
  assert.equal(pointDoublon(pastilleListe(toutes, f.id)), attendu);
  return { d, fiche };
}

describe('Contrôles 0 : le « Doublon » d’un fournisseur de 500 factures ou plus (liste et fiche)', () => {
  test('CG-0 la règle a changé de version (statut rangé recalculé) et la clé du doublon suit la même lecture du numéro', () => {
    assert.ok(VERSION_REGLE >= 2); // Contrôles 1 : 3
    assert.deepEqual(cleDoublon(CIBLE()), { numero: 'FA-100' });
    assert.deepEqual(cleDoublon(CIBLE({ cleVide: true })), { numero: 'FA-100' }, 'colonne vide : le numéro affiché');
    assert.deepEqual(cleDoublon(fac('x', null, { extr: { numero: null } })), { ttc: 120, date: '2026-11-20' });
    assert.equal(cleDoublon(fac('x', null, { montant_ttc: null, extr: { numero: null } })), null);
  });

  test('CG-1 600 factures, une facture « à traiter » sans jumelle → plus de point « illisibles », liste = fiche', async () => {
    const toutes = [...historique(600), CIBLE()];
    const p = pastilleListe(toutes, 'cible');
    assert.doesNotMatch(p.texte, /illisibles/);
    assert.notEqual(p.niveau, 'danger', p.texte);
    const { d, fiche } = await memeChoseListeFiche(toutes, CIBLE());
    assert.equal(d.etat, 'ok'); assert.equal(d.phrase, 'Aucun');
    assert.deepEqual(p, niveauPastille(fiche.controles, CIBLE()));
    // avant le correctif, la même liste donnait le point orange « illisibles »
    assert.match(niveauPastille(controlerFacture(CIBLE(), null, [{ position: 1 }], IDENT), CIBLE()).texte, /recharge la page/); // Contrôles 1 : la panne est un gris « non fait », plus un point
  });

  test('CG-2a la facture contrôlée a la clé vide, l’original validé porte la clé → rouge « N° FA-100 déjà porté par une facture qui compte », liste = fiche', async () => {
    const original = fac('original', 'FA-100', { statut: 'acceptee', date_decision: '2026-11-21T09:00:00Z' });
    const copie = CIBLE({ cleVide: true });
    const toutes = [...historique(300), original, ...historique(600).slice(300), copie];
    const { d } = await memeChoseListeFiche(toutes, copie);
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA-100 déjà porté par une facture qui compte'); assert.equal(d.autreId, 'original');
    assert.equal(pastilleListe(toutes, 'cible').rouge, true);
  });

  test('CG-2b l’inverse (relecture Fable, constat 1) : la facture contrôlée porte la clé, l’autre a la clé vide et le même numéro affiché → orange, liste = fiche', async () => {
    const autre = fac('autre', 'FA 100', { cleVide: true, date_decision: null }); // « FA 100 » se normalise en « FA-100 »
    const toutes = [...historique(600), autre, CIBLE()];
    const { d, fiche } = await memeChoseListeFiche(toutes, CIBLE());
    assert.equal(d.etat, 'alerte'); assert.equal(d.autreId, 'autre'); assert.match(d.phrase, /Doublon possible : n° FA 100 aussi sur une autre facture/);
    assert.equal(ciblees(fiche.appels).length, 2, 'même clé, puis clé vide');
    assert.deepEqual(ciblees(fiche.appels)[1].filtres.slice(0, 2), [['fournisseur_siren', 'eq', SIREN], ['numero_normalise', 'is', null]]);
    // une facture à clé vide d'un AUTRE numéro n'est pas gardée
    const autreNumero = fac('autre', 'FA-101', { cleVide: true });
    assert.equal(doublonDe((await controlesDeLaFiche([...historique(600), autreNumero, CIBLE()], CIBLE())).controles).etat, 'ok');
  });

  test('CG-2c la seconde lecture (clé vide) coupée à 500 ou en panne → « non contrôlé », jamais vert', async () => {
    const vides = Array.from({ length: LIMITE_HISTORIQUE }, (_, i) => fac(`v${i}`, `V-${i}`, { cleVide: true, statut: 'acceptee' }));
    const coupee = await controlesDeLaFiche([...historique(100), ...vides, CIBLE()], CIBLE());
    assert.equal(coupee.memesDoublon, null);
    assert.equal(doublonDe(coupee.controles).phrase, PANNE); assert.equal(doublonDe(coupee.controles).bulle, ILLISIBLES);
    const panne = await controlesDeLaFiche([...historique(600), CIBLE()], CIBLE(), { panne: (o) => { if (o.filtres.some(([c, op]) => c === 'numero_normalise' && op === 'is')) throw new Error('panne'); } });
    assert.equal(panne.memesDoublon, null);
    assert.equal(doublonDe(panne.controles).etat, 'indisponible'); assert.equal(doublonDe(panne.controles).phrase, PANNE); assert.equal(doublonDe(panne.controles).bulle, ILLISIBLES);
  });

  test('CG-3 sans numéro, même TTC et même date qu’une facture du fournisseur → orange « même TTC et même date », UNE lecture ciblée, liste = fiche', async () => {
    const sansNumero = fac('cible', null, { extr: { numero: null } });
    const pareille = fac('pareille', 'H-PAREILLE', { statut: 'acceptee', date_decision: '2026-11-21T09:00:00Z' }); // TTC 120, 20/11/2026
    const toutes = [...historique(600), pareille, sansNumero];
    const { d, fiche } = await memeChoseListeFiche(toutes, sansNumero);
    assert.equal(d.etat, 'alerte'); assert.equal(d.autreId, 'pareille');
    assert.match(d.phrase, /même TTC et même date que le n° H-PAREILLE/);
    assert.equal(ciblees(fiche.appels).length, 1, 'pas de lecture « clé vide » sans numéro');
  });

  test('CG-4 « IBAN » et « Doublon probable » de ce fournisseur : inchangés (gris, mêmes phrases) ; seul le « Doublon » change', () => {
    const f = CIBLE();
    const contenu = { voisines: null, lignesVoisines: null, raison: 'trop', lignes: [] };
    const avant = controlerFacture(f, null, [{ position: 1 }], IDENT, { contenu });
    const apres = controlerFacture(f, null, [{ position: 1 }], IDENT, { contenu, memesDoublon: [] });
    assert.equal(avant.length, apres.length);
    avant.forEach((c, i) => { if (c.id !== 'doublon') assert.deepEqual(apres[i], c, c.id); });
    assert.equal(apres.find((c) => c.id === 'iban').etat, 'indisponible');
    const contenuCtl = apres.find((c) => c.id === 'doublon_contenu');
    assert.equal(contenuCtl.etat, 'indisponible'); assert.match(contenuCtl.phrase, /500 ou plus/);
    assert.equal(doublonDe(apres).etat, 'ok');
  });

  test('CG-5 fiche : lecture des 500 coupée → les lectures ciblées (filtres du plan) ; en échec → null, phrase d’aujourd’hui', async () => {
    const toutes = [...historique(600), CIBLE()];
    const ok = await controlesDeLaFiche(toutes, CIBLE());
    assert.equal(ok.meme, null);
    assert.deepEqual(ok.memesDoublon, []);
    assert.equal(ok.appels.length, 3, 'la lecture des 500, puis les deux lectures ciblées');
    assert.deepEqual(ok.appels.slice(1).map((a) => a.filtres), lecturesDoublon(CIBLE()).map((l) => l.filtres));
    assert.deepEqual(ok.appels[1].filtres.slice(0, 2), [['fournisseur_siren', 'eq', SIREN], ['numero_normalise', 'eq', 'FA-100']]);
    const panne = await controlesDeLaFiche(toutes, CIBLE(), { panne: (o) => { if (o.filtres.some(([c]) => c === 'numero_normalise')) throw new Error('panne'); } });
    assert.equal(panne.memesDoublon, null);
    assert.equal(doublonDe(panne.controles).etat, 'indisponible'); assert.equal(doublonDe(panne.controles).phrase, PANNE); assert.equal(doublonDe(panne.controles).bulle, ILLISIBLES);
  });

  test('CG-7 moins de 500 factures : AUCUNE lecture de plus, résultats identiques à avant', async () => {
    const autre = fac('autre', 'FA 100', { cleVide: true });
    const toutes = [...historique(40), autre, CIBLE()];
    const fiche = await controlesDeLaFiche(toutes, CIBLE());
    assert.equal(fiche.appels.length, 1, 'seulement la lecture des voisines');
    assert.equal(fiche.memesDoublon, undefined);
    const avant = controlerFacture(CIBLE(), fiche.meme, [{ position: 1 }], IDENT);
    assert.deepEqual(fiche.controles, avant);
    assert.equal(doublonDe(fiche.controles).etat, 'alerte');
    assert.deepEqual(pastilleListe(toutes, 'cible'), niveauPastille(avant, CIBLE()));
  });

  test('CG-7b le seuil : 499 autres factures → lecture complète (aucune ciblée) ; 500 → lectures ciblées ; même résultat, liste = fiche', async () => {
    const autre = fac('autre', 'FA 100', { cleVide: true });
    for (const [n, lecturesCiblees] of [[498, 0], [499, 2]]) { // + « autre » = 499 ou 500 autres factures
      const toutes = [...historique(n), autre, CIBLE()];
      const { d, fiche } = await memeChoseListeFiche(toutes, CIBLE());
      assert.equal(ciblees(fiche.appels).length, lecturesCiblees, `${n + 1} autres factures`);
      assert.equal(d.etat, 'alerte', `${n + 1} autres factures`); assert.equal(d.autreId, 'autre');
    }
  });

  test('CG-9 une jumelle REJETÉE ne compte pas (« Aucun »), liste = fiche', async () => {
    const rejetee = fac('rejetee', 'FA 100', { cleVide: true, statut: 'refusee' });
    const { d } = await memeChoseListeFiche([...historique(600), rejetee, CIBLE()], CIBLE());
    assert.equal(d.etat, 'ok'); assert.equal(d.phrase, 'Aucun');
  });

  test('CG-10 fournisseur de l’UE (sans SIREN, n° de TVA) : lecture ciblée par nom + clé, une facture d’un AUTRE n° de TVA écartée, liste = fiche', async () => {
    const histo = historique(600, { ue: true });
    const original = fac('original', 'FA-100', { ue: true, statut: 'acceptee' });
    const copie = CIBLE({ ue: true, cleVide: true });
    const { d, fiche } = await memeChoseListeFiche([...histo, original, copie], copie);
    assert.equal(d.etat, 'anomalie'); assert.equal(d.autreId, 'original');
    assert.deepEqual(ciblees(fiche.appels)[0].filtres.slice(0, 2), [['fournisseur', 'ilike', 'Fournisseur A'], ['numero_normalise', 'eq', 'FA-100']]);
    // même nom, AUTRE n° de TVA : pas le même fournisseur
    const etranger = fac('original', 'FA-100', { ue: true, statut: 'acceptee', extr: { fournisseur: { nom: 'Fournisseur A', siret: null, siren: null, tva_ue: 'DE999999999' } } });
    const r = await memeChoseListeFiche([...histo, etranger, copie], copie);
    assert.equal(r.d.etat, 'ok');
  });

  test('CG-11 liste incomplète (lecture coupée) : le « Doublon » reste « non contrôlé » (Contrôles 1 : gris « non fait », panne), jamais vert', () => {
    const toutes = [...historique(600), CIBLE()];
    const p = pastilleListe(toutes, 'cible', false);
    assert.equal(p.niveau, 'neutre'); assert.equal(p.nonFait, 'panne'); assert.equal(p.texte, PANNE);
  });

  test('CG-8 5 000 factures d’un même fournisseur dans la liste, sans boucle n × n (lectures du numéro comptées)', () => {
    const toutes = [...historique(4990), ...Array.from({ length: 10 }, (_, i) => fac(`av${i}`, `FA-${200 + i}`))];
    let lectures = 0;
    const comptees = toutes.map((f) => { const { numero_normalise: n, ...reste } = f; return Object.defineProperty(reste, 'numero_normalise', { get() { lectures += 1; return n; }, enumerable: true }); });
    const r = calculerPastilles(comptees, Object.fromEntries(toutes.map((f) => [f.id, 1])), true, true, IDENT);
    for (let i = 0; i < 10; i += 1) assert.doesNotMatch(r[`av${i}`].texte, /illisibles/);
    assert.ok(lectures < toutes.length * 10, `${lectures} lectures du numéro pour ${toutes.length} factures`);
  });
});

describe('Contrôles 0 : l’assistant (lire_facture_achat, valider_facture_achat), même résultat que la fiche', () => {
  const F1 = id(1);
  const SIREN_A = '123456789';
  const vieille = (i, o = {}) => ({ id: id(5000 + i), fournisseur: 'Matériaux Essai', fournisseur_siren: SIREN_A, numero: `H-${i}`, numero_normalise: `H-${i}`, date_facture: '2026-01-15',
    montant_ht: 1000 + i, montant_ttc: 1200 + i, statut: 'acceptee', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, created_at: '2026-01-15T10:00:00Z', extraction: null,
    iban_normalise: null, etablissement_id: null, date_decision: '2026-01-16T09:00:00Z', ...o });
  const historiqueBase = (n, o = {}) => Array.from({ length: n }, (_, i) => vieille(i, o));
  /** La base d'essai : F1 (« FA-1 », clé « FA-1 » selon la règle, ou vide) + `enPlus`. */
  const donnees = (enPlus, { f1 = {}, confirmes = null } = {}) => {
    const d = donneesDeBase();
    Object.assign(d.factures[0], { numero_normalise: 'FA-1' }, f1);
    d.factures.push(...enPlus);
    if (confirmes) d.factures_meme_confirmes = confirmes;
    return d;
  };
  const base = (enPlus, o = {}) => {
    const b = fausseBase({ donnees: donnees(enPlus, o), ...(o.confirmes ? { colonnesEnPlus: { factures_meme_confirmes: ['manuelle_id', 'autre_id'] } } : {}) });
    return { b, ...service({ base: b }) };
  };
  const cibleesSql = (b) => b.journal.filter((j) => /from public\."factures"/.test(j.sql) && /"numero_normalise" (= |is null)|"montant_ttc" = /.test(j.sql));
  const lireD = async (e) => doublonDe((await e.s.lireFacture({ email: EMAIL, factureId: F1 })).controles);
  /** Le « Doublon » de la fiche pour la même base (faux client du navigateur, mêmes lignes). */
  async function doublonFiche(enPlus, o = {}) {
    const d = donnees(enPlus, o);
    const f1 = d.factures[0];
    const { client } = clientFiche(d.factures);
    const dn = creerDonneesExaminer({ client, actions: {} });
    const ue = f1.fournisseur_siren ? null : f1.extraction?.fournisseur?.tva_ue;
    const meme = ue ? await dn.listerMemeTvaUe(ue, f1.fournisseur, F1) : await dn.listerMemeFournisseur(SIREN_A, F1);
    return doublonDe(controlerFacture(f1, meme, [], null, meme === null ? { memesDoublon: await dn.listerMemeCleDoublon(f1) } : {}));
  }
  async function pareil(enPlus, o = {}) {
    const ass = await lireD(base(enPlus, o));
    const fiche = await doublonFiche(enPlus, o);
    assert.equal(ass.etat, fiche.etat); assert.equal(ass.phrase, fiche.phrase);
    return ass;
  }

  test('CG-6 sans jumelle : vert « Aucun », deux lectures ciblées ; la décision ne déclare plus « illisibles »', async () => {
    const e = base(historiqueBase(600));
    const d = await lireD(e);
    assert.equal(d.etat, 'ok'); assert.equal(d.phrase, 'Aucun');
    assert.equal(cibleesSql(e.b).length, 2);
    const err = await e.s.validerFacture({ email: EMAIL, factureId: F1, agenceId: AG_ACTIVE }).catch((x) => x);
    for (const a of err?.alertes ?? []) assert.doesNotMatch(a.message, /illisibles/);
  });

  test('CG-6a F1 a la clé vide, l’original validé porte la clé « FA-1 » → rouge, déclaré à la décision, assistant = fiche', async () => {
    const original = vieille(9000, { numero: 'FA-1', numero_normalise: 'FA-1' });
    const d = await pareil([...historiqueBase(600), original], { f1: { numero_normalise: null } });
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA-1 déjà porté par une facture qui compte');
    const e = base([...historiqueBase(600), original], { f1: { numero_normalise: null } });
    const err = await e.s.validerFacture({ email: EMAIL, factureId: F1, agenceId: AG_ACTIVE }).catch((x) => x);
    assert.equal(err.code, 'motif_obligatoire');
    assert.ok(err.alertes.some((a) => a.code === 'doublon' && a.niveau === 'rouge' && /déjà porté par une facture qui compte/.test(a.message)));
  });

  test('CG-6b l’inverse : F1 porte la clé, une facture validée à clé vide affiche « FA 1 » → rouge, assistant = fiche', async () => {
    const autre = vieille(9001, { numero: 'FA 1', numero_normalise: null });
    const d = await pareil([...historiqueBase(600), autre]);
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA 1 déjà porté par une facture qui compte');
  });

  test('CG-6c la seconde lecture (clé vide) coupée → « non contrôlé » chez l’assistant comme sur la fiche', async () => {
    const vides = historiqueBase(LIMITE_HISTORIQUE).map((x, i) => ({ ...x, id: id(20000 + i), numero: `V-${i}`, numero_normalise: null }));
    const d = await pareil([...historiqueBase(100), ...vides]);
    assert.equal(d.etat, 'indisponible'); assert.equal(d.phrase, PANNE); assert.equal(d.nonFait, 'panne'); // l'assistant voit la marque (Contrôles 1)
  });

  test('CG-6d sans numéro, même TTC et même date → orange, UNE lecture ciblée par TTC + date, assistant = fiche', async () => {
    const pareille = vieille(9002, { numero: 'H-PAREILLE', numero_normalise: 'H-PAREILLE', montant_ttc: 120, date_facture: '2026-11-20' });
    const f1 = { numero: null, numero_normalise: null, extraction: { ...donneesDeBase().factures[0].extraction, numero: null } };
    const d = await pareil([...historiqueBase(600), pareille], { f1 });
    assert.equal(d.etat, 'alerte'); assert.match(d.phrase, /même TTC et même date que le n° H-PAREILLE/);
    const e = base([...historiqueBase(600), pareille], { f1 });
    await lireD(e);
    assert.equal(cibleesSql(e.b).length, 1);
    assert.match(cibleesSql(e.b)[0].sql, /"montant_ttc" = .*"date_facture" = /s);
  });

  test('CG-6e « Oui, c’est la même facture » confirmé : la jumelle n’est plus comptée par la lecture ciblée', async () => {
    const autre = vieille(9001, { numero: 'FA 1', numero_normalise: null });
    const sans = await lireD(base([...historiqueBase(600), autre]));
    assert.equal(sans.etat, 'anomalie');
    const avec = await lireD(base([...historiqueBase(600), autre], { confirmes: [{ manuelle_id: F1, autre_id: autre.id }] }));
    assert.equal(avec.etat, 'ok');
  });

  test('CG-6f jumelle rejetée : « Aucun », assistant = fiche', async () => {
    const d = await pareil([...historiqueBase(600), vieille(9001, { numero: 'FA 1', numero_normalise: null, statut: 'refusee' })]);
    assert.equal(d.etat, 'ok');
  });

  test('CG-6g fournisseur de l’UE (sans SIREN) : lecture ciblée par nom, rouge, assistant = fiche', async () => {
    const extr = { fournisseur: { nom: 'Matériaux Essai', tva_ue: TVA_UE } };
    const histo = historiqueBase(600, { fournisseur_siren: null, extraction: extr });
    const original = vieille(9000, { numero: 'FA-1', numero_normalise: 'FA-1', fournisseur_siren: null, extraction: extr });
    const d = await pareil([...histo, original], { f1: { fournisseur_siren: null, numero_normalise: null, extraction: { ...donneesDeBase().factures[0].extraction, fournisseur: { nom: 'Matériaux Essai', tva_ue: TVA_UE } } } });
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA-1 déjà porté par une facture qui compte');
  });

  test('CG-7 assistant : le seuil (499 autres factures : aucune lecture ciblée ; 500 : deux), même résultat', async () => {
    const autre = vieille(9001, { numero: 'FA 1', numero_normalise: null });
    for (const [n, attendu] of [[498, 0], [499, 2]]) {
      const e = base([...historiqueBase(n), autre]);
      const d = await lireD(e);
      assert.equal(cibleesSql(e.b).length, attendu, `${n + 1} autres factures`);
      assert.equal(d.etat, 'anomalie', `${n + 1} autres factures`);
    }
    const e = base(historiqueBase(30));
    await lireD(e);
    assert.equal(cibleesSql(e.b).length, 0);
  });
});
