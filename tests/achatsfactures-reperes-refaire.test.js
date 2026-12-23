// B6a (22/12/2026) : « refaire les cadres » de TOUTE facture (functions/src/base/factures-reperes-refaire.js), la porte et le cœur. Faux PostgreSQL en mémoire (tests/_refaire-cadres-base.js).
// Ces tests portent sur la MÉCANIQUE seulement (règle du propriétaire du 22/12) : droits, états, niveaux, ce qui est gardé ou posé, journal, essai. La liste des cadres du jour est DONNÉE
// (faux `reperer`) : aucun test ne dit qu'un cadre est « au bon endroit ». Ils ne prouvent PAS la qualité des cadres, qui se juge sur de vraies factures, hors dépôt.
// Chaque test commence par le numéro du critère du brief B6a (A1 à A15).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  creerServiceRefaireCadres, refaireCadresFacture, comparerCadres, classerCadres, motNumero, ACTION_REFAIRE_CADRES, PREFIXE_REFAIRE_CADRES, MESSAGES_REFAIRE, ROBOT_REFAIRE,
} from '../functions/src/base/factures-reperes-refaire.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { pdf } from './_pdf-essai.js';
import { SQL_SELECTION } from '../functions/src/base/factures-reperes-refaire-lot.js';
import { fausseBase, cadre, pagesVides, CONFIG, stockageFaux, FOURNISSEUR } from './_refaire-cadres-base.js';

const ADMIN = 'administrateur@exemple.test';
const AUTRE = 'editeur@exemple.test';
const racine = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, racine), 'utf8');

/** Le service branché sur la fausse base ; `liste` = les cadres que le code « poserait » aujourd'hui (DONNÉS, jamais calculés sur un PDF). */
function monde({ liste = () => [], base = fausseBase(), vraiPdf = false, stockage = stockageFaux, config = async () => CONFIG } = {}) {
  const journalServeur = [];
  let configLue = 0;
  const s = creerServiceRefaireCadres({
    lireConfiguration: async () => { configLue += 1; return config(); }, ouvrirConnexion: base.ouvrirConnexion, stockage, comptes: [ADMIN],
    journal: (x) => journalServeur.push(x), lirePositions: vraiPdf ? undefined : pagesVides, reperer: (a) => liste(a),
  });
  return { s, base, journalServeur, configLue: () => configLue };
}
const ecran = { voie: 'navigateur', email: ADMIN };
const demander = (o) => ({ action: ACTION_REFAIRE_CADRES, ...o });
const code = (c) => (e) => { assert.equal(e.code, c, `code attendu ${c}, reçu ${e.code}`); return true; };

describe('B6a refaire les cadres : la porte et le cœur (mécanique seulement)', () => {
  test('A1 toute facture : à traiter, agence choisie, rejetée, archivée, de test, avec cadres ou passage final : toutes traitées pareil', async () => {
    const base = fausseBase();
    const ids = [
      base.ajouterFacture({ statut: 'a_valider' }), base.ajouterFacture({ statut: 'acceptee' }), base.ajouterFacture({ statut: 'refusee' }),
      base.ajouterFacture({ statut: 'acceptee', archivee: true }), base.ajouterFacture({ test: true }),
    ];
    base.poser(ids[1], cadre('ligne', 1));   // une facture qui a DÉJÀ des cadres
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2)] });
    const r = await m.s.executer(ecran, demander({ tout_l_espace: true }));
    assert.equal(r.lignes.length, 5);
    assert.ok(r.lignes.every((l) => l.lecture === 'essai'), 'aucune facture écartée par son état');
    assert.deepEqual(r.lignes.map((l) => l.etat).sort(), ['a_traiter', 'a_traiter', 'agence_choisie', 'archivee', 'rejetee']);
    assert.equal(r.lignes.find((l) => l.facture_id === ids[1]).gagnes, 1, 'la facture qui a déjà un cadre est reprise : il lui en manque un');
    // La sélection ne contient ni condition d'état, ni « not exists » sur les cadres ou les passages ; la porte ne lit jamais la table des passages.
    for (const S of Object.values(SQL_SELECTION)) for (const sql of [S.page, S.compte]) {
      assert.ok(!/statut|archive|test|not exists|factures_reperes|passages|decision/i.test(sql), sql);
    }
    const code = lire('functions/src/base/factures-reperes-refaire.js') + lire('functions/src/base/factures-reperes-refaire-lot.js');
    assert.ok(!/factures_reperes_passages/.test(code));
  });

  test('A2 essai par défaut : transactions en lecture seule, aucune écriture, aucune ligne de journal', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2)] });
    const r = await m.s.executer(ecran, demander({ facture_id: id }));
    assert.equal(r.niveau, 'essai');
    assert.equal(r.lignes[0].lecture, 'essai');
    assert.equal(r.lignes[0].a_ecrire, true);
    assert.ok(base.debuts.length > 0 && base.debuts.every((d) => /read only/.test(d)), 'toutes les transactions sont en lecture seule');
    assert.deepEqual(base.ecritures, []);
    assert.deepEqual(base.journal, []);
    assert.equal(base.actifs(id).length, 0);
    // Même chose avec niveau « essai » écrit.
    const r2 = await m.s.executer(ecran, demander({ facture_id: id, niveau: 'essai' }));
    assert.equal(r2.lignes[0].lecture, 'essai');
    assert.deepEqual(base.ecritures, []);
  });

  test('A3 comparaison : cinq nombres, arrondi à 6 décimales, éco-contributions retirées, cadre du numéro compté à part', async () => {
    const a = [cadre('ligne', 1), cadre('ligne', 2, { y: 0.3 }), cadre('ligne', 3, { y: 0.4 }), cadre('ligne', 4), cadre('bl', 1)];
    const n = [cadre('ligne', 1, { x: 0.1 + 4e-8 }), cadre('ligne', 2, { y: 0.305 }), cadre('ligne', 3, { y: 0.9 }), cadre('ligne', 5), cadre('chantier', 1)];
    assert.deepEqual(comparerCadres(a, n), { gagnes: 2, identiques: 1, deplaces_meme_rangee: 1, deplaces_autre_rangee: 1, perdus: 2 });
    assert.deepEqual(comparerCadres([cadre('ligne', 1, { page: 1 })], [cadre('ligne', 1, { page: 2 })]), { gagnes: 0, identiques: 0, deplaces_meme_rangee: 0, deplaces_autre_rangee: 1, perdus: 0 });
    assert.equal(motNumero(classerCadres([], [cadre('facture', 1)])), 'gagne');
    assert.equal(motNumero(classerCadres([cadre('facture', 1)], [])), 'perdu');
    assert.equal(motNumero(classerCadres([], [])), 'aucun');
    // Dans la porte : la ligne 2 est une éco-contribution (son cadre de ligne n'existe jamais), le numéro est à part.
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 3, eco: [2] });
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2), cadre('ligne', 3), cadre('facture', 1)] });
    const r = (await m.s.executer(ecran, demander({ facture_id: id }))).lignes[0];
    assert.equal(r.gagnes, 2, 'le cadre de ligne de l\'éco-contribution n\'est pas compté');
    assert.equal(r.numero, 'gagne');
    // Base sans la nature « facture » (133 absente) : le cadre du numéro n'est ni compté ni envoyé.
    const sans = fausseBase({ numeroConnu: false });
    const id2 = sans.ajouterFacture();
    const m2 = monde({ base: sans, liste: () => [cadre('ligne', 1), cadre('facture', 1)] });
    const r2 = (await m2.s.executer(ecran, demander({ facture_id: id2, niveau: 'ajouter' }))).lignes[0];
    assert.equal(r2.numero, 'aucun');
    assert.equal(r2.lecture, 'rangee');
    assert.ok(sans.actifs(id2).every((c) => c.nature !== 'facture'));
  });

  test('A4 niveau « ajouter » : aucun cadre existant archivé ni déplacé, les gagnés posés, déplacés et perdus seulement comptés', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 3 });
    const avant = [base.poser(id, cadre('ligne', 1)), base.poser(id, cadre('ligne', 2, { y: 0.2 })), base.poser(id, cadre('bl', 1))];
    // Aujourd'hui : ligne 1 identique, ligne 2 ailleurs, ligne 3 gagnée, le bl n'est plus rendu (perdu).
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2, { y: 0.7 }), cadre('ligne', 3)] });
    const r = (await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }))).lignes[0];
    assert.equal(r.lecture, 'rangee');
    assert.equal(r.archives, 0);
    assert.equal(r.notes, 1);
    assert.deepEqual(r.gardes, { deplaces: 1, perdus: 1 });
    for (const x of avant) assert.ok(base.actifs(id).some((c) => c.id === x), 'chaque cadre d\'avant est encore actif, même identifiant');
    assert.equal(base.actifs(id).length, 4);
    assert.deepEqual(r.apres, { ligne: 3, bl: 1, bon_entier: 0, chantier: 0, facture: 0, date: 0, total_ht: 0, total_tva: 0, total_ttc: 0 });
  });

  test('A5 « deplacer » et « tout » : sans les nombres de l\'essai ou avec d\'autres nombres, rien d\'écrit ; « tout » sans cadre sûr n\'archive rien', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    base.poser(id, cadre('ligne', 1, { y: 0.2 }));
    base.poser(id, cadre('bl', 1));
    const m = monde({ base, liste: () => [cadre('ligne', 1, { y: 0.7 }), cadre('ligne', 2)] });
    await assert.rejects(m.s.executer(ecran, demander({ facture_id: id, niveau: 'deplacer' })), code('attendu_obligatoire'));
    await assert.rejects(m.s.executer(ecran, demander({ fournisseur_id: FOURNISSEUR, niveau: 'tout', attendu: { deplaces: 1, perdus: 1 } })), code('une_facture'));
    const faux = await m.s.executer(ecran, demander({ facture_id: id, niveau: 'deplacer', attendu: { deplaces: 0, perdus: 1 } }));
    assert.equal(faux.lignes[0].lecture, 'essai_perime');
    assert.deepEqual(base.journal, []);
    assert.equal(base.actifs(id).length, 2);
    // Les bons nombres : « deplacer » déplace (l'ancien cadre archivé par la base) et pose le gagné, mais garde le bl perdu.
    const ok = (await m.s.executer(ecran, demander({ facture_id: id, niveau: 'deplacer', attendu: { gagnes: 1, deplaces: 1, perdus: 1 } }))).lignes[0];
    assert.equal(ok.lecture, 'rangee');
    assert.deepEqual([ok.notes, ok.archives], [2, 1]);
    assert.equal(base.actifs(id).filter((c) => c.nature === 'bl').length, 1, 'le perdu reste avec « deplacer »');
    // « tout » quand la liste du jour n'a que le cadre du numéro : rien d'écrit, rien d'archivé.
    const b2 = fausseBase();
    const id2 = b2.ajouterFacture();
    b2.poser(id2, cadre('ligne', 1));
    const m2 = monde({ base: b2, liste: () => [cadre('facture', 1)] });
    const r2 = (await m2.s.executer(ecran, demander({ facture_id: id2, niveau: 'tout', attendu: { deplaces: 0, perdus: 1 } }))).lignes[0];
    assert.equal(r2.lecture, 'rien_de_sur');
    assert.equal(b2.actifs(id2).length, 1);
    assert.deepEqual(b2.ecritures, []);
    // « tout » avec une liste sûre et les bons nombres : les perdus sont archivés.
    const m3 = monde({ base: b2, liste: () => [cadre('ligne', 2)] });
    const r3 = (await m3.s.executer(ecran, demander({ facture_id: id2, niveau: 'tout', attendu: { deplaces: 0, perdus: 1 } }))).lignes[0];
    assert.equal(r3.lecture, 'rangee');
    assert.deepEqual(b2.actifs(id2).map((c) => c.position), [2]);
  });

  test('A7 rejouable : un deuxième passage ne trouve rien à faire, n\'écrit rien, ne journalise rien', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2)] });
    assert.equal((await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }))).lignes[0].lecture, 'rangee');
    const ecritures = base.ecritures.length;
    const r = (await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }))).lignes[0];
    assert.equal(r.lecture, 'rien_a_faire');
    assert.equal(r.gagnes, 0);
    assert.equal(base.ecritures.length, ecritures);
    assert.equal(base.journal.length, 1);
  });

  test('A8 gratuit : aucune IA importée, aucun secret ; un PDF scanné rend « pdf_sans_positions » et ses cadres restent aux trois niveaux', async () => {
    for (const f of ['functions/src/base/factures-reperes-refaire.js', 'functions/src/base/factures-reperes-refaire-lot.js']) {
      const texte = lire(f);
      const imports = [...texte.matchAll(/^import .* from '([^']+)';$/gm)].map((x) => x[1]);
      assert.ok(!imports.some((i) => /client-ia|reperes-ia|secrets|openrouter/i.test(i)), `${f} : aucun import d'IA ni de secret (${imports.join(', ')})`);
      assert.ok(!/lireSecret|OPENROUTER/.test(texte), `${f} : aucun secret lu`);
    }
    const base = fausseBase();
    const id = base.ajouterFacture();
    const garde = base.poser(id, cadre('ligne', 1));   // posé un jour par l'IA
    let appelee = false;
    const m = monde({ base, vraiPdf: true, stockage: { lire: async () => ({ contenu: Buffer.from(pdf({ texte: '' })) }) }, liste: () => { appelee = true; return [cadre('ligne', 2)]; } });
    for (const [niveau, attendu] of [['essai'], ['ajouter'], ['deplacer', { deplaces: 0, perdus: 0 }], ['tout', { deplaces: 0, perdus: 0 }]]) {
      const r = (await m.s.executer(ecran, demander({ facture_id: id, niveau, ...(attendu ? { attendu } : {}) }))).lignes[0];
      assert.equal(r.lecture, 'pdf_sans_positions', niveau);
    }
    assert.equal(appelee, false, 'la règle n\'est jamais appelée sans positions');
    assert.deepEqual(base.actifs(id).map((c) => c.id), [garde]);
    assert.deepEqual(base.ecritures, []);
  });

  test('A9 droits : administrateur seul, contrôlé AVANT la forme, la configuration et la base ; n8n, assistant sans nom, robots, autre compte, essai à blanc refusés', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const m = monde({ base, liste: () => [cadre('ligne', 1)] });
    const cas = [
      [{ voie: 'navigateur', email: AUTRE }, 'reserve'],                 // un éditeur ou un lecteur de l'espace
      [{ voie: 'navigateur', email: '' }, 'reserve'],
      [{ voie: 'n8n', email: ADMIN }, 'voie_refusee'],
      [{ voie: 'assistant', email: ADMIN }, 'voie_refusee'],
      [{ voie: 'robot_lecture', email: ADMIN }, 'voie_refusee'],
      [{ voie: 'routine', email: ADMIN }, 'voie_refusee'],
      [{ voie: 'navigateur', email: ADMIN, aBlanc: true }, 'demande_invalide'],
    ];
    for (const [appelant, attendu] of cas) {
      await assert.rejects(m.s.executer(appelant, { pas: 'une demande' }), code(attendu), JSON.stringify(appelant));
    }
    assert.equal(m.configLue(), 0, 'aucune configuration lue pour un refus');
    assert.equal(base.debuts.length, 0, 'la base n\'est jamais ouverte pour un refus');
    assert.equal(MESSAGES_REFAIRE.reserve, 'Réservé à l\'administrateur.');
    // L'assistant : voie nommée + administrateur ; profil d'écriture pour écrire ; OUI obligatoire.
    const assistant = { voie: 'assistant_claude', email: ADMIN, profil: 'lecture' };
    assert.equal((await m.s.executerAssistant(assistant, demander({ facture_id: id }))).lignes[0].lecture, 'essai');
    await assert.rejects(m.s.executerAssistant(assistant, demander({ facture_id: id, niveau: 'ajouter', confirmation: 'OUI' })), code('profil_insuffisant'));
    await assert.rejects(m.s.executerAssistant({ ...assistant, profil: 'complet' }, demander({ facture_id: id, niveau: 'ajouter' })), code('confirmation_obligatoire'));
    await assert.rejects(m.s.executerAssistant({ voie: 'assistant_chatgpt', email: AUTRE, profil: 'complet' }, demander({ facture_id: id })), code('reserve'));
    await assert.rejects(m.s.executerAssistant({ voie: 'assistant', email: ADMIN, profil: 'complet' }, demander({ facture_id: id })), code('voie_refusee'));
    await assert.rejects(m.s.executerAssistant({ voie: 'navigateur', email: ADMIN, profil: 'complet' }, demander({ facture_id: id })), code('voie_refusee'));
    const fait = await m.s.executerAssistant({ voie: 'assistant_chatgpt', email: ADMIN, profil: 'ecriture' }, demander({ facture_id: id, niveau: 'ajouter', confirmation: 'OUI' }));
    assert.equal(fait.lignes[0].lecture, 'rangee');
    assert.equal(base.journal[0].apres.demandee_par_ou, 'assistant:chatgpt');
    // L'écran n'accepte pas le mot OUI (clé de l'assistant seulement).
    await assert.rejects(m.s.executer(ecran, demander({ facture_id: id, confirmation: 'OUI' })), code('demande_invalide'));
    // Le préfixe est le nom entier de l'action, écran seulement.
    assert.equal(PREFIXE_REFAIRE_CADRES, ACTION_REFAIRE_CADRES);
    assert.equal(m.s.ecranSeulement, true);
  });

  test('A9 l\'écriture se fait sous la voie de la lecture des factures, jamais sous celle de la personne', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const m = monde({ base, liste: () => [cadre('ligne', 1)] });
    await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }));
    assert.deepEqual(ROBOT_REFAIRE, { voie: 'robot_lecture', utilisateur: 'robot:lecture' });
    assert.equal(base.journal[0].role, 'robot_lecture');
    assert.ok(base.roles.includes('porte'), 'la sélection se lit sous la voie de l\'écran');
  });

  test('A10 journal : une ligne par facture écrite, qui, par où, avant / après ; que des nombres, des mots et des identifiants ; journal du serveur réduit', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 2 });
    const deja = base.poser(id, cadre('bl', 1));
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2), cadre('bl', 1)] });
    const rendu = await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }));
    assert.equal(base.journal.length, 1);
    const j = base.journal[0];
    assert.equal(j.id, id);
    assert.equal(j.qui, ADMIN);
    assert.deepEqual(j.avant, { cadres: { ligne: 0, bl: 1, bon_entier: 0, chantier: 0, facture: 0, date: 0, total_ht: 0, total_tva: 0, total_ttc: 0 }, actifs_ids: [deja] });
    assert.deepEqual(Object.keys(j.apres).sort(), ['archives', 'archives_ids', 'cadres', 'champs', 'deplaces', 'demandee_par_ou', 'gagnes', 'identiques', 'lance_par', 'lot', 'niveau', 'notes', 'numero', 'perdus', 'poses', 'quoi'].sort());
    // L'historique : les identifiants des cadres posés (et archivés) et le lot, dans le journal ET dans la ligne rendue.
    const poses = base.actifs(id).map((c) => c.id).filter((x) => x !== deja).sort();
    assert.deepEqual(j.apres.poses, poses);
    assert.deepEqual(j.apres.archives_ids, []);
    assert.equal(j.apres.lot, rendu.lot);
    assert.match(rendu.lot, /^ecran:\d{4}-\d{2}-\d{2}T[\d:.]+Z:[0-9a-f]{8}$/);
    assert.deepEqual(rendu.lignes[0].poses, poses);
    assert.equal(j.apres.quoi, 'cadres refaits');
    assert.equal(j.apres.demandee_par_ou, 'ecran');
    assert.equal(j.apres.niveau, 'ajouter');
    assert.deepEqual([j.apres.gagnes, j.apres.identiques, j.apres.deplaces, j.apres.perdus], [2, 1, 0, 0]);
    assert.deepEqual(j.apres.cadres, { ligne: 2, bl: 1, bon_entier: 0, chantier: 0, facture: 0, date: 0, total_ht: 0, total_tva: 0, total_ttc: 0 });
    assert.ok(!JSON.stringify(j).includes('L1'), 'aucun libellé dans le journal');
    for (const x of m.journalServeur) assert.deepEqual(Object.keys(x).filter((k) => !['evenement', 'action', 'statut', 'code', 'dureeMs'].includes(k)), []);
  });

  test('A13 rien d\'autre ne change : seules la fonction des cadres et la ligne de journal écrivent', async () => {
    const base = fausseBase();
    for (let i = 0; i < 3; i += 1) base.ajouterFacture({ lignes: 2 });
    const autres = { ...base.autres };
    const m = monde({ base, liste: () => [cadre('ligne', 1), cadre('ligne', 2)] });
    const r = await m.s.executer(ecran, demander({ tout_l_espace: true, niveau: 'ajouter' }));
    assert.equal(r.totaux.ecrites, 3);
    assert.deepEqual(base.autres, autres);
    assert.deepEqual([...new Set(base.ecritures)].sort(), ['select public.factures_noter_reperes($1::uuid, $2::jsonb, $3::boolean) as r', "select public.journaliser_modification('factures', $1::uuid, 'modification', $2, null, $3::jsonb, $4::jsonb)"].sort());
    assert.deepEqual(base.inconnues, []);
  });

  test('A14 deux lancements au même moment sur la même facture : l\'un après l\'autre ; le second ne pose rien de plus', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion });
    const un = () => refaireCadresFacture({ acces, config: CONFIG, stockage: stockageFaux, factureId: id, niveau: 'ajouter', qui: ADMIN, parOu: 'script', lot: 'essai', lirePositions: pagesVides, reperer: () => [cadre('ligne', 1), cadre('ligne', 2)] });
    const [a, b] = await Promise.all([un(), un()]);
    const mots = [a.lecture, b.lecture].sort();
    assert.ok(mots.includes('rangee'));
    assert.ok(['rien_a_faire', 'essai_perime'].includes(mots.find((x) => x !== 'rangee') ?? mots[1]), mots.join(','));
    assert.equal(base.actifs(id).length, 2, 'aucun cadre en double');
    assert.equal(base.journal.length, 1);
  });

  const TOUTES = () => [cadre('ligne', 1), cadre('ligne', 2), cadre('bl', 1), cadre('bon_entier', 1), cadre('chantier', 1), cadre('date', 1), cadre('total_ht', 1), cadre('total_ttc', 1), cadre('facture', 1)];
  test('LS-1 lignes seulement : seuls les cadres de lignes sont comptés et posés ; les autres natures ne sont ni gagnées, ni déplacées, ni perdues ; le journal le dit', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const garde = [base.poser(id, cadre('facture', 1, { y: 0.05 })), base.poser(id, cadre('chantier', 2))];   // le code les placerait ailleurs, ou plus du tout
    const m = monde({ base, liste: TOUTES });
    const essai = await m.s.executer(ecran, demander({ facture_id: id, lignes_seulement: true }));
    const e = essai.lignes[0];
    assert.deepEqual([essai.lignes_seulement, e.lignes_seulement, e.gagnes, e.perdus, e.deplaces_autre_rangee, e.numero, Object.values(e.champs)], [true, true, 2, 0, 0, 'aucun', ['aucun', 'aucun', 'aucun', 'aucun']]);
    assert.ok(e.detail.every((d) => d.nature === 'ligne'));
    assert.deepEqual(base.ecritures, []);
    const r = (await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter', lignes_seulement: true }))).lignes[0];
    assert.deepEqual([r.lecture, r.notes, r.archives], ['rangee', 2, 0]);
    assert.deepEqual(base.actifs(id).map((c) => c.nature).sort(), ['chantier', 'facture', 'ligne', 'ligne']);
    for (const x of garde) assert.ok(base.actifs(id).some((c) => c.id === x), 'cadre d\'avant intact');
    assert.equal(base.journal[0].apres.lignes_seulement, true);
    // « deplacer » : une ligne déplacée l'est, le numéro (ailleurs aujourd'hui) reste où il est.
    const m2 = monde({ base, liste: () => [cadre('ligne', 1, { y: 0.8 }), cadre('ligne', 2), cadre('facture', 1, { y: 0.3 })] });
    const d = (await m2.s.executer(ecran, demander({ facture_id: id, niveau: 'deplacer', lignes_seulement: true, attendu: { deplaces: 1, perdus: 0 } }))).lignes[0];
    assert.deepEqual([d.lecture, d.notes, d.archives], ['rangee', 1, 1]);
    assert.ok(base.actifs(id).some((c) => c.id === garde[0] && c.y === 0.05));
  });
  test('LS-2 lignes seulement : refusé avec « tout », toute autre valeur que true refusée, rien d\'écrit ; rien à gagner = rien à faire', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const m = monde({ base, liste: TOUTES });
    await assert.rejects(m.s.executer(ecran, demander({ facture_id: id, niveau: 'tout', lignes_seulement: true, attendu: { deplaces: 0, perdus: 0 } })), code('lignes_sans_tout'));
    for (const v of [false, 'true', 1, null]) await assert.rejects(m.s.executer(ecran, demander({ facture_id: id, lignes_seulement: v })), code('demande_invalide'));
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion });
    await assert.rejects(refaireCadresFacture({ acces, config: CONFIG, stockage: stockageFaux, factureId: id, niveau: 'tout', lignesSeulement: true, qui: ADMIN }), TypeError);
    const m2 = monde({ base, liste: () => [cadre('facture', 1), cadre('date', 1)] });
    assert.equal((await m2.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter', lignes_seulement: true }))).lignes[0].lecture, 'rien_a_faire');
    assert.deepEqual(base.ecritures, []);
  });
  test('NC-1 numéro corrigé : la règle reçoit le numéro corrigé, jamais le numéro lu ; vidé = vide ; sans correction, le numéro lu ; l\'extraction de la base n\'est pas touchée', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const f = base.factures.get(id);
    f.extraction.numero = 'CLIENT-1';
    let vu;
    const m = monde({ base, liste: (a) => { vu = a.extraction.numero; return [cadre('ligne', 1)]; } });
    const essai = async () => (await m.s.executer(ecran, demander({ facture_id: id }))).lignes[0];
    assert.equal((await essai()).numero_corrige, undefined); assert.equal(vu, 'CLIENT-1');
    f.numeroCorrige = ' FA-1 '; assert.equal((await essai()).numero_corrige, true); assert.equal(vu, 'FA-1');
    f.numeroCorrige = null; await essai(); assert.equal(vu, '', 'vidé : pas de repli sur le numéro lu');
    assert.equal(f.extraction.numero, 'CLIENT-1');
  });
  test('NC-2 avec la vraie règle : le cadre entoure le numéro corrigé ; corrigé mais absent du PDF : aucun cadre du numéro, même si le numéro lu y est ; le cadre existant n\'est pas touché', async () => {
    const mot = (t, x, y) => ({ t, x: x * 600, y: (1 - y) * 800, w: 60, h: 10, cadre: { x, y, l: 0.1, h: 0.012 } });
    const pages = [[[mot('Code client', 0.1, 0.05), mot('CL778899', 0.3, 0.05)], [mot('Facture', 0.1, 0.1), mot('FA20310042', 0.3, 0.1)], [mot('PRODUIT INVENTE', 0.1, 0.5), mot('60,00', 0.8, 0.5)]]];
    const base = fausseBase();
    const id = base.ajouterFacture({ lignes: 1 });
    const f = base.factures.get(id);
    f.extraction.numero = 'CL778899';
    const ancien = base.poser(id, cadre('facture', 1, { y: 0.05 }));
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrirConnexion });
    const lancer = (plus = {}) => refaireCadresFacture({ acces, config: CONFIG, stockage: stockageFaux, factureId: id, qui: ADMIN, parOu: 'script', lot: 'essai', lirePositions: async () => ({ pages: 1, pages_positionnees: pages }), ...plus });
    f.numeroCorrige = 'FA20310042';
    const r = await lancer();
    assert.equal(r.numero, 'deplace');
    assert.ok(Math.abs(r.detail.find((d) => d.nature === 'facture').apres.y - 0.1) < 0.02, 'le cadre proposé est sur le numéro corrigé');
    f.numeroCorrige = 'FA99999999';
    assert.equal((await lancer()).numero, 'perdu', 'introuvable : aucun cadre proposé, pas de repli');
    await lancer({ niveau: 'ajouter' });
    assert.deepEqual(base.actifs(id).filter((c) => c.nature === 'facture').map((c) => c.id), [ancien]);
  });
  test('NC-3 correction illisible : facture non traitée ; numéro corrigé pendant la lecture : « facture changée », rien d\'écrit', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    base.panneCorrige = true;
    const m = monde({ base, liste: () => { base.factures.get(id).numeroCorrige = 'FA-2'; return [cadre('ligne', 1)]; } });
    const p = (await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }))).lignes[0];
    assert.deepEqual([p.lecture, p.raison], ['non_traitee', 'numero_corrige']);
    base.panneCorrige = false;
    assert.equal((await m.s.executer(ecran, demander({ facture_id: id, niveau: 'ajouter' }))).lignes[0].lecture, 'facture_changee');
    assert.deepEqual(base.ecritures, []);
  });

  test('A15 textes : cas vide, moteur n8n, table absente, refus, panne', async () => {
    const vide = monde();
    assert.equal((await vide.s.executer(ecran, demander({ tout_l_espace: true }))).message, 'Aucune facture dans cette portée.');
    const n8n = monde({ base: fausseBase({ moteur: 'n8n' }) });
    n8n.base.ajouterFacture();
    assert.equal((await n8n.s.executer(ecran, demander({ tout_l_espace: true }))).message, 'La lecture des factures de cet espace n\'est pas faite par notre code : aucun cadre.');
    const absente = monde({ base: fausseBase({ installee: false }) });
    absente.base.ajouterFacture();
    assert.equal((await absente.s.executer(ecran, demander({ tout_l_espace: true }))).message, 'Les cadres ne sont pas installés dans cet espace.');
    await assert.rejects(vide.s.executer({ voie: 'navigateur', email: AUTRE }, demander({ tout_l_espace: true })), (e) => e.message === 'Réservé à l\'administrateur.');
    const panne = monde({ base: fausseBase() });
    panne.base.panneApres = 0;
    await assert.rejects(panne.s.executer(ecran, demander({ tout_l_espace: true })), (e) => e.statut === 503 && e.message === 'La base a un souci, réessaie dans un instant.');
  });
});
