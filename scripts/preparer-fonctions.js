// Copie les règles métier de l'appli (js/modules/crm/logique.js, et js/modules/projets/logique.js pour les projets)
// dans functions/partage/ pour que le serveur MCP applique EXACTEMENT les mêmes règles que l'écran. Le déploiement n'envoie que le dossier functions/ : cette copie est faite avant chaque
// déploiement (« predeploy » de firebase.json) et avant chaque test, jamais commitée (functions/partage/ est ignoré par git).
// Aucune dépendance. Usage : node scripts/preparer-fonctions.js
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const destination = join(racine, 'functions', 'partage');
// Publication seulement (RESOURCE_DIR est posé par l'outil) : la garde qui empêche de proposer la suppression de la porte de test ; si elle échoue, la publication s'arrête.
if (process.env.RESOURCE_DIR) {
  try { execFileSync(process.execPath, [join(racine, 'scripts', 'serveur-test', 'garde-production.js')], { stdio: 'inherit' }); } catch { process.exit(1); } // la garde a déjà dit pourquoi
}
mkdirSync(destination, { recursive: true });
copyFileSync(join(racine, 'js', 'modules', 'crm', 'logique.js'), join(destination, 'logique.js'));
console.log('functions/partage/logique.js mis à jour (copie exacte de js/modules/crm/logique.js)');
// La comparaison commune des recherches (22/12/2026), fichier pur sans import. Même nom et même voisinage que chez l'écran : l'import `./recherche-texte.js` de logique.js reste valable ;
// les autres copies l'importaient par `../crm/recherche-texte.js`, réécrit en `./recherche-texte.js` (fonction `copieRecherche`).
if (/^import /m.test(readFileSync(join(racine, 'js', 'modules', 'crm', 'recherche-texte.js'), 'utf8'))) throw new Error('js/modules/crm/recherche-texte.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
copyFileSync(join(racine, 'js', 'modules', 'crm', 'recherche-texte.js'), join(destination, 'recherche-texte.js'));
// T58 (23/12/2026) : la limite de 10 Mo d'un PDF de facture, son filtre et sa phrase, communs à toutes les portes (fichier pur sans import) ; copié aussi vers la plateforme clients (coeur/depot-lien.js l'importe).
const piecesRefusees = readFileSync(join(racine, 'js', 'modules', 'achatscommun', 'pieces-refusees.js'), 'utf8');
if (/^import /m.test(piecesRefusees)) throw new Error('js/modules/achatscommun/pieces-refusees.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
writeFileSync(join(destination, 'pieces-refusees.js'), piecesRefusees);
const copieRecherche = (texte) => texte.replaceAll("from '../crm/recherche-texte.js'", "from './recherche-texte.js'");
console.log('functions/partage/recherche-texte.js mis à jour (copie exacte de js/modules/crm/recherche-texte.js)');
// Version de l'appli (28/11/2026, Console phase 2) : le tampon horaire (functions/src/coeur/tampon-version.js) lit CETTE copie de version.json, chez Jérôme et dans l'immeuble.
copyFileSync(join(racine, 'version.json'), join(destination, 'version.json'));
console.log('functions/partage/version.json mis à jour (copie exacte de version.json)');

// Les règles des projets importent celles du CRM par `../crm/logique.js` ; dans functions/partage/, elles sont côte à côte.
const IMPORT_CRM = "from '../crm/logique.js'";
const projets = copieRecherche(readFileSync(join(racine, 'js', 'modules', 'projets', 'logique.js'), 'utf8'));
if (!projets.includes(IMPORT_CRM)) throw new Error('js/modules/projets/logique.js : import du CRM introuvable');
writeFileSync(join(destination, 'projets.js'), projets.replaceAll(IMPORT_CRM, "from './logique.js'"));
console.log("functions/partage/projets.js mis à jour (copie de js/modules/projets/logique.js, import du CRM réécrit)");

// Module Devis : les calculs (js/modules/devis/logique.js) et le bordereau (articles.js) sont les mêmes pour l'écran et pour les outils de l'assistant.
// Dans functions/partage/ : devis.js (calculs), devis-articles.js (bordereau) ; leurs imports du CRM (`../crm/logique.js`) pointent vers logique.js, côte à côte.
const devisLogique = readFileSync(join(racine, 'js', 'modules', 'devis', 'logique.js'), 'utf8');
const devisArticles = copieRecherche(readFileSync(join(racine, 'js', 'modules', 'devis', 'articles.js'), 'utf8'));
for (const [nom, source] of [['logique.js', devisLogique], ['articles.js', devisArticles]]) {
  if (!source.includes(IMPORT_CRM)) throw new Error(`js/modules/devis/${nom} : import du CRM introuvable`);
}
writeFileSync(join(destination, 'devis.js'), devisLogique.replaceAll(IMPORT_CRM, "from './logique.js'"));
// Dans articles.js : d'abord l'import des calculs du Devis (./logique.js -> ./devis.js), ensuite celui du CRM (../crm/logique.js -> ./logique.js).
// Les ouvrages (ouvrages.js) importent seulement les calculs du Devis : copie devis-ouvrages.js ; articles.js l'importe sous ce nom.
const devisOuvrages = readFileSync(join(racine, 'js', 'modules', 'devis', 'ouvrages.js'), 'utf8');
writeFileSync(join(destination, 'devis-ouvrages.js'), devisOuvrages.replaceAll("from './logique.js'", "from './devis.js'"));
// Les familles (familles.js) n'importent rien : copie telle quelle sous le nom devis-familles.js.
writeFileSync(join(destination, 'devis-familles.js'), readFileSync(join(racine, 'js', 'modules', 'devis', 'familles.js'), 'utf8'));
writeFileSync(join(destination, 'devis-articles.js'), devisArticles.replaceAll("from './logique.js'", "from './devis.js'").replaceAll("from './ouvrages.js'", "from './devis-ouvrages.js'").replaceAll("from './familles.js'", "from './devis-familles.js'").replaceAll(IMPORT_CRM, "from './logique.js'"));
// Le document imprimable du devis (document.js) n'importe que les calculs du Devis : copie devis-document.js, utilisée par la fonction devisPdf.
writeFileSync(join(destination, 'devis-document.js'), readFileSync(join(racine, 'js', 'modules', 'devis', 'document.js'), 'utf8').replaceAll("from './logique.js'", "from './devis.js'"));
console.log('functions/partage/devis.js, devis-ouvrages.js et devis-articles.js mis à jour (copies de js/modules/devis/, imports réécrits)');
// Dictionnaire de vocabulaire (vocabulaire.js, fichier pur) : le moteur qui relie les mots du client à ses articles. Il importe seulement ouvrages.js, familles.js (copié sous devis-familles.js) et le CRM (même réécriture que articles.js).
// SANS la réécriture de './familles.js', l'import casserait au chargement du serveur chez les clients et tous les outils tomberaient : le test K13 charge la copie préparée.
const devisVocabulaire = readFileSync(join(racine, 'js', 'modules', 'devis', 'vocabulaire.js'), 'utf8');
if (!devisVocabulaire.includes(IMPORT_CRM)) throw new Error('js/modules/devis/vocabulaire.js : import du CRM introuvable');
writeFileSync(join(destination, 'devis-vocabulaire.js'), devisVocabulaire.replaceAll("from './logique.js'", "from './devis.js'").replaceAll("from './ouvrages.js'", "from './devis-ouvrages.js'").replaceAll("from './familles.js'", "from './devis-familles.js'").replaceAll(IMPORT_CRM, "from './logique.js'"));
console.log('functions/partage/devis-vocabulaire.js mis à jour (copie de js/modules/devis/vocabulaire.js, imports réécrits)');
// Résolveur de numéros du devis (numeros-lignes.js, fichier pur) : « 1.2 » -> la ligne visée, avec la garde « attendu » (moteur du dictionnaire). Imports : ./logique.js -> ./devis.js, ./vocabulaire.js -> ./devis-vocabulaire.js.
const devisNumeros = readFileSync(join(racine, 'js', 'modules', 'devis', 'numeros-lignes.js'), 'utf8');
writeFileSync(join(destination, 'devis-numeros.js'), devisNumeros.replaceAll("from './logique.js'", "from './devis.js'").replaceAll("from './vocabulaire.js'", "from './devis-vocabulaire.js'"));
console.log('functions/partage/devis-numeros.js mis à jour (copie de js/modules/devis/numeros-lignes.js, imports réécrits)');

// Message et objet par défaut de l'e-mail d'un devis (email-brouillon.js, fichier pur) : le serveur (action de porte `devis.lireEmail`) calcule le MÊME texte que l'écran.
// Son seul import est celui des calculs du Devis (./logique.js -> ./devis.js).
writeFileSync(join(destination, 'devis-email.js'), readFileSync(join(racine, 'js', 'modules', 'devis', 'email-brouillon.js'), 'utf8').replaceAll("from './logique.js'", "from './devis.js'"));
console.log('functions/partage/devis-email.js mis à jour (copie de js/modules/devis/email-brouillon.js, import réécrit)');

// Brouillons (plans d'écriture) et logique de l'éditeur (ligne copiée d'un article) : utilisés par les outils MCP du Devis (creer_devis_brouillon, modifier_devis_brouillon).
// Mêmes règles d'import : ./logique.js (calculs) -> ./devis.js d'abord, puis ../crm/logique.js -> ./logique.js.
const devisBrouillon = readFileSync(join(racine, 'js', 'modules', 'devis', 'brouillon.js'), 'utf8');
const devisEditeur = readFileSync(join(racine, 'js', 'modules', 'devis', 'editeur-logique.js'), 'utf8');
if (!devisBrouillon.includes(IMPORT_CRM)) throw new Error('js/modules/devis/brouillon.js : import du CRM introuvable');
writeFileSync(join(destination, 'devis-brouillon.js'), devisBrouillon.replaceAll("from './logique.js'", "from './devis.js'").replaceAll(IMPORT_CRM, "from './logique.js'"));
writeFileSync(join(destination, 'devis-editeur.js'), devisEditeur.replaceAll("from './logique.js'", "from './devis.js'").replaceAll("from './ouvrages.js'", "from './devis-ouvrages.js'").replaceAll("from './articles.js'", "from './devis-articles.js'").replaceAll(IMPORT_CRM, "from './logique.js'")); // l'éditeur importe `heriterTest` du CRM (mode test, PR 1a-2b-1)
console.log('functions/partage/devis-brouillon.js et devis-editeur.js mis à jour (copies de js/modules/devis/, imports réécrits)');

// La porte des workflows n8n (scripts/porte/) : la logique (clés, contrôles, actions de la veille, accès Firestore, lecteur n8n) est copiée telle quelle,
// sans l'outil en ligne de commande (outil.js), qui reste sur le Mac de Jérôme. Même principe : un seul exemplaire du code, testé, utilisé par la fonction.
const FICHIERS_PORTE = ['cles.js', 'validation.js', 'actions-veille.js', 'n8n.js', 'adaptateur.js', 'porte.js', 'cles-tableau.js', 'actions-tableaudebord.js', 'porte-tableau.js', 'saisie-tableaudebord.js', 'actions-automatisations.js', 'actions-devis.js', 'actions-rdv.js'];
const destinationPorte = join(destination, 'porte');
mkdirSync(destinationPorte, { recursive: true });
// actions-automatisations.js importe le fichier pur des propositions par son chemin dans le dépôt ; dans functions/partage/ il est un dossier plus haut.
const IMPORT_PROPOSITIONS = "from '../../js/modules/automatisations/propositions.js'";
// Module Rendez-vous : les règles pures (js/modules/rdv/logique.js, seul import : la comparaison des recherches) sont copiées sous le nom rdv.js ; actions-rdv.js les importe un dossier plus haut que sa place d'origine.
const IMPORT_RDV = "from '../../js/modules/rdv/logique.js'";
writeFileSync(join(destination, 'rdv.js'), copieRecherche(readFileSync(join(racine, 'js', 'modules', 'rdv', 'logique.js'), 'utf8')));
for (const f of FICHIERS_PORTE) {
  if (f === 'actions-rdv.js') {
    const texteRdv = readFileSync(join(racine, 'scripts', 'porte', f), 'utf8');
    if (!texteRdv.includes(IMPORT_RDV)) throw new Error('scripts/porte/actions-rdv.js : import des règles des rendez-vous introuvable');
    writeFileSync(join(destinationPorte, f), texteRdv.replaceAll(IMPORT_RDV, "from '../rdv.js'"));
    continue;
  }
  if (f !== 'actions-automatisations.js') { copyFileSync(join(racine, 'scripts', 'porte', f), join(destinationPorte, f)); continue; }
  const source = readFileSync(join(racine, 'scripts', 'porte', f), 'utf8');
  if (!source.includes(IMPORT_PROPOSITIONS)) throw new Error('scripts/porte/actions-automatisations.js : import des propositions introuvable');
  writeFileSync(join(destinationPorte, f), source.replaceAll(IMPORT_PROPOSITIONS, "from '../propositions.js'"));
}
console.log(`functions/partage/porte/ mis à jour (${FICHIERS_PORTE.length} fichiers copiés de scripts/porte/)`);

// Module Réseaux sociaux (13/11/2026) : les règles pures des sources, pistes, exemples et idées sont les mêmes pour l'écran et pour les outils MCP (lister_pistes, ajouter_pistes, retenir_piste…).
// Dans functions/partage/ les quatre fichiers prennent des noms « rs-… » (le « logique.js » du module ferait doublon avec celui du CRM) ; leurs imports sont réécrits :
// ./logique.js (module) -> ./rs-logique.js, ./idees-logique.js -> ./rs-idees.js, ./inspirations-logique.js -> ./rs-inspirations.js, ../crm/logique.js -> ./logique.js (le CRM). Le SEUL fichier hors du module qu'ils importent est celui du CRM.
const dossierRs = join(racine, 'js', 'modules', 'reseauxsociaux');
for (const [source, copie] of [['logique.js', 'rs-logique.js'], ['idees-logique.js', 'rs-idees.js'], ['inspirations-logique.js', 'rs-inspirations.js'], ['pistes-logique.js', 'rs-pistes.js']]) {
  const texteRs = readFileSync(join(dossierRs, source), 'utf8');
  if (/^import .*from '(?!\.\/(logique|idees-logique|inspirations-logique)\.js'|\.\.\/crm\/(logique|recherche-texte)\.js')/m.test(texteRs)) throw new Error(`js/modules/reseauxsociaux/${source} : import inattendu (seuls le CRM et les trois fichiers du module sont copiés)`);
  writeFileSync(join(destination, copie), copieRecherche(texteRs).replaceAll("from './logique.js'", "from './rs-logique.js'").replaceAll("from './idees-logique.js'", "from './rs-idees.js'").replaceAll("from './inspirations-logique.js'", "from './rs-inspirations.js'").replaceAll(IMPORT_CRM, "from './logique.js'"));
}
console.log('functions/partage/rs-logique.js, rs-idees.js, rs-inspirations.js et rs-pistes.js mis à jour (copies de js/modules/reseauxsociaux/, imports réécrits)');

// Le lien YouTube collé à la main (reconnaissance d'un épisode ou d'une chaîne, lecture du flux) : écrit une seule fois pour l'écran et pour le serveur.
copyFileSync(join(racine, 'js', 'modules', 'veille', 'lien.js'), join(destination, 'veille-lien.js'));
console.log('functions/partage/veille-lien.js mis à jour (copie exacte de js/modules/veille/lien.js)');
// Règles des fichiers de l'onglet « Documents » (types acceptés, taille, nom) : fichier pur, le même pour l'écran (contrôle immédiat) et pour le serveur (le contrôle qui compte).
copyFileSync(join(racine, 'js', 'modules', 'crm', 'fichiers-regles.js'), join(destination, 'fichiers-regles.js'));
console.log('functions/partage/fichiers-regles.js mis à jour (copie exacte de js/modules/crm/fichiers-regles.js)');
// Le MCP des clients (functions/src/clients/) lit le registre des modules (modules actifs d'un client, outils de chaque module), les règles de la fiche de marque
// (couleurs de l'écran d'autorisation) et les rôles des membres : mêmes fichiers que l'appli, copiés à plat dans functions/partage/ (aucun n'importe autre chose que ses voisins).
// maison-modules.js (26/11/2026) : le champ `modules` de reglages_maison/ecran, lu par le serveur MCP d'une maison (mcp/outils-maison.js) avec la MÊME règle que l'écran. Il n'importe que registre.js, son voisin.
// village-jeu-regles.js (27/11/2026, or du village) : règles du jeu, fichier pur sans import, le même pour l'écran (dessin) et pour le serveur (villageOr, qui seul décide).
// connexion-moyens.js (11/12/2026) : quels moyens de connexion sont acceptés (écran, routes OAuth). Fichier pur, sans import.
if (/^import /m.test(readFileSync(join(racine, 'js', 'os', 'connexion-moyens.js'), 'utf8'))) throw new Error('js/os/connexion-moyens.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
for (const f of ['registre.js', 'marque.js', 'chemins.js', 'membres.js', 'maison-modules.js', 'village-jeu-regles.js', 'connexion-moyens.js']) copyFileSync(join(racine, 'js', 'os', f), join(destination, f));
if (/^import /m.test(readFileSync(join(racine, 'js', 'os', 'village-jeu-regles.js'), 'utf8'))) throw new Error('js/os/village-jeu-regles.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
console.log('functions/partage/ : registre.js, marque.js, chemins.js, membres.js, maison-modules.js, village-jeu-regles.js, connexion-moyens.js copiés de js/os/');
// E-mail depuis l'écran : le serveur (functions/src/base/courriel-app.js) refuse un objet avec la MÊME règle que celle dont l'écran le nettoie. Fichier pur, sans import.
// Copie ajoutée seulement à functions/partage/ : PAS vers la plateforme clients (functions/src/base/ n'y existe pas).
const emailLogique = readFileSync(join(racine, 'js', 'os', 'email-logique.js'), 'utf8');
if (/^import /m.test(emailLogique)) throw new Error('js/os/email-logique.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
writeFileSync(join(destination, 'email-logique.js'), emailLogique);
console.log('functions/partage/email-logique.js mis à jour (copie exacte de js/os/email-logique.js)');
// États et transitions de la file « À valider » (module Automatisations) : fichier pur, le même pour l'écran et pour le serveur.
copyFileSync(join(racine, 'js', 'modules', 'automatisations', 'propositions.js'), join(destination, 'propositions.js'));
console.log('functions/partage/propositions.js mis à jour (copie exacte de js/modules/automatisations/propositions.js)');

// Tableau de bord (module Pilotage) pour l'assistant : les formats, la variation et les seuils du grand chiffre sont écrits une seule fois (js/modules/pilotage/formats.js, fichier pur sans import) :
// l'outil MCP lire_tableau_de_bord (functions/src/pilotage/assistant.js) rend EXACTEMENT les mêmes textes que l'écran. Copie ajoutée seulement à functions/partage/ : elle n'est PAS dans la liste copiée vers functions-plateforme (le Pilotage est absent chez les clients).
const formatsPilotage = readFileSync(join(racine, 'js', 'modules', 'pilotage', 'formats.js'), 'utf8');
if (/^import /m.test(formatsPilotage)) throw new Error('js/modules/pilotage/formats.js : ce fichier doit rester sans import (il est copié tel quel dans functions/partage/)');
writeFileSync(join(destination, 'pilotage-formats.js'), formatsPilotage);
console.log('functions/partage/pilotage-formats.js mis à jour (copie exacte de js/modules/pilotage/formats.js)');

// Échéances (E5) : les vues de l'écran, rejouées par l'assistant. Copie telle quelle, sans import.
const echeancesRegles = readFileSync(join(racine, 'js', 'modules', 'echeances', 'vues-regles.js'), 'utf8');
if (/^import /m.test(echeancesRegles)) throw new Error('js/modules/echeances/vues-regles.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
writeFileSync(join(destination, 'echeances-regles.js'), echeancesRegles);
console.log('functions/partage/echeances-regles.js mis à jour (copie exacte de js/modules/echeances/vues-regles.js)');

// Types d'articles du Devis 0.2.0 (PR 7a, 28/11/2026) : la correspondance codes de la base <-> types du Devis 0.1.0, écrite une seule fois
// (js/modules/devisbase/types-base.js) pour l'écran et le service (functions/src/base/devis-base.js). Import de ../devis/ouvrages.js réécrit.
// Copie ajoutée seulement à functions/partage/ : PAS vers la plateforme clients (functions/src/base/ n'y existe pas).
const typesBase = readFileSync(join(racine, 'js', 'modules', 'devisbase', 'types-base.js'), 'utf8');
if (/^import .*from '(?!\.\.\/devis\/ouvrages\.js')/m.test(typesBase) || !typesBase.includes("from '../devis/ouvrages.js'")) {
  throw new Error('js/modules/devisbase/types-base.js : seul l\'import de ../devis/ouvrages.js est attendu (il est réécrit vers ./devis-ouvrages.js)');
}
writeFileSync(join(destination, 'types-base.js'), typesBase.replaceAll("from '../devis/ouvrages.js'", "from './devis-ouvrages.js'"));
console.log('functions/partage/types-base.js mis à jour (copie de js/modules/devisbase/types-base.js, import réécrit)');

// Outils Achats de l'assistant d'une maison (26/11/2026) : le serveur (functions/src/base/assistant-achats.js) recalcule les alertes d'une facture, fabrique les corps envoyés à n8n
// et contrôle un PDF avec EXACTEMENT les fonctions de l'écran (js/modules/achatsfactures/). Copies « achats-… » à plat dans functions/partage/, imports réécrits entre elles.
// Elles ne sont PAS copiées vers la plateforme clients (functions/src/base/ n'y existe pas ; aucun fichier de mcp/ ni de coeur/ ne les importe : un test le verrouille).
const dossierAchats = join(racine, 'js', 'modules', 'achatsfactures');
const COPIES_ACHATS = [['logique.js', 'achats-logique.js'], ['controles.js', 'achats-controles.js'], ['decision.js', 'achats-decision.js'], ['agences.js', 'achats-agences.js'], ['pastilles.js', 'achats-pastilles.js'], ['upload.js', 'achats-upload.js'], ['affectation-mots.js', 'achats-affectation-mots.js'],
  // AF4c (18/12/2026) : la règle « catégories restantes » de l'écran, la même pour l'assistant (ses seuls imports : affectation-mots.js, agences.js, copiés aussi).
  ['affectation-logique.js', 'achats-affectation-logique.js'],
  // R1 (15/12/2026) : l'état affiché d'une facture (À traiter, En cours, Traitée, Rejetée), le même mot à l'écran et pour l'assistant (fichier pur, sans import).
  ['etat-ia.js', 'achats-etat-ia.js'],
  // Brique A (15/12/2026) : les phrases et le total de l'« Historique » d'une facture (fichier sans import), les mêmes pour l'écran et pour lire_facture_achat.
  ['historique-facture-logique.js', 'achats-historique-facture.js'],
  // B3 (22/12/2026) : le contact du fournisseur lu sur la facture (états et phrases), les mêmes pour l'écran et pour lire_facture_achat (fichier pur, sans import).
  ['contact-lu.js', 'achats-contact-lu.js']];
for (const [source, copie] of COPIES_ACHATS) {
  const texte = readFileSync(join(dossierAchats, source), 'utf8');
  if (/^import .*from '(?!\.\/(logique|controles|affectation-mots|agences)\.js'|\.\.\/crm\/recherche-texte\.js'|\.\.\/achatscommun\/(pieces-refusees|categories-achats|vues-communes)\.js')/m.test(texte)) throw new Error(`js/modules/achatsfactures/${source} : import inattendu (seuls logique.js et controles.js du module sont copiés)`);
  writeFileSync(join(destination, copie), copieRecherche(texte).replaceAll("from '../achatscommun/pieces-refusees.js'", "from './pieces-refusees.js'").replaceAll("from './logique.js'", "from './achats-logique.js'").replaceAll("from './controles.js'", "from './achats-controles.js'").replaceAll("from './affectation-mots.js'", "from './achats-affectation-mots.js'").replaceAll("from './agences.js'", "from './achats-agences.js'").replaceAll("from '../achatscommun/categories-achats.js'", "from './achats-categories.js'").replaceAll("from '../achatscommun/vues-communes.js'", "from './achats-vues-communes.js'"));
}
console.log('functions/partage/achats-logique.js, achats-controles.js, achats-decision.js, achats-agences.js, achats-pastilles.js, achats-upload.js, achats-affectation-mots.js, achats-etat-ia.js, achats-historique-facture.js et achats-contact-lu.js mis à jour (copies de js/modules/achatsfactures/, imports réécrits)');

// 195 (24/12/2026) : le rapport des achats par catégorie. L'assistant choisit les mois, additionne et dit les phrases avec EXACTEMENT les fichiers de l'écran (purs), copiés avec leurs imports réécrits.
// Pas vers la plateforme clients (functions/src/base/ n'y existe pas ; les Achats n'y sont pas).
// PR 1E (27/12/2026) : csv.js est sorti des Achats, le vrai fichier est js/os/csv.js (fichier pur, sans import) ; js/modules/achatscommun/csv.js n'est plus qu'un renvoi d'une ligne,
// qui ne doit JAMAIS partir au serveur. La copie part donc du vrai fichier (« ../os/csv.js », lu depuis js/modules/) ; les imports '../achatscommun/csv.js' des autres fichiers sont réécrits comme avant.
if (/^import /m.test(readFileSync(join(racine, 'js', 'os', 'csv.js'), 'utf8'))) throw new Error('js/os/csv.js : ce fichier doit rester sans import (il est copié tel quel au serveur)');
const COPIES_RAPPORT = [['achatscommun/categories-achats.js', 'achats-categories.js'], ['achatscommun/vues-communes.js', 'achats-vues-communes.js'], ['achatscommun/base-supabase.js', 'achats-base-supabase.js'], ['achatscommun/noms-courts.js', 'achats-noms-courts.js'],
  ['../os/csv.js', 'achats-csv.js'], ['achatscommun/formats-prix.js', 'achats-formats-prix.js'], ['tableauachats/une-page-logique.js', 'achats-une-page-logique.js'],
  ['tableauachats/rapport-mots.js', 'achats-rapport-mots.js'], ['tableauachats/rapport-logique.js', 'achats-rapport-logique.js']];
const IMPORTS_RAPPORT = { './base-supabase.js': './achats-base-supabase.js', '../achatscommun/noms-courts.js': './achats-noms-courts.js', '../achatscommun/categories-achats.js': './achats-categories.js',
  '../achatscommun/formats-prix.js': './achats-formats-prix.js', '../achatscommun/csv.js': './achats-csv.js', './une-page-logique.js': './achats-une-page-logique.js', './rapport-mots.js': './achats-rapport-mots.js', '../achatscommun/vues-communes.js': './achats-vues-communes.js' };
for (const [source, copie] of COPIES_RAPPORT) {
  const texte = readFileSync(join(racine, 'js', 'modules', source), 'utf8').replace(/from '([^']+)'/g, (tout, chemin) => {
    if (!IMPORTS_RAPPORT[chemin]) throw new Error(`js/modules/${source} : import inattendu (${chemin})`);
    return `from '${IMPORTS_RAPPORT[chemin]}'`;
  });
  writeFileSync(join(destination, copie), texte);
}
console.log(`functions/partage/achats-rapport-logique.js et ses dépendances mis à jour (${COPIES_RAPPORT.length} copies, imports réécrits)`);

// « /assistant » PR 4 (26/12/2026) : la fiche d'un chantier. Les calculs de la fiche (factures reliées, dépenses par mois, mots du niveau) sont ceux de l'écran :
// fichiers purs copiés, imports réécrits. Pas vers la plateforme clients.
const COPIES_FICHE_CHANTIER = [['achatschantiers/fiche-logique.js', 'achats-fiche-logique.js'], ['achatscommun/chantiers-logique.js', 'achats-chantiers-logique.js'],
  ['achatscommun/favoris.js', 'achats-favoris.js'], ['achatscommun/lettres.js', 'achats-lettres.js']];
const IMPORTS_FICHE_CHANTIER = { './logique.js': './achats-chantiers-logique.js', '../achatscommun/lettres.js': './achats-lettres.js', './favoris.js': './achats-favoris.js', '../crm/recherche-texte.js': './recherche-texte.js' };
for (const [source, copie] of COPIES_FICHE_CHANTIER) {
  const texte = readFileSync(join(racine, 'js', 'modules', source), 'utf8').replace(/from '([^']+)'/g, (tout, chemin) => {
    if (!IMPORTS_FICHE_CHANTIER[chemin]) throw new Error(`js/modules/${source} : import inattendu (${chemin})`);
    return `from '${IMPORTS_FICHE_CHANTIER[chemin]}'`;
  });
  writeFileSync(join(destination, copie), texte);
}
console.log(`functions/partage/achats-fiche-logique.js et ses dépendances mis à jour (${COPIES_FICHE_CHANTIER.length} copies, imports réécrits)`);

// MCP1-B (19/12/2026) : l'adresse de l'écran pour l'assistant (`adresse_ecran` de lister_factures_achat) : le MÊME schéma et la MÊME écriture que l'écran (AM3). Deux fichiers, copiés avec leurs imports
// réécrits (adresse-schema.js : ./logique.js et l'outil commun js/os/etat-adresse.js, qui n'importe rien). Tout autre import est refusé. Pas vers la plateforme clients (functions/src/base/ n'y existe pas).
const outilAdresse = readFileSync(join(racine, 'js', 'os', 'etat-adresse.js'), 'utf8');
if (/^import /m.test(outilAdresse)) throw new Error('js/os/etat-adresse.js : ce fichier doit rester sans import (il est copié tel quel dans functions/partage/)');
writeFileSync(join(destination, 'achats-etat-adresse.js'), outilAdresse);
const schemaAdresse = readFileSync(join(dossierAchats, 'adresse-schema.js'), 'utf8');
if (/^import .*from '(?!\.\/logique\.js'|\.\.\/\.\.\/os\/etat-adresse\.js')/m.test(schemaAdresse) || !schemaAdresse.includes("from './logique.js'") || !schemaAdresse.includes("from '../../os/etat-adresse.js'")) {
  throw new Error('js/modules/achatsfactures/adresse-schema.js : seuls les imports de ./logique.js et ../../os/etat-adresse.js sont attendus');
}
writeFileSync(join(destination, 'achats-adresse-schema.js'), schemaAdresse.replaceAll("from './logique.js'", "from './achats-logique.js'").replaceAll("from '../../os/etat-adresse.js'", "from './achats-etat-adresse.js'"));
console.log('functions/partage/achats-etat-adresse.js et achats-adresse-schema.js mis à jour (copies de js/os/etat-adresse.js et js/modules/achatsfactures/adresse-schema.js, imports réécrits)');

// J5 (07/12/2026) : l'identité attendue du destinataire, même règle à l'écran et pour l'assistant (fichier pur, sans import).
copyFileSync(join(racine, 'js', 'modules', 'achatscommun', 'identite-destinataire.js'), join(destination, 'achats-identite.js'));

// PR AL (15/12/2026) : la règle de saisie des « autres noms » du client (alias), la même à l'écran et dans la porte (base/alias-client.js). Ses deux seuls imports sont réécrits
// vers les copies voisines ; tout autre import est refusé. PAS vers la plateforme clients (functions/src/base/ n'y existe pas).
const aliasSaisie = readFileSync(join(racine, 'js', 'modules', 'achatscommun', 'alias-saisie.js'), 'utf8');
if (/^import .*from '(?!\.\.\/achatsfactures\/controles\.js'|\.\/identite-destinataire\.js')/m.test(aliasSaisie)
  || !aliasSaisie.includes("from '../achatsfactures/controles.js'") || !aliasSaisie.includes("from './identite-destinataire.js'")) {
  throw new Error('js/modules/achatscommun/alias-saisie.js : seuls les imports de ../achatsfactures/controles.js et ./identite-destinataire.js sont attendus');
}
writeFileSync(join(destination, 'achats-alias-saisie.js'), aliasSaisie.replaceAll("from '../achatsfactures/controles.js'", "from './achats-controles.js'").replaceAll("from './identite-destinataire.js'", "from './achats-identite.js'"));
console.log('functions/partage/achats-alias-saisie.js mis à jour (copie de js/modules/achatscommun/alias-saisie.js, imports réécrits)');

// C12 (01/12/2026) : « ⓘ voir le calcul » du surcoût en deux montants. L'assistant (lister_hausses_achat) dit les MÊMES étapes, les mêmes mots et les mêmes arrondis
// que l'écran : js/modules/achatscommun/calcul-surcout.js et ses deux seules dépendances, copiés à plat dans functions/partage/ (imports réécrits). Jamais lettres.js
// (l'assistant nomme les fournisseurs). PAS vers la plateforme clients (functions/src/base/ n'y existe pas : pas de Cloud SQL).
const dossierCommun = join(racine, 'js', 'modules', 'achatscommun');
// Les modules qu'un fichier importe : `import … from '…'` sur une ou plusieurs lignes, `import '…'`, `export … from '…'` et `import('…')` (« ? » quand le chemin
// n'est pas un texte fixe). Écrite ici (ce script ne dépend de rien) ; testée par CS-9i (tests/achatscommun-calcul-surcout.test.js), qui lit cette fonction ici.
function importsDuFichier(texte) {
  const motifs = [/^\s*import\s+[^;]*?\sfrom\s*['"]([^'"]+)['"]/gm, /^\s*import\s*['"]([^'"]+)['"]/gm, /^\s*export\s+[^;]*?\sfrom\s*['"]([^'"]+)['"]/gm,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g];
  const vus = new Set();
  for (const motif of motifs) for (const m of String(texte).matchAll(motif)) vus.add(m[1]);
  if (/\bimport\s*\(\s*[^'"`\s]/.test(String(texte))) vus.add('?');
  return [...vus].sort();
}
// Idée 33 (01/12/2026) : surcout-fournisseurs.js (surcoût par fournisseur et mois par mois, outil surcout_fournisseurs_achat) n'importe que calcul-surcout.js et ses
// deux voisins ; son import de ./calcul-surcout.js est réécrit vers ./achats-calcul-surcout.js.
const COPIES_COMMUN = [['calcul-surcout.js', 'achats-calcul-surcout.js'], ['formats-prix.js', 'achats-formats-prix.js'], ['ecarts.js', 'achats-ecarts.js'],
  ['surcout-fournisseurs.js', 'achats-surcout-fournisseurs.js'],
  ['negociations.js', 'achats-negociations.js'], // 048 : les mots des négociations pour l'assistant (n'importe que calcul-surcout.js, pour les raisons du surcoût)
  ['unite-achat.js', 'achats-unite-achat.js'], ['enjeu-mots.js', 'achats-enjeu-mots.js'], // 170 : l'enjeu par an d'une hausse expliqué avec les mêmes mots que l'écran (et le mot des unités)
  ['cout-hausses-mots.js', 'achats-cout-hausses-mots.js']]; // 137 (machine à calculer les hausses, PR 2b) : les raisons du coût des hausses (n'importe rien)
const IMPORTS_PERMIS_COMMUN = { 'calcul-surcout.js': ['./ecarts.js', './formats-prix.js'], 'surcout-fournisseurs.js': ['./calcul-surcout.js', './ecarts.js', './formats-prix.js'],
  'negociations.js': ['./calcul-surcout.js'], 'unite-achat.js': ['./formats-prix.js'], 'enjeu-mots.js': ['./formats-prix.js', './unite-achat.js'] };
for (const [source, copie] of COPIES_COMMUN) {
  const texte = readFileSync(join(dossierCommun, source), 'utf8');
  // Tous les imports (une ou plusieurs lignes, export … from, import()) : calcul-surcout.js n'importe que ses deux voisins, surcout-fournisseurs.js ces trois-là, les deux autres rien.
  const permis = IMPORTS_PERMIS_COMMUN[source] ?? [];
  if (importsDuFichier(texte).some((chemin) => !permis.includes(chemin))) throw new Error(`js/modules/achatscommun/${source} : import inattendu (calcul-surcout.js n'importe que formats-prix.js et ecarts.js ; surcout-fournisseurs.js que calcul-surcout.js, formats-prix.js et ecarts.js ; ces deux derniers n'importent rien)`);
  writeFileSync(join(destination, copie), texte.replaceAll("from './formats-prix.js'", "from './achats-formats-prix.js'").replaceAll("from './ecarts.js'", "from './achats-ecarts.js'")
    .replaceAll("from './calcul-surcout.js'", "from './achats-calcul-surcout.js'").replaceAll("from './unite-achat.js'", "from './achats-unite-achat.js'"));
}
console.log('functions/partage/achats-calcul-surcout.js, achats-formats-prix.js, achats-ecarts.js, achats-surcout-fournisseurs.js, achats-negociations.js et achats-cout-hausses-mots.js mis à jour (copies de js/modules/achatscommun/, imports réécrits)');

// PERF1 · P2 (16/12/2026) : les chiffres du menu en UN appel (action `compteurs_menu` de la porte, functions/src/base/compteurs-menu.js). Le serveur compte avec les MÊMES fichiers
// que l'écran (décision de Jérôme du 16/12 : une règle dans UN fichier, lu par l'écran et par le serveur, jamais recopiée à la main) : chaque fichier d'entrée et tout ce qu'il importe,
// copiés TELS QUELS sous functions/partage/modules/<module>/ (chemins relatifs gardés : aucun import à réécrire). Seuls des imports relatifs restant dans js/modules/ sont permis ;
// un import À LA DEMANDE (`import('…')`) hors de js/modules/ (la couche d'accès du navigateur) n'est pas copié : le serveur donne toujours son client, il n'est donc jamais chargé.
// PAS vers la plateforme clients (functions/src/base/ n'y existe pas : pas de Cloud SQL ; basePorte est réservée, RESERVEES_JEROME).
const ENTREES_COMPTEURS_MENU = ['achatsfactures/compteur-menu.js', 'achatsarticles/compteur-menu.js', 'achatscommun/periode-base.js', 'achatscommun/statuts-fournisseurs.js', 'courrier/compteur-menu.js'];
// PERF1 · P5 (16/12/2026) : le plan de lectures de la page d'une facture (action `page_facture`, functions/src/base/page-facture.js), copié de la même façon et avec le même
// contrôle d'imports : le serveur joue EXACTEMENT les lectures de l'écran, sans copie à la main.
const ENTREES_PAGE_FACTURE = ['achatsfactures/lectures-page.js'];
// 138 (statut des contrôles des factures, A1a, 21/12/2026) : le calcul du statut rangé (remplissage par le serveur, functions/src/base/controles-factures.js), copié de la même façon :
// le serveur calcule les pastilles avec EXACTEMENT les fichiers de l'écran.
const ENTREES_STATUT_CONTROLES = ['achatsfactures/statut-controles.js'];
// « /assistant » PR 4 (26/12/2026) : les calculs du tableau de bord, des fournisseurs et des dépenses sont ceux de l'écran, copiés de la même façon.
const ENTREES_ASSISTANT = ['tableauachats/une-page-logique.js', 'tableauachats/colonnes.js', 'tableauachats/filtrage.js', 'tableauachats/calculs.js', 'achatsfournisseurs/logique.js',
  'achatscommun/fiche-de-facture.js', 'achatscommun/fiche-fournisseur-logique.js', 'achatscommun/courbe-prix.js'];
const IMPORTS_DEMANDE_PERMIS = ['../../os/acces-base.js', '../../os/badges.js'];
const dossierModules = join(racine, 'js', 'modules');
const destinationModules = join(destination, 'modules');
rmSync(destinationModules, { recursive: true, force: true });
const aCopier = [...ENTREES_COMPTEURS_MENU, ...ENTREES_PAGE_FACTURE, ...ENTREES_STATUT_CONTROLES, ...ENTREES_ASSISTANT];
const copies = new Set();
while (aCopier.length) {
  const rel = aCopier.pop();
  if (copies.has(rel)) continue;
  copies.add(rel);
  const texte = readFileSync(join(dossierModules, rel), 'utf8');
  const demandes = [...texte.matchAll(/\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g)].map((m) => m[1]);
  if (/\bimport\s*\(\s*[^'"`\s]/.test(texte)) throw new Error(`js/modules/${rel} : import à la demande dont le chemin n'est pas un texte fixe (copie des compteurs du menu)`);
  for (const chemin of importsDuFichier(texte)) {
    const suivant = join(dirname(rel), chemin);
    const dansModules = chemin.startsWith('.') && !suivant.startsWith('..');
    if (dansModules) { aCopier.push(suivant); continue; }
    if (demandes.includes(chemin) && IMPORTS_DEMANDE_PERMIS.includes(chemin)) continue;
    throw new Error(`js/modules/${rel} : import inattendu « ${chemin} » (les compteurs du menu ne copient que js/modules/, sans la couche d'accès du navigateur)`);
  }
  mkdirSync(join(destinationModules, dirname(rel)), { recursive: true });
  writeFileSync(join(destinationModules, rel), texte);
}
console.log(`functions/partage/modules/ mis à jour (${copies.size} fichiers de js/modules/ copiés tels quels pour les compteurs du menu et la page d'une facture)`);

// Le même serveur tourne aussi sur la plateforme clients (projet chevalier-ia-app, codebase « plateforme ») : on y copie le code du serveur tel quel, à côté de ses fonctions.
// Le déploiement n'envoie que le dossier functions-plateforme/ ; les imports relatifs (../../partage/…) restent valables dans la copie. Dossier ignoré par git.
const destinationServeur = join(racine, 'functions-plateforme', 'serveur');
rmSync(destinationServeur, { recursive: true, force: true });
for (const dossier of ['coeur', 'mcp', 'oauth', 'securite', 'clients']) cpSync(join(racine, 'functions', 'src', dossier), join(destinationServeur, 'src', dossier), { recursive: true });
mkdirSync(join(destinationServeur, 'src'), { recursive: true });
// PDF des devis chez les clients : seulement ces quatre fichiers, nommés un par un (JAMAIS devis/pdf-appel.js ni devis/stockage-projet.js : ils importent les comptes autorisés de Jérôme).
mkdirSync(join(destinationServeur, 'src', 'devis'), { recursive: true });
for (const f of ['pdf-service.js', 'pdf-declencheur.js', 'chromium.js', 'stockage.js']) copyFileSync(join(racine, 'functions', 'src', 'devis', f), join(destinationServeur, 'src', 'devis', f));
copyFileSync(join(racine, 'functions', 'src', 'version.js'), join(destinationServeur, 'src', 'version.js'));
copyFileSync(join(racine, 'functions', 'package.json'), join(destinationServeur, 'package.json')); // version.js lit la version du serveur ici
for (const f of ['logique.js', 'projets.js', 'recherche-texte.js', 'pieces-refusees.js', 'devis.js', 'devis-articles.js', 'devis-ouvrages.js', 'devis-familles.js', 'devis-brouillon.js', 'devis-editeur.js', 'devis-email.js', 'devis-document.js', 'devis-numeros.js', 'devis-vocabulaire.js', 'registre.js', 'marque.js', 'chemins.js', 'membres.js', 'maison-modules.js', 'fichiers-regles.js', 'rs-logique.js', 'rs-idees.js', 'rs-inspirations.js', 'rs-pistes.js', 'rdv.js', 'village-jeu-regles.js', 'connexion-moyens.js', 'version.json', 'propositions.js']) {
  mkdirSync(join(destinationServeur, 'partage'), { recursive: true });
  copyFileSync(join(destination, f), join(destinationServeur, 'partage', f));
}
// Importé par l'outil Échéances du serveur MCP (copié chez les clients, où il n'est pas proposé) : hors de la liste, dont l'ordre et les voisins sont verrouillés par des tests.
copyFileSync(join(destination, 'echeances-regles.js'), join(destinationServeur, 'partage', 'echeances-regles.js'));
// La porte des workflows n8n chez les clients (functions-plateforme/src/porte.js) : la même logique que chez Jérôme (clés, contrôles, actions), copiée telle quelle à côté du serveur.
cpSync(join(destination, 'porte'), join(destinationServeur, 'partage', 'porte'), { recursive: true });
console.log('functions-plateforme/serveur/partage/porte/ mis à jour (copie de functions/partage/porte/)');
console.log('functions-plateforme/serveur/ mis à jour (copie du serveur MCP pour la plateforme clients, village-jeu-regles.js compris)');

// Module Automatisations vu par le projet du CRM (chevalier-ia-os) : la copie des workflows de Jérôme et la vue administrateur réutilisent le MÊME code que la plateforme clients
// (lecture de n8n, reconnaissance des propriétaires, copie vers Firestore). Copies générées dans functions/partage/, ignorées par git.
// Le serveur ne copie plus js/os/administrateur.js (chantier 0, 25/11/2026) : « Jérôme seul » se lit dans la fiche reglages_maison/maison (functions/src/securite/reglages-maison.js).
const destinationAutom = join(destination, 'automatisations');
mkdirSync(destinationAutom, { recursive: true });
for (const f of ['n8n.js', 'etiquettes.js', 'synchro.js', 'libelle.js']) copyFileSync(join(racine, 'functions-plateforme', 'src', f), join(destinationAutom, f));
rmSync(join(destination, 'administrateur.js'), { force: true }); // ancienne copie d'avant le chantier 0 (dossier ignoré par git)
console.log('functions/partage/automatisations/ mis à jour (copies de functions-plateforme/src/)');
