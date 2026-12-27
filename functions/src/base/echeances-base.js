// Module « Échéances » (E1-A) : le service des portes `echeances_*`, servi par la porte de la base (mécanisme des services d'écran : écran seulement par HTTP)
// et appelé dans son propre processus par l'assistant d'une maison, avec sa voie d'assistant. n8n et les robots sont refusés AVANT de lire la configuration et d'ouvrir la base.
// L'espace, la personne et la voie ne viennent jamais de la demande. Les règles (états, voies, refus) sont dans la base (migration 211).
// Le journal du serveur ne porte aucune valeur : ni nom, ni date, ni nom de fichier, ni adresse, ni note.
import { createHash } from 'node:crypto';
import { creerAccesBase, jetonLien, DUREE_LIEN_MAX_S } from './porte-base.js';
import { encoderChemin } from './porte-requetes.js';
import { modulesActifsMaison, reservesDeLaMaison, malFormesDeLaMaison } from '../mcp/outils-maison.js';
import { comptesJeromeSeul, emailDans } from '../securite/reglages-maison.js';
import { achatsReserves, MODULES_ACHATS } from '../../partage/maison-modules.js';
import { refus, traduireErreurEcheances } from './echeances-erreurs.js';
import * as G from './echeances-gestes.js';

export const PREFIXE_ECHEANCES = 'echeances_';
export const MODULE_ECHEANCES = 'echeances';
export const VOIES_ECHEANCES = Object.freeze(['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
/** Les profils d'assistant qui écrivent ; tout autre profil (dont « lecture », ou absent) est refusé à l'écriture. */
export const PROFILS_ECRITURE_ECHEANCES = Object.freeze(['ecriture', 'complet']);
export const TAILLE_MAX_FICHIER = 10 * 1024 * 1024;

export const LECTURES_ECHEANCES = Object.freeze(['echeances_lire_liste', 'echeances_lire_fiche', 'echeances_lire_catalogue', 'echeances_chercher_cible', 'echeances_lire_objets',
  'echeances_compteur', 'echeances_lire_salaries', 'echeances_lire_dossier_salarie', 'echeances_alerte_fournisseur', 'echeances_lire_reglages', 'echeances_exporter']);
export const ECRITURES_ECHEANCES = Object.freeze(['echeances_joindre_fichier', ...Object.keys(G.GESTES)]);
/** `echeances_lire_fichier` et `echeances_lien_fichier` écrivent la trace d'ouverture : ni une lecture ni un geste à confirmer. Le lien est réservé aux voies d'assistant. */
export const ACTIONS_ECHEANCES = Object.freeze([...LECTURES_ECHEANCES, 'echeances_lire_fichier', 'echeances_lien_fichier', ...ECRITURES_ECHEANCES]);
/** Essai à blanc de la porte : tout, sauf ouvrir un fichier (sa trace serait annulée alors que le contenu sortirait) et en déposer un (le stockage ne s'annule pas). */
export const ACTIONS_ECHEANCES_REFUSEES_A_BLANC = Object.freeze(['echeances_lire_fichier', 'echeances_lien_fichier', 'echeances_joindre_fichier']);
export const ACTIONS_ECHEANCES_A_BLANC = Object.freeze(ACTIONS_ECHEANCES.filter((a) => !ACTIONS_ECHEANCES_REFUSEES_A_BLANC.includes(a)));

// ———————————————————— la forme des demandes (liste fermée de clés et de types)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TYPES = {
  uuid: (v) => typeof v === 'string' && UUID.test(v),
  bool: (v) => typeof v === 'boolean',
  entier: (v) => Number.isInteger(v) && v >= 0 && v <= 100_000,
  date: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v),
  texte: (v) => typeof v === 'string' && v.length <= 1000 && !v.includes('\u0000'),
  champs: (v) => objetSimple(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= 6 && Object.values(v).every((x) => x === null || ['number', 'boolean'].includes(typeof x) || TYPES.texte(x)),
  adresses: (v) => Array.isArray(v) && v.length <= 50 && v.every(TYPES.texte),
  contenu: (v) => typeof v === 'string' && v.length > 0,
};
const o = (type) => ({ type, requis: true });
const f = (type, defaut = null) => ({ type, requis: false, defaut });

export const FORMES_ECHEANCES = Object.freeze({
  echeances_lire_liste: { retirees: f('bool', false) },
  echeances_lire_fiche: { fiche_id: o('uuid') },
  echeances_lire_catalogue: {},
  echeances_chercher_cible: { sorte: o('texte'), texte: f('texte', ''), tous: f('bool', false) }, // tous : E5, la liste entière des fournisseurs pour les gestes de l'assistant
  echeances_lire_objets: {},
  echeances_compteur: {},
  echeances_lire_salaries: {},
  echeances_lire_dossier_salarie: { personne_id: o('uuid') },
  echeances_alerte_fournisseur: { fournisseur_id: o('uuid'), avec_fiches: f('bool', false) },
  echeances_lire_reglages: {},
  echeances_exporter: {},
  echeances_lire_fichier: { fichier_id: o('uuid') },
  echeances_lien_fichier: { fichier_id: o('uuid') },
  echeances_ajouter: { document_id: o('uuid'), cible_id: f('uuid'), date_fin: f('date'), sans_fin: f('bool', false), rappel_jours: f('entier'), note: f('texte'), test: f('bool', false) },
  echeances_modifier: { fiche_id: o('uuid'), champs: o('champs') },
  echeances_renouveler: { fiche_id: o('uuid'), date_fin: f('date'), sans_fin: f('bool', false), rappel_jours: f('entier'), note: f('texte') },
  echeances_retirer: { fiche_id: o('uuid') },
  echeances_remettre: { fiche_id: o('uuid') },
  echeances_joindre_fichier: { fiche_id: o('uuid'), nom: o('texte'), contenu: o('contenu') },
  echeances_retirer_fichier: { fichier_id: o('uuid') },
  echeances_remettre_fichier: { fichier_id: o('uuid') },
  echeances_creer_famille: { nom: o('texte') },
  echeances_creer_document: { famille_id: o('uuid'), nom: o('texte'), sorte: o('texte'), rappel_jours: f('entier'), duree_mois: f('entier'), attendu_pour_tous: f('bool', false) },
  echeances_regler_document: { document_id: o('uuid'), champs: o('champs') },
  echeances_activer: { genre: o('texte'), id: o('uuid'), actif: o('bool') },
  echeances_creer_objet: { nom: o('texte'), type: o('texte'), plaque: f('texte') },
  echeances_regler_objet: { objet_id: o('uuid'), champs: o('champs') },
  echeances_poser_non_concerne: { document_id: o('uuid'), cible_id: o('uuid') },
  echeances_remettre_concerne: { document_id: o('uuid'), cible_id: o('uuid') },
  echeances_regler_dossier: { personne_id: o('uuid'), poste: f('texte'), dossier: f('texte') },
  echeances_regler_courriel: { actif: o('bool'), adresses: o('adresses') },
});

const SORTES = ['salarie', 'vehicule_engin', 'materiel_local', 'sous_traitant', 'entreprise'];

/** Contrôle la demande et rend ses arguments rangés (les absents valent leur défaut). `confirme` n'existe que pour les écritures. */
export function verifierDemandeEcheances(action, demande) {
  const forme = FORMES_ECHEANCES[action];
  if (!objetSimple(demande)) throw refus('demande_invalide');
  const ecrit = ECRITURES_ECHEANCES.includes(action);
  if (Object.keys(demande).some((k) => k !== 'action' && !(ecrit && k === 'confirme') && !Object.hasOwn(forme, k))) throw refus('demande_invalide');
  const d = {};
  for (const [cle, regle] of Object.entries(forme)) {
    const v = demande[cle];
    if (v === undefined || v === null) {
      if (regle.requis) throw refus('demande_invalide');
      d[cle] = regle.defaut;
    } else if (!TYPES[regle.type](v)) throw refus('demande_invalide');
    else d[cle] = v;
  }
  if (action === 'echeances_chercher_cible' && !SORTES.includes(d.sorte)) throw refus('demande_invalide');
  if (action === 'echeances_activer' && !['famille', 'document'].includes(d.genre)) throw refus('demande_invalide');
  if (ecrit) {
    if (demande.confirme !== undefined && typeof demande.confirme !== 'boolean') throw refus('demande_invalide');
    d.confirme = demande.confirme === true;
  }
  return d;
}

/** Le PDF reçu en base64 : contrôlé (PDF seulement, 10 Mo), avec son empreinte. */
export function lirePdf(contenu) {
  if (contenu.length > Math.ceil(TAILLE_MAX_FICHIER / 3) * 4 + 4) throw refus('fichier_trop_gros');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(contenu) || contenu.length % 4 !== 0) throw refus('fichier_refuse');
  const octets = Buffer.from(contenu, 'base64');
  if (octets.length > TAILLE_MAX_FICHIER) throw refus('fichier_trop_gros');
  if (octets.length < 5 || octets.subarray(0, 5).toString('latin1') !== '%PDF-') throw refus('fichier_refuse');
  return { octets, empreinte: createHash('sha256').update(octets).digest('hex') };
}

/** Sans « confirme », le geste est joué puis annulé : on sort de la transaction par cette marque. */
class Annulation extends Error {
  constructor(valeur) { super('annulation'); this.valeur = valeur; }
}

/** Pour le service des Achats : vrai si les Achats sont réservés au titulaire et que ce compte ne l'est pas. Réglage illisible = lève (jamais « ouvert » à la place). */
export function creerGardeFournisseurs({ lireReglageModules, modulesReserves = reservesDeLaMaison, comptesTitulaires = comptesJeromeSeul }) {
  return async (qui) => {
    const r = await lireReglageModules();
    if (r?.etat === 'indisponible') throw new Error('modules_illisibles');
    return achatsReserves(modulesReserves(r)) && !(await emailDans(comptesTitulaires, qui, 'normalisee'));
  };
}

/**
 * Pour l'e-mail d'une hausse envoyé depuis l'écran (usage `hausse_fournisseur`) : vrai si aucun module des Achats n'est allumé dans la maison, ou si les Achats sont réservés au titulaire
 * et que ce compte ne l'est pas. Fiche de la maison absente (aucun réglage de modules) : comme les gestes des Achats, seule la réserve compte. Réglage illisible = lève (jamais « ouvert » à la place).
 */
export function creerGardeAchats({ lireReglageModules, modulesActifs = modulesActifsMaison, modulesReserves = reservesDeLaMaison, comptesTitulaires = comptesJeromeSeul }) {
  return async (qui) => {
    const r = await lireReglageModules();
    if (r?.etat === 'indisponible') throw new Error('modules_illisibles');
    if (r?.etat === 'present' && !modulesActifs(r.brut).some((id) => MODULES_ACHATS.includes(id))) return true;
    return achatsReserves(modulesReserves(r)) && !(await emailDans(comptesTitulaires, qui, 'normalisee'));
  };
}

/** Le module dont les heures sortent (proposer le chantier d'un bon d'après « Pris par ») : son identifiant. */
export const MODULE_HEURES = 'rentabilite';

/** Pour les lectures de personnes des Achats : vrai si le module est éteint, ou réservé au titulaire et que ce compte ne l'est pas. Réglage illisible = lève (jamais « ouvert » à la place). */
export function creerGardePersonnes({ lireReglageModules, modulesActifs = modulesActifsMaison, modulesReserves = reservesDeLaMaison, comptesTitulaires = comptesJeromeSeul }) {
  return async (qui) => {
    const r = await lireReglageModules();
    if (r?.etat === 'indisponible') throw new Error('modules_illisibles');
    if (r?.etat !== 'present' || !modulesActifs(r.brut).includes(MODULE_HEURES)) return true;
    if (malFormesDeLaMaison(r) > 0) return true; // liste des modules réservés illisible en partie : fermé
    return modulesReserves(r).includes(MODULE_HEURES) && !(await emailDans(comptesTitulaires, qui, 'normalisee'));
  };
}

export function creerServiceEcheances({ lireConfiguration, ouvrirConnexion, stockage, estCompteAutorise = async () => false, lireReglageModules = null,
  modulesActifs = modulesActifsMaison, modulesReserves = reservesDeLaMaison, comptesTitulaires = comptesJeromeSeul, courrielBranche = async () => false, adresseBase = async () => null, comptesEssaiABlanc = [], maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc });

  /** Le module est-il allumé pour ce compte ? Réglage illisible = panne (503), jamais « éteint » à la place. Un module réservé au titulaire est éteint pour les autres
   *  comptes, comme pour les compteurs du menu (liste lue seulement s'il y a un module réservé ; illisible = non titulaire). */
  async function exigerModule(qui) {
    if (typeof lireReglageModules !== 'function') throw refus('module_eteint');
    let r;
    try { r = await lireReglageModules(); } catch { throw refus('modules_illisibles'); }
    if (r?.etat === 'indisponible') throw refus('modules_illisibles');
    if (r?.etat !== 'present' || !modulesActifs(r.brut).includes(MODULE_ECHEANCES)) throw refus('module_eteint');
    if (modulesReserves(r).includes(MODULE_ECHEANCES) && !(await emailDans(comptesTitulaires, qui, 'normalisee'))) throw refus('module_eteint');
    return r;
  }

  /** Achats réservés au titulaire : les fournisseurs (liste, archivés, alerte et bloc de la fiche) sont fermés aux autres comptes. La création et la case
   *  « Sous-traitant » passent par le service des Achats, gardé de même (creerGardeFournisseurs). */
  async function exigerFournisseurs(r, qui) {
    if (achatsReserves(modulesReserves(r)) && !(await emailDans(comptesTitulaires, qui, 'normalisee'))) throw refus('achats_reserves');
  }

  /** La porte l'appelle avant chaque fonction `/rpc` : pas d'étoile du module (poser ni retirer) quand il est éteint ou réservé à un autre compte. */
  async function gardeRpc(nom, corps, appelant) {
    if (nom !== 'basculer_favori_os' || !String(corps?.p_genre ?? '').startsWith('echeance')) return;
    await exigerModule(String(appelant?.utilisateur ?? '').trim().toLowerCase());
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const action = ACTIONS_ECHEANCES.includes(demande?.action) ? demande.action : null;
    const noter = (statut, code) => journal({ evenement: 'echeances_action', action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    try {
      const resultat = await jouer(appelant, demande, action);
      noter('ok');
      return resultat;
    } catch (e) {
      const erreur = traduireErreurEcheances(e);
      noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code);
      throw erreur;
    }
  }

  async function jouer(appelant, demande, action) {
    // 1. La voie, l'action, la personne : AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_ECHEANCES.includes(appelant?.voie)) throw refus('voie_refusee');
    if (!action) throw refus('action_inconnue');
    // Le lien au porteur n'existe que pour l'assistant : l'écran (ouvert par HTTP) lit le fichier avec son compte.
    if (action === 'echeances_lien_fichier' && appelant.voie === 'navigateur') throw refus('voie_refusee');
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) throw refus('acces_refuse');
    const assistant = appelant.voie !== 'navigateur';
    if (assistant) {
      let autorise = false;
      try { autorise = (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
      if (!autorise) throw refus('acces_refuse');
      if (action === 'echeances_regler_courriel') throw refus('reglage_par_ecran');
      if (action === 'echeances_exporter') throw refus('export_par_ecran');
      if (ECRITURES_ECHEANCES.includes(action) && !PROFILS_ECRITURE_ECHEANCES.includes(appelant.profil)) throw refus('lecture_seule');
    }
    const aBlanc = appelant.aBlanc === true;
    if (aBlanc && !ACTIONS_ECHEANCES_A_BLANC.includes(action)) throw refus('demande_invalide');
    // 2. Le module, la forme de la demande, le fichier reçu : toujours avant la base.
    const reglage = await exigerModule(qui);
    const d = verifierDemandeEcheances(action, demande);
    if (action === 'echeances_alerte_fournisseur' || (action === 'echeances_chercher_cible' && d.sorte === 'sous_traitant')) await exigerFournisseurs(reglage, qui);
    const pdf = action === 'echeances_joindre_fichier' ? lirePdf(d.contenu) : null;
    let config;
    try { config = await lireConfiguration(); } catch { throw refus('porte_non_branchee'); }

    const qui_ = { voie: appelant.voie, utilisateur: qui, ...(aBlanc ? { aBlanc: true } : {}) };
    const dans = (lectureSeule, travail) => acces.dansTransaction(config, qui_, lectureSeule, async (cx) => {
      if ((await cx.interroger(G.SQL_INSTALLE)).rows[0]?.installe !== true) throw refus('non_installe');
      return travail(cx);
    });
    const marque = aBlanc ? { a_blanc: true } : {};
    /** Joue un geste ; sans « confirme », la transaction est annulée et seul le récapitulatif sort. */
    const geste = async (travail) => {
      try {
        return await dans(false, async (cx) => {
          const r = await travail(cx);
          if (!d.confirme) throw new Annulation(r);
          return { ecrit: !r.resultat.inchange, ...r };
        });
      } catch (e) {
        if (e instanceof Annulation) return { ecrit: false, previsualisation: true, ...e.valeur };
        throw e;
      }
    };
    const essayer = async (travail) => {
      try { await dans(false, async (cx) => { throw new Annulation(await travail(cx)); }); } catch (e) { if (e instanceof Annulation) return { ecrit: false, previsualisation: true, ...e.valeur }; throw e; }
      return null;
    };
    const rendre = (r, cle = 'id') => ({
      ecrit: r.ecrit,
      ...(r.previsualisation ? { recapitulatif: r.recapitulatif } : { ...(r.resultat.id ? { [cle]: r.resultat.id } : {}) }),
      ...(r.resultat.inchange ? { inchange: true } : {}),
      ...marque,
    });

    if (action === 'echeances_joindre_fichier') return joindre(d, pdf, config, { essayer, geste, rendre });
    if (action === 'echeances_lire_fichier') return lireFichier(d, config, dans);
    if (action === 'echeances_lien_fichier') return lienFichier(d, config, dans);
    if (Object.hasOwn(G.GESTES, action)) return rendre(await geste((cx) => G.GESTES[action](cx, d)));

    // 3. Les lectures. Les listes de départ se posent « à la première utilisation » (liste et catalogue), dans une écriture à part.
    if (action === 'echeances_lire_liste' || action === 'echeances_lire_catalogue') {
      const manquent = await dans(true, async (cx) => (await cx.interroger(G.SQL_LISTES_MANQUENT)).rows[0]?.manquent === true);
      if (manquent) await dans(false, async (cx) => { await cx.interroger(G.SQL_POSER_LISTES); });
    }
    const lecture = {
      echeances_lire_liste: (cx) => G.lireListe(cx, d),
      echeances_lire_fiche: (cx) => G.lireFiche(cx, d),
      echeances_lire_catalogue: (cx) => G.lireCatalogue(cx),
      echeances_chercher_cible: (cx) => G.chercherCible(cx, d, { ecran: !assistant }),
      echeances_lire_objets: (cx) => G.lireObjets(cx),
      echeances_compteur: (cx) => G.compteur(cx),
      echeances_lire_salaries: (cx) => G.lireSalaries(cx),
      echeances_lire_dossier_salarie: (cx) => G.lireDossierSalarie(cx, d),
      echeances_alerte_fournisseur: (cx) => G.alerteFournisseur(cx, d),
      echeances_lire_reglages: (cx) => G.lireReglages(cx),
      echeances_exporter: (cx) => G.exporter(cx),
    }[action];
    const lu = await dans(true, lecture);
    if (action === 'echeances_lire_reglages') {
      let branche = false;
      try { branche = (await courrielBranche(config)) === true; } catch { branche = false; }
      return { ...lu, branche, ...marque };
    }
    return { ...lu, ...marque };
  }

  /** S7 : contrôle (transaction annulée), rangement au stockage, puis la ligne. Sans « confirme », rien n'est rangé. */
  async function joindre(d, pdf, config, { essayer, geste, rendre }) {
    const fiche = d.fiche_id.toLowerCase();
    const chemin = `echeances/${fiche}/${pdf.empreinte}.pdf`;
    const ligne = { fiche_id: fiche, chemin, nom: d.nom.replace(/[\u0001-\u001f\u007f]/g, ' ').trim().slice(0, 255) || 'document.pdf', taille: pdf.octets.length, empreinte: pdf.empreinte };
    const essai = await essayer((cx) => G.ajouterFichier(cx, ligne));
    if (!d.confirme) return rendre(essai, 'fichier_id');
    if (essai.resultat.inchange) return { ecrit: false, inchange: true, fichier_id: essai.resultat.id };
    try {
      await stockage.ecrire(config.bucket, chemin, pdf.octets, { contentType: 'application/pdf', remplacer: false });
    } catch (e) {
      if (e?.code !== 'Duplicate') throw refus('stockage_en_panne');   // déjà rangé à ce chemin : même contenu
    }
    return rendre(await geste((cx) => G.ajouterFichier(cx, ligne)), 'fichier_id');
  }

  /** S8 : la trace est validée AVANT de lire le stockage et de rendre le contenu. */
  async function lireFichier(d, config, dans) {
    const ligne = await dans(false, (cx) => G.noterOuverture(cx, d));
    if (!ligne) throw refus('fichier_introuvable');
    let objet;
    try { objet = await stockage.lire(config.bucket, ligne.chemin); } catch { throw refus('stockage_en_panne'); }
    if (!objet) throw refus('fichier_introuvable');
    return { nom: ligne.nom, contenu: Buffer.from(objet.contenu).toString('base64') };
  }

  /** E5 : un lien de 10 minutes vers CE fichier, servi par la route `lien` de la porte. La trace d'ouverture est validée AVANT de fabriquer le lien ; jamais journalisé. */
  async function lienFichier(d, config, dans) {
    let base = null;
    try {
      const u = new URL(String(await adresseBase() ?? '').trim());
      if (u.protocol === 'https:' && !u.username && !u.password) base = u.origin;
    } catch { base = null; }
    if (!base || !config.cle_liens) throw refus('lien_impossible');
    // Un fichier retiré n'est plus montré à l'écran : aucun lien (le refus annule aussi la trace).
    const ligne = await dans(false, async (cx) => {
      const l = await G.noterOuverture(cx, d);
      if (l?.retire) throw refus('fichier_introuvable');
      return l;
    });
    if (!ligne) throw refus('fichier_introuvable');
    const expiration = Math.floor(maintenant() / 1000) + DUREE_LIEN_MAX_S;
    return { nom: ligne.nom, lien: `${base}/storage/v1/object/sign/${encoderChemin(ligne.chemin)}?token=${jetonLien(config.cle_liens, ligne.chemin, expiration)}`, lienValableMinutes: DUREE_LIEN_MAX_S / 60 };
  }

  const fournisseursFermes = creerGardeFournisseurs({ lireReglageModules, modulesReserves, comptesTitulaires });

  const personnesFermees = creerGardePersonnes({ lireReglageModules, modulesActifs, modulesReserves, comptesTitulaires });
  const achatsFermes = creerGardeAchats({ lireReglageModules, modulesActifs, modulesReserves, comptesTitulaires });
  return { executer, gardeRpc, fournisseursFermes, personnesFermees, achatsFermes, actions: ACTIONS_ECHEANCES, actionsABlanc: ACTIONS_ECHEANCES_A_BLANC, prefixe: PREFIXE_ECHEANCES, ecranSeulement: true };
}
