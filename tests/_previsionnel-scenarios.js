// Les scénarios de la porte du Prévisionnel (PR 5), écrits UNE fois et joués deux fois :
//  - contre le faux PostgreSQL en mémoire (tests/_previsionnel-fausse-base.js), par tests/previsionnel-porte.test.js (dans la suite, sans réseau) ;
//  - contre un VRAI PostgreSQL 17 jetable où les migrations (dont 081) sont installées, par outils/base/tester-previsionnel-porte.mjs (à la main, hors coche).
// Un scénario n'utilise que les ACTIONS de la porte (comme l'écran) : jamais une table ni une requête. `ctx` (fourni par chaque pilote) :
//   ctx.appeler(action, demande, email?) → réponse, ou lève ErreurPorte ; ctx.deposer(octets, nom?) ; ctx.creerService({ previsionnel, titulaires }) → service ;
//   ctx.ouvertures() → combien de fois la base a été ouverte ; ctx.stockage.cles() / .lire(chemin) ; ctx.journal → événements du serveur.
// Fichiers FABRIQUÉS (comptes inventés 6xxxxx / 7xxxxx, « Produit 1 », montants à partir de 100 €) : aucune donnée réelle.
import assert from 'node:assert/strict';
import { fabriquerClasseur, montantDe, retoucher as retoucherXml } from './_previsionnel-classeur.js';
import { balance, HAUT } from './_previsionnel-balance.js';
import { lireClasseur, ecrireMontants } from '../functions/src/previsionnel/index.js';
import { MOTIF_PRECEDENTE_ABSENTE } from '../functions/src/previsionnel/balance.js';
import { ACTIONS_PREVISIONNEL, MONTANT_MAX } from '../functions/src/base/previsionnel-base.js';

export const ADRESSE = 'personne@exemple.test';        // dans comptes_previsionnel
export const TITULAIRE = 'titulaire@exemple.test';  // dans comptes_jerome_seul
export const INTRUS = 'intrus@exemple.test';        // dans aucune des deux listes
const E = 100;
const b64 = (o) => Buffer.from(o).toString('base64');
const F = fabriquerClasseur();
const R = F.repere.lignes;   // rangs (numéros de ligne) des postes, dans l'ordre du fichier : « Produit 1 » est R[0], son compte 700000
export const NOM = 'prevision-2026.xlsx';

/** Le fichier du client après des retouches : [{ ligne (rang), mois, montant (centimes) }]. */
function retoucher(octets, retouches) {
  let o = Buffer.from(octets);
  for (const m of [...new Set(retouches.map((r) => r.mois))]) o = Buffer.from(ecrireMontants(o, m, retouches.filter((r) => r.mois === m).map((r) => ({ ligne: r.ligne, montant: r.montant })), { ecraser: true }).octets);
  return o;
}
/** Le fichier avec un texte partagé changé (renommer une rubrique). */
/** Le fichier où les postes des rangs `a` et `b` ont échangé leur place (libellé, compte, montants), et où un libellé change de nom. */
const permuter = (octets, a, b, de, vers) => retoucherXml(octets, (nom, texte) => {
  if (nom === 'xl/sharedStrings.xml') return texte.replace(`<t>${de}</t>`, `<t>${vers}</t>`);
  if (nom !== 'xl/worksheets/sheet1.xml') return undefined;
  const cases = (r) => [...texte.matchAll(new RegExp(`<c r="([A-N])${r}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`, 'g'))];
  const deLaLigne = new Map([...cases(a).map((m) => [`${m[1]}${b}`, m[0].replace(`r="${m[1]}${a}"`, `r="${m[1]}${b}"`)]), ...cases(b).map((m) => [`${m[1]}${a}`, m[0].replace(`r="${m[1]}${b}"`, `r="${m[1]}${a}"`)])]);
  return texte.replace(/<c r="([A-N]\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (x, ref) => deLaLigne.get(ref) ?? x);
});
const retoucher_xml = (octets, de, vers) => retoucherXml(octets, (nom, texte) => (nom === 'xl/sharedStrings.xml' ? texte.replace(`<t>${de}</t>`, `<t>${vers}</t>`) : undefined));
/** Le même fichier pour une autre année (le titre « PRÉVISIONNEL 2026 » de la première ligne). */
const fichier2027 = (annee = '2027', base = F.octets) => retoucherXml(base, (nom, texte) => (nom === 'xl/sharedStrings.xml' ? texte.replace('PRÉVISIONNEL 2026', `PRÉVISIONNEL ${annee}`) : undefined));
// 13/12/2026 : les rôles se déduisent du titre ; « SALAIRES NETS » est le titre ambigu (parle de salaires sans dire « bruts ») : la question des rôles n'est posée que pour lui.
const fichierAmbigu = () => retoucherXml(F.octets, (nom, texte) => (nom === 'xl/sharedStrings.xml' ? texte.replace('SALAIRES BRUTS', 'SALAIRES NETS') : undefined));
const valeurDuFichier = (octets, rang, mois) => lireClasseur(octets).lignes.find((l) => l.ligne === rang).valeurs[mois] ?? null;
async function ligneId(ctx, rang, mois = 1) {
  const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois });
  return e.lignes.find((l) => l.ligne === rang).ligne_id;
}
const caseDe = async (ctx, rang, mois) => (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois })).lignes.find((l) => l.ligne === rang).case;
const rejette = async (promesse, statut, code) => { try { await promesse; } catch (e) { assert.equal(e.statut, statut, `statut ${e.statut} (${e.code})`); if (code) assert.equal(e.code, code); return e; } assert.fail('un refus était attendu'); };

const lignesBalance = { 601000: [601000, 'Achats 1', 3000 * E, 200 * E], 700000: [700000, 'Produit 1', 100 * E, 8000 * E] };
const balanceXlsx = (debut, fin, lignes) => balance({ haut: HAUT(debut, fin), lignes });

export const scenarios = [
  {
    nom: '5.1 voies : chaque action passe par la porte avec la personne vérifiée ; la base note qui et par_ou = ecran',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const id = await ligneId(ctx, R[0]);
      const r = await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: 123400, ancienne_vue: montantDe(1, 2) });
      assert.equal(r.ecrit, true);
      const ex = await ctx.appeler('previsionnel_exporter', {});
      const ch = ex.changements.at(-1);
      assert.equal(ch.cree_par, ADRESSE);
      assert.equal(ch.par_ou, 'ecran');
      assert.equal(ch.nouvelle, 123400);
      assert.equal(ch.ancienne, montantDe(1, 2));
      assert.equal(ch.genre, 'correction');
      assert.equal((await ctx.appeler('previsionnel_lire_historique_case', { ligne_id: id, mois: 2 })).changements[0].qui, ADRESSE);
    },
  },
  {
    nom: '5.2 droits : un compte absent de comptes_previsionnel est refusé avant la base, sur chaque action (lectures comprises)',
    async essai(ctx) {
      const s = ctx.creerService({ previsionnel: [ADRESSE], titulaires: [TITULAIRE] });
      const avant = ctx.ouvertures();
      for (const action of ACTIONS_PREVISIONNEL) await rejette(s.executer({ voie: 'navigateur', email: INTRUS }, { action }), 403, 'previsionnel_droit_refuse');
      assert.equal(ctx.ouvertures(), avant);
    },
  },
  {
    nom: '5.2 droits : liste vide = seul un compte de comptes_jerome_seul passe',
    async essai(ctx) {
      const s = ctx.creerService({ previsionnel: [], titulaires: [TITULAIRE] });
      const avant = ctx.ouvertures();
      await rejette(s.executer({ voie: 'navigateur', email: ADRESSE }, { action: 'previsionnel_lire_etat' }), 403, 'previsionnel_droit_refuse');
      assert.equal(ctx.ouvertures(), avant);
      assert.deepEqual(await s.executer({ voie: 'navigateur', email: TITULAIRE }, { action: 'previsionnel_lire_etat' }), { aucun_fichier: true });
    },
  },
  {
    nom: '5.2 droits : fiche illisible (la liste lève) = refus avant la base',
    async essai(ctx) {
      const panne = async () => { throw new Error('fiche illisible'); };
      const s = ctx.creerService({ previsionnel: panne, titulaires: panne });
      const avant = ctx.ouvertures();
      for (const action of ACTIONS_PREVISIONNEL) await rejette(s.executer({ voie: 'navigateur', email: ADRESSE }, { action }), 403, 'previsionnel_droit_refuse');
      assert.equal(ctx.ouvertures(), avant);
    },
  },
  ...['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'courrier_auto', 'robot_copie'].map((voie) => ({
    nom: `5.2 droits : la voie « ${voie} » est refusée avant la base, sur chaque action`,
    async essai(ctx) {
      const s = ctx.creerService({ previsionnel: [ADRESSE, 'n8n', 'robot'], titulaires: [TITULAIRE] });
      const avant = ctx.ouvertures();
      for (const action of ACTIONS_PREVISIONNEL) await rejette(s.executer({ voie, email: ADRESSE }, { action }), 403, 'voie_refusee');
      assert.equal(ctx.ouvertures(), avant);
    },
  })),
  {
    nom: '5.3 demandes : aucune clé inconnue ; montants, mois, année, identifiants, base64 contrôlés avant la base',
    async essai(ctx) {
      const avant = ctx.ouvertures();
      const U = '11111111-1111-4111-8111-111111111111';
      const mauvaises = [
        ['previsionnel_lire_etat', { annee: 2026, mois: 5, inconnue: 1 }],
        ['previsionnel_lire_etat', { mois: 0 }], ['previsionnel_lire_etat', { mois: 13 }], ['previsionnel_lire_etat', { mois: '3' }], ['previsionnel_lire_etat', { mois: 2.5 }],
        ['previsionnel_lire_etat', { annee: 26 }], ['previsionnel_lire_etat', { annee: 20260 }], ['previsionnel_lire_etat', { annee: '2026' }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: 12.5, ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: '1200', ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: 1e15, ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: MONTANT_MAX + 1, ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: 100, ancienne_vue: 0.5 }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: 100 }],
        ['previsionnel_changer_montant', { ligne_id: 'pas-un-identifiant', mois: 2, montant: 100, ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: NaN, ancienne_vue: null }],
        ['previsionnel_changer_montant', { ligne_id: U, mois: 2, montant: 100, ancienne_vue: null, confirme: 'oui' }],
        ['previsionnel_deposer_fichier', { nom: NOM, contenu: 'pas du base64 !!!' }],
        ['previsionnel_deposer_fichier', { nom: NOM }],
        ['previsionnel_deposer_fichier', { nom: '', contenu: 'QUJD' }],
        ['previsionnel_deposer_fichier', { nom: NOM, contenu: 'QUJD', extra: true }],
        ['previsionnel_deposer_document', { genre: 'facture', nom: NOM, contenu: 'QUJD', annee: 2026, mois: 1 }],
        ['previsionnel_deposer_document', { genre: 'balance', nom: NOM, contenu: 'QUJD', annee: 2026, mois: 14 }],
        ['previsionnel_confirmer_fichier', { changement_id: U, reponse: 'peut-etre' }],
        ['previsionnel_valider_mois', { annee: 2026 }], ['previsionnel_rouvrir_mois', { annee: 99999, mois: 1 }],
        ['previsionnel_repondre_question', { question_id: U }],
        ['previsionnel_lire_historique_case', { ligne_id: U, mois: 'janvier' }],
        ['previsionnel_retirer_document', { document_id: 12 }], ['previsionnel_lire_document', {}], ['previsionnel_choisir_doublon', { document_id: U, x: 1 }],
        ['previsionnel_telecharger_fichier', { annee: 1999 }], ['previsionnel_exporter', { tout: true }],
      ];
      for (const [action, demande] of mauvaises) await rejette(ctx.appeler(action, demande), 400, 'demande_invalide');
      assert.equal(ctx.ouvertures(), avant, 'aucune de ces demandes n\'ouvre la base');
      // Taille : 10 Mo au plus, Excel comme PDF.
      const gros = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
      gros.write('%PDF-1.4');
      await rejette(ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'bulletin.pdf', contenu: b64(gros), annee: 2026, mois: 1 }), 413, 'fichier_trop_gros');
      const grosExcel = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
      grosExcel.write('PK');
      await rejette(ctx.appeler('previsionnel_deposer_fichier', { nom: NOM, contenu: b64(grosExcel) }), 413, 'fichier_trop_gros');
      await rejette(ctx.appeler('previsionnel_deposer_fichier', { nom: NOM, contenu: b64(Buffer.from('ABC')) }), 422, 'pas_un_excel');
      await rejette(ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'x.txt', contenu: b64(Buffer.from('bonjour')), annee: 2026, mois: 1 }), 422, 'type_inconnu');
      assert.equal(ctx.ouvertures(), avant);
    },
  },
  {
    nom: '5.4 téléchargement : le fichier rendu = le dernier fichier déposé + les cases dont la valeur courante diffère, avec le nom du fichier déposé',
    async essai(ctx) {
      const A = F.octets;
      const r1 = await ctx.deposer(A, 'depot-un.xlsx');
      assert.equal(r1.cases_retouchees, 0);
      const ancienne = montantDe(1, 2);
      // Le client retouche une case dans son fichier : il redépose.
      const client = retoucher(A, [{ ligne: R[0], mois: 2, montant: 55500 }]);
      const r2 = await ctx.deposer(client, 'depot-deux.xlsx');
      assert.equal(r2.cases_retouchees, 1);
      let d = await ctx.appeler('previsionnel_telecharger_fichier', {});
      assert.equal(d.nom, 'depot-deux.xlsx');
      assert.equal(valeurDuFichier(Buffer.from(d.contenu, 'base64'), R[0], 2), 55500, 'son chiffre y est');
      // « Revenir à l'ancien » : l'ancien y est.
      const ex = await ctx.appeler('previsionnel_exporter', {});
      const fc = ex.changements.find((c) => c.genre === 'fichier_client');
      assert.equal(fc.nouvelle, 55500);
      assert.equal(fc.ancienne, ancienne);
      await ctx.appeler('previsionnel_confirmer_fichier', { changement_id: fc.id, reponse: 'revenir' });
      d = await ctx.appeler('previsionnel_telecharger_fichier', {});
      assert.equal(valeurDuFichier(Buffer.from(d.contenu, 'base64'), R[0], 2), ancienne, 'l\'ancien y est');
      // Une correction à l'écran après le dépôt y est aussi.
      const id = await ligneId(ctx, R[1]);
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 3, montant: 77700, ancienne_vue: montantDe(2, 3) });
      d = await ctx.appeler('previsionnel_telecharger_fichier', {});
      const sortie = Buffer.from(d.contenu, 'base64');
      assert.equal(valeurDuFichier(sortie, R[1], 3), 77700);
      assert.equal(valeurDuFichier(sortie, R[0], 2), ancienne);
      assert.equal(valeurDuFichier(sortie, R[2], 1), montantDe(3, 1), 'les autres cases ne bougent pas');
    },
  },
  {
    nom: '5.5 dépôt du fichier : un ancien fichier ne s\'écrit pas sans confirmation',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 2 });
      const ancien = ecrireMontants(F.octets, 2, R.map((ligne) => ({ ligne, montant: null })), { ecraser: true }).octets;
      const r = await ctx.deposer(ancien, 'ancien.xlsx');
      assert.equal(r.ancien_fichier, true);
      assert.deepEqual(r.mois, [2]);
      assert.equal((await ctx.appeler('previsionnel_exporter', {})).fichiers.length, 1, 'rien n\'est écrit');
      const r2 = await ctx.deposer(ancien, 'ancien.xlsx', { confirmer_ancien: true });
      assert.equal(r2.ancien_fichier, undefined);
      assert.equal((await ctx.appeler('previsionnel_exporter', {})).fichiers.length, 2);
    },
  },
  {
    nom: '5.5 dépôt du fichier : un fichier identique n\'ajoute rien ; 3 cases retouchées donnent 3 changements fichier_client et « 3 »',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const encore = await ctx.deposer(F.octets);
      assert.equal(encore.deja_depose, true);
      assert.equal((await ctx.appeler('previsionnel_exporter', {})).fichiers.length, 1);
      const client = retoucher(F.octets, [{ ligne: R[0], mois: 1, montant: 1 }, { ligne: R[1], mois: 2, montant: 2 }, { ligne: R[2], mois: 3, montant: 3 }]);
      const r = await ctx.deposer(client);
      assert.equal(r.cases_retouchees, 3);
      const ex = await ctx.appeler('previsionnel_exporter', {});
      assert.equal(ex.changements.filter((c) => c.genre === 'fichier_client').length, 3);
      assert.equal(ex.fichiers.at(-1).cases_changees, 3);
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.recapitulatif.cases_retouchees_en_attente, 3);
    },
  },
  {
    nom: '5.6 journal : le journal du serveur ne contient ni montant, ni nom de personne, ni nom de fichier, ni contenu',
    async essai(ctx) {
      await ctx.deposer(F.octets, 'secret-bilan-2026.xlsx');
      const id = await ligneId(ctx, R[0]);
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: 987654, ancienne_vue: montantDe(1, 2) });
      await ctx.appeler('previsionnel_telecharger_fichier', {});
      await rejette(ctx.appeler('previsionnel_lire_etat', {}, INTRUS), 403);
      await rejette(ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: 1.5, ancienne_vue: null }), 400);
      assert.ok(ctx.journal.length >= 5);
      for (const e of ctx.journal) assert.deepEqual(Object.keys(e).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), [], 'seulement des clés sans donnée');
      const tout = JSON.stringify(ctx.journal);
      for (const interdit of ['secret-bilan', 'personne@', 'intrus', 'exemple.test', '987654', '9876', 'Produit', 'Salarié', 'UEsDB', id]) assert.ok(!tout.includes(interdit), `« ${interdit} » ne doit pas être dans le journal`);
    },
  },
  {
    nom: '5.7 fichiers : rangés sous previsionnel/ seulement ; lire_document refuse un compte non autorisé et rend le fichier à un compte autorisé',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const pdf = Buffer.from(`%PDF-1.4\n${'x'.repeat(200)}\n%%EOF`);
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'bulletin-1.pdf', contenu: b64(pdf), annee: 2026, mois: 1 });
      assert.equal(d.ecrit, true);
      assert.equal(d.lecture, 'illisible', 'PR 10 : un PDF dont le code ne lit rien est gardé, avec « Lecture impossible »');
      assert.ok(ctx.stockage.cles().length >= 2 && ctx.stockage.cles().every((c) => c.startsWith('previsionnel/')), ctx.stockage.cles().join(','));
      const s = ctx.creerService({ previsionnel: [ADRESSE], titulaires: [] });
      const avant = ctx.ouvertures();
      await rejette(s.executer({ voie: 'navigateur', email: INTRUS }, { action: 'previsionnel_lire_document', document_id: d.document_id }), 403, 'previsionnel_droit_refuse');
      assert.equal(ctx.ouvertures(), avant);
      const lu = await ctx.appeler('previsionnel_lire_document', { document_id: d.document_id });
      assert.equal(lu.mime, 'application/pdf');
      assert.deepEqual(Buffer.from(lu.contenu, 'base64'), pdf);
      assert.equal(lu.nom, 'bulletin-1.pdf');
    },
  },
  {
    nom: '5.8 balance Excel : les cases des lignes reliées sont remplies (valeurs lues, lecteur code) ; balance du mois précédent absente : « – » avec le motif',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const janvier = balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance));
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: b64(janvier), annee: 2026, mois: 1 });
      assert.equal(d.lecture, 'lue');
      assert.ok(d.cases_remplies >= 2);
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const remplies = e.lignes.filter((l) => l.case.valeur !== null && l.case.origine === 'document');
      assert.ok(remplies.length >= 2, 'des cases sont remplies par la balance');
      for (const l of remplies) assert.ok(Number.isSafeInteger(l.case.valeur));
      const ex = await ctx.appeler('previsionnel_exporter', {});
      assert.ok(ex.valeurs_lues.length >= 2);
      assert.ok(ex.valeurs_lues.every((v) => v.lecteur === 'code'));
      // Mai sans balance d'avril : pas de calcul, motif écrit, la ligne reste là avec « – » et son motif.
      const mars = balanceXlsx('01/05/2026', '31/05/2026', Object.values(lignesBalance));
      const d2 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-mai.xlsx', contenu: b64(mars), annee: 2026, mois: 5 });
      assert.equal(d2.lecture, 'sans_calcul');
      assert.equal(d2.motif, MOTIF_PRECEDENTE_ABSENTE);
      const e3 = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 5 });
      assert.equal(e3.lignes.length, e.lignes.length, 'aucune ligne ne disparaît');
      const produit = e3.lignes.find((l) => l.compte === '700000');
      assert.equal(produit.case.manque.motif, MOTIF_PRECEDENTE_ABSENTE);
    },
  },
  {
    nom: '5.8 balance : un PDF de mars (pas lu) ne remplace pas la balance Excel ; avril = avril cumulé moins mars cumulé',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const mars = balanceXlsx('01/01/2026', '31/03/2026', [[700000, 'Produit 1', 100 * E, 8000 * E]]);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-mars.xlsx', contenu: b64(mars), annee: 2026, mois: 3 });
      const pdf = Buffer.from(`%PDF-1.4\n${'x'.repeat(200)}\n%%EOF`);
      const p = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-mars.pdf', contenu: b64(pdf), annee: 2026, mois: 3 });
      assert.equal(p.lecture, 'illisible');   // PR 11 : un « PDF » sans texte lisible est gardé, pas lu ; la saisie à la main reste
      assert.match(p.motif, /^Lecture impossible/);
      const fevrier = balanceXlsx('01/01/2026', '30/04/2026', [[700000, 'Produit 1', 150 * E, 9000 * E]]);
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-avril.xlsx', contenu: b64(fevrier), annee: 2026, mois: 4 });
      assert.equal(d.lecture, 'lue');
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 4 });
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, (9000 - 150 - (8000 - 100)) * E);
      // Retirer la balance de mars : avril n'a plus de mois précédent, « – » et son motif.
      const ex = await ctx.appeler('previsionnel_exporter', {});
      const jan = ex.documents.find((x) => x.nom === 'balance-mars.xlsx');
      await ctx.appeler('previsionnel_retirer_document', { document_id: jan.id });
      const e2 = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 4 });
      assert.equal(e2.lignes.find((l) => l.compte === '700000').case.valeur, null);
    },
  },
  {
    nom: '5.10 écritures : une saisie à la main est gardée contre un nouveau document ; « revenir à la valeur lue » rétablit ; l\'ancienne valeur est relue sous verrou',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const id = await ligneId(ctx, R[0]);
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 4, montant: 424200, ancienne_vue: null });
      assert.equal((await caseDe(ctx, R[0], 4)).valeur, 424200);
      assert.equal((await caseDe(ctx, R[0], 4)).origine, 'main');
      const r = await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 4, montant: 500000, ancienne_vue: 111 });
      assert.ok(r.avertissements.includes('valeur_changee_entre_temps'));
      const h = await ctx.appeler('previsionnel_lire_historique_case', { ligne_id: id, mois: 4 });
      assert.equal(h.changements.length, 2);
      assert.equal(h.changements[0].ancienne, 424200, 'l\'ancienne valeur vient de la base, pas de la demande');
      const v = await ctx.appeler('previsionnel_revenir_valeur_lue', { ligne_id: id, mois: 4 });
      assert.equal(v.ecrit, true);
    },
  },
  {
    nom: '5.10 mois validé : changer un montant demande une confirmation ; rouvrir le mois ; valider prévient s\'il reste des questions',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const id = await ligneId(ctx, R[0]);
      const v = await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 3 });
      assert.ok(Array.isArray(v.avertissements));
      const sans = await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 3, montant: 7700, ancienne_vue: null });
      assert.equal(sans.ecrit, false);
      assert.equal(sans.confirmation_requise, true);
      assert.equal((await caseDe(ctx, R[0], 3)).valeur, montantDe(1, 3), 'rien n\'est écrit');
      const avec = await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 3, montant: 7700, ancienne_vue: montantDe(1, 3), confirme: true });
      assert.equal(avec.ecrit, true);
      assert.ok(avec.avertissements.includes('mois_valide'));
      const r = await ctx.appeler('previsionnel_rouvrir_mois', { annee: 2026, mois: 3 });
      assert.ok(Array.isArray(r.avertissements));
    },
  },
  {
    nom: '5.11 simultanéité : deux écritures sur la même case se suivent, la seconde voit la valeur de la première (preuve réelle : outils/base/tester-previsionnel-porte.mjs ; le faux PostgreSQL en mémoire ne prouve rien ici)',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const id = await ligneId(ctx, R[0]);
      const base = montantDe(1, 3);
      const [a, b] = await Promise.all([
        ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 3, montant: 11100, ancienne_vue: base }),
        ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 3, montant: 22200, ancienne_vue: base }),
      ]);
      const tout = [a, b];
      assert.equal(tout.filter((r) => r.avertissements.includes('valeur_changee_entre_temps')).length, 1, 'exactement une des deux voit un changement entre temps');
      const h = await ctx.appeler('previsionnel_lire_historique_case', { ligne_id: id, mois: 3 });
      assert.equal(h.changements.length, 2);
      assert.equal(h.changements[0].ancienne, h.changements[1].nouvelle, 'la seconde part de la valeur de la première');
    },
  },
  {
    nom: '5.10 dépôts successifs : le premier ne crée aucun changement ; le second, avec 2 cases retouchées, en crée 2 avec la bonne ancienne valeur',
    async essai(ctx) {
      const r1 = await ctx.deposer(F.octets);
      assert.equal(r1.premier_depot, true);
      assert.equal(r1.cases_retouchees, 0);
      assert.equal((await ctx.appeler('previsionnel_exporter', {})).changements.length, 0);
      const r2 = await ctx.deposer(retoucher(F.octets, [{ ligne: R[0], mois: 1, montant: 5 }, { ligne: R[1], mois: 2, montant: 6 }]));
      assert.equal(r2.cases_retouchees, 2);
      const ch = (await ctx.appeler('previsionnel_exporter', {})).changements;
      assert.deepEqual(ch.map((c) => [c.ancienne, c.nouvelle]).sort(), [[montantDe(1, 1), 5], [montantDe(2, 2), 6]].sort());
    },
  },
  {
    nom: '5.12 centimes : les montants rendus sont des entiers en centimes ; un décimal ou un texte est refusé',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const id = await ligneId(ctx, R[0]);
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      for (const l of e.lignes) if (l.case.valeur !== null) assert.ok(Number.isSafeInteger(l.case.valeur));
      await rejette(ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: 12.34, ancienne_vue: null }), 400, 'demande_invalide');
      await rejette(ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: '1234', ancienne_vue: null }), 400, 'demande_invalide');
      const r = await ctx.appeler('previsionnel_changer_montant', { ligne_id: id, mois: 2, montant: 1234, ancienne_vue: montantDe(1, 2) });
      assert.ok(Number.isSafeInteger(r.ancienne) && Number.isSafeInteger(r.nouvelle));
    },
  },
  {
    nom: '7.3 corrections du mois : lire_etat rend les changements du mois (qui, quand, par où), le plus récent d\'abord, et le genre du document de la valeur lue',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance))), annee: 2026, mois: 1 });
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const produit = e.lignes.find((l) => l.compte === '700000');
      assert.equal(produit.case.valeur_lue_genre, 'balance');
      assert.deepEqual(e.corrections, []);
      const salarie = e.lignes.find((l) => l.ligne === R[2]);
      assert.equal(salarie.case.valeur_lue_genre, null, 'rien n\'a été lu pour cette case');
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 1, montant: produit.case.valeur_lue + 5000, ancienne_vue: produit.case.valeur });
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: salarie.ligne_id, mois: 1, montant: 123400, ancienne_vue: salarie.case.valeur });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.corrections.length, 2);
      assert.equal(e.corrections[0].ligne_id, salarie.ligne_id, 'le plus récent d\'abord');
      assert.equal(e.corrections[0].nouvelle, 123400);
      assert.equal(e.corrections[1].nouvelle, produit.case.valeur_lue + 5000);
      for (const c of e.corrections) { assert.equal(c.qui, ADRESSE); assert.equal(c.par_ou, 'ecran'); assert.ok(c.quand); assert.ok(Number.isSafeInteger(c.nouvelle)); }
      assert.deepEqual((await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 })).corrections, [], 'un autre mois : aucune correction');
      await ctx.appeler('previsionnel_revenir_valeur_lue', { ligne_id: produit.ligne_id, mois: 1 });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.corrections.length, 3);
      assert.equal(e.corrections[0].genre, 'retour_valeur_lue');
      assert.equal(e.corrections[0].nouvelle, produit.case.valeur_lue);
    },
  },
  // ------------------------------------------------------------------ PR 8 : les documents du mois
  {
    nom: '8.4 doublon : deux balances de la même période, la seconde est écartée (« Lequel garder ? » avec les totaux), « Garder celui-ci » met l\'autre de côté sans le détruire ; un fichier identique fait doublon aussi',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const j1 = balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance));
      const j2 = balanceXlsx('01/01/2026', '31/01/2026', [[601000, 'Achats 1', 4000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 9000 * E]]);
      const d1 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-a.xlsx', contenu: b64(j1), annee: 2026, mois: 1 });
      const d2 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-b.xlsx', contenu: b64(j2), annee: 2026, mois: 1 });
      assert.equal(d1.etat, 'actif');
      assert.equal(d2.etat, 'ecarte_doublon');
      assert.ok(d2.avertissements.includes('doublon_balance'));
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const paire = e.documents.filter((d) => d.doublon);
      assert.equal(paire.length, 2);
      assert.deepEqual(paire.map((d) => d.resume), [{ charges: 2800 * E, produits: 7900 * E }, { charges: 3800 * E, produits: 8900 * E }]);
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, 7900 * E, 'tant qu\'on n\'a pas choisi, la première balance sert');
      await ctx.appeler('previsionnel_choisir_doublon', { document_id: d2.document_id });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.documents.find((d) => d.id === d2.document_id).etat, 'actif');
      const ancienne = e.documents.find((d) => d.id === d1.document_id);
      assert.equal(ancienne.etat, 'retire', 'l\'autre est mis de côté');
      assert.ok(e.documents.every((d) => !d.doublon));
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, 8900 * E);
      const ex = await ctx.appeler('previsionnel_exporter', {});
      assert.equal(ex.documents.find((d) => d.id === d1.document_id).etat, 'retire');
      assert.ok(ctx.stockage.cles().some((c) => c.endsWith('.xlsx') && c.includes('/documents/')), 'les fichiers sont gardés');
      // Garder celui qui est déjà utilisé : l'autre est mis de côté aussi.
      const d3 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-c.xlsx', contenu: b64(j1), annee: 2026, mois: 1 });
      assert.equal(d3.etat, 'ecarte_doublon');
      await ctx.appeler('previsionnel_choisir_doublon', { document_id: d2.document_id });
      assert.equal((await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).documents.find((d) => d.id === d3.document_id).etat, 'retire');
      // Un document sans concurrent n'est pas un doublon.
      await rejette(ctx.appeler('previsionnel_choisir_doublon', { document_id: d2.document_id }), 409, 'pas_un_doublon');
      // Le même fichier, redéposé : doublon aussi.
      const d4 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'copie.xlsx', contenu: b64(j2), annee: 2026, mois: 1 });
      assert.equal(d4.etat, 'ecarte_doublon');
      assert.ok(d4.avertissements.includes('doublon_ecarte'));
    },
  },
  {
    nom: '8.5 un fichier déjà déposé pour un mois, redéposé pour un autre mois : « autre mois » (jamais « doublon »), sans soldes écrits',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const jan = balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance));
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier.xlsx', contenu: b64(jan), annee: 2026, mois: 1 });
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier-bis.xlsx', contenu: b64(jan), annee: 2026, mois: 5 });
      assert.equal(d.etat, 'autre_mois');
      assert.equal(d.lecture, 'gardee');
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 5 });
      assert.equal(e.documents.find((x) => x.id === d.document_id).doublon, false);
      assert.equal(e.documents.find((x) => x.id === d.document_id).lue, false, 'aucun solde écrit');
    },
  },
  {
    nom: '8.9 mois validé : déposer, retirer ou « garder celui-ci » une balance demande une confirmation côté serveur, AVANT toute écriture (le mois de la balance ET le suivant)',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const jan = balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance));
      const jan2 = balanceXlsx('01/01/2026', '31/01/2026', [[700000, 'Produit 1', 100 * E, 9000 * E]]);
      const nbFichiers = () => ctx.stockage.cles().filter((c) => c.includes('/documents/')).length;
      const docs = async () => (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).documents;
      // Le mois SUIVANT est validé : déposer la balance de janvier recalculerait février.
      await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 2 });
      let r = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier.xlsx', contenu: b64(jan), annee: 2026, mois: 1 });
      assert.deepEqual({ ecrit: r.ecrit, confirmation_requise: r.confirmation_requise, mois: r.mois, avertissements: r.avertissements }, { ecrit: false, confirmation_requise: true, mois: [2], avertissements: ['mois_valide'] });
      assert.equal((await docs()).length, 0, 'rien n\'est écrit');
      assert.equal(nbFichiers(), 0, 'le fichier n\'est pas rangé');
      r = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier.xlsx', contenu: b64(jan), annee: 2026, mois: 1, confirme: true });
      assert.equal(r.ecrit, true);
      const d1 = r.document_id;
      // Retirer : même garde.
      r = await ctx.appeler('previsionnel_retirer_document', { document_id: d1 });
      assert.equal(r.confirmation_requise, true); assert.deepEqual(r.mois, [2]);
      assert.equal((await docs()).find((d) => d.id === d1).etat, 'actif', 'rien n\'a changé');
      // « Garder celui-ci » : une seconde balance (confirmée), puis le choix sans confirmation.
      const d2 = (await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier-b.xlsx', contenu: b64(jan2), annee: 2026, mois: 1, confirme: true })).document_id;
      r = await ctx.appeler('previsionnel_choisir_doublon', { document_id: d2 });
      assert.equal(r.confirmation_requise, true);
      assert.equal((await docs()).find((d) => d.id === d2).etat, 'ecarte_doublon');
      r = await ctx.appeler('previsionnel_choisir_doublon', { document_id: d2, confirme: true });
      assert.equal(r.ecrit, true);
      assert.equal((await docs()).find((d) => d.id === d1).etat, 'retire');
      // Le mois de la balance lui-même est validé : même garde, et la balance du mois d'avant déposée depuis le mois d'après aussi.
      await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
      r = await ctx.appeler('previsionnel_retirer_document', { document_id: d2 });
      assert.deepEqual(r.mois, [1, 2]);
      await rejette(ctx.appeler('previsionnel_retirer_document', { document_id: d2, confirme: 'oui' }), 400, 'demande_invalide');
      const dec = balanceXlsx('01/01/2026', '31/01/2026', [[601000, 'Achats 1', 10 * E, 0]]);
      const nb = nbFichiers();
      r = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier-c.xlsx', contenu: b64(dec), annee: 2026, mois: 2 });
      assert.equal(r.confirmation_requise, true, 'janvier se range avec janvier (validé), même déposée depuis février');
      assert.equal(nbFichiers(), nb);
    },
  },
  {
    nom: '8.4 doublon : retirer la balance utilisée donne sa place à celle qui était écartée',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const j2 = balanceXlsx('01/01/2026', '31/01/2026', [[700000, 'Produit 1', 100 * E, 9000 * E]]);
      const d1 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'a.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance))), annee: 2026, mois: 1 });
      const d2 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'b.xlsx', contenu: b64(j2), annee: 2026, mois: 1 });
      await ctx.appeler('previsionnel_retirer_document', { document_id: d1.document_id });
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.documents.find((d) => d.id === d2.document_id).etat, 'actif');
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, 8900 * E);
    },
  },
  {
    nom: '8.5 mauvais mois : une balance d\'un autre mois est gardée mais pas utilisée, avec le mois de sa période ; celle du mois d\'avant se range avec son mois',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const mars = balanceXlsx('01/01/2026', '31/03/2026', Object.values(lignesBalance));
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-mars.xlsx', contenu: b64(mars), annee: 2026, mois: 5 });
      assert.equal(d.etat, 'autre_mois');
      assert.equal(d.lecture, 'gardee');
      assert.ok(d.avertissements.includes('autre_mois'));
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 5 });
      const doc = e.documents.find((x) => x.id === d.document_id);
      assert.equal(doc.etat, 'autre_mois');
      assert.deepEqual(d.mois_reel, { annee: 2026, mois: 3 }, 'le dépôt dit le mois réel');
      assert.equal('mois_reel' in doc, false, 'lire_etat ne relit pas le classeur à chaque fois');
      assert.deepEqual(await ctx.appeler('previsionnel_lire_mois_document', { document_id: d.document_id }), { mois_reel: { annee: 2026, mois: 3 } }, 'la fenêtre le lit à la demande');
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, null, 'elle n\'est pas utilisée');
      // Déposée depuis mai, la balance d'avril se range avec avril (elle sert au calcul de mai).
      const avril = balanceXlsx('01/01/2026', '30/04/2026', Object.values(lignesBalance));
      const a = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-avril.xlsx', contenu: b64(avril), annee: 2026, mois: 5 });
      assert.equal(a.mois_range, 4);
      assert.equal(a.etat, 'actif');
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 5 });
      const rangee = e.documents.find((x) => x.id === a.document_id);
      assert.equal(rangee.mois, 4);
      assert.equal(rangee.genre, 'balance');
    },
  },
  {
    nom: '8.2 retirer : les cases venues du document redeviennent « à saisir » avec leur motif, une correction à la main reste (8.3), le fichier est gardé',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-mars.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/03/2026', Object.values(lignesBalance))), annee: 2026, mois: 3 });
      const d = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-avril.xlsx', contenu: b64(balanceXlsx('01/01/2026', '30/04/2026', [[601000, 'Achats 1', 3400 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E]])), annee: 2026, mois: 4 });
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 4 });
      const produit = e.lignes.find((l) => l.compte === '700000'), achats = e.lignes.find((l) => l.compte === '601000');
      assert.equal(produit.case.document_id, d.document_id);
      assert.equal(achats.case.document_id, d.document_id);
      assert.ok(achats.case.valeur !== null && produit.case.valeur !== null);
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 4, montant: 1234 * E, ancienne_vue: produit.case.valeur });
      const nb = e.lignes.length;
      const r = await ctx.appeler('previsionnel_retirer_document', { document_id: d.document_id });
      assert.ok(Array.isArray(r.avertissements));
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 4 });
      const achats2 = e.lignes.find((l) => l.compte === '601000').case;
      assert.equal(achats2.valeur, null);
      assert.equal(achats2.manque.motif, 'Balance de ce mois pas encore déposée.');
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, 1234 * E, 'la correction reste');
      assert.equal(e.lignes.length, nb, 'aucune ligne ne disparaît');
      const retire = e.documents.find((x) => x.id === d.document_id);
      assert.equal(retire.etat, 'retire');
      assert.ok(retire.retire_le);
      assert.ok(ctx.stockage.cles().some((c) => c.endsWith('.xlsx') && c.includes('/documents/')), 'le fichier est gardé de côté');
    },
  },
  {
    nom: '8.6 origine : le document d\'où vient une case et le calcul « cumul fin du mois moins cumul fin du mois d\'avant » ; saisie à la main et case sans valeur se disent',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const jan = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance))), annee: 2026, mois: 1 });
      const fev = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-fevrier.xlsx', contenu: b64(balanceXlsx('01/01/2026', '28/02/2026', [[601000, 'Achats 1', 3400 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E]])), annee: 2026, mois: 2 });
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 });
      const produit = e.lignes.find((l) => l.compte === '700000');
      const o = await ctx.appeler('previsionnel_lire_origine_case', { ligne_id: produit.ligne_id, mois: 2 });
      assert.equal(o.source, 'document');
      assert.equal(o.document.id, fev.document_id);
      assert.equal(o.precedent.id, jan.document_id);
      assert.equal(o.document.format, 'xlsx');
      assert.deepEqual(o.calcul, { comptes: [{ compte: '700000', cumul: 8850 * E, cumul_precedent: 7900 * E }], total_cumul: 8850 * E, total_precedent: 7900 * E });
      assert.equal(o.valeur, 950 * E);
      assert.equal(o.corrigee, false);
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 2, montant: 960 * E, ancienne_vue: produit.case.valeur });
      const c = await ctx.appeler('previsionnel_lire_origine_case', { ligne_id: produit.ligne_id, mois: 2 });
      assert.equal(c.corrigee, true);
      assert.equal(c.valeur, 960 * E);
      assert.equal(c.valeur_lue, 950 * E);
      // Un salarié sans bulletin lu : saisi à la main, puis rien.
      const salarie = e.lignes.find((l) => l.ligne === R[2]);
      assert.equal((await ctx.appeler('previsionnel_lire_origine_case', { ligne_id: salarie.ligne_id, mois: 2 })).source, 'aucune');
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: salarie.ligne_id, mois: 2, montant: 123400, ancienne_vue: salarie.case.valeur });
      const m = await ctx.appeler('previsionnel_lire_origine_case', { ligne_id: salarie.ligne_id, mois: 2 });
      assert.equal(m.source, 'main');
      assert.equal(m.document, null);
      await rejette(ctx.appeler('previsionnel_lire_origine_case', { ligne_id: '11111111-1111-4111-8111-111111111111', mois: 2 }), 404, 'ligne_introuvable');
      await rejette(ctx.appeler('previsionnel_lire_origine_case', { ligne_id: produit.ligne_id, mois: 'x' }), 400, 'demande_invalide');
      await rejette(ctx.appeler('previsionnel_lire_origine_case', { ligne_id: produit.ligne_id, mois: 2 }, INTRUS), 403, 'previsionnel_droit_refuse');
    },
  },
  {
    nom: '8.8 redépôt : un autre chiffre sur une case corrigée à la main pose la question « garder la correction ou prendre le nouveau chiffre ? » ; sans réponse la correction reste ; chaque réponse est écrite',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const j1 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'a.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance))), annee: 2026, mois: 1 });
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const produit = e.lignes.find((l) => l.compte === '700000');
      await ctx.appeler('previsionnel_changer_montant', { ligne_id: produit.ligne_id, mois: 1, montant: 8100 * E, ancienne_vue: produit.case.valeur });
      const j2 = await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'b.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', [[700000, 'Produit 1', 100 * E, 9000 * E]])), annee: 2026, mois: 1 });
      await ctx.appeler('previsionnel_choisir_doublon', { document_id: j2.document_id });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const q = e.questions.find((x) => x.genre === 'correction_ou_nouveau_chiffre');
      assert.ok(q, 'la question est posée');
      assert.equal(q.ligne_id, produit.ligne_id);
      const c = e.lignes.find((l) => l.compte === '700000').case;
      assert.equal(c.valeur, 8100 * E, 'sans réponse, la correction reste');
      assert.equal(c.valeur_lue, 8900 * E, 'le nouveau chiffre est celui du nouveau document');
      assert.equal(j1.etat, 'actif');
      await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { choix: 'nouveau_chiffre' } });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.lignes.find((l) => l.compte === '700000').case.valeur, 8900 * E);
    },
  },
  {
    nom: '8.1 documents du mois : lire_etat rend les documents de ce mois et la balance du mois d\'avant, avec leur format ; aucun document : liste vide (jamais une absence)',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 });
      assert.deepEqual(e.documents, []);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: b64(balanceXlsx('01/01/2026', '31/01/2026', Object.values(lignesBalance))), annee: 2026, mois: 1 });
      await ctx.appeler('previsionnel_deposer_document', { genre: 'bulletin', nom: 'bulletin-1.pdf', contenu: b64(Buffer.from(`%PDF-1.4\n${'x'.repeat(200)}\n%%EOF`)), annee: 2026, mois: 2 });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 });
      assert.deepEqual(e.documents.map((d) => [d.nom, d.genre, d.format, d.mois, d.etat]), [['balance-janvier.xlsx', 'balance', 'xlsx', 1, 'actif'], ['bulletin-1.pdf', 'bulletin', 'pdf', 2, 'actif']]);
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.deepEqual(e.documents.map((d) => d.nom), ['balance-janvier.xlsx'], 'un bulletin de février n\'est pas un document de janvier');
    },
  },

  // ------------------------------------------------------------------ PR 9 : les questions (critères 9.1, 9.4 à 9.8 ; 9.2, 9.3 et 9.9 attendent la PR 10 des bulletins)
  {
    nom: '9.8 rôles déduits des titres : tous les titres du tableau sont clairs, aucune question, les rôles sont posés tout seuls',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.filter((x) => x.type === 'roles').length, 0, 'aucune question « rôles » quand les titres sont clairs');
      const r = Object.fromEntries((await ctx.appeler('previsionnel_exporter', {})).rubriques.map((x) => [x.titre, x.role]));
      assert.deepEqual([r['SALAIRES BRUTS'], r['CHARGES SOCIALES'], r['FRAIS GÉNÉRAUX'], r['PRODUITS'], r['IMPÔTS ET TAXES']], ['salaires_bruts', 'charges_salaires', 'administratif', 'autre', 'autre']);
    },
  },
  {
    nom: '9.8 rôles : un titre ambigu pose la question des rôles une fois au premier fichier ; la réponse est gardée, jamais redemandée',
    async essai(ctx) {
      await ctx.deposer(fichierAmbigu());
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const q = e.questions.find((x) => x.type === 'roles');
      assert.ok(q, 'une question « rôles » est posée pour le titre ambigu');
      assert.equal(e.questions.filter((x) => x.type === 'roles').length, 1);
      assert.equal(e.roles_rubriques.find((r) => r.titre === 'SALAIRES NETS').role, 'autre', 'le titre ambigu n\'a pas de rôle avant la réponse');
      assert.equal(e.roles_rubriques.find((r) => r.titre === 'CHARGES SOCIALES').role, 'charges_salaires', 'les titres clairs sont déjà déduits');
      await rejette(ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { roles: { [e.roles_rubriques[0].cle]: 'chef' } } }), 400, 'reponse_invalide');
      await rejette(ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { roles: { inconnue: 'autre' } } }), 400, 'reponse_invalide');
      const cle = e.roles_rubriques.find((r) => r.titre === 'SALAIRES NETS').cle;
      await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { roles: { [cle]: 'salaires_bruts' } } });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.filter((x) => x.type === 'roles').length, 0);
      const roles = async () => Object.fromEntries((await ctx.appeler('previsionnel_exporter', {})).rubriques.map((r) => [r.titre, r.role]));
      assert.equal((await roles())['SALAIRES NETS'], 'salaires_bruts');
      const qb = (await ctx.appeler('previsionnel_exporter', {})).questions.find((x) => x.objet.startsWith('roles:'));
      assert.equal(qb.repondu_par, ADRESSE, 'qui a répondu');
      assert.equal(qb.par_ou, 'ecran');
      await ctx.deposer(retoucher(fichierAmbigu(), [{ ligne: R[0], mois: 2, montant: 111100 }]), 'autre-version.xlsx');
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.filter((x) => x.type === 'roles').length, 0, 'jamais redemandée');
      assert.equal((await roles())['SALAIRES NETS'], 'salaires_bruts');
    },
  },
  {
    nom: '9.4 compte : un compte sans ligne pose une question ; une fois rangé il l\'est tout seul ensuite ; un mois validé demande la confirmation avant la moindre écriture',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const jan = balanceXlsx('01/01/2026', '31/01/2026', [...Object.values(lignesBalance), [655000, 'Divers 1', 500 * E, 0]]);
      const fev = balanceXlsx('01/01/2026', '28/02/2026', [[601000, 'Achats 1', 3500 * E, 200 * E], [700000, 'Produit 1', 150 * E, 9000 * E], [655000, 'Divers 1', 700 * E, 0]]);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier.xlsx', contenu: b64(jan), annee: 2026, mois: 1 });
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const q = e.questions.find((x) => x.type === 'compte');
      assert.ok(q); assert.equal(q.objet, '655000');
      assert.deepEqual(e.non_range, { comptes: 1, montant: 500 * E }, 'le montant non rangé est rendu');
      const cible = e.lignes.find((l) => l.libelle === 'Frais 1');
      // Mois validé : confirmation côté serveur, rien n'est écrit.
      await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
      const avant = await ctx.appeler('previsionnel_exporter', {});
      let r = await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_id: cible.ligne_id } });
      assert.deepEqual({ ecrit: r.ecrit, confirmation_requise: r.confirmation_requise, mois: r.mois, avertissements: r.avertissements }, { ecrit: false, confirmation_requise: true, mois: [1], avertissements: ['mois_valide'] }, 'les mois validés touchés, pas le mois affiché');
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.some((x) => x.id === q.id), true, 'la question reste ouverte');
      assert.equal(e.lignes.find((l) => l.libelle === 'Frais 1').case.valeur === 500 * E, false, 'rien n\'est écrit dans la case de « Frais 1 »');
      assert.deepEqual(e.non_range, { comptes: 1, montant: 500 * E }, 'le montant non rangé n\'a pas bougé');
      const apres = await ctx.appeler('previsionnel_exporter', {});
      assert.equal(apres.changements.length, avant.changements.length, 'aucun changement de montant dans le journal');
      assert.equal(apres.correspondances.length, avant.correspondances.length, 'aucune correspondance ajoutée');
      // Une ligne calculée ne se choisit pas.
      const calculee = e.lignes.find((l) => l.calculee && l.ligne_id);
      if (calculee) await rejette(ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_id: calculee.ligne_id }, confirme: true }), 400, 'reponse_invalide');
      await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { ligne_id: cible.ligne_id }, confirme: true });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.some((x) => x.type === 'compte'), false);
      assert.equal(e.lignes.find((l) => l.libelle === 'Frais 1').case.valeur, 500 * E, 'le compte est rangé sur la ligne choisie');
      assert.deepEqual(e.non_range, { comptes: 0, montant: 0 });
      // Le mois suivant : rangé tout seul, aucune nouvelle question.
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'fevrier.xlsx', contenu: b64(fev), annee: 2026, mois: 2 });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 });
      assert.equal(e.questions.some((x) => x.type === 'compte'), false, 'plus de question');
      assert.equal(e.lignes.find((l) => l.libelle === 'Frais 1').case.valeur, 200 * E, 'février : 700 € moins 500 € de janvier, sur la même ligne');
      // L'année suivante : au premier fichier de 2027, la correspondance est recopiée vers la ligne de même rubrique et même libellé.
      await ctx.deposer(fichier2027(), 'prevision-2027.xlsx');
      const l27 = (await ctx.appeler('previsionnel_lire_etat', { annee: 2027, mois: 1 })).lignes.find((l) => l.libelle === 'Frais 1').ligne_id;
      const c27 = (await ctx.appeler('previsionnel_exporter', {})).correspondances.filter((c) => c.cle === '655000' && c.annee_debut === 2027 && !c.archive_le);
      assert.deepEqual(c27.map((c) => c.ligne_id), [l27], 'le compte est rangé tout seul en 2027');
    },
  },
  {
    nom: '9.5 rubrique : une rubrique renommée dans le fichier ne pose qu\'une seule question, et la réponse la règle',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const renomme = retoucher_xml(F.octets, 'PRODUITS', 'PRODUITS ET VENTES');
      await ctx.deposer(renomme, 'renomme.xlsx');
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const montants = (x) => x.lignes.map((l) => [l.libelle, l.case.valeur]);
      const avantMontants = montants(e);
      const nbChangements = (await ctx.appeler('previsionnel_exporter', {})).changements.length;
      const qs = e.questions.filter((x) => x.type === 'rubrique-renommee');
      assert.equal(qs.length, 1, 'une seule question');
      await ctx.deposer(renomme, 'renomme-bis.xlsx');
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.filter((x) => x.type === 'rubrique-renommee').length, 1, 'redéposé : toujours une seule');
      await rejette(ctx.appeler('previsionnel_repondre_question', { question_id: qs[0].id, reponse: 'peut-etre' }), 400, 'reponse_invalide');
      await ctx.appeler('previsionnel_repondre_question', { question_id: qs[0].id, reponse: 'oui' });
      e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.equal(e.questions.filter((x) => x.type === 'rubrique-renommee').length, 0, 'plus de question');
      assert.deepEqual(montants(e), avantMontants, 'la réponse n\'écrit aucun montant');
      assert.equal((await ctx.appeler('previsionnel_exporter', {})).changements.length, nbChangements, 'aucun changement de montant dans le journal');
    },
  },
  {
    nom: '9.6 hors total : une ligne ajoutée sous un total que la somme oublie est signalée, avec son nom',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      assert.deepEqual((await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).hors_total, [], 'un fichier sain : aucun avertissement');
      const oublie = fabriquerClasseur({ ligneHorsSomme: 'ACHATS ET SOUS-TRAITANCE' });
      await ctx.deposer(oublie.octets, 'hors-somme.xlsx');
      const h = (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).hors_total;
      assert.equal(h.length, 1);
      assert.equal(h[0].libelle, 'Achat 14');
      assert.match(h[0].message, /Achat 14/);
      assert.match(h[0].message, /n'est pas dans sa somme/);
    },
  },
  {
    nom: '9.7 valider quand même : valider reste possible avec des questions ouvertes, et dit le montant non rangé',
    async essai(ctx) {
      await ctx.deposer(F.octets);
      const jan = balanceXlsx('01/01/2026', '31/01/2026', [...Object.values(lignesBalance), [655000, 'Divers 1', 500 * E, 0], [656000, 'Divers 2', 0, 300 * E]]);
      await ctx.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'janvier.xlsx', contenu: b64(jan), annee: 2026, mois: 1 });
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      assert.ok(e.questions.length >= 2);
      assert.deepEqual(e.non_range, { comptes: 2, montant: 800 * E }, 'les deux montants non rangés, en valeur absolue');
      const r = await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
      assert.equal(r.comptes_non_ranges, 2);
      assert.equal(r.montant_non_range, 800 * E);
      assert.ok(r.avertissements.includes('montant_non_range'));
      assert.equal((await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).mois_etat.etat, 'valide');
    },
  },
  {
    nom: '9.8 deux années : la question des rôles d\'une année se répond sur son année ; une 2e année reprend les rôles de la 1re (titre non ambigu) sans reposer la question',
    async essai(ctx) {
      await ctx.deposer(fichierAmbigu());
      await ctx.deposer(fichier2027('2027', fichierAmbigu()), 'prevision-2027.xlsx');   // 2026 n'a pas encore de réponse : tout est « autre », hérité tel quel
      let e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const q = e.questions.find((x) => x.type === 'roles');
      assert.equal(q.annee, 2026);
      assert.equal(e.roles_rubriques.length, 7, 'les rubriques de l\'année de la question');
      const e27 = await ctx.appeler('previsionnel_lire_etat', { annee: 2027, mois: 1 });
      assert.deepEqual(e27.roles_rubriques, [], 'la question de 2026 ne se montre pas sur 2027');
      const cle = e.roles_rubriques.find((r) => r.titre === 'SALAIRES NETS').cle;
      await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse: { roles: { [cle]: 'salaires_bruts' } } });   // ne fait pas 400 avec une 2e année présente
      const rolesDe = async (an) => Object.fromEntries((await ctx.appeler('previsionnel_exporter', {})).rubriques.filter((r) => r.annee === an).map((r) => [r.titre, r.role]));
      assert.equal((await rolesDe(2026))['SALAIRES NETS'], 'salaires_bruts');
      // Une 3e année : le titre est repris de 2026 (réponse donnée) ; 2027 garde ses rôles.
      await ctx.deposer(fichier2027('2028', fichierAmbigu()), 'prevision-2028.xlsx');
      assert.equal((await rolesDe(2028))['SALAIRES NETS'], 'autre', '2027 (année d\'avant 2028) n\'avait pas de rôle : rien de plus n\'est inventé');
      assert.equal((await ctx.appeler('previsionnel_lire_etat', { annee: 2028, mois: 1 })).questions.some((x) => x.type === 'roles' && x.annee === 2028), false);
    },
  },
  {
    nom: '9.9 deux années : déposer ou répondre sur une année ne ferme jamais la question d\'une autre année',
    async essai(ctx) {
      const renommee = (o) => retoucher_xml(o, 'Achat 1', 'Achat un');
      const mêmeLigne = async () => (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).questions.filter((q) => q.type === 'meme-ligne');
      const libelle = async (an) => (await ctx.appeler('previsionnel_exporter', {})).lignes.filter((l) => l.annee === an).map((l) => l.libelle);
      // L'année 2026 a une question ouverte (« Achat un » est-elle « Achat 1 » ?).
      await ctx.deposer(F.octets);
      await ctx.deposer(renommee(F.octets), 'prevision-2026-bis.xlsx');
      const q26 = await mêmeLigne();
      assert.equal(q26.length, 1);
      // Puis le fichier de 2025 est redéposé : la question de 2026 reste posée.
      await ctx.deposer(fichier2027('2025'), 'prevision-2025.xlsx');
      assert.deepEqual((await mêmeLigne()).map((q) => q.id), [q26[0].id], 'le dépôt de 2025 ne ferme pas la question de 2026');
      // Une question de 2025, alors que 2026 est la dernière année : elle s'applique à 2025.
      await ctx.deposer(fichier2027('2025', renommee(F.octets)), 'prevision-2025-bis.xlsx');
      const q25 = (await mêmeLigne()).filter((q) => q.id !== q26[0].id);
      assert.equal(q25.length, 1, 'une question pour 2025');
      const r = await ctx.appeler('previsionnel_repondre_question', { question_id: q25[0].id, reponse: 'oui' });
      assert.deepEqual(r.avertissements, [], 'la réponse est prise en compte');
      assert.ok((await libelle(2025)).includes('Achat un'), 'la ligne de 2025 prend son nouveau nom');
      assert.ok((await libelle(2026)).includes('Achat 1'), '2026 attend toujours sa réponse');
      assert.deepEqual((await mêmeLigne()).map((q) => q.id), [q26[0].id]);
      await ctx.appeler('previsionnel_repondre_question', { question_id: q26[0].id, reponse: 'oui' });
      assert.ok((await libelle(2026)).includes('Achat un'));
    },
  },
  {
    nom: '9.10 ligne en attente de réponse : son ancien rang occupé par une autre ligne, aucun montant ne passe de l\'une à l\'autre',
    async essai(ctx) {
      const [a, b] = F.repere.rubriques[1].lignes;
      await ctx.deposer(F.octets);
      const [attente, autre] = [await ligneId(ctx, a, 2), await ligneId(ctx, b, 2)];
      // « Achat 1 » est renommé ET échange sa place avec « Achat 2 » : la question reste ouverte.
      await ctx.deposer(permuter(F.octets, a, b, 'Achat 1', 'Achat un'), 'prevision-2026-bis.xlsx');
      const etat = async () => ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 2 });
      let e = await etat();
      const rang = (l) => e.lignes.find((x) => x.ligne === l);
      assert.deepEqual([rang(a).libelle, rang(a).ligne_id], ['Achat 2', autre], '« Achat 2 » garde son identité à sa nouvelle place');
      assert.deepEqual([rang(b).libelle, rang(b).ligne_id], ['Achat un', null], 'la ligne en attente n\'emprunte pas celle d\'une autre');
      const q = e.questions.filter((x) => x.type === 'meme-ligne');
      assert.equal(q.length, 1);
      await ctx.appeler('previsionnel_repondre_question', { question_id: q[0].id, reponse: 'oui' });
      e = await etat();
      assert.deepEqual([rang(a).ligne_id, rang(b).ligne_id], [autre, attente], 'après la réponse, chacune à sa place');
    },
  },
  ...['oui', 'non'].map((reponse) => ({
    nom: `9.11 ligne en attente, rapprochée par les SEULS montants (renommée, compte changé, déplacée) : la réponse « ${reponse} » est prise en compte`,
    async essai(ctx) {
      const [a, b] = F.repere.rubriques[1].lignes;
      await ctx.deposer(F.octets);
      const [un, deux] = [await ligneId(ctx, a, 1), await ligneId(ctx, b, 1)];
      await ctx.appeler('previsionnel_valider_mois', { annee: 2026, mois: 1 });
      // Les deux premiers postes d'achats changent de nom ET de compte, et échangent leur place.
      let v2 = permuter(F.octets, a, b, 'Achat 1', 'Transport');
      for (const [de, vers] of [['Achat 2', 'Gardiennage'], ['601000', '609991'], ['601001', '609992']]) v2 = retoucher_xml(v2, de, vers);
      await ctx.deposer(v2, 'prevision-2026-bis.xlsx');
      const questions = async () => (await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 })).questions.filter((q) => q.type === 'meme-ligne');
      const qs = await questions();
      assert.equal(qs.length, 2);
      for (const q of qs) assert.deepEqual((await ctx.appeler('previsionnel_repondre_question', { question_id: q.id, reponse })).avertissements, []);
      assert.equal((await questions()).length, 0);
      const e = await ctx.appeler('previsionnel_lire_etat', { annee: 2026, mois: 1 });
      const rang = (l) => e.lignes.find((x) => x.ligne === l);
      if (reponse === 'oui') assert.deepEqual([rang(b).ligne_id, rang(a).ligne_id], [un, deux], 'chaque ligne suit son nouveau nom');
      else for (const l of [a, b]) assert.ok(rang(l).ligne_id && ![un, deux].includes(rang(l).ligne_id), 'deux lignes neuves');
    },
  })),
];
