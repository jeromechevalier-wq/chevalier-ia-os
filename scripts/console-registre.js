// Remplit le registre privé de la Console (fiche reglages_maison/registre_console de la base du CRM de Jérôme), à partir d'un fichier JSON PRIVÉ gardé hors du dépôt.
//
//   node scripts/console-registre.js --projet <id du projet du CRM> --fichier <chemin du fichier JSON privé>
//        valide le fichier et affiche un résumé SANS aucune valeur (essai à blanc : rien n'est écrit, rien n'est lu en ligne)
//   ... la même commande avec --oui                   écrit vraiment (remplace la fiche par la version validée : `espaces`, `batiments` recalculés, projets)
//   ... avec --oui --forcer                           écrit même si la validation a retiré des entrées ou s'il n'y a aucun espace (sinon : refus) ;
//                                                     --forcer ne lève JAMAIS les refus « ce n'est pas le CRM » et « un espace disparaîtrait »
//   ... avec --ajouter-appartements                   lit les identifiants de clients/* de l'immeuble lié et ajoute ceux qui manquent (appartements en service,
//                                                     créés avant la règle) ; essai à blanc par défaut (comptes seulement) ; avec --oui, écrit la fiche ET
//                                                     recopie la liste complétée dans le fichier privé (pour que le prochain lancement ne les perde pas)
//
// Garde-fous avant d'écrire (relecture Fable de la PR 771, puis liste des espaces du 28/11/2026) : (1) la fiche reglages_maison/maison du projet --projet doit
// avoir un champ projet_plateforme_lie non vide (sinon ce n'est pas le CRM de Jérôme : refus ; la valeur lue n'est jamais affichée) ; (2) un espace ne disparaît
// jamais : le script relit la fiche en ligne et refuse, même avec --forcer, si un identifiant présent en ligne manque dans le fichier, ou si un espace retiré
// revient avec un autre état (retirer = etat « retire » + retire_le) ; (3) sans --forcer, refus si la validation a retiré au moins une entrée ou s'il ne reste
// aucun espace ; (4) écriture avec précondition (currentDocument.updateTime lu juste avant) : si la fiche a changé entre-temps, Firestore refuse et le script
// s'arrête (« relance »).
//
// Forme du fichier (docs/console.md, section 12) : { "espaces": [ { "id", "genre": "os" | "immeuble" | "maison" | "appartement", "nom",
//   "etat": "en_service" | "en_construction" | "a_venir" | "retire", "batiment", "cree_le", "retire_le", (maisons :) "projets", "lecture_projet", "base" } ],
//   "projets_os": [ … ], "projets_immeuble": [ … ] }. L'ancienne forme ({ "batiments": [ … ] }) est encore lue : ses maisons deviennent des espaces.
// Mêmes validateurs que le serveur (functions/src/console/registre.js et espaces.js, sans dépendance) : une entrée invalide est retirée avec un motif, jamais écrite.
// Se lance depuis le Mac, avec le compte gcloud de Jérôme (gcloud auth print-access-token), comme scripts/donner-or-village.js : aucune clé, aucun secret dans ce fichier.
// Le dépôt est public : aucun nom de client, de projet ni d'adresse ici ; tout arrive par les arguments et le fichier privé.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validerRegistre, texteBorne, MOTIF_PROJET, COLLECTION_REGISTRE, DOCUMENT_REGISTRE } from '../functions/src/console/registre.js';
import { listerEspaces, batimentsDepuisEspaces } from '../functions/src/console/espaces.js';
import { nomSansTirets, MOTIF_ID_ANCIEN } from '../functions/src/securite/nom-espace.js';

/** Lit les arguments ; renvoie { projet, fichier, oui, forcer, ajouterAppartements } ou lance une erreur en français. */
export function lireArguments(args) {
  const r = { oui: false, forcer: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--oui') r.oui = true;
    else if (a === '--forcer') r.forcer = true;
    else if (a === '--ajouter-appartements') r.ajouterAppartements = true;
    else if (['--projet', '--fichier'].includes(a)) r[a.slice(2)] = args[++i] ?? '';
    else throw new Error(`argument inconnu : ${a}`);
  }
  if (!MOTIF_PROJET.test(r.projet || '')) throw new Error('--projet manquant ou invalide (identifiant du projet Firebase du CRM)');
  if (!r.fichier) throw new Error('--fichier manquant (chemin du fichier JSON privé)');
  return r;
}

/** Une valeur JSON au format REST de Firestore (textes, nombres entiers, booléens, null, listes, objets). */
export function versValeurFirestore(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isInteger(v)) return { integerValue: String(v) };
  if (typeof v === 'number') return { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(versValeurFirestore) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, versValeurFirestore(x)])) } };
}

/** La fiche à écrire : seulement la version validée (jamais une entrée refusée). */
export function ficheAEcrire(valide) {
  return {
    batiments: valide.batiments.map((b) => ({ cle: b.cle, nom: b.nom, genre: b.genre, etat: b.etat, projets: b.projets, ...(b.lecture_projet ? { lecture_projet: b.lecture_projet } : {}) })),
    projets_os: valide.projets_os,
    projets_immeuble: valide.projets_immeuble,
  };
}

/** Résumé SANS valeur : nombres et motifs (les motifs ne contiennent qu'un rang et une raison). */
export function resume(valide) {
  const parEtat = (e) => valide.batiments.filter((b) => b.etat === e).length;
  return [
    `Bâtiments valides : ${valide.batiments.length} (en service : ${parEtat('en_service')}, en construction : ${parEtat('en_construction')}, à venir : ${parEtat('a_venir')}).`,
    `Maisons avec un projet à lire : ${valide.batiments.filter((b) => b.lecture_projet).length}.`,
    `Projets notés : Chevalier IA OS ${valide.projets_os.length}, immeuble ${valide.projets_immeuble.length}.`,
    valide.motifs.length ? `Entrées retirées (${valide.motifs.length}) :\n${valide.motifs.map((m) => `  - ${m}`).join('\n')}` : 'Aucune entrée retirée.',
  ].join('\n');
}

/**
 * Garde-fou avant l'écriture : un texte d'erreur (sans aucune valeur) si le fichier validé ne doit pas être écrit, sinon null.
 * Refus sans --forcer : au moins une entrée retirée par la validation, ou aucun bâtiment ni espace valide (la fiche serait vidée).
 * `valide` : sortie de validerRegistre, ou de calculerFiche (qui ajoute `espaces`).
 */
export function refusAvantEcriture(valide, { forcer = false } = {}) {
  if (forcer) return null;
  if (valide.motifs.length) return `${valide.motifs.length} entrée(s) retirée(s) par la validation : corrige le fichier privé, ou ajoute --forcer pour écrire quand même la version validée. Rien n'a été écrit.`;
  if (!valide.batiments.length && !(valide.espaces?.length)) return 'aucun bâtiment valide (aucun espace) : la fiche serait vidée. Corrige le fichier privé, ou ajoute --forcer pour écrire quand même. Rien n\'a été écrit.';
  return null;
}

/**
 * Calcule ce qui sera écrit à partir du fichier : la liste des espaces validée (listerEspaces) et les bâtiments recalculés depuis elle (validerRegistre,
 * pour que consoleBatiments et consoleReleve lisent la même chose qu'avant). Rend { espaces, batiments, projets_os, projets_immeuble, motifs } ; ne lève jamais.
 */
export function calculerFiche(brut, options = {}) {
  const liste = listerEspaces(brut, options);
  const source = brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : {};
  const valide = validerRegistre({ batiments: batimentsDepuisEspaces(liste.espaces), projets_os: source.projets_os, projets_immeuble: source.projets_immeuble }, options);
  // Ancienne forme : listerEspaces a déjà donné les motifs de validerRegistre ; on n'ajoute que les nouveaux.
  const motifs = [...liste.motifs, ...valide.motifs.filter((m) => !liste.motifs.includes(m))];
  return { espaces: liste.espaces, batiments: valide.batiments, projets_os: valide.projets_os, projets_immeuble: valide.projets_immeuble, motifs };
}

/** La fiche à écrire (nouvelle forme) : les espaces validés, les bâtiments recalculés, les projets. */
export function ficheAEcrireEspaces(calcul) {
  return {
    espaces: calcul.espaces.map((e) => ({ ...e })),
    ...ficheAEcrire({ batiments: calcul.batiments, projets_os: calcul.projets_os, projets_immeuble: calcul.projets_immeuble }),
  };
}

/** Résumé SANS valeur de la liste des espaces : des comptes seulement. */
export function resumeEspaces(calcul) {
  const compte = (f) => calcul.espaces.filter(f).length;
  return `Espaces valides : ${calcul.espaces.length} (CRM : ${compte((e) => e.genre === 'os')}, immeuble : ${compte((e) => e.genre === 'immeuble')}, maisons : ${compte((e) => e.genre === 'maison')}, appartements : ${compte((e) => e.genre === 'appartement')} ; retirés : ${compte((e) => e.etat === 'retire')}, créés avant la règle : ${compte((e) => e.cree_le === null)}).`;
}

/** Identifiants bruts d'une fiche en ligne (avec leur état) : la liste `espaces` si elle existe, sinon les clés de l'ancienne forme. Rien n'est validé ici. */
export function idsEnLigne(brut) {
  if (!brut || typeof brut !== 'object') return [];
  if (Array.isArray(brut.espaces)) return brut.espaces.filter((e) => e && typeof e.id === 'string').map((e) => ({ id: e.id, etat: e.etat }));
  if (Array.isArray(brut.batiments)) return brut.batiments.filter((b) => b && typeof b.cle === 'string').map((b) => ({ id: b.cle, etat: b.etat }));
  return [];
}

/**
 * Un espace ne disparaît jamais : un texte d'erreur (sans valeur) si un identifiant présent en ligne manque dans ce qui serait écrit, ou si un espace retiré
 * en ligne revient avec un autre état ; sinon null. --forcer ne lève jamais ce refus.
 */
export function refusDisparition(brutEnLigne, espaces) {
  const ecrits = new Map(espaces.map((e) => [e.id, e]));
  const enLigne = idsEnLigne(brutEnLigne);
  const manquants = enLigne.filter((e) => !ecrits.has(e.id)).length;
  const revenus = enLigne.filter((e) => e.etat === 'retire' && ecrits.has(e.id) && ecrits.get(e.id).etat !== 'retire').length;
  if (manquants) return `${manquants} espace(s) présent(s) en ligne manque(nt) dans le fichier privé (ou y sont invalides) : un espace ne disparaît jamais (pour le retirer : etat « retire » et retire_le). --forcer ne lève pas ce refus. Rien n'a été écrit.`;
  if (revenus) return `${revenus} espace(s) retiré(s) en ligne reviendrai(en)t avec un autre état : un identifiant retiré n'est jamais réutilisé. --forcer ne lève pas ce refus. Rien n'a été écrit.`;
  return null;
}

/**
 * Ajoute les appartements de l'immeuble qui manquent à la liste brute des espaces (identifiants de clients/*, créés avant la règle). Une entrée qui existe
 * déjà en ligne pour cet identifiant est reprise telle quelle (elle garde sa date).
 * Rend { espaces, lus, dejaAppartement, prisAutreGenre, ajoutes, ignores } : seuls les comptes s'affichent. `prisAutreGenre` : un client de l'immeuble dont
 * l'identifiant est déjà pris par un espace d'un autre genre (CRM, immeuble, maison) : il n'est pas ajouté, mais il est compté pour être vu.
 */
export function ajouterAppartements(espacesBruts, clients, brutEnLigne = null) {
  const espaces = [...espacesBruts];
  const pris = new Map(espaces.filter((e) => e && typeof e.id === 'string').map((e) => [e.id, e]));
  const enLigne = new Map((Array.isArray(brutEnLigne?.espaces) ? brutEnLigne.espaces : []).filter((e) => e && typeof e.id === 'string').map((e) => [e.id, e]));
  let ajoutes = 0;
  let ignores = 0;
  let dejaAppartement = 0;
  let prisAutreGenre = 0;
  for (const c of clients) {
    if (pris.has(c.id)) {
      if (pris.get(c.id).genre === 'appartement') dejaAppartement += 1;
      else prisAutreGenre += 1;
      continue;
    }
    if (!MOTIF_ID_ANCIEN.test(c.id) || !nomSansTirets(c.id)) { ignores += 1; continue; }
    const deja = enLigne.get(c.id);
    espaces.push(deja ? { ...deja } : {
      id: c.id, nom_sans_tirets: nomSansTirets(c.id), genre: 'appartement', nom: texteBorne(c.nom) ?? c.id.slice(0, 80), etat: 'en_service', batiment: 'immeuble', cree_le: null, retire_le: null,
    });
    pris.set(c.id, espaces[espaces.length - 1]);
    ajoutes += 1;
  }
  return { espaces, lus: clients.length, dejaAppartement, prisAutreGenre, ajoutes, ignores };
}

/** Résumé SANS valeur de --ajouter-appartements : des comptes seulement. */
export const resumeAppartements = (r) => `Clients de l'immeuble lus : ${r.lus} ; déjà notés comme appartements : ${r.dejaAppartement} ; identifiant déjà pris par un espace d'un autre genre : ${r.prisAutreGenre}${r.prisAutreGenre ? ' (à regarder : non ajoutés)' : ''} ; appartements ajoutés : ${r.ajoutes} ; identifiants de clients illisibles ignorés : ${r.ignores}.`;

/** Écrit le fichier privé et lui donne les droits 600 (le mode de writeFileSync ne vaut qu'à la création d'un fichier). */
export function ecrireFichierPrive(chemin, texte) {
  writeFileSync(chemin, texte, { encoding: 'utf8', mode: 0o600 });
  chmodSync(chemin, 0o600);
}

const adresseFiche = (projet, document) => `https://firestore.googleapis.com/v1/projects/${projet}/databases/(default)/documents/${COLLECTION_REGISTRE}/${document}`;
const entetes = (jeton, projet) => ({ Authorization: `Bearer ${jeton}`, 'x-goog-user-project': projet, 'Content-Type': 'application/json' });

/** Une valeur au format REST de Firestore redevient une valeur JSON (inverse de versValeurFirestore). */
export function depuisValeurFirestore(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue?.values ?? []).map(depuisValeurFirestore);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue?.fields ?? {}).map(([k, x]) => [k, depuisValeurFirestore(x)]));
  return null;
}

/** Lit le champ projet_plateforme_lie de reglages_maison/maison (REST) : le texte, ou '' si la fiche ou le champ manque. Ne l'affiche jamais. */
export async function lireProjetLie({ projet, jeton, requete = fetch }) {
  const rep = await requete(adresseFiche(projet, 'maison'), { method: 'GET', headers: entetes(jeton, projet) });
  if (rep.status === 404) return '';
  if (rep.status !== 200) {
    const corps = await rep.json().catch(() => ({}));
    throw new Error(`lecture de la fiche de la maison refusée (${corps?.error?.status || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  }
  const corps = await rep.json().catch(() => ({}));
  const v = corps?.fields?.projet_plateforme_lie?.stringValue;
  return typeof v === 'string' ? v.trim() : '';
}

/** Lit la fiche du registre en ligne (REST) : { brut, updateTime } ; brut = null et updateTime = null si la fiche n'existe pas. */
export async function lireRegistreEnLigne({ projet, jeton, requete = fetch }) {
  const rep = await requete(adresseFiche(projet, DOCUMENT_REGISTRE), { method: 'GET', headers: entetes(jeton, projet) });
  if (rep.status === 404) return { brut: null, updateTime: null };
  const corps = await rep.json().catch(() => ({}));
  if (rep.status !== 200) throw new Error(`lecture du registre refusée (${corps?.error?.status || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  return { brut: depuisValeurFirestore({ mapValue: { fields: corps?.fields ?? {} } }), updateTime: typeof corps?.updateTime === 'string' ? corps.updateTime : null };
}

/** Message unique quand la précondition échoue : quelqu'un a écrit entre la lecture et l'écriture. */
export const TEXTE_FICHE_CHANGEE = 'la fiche a changé entre-temps : relance. Rien d\'autre n\'a été écrit.';
const STATUTS_CONFLIT = Object.freeze(['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'NOT_FOUND', 'ABORTED']);

/**
 * Écrit la fiche du registre (REST) AVEC précondition : currentDocument.updateTime=<updateTime lu juste avant>, ou currentDocument.exists=false si la fiche
 * n'existait pas. `champs` : les seuls champs à écrire (updateMask) ; sans `champs`, toute la fiche est remplacée.
 */
export async function ecrireRegistre({ projet, jeton, fiche, updateTime = null, champs = null, requete = fetch }) {
  const params = new URLSearchParams();
  for (const c of champs ?? []) params.append('updateMask.fieldPaths', c);
  if (updateTime) params.append('currentDocument.updateTime', updateTime);
  else params.append('currentDocument.exists', 'false');
  const rep = await requete(`${adresseFiche(projet, DOCUMENT_REGISTRE)}?${params}`, {
    method: 'PATCH', headers: entetes(jeton, projet), body: JSON.stringify({ fields: versValeurFirestore(fiche).mapValue.fields }),
  });
  if (rep.status !== 200) {
    const corps = await rep.json().catch(() => ({}));
    const statut = corps?.error?.status;
    if (STATUTS_CONFLIT.includes(statut)) throw new Error(TEXTE_FICHE_CHANGEE);
    throw new Error(`écriture refusée (${statut || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  }
}

/** Liste les clients de l'immeuble (REST, collection clients du projet lié) : [{ id, nom }]. Jamais affichée. */
export async function listerClientsImmeuble({ projet, jeton, requete = fetch }) {
  const clients = [];
  let page = '';
  for (let tour = 0; tour < 50; tour++) {
    const params = new URLSearchParams({ pageSize: '300', 'mask.fieldPaths': 'nom' });
    if (page) params.set('pageToken', page);
    const rep = await requete(`https://firestore.googleapis.com/v1/projects/${projet}/databases/(default)/documents/clients?${params}`, { method: 'GET', headers: entetes(jeton, projet) });
    const corps = await rep.json().catch(() => ({}));
    if (rep.status !== 200) throw new Error(`lecture des clients de l'immeuble refusée (${corps?.error?.status || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
    for (const d of corps?.documents ?? []) {
      const id = String(d?.name ?? '').split('/').pop();
      if (id) clients.push({ id, nom: d?.fields?.nom?.stringValue ?? null });
    }
    page = corps?.nextPageToken ?? '';
    if (!page) break;
  }
  return clients;
}

/**
 * Accès au registre par défaut (compte gcloud de Jérôme) pour scripts/plateforme/nouveau-client.js : branché SEULEMENT dans le point d'entrée en ligne de
 * commande (scripts/nouveau-client.js), jamais dans un test. Le jeton est demandé une seule fois, au premier besoin. La réservation n'écrit que le champ `espaces`.
 */
export function accesRegistreParDefaut({ lireJeton = () => execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim() } = {}) {
  let jeton = null;
  const j = () => (jeton ??= lireJeton());
  return {
    lireProjetLie: (projet) => lireProjetLie({ projet, jeton: j() }),
    lireRegistre: (projet) => lireRegistreEnLigne({ projet, jeton: j() }),
    ecrireRegistre: (projet, { espaces, updateTime }) => ecrireRegistre({ projet, jeton: j(), fiche: { espaces }, updateTime, champs: ['espaces'] }),
  };
}

/**
 * Le déroulé complet ; tout ce qui touche le réseau ou le disque se remplace dans les tests (aucun appel réseau dans les tests).
 * `lireFichier` / `ecrireFichier` : le fichier privé ; `lireJeton` : () => jeton gcloud ; `lireLie`, `lireEnLigne`, `ecrire`, `listerClients` : voir
 * lireProjetLie, lireRegistreEnLigne, ecrireRegistre, listerClientsImmeuble ; `afficher` : (texte) => void.
 * Rend 'essai', 'ecrit' ; lance une erreur en français (sans valeur) en cas de refus.
 */
export async function principal(args, {
  lireFichier = (chemin) => readFileSync(chemin, 'utf8'),
  ecrireFichier = ecrireFichierPrive,
  lireJeton = () => execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim(),
  lireLie = lireProjetLie, lireEnLigne = lireRegistreEnLigne, ecrire = ecrireRegistre, listerClients = listerClientsImmeuble,
  afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  let brut;
  try { brut = JSON.parse(lireFichier(a.fichier)); } catch { throw new Error('fichier illisible ou JSON invalide'); }
  const essai = calculerFiche(brut, { projetCourant: a.projet });
  afficher(resume(essai));
  afficher(resumeEspaces(essai));
  if (!a.oui && !a.ajouterAppartements) { afficher('Essai à blanc : rien n\'a été écrit. Ajoute --oui pour écrire.'); return 'essai'; }
  const jeton = lireJeton();
  // (1) Le projet visé est-il bien le CRM de Jérôme ? Seul lui a un immeuble lié dans sa fiche de maison.
  const projetImmeuble = await lireLie({ projet: a.projet, jeton });
  if (!projetImmeuble) throw new Error('le projet --projet n\'a pas de projet lié dans sa fiche de maison : ce n\'est pas le CRM de Jérôme. Rien n\'a été écrit.');
  let enLigne = null;
  let complete = null;
  if (a.ajouterAppartements) {
    // Les appartements de l'immeuble qui manquent (identifiants jamais affichés : des comptes seulement).
    enLigne = await lireEnLigne({ projet: a.projet, jeton });
    const depart = Array.isArray(brut?.espaces) ? brut.espaces : listerEspaces(brut, { projetCourant: a.projet }).espaces;
    const r = ajouterAppartements(depart, await listerClients({ projet: projetImmeuble, jeton }), enLigne.brut);
    afficher(resumeAppartements(r));
    complete = { ...(brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : {}), espaces: r.espaces };
    delete complete.batiments; // la nouvelle forme fait foi ; les bâtiments sont recalculés à l'écriture
    brut = complete;
  }
  // (2) Nouvelle validation avec le projet de l'immeuble (une maison ne peut pas le lire).
  const valide = calculerFiche(brut, { projetCourant: a.projet, projetImmeuble });
  if (complete || valide.motifs.length !== essai.motifs.length) { afficher(resume(valide)); afficher(resumeEspaces(valide)); }
  if (!a.oui) { afficher('Essai à blanc : rien n\'a été écrit. Ajoute --oui pour écrire.'); return 'essai'; }
  // (3) Un espace ne disparaît jamais (même avec --forcer).
  enLigne ??= await lireEnLigne({ projet: a.projet, jeton });
  const disparition = refusDisparition(enLigne.brut, valide.espaces);
  if (disparition) throw new Error(disparition);
  // (4) Entrées retirées par la validation ou fiche vide : refus sans --forcer.
  const refus = refusAvantEcriture(valide, { forcer: a.forcer });
  if (refus) throw new Error(refus);
  const fiche = ficheAEcrireEspaces(valide);
  await ecrire({ projet: a.projet, jeton, fiche, updateTime: enLigne.updateTime });
  if (complete) ecrireFichier(a.fichier, `${JSON.stringify(complete, null, 2)}\n`);
  afficher(`Fait : registre écrit (${fiche.espaces.length} espaces, ${fiche.batiments.length} bâtiments).${complete ? ' Le fichier privé a reçu la liste complétée.' : ''}`);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
