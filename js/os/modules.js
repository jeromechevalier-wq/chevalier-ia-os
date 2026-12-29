// Liste des modules de l'OS. La coquille ne connaît les modules que par cette liste.
// Ajouter un module = un dossier js/modules/<nom>/ + sa déclaration dans js/os/registre.js (écrans, collections, outils MCP) + son montage ici.
// Les déclarations (nom, écrans, dépendances…) vivent dans registre.js (sans Firebase, testable seul) ; ce fichier y ajoute seulement
// le montage (import du code du module). Le CRM de Jérôme (racine) utilise tous les modules, dans cet ordre ; chez un client, seuls les
// modules actifs de sa fiche sont montés (js/os/espace-modules.js).
import { MODULES_DECLARES } from './registre.js';

// Fonction de montage : charge le module et renvoie son interface
// { demarrer({ compte, cheminBase }), arreter(), afficher(conteneur, segments, ctx), reglages(conteneur, ctx),
//   actionsRapides: [{ libelle, icone, action }], creationsDuModule? (« + Nouveau » propre au module, js/os/menu-modules.js), rechercher(saisie) → { groupes } }
const MONTAGES = {
  affaires: () => import('../modules/crm/index.js'),
  projets: () => import('../modules/projets/index.js'),
  devis: () => import('../modules/devis/index.js'),
  veille: () => import('../modules/veille/index.js'),
  reseauxsociaux: () => import('../modules/reseauxsociaux/index.js'),
  rdv: () => import('../modules/rdv/index.js'),
  automatisations: () => import('../modules/automatisations/index.js'),
  pilotage: () => import('../modules/pilotage/index.js'),
  tableaudebord: () => import('../modules/tableaudebord/index.js'),
  mcp: () => import('../modules/mcp/index.js'),
  console: () => import('../modules/console/index.js'),
  // Modules Achats (24/11/2026, chez Jérôme seulement : `seulJerome`) : coquilles sans donnée métier.
  achatsfournisseurs: () => import('../modules/achatsfournisseurs/index.js'),
  achatschantiers: () => import('../modules/achatschantiers/index.js'),
  achatsarticles: () => import('../modules/achatsarticles/index.js'),
  achatsfactures: () => import('../modules/achatsfactures/index.js'),
  tableauachats: () => import('../modules/tableauachats/index.js'),
  // Devis 0.2.0 (28/11/2026) : catalogue dans la base d'une maison ; monté seulement si le champ `modules` de la maison le liste (`surReglage`).
  devisbase: () => import('../modules/devisbase/index.js'),
  // Courrier V1 (03/12/2026) : tables et dépôt (serveur) ; aucun écran avant la PR 8 (`ecrans: []`), monté seulement si le champ `modules` d'une maison le liste (`surReglage`).
  courrier: () => import('../modules/courrier/index.js'),
  // Trésorerie (12/12/2026) : tableau par mois en lecture seule (base de l'espace) ; monté seulement si le champ `modules` d'une maison le liste (`surReglage`).
  tresorerie: () => import('../modules/tresorerie/index.js'),
  echeances: () => import('../modules/echeances/index.js'),
  previsionnel: () => import('../modules/previsionnel/index.js'),
  visites: () => import('../modules/visites/index.js'),
  // Rentabilité chantier (24/12/2026) : la fiche d'un chantier, hors menu ; monté seulement si le champ `modules` d'une maison le liste (`surReglage`).
  rentabilite: () => import('../modules/rentabilite/index.js'),
  // gabarit:debut montage
  // gabarit:verrou-debut
  // Module témoin (27/12/2026) : module d'exemple (`gabarit`), jamais monté hors du mode d'essai (js/os/registre.js, `verifierActivation`).
  // gabarit:verrou-fin
  temoin: () => import('../modules/temoin/index.js'),
  // gabarit:montage
};

const versModule = (d) => ({
  id: d.id,
  libelle: d.libelleMenu,
  icone: d.iconeMenu,
  entrees: d.ecrans.map((e) => ({ chemin: e.route, libelle: e.libelle, icone: e.icone })), // sous entrées du menu (et routes principales)
  ...(d.surReglage ? { surReglage: true } : {}), // jamais monté sans le champ `modules` d'une maison (js/os/maison-modules.js), même pour le titulaire
  ...(d.seulJerome ? { seulJerome: true } : {}), // module réservé à Jérôme (Console, modules Achats) : js/main.js ne le monte que pour son compte (sauf réglage `modules` d'une maison : js/os/maison-modules.js)
  prefixe: d.prefixe, // préfixe des routes gérées par le module (#/crm/...)
  monter: MONTAGES[d.id],
});

// Espace de Jérôme (racine) : tous les modules, comme chez un client (décision du 18/10/2026 : même code chez Jérôme et chez les clients,
// une fonction existe d'abord chez lui). Le module « automatisations » existe chez Jérôme depuis le 16/10/2026 et « mcp » (Connecter mon ChatGPT) depuis
// le 18/10/2026 : sa page ne lit rien dans la base à la racine.
export const MODULES = MODULES_DECLARES.map(versModule);
// Espace d'un client de la plateforme : tous les modules possibles (espace-modules.js ne garde que ses modules actifs).
// La Console (`seulJerome`) n'y est jamais : décision du 16/11/2026.
export const MODULES_CLIENT = MODULES_DECLARES.filter((d) => !d.seulJerome).map(versModule);
