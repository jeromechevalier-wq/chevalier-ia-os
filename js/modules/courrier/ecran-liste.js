// Écran « Courrier » : la LISTE (PR 8, spec §5.1, dessins v7-1 et v7-1b). Un seul tableau, UNE LIGNE PAR PIÈCE, colonnes triables, la loupe et trois pastilles
// (À valider · Rangés · Tous, avec leurs compteurs en PIÈCES). Aucun « Filtres », aucun bouton de vue, aucun « + », aucun « Exporter » (spec §5.1, D9 révisé).
// Les données viennent des vues de la base ; l'état d'une pièce, sa proposition et son rangement sont ceux que la base et Achats rendent (rien n'est recalculé ici).
import { h, icone, iconeInfo, remplir, vider, valeurManquante } from '../../os/ui.js';
import { naviguer, lien } from '../../os/router.js';
import { barreListe } from '../crm/barre-liste.js';
import { verifierAcces } from '../../os/acces-base.js';
import { annoncerCompteur, surCompteur } from '../../os/badges.js';
import { TEXTES, ROUTE_TRI, COLONNES, compter, filtrer, trier, triApresClic, sousTitre, texteListeVide, CLE_COMPTEUR_COURRIER, regleDeProposition } from './logique.js';
import { lireEtat, poserEtat } from './etat.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';
import { dessinerBandeau } from './bandeau.js';

const PASTILLES = [['a_valider', TEXTES.aValider, 'aValider'], ['ranges', TEXTES.ranges, 'ranges'], ['tous', TEXTES.tous, 'tous']];

/** La cellule « Reçu » : la date sur une ligne, l'heure dessous. */
const celluleRecu = (p) => (p.jour
  ? h('td', { dataset: { libelle: TEXTES.colonnes.recu, role: 'recu' } }, h('div', { class: 'courrier-recu' }, h('span', { class: 'courrier-jour' }, p.jour), h('span', { class: 'courrier-heure' }, p.heure ?? '')))
  : h('td', { dataset: { libelle: TEXTES.colonnes.recu, role: 'recu' } }, valeurManquante('La date de réception n’est pas connue.', TEXTES.colonnes.recu)));

const celluleExpediteur = (p) => h('td', { dataset: { libelle: TEXTES.colonnes.expediteur, role: 'expediteur' } },
  h('div', { class: 'courrier-expediteur' },
    p.expediteur ? h('strong', { class: 'courrier-nom' }, p.expediteur) : valeurManquante('L’expéditeur n’est pas connu pour cet e-mail.', 'Expéditeur'),
    h('span', { class: 'courrier-objet' }, p.objet ?? TEXTES.sansObjet)));

/** « Pièce jointe » : le nom et « PDF · 84 Ko » ; une pièce non gardée montre son texte de §9. */
const cellulePiece = (p) => h('td', { dataset: { libelle: TEXTES.colonnes.piece, role: 'piece' } },
  h('div', { class: 'courrier-piece' },
    p.gardee
      ? [h('span', { class: 'courrier-piece-nom-liste' }, p.nomFichier ?? 'Sans nom'), h('span', { class: 'courrier-piece-type' }, p.typeTaille)]
      : h('span', { class: 'courrier-piece-texte-non-gardee', dataset: { role: 'non-gardee' } }, p.texteNonGardee)));

/** La règle de la proposition, dite en mots ; « – » et ⓘ quand son texte n'est pas connu. */
function texteRegle(p, regles) {
  const regle = regleDeProposition(p.regleNumero, regles);
  return h('span', { class: 'courrier-regle' }, regle.mots ?? (regle.texte ? [regle.texte, ' ', iconeInfo(regle.manque, 'Règle')] : ['règle : ', valeurManquante(regle.manque, 'Règle')]));
}

/** « Proposition » : la pastille d'étiquette et la règle ; sinon « Pas de proposition » (jamais une case vide). */
const celluleProposition = (p, regles) => h('td', { dataset: { libelle: TEXTES.colonnes.proposition, role: 'proposition' } },
  p.propositionLibelle
    ? h('div', { class: 'courrier-proposition' }, h('span', { class: 'badge badge-calcule' }, p.propositionLibelle), p.regleNumero !== null ? texteRegle(p, regles) : null)
    : h('span', { class: 'courrier-sans-proposition' }, TEXTES.pasDeProposition));

const celluleEtat = (p) => h('td', { dataset: { libelle: TEXTES.colonnes.etat, role: 'etat' } },
  h('span', { class: `badge courrier-etat ${p.aValider ? 'courrier-etat-a-valider' : 'courrier-etat-range'}`, dataset: { etat: p.aValider ? 'a-valider' : 'range' } }, p.etatTexte),
  p.automatique ? h('small', { class: 'courrier-classe-auto', dataset: { role: 'classe-auto' } }, TEXTES.classeAuto) : null,
  p.expediteurInconnu ? h('small', { class: 'courrier-classe-auto', dataset: { role: 'expediteur-inconnu' } }, TEXTES.expediteurInconnu) : null);

/**
 * Monte la liste dans `conteneur`. `donnees` (donnees.js), `verifier` (l'accès à la base), `maintenant` (tests).
 * Rend la fonction d'arrêt (la réponse tardive d'un écran quitté est ignorée).
 */
export function rendreListe(conteneur, { donnees, verifier = verifierAcces, maintenant = () => new Date() }) {
  const page = h('div', { class: 'page page-liste page-courrier', dataset: { module: 'courrier', ecran: 'liste' } });
  vider(conteneur);
  conteneur.append(page);
  let vivant = true;
  let numero = 0;
  let pieces = [];
  let compteurs = null;
  let boites = [];
  let regles = null;
  let pret = false;
  let tronque = false;
  let bandeauDeplie = false;

  const sousTitreEl = h('p', { class: 'compteur-liste', dataset: { role: 'sous-titre' } });
  const entete = h('header', { class: 'page-tete' },
    h('div', {}, h('h1', { class: 'courrier-titre' }, h('span', { dataset: { role: 'titre' } }, TEXTES.titre), ' ', iconeInfo(TEXTES.astuce, TEXTES.astuceTitre, { roleTexte: 'bulle-astuce' })), sousTitreEl));
  const cadreBandeau = h('section', { class: 'carte-section cadre-suspects', 'aria-label': 'Boîte non lue', dataset: { role: 'bandeau' }, hidden: true });
  const zonePastilles = h('div', { class: 'courrier-pastilles', role: 'group', 'aria-label': TEXTES.pastilles });
  const barre = barreListe({
    recherche: { placeholder: TEXTES.recherche, valeur: lireEtat().recherche, surSaisie: (v) => { poserEtat({ recherche: v }); dessinerZone(); } },
    elements: { pastilles: zonePastilles },
  });
  const zone = h('div', { class: 'courrier-zone', dataset: { role: 'zone-liste' } });
  page.append(entete, cadreBandeau, barre.element, zone);

  const nombres = () => compteurs ?? compter(pieces);

  function dessinerEntete() {
    const n = nombres();
    sousTitreEl.textContent = pret ? sousTitre(n) : '';
    sousTitreEl.hidden = !pret;
  }
  function dessinerPastilles() {
    const n = nombres();
    const { pastille } = lireEtat();
    remplir(zonePastilles, PASTILLES.map(([id, libelle, cle]) => h('button', {
      type: 'button', class: `courrier-pastille${pastille === id ? ' actif' : ''}`, 'aria-pressed': String(pastille === id), dataset: { pastille: id },
      onclick: () => { poserEtat({ pastille: id }); dessinerPastilles(); dessinerZone(); },
    }, libelle, ' ', h('span', { class: 'courrier-pastille-nombre' }, String(n[cle])))));
  }
  function dessinerBandeauZone() {
    dessinerBandeau(cadreBandeau, boites, { maintenant: maintenant(), deplie: bandeauDeplie, surBascule: () => { bandeauDeplie = !bandeauDeplie; dessinerBandeauZone(); } });
  }

  function dessinerZone() {
    if (!vivant || !pret) return;
    const { recherche, pastille, tri } = lireEtat();
    const visibles = trier(filtrer(pieces, { recherche, pastille }), tri);
    if (!visibles.length) {
      remplir(zone, tronque ? h('p', { class: 'courrier-liste-incomplete', role: 'status', dataset: { role: 'liste-incomplete' } }, TEXTES.listeIncomplete) : null, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, texteListeVide({ recherche, pastille, total: pieces.length }))));
      return;
    }
    const ouvrir = (p) => (e) => { if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); naviguer(`${ROUTE_TRI}/${encodeURIComponent(p.id)}`); };
    const entetes = COLONNES.map((id) => h('th', { scope: 'col', dataset: { colonne: id }, 'aria-sort': tri.col === id ? (tri.asc ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' },
        h('button', { type: 'button', class: 'tri', dataset: { tri: id }, onclick: () => { poserEtat({ tri: triApresClic(lireEtat().tri, id) }); dessinerZone(); } },
          TEXTES.colonnes[id], tri.col === id ? icone(tri.asc ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null))));
    const lignes = visibles.map((p) => h('tr', {
      class: 'ligne-liste', tabIndex: 0, dataset: { piece: p.id }, 'aria-label': `Trier la pièce : ${p.nomFichier ?? p.objet ?? 'sans nom'}`, onclick: ouvrir(p), onkeydown: ouvrir(p),
    }, celluleRecu(p), celluleExpediteur(p), cellulePiece(p), celluleProposition(p, regles), celluleEtat(p)));
    remplir(zone, tronque ? h('p', { class: 'courrier-liste-incomplete', role: 'status', dataset: { role: 'liste-incomplete' } }, TEXTES.listeIncomplete) : null, h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-courrier' }, h('thead', {}, h('tr', {}, entetes)), h('tbody', {}, lignes))));
  }

  /** `silencieux` : relecture parce que le nombre du menu a changé : la liste reste affichée pendant la lecture, et en cas d'échec. */
  async function charger(forcer = false, silencieux = false) {
    const n = ++numero;
    if (!silencieux) {
      pret = false;
      dessinerEntete();
      remplir(zone, zoneChargement(TEXTES.chargement));
      let etat = 'illisible';
      try { etat = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
      if (!vivant || n !== numero) return;
      if (etat !== 'connecte') { dessinerAcces(zone, etat, charger); return; }
    }
    try {
      const etiquettes = await donnees.lireEtiquettes();
      const [lues, nb, bo, rg] = await Promise.all([donnees.lirePieces(etiquettes), donnees.lireCompteurs().catch(() => null), donnees.lireBoites().catch(() => null), donnees.lireRegles().catch(() => null)]);
      if (!vivant || n !== numero) return;
      if (silencieux && texteSelectionne()) { reessayerPlusTard(); return; }
      pieces = lues.pieces;
      compteurs = lues.tronque ? nb : null; // liste complète : les chiffres viennent de ses lignes (même source que le tableau) ; liste tronquée : ceux de la base
      boites = bo;
      regles = rg;
      tronque = lues.tronque;
    } catch (e) {
      if (!vivant || n !== numero) return;
      console.warn('Courrier : lecture impossible', e?.message ?? e);
      if (silencieux) return;
      remplir(zone, zoneErreur(TEXTES.erreurChargement, () => charger(false), TEXTES.reessayer));
      return;
    }
    pret = true;
    const rendreLeFocus = silencieux ? retenirFocus() : null;
    annoncerCompteur(CLE_COMPTEUR_COURRIER, nombres().aValider); // le nombre jaune du menu suit chaque lecture de la liste
    dessinerEntete();
    dessinerPastilles();
    dessinerBandeauZone();
    dessinerZone();
    rendreLeFocus?.();
  }

  // Le nombre du menu est relu toutes les minutes (coque) : la liste n'est relue que s'il ne correspond plus à ce qu'elle montre. La loupe, la pastille et le tri
  // choisis sont gardés ; un texte sélectionné dans le tableau fait attendre ; la ligne qui avait le focus le retrouve.
  let attente = null;
  const texteSelectionne = () => { const s = page.ownerDocument.getSelection(); return Boolean(s && !s.isCollapsed && zone.contains(s.anchorNode)); };
  const reessayerPlusTard = () => { clearTimeout(attente); attente = setTimeout(() => { if (vivant) charger(false, true); }, 10_000); };
  function retenirFocus() {
    const a = page.ownerDocument.activeElement;
    const cle = ['piece', 'pastille', 'tri'].find((c) => a?.dataset?.[c] && page.contains(a));
    if (!cle) return null;
    const valeur = a.dataset[cle];
    return () => [...page.querySelectorAll(`[data-${cle}]`)].find((el) => el.dataset[cle] === valeur)?.focus({ preventScroll: true });
  }
  const arretSuivi = surCompteur((cle, nombre) => {
    if (cle !== CLE_COMPTEUR_COURRIER || nombre === null || !vivant || !pret || nombre === nombres().aValider) return;
    if (texteSelectionne()) reessayerPlusTard(); else charger(false, true);
  });

  dessinerPastilles();
  charger(false);
  return () => { vivant = false; arretSuivi(); clearTimeout(attente); };
}

/** Adresse de la liste (pour les liens de retour). */
export const lienListe = () => lien('courrier/liste');
