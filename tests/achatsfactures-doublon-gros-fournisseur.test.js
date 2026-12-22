// Contrôles 0 (22/12/2026) : le contrôle « Doublon » d'un fournisseur de 500 factures ou plus. Avant : les trois lecteurs (liste, fiche, assistant) donnaient `null` aux contrôles
// (« Non contrôlé : factures précédentes illisibles, réessayer » pour toujours). Après : le « Doublon » ne lit que les factures de même numéro (sinon même TTC et même date) ;
// « IBAN » et « Doublon probable » gardent la limite. DÉPÔT PUBLIC : fournisseurs, numéros et montants INVENTÉS (« Fournisseur A », « FA-100 »).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculerPastilles, niveauPastille, LIMITE_HISTORIQUE } from '../js/modules/achatsfactures/pastilles.js';
import { controlerFacture, numeroNormalise, cleDoublon, VERSION_REGLE } from '../js/modules/achatsfactures/controles.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { lectureMemeCleDoublon } from '../js/modules/achatsfactures/lectures-page.js';
import { IDENT, listeComplete } from './_donnees-achatsfactures.js';
import { fausseBase, donneesDeBase, service, EMAIL, id, AG_ACTIVE } from './_achats-essai.js';

const ILLISIBLES = 'Non contrôlé : factures précédentes illisibles, réessayer';
// Une facture « à traiter » qui passe tous les contrôles de la liste d'essai (SIRET valide, totaux justes, destinataire lu, lignes lues), renommée « Fournisseur A ».
const MODELE = listeComplete().find((f) => f.id === 'a1');
const SIREN = MODELE.fournisseur_siren;
const fac = (idf, numero, o = {}) => {
  const { extr = {}, ...reste } = o;
  const f = { ...MODELE, id: idf, fournisseur: 'Fournisseur A', numero, numero_normalise: numeroNormalise(numero), montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_somme_ht: 100, date_facture: '2026-11-20', ...reste };
  f.extraction = { ...MODELE.extraction, fournisseur: { ...MODELE.extraction.fournisseur, nom: 'Fournisseur A' }, numero, montant_ht: f.montant_ht, montant_tva: f.montant_tva, montant_ttc: f.montant_ttc, date_facture: f.date_facture, ...extr };
  return f;
};
/** `n` factures déjà validées du même fournisseur, toutes de numéro, de TTC et de date différents de la facture contrôlée. */
const historique = (n) => Array.from({ length: n }, (_, i) => fac(`h${i}`, `H-${i}`, { statut: 'acceptee', montant_ttc: 1000 + i, date_facture: '2026-01-15', date_decision: '2026-01-16T09:00:00Z' }));
const CIBLE = () => fac('cible', 'FA-100');
const doublonDe = (controles) => controles.find((c) => c.id === 'doublon');

/** Faux client de la base pour la fiche (mêmes règles que celui du plan de la page) : note chaque lecture ; `panne(options)` peut lever. */
function clientFiche(factures, { panne = null } = {}) {
  const appels = [];
  const passe = (l, [col, op, v]) => (op === 'eq' ? String(l[col]) === String(v) : op === 'neq' ? String(l[col]) !== String(v) : op === 'ilike' ? String(l[col] ?? '').toLowerCase() === String(v).toLowerCase() : false);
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
/** Ce que fait la fiche (examiner.js) : la lecture des 500, puis, si elle est coupée, la lecture ciblée (en échec : null). Rend les contrôles et les lectures faites. */
async function controlesDeLaFiche(factures, f, options = {}) {
  const { client, appels } = clientFiche(factures, options);
  const dn = creerDonneesExaminer({ client, actions: {} });
  const meme = await dn.listerMemeFournisseur(SIREN, f.id);
  const memesDoublon = meme === null ? await dn.listerMemeCleDoublon(f).catch(() => null) : undefined;
  return { controles: controlerFacture(f, meme, [{ position: 1 }], IDENT, memesDoublon !== undefined ? { memesDoublon } : {}), appels, meme, memesDoublon };
}
/** La pastille de la liste pour la facture `idf` (liste complète, lignes lues : une ligne par facture). */
const pastilleListe = (toutes, idf) => calculerPastilles(toutes, Object.fromEntries(toutes.map((f) => [f.id, 1])), true, true, IDENT)[idf];

describe('Contrôles 0 : le « Doublon » d’un fournisseur de 500 factures ou plus', () => {
  test('CG-0 la règle a changé de version (statut rangé recalculé) et la clé du doublon suit la même lecture du numéro', () => {
    assert.ok(VERSION_REGLE >= 2);
    assert.deepEqual(cleDoublon(CIBLE()), { numero: 'FA-100' });
    assert.deepEqual(cleDoublon(fac('x', null, { extr: { numero: null } })), { ttc: 120, date: '2026-11-20' });
    assert.equal(cleDoublon(fac('x', null, { montant_ttc: null, extr: { numero: null } })), null);
  });

  test('CG-1 liste : 600 factures du même fournisseur, une facture « à traiter » sans jumelle → le Doublon n’est plus un point (plus « illisibles »), même résultat que la fiche', async () => {
    const toutes = [...historique(600), CIBLE()];
    const p = pastilleListe(toutes, 'cible');
    assert.doesNotMatch(p.texte, /illisibles/);
    assert.notEqual(p.niveau, 'danger', p.texte);
    const fiche = await controlesDeLaFiche(toutes, CIBLE());
    assert.equal(doublonDe(fiche.controles).etat, 'ok');
    assert.equal(doublonDe(fiche.controles).phrase, 'Aucun');
    // parité : la pastille de la liste est celle que donnent les contrôles de la fiche
    assert.deepEqual(p, niveauPastille(fiche.controles, CIBLE()));
    // avant le correctif, la même liste donnait le point orange « illisibles »
    const avant = niveauPastille(controlerFacture(CIBLE(), null, [{ position: 1 }], IDENT), CIBLE());
    assert.match(avant.texte, /illisibles/);
  });

  test('CG-2 avec une jumelle de même numéro déjà validée → rouge « N° FA-100 déjà accepté », la bonne autre facture, dans la liste et sur la fiche', async () => {
    const jumelle = fac('jumelle', 'FA-100', { statut: 'acceptee', date_decision: '2026-11-21T09:00:00Z' });
    const toutes = [...historique(300), jumelle, ...historique(600).slice(300), CIBLE()];
    const p = pastilleListe(toutes, 'cible');
    assert.equal(p.niveau, 'danger'); assert.equal(p.rouge, true);
    assert.match(p.texte, /Doublon : N° FA-100 déjà accepté/);
    const fiche = await controlesDeLaFiche(toutes, CIBLE());
    const d = doublonDe(fiche.controles);
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA-100 déjà accepté'); assert.equal(d.autreId, 'jumelle');
    assert.deepEqual(p, niveauPastille(fiche.controles, CIBLE()));
  });

  test('CG-3 sans numéro, même TTC et même date qu’une facture du fournisseur → orange « même TTC et même date », liste et fiche', async () => {
    const sansNumero = fac('cible', null, { extr: { numero: null } });
    const pareille = fac('pareille', 'H-PAREILLE', { statut: 'acceptee', date_decision: '2026-11-21T09:00:00Z' }); // TTC 120, 20/11/2026
    const toutes = [...historique(600), pareille, sansNumero];
    const p = pastilleListe(toutes, 'cible');
    assert.equal(p.niveau, 'danger'); assert.equal(p.rouge, false);
    assert.match(p.texte, /même TTC et même date que le n° H-PAREILLE/);
    const fiche = await controlesDeLaFiche(toutes, sansNumero);
    const d = doublonDe(fiche.controles);
    assert.equal(d.etat, 'alerte'); assert.equal(d.autreId, 'pareille');
    assert.ok(fiche.appels.some((a) => a.filtres.some(([c]) => c === 'montant_ttc') && a.filtres.some(([c]) => c === 'date_facture')), 'lecture ciblée par TTC et date');
    assert.deepEqual(p, niveauPastille(fiche.controles, sansNumero));
  });

  test('CG-4 « IBAN » et « Doublon probable » de ce fournisseur : inchangés (gris, mêmes phrases) ; seul le « Doublon » change', () => {
    const f = CIBLE();
    const contenu = { voisines: null, lignesVoisines: null, raison: 'trop', lignes: [] };
    const avant = controlerFacture(f, null, [{ position: 1 }], IDENT, { contenu });
    const apres = controlerFacture(f, null, [{ position: 1 }], IDENT, { contenu, memesDoublon: [] });
    assert.equal(avant.length, apres.length);
    avant.forEach((c, i) => { if (c.id !== 'doublon') assert.deepEqual(apres[i], c, c.id); });
    const iban = apres.find((c) => c.id === 'iban');
    assert.equal(iban.etat, 'indisponible'); // gris comme avant (ici : aucun IBAN lu), jamais comparé à l'historique coupé
    const contenuCtl = apres.find((c) => c.id === 'doublon_contenu');
    assert.equal(contenuCtl.etat, 'indisponible'); assert.match(contenuCtl.phrase, /500 ou plus/);
    assert.equal(doublonDe(apres).etat, 'ok');
  });

  test('CG-5 fiche : lecture des 500 coupée → UNE lecture ciblée (fournisseur + n° normalisé) ; en échec → null, phrase d’aujourd’hui', async () => {
    const toutes = [...historique(600), CIBLE()];
    const ok = await controlesDeLaFiche(toutes, CIBLE());
    assert.equal(ok.meme, null);
    assert.deepEqual(ok.memesDoublon, []);
    assert.equal(ok.appels.length, 2, 'la lecture des 500, puis la lecture ciblée');
    assert.deepEqual(ok.appels[1].filtres, lectureMemeCleDoublon(CIBLE()).filtres);
    assert.deepEqual(ok.appels[1].filtres.slice(0, 2), [['fournisseur_siren', 'eq', SIREN], ['numero_normalise', 'eq', 'FA-100']]);
    // lecture ciblée en panne : contrôle non fait, la phrase d'aujourd'hui
    const panne = await controlesDeLaFiche(toutes, CIBLE(), { panne: (o) => { if (o.filtres.some(([c]) => c === 'numero_normalise')) throw new Error('panne'); } });
    assert.equal(panne.memesDoublon, null);
    assert.equal(doublonDe(panne.controles).etat, 'indisponible'); assert.equal(doublonDe(panne.controles).phrase, ILLISIBLES);
    // encore 500 ou plus de même numéro (cas extrême) : null, jamais une comparaison sur une liste coupée
    const memes = Array.from({ length: LIMITE_HISTORIQUE + 1 }, (_, i) => fac(`m${i}`, 'FA-100', { statut: 'acceptee' }));
    const coupee = await controlesDeLaFiche([...memes, CIBLE()], CIBLE());
    assert.equal(coupee.memesDoublon, null);
  });

  test('CG-7 fournisseur de moins de 500 factures : AUCUNE lecture de plus, résultats identiques à avant', async () => {
    const jumelle = fac('jumelle', 'FA-100', { statut: 'acceptee' });
    const toutes = [...historique(40), jumelle, CIBLE()];
    const fiche = await controlesDeLaFiche(toutes, CIBLE());
    assert.equal(fiche.appels.length, 1, 'seulement la lecture des voisines');
    assert.equal(fiche.memesDoublon, undefined);
    const avant = controlerFacture(CIBLE(), fiche.meme, [{ position: 1 }], IDENT);
    assert.deepEqual(fiche.controles, avant);
    assert.equal(doublonDe(fiche.controles).etat, 'anomalie');
    assert.deepEqual(pastilleListe(toutes, 'cible'), niveauPastille(avant, CIBLE()));
  });

  test('CG-8 temps : 5 000 factures d’un même fournisseur dans la liste, sans boucle n × n (lecture des numéros comptée)', () => {
    const toutes = [...historique(4990), ...Array.from({ length: 10 }, (_, i) => fac(`av${i}`, `FA-${200 + i}`))];
    // On compte les lectures de `numero_normalise` : un index les lit une fois par facture (et une fois par facture contrôlée), jamais n × n.
    let lectures = 0;
    const comptees = toutes.map((f) => { const { numero_normalise: n, ...reste } = f; return Object.defineProperty(reste, 'numero_normalise', { get() { lectures += 1; return n; }, enumerable: true }); });
    const debut = Date.now();
    const r = calculerPastilles(comptees, Object.fromEntries(toutes.map((f) => [f.id, 1])), true, true, IDENT);
    const duree = Date.now() - debut;
    for (let i = 0; i < 10; i += 1) assert.doesNotMatch(r[`av${i}`].texte, /illisibles/);
    assert.ok(lectures < toutes.length * 10, `${lectures} lectures du numéro pour ${toutes.length} factures`);
    assert.ok(duree < 5000, `${duree} ms`);
  });
});

describe('Contrôles 0 : l’assistant (lire_facture_achat, valider_facture_achat), même résultat que la fiche', () => {
  const F1 = id(1);
  const historiqueBase = (n) => Array.from({ length: n }, (_, i) => ({ id: id(5000 + i), fournisseur: 'Matériaux Essai', fournisseur_siren: '123456789', numero: `H-${i}`, numero_normalise: `H-${i}`, date_facture: '2026-01-15',
    montant_ht: 1000 + i, montant_ttc: 1200 + i, statut: 'acceptee', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, created_at: '2026-01-15T10:00:00Z', extraction: null, iban_normalise: null, etablissement_id: null, date_decision: '2026-01-16T09:00:00Z' }));
  const base = (enPlus) => { const d = donneesDeBase(); d.factures.push(...enPlus); const b = fausseBase({ donnees: d }); return { b, ...service({ base: b }) }; };
  const ciblees = (b) => b.journal.filter((j) => /from public\."factures"/.test(j.sql) && /"numero_normalise" = /.test(j.sql));

  test('CG-6 sans jumelle : Doublon vert « Aucun », une lecture ciblée ; la décision ne déclare plus « illisibles »', async () => {
    const e = base(historiqueBase(600));
    const r = await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    const d = doublonDe(r.controles);
    assert.equal(d.etat, 'ok'); assert.equal(d.phrase, 'Aucun');
    assert.equal(ciblees(e.b).length, 1);
    const err = await e.s.validerFacture({ email: EMAIL, factureId: F1, agenceId: AG_ACTIVE }).catch((x) => x);
    for (const a of err?.alertes ?? []) assert.doesNotMatch(a.message, /illisibles/);
  });

  test('CG-6 avec une jumelle de même numéro déjà validée : rouge, la bonne autre facture, et la décision la déclare', async () => {
    const jumelle = { ...historiqueBase(1)[0], id: id(7777), numero: 'FA-1', numero_normalise: 'FA1' };
    const e = base([...historiqueBase(600), jumelle]);
    const r = await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    const d = doublonDe(r.controles);
    assert.equal(d.etat, 'anomalie'); assert.equal(d.phrase, 'N° FA-1 déjà accepté');
    const err = await e.s.validerFacture({ email: EMAIL, factureId: F1, agenceId: AG_ACTIVE }).catch((x) => x);
    assert.equal(err.code, 'motif_obligatoire');
    assert.ok(err.alertes.some((a) => a.code === 'doublon' && a.niveau === 'rouge' && /déjà accepté/.test(a.message)));
  });

  test('CG-6 parité : même état et même phrase que la fiche pour la même facture', async () => {
    const jumelle = { ...historiqueBase(1)[0], id: id(7777), numero: 'FA-1', numero_normalise: 'FA1' };
    const factures = [...donneesDeBase().factures, ...historiqueBase(600), jumelle];
    const f1 = factures.find((f) => f.id === F1);
    const { client } = clientFicheSiren(factures);
    const dn = creerDonneesExaminer({ client, actions: {} });
    const meme = await dn.listerMemeFournisseur('123456789', F1);
    const fiche = doublonDe(controlerFacture(f1, meme, [], null, { memesDoublon: await dn.listerMemeCleDoublon(f1) }));
    const e = base([...historiqueBase(600), jumelle]);
    const ass = doublonDe((await e.s.lireFacture({ email: EMAIL, factureId: F1 })).controles);
    assert.equal(ass.etat, fiche.etat); assert.equal(ass.phrase, fiche.phrase); assert.equal(fiche.autreId, id(7777));
  });

  test('CG-7 assistant : moins de 500 factures, aucune lecture ciblée', async () => {
    const e = base(historiqueBase(30));
    await e.s.lireFacture({ email: EMAIL, factureId: F1 });
    assert.equal(ciblees(e.b).length, 0);
  });
});

/** Le faux client de la fiche, pour les factures de l'assistant (même SIREN partout). */
const clientFicheSiren = (factures) => clientFiche(factures);
