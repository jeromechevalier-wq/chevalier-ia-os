// Crée (ou renomme) dans le projet Google d'une maison l'alerte e-mail « écriture refusée » de la base (Cloud Monitoring, journaux de Cloud SQL).
//
//   node scripts/maison/alerte-refus.js --projet <projet de la maison> --espace <identifiant de l'espace> --courriel <adresse>
//        (ou --courriel-fichier <chemin d'un fichier privé hors du dépôt, dont la première ligne est l'adresse>)
//        essai à blanc : lit l'existant (lecture seule) et dit ce qui serait fait, SANS aucune valeur (ni projet, ni adresse, ni identifiant)
//   ... la même commande avec --oui                    crée ce qui manque : (1) le canal e-mail (réutilise un canal e-mail actif à la même adresse),
//                                                      (2) la politique « <espace> - base - écriture refusée » ; trouvée sous l'ancien nom : renommée
//   ... avec --oui --mettre-a-jour                     corrige aussi une politique en place qui diffère du modèle (un seul PATCH)
//
// Jamais de suppression. Deux politiques trouvées (ancien et nouveau nom, ou deux fois le même nom) : refus, rien n'est écrit.
// Prérequis vérifié avant tout : l'API Monitoring est active dans le projet (sinon arrêt ; le script ne l'active jamais).
// API REST de Monitoring v3 avec l'en-tête x-goog-user-project (obligatoire avec un compte personnel), pas gcloud beta/alpha
// (bloqués à attendre l'installation d'un composant, docs/etude-une-maison-par-client.md §4.4).
//
// Le jeton se remplace (`lireJeton`) : par défaut `gcloud auth print-access-token` (compte de Jérôme sur le Mac, comme scripts/console-registre.js) ;
// le futur script « nouvelle maison » ou un workflow GitHub pourra en passer un autre. Toutes les requêtes passent par `requete` (remplacée dans les tests).
//
// Dépendances sans dépendance : functions/src/console/registre.js (MOTIF_PROJET), functions/src/securite/nom-espace.js (nomPourNommer),
// scripts/maison/alerte-refus-modele.js (le modèle de l'alerte, partagé avec le robot mensuel).
// Dépôt public : aucun projet, aucune adresse, aucun identifiant ici ; tout arrive par les arguments ou le fichier privé.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOTIF_PROJET } from '../../functions/src/console/registre.js';
import { nomPourNommer } from '../../functions/src/securite/nom-espace.js';
import { ANCIEN_NOM_POLITIQUE, nomPolitique, canalAttendu, politiqueAttendue, comparerPolitique, nomNormalise, memeFiltre, CHAMP_DE_DIFFERENCE } from './alerte-refus-modele.js';

export const MONITORING = 'https://monitoring.googleapis.com/v3';
export const SERVICE_USAGE = 'https://serviceusage.googleapis.com/v1';
export const MOTIF_COURRIEL = /^[^\s@"<>]+@[^\s@"<>]+\.[^\s@"<>]+$/;
/** Ordre des champs dans le masque de mise à jour (seuls ceux qui diffèrent y sont mis). */
export const ORDRE_CHAMPS = Object.freeze(['displayName', 'conditions', 'alertStrategy', 'enabled', 'notificationChannels']);
export const MESSAGE_ATTENTE = "Attendre quelques minutes avant d'essayer (le 28/11/2026, un essai 18 secondes après la création n'a rien envoyé).";
const MAX_PAGES = 20;

/** Lit les arguments ; renvoie { projet, espace, courriel, courrielFichier, oui, mettreAJour } ou lance une erreur en français (sans valeur). */
export function lireArguments(args) {
  const r = { oui: false, mettreAJour: false };
  const AVEC_VALEUR = { '--projet': 'projet', '--espace': 'espace', '--courriel': 'courriel', '--courriel-fichier': 'courrielFichier' };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--oui') r.oui = true;
    else if (a === '--mettre-a-jour') r.mettreAJour = true;
    else if (AVEC_VALEUR[a]) r[AVEC_VALEUR[a]] = args[++i] ?? '';
    else throw new Error('argument inconnu');
  }
  if (!MOTIF_PROJET.test(r.projet || '')) throw new Error('--projet manquant ou invalide (identifiant du projet Google de la maison)');
  if (!nomPourNommer(r.espace)) throw new Error("--espace manquant ou invalide (identifiant de l'espace)");
  if (!r.courriel && !r.courrielFichier) throw new Error('--courriel ou --courriel-fichier manquant (adresse qui reçoit les alertes)');
  if (r.courriel && r.courrielFichier) throw new Error('--courriel et --courriel-fichier : un seul des deux');
  if (r.mettreAJour && !r.oui) throw new Error('--mettre-a-jour va avec --oui');
  return r;
}

/** L'adresse : l'argument, ou la première ligne non vide du fichier privé. Erreur sans valeur si elle n'a pas la forme d'une adresse. */
export function lireAdresse(a, lireFichier) {
  let adresse = a.courriel;
  if (a.courrielFichier) {
    try { adresse = String(lireFichier(a.courrielFichier)).split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? ''; } catch { throw new Error('fichier de l\'adresse illisible'); }
  }
  if (!MOTIF_COURRIEL.test(adresse || '')) throw new Error("l'adresse e-mail n'a pas la forme d'une adresse");
  return adresse;
}

/** Jeton par défaut : `gcloud auth print-access-token`, sans jamais recopier le texte de gcloud (il peut nommer un compte). */
export function lireJetonGcloud({ executer = execFileSync } = {}) {
  try {
    return String(executer('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
  } catch {
    throw new Error("jeton illisible (gcloud) : rien n'a été lu ni écrit");
  }
}

/** Le masque de mise à jour : seulement les champs qui diffèrent (et le nom s'il faut renommer). */
export function masqueMiseAJour(differences, { renommer = false } = {}) {
  const champs = new Set(differences.map((d) => CHAMP_DE_DIFFERENCE[d]).filter(Boolean));
  if (renommer) champs.add('displayName');
  return ORDRE_CHAMPS.filter((c) => champs.has(c));
}

/** Les canaux à garder : ceux déjà branchés sur la politique, plus le nôtre, sans doublon (jamais moins). */
export function canauxGardes(existante, canal) {
  const deja = Array.isArray(existante?.notificationChannels) ? existante.notificationChannels.filter((c) => typeof c === 'string') : [];
  return [...new Set([...deja, ...(canal ? [canal] : [])])];
}

/** Requête REST par défaut (fetch). Rend { statut, json } ; ne lève que sur une panne réseau. */
export async function requeteParDefaut({ methode, url, corps, jeton, projet }) {
  const r = await fetch(url, {
    method: methode,
    headers: { authorization: `Bearer ${jeton}`, 'x-goog-user-project': projet, ...(corps ? { 'content-type': 'application/json' } : {}) },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
  });
  let json = null;
  try { json = await r.json(); } catch { json = null; }
  return { statut: r.status, json };
}

const RAISONS = { 400: 'requête refusée', 401: 'jeton refusé', 403: 'accès refusé', 404: 'introuvable', 409: 'conflit', 429: 'trop de requêtes' };
/** Message d'erreur SANS valeur (jamais le corps de la réponse, qui peut contenir le projet). */
export function echec(quoi, statut) {
  return new Error(`${quoi} : Google a répondu ${statut} (${RAISONS[statut] ?? 'erreur'}). Rien de plus n'a été écrit.`);
}

/** Lit toutes les pages d'une liste de Monitoring (`cle` : notificationChannels ou alertPolicies). */
export async function listerTout({ requete, jeton, projet, chemin, cle }) {
  const tous = [];
  let page = '';
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = `${MONITORING}/projects/${projet}/${chemin}?pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`;
    const r = await requete({ methode: 'GET', url, jeton, projet });
    if (r.statut !== 200) throw echec(`lecture des ${chemin === 'notificationChannels' ? 'canaux' : 'politiques'}`, r.statut);
    tous.push(...(Array.isArray(r.json?.[cle]) ? r.json[cle] : []));
    page = r.json?.nextPageToken || '';
    if (!page) return tous;
  }
  throw new Error('liste trop longue (plus de 20 pages) : rien n\'a été écrit');
}

/**
 * Ce qu'il faut faire, calculé sans rien écrire. Rend { canal: { etat, existant? }, politique: { etat, existante?, differences } } :
 * canal.etat : 'en_place' | 'a_creer' ; politique.etat : 'a_creer' | 'identique' | 'a_renommer' | 'differente' ; ou lance une erreur (doublon, canal désactivé).
 */
export function planifier({ projet, espace, adresse, canaux, politiques }) {
  const nouveau = nomPolitique(espace);
  // Noms comparés en forme NFC et sans espace au bord : un accent écrit en deux caractères ne doit pas donner un doublon.
  const parNouveau = politiques.filter((p) => nomNormalise(p?.displayName) === nomNormalise(nouveau));
  const parAncien = politiques.filter((p) => nomNormalise(p?.displayName) === nomNormalise(ANCIEN_NOM_POLITIQUE));
  if (parNouveau.length + parAncien.length > 1) {
    throw new Error("deux politiques trouvées (ancien et nouveau nom, ou deux fois le même nom) : rien n'a été écrit. Garder une seule alerte à la main dans la console, puis relancer.");
  }
  const existante = parNouveau[0] ?? parAncien[0] ?? null;
  const memeAdresse = (c) => c?.type === 'email' && typeof c?.labels?.email_address === 'string' && c.labels.email_address.toLowerCase() === adresse.toLowerCase();
  const candidats = canaux.filter(memeAdresse);
  const actifs = candidats.filter((c) => c.enabled !== false);
  // Préférer le canal déjà branché sur la politique trouvée.
  const deLaPolitique = existante ? actifs.find((c) => (existante.notificationChannels ?? []).includes(c.name)) : null;
  const canalExistant = deLaPolitique ?? actifs[0] ?? null;
  if (!canalExistant && candidats.length) {
    throw new Error("un canal e-mail à cette adresse existe mais il est désactivé : rien n'a été écrit. Le réactiver à la main dans la console (ou le dire à Jérôme), puis relancer.");
  }
  const canal = canalExistant ? { etat: 'en_place', existant: canalExistant } : { etat: 'a_creer' };
  if (!existante) {
    // Dernier filet contre un doublon : une alerte au même filtre, sous un nom que le script ne reconnaît pas.
    if (politiques.some((p) => memeFiltre(p, projet))) {
      throw new Error("une alerte avec le même filtre existe sous un autre nom : rien n'a été écrit. La renommer à la main dans la console (ou le dire à Jérôme), puis relancer.");
    }
    return { canal, politique: { etat: 'a_creer', differences: [] } };
  }
  const attendue = politiqueAttendue({ projet, espace, canal: canalExistant?.name ?? null });
  const differences = comparerPolitique(existante, attendue).filter((d) => d !== 'nom différent');
  if (!canalExistant && !differences.includes('canal absent')) differences.push('canal absent');
  const etat = existante.displayName !== nouveau ? 'a_renommer' : differences.length ? 'differente' : 'identique';
  return { canal, politique: { etat, existante, differences } };
}

/** Lignes d'affichage du plan, SANS aucune valeur. */
export function lignesPlan(plan, { mettreAJour = false } = {}) {
  const l = [`canal e-mail : ${plan.canal.etat === 'en_place' ? 'déjà en place' : 'à créer'}`];
  const p = plan.politique;
  if (p.etat === 'a_creer') l.push('politique : à créer');
  else if (p.etat === 'identique') l.push('politique : déjà en place, identique');
  else if (p.etat === 'a_renommer') l.push('politique : à renommer (trouvée sous l\'ancien nom)');
  else l.push('politique : déjà en place, différente du modèle');
  if (p.differences?.length) {
    l.push(`  différences : ${p.differences.join(', ')}`);
    if (!mettreAJour) l.push('  (corrigées seulement avec --oui --mettre-a-jour)');
  }
  return l;
}

/**
 * Le déroulé complet ; tout ce qui touche le réseau ou le disque se remplace dans les tests (aucun appel réseau, aucun gcloud).
 * `lireJeton` : () => jeton ; `requete` : ({ methode, url, corps, jeton, projet }) => { statut, json } ; `lireFichier` ; `afficher`.
 * Rend 'essai', 'rien' ou 'ecrit' ; lance une erreur en français (sans valeur) en cas de refus.
 */
export async function principal(args, {
  lireJeton = lireJetonGcloud,
  requete = requeteParDefaut,
  lireFichier = (chemin) => readFileSync(chemin, 'utf8'),
  afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  const adresse = lireAdresse(a, lireFichier);
  const { projet, espace } = a;
  const jeton = lireJeton();
  if (!jeton) throw new Error('aucun jeton : rien n\'a été lu ni écrit');

  // Prérequis : l'API Monitoring est active (jamais activée en douce).
  const api = await requete({ methode: 'GET', url: `${SERVICE_USAGE}/projects/${projet}/services/monitoring.googleapis.com`, jeton, projet });
  if (api.statut !== 200) throw echec("vérification de l'API Monitoring", api.statut);
  if (api.json?.state !== 'ENABLED') {
    throw new Error("l'API Monitoring n'est pas active dans ce projet : rien n'a été écrit. L'activer d'abord (accord de Jérôme), puis relancer.");
  }

  const canaux = await listerTout({ requete, jeton, projet, chemin: 'notificationChannels', cle: 'notificationChannels' });
  const politiques = await listerTout({ requete, jeton, projet, chemin: 'alertPolicies', cle: 'alertPolicies' });
  const plan = planifier({ projet, espace, adresse, canaux, politiques });
  for (const ligne of lignesPlan(plan, { mettreAJour: a.mettreAJour })) afficher(ligne);

  if (!a.oui) { afficher("Essai à blanc : rien n'a été écrit. Ajoute --oui pour écrire."); return 'essai'; }

  let ecrit = false;
  // (1) Le canal e-mail.
  let nomDuCanal = plan.canal.existant?.name ?? null;
  const p = plan.politique;
  // Un canal neuf ne sert que si la politique le reçoit : création de la politique, ou mise à jour demandée.
  const canalUtile = p.etat === 'a_creer' || a.mettreAJour;
  if (plan.canal.etat === 'a_creer' && !canalUtile) afficher("Canal e-mail non créé : la politique en place ne le recevrait pas sans --mettre-a-jour.");
  if (plan.canal.etat === 'a_creer' && canalUtile) {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/notificationChannels`, corps: canalAttendu({ adresse, espace }), jeton, projet });
    if (r.statut !== 200) throw echec('création du canal e-mail', r.statut);
    if (typeof r.json?.name !== 'string' || !r.json.name) throw new Error("création du canal e-mail : Google n'a pas rendu le nom du canal. Rien d'autre n'a été écrit ; relancer l'essai à blanc pour voir si le canal existe.");
    nomDuCanal = r.json.name;
    ecrit = true;
    afficher('Fait : canal e-mail créé.');
  }

  // (2) La politique.
  const attendue = politiqueAttendue({ projet, espace, canal: nomDuCanal });
  if (p.etat === 'a_creer') {
    const r = await requete({ methode: 'POST', url: `${MONITORING}/projects/${projet}/alertPolicies`, corps: attendue, jeton, projet });
    if (r.statut !== 200) throw echec('création de la politique', r.statut);
    ecrit = true;
    afficher('Fait : politique créée.');
  } else if (p.etat !== 'identique') {
    if (a.mettreAJour && p.differences.length) {
      // Seulement les champs qui diffèrent ; les canaux déjà branchés restent (jamais moins).
      const masque = masqueMiseAJour(p.differences, { renommer: p.etat === 'a_renommer' });
      const corps = { ...attendue, notificationChannels: canauxGardes(p.existante, nomDuCanal) };
      const r = await requete({ methode: 'PATCH', url: `${MONITORING}/${p.existante.name}?updateMask=${masque.join(',')}`, corps, jeton, projet });
      if (r.statut !== 200) throw echec('mise à jour de la politique', r.statut);
      ecrit = true;
      afficher(`Fait : politique ${p.etat === 'a_renommer' ? 'renommée et ' : ''}mise à jour.`);
    } else if (p.etat === 'a_renommer') {
      const r = await requete({ methode: 'PATCH', url: `${MONITORING}/${p.existante.name}?updateMask=displayName`, corps: { displayName: attendue.displayName }, jeton, projet });
      if (r.statut !== 200) throw echec('renommage de la politique', r.statut);
      ecrit = true;
      afficher('Fait : politique renommée.');
      if (p.differences.length) afficher('Les différences listées restent : relancer avec --oui --mettre-a-jour pour les corriger (le dire à Jérôme).');
    } else {
      afficher('Politique différente du modèle : rien n\'a été changé sans --mettre-a-jour.');
    }
  }

  if (!ecrit) { afficher("Rien à faire : tout est déjà en place."); return 'rien'; }
  afficher(MESSAGE_ATTENTE);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}
