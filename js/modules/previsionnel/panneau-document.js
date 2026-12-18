// Écran « Prévisionnel » (PR 8) : le panneau à droite du tableau (dessins B3, B4, B7). En haut, les flèches « ‹ Document 3 sur 15 › » et la croix ; puis le titre, le calcul écrit en une phrase, et le document :
// un PDF dans le lecteur commun (page entière, « Page 1 sur 2 » et ‹ ›, zoom), une balance Excel en tableau des comptes lus (la ligne éclairée porte ▶).
// Un PDF n'est JAMAIS obtenu par un lien : l'action `previsionnel_lire_document` rend le fichier en base64, rangé ici dans un objet temporaire du navigateur (libéré au changement de document).
// Le panneau garde son document tant que celui-ci ne change pas (un redessin du tableau ne recharge pas le PDF). Aucune lecture, aucun calcul : le serveur dit tout.
import { h, icone, iconeInfo, remplir } from '../../os/ui.js';
import { creerZonePdf } from '../achatscommun/pdf-lecteur.js';
import { octetsDeBase64 } from './export-logique.js';
import { TEXTES, bulleReperage, cadresReperes, messageGeste, montantEuros, nomMois } from './logique.js';

export function creerPanneau({ donnees, surFermer, surPrecedent, surSuivant }) {
  const element = h('aside', { class: 'previsionnel-panneau', dataset: { role: 'panneau-document' }, 'aria-label': TEXTES.panneauNavigation });
  const tete = h('div', { class: 'previsionnel-panneau-tete' });
  const intitule = h('div', { class: 'previsionnel-panneau-titre' });
  const corps = h('div', { class: 'previsionnel-panneau-corps', dataset: { role: 'panneau-corps' } });
  element.append(tete, intitule, corps);
  let numero = 0;
  let cle = null;        // le document actuellement chargé dans le corps
  let zone = null;
  let url = null;
  let reperesVoulus = null; // PR 12 : les cadres de la case ouverte ({ liste, page }) ; posés sur le lecteur dès qu'il existe, puis à chaque changement sans recharger le PDF

  /** Libère le lecteur ; l'objet temporaire n'est révoqué qu'un peu plus tard (un chargement déjà parti ne doit pas trouver son adresse effacée). */
  function liberer() {
    zone?.arreter(); zone = null;
    if (url) { const vieux = url; url = null; setTimeout(() => URL.revokeObjectURL(vieux), 15000); }
  }

  function dessinerTete(position) {
    const bouton = (sens, nomIcone, libelle, actif, rappel) => h('button', { type: 'button', class: 'bouton-icone', title: libelle, 'aria-label': libelle, disabled: !actif, dataset: { action: `document-${sens}` }, onclick: rappel }, icone(nomIcone, { taille: 18 }));
    remplir(tete,
      position && position.total > 0
        ? h('nav', { class: 'previsionnel-panneau-nav', 'aria-label': 'Passer d’un document à l’autre', dataset: { role: 'panneau-navigation' } },
          bouton('precedent', 'chevron-left', 'Document précédent', position.n > 1, surPrecedent),
          h('span', { class: 'previsionnel-panneau-position', dataset: { role: 'panneau-position' } }, `Document ${position.n} sur ${position.total}`),
          bouton('suivant', 'chevron-right', 'Document suivant', position.n < position.total, surSuivant))
        : h('span', {}),
      h('button', { type: 'button', class: 'bouton-icone', title: TEXTES.panneauFermer, 'aria-label': TEXTES.panneauFermer, dataset: { action: 'fermer-panneau' }, onclick: surFermer }, icone('x', { taille: 18 })));
  }

  /** La balance Excel : les comptes lus et leurs deux cumuls ; la ligne éclairée est la première (« ▶ »). */
  function tableauBalance(origine, mois) {
    const c = origine.calcul;
    return h('div', { class: 'previsionnel-panneau-balance', dataset: { role: 'balance-comptes' } },
      h('p', { class: 'aide' }, TEXTES.excelPasApercu),
      h('table', { class: 'previsionnel-tableau-liste' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Compte'), h('th', { scope: 'col', class: 'previsionnel-droite' }, `Cumul fin ${nomMois(mois)}`), origine.precedent ? h('th', { scope: 'col', class: 'previsionnel-droite' }, `Cumul fin ${nomMois(mois - 1)}`) : null)),
        h('tbody', {}, c.comptes.map((x) => h('tr', { class: 'previsionnel-eclairee', dataset: { compte: x.compte } },
          h('td', {}, h('span', { 'aria-hidden': 'true' }, '▶ '), x.compte), h('td', { class: 'previsionnel-droite' }, montantEuros(x.cumul)), origine.precedent ? h('td', { class: 'previsionnel-droite' }, montantEuros(x.cumul_precedent)) : null)),
        c.comptes.length > 1 ? h('tr', {}, h('th', { scope: 'row' }, 'Total'), h('th', { class: 'previsionnel-droite' }, montantEuros(c.total_cumul)), origine.precedent ? h('th', { class: 'previsionnel-droite' }, montantEuros(c.total_precedent)) : null) : null)));
  }

  async function chargerPdf(doc) {
    const n = ++numero;
    remplir(corps, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement-pdf' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, 'Chargement du PDF…')));
    let r;
    try { r = await donnees.lireDocument({ documentId: doc.id }); } catch (e) {
      if (n !== numero) return;
      remplir(corps, h('div', { class: 'pdf-indispo', role: 'alert', dataset: { etat: 'pdf-indisponible' } }, icone('triangle-alert', { taille: 28 }), h('p', {}, h('b', {}, TEXTES.documentIllisible)), h('p', { class: 'aide' }, messageGeste(e)),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-pdf' }, onclick: () => chargerPdf(doc) }, icone('refresh-cw', { taille: 16 }), TEXTES.reessayer)));
      return;
    }
    if (n !== numero) return;
    liberer();
    url = URL.createObjectURL(new Blob([octetsDeBase64(r.contenu)], { type: 'application/pdf' }));
    const lien = url;
    zone = creerZonePdf({ chemin: doc.id, lienPdf: async () => lien, nom: { zone: 'Document en PDF', page: 'du document' }, pageEntiere: true, reperes: [] });
    remplir(corps, zone.element);
    if (reperesVoulus) zone.poserReperes(reperesVoulus.liste, { page: reperesVoulus.page });
  }

  /**
   * Montre un document. `vue` : { document: { id, genre, nom, format }, titre, phrase, position: { n, total } | null, origine (réponse de `lire_origine_case`) | null, mois }.
   * Sans document (case saisie à la main, chiffre du fichier) : seulement la phrase.
   */
  function afficher(vue) {
    dessinerTete(vue.position ?? null);
    // PR 12 : « ⓘ » SEUL (sans tiret : le montant n'est pas manquant, seul le cadre l'est) APRÈS le point final de la phrase quand le chiffre n'est pas surligné sur le PDF (le texte dit pourquoi).
    const bulle = vue.reperage ? bulleReperage(vue.reperage.statut) : null;
    remplir(intitule, h('h3', { class: 'previsionnel-panneau-nom', dataset: { role: 'panneau-titre' } }, vue.titre), vue.phrase ? h('p', { class: 'aide previsionnel-panneau-phrase', dataset: { role: 'panneau-phrase' } }, vue.phrase, bulle ? ' ' : null, bulle ? h('span', { class: 'previsionnel-reperage-info', dataset: { role: 'reperage-info' } }, iconeInfo(bulle, 'Montant surligné')) : null) : null);
    const doc = vue.document;
    const o = vue.origine;
    reperesVoulus = vue.reperage ? { liste: cadresReperes(vue.reperage), page: vue.reperage.page ?? null } : { liste: [], page: null };
    // Un tableau de comptes dépend de la case ouverte, du document d'avant et des totaux ; sans document, le corps se redessine toujours (la phrase change d'une case à l'autre).
    const nouvelle = doc ? (doc.format === 'xlsx' ? `${doc.id}:${o?.ligne_id ?? ''}:${o?.precedent?.id ?? ''}:${o?.calcul?.total_cumul ?? ''}:${o?.calcul?.total_precedent ?? ''}` : doc.id) : null;
    if (nouvelle !== null && nouvelle === cle) { zone?.poserReperes(reperesVoulus.liste, { page: reperesVoulus.page }); return; }   // même document : rien à recharger, seuls les cadres changent
    cle = nouvelle;
    numero += 1;
    liberer();
    if (!doc) { remplir(corps, h('p', { class: 'aide', dataset: { etat: 'sans-document' } }, vue.phrase ?? TEXTES.sansSource)); return; }
    if (doc.format === 'xlsx') {
      remplir(corps, vue.origine?.calcul && vue.origine.document?.id === doc.id ? tableauBalance(vue.origine, vue.mois) : h('p', { class: 'aide', dataset: { etat: 'excel-sans-apercu' } }, TEXTES.excelPasApercu));
      return;
    }
    chargerPdf(doc);
  }
  return { element, afficher, arreter: () => { numero += 1; liberer(); } };
}
