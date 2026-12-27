// Module Prévisionnel, PR 5 : ce que fait chaque geste, DANS une transaction déjà ouverte par la porte (base/previsionnel-base.js : droits, forme des demandes, journal).
// Les règles de lecture du tableau (PR 1), de rapprochement (PR 2) et de balance (PR 3) sont appelées, jamais recopiées ; les règles du montant (qui a changé quoi, quand, par où) sont dans
// les FONCTIONS de la base (migration 081). Ici : relier les deux, ranger les fichiers, rendre des CENTIMES entiers.
// Un fichier rangé (dossier `previsionnel/`, jamais dans DOSSIERS de porte-base.js) ne ressort que par `previsionnel_lire_document` et `previsionnel_telecharger_fichier`.
// Données manquantes : jamais une ligne qui disparaît, toujours une case « sans valeur » avec son motif (texte des bulles de docs/ du module).
import { createHash } from 'node:crypto';
import { lireClasseur, ecrireMontants } from '../previsionnel/index.js';
import { rapprocher, appliquerReponses, normaliser, cleLigne, repondre as repondreRapprochement } from '../previsionnel/rapprochement.js';
import { lireBalance, calculerMois, ranger, MOTIF_PRECEDENTE_ABSENTE } from '../previsionnel/balance.js';
import { SQL } from './previsionnel-sql.js';
import { creerContexteBalance, lireParLeCode, terminer, periodeDuPdf, MESSAGE_PDF_ILLISIBLE } from './previsionnel-balance-pdf.js';
import { refus } from './previsionnel-erreurs.js';
import { lireIdentite, lireMontants, lireParLeCode as lireBulletinParLeCode, creerContexteBulletins, MESSAGE_LECTURE_IMPOSSIBLE, MESSAGE_LECTURE_NON_REGLEE, MESSAGE_LECTURE_IA_IMPOSSIBLE, MESSAGE_PLUSIEURS_BULLETINS } from './previsionnel-bulletins.js';
import { matriculeDeBase } from '../previsionnel/bulletin.js';
import { noterReperes, reperesBulletin, reperesBalance, lireReperes } from './previsionnel-reperes.js';

export const TAILLE_MAX = 10 * 1024 * 1024;
export const MOTIFS = Object.freeze({
  balance_absente: 'Balance de ce mois pas encore déposée.',
  balance_precedente_absente: MOTIF_PRECEDENTE_ABSENTE,
  compte_absent: 'Ce compte n\'apparaît pas dans la balance de ce mois.',
  sans_source: 'Aucun document ne donne ce chiffre : à saisir à la main.',
  ligne_douteuse: 'Ligne à confirmer : réponds à la question pour qu\'elle soit remplie.',
  compte_inconnu: 'Nouveau compte : choisis sa ligne une fois, il sera rangé tout seul ensuite.',
  ancien_fichier: 'Ce fichier ne contient pas un mois déjà validé : c\'est peut-être une ancienne version.',
  mois_vide: 'Aucun montant dans le fichier pour ce mois.',
  compte_non_lu: 'Compte non lu dans la balance PDF : saisis le montant.',
});
/** PR 9 : les quatre rôles d'une rubrique (liste fermée de la base) et la question posée une fois, au premier fichier. */
export const ROLES_RUBRIQUES = Object.freeze(['salaires_bruts', 'charges_salaires', 'administratif', 'autre']);
/** Le rôle d'une rubrique d'après son TITRE (le titre vient du tableau du client). Rend le rôle, « autre » si le titre ne parle ni de salaires ni de frais, ou undefined si on ne peut pas trancher (la question est alors posée). */
export function roleDuTitre(titre) {
  const t = normaliser(titre);
  const parleDePaie = /salair|salari|remuner|traitement|\bpaie\b|personnel/.test(t);
  const charges = /charges? (sociale|patronale|salariale|des salaires)s?|cotisations? (sociale|patronale|salariale)s?|urssaf/.test(t);
  const administratif = /administratif|frais generaux/.test(t);
  const brut = parleDePaie && /\bbrut(e|s|es)?\b/.test(t);
  if (!parleDePaie && !charges && !administratif) return 'autre';
  if (/\bbrut(e|s|es)?\s+charge/.test(t)) return undefined;   // « salaires bruts chargés » : charges comprises, on ne tranche pas
  // Une seule famille reconnue, sinon on ne tranche pas (la question est posée) : « Salaires bruts et charges sociales », « Masse salariale », « Salaires nets »…
  const familles = [brut && 'salaires_bruts', charges && 'charges_salaires', administratif && 'administratif'].filter(Boolean);
  return familles.length === 1 ? familles[0] : undefined;
}
export const TEXTE_ROLES = 'Quelles rubriques contiennent les salaires bruts, les charges des salaires et l\'administratif ? Réponds une fois : c\'est gardé.';

// ------------------------------------------------------------------ outils
export const lire = async (cx, cle, valeurs = []) => (await cx.interroger(SQL[cle], valeurs)).rows;
export async function appeler(cx, cle, valeurs) {
  const r = (await cx.interroger(SQL[cle], valeurs)).rows[0]?.r;
  const o = typeof r === 'string' ? JSON.parse(r) : r;
  return o && typeof o === 'object' ? o : {};
}

/** « 123.45 » (euros, texte de la base) → 12345 (centimes entiers), sans calcul en virgule flottante. null ou forme inconnue = null. */
export function centimes(texte) {
  if (texte === null || texte === undefined) return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(texte).trim());
  if (!m) return null;
  const n = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0').slice(0, 2));
  return Number.isSafeInteger(n) ? (m[1] === '-' && n !== 0 ? -n : n) : null;
}
/** 12345 (centimes) → « 123.45 » (euros, texte pour la base). null = null. */
export function euros(c) {
  if (c === null || c === undefined) return null;
  const a = Math.abs(c);
  return `${c < 0 ? '-' : ''}${Math.trunc(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}
const sha256 = (octets) => createHash('sha256').update(octets).digest('hex');
const deuxChiffres = (n) => String(n).padStart(2, '0');
export const premierDuMois = (annee, mois) => `${annee}-${deuxChiffres(mois)}-01`;
const propre = (t, max, defaut) => { const s = String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); return s || defaut; };
const compteDe = (c) => { const s = String(c ?? '').replace(/\s+/g, ''); return /^[0-9]{2,12}$/.test(s) ? s : null; };
const hashCourt = (t) => createHash('sha256').update(String(t)).digest('hex').slice(0, 24);
function nouvelleCle(prefixe, texte, utilisees) {
  for (let n = 1; ; n += 1) {
    const cle = `${prefixe}${hashCourt(`${texte}#${n}`)}`;
    if (!utilisees.has(cle)) { utilisees.add(cle); return cle; }
  }
}
const nomDeFichier = (nom) => propre(String(nom ?? '').split(/[\\/]/).pop(), 255, 'fichier');
export const objetRapprochement = (q) => `rapp:${q.type}:${hashCourt(q.id)}`;

// ------------------------------------------------------------------ le fichier rangé et l'état de la base
export async function octetsDe(env, chemin) {
  let l;
  try { l = await env.stockage.lire(env.config.bucket, chemin); } catch { throw refus(503, 'stockage_impossible'); }
  if (!l?.contenu) throw refus(404, 'fichier_introuvable');
  return Buffer.from(l.contenu);
}
async function ranger_(env, chemin, octets, contentType) {
  try { await env.stockage.ecrire(env.config.bucket, chemin, octets, { contentType, remplacer: false }); } catch (e) { if (!(e?.statut === 409 || e?.code === 'Duplicate')) throw refus(503, 'stockage_impossible'); }
}

/** Verrou de l'année pour la durée de la transaction : deux dépôts simultanés se suivent (le second relit l'état laissé par le premier). */
export const verrouiller = (cx, annee) => cx.interroger(SQL.verrou_annee, [annee]);

export async function chargerBase(cx, annee) {
  const [rubriques, lignes, cases, mois] = [await lire(cx, 'rubriques', [annee]), await lire(cx, 'lignes', [annee]), await lire(cx, 'cases_connues', [annee]), await lire(cx, 'mois_etats', [annee])];
  return {
    annee, rubriques, lignes,
    cases: new Map(cases.map((r) => [`${r.ligne_id}:${r.mois}`, { montant: centimes(r.montant), origine: r.origine, valeurLue: centimes(r.valeur_lue), nbChangements: r.nb_changements, questionOuverte: r.question_ouverte === true, valeurLueDocument: r.valeur_lue_document_id ?? null, valeurLueDocumentPrecedent: r.valeur_lue_document_precedent_id ?? null }])),
    mois: new Map(mois.map((r) => [r.mois, r])),
  };
}

/** Le dernier fichier déposé d'une année, lu : { fichier, octets, classeur, base, parRang } ou null (aucun fichier). `parRang` : rang dans le fichier → ligne de la base (`ordre` de la ligne = son rang dans le DERNIER fichier). */
export async function etatDuFichier(cx, env, annee) {
  const fichiers = await lire(cx, 'fichiers_annee', [annee]);
  if (!fichiers.length) return null;
  const octets = await octetsDe(env, fichiers[0].chemin);
  const classeur = lireClasseur(octets);
  const base = await chargerBase(cx, annee);
  return { fichier: fichiers[0], octets, classeur, base, parRang: new Map(base.lignes.filter((l) => l.etat === 'active' && !l.calculee).map((l) => [l.ordre, l])) };
}

/** Ce que le client aurait eu en téléchargeant : le dernier fichier + les cases dont la valeur courante diffère de ce fichier (ecrireMontants, PR 1). Rien n'est écrit ailleurs. */
export function remplirFichier(etat) {
  let octets = etat.octets;
  const refusees = [], avertissements = [];
  const parRang = new Map(etat.classeur.lignes.map((l) => [l.ligne, l]));
  for (let m = 1; m <= 12; m += 1) {
    const montants = [];
    for (const [rang, l] of etat.parRang) {
      const c = etat.base.cases.get(`${l.id}:${m}`);
      const f = parRang.get(rang);
      if (!c || !f || f.calculee) continue;
      if ((c.montant ?? null) !== (f.valeurs[m] ?? null)) montants.push({ ligne: rang, montant: c.montant ?? null });
    }
    if (!montants.length) continue;
    const r = ecrireMontants(octets, m, montants, { ecraser: true });
    if (r.octets) octets = Buffer.from(r.octets);
    refusees.push(...r.refusees);
    avertissements.push(...r.avertissements);
  }
  return { octets, refusees, avertissements };
}

/** Le « connu » du rapprochement (PR 2) : la base, avec pour une case que la base ne connaît pas la valeur du fichier précédent (décision B4). */
export function construireConnu(base, classeurPrecedent, questions, dAvant = new Map()) {
  const prec = new Map((classeurPrecedent?.lignes ?? []).map((l) => [l.ligne, l]));
  const valeur = (l, m) => {
    const c = base.cases.get(`${l.id}:${m}`);
    if (c) return c.montant ?? null;
    return l.etat === 'active' ? ((dAvant.get(l.id) ?? prec.get(l.ordre)?.valeurs)?.[m] ?? null) : null;
  };
  return {
    annee: base.annee,
    rubriques: base.rubriques.map((r) => ({ id: r.id, titre: r.titre })),
    lignes: base.lignes.filter((l) => !l.calculee).map((l) => ({ id: l.id, rubriqueId: l.rubrique_id, libelle: l.libelle, compte: l.compte, calculee: false, valeurs: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, valeur(l, i + 1)])) })),
    moisValides: [...base.mois.values()].filter((x) => x.etat === 'valide').map((x) => x.mois),
    reponses: questions.filter((q) => q.etat === 'repondue' && q.objet.startsWith('rapp:') && q.reponse && typeof q.reponse === 'object').map((q) => q.reponse),
  };
}

/** Une ligne en attente de réponse n'est pas (sous son nom) à son rang dans le dernier fichier : ses montants « précédents » sont ceux du fichier le plus récent qui la porte encore. → Map id → valeurs. */
async function valeursDAvant(cx, env, base, classeur) {
  const cle = (l) => cleLigne('', l.libelle, compteDe(l.compte));
  const rangs = new Map(classeur.lignes.map((l) => [l.ligne, l]));
  let manquantes = base.lignes.filter((l) => l.etat === 'active' && !l.calculee && !(rangs.has(l.ordre) && cle(rangs.get(l.ordre)) === cle(l)));
  const trouvees = new Map();
  if (!manquantes.length) return trouvees;
  const titres = new Map(base.rubriques.map((r) => [r.id, normaliser(r.titre)]));
  for (const f of (await lire(cx, 'fichiers_annee', [base.annee])).slice(1)) {   // le premier est `classeur`, déjà regardé
    const ancien = lireClasseur(await octetsDe(env, f.chemin));
    const rubriques = new Map(ancien.rubriques.map((r) => [r.ligne, normaliser(r.titre)]));
    manquantes = manquantes.filter((l) => {
      let memes = ancien.lignes.filter((x) => !x.calculee && cle(x) === cle(l));
      if (memes.length > 1) memes = memes.filter((x) => rubriques.get(x.rubriqueLigne) === titres.get(l.rubrique_id));
      if (memes.length === 1) trouvees.set(l.id, memes[0].valeurs);
      return memes.length === 0;
    });
    if (!manquantes.length) break;
  }
  return trouvees;
}

// ------------------------------------------------------------------ ranger les rubriques et les lignes d'un fichier (idempotent : sert au dépôt ET après une réponse)
export async function synchroniser(cx, env, annee, classeur, rap, connuBrut, base, questions) {
  const connu = appliquerReponses(connuBrut);
  const cles = new Set([...base.rubriques.map((r) => r.cle), ...base.lignes.map((l) => l.cle)]);
  const parId = new Map(base.rubriques.map((r) => [r.id, r]));
  const rubriqueDeRang = new Map(); // rang de la rubrique dans le fichier → { cle, titre }
  const rubriqueDuFichier = new Map(classeur.rubriques.map((r) => [r.ligne, r]));
  const ajouterRubrique = async (rang, cle, titre, role) => {
    await appeler(cx, 'f_ajouter_rubrique', [annee, cle, propre(titre, 200, 'Rubrique'), role, rang]);
    rubriqueDeRang.set(rang, { cle, titre });
  };
  for (const r of [...rap.rubriques.reconnues, ...rap.rubriques.renommees]) {
    const b = parId.get(r.id);
    if (b) await ajouterRubrique(r.ligne, b.cle, connu.rubriques.find((k) => k.id === r.id)?.titre ?? b.titre, b.role);
  }
  // PR 9 : une rubrique nouvelle reprend le rôle de la rubrique de MÊME titre de l'année d'avant (jamais si ce titre y est ambigu : deux rubriques de même titre) ; sans rôle hérité, la question des rôles est posée.
  const rolesAvant = new Map(), ambigus = new Set();
  for (const r of await lire(cx, 'rubriques', [annee - 1])) { const t = normaliser(r.titre); if (rolesAvant.has(t)) ambigus.add(t); rolesAvant.set(t, r.role); }
  for (const t of ambigus) rolesAvant.delete(t);
  let sansRole = 0;
  for (const r of rap.rubriques.nouvelles) {
    // Le titre de la rubrique est dans le tableau du client : on en déduit le rôle (13/12/2026, Jérôme : « les informations sont dans le tableau Excel »). On ne demande que si le titre parle de salaires ou de frais SANS qu'on puisse trancher.
    const avant = rolesAvant.get(normaliser(r.titre));
    const herite = avant && avant !== 'autre' ? avant : (roleDuTitre(r.titre) ?? avant);   // un « autre » jamais répondu (année d'avant) ne masque pas la déduction
    if (herite === undefined) sansRole += 1;
    await ajouterRubrique(r.ligne, nouvelleCle('r', `${annee}|${r.titre}`, cles), r.titre, herite ?? 'autre');
  }
  // La question des rôles : une par année, jamais deux ouvertes ensemble ; reposée seulement si une rubrique arrive sans rôle hérité.
  if (sansRole > 0 && !questions.some((q) => q.etat === 'ouverte' && q.objet === `roles:${annee}`)) await appeler(cx, 'f_poser_question', ['autre', `roles:${annee}`, TEXTE_ROLES, null, null]);
  const parRangFichier = new Map(classeur.lignes.map((l) => [l.ligne, l]));
  const cleRubriqueDe = (b) => parId.get(b.rubrique_id)?.cle;
  const lignesBase = new Map(base.lignes.map((l) => [l.id, l]));
  const idDuRang = new Map();
  for (const x of rap.inchanges) {
    const b = lignesBase.get(x.id);
    const f = parRangFichier.get(x.ligne);
    if (!b || !f) continue;
    const k = connu.lignes.find((l) => l.id === x.id) ?? b;
    const rub = rubriqueDeRang.get(rubriqueDuFichier.get(f.rubriqueLigne)?.ligne)?.cle ?? cleRubriqueDe(b);
    if (!rub) continue;
    await appeler(cx, 'f_ajouter_ligne', [annee, b.cle, rub, propre(k.libelle, 200, '(sans nom)'), compteDe(k.compte), false, x.ligne]);
    idDuRang.set(x.ligne, x.id);
  }
  for (const n of rap.nouveaux) {
    const rub = rubriqueDeRang.get(n.rubriqueLigne)?.cle;
    if (!rub) continue;
    const r = await appeler(cx, 'f_ajouter_ligne', [annee, nouvelleCle('l', `${annee}|${rub}|${n.libelle}|${n.compte ?? ''}`, cles), rub, propre(n.libelle, 200, '(sans nom)'), compteDe(n.compte), false, n.ligne]);
    if (r.ligne_id) idDuRang.set(n.ligne, r.ligne_id);
  }
  for (const d of rap.disparus) {
    const b = lignesBase.get(d.id);
    if (b && b.etat !== 'partie') await appeler(cx, 'f_changer_etat_ligne', [d.id, 'partie']);
  }
  // Une ligne en attente de réponse garde son ancien rang : si ce rang est maintenant celui d'une AUTRE ligne, ses montants s'afficheraient (et s'écriraient) sous cet autre nom. Elle perd son rang (0) jusqu'à la réponse.
  const placees = new Set([...rap.inchanges.map((x) => x.id), ...rap.disparus.map((d) => d.id)]);
  const rangsPris = new Set([...rap.inchanges, ...rap.nouveaux].map((x) => x.ligne));
  for (const b of base.lignes) {
    if (b.etat !== 'active' || b.calculee || b.ordre === 0 || placees.has(b.id) || !cleRubriqueDe(b)) continue;
    const f = parRangFichier.get(b.ordre);
    const laSienne = f && !rangsPris.has(b.ordre) && (cleLigne('', f.libelle, compteDe(f.compte)) === cleLigne('', b.libelle, b.compte) || rap.douteux.some((x) => x.ligne === b.ordre && x.candidats.includes(b.id)));
    if (!laSienne) await appeler(cx, 'f_ajouter_ligne', [annee, b.cle, cleRubriqueDe(b), b.libelle, b.compte, false, 0]);
  }
  // Les questions du rapprochement : posées une fois ; celles qui n'ont plus d'objet sont closes (jamais celles d'une autre année, que son dernier fichier pose toujours).
  const ouvertes = new Map(questions.filter((q) => q.etat === 'ouverte' && q.objet.startsWith('rapp:')).map((q) => [q.objet, q]));
  const actuelles = new Set();
  for (const q of rap.questions) {
    const objet = objetRapprochement(q);
    actuelles.add(objet);
    if (!ouvertes.has(objet)) await appeler(cx, 'f_poser_question', ['autre', objet, propre(q.texte, 500, 'Question'), null, null]);
  }
  let aClore = [...ouvertes].filter(([objet]) => !actuelles.has(objet));
  if (aClore.length) {
    for (const { annee: a } of await lire(cx, 'annees_fichiers')) {
      if (a === annee) continue;
      const autres = await questionsVivantes(cx, env, a, questions);
      aClore = aClore.filter(([objet]) => !autres.vivantes.has(objet));
    }
  }
  for (const [, q] of aClore) await appeler(cx, 'f_repondre_question', [q.id, 'sans_objet', null]);
  await reporterCorrespondances(cx, annee);
  return { idDuRang };
}

/** Les questions de rapprochement que le dernier fichier d'une année pose aujourd'hui : { etat, vivantes : objet → question } (etat null : aucun fichier). */
async function questionsVivantes(cx, env, annee, questions) {
  const etat = await etatDuFichier(cx, env, annee);
  if (!etat) return { etat: null, vivantes: new Map() };
  const connu = construireConnu(etat.base, etat.classeur, questions, await valeursDAvant(cx, env, etat.base, etat.classeur));
  return { etat, vivantes: new Map(rapprocher(etat.classeur, connu).questions.map((q) => [objetRapprochement(q), q])) };
}

/** PR 9 : au premier fichier d'une année, les correspondances « compte → ligne » de l'année d'avant sont recopiées vers la ligne de même rubrique, même libellé et même compte (jamais en cas d'ambiguïté, jamais vers une ligne qui ne l'est plus). Idempotent. */
async function reporterCorrespondances(cx, annee) {
  const avant = (await lire(cx, 'correspondances', [annee - 1])).filter((c) => c.genre === 'compte' || c.genre === 'matricule');   // PR 10 : le matricule d'un salarié (clé simple et « .charges ») suit aussi
  if (!avant.length) return;
  const cle = (rubriques, l) => `${normaliser(rubriques.get(l.rubrique_id) ?? '')}|${normaliser(l.libelle)}|${String(l.compte ?? '').replace(/\s+/g, '')}`;
  const titres = async (a) => new Map((await lire(cx, 'rubriques', [a])).map((r) => [r.id, r.titre]));
  const [tA, tN] = [await titres(annee - 1), await titres(annee)];
  const lignesA = (await lire(cx, 'lignes', [annee - 1])).filter((l) => l.annee === annee - 1);
  const lignesN = (await lire(cx, 'lignes', [annee])).filter((l) => l.annee === annee && l.etat === 'active' && !l.calculee);
  const parCle = new Map(); const doubles = new Set();
  for (const l of lignesN) { const k = cle(tN, l); if (parCle.has(k)) doubles.add(k); parCle.set(k, l.id); }
  const dejaLa = new Set((await lire(cx, 'correspondances', [annee])).filter((c) => c.annee_debut === annee).map((c) => `${c.genre}|${c.cle}`));
  const derniere = new Map(avant.map((c) => [`${c.genre}|${c.cle}`, c]));   // la plus récente de chaque compte ou matricule
  for (const [cleCorr, c] of derniere) {
    const source = lignesA.find((l) => l.id === c.ligne_id);
    if (!source || source.etat !== 'active' || dejaLa.has(cleCorr)) continue;
    const k = cle(tA, source);
    if (doubles.has(k) || !parCle.has(k)) continue;
    await appeler(cx, 'f_ajouter_correspondance', [c.genre, c.cle, parCle.get(k), annee]);
  }
}

// ------------------------------------------------------------------ dépôt du fichier du tableau
export async function deposerFichier(cx, env, { nom, octets, classeur, confirmerAncien }) {
  const annee = classeur.annee;
  await verrouiller(cx, annee);
  const empreinte = sha256(octets);
  if ((await lire(cx, 'fichiers_annee', [annee])).some((f) => f.sha256 === empreinte)) return { deja_depose: true, annee };
  const precedent = await etatDuFichier(cx, env, annee);
  const questions = await lire(cx, 'questions');
  const base = precedent?.base ?? await chargerBase(cx, annee);
  const connu = construireConnu(base, precedent?.classeur ?? null, questions, precedent ? await valeursDAvant(cx, env, base, precedent.classeur) : undefined);
  const rap = rapprocher(classeur, connu);
  if (precedent && rap.ancienFichier.signal && confirmerAncien !== true) return { ancien_fichier: true, mois: rap.ancienFichier.mois, annee, message: MOTIFS.ancien_fichier };
  const chemin = `previsionnel/${annee}/${empreinte}.xlsx`;
  await ranger_(env, chemin, octets, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const premier = !precedent;
  // Une case vide dans le nouveau fichier n'est pas un chiffre : si la base n'a là qu'une valeur lue d'un document, aucun changement n'est créé.
  const aChanger = (premier ? [] : rap.casesChangees).filter((c) => {
    if (c.nouvelle !== null && c.nouvelle !== undefined) return true;
    const ligneId = rap.inchanges.find((x) => x.ligne === c.ligne && !x.provisoire)?.id;
    const cb = ligneId ? base.cases.get(`${ligneId}:${c.mois}`) : null;
    return !(cb && cb.origine === 'document');
  });
  const f = await appeler(cx, 'f_ajouter_fichier', [annee, nomDeFichier(nom), empreinte, chemin, octets.length, aChanger.length]);
  const { idDuRang } = await synchroniser(cx, env, annee, classeur, rap, connu, base, questions);
  const changements = [];
  const avertissements = [...(f.avertissements ?? [])];
  const prec = new Map((precedent?.classeur.lignes ?? []).map((l) => [l.ligne, l]));
  const ligneBase = new Map(base.lignes.map((l) => [l.id, l]));
  for (const c of aChanger) {
    const ligneId = rap.inchanges.find((x) => x.ligne === c.ligne && !x.provisoire)?.id ?? idDuRang.get(c.ligne);
    if (!ligneId) continue;
    const dernier = ligneBase.get(ligneId);
    const duFichierPrecedent = dernier ? (prec.get(dernier.ordre)?.valeurs[c.mois] ?? null) : null;
    const r = await appeler(cx, 'f_changer_montant', [ligneId, c.mois, euros(c.nouvelle), 'fichier_client', euros(c.ancienne), euros(duFichierPrecedent), f.fichier_id, null]);
    if (r.changement_id) changements.push(r.changement_id);
    avertissements.push(...(r.avertissements ?? []));
  }
  return {
    annee, fichier_id: f.fichier_id, premier_depot: premier, cases_retouchees: changements.length, changements,
    questions_ouvertes: rap.questions.length, lignes: { nouvelles: rap.nouveaux.length, disparues: rap.disparus.length, douteuses: rap.douteux.length },
    avertissements: [...new Set([...avertissements, ...rap.avertissements])],
  };
}

/** Une réponse à une question du rapprochement (ligne renommée ? même ligne ? …) : on rejoue le rapprochement du dernier fichier avec la nouvelle réponse. */
async function repondreRapprochementQuestion(cx, env, q, reponse) {
  // L'année de la question : la plus récente dont le dernier fichier la pose (pas forcément la dernière année déposée).
  const avant = await lire(cx, 'questions');
  let an = null;
  for (const { annee } of await lire(cx, 'annees_fichiers')) {
    if ((await questionsVivantes(cx, env, annee, avant)).vivantes.has(q.objet)) { an = annee; break; }
  }
  an ??= await anneeDuDernierFichier(cx);
  if (!an) throw refus(409, 'fichier_necessaire');
  await verrouiller(cx, an);   // la réponse n'écrit AUCUN montant (lignes et rubriques seulement) : pas de confirmation « mois validé »
  const { etat, vivantes } = await questionsVivantes(cx, env, an, await lire(cx, 'questions'));   // relu APRÈS le verrou
  if (!etat) throw refus(409, 'fichier_necessaire');
  const vivante = vivantes.get(q.objet);
  if (!vivante) { await appeler(cx, 'f_repondre_question', [q.id, 'sans_objet', null]); return { avertissements: ['question_sans_objet'] }; }
  let enregistrable;
  try { enregistrable = repondreRapprochement(vivante, reponse); } catch { throw refus(400, 'reponse_invalide'); }
  await appeler(cx, 'f_repondre_question', [q.id, 'repondue', JSON.stringify(enregistrable)]);
  const questions2 = await lire(cx, 'questions');
  const connu2 = construireConnu(etat.base, etat.classeur, questions2, await valeursDAvant(cx, env, etat.base, etat.classeur));
  await synchroniser(cx, env, an, etat.classeur, rapprocher(etat.classeur, connu2), connu2, etat.base, questions2);
  return { avertissements: [] };
}
export async function anneeDuDernierFichier(cx) { return (await lire(cx, 'annee_courante'))[0]?.annee ?? null; }

// ------------------------------------------------------------------ documents et balance
const LANCEMENT_PDF = '%PDF-';
export function genreDeFichier(octets) {
  if (octets.subarray(0, 5).toString('latin1') === LANCEMENT_PDF) return 'pdf';
  if (octets.length > 4 && octets[0] === 0x50 && octets[1] === 0x4b) return 'xlsx';
  return null;
}
const soldeDe = (classe, debit, credit) => (classe === 6 ? debit - credit : credit - debit);
async function balanceDeDocument(cx, doc) {
  const rows = await lire(cx, 'soldes', [doc.id]);
  return { nom: null, periode: null, avertissements: [], comptes: rows.map((r) => { const d = centimes(r.debit) ?? 0, k = centimes(r.credit) ?? 0, classe = Number(r.compte[0]); return { compte: r.compte, classe, debit: d, credit: k, solde: soldeDe(classe, d, k) }; }) };
}
/** Les documents « balance » actifs d'un mois et du mois d'avant (le plus récent de chacun). */
export async function balancesDuMois(cx, annee, mois, documents = null) {
  const docs = (documents ?? await lire(cx, 'documents_annee', [annee])).filter((d) => d.genre === 'balance' && d.etat === 'actif' && d.lue === true);
  const dernier = (m) => docs.filter((d) => d.periode === premierDuMois(annee, m)).at(-1) ?? null;
  return { courant: dernier(mois), precedent: mois > 1 ? dernier(mois - 1) : null };
}

/**
 * Le rangement d'une balance sur les lignes, SANS rien écrire. PR 11 : un compte « non lu » (balance PDF) de l'une des deux balances est ajouté au calcul avec un montant nul, pour que la ligne
 * qui le porte soit repérée : son cumul serait faux (compte absent d'un seul côté), elle n'est donc jamais remplie par la lecture. Rend { calcul, rg, lecteurs, nonLus } ou { motif }.
 */
async function rangerLaBalance(cx, annee, mois, b, courant, precedent) {
  const calcul = calculerMois(await balanceDeDocument(cx, courant), precedent ? await balanceDeDocument(cx, precedent) : null, { mois, moisDebutExercice: 1 });
  if (calcul.motif) return { motif: 'balance_precedente_absente' };
  const lecteurs = await lecteursDesBalances(cx, [courant, precedent]);
  const nonLus = new Set([...lecteurs.values()].flatMap((x) => [...x.nonLus]));
  const presents = new Set(calcul.montants.map((x) => x.compte));
  for (const compte of nonLus) if (!presents.has(compte)) calcul.montants.push({ compte, montant: 0, soldeCourant: 0, soldePrecedent: mois === 1 ? null : 0 });
  const lignes = b.lignes.filter((l) => l.etat === 'active' && !l.calculee).map((l) => ({ id: l.id, ...(l.compte ? { numero: l.compte } : {}) }));
  const corr = (await lire(cx, 'correspondances', [annee])).filter((c) => c.genre === 'compte').map((c) => ({ compte: c.cle, ligneId: c.ligne_id }));
  return { calcul, rg: ranger(calcul, lignes, corr), lecteurs, nonLus };
}
const ligneNonLue = (l, nonLus) => l.comptes.some((c) => nonLus.has(c.compte));
/** Les lignes d'un mois qui portent un compte non lu (balance PDF) : leur case dit « compte non lu », elle n'est jamais remplie avec un cumul faux. */
async function lignesAvecCompteNonLu(cx, annee, mois, b, balances) {
  if (!balances.courant) return new Set();
  const r = await rangerLaBalance(cx, annee, mois, b, balances.courant, balances.precedent);
  return r.motif ? new Set() : new Set(r.rg.lignes.filter((l) => ligneNonLue(l, r.nonLus)).map((l) => l.ligneId));
}

/** Range les montants d'une balance sur les lignes (valeurs lues, lecteur « code »), pose les questions des comptes sans ligne. Idempotent : une valeur déjà lue et identique n'est pas relue. */
export async function appliquerBalance(cx, annee, mois, base = null, documents = null) {
  const { courant, precedent } = await balancesDuMois(cx, annee, mois, documents);
  if (!courant) return { motif: 'balance_absente', rangees: 0, sansLigne: [], questions: [], avertissements: [] };
  const b = base ?? await chargerBase(cx, annee);
  const r0 = await rangerLaBalance(cx, annee, mois, b, courant, precedent);
  if (r0.motif) return { motif: r0.motif, rangees: 0, sansLigne: [], questions: [], avertissements: [] };
  const { calcul, rg, lecteurs, nonLus } = r0;
  const avertissements = [];
  let rangees = 0, sautees = 0;
  for (const l of rg.lignes) {
    if (ligneNonLue(l, nonLus)) { sautees += 1; continue; }   // un compte non lu : jamais de valeur lue écrite (le cumul serait faux)
    const dejaLue = b.cases.get(`${l.ligneId}:${mois}`);
    if (dejaLue?.valeurLue === l.montant && dejaLue.valeurLueDocument === courant.id) continue;
    const origine = origineDeLaLecture(lecteurs, l.comptes.map((c) => c.compte));   // « ia » si un compte additionné a été lu par le repli IA d'une balance PDF (PR 11)
    const r = await appeler(cx, 'f_ajouter_valeur_lue', [l.ligneId, mois, euros(l.montant), courant.id, origine.lecteur, origine.modele, null, null, precedent?.id ?? null, null, null, l.comptes.map((c) => c.compte)]);
    avertissements.push(...(r.avertissements ?? []));
    rangees += 1;
  }
  if (sautees) avertissements.push(`${sautees} ligne(s) ne sont pas remplies : un de leurs comptes n'a pas été lu dans la balance PDF, à saisir à la main.`);
  const sansLigne = rg.sansLigne.filter((x) => !nonLus.has(x.compte)), questionsCompte = rg.questions.filter((q) => !nonLus.has(q.compte));
  const ouvertes = new Set((await lire(cx, 'questions')).filter((q) => q.etat === 'ouverte').map((q) => q.objet));
  for (const x of sansLigne) if (!ouvertes.has(`cpt:${x.compte}`)) { ouvertes.add(`cpt:${x.compte}`); await appeler(cx, 'f_poser_question', ['compte_inconnu', `cpt:${x.compte}`, MOTIFS.compte_inconnu, null, null]); }
  for (const q of questionsCompte) if (!ouvertes.has(`cpt:${q.compte}`)) { ouvertes.add(`cpt:${q.compte}`); await appeler(cx, 'f_poser_question', ['compte_inconnu', `cpt:${q.compte}`, propre(q.texte, 500, MOTIFS.compte_inconnu), null, null]); }
  return { motif: null, rangees, sansLigne, questions: questionsCompte, avertissements: [...new Set([...avertissements, ...calcul.avertissements])] };
}

/**
 * PR 11 : par document, les comptes qu'une IA a lus (repli d'une balance PDF) et le modèle. Seul un document PDF peut en avoir : une balance Excel n'interroge JAMAIS les colonnes de la migration 086.
 * Rend Map(id → { comptes: Set, modele }) pour les documents qui en ont.
 */
async function lecteursDesBalances(cx, documents) {
  const ids = documents.filter((d) => d && !estExcel(d)).map((d) => d.id);
  if (!ids.length) return new Map();
  const rows = await lire(cx, 'documents_lecteurs', [ids]);   // un PDF n'a de soldes que s'il a été lu, donc seulement quand la migration 086 est installée
  const liste = (v) => (Array.isArray(v) ? v : []);
  return new Map(rows.map((r) => [r.id, { comptes: new Set(liste(r.comptes_lus_par_ia)), nonLus: new Set(liste(r.comptes_non_lus)), modele: r.modele_lecture ?? null }]).filter(([, x]) => x.comptes.size || x.nonLus.size));
}
/** La valeur lue d'une ligne vient de l'IA si un des comptes additionnés a été lu par elle (dans l'une des deux balances) ; sinon du code. */
function origineDeLaLecture(lecteurs, comptes) {
  for (const { comptes: ia, modele } of lecteurs.values()) if (comptes.some((c) => ia.has(c))) return { lecteur: 'ia', modele };
  return { lecteur: 'code', modele: null };
}

/** Applique la balance du mois, puis celle du mois suivant (dont le « mois précédent » vient de changer). */
export async function appliquerBalanceEtSuivant(cx, annee, mois) {
  const r = await appliquerBalance(cx, annee, mois);
  if (mois < 12) { const s = await appliquerBalance(cx, annee, mois + 1); r.avertissements = [...new Set([...r.avertissements, ...s.avertissements])]; }
  return r;
}

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const estExcel = (d) => String(d.mime ?? '').includes('spreadsheetml') || String(d.chemin ?? '').endsWith('.xlsx');
/** Deux documents du même mois et du même genre qui se font concurrence : le même fichier (même empreinte), ou deux balances Excel de la même période (« Lequel garder ? »). */
const memeGroupe = (a, b) => a.id !== b.id && a.genre === b.genre && a.periode === b.periode && (a.empreinte === b.empreinte || (a.genre === 'balance' && a.lue === true && b.lue === true)
  || (a.genre === 'bulletin' && !!a.matricule_lu && a.matricule_lu === b.matricule_lu));   // PR 10 : deux bulletins du même salarié (même matricule) et du même mois
const EN_CONCURRENCE = Object.freeze(['actif', 'ecarte_doublon']);
const anneeMois = (d) => ({ annee: Number(d.periode.slice(0, 4)), mois: Number(d.periode.slice(5, 7)) });

/** Les soldes d'une balance Excel rangée (relus dans le fichier gardé) : seulement si le document n'en a pas encore. */
async function garantirSoldes(cx, env, d) {
  if (d.genre !== 'balance' || !estExcel(d) || (await lire(cx, 'soldes', [d.id])).length) return;
  const b = lireBalance(await octetsDe(env, d.chemin), { nom: d.nom });
  for (const c of b.comptes) await appeler(cx, 'f_ajouter_solde', [d.id, c.compte, euros(c.debit), euros(c.credit)]);
}
async function activer(cx, env, d) {
  await cx.interroger(SQL.document_changer_etat, [d.id, 'actif']);
  await garantirSoldes(cx, env, d);
  if (d.genre === 'bulletin') await relireEtAppliquerBulletin(cx, env, d);   // PR 10 : un bulletin n'écrit ses valeurs qu'une fois utilisé ; relu par le code seul (jamais d'IA ici)
}

/** Mois validés parmi ceux qu'un geste va toucher : sans `confirme`, on rend la demande de confirmation AVANT toute écriture (lignes lues verrouillées). Une balance touche aussi le mois suivant (son « mois d'avant » change). */
async function confirmationDocument(cx, annee, touches, confirme) {
  if (confirme === true) return null;
  const valides = [];
  for (const m of [...new Set(touches)].sort((a, b) => a - b)) if ((await lire(cx, 'mois_etat_verrou', [annee, m])).some((x) => x.etat === 'valide')) valides.push(m);
  return valides.length ? { ecrit: false, confirmation_requise: true, mois: valides, avertissements: ['mois_valide'] } : null;
}
const moisTouches = (genre, mois) => (genre === 'balance' && mois < 12 ? [mois, mois + 1] : [mois]);

/** Retire un document (le fichier est GARDÉ de côté) ; ses valeurs lues ne comptent plus, une correction à la main reste. S'il faisait doublon avec un autre, l'autre prend sa place. */
export async function retirerDocument(cx, env, documentId, confirme) {
  const d0 = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d0) throw refus(404, 'document_introuvable');
  const annee = d0.periode ? anneeMois(d0).annee : null;
  if (annee) await verrouiller(cx, annee);
  const d = annee ? (await lire(cx, 'documents_annee', [annee])).find((x) => x.id === documentId) : d0;   // relu APRÈS le verrou (avec `lue`) : la décision se prend sur l'état d'après
  if (!d) throw refus(404, 'document_introuvable');
  if (annee && d.etat === 'actif') {
    const q = await confirmationDocument(cx, annee, moisTouches(d.genre, anneeMois(d).mois), confirme);
    if (q) return q;
  }
  const etatAvant = d.etat;
  const r = await appeler(cx, 'f_retirer_document', [documentId]);
  const avertissements = [...(r.avertissements ?? [])];
  if (d.periode && etatAvant === 'actif') {
    const suivant = (await lire(cx, 'documents_annee', [annee])).find((x) => x.etat === 'ecarte_doublon' && memeGroupe(x, d));
    if (suivant) await activer(cx, env, suivant);
  }
  if (d.genre === 'balance' && d.periode) { const { annee: a, mois } = anneeMois(d); avertissements.push(...(await appliquerBalanceEtSuivant(cx, a, mois)).avertissements); }
  return { ecrit: true, avertissements: [...new Set(avertissements)] };
}

/** Le contexte de lecture par IA de la demande (créé par le service ; un contexte sans clé dans les essais où le service ne l'a pas fourni : le code seul lit). */
const iaDe = (env) => (env.ia ??= creerContexteBulletins({ espace: env.config?.espace ?? 'espace' }));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MOTIFS_LECTURE = Object.freeze({ ia_non_regle: MESSAGE_LECTURE_NON_REGLEE, plusieurs: MESSAGE_PLUSIEURS_BULLETINS, garde: MESSAGE_LECTURE_IA_IMPOSSIBLE, ia_refus: MESSAGE_LECTURE_IA_IMPOSSIBLE,
  ia_indisponible: MESSAGE_LECTURE_IA_IMPOSSIBLE, reponse_mal_formee: MESSAGE_LECTURE_IA_IMPOSSIBLE });
const MOTIFS_IA = new Set(['ia_non_regle', 'garde', 'ia_refus', 'ia_indisponible', 'reponse_mal_formee']);
const NOUVEAU_SALARIE = 'Nouveau salarié : productif ou administratif ?';

/** Les lignes d'un matricule : correspondances « <matricule> » (brut) et « <matricule>.charges », la plus récente de chacune, vers une ligne active. */
export async function ciblesMatricule(cx, annee, matricule) {
  const corr = (await lire(cx, 'correspondances', [annee])).filter((c) => c.genre === 'matricule').sort((a, b) => b.annee_debut - a.annee_debut);
  const lignes = await lire(cx, 'lignes', [annee]);
  const active = (id) => lignes.some((l) => l.id === id && l.etat === 'active' && !l.calculee);
  const de = (cle) => corr.find((c) => c.cle === cle && active(c.ligne_id))?.ligne_id ?? null;
  return { brut: de(matricule), charges: de(`${matricule}.charges`) };
}

/**
 * Range les montants lus sur un bulletin sur les lignes du salarié. Matricule inconnu : une question, rien d'écrit, AUCUNE lecture (donc aucun appel IA).
 * `lire` : async () => { montants: { brut, patronal }, deLIA?, modele? } appelée seulement quand le document sera vraiment utilisé. Un montant absent n'est pas écrit (la case reste « – »).
 */
async function appliquerBulletin(cx, { annee, mois, documentId, matricule, lire: lireLe, reperes = null }) {
  const { brut, charges } = await ciblesMatricule(cx, annee, matricule);
  if (!brut) {
    const ouvertes = new Set((await lire(cx, 'questions')).filter((q) => q.etat === 'ouverte').map((q) => q.objet));
    if (!ouvertes.has(`mat:${matricule}`)) await appeler(cx, 'f_poser_question', ['matricule_inconnu', `mat:${matricule}`, NOUVEAU_SALARIE, null, null]);
    return { rangees: 0, motif: 'matricule_inconnu', lu: null, avertissements: [] };
  }
  const b = await lireLe();
  const avertissements = []; let rangees = 0;
  const lues = [];   // PR 12b : ce qui vient d'être lu, pour noter où c'est écrit sur le PDF (dans la même transaction, sans relire le fichier)
  for (const [ligneId, centimesLus, parIA, cle] of [[brut, b.montants.brut, b.deLIA?.brut === true, 'salaire_brut'], [charges, b.montants.patronal, b.deLIA?.patronal === true, 'charges_patronales']]) {
    if (!ligneId || centimesLus === null || centimesLus === undefined) continue;
    const r = await appeler(cx, 'f_ajouter_valeur_lue', [ligneId, mois, euros(centimesLus), documentId, parIA ? 'ia' : 'code', parIA ? String(b.modele ?? 'ia').slice(0, 100) : null, null, null, null, null, null, null]);
    avertissements.push(...(r.avertissements ?? [])); rangees += 1;
    lues.push({ cle, centimes: centimesLus, valeurLueId: r.valeur_lue_id });
  }
  if (reperes?.positions && reperes.lecture && lues.length) await noterReperes(cx, documentId, reperesBulletin({ pages: reperes.positions, lecture: reperes.lecture, valeurs: lues }));
  return { rangees, motif: null, lu: b, avertissements };
}

/** Un bulletin déjà rangé qui devient le document utilisé (choisi parmi des doublons, ou suivant d'un retrait) : relu PAR LE CODE SEUL, puis rangé. */
async function relireEtAppliquerBulletin(cx, env, d) {
  if (!d.periode || !d.matricule_lu) return { avertissements: [] };
  const l = await lireBulletinParLeCode(await octetsDe(env, d.chemin));
  if (l.statut !== 'ok' || !l.lecture.matricule || matriculeDeBase(l.lecture.matricule) !== d.matricule_lu) return { avertissements: [] };
  return appliquerBulletin(cx, { annee: anneeMois(d).annee, mois: anneeMois(d).mois, documentId: d.id, matricule: d.matricule_lu, lire: async () => l, reperes: { positions: l.positions, lecture: l.lecture } });
}

async function deposerBulletin(cx, env, { nom, octets, annee, mois, confirme, empreinte, chemin, identite }) {
  const lecture = identite.statut === 'ok' ? identite.lecture : null;
  const lu = lecture?.mois ?? null;
  const ailleurs = lu !== null && (lu.annee !== annee || lu.mois !== mois);   // le mois lu n'est pas celui du dépôt : « autre mois », gardé, jamais utilisé
  const matricule = lecture?.matricule ? matriculeDeBase(lecture.matricule) : null;
  const periode = premierDuMois(annee, mois);
  if (!ailleurs) { const q = await confirmationDocument(cx, annee, [mois], confirme); if (q) return q; }
  await ranger_(env, chemin, octets, 'application/pdf');
  const concurrent = matricule && !ailleurs && (await lire(cx, 'documents_annee', [annee])).some((x) => x.genre === 'bulletin' && x.etat === 'actif' && x.periode === periode && x.matricule_lu === matricule && x.empreinte !== empreinte);
  const d = await appeler(cx, 'f_ajouter_document', ['bulletin', nomDeFichier(nom), empreinte, chemin, 'application/pdf', periode, matricule, ailleurs ? 'autre_mois' : 'actif']);
  const avertissements = [...(d.avertissements ?? [])];
  let etat = d.etat;
  if (concurrent && etat === 'actif') { await cx.interroger(SQL.document_changer_etat, [d.document_id, 'ecarte_doublon']); etat = 'ecarte_doublon'; avertissements.push('doublon_bulletin'); }
  if (ailleurs && etat === 'ecarte_doublon') { await cx.interroger(SQL.document_changer_etat, [d.document_id, 'autre_mois']); etat = 'autre_mois'; }
  const rangeePour = ailleurs ? { mois_reel: { annee: lu.annee, mois: lu.mois } } : {};
  const sortie = { ecrit: true, document_id: d.document_id, genre: 'bulletin', etat, ...rangeePour };
  const illisible = (motif) => ({ ...sortie, lecture: 'illisible', motif, avertissements: [...new Set(avertissements)] });
  if (identite.statut !== 'ok') return illisible(MOTIFS_LECTURE[identite.motif] ?? MESSAGE_LECTURE_IMPOSSIBLE);
  if (!matricule) return illisible(MESSAGE_LECTURE_IMPOSSIBLE);
  // Seul un document UTILISÉ (bon mois, pas un doublon) écrit des valeurs ; l'IA n'est appelée que pour lui, et seulement si le matricule est déjà relié à une ligne.
  if (etat !== 'actif') return { ...sortie, lecture: 'gardee', avertissements: [...new Set(avertissements)] };
  const r = await appliquerBulletin(cx, { annee, mois, documentId: d.document_id, matricule, lire: () => lireMontants(lecture, iaDe(env), d.document_id, { annee, mois }), reperes: { positions: identite.positions, lecture } });
  avertissements.push(...r.avertissements);
  if (r.motif) return { ...sortie, lecture: 'sans_ligne', motif: 'Nouveau salarié : choisis sa ligne une fois, elle sera reconnue ensuite.', avertissements: [...new Set(avertissements)] };
  if (r.rangees === 0) return illisible(MOTIFS_LECTURE[r.lu?.motif] ?? MESSAGE_LECTURE_IMPOSSIBLE);
  // Une case attendue resté « – » faute de lecture automatique (modèle vide, doute, panne) : la raison sort quand même, l'écran la dit (jamais une case vide sans explication).
  const motifIA = r.lu?.motif && MOTIFS_IA.has(r.lu.motif) && (r.lu.montants?.brut == null || r.lu.montants?.patronal == null) ? { motif_ia: r.lu.motif } : {};
  return { ...sortie, lecture: 'lue', cases_remplies: r.rangees, ...motifIA, avertissements: [...new Set(avertissements)] };
}

/** Réponse « matricule → lignes » : la correspondance est rangée (brut, et charges si donnée), puis les bulletins déjà déposés de ce matricule sont relus (PAR LE CODE SEUL) et rangés. */
async function repondreMatricule(cx, env, q, reponse, confirme) {
  const brutId = reponse?.ligne_brut_id, chargesId = reponse?.ligne_charges_id ?? null;
  if (typeof brutId !== 'string' || !UUID.test(brutId) || (chargesId !== null && (typeof chargesId !== 'string' || !UUID.test(chargesId) || chargesId === brutId))) throw refus(400, 'reponse_invalide');
  const l0 = await ligneDe(cx, brutId);
  await verrouiller(cx, l0.annee);
  const x = (await lire(cx, 'questions')).find((y) => y.id === q.id);
  if (!x || x.etat !== 'ouverte') throw refus(409, 'question_deja_repondue');
  const l = await ligneDe(cx, brutId);
  const lc = chargesId ? await ligneDe(cx, chargesId) : null;
  if (l.etat !== 'active' || l.calculee || (lc && (lc.etat !== 'active' || lc.calculee || lc.annee !== l.annee))) throw refus(400, 'reponse_invalide');
  const matricule = q.objet.slice(4);
  const docs = (await lire(cx, 'documents_annee', [l.annee])).filter((d) => d.genre === 'bulletin' && d.etat === 'actif' && d.matricule_lu === matricule && d.periode);
  const conf = await confirmationDocument(cx, l.annee, docs.map((d) => anneeMois(d).mois), confirme);
  if (conf) return conf;
  const anciennes = (await lire(cx, 'correspondances', [l.annee])).filter((c) => c.genre === 'matricule' && c.annee_debut === l.annee && (c.cle === matricule || c.cle === `${matricule}.charges`));
  for (const c of anciennes) await appeler(cx, 'f_archiver_correspondance', [c.id]);
  await appeler(cx, 'f_ajouter_correspondance', ['matricule', matricule, brutId, l.annee]);
  if (chargesId) await appeler(cx, 'f_ajouter_correspondance', ['matricule', `${matricule}.charges`, chargesId, l.annee]);
  await appeler(cx, 'f_repondre_question', [q.id, 'repondue', JSON.stringify({ ligne_brut_id: brutId, ...(chargesId ? { ligne_charges_id: chargesId } : {}) })]);
  const avertissements = [];
  for (const d of docs) avertissements.push(...((await relireEtAppliquerBulletin(cx, env, d)).avertissements ?? []));
  return { avertissements: [...new Set(avertissements)] };
}

export async function deposerDocument(cx, env, { genre, nom, octets, annee, mois, confirme }) {
  const type = genreDeFichier(octets);
  let balance = null;
  if (genre === 'balance' && type === 'xlsx') balance = lireBalance(octets, { nom: nomDeFichier(nom) });   // illisible : ErreurPrevisionnel (rien n'est rangé)
  // PR 10 : l'identité d'un bulletin PDF est lue AVANT le verrou, par le code (voir previsionnel-bulletins.js) ; le coût d'un éventuel appel IA est écrit après la transaction.
  const identite = genre === 'bulletin' && type === 'pdf' ? await lireIdentite(octets) : null;   // le code seul : l'IA n'est appelée qu'une fois le document jugé utilisable (deposerBulletin)
  // PR 11 : une balance PDF est lue PAR LE CODE d'abord (aucun appel IA ici). Illisible (scan, colonnes introuvables) : le document est gardé, rien n'est envoyé, la saisie reste possible.
  const pdf = genre === 'balance' && type === 'pdf' ? (env.pdfPrelu ?? await lireParLeCode(octets)) : null;
  await verrouiller(cx, annee);
  if (!(await lire(cx, 'fichiers_annee', [annee])).length) throw refus(409, 'fichier_necessaire');
  // Migration 086 pas installée : un PDF reste « gardé » comme avant (le code n'a nulle part où noter l'origine de la lecture).
  const pdfLu = pdf?.statut === 'ok' && (await lire(cx, 'balance_pdf_installe'))[0]?.installe === true ? pdf : null;
  const empreinte = sha256(octets);
  const chemin = `previsionnel/${annee}/documents/${empreinte}.${type === 'pdf' ? 'pdf' : 'xlsx'}`;
  if (identite) return deposerBulletin(cx, env, { nom, octets, annee, mois, confirme, empreinte, chemin, identite });
  // La balance du mois d'AVANT (celle qu'il faut aussi pour le calcul) se range avec son mois, même déposée depuis le mois d'après ; une période qui n'est ni l'un ni l'autre : « autre mois », gardée mais pas utilisée.
  const fin = balance?.periode?.fin ?? pdfLu?.lecture.periode?.fin ?? null;
  const moisRange = fin && mois > 1 && fin.annee === annee && fin.mois === mois - 1 ? mois - 1 : mois;
  const ailleurs = fin !== null && (fin.annee !== annee || fin.mois !== moisRange);
  const periode = premierDuMois(annee, moisRange);
  if (!ailleurs) { const q = await confirmationDocument(cx, annee, balance || pdfLu ? moisTouches('balance', moisRange) : [moisRange], confirme); if (q) return q; }   // avant tout rangement
  const mime = type === 'pdf' ? 'application/pdf' : MIME_XLSX;
  const concurrente = (balance || pdfLu) && !ailleurs && (await lire(cx, 'documents_annee', [annee])).some((x) => x.genre === 'balance' && x.etat === 'actif' && x.lue === true && x.periode === periode && x.empreinte !== empreinte);
  await ranger_(env, chemin, octets, mime);
  const d = await appeler(cx, 'f_ajouter_document', [genre, nomDeFichier(nom), empreinte, chemin, mime, periode, null, ailleurs ? 'autre_mois' : 'actif']);
  const avertissements = [...(d.avertissements ?? [])];
  let etat = d.etat;
  if (concurrente && etat === 'actif') { await cx.interroger(SQL.document_changer_etat, [d.document_id, 'ecarte_doublon']); etat = 'ecarte_doublon'; avertissements.push('doublon_balance'); }
  // Un fichier déjà déposé (même empreinte) mais dont la période est ailleurs : « autre mois », jamais « doublon » ni soldes écrits.
  if (ailleurs && etat === 'ecarte_doublon') { await cx.interroger(SQL.document_changer_etat, [d.document_id, 'autre_mois']); etat = 'autre_mois'; }
  const rangeePour = { ...(moisRange !== mois ? { mois_range: moisRange } : {}), ...(ailleurs ? { mois_reel: { annee: fin.annee, mois: fin.mois } } : {}) };
  if (balance && !ailleurs && etat !== 'autre_mois') {
    for (const c of balance.comptes) await appeler(cx, 'f_ajouter_solde', [d.document_id, c.compte, euros(c.debit), euros(c.credit)]);
    if (etat === 'actif') {
      const r = await appliquerBalanceEtSuivant(cx, annee, moisRange);
      avertissements.push(...balance.avertissements, ...r.avertissements);
      return { ecrit: true, document_id: d.document_id, etat, ...rangeePour, lecture: r.motif ? 'sans_calcul' : 'lue', cases_remplies: r.rangees, ...(r.motif ? { motif: MOTIFS[r.motif] } : {}), comptes_sans_ligne: r.sansLigne.length + r.questions.length, avertissements: [...new Set(avertissements)] };
    }
  }
  if (pdf && !pdfLu && pdf.statut !== 'ok') return { ecrit: true, document_id: d.document_id, etat, ...rangeePour, lecture: 'illisible', motif: pdf.message, ...(pdf.nonLus?.length ? { comptes_non_lus: pdf.nonLus.slice(0, 50) } : {}), avertissements: [...new Set(avertissements)] };
  // Le même fichier déjà déposé : rien n'est relu ni renvoyé à l'IA, ses soldes sont déjà rangés.
  // Le MÊME fichier déjà actif (après une panne de l'IA, par exemple) : si des comptes n'avaient pas été lus, la lecture automatique est refaite pour eux ; sinon rien à relire (le dire).
  if (pdfLu && !ailleurs && etat === 'ecarte_doublon' && avertissements.includes('doublon_ecarte')) {
    const actif = (await lire(cx, 'documents_annee', [annee])).find((x) => x.empreinte === empreinte && x.etat === 'actif' && x.id !== d.document_id);
    if (actif) return relireBalancePdf(cx, env, { pdfLu, actif, documentId: d.document_id, etat, rangeePour, avertissements });
  }
  if (pdfLu && !ailleurs && etat !== 'autre_mois' && !avertissements.includes('doublon_ecarte')) return deposerBalancePdf(cx, env, { pdfLu, documentId: d.document_id, etat, annee, moisRange, rangeePour, avertissements });
  return { ecrit: true, document_id: d.document_id, etat, ...rangeePour, lecture: 'gardee', avertissements: [...new Set(avertissements)] };
}

/**
 * PR 11 : la suite du dépôt d'une balance PDF déjà lue par le code. L'IA n'est appelée (repli, UN essai court) QUE si le document sera utilisé : état « actif » après le verrou, ni doublon
 * ni autre mois. Un doublon écarté est lu par le code seul. Les soldes sont rangés comme ceux d'une balance Excel ; l'origine (comptes lus par l'IA, modèle) est notée sur le document.
 */
async function deposerBalancePdf(cx, env, { pdfLu, documentId, etat, annee, moisRange, rangeePour, avertissements }) {
  const ctx = env.iaBalance ?? creerContexteBalance({ espace: env.config.espace });
  const lu = await terminer(pdfLu, ctx, documentId, etat === 'actif');
  avertissements.push(...lu.avertissements);
  const sortie = { ecrit: true, document_id: documentId, etat, ...rangeePour, lecteur: lu.lecteur, total: lu.controle, comptes_non_lus: lu.nonLus.slice(0, 50), ...(lu.motifIA ? { motif_ia: lu.motifIA } : {}) };
  if (!lu.comptes.length) return { ...sortie, lecture: 'illisible', motif: MESSAGE_PDF_ILLISIBLE, avertissements: [...new Set(avertissements)] };
  for (const c of lu.comptes) await appeler(cx, 'f_ajouter_solde', [documentId, c.compte, euros(c.debit), euros(c.credit)]);
  await noterReperes(cx, documentId, reperesBalance({ pages: pdfLu.pages, lecture: pdfLu.lecture, comptes: lu.comptes }));   // PR 12b : où est écrit chaque solde lu par le code, même pour un doublon écarté (prêt s'il est choisi ensuite)
  if (lu.comptesIA.length || lu.nonLus.length) await cx.interroger(SQL.document_noter_lecture, [documentId, lu.comptesIA.length ? lu.comptesIA : null, lu.modele ?? null, lu.nonLus.length ? lu.nonLus : null]);   // l'origine et les comptes NON LUS restent en base : leurs lignes ne seront jamais remplies
  if (etat !== 'actif') return { ...sortie, lecture: 'gardee', avertissements: [...new Set(avertissements)] };
  const r = await appliquerBalanceEtSuivant(cx, annee, moisRange);
  avertissements.push(...r.avertissements);
  return { ...sortie, lecture: r.motif ? 'sans_calcul' : 'lue', cases_remplies: r.rangees, ...(r.motif ? { motif: MOTIFS[r.motif] } : {}), comptes_sans_ligne: r.sansLigne.length + r.questions.length, avertissements: [...new Set(avertissements)] };
}

/**
 * Le même fichier est déposé une seconde fois alors que sa lecture avait laissé des comptes « non lus » (panne ou refus de l'IA) : la lecture automatique est refaite POUR CES COMPTES seulement,
 * sur le document déjà actif (aucun solde déjà écrit n'est touché). Sans compte non lu, il n'y a rien à relire : « retire le document puis redépose-le ».
 */
async function relireBalancePdf(cx, env, { pdfLu, actif, documentId, etat, rangeePour, avertissements }) {
  const sortie = { ecrit: true, document_id: documentId, etat, ...rangeePour };
  const lec = (await lecteursDesBalances(cx, [actif])).get(actif.id);
  if (!lec?.nonLus.size) return { ...sortie, lecture: 'gardee', avertissements: [...new Set([...avertissements, 'relire_inutile'])] };
  const ctx = env.iaBalance ?? creerContexteBalance({ espace: env.config.espace });
  const lu = await terminer(pdfLu, ctx, actif.id, true);
  const dejaEcrits = new Set((await lire(cx, 'soldes', [actif.id])).map((r) => r.compte));
  const nouveaux = lu.comptes.filter((c) => !dejaEcrits.has(c.compte) && lec.nonLus.has(c.compte));
  for (const c of nouveaux) await appeler(cx, 'f_ajouter_solde', [actif.id, c.compte, euros(c.debit), euros(c.credit)]);
  await noterReperes(cx, actif.id, reperesBalance({ pages: pdfLu.pages, lecture: pdfLu.lecture, comptes: nouveaux }));   // PR 12b : seulement les comptes ajoutés
  const par_ia = [...new Set([...lec.comptes, ...nouveaux.map((c) => c.compte).filter((c) => lu.comptesIA.includes(c))])];
  const restent = [...lec.nonLus].filter((c) => !nouveaux.some((n) => n.compte === c));
  if (nouveaux.length) await cx.interroger(SQL.document_noter_lecture, [actif.id, par_ia.length ? par_ia : null, lu.modele ?? lec.modele ?? null, restent.length ? restent : null]);
  const base = { ...sortie, lecture: 'gardee', relu: true, comptes_non_lus: restent.slice(0, 50), ...(lu.motifIA ? { motif_ia: lu.motifIA } : {}), avertissements: [...new Set([...avertissements, ...lu.avertissements])] };
  if (!nouveaux.length) return base;
  const { annee, mois } = anneeMois(actif);
  const r = await appliquerBalanceEtSuivant(cx, annee, mois);
  return { ...base, cases_remplies: r.rangees, avertissements: [...new Set([...base.avertissements, ...r.avertissements])] };
}

/** « Garder celui-ci » : ce document devient le document utilisé, l'autre (ou les autres) du même mois est gardé de côté (retiré, jamais détruit). Sa balance, s'il y en a une, est relue pour que ses valeurs suivent. */
export async function choisirDoublon(cx, env, documentId, confirme) {
  const d0 = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d0) throw refus(404, 'document_introuvable');
  if (!d0.periode) throw refus(409, 'pas_un_doublon');
  const { annee, mois } = anneeMois(d0);
  await verrouiller(cx, annee);
  const docs = await lire(cx, 'documents_annee', [annee]);   // lu APRÈS le verrou : la décision se prend sur l'état d'après
  const d = docs.find((x) => x.id === documentId);
  if (!d) throw refus(404, 'document_introuvable');
  const autres = docs.filter((x) => EN_CONCURRENCE.includes(x.etat) && memeGroupe(x, d));
  if (!EN_CONCURRENCE.includes(d.etat) || !autres.length) throw refus(409, 'pas_un_doublon');
  const q = await confirmationDocument(cx, annee, moisTouches(d.genre, mois), confirme);
  if (q) return q;
  if (d.etat !== 'actif') await activer(cx, env, d);
  const avertissements = [];
  for (const x of autres) avertissements.push(...((await appeler(cx, 'f_retirer_document', [x.id])).avertissements ?? []));
  if (d.genre === 'balance') avertissements.push(...(await appliquerBalanceEtSuivant(cx, annee, mois)).avertissements);
  return { ecrit: true, avertissements: [...new Set(avertissements)] };
}

// ------------------------------------------------------------------ lire l'état d'un mois
export function motifDeCase({ ligne, c, balances, mois, questionOuverte, comptesQuestion, nonLu = false }) {
  if (questionOuverte) return MOTIFS.ligne_douteuse;
  if (nonLu) return MOTIFS.compte_non_lu;
  if (ligne?.compte) {
    if (comptesQuestion?.has(ligne.compte)) return MOTIFS.compte_inconnu;
    if (!balances.courant) return MOTIFS.balance_absente;
    if (mois > 1 && !balances.precedent) return MOTIFS.balance_precedente_absente;
    return MOTIFS.compte_absent;
  }
  return MOTIFS.sans_source;
}

/** Les mois montrés à l'écran (PR 6) : les quatre derniers jusqu'au mois choisi (moins s'il est en début d'année). */
export const moisAffiches = (m) => Array.from({ length: Math.min(4, m) }, (_, i) => m - Math.min(4, m) + 1 + i);
const NUM_COL = (lettres) => [...String(lettres)].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);

/** Chiffres d'une balance Excel (centimes) : total des charges (comptes 6) et des produits (comptes 7), pour dire « lequel garder ? » entre deux balances. */
async function resumeBalance(cx, documentId) {
  let charges = 0, produits = 0;
  for (const r of await lire(cx, 'soldes', [documentId])) {
    const d = centimes(r.debit) ?? 0, k = centimes(r.credit) ?? 0;
    if (r.compte[0] === '6') charges += d - k; else produits += k - d;
  }
  return { charges, produits };
}

/**
 * Les documents du mois (PR 8) : ceux déposés pour ce mois, et la balance du mois d'avant (utilisée pour le calcul). Chacun dit son état (actif, doublon écarté, autre mois, retiré),
 * s'il est lu (balance Excel), son format, et : pour une balance en doublon, ses totaux ; pour une balance d'un autre mois, le mois de sa période (relu dans le fichier gardé).
 * Aucune lecture n'est faite ici : un PDF de balance est lu au dépôt (PR 11), un bulletin PDF plus tard (PR 10).
 */
async function documentsDuMois(cx, env, documents, an, m) {
  const periode = premierDuMois(an, m), precedente = m > 1 ? premierDuMois(an, m - 1) : null;
  const choisis = documents.filter((d) => d.periode === periode || (precedente !== null && d.periode === precedente && d.genre === 'balance' && d.etat !== 'retire'));
  const sortie = [];
  for (const d of choisis) {
    const excel = estExcel(d);
    const enConcurrence = EN_CONCURRENCE.includes(d.etat) && documents.some((x) => EN_CONCURRENCE.includes(x.etat) && memeGroupe(x, d));
    let resume = null;
    if (enConcurrence && d.genre === 'balance' && d.lue) resume = await resumeBalance(cx, d.id);
    sortie.push({ id: d.id, genre: d.genre, nom: d.nom, etat: d.etat, format: excel ? 'xlsx' : 'pdf', lue: d.lue === true, mois: Number(d.periode.slice(5, 7)), depose_le: d.cree_le, retire_le: d.retire_le, doublon: enConcurrence, resume });
  }
  return sortie;
}

/** Le mois réel d'une balance Excel rangée « autre mois » (relu dans le fichier gardé), à la demande de la fenêtre des documents : jamais à chaque lecture de l'état. La période réelle sera gardée en base à la prochaine migration. */
export async function lireMoisDocument(cx, env, documentId) {
  const d = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d) throw refus(404, 'document_introuvable');
  if (d.etat !== 'autre_mois' || d.genre !== 'balance') return { mois_reel: null };
  try {
    const octets = await octetsDe(env, d.chemin);
    const fin = estExcel(d) ? lireBalance(octets, { nom: d.nom }).periode?.fin : (await periodeDuPdf(octets))?.fin;   // un PDF : la période, par le code seul (aucun appel IA)
    return { mois_reel: fin ? { annee: fin.annee, mois: fin.mois } : null };
  } catch { return { mois_reel: null }; }
}

export async function lireEtat(cx, env, { annee, mois }) {
  const an = annee ?? await anneeDuDernierFichier(cx);
  if (!an) return { aucun_fichier: true };
  const etat = await etatDuFichier(cx, env, an);
  if (!etat) return { aucun_fichier: true, annee: an };
  const [questions, documents, recap] = [await lire(cx, 'questions'), await lire(cx, 'documents_annee', [an]), await lire(cx, 'recapitulatif', [an])];
  // Le prochain mois à faire : celui qui suit le dernier mois validé OU le dernier mois qui a déjà des chiffres dans le fichier (le fichier tel que le client l'a déposé ; un fichier rendu en décembre est rempli jusqu'à l'automne : l'écran s'ouvre sur le mois suivant, jamais sur janvier).
  // Un mois compte comme « déjà fait » s'il a au moins 30 % des chiffres du mois le mieux rempli du fichier : un loyer ou une échéance isolée posée en décembre ne rend pas toute l'année « passée ».
  const parMois = new Map();
  for (const f of etat.classeur.lignes) if (!f.calculee) for (let mm = 1; mm <= 12; mm++) if (f.valeurs[mm] !== null && f.valeurs[mm] !== undefined && f.valeurs[mm] !== 0) parMois.set(mm, (parMois.get(mm) ?? 0) + 1);
  const plein = Math.max(0, ...parMois.values());
  const dejaRempli = [...parMois].filter(([, n]) => n >= Math.max(1, plein * 0.3)).map(([mm]) => mm);
  const valides = [...etat.base.mois.values()].filter((x) => x.etat === 'valide').map((x) => x.mois);
  let premierAFaire = Math.min(12, Math.max(0, ...valides, ...dejaRempli) + 1);
  // Un mois non validé où l'outil a déjà rangé des montants (balance, bulletin, main) est le mois EN COURS, même si le client a redéposé un fichier qui les contient : il reste à faire.
  for (const [cle, c] of etat.base.cases) {
    const mm = Number(String(cle).split(':')[1]);
    if (c.montant !== null && c.montant !== undefined && c.montant !== 0 && c.origine && !['fichier', 'fichier_client', 'vide'].includes(c.origine) && !valides.includes(mm)) premierAFaire = Math.min(premierAFaire, mm);
  }
  let m = mois;
  if (!m) m = premierAFaire;
  const rempli = remplirFichier(etat);
  const recalcule = rempli.octets === etat.octets ? etat.classeur : lireClasseur(rempli.octets);
  const duRecalcule = new Map(recalcule.lignes.map((l) => [l.ligne, l]));
  const balances = await balancesDuMois(cx, an, m, documents);
  const nonLues = await lignesAvecCompteNonLu(cx, an, m, etat.base, balances);
  const comptesQuestion = new Set(questions.filter((q) => q.etat === 'ouverte' && q.objet.startsWith('cpt:')).map((q) => q.objet.slice(4)));
  const ligneDuRang = etat.parRang;
  const affiches = moisAffiches(m);
  const genreDeDocument = new Map(documents.map((d) => [d.id, d.genre]));   // « Lu sur le bulletin » ou « Lu sur la balance » (PR 7)
  const corrections = await lire(cx, 'changements_mois', [an, m]);
  const codeDe = (motif) => Object.keys(MOTIFS).find((k) => MOTIFS[k] === motif) ?? null;
  /** La case d'un mois d'une ligne. Le motif exact (balance, compte…) n'est cherché que pour le mois choisi ; un autre mois vide dit seulement qu'il n'a pas de montant. */
  const caseDe = (f, b, mm) => {
    if (f.calculee) return { valeur: duRecalcule.get(f.ligne)?.valeurs[mm] ?? null, origine: 'calcul', valeur_lue: null, nb_changements: 0, question_ouverte: false };
    const c = b ? etat.base.cases.get(`${b.id}:${mm}`) : null;
    const questionOuverte = c?.questionOuverte === true || (!b);
    let valeur, origine;
    if (c) { valeur = c.montant ?? null; origine = valeur === null ? 'vide' : c.origine; } else { valeur = f.valeurs[mm] ?? null; origine = valeur === null ? 'vide' : 'fichier'; }
    const caseDuMois = { valeur, origine, valeur_lue: c?.valeurLue ?? null, valeur_lue_genre: genreDeDocument.get(c?.valeurLueDocument) ?? null, document_id: c?.valeurLueDocument ?? null, document_precedent_id: c?.valeurLueDocumentPrecedent ?? null, nb_changements: c?.nbChangements ?? 0, question_ouverte: questionOuverte };
    if (valeur === null) {
      const motif = m < premierAFaire ? (questionOuverte ? MOTIFS.ligne_douteuse : MOTIFS.mois_vide) : mm === m ? motifDeCase({ ligne: b ?? f, c, balances, mois: m, questionOuverte, comptesQuestion, nonLu: b ? nonLues.has(b.id) : false }) : (questionOuverte ? MOTIFS.ligne_douteuse : MOTIFS.mois_vide);
      caseDuMois.manque = { motif, code: codeDe(motif) };
    }
    return caseDuMois;
  };
  const en = etat.classeur.entete ?? { ligne: 1, textes: {}, colonneLibelle: null, derniereLigne: 1 };
  const colonnesCases = new Set(affiches.map((mm) => etat.classeur.colonnesMois[mm]));
  const lignes = etat.classeur.lignes.map((f) => {
    const b = ligneDuRang.get(f.ligne) ?? null;
    // Les autres colonnes du fichier (jamais celles des mois montrés, qui ont leur case) : lues dans le fichier REMPLI, pour que « 12 MOIS » et les totaux suivent les montants saisis.
    const dufichier = duRecalcule.get(f.ligne)?.autres ?? f.autres ?? {};
    const autres = Object.fromEntries(Object.entries(dufichier).filter(([col]) => col !== etat.classeur.colonneComptes && col !== en.colonneLibelle && !colonnesCases.has(col)));
    const base = { ligne: f.ligne, rubrique_ligne: f.rubriqueLigne, libelle: f.libelle, compte: f.compte ?? null, calculee: f.calculee === true, ligne_id: b?.id ?? null, etat: b?.etat ?? null, autres };
    const cases = Object.fromEntries(affiches.map((mm) => [mm, caseDe(f, b, mm)]));
    return { ...base, case: cases[m], cases };
  });
  const moisRow = etat.base.mois.get(m);
  // Styles et largeurs : toutes les colonnes montrées, à partir de la ligne d'en-tête.
  // TOUTES les colonnes du fichier du client (libellés, compte, « % CA », « 12 MOIS », les 12 mois, « TOTAL »…), dans l'ordre du fichier : l'écran ne laisse rien de côté ; seules les cases des mois montrés se corrigent.
  const lettres = [...new Set([en.colonneLibelle, etat.classeur.colonneComptes, ...Object.values(etat.classeur.colonnesMois), ...Object.keys(en.textes), ...etat.classeur.lignes.flatMap((f) => Object.keys(f.autres ?? {}))].filter(Boolean))].sort((x, y) => NUM_COL(x) - NUM_COL(y));
  const montrees = new Set(lettres);
  const HEX6 = /^#[0-9A-Fa-f]{6}$/;
  const propre = (st) => (st && typeof st === 'object' ? { ...st, ...(HEX6.test(st.fond) ? {} : { fond: undefined }), ...(HEX6.test(st.couleur) ? {} : { couleur: undefined }) } : st);
  const styles = Object.fromEntries(Object.entries(etat.classeur.styles).filter(([adresse]) => { const [, col, ligne] = /^([A-Z]+)(\d+)$/.exec(adresse) ?? []; return col && montrees.has(col) && Number(ligne) >= en.ligne && Number(ligne) <= en.derniereLigne; }).map(([a, st]) => [a, propre(st)]));
  return {
    annee: an, mois: m, mois_affiches: affiches, fichier: { id: etat.fichier.id, nom: etat.fichier.nom, depose_le: etat.fichier.cree_le },
    mois_etat: { etat: moisRow?.etat ?? 'ouvert', valide_le: moisRow?.valide_le ?? null, valide_par: moisRow?.valide_par ?? null, modifie_apres_validation: moisRow?.modifie_apres_validation === true },
    mois_valides: [...etat.base.mois.values()].filter((x) => x.etat === 'valide').map((x) => x.mois).sort((x, y) => x - y),
    rubriques: etat.classeur.rubriques.map((r) => ({ ligne: r.ligne, titre: r.titre })),
    entete: { ligne: en.ligne, derniere_ligne: en.derniereLigne, colonnes: lettres, colonne_libelle: en.colonneLibelle, colonne_compte: etat.classeur.colonneComptes ?? null, textes: Object.fromEntries(Object.entries(en.textes).filter(([c]) => montrees.has(c))) },
    lignes, styles, largeurs: Object.fromEntries(Object.entries(etat.classeur.largeurs).filter(([c]) => montrees.has(c))), fusions: etat.classeur.fusions, colonnes_mois: etat.classeur.colonnesMois,
    questions: questions.filter((q) => q.etat === 'ouverte').map((q) => ({ id: q.id, genre: q.genre, type: q.objet.startsWith('rapp:') ? q.objet.split(':')[1] : q.objet.startsWith('cpt:') ? 'compte' : q.objet.startsWith('mat:') ? 'matricule' : q.objet.startsWith('roles:') ? 'roles' : 'case', annee: q.objet.startsWith('roles:') ? Number(q.objet.slice(6)) : null, objet: q.objet.startsWith('cpt:') || q.objet.startsWith('mat:') ? q.objet.slice(4) : null, texte: q.texte, ligne_id: q.ligne_id, mois: q.mois })),
    // PR 9 : de quoi répondre aux questions sans changer d'écran (rôles des rubriques), ce que la balance du mois n'a pas pu ranger, et les lignes ajoutées sous un total.
    roles_rubriques: questions.some((q) => q.etat === 'ouverte' && q.objet === `roles:${an}`) ? etat.base.rubriques.map((r) => ({ cle: r.cle, titre: r.titre, role: r.role })) : [],
    non_range: await (async () => { const n = await nonRangesDuMois(cx, etat, an, m, documents); return { comptes: n.comptes, montant: n.montant }; })(),
    hors_total: etat.classeur.ecartsExistants.filter((e) => e.type === 'ligne_hors_somme').map((e) => ({ ligne: e.ligne, libelle: e.libelle ?? '', rubrique: e.titre ?? '', message: e.message })),
    documents: await documentsDuMois(cx, env, documents, an, m),
    // Les corrections du mois (PR 7) : tout changement de montant du mois, le plus récent d'abord, en centimes ; « qui » et « quand » viennent de la base.
    corrections: corrections.map((r) => ({ id: r.id, ligne_id: r.ligne_id, libelle: r.libelle ?? null, mois: r.mois, ancienne: centimes(r.ancienne), nouvelle: centimes(r.nouvelle), genre: r.genre, origine: r.origine, quand: r.cree_le, qui: r.cree_par, par_ou: r.par_ou })),
    recapitulatif: { cases_retouchees_en_attente: recap.length, cases: recap.map((r) => ({ changement_id: r.changement_id, ligne_id: r.ligne_id, mois: r.mois, ancienne: centimes(r.ancienne), nouvelle: centimes(r.nouvelle) })) },
    avertissements: rempli.refusees.length ? ['cases_non_ecrites'] : [],
  };
}

// ------------------------------------------------------------------ changer un montant, revenir à la valeur lue
export async function ligneDe(cx, ligneId) {
  const l = (await lire(cx, 'ligne_une', [ligneId]))[0];
  if (!l) throw refus(404, 'ligne_introuvable');
  return l;
}
/** Mois validé et pas de confirmation : la ligne du mois est lue VERROUILLÉE (`for update`), pour qu'une validation simultanée ne passe pas entre la garde et l'écriture. */
const moisValideNonConfirme = async (cx, annee, mois, confirme) => (await lire(cx, 'mois_etat_verrou', [annee, mois])).some((x) => x.etat === 'valide') && confirme !== true;

/** Confirmer un changement venu du fichier du client ; « revenir » réécrit une case : mêmes gardes que changer un montant. */
export async function confirmerFichier(cx, { changementId, reponse, confirme }) {
  if (reponse === 'revenir') {
    const c = (await lire(cx, 'changement_un', [changementId]))[0];
    if (c && await moisValideNonConfirme(cx, c.annee, c.mois, confirme)) return { ecrit: false, confirmation_requise: true, avertissements: ['mois_valide'] };
  }
  const r = await appeler(cx, 'f_confirmer_fichier', [changementId, reponse]);
  return { ecrit: true, avertissements: r.avertissements ?? [], changement_id: r.changement_id ?? null };
}

export async function changerMontant(cx, env, { ligneId, mois, montant, ancienneVue, confirme }) {
  const l = await ligneDe(cx, ligneId);
  if (await moisValideNonConfirme(cx, l.annee, mois, confirme)) return { ecrit: false, confirmation_requise: true, avertissements: ['mois_valide'] };
  const base = await chargerBase(cx, l.annee);
  const c = base.cases.get(`${ligneId}:${mois}`);
  let duFichier = null;
  if (!c) {
    const etat = await etatDuFichier(cx, env, l.annee);
    const b = etat?.base.lignes.find((x) => x.id === ligneId);
    duFichier = b && etat ? (etat.classeur.lignes.find((x) => x.ligne === b.ordre)?.valeurs[mois] ?? null) : null;
  }
  const courante = c ? (c.montant ?? null) : duFichier;
  const genre = courante === null ? 'saisie' : 'correction';
  const r = await appeler(cx, 'f_changer_montant', [ligneId, mois, euros(montant), genre, euros(ancienneVue), euros(duFichier), null, null]);
  return { ecrit: true, changement_id: r.changement_id ?? null, ancienne: centimes(r.ancienne), nouvelle: centimes(r.nouvelle), avertissements: r.avertissements ?? [] };
}
export async function revenirValeurLue(cx, env, { ligneId, mois, confirme }) {
  const l = await ligneDe(cx, ligneId);
  if (await moisValideNonConfirme(cx, l.annee, mois, confirme)) return { ecrit: false, confirmation_requise: true, avertissements: ['mois_valide'] };
  const r = await appeler(cx, 'f_revenir_valeur_lue', [ligneId, mois]);
  return { ecrit: true, changement_id: r.changement_id ?? null, ancienne: centimes(r.ancienne), nouvelle: centimes(r.nouvelle), avertissements: r.avertissements ?? [] };
}

/** PR 9 : les comptes de la balance du mois qui ne sont rangés sur aucune ligne (ou à égalité entre deux lignes), et leur montant (somme des valeurs absolues, en centimes). Rien n'est écrit. */
export async function nonRangesDuMois(cx, etat, annee, mois, documents = null) {
  const { courant, precedent } = await balancesDuMois(cx, annee, mois, documents);
  if (!courant || !(mois === 1 || precedent)) return { comptes: 0, montant: 0 };
  const calcul = calculerMois(await balanceDeDocument(cx, courant), precedent ? await balanceDeDocument(cx, precedent) : null, { mois, moisDebutExercice: 1 });
  const corr = (await lire(cx, 'correspondances', [annee])).filter((x) => x.genre === 'compte').map((x) => ({ compte: x.cle, ligneId: x.ligne_id }));
  const rg = ranger(calcul, etat.base.lignes.filter((l) => l.etat === 'active' && !l.calculee).map((l) => ({ id: l.id, ...(l.compte ? { numero: l.compte } : {}) })), corr);
  const montants = new Map(calcul.montants.map((x) => [String(x.compte), x.montant]));
  const comptes = [...rg.sansLigne.map((x) => String(x.compte)), ...rg.questions.map((q) => String(q.compte))].filter((c) => (montants.get(c) ?? 0) !== 0);   // un compte à zéro ne change aucun total : il n'est pas compté
  return { comptes: comptes.length, montant: comptes.reduce((t, c) => t + Math.abs(montants.get(c) ?? 0), 0) };
}

// ------------------------------------------------------------------ valider un mois : on avertit, on ne bloque pas
export async function validerMois(cx, env, { annee, mois }) {
  const etat = await etatDuFichier(cx, env, annee);
  if (!etat) throw refus(409, 'fichier_necessaire');
  const avertissements = [];
  let aSaisir = 0;
  for (const f of etat.classeur.lignes) {
    if (f.calculee) continue;
    const b = etat.parRang.get(f.ligne);
    const c = b ? etat.base.cases.get(`${b.id}:${mois}`) : null;
    if ((c ? c.montant : (f.valeurs[mois] ?? null)) === null) aSaisir += 1;
  }
  if (aSaisir) avertissements.push('cases_a_saisir');
  const { comptes: nonRanges, montant: montantNonRange } = await nonRangesDuMois(cx, etat, annee, mois);
  if (nonRanges) avertissements.push('montant_non_range');
  const r = await appeler(cx, 'f_valider_mois', [annee, mois]);
  return { annee, mois, cases_a_saisir: aSaisir, comptes_non_ranges: nonRanges, montant_non_range: montantNonRange, avertissements: [...new Set([...avertissements, ...(r.avertissements ?? [])])] };
}

// ------------------------------------------------------------------ répondre à une question
export async function repondreQuestion(cx, env, { questionId, reponse, confirme }) {
  const q = (await lire(cx, 'questions')).find((x) => x.id === questionId);
  if (!q) throw refus(404, 'question_introuvable');
  if (q.etat !== 'ouverte') throw refus(409, 'question_deja_repondue');
  if (reponse && typeof reponse === 'object' && reponse.sans_objet === true && Object.keys(reponse).length === 1) {
    await appeler(cx, 'f_repondre_question', [q.id, 'sans_objet', null]);
    return { avertissements: [] };
  }
  if (q.objet.startsWith('rapp:')) return repondreRapprochementQuestion(cx, env, q, reponse);
  /** Après le verrou de l'année : la question est relue (une réponse simultanée a pu la fermer). */
  const encoreOuverte = async () => { const x = (await lire(cx, 'questions')).find((y) => y.id === q.id); if (!x || x.etat !== 'ouverte') throw refus(409, 'question_deja_repondue'); };
  if (q.objet.startsWith('roles:')) {
    const annee = Number(q.objet.slice(6));
    await verrouiller(cx, annee);
    await encoreOuverte();
    const roles = reponse?.roles;
    if (!roles || typeof roles !== 'object' || Array.isArray(roles)) throw refus(400, 'reponse_invalide');
    const rubriques = await lire(cx, 'rubriques', [annee]);
    for (const [cle, role] of Object.entries(roles)) if (!ROLES_RUBRIQUES.includes(role) || !rubriques.some((r) => r.cle === cle)) throw refus(400, 'reponse_invalide');
    // « Enregistrer » sans rien choisir ferme la question avec tout en « Autre » : on le fait confirmer.
    const utiles = ['salaires_bruts', 'charges_salaires', 'administratif'];
    if (!rubriques.some((r) => utiles.includes(roles[r.cle] ?? r.role)) && confirme !== true) return { ecrit: false, confirmation_requise: true, avertissements: ['roles_tous_autre'] };
    for (const r of rubriques) if (roles[r.cle] && roles[r.cle] !== r.role) await appeler(cx, 'f_ajouter_rubrique', [annee, r.cle, r.titre, roles[r.cle], r.ordre]);
    await appeler(cx, 'f_repondre_question', [q.id, 'repondue', JSON.stringify({ roles })]);
    return { avertissements: [] };
  }
  if (q.objet.startsWith('mat:')) return repondreMatricule(cx, env, q, reponse, confirme);
  if (q.objet.startsWith('cpt:')) {
    const ligneId = reponse?.ligne_id;
    if (typeof ligneId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ligneId)) throw refus(400, 'reponse_invalide');
    const l0 = await ligneDe(cx, ligneId);
    await verrouiller(cx, l0.annee);
    await encoreOuverte();
    const l = await ligneDe(cx, ligneId);
    if (l.etat !== 'active' || l.calculee) throw refus(400, 'reponse_invalide');   // jamais une ligne partie ni une ligne calculée
    const docs = await lire(cx, 'documents_annee', [l.annee]);
    const avecBalance = (m) => docs.some((d) => d.genre === 'balance' && d.etat === 'actif' && d.periode === premierDuMois(l.annee, m));
    // Ranger un compte réécrit des montants dans tous les mois qui ont une balance (et le mois suivant de chacune) : un mois validé demande la confirmation, côté serveur, AVANT toute écriture.
    const conf = await confirmationDocument(cx, l.annee, Array.from({ length: 12 }, (_, i) => i + 1).filter(avecBalance).flatMap((m) => moisTouches('balance', m)), confirme);
    if (conf) return conf;
    const compte = q.objet.slice(4);
    const lignesAnnee = await lire(cx, 'lignes', [l.annee]);
    // Une ancienne correspondance de ce compte vers une ligne devenue « partie » (ou archivée) est archivée : sinon le compte ne pourrait plus être rangé nulle part.
    for (const c of (await lire(cx, 'correspondances', [l.annee])).filter((x) => x.genre === 'compte' && x.cle === compte && x.annee_debut === l.annee && x.ligne_id !== l.id)) {
      const autre = lignesAnnee.find((x) => x.id === c.ligne_id);
      if (!autre || autre.etat !== 'active') await appeler(cx, 'f_archiver_correspondance', [c.id]);
    }
    await appeler(cx, 'f_ajouter_correspondance', ['compte', compte, ligneId, l.annee]);
    await appeler(cx, 'f_repondre_question', [q.id, 'repondue', JSON.stringify({ ligne_id: ligneId })]);
    const avertissements = [];
    const base = await chargerBase(cx, l.annee);
    for (let m = 1; m <= 12; m += 1) if (avecBalance(m)) avertissements.push(...(await appliquerBalance(cx, l.annee, m, base, docs)).avertissements);
    return { avertissements: [...new Set(avertissements)] };
  }
  if (q.genre === 'correction_ou_nouveau_chiffre' && q.ligne_id && q.mois) {
    const choix = reponse?.choix;
    if (choix === 'nouveau_chiffre') {
      const l = await ligneDe(cx, q.ligne_id);
      if (await moisValideNonConfirme(cx, l.annee, q.mois, confirme)) return { ecrit: false, confirmation_requise: true, avertissements: ['mois_valide'] };
      const r = await appeler(cx, 'f_revenir_valeur_lue', [q.ligne_id, q.mois]); return { avertissements: r.avertissements ?? [] }; }
    if (choix === 'garder') { await appeler(cx, 'f_repondre_question', [q.id, 'repondue', JSON.stringify({ choix: 'garder' })]); return { avertissements: [] }; }
  }
  throw refus(400, 'reponse_invalide');
}

// ------------------------------------------------------------------ d'où vient un chiffre (le panneau à droite, PR 8)
/**
 * Le document d'où vient la valeur d'une case, et le calcul à écrire au-dessus : pour une balance, « cumul fin <mois> moins cumul fin <mois d'avant> » compte par compte (les soldes des deux documents).
 * `source` : 'document' (une valeur lue), 'main' (saisie ou corrigée à la main, sans valeur lue), 'fichier' (chiffre du fichier du client, sans valeur lue), 'aucune'. Une case corrigée à la main garde son document : `corrigee` dit que le chiffre affiché n'est plus la valeur lue.
 */
export async function lireOrigineCase(cx, { ligneId, mois }) {
  const l = await ligneDe(cx, ligneId);
  const c = (await chargerBase(cx, l.annee)).cases.get(`${ligneId}:${mois}`) ?? null;
  const lue = (await lire(cx, 'valeur_lue_une', [ligneId, mois]))[0] ?? null;
  const base = { ligne_id: ligneId, mois, valeur: c?.montant ?? null, valeur_lue: lue ? centimes(lue.montant) : null, nb_changements: c?.nbChangements ?? 0, reperes: [] };
  const corrigee = !!lue && c !== null && c.origine !== 'document' && c.origine !== 'vide';
  if (!lue) return { ...base, source: c && c.montant !== null ? (c.origine === 'main' ? 'main' : 'fichier') : 'aucune', corrigee: false, document: null, precedent: null, calcul: null };
  const documents = await lire(cx, 'documents_annee', [l.annee]);
  const unDocument = (id) => { const d = documents.find((x) => x.id === id); return d ? { id: d.id, genre: d.genre, nom: d.nom, format: estExcel(d) ? 'xlsx' : 'pdf' } : null; };
  const document = unDocument(lue.document_id), precedent = lue.document_precedent_id ? unDocument(lue.document_precedent_id) : null;
  let calcul = null;
  if (document?.genre === 'balance' && Array.isArray(lue.comptes) && lue.comptes.length) {
    const soldes = async (id) => new Map((await lire(cx, 'soldes', [id])).map((r) => { const d = centimes(r.debit) ?? 0, k = centimes(r.credit) ?? 0; return [r.compte, soldeDe(Number(r.compte[0]), d, k)]; }));
    const fin = await soldes(document.id), avant = precedent ? await soldes(precedent.id) : new Map();
    const comptes = lue.comptes.map((compte) => ({ compte, cumul: fin.get(compte) ?? 0, cumul_precedent: avant.get(compte) ?? 0 }));
    calcul = { comptes, total_cumul: comptes.reduce((t, x) => t + x.cumul, 0), total_precedent: comptes.reduce((t, x) => t + x.cumul_precedent, 0) };
  }
  // PR 12b : les cadres du chiffre LU sur le PDF d'où il vient (jamais celui du mois d'avant), déjà rangés à la lecture : une simple lecture de la table, le fichier n'est pas ouvert.
  const reperes = document && document.format === 'pdf' && (document.genre === 'bulletin' || document.genre === 'balance')
    ? await lireReperes(cx, { documentId: document.id, valeurLueId: document.genre === 'bulletin' ? lue.id : null, comptes: document.genre === 'balance' ? lue.comptes : null }) : [];
  return { ...base, source: 'document', corrigee, document, precedent, calcul, reperes };
}

// ------------------------------------------------------------------ télécharger, afficher, exporter
export async function telechargerFichier(cx, env, { annee }) {
  const an = annee ?? await anneeDuDernierFichier(cx);
  const etat = an ? await etatDuFichier(cx, env, an) : null;
  if (!etat) return { aucun_fichier: true };
  const r = remplirFichier(etat);
  return { annee: an, nom: etat.fichier.nom, contenu: r.octets.toString('base64'), avertissements: r.avertissements, cases_non_ecrites: r.refusees.length };
}
export async function lireDocument(cx, env, documentId) {
  const d = (await lire(cx, 'document_un', [documentId]))[0];
  if (!d) throw refus(404, 'document_introuvable');
  return { nom: d.nom, mime: d.mime ?? (d.chemin.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), contenu: (await octetsDe(env, d.chemin)).toString('base64') };
}
const LIMITE_EXPORT = 200_000;
export async function exporter(cx) {
  const t = {};
  for (const cle of ['fichiers', 'rubriques', 'lignes', 'cases', 'valeurs_lues', 'changements', 'confirmations', 'documents', 'mois', 'gestes', 'questions', 'correspondances']) {
    t[cle] = await lire(cx, `export_${cle}`);
    if (t[cle].length > LIMITE_EXPORT) throw refus(500, 'exportation_trop_grosse');
  }
  const m = (liste, ...champs) => liste.map((r) => { const o = { ...r }; for (const k of champs) o[k] = centimes(r[k]); return o; });
  t.cases = m(t.cases, 'montant', 'valeur_lue');
  t.valeurs_lues = m(t.valeurs_lues, 'montant');
  t.changements = m(t.changements, 'ancienne', 'nouvelle');
  t.fichiers = t.fichiers.map((f) => ({ ...f, taille: Number(f.taille) }));
  return t;
}
