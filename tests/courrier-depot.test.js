// Courrier V1, PR 2 (03/12/2026) : le dépôt d'un e-mail (functions/src/base/courrier-base.js), le service des étiquettes actives et la déclaration du module `courrier`.
// Faux `pg` et faux stockage : aucun réseau, aucune vraie base (la vraie base est essayée par outils/base/tests/57 et outils/base/tester-porte.mjs).
// Chaque test commence par le numéro du critère de la PR 2. Données INVENTÉES (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { LIGNES_PIECES_MAX, SQL_REGLES_ACTIVES, SQL_ETIQUETTES, creerServiceCourrier, etiquettesActives, calculerCle, cheminBrut, cheminPiece, texteSimple, texteCorps, BORNES } from '../functions/src/base/courrier-base.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { ErreurPorte, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { MODULES_DECLARES, moduleDeclare, premiereRoute, blocsDuMenu } from '../js/os/registre.js';
import { MODULES } from '../js/os/modules.js';
import { modulesDeLaMaison } from '../js/os/maison-modules.js';

const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const sha = (t) => createHash('sha256').update(t).digest('hex');
const PDF = Buffer.from('%PDF-1.7 essai');

/** Faux stockage (n'écrase jamais, comme le vrai : 409 si le chemin existe) et fausse base (une table de courriels par boîte). */
function banc({ boites = { 1: 'boite-1', 2: 'boite-2' } } = {}) {
  const fichiers = new Map();
  const ecritures = [];
  const stockage = {
    async ecrire(bucket, nom, contenu, { contentType, remplacer }) {
      const k = `${bucket}/${nom}`;
      if (!remplacer && fichiers.has(k)) throw new ErreurPorte(409, 'existe', 'existe déjà');
      fichiers.set(k, { contenu, contentType });
      ecritures.push(nom);
    },
    async lire(bucket, nom) { return fichiers.get(`${bucket}/${nom}`) ?? null; },
  };
  const courriels = new Map(); // `${boite}|${cle}` → ligne
  const pieces = []; // lignes de pièces
  const propositions = []; // lignes de propositions (PR 3)
  const sqls = [];
  const ouvrirConnexion = async () => ({
    async interroger(sql, v) {
      sqls.push(sql);
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      if (sql.startsWith('select id from public.courrier_boites')) return { rows: boites[v[0]] ? [{ id: boites[v[0]] }] : [] };
      if (sql.startsWith('select 1 from public.courrier_courriels')) return { rows: courriels.has(`${v[0]}|${v[1]}`) ? [{ '?column?': 1 }] : [] };
      if (sql.startsWith('insert into public.courrier_courriels')) {
        const k = `${v[0]}|${v[3]}`;
        if (courriels.has(k)) return { rows: [] }; // on conflict do nothing
        const ligne = { id: `c${courriels.size + 1}`, boite: v[0], cle: v[3], cle_type: v[4], brut_path: v[5], adresse_reception: v[6], destinataire: v[7], expediteur_brut: v[10], expediteur_nom: v[11], objet: v[13], corps_texte: v[14], corps_coupe: v[15], date_courriel: v[9] };
        courriels.set(k, ligne);
        return { rows: [{ id: ligne.id }] };
      }
      if (sql.startsWith('insert into public.courrier_pieces')) { pieces.push({ id: v[0], courriel: v[1], rang: v[2], nom: v[3], type: v[4], taille: v[5], chemin: v[6], raison: v[7] }); return { rows: [] }; }
      // PR 3 : le dépôt lit les règles actives et les étiquettes (rôle du robot) puis écrit UNE proposition par pièce.
      if (sql.startsWith('select pg_advisory_xact_lock_shared')) return { rows: [] };
      if (sql === SQL_REGLES_ACTIVES) return { rows: [] };
      if (sql === SQL_ETIQUETTES) return { rows: [] };
      if (sql.startsWith('insert into public.courrier_propositions')) { propositions.push({ courriel: v[0], piece: v[1], proposition: v[2], regle: v[3] }); return { rows: [] }; }
      throw new Error(`requête inattendue : ${sql}`);
    },
    liberer() {},
  });
  const service = creerServiceCourrier({ ouvrirConnexion, lireConfiguration: async () => CONFIG, lireModulesActifs: async () => [], stockage, bucket: 'reserve-essai' });
  return { service, fichiers, ecritures, courriels, pieces, propositions, sqls };
}

const email = (autre = {}) => ({
  messageId: '<message-1@exemple.test>', objet: 'Facture (inventé)', expediteurBrut: 'Fournisseur Exemple <compta@exemple.test>', expediteurNom: 'Fournisseur Exemple',
  dateCourriel: '2026-12-01T09:00:00Z', recuLe: '2026-12-01T09:01:00Z', corps: 'Bonjour (inventé)', authentification: 'reussie', imapUid: 7, imapUidvalidity: 3,
  brut: Buffer.from('From: compta@exemple.test\r\n\r\nBonjour'), pieces: [], ...autre,
});

describe('Courrier PR 2 : dépôt, étiquettes, module', () => {
  test('2.1 un e-mail déposé deux fois ne crée qu\'une ligne (même clé), et le rejeu ne range aucun fichier de plus', async () => {
    const b = banc();
    const a = await b.service.deposer('1', email({ pieces: [{ nom: 'f.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }] }));
    const ecrits = b.ecritures.length;
    const r = await b.service.deposer('1', email({ pieces: [{ nom: 'f.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }] }));
    assert.equal(a.deja, false);
    assert.equal(r.deja, true);
    assert.equal(b.courriels.size, 1);
    assert.equal(b.pieces.length, 1);
    assert.equal(b.ecritures.length, ecrits, 'aucun fichier de plus au rejeu');
  });

  test('2.2 le même e-mail déposé dans deux boîtes crée deux lignes', async () => {
    const b = banc();
    await b.service.deposer('1', email());
    await b.service.deposer('2', email());
    assert.equal(b.courriels.size, 2);
    assert.deepEqual([...b.courriels.values()].map((c) => c.boite).sort(), ['boite-1', 'boite-2']);
  });

  test('2.3 deux pièces : deux lignes de pièces, rangs 1 et 2, chemins sans le nom du fichier', async () => {
    const b = banc();
    const r = await b.service.deposer('1', email({ pieces: [{ nom: 'a.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }, { nom: 'b.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }] }));
    assert.equal(r.pieces, 2);
    assert.deepEqual(b.pieces.map((p) => p.rang), [1, 2]);
    assert.deepEqual(b.pieces.map((p) => p.nom), ['a.pdf', 'b.pdf']);
    for (const p of b.pieces) assert.match(p.chemin, /^courrier\/1\/[0-9a-f]{64}\/[12]$/);
  });

  test('2.4 sans Message-ID : cle_type = empreinte ; le rejeu ne crée pas de doublon', async () => {
    const b = banc();
    const sans = email({ messageId: undefined });
    await b.service.deposer('1', sans);
    await b.service.deposer('1', sans);
    assert.equal(b.courriels.size, 1);
    assert.equal([...b.courriels.values()][0].cle_type, 'empreinte');
    assert.equal(calculerCle({ messageId: '  ', objet: 'x' }).type, 'empreinte');
    assert.equal(calculerCle({ messageId: '<a@exemple.test>', objet: 'x' }).type, 'message_id');
    assert.match(calculerCle({ objet: 'x' }).cle, /^[0-9a-f]{64}$/);
  });

  test('2.5 étiquettes actives : sans achatsfactures seule Sans suite est active ; avec, Facture et BL en plus ; le lien est lu dans le registre, jamais écrit en dur', () => {
    const lignes = [{ code: 'sans_suite', nom_affiche: 'Sans suite', module_cible: 'courrier', rang: 3 }, { code: 'facture', nom_affiche: 'Facture', module_cible: 'achats', rang: 1 }, { code: 'bl', nom_affiche: 'BL', module_cible: 'achats', rang: 2 }];
    const actives = (actifs) => etiquettesActives(lignes, actifs).filter((e) => e.active).map((e) => e.code);
    assert.deepEqual(actives(['courrier']), ['sans_suite']);
    assert.deepEqual(actives(['courrier', 'achatsfactures']), ['facture', 'bl', 'sans_suite']);
    assert.deepEqual(etiquettesActives(lignes, ['courrier']).map((e) => e.code), ['facture', 'bl', 'sans_suite'], 'toutes rendues, dans l\'ordre du rang (une étiquette éteinte n\'est jamais masquée)');
    // Lu dans le registre : une autre déclaration change le résultat, et le fichier du service ne cite ni « achatsfactures » ni « achats ».
    assert.deepEqual(etiquettesActives(lignes, ['achatsfactures'], { etiquettes: { achats: ['autre'], courrier: [] } }).filter((e) => e.active), []);
    assert.deepEqual(etiquettesActives(lignes, ['autre'], { etiquettes: { achats: ['autre'] } }).filter((e) => e.active).map((e) => e.code), ['facture', 'bl']);
    assert.deepEqual(etiquettesActives(lignes, ['courrier'], null).filter((e) => e.active), [], 'sans déclaration : rien d\'actif, jamais une erreur');
    const source = readFileSync(new URL('../functions/src/base/courrier-base.js', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(source, /achatsfactures/);
    assert.deepEqual(moduleDeclare('courrier').etiquettes, { achats: ['achatsfactures'], courrier: ['courrier'] });
  });

  test('2.12 module courrier déclaré (écran livré par la PR 8) : une seule entrée « Courrier » au menu avec son nombre jaune, courrier/tri hors menu, seulJerome et surReglage, montage prêt', async () => {
    const m = moduleDeclare('courrier');
    assert.ok(m);
    assert.deepEqual(m.ecrans.map((e) => e.route), ['courrier/liste', 'courrier/tri']);
    assert.equal(m.entreeMenu, 'courrier/liste');
    assert.deepEqual(m.compteurMenu, { cle: 'courrier.pieces-a-valider', couleur: 'jaune', texte: 'pièces à valider' });
    assert.equal(m.seulJerome, true);
    assert.equal(m.surReglage, true);
    const blocs = blocsDuMenu(['courrier']);
    const entrees = blocs.flatMap((b) => b.entrees);
    assert.equal(entrees.filter((e) => !e.horsMenu).length, 1, 'une seule entrée visible');
    assert.equal(entrees.find((e) => !e.horsMenu).libelle, 'Courrier');
    assert.equal(entrees.find((e) => !e.horsMenu).compteur.cle, 'courrier.pieces-a-valider');
    assert.equal(entrees.find((e) => e.chemin === 'courrier/tri').horsMenu, true);
    assert.deepEqual(blocsDuMenu([]), [], 'module éteint : aucune entrée');
    assert.equal(premiereRoute(['courrier', 'affaires']), 'crm/accueil');
    assert.doesNotMatch(readFileSync(new URL('./registre.test.js', import.meta.url), 'utf8'), /m\.id === 'courrier'/, 'plus d\'exception de registre pour Courrier');
    const montage = MODULES.find((x) => x.id === 'courrier');
    assert.equal(typeof montage.monter, 'function');
    // Dans une maison qui le liste, il est monté ; jamais sans réglage.
    const tous = MODULES;
    assert.equal(modulesDeLaMaison(tous, { titulaire: true }).modules.some((x) => x.id === 'courrier'), false);
    const maison = modulesDeLaMaison(tous, { titulaire: true, brut: ['courrier', 'achatsfactures'] });
    assert.ok(maison.modules.some((x) => x.id === 'courrier'));
    assert.equal(modulesDeLaMaison(tous, { titulaire: false, brut: ['courrier'] }).accueil, 'courrier/liste');
  });

  test('2.18 deux e-mails de même Message-ID : contenu différent → deux lignes et deux fichiers bruts ; contenu identique → une ligne, un fichier ; sans Message-ID → empreinte', async () => {
    const b = banc();
    await b.service.deposer('1', email({ corps: 'Contenu A', brut: Buffer.from('brut A') }));
    await b.service.deposer('1', email({ corps: 'Contenu B', brut: Buffer.from('brut B') }));
    assert.equal(b.courriels.size, 2);
    const chemins = [...b.courriels.values()].map((c) => c.brut_path);
    assert.equal(new Set(chemins).size, 2, 'deux chemins, aucun écrasement');
    assert.equal(b.fichiers.size, 2);
    await b.service.deposer('1', email({ corps: 'Contenu A', brut: Buffer.from('brut A') }));
    assert.equal(b.courriels.size, 2);
    assert.equal(b.fichiers.size, 2);
    // Le chemin est tiré de la clé : courrier/<boîte>/<empreinte de la clé>.eml
    const { cle } = calculerCle({ messageId: '<message-1@exemple.test>', objet: 'Facture (inventé)', expediteurBrut: 'Fournisseur Exemple <compta@exemple.test>', dateEntete: '2026-12-01T09:00:00.000Z', corps: 'Contenu A', pieces: [] });
    assert.ok(chemins.includes(`courrier/${cheminBrut('1', cle)}`));
    assert.equal(cheminBrut('1', cle), `1/${sha(cle)}.eml`);
    // Un fichier brut déjà en place n'est jamais écrasé.
    const cheminA = [...b.fichiers.keys()].find((k) => k.endsWith(`${sha(cle)}.eml`));
    assert.equal(b.fichiers.get(cheminA).contenu.toString(), 'brut A');
  });

  test('2.19 bornes : textes coupés (e-mail déposé quand même), caractères de contrôle retirés, chemin sans le nom, type octet-stream seulement si %PDF-, SVG et archives refusés', async () => {
    const b = banc();
    const long = (n) => 'é'.repeat(n);
    await b.service.deposer('1', email({
      objet: `${long(600)}\u0007`, expediteurBrut: `${long(400)}`, expediteurNom: long(250), destinataire: long(350), adresseReception: long(400), corps: 'x',
      pieces: [
        { nom: `../${long(300)}.pdf`, type: 'application/pdf', contenu: PDF, taille: PDF.length },
        { nom: 'scanner.pdf', type: 'application/octet-stream', contenu: PDF, taille: PDF.length },
        { nom: 'faux.pdf', type: 'application/octet-stream', contenu: Buffer.from('<html>pas un pdf</html>'), taille: 20 },
        { nom: 'logo.svg', type: 'image/svg+xml', contenu: Buffer.from('<svg/>'), taille: 6 },
        { nom: 'archive.zip', type: 'application/zip', contenu: Buffer.from('PK'), taille: 2 },
        { nom: 'faux2.pdf', type: 'application/pdf', contenu: Buffer.from('MZ pas un pdf'), taille: 13 },
      ],
    }));
    const c = [...b.courriels.values()][0];
    assert.equal(Array.from(c.objet).length, BORNES.objet);
    assert.equal(Array.from(c.expediteur_brut).length, BORNES.expediteur_brut);
    assert.equal(Array.from(c.expediteur_nom).length, BORNES.expediteur_nom);
    assert.equal(Array.from(c.destinataire).length, BORNES.destinataire);
    assert.equal(Array.from(c.adresse_reception).length, BORNES.adresse_reception);
    assert.doesNotMatch(c.objet, /[\u0000-\u001f]/);
    assert.equal(b.pieces.length, 6);
    assert.equal(Array.from(b.pieces[0].nom).length, BORNES.nom_fichier);
    assert.doesNotMatch(b.pieces[0].chemin, /\.\.|\.pdf|é/, 'le nom n\'entre jamais dans le chemin');
    assert.match(b.pieces[0].chemin, /^courrier\/1\/[0-9a-f]{64}\/1$/);
    assert.deepEqual([b.pieces[0].type, b.pieces[1].type], ['application/pdf', 'application/pdf'], 'octet-stream gardé seulement avec %PDF-, enregistré comme PDF');
    assert.deepEqual(b.pieces.slice(2).map((p) => [p.chemin, p.raison]), [[null, 'type_refuse'], [null, 'type_refuse'], [null, 'type_refuse'], [null, 'type_refuse']]);
    assert.equal(texteSimple('a\u0000b\u0008c\nd', 50), 'abc d');
    assert.equal(texteSimple('\u0001\u0002', 10), null);
    assert.equal(cheminPiece('1', 'cle', 3), `1/${sha('cle')}/3`);
    const dix = banc();
    const treize = Array.from({ length: 12 }, (_, i) => ({ nom: `p${i}.pdf`, type: 'application/pdf', contenu: PDF, taille: PDF.length }));
    await dix.service.deposer('1', email({ pieces: treize }));
    assert.equal(dix.pieces.filter((p) => p.chemin).length, 10);
    assert.deepEqual(dix.pieces.filter((p) => !p.chemin).map((p) => p.raison), ['au_dela_de_10_pieces', 'au_dela_de_10_pieces']);
    const lourde = banc();
    await lourde.service.deposer('1', email({ pieces: [{ nom: 'gros.pdf', type: 'application/pdf', contenu: Buffer.alloc(10 * 1024 * 1024 + 1), taille: 100 }] }));
    assert.deepEqual([lourde.pieces[0].chemin, lourde.pieces[0].raison], [null, 'trop_lourde']);
    const inconnue = banc();
    await assert.rejects(() => inconnue.service.deposer('9', email()), (e) => e instanceof ErreurPorte && e.statut === 404);
    await assert.rejects(() => inconnue.service.deposer('../x', email()), (e) => e instanceof ErreurPorte && e.statut === 400);
  });

  test('2.19 bis boîte inconnue : aucun fichier écrit (ni brut ni pièce), aucune ligne', async () => {
    const b = banc();
    await assert.rejects(() => b.service.deposer('9', email({ pieces: [{ nom: 'f.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }] })), (e) => e instanceof ErreurPorte && e.statut === 404);
    assert.equal(b.ecritures.length, 0);
    assert.equal(b.fichiers.size, 0);
    assert.equal(b.courriels.size, 0);
    assert.equal(b.pieces.length, 0);
  });

  test('2.19 ter taille réelle : la taille annoncée ne trompe pas (petit contenu annoncé énorme = gardé ; contenu de plus de 10 Mo annoncé petit = trop lourd)', async () => {
    const b = banc();
    await b.service.deposer('1', email({ pieces: [{ nom: 'petit.pdf', type: 'application/pdf', contenu: PDF, taille: 99 * 1024 * 1024 }] }));
    assert.equal(b.pieces[0].raison, null);
    assert.equal(b.pieces[0].taille, PDF.length);
    assert.ok(b.pieces[0].chemin);
  });

  test('2.19 quater plafond : jamais plus de 500 lignes de pièces par e-mail, le reste est compté', async () => {
    const b = banc();
    const beaucoup = Array.from({ length: LIGNES_PIECES_MAX + 20 }, (_, i) => ({ nom: `p${i}.pdf`, type: 'application/pdf', contenu: PDF, taille: PDF.length }));
    const r = await b.service.deposer('1', email({ pieces: beaucoup }));
    assert.equal(b.pieces.length, LIGNES_PIECES_MAX);
    assert.equal(r.pieces, LIGNES_PIECES_MAX);
    assert.equal(r.pieces_non_notees, 20);
    assert.equal(b.pieces.filter((p) => p.chemin).length, 10, 'seules les dix premières sont gardées');
    assert.equal(b.pieces[LIGNES_PIECES_MAX - 1].raison, 'au_dela_de_10_pieces');
  });

  test('2.19 quinquies date d\'en-tête hors plage (1970, 2999, illisible) : date_courriel nulle, e-mail déposé quand même ; date normale : ISO', async () => {
    const b = banc();
    for (const [i, d] of ['1970-01-01T00:00:00Z', '2999-01-01T00:00:00Z', 'pas une date'].entries()) await b.service.deposer('1', email({ messageId: `<d${i}@exemple.test>`, dateCourriel: d }));
    await b.service.deposer('1', email({ messageId: '<ok@exemple.test>', dateCourriel: '2026-12-01T09:00:00Z' }));
    const lignes = [...b.courriels.values()];
    assert.deepEqual(lignes.slice(0, 3).map((l) => l.date_courriel), [null, null, null]);
    assert.equal(lignes[3].date_courriel, '2026-12-01T09:00:00.000Z');
  });

  test('2.20 corps à 2 000 caractères : 5 000 → les 2 000 premiers, corps_coupe vrai ; 2 000 exactement → faux ; la clé se calcule sur le corps complet', async () => {
    const b = banc();
    await b.service.deposer('1', email({ messageId: '<long@exemple.test>', corps: 'x'.repeat(5000) }));
    await b.service.deposer('1', email({ messageId: '<juste@exemple.test>', corps: 'y'.repeat(2000) }));
    const [long, juste] = [...b.courriels.values()];
    assert.equal(long.corps_texte.length, 2000);
    assert.equal(long.corps_coupe, true);
    assert.equal(juste.corps_texte.length, 2000);
    assert.equal(juste.corps_coupe, false);
    // Le brut rangé est relu : c'est bien l'e-mail reçu, pas une version coupée.
    assert.equal(b.fichiers.get(`reserve-essai/${long.brut_path}`).contenu.toString(), email().brut.toString());
    // La clé ne dépend pas de la coupe : deux corps qui ne diffèrent qu'après le 2 000e caractère ont deux clés.
    const base = { messageId: '<m@exemple.test>', objet: 'o' };
    assert.notEqual(calculerCle({ ...base, corps: `${'z'.repeat(2000)}A` }).cle, calculerCle({ ...base, corps: `${'z'.repeat(2000)}B` }).cle);
    assert.deepEqual(texteCorps(`a\u0007b\nc\td`), { texte: 'ab\nc\td', coupe: false });
  });

  test('2.14 le dépôt passe par la voie robot_courrier (rôle et « par où » posés par la transaction), n\'écrit que courriels et pièces, propositions (une par pièce, PR 3), jamais de tri ni de règle', async () => {
    const b = banc();
    await b.service.deposer('1', email({ pieces: [{ nom: 'f.pdf', type: 'application/pdf', contenu: PDF, taille: PDF.length }] }));
    assert.ok(b.sqls.includes('set local role robot_courrier'));
    const ecritures = b.sqls.filter((s) => /^(insert|update|delete)/i.test(s));
    assert.ok(ecritures.every((s) => /^insert into public\.courrier_(courriels|pieces|propositions) /.test(s)), ecritures.join('\n'));
    assert.ok(!b.sqls.some((s) => /courrier_tris|courrier_regles|courrier_boites_journal|courrier_etiquettes/.test(s) && /^(insert|update|delete)/i.test(s)));
  });
});
