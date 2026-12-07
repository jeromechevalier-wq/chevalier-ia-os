// Le lecteur d'e-mail de l'écran de tri (spec §5.2, zone ②) : « L'e-mail », De, À, Reçu le, Objet, la pièce ouverte, le corps en TEXTE. Tout est posé comme du texte (h() et nœuds texte) :
// un `<script>` dans un objet ou un corps s'affiche tel quel, une adresse web n'est jamais un lien (critère 8.21). Aucune ligne « Expéditeur d'origine » ni « Reçu sur » (V1-5).
import { h, valeurManquante, toast } from '../../os/ui.js';
import { TEXTES, deLecteur, dateLongue, modeOuverture, corpsAffiche, texteNonGardee } from './logique.js';

/**
 * Ouvre une pièce : PDF et image dans un NOUVEL ONGLET (lien signé), le reste se télécharge ; `ouvrirLien(fichierPath)` rend l'adresse signée (droits de l'espace : un autre espace est refusé).
 * L'onglet est ouvert tout de suite (au clic) puis rempli, pour que le navigateur ne le bloque pas.
 */
export async function ouvrirPiece(piece, ouvrirLien) {
  const mode = modeOuverture(piece.ligne);
  if (!mode) return;
  const onglet = mode === 'onglet' ? window.open('', '_blank') : null;
  try {
    const adresse = await ouvrirLien(piece.ligne.fichier_path);
    if (mode === 'onglet') {
      if (onglet) { onglet.opener = null; onglet.location.href = adresse; } else window.open(adresse, '_blank', 'noopener');
    } else {
      const a = h('a', { href: adresse, download: piece.nomFichier ?? '', rel: 'noopener', style: { display: 'none' } });
      document.body.append(a);
      a.click();
      a.remove();
    }
  } catch (e) {
    onglet?.close();
    toast(String(e?.messageServeur ?? e?.message ?? 'Impossible d’ouvrir cette pièce.'), { type: 'erreur' });
  }
}

/**
 * Le nom de la pièce : un lien (bouton souligné au survol) quand elle est gardée ; le nom seul suivi de « non enregistrée » sinon (aucun lien). Le même élément sert aux DEUX
 * endroits (sous « Pièce jointe » du lecteur et en tête du cadre de droite), critère 8.14.
 */
export function nomDePiece(piece, ouvrirLien) {
  const mode = modeOuverture(piece.ligne);
  const nom = piece.nomFichier ?? 'Sans nom';
  if (!mode) {
    return h('span', { class: 'courrier-piece-nom courrier-piece-sans-lien', dataset: { role: 'nom-piece', gardee: 'non' } },
      piece.nomFichier ? [piece.nomFichier, ' ', h('span', { class: 'courrier-piece-non-enregistree' }, `(${TEXTES.nonEnregistree})`)] : (texteNonGardee(piece.ligne) ?? nom));
  }
  return h('button', {
    type: 'button', class: 'courrier-piece-lien', dataset: { role: 'nom-piece', gardee: 'oui', mode }, title: mode === 'onglet' ? 'Ouvrir dans un nouvel onglet' : 'Télécharger',
    onclick: () => ouvrirPiece(piece, ouvrirLien),
  }, nom);
}

/** Une ligne « Étiquette : valeur » du lecteur. */
const ligne = (etiquette, ...valeur) => h('p', { class: 'courrier-ligne' }, h('span', { class: 'courrier-ligne-etiquette' }, etiquette), ' ', ...valeur);

/**
 * Le corps de l'e-mail, en TEXTE, dans un cadre d'environ 8 lignes qui défile ; « Tout afficher » / « Réduire » seulement quand le texte dépasse.
 */
function corpsRepliable(texte) {
  const cadre = h('div', { class: 'courrier-corps', tabIndex: 0, dataset: { role: 'corps' } }, texte);
  const bouton = h('button', { type: 'button', class: 'bouton bouton-petit bouton-discret courrier-corps-bascule', hidden: true, 'aria-expanded': 'false', dataset: { action: 'corps-bascule' } }, TEXTES.toutAfficher);
  let ouvert = false;
  // Dans le texte, les flèches ← → ne changent pas de pièce.
  cadre.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation(); });
  const mesurer = () => { if (!ouvert) bouton.hidden = cadre.scrollHeight <= cadre.clientHeight + 1; };
  bouton.addEventListener('click', () => {
    ouvert = !ouvert;
    cadre.classList.toggle('courrier-corps-ouvert', ouvert);
    bouton.textContent = ouvert ? TEXTES.reduire : TEXTES.toutAfficher;
    bouton.setAttribute('aria-expanded', String(ouvert));
    if (!ouvert) { cadre.scrollTop = 0; mesurer(); }
  });
  // Mesure dès que le cadre a une taille, et à chaque changement de largeur.
  if (typeof ResizeObserver === 'function') new ResizeObserver(mesurer).observe(cadre); else requestAnimationFrame(mesurer);
  return h('div', { class: 'courrier-corps-bloc' }, cadre, bouton);
}

/**
 * Le lecteur : `piece` (avec son corps, lu à part), `soeurs` (les autres pièces, pour « pièce 2 sur 2 »), `adresseReception` (l'adresse de la boîte, quand elle est connue : la ligne « À : »),
 * `ouvrirLien(fichierPath)` : le lien signé d'une pièce ; `afficherPiece(id)` : montrer une autre pièce du même e-mail (son nom devient cliquable).
 */
export function lecteurEmail({ piece, soeurs = [], adresseReception = null, ouvrirLien, afficherPiece = null }) {
  const l = piece.ligne;
  const de = deLecteur(l);
  const recu = dateLongue(l.recu_le);
  const corps = corpsAffiche(l);
  const detailPiece = piece.typeTaille || '';
  const lesPieces = (soeurs ?? []).filter((s) => s.courrielId && s.courrielId === piece.courrielId).sort((a, b) => a.rang - b.rang || a.id.localeCompare(b.id));
  if (!lesPieces.some((s) => s.id === piece.id)) lesPieces.push(piece);
  return h('div', { class: 'courrier-lecteur', dataset: { role: 'lecteur-email' } },
    h('h2', { class: 'courrier-lecteur-titre' }, TEXTES.lecteurTitre),
    ligne(TEXTES.de, de ?? valeurManquante('L’expéditeur n’est pas connu pour cet e-mail.', 'De')),
    l.authentification === 'echouee' ? h('p', { class: 'courrier-ligne courrier-non-verifie', dataset: { role: 'non-verifie' } }, TEXTES.expediteurNonVerifie) : null,
    ligne(TEXTES.a, adresseReception ?? valeurManquante('Le destinataire n’est pas lu pour l’instant.', 'À')),
    ligne(TEXTES.recule, recu ? h('strong', {}, recu) : valeurManquante('La date de réception n’est pas connue.', 'Reçu le')),
    ligne(TEXTES.objet, h('strong', {}, piece.objet ?? TEXTES.sansObjet)),
    h('div', { class: 'courrier-bloc-piece', dataset: { role: 'ligne-piece' } },
      h('span', { class: 'courrier-sur-titre' }, lesPieces.length > 1 ? `${TEXTES.piecesJointes} (${lesPieces.length})` : TEXTES.pieceJointe),
      ...lesPieces.map((s) => (s.id === piece.id
        ? h('p', { class: 'courrier-ligne courrier-ligne-piece' }, nomDePiece(piece, ouvrirLien), detailPiece ? ` · ${detailPiece}` : '')
        : h('p', { class: 'courrier-ligne courrier-ligne-piece courrier-piece-autre', dataset: { role: 'autre-piece' } }, afficherPiece
          ? h('button', { type: 'button', class: 'courrier-piece-voir', title: TEXTES.voirPiece, dataset: { action: 'voir-piece', piece: s.id }, onclick: () => afficherPiece(s.id) }, s.nomFichier ?? 'Sans nom')
          : (s.nomFichier ?? 'Sans nom'), s.typeTaille ? ` · ${s.typeTaille}` : '')))),
    corps.texte ? corpsRepliable(corps.texte) : h('p', { class: 'courrier-corps-vide' }, valeurManquante('Cet e-mail n’a pas de texte.', 'Texte')),
    corps.coupe ? h('p', { class: 'courrier-corps-coupe', dataset: { role: 'corps-coupe' } }, TEXTES.corpsCoupe) : null);
}
