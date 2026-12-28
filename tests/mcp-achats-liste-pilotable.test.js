// MCP1-B (19/12/2026) : lister_factures_achat « pilotable » (tri, période, montant, compter, champs, sans_chantier, adresse de l'écran) et le module commun parametres-liste.js.
// Critères B1 à B17 du brief MCP1. Faux `pg` en mémoire (tests/_achats-essai.js), factures INVENTÉES (tests/_achats-liste-essai.js) : aucune donnée réelle.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { OUTILS, annotationsDe } from '../functions/src/mcp/outils/index.js';
import { OUTILS_ACHATS, lister_factures_achat } from '../functions/src/mcp/outils/achats.js';
import { OUTILS_COURRIER } from '../functions/src/mcp/outils/courrier.js';
import { OUTILS_DEVISBASE } from '../functions/src/mcp/outils/devis-base.js';
import { PARAMETRES_FACTURES, TRIS_FACTURES_OUTIL, SENS_NATUREL_FACTURES, STATUTS_FACTURES_OUTIL, CHAMPS_FACTURES } from '../functions/src/mcp/outils/liste-factures.js';
import { creerParametresListe, decouperPage, resumer, garderChamps, refuser, ErreurParametre, REGLAGES_SOCLE } from '../functions/src/mcp/outils/parametres-liste.js';
import { erreurLisible } from '../functions/src/mcp/gestionnaire.js';
import { MESSAGE_ACCES_REFUSE } from '../functions/src/base/assistant-achats.js';
import { CRITERES_TRI, STATUTS, filtrer, trier, CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import { etatDeRequete } from '../js/modules/achatsfactures/adresse-etat.js';
import { service, EMAIL, INTRUS, CONFIG } from './_achats-essai.js';
import { baseAvec, vuesRichesListe, factures12, factures20, idF, CH_ALPHA, CH_BETA, CHANTIERS_LISTE } from './_achats-liste-essai.js';
import { id } from './_achats-essai.js';

const e12 = () => service({ base: baseAvec(factures12()) });
const lister = (e, args = {}) => e.s.listerFactures({ email: EMAIL, ...args });
const ids = (r) => r.factures.map((f) => f.id);
const idsDe = (liste) => liste.map((f) => f.id);
/** Appel par l'OUTIL (comme le serveur MCP) : validation, puis service. */
const parOutil = (e, args = {}, email = EMAIL) => lister_factures_achat.executer({ email, args, achats: () => e.s });
const SANS_ADRESSE = (r) => { const { adresse_ecran: _a, adresse_ecran_etat: _b, ...reste } = r; return reste; };

// ------------------------------------------------------------------ rangement indépendant de l'écran (calculé à la main dans le test)
const TTC = (f) => (f.montant_ttc === null ? null : f.type_document === 'avoir' ? -f.montant_ttc : f.montant_ttc);
const nomChantier = (f) => CHANTIERS_LISTE.find((c) => c.id === f.chantier_id)?.nom ?? null;
const sansAccent = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const CLES = {
  date: (f) => f.date_facture, fournisseur: (f) => (f.fournisseur ? sansAccent(f.fournisseur) : null), montant: TTC, numero: (f) => (f.numero ? sansAccent(f.numero) : null),
  chantier: (f) => (nomChantier(f) ? sansAccent(nomChantier(f)) : null), statut: (f) => ({ a_valider: 0, acceptee: 1, refusee: 2 })[f.statut], decision: (f) => f.date_decision,
};
function rangerAMain(liste, tri, sens) {
  const signe = sens === 'asc' ? 1 : -1;
  return liste.map((f, i) => ({ f, i, k: CLES[tri](f) })).sort((a, b) => {
    if (a.k === null && b.k === null) return a.i - b.i;
    if (a.k === null) return 1;
    if (b.k === null) return -1;
    const c = typeof a.k === 'number' ? a.k - b.k : a.k.localeCompare(b.k, 'fr', { numeric: true });
    return c !== 0 ? c * signe : a.i - b.i;
  }).map((x) => x.f);
}

describe('MCP1-B · le module commun parametres-liste.js', () => {
  test('pur : zod seulement, aucun import de base/, partage/ ni coeur/ (B14)', () => {
    for (const fichier of ['parametres-liste.js', 'liste-factures.js', 'liste-articles.js']) { // MCP1-C : liste-articles.js suit la même règle
      const t = readFileSync(new URL(`../functions/src/mcp/outils/${fichier}`, import.meta.url), 'utf8');
      for (const m of t.matchAll(/^import .* from '([^']+)'/gm)) assert.ok(m[1] === 'zod' || /^\.\/(parametres-liste)\.js$/.test(m[1]), `${fichier} importe ${m[1]}`);
    }
  });
  test('decouperPage, resumer, garderChamps, refuser', () => {
    const l = [1, 2, 3, 4, 5];
    assert.deepEqual(decouperPage(l, 2, 1), { page: 1, lignes: [1, 2], debut: 0, incomplet: true, pageSuivante: 2 });
    assert.deepEqual(decouperPage(l, 2, 3), { page: 3, lignes: [5], debut: 4, incomplet: false, pageSuivante: null });
    assert.deepEqual(decouperPage(l, 2, 9).lignes, []);
    assert.deepEqual(resumer([{ c: 150 }, { c: -50 }], (x) => x.c), { nombre: 2, centimes: 100 });
    assert.deepEqual(resumer([]), { nombre: 0 });
    assert.deepEqual(garderChamps({ id: 'a', x: 1, y: 2 }, ['y']), { id: 'a', y: 2 });
    assert.deepEqual(garderChamps({ id: 'a', x: 1 }, null), { id: 'a', x: 1 });
    assert.throws(() => refuser('tri', 'x', ['a', 'b'], '{ "tri": "a" }'), (err) => err instanceof ErreurParametre && /« tri »/.test(err.message) && /« x »/.test(err.message) && /a, b/.test(err.message) && /Exemple/.test(err.message));
  });
  test('un autre outil de liste prend le socle avec sa propre déclaration (sans date ni montant : réglages absents)', () => {
    const p = creerParametresListe({ tris: ['nom'], sensNaturel: { nom: 'asc' }, champsAutorises: ['id', 'nom'], champsParDefaut: ['id', 'nom'], limiteDefaut: 20, limiteMax: 50, exemple: '{ "tri": "nom" }' });
    assert.deepEqual(Object.keys(p.schema), ['limite', 'page', 'tri', 'sens', 'compter', 'champs']);
    assert.equal(p.valider({}).limite, 20);
    assert.throws(() => p.valider({ date_du: '2026-01-01' }), ErreurParametre);
    assert.equal(p.valider({ tri: 'nom', sens: 'desc' }).sens, 'desc');
  });
});

describe('MCP1-B · lister_factures_achat pilotable', () => {
  test('B1 schéma : les cinq réglages d’avant d’abord, puis le socle ; schéma strict', () => {
    assert.deepEqual(Object.keys(lister_factures_achat.schema), ['statut', 'fournisseur', 'chantierId', 'limite', 'page', 'sans_chantier', 'tri', 'sens', 'date_du', 'date_au', 'montant_min', 'montant_max', 'compter', 'champs']);
    const schema = z.strictObject(lister_factures_achat.schema);
    assert.equal(schema.safeParse({}).success, true);
    assert.equal(schema.safeParse({ date_du: '2026-11-01', montant_min: 500, tri: 'montant', sens: 'desc', compter: false, champs: ['numero'], sans_chantier: true }).success, true);
    assert.equal(schema.safeParse({ espace: 'autre' }).success, false);
    assert.equal(schema.safeParse({ limite: 101 }).success, false);
    for (const nom of REGLAGES_SOCLE) assert.ok(PARAMETRES_FACTURES.cles.includes(nom), nom);
  });

  test('B2 erreurs (I4) : le réglage, la valeur, les valeurs possibles, un exemple ; zéro requête vers la base', async () => {
    const CAS = [
      [{ tri: 'couleur' }, /« tri » refusé : valeur reçue « couleur ».*date, fournisseur, montant, numero, chantier, statut, decision.*Exemple/s],
      [{ sens: 'desc' }, /« sens » refusé : il faut aussi « tri ».*Exemple/s],
      [{ tri: 'date', sens: 'haut' }, /« sens » refusé.*« haut ».*asc, desc/s],
      [{ date_du: '2026-13-01' }, /« date_du » refusé.*2026-13-01.*vraie date AAAA-MM-JJ.*Exemple/s],
      [{ date_du: '01/11/2026' }, /« date_du » refusé.*01\/11\/2026/s],
      [{ date_au: '2026-02-31' }, /« date_au » refusé.*2026-02-31/s],
      [{ date_du: '1999-12-31' }, /« date_du » refusé/],
      [{ date_du: '2026-12-01', date_au: '2026-11-01' }, /« date_du » refusé.*après date_au/s],
      [{ date_du: '2010-01-01', date_au: '2026-12-31' }, /« date_au » refusé.*dépasse 3660 jours/s],
      [{ montant_min: '500' }, /« montant_min » refusé.*« 500 ».*pas un texte.*Exemple/s],
      [{ montant_max: Infinity }, /« montant_max » refusé/],
      [{ montant_max: NaN }, /« montant_max » refusé/],
      [{ montant_min: 10_000_001 }, /« montant_min » refusé/],
      [{ montant_min: 12.345 }, /« montant_min » refusé.*au centime/s],
      [{ montant_min: 600, montant_max: 500 }, /« montant_min » refusé.*plus grand que montant_max/s],
      [{ champs: ['numero', 'couleur'] }, /« champs » refusé.*« couleur ».*id, fournisseur, numero/s],
      [{ champs: [] }, /« champs » refusé/],
      [{ compter: true, page: 2 }, /« compter » refusé avec « page »/],
      [{ compter: true, limite: 5 }, /« compter » refusé avec « limite »/],
      [{ compter: true, champs: ['id'] }, /« compter » refusé avec « champs »/],
      [{ espace: 'autre-espace' }, /« espace » refusé.*statut, fournisseur, chantierId/s],
      [{ sans_chantier: true, chantierId: '00000000-0000-4000-8000-000000001101' }, /« sans_chantier » refusé.*chantierId/s],
      [{ sans_chantier: 'oui' }, /« sans_chantier » refusé/],
      [{ limite: 0 }, /« limite » refusé/],
      [{ limite: 101 }, /« limite » refusé/],
      [{ page: 0 }, /« page » refusé/],
      [{ statut: 'brouillon' }, /« statut » refusé.*a_valider, comptee, acceptee, refusee/s],
    ];
    const PAR_OUTIL_SEULEMENT = [[{ fournisseur: 'b' }, /« fournisseur » refusé.*2 à 80/s]]; // le service reste large comme avant (un test d'avant lui envoie « % »)
    for (const [args, motif] of PAR_OUTIL_SEULEMENT) {
      const e = e12();
      await assert.rejects(parOutil(e, args), (err) => motif.test(err.message));
      assert.equal(e.base.journal.length, 0);
    }
    await assert.rejects(parOutil(e12(), { fournisseur: 'x'.repeat(81) }), /« fournisseur » refusé/);
    await assert.rejects(lister(e12(), { ['x'.repeat(300)]: 1 }), (err) => err.message.length < 700 && /…/.test(err.message));
    for (const [args, motif] of CAS) {
      const e = e12();
      await assert.rejects(parOutil(e, args), (err) => motif.test(err.message) && erreurLisible(err), JSON.stringify(args));
      await assert.rejects(lister(e, args), (err) => motif.test(err.message), `service : ${JSON.stringify(args)}`);
      assert.equal(e.base.journal.length, 0, `${JSON.stringify(args)} : aucune requête`);
      assert.equal(e.ouvertures.n, 0, 'base jamais ouverte');
    }
  });

  test('B3 pas d’injection : texte libre et dates passent en paramètres, jamais dans le SQL', async () => {
    const e = e12();
    const piege = "x'; drop table factures; --";
    const r = await lister(e, { fournisseur: piege, tri: 'date' });
    assert.equal(r.total, 0);
    assert.ok(e.base.journal.every((j) => !j.sql.includes('drop table')), 'jamais dans le texte SQL');
    assert.ok(e.base.journal.some((j) => j.valeurs.some((v) => String(v).includes('drop table'))), 'il voyage comme une valeur');
    await assert.rejects(lister(e, { date_du: "2026-01-01' or 1=1" }), ErreurParametre);
    await assert.rejects(lister(e, { chantierId: '1 or 1=1' }), ErreurParametre);
    await assert.rejects(lister(e, { tri: 'date; drop table factures' }), ErreurParametre);
    assert.ok(e.base.journal.every((j) => !/or 1=1/.test(j.sql)));
  });

  test('B4 non-régression : sans nouveau réglage, la réponse d’avant (origin/main) aux champs, valeurs et ordre près, plus le seul champ adresse_ecran', async () => {
    const avant = JSON.parse(readFileSync(new URL('./fixtures/mcp-liste-factures-avant.json', import.meta.url), 'utf8'));
    const e = e12();
    const CAS = { vide: {}, statut: { statut: 'acceptee' }, chantier: { chantierId: CH_ALPHA }, fournisseur: { fournisseur: 'bois' }, page: { limite: 5, page: 2 } };
    for (const [nom, args] of Object.entries(CAS)) {
      const r = await lister(e, args);
      assert.deepEqual(SANS_ADRESSE(r), avant[nom], nom);
      assert.match(r.adresse_ecran, /^#\/achatsfactures\/liste/, nom);
      const cles = Object.keys(r).filter((k) => !(k in avant[nom]));
      assert.deepEqual(cles, nom === 'fournisseur' ? ['adresse_ecran', 'adresse_ecran_etat'] : ['adresse_ecran'], `${nom} : seule l’adresse s’ajoute`);
    }
    assert.equal((await lister(e)).adresse_ecran, '#/achatsfactures/liste');
    // Avec une facture de test, une facture corrigée et une facture rejetée (relecture Fable, mineur 12) : les champs test, corrigee, motifType, originalId, originalNumero d'avant.
    const riche = JSON.parse(readFileSync(new URL('./fixtures/mcp-liste-factures-avant-riche.json', import.meta.url), 'utf8'));
    const r = await lister(service({ base: baseAvec(factures12(), vuesRichesListe()) }));
    assert.deepEqual(SANS_ADRESSE(r), riche);
    assert.equal(r.factures.find((f) => f.id === idF(7)).test, true);
    assert.equal(r.factures.find((f) => f.id === idF(5)).corrigee, true);
    assert.equal(r.factures.find((f) => f.id === idF(4)).motifType, 'doublon');
  });

  test('C-1 « comptee » rend la même réponse que « acceptee » (liste, comptage, adresse) ; la base ne reçoit que statut eq.acceptee', async () => {
    for (const args of [{}, { compter: true }, { tri: 'montant', limite: 5 }]) {
      const a = e12(); const b = e12();
      const attendu = await parOutil(a, { ...args, statut: 'acceptee' });
      const r = await parOutil(b, { ...args, statut: 'comptee' });
      assert.deepEqual(r, attendu);
      assert.ok(!/comptee/.test(r.adresse_ecran ?? ''), r.adresse_ecran);
      assert.deepEqual(b.base.journal.map((j) => [j.sql, j.valeurs]), a.base.journal.map((j) => [j.sql, j.valeurs]), 'mêmes requêtes');
      assert.ok(b.base.journal.some((j) => j.valeurs?.includes('acceptee')), 'le filtre part avec le statut de la base');
      assert.ok(b.base.journal.every((j) => !/comptee/.test(j.sql) && !j.valeurs?.includes('comptee')));
    }
    assert.deepEqual(await lister(e12(), { statut: 'comptee' }), await lister(e12(), { statut: 'acceptee' }), 'par le service aussi');
    assert.ok((await lister(e12(), { statut: 'comptee' })).factures.every((f) => f.statut === 'acceptee'), 'la réponse garde « acceptee »');
  });

  test('C-3 « comptee » passe le schéma de l’outil ; un autre mot est refusé', () => {
    const schema = z.strictObject(lister_factures_achat.schema);
    for (const statut of ['a_valider', 'comptee', 'acceptee', 'refusee']) assert.equal(schema.safeParse({ statut }).success, true, statut);
    for (const statut of ['comptée', 'brouillon']) assert.equal(schema.safeParse({ statut }).success, false, statut);
  });

  test('C-4 la description dit ce que « comptee » veut dire et que l’ancien nom reste compris', () => {
    assert.match(lister_factures_achat.description, /comptee : compte dans prix et budgets, ancien nom acceptee compris/);
  });

  test('B5 période : bornes incluses, facture sans date écartée ET comptée', async () => {
    const e = e12();
    const r = await lister(e, { date_du: '2026-11-01', date_au: '2026-11-30' });
    const attendu = factures12().filter((f) => f.date_facture && f.date_facture >= '2026-11-01' && f.date_facture <= '2026-11-30');
    assert.deepEqual(ids(r), idsDe(attendu));
    assert.equal(r.total, attendu.length);
    assert.ok(ids(r).includes(idF(5)) && ids(r).includes(idF(10)), 'le 30 et le 1er inclus');
    assert.equal(r.sansDate, 1);
    assert.match(r.message, /1 sans date de facture écartée de la période/);
    assert.deepEqual(ids(await lister(e, { date_du: '2026-11-30', date_au: '2026-11-30' })), [idF(5)]);
    assert.deepEqual(ids(await lister(e, { date_au: '2026-09-30' })), [idF(9)]);
    const sans = await lister(e, {});
    assert.equal(sans.sansDate, undefined, 'sans filtre de période, rien n’est dit');
  });

  test('B6 montant : TTC signé (un avoir est négatif), nombre passé comme texte à la fonction de l’écran, facture sans montant écartée ET comptée', async () => {
    const e = e12();
    const tous = factures12();
    const entre = (min, max) => idsDe(tous.filter((f) => TTC(f) !== null && (min === undefined || TTC(f) >= min) && (max === undefined || TTC(f) <= max)));
    assert.deepEqual(ids(await lister(e, { montant_min: 500 })), entre(500), 'un NOMBRE 500 : bien lu');
    assert.deepEqual(ids(await lister(e, { montant_max: 0 })), [idF(7)], 'l’avoir de 100 € compte −100');
    assert.deepEqual(ids(await lister(e, { montant_min: -100, montant_max: -100 })), [idF(7)]);
    assert.deepEqual(ids(await lister(e, { montant_min: 499.99, montant_max: 500 })), entre(499.99, 500));
    assert.ok(ids(await lister(e, { montant_min: 499.99, montant_max: 500 })).includes(idF(11)));
    const r = await lister(e, { montant_min: 100 });
    assert.equal(r.sansMontant, 1);
    assert.ok(!ids(r).includes(idF(9)));
    assert.match(r.message, /1 sans montant écartée du filtre de montant/);
  });

  test('B7 tri : sept tris, deux sens, stable, valeur absente en dernier', async () => {
    const e = e12();
    const base = factures12();
    for (const tri of TRIS_FACTURES_OUTIL) {
      for (const sens of ['asc', 'desc']) {
        const r = await lister(e, { tri, sens });
        assert.deepEqual(ids(r), idsDe(rangerAMain(base, tri, sens)), `${tri} ${sens}`);
      }
      const defaut = await lister(e, { tri });
      assert.deepEqual(ids(defaut), idsDe(rangerAMain(base, tri, SENS_NATUREL_FACTURES[tri])), `${tri} : sens de l’écran`);
    }
    // sans tri : l'ordre d'aujourd'hui, identique
    assert.deepEqual(ids(await lister(e, { compter: false, page: 1 })), idsDe(base));
    // un tri explicite « date desc » redonne l'ordre par défaut
    assert.deepEqual(ids(await lister(e, { tri: 'date', sens: 'desc' })), idsDe(base));
  });

  test('B8 pages : total exact, incomplet, page hors limites : liste vide et message', async () => {
    const e = e12();
    const p1 = await lister(e, { tri: 'montant', limite: 5 });
    assert.equal(p1.factures.length, 5);
    assert.equal(p1.total, 12);
    assert.equal(p1.incomplet, true);
    assert.match(p1.message, /5 factures rendues sur 12.*page 2/);
    const p3 = await lister(e, { tri: 'montant', limite: 5, page: 3 });
    assert.equal(p3.factures.length, 2);
    assert.equal(p3.incomplet, false);
    assert.deepEqual([...ids(p1), ...ids(await lister(e, { tri: 'montant', limite: 5, page: 2 })), ...ids(p3)], idsDe(rangerAMain(factures12(), 'montant', 'desc')));
    const hors = await lister(e, { tri: 'montant', limite: 5, page: 4 });
    assert.deepEqual(hors.factures, []);
    assert.equal(hors.total, 12);
    assert.equal(hors.incomplet, false);
    assert.match(hors.message, /Page 4 hors limites : 12 factures sur 3 pages/);
    const vide = await lister(e, { date_du: '2020-01-01', date_au: '2020-01-31' });
    assert.deepEqual(vide.factures, []);
    assert.match(vide.message, /^Aucune facture/);
  });

  test('B9 cohérence avec l’écran : les mêmes identifiants dans le même ordre que filtrer et trier de js/modules/achatsfactures/', async () => {
    const donnees = factures20();
    const e = service({ base: baseAvec(donnees) });
    const rattachees = donnees.map((f) => ({ ...f, chantiers: nomChantier(f) ? { nom: nomChantier(f) } : null }));
    const CAS = [
      { date_du: '2026-10-01', date_au: '2026-11-15', tri: 'montant', sens: 'asc' },
      { montant_min: 200, montant_max: 900, tri: 'fournisseur' },
      { date_du: '2026-11-01', montant_min: 100, tri: 'numero', sens: 'desc' },
      { tri: 'chantier' }, { tri: 'statut', date_au: '2026-10-31' }, { tri: 'decision', montant_max: 1000 },
    ];
    for (const args of CAS) {
      const critere = args.tri ?? 'date';
      const ecran = trier(filtrer(rattachees, { ...CRITERES_VIDES, du: args.date_du ?? '', au: args.date_au ?? '', montantDe: args.montant_min === undefined ? '' : String(args.montant_min), montantA: args.montant_max === undefined ? '' : String(args.montant_max) }),
        { critere, sens: args.sens ?? CRITERES_TRI.find((c) => c.id === critere).sens });
      const r = await lister(e, { ...args, limite: 100 });
      assert.deepEqual(ids(r), idsDe(ecran), JSON.stringify(args));
      assert.equal(r.total, ecran.length);
    }
  });

  test('B10 compter : le nombre et le total TTC signé, sans lister, calcul serveur', async () => {
    const e = e12();
    const r = await lister(e, { compter: true, date_du: '2026-11-01', date_au: '2026-11-30' });
    const dedans = factures12().filter((f) => f.date_facture && f.date_facture >= '2026-11-01' && f.date_facture <= '2026-11-30' && f.statut !== 'refusee');
    assert.equal(r.factures, undefined);
    assert.equal(r.total, dedans.length);
    const somme = Math.round(dedans.reduce((s, f) => s + TTC(f) * 100, 0)) / 100;
    assert.equal(r.montantTotal, somme);
    assert.equal(r.incomplet, false);
    assert.match(r.message, /total TTC/);
    const tout = await lister(e, { compter: true });
    const nonRejetees = factures12().filter((f) => f.statut !== 'refusee');
    assert.equal(tout.total, 10, 'les 2 factures rejetées ne sont pas comptées');
    assert.equal(tout.montantTotal, Math.round(nonRejetees.reduce((s, f) => s + (TTC(f) ?? 0) * 100, 0)) / 100);
    assert.match(tout.adresse_ecran, /^#\/achatsfactures\/liste/);
  });

  test('B10bis compter : les factures de TEST ne comptent pas dans le total (règle A64) et sont rendues à part ; les factures sans montant sont dites', async () => {
    const e = service({ base: baseAvec(factures12(), vuesRichesListe()) }); // la facture 7 (avoir de 100 €, sans test) est marquée « test »
    const r = await lister(e, { compter: true });
    const reste = factures12().filter((f) => f.id !== idF(7) && f.statut !== 'refusee');
    assert.equal(r.total, 9);
    assert.equal(r.montantTotal, Math.round(reste.reduce((s2, f) => s2 + (TTC(f) ?? 0) * 100, 0)) / 100);
    assert.deepEqual(r.tests, { nombre: 1, montantTotal: -100 });
    assert.match(r.message, /1 de test non comptée dans le total/);
    assert.match(r.message, /tous statuts confondus sauf les rejetées/);
    assert.doesNotMatch(r.message, /refusées comprises/);
    assert.equal(r.sansMontant, 1, 'la facture sans montant est dite même sans filtre de montant');
    assert.match(r.message, /1 sans montant, comptée pour 0 €/);
    const unStatut = await lister(e, { compter: true, statut: 'acceptee' });
    assert.doesNotMatch(unStatut.message, /tous statuts/);
    const sansTest = await lister(service({ base: baseAvec(factures12(), { v_factures_test: [] }) }), { compter: true });
    assert.equal(sansTest.tests, undefined);
    assert.equal(sansTest.total, 10);
  });

  test('B10quater compter : total sans les factures rejetées, rejetées dites à part (nombre et montant), liste inchangée', async () => {
    const e = e12(); // factures 12 (700 €) et 4 (100 €) rejetées
    const r = await lister(e, { compter: true });
    const nonRejetees = factures12().filter((f) => f.statut !== 'refusee');
    assert.equal(r.total, nonRejetees.length);
    assert.equal(r.montantTotal, Math.round(nonRejetees.reduce((s, f) => s + (TTC(f) ?? 0) * 100, 0)) / 100);
    assert.deepEqual(r.rejetees, { nombre: 2, montantTotal: 800 });
    assert.match(r.message, /2 rejetées \(800,00\s€\) non comptées dans le total/);
    // La liste, elle, montre toujours les rejetées (aucune ligne cachée)
    const liste = await lister(e, { tri: 'montant', limite: 100 });
    assert.equal(liste.total, 12);
    assert.ok(ids(liste).includes(idF(12)) && ids(liste).includes(idF(4)));
    // Exemple à 100 € : une facture acceptée de 100 € et une rejetée de 100 € : total 100 €, la rejetée dite à part
    const deux = [{ ...factures12()[9], id: idF(50), statut: 'acceptee' }, { ...factures12()[9], id: idF(51), statut: 'refusee' }];
    const r100 = await lister(service({ base: baseAvec(deux) }), { compter: true });
    assert.equal(r100.total, 1);
    assert.equal(r100.montantTotal, 100);
    assert.deepEqual(r100.rejetees, { nombre: 1, montantTotal: 100 });
    assert.match(r100.message, /1 rejetée \(100,00\s€\) non comptée dans le total/);
  });

  test('B10quinquies compter : aucune rejetée = rejetees à zéro, rien dit en plus', async () => {
    const sans = factures12().filter((f) => f.statut !== 'refusee');
    const r = await lister(service({ base: baseAvec(sans) }), { compter: true });
    assert.equal(r.total, 10);
    assert.deepEqual(r.rejetees, { nombre: 0, montantTotal: 0 });
    assert.doesNotMatch(r.message, /rejetée.*non comptée/);
    const unStatut = await lister(e12(), { compter: true, statut: 'acceptee' });
    assert.deepEqual(unStatut.rejetees, { nombre: 0, montantTotal: 0 });
  });

  test('B10sexies compter avec statut refusee demandé : le total est celui des rejetées, dit comme tel', async () => {
    const r = await lister(e12(), { compter: true, statut: 'refusee' });
    assert.equal(r.total, 2);
    assert.equal(r.montantTotal, 800);
    assert.equal(r.rejetees, undefined);
    assert.match(r.message, /^2 factures rejetées, total TTC 800,00\s€ \(avoirs déduits, factures rejetées seulement : elles ne comptent dans aucun autre total\)/);
  });

  test('B10ter la lecture par paquets voit un état figé de la base (repeatable read) ; la lecture simple non ; au-delà de 10 000, le message dit la vraie limite', async () => {
    const e = e12();
    await lister(e, { tri: 'montant' });
    assert.ok(e.base.transactions.every((t) => t.figee && t.lectureSeule));
    const f = e12();
    await lister(f, {});
    assert.ok(f.base.transactions.every((t) => !t.figee));
    const beaucoup = Array.from({ length: 10_200 }, (_, i) => ({ ...factures12()[i % 12], id: id(100_000 + i) }));
    const g = service({ base: baseAvec(beaucoup) });
    const r = await lister(g, { compter: true, date_du: '2026-11-01' });
    assert.equal(r.incomplet, true);
    assert.match(r.message, /10.000 plus récentes factures sur 10.200.*ne la réduisent pas.*affine avec statut, fournisseur ou chantier/);
    assert.doesNotMatch(r.message, /affine les filtres/);
  });

  test('B11 champs : seulement ceux demandés (et l’identifiant), liste complète par défaut', async () => {
    const e = e12();
    for (const args of [{ champs: ['numero', 'montantTtc'] }, { champs: ['numero', 'montantTtc'], tri: 'montant' }]) {
      const r = await lister(e, args);
      assert.ok(r.factures.length > 0);
      for (const f of r.factures) assert.deepEqual(Object.keys(f).sort(), ['id', 'montantTtc', 'numero'].sort());
    }
    const complet = await lister(e);
    assert.ok(Object.keys(complet.factures[0]).includes('fournisseur'));
    for (const f of complet.factures) for (const k of Object.keys(f)) assert.ok(CHAMPS_FACTURES.includes(k), `${k} est un champ déclaré`);
  });

  test('B12 adresse de l’écran : ouverte à l’écran, elle donne la même liste que l’appel MCP', async () => {
    const donnees = factures20();
    const e = service({ base: baseAvec(donnees) });
    const rattachees = donnees.map((f) => ({ ...f, chantiers: nomChantier(f) ? { nom: nomChantier(f) } : null }));
    const CAS = [
      {}, { tri: 'montant', sens: 'asc', date_du: '2026-10-01', date_au: '2026-11-30', montant_min: 150 }, { statut: 'a_valider', tri: 'fournisseur' }, { sans_chantier: true, tri: 'date', sens: 'asc' },
      { chantierId: CH_BETA, montant_max: 800 }, { fournisseur: 'bois', tri: 'numero' }, { montant_min: -100, montant_max: 100 },
    ];
    for (const args of CAS) {
      const r = await lister(e, { ...args, limite: 100 });
      const [chemin, requete = ''] = r.adresse_ecran.split('?');
      assert.equal(chemin, '#/achatsfactures/liste');
      const { etat, ignores } = etatDeRequete(requete, 'toutes');
      assert.deepEqual(ignores, [], `${JSON.stringify(args)} : rien d'ignoré`);
      const ecran = trier(filtrer(rattachees, { ...etat.filtresAjoutes, recherche: etat.recherche }), etat.tri);
      assert.deepEqual(idsDe(ecran), ids(r), JSON.stringify(args));
    }
    const r = await lister(e, { tri: 'montant', sens: 'asc', montant_min: 150 });
    assert.equal(r.adresse_ecran, '#/achatsfactures/liste?tri=montant&sens=asc&montant_min=150');
    assert.equal((await lister(e, { fournisseur: 'bois' })).adresse_ecran_etat.startsWith('approchée'), true);
    assert.equal((await lister(e, { statut: 'acceptee' })).adresse_ecran_etat, undefined);
    assert.ok(!/controles=/.test((await lister(e, { tri: 'statut' })).adresse_ecran), 'le MCP n’écrit jamais « controles »');
    // tri fournisseur : l'écart avec l'écran est dit (relecture Fable, point 3)
    assert.match((await lister(e, { tri: 'fournisseur' })).adresse_ecran_etat, /nom court du fournisseur.*l'ordre peut différer/);
    assert.equal((await lister(e, { tri: 'montant' })).adresse_ecran_etat, undefined);
    // chantierId sans aucune facture : l'adresse porte quand même le NOM du chantier (lu par son identifiant)
    const vide = await lister(e, { chantierId: CH_ALPHA, statut: 'refusee' });
    assert.equal(vide.total, 0);
    assert.match(vide.adresse_ecran, /chantier=Chantier\+Alpha/);
    assert.equal(vide.adresse_ecran_etat, undefined);
    // chantier inexistant : l'adresse ne le filtre pas, et la raison dite est la bonne
    const inconnu = await lister(e, { chantierId: id(9999) });
    assert.doesNotMatch(inconnu.adresse_ecran, /chantier=/);
    assert.match(inconnu.adresse_ecran_etat, /n'existe pas ou n'a pas de nom/);
    // deux chantiers du même nom : l'écran filtre sur le nom, la réserve le dit
    const jumeaux = [...CHANTIERS_LISTE, { ...CHANTIERS_LISTE[0], id: id(1103), code: 'C-A2' }];
    const h = service({ base: baseAvec(factures12(), {}, jumeaux) });
    assert.match((await lister(h, { chantierId: CH_ALPHA })).adresse_ecran_etat, /plusieurs chantiers portent ce nom/);
    // sur la voie avancée aussi
    assert.match((await lister(h, { chantierId: CH_ALPHA, tri: 'montant' })).adresse_ecran, /chantier=Chantier\+Alpha/);
  });

  test('B12bis sans_chantier : les factures sans chantier sur la fiche, refus avec chantierId, adresse « Chantier non affecté »', async () => {
    const e = e12();
    const r = await lister(e, { sans_chantier: true });
    assert.deepEqual(ids(r), idsDe(factures12().filter((f) => f.chantier_id === null)));
    assert.equal(r.total, 7);
    assert.match(r.adresse_ecran, /chantier=Chantier\+non\+affect%C3%A9/);
    assert.deepEqual(ids(await lister(e, { sans_chantier: true, statut: 'acceptee' })), idsDe(factures12().filter((f) => f.chantier_id === null && f.statut === 'acceptee')));
    assert.deepEqual(ids(await lister(e, { sans_chantier: false })), idsDe(factures12()), 'faux : pas de filtre');
    await assert.rejects(lister(e, { sans_chantier: true, chantierId: CH_ALPHA }), ErreurParametre);
    const compte = await lister(e, { sans_chantier: true, compter: true });
    assert.equal(compte.total, 5, 'les 2 rejetées sans chantier ne sont pas comptées');
    assert.equal(compte.rejetees.nombre, 2);
  });

  test('B13 permissions et lecture seule : refus avant toute lecture, espace du secret, aucune écriture', async () => {
    for (const args of [{}, { tri: 'montant' }, { compter: true }]) {
      const e = service({ base: baseAvec(factures12()), comptes: [] });
      await assert.rejects(parOutil(e, args), { message: MESSAGE_ACCES_REFUSE });
      assert.equal(e.base.journal.length, 0);
      const ok = e12();
      await assert.rejects(parOutil(ok, args, INTRUS), { message: MESSAGE_ACCES_REFUSE });
      assert.equal(ok.base.journal.length, 0);
    }
    await assert.rejects(lister_factures_achat.executer({ email: undefined, args: { tri: 'date' }, achats: () => e12().s }), { message: MESSAGE_ACCES_REFUSE });
    const e = e12();
    await lister(e, { tri: 'montant', compter: false, date_du: '2026-11-01' });
    const sqls = e.base.sqls();
    assert.equal(sqls[0], 'begin isolation level repeatable read read only', 'état figé pour la lecture par paquets');
    assert.equal(sqls[1], 'set local role porte');
    assert.ok(e.base.journal[2].valeurs.includes(CONFIG.espace), 'espace du secret, jamais de la demande');
    assert.ok(e.base.transactions.every((t) => t.lectureSeule));
    assert.ok(sqls.every((s) => !/^(insert|update|delete)/i.test(s)));
    assert.deepEqual(lister_factures_achat.profils, ['lecture', 'ecriture', 'complet']);
    assert.equal(annotationsDe(lister_factures_achat).readOnlyHint, true);
    assert.equal(lister_factures_achat.stricte, true);
  });

  test('B14 garde de périmètre : seuls lister_factures_achat (et, depuis MCP1-C, lister_articles_achat : tri, sens, compter, champs) changent de schéma ; rien d’autre dans le module commun', () => {
    const NOUVEAUX = ['sans_chantier', 'tri', 'sens', 'date_du', 'date_au', 'montant_min', 'montant_max', 'compter', 'champs'];
    const ARTICLES = ['tri', 'sens', 'compter', 'champs']; // MCP1-C : ni sans_chantier, ni période, ni montant
    for (const o of OUTILS_ACHATS) {
      if (o.nom === 'lister_factures_achat') continue;
      for (const c of NOUVEAUX) assert.ok(o.nom === 'lister_articles_achat' && ARTICLES.includes(c) ? (o.schema && c in o.schema) : !(o.schema && c in o.schema), `${o.nom} ${c}`);
    }
    assert.equal(OUTILS_ACHATS.length, 95, 'aucun outil de plus ni de moins'); // 28/12 : + lire_comptes_a_proposer_achat, deposer_comptes_proposes_achat ; 232 : + lire_suggestions_comptes_achat, piloter_suggestions_comptes_achat ; 222 : + les quatre outils du rapprochement des BL ; 206 : + supprimer_piece_achat, remettre_piece_achat, lister_supprimes_achat ; 198 (R9d) : + defaire_meme_facture_achat ; 195 : + rapport_categories_achat ; 23/12/2026 : - valider_facture_achat ; 145 (PR B2) : + choisir_agence_facture_achat ; 137 (PR 2b) : + cout_hausses_fournisseurs_achat, regler_reference_negociation_achat ; 159 (AG1b) : + completer_siren_fournisseur_achat ; 143 : + changer_agence_facture_achat
  });

  test('B15 garde du socle : une liste sans socle doit figurer dans LISTES_SANS_SOCLE', () => {
    // Les listes qui n'ont PAS encore le socle (MCP8 les reprendra une à une). Tiré du catalogue réel le 19/12/2026 (mis à jour après A1a : + lister_meme_facture_possible_achat) ; lister_factures_achat (MCP1-B) et lister_articles_achat (MCP1-C) n'y sont pas (ils ont le socle).
    const LISTES_SANS_SOCLE = ['lister_activites', 'lister_affaires', 'lister_agences_achat', 'lister_articles', 'lister_articles_internes_vente', 'lister_articles_vente', 'lister_automatisations',
      'lister_chantiers_achat', 'lister_classements_posts', 'lister_contacts_fournisseur_achat', 'lister_courrier', 'lister_devis', 'lister_documents', 'lister_familles_vente', 'lister_hausses_achat', 'lister_idees',
      'lister_liens_vente', 'lister_meme_facture_possible_achat', 'lister_modeles_projet', 'lister_negociations_achat', 'lister_pistes', 'lister_projets', 'lister_propositions', 'lister_sources_inspiration', 'lister_supprimes_achat', 'lister_tableau_de_bord', 'lister_unites_vente'];
    const catalogue = () => [...OUTILS, ...OUTILS_ACHATS, ...OUTILS_COURRIER, ...OUTILS_DEVISBASE];
    const sansSocle = (outils) => [...new Set(outils.filter((o) => (/^lister_/.test(o.nom) || o.liste !== undefined) && !(o.liste && typeof o.liste === 'object' && Array.isArray(o.liste.tris) && Number.isInteger(o.liste.limiteMax) && ['limite', 'page', 'tri', 'sens', 'compter', 'champs'].every((c) => o.schema && c in o.schema))).map((o) => o.nom))].filter((nom) => !LISTES_SANS_SOCLE.includes(nom));
    assert.deepEqual(sansSocle(catalogue()), [], 'chaque outil de liste a le socle OU figure dans le tableau');
    assert.ok(!LISTES_SANS_SOCLE.includes('lister_factures_achat'));
    assert.ok(typeof catalogue().find((o) => o.nom === 'lister_factures_achat').liste === 'object', 'lister_factures_achat déclare sa liste');
    assert.ok(!LISTES_SANS_SOCLE.includes('lister_articles_achat'), 'MCP1-C : lister_articles_achat est sorti du tableau');
    assert.ok(typeof catalogue().find((o) => o.nom === 'lister_articles_achat').liste === 'object', 'lister_articles_achat déclare sa liste');
    // chaque nom du tableau existe encore (un outil renommé ou retiré ne reste pas dans le tableau)
    const noms = new Set(catalogue().map((o) => o.nom));
    for (const nom of LISTES_SANS_SOCLE) assert.ok(noms.has(nom), `${nom} existe`);
    // essai à la main : un faux outil de liste sans socle fait échouer la garde
    assert.deepEqual(sansSocle([...catalogue(), { nom: 'lister_essai', profils: ['lecture'] }]), ['lister_essai']);
    assert.deepEqual(sansSocle([...catalogue(), { nom: 'voir_essai', liste: PARAMETRES_FACTURES.declaration, schema: PARAMETRES_FACTURES.schema, profils: ['lecture'] }]), [], 'un outil qui déclare sa liste et prend le socle est accepté');
    assert.deepEqual(sansSocle([...catalogue(), { nom: 'lister_vide', liste: {}, schema: {}, profils: ['lecture'] }]), ['lister_vide'], 'une déclaration vide ne suffit pas');
    assert.deepEqual(sansSocle([...catalogue(), { nom: 'lister_sans_cles', liste: PARAMETRES_FACTURES.declaration, schema: { page: 1 }, profils: ['lecture'] }]), ['lister_sans_cles'], 'la déclaration sans les clés du socle ne suffit pas');
    assert.deepEqual(sansSocle([...catalogue(), { nom: 'voir_essai2', liste: true, profils: ['lecture'] }]), ['voir_essai2'], 'liste: true sans déclaration : refusé');
    // les autres listes ne bougent pas : leurs clés de schéma ne contiennent aucun réglage du socle
    for (const o of catalogue()) if (o.nom !== 'lister_factures_achat' && o.nom !== 'lister_articles_achat' && /^lister_/.test(o.nom)) for (const c of ['tri', 'sens', 'compter', 'champs', 'date_du', 'montant_min']) assert.ok(!(o.schema && c in o.schema), `${o.nom}.${c}`);
  });

  test('B16 poids : description ≤ 1 500 caractères, schéma ajouté ≤ 1 500, nombre d’outils inchangé, réponse ≤ 120 000 octets', async () => {
    assert.ok(lister_factures_achat.description.length <= 1500, `description : ${lister_factures_achat.description.length}`);
    const ajoute = Object.fromEntries(Object.entries(lister_factures_achat.schema).filter(([k]) => ['sans_chantier', 'tri', 'sens', 'date_du', 'date_au', 'montant_min', 'montant_max', 'compter', 'champs'].includes(k)));
    const taille = JSON.stringify(z.toJSONSchema(z.strictObject(ajoute))).length;
    assert.ok(taille <= 1500, `schéma ajouté : ${taille}`);
    const cent = Array.from({ length: 100 }, (_, i) => ({ ...factures12()[i % 12], id: `00000000-0000-4000-8000-${String(30000 + i).padStart(12, '0')}` }));
    const e = service({ base: baseAvec(cent) });
    const r = await lister(e, { limite: 100, tri: 'montant' });
    assert.equal(r.factures.length, 100);
    assert.ok(Buffer.byteLength(JSON.stringify(r)) <= 120_000, `réponse : ${Buffer.byteLength(JSON.stringify(r))} octets`);
  });

  test('B17 description et constantes recopiées : les réglages, « Lecture seule », un exemple ; tris, sens et statuts égaux à ceux de l’écran', () => {
    const d = lister_factures_achat.description;
    for (const mot of ['statut', 'fournisseur', 'chantierId', 'sans_chantier', 'date_du', 'date_au', 'montant_min', 'montant_max', 'tri', 'sens', 'compter', 'champs', 'limite', 'page', 'adresse_ecran', 'incomplet', 'total']) assert.ok(d.includes(mot), mot);
    assert.match(d, /Lecture seule\./);
    assert.equal((d.match(/Exemple :/g) ?? []).length, 1, 'un seul exemple');
    assert.match(d, /decidePar : e-mail de la personne qui a décidé/);
    // 20/12/2026 : les tris d'avancement (BL, Chantier, et les anciens Chantiers et Catégories) sont calculés par l'écran, comme « Contrôles » : le MCP ne les propose pas.
    const CALCULES_ECRAN = ['controles', 'avbl', 'avetape', 'avchantiers', 'avcategories'];
    assert.deepEqual([...TRIS_FACTURES_OUTIL], CRITERES_TRI.map((c) => c.id).filter((c) => !CALCULES_ECRAN.includes(c)));
    for (const c of CRITERES_TRI) if (!CALCULES_ECRAN.includes(c.id)) assert.equal(SENS_NATUREL_FACTURES[c.id], c.sens, c.id);
    assert.deepEqual([...STATUTS_FACTURES_OUTIL], STATUTS.map((s) => s.id));
    assert.ok(!TRIS_FACTURES_OUTIL.includes('controles') && !/anomalie|controles/.test(d), 'le MCP ne calcule rien : ni anomalie ni contrôles');
  });
});
