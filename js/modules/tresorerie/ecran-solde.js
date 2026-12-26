// Page « Solde à venir » (16/12/2026, PR « Trésorerie A », dessins « graphique d'abord » 2 à 4 validés par Jérôme) : l'ancienne Prévision devient une page à elle, à l'adresse gardée
// `#/tresorerie/prevision`, ouverte par l'entrée « Solde à venir » du menu (rubrique « Prévoir »). Le contenu est la zone de ecran-prevision.js (la même que l'onglet du tableau, que la PR C retire) :
// aucun calcul ici, tous les chiffres viennent de la porte `tresorerie_lire_prevision`. En haut à droite (PR C) : les mêmes « ⬇ <fichier>.xlsx » et « + Ajouter ▾ » que l'Échéancier
// (composants communs de export-excel.js et fenetres.js) ; un ajout relit la page. Ctrl+P imprime la page.
// Pas de style Excel ici (décision de Jérôme) : la page suit le thème clair ou sombre.
import { h, vider } from '../../os/ui.js';
import { verifierAcces } from '../../os/acces-base.js';
import { dessinerAcces, zoneChargement } from './acces.js';
import { creerPrevision } from './ecran-prevision.js';
import { enteteListe } from '../crm/barre-liste.js';
import { surTresorerieAjoutee } from './creations.js';
import { ouvrirFenetreModifier } from './fenetres.js';
import { boutonFichierExcel, surveillerImpression } from './export-excel.js';
import { titreImpression } from './logique-excel.js';
import { TEXTES_PREVISION as T } from './logique-prevision.js';

/** Monte la page dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base). Rend la fonction d'arrêt (une réponse tardive d'une page quittée est ignorée). */
export function rendreSolde(conteneur, { donnees, verifier = verifierAcces }) {
  const page = h('div', { class: 'page page-tresorerie page-tresorerie-solde', dataset: { module: 'tresorerie', ecran: 'solde' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;

  const fichier = boutonFichierExcel();   // « ⬇ 2026-12-16 tresorerie.xlsx » : le nom prend la date du jour donnée par le serveur
  const relire = () => { if (vivant) prevision.charger(); };   // après une écriture (fenêtres « + Ajouter ▾ » et « Modifier une facture ») : les chiffres sont relus
  const ouvrirModifier = ({ echeanceId = null }) => ouvrirFenetreModifier({ donnees, echeanceId, surFait: relire });
  const sansAjout = surTresorerieAjoutee(relire);   // une ligne ajoutée par « + Nouveau » : les chiffres sont relus
  // Le titre qui n'existe qu'à l'impression (caché à l'écran, css/tresorerie.css) : « Trésorerie : Solde à venir, le 15/12/26 » (le jour est celui de la base, jamais l'horloge du navigateur).
  const titreImprime = h('p', { class: 'tresorerie-titre-impression', dataset: { role: 'titre-impression' } }, titreImpression(T.titrePage));
  const prevision = creerPrevision({ donnees, ouvrirModifier, surLecture: (rep) => { titreImprime.textContent = titreImpression(T.titrePage, { aujourdhui: rep?.aujourdhui ?? null }); fichier.majNom(rep?.aujourdhui ?? null); } });

  // Le même en-tête que les listes (enteteListe) : le titre « Solde à venir » garde sa place, les deux boutons de l'Échéancier à droite.
  const entete = enteteListe({ titre: T.titrePage, actions: [fichier.element] });
  entete.classList.add('tresorerie-tete');
  const corps = h('div', { class: 'tresorerie-corps', dataset: { role: 'corps' } });
  page.append(entete, corps);

  async function demarrer(forcer = false) {
    const n = ++numero;
    corps.replaceChildren(zoneChargement(T.chargement));
    let etat = 'illisible';
    try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (etat !== 'connecte') { dessinerAcces(corps, etat, demarrer); return; }
    corps.replaceChildren(titreImprime, prevision.element);
    prevision.charger();
  }

  demarrer(false);
  const arreterImpression = surveillerImpression();   // Ctrl+P / menu du navigateur : la même mise en page d'impression que le tableau (thème clair, A4 paysage)
  return () => { vivant = false; sansAjout(); prevision.arreter(); arreterImpression(); };
}
