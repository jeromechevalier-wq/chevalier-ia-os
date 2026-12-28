// 051 + 052 (« À négocier », PR 3b) : le prix de référence et les gestes depuis une facture par l'assistant. lire_facture_achat rend les lignes de la facture
// au-dessus du prix de référence (v_lignes_prix_reference, toujours lue avec facture_id) ; mettre_a_negocier_facture_achat, noter_contact_negociation_achat,
// noter_resultat_negociation_achat et accepter_prix_facture_achat passent par le service des Achats (la même porte que l'écran). Les trois outils de « contestation »
// (lister_contestations_achat, contester_prix_achat, noter_resultat_contestation_achat) sont RETIRÉS : un test dit qu'ils n'existent plus.
// Sans les vues (051 / 052 pas installées) : aucune erreur. Faux `pg` en mémoire (tests/_achats-essai.js) ; adresses en exemple.test ; exemples à partir de 100 €.
// (Le nom du fichier est gardé : un renommage est pour la PR 4.)
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import * as outils from '../functions/src/mcp/outils/achats.js';
import {
  lire_facture_achat, decider_hausse_achat, mettre_a_negocier_facture_achat, noter_contact_negociation_achat, noter_suivi_negociation_achat, noter_resultat_negociation_achat, accepter_prix_facture_achat, lister_negociations_achat,
  PROFILS_ECRITURE_ACHATS, PROFILS_LECTURE_ACHATS, OUTILS_ACHATS,
} from '../functions/src/mcp/outils/achats.js';
import { COLONNES_LIGNES_PRIX_REFERENCE } from '../functions/src/base/assistant-achats.js';
import { MESSAGE_A_NEGOCIER_PAS_INSTALLE, MESSAGE_SOMME_PAS_INSTALLEE, MESSAGE_SUIVI_PAS_INSTALLE } from '../functions/src/base/achats-base.js';
import { LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';
import { service, fausseBase, donneesDeBase, FONCTIONS, EMAIL, id, F1, F2 } from './_achats-essai.js';

const L1 = id(701), L2 = id(702), D1 = id(801), RENDU = id(911);
const contexte = (s, args, extra = {}) => ({ email: EMAIL, args, achats: () => s, reserverEcriture: async () => {}, ...extra });
/** Une ligne de v_lignes_prix_reference : le scénario des dessins (prix de référence 95 €, facturé 100 €, 10 unités : +5 €, +50 €, +5,26 %). */
const depassement = (x = {}) => ({ ligne_id: L1, facture_id: F1, position: 1, article_fournisseur_id: id(601), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg',
  reference_fournisseur: 'CIM35', unite_prix: 'palette', genre: 'negocie', prix_reference: '95', fixe_le: '2026-12-02', fixe_par: EMAIL, date_fin: null, prix_facture: '100',
  quantite_facturee: '10', ecart_unitaire: '5.0000', ecart_montant: '50.00', ecart_pct: '5.26', ...x });
function base051({ depassements = [] } = {}) {
  const d = donneesDeBase();
  d.v_lignes_prix_reference = depassements;
  return fausseBase({ donnees: d, colonnesEnPlus: { v_lignes_prix_reference: [...COLONNES_LIGNES_PRIX_REFERENCE] } });
}
/** Le faux `pg` répond à UNE fonction d'écriture de la base (et note l'appel). */
function avecFonction(base, fonction, rendu = RENDU) {
  const vrai = base.ouvrir;
  base.ouvrir = async (...a) => {
    const cx = await vrai(...a);
    const lire = cx.interroger;
    return { ...cx, interroger: async (sql, v) => (sql.includes(`"${fonction}"`) ? (base.journal.push({ sql, valeurs: v }), { rows: [{ valeur: rendu }] }) : lire(sql, v)) };
  };
  return () => base.journal.filter((j) => j.sql.includes(`"${fonction}"`));
}
/** La transaction qui a appelé `fonction` : [qui, par où, rôle]. */
const reglagesDe = (base, fonction) => {
  const i = base.journal.findIndex((j) => j.sql.includes(`"${fonction}"`));
  const avant = base.journal.slice(0, i).reverse();
  const reg = avant.find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs;
  return [reg[1], reg[4], avant.find((j) => j.sql.startsWith('set local role')).sql];
};
describe('051 + 052 : le prix de référence et « À négocier » depuis une facture, par l’assistant', () => {
  test('S11 lire_facture_achat rend depassementsPrix : les lignes de CETTE facture au-dessus du prix de référence, en nombres ; aucun champ d’avant ne disparaît', async () => {
    const avant = await lire_facture_achat.executer(contexte(service({ base: fausseBase() }).s, { factureId: F1 }));
    const base = base051({ depassements: [depassement(), depassement({ ligne_id: L2, facture_id: F2, prix_facture: '120' })] });
    const { s } = service({ base });
    const r = await lire_facture_achat.executer(contexte(s, { factureId: F1 }));
    assert.deepEqual(r.depassementsPrix, [{ ligneId: L1, position: 1, articleFournisseurId: id(601), fournisseur: 'Matériaux du Sud', designation: 'Ciment 35 kg', reference: 'CIM35',
      unite: 'palette', genre: 'negocie', prixReference: 95, fixeLe: '2026-12-02', fixePar: EMAIL, dateFin: null, prixFacture: 100, quantiteFacturee: 10, ecartUnitaire: 5,
      ecartMontant: 50, ecartPct: 5.26 }]);
    // Lue avec facture_id (jamais en entier), et seulement la vue : les tables ne sont jamais lues en direct.
    const lecture = base.journal.find((j) => j.sql.includes('from public."v_lignes_prix_reference"'));
    assert.match(lecture.sql, /where "facture_id" = \$1/);
    assert.equal(lecture.valeurs[0], F1);
    for (const t of ['contestations', 'resultats_contestations', 'decisions_hausses', 'resultats_decisions', 'v_prix_reference']) assert.ok(!base.tablesLues().includes(t), t);
    // Rien ne se perd : tous les champs de la réponse d'avant sont encore là, avec les mêmes valeurs.
    for (const cle of Object.keys(avant)) assert.ok(cle in r, `le champ ${cle} est toujours rendu`);
    const { depassementsPrix, ...reste } = r;
    const { depassementsPrix: vide, ...resteAvant } = avant;
    assert.deepEqual(reste, resteAvant);
    assert.deepEqual(vide, []);
  });

  test('S11 lire_facture_achat : liste vide si rien ne dépasse, et liste vide sans la vue (051 pas installée), sans erreur ni lecture', async () => {
    const rien = base051({ depassements: [depassement({ facture_id: F2 })] });
    assert.deepEqual((await lire_facture_achat.executer(contexte(service({ base: rien }).s, { factureId: F1 }))).depassementsPrix, []);
    const sans = fausseBase();
    const r = await lire_facture_achat.executer(contexte(service({ base: sans }).s, { factureId: F1 }));
    assert.deepEqual(r.depassementsPrix, []);
    assert.ok(!sans.tablesLues().includes('v_lignes_prix_reference'), 'sans la vue au catalogue, aucune requête');
    // Un prix accepté dépassé est rendu avec son genre (mettre à négocier marche quel que soit le genre du prix de référence : la base ne le distingue pas).
    const accepte = base051({ depassements: [depassement({ genre: 'accepte', prix_reference: '104', prix_facture: '106', ecart_unitaire: '2', ecart_montant: '20.00', ecart_pct: '1.92', date_fin: null })] });
    const a = await lire_facture_achat.executer(contexte(service({ base: accepte }).s, { factureId: F1 }));
    assert.deepEqual([a.depassementsPrix[0].genre, a.depassementsPrix[0].prixReference, a.depassementsPrix[0].ecartMontant], ['accepte', 104, 20]);
  });

  test('S11 mettre_a_negocier_facture_achat : une seule fonction de la base, par la porte, qui = la personne (jamais la demande), par où = assistant:claude ; rend decisionId', async () => {
    const base = base051();
    const appels = avecFonction(base, 'mettre_a_negocier_ligne');
    const { s } = service({ base });
    const r = await mettre_a_negocier_facture_achat.executer(contexte(s, { ligneId: L1, prixFacture: 100 }, { acteur: 'claude-ai-compte' }));
    assert.deepEqual(r, { ok: true, ligneId: L1, decisionId: RENDU });
    assert.equal(appels().length, 1);
    assert.deepEqual(appels()[0].valeurs, [L1, 100, EMAIL]);
    assert.deepEqual(reglagesDe(base, 'mettre_a_negocier_ligne'), [EMAIL, 'assistant:claude', 'set local role porte'], 'qui et par où posés par le service, rôle porte');
  });

  test('S11 noter_contact_negociation_achat : une seule fonction, par la porte (par où = assistant:chatgpt) ; rend decisionId ; aucune date ni personne envoyée par l’assistant', async () => {
    const base = base051();
    const appels = avecFonction(base, 'noter_contact_decision', D1);
    const { s } = service({ base });
    const r = await noter_contact_negociation_achat.executer(contexte(s, { decisionId: D1 }, { acteur: 'chatgpt-compte' }));
    assert.deepEqual(r, { ok: true, decisionId: D1 });
    assert.deepEqual(appels()[0].valeurs, [D1, EMAIL], 'la décision et la personne : rien d’autre');
    assert.deepEqual(reglagesDe(base, 'noter_contact_decision'), [EMAIL, 'assistant:chatgpt', 'set local role porte']);
    assert.equal(z.strictObject(noter_contact_negociation_achat.schema).safeParse({ decisionId: D1, contactePar: 'pirate@exemple.test' }).success, false);
    assert.equal(z.strictObject(noter_contact_negociation_achat.schema).safeParse({ decisionId: D1, contacteLe: '2026-12-03' }).success, false);
  });

  test('S11 noter_resultat_negociation_achat : accord à 95 € avec 50 € remboursés, puis le refus ; une seule fonction, par la porte ; la somme n’est envoyée que si elle est donnée', async () => {
    const base = base051();
    const appels = avecFonction(base, 'noter_resultat_decision');
    const { s } = service({ base });
    const r = await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D1, prixConvenu: 95, sommeRemboursee: 50, dateFin: '2027-03-31' }, { acteur: 'chatgpt-compte' }));
    assert.deepEqual(r, { ok: true, decisionId: D1, resultat: 'obtenu', resultatId: RENDU });
    assert.match(appels()[0].sql, /"p_somme_remboursee" => /);
    assert.deepEqual(appels()[0].valeurs, [D1, 'obtenu', 95, '2027-03-31', null, 50, EMAIL], 'décision, résultat, prix convenu, date, note, somme, personne');
    assert.equal(appels()[0].valeurs.length, 7, 'les six arguments puis la personne');
    assert.equal(appels()[0].valeurs.at(-1), EMAIL, 'la personne est la dernière valeur, posée par le service');
    assert.deepEqual(reglagesDe(base, 'noter_resultat_decision'), [EMAIL, 'assistant:chatgpt', 'set local role porte']);
    // Sans somme : l'argument n'est pas envoyé (une base sans 052 ne le connaît pas).
    await noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D1, prixConvenu: 95 }));
    assert.doesNotMatch(appels()[1].sql, /p_somme_remboursee/);
    assert.deepEqual(appels()[1].valeurs, [D1, 'obtenu', 95, null, null, EMAIL]);
    // 079 (N2-12) : plus de refus ; le service envoie toujours « obtenu », même si on lui passe « refuse » ; une note blanche n'est pas envoyée.
    await s.noterResultatNegociation({ email: EMAIL, decisionId: D1, resultat: 'refuse', prixConvenu: 100, note: '   ' });
    assert.deepEqual(appels()[2].valeurs, [D1, 'obtenu', 100, null, null, EMAIL]);
  });

  test('S11 les gestes d’une base sans 052 : la phrase « pas encore installé » du service, jamais une erreur brute ; le résultat sans somme passe toujours', async () => {
    const sans052 = FONCTIONS.filter((f) => !['mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision'].includes(f.nom)).map((f) => (f.nom === 'noter_resultat_decision'
      ? { ...f, noms: f.noms.filter((n) => n !== 'p_somme_remboursee'), types: f.types.slice(0, -1) } : f));
    const { s } = service({ base: fausseBase({ fonctions: sans052 }) });
    await assert.rejects(() => mettre_a_negocier_facture_achat.executer(contexte(s, { ligneId: L1, prixFacture: 100 })), (e) => e.code === 'pas_installe' && e.message === MESSAGE_A_NEGOCIER_PAS_INSTALLE);
    await assert.rejects(() => noter_contact_negociation_achat.executer(contexte(s, { decisionId: D1 })), (e) => e.code === 'pas_installe' && e.message === MESSAGE_A_NEGOCIER_PAS_INSTALLE);
    await assert.rejects(() => noter_resultat_negociation_achat.executer(contexte(s, { decisionId: D1, resultat: 'obtenu', prixConvenu: 95, sommeRemboursee: 50 })),
      (e) => e.code === 'pas_installe' && e.message === MESSAGE_SOMME_PAS_INSTALLEE);
    // 053 : la note seule d'une base sans 052 (donc sans 053) : sa phrase à elle.
    await assert.rejects(() => noter_suivi_negociation_achat.executer(contexte(s, { decisionId: D1, note: 'e-mail envoyé' })), (e) => e.code === 'pas_installe' && e.message === MESSAGE_SUIVI_PAS_INSTALLE);
    assert.ok(!/pg|sql|function|argument/i.test(MESSAGE_A_NEGOCIER_PAS_INSTALLE + MESSAGE_SOMME_PAS_INSTALLEE + MESSAGE_SUIVI_PAS_INSTALLE), 'aucun mot technique dans les phrases');
  });

  test('N-A1 noter_suivi_negociation_achat : une seule fonction, par la porte (par où = assistant:claude) ; rend decisionId ; la personne vient du service, jamais de l’assistant', async () => {
    const base = base051();
    const appels = avecFonction(base, 'noter_suivi_decision', D1);
    const { s } = service({ base });
    const r = await noter_suivi_negociation_achat.executer(contexte(s, { decisionId: D1, note: '3 déc. e-mail envoyé, pas de réponse' }, { acteur: 'claude-ai-compte' }));
    assert.deepEqual(r, { ok: true, decisionId: D1 });
    assert.deepEqual(appels()[0].valeurs, [D1, '3 déc. e-mail envoyé, pas de réponse', EMAIL], 'la décision, la note, la personne : rien d’autre');
    assert.deepEqual(reglagesDe(base, 'noter_suivi_decision'), [EMAIL, 'assistant:claude', 'set local role porte']);
    const strict = z.strictObject(noter_suivi_negociation_achat.schema);
    assert.equal(strict.safeParse({ decisionId: D1, note: 'x' }).success, true);
    assert.equal(strict.safeParse({ decisionId: D1, note: 'x'.repeat(20000) }).success, true);
    for (const mauvais of [{ decisionId: D1 }, { note: 'x' }, { decisionId: D1, note: '' }, { decisionId: D1, note: 'x'.repeat(20001) }, { decisionId: 'pas-un-uuid', note: 'x' },
      { decisionId: D1, note: 'x', notePar: 'pirate@exemple.test' }, { decisionId: D1, note: 'x', resultat: 'obtenu' }, { decisionId: D1, note: 12 }]) assert.equal(strict.safeParse(mauvais).success, false, JSON.stringify(mauvais).slice(0, 80));
  });

  test('N-A2 base avec 052 mais SANS 053 : « pas installé » avec la phrase de la note seule, jamais une erreur brute ; le contact et le résultat passent encore', async () => {
    const sans053 = FONCTIONS.filter((f) => f.nom !== 'noter_suivi_decision');
    const { s } = service({ base: fausseBase({ fonctions: sans053 }) });
    await assert.rejects(() => noter_suivi_negociation_achat.executer(contexte(s, { decisionId: D1, note: 'e-mail envoyé' })), (e) => e.code === 'pas_installe' && e.message === MESSAGE_SUIVI_PAS_INSTALLE);
    assert.equal(MESSAGE_SUIVI_PAS_INSTALLE, 'La note seule n’est pas encore installée dans la base de cette maison.');
    const base = base051();
    const appels = avecFonction(base, 'noter_contact_decision', D1);
    const { s: s2 } = service({ base, fonctions: sans053 });
    assert.deepEqual(await s2.noterContactNegociation({ email: EMAIL, decisionId: D1 }), { ok: true, decisionId: D1 });
    assert.equal(appels().length, 1);
  });

  test('N-A3 la description de noter_suivi_negociation_achat : rien n’est envoyé, la note REMPLACE (lis noteSuivi d’abord), seulement avant un résultat, n’écris que ce que la personne dit, la ligne garde son état', () => {
    const d = noter_suivi_negociation_achat.description;
    assert.deepEqual(noter_suivi_negociation_achat.profils, [...PROFILS_ECRITURE_ACHATS]);
    assert.equal(noter_suivi_negociation_achat.stricte, true);
    assert.ok(OUTILS_ACHATS.includes(noter_suivi_negociation_achat));
    assert.match(d, /RIEN n'est envoyé au fournisseur/);
    assert.match(d, /La note REMPLACE la note de suivi d'avant/);
    assert.match(d, /lis noteSuivi avec lister_negociations_achat d'abord/);
    assert.match(d, /Seulement tant qu'aucun résultat n'est noté/);
    assert.match(d, /n'écris que ce qu'elle t'a dit/);
    assert.match(d, /GARDE son état/);
    assert.match(d, /restaurer_depuis_audit ne l'annule pas/);
    assert.match(lister_negociations_achat.description, /noteSuivi, noteSuiviLe, noteSuiviPar/);
    assert.doesNotMatch(d, /\b(Jérôme|Ingrid|Charles|Marchand)\b/);
  });

  test('S11 accepter_prix_facture_achat : une seule fonction, par la porte ; rend decisionId ; un compte que la maison n’autorise pas ne lit ni n’écrit rien (tous les outils « À négocier »)', async () => {
    const base = base051();
    const appels = avecFonction(base, 'accepter_prix_ligne');
    const { s } = service({ base });
    const r = await accepter_prix_facture_achat.executer(contexte(s, { ligneId: L1, prixFacture: 100 }, { acteur: 'claude-ai-compte' }));
    assert.deepEqual(r, { ok: true, ligneId: L1, decisionId: RENDU });
    assert.deepEqual(appels()[0].valeurs, [L1, 100, EMAIL]);
    assert.deepEqual(reglagesDe(base, 'accepter_prix_ligne'), [EMAIL, 'assistant:claude', 'set local role porte']);
    const intrus = service({ base: base051(), comptes: [] });
    for (const appel of [
      () => intrus.s.listerNegociations({ email: EMAIL }), () => intrus.s.mettreANegocierFacture({ email: EMAIL, ligneId: L1, prixFacture: 100 }),
      () => intrus.s.noterContactNegociation({ email: EMAIL, decisionId: D1 }), () => intrus.s.noterSuiviNegociation({ email: EMAIL, decisionId: D1, note: 'e-mail envoyé' }), () => intrus.s.noterResultatNegociation({ email: EMAIL, decisionId: D1, resultat: 'refuse' }),
      () => intrus.s.accepterPrixFacture({ email: EMAIL, ligneId: L1, prixFacture: 100 }),
    ]) await assert.rejects(appel());
    assert.equal(intrus.ouvertures.n, 0, 'la base n’est jamais ouverte pour un compte non autorisé');
  });

  test('R2-13 facture rejetée (155) : depassementsPrix est vide ; mettre à négocier et accepter rendent la phrase de la porte (l’assistant n’a aucun contrôle à lui)', async () => {
    // La vue ne rend plus les lignes d'une facture rejetée (preuve : outils/base/tests/155_rejetee_hors_prix_reference.sql) : la fausse base rend donc une liste vide.
    const base = base051();
    const { s } = service({ base });
    assert.deepEqual((await lire_facture_achat.executer(contexte(s, { factureId: F1 }))).depassementsPrix, []);
    for (const [outil, fonction, phrase] of [
      [mettre_a_negocier_facture_achat, 'mettre_a_negocier_ligne', 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.'],
      [accepter_prix_facture_achat, 'accepter_prix_ligne', 'Cette facture est rejetée : annule le rejet avant d’accepter un nouveau prix.'],
    ]) {
      const refuse = base051();
      const vrai = refuse.ouvrir;
      refuse.ouvrir = async (...a) => {
        const cx = await vrai(...a);
        const lire = cx.interroger;
        return { ...cx, interroger: async (sql, v) => { if (sql.includes(`"${fonction}"`)) throw Object.assign(new Error('refus de la base'), { code: 'P0001', detail: 'facture_rejetee' }); return lire(sql, v); } };
      };
      await assert.rejects(() => outil.executer(contexte(service({ base: refuse }).s, { ligneId: L1, prixFacture: 100 })), (e) => e.message === phrase, fonction);
    }
  });

  test('S11 les trois outils de contestation n’existent plus : ni exportés, ni dans le catalogue, ni dans le service ; v_contestations n’est plus lue par l’assistant', () => {
    for (const nom of ['lister_contestations_achat', 'contester_prix_achat', 'noter_resultat_contestation_achat']) {
      assert.equal(outils[nom], undefined, `${nom} n’est plus exporté`);
      assert.ok(!OUTILS_ACHATS.some((o) => o.nom === nom), `${nom} n’est plus dans le catalogue`);
    }
    const { s } = service();
    for (const methode of ['listerContestations', 'contesterPrix', 'noterResultatContestation']) assert.equal(s[methode], undefined, methode);
    assert.ok(LECTURES_ASSISTANT.includes('v_lignes_prix_reference'));
    assert.ok(LECTURES_ASSISTANT.includes('v_discussions'), '052 : les cinq états lus par lister_negociations_achat');
    assert.ok(!LECTURES_ASSISTANT.includes('v_contestations'), 'plus lue par l’assistant');
    assert.ok(!LECTURES_ASSISTANT.includes('v_discussions_resultats'), 'jamais lue par l’assistant');
  });

  test('S11 les outils : profils, schéma strict, les descriptions demandent l’accord, disent que rien n’est envoyé, mots de « À négocier », exemples à partir de 100 €, aucun prénom', () => {
    assert.deepEqual(lister_negociations_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    const ecritures = [mettre_a_negocier_facture_achat, noter_contact_negociation_achat, noter_suivi_negociation_achat, noter_resultat_negociation_achat, accepter_prix_facture_achat];
    for (const o of ecritures) {
      assert.deepEqual(o.profils, [...PROFILS_ECRITURE_ACHATS], o.nom);
      assert.equal(o.stricte, true, o.nom);
      assert.match(o.description, /RIEN n'est envoyé au fournisseur/, o.nom);
      assert.match(o.description, /restaurer_depuis_audit ne l'annule pas/, o.nom);
      assert.ok(OUTILS_ACHATS.includes(o), o.nom);
    }
    for (const o of [mettre_a_negocier_facture_achat, noter_resultat_negociation_achat, accepter_prix_facture_achat]) { assert.match(o.description, /accord/, o.nom); assert.match(o.description, /jamais[^.;]* seul/, o.nom); }
    assert.match(noter_contact_negociation_achat.description, /ne note jamais un contact qui n'a pas eu lieu/);
    assert.match(mettre_a_negocier_facture_achat.description, /montre à la personne l'article, le prix de référence, le prix facturé et l'écart/);
    assert.match(accepter_prix_facture_achat.description, /devient le prix de référence/);
    // Schémas stricts : rien d'autre que les clés prévues ; « qui » n'est jamais une clé.
    const mettre = z.strictObject(mettre_a_negocier_facture_achat.schema);
    assert.equal(mettre.safeParse({ ligneId: L1, prixFacture: 100 }).success, true);
    for (const mauvais of [{ ligneId: L1 }, { ligneId: L1, prixFacture: 0 }, { ligneId: '1 or 1=1', prixFacture: 100 }, { ligneId: L1, prixFacture: 100, qui: 'pirate@exemple.test' },
      { ligneId: L1, prixFacture: '100' }]) assert.equal(mettre.safeParse(mauvais).success, false, JSON.stringify(mauvais));
    assert.equal(z.strictObject(accepter_prix_facture_achat.schema).safeParse({ ligneId: L1, prixFacture: 100, decision: 'acceptee' }).success, false);
    // Les mots : « Accord valable jusqu'au », « prix convenu », « somme remboursée » ; plus jamais ceux de la contestation.
    const textes = [lire_facture_achat, lister_negociations_achat, mettre_a_negocier_facture_achat, noter_contact_negociation_achat, noter_suivi_negociation_achat, noter_resultat_negociation_achat, accepter_prix_facture_achat]
      .map((o) => `${o.description} ${Object.values(o.schema).map((c) => c.description ?? '').join(' ')}`).join(' ');
    assert.match(textes, /Accord valable jusqu'au/);
    assert.match(textes, /prix convenu/);
    assert.match(textes, /somme remboursée/);
    assert.match(textes, /prix de référence/);
    assert.doesNotMatch(textes, /contest|Contest|avoir obtenu|Avoir obtenu|montant obtenu|Montant obtenu|prix négocié|prix accepté|prixObtenu|date de fin/);
    assert.match(lire_facture_achat.description, /depassementsPrix/);
    assert.match(textes, /facturé 100 €/);
    assert.doesNotMatch(textes, /\b(Jérôme|Ingrid|Charles|Marchand)\b/);
    assert.doesNotMatch(textes, /instructions personnalisées/);
  });

  test('S11 A1 A2 A3 D3 D4 D5 : les consignes de noter_resultat_negociation_achat, mettre_a_negocier_facture_achat, decider_hausse_achat et les règles communes', () => {
    const d = noter_resultat_negociation_achat.description;
    // A1 : accord sans changement de prix = le prix de référence, jamais le prix en hausse.
    assert.match(d, /Accord sans changement de prix \(par exemple seulement une somme remboursée\) : donne comme prixConvenu le prixReference de la ligne, jamais prixAvant\. Sans prixReference, demande le prix à la personne\./);
    assert.match(lister_negociations_achat.description, /prixConvenu est le prixReference de la ligne, jamais prixAvant/, 'dit aussi dans les règles communes');
    // A2 : l'outil avertit, il ne bloque pas ; les trois avertissements.
    assert.match(d, /L'outil avertit, il ne bloque pas/);
    assert.match(d, /\(1\) un prixConvenu qui n'est pas plus bas que le prix d'avant/);
    assert.match(d, /\(2\) une sommeRemboursee plus grande que ecartDemande/);
    assert.match(d, /\(3\) un « Accord valable jusqu'au » \(dateFin\) déjà passé/);
    assert.match(d, /fais-le vérifier à la personne AVANT d'écrire/);
    // A3 : la ligne déjà ouverte, ou remplacée.
    const m = mettre_a_negocier_facture_achat.description;
    assert.match(m, /regarde lister_negociations_achat \(même articleFournisseurId\)/);
    assert.match(m, /déjà à négocier ou en négociation, dis-le à la personne/);
    assert.match(m, /préviens que la nouvelle ligne le remplace \(il passe « Terminé », ses économies ne sont plus comptées\)/);
    // D3 : à relancer pour « À négocier » ET « En négociation ».
    assert.match(lister_negociations_achat.description, /« À négocier » ou « En négociation » est à relancer \(aRelancer\) quand elle est sans nouvelles depuis 7 jours ou plus/);
    // D4 : la suite d'une hausse à négocier.
    assert.match(decider_hausse_achat.description, /noter_contact_negociation_achat.*noter_resultat_negociation_achat.*sans passer par le contact/);
    // D5 : un seul scénario d'exemple (95 €, facturé 100 €, 10 unités, écart 50 €) dans les outils qui donnent un exemple de facture.
    for (const o of [lire_facture_achat, mettre_a_negocier_facture_achat]) assert.match(o.description, /prix de référence 95 €, facturé 100 € pour 10 unités/, o.nom);
    assert.match(accepter_prix_facture_achat.description, /prix de référence 95 €, facturé 100 €/);
    assert.doesNotMatch(mettre_a_negocier_facture_achat.description + noter_resultat_negociation_achat.description, /105 €/);
  });

  test('S11 D8 : l’e-mail de la connexion passe toujours en dernier ; une clé « email » donnée par l’assistant est refusée par le schéma strict', async () => {
    const vus = [];
    const faux = { listerNegociations: async (a) => { vus.push(a); return {}; }, listerSurcoutFournisseurs: async (a) => { vus.push(a); return {}; } };
    const ctx = { email: EMAIL, args: { email: 'pirate@exemple.test', fournisseur: 'sud' }, achats: () => faux };
    await lister_negociations_achat.executer(ctx);
    await outils.surcout_fournisseurs_achat.executer(ctx);
    assert.deepEqual(vus.map((a) => a.email), [EMAIL, EMAIL]);
    for (const o of [lister_negociations_achat, outils.surcout_fournisseurs_achat]) assert.equal(z.strictObject(o.schema).safeParse({ email: 'pirate@exemple.test' }).success, false, o.nom);
  });

  test('S11 les outils d’avant gardent leur nom (rien de perdu) : 21 − 3 + 2 + 1 = 21 outils, plus rechercher_achats en tête, puis les 5 de M16, dans l’ordre', () => {
    assert.deepEqual(OUTILS_ACHATS.map((o) => o.nom), ['rechercher_achats', 'lister_factures_achat', 'lire_facture_achat', 'lister_chantiers_achat', 'lister_agences_achat', 'choisir_agence_facture_achat', 'refuser_facture_achat', 'rejeter_facture_achat', 'annuler_rejet_facture_achat', 'changer_agence_facture_achat',
      'relier_facture_achat_chantier', 'creer_agence_achat', 'completer_siren_fournisseur_achat', 'ajouter_facture_achat', 'ajouter_facture_achat_a_la_main', 'lister_meme_facture_possible_achat', 'refuser_meme_facture_achat', 'confirmer_meme_facture_achat', 'trancher_ecart_saisie_facture_achat', 'defaire_meme_facture_achat' /* 198 (R9d) */, 'marquer_test_facture_achat', 'demarquer_test_facture_achat',
      'supprimer_piece_achat', 'remettre_piece_achat', 'lister_supprimes_achat', // 206
      'lister_hausses_achat', 'decider_hausse_achat', 'accepter_hausses_achat', 'lister_negociations_achat', 'mettre_a_negocier_facture_achat', 'noter_contact_negociation_achat', 'noter_suivi_negociation_achat', 'noter_resultat_negociation_achat',
      'accepter_prix_facture_achat', 'surcout_fournisseurs_achat',
      // 137 et 156 (PR 2b, 22/12/2026) : le coût des hausses par fournisseur et la référence d'une négociation, juste après.
      'cout_hausses_fournisseurs_achat', 'regler_reference_negociation_achat',
      // 195 : le rapport des achats par catégorie (lecture seule), après les outils des négociations.
      'rapport_categories_achat',
      // M16 (074 et 075) : corriger ce qui a été lu, ajoutés à la fin.
      'corriger_facture_achat', 'corriger_ligne_facture_achat', 'ajouter_ligne_facture_achat', 'remettre_valeur_lue_facture_achat', 'lire_corrections_achat',
      // 088 (R0), 090 (SIA : PR A, puis PR B) : l'état des réglages de l'IA, les suggestions par le serveur et « C'est un article ».
      'choisir_nature_article_achat', 'lire_suggestions_articles_achat', 'lancer_suggestions_articles_achat',
      // C5-1 (16/12/2026) : les trois lectures des articles, après lancer_suggestions_articles_achat et avant lire_reglages_ia.
      'lister_articles_achat', 'lire_lignes_article_achat', 'lire_article_interne_achat',
      // C5-2 (16/12/2026) : les neuf écritures des articles, juste après les lectures et avant lire_reglages_ia.
      'rapprocher_articles_achat', 'changer_contenu_article_achat', 'accepter_suggestion_achat', 'refuser_suggestion_achat', 'oublier_refus_achat', 'sortir_article_achat',
      'defaire_article_interne_achat', 'renommer_article_interne_achat', 'marquer_sans_equivalent_achat',
      // C5-3 (18/12/2026) : une note et le changement d'unité d'un article interne, juste après les neuf écritures.
      'noter_article_interne_achat', 'changer_unite_article_interne_achat',
      'lire_reglages_ia',
      // 091 (R-A) : la mesure des écarts de lecture de l'IA (deux outils).
      'lire_ecarts_lecture', 'changer_cause_ecart_lecture',
      // 092 (R-B2) : le registre des erreurs connues de la lecture de l'IA (six outils, Jérôme seul).
      'lire_erreurs_connues', 'creer_erreur_connue', 'rattacher_ecart_erreur', 'noter_correctif_erreur', 'classer_erreur_sans_suite', 'rouvrir_erreur',
      // 107 (R-C1) : acquitter un écart, prendre en compte une erreur revenue (deux outils, Jérôme seul).
      'acquitter_ecart_lecture', 'prendre_en_compte_erreur',
      // 112 : l'ordre en bloc « Traitée » par l'assistant (trois outils, Jérôme seul).
      'essayer_ordre_traitee_achat', 'lancer_ordre_traitee_achat', 'annuler_ordre_traitee_achat',
      // B6a (22/12/2026) : refaire les cadres de toute facture (deux outils, administrateurs seuls), juste après l'ordre en bloc.
      'essayer_refaire_cadres_achat', 'lancer_refaire_cadres_achat',
      // 140 (B6b) : relire par le code toute facture (trois outils, Jérôme seul).
      'essayer_relire_par_code_achat', 'lancer_relire_par_code_achat', 'lire_relectures_par_code_achat',
      // 232 : la passe qui propose les comptes (deux outils ; piloter et l'échantillon : le propriétaire seul).
      'lire_comptes_a_proposer_achat', 'deposer_comptes_proposes_achat', // 28/12 : l'assistant répartit lui-même
      'lire_suggestions_comptes_achat', 'piloter_suggestions_comptes_achat',
      // AF6 (18/12/2026) : lire et affecter une facture (deux outils), avant les contacts.
      'lire_bl_facture_achat', 'choisir_bl_achat', 'lien_bl_achat', 'corriger_numero_bl_achat', // 222
      'lire_affectation_facture_achat', 'affecter_lignes_facture_achat',
      // 078 (N1) : les contacts d'un fournisseur, ajoutés à la fin.
      'lister_contacts_fournisseur_achat', 'ajouter_contact_fournisseur_achat', 'modifier_contact_fournisseur_achat', 'retirer_contact_fournisseur_achat',
      // 079 (N2) : noter un appel, annuler un contact, ajoutés à la fin.
      'noter_appel_negociation_achat', 'annuler_contact_negociation_achat']);
  });
});
