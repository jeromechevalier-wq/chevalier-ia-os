// Réserve des modules d'une maison à ses seuls titulaires (16/12/2026) : écrit le champ `modules_jerome_seul` de reglages_maison/ecran (docs/activer-desactiver-modules.md).
// Consigne de Jérôme : cacher un module (par exemple les Achats) chez un client, mais continuer à l'afficher pour lui quand il est connecté. Pour n'importe quel module et n'importe quelle maison.
//
//   node scripts/modules-jerome-seul.js --projet <id du projet de la maison> --modules a,b,c     essai à blanc : vérifie et dit ce qui changerait, rien n'est écrit
//   ... la même commande avec --oui                                                         écrit vraiment (seulement le champ `modules_jerome_seul`)
//   ... --retirer [--oui]                                                                   retire le champ (plus aucun module réservé)
//   ... --afficher                                                                          montre les modules réservés aujourd'hui (aucune écriture)
//   ... --forcer                                                                            accepte une réservation PARTIELLE du bloc Achats (1 à 4 des 5 modules)
//
// Refus (rien n'est écrit) : « console » ou module inconnu ; fiche ecran absente ; fiche ecran SANS champ `modules` (le réglage n'y agirait pas) ; comptes_jerome_seul vide dans
// ecran OU dans reglages_maison/maison (personne ne verrait plus le module) ; réservation partielle du bloc Achats sans --forcer ; fiche changée entre la lecture et l'écriture
// (précondition updateTime). Avertissements (sans refus) : les deux listes comptes_jerome_seul diffèrent (des NOMBRES seulement) ; un module visible dépend d'un module réservé
// (il sera caché aussi) ; un groupe du menu n'est réservé qu'en partie.
// Écriture : PATCH avec updateMask=modules_jerome_seul (un update, jamais un set : les autres champs ne bougent pas). Le résumé n'affiche jamais une adresse ni une valeur
// personnelle : des identifiants de modules et des nombres. Se lance depuis le Mac avec le compte gcloud de Jérôme (gcloud auth print-access-token) ; aucune clé dans ce fichier.
// Le dépôt est public : aucun nom de client ni de projet ici ; tout arrive par les arguments.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MODULES_DECLARES, GROUPES_MENU, moduleDeclare, verifierActivation } from '../js/os/registre.js';
import { lireModulesMaison, lireModulesJeromeSeul, modulesReservesEffectifs, MODULES_ACHATS } from '../js/os/maison-modules.js';
import { versValeurFirestore, depuisValeurFirestore } from './console-registre.js';

export const CHAMP = 'modules_jerome_seul';
const MOTIF_PROJET = /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/;

/** Lit les arguments : { projet, modules?, retirer, afficher, oui, forcer } ; lance une erreur en français. */
export function lireArguments(args) {
  const r = { oui: false, forcer: false, retirer: false, afficher: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--oui') r.oui = true;
    else if (a === '--forcer') r.forcer = true;
    else if (a === '--retirer') r.retirer = true;
    else if (a === '--afficher') r.afficher = true;
    else if (a === '--projet') r.projet = args[++i] ?? '';
    else if (a === '--modules') r.modules = [...new Set(String(args[++i] ?? '').split(',').map((x) => x.trim()).filter(Boolean))];
    else throw new Error(`argument inconnu : ${a}`);
  }
  if (!MOTIF_PROJET.test(r.projet || '')) throw new Error('--projet manquant ou invalide (identifiant du projet Firebase de la maison)');
  const choix = [r.modules !== undefined, r.retirer, r.afficher].filter(Boolean).length;
  if (choix !== 1) throw new Error('il faut UNE seule demande : --modules a,b,c, --retirer ou --afficher');
  if (r.modules !== undefined && !r.modules.length) throw new Error('--modules attend au moins un identifiant de module (séparés par des virgules)');
  return r;
}

/** Refus « module inconnu ou Console » : un texte (sans valeur personnelle), ou null. */
export function refusModules(modules) {
  if (modules.includes('console')) return 'la Console ne se réserve pas par ce réglage (elle est déjà réservée au titulaire). Rien n\'a été écrit.';
  const inconnus = modules.filter((id) => !moduleDeclare(id));
  if (inconnus.length) return `module(s) inconnu(s) : ${inconnus.join(', ')} (identifiants de js/os/registre.js). Rien n'a été écrit.`;
  return null;
}

const norm = (e) => (typeof e === 'string' ? e.trim().toLowerCase() : '');
const comptes = (fiche) => [...new Set((Array.isArray(fiche?.comptes_jerome_seul) ? fiche.comptes_jerome_seul : []).map(norm).filter(Boolean))];

/**
 * Juge une réservation. `ecran` : la fiche « ecran » (reglages_maison) (objet ou null) ; `maison` : la fiche reglages_maison/maison (objet ou null) ; `modules` : la liste voulue.
 * Rend { refus: texte | null, avertissements: [textes], reserves, effectifs } ; jamais une adresse dans les textes.
 */
export function jugerReservation({ ecran, maison, modules, forcer = false }) {
  const avertissements = [];
  const r = (texte) => ({ refus: texte, avertissements, reserves: [], effectifs: [] });
  const inconnu = refusModules(modules);
  if (inconnu) return r(inconnu);
  if (!ecran) return r('la fiche « ecran » (reglages_maison) est absente : rien à régler. Rien n\'a été écrit.');
  if (ecran.modules === undefined || ecran.modules === null) return r('la fiche « ecran » (reglages_maison) n\'a pas de champ « modules » : le réglage n\'y agirait pas. Rien n\'a été écrit.');
  if (!Array.isArray(ecran.modules)) return r('le champ « modules » de la fiche « ecran » (reglages_maison) n\'est pas une liste : aucun module n\'y est allumé, le réglage n\'y agirait pas. Rien n\'a été écrit.');
  const cEcran = comptes(ecran);
  const cMaison = comptes(maison);
  if (!cEcran.length) return r('comptes_jerome_seul est vide dans la fiche « ecran » : personne ne verrait plus ces modules à l\'écran. Rien n\'a été écrit.');
  if (!cMaison.length) return r('comptes_jerome_seul est vide (ou la fiche absente) dans la fiche « maison » : personne ne verrait plus ces modules par l\'assistant. Rien n\'a été écrit.');
  const achats = modules.filter((id) => MODULES_ACHATS.includes(id)).length;
  if (achats > 0 && achats < MODULES_ACHATS.length && !forcer) {
    return r(`réservation partielle du bloc Achats (${achats} sur ${MODULES_ACHATS.length}) : l'assistant perdrait TOUS ses outils Achats quand même. Réserve les ${MODULES_ACHATS.length}, ou ajoute --forcer. Rien n'a été écrit.`);
  }
  if (achats > 0 && achats < MODULES_ACHATS.length) avertissements.push(`réservation partielle du bloc Achats (${achats} sur ${MODULES_ACHATS.length}) acceptée avec --forcer : l'assistant perd tous ses outils Achats pour les non-titulaires.`);
  const memes = cEcran.length === cMaison.length && cEcran.every((e) => cMaison.includes(e));
  if (!memes) avertissements.push(`les deux listes comptes_jerome_seul diffèrent (écran : ${cEcran.length} compte(s), maison : ${cMaison.length} compte(s), en commun : ${cEcran.filter((e) => cMaison.includes(e)).length}) : l'écran et l'assistant ne cacheront pas les modules aux mêmes personnes.`);
  const { reserves } = lireModulesJeromeSeul(modules, { modulesBrut: ecran.modules });
  const actifs = verifierActivation(lireModulesMaison(ecran.modules).demandes, { maison: true }).actifs;
  const effectifs = modulesReservesEffectifs(reserves, actifs);
  const entraines = effectifs.filter((id) => !reserves.includes(id));
  if (entraines.length) avertissements.push(`module(s) allumé(s) qui dépendent d'un module réservé, cachés aussi : ${entraines.join(', ')}.`);
  // Un groupe à `siActif` (le bloc Devis) n'existe au menu que si ce module est allumé.
  for (const g of GROUPES_MENU.filter((x) => !x.siActif || actifs.includes(x.siActif))) {
    const allumes = g.modules.filter((id) => actifs.includes(id));
    const pris = allumes.filter((id) => effectifs.includes(id));
    if (pris.length && pris.length < allumes.length) avertissements.push(`le groupe du menu « ${g.nom} » n'est réservé qu'en partie (${pris.length} module(s) sur ${allumes.length} allumé(s)).`);
  }
  const hors = reserves.filter((id) => !actifs.includes(id));
  if (hors.length) avertissements.push(`module(s) réservé(s) mais pas allumés dans cette maison (sans effet aujourd'hui) : ${hors.join(', ')}.`);
  return { refus: null, avertissements, reserves, effectifs };
}

/** Résumé SANS valeur personnelle : identifiants de modules et nombres. */
export function resumeReservation({ ecran, reserves, retirer = false }) {
  const avant = lireModulesJeromeSeul(ecran?.[CHAMP], { modulesBrut: ecran?.modules }).reserves;
  const champs = Object.keys(ecran ?? {}).length;
  const apresChamps = champs + (retirer ? -(ecran && CHAMP in ecran ? 1 : 0) : (ecran && CHAMP in ecran ? 0 : 1));
  return [
    `Modules réservés aujourd'hui : ${avant.length ? avant.join(', ') : 'aucun'}.`,
    `Après : ${retirer ? 'aucun (champ retiré)' : reserves.join(', ')}.`,
    `Champs de la fiche ecran : ${champs} avant, ${apresChamps} après ; prévu : seul le champ « ${CHAMP} » change (vérifié en relisant la fiche après l'écriture).`,
  ].join('\n');
}

const adresseFiche = (projet, document) => `https://firestore.googleapis.com/v1/projects/${projet}/databases/(default)/documents/reglages_maison/${document}`;
const entetes = (jeton, projet) => ({ Authorization: `Bearer ${jeton}`, 'x-goog-user-project': projet, 'Content-Type': 'application/json' });

/** Lit une fiche de reglages_maison (REST) : { fiche, updateTime } ; fiche null si absente. Ne l'affiche jamais. */
export async function lireFiche({ projet, jeton, document, requete = fetch }) {
  const rep = await requete(adresseFiche(projet, document), { method: 'GET', headers: entetes(jeton, projet) });
  if (rep.status === 404) return { fiche: null, updateTime: null };
  const corps = await rep.json().catch(() => ({}));
  if (rep.status !== 200) throw new Error(`lecture de reglages_maison/${document} refusée (${corps?.error?.status || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  return { fiche: depuisValeurFirestore({ mapValue: { fields: corps?.fields ?? {} } }), updateTime: typeof corps?.updateTime === 'string' ? corps.updateTime : null };
}

/**
 * Compare la fiche relue après l'écriture à la fiche d'avant, en mémoire, sans rien afficher : les autres champs doivent être identiques et le champ doit valoir
 * `reserves` (ou être absent si `reserves` est null). Rend un résumé mesuré (identifiants de modules et nombres) ; lance une erreur claire en cas de différence.
 */
// Comparaison stable (l'ordre des clés d'une carte peut changer d'une lecture à l'autre).
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v));

export function verifierApresEcriture({ avant, apres, reserves }) {
  if (!apres) throw new Error('vérification après écriture : la fiche « ecran » est introuvable à la relecture. Regarde la fiche avant de relancer.');
  const autres = (f) => Object.keys(f ?? {}).filter((k) => k !== CHAMP).sort();
  const cAvant = autres(avant);
  const cApres = autres(apres);
  const differents = [...new Set([...cAvant, ...cApres])].filter((k) => stable(avant?.[k]) !== stable(apres?.[k]));
  if (differents.length) throw new Error(`vérification après écriture : ${differents.length} autre(s) champ(s) de la fiche « ecran » ont changé (${differents.join(', ')}). Regarde la fiche.`);
  if (reserves === null) {
    if (CHAMP in apres) throw new Error(`vérification après écriture : le champ « ${CHAMP} » est encore présent. Regarde la fiche.`);
  } else if (stable(apres[CHAMP]) !== stable(reserves)) {
    throw new Error(`vérification après écriture : le champ « ${CHAMP} » relu ne vaut pas la valeur écrite. Regarde la fiche.`);
  }
  const lu = reserves === null ? [] : lireModulesJeromeSeul(apres[CHAMP], { modulesBrut: apres.modules }).reserves;
  return `Vérifié en relisant la fiche : ${Object.keys(apres).length} champ(s), ${cApres.length} autre(s) champ(s) identiques ; modules réservés relus : ${lu.length ? lu.join(', ') : 'aucun'}.`;
}

export const TEXTE_FICHE_CHANGEE = 'la fiche a changé entre la lecture et l\'écriture : relance. Rien n\'a été écrit.';

/**
 * Écrit SEULEMENT le champ (updateMask) avec précondition updateTime. `reserves` null = retirer le champ (masque sans valeur = champ supprimé).
 */
export async function ecrireChamp({ projet, jeton, reserves, updateTime, requete = fetch }) {
  if (!updateTime) throw new Error('fiche ecran sans date de mise à jour : écriture refusée. Rien n\'a été écrit.');
  const params = new URLSearchParams();
  params.append('updateMask.fieldPaths', CHAMP);
  params.append('currentDocument.updateTime', updateTime);
  const fields = reserves === null ? {} : { [CHAMP]: versValeurFirestore(reserves) };
  const rep = await requete(`${adresseFiche(projet, 'ecran')}?${params}`, { method: 'PATCH', headers: entetes(jeton, projet), body: JSON.stringify({ fields }) });
  if (rep.status !== 200) {
    const corps = await rep.json().catch(() => ({}));
    const statut = corps?.error?.status;
    if (['FAILED_PRECONDITION', 'ABORTED', 'NOT_FOUND'].includes(statut)) throw new Error(TEXTE_FICHE_CHANGEE);
    throw new Error(`écriture refusée (${statut || `statut ${rep.status}`}) : gcloud est-il connecté au bon compte ?`);
  }
}

/**
 * Le déroulé ; le réseau se remplace dans les tests. `lire({ projet, jeton, document })` → { fiche, updateTime } ; `ecrire({ projet, jeton, reserves, updateTime })` ;
 * `lireJeton` : () => jeton gcloud ; `afficher` : (texte) => void. Rend 'affiche', 'essai' ou 'ecrit' ; lance une erreur en français (sans valeur personnelle) en cas de refus.
 */
export async function principal(args, {
  lireJeton = () => execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).trim(),
  lire = lireFiche, ecrire = ecrireChamp, afficher = (t) => console.log(t),
} = {}) {
  const a = lireArguments(args);
  if (a.modules) { const refus = refusModules(a.modules); if (refus) throw new Error(refus); }
  const jeton = lireJeton();
  const { fiche: ecran, updateTime } = await lire({ projet: a.projet, jeton, document: 'ecran' });
  if (a.afficher) {
    const lu = lireModulesJeromeSeul(ecran?.[CHAMP], { modulesBrut: ecran?.modules });
    afficher(`Modules réservés aujourd'hui : ${lu.reserves.length ? lu.reserves.join(', ') : 'aucun'}.`);
    for (const t of lu.avertissements) afficher(`Attention : ${t}`);
    return 'affiche';
  }
  if (a.retirer) {
    if (!ecran) throw new Error('la fiche « ecran » (reglages_maison) est absente : rien à retirer. Rien n\'a été écrit.');
    afficher(resumeReservation({ ecran, reserves: [], retirer: true }));
    if (!a.oui) { afficher('Essai à blanc : rien n\'a été écrit. Ajoute --oui pour écrire.'); return 'essai'; }
    await ecrire({ projet: a.projet, jeton, reserves: null, updateTime });
    afficher(verifierApresEcriture({ avant: ecran, apres: (await lire({ projet: a.projet, jeton, document: 'ecran' })).fiche, reserves: null }));
    afficher('Fait : le champ « modules_jerome_seul » est retiré (plus aucun module réservé).');
    return 'ecrit';
  }
  const { fiche: maison } = await lire({ projet: a.projet, jeton, document: 'maison' });
  const j = jugerReservation({ ecran, maison, modules: a.modules, forcer: a.forcer });
  for (const t of j.avertissements) afficher(`Attention : ${t}`);
  if (j.refus) throw new Error(j.refus);
  afficher(resumeReservation({ ecran, reserves: j.reserves }));
  if (!a.oui) { afficher('Essai à blanc : rien n\'a été écrit. Ajoute --oui pour écrire.'); return 'essai'; }
  await ecrire({ projet: a.projet, jeton, reserves: j.reserves, updateTime });
  afficher(verifierApresEcriture({ avant: ecran, apres: (await lire({ projet: a.projet, jeton, document: 'ecran' })).fiche, reserves: j.reserves }));
  afficher(`Fait : ${j.reserves.length} module(s) réservé(s) au titulaire. L'assistant et les chiffres du menu le prennent en compte en une minute au plus.`);
  return 'ecrit';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv.slice(2)).catch((err) => { console.error(`Refusé : ${err.message}`); process.exit(1); });
}

// Pour les essais : la liste des identifiants connus (sans la Console).
export const MODULES_CONNUS = Object.freeze(MODULES_DECLARES.map((m) => m.id).filter((id) => id !== 'console'));
