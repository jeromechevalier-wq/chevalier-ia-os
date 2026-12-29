// Page Réglages à menu latéral (2.6.0) : UNE page, chez Jérôme (racine) comme chez un client (#/espace/<client>/reglages).
// À gauche : d'abord les réglages de l'ESPACE (la coque : nom, logo, couleur, membres et rôles, modules actifs), puis un élément par MODULE actif
// (CRM, Veille, Automatisations, Accès MCP…). On voit ainsi tout de suite si un réglage vient de la coque ou d'un module.
// La coque ne connaît aucun module : le menu vient du registre (registre.js, reglagesDesModules) et chaque module écrit ses sections dans `reglages(page, ctx)`.
// On réorganise l'AFFICHAGE seulement : aucune donnée n'est déplacée, chaque module garde ses collections.
// Routes : reglages (première section de l'espace), reglages/<section d'espace ou bloc de module>, par exemple reglages/crm.
// Chez un client (2.10.0) : un ÉDITEUR règle lui-même le nom, la couleur, le logo, les images, le texte d'accueil (Mon espace) et les membres (Membres et rôles),
// par la fonction serveur « espaceReglages » (mon-espace.js) : les règles Firestore interdisent toujours d'écrire ces fiches depuis le navigateur. Les modules actifs restent
// à l'administrateur (lecture seule). Un lecteur voit Mon espace en lecture seule et ne modifie rien nulle part (réglages des modules grisés).
import { h, icone, vider, remplir, toast } from './ui.js';
import { lien, naviguer } from './router.js';
import { boutonTheme } from './shell.js';
import { blocChargementEcran, blocEchecEcran } from './ecrans-differes.js';
import { sectionMonEspace, sectionMembresEditable } from './mon-espace.js';
import { sectionDeploiement } from './deploiement-ecran.js';
import { sectionMesTests } from './mes-tests-ecran.js';
import { sectionConnexionBase } from './base-reglages-ecran.js';
import { compteReserve, pagesTechniquesCachees } from './acces-reserve.js';
import { nomEspaceRacine, maisonNeutre, logoMaison, identiteMaisonModifiable } from './identite-maison.js';
import { sectionMonEspaceMaison } from './mon-espace-maison.js';
import { identiteLegaleVisible } from './identite-legale.js';
import { carteIdentiteLegale } from './identite-legale-ecran.js';
import { modulesEcranBrut, modulesMasquesEcranBrut, modulesReservesEcranBrut, estCompteTitulaire } from './comptes-maison.js';
import { lireModulesMaison, lireModulesMasques, modulesTitulaireSeulEffectifs, visibiliteDesModules } from './maison-modules.js';
import { defauts as defautsAccueil, apresClic } from './village-preferences-logique.js';
import { estServeurTest } from './serveur.js';
import { reglagesDesModules, sectionsEspaceVisibles, interrupteursDuClient, interrupteursDeLaMaison, cibleReglages, moduleDeclare } from './registre.js';

const LIBELLES_ROLE = Object.freeze({ editeur: 'Éditeur : consulte et modifie', lecteur: 'Lecteur : consulte seulement' });

let courant = null; // { arreter } de la page montée

function arreterCourant() {
  const c = courant;
  courant = null;
  c?.arreter();
}

/** Le compte peut-il écrire ? À la racine le compte n'a pas de champ `ecrit` : il écrit. Chez un client : le rôle (éditeur) décide. */
export function compteEcrit(compte) {
  return compte?.ecrit !== false;
}

function section(id, titre, nomIcone, ...enfants) {
  return h('section', { class: 'carte-section', id }, h('h2', {}, icone(nomIcone, { taille: 18 }), titre), ...enfants);
}

function ligneInfo(etiquette, valeur, donnee) {
  return h('div', { class: 'reglages-info', dataset: donnee ? { info: donnee } : {} },
    h('span', { class: 'reglages-info-etiquette' }, etiquette), h('span', { class: 'reglages-info-valeur' }, valeur));
}

// ---------------------------------------------------------------- réglages de l'espace (coque)

/** Interrupteur (bouton role="switch", même motif que celui du module Rendez-vous, sans l'importer). Rend { element, definir(v), valeur() }. */
function interrupteur({ valeur, libelle, role, desactive, surChangement }) {
  const bouton = h('button', { type: 'button', class: 'interrupteur', role: 'switch', 'aria-label': libelle, 'aria-checked': String(!!valeur), disabled: desactive, 'aria-disabled': String(!!desactive), dataset: { role },
    onclick: () => { definir(!valeurDe()); surChangement?.(valeurDe()); } }, h('span', { class: 'interrupteur-bouton' }));
  const valeurDe = () => bouton.getAttribute('aria-checked') === 'true';
  function definir(v) { bouton.setAttribute('aria-checked', String(!!v)); }
  /** Grise (ou rend actif) l'interrupteur : non cliquable, `aria-disabled`, sa valeur ne change pas (docs/consignes-ui.md, « Option sans effet », 28/11/2026). */
  function griser(oui) { bouton.disabled = !!oui; bouton.setAttribute('aria-disabled', String(!!oui)); }
  return { element: bouton, definir, valeur: valeurDe, griser };
}

export const ECHEC_MON_ACCUEIL = 'Le réglage n’a pas été enregistré. Réessaie.';

/**
 * Carte « Mon accueil » (27/11/2026, interrupteurs par personne, docs/accueil-village.md) : « Accueil en village » et « Pièces d'or et boutique ».
 * `ctx.accueil` (CRM racine, jamais dans le portail devis) : { village: l'espace a-t-il un village ?, preferences: { jeu, accueil, sur }, ecrire({ jeu, accueil }) → Promise<bool>,
 *   relire() → Promise<{ jeu, accueil, sur }> }.
 * Sans village (ou sur la plateforme des clients, qui n'en a pas : aucune lecture ni écriture), les interrupteurs sont désactivés. Changer un interrupteur : écriture,
 * puis la page se recharge dans le bon mode ; échec : un message, l'interrupteur revient à sa place. Rend null quand la carte n'a pas lieu d'être (portail devis).
 */
function carteMonAccueil(ctx) {
  if (!ctx.chezClient && !ctx.accueil) return null;
  const actif = !ctx.chezClient && ctx.accueil.village === true;
  const prefs = ctx.chezClient ? defautsAccueil({ neutre: true }) : ctx.accueil.preferences;
  let enCours = false;
  // « Pièces d'or et boutique » n'a aucun effet en accueil classique : grisé (valeur gardée) avec la raison, tant que « Accueil en village » est éteint (règle du 28/11/2026,
  // docs/consignes-ui.md « Option sans effet »). Suit l'interrupteur du village dès le clic, sans attendre l'écriture.
  const raisonJeu = h('p', { class: 'aide', id: 'mon-accueil-jeu-sans-effet', dataset: { role: 'jeu-sans-effet' } }, 'Sans effet tant que l’accueil est le menu classique : allume « Accueil en village » pour le régler.');
  const majJeu = () => {
    const sansEffet = actif && !village.valeur();
    raisonJeu.hidden = !sansEffet;
    jeu.griser(!actif || sansEffet || enCours);
    if (sansEffet) jeu.element.setAttribute('aria-describedby', raisonJeu.id); else jeu.element.removeAttribute('aria-describedby');
  };
  /** Un clic : seul l'interrupteur touché change. Réglage pas sûr (lecture lente ou en panne à l'ouverture) : le document est relu juste avant d'écrire. */
  const changer = async (touche, inter) => {
    if (enCours) return;
    enCours = true;
    majJeu(); // la raison suit tout de suite l'interrupteur du village
    village.griser(true);
    jeu.griser(true);
    let base = prefs;
    if (prefs.sur === false) {
      const relu = await ctx.accueil.relire();
      base = relu?.sur ? relu : null; // toujours illisible : on n'écrit rien (jamais une valeur devinée sur l'autre interrupteur)
    }
    const ok = base ? await ctx.accueil.ecrire(apresClic(base, touche, inter.valeur())) : false;
    if (ok) { location.reload(); return; } // réglage rare : la session repart proprement dans le bon mode
    village.definir(prefs.accueil === 'village');
    jeu.definir(prefs.jeu);
    enCours = false;
    village.griser(false);
    majJeu(); // l'accueil revient à sa place : « Pièces d'or » regrisé s'il est de nouveau sans effet
    inter.element.focus();
    toast(ECHEC_MON_ACCUEIL, { type: 'erreur' });
  };
  const village = interrupteur({ valeur: prefs.accueil === 'village', libelle: 'Accueil en village', role: 'interrupteur-village', desactive: !actif, surChangement: () => changer('accueil', village) });
  const jeu = interrupteur({ valeur: prefs.jeu, libelle: 'Pièces d’or et boutique', role: 'interrupteur-jeu', desactive: !actif, surChangement: () => changer('jeu', jeu) });
  majJeu();
  const ligne = (inter, titre, ...aides) => h('div', { class: 'mon-accueil-ligne' },
    inter.element, h('div', { class: 'mon-accueil-texte' }, h('strong', {}, titre), ...aides));
  return section('reglages-accueil', 'Mon accueil', 'house',
    actif ? null : h('p', { class: 'aide', dataset: { role: 'village-absent' } }, 'Le village n’est pas activé pour cet espace.'),
    ligne(village, 'Accueil en village', h('p', { class: 'aide' }, 'Éteint : l’application s’ouvre sur le menu habituel.')),
    ligne(jeu, 'Pièces d’or et boutique', h('p', { class: 'aide' }, 'Éteint : ni pièces, ni boutique, ni champs, ni cochons. Tes pièces continuent de se gagner en silence : tu les retrouveras en le rallumant.'),
      raisonJeu));
}

function sectionEspace(ctx, etat) {
  const apparence = section('reglages-theme', 'Apparence de cet appareil', 'sun',
    h('p', { class: 'aide' }, 'Le thème choisi est mémorisé sur cet appareil.'),
    boutonTheme('bouton bouton-secondaire'));
  if (ctx.chezClient && ctx.client) return [sectionMonEspace(ctx, etat), apparence]; // éditeur : formulaire ; lecteur : mêmes valeurs désactivées
  // Maison d'un client (reglages_maison/public porte un nom ou connexion_neutre) : tout compte de la maison qui peut écrire règle ici le nom et le logo (27/11/2026, accord de Jérôme :
  // plus seulement le titulaire ; js/os/mon-espace-maison.js ; règles Firestore : compteAutorise, chaque changement noté dans le journal). Un compte en lecture seule, et Jérôme chez lui : lecture seule.
  if (identiteMaisonModifiable(ctx)) return [sectionMonEspaceMaison(ctx, etat), apparence];
  const m = ctx.marque;
  const lignes = [ligneInfo('Nom', ctx.nomEspace, 'nom')];
  if (ctx.chezClient) {
    lignes.push(h('div', { class: 'reglages-info', dataset: { info: 'logo' } },
      h('span', { class: 'reglages-info-etiquette' }, 'Logo'),
      m?.logo ? h('img', { class: 'reglages-logo', src: m.logo, alt: '', width: '48', height: '48' }) : h('span', { class: 'reglages-info-valeur' }, 'Pas de logo')));
    lignes.push(h('div', { class: 'reglages-info', dataset: { info: 'couleur' } },
      h('span', { class: 'reglages-info-etiquette' }, 'Couleur'),
      m?.couleur ? h('span', { class: 'reglages-info-valeur' }, h('span', { class: 'reglages-pastille', style: { background: m.couleur }, 'aria-hidden': 'true' }), m.couleur) : h('span', { class: 'reglages-info-valeur' }, 'Couleur par défaut')));
  }
  if (!ctx.chezClient && logoMaison()) lignes.push(h('div', { class: 'reglages-info', dataset: { info: 'logo' } }, // maison d'un client : le logo de l'espace, en lecture seule
    h('span', { class: 'reglages-info-etiquette' }, 'Logo'), h('img', { class: 'reglages-logo', src: logoMaison(), alt: '', width: '48', height: '48' })));
  const identite = section('reglages-identite', 'Identité de l’espace', 'house',
    h('p', { class: 'aide' }, 'L’identité de cet espace est celle de la coque de l’application : elle ne se règle pas ici.'),
    h('div', { class: 'reglages-infos' }, ...lignes));
  return [identite, apparence];
}

function sectionMembres(ctx, etat) {
  if (ctx.chezClient && ctx.client && ctx.editeur) return [sectionMembresEditable(ctx, etat)];
  const equipe = Array.isArray(ctx.fiche?.equipe) ? ctx.fiche.equipe : null;
  const moi = String(ctx.compte?.email ?? '').toLowerCase();
  const membres = (equipe ?? [{ email: ctx.compte?.email, role: ctx.compte?.role }])
    .filter((x) => x && typeof x.email === 'string' && Object.hasOwn(LIBELLES_ROLE, x.role))
    .map((x) => ({ email: x.email.toLowerCase(), role: x.role }))
    .sort((a, b) => a.email.localeCompare(b.email, 'fr'));
  return [section('reglages-membres', 'Membres et rôles', 'users',
    h('p', { class: 'aide' }, 'Les personnes qui ont accès à cet espace. Un éditeur consulte et modifie, un lecteur consulte seulement. Pour ajouter, retirer ou changer le rôle d’un membre, demande à la personne qui gère ton espace : cela ne se fait pas depuis cette page.'),
    h('ul', { class: 'reglages-membres' }, membres.length
      ? membres.map((x) => h('li', { class: 'reglages-membre', dataset: { membre: x.email } },
        h('span', { class: 'reglages-membre-nom' }, x.email, x.email === moi ? ' (toi)' : ''),
        h('span', { class: `reglages-role reglages-role-${x.role}` }, LIBELLES_ROLE[x.role])))
      : h('li', { class: 'aide' }, 'Aucun membre trouvé.')))];
}

/** Sommes-nous dans la MAISON d'un client (déploiement à part, CRM racine) ? Maison neutre, ou réglage `modules` présent dans reglages_maison/ecran. Jamais sur la plateforme, jamais chez Jérôme. */
function dansUneMaison(ctx) {
  return !ctx.chezClient && (maisonNeutre() || lireModulesMaison(modulesEcranBrut()).reglage);
}

/** Modules cachés (A51) : champ `modules_masques` de reglages_maison/ecran, lu à la racine seulement (jamais sur la plateforme des clients). */
const modulesCaches = (ctx) => (ctx.chezClient ? lireModulesMasques(undefined) : lireModulesMasques(modulesMasquesEcranBrut()));

/** Pastille affichée (non cliquable) d'une ligne allumée : « Dans le menu » (verte, œil) ou « Caché » (grise, pointillés, œil barré). Toujours un mot avec l'icône. */
const pastilleMenu = (cache) => h('span', { class: `badge badge-menu${cache ? ' badge-cache' : ' badge-dans-menu'}`, dataset: { role: 'pastille-menu', etat: cache ? 'cache' : 'menu' } },
  icone(cache ? 'eye-off' : 'eye', { taille: 14 }), cache ? 'Caché' : 'Dans le menu');

/**
 * Choix à trois cases « Personne » / « Moi seul » / « Tout le monde », en LECTURE SEULE (aspect de la bascule Kanban | Liste, aucun bouton) ; la case active est mise en valeur
 * (fond et coche). Un bloc caché ou réservé en partie dit lesquels de ses modules, sous les cases.
 */
function choixVisiblePar(vis, { compte }) {
  const choix = vis.valeur === 'personne' ? 'personne' : (vis.valeur === 'tous' ? 'tous' : 'moi');
  const mots = { personne: 'personne', moi: 'moi seul', tous: 'tout le monde' };
  const enPartie = vis.valeur === 'personne' ? (vis.partiel ? vis.caches : []) : (vis.valeur === 'partie' ? vis.reserves : []);
  const libelle = `Visible par : ${mots[choix]}${enPartie.length ? ` (en partie : ${enPartie.join(', ')})` : ''}${compte ? '' : ', sans effet : module éteint'}`;
  const caseChoix = (id, texte) => h('span', { class: `bascule-vue${choix === id ? ' actif' : ''}`, dataset: { choix: id }, 'aria-hidden': 'true' }, choix === id ? icone('check', { taille: 14 }) : null, texte);
  return h('span', { class: 'reglages-module-visible', dataset: { role: 'visible-par', valeur: vis.valeur, compte: compte ? 'oui' : 'non' } },
    h('span', { class: 'bascule-vues', role: 'img', 'aria-label': libelle }, caseChoix('personne', 'Personne'), caseChoix('moi', 'Moi seul'), caseChoix('tous', 'Tout le monde')),
    vis.valeur === 'personne' && vis.partiel ? h('span', { class: 'aide', dataset: { role: 'visible-par-personne' } }, `Personne : ${vis.caches.join(', ')}`) : null,
    (vis.valeur === 'partie' || vis.valeur === 'personne') && vis.reserves.length ? h('span', { class: 'aide', dataset: { role: 'visible-par-partie' } }, `Moi seul : ${vis.reserves.join(', ')}`) : null);
}

function sectionModules(ctx) {
  const caches = modulesCaches(ctx); // champ absent : aucune pastille (rien ne change à l'écran)
  // Maison d'un client (27/11/2026) : l'état vrai (reglages_maison/ecran.modules, déjà appliqué à `actifs`) ; le catalogue entier pour le seul titulaire
  // (compteReserve : comptes_jerome_seul, la même liste que pour la Console), les seuls modules allumés pour les autres comptes. Chez Jérôme et sur la plateforme : inchangé.
  const maison = dansUneMaison(ctx);
  const catalogue = maison && compteReserve(ctx.compte);
  const lignes = maison ? interrupteursDeLaMaison(ctx.actifs, { catalogue }) : interrupteursDuClient(ctx.actifs);
  const aide = maison
    ? (catalogue
      ? 'Tous les modules du catalogue, avec leur état dans cet espace. Toi seul vois cette liste complète : les autres comptes ne voient que les modules allumés.'
      : 'Les modules allumés dans cet espace.')
    : (ctx.chezClient
      ? 'Les modules allumés dans cet espace. Éteindre un module ne supprime aucune donnée.'
      : 'Ici tous les modules sont allumés : cet espace n’a pas d’interrupteur par module.');
  return [section('reglages-modules', 'Modules actifs', 'layout-dashboard',
    h('p', { class: 'aide', dataset: maison ? { role: catalogue ? 'modules-catalogue' : 'modules-allumes' } : {} }, aide),
    catalogue ? h('p', { class: 'aide', dataset: { role: 'modules-visible-par-aide' } }, 'Visible par : « Personne » retire le module du menu de tout le monde, toi compris (il continue de tourner) ; « Moi seul » le garde dans ton menu seulement ; « Tout le monde » : tous les comptes le voient. Ces réglages se changent par l’administrateur.') : null,
    ctx.chezClient || (maison && !catalogue) ? h('p', { class: 'aide', dataset: { role: 'modules-administrateur' } }, 'Pour changer de module, contacte ton administrateur') : null,
    maison && !lignes.length ? h('p', { class: 'aide', dataset: { role: 'modules-aucun' } }, 'Aucun module n’est allumé dans cet espace pour l’instant.') : null,
    catalogue ? listeCatalogue(ctx, lignes, caches) : h('ul', { class: 'reglages-modules' }, lignes.map((l) => {
      const etat = l.actif ? 'Allumé' : 'Éteint';
      return h('li', { class: 'reglages-module-ligne', dataset: { module: l.id } },
        h('label', { class: 'case' },
          h('input', { type: 'checkbox', role: 'switch', checked: l.actif, disabled: true, dataset: { interrupteur: l.id }, 'aria-label': `${l.libelle} : ${etat.toLowerCase()}` }),
          h('strong', {}, l.libelle)),
        modulesDuBloc(l),
        caches.reglage && l.actif // les deux pastilles restent ensemble (téléphone)
          ? h('span', { class: 'reglages-module-etats' }, h('span', { class: 'badge badge-actif' }, etat), pastilleMenu(l.modules.filter((id) => ctx.actifs.includes(id)).every((id) => caches.masques.includes(id))))
          : h('span', { class: `badge${l.actif ? ' badge-actif' : ''}` }, etat));
    })))];
}

/** Noms des modules d'un bloc (Achats) : on dit lesquels, même s'il n'en reste qu'un d'allumé ; rien pour un module seul. */
function modulesDuBloc(l) {
  const noms = l.modules.map((id) => moduleDeclare(id).nom).join(', ');
  const groupe = l.modules.length > 1 || moduleDeclare(l.modules[0]).nom !== l.libelle;
  return h('span', { class: 'aide', dataset: { role: 'modules-du-bloc' } }, groupe ? `${noms}${l.actif && !l.complet ? ' (une partie seulement est allumée)' : ''}` : '');
}

/**
 * Vue CATALOGUE du titulaire, dans la maison d'un client (D11, 17/12/2026) : trois colonnes « Allumé », « Module », « Visible par ». L'interrupteur, à gauche, est en lecture
 * seule (désactivé, avec son libellé et le mot « Allumé » ou « Éteint ») ; une ligne éteinte est grisée, son « Visible par » ne compte pas. « Visible par » a trois cases (Personne : `modules_masques` ; Moi seul :
 * `modules_jerome_seul` ; Tout le monde) ; un module caché reste listé ici, avec « Personne ». Rien ne s'écrit d'ici (PR serveur plus tard).
 */
function listeCatalogue(ctx, lignes, caches) {
  // champ `modules` absent ou valeur mal formée : réglage ignoré, tout est « Tout le monde »
  const effectifs = modulesTitulaireSeulEffectifs(modulesReservesEcranBrut(), { modulesBrut: modulesEcranBrut(), actifs: ctx.actifs });
  return h('div', { class: 'reglages-modules-catalogue', dataset: { role: 'modules-catalogue-liste' } },
    h('div', { class: 'reglages-modules-entetes', 'aria-hidden': 'true' },
      h('span', {}, 'Allumé'), h('span', {}, 'Module'), h('span', {}, 'Visible par')),
    h('ul', { class: 'reglages-modules' }, lignes.map((l) => {
      const etat = l.actif ? 'Allumé' : 'Éteint';
      const bouton = interrupteur({ valeur: l.actif, libelle: `${l.libelle} : ${etat.toLowerCase()}`, role: 'interrupteur-module', desactive: true }).element;
      bouton.dataset.interrupteur = l.id;
      const cache = caches.reglage && l.actif;
      return h('li', { class: `reglages-module-ligne reglages-module-catalogue${l.actif ? '' : ' reglages-module-eteint'}`, dataset: { module: l.id, etat: l.actif ? 'allume' : 'eteint' } },
        h('span', { class: 'reglages-module-allume' }, bouton, h('span', { class: `badge${l.actif ? ' badge-actif' : ''}` }, etat)),
        h('span', { class: 'reglages-module-nom' }, h('strong', {}, l.libelle), modulesDuBloc(l),
          cache ? pastilleMenu(l.modules.filter((id) => ctx.actifs.includes(id)).every((id) => caches.masques.includes(id))) : null),
        choixVisiblePar(visibiliteDesModules(l.modules, { actifs: ctx.actifs, effectifs, masques: caches.masques }), { compte: l.actif }));
    })));
}

// « Mon accueil » (27/11/2026) : une carte de plus, après l'apparence, dans les trois cas de « Mon espace » (null dans le portail devis).
// « Identité légale » (30/11/2026, A7, décision de Jérôme du 30/11) : juste après la première carte de « Mon espace » (nom + logo, ou « Identité de l'espace » en lecture seule),
// avant « Apparence », dans toute maison (Jérôme compris) ; jamais sur la plateforme des clients ni dans le portail devis (identiteLegaleVisible, js/os/identite-legale.js).
// « Boîte d'envoi des e-mails » (27/12/2026, gabarit « fenêtre e-mail », E4) : après les cartes de l'espace, avant « Mon accueil », pour les comptes titulaires d'une maison seulement
// (jamais sur la plateforme des clients ni dans le portail devis : mêmes lieux que l'identité légale). Affichage seulement : le serveur contrôle le titulaire à chaque appel.
function cartesEspace(ctx, etat) {
  const [premiere, ...suite] = sectionEspace(ctx, etat);
  const boiteEnvoi = identiteLegaleVisible(ctx) && estCompteTitulaire(ctx.compte?.email) ? blocBoiteEnvoiDiffere(etat) : null;
  return [premiere, identiteLegaleVisible(ctx) ? carteIdentiteLegale(ctx, etat) : null, ...suite, boiteEnvoi, carteMonAccueil(ctx)].filter(Boolean);
}

/** Le bloc « Boîte d'envoi des e-mails » : son fichier se charge à l'ouverture de « Mon espace » (import()), jamais au démarrage. Fichier introuvable : la zone reste vide, le reste de la page marche. */
function blocBoiteEnvoiDiffere(etat) {
  const zone = h('div', { dataset: { role: 'boite-envoi-zone' } });
  import('./boite-envoi-ecran.js').then((m) => {
    if (etat.vivant) remplir(zone, m.blocBoiteEnvoi({ etatPage: etat }));
  }, (e) => { console.warn('Chargement du bloc « Boîte d’envoi » impossible', e); });
  return zone;
}
const SECTIONS_ESPACE_RENDU = { espace: cartesEspace, membres: sectionMembres, modules: sectionModules, deploiement: (ctx, etat) => [sectionDeploiement(ctx, etat)], tests: (ctx, etat) => [sectionMesTests(ctx, etat), ...sectionsTestsDesModules(ctx, etat)], base: (ctx, etat) => [sectionConnexionBase(ctx, etat)],
  'lecture-ia': (ctx, etat) => [sectionLectureIaDifferee(ctx, etat)] };

/** « Mes tests » : ce que les modules allumés y ajoutent (`reglagesTests(zone, { compte, vivant })` de leur index.js ; le module décide seul de ce qu'il montre, et à qui). Une zone par module, vide s'il n'ajoute rien. */
function sectionsTestsDesModules(ctx, etat) {
  const zones = [];
  for (const [id, api] of ctx.apis ?? []) {
    if (typeof api?.reglagesTests !== 'function' || (ctx.actifs && !ctx.actifs.includes(id))) continue;
    const zone = h('div', { dataset: { role: 'tests-module', module: id } });
    try { api.reglagesTests(zone, { compte: ctx.compte, vivant: () => etat.vivant }); zones.push(zone); } catch (e) { console.warn('Réglages : section de tests du module illisible', id, e?.message); }
  }
  return zones;
}

/** « Lecture IA » (PR R-C2) : son écran se charge à l'ouverture de la section (import()), jamais au démarrage ; un bloc de chargement en attendant, le message d'échec sinon. */
function sectionLectureIaDifferee(ctx, etat) {
  const zone = h('div', { dataset: { role: 'lecture-ia-zone' } }, blocChargementEcran());
  import('./lecture-ia-ecran.js').then((m) => {
    if (etat.vivant) remplir(zone, m.sectionLectureIa(ctx, etat));
  }, (e) => {
    console.warn('Chargement de la lecture IA impossible', e);
    if (etat.vivant) remplir(zone, blocEchecEcran());
  });
  return zone;
}

// ---------------------------------------------------------------- réglages d'un module (ou d'un groupe de modules)

/** Sections d'un bloc de module : celles que ses modules ajoutent à `page`, rangées dans l'ordre déclaré par le registre. */
function sectionsDuModule(item, ctx, arrets) {
  const tampon = h('div', {});
  for (const idModule of item.modules) {
    const api = ctx.apis.get(idModule);
    const arret = api?.reglages?.(tampon, { chezClient: ctx.chezClient, compte: ctx.compte, lecture: !ctx.editeur, actifs: ctx.actifs });
    if (typeof arret === 'function') arrets.push(arret);
  }
  const rang = (el) => { if (el.dataset.enTete) return -1; const i = item.sections.findIndex((s) => s.id === el.id); return i === -1 ? item.sections.length : i; }; // `data-en-tete` : un bloc qui reste au-dessus des sections
  return [...tampon.children].map((el, i) => ({ el, i })).sort((a, b) => rang(a.el) - rang(b.el) || a.i - b.i).map((x) => x.el);
}

/** Amène une section à l'écran ; si elle est rangée dans un bloc replié (ex. « Sauvegardes séparées » des Achats), on l'ouvre d'abord. */
function amenerSection(cible, options) {
  if (!cible) return;
  cible.closest('details')?.setAttribute('open', '');
  cible.scrollIntoView(options);
}

/** Raccourcis vers les sections d'une longue page (le CRM en a une douzaine) ; une section masquée (option éteinte) n'a pas de raccourci.
 *  Un bloc qui n'est pas une section peut aussi avoir son raccourci (attribut `data-raccourci`, déclaré dans le registre comme une section) ;
 *  l'attribut `data-raccourci-titre` donne un libellé court au raccourci d'une section hors registre (PR AL : les pastilles tiennent sur une ligne à 1280 px) ;
 *  l'attribut `data-alerte` ajoute un petit point rouge au raccourci (« il manque quelque chose » dans ce bloc). */
function raccourcis(item, zone) {
  const barre = h('nav', { class: 'reglages-raccourcis', 'aria-label': 'Dans cette page' });
  let signature = null;
  const maj = () => {
    const visibles = [...zone.querySelectorAll('section.carte-section[id], [data-raccourci][id]')].filter((el) => !el.hidden && !el.parentElement?.closest('details')); // une section rangée dans un bloc replié (ex. « Sauvegardes séparées » des Achats) n'a pas de raccourci
    const lignes = visibles.map((el) => ({ id: el.id, titre: item.sections.find((s) => s.id === el.id)?.libelle ?? el.dataset.raccourciTitre ?? el.querySelector('h2')?.textContent ?? el.id, alerte: el.hasAttribute('data-alerte') }));
    barre.hidden = visibles.length < 3;
    const nouvelle = JSON.stringify(lignes);
    if (nouvelle === signature) return; // rien n'a changé pour la barre (ex. une frappe dans un champ) : on ne recrée pas les boutons, le focus reste
    signature = nouvelle;
    remplir(barre, ...lignes.map((l) => h('button', { type: 'button', class: 'reglages-raccourci', dataset: { vers: l.id },
      onclick: () => amenerSection(zone.querySelector(`[id="${CSS.escape(l.id)}"]`), { behavior: 'smooth', block: 'start' }) }, l.titre, // la section est relue à chaque clic : elle peut avoir été redessinée
    l.alerte ? h('span', { class: 'reglages-raccourci-alerte', dataset: { role: 'alerte-raccourci' } }, h('span', { class: 'sr-only' }, ' (à compléter)')) : null)));
  };
  maj();
  const observateur = typeof MutationObserver === 'function' ? new MutationObserver(maj) : null;
  observateur?.observe(zone, { attributes: true, attributeFilter: ['hidden', 'data-alerte'], subtree: true, childList: true });
  return { barre, arreter: () => observateur?.disconnect() };
}

const LECTEUR_PERMIS = '[data-lecteur-permis]';

/** Lecteur : tout ce qui n'est pas un téléchargement permis est verrouillé, bloc par bloc (un `fieldset` désactivé n'a pas d'exception). Le titre d'un bloc replié reste ouvrable. */
function verrouillerSauf(parent) {
  for (const el of [...parent.children]) {
    if (el.matches(LECTEUR_PERMIS) || el.tagName === 'SUMMARY') continue;
    if (['H2', 'H3', 'P'].includes(el.tagName) && !el.querySelector('input, select, textarea, button')) continue; // un titre ou un texte seul n'a rien à verrouiller
    if (el.querySelector(LECTEUR_PERMIS)) { verrouillerSauf(el); continue; }
    const verrou = h('fieldset', { class: 'reglages-verrou', disabled: true });
    el.replaceWith(verrou);
    verrou.append(el);
  }
  return parent;
}

function contenuModule(item, ctx, arrets) {
  const elements = sectionsDuModule(item, ctx, arrets);
  const enTete = h('header', { class: 'page-tete' }, h('div', {},
    h('p', { class: 'etiquette' }, `Réglages du module · ${item.libelle}`),
    h('h2', { class: 'reglages-titre' }, item.libelle)));
  if (!elements.length) {
    return [enTete, section(`reglages-${item.id}`, item.libelle, item.icone,
      h('p', { class: 'aide', dataset: { role: 'aucun-reglage' } }, item.resume || 'Ce module n’a pas de réglage pour l’instant.'),
      item.ouvrir ? h('a', { class: 'bouton bouton-secondaire', href: lien(item.ouvrir) }, icone('chevron-right', { taille: 16 }), `Ouvrir ${item.libelle}`) : null)];
  }
  // fieldset désactivé = lecteur : tout est consultable, rien ne se modifie. Seule exception : les téléchargements marqués `data-lecteur-permis` (ils étaient sur les écrans, où un lecteur les avait).
  const permis = !ctx.editeur && elements.some((el) => el.matches(LECTEUR_PERMIS) || el.querySelector(LECTEUR_PERMIS));
  const zone = permis ? verrouillerSauf(h('div', { class: 'reglages-sections' }, ...elements)) : h('fieldset', { class: 'reglages-sections', disabled: !ctx.editeur }, ...elements);
  const avis = ctx.editeur ? null : h('p', { class: 'aide reglages-lecture', role: 'status' }, icone('info', { taille: 14 }), 'Tu es lecteur de cet espace : tu peux consulter ces réglages, pas les modifier.');
  const r = raccourcis(item, zone);
  arrets.push(r.arreter);
  return [enTete, avis, r.barre, zone];
}

// ---------------------------------------------------------------- page

/**
 * Monte la page Réglages dans `conteneur` (appelée à chaque changement d'adresse sous `reglages`). Renvoie `quitter()`.
 * `ctx` : { apis: Map(id -> api), actifs: [ids], chezClient, client (identifiant), nomEspace, marque, fiche, compte, editeur, surMarque(marque) (nouvelle marque enregistrée), surDeconnexion,
 *   retourVillage (route de l'accueil village, ou null : lien « Retour au village » en haut de la page, sur toutes les sections ; jamais sur la plateforme des clients,
 *   ni en accueil classique, interrupteur « Mon accueil » du 27/11/2026), accueil (carte « Mon accueil », voir carteMonAccueil ; null dans le portail devis) }.
 */
export function monterReglages(conteneur, segs, ctx) {
  arreterCourant();
  // Serveur de test (J7, 06/12/2026) : les réglages (Firestore) sont PARTAGÉS avec la production ; sur le site de test, personne ne les modifie (même affichage qu'un compte en lecture seule).
  const editeur = ctx.editeur !== false && compteEcrit(ctx.compte) && !estServeurTest();
  const c = { ...ctx, editeur, ...(estServeurTest() ? { accueil: null } : {}), nomEspace: ctx.chezClient ? ctx.nomEspace : nomEspaceRacine(ctx.nomEspace) }; // maison d'un client : son nom, jamais « Chevalier IA OS »
  const items = reglagesDesModules(c.actifs, { masques: modulesCaches(c).masques });
  // « Connexion à la base » : Jérôme seul, à la racine. Maison d'un client, compte non titulaire : ni Déploiement, ni Mes tests, ni Connexion à la base (« Modules actifs » reste visible : ses seuls modules allumés)
  // (une adresse cachée tapée à la main ramène à « Mon espace », comme toute section inconnue). Plateforme des clients (chezClient) : inchangé.
  const espaces = sectionsEspaceVisibles({ chezClient: !!c.chezClient, editeur, jerome: compteReserve(c.compte), techniques: !!c.chezClient || !pagesTechniquesCachees(c.compte) });
  const cible = cibleReglages(segs, { espaces, modules: items });
  if (!cible) { naviguer('reglages', { remplacer: true }); return arreterCourant; } // section inconnue (ou réservée aux éditeurs) : retour à la page d'arrivée

  const arrets = [];
  const etat = { vivant: true, nettoyages: [] }; // écrans de « Mon espace » : plus rien ne s'affiche après avoir quitté la page
  arrets.push(() => { etat.vivant = false; etat.nettoyages.forEach((f) => f()); }); // un retrait en attente (8 s) suit son cours même si on change de page
  // Un éditeur vient d'enregistrer : le nom de la page se met à jour ici, la coquille (menu, barre, onglet, accent) dans espace-modules.js.
  c.surMarque = (m) => {
    ctx.surMarque?.(m);
    document.querySelectorAll('[data-nom-espace]').forEach((el) => { el.textContent = `${el.dataset.nomEspace}${m.nom}`; });
  };
  const contenu = h('div', { class: 'reglages-contenu', dataset: { reglages: `${cible.type}:${cible.id}` } });
  const titreActuel = cible.type === 'espace' ? espaces.find((s) => s.id === cible.id) : items.find((m) => m.id === cible.id);
  if (cible.type === 'espace') {
    contenu.append(h('header', { class: 'page-tete' }, h('div', {}, h('p', { class: 'etiquette', dataset: { nomEspace: 'Réglages de l’espace · ' } }, `Réglages de l’espace · ${c.nomEspace}`), h('h2', { class: 'reglages-titre' }, titreActuel.libelle))));
    const rendu = SECTIONS_ESPACE_RENDU[cible.id]({ ...c, segs }, etat); // `segs` : le 3e segment de l'adresse choisit l'onglet d'une section qui en a (Lecture IA)
    contenu.append(...rendu);
  } else {
    // Les sections d'un module sont dans son fichier d'écrans, chargé à la demande (js/os/ecrans-differes.js) : on l'attend AVANT de ranger les sections (l'ordre du registre
    // ne dépend jamais de l'ordre d'arrivée des fichiers). Déjà là, ou module sans fichier d'écrans : affichage immédiat, comme avant.
    const item = items.find((m) => m.id === cible.id);
    const poser = () => {
      remplir(contenu, ...contenuModule(item, c, arrets).filter(Boolean));
      if (segs[2]) setTimeout(() => amenerSection(contenu.querySelector(`[id="${CSS.escape(segs[2])}"]`), { block: 'start' }), 0); // adresse #/reglages/<module>/<id d'une section>
    };
    const attentes = item.modules.map((id) => c.apis.get(id)?.preparerReglages?.()).filter(Boolean); // null = fichier déjà là
    if (!attentes.length) poser();
    else {
      contenu.append(blocChargementEcran());
      Promise.all(attentes).then(() => {
        if (!etat.vivant) return;
        try { poser(); } catch (e) { // une section a planté pendant le montage différé : le message d'échec, jamais une partie droite vide
          console.error('Montage des réglages du module impossible', e);
          remplir(contenu, blocEchecEcran());
        }
      }, (e) => {
        console.warn('Chargement des réglages du module impossible', e);
        if (etat.vivant) remplir(contenu, blocEchecEcran());
      });
    }
  }

  const lienMenu = (id, libelle, nomIcone, type, etiquette = null) => h('a', {
    class: 'reglages-menu-lien', href: lien(`reglages/${id}`), dataset: { reglage: id, type },
    'aria-current': cible.id === id ? 'page' : null,
  }, icone(nomIcone, { taille: 16 }), h('span', {}, libelle), etiquette ? ' ' : null, etiquette ? h('span', { class: 'reglages-menu-etiquette', dataset: { role: 'etiquette-menu' } }, etiquette) : null);
  const menuListe = h('div', { class: 'reglages-menu-liste', id: 'reglages-menu-liste' },
    h('p', { class: 'reglages-menu-titre' }, 'Espace'),
    ...espaces.map((s) => lienMenu(s.id, s.libelle, s.icone, 'espace', s.etiquette ?? null)),
    items.length ? h('p', { class: 'reglages-menu-titre' }, 'Modules') : null,
    ...items.map((m) => lienMenu(m.id, m.libelle, m.icone, 'module')));
  const boutonMenu = h('button', {
    type: 'button', class: 'reglages-menu-bouton', 'aria-expanded': 'false', 'aria-controls': 'reglages-menu-liste',
    onclick: () => { const ouvert = menu.dataset.ouvert !== 'true'; menu.dataset.ouvert = String(ouvert); boutonMenu.setAttribute('aria-expanded', String(ouvert)); },
  }, icone(titreActuel.icone ?? 'settings', { taille: 16 }), h('span', {}, titreActuel.libelle), icone('chevron-down', { taille: 16 }));
  const menu = h('nav', { class: 'reglages-menu', 'aria-label': 'Sections des réglages', dataset: { ouvert: 'false' } }, boutonMenu, menuListe);

  vider(conteneur);
  conteneur.append(h('div', { class: 'page page-reglages page-reglages-menu' },
    c.retourVillage ? h('a', { class: 'bouton bouton-discret reglages-retour-village', href: lien(c.retourVillage), dataset: { action: 'retour-village' } }, icone('chevron-left', { taille: 16 }), 'Retour au village') : null,
    h('header', { class: 'page-tete page-tete-reglages' }, h('div', {}, h('p', { class: 'etiquette', dataset: { nomEspace: '' } }, c.nomEspace), h('h1', {}, 'Réglages'))),
    h('div', { class: 'reglages-corps' }, menu, contenu)));

  courant = { arreter: () => { arrets.forEach((f) => f()); } };
  return arreterCourant;
}
