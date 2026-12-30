// Coquille de l'OS : menu latéral repliable, thèmes sombre et clair, profil, écran de connexion.
import { h, icone, vider, remplir, lirePreference, ecrirePreference, estTelephone, champIntelligent, ouvrirMenu } from './ui.js';
import { MODULES } from './modules.js';
import { blocsDuMenu, routeArriveeMenu, moduleDeRoute, COMPTEURS_SUIVIS, CREATIONS_DU_MENU } from './registre.js';
import { badgeDe, definirBadge, surBadge, texteBadge, phraseBadge, compteurDe, compteurValide, annoncerCompteur, surCompteur, texteCompteur, suivreCompteurs, promessesCompteurs, oublierCompteursServeur, noterModulesMontes, surVisibiliteMenu } from './badges.js';
import { naviguer, lien, routeCourante as routeDeLAdresse, requeteCourante, surAdresseRemplacee, surNavigationAnnulee, estUnRemplacement } from './router.js';
import { rendreHauteur, noterReplis, rendreReplis, groupeOnglet } from './hauteur-retenue.js';
import { blocsDeLaColonne, blocDeLaRoute, boutonModule, creationsDuBloc, nomsCreables } from './menu-modules.js';
import { creerMagasinPostes } from './postes.js';
import { creerBarrePostes } from './barre-postes.js';
import { creerBarreSousPostes } from './barre-sous-postes.js';
import { cleDeChoseDeRoute, entreesAllumees, appliquerRouteSure, cibleDeFermeture, cibleSansOnglet, creerPostesDeEcran, familleAffichee, pageParDefaut, ongletsPrincipaux, listeARetenir, principalDePage } from './postes-coque.js';
import { modulesDuPortail, PORTAIL_DEVIS_ACTIF } from './portail.js';
import { modeTestAllume, definirModeTest, surModeTest } from './mode-test.js';
import { connexionNeutre, maisonNeutre, nomAfficheMaison, logoMaison } from './identite-maison.js';
import { titreOnglet } from './serveur.js';
import { pagesTechniquesCachees } from './acces-reserve.js';
import { ajouterPhotosConnexion } from './connexion-photos.js';
import { moyensSurLEcran } from './connexion-ecrans.js';
import { saisieAssezLongue, limiterGroupes, fusionnerStatuts, texteErreurModule, iconeDuType, routeResultats, texteAucunResultat, ordonnerGroupes, EVENEMENT_RECHERCHE } from './recherche-logique.js';

/** Les parties de l'aide : identifiant de section, et les modules (ou préfixes de route) qui y mènent. */
const SECTIONS_AIDE = [['achats', /^(achats(factures|chantiers|fournisseurs|articles)|tableauachats|rentabilite)$/], ['tresorerie', /^tresorerie$/], ['previsionnel', /^previsionnel$/]];
const segmentCourant = () => routeDeLAdresse().split('/')[0];

// Routes sans entrée de menu -> entrée allumée à leur place (l'écran principal de leur module).
/** Écrans d'une « application de module » (règle générale du 27/11/2026, docs/consignes-ui.md) : pas de menu à gauche ni de barre du haut de la coque ; l'écran porte son propre en-tête
 *  (maison › nom de l'appli à gauche, statistiques puis roue dentée à droite). La maison de l'en-tête ramène à l'accueil de l'espace, où le menu revient. */
export const PAGES_APPLICATION = []; // aucune aujourd'hui : l'application Factures (pile, tableau, réglages) est retirée depuis le 23/12/2026 ; la règle reste pour une prochaine application
/** Exception gardée (Décision prise seul, 05/12/2026) : l'accueil « village » d'une maison (ROUTE_VILLAGE de maison-village.js) tient entier dans la fenêtre sans défilement (verrou V21) et n'a jamais eu de barre (V11) :
 *  la barre de 60 px le ferait défiler. À confirmer par Jérôme. */
const ROUTES_SANS_BARRE = ['accueil'];
const ROUTES_SOUS_ENTREE = [['projets/archives', 'projets/projets'], ['projets/modeles', 'projets/projets'], ['crm/organisations', 'crm/personnes']]; // dernière : dans le portail devis seul, les organisations n'ont pas d'entrée, « Clients » s'allume ; le menu complet a sa propre entrée Organisations (entrée exacte gagnante)

// ---------------------------------------------------------------- thème

export function themeCourant() {
  return document.documentElement.dataset.theme === 'clair' ? 'clair' : 'sombre';
}

export function appliquerTheme(theme) {
  const t = theme === 'clair' ? 'clair' : 'sombre';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'clair' ? '#f5f5f3' : '#1b1a1e');
  document.querySelectorAll('[data-role="bascule-theme"]').forEach(majBoutonTheme);
}

export function basculerTheme() {
  const t = themeCourant() === 'sombre' ? 'clair' : 'sombre';
  ecrirePreference('theme', t);
  appliquerTheme(t);
}

function majBoutonTheme(bouton) {
  const sombre = themeCourant() === 'sombre';
  const libelle = sombre ? 'Thème clair' : 'Thème sombre';
  remplir(bouton, icone(sombre ? 'sun' : 'moon'), h('span', { class: 'menu-texte' }, libelle));
  bouton.setAttribute('aria-label', libelle);
  bouton.dataset.infobulle = libelle;
}

export function boutonTheme(classe = 'menu-entree') {
  const b = h('button', { type: 'button', class: classe, dataset: { role: 'bascule-theme' }, onclick: basculerTheme });
  majBoutonTheme(b);
  return b;
}

// ---------------------------------------------------------------- baguette (marque)

export function baguette(taille = 28) {
  // Deux versions du SVG du site : l'une pour le thème sombre, l'autre pour le clair (choix en CSS).
  return h('span', { class: 'baguette', style: { width: `${taille}px`, height: `${taille}px` } },
    h('img', { class: 'baguette-sombre', src: 'assets/logo/marque-inverse.svg', alt: '', width: String(taille), height: String(taille) }),
    h('img', { class: 'baguette-claire', src: 'assets/logo/marque.svg', alt: '', width: String(taille), height: String(taille) }));
}

// ---------------------------------------------------------------- écran de connexion

export function afficherConnexion(racine, { message = '', surConnexion, enCours = false, lienEnAvant = false }) {
  vider(racine);
  document.body.classList.add('page-connexion');
  const bouton = h('button', { type: 'button', class: 'bouton bouton-google', disabled: enCours, onclick: async () => {
    bouton.disabled = true;
    try { await surConnexion(); } finally { bouton.disabled = false; }
  } }, icone('log-in', { taille: 18 }), 'Se connecter avec Google');
  // Moyens éteints : `moyens` ne contient que le bouton Google (docs/connexion-sans-google.md).
  const moyens = moyensSurLEcran({ boutonGoogle: bouton, classe: 'bouton bouton-connexion-autre', lienEnAvant });
  const marque = h('div', { class: 'connexion-marque' }, h('img', { src: 'assets/logo/marque-inverse.svg', alt: '', width: '28', height: '28' }), h('span', {}, 'Chevalier IA'));
  const refus = message ? h('p', { class: 'message-refus', role: 'alert' }, icone('triangle-alert', { taille: 16 }), message) : null;
  if (connexionNeutre()) {
    // Maison d'un client (reglages_maison/public : nom_espace ou connexion_neutre) : ni Charles, ni Jérôme, ni « Chevalier IA OS ».
    nommerOnglet(nomAfficheMaison());
    // Photos du métier du client (maison/connexion-*.jpg, copiées avant le déploiement, jamais dans le dépôt) : ajoutées à droite si elles existent.
    const ecran = h('div', { class: 'connexion-ecran' },
      h('div', { class: 'connexion', dataset: { connexion: 'neutre' } },
        marque,
        // Logo de la maison (reglages_maison/public.logo, réglé dans Mon espace) : à gauche du nom ; absent = le nom seul, comme avant.
        h('div', { class: 'connexion-identite' },
          logoMaison() ? h('img', { class: 'connexion-logo-maison', src: logoMaison(), alt: '', dataset: { role: 'logo-maison' } }) : null,
          h('h1', {}, nomAfficheMaison())),
        h('p', { class: 'connexion-lead' }, 'Accès réservé aux comptes autorisés.'),
        refus,
        ...moyens));
    racine.append(ecran);
    ajouterPhotosConnexion(ecran).catch(() => {});
    return;
  }
  racine.append(h('div', { class: 'connexion' },
    marque,
    h('div', { class: 'scene' },
      h('div', { class: 'orbite o1' }),
      h('div', { class: 'orbite o2' }),
      h('div', { class: 'charles-flottant' }, h('img', { src: 'assets/charles-portrait.png', alt: 'Charles, l’assistant IA, te salue', width: '512', height: '384' }))),
    h('h1', {}, 'Chevalier IA OS'),
    h('p', { class: 'connexion-lead' }, 'L’espace de travail de Jérôme et Charles.'),
    refus,
    ...moyens,
    h('p', { class: 'connexion-pied' }, 'Accès réservé aux comptes autorisés.')));
}

// ---------------------------------------------------------------- coquille

/** Espace de Jérôme (racine) : même forme que l'identité d'un client, `logo` = la baguette (fonction qui fabrique l'image à la taille voulue). */
export const ESPACE_RACINE = Object.freeze({ nom: 'Chevalier IA OS', logo: baguette, accent: 'OS' });

/** Titre de l'onglet (et nom court de l'appli sur l'écran d'accueil d'un iPhone) d'une maison neutre. Chez Jérôme, jamais appelé : index.html reste tel quel. */
function nommerOnglet(nom) {
  document.title = titreOnglet(nom);
  document.head.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', [...nom].slice(0, 12).join(''));
}

/** Mon espace d'une maison vient d'enregistrer le nom ou le logo : l'onglet suit (le menu et la barre du haut : coquille.majClient). */
export function nommerOngletMaison() { if (maisonNeutre()) nommerOnglet(nomAfficheMaison()); }

/** Identité affichée de l'espace racine : celle de Jérôme (ESPACE_RACINE), sauf dans une maison neutre (nom de la maison, logo Chevalier IA, sans le « OS »). */
export function espaceRacineAffiche() {
  return maisonNeutre() ? { nom: nomAfficheMaison(), logo: logoMaison() || baguette } : ESPACE_RACINE; // logo de la maison (Mon espace) s'il y en a un, sinon la baguette
}

/** Nom d'un espace ; `accent` (facultatif) = dernier mot mis en valeur (le « OS » jaune de la marque de Jérôme). */
function nomEspace(c) {
  return c.accent && c.nom.endsWith(` ${c.accent}`) ? [c.nom.slice(0, -c.accent.length), h('b', {}, c.accent)] : [c.nom];
}

/** Logo d'un espace : adresse d'image (client), fonction qui fabrique l'image (baguette de la racine) ou rien. */
function logoEspace(logo, taille, classe) {
  if (typeof logo === 'function') return logo(taille);
  return logo ? h('img', { class: classe, src: logo, alt: '', width: String(taille), height: String(taille) }) : null;
}

/**
 * Monte la coquille pour le compte connecté.
 * Renvoie { contenu, activer(route), majClient(nouveau), arreter() }.
 * Options : `modules` (défaut : tous) ; `client` = { nom, logo, accent? } (identité de l'espace : la même forme chez Jérôme, où elle vaut ESPACE_RACINE, et chez un client) ;
 * `accueil` = première route ; `retour` = { libelle, href } (portail devis seul : entrée du menu du compte, lien vers l'espace complet) ; `actionsRetour` = [{ id, libelle, icone, surClic }] entrées du menu du compte, avant ce lien.
 * Disposition « façon Gmail » (23/12/2026) : à gauche la colonne fixe des modules (nom et nombre jaune, js/os/menu-modules.js), à côté le menu du module affiché, que ☰ masque
 * ou remontre (Cmd/Ctrl+B, choix retenu) ; masqué, survoler un module montre son menu par-dessus la page. Réglages, Journal des modifications, « Connecter mon ChatGPT », thème
 * et déconnexion sont dans le menu utilisateur (le rond du compte, en bas de la colonne).
 */
// Largeur du menu (colonne des modules comprise) : bornes et défaut (le même défaut que --menu-elargi dans css/tokens.css ; le script de index.html applique la valeur mémorisée avant le premier rendu).
export const MENU_LARGEUR = { min: 200, max: 420, defaut: 240, pas: 16 };
const borneLargeur = (n) => Math.min(MENU_LARGEUR.max, Math.max(MENU_LARGEUR.min, Math.round(n)));
/** Largeur mémorisée ; absente, illisible ou hors bornes -> la largeur par défaut. */
export function largeurMemorisee() {
  const brut = lirePreference('menu-largeur', null);
  const n = /^\d{3}$/.test(String(brut)) ? Number(brut) : NaN;
  return n >= MENU_LARGEUR.min && n <= MENU_LARGEUR.max ? n : MENU_LARGEUR.defaut;
}
const poserLargeur = (n) => document.documentElement.style.setProperty('--menu-largeur', `${n}px`);

export function monterCoquille(racine, compte, { surDeconnexion, apis = new Map(), modules = MODULES, client = ESPACE_RACINE, accueil = 'crm/accueil', retour = null, actionsRetour = [], menu: entreesPortail = null, supplements = [] }) {
  vider(racine);
  document.body.classList.remove('page-connexion');
  const racineDeJerome = client === ESPACE_RACINE; // CRM racine (chez Jérôme ou dans une maison), jamais un espace de la plateforme des clients
  if (client === ESPACE_RACINE && maisonNeutre()) { client = espaceRacineAffiche(); nommerOnglet(client.nom); } // maison d'un client : son nom, jamais « Chevalier IA OS »
  const elargi = lirePreference('menu', 'elargi') !== 'replie'; // `elargi` = menu du module affiché (au premier lancement), `replie` = masqué
  const idsModules = modules.map((x) => x.id);

  const entrees = [];
  const entreesBadge = []; // [{ a, entree, pastille, lu }] : les entrées dont le module déclare une pastille (registre.js, champ `badge`) ; la coque ne connaît aucun module en particulier
  const entreesSelonModule = []; // [{ a, entree }] : entrées montrées ou cachées par leur module (registre.js, `selonModule` ; js/os/badges.js)
  const entreesCompteur = []; // [{ a, entree, compteur }] : entrées du menu par métiers qui portent un compteur (A21, registre.js `rubriques`)
  const resterSurPlace = (ev, chemin) => { if (ev.button === 0 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey && requeteCourante() !== '' && routeDeLAdresse() === chemin) ev.preventDefault(); };
  const nav = h('nav', { class: 'menu-nav', 'aria-label': 'Navigation' });
  // Un bloc du menu par module ou groupe de modules (le CRM réunit affaires et projets : registre.js, blocsDuMenu), lui-même coupé en sections ;
  // une fine ligne sépare deux sections (CSS), jamais de titre. Un module sans entrée de menu (Connecter mon ChatGPT) n'a pas de bloc.
  const blocs = blocsDuMenu(idsModules, { visibles: entreesPortail ?? [], supplements }).filter((m) => m.sections.length);
  const groupes = new Map(); // bloc → son morceau du menu : un seul est montré à la fois (fenêtre étroite : tous, dans le tiroir)
  for (const m of blocs) {
    const groupe = h('div', { class: 'menu-groupe', dataset: { bloc: m.id } });
    m.sections.forEach((liste, i) => {
      // Menu rangé par métiers (A21, registre.js `rubriques`) : une rubrique a un titre (petites capitales grises, ou nom de famille : `familles`) ; les autres sections gardent leur fine ligne, sans titre.
      const titre = m.titres?.[i] ?? null;
      const fiche = m.fiches?.[i] ?? null; // « Comptabilité » : le titre d'une fiche (Trésorerie, Prévisionnel), au-dessus de sa première rubrique
      const section = h('div', { class: `menu-section${titre ? ' menu-section-titree' : ''}${m.familles ? ' menu-section-famille' : ''}${fiche ? ' menu-section-fiche' : ''}`, ...(titre ? { role: 'group', 'aria-label': titre, dataset: { rubrique: titre } } : {}) },
        fiche ? h('div', { class: 'menu-titre-fiche menu-texte', dataset: { fiche } }, fiche) : null,
        titre ? h('div', { class: 'menu-titre-rubrique menu-texte', 'aria-hidden': 'true' }, titre) : null);
      for (const e of liste) {
        const a = h('a', { class: 'menu-entree', href: lien(e.chemin), dataset: { nom: e.nomPage ?? e.libelle, chemin: e.chemin, ...(e.prefixe ? { prefixe: e.prefixe } : {}), ...(e.aussi ? { aussi: e.aussi } : {}) } },
          icone(e.icone), h('span', { class: 'menu-texte' }, e.court ?? e.libelle));
        // AM3 : l'adresse d'une liste porte maintenant son état (?tri=…). Cliquer l'entrée de la page où l'on est déjà ne fait rien, comme avant (sinon l'adresse « nue » du lien diffère de l'adresse actuelle et l'écran se remonte).
        a.addEventListener('click', (ev) => resterSurPlace(ev, e.chemin));
        if (e.compteur) {
          // Compteur (A21) : jaune ou gris, la coche verte à 0, RIEN tant que le nombre n'est pas connu (lecture en cours ou en échec : jamais un faux 0 ni un faux ✓).
          const c = h('span', { class: `menu-compteur menu-compteur-${e.compteur.couleur === 'jaune' ? 'jaune' : 'gris'}`, hidden: true, dataset: { role: 'compteur-menu', cle: e.compteur.cle } },
            h('span', { 'aria-hidden': 'true', class: 'menu-compteur-nombre' }), h('span', { class: 'sr-only' }));
          a.append(c);
          entreesCompteur.push({ a, entree: e, compteur: c });
        }
        if (e.badge) {
          // Pastille ronde jaune (jamais de rouge, 23/12/2026) : le nombre est vu à l'œil (aria-hidden), la phrase « n à valider » est lue par les lecteurs d'écran (texte masqué).
          const pastille = h('span', { class: 'menu-badge', hidden: true, dataset: { role: 'badge-menu' } }, h('span', { 'aria-hidden': 'true', class: 'menu-badge-nombre' }), h('span', { class: 'sr-only' }));
          a.append(pastille);
          entreesBadge.push({ a, entree: e, pastille });
        }
        if (e.selonModule) { a.hidden = true; entreesSelonModule.push({ a, entree: e }); } // cachée tant que son module n'a rien dit
        entrees.push(a);
        section.append(a);
      }
      groupe.append(section);
    });
    nav.append(groupe);
    groupes.set(m.id, groupe);
  }
  // Colonne des modules : un bouton par bloc, qui ouvre la première entrée du module (« À valider » d'abord pour un module à pastille : l'adresse suit celle de l'entrée).
  const colonne = blocsDeLaColonne(blocs).map((bloc) => ({ bloc, ...boutonModule(bloc) }));
  const premiereEntree = (id) => groupes.get(id)?.querySelector('.menu-entree') ?? null;
  function majColonne() {
    for (const { bloc, element, majNombre } of colonne) {
      const dansLeBloc = (x) => groupes.get(bloc.id).contains(x.a);
      majNombre([
        ...entreesCompteur.filter((x) => dansLeBloc(x) && x.entree.compteur.couleur === 'jaune').map((x) => ({ n: compteurDe(x.entree.compteur.cle), texte: x.entree.compteur.texte })),
        ...entreesBadge.filter(dansLeBloc).map((x) => ({ n: badgeDe(x.entree.module), texte: x.entree.badge.texte })),
      ]);
      element.setAttribute('href', premiereEntree(bloc.id)?.getAttribute('href') ?? lien(accueil));
    }
  }
  const navModules = h('nav', { class: 'menu-modules', 'aria-label': 'Modules' }, ...colonne.map((x) => x.element));
  /** Compteur d'une entrée (A21) : rien tant qu'il est inconnu, la coche verte à 0, le nombre sinon ; la phrase complète est lue par les lecteurs d'écran. */
  function majCompteurEntree({ a, entree, compteur }) {
    const cfg = { ...entree.compteur, ...(apis.get(entree.module)?.motsCompteurMenu?.(entree.compteur.cle) ?? {}) }; // mots donnés par le module (« IA »)
    const n = compteurDe(cfg.cle);
    compteur.hidden = n === null;
    compteur.classList.toggle('menu-compteur-ok', n === 0);
    // Le nombre, et les mots du dessin (« IA », « nouvelles ») à part.
    const { avant = '', apres = '', apresUn = apres } = cfg;
    const mots = n === null || n === 0 ? ['', ''] : [avant, n === 1 ? apresUn : apres];
    compteur.firstChild.replaceChildren(
      ...(mots[0] ? [h('span', { class: 'menu-compteur-mot' }, `${mots[0]} `)] : []),
      texteCompteur(n),
      ...(mots[1] ? [h('span', { class: 'menu-compteur-mot' }, ` ${mots[1]}`)] : []));
    compteur.lastChild.textContent = n === null ? '' : n === 0 ? 'rien à faire' : `${n} ${cfg.texte ?? ''}`.trim();
    a.dataset.compteur = n === null ? '' : String(n);
  }
  entreesCompteur.forEach(majCompteurEntree);
  const arretAffichageCompteurs = surCompteur((cle) => { entreesCompteur.filter((x) => x.entree.compteur.cle === cle).forEach(majCompteurEntree); majColonne(); });
  // Lecture des compteurs APRÈS le premier affichage du menu (jamais bloquant), une seule fois par menu monté. PERF1 · P2 (16/12/2026) : UN appel à la porte pour tous les
  // compteurs du menu (js/os/badges.js, action `compteurs_menu`), limité à 10 s ; en repli (porte sans l'action, base Supabase), la lecture d'avant de chaque module
  // (`lireCompteurMenu` de son API). Erreur ou délai : rien n'est montré. Un nombre annoncé par un écran pendant la lecture l'emporte (badges.js, annoncerCompteur).
  let compteursVivants = true;
  const lireDuModule = (cle) => apis.get(entreesCompteur.find((x) => x.entree.compteur.cle === cle)?.entree.module)?.lireCompteurMenu;
  const clesMenu = [...new Set(entreesCompteur.map((x) => x.entree.compteur.cle))].filter((cle) => typeof lireDuModule(cle) === 'function');
  const lireModule = (cle) => lireDuModule(cle)(cle, { compte });
  const minuteurCompteurs = setTimeout(() => {
    if (!clesMenu.length) return;
    const avant = new Map(clesMenu.map((cle) => [cle, compteurDe(cle)]));
    const promesses = promessesCompteurs(clesMenu, { lireModule });
    for (const cle of clesMenu) {
      promesses[cle].then((n) => { if (compteursVivants && compteurValide(n) !== null && compteurDe(cle) === avant.get(cle)) annoncerCompteur(cle, n); });
    }
  }, 0);
  // « Courrier » et « Nouvelles factures » (registre.js, COMPTEURS_SUIVIS) : relus toutes les minutes tant que l'onglet est visible, sans rien recharger d'autre ; un seul appel
  // neuf pour les deux (la demande en vol est partagée), ou la lecture d'avant du module en repli.
  const clesSuivies = COMPTEURS_SUIVIS.filter((cle) => clesMenu.includes(cle));
  const lecturesSuivies = clesSuivies.map((cle) => [cle, () => promessesCompteurs(clesSuivies, { lireModule, neuf: true })[cle]]);
  const arretSuiviCompteurs = suivreCompteurs(lecturesSuivies);
  /** Met à jour la pastille et le lien d'une entrée : le lien arrive sur l'écran du badge quand il y a quelque chose à traiter, sinon sur l'entrée habituelle. */
  function majBadgeEntree({ a, entree, pastille }) {
    const n = badgeDe(entree.module);
    pastille.hidden = n === 0;
    pastille.firstChild.textContent = n > 0 ? texteBadge(n) : '';
    pastille.lastChild.textContent = n > 0 ? phraseBadge(n, entree.badge.texte) : '';
    a.setAttribute('href', lien(routeArriveeMenu(entree, n)));
    a.dataset.badge = String(n);
  }
  entreesBadge.forEach(majBadgeEntree);
  const arretAffichageBadges = surBadge((id) => { entreesBadge.filter((x) => x.entree.module === id).forEach(majBadgeEntree); majColonne(); });
  majColonne();
  noterModulesMontes(idsModules); // « le module voisin est-il là ? » (L6) : les écrans et les onglets le demandent ici, jamais au menu
  let routeAllumee = '';
  const montrerEntree = (cle, visible) => {
    let change = false;
    for (const { a, entree } of entreesSelonModule) if (entree.selonModule === cle && a.hidden === visible) { a.hidden = !visible; change = true; }
    if (change && routeAllumee) allumerMenu(routeAllumee);
  };
  const arretVisibiliteMenu = surVisibiliteMenu(montrerEntree);
  for (const { entree } of entreesSelonModule) {
    Promise.resolve(apis.get(entree.module)?.lireVisibiliteMenu?.(entree.selonModule, { compte }))
      .then((v) => { if (typeof v === 'boolean') montrerEntree(entree.selonModule, v); })
      .catch((e) => console.warn('menu : visibilité non lue', e?.code ?? e?.message));
  }
  // Écoute permanente tant que la coque existe : chaque module à pastille fournit `ecouterBadge(rappel)` dans son API (le rappel reçoit un nombre) ; arrêtée avec la coque.
  const arretsEcoutes = entreesBadge.map(({ entree }) => {
    try { return apis.get(entree.module)?.ecouterBadge?.((n) => definirBadge(entree.module, n)) ?? null; } catch (e) { console.warn('badge indisponible', e?.code); return null; }
  });

  const boutonRepli = h('button', {
    type: 'button', class: 'bouton-icone menu-repli', dataset: { role: 'bascule-menu' }, 'aria-controls': 'menu-du-module',
    onclick: () => definirElargi(coquille.dataset.menu !== 'elargi'),
  }, icone('menu', { taille: 22 }));
  const initiale = (taille, nomAccessible = false) => h('span', {
    class: 'avatar avatar-initiale', style: { width: `${taille}px`, height: `${taille}px` },
    ...(nomAccessible ? { role: 'img', 'aria-label': compte.nom } : { 'aria-hidden': 'true' }),
  }, [...String(compte.nom || '?')][0].toUpperCase());
  // Nom et logo de l'espace, en petit sous le nom du module : un lien vers l'accueil de l'espace (28/11/2026) ; menu masqué, le logo seul reste dans la colonne.
  // Le nom accessible commence par le nom visible (commande vocale), puis dit où va le lien.
  const libelleAccueil = () => `${client.nom || 'Espace'} : aller à l'accueil`;
  const marqueNom = h('a', { class: 'menu-marque-nom', href: lien(accueil), dataset: { role: 'marque-accueil' } });
  const marqueColonne = h('a', { class: 'menu-colonne-marque', href: lien(accueil), dataset: { role: 'marque-colonne' } });
  const remplirMarque = () => {
    remplir(marqueColonne, logoEspace(client.logo, 26, 'menu-logo-client'));
    marqueColonne.setAttribute('aria-label', libelleAccueil());
    marqueColonne.hidden = !client.logo; // sans logo, rien à montrer : pas de lien vide
    remplir(marqueNom, logoEspace(client.logo, 16, 'menu-logo-client'), h('span', { class: 'menu-texte' }, ...nomEspace(client)));
    marqueNom.setAttribute('aria-label', libelleAccueil());
  };
  remplirMarque();

  // Mode test : entrée du menu « Jérôme » (après le thème). Cliquer bascule le mode et le menu RESTE ouvert, comme le thème.
  const boutonModeTest = h('button', { type: 'button', class: 'menu-pop-entree menu-pop-mode-test', role: 'menuitemcheckbox', dataset: { role: 'mode-test' }, onclick: () => definirModeTest(!modeTestAllume()) });
  const majModeTest = () => {
    const v = modeTestAllume();
    remplir(boutonModeTest, icone('flask-conical', { taille: 16 }), h('span', { class: 'menu-pop-mode-test-texte' }, 'Mode test'), v ? icone('check', { taille: 16 }) : null);
    boutonModeTest.setAttribute('aria-checked', String(v));
  };
  majModeTest();
  // Menu utilisateur : s'ouvre vers le haut depuis le nom du compte (ouvrirMenu, placement 'haut').
  const boutonCompte = h('button', {
    type: 'button', class: 'menu-compte', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'menu-utilisateur', dataset: { role: 'menu-utilisateur', infobulle: compte.nom },
  }, initiale(32), h('span', { class: 'menu-texte compte-nom' }, compte.nom), h('span', { class: 'menu-texte compte-chevron' }, icone('chevron-up', { taille: 16 })));
  let fermerCompte = null;
  const allerDepuisMenu = (route) => () => { if (estTelephone()) ouvrirMobile(false); naviguer(route); }; // le menu = une page : jamais d'onglet (06/12/2026)
  boutonCompte.addEventListener('click', () => {
    if (boutonCompte.getAttribute('aria-expanded') === 'true') { fermerCompte?.(); return; }
    const items = [
      ...(compte.email && compte.email.toLowerCase() !== String(compte.nom || '').toLowerCase() ? [{ texte: compte.email }] : []),
      { libelle: 'Réglages', icone: 'settings', action: allerDepuisMenu('reglages') },
      // Espace complet : « Portail devis » mène au portail de la même installation (préfixe de l'espace appliqué par naviguer : #/portail-devis chez Jérôme, #/espace/<client>/portail-devis chez un client) ; seulement si Devis est actif ici (décision de Jérôme du 10/11/2026).
      // Débranché le 30/11/2026 (un seul type d'affichage) : pour rebrancher, PORTAIL_DEVIS_ACTIF = true dans js/os/portail.js.
      ...(PORTAIL_DEVIS_ACTIF && !retour && modulesDuPortail('portail-devis', idsModules).length ? [{ libelle: 'Portail devis', icone: 'file-text', action: allerDepuisMenu('portail-devis') }] : []),
      // Portail devis seul : « Exporter mes données » et « Espace complet » vivent ici, plus dans le menu latéral (décision de Jérôme du 10/11/2026).
      ...actionsRetour.map((x) => ({ libelle: x.libelle, icone: x.icone, action: x.surClic })),
      ...(retour && /^#\//.test(retour.href) ? [{ libelle: retour.libelle, icone: 'layout-dashboard', action: () => { if (estTelephone()) ouvrirMobile(false); location.hash = retour.href; } }] : []), // adresse construite par la coque (jamais saisie) ; hors du préfixe client, comme l'ancien lien data-hors-prefixe
      ...(idsModules.length && !(racineDeJerome && pagesTechniquesCachees(compte)) ? [{ libelle: 'Voir le journal des modifications', icone: 'history', action: allerDepuisMenu('journal') }] : []), // dès qu'un module est actif : le Journal est un écran de la coque ; maison d'un client : titulaire seul
      ...(idsModules.includes('mcp') ? [{ libelle: 'Connecter mon ChatGPT', icone: 'link', action: allerDepuisMenu('mcp/infos') }] : []),
      { noeud: boutonTheme('menu-pop-entree') },
      { noeud: boutonModeTest },
      { separateur: true },
      { libelle: 'Se déconnecter', icone: 'log-out', action: surDeconnexion },
    ];
    fermerCompte = ouvrirMenu(boutonCompte, items, { placement: 'haut', id: 'menu-utilisateur' });
  });

  // Poignée de redimensionnement (bord droit du menu déplié, ordinateur seulement) : souris, stylet, doigt (pointer events) et clavier.
  let largeur = largeurMemorisee();
  const poignee = h('div', { class: 'menu-poignee', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Largeur du menu', tabindex: '0', dataset: { role: 'poignee-menu' } });
  const maxFenetre = () => Math.max(MENU_LARGEUR.min, Math.min(MENU_LARGEUR.max, Math.floor(window.innerWidth / 2))); // jamais plus de la moitié de la fenêtre
  const largeurAffichee = () => Math.min(largeur, maxFenetre());
  function majPoignee() {
    poignee.setAttribute('aria-valuemin', String(MENU_LARGEUR.min));
    poignee.setAttribute('aria-valuemax', String(maxFenetre()));
    poignee.setAttribute('aria-valuenow', String(largeurAffichee()));
    poignee.setAttribute('aria-valuetext', `${largeurAffichee()} px`);
  }
  function definirLargeur(n, { memoriser = true } = {}) {
    largeur = Math.min(borneLargeur(n), maxFenetre());
    poserLargeur(largeur);
    if (memoriser) ecrirePreference('menu-largeur', String(largeur));
    majPoignee();
  }
  let glisse = false;
  let largeurAvant = largeur;
  let pointeur = null;
  /** Fin d'un tirage : valide la largeur atteinte, ou revient à celle d'avant (Échap, perte du pointeur, poignée disparue). */
  function finGlisse({ annuler = false } = {}) {
    if (!glisse) return;
    glisse = false;
    coquille.classList.remove('menu-glisse');
    document.removeEventListener('keydown', surToucheGlisse, true);
    try { if (pointeur !== null) poignee.releasePointerCapture(pointeur); } catch { /* déjà relâché */ }
    pointeur = null;
    if (annuler) definirLargeur(largeurAvant, { memoriser: false }); else definirLargeur(largeur);
  }
  function surToucheGlisse(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finGlisse({ annuler: true }); }
    else if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'b') { e.preventDefault(); e.stopPropagation(); } // pas de repli pendant un tirage
  }
  poignee.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    glisse = true;
    largeurAvant = largeurAffichee();
    pointeur = e.pointerId;
    poignee.setPointerCapture(e.pointerId);
    coquille.classList.add('menu-glisse');
    document.addEventListener('keydown', surToucheGlisse, true);
  });
  poignee.addEventListener('pointermove', (e) => { if (glisse) definirLargeur(e.clientX - menu.getBoundingClientRect().left, { memoriser: false }); });
  poignee.addEventListener('pointerup', () => finGlisse());
  poignee.addEventListener('pointercancel', () => finGlisse({ annuler: true }));
  poignee.addEventListener('lostpointercapture', () => finGlisse({ annuler: true }));
  poignee.addEventListener('dblclick', () => definirLargeur(MENU_LARGEUR.defaut));
  poignee.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const cible = { ArrowLeft: largeurAffichee() - MENU_LARGEUR.pas, ArrowRight: largeurAffichee() + MENU_LARGEUR.pas, Home: MENU_LARGEUR.min, End: maxFenetre() }[e.key];
    if (cible === undefined) return;
    e.preventDefault();
    definirLargeur(cible);
  });
  const surRedimension = () => majPoignee();
  window.addEventListener('resize', surRedimension);
  poserLargeur(largeur);
  majPoignee();

  // Bandeau orange tant que le mode est allumé : élément propre de la zone, non collant, avec son bouton « Éteindre ».
  const bandeauTest = h('div', { class: 'bandeau-test', role: 'status', dataset: { role: 'bandeau-test' } },
    h('span', { class: 'bandeau-test-texte' }, 'MODE TEST : ce que tu crées ici est marqué test et n’entre pas dans les statistiques'),
    h('button', { type: 'button', class: 'bouton', dataset: { role: 'eteindre-mode-test' }, onclick: () => definirModeTest(false) }, 'Éteindre'));
  const majBandeauTest = () => { bandeauTest.hidden = !modeTestAllume(); };
  majBandeauTest();
  arretsEcoutes.push(surModeTest(() => { majModeTest(); majBandeauTest(); }));

  // « + Nouveau » (23/12/2026, remplace le rond « + » de droite) : en haut du menu, ce que le module affiché permet de créer.
  const actions = [...apis.values()].flatMap((api) => api.actionsRapides || []);
  let routeCourantePlus = ''; // l'écran affiché : sur l'Accueil, « + Nouveau » garde la liste complète
  const creations = (id = blocMontre) => creationsDuBloc(blocs.find((b) => b.id === id), apis, actions,
    { accueil: id === blocCourant && routeCourantePlus === 'crm/accueil', regle: CREATIONS_DU_MENU[id] });
  // Une seule chose à créer : le bouton l'ouvre tout de suite ; sinon le petit menu, recalculé à chaque ouverture (droits, base).
  const ouvrirCreations = (ancre, id) => {
    const liste = creations(id);
    if (liste.length === 1 && !liste[0].desactive) { liste[0].action?.(); return; }
    ouvrirMenu(ancre, liste.map((a) => ({ libelle: a.libelle, icone: a.icone, action: a.action, desactive: a.desactive, titreInfo: a.titreInfo })), { alignement: 'gauche' });
  };
  const ouvrirPlus = (e) => { majPlus(); ouvrirCreations(e.currentTarget, blocMontre); };
  const boutonPlus = h('button', { type: 'button', class: 'bouton-plus', 'aria-haspopup': 'menu', 'aria-describedby': 'plus-description', dataset: { role: 'bouton-plus' }, onclick: ouvrirPlus }, icone('plus', { taille: 18 }), 'Nouveau');
  // Ce qu'il y a derrière le bouton, sans l'ouvrir : la ligne grise (vue par tous) et la description lue (« Créer : … »), aussi au survol.
  const lignePlus = h('p', { class: 'ligne-plus', 'aria-hidden': 'true', dataset: { role: 'ligne-plus' } });
  const descriptionPlus = h('span', { class: 'sr-only', id: 'plus-description' });
  const descriptionMini = h('span', { class: 'sr-only', id: 'plus-mini-description' });
  // Menu replié : un petit « + » en haut de la colonne, pour le module de la PAGE (pas le module survolé).
  const boutonPlusMini = h('button', { type: 'button', class: 'menu-plus-mini', 'aria-label': 'Nouveau', 'aria-haspopup': 'menu', 'aria-describedby': 'plus-mini-description',
    dataset: { role: 'bouton-plus-mini', infobulle: 'Nouveau' }, onclick: (e) => { majPlus(); ouvrirCreations(e.currentTarget, blocCourant); } }, icone('plus', { taille: 18 }));
  const decrire = (bouton, description, liste) => {
    const noms = nomsCreables(liste);
    description.textContent = noms ? `Créer : ${noms}` : '';
    bouton.hidden = liste.length === 0;
    if (liste.length === 1) bouton.removeAttribute('aria-haspopup'); else bouton.setAttribute('aria-haspopup', 'menu');
    return noms;
  };
  const arretVisibilitePlus = surVisibiliteMenu(() => majPlus()); // un écran apprend qu'un droit change : « + Nouveau » suit
  function majPlus() {
    const noms = decrire(boutonPlus, descriptionPlus, creations(blocMontre));
    boutonPlus.title = descriptionPlus.textContent;
    lignePlus.textContent = noms;
    lignePlus.hidden = !noms;
    decrire(boutonPlusMini, descriptionMini, creations(blocCourant));
    boutonPlusMini.dataset.infobulle = descriptionMini.textContent ? `Nouveau. ${descriptionMini.textContent}` : 'Nouveau';
    if (boutonPlusMobile) boutonPlusMobile.hidden = creations(blocMontre).length === 0;
  }

  const titreModule = h('div', { class: 'menu-titre-module', dataset: { role: 'titre-module' } });
  const panneau = h('div', { class: 'menu-panneau', id: 'menu-du-module' },
    h('div', { class: 'menu-marque' }, titreModule, marqueNom),
    boutonPlus,
    lignePlus, descriptionPlus, descriptionMini,
    nav);
  const menu = h('aside', { class: 'menu', id: 'menu', 'aria-label': 'Menu principal' },
    h('div', { class: 'menu-colonne' }, boutonRepli, marqueColonne, boutonPlusMini, navModules, h('div', { class: 'menu-bas' }, boutonCompte)),
    panneau);

  // Le module dont le menu est montré : celui où l'on est ; menu masqué, celui qu'on survole. Hors module (Réglages, Journal…), le dernier reste.
  let blocMontre = null;
  let blocCourant = colonne[0]?.bloc.id ?? null;
  let boutonPlusMobile = null;
  function montrerBloc(id) {
    blocMontre = id;
    for (const [cle, groupe] of groupes) groupe.classList.toggle('montre', cle === id);
    const x = colonne.find(({ bloc }) => bloc.id === id);
    titreModule.textContent = x ? x.bloc.nomColonne ?? x.bloc.libelle : '';
    panneau.setAttribute('aria-label', titreModule.textContent);
    majPlus();
    for (const { bloc, element } of colonne) element.classList.toggle('montre', bloc.id === id);
  }
  montrerBloc(blocCourant);

  // Menu masqué : survoler un module montre son menu par-dessus la page (validé le 23/12/2026). Au clavier : flèche droite sur un module, Échap pour revenir.
  let minuteurSurvol = null;
  const masque = () => coquille.dataset.menu === 'replie' && !estTelephone();
  const surimpression = () => coquille.classList.contains('menu-survol');
  function ouvrirSurimpression(id) { clearTimeout(minuteurSurvol); montrerBloc(id); coquille.classList.add('menu-survol'); }
  function fermerSurimpression() { clearTimeout(minuteurSurvol); if (!surimpression()) return; coquille.classList.remove('menu-survol'); montrerBloc(blocCourant); }
  function fermerBientot() {
    clearTimeout(minuteurSurvol);
    minuteurSurvol = setTimeout(() => { if (document.querySelector('.menu-pop')) fermerBientot(); else fermerSurimpression(); }, 250); // le petit menu de « + Nouveau » est ouvert : on attend
  }
  for (const { bloc, element } of colonne) {
    element.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || !masque()) return;
      clearTimeout(minuteurSurvol);
      minuteurSurvol = setTimeout(() => ouvrirSurimpression(bloc.id), surimpression() ? 60 : 120); // un simple passage de la souris n'ouvre rien
    });
    element.addEventListener('click', (e) => { resterSurPlace(e, premiereEntree(bloc.id)?.dataset.chemin); });
    element.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' || !masque()) return;
      e.preventDefault();
      ouvrirSurimpression(bloc.id);
      premiereEntree(bloc.id)?.focus();
    });
  }
  menu.addEventListener('pointerleave', () => { if (surimpression()) fermerBientot(); else clearTimeout(minuteurSurvol); });
  panneau.addEventListener('pointerenter', () => clearTimeout(minuteurSurvol));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) fermerSurimpression(); });
  menu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !surimpression()) return;
    e.stopPropagation();
    const retour = colonne.find(({ bloc }) => bloc.id === blocMontre)?.element;
    fermerSurimpression();
    retour?.focus();
  });
  menu.addEventListener('focusout', (e) => { if (surimpression() && e.relatedTarget && !menu.contains(e.relatedTarget) && !e.relatedTarget.closest?.('.menu-pop')) fermerSurimpression(); });

  // Info-bulles de la colonne (☰, compte) : en position fixe, pour ne pas être coupées par la colonne ; on leur donne ici leur place (à droite et au milieu du bouton visé).
  const placerInfobulle = (ev) => {
    const cible = ev.target instanceof Element ? ev.target.closest('[data-infobulle]') : null;
    if (!cible || !menu.contains(cible)) return;
    const r = cible.getBoundingClientRect();
    cible.style.setProperty('--ib-x', `${Math.round(r.right + 12)}px`);
    cible.style.setProperty('--ib-y', `${Math.round(r.top + r.height / 2)}px`);
  };
  menu.addEventListener('mouseover', placerInfobulle);
  menu.addEventListener('focusin', placerInfobulle);

  const boutonMobile = h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Ouvrir le menu', 'aria-controls': 'menu', 'aria-expanded': 'false', dataset: { role: 'ouvrir-menu' },
    onclick: () => ouvrirMobile(!coquille.classList.contains('menu-ouvert')) }, icone('menu', { taille: 22 }));
  boutonPlusMobile = h('button', { type: 'button', class: 'bouton-plus-mobile', 'aria-label': 'Nouveau', 'aria-haspopup': 'menu', onclick: ouvrirPlus }, icone('plus', { taille: 20 }));
  const boutonRecherche = h('button', { type: 'button', class: 'bouton-icone bouton-recherche-mobile', 'aria-label': 'Rechercher', dataset: { role: 'ouvrir-recherche' },
    onclick: () => { coquille.classList.toggle('recherche-ouverte'); if (coquille.classList.contains('recherche-ouverte')) setTimeout(() => recherche.focus(), 0); } }, icone('search', { taille: 20 }));

  // Recherche globale (H5, décisions du 05/12/2026) : résultats groupés fournis par les modules (`api.rechercher(saisie, { tout })` → { groupes, statuts? }).
  // Un module qui plante n'est plus ignoré en silence (décision 14) : une ligne dit que ses types n'ont pas pu être cherchés, avec « Réessayer ».
  const nomDuModule = (id) => MODULES.find((m) => m.id === id)?.libelle || id;
  const chercher = (saisie, { tout = false } = {}) => {
    if (!saisieAssezLongue(saisie)) return { groupes: [], statuts: [] };
    const groupes = [];
    const statuts = [];
    for (const [id, api] of apis.entries()) {
      try {
        const r = api.rechercher?.(saisie, { tout }) || {};
        groupes.push(...(r.groupes || []));
        statuts.push(...(r.statuts || []));
      } catch (e) {
        console.warn('Recherche : un module a échoué', e);
        statuts.push({ cle: `erreur:${id}`, etat: 'erreur', texte: texteErreurModule(api.typesRecherche, nomDuModule(id)), types: api.typesRecherche || [], reessayer: true });
      }
    }
    return { groupes: ordonnerGroupes(groupes).map((g) => ({ ...g, icone: g.icone ?? iconeDuType(g.titre) })), statuts: fusionnerStatuts(statuts) };
  };
  // La page « Résultats » est un onglet de travail (décision 11, famille « Recherche ») : son adresse est une route de chose, elle ouvre ou retrouve SON onglet ; un résultat qui est une chose ouvre l'onglet
  // de cette chose ; un résultat qui est une page s'affiche sans onglet (le menu = une page, 06/12/2026).
  const ouvrirDansOnglet = (route) => { naviguer(route); };
  let statutsAffiches = [];
  const recherche = champIntelligent({
    etiquette: 'Rechercher', placeholder: 'Rechercher (/)', icone: 'search', classe: 'recherche-globale',
    // « Aucun résultat » seulement quand tout a répondu : ni attente, ni type qui n'a pas pu être cherché (sa ligne le dit).
    messageVide: (saisie) => (saisieAssezLongue(saisie) && !statutsAffiches.length ? texteAucunResultat(saisie) : null),
    fournir: (saisie) => {
      const r = chercher(saisie);
      statutsAffiches = r.statuts;
      return { groupes: limiterGroupes(r.groupes), statuts: r.statuts }; // 3 résultats par groupe (décision 9)
    },
    pied: (saisie) => ({ pied: true, saisie: String(saisie).replace(/\s+/g, ' ').trim(), libelle: `Voir tous les résultats pour « ${String(saisie).replace(/\s+/g, ' ').trim()} »`, chemin: routeResultats(saisie) }),
    lienDe: (el) => (el?.chemin ? lien(el.chemin) : null),
    surChoix: (el) => {
      if (!el?.chemin) return;
      // Tout choix (résultat ou « Voir tous… ») : l'onglet de la chose (ou la page Résultats), sans faire disparaître la page Résultats ni un sous-onglet.
      ouvrirDansOnglet(el.pied ? routeResultats(el.saisie) : el.chemin);
      coquille.classList.remove('recherche-ouverte');
      setTimeout(() => { recherche.effacer(); recherche.entree.blur(); }, 0);
    },
  });
  recherche.entree.dataset.role = 'recherche-globale';
  // Une réponse du serveur arrive après la frappe (recherche des achats) : la liste ouverte se redessine.
  window.addEventListener(EVENEMENT_RECHERCHE, () => { if (document.activeElement === recherche.entree) recherche.redessiner(); });
  // Entrée sans flèche : ouvre le premier résultat. Après un choix aux flèches, le champ a déjà agi (`defaultPrevented`) ; liste fermée par Échap : rien.
  recherche.entree.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.defaultPrevented || recherche.entree.getAttribute('aria-expanded') !== 'true') return;
    recherche.element.querySelector('.suggestion')?.click();
  });
  // L'aide (25/12/2026, js/aide/) : un bouton seulement si la personne a un module qui a des articles ; il ouvre la partie de l'écran où l'on est. Rien n'est chargé avant le clic.
  // 30/12/2026 (demande de Jérôme) : un vrai lien vers un AUTRE onglet du navigateur, l'écran en cours ne bouge pas. Dans l'aide elle-même, il revient au sommaire sans ouvrir un onglet de plus.
  const boutonAide = idsModules.some((id) => SECTIONS_AIDE.some(([, re]) => re.test(id)))
    ? h('a', { class: 'bouton bouton-secondaire bouton-aide', rel: 'noopener noreferrer', dataset: { role: 'ouvrir-aide' } }, icone('circle-help', { taille: 16 }), 'Aide')
    : null;
  /** L'adresse du bouton suit l'écran affiché (clic, clic molette et clic droit ouvrent la même page). */
  const majBoutonAide = () => {
    if (!boutonAide) return;
    const segment = segmentCourant();
    const section = SECTIONS_AIDE.find(([, re]) => re.test(segment))?.[0];
    boutonAide.setAttribute('href', lien(section ? `aide/${section}` : 'aide'));
    if (segment === 'aide') { boutonAide.removeAttribute('target'); boutonAide.removeAttribute('aria-label'); }
    else { boutonAide.setAttribute('target', '_blank'); boutonAide.setAttribute('aria-label', 'Aide (nouvel onglet)'); }
  };
  majBoutonAide();
  const barreOutils = h('div', { class: 'barre-outils' }, recherche.element, boutonAide);

  const marqueHaut = h('a', { class: 'barre-haut-marque', href: lien(accueil) });
  const remplirMarqueHaut = () => { remplir(marqueHaut, logoEspace(client.logo, 22, 'barre-haut-logo'), h('span', {}, ...nomEspace(client))); marqueHaut.setAttribute('aria-label', libelleAccueil()); };
  remplirMarqueHaut();
  const barreHaut = h('header', { class: 'barre-haut' }, boutonMobile, marqueHaut, boutonRecherche, boutonPlusMobile, initiale(30, true));
  const voile = h('div', { class: 'voile-menu', onclick: () => ouvrirMobile(false) });
  const contenu = h('main', { class: 'contenu', id: 'contenu', tabindex: '-1' });
  // Barre des onglets de travail (P5) : sous la recherche, collée en haut au défilement avec les sous-onglets (A13), au-dessus du bandeau « mode test ». Un magasin par coque montée (rien n'est gardé au rechargement, O12).
  const magasinPostes = creerMagasinPostes();
  let fermetureEnAttente = []; // clés des postes qu'on ferme (l'actif, ou toute une famille avec « Tout fermer ») : ils ne disparaissent qu'à l'arrivée de la route suivante (une garde de sortie peut annuler la navigation)
  let routeCourante = ''; // la route affichée : sa famille est celle de la barre quand aucun onglet n'est actif
  const adresseActuelle = (adresse) => { try { return decodeURIComponent(adresse) === decodeURIComponent(location.hash); } catch { return adresse === location.hash; } }; // le navigateur peut encoder l'adresse
  let fermetureSousEnAttente = null; // { cle, cleSous } : le sous-onglet actif qu'on ferme ne disparaît qu'à l'arrivée de l'adresse voisine (comme la fermeture d'un onglet du haut)
  // 23/12/2026 (demande de Jérôme, remplace « en haut » du 09/12/2026) : un geste sur les onglets (clic, « ▾ N autres », ✕) retrouve l'écran tel qu'il a été quitté : hauteur et parties ouvertes.
  // Pour un onglet principal (une liste, sans onglet de chose), ce geste seul rend la hauteur : le menu, lui, ouvre la liste en haut.
  let parOnglet = false;
  const allerAUnOnglet = (adresse) => { if (adresseActuelle(adresse)) return; parOnglet = true; location.hash = adresse; };
  // UNE barre par famille (06/12/2026) : la barre ne montre que les onglets de la famille affichée, à gauche ses onglets principaux (16/12/2026) ; rien à montrer = rangée masquée (`.coquille.sans-postes` : hauteur 0).
  const familleCourante = () => { try { return familleAffichee(magasinPostes, routeCourante, accueil || null); } catch { return null; } };
  // Onglets principaux (16/12/2026) : la dernière liste vue de chaque onglet principal (en mémoire seulement, rien au rechargement ; seulement une entrée du menu : `listeARetenir`).
  const dernieresListes = {};
  // Clé d'onglet de chose -> chemin de l'entrée du menu allumée quand il s'est ouvert : sert au menu de gauche (`entreesAllumees`) ET à l'onglet principal (un seul, 16/12/2026), pour qu'ils disent la même chose.
  const originesOnglets = new Map();
  const dessinerPostes = () => {
    try {
      const famille = familleCourante();
      const postes = famille ? magasinPostes.liste(famille) : [];
      const actif = magasinPostes.actif();
      const principaux = ongletsPrincipaux({ famille, route: routeCourante, actif: Boolean(actif), entrees: descriptionsEntrees(), derniereListe: dernieresListes, lienDe: (x) => lien(x), principalDOrigine: actif ? principalDePage(originesOnglets.get(actif.cle) ?? null) : null });
      barrePostes.maj(postes, actif?.cle ?? null, principaux);
      coquille?.classList.toggle('sans-postes', postes.length === 0 && principaux.length === 0);
    } catch (e) { console.warn('onglets : barre non mise à jour', e?.message); }
    try { // deuxième niveau : la rangée des sous-onglets de l'onglet actif (cachée pour un onglet ordinaire)
      const a = magasinPostes.actif();
      barreSousPostes.maj(a?.fiche ? a : null);
      coquille?.classList.toggle('avec-sous-postes', Boolean(a?.fiche));
    } catch (e) { console.warn('onglets : sous-onglets non mis à jour', e?.message); }
  };
  const barreSousPostes = creerBarreSousPostes({
    // Fermer un sous-onglet : aucune confirmation (décision de Jérôme du 05/12/2026). Actif : on va au voisin ou à la fiche ; sinon il disparaît, l'adresse ne change pas.
    surFermer(cle, cleSous) {
      try {
        const a = magasinPostes.actif();
        if (!a || a.cle !== cle || !a.fiche) return;
        if (a.sousActif !== cleSous) { magasinPostes.fermerSous(cle, cleSous); dessinerPostes(); return; }
        const cible = magasinPostes.cibleFermetureSous(cle, cleSous);
        if (!cible) return;
        if (adresseActuelle(cible.adresse)) { magasinPostes.fermerSous(cle, cleSous); dessinerPostes(); return; } // naviguer ne ferait rien
        fermetureSousEnAttente = { cle, cleSous };
        allerAUnOnglet(cible.adresse);
      } catch (e) { console.warn('onglets : fermeture du sous-onglet impossible', e?.message); }
    },
    surChoixSousCache(sous) { allerAUnOnglet(sous.adresse); },
  });
  // La page de retour par défaut d'une famille, seulement si le menu de l'espace l'a (module absent : l'accueil de la coque, sans onglet).
  const pageDefautDisponible = (famille) => {
    const route = pageParDefaut(famille);
    return route && entreesAllumees(route, descriptionsEntrees(), ROUTES_SOUS_ENTREE).some(Boolean) ? route : null;
  };
  /** Va vers `cible` ({ adresse } | { route } | { accueil }) en fermant `cles` à l'arrivée ; si l'adresse est déjà la bonne, ferme tout de suite. */
  const fermerEtAller = (cles, cible) => {
    const adresse = cible.adresse ?? lien(cible.route ?? accueil);
    if (adresseActuelle(adresse)) { cles.forEach((c) => magasinPostes.fermer(c)); activerPostes(routeCourante); return; } // naviguer ne ferait rien
    fermetureEnAttente = cles;
    parOnglet = true;
    if (cible.adresse) location.hash = cible.adresse; else naviguer(cible.route ?? accueil);
  };
  const barrePostes = creerBarrePostes({
    // Fermer un onglet : aucune confirmation (décision du 05/12/2026). Actif : son voisin DANS LA FAMILLE, sinon la dernière page affichée, sinon la page par défaut de la famille.
    surFermer(cle) {
      try {
        const poste = magasinPostes.trouver(cle);
        if (!poste) return;
        if (magasinPostes.actif()?.cle !== cle) { magasinPostes.fermer(cle); dessinerPostes(); return; } // un onglet qui n'est pas actif : il disparaît, l'adresse ne change pas
        const famille = poste.famille ?? null;
        const cible = cibleDeFermeture(magasinPostes.liste(famille), cle, { dernierePage: magasinPostes.dernierePage(), pageDefaut: pageDefautDisponible(famille) });
        if (!cible) { magasinPostes.fermer(cle); dessinerPostes(); return; }
        fermerEtAller([cle], cible);
      } catch (e) { console.warn('onglets : fermeture impossible', e?.message); }
    },
    // « Tout fermer » : tous les onglets de la famille affichée, sans confirmation, sans toucher aux autres familles. L'actif en faisait partie : la dernière page affichée.
    surToutFermer() {
      try {
        const famille = familleCourante();
        if (!famille) return;
        const cles = magasinPostes.liste(famille).map((p) => p.cle);
        if (cles.length === 0) return;
        if (!cles.includes(magasinPostes.actif()?.cle)) { magasinPostes.fermerFamille(famille); dessinerPostes(); return; }
        fermerEtAller(cles, cibleSansOnglet({ dernierePage: magasinPostes.dernierePage(), pageDefaut: pageDefautDisponible(famille) }));
      } catch (e) { console.warn('onglets : fermeture impossible', e?.message); }
    },
    surChoixCache(poste) { allerAUnOnglet(poste.adresse); },
  });
  // A13 : la recherche part avec la page ; onglets et sous-onglets restent collés en haut, dans un seul conteneur. Le bandeau « mode test » reste hors de lui (il défile).
  const barresCollantes = h('div', { class: 'barres-collantes' }, barrePostes.element, barreSousPostes.element);
  barresCollantes.addEventListener('click', (e) => {
    const onglet = e.target.closest?.('a[role="tab"]');
    // Un clic qui ouvre ailleurs (Ctrl, Cmd, Maj) ou sur l'onglet déjà affiché ne change rien ici.
    if (onglet && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) && !adresseActuelle(onglet.getAttribute('href'))) parOnglet = true;
  });
  const zone = h('div', { class: 'zone' }, barreOutils, barresCollantes, bandeauTest, contenu);
  const coquille = h('div', { class: 'coquille', dataset: { menu: elargi ? 'elargi' : 'replie' } }, barreHaut, menu, voile, zone);
  racine.append(coquille);

  function definirElargi(v) {
    coquille.dataset.menu = v ? 'elargi' : 'replie';
    ecrirePreference('menu', v ? 'elargi' : 'replie');
    majRepli();
  }
  function majRepli() {
    const v = coquille.dataset.menu === 'elargi';
    const libelle = v ? 'Masquer le menu' : 'Afficher le menu';
    fermerSurimpression();
    boutonRepli.setAttribute('aria-label', libelle);
    boutonRepli.setAttribute('aria-expanded', String(v));
    boutonRepli.dataset.infobulle = libelle;
    // La poignée n'existe que dans l'état déplié (et jamais sur téléphone, où le menu glisse).
    if (v && !estTelephone()) { if (!poignee.isConnected) menu.append(poignee); majPoignee(); } else { finGlisse({ annuler: true }); poignee.remove(); }
  }
  function ouvrirMobile(v) {
    coquille.classList.toggle('menu-ouvert', v);
    boutonMobile.setAttribute('aria-expanded', String(v));
  }
  majRepli();
  const surBascule = window.matchMedia('(max-width: 767px)');
  surBascule.addEventListener?.('change', majRepli);
  nav.addEventListener('click', (e) => { if (e.target.closest('a') && estTelephone()) ouvrirMobile(false); });
  marqueNom.addEventListener('click', () => { if (estTelephone()) ouvrirMobile(false); }); // tiroir du téléphone : il se referme sur l'accueil
  // Le menu et le logo = une PAGE (décision de Jérôme du 06/12/2026) : un clic n'ouvre jamais d'onglet de chose, rien à marquer (la liste a son onglet principal fixe, 16/12/2026).
  const arretAnnulation = surNavigationAnnulee(() => { fermetureEnAttente = []; }); // « Rester » dans la garde de sortie : rien n'a bougé
  // P6 : ce qu'un écran de module sait de son onglet (demande de poste, état en attente) : logique pure dans postes-coque.js, sans minuteur ; la coque lui passe ses gestes.
  // Une navigation annulée (« Rester » dans la garde de sortie) efface la demande et l'attente : second abonnement, le premier garde son texte.
  const postesDeEcran = creerPostesDeEcran({
    magasin: magasinPostes, contexte: (laDemande) => contexteDePostes(laDemande), lien: (x) => lien(x), naviguer: (x, options) => naviguer(x, options), adresseActuelle,
    redessiner: dessinerPostes, appliquer: (route) => activerPostes(route), avertir: (m) => console.warn(m),
  });
  const arretAnnulationDemande = surNavigationAnnulee(() => postesDeEcran.effacer());
  const arretAnnulationSous = surNavigationAnnulee(() => { fermetureSousEnAttente = null; }); // « Rester » : le sous-onglet qu'on voulait fermer reste ouvert
  const arretAnnulationHaut = surNavigationAnnulee(() => { parOnglet = false; }); // « Rester » : le geste sur les onglets n'a mené nulle part

  const ignorerTouche = (e) => {
    const cible = e.target;
    return Boolean(cible && (['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName) || cible.isContentEditable)) || Boolean(document.querySelector('.voile-dialogue'));
  };
  // Raccourcis (ordinateur) : "n" ouvre « Ajouter une personne », "/" place le curseur dans la recherche.
  function surTouche(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (ignorerTouche(e)) return;
    if (e.key === '/') { if (coquille.classList.contains('sans-outils')) return; e.preventDefault(); restauration?.arreter(); window.scrollTo(0, 0); recherche.focus(); } // la recherche n'est plus collée : la page remonte
    else if (e.key === 'n' && !coquille.classList.contains('sans-outils')) {
      const a = actions.find((x) => x.raccourci === 'n');
      if (a) { e.preventDefault(); a.action(); }
    }
  }
  // Cmd+B (Mac) ou Ctrl+B : masque ou affiche le menu du module (écouteur à part : surTouche sort dès qu'une touche Ctrl ou Cmd est pressée). Sans effet sur téléphone.
  function surToucheRepli(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || String(e.key).toLowerCase() !== 'b') return;
    if (ignorerTouche(e) || estTelephone() || document.querySelector('.menu-pop')) return; // un menu flottant ouvert : on ne replie pas le menu dessous
    e.preventDefault();
    definirElargi(coquille.dataset.menu !== 'elargi');
  }
  // Téléphone : Échap referme le tiroir du menu (sauf si une fenêtre ou le menu utilisateur est ouvert : eux d'abord).
  function surToucheTiroir(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || !coquille.classList.contains('menu-ouvert')) return;
    if (document.querySelector('.voile-dialogue, .menu-pop')) return;
    ouvrirMobile(false);
    boutonMobile.focus?.();
  }
  document.addEventListener('keydown', surTouche);
  document.addEventListener('keydown', surToucheTiroir);
  document.addEventListener('keydown', surToucheRepli);

  // Hauteur retenue (A13) : notée en quittant un onglet, rendue quand son contenu est revenu (onglet, retour arrière, lien), avec ce qui était ouvert. Onglet nouveau, page ouverte par le menu : en haut.
  let lieu = null; // { cle, adresse } de l'onglet affiché (null : une page)
  let arrivee = false; // une vraie navigation attend d'être affichée (jamais une redirection, une adresse remplacée ni une relecture)
  let restauration = null;
  let replisEnCours = null;
  let pageAffichee = null; // la page sans onglet de chose (liste d'un onglet principal), sans ses réglages d'adresse (?tri=…)
  const pagesQuittees = new Map(); // page → { y, replis }, en mémoire seulement
  const reglageDefilement = history.scrollRestoration;
  history.scrollRestoration = 'manual'; // le retour arrière du navigateur ne doit pas passer avant la hauteur retenue
  // Posé avant l'écouteur qui affiche l'écran (main.js, espace-modules.js) : l'ancien contenu est encore là, la hauteur est juste.
  const surDepart = () => {
    if (estUnRemplacement()) { restauration?.arreter(); return; }
    replisEnCours?.arreter();
    const pasRetrouves = replisEnCours?.restants() ?? null; // onglet quitté avant l'arrivée de son contenu : ce qui n'a pas pu être rouvert reste noté
    replisEnCours = null;
    if (!restauration?.enCours()) { // retour interrompu avant la fin : ce qui est retenu reste
      const replis = noterReplis(contenu);
      if (pasRetrouves) { const groupes = new Set([...replis.etats.keys()].map(groupeOnglet).filter(Boolean)); for (const [cle, ouvert] of pasRetrouves.etats) if (!replis.etats.has(cle) && !groupes.has(groupeOnglet(cle))) replis.etats.set(cle, ouvert); for (const action of pasRetrouves.actions) replis.actions.add(action); }
      if (lieu) magasinPostes.noterHauteur(lieu.cle, lieu.adresse, window.scrollY, replis);
      else if (pageAffichee) pagesQuittees.set(pageAffichee, { y: window.scrollY, replis });
    }
    restauration?.arreter();
    lieu = null;
    arrivee = true;
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', surDepart);

  let origineSuivie = null; // l'entrée du menu d'où l'on vient (la liste de départ), pour l'onglet principal seulement
  function activer(route) {
    // Décisions 7 et 8 (05/12/2026) : la recherche du haut et le « + » sont sur TOUTES les pages ; seules les « applications de module » (en-tête à elles) n'ont pas la barre.
    const modeAppli = PAGES_APPLICATION.includes(route);
    const avecOutils = !modeAppli && !ROUTES_SANS_BARRE.includes(route);
    coquille.classList.toggle('sans-outils', !avecOutils);
    coquille.classList.toggle('mode-appli', modeAppli);
    if (modeAppli) ouvrirMobile(false);
    coquille.classList.toggle('outils-defilent', route === 'devis/editeur' || route.startsWith('devis/editeur/') || route.startsWith('devis/voir/'));
    if (!avecOutils) coquille.classList.remove('recherche-ouverte');
    // La surbrillance du menu et le rattachement d'un onglet à son entrée partagent la même règle (postes-coque.js, entreesAllumees).
    // Décision du 20/12/2026 (remplace celle du 07/12) : le menu montre toujours l'écran où l'on est vraiment : une chose ouverte en onglet allume l'écran de sa chose parente (`entreeMenu`).
    // L'entrée d'où l'onglet a été ouvert reste notée (oubliée à sa fermeture) pour l'onglet principal de la barre des onglets seulement (16/12/2026).
    const cleChose = cleDeChoseDeRoute(route);
    if (cleChose && !magasinPostes.trouver(cleChose)) originesOnglets.set(cleChose, origineSuivie);
    const entreeAllumee = allumerMenu(route);
    // L'origine suivie d'onglet en onglet (comme avant le 20/12) : celle de la chose affichée si le menu l'a, sinon l'entrée allumée.
    const origineChose = cleChose ? (originesOnglets.get(cleChose) ?? null) : null;
    origineSuivie = origineChose && entrees.some((a) => a.dataset.chemin === origineChose) ? origineChose : entreeAllumee;
    // Colonne des modules : le module où l'on est s'allume et son menu s'affiche ; une page hors module garde le dernier menu, sans rien allumer.
    const ici = blocDeLaRoute(blocs, route, entreeAllumee);
    if (ici) blocCourant = ici;
    routeCourantePlus = String(route ?? '').split('?')[0];
    if (!surimpression()) montrerBloc(blocCourant);
    for (const { bloc, element } of colonne) {
      element.classList.toggle('actif', bloc.id === ici);
      if (bloc.id === ici) element.setAttribute('aria-current', 'true'); else element.removeAttribute('aria-current');
    }
    activerPostes(route);
    if (!arrivee) return;
    arrivee = false;
    const retenue = lieu ? { y: magasinPostes.lireHauteur(lieu.cle, lieu.adresse), replis: magasinPostes.lireReplis(lieu.cle, lieu.adresse) } : (parOnglet && pagesQuittees.get(pageAffichee)) || null;
    parOnglet = false;
    if (retenue?.replis) replisEnCours = rendreReplis(retenue.replis, contenu);
    if (retenue?.y > 0) restauration = rendreHauteur(retenue.y, zone);
  }
  const descriptionsEntrees = () => entrees.filter((a) => !a.hidden).map((a) => ({ chemin: a.dataset.chemin, prefixe: a.dataset.prefixe, aussi: a.dataset.aussi, libelle: a.dataset.nom }));
  /** Allume l'entrée de cette route (les entrées cachées ne comptent pas) et rend son chemin, ou null. */
  function allumerMenu(route) {
    routeAllumee = route;
    const montrees = entrees.filter((a) => !a.hidden);
    const allumees = entreesAllumees(route, descriptionsEntrees(), ROUTES_SOUS_ENTREE);
    for (const a of entrees) {
      const allumee = allumees[montrees.indexOf(a)] === true;
      a.classList.toggle('actif', allumee);
      if (allumee) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    return montrees.find((_, i) => allumees[i])?.dataset.chemin ?? null;
  }
  const contexteDePostes = (laDemande) => ({
    entrees: descriptionsEntrees(), sousEntree: ROUTES_SOUS_ENTREE, accueil: accueil || null, lienDe: (x) => lien(x), demande: laDemande,
    nomDeModule: (segment) => moduleDeRoute(segment)?.nom ?? null,
  });
  /** Met la barre des onglets à jour pour cette route (P5). Une erreur n'empêche ni l'écran ni la navigation : la barre garde son dernier état. */
  function activerPostes(route) {
    routeCourante = typeof route === 'string' ? route : '';
    majBoutonAide();
    const laDemande = postesDeEcran.prendreDemande(); // consommée par CE premier `activer` : appliquée si la route est celle de la demande, abandonnée sinon (l'écran a redirigé)
    try {
      if (fermetureEnAttente.length) { const cles = fermetureEnAttente; fermetureEnAttente = []; cles.forEach((c) => magasinPostes.fermer(c)); }
      if (fermetureSousEnAttente) { const { cle, cleSous } = fermetureSousEnAttente; fermetureSousEnAttente = null; try { magasinPostes.fermerSous(cle, cleSous); } catch (e) { console.warn('onglets : sous-onglet non fermé', e?.message); } }
      const r = appliquerRouteSure(magasinPostes, route, contexteDePostes(laDemande));
      if (r.action === 'erreur') console.warn('onglets : règle non appliquée', r.message);
      const retenue = listeARetenir(routeCourante, descriptionsEntrees());
      if (retenue) dernieresListes[retenue.id] = retenue.route;
    } catch (e) { console.warn('onglets : erreur', e?.message); }
    postesDeEcran.rangerEtatEnAttente();
    dessinerPostes();
    const a = magasinPostes.actif();
    lieu = a ? { cle: a.cle, adresse: a.adresse } : null;
    pageAffichee = a ? null : routeCourante.split('?')[0] || null;
  }
  /** Nouveau nom et nouveau logo de l'espace (un éditeur vient de les enregistrer chez un client) dans le menu et la barre du haut, sans recharger la page. */
  function majClient(nouveau) {
    client = { ...client, ...nouveau };
    remplirMarque();
    remplirMarqueHaut();
  }
  // Un écran qui éteint le filtre de son adresse (remplacerAdresse, A21) ne recharge rien : le menu rallume quand même l'entrée de la nouvelle adresse.
  const arretRemplacement = surAdresseRemplacee((route) => activer(route));
  return { contenu, activer, posteDeEcran: (route) => postesDeEcran.posteDeEcran(route), rechercherTout: (saisie) => chercher(saisie, { tout: true }), ouvrirDansOnglet, majClient, arreter: () => { clearTimeout(minuteurSurvol); window.removeEventListener('hashchange', surDepart); restauration?.arreter(); history.scrollRestoration = reglageDefilement; arretRemplacement(); arretAnnulation(); arretAnnulationDemande(); arretAnnulationSous(); arretAnnulationHaut(); barrePostes.arreter(); barreSousPostes.arreter(); arretsEcoutes.forEach((f) => { try { f?.(); } catch { /* déjà arrêtée */ } }); arretAffichageBadges(); arretVisibiliteMenu(); arretVisibilitePlus(); noterModulesMontes(null); for (const { entree } of entreesBadge) definirBadge(entree.module, 0); compteursVivants = false; clearTimeout(minuteurCompteurs); arretSuiviCompteurs(); oublierCompteursServeur(); arretAffichageCompteurs(); for (const { entree } of entreesCompteur) annoncerCompteur(entree.compteur.cle, null); document.removeEventListener('keydown', surTouche); document.removeEventListener('keydown', surToucheTiroir); document.removeEventListener('keydown', surToucheRepli); window.removeEventListener('resize', surRedimension); surBascule.removeEventListener?.('change', majRepli); } };
}
