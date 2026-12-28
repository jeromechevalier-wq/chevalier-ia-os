// Écrans d'un client (chantier 7) : après la connexion, la page #/espace/<client> montre le menu et les écrans des SEULS modules actifs
// de ce client (registre.js), avec ses données sous clients/<client>/… (cheminBaseClient). Un module non actif n'est ni chargé ni
// accessible, même par son adresse directe : sa route affiche « page introuvable ». Les routes des modules sont #/espace/<client>/crm/…
// (le préfixe est géré par router.js). Ce fichier ne lit pas Firestore lui-même (les modules le font, sous leur chemin de base) ;
// la vraie protection reste dans les règles (firestore.plateforme.rules).
import { MODULES_CLIENT } from './modules.js';
import { cheminBaseClient } from './chemins.js';
import { moduleAccessible, premiereRoute, routeModernisee, devisSansAffaires } from './registre.js';
import { definirPrefixe, routeCourante, routeDepuisHash, segments, surChangementRoute, naviguer, lien, suivreLiensDuPrefixe } from './router.js';
import { monterCoquille } from './shell.js';
import { monterReglages } from './reglages-differe.js'; // la page Réglages n'est chargée qu'à son ouverture (étape 4B du temps de chargement)
import { rendreJournal } from './journal.js';
import { demarrerJournal, arreterJournal } from './journal-donnees.js';
import { definirChezClient, definirLogoEspace } from './contexte.js';
import { appliquerIdentite } from './identite.js';
import { normaliserMarque, routeDansEspace } from './marque.js';
import { portailDevisBranche } from './portail-branche.js';
import { PORTAILS, portailDeRoute, modulesDuPortail, cleEntreeDe, ecranSocleDeRoute } from './portail.js';
import { actionsDuPortail } from './portail-actions.js';
import { h, icone, vider, remplir, fermerFenetresDeSession } from './ui.js';
import { monterModules } from './montage.js';
import { repere, sessionOuverte } from './reperes.js';
import { CROCHETS_TEST } from './firebase.js';
import { saisieDeRoute } from './recherche-logique.js';
import { demarrer as demarrerSocle, arreter as arreterSocle } from '../modules/crm/donnees.js';

/**
 * Monte les modules actifs d'un client. Renvoie une fonction `fermer()` (déconnexion ou changement de compte).
 * `actifs` doit venir de modulesActifsDuClient() : au moins un module, dépendances respectées.
 */
export async function ouvrirEspaceModules(racine, { client, marque, compte, actifs, equipe = null, fiche = null, surDeconnexion, depassee = () => false }) {
  repere('connexion'); // compte connu et réglages de l'espace lus : les modules se montent
  const modules = MODULES_CLIENT.filter((m) => actifs.includes(m.id)); // ordre de démarrage du registre (affaires avant projets)
  const apis = await monterModules(modules); // tous en même temps, Map dans l'ordre du registre ; un échec jette EchecMontage (js/os/espace.js affiche « Réessayer ») : rien n'est démarré
  if (depassee()) return () => {}; // déconnexion ou autre compte pendant le chargement : la page affichée reste (comme js/main.js)
  const base = cheminBaseClient(client);
  // Portail devis seul (js/os/portail.js) : #/espace/<client>/portail-devis. Mêmes modules montés et démarrés, mais menu, « + » et recherche réduits.
  const entree = cleEntreeDe(routeDepuisHash(location.hash));
  const portail = portailDevisBranche() ? portailDeRoute(routeDansEspace(routeDepuisHash(location.hash))?.reste) : null; // débranché le 30/11/2026 (js/os/portail.js) : main.js a déjà réécrit l'adresse
  const idsPortail = portail ? modulesDuPortail(portail.id, actifs) : null; // [] = Devis non acheté : coque au menu vide + « Page introuvable »
  const modulesCoquille = idsPortail ? modules.filter((m) => idsPortail.includes(m.id)) : modules;
  const apisCoquille = idsPortail ? new Map([...apis].filter(([id]) => idsPortail.includes(id))) : apis;
  definirPrefixe(portail ? `espace/${client}/${portail.id}` : `espace/${client}`);
  // Socle commun (05/11/2026) : fiches Personnes/Organisations et journal, avant les modules ; le module Affaires, s'il est actif, démarre par-dessus en complet.
  demarrerJournal(compte, base); // le journal commun de l'espace démarre avant le socle et les modules
  demarrerSocle(compte, base, { noyau: true, equipe, nomEspace: marque?.nom || '' });
  for (const api of apis.values()) api.demarrer({ compte, cheminBase: base, equipe, nomEspace: marque?.nom || '' }); // equipe : membres de l'espace (fiche du client), pour « Confiée à »
  document.body.classList.remove('page-espace');
  appliquerIdentite(marque, client); // titre, icône, appli installée et accent de l'interface = ceux du client
  definirChezClient(true); // masque ce qui est personnel à Jérôme (Charles, sauvegarde, GitHub…) ; les célébrations n'y existent qu'avec leur option, et l'image de Charles n'y est jamais
  definirLogoEspace(marque.logo); // le logo de l'espace peut servir d'image aux célébrations (lu en direct, jamais recopié)
  const accueil = portail ? PORTAILS[portail.id].accueil : premiereRoute(actifs);
  const retour = portail && idsPortail.length ? { libelle: PORTAILS[portail.id].libelleRetour, href: lien(PORTAILS[portail.id].accueil, `espace/${client}`) } : null;
  const coquille = monterCoquille(racine, compte, { apis: apisCoquille, modules: modulesCoquille, client: { nom: marque.nom, logo: marque.logo }, accueil, retour, actionsRetour: retour ? actionsDuPortail(PORTAILS[portail.id]) : [], menu: portail ? PORTAILS[portail.id].menu : null, supplements: portail ? PORTAILS[portail.id].supplements : [], surDeconnexion });
  /** Un éditeur vient d'enregistrer nom, couleur ou logo : tout ce qui est visible se met à jour tout de suite, sans recharger (les autres appareils au prochain chargement). */
  const surMarque = (nouvelle) => {
    Object.assign(marque, normaliserMarque({ actif: true, ...nouvelle }) ?? nouvelle); // mêmes formes que la marque lue à l'ouverture (images : { url, alt })
    appliquerIdentite(marque, client);
    definirLogoEspace(marque.logo);
    coquille.majClient({ nom: marque.nom, logo: marque.logo });
  };
  let vue = null; // { cle, quitter }
  const arretLiens = suivreLiensDuPrefixe();

  function afficherRoute(route) {
    if (cleEntreeDe(routeDepuisHash(location.hash)) !== entree) return; // la clé d'entrée a changé : la page va se recharger, aucune navigation ici
    const modernisee = route === 'journal' ? route : routeModernisee(route); // `journal` seul = le Journal des modifications (nouvelle route de la coque) ; `journal/historique`… restent redirigés // ancien lien #/espace/<client>/journal/… -> automatisations/… (renommage du 16/10/2026)
    if (modernisee !== route) { naviguer(modernisee, { remplacer: true }); return; }
    const segs = segments(route);
    if (!segs.length) { naviguer(accueil, { remplacer: true }); return; }
    if (segs[0] === 'reglages') { // page Réglages de l'espace : toujours accessible, quels que soient les modules actifs
      if (vue?.cle !== 'reglages') {
        vue?.quitter?.();
        vider(coquille.contenu);
        vue = { cle: 'reglages', quitter: null };
      }
      vue.quitter = monterReglages(coquille.contenu, segs, { apis, actifs, chezClient: true, client, nomEspace: marque.nom, marque, fiche, compte, surMarque, surDeconnexion });
      coquille.activer(segs.join('/'));
      return;
    }
    const saisieRecherche = saisieDeRoute(segs.join('/')); // page « Résultats » de la recherche globale (H5, décision 11) : écran de la coque, servi quels que soient les modules actifs
    if (saisieRecherche !== null) {
      const cleRecherche = `recherche:${saisieRecherche}`;
      if (vue?.cle !== cleRecherche) { vue?.quitter?.(); vider(coquille.contenu); vue = { cle: cleRecherche, quitter: null }; }
      import('./recherche-resultats.js').then((mod) => {
        if (vue?.cle !== cleRecherche) return;
        vider(coquille.contenu);
        vue.quitter?.();
        vue.quitter = mod.monterResultats(coquille.contenu, { saisie: saisieRecherche, chercher: coquille.rechercherTout, ouvrir: coquille.ouvrirDansOnglet });
      }).catch((e) => {
        console.warn(e);
        if (vue?.cle === cleRecherche) { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      coquille.activer(segs.join('/'));
      return;
    }
    if (segs[0] === 'journal' && segs.length === 1) { // Journal des modifications : écran de la coque, servi quels que soient les modules actifs (comme Réglages)
      if (vue?.cle !== 'journal') {
        vue?.quitter?.();
        vider(coquille.contenu);
        vue = { cle: 'journal', quitter: null };
      }
      const quitterJournal = rendreJournal(coquille.contenu);
      if (typeof quitterJournal === 'function') vue.quitter = quitterJournal;
      coquille.activer('journal');
      return;
    }
    // Clients : le socle est toujours servi dans le portail, avec ou sans Affaires. Portail débranché le 30/11/2026 : chez un client qui a Devis sans Affaires,
    // les fiches Personnes et Organisations (liens des devis, anciennes adresses du portail, entrée « Clients » du menu : registre.js ENTREE_CLIENTS) s'ouvrent aussi dans l'espace habituel, jamais « Page introuvable ».
    const socleHorsPortail = !idsPortail && devisSansAffaires(actifs);
    const socle = idsPortail?.length || socleHorsPortail ? ecranSocleDeRoute(segs) : null;
    if (socle) {
      if (vue?.cle !== 'socle') { vue?.quitter?.(); vider(coquille.contenu); vue = { cle: 'socle', quitter: null }; }
      import('./portail-socle.js').then((mod) => {
        if (vue?.cle !== 'socle') return;
        vider(coquille.contenu);
        vue.quitter?.();
        vue.quitter = mod.monterEcranSocle(coquille.contenu, socle);
      }).catch((e) => {
        console.warn(e);
        if (vue?.cle === 'socle') { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      coquille.activer(segs.join('/'));
      return;
    }
    const m = modules.find((x) => x.prefixe === segs[0]);
    if (!m || !moduleAccessible(segs[0], actifs) || (idsPortail && !idsPortail.includes(m.id))) {
      vue?.quitter?.();
      const vueIntrouvable = { cle: 'introuvable', quitter: null };
      vue = vueIntrouvable;
      vider(coquille.contenu);
      if (idsPortail) {
        const liens = idsPortail.length
          ? { retourHref: lien(accueil), completHref: m && moduleAccessible(segs[0], actifs) ? lien(segs.join('/'), `espace/${client}`) : null }
          : { retourHref: lien('', `espace/${client}`), retourHorsPortail: true }; // Devis non acheté : le portail est vide, on renvoie à l'espace complet
        import('./portail-introuvable.js').then((mod) => { // chargé à la demande (23/12/2026), comme dans js/main.js : portail débranché, rien à faire dans le noyau
          if (vue === vueIntrouvable) coquille.contenu.append(mod.blocIntrouvablePortail(liens)); // sinon l'utilisateur est déjà ailleurs
        }).catch((e) => {
          console.warn(e);
          if (vue === vueIntrouvable) coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.'));
        });
      } else {
        coquille.contenu.append(h('div', { class: 'page-introuvable' },
          h('h1', {}, 'Page introuvable'),
          h('p', { class: 'aide' }, "Cette page n'existe pas ou n'est pas disponible dans cet espace."),
          h('a', { class: 'bouton bouton-principal', href: lien(accueil) }, icone('house', { taille: 16 }), "Retour à l'accueil")));
      }
      coquille.activer('');
      return;
    }
    const cle = `module:${m.id}`;
    if (vue?.cle !== cle) {
      vue?.quitter?.();
      vider(coquille.contenu);
      vue = { cle, quitter: null };
    }
    const quitter = apis.get(m.id).afficher(coquille.contenu, segs.slice(1), { compte, objectifs: false, poste: coquille.posteDeEcran?.(segs.join('/')) ?? null });
    if (typeof quitter === 'function') vue.quitter = quitter;
    // Comme js/main.js : un écran qui a redirigé pendant son affichage (naviguer synchrone) a déjà activé la coque sur la route d'arrivée ; ne pas la remettre sur l'ancienne.
    if (segments(routeCourante()).join('/') === segs.join('/')) coquille.activer(segs.join('/'));
  }

  const arretRoute = surChangementRoute(afficherRoute);
  afficherRoute(routeCourante());
  sessionOuverte(modules.map((m) => m.id), { sansEcrans: CROCHETS_TEST.sansPrechargementEcrans === true }); // au repos : écrans des modules allumés préchargés ; résumé des repères en console

  return function fermer() {
    fermerFenetresDeSession(); // comme js/main.js : rien de la session ne reste par-dessus la page de connexion
    arretRoute();
    arretLiens();
    vue?.quitter?.();
    coquille.arreter?.();
    for (const api of apis.values()) api.arreter();
    arreterSocle(); // après les modules (idempotent si Affaires a déjà tout arrêté)
    arreterJournal(); // en dernier : plus aucune écriture possible
    definirPrefixe('');
    definirChezClient(false);
    definirLogoEspace(null);
  };
}
