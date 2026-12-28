// Devis 0.2.0, bloc « Prix d'achat réels » de la fiche article (PR 5-2, 28/11/2026). Un article de vente se lie à un ou plusieurs articles internes des Achats
// (avec une quantité : « 25 kg dans 1 sac ») ; le service devisBase en tire le prix d'achat réel (dernier prix par unité de vente, écart avec la fiche, hausse
// sur 6 mois) et décide seul de l'alerte (règle « une porte par action » du 28/11/2026). Ce bloc AFFICHE ce que le service rend : aucun calcul de prix,
// d'écart ni d'alerte ici, aucune comparaison à un seuil (tests/devisbase-prix-reels.test.js le vérifie).
// Les gestes de lien (lier, changer la quantité, délier) s'enregistrent TOUT DE SUITE (le bloc le dit) ; ils passent l'un après l'autre (file), chacun avec
// l'« attendu » le plus frais de la fiche, et rangent celui que le service rend (`poserAttendu`) : Enregistrer et Désactiver partent ensuite avec lui.
import { h, icone } from '../../os/ui.js';
import { retirerAvecAnnulation } from '../../os/retrait.js';
import { GENRE_ARTICLE_INTERNE, chargerFavoris, estFavori, favorisConnus, favorisEnTete, marqueFavori } from '../../os/favoris.js';
import { boutonAjouter } from '../crm/composants.js';
import * as D from './donnees.js';
import {
  classerErreurAppel, preparerPrixReel, euros, jourFr, pourcentSigne, texteBadgeHausse, infobulleHausse, memeQuantite, texteQuantite, nombreOuNull,
  MESSAGE_LECTURE_PRIX_REELS,
} from './logique.js';
import { libelleUnite } from './fiche-logique.js';

export const TITRE_BLOC = 'Prix d’achat réels';
export const MESSAGE_SANS_LIEN = 'Aucun article interne lié. Lie cet article à un article interne des Achats pour voir son prix d’achat réel.';
export const MESSAGE_SANS_FACTURE = 'Pas encore de facture qui compte pour cet article.';
export const MESSAGE_PLUS_DE_FACTURE = 'Ses articles internes sont désactivés dans les Achats : plus de facture rapprochée.';
export const MESSAGE_AUCUNE_REFERENCE = 'Aucun article interne de ce nom. Un article de fournisseur doit d’abord être rapproché dans Achats > Articles.';
export const NOTE_LIENS = 'Les liens s’enregistrent tout de suite. Les autres champs, avec Enregistrer.';
export const MESSAGE_ECHEC_DELIER = 'Le lien n’a pas pu être retiré.';
// Délier sans retour possible (le service refuse de relier) : pas de « Annuler » (règle de js/os/retrait.js), et la confirmation le dit.
export const SANS_RETOUR_REFERENCE = 'Tu ne pourras pas le relier : cet article interne est désactivé dans les Achats.';
export const SANS_RETOUR_ARTICLE = 'Tu ne pourras pas le relier : cet article est désactivé.';
export const MENTION_DESACTIVE = '(désactivé dans les Achats)';
const ATTENTE_RECHERCHE = 300; // ms

const texteFacturesDetail = (n) => (n === 1 ? 'Voir la dernière facture' : `Voir les ${n} dernières factures`);
const parUnite = (montant, unite) => `${euros(montant)}${unite ? ` / ${libelleUnite(unite)}` : ''}`;

/** Le badge « Hausse +15 % » (fiche et liste du Catalogue) : seulement si le service a rendu `alerte: true` ; sinon null. Infobulle au survol, au clavier et lue (aria-label). */
export function badgeHausse(prixReel, { petit = false } = {}) {
  if (prixReel?.alerte !== true) return null;
  const infobulle = infobulleHausse(prixReel);
  return h('span', { class: `devisbase-badge-hausse${petit ? ' devisbase-badge-petit' : ''}`, tabindex: '0', title: infobulle, 'aria-label': `${texteBadgeHausse(prixReel)}. ${infobulle}`, dataset: { role: 'badge-hausse' } },
    icone('triangle-alert', { taille: 14 }), texteBadgeHausse(prixReel));
}

/**
 * Le bloc. `articleId` ; `uniteVente` = unité de l'article (aide de la quantité) ; `obtenirAttendu()` / `poserAttendu(modifieLe)` = l'« attendu » de la fiche ;
 * `surRefusFiche(r)` = conflit ou article disparu, montrés par la fiche (« Recharger la fiche ») ; `recharger()` = relit le catalogue par la file de l'écran.
 * `articleActif` = faux pour un article désactivé (délier ne propose alors pas « Annuler »).
 * Rend { element, badgeChamp, charger, attendre, occupe } : `badgeChamp` se place près de « Prix d'achat HT » ; `attendre()` rend la fin du geste en cours
 * (Enregistrer, Désactiver et Réactiver l'attendent) ; `occupe()` est vrai tant qu'un geste est en route (la fiche ne se ferme pas : son message doit pouvoir s'afficher).
 */
export function blocPrixReels({ articleId, uniteVente = '', articleActif = true, obtenirAttendu, poserAttendu, surRefusFiche = () => {}, recharger = () => {} }) {
  let liens = [];
  let resume = null;
  let lignes = [];
  let charge = false;
  let introuvable = false;
  let file = Promise.resolve();
  let enRoute = 0; // gestes dans la file (envoyés ou en attente)
  let choixEnCours = false; // un seul « Lier » à la fois (double clic)
  let champs = new Map(); // referenceId → { l, champ, erreur, mort } des lignes affichées
  const enEnvoi = new Map(); // referenceId → quantité tapée partie et sans réponse (Entrée puis la perte du focus : un seul appel)
  let deplie = null; // le bloc s'ouvre tout seul la première fois s'il y a des liens ; ensuite, la personne décide

  const zoneResume = h('div', { class: 'devisbase-prix-resume', dataset: { zone: 'resume-prix' } });
  const zoneLiens = h('ul', { class: 'devisbase-liens', dataset: { zone: 'liens' } });
  const zoneRecherche = h('div', { class: 'devisbase-recherche-reference', hidden: true, dataset: { zone: 'recherche-reference' } });
  const zoneDetail = h('div', { class: 'devisbase-prix-detail', dataset: { zone: 'detail-prix' } });
  const erreurBloc = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'prix-reels' } });
  const boutonLier = boutonAjouter({ texte: 'Lier un article interne', libelleAria: 'Lier un article interne', action: 'lier-reference', surClic: () => ouvrirRecherche() });
  const badgeChamp = h('div', { class: 'devisbase-badge-champ', dataset: { zone: 'badge-champ' } });
  const corps = h('div', { class: 'pile devisbase-prix-corps' }, zoneResume, zoneLiens, boutonLier, zoneRecherche, zoneDetail, h('p', { class: 'aide devisbase-note-liens' }, NOTE_LIENS), erreurBloc);
  const titre = h('summary', { class: 'devisbase-prix-titre' }, icone('euro', { taille: 16 }), TITRE_BLOC);
  const element = h('details', { class: 'devisbase-prix-reels', dataset: { zone: 'prix-reels' } }, titre, corps);
  element.addEventListener('toggle', () => { if (charge) deplie = element.open; });

  const dire = (m) => { erreurBloc.textContent = m; erreurBloc.scrollIntoView?.({ block: 'nearest' }); };
  const effacer = () => { erreurBloc.textContent = ''; };
  /** Un geste à la fois : le suivant attend la fin du précédent (et Enregistrer, par `attendre`). */
  const enFile = (fn) => {
    enRoute += 1;
    const p = file.then(fn, fn).finally(() => { enRoute -= 1; });
    file = p.catch(() => {});
    return p;
  };
  const desactiverGestes = (v) => { for (const el of corps.querySelectorAll('button, input')) el.disabled = v; };

  // ———————————————————— dessin
  function dessinerResume() {
    const enfants = [];
    if (!liens.length) enfants.push(h('p', { class: 'aide', dataset: { etat: 'sans-lien' } }, MESSAGE_SANS_LIEN));
    else if (!resume || !(resume.nbLignes > 0)) {
      const plusDeFacture = liens.every((l) => l.referenceActive === false);
      enfants.push(h('p', { class: 'aide', dataset: { etat: 'sans-facture' } }, plusDeFacture ? MESSAGE_PLUS_DE_FACTURE : MESSAGE_SANS_FACTURE),
        h('p', { class: 'devisbase-prix-ligne' }, h('span', { class: 'etiquette' }, 'Dernier prix HT'), h('span', { dataset: { valeur: 'dernier-prix' } }, '—')));
    } else {
      const date = jourFr(resume.derniereDate);
      enfants.push(h('p', { class: 'devisbase-prix-ligne' }, h('span', { class: 'etiquette' }, 'Dernier prix HT'),
        h('span', { dataset: { valeur: 'dernier-prix' } }, parUnite(resume.dernierPrix, uniteVente), date ? ` le ${date}` : '', resume.dernierFournisseur ? ` · ${resume.dernierFournisseur}` : '')));
      if (resume.ecartFichePct !== null) enfants.push(h('p', { class: 'devisbase-prix-ligne', dataset: { valeur: 'ecart-fiche' } }, `Écart avec la fiche : ${pourcentSigne(resume.ecartFichePct)}`));
      if (resume.variation6MoisPct !== null) enfants.push(h('p', { class: 'devisbase-prix-ligne', dataset: { valeur: 'variation' } }, `${pourcentSigne(resume.variation6MoisPct)} en 6 mois`));
      const badge = badgeHausse(resume);
      if (badge) enfants.push(h('p', { class: 'devisbase-prix-ligne' }, badge));
    }
    zoneResume.replaceChildren(...enfants);
    const badge = badgeHausse(resume);
    badgeChamp.replaceChildren(...(badge ? [badge] : []));
  }

  function ligneLien(l) {
    const id = `quantite-${l.referenceId}`;
    const champ = h('input', { type: 'text', class: 'champ devisbase-quantite', id, inputmode: 'decimal', autocomplete: 'off', value: texteQuantite(l.quantite), dataset: { champ: 'quantite' } });
    const erreur = h('p', { class: 'erreur erreur-champ', role: 'alert', dataset: { erreur: 'quantite' } });
    const uniteRef = l.uniteReference ? libelleUnite(l.uniteReference) : 'unité';
    const uniteV = uniteVente ? libelleUnite(uniteVente) : 'unités';
    const suivi = { l, champ, erreur, mort: false }; // `mort` : ligne redessinée (Chrome envoie « blur » au champ retiré : rien ne doit partir de là)
    champs.set(l.referenceId, suivi);
    const enregistrer = async () => {
      const saisie = champ.value;
      const partie = enEnvoi.get(l.referenceId); // « 25 » parti, puis « 25,000 » avant la réponse : c'est la même, rien ne repart
      if (suivi.mort || partie === saisie || (partie !== undefined && memeQuantite(saisie, partie)) || memeQuantite(saisie, l.quantite)) return;
      enEnvoi.set(l.referenceId, saisie);
      try {
        const r = await geste((attendu) => D.modifierLien(articleId, l.referenceId, saisie, attendu));
        if (r && r.ok !== true && r.erreurs?.quantite) {
          const actuel = champs.get(l.referenceId); // la ligne a pu être redessinée pendant l'attente
          if (actuel) { actuel.erreur.textContent = r.erreurs.quantite; actuel.champ.classList.add('invalide'); }
        }
      } finally { if (enEnvoi.get(l.referenceId) === saisie) enEnvoi.delete(l.referenceId); }
    };
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); enregistrer(); } }); // Entrée n'enregistre pas la fiche
    champ.addEventListener('blur', () => { enregistrer(); });
    champ.addEventListener('input', () => { erreur.textContent = ''; champ.classList.remove('invalide'); });
    const delier = h('button', { type: 'button', class: 'bouton-icone devisbase-delier', 'aria-label': `Délier : ${l.nom}`, title: `Délier : ${l.nom}`, dataset: { action: 'delier-reference' }, onclick: () => delierLien(l) }, icone('x', { taille: 16 }));
    return h('li', { class: 'devisbase-lien', dataset: { reference: l.referenceId } },
      h('div', { class: 'devisbase-lien-nom' }, h('span', { class: 'devisbase-lien-titre' }, l.nom || '—'), h('span', { class: 'aide' }, ` · ${uniteRef}`),
        l.referenceActive === false ? h('span', { class: 'aide devisbase-lien-desactive' }, ` ${MENTION_DESACTIVE}`) : null),
      h('div', { class: 'bloc-champ devisbase-lien-quantite' }, h('label', { class: 'etiquette', for: id }, 'Quantité'), champ,
        h('p', { class: 'aide' }, `Combien de ${uniteV} dans 1 ${uniteRef} (exemple : 25 kg dans 1 sac).`), erreur),
      delier);
  }

  function dessinerDetail() {
    if (!lignes.length) { zoneDetail.replaceChildren(); return; }
    const ouvert = zoneDetail.querySelector('details')?.open ?? false;
    zoneDetail.replaceChildren(h('details', { class: 'devisbase-detail-factures', open: ouvert },
      h('summary', { dataset: { action: 'voir-factures' } }, texteFacturesDetail(lignes.length)),
      h('ul', { class: 'devisbase-lignes-prix' }, lignes.map((x) => h('li', { class: 'devisbase-ligne-prix' },
        h('span', { class: 'devisbase-ligne-date' }, jourFr(x.datePrix) || '—'),
        h('span', {}, [x.fournisseur, x.nomAgence].filter(Boolean).join(' · ') || '—'),
        x.designationFournisseur ? h('span', { class: 'aide' }, x.designationFournisseur) : null,
        h('span', { class: 'montant' }, parUnite(nombreOuNull(x.prixUniteReference), x.uniteReference)),
        h('span', { class: 'montant devisbase-ligne-vente' }, parUnite(nombreOuNull(x.prixUniteVente), uniteVente)))))));
  }

  /**
   * Les lignes des liens. `garder` : une quantité tapée et pas encore partie survit au redessin (texte, curseur, focus, refus), quand la réponse du geste
   * d'une autre ligne arrive pendant la frappe ; « Recharger la fiche » ne garde rien.
   */
  function dessinerLiens(garder) {
    const actif = document.activeElement;
    const tapees = new Map();
    for (const [id, x] of champs) {
      x.mort = true;
      if (!garder || memeQuantite(x.champ.value, x.l.quantite)) continue;
      tapees.set(id, { valeur: x.champ.value, focus: x.champ === actif, debut: x.champ.selectionStart, fin: x.champ.selectionEnd, erreur: x.erreur.textContent });
    }
    const focusSeul = [...champs].find(([, x]) => x.champ === actif)?.[0];
    champs = new Map();
    zoneLiens.replaceChildren(...liens.map(ligneLien));
    for (const [id, t] of tapees) {
      const x = champs.get(id);
      if (!x || memeQuantite(t.valeur, x.l.quantite)) continue;
      x.champ.value = t.valeur;
      if (t.erreur) { x.erreur.textContent = t.erreur; x.champ.classList.add('invalide'); }
    }
    const x = champs.get(focusSeul);
    if (!x) return;
    x.champ.focus();
    const t = tapees.get(focusSeul);
    if (t && t.debut !== null) x.champ.setSelectionRange(t.debut, t.fin);
  }

  function dessiner({ garder = true } = {}) {
    dessinerResume();
    dessinerLiens(garder);
    zoneLiens.hidden = !liens.length;
    dessinerDetail();
    if (deplie === null && charge) deplie = liens.length > 0;
    element.open = deplie === true;
    if (introuvable) desactiverGestes(true);
    if (!zoneRecherche.hidden) marquerDejaLies();
  }

  /** Réponse du service (forme de lire_prix_reel) → état du bloc. */
  function poser(r, options) {
    liens = Array.isArray(r?.liens) ? r.liens.filter((l) => l && typeof l === 'object' && typeof l.referenceId === 'string') : [];
    liens = liens.map((l) => ({ ...l, quantite: nombreOuNull(l.quantite), nom: typeof l.nom === 'string' ? l.nom : '' }));
    resume = preparerPrixReel(r?.resume);
    lignes = Array.isArray(r?.lignes) ? r.lignes.filter((x) => x && typeof x === 'object') : [];
    charge = true;
    dessiner(options);
  }

  // ———————————————————— lecture (à l'ouverture et par « Recharger la fiche ») : ne touche jamais à l'« attendu »
  async function charger() {
    effacer();
    zoneResume.replaceChildren(h('p', { class: 'aide' }, 'Chargement des prix réels…'));
    try {
      const r = await D.lirePrixReel(articleId);
      if (r?.ok === true) { introuvable = false; desactiverGestes(false); poser(r, { garder: false }); return; }
      if (r?.code === 'introuvable') { introuvable = true; desactiverGestes(true); }
      zoneResume.replaceChildren();
      dire(MESSAGE_LECTURE_PRIX_REELS);
    } catch (e) {
      console.warn('Devis 0.2.0 : prix réels illisibles', String(e?.code ?? 'inconnue').slice(0, 40));
      zoneResume.replaceChildren();
      dire(MESSAGE_LECTURE_PRIX_REELS);
    }
  }

  /**
   * Un geste de lien : `appel(attendu)` part avec l'« attendu » de la fiche AU MOMENT où il part (après le geste précédent). Succès : l'attendu rendu est rangé,
   * le bloc se redessine, le catalogue se recharge. Refus : conflit et disparu par la fiche ; les autres messages dans le bloc (la quantité, par sa ligne).
   * Panne : le message de la table d'erreurs dans le bloc, la liste d'avant reste. Rend la réponse, ou null en cas de panne.
   */
  function geste(appel) {
    return enFile(async () => {
      effacer();
      let r;
      try { r = await appel(obtenirAttendu()); } catch (e) {
        console.warn('Devis 0.2.0 : geste de lien impossible', String(e?.code ?? 'inconnue').slice(0, 40));
        dire(classerErreurAppel(e).message);
        return null;
      }
      if (r?.ok === true) {
        if (typeof r.article?.modifieLe === 'string') poserAttendu(r.article.modifieLe);
        poser(r);
        recharger();
        return r;
      }
      if (r?.code === 'conflit' || r?.code === 'introuvable') {
        if (r.code === 'introuvable') { introuvable = true; desactiverGestes(true); }
        surRefusFiche(r);
        return r;
      }
      const autres = Object.entries(r?.erreurs ?? {}).filter(([k, m]) => k !== 'quantite' && typeof m === 'string').map(([, m]) => m);
      if (autres.length) dire(autres.join(' '));
      else if (!r?.erreurs?.quantite) dire('La base a refusé la demande.');
      return r;
    });
  }

  // ———————————————————— délier (confirmation, puis « Lien retiré · Annuler » 8 s)
  function delierLien(l) {
    // Le service refuse de relier un article interne désactivé dans les Achats, ou un article désactivé : « Annuler » ne marcherait pas, il n'est pas proposé.
    const sansRetour = l.referenceActive === false ? SANS_RETOUR_REFERENCE : (articleActif === false ? SANS_RETOUR_ARTICLE : '');
    return retirerAvecAnnulation({
      titre: 'Délier cet article interne ?',
      message: `« ${l.nom} » ne donnera plus de prix d’achat réel à cet article. L’article interne reste dans les Achats.${sansRetour ? ` ${sansRetour}` : ''}`,
      libelleOk: 'Délier',
      faire: async () => {
        const r = await geste((attendu) => D.delierReference(articleId, l.referenceId, attendu));
        if (r?.ok !== true) throw new Error('refus');
      },
      // « Annuler » : même quantité, et l'attendu COURANT de la fiche (un autre geste a pu passer depuis le retrait).
      defaire: sansRetour ? null : async () => {
        const r = await geste((attendu) => D.lierReference(articleId, l.referenceId, texteQuantite(l.quantite) || '1', attendu));
        if (r?.ok !== true) throw new Error('refus');
      },
      messageFait: 'Lien retiré',
      messageErreur: MESSAGE_ECHEC_DELIER,
    });
  }

  // ———————————————————— lier : recherche des articles internes (300 ms d'attente, une requête à la fois, la dernière saisie gagne)
  const champRecherche = h('input', { type: 'search', class: 'champ', id: 'recherche-reference', autocomplete: 'off', placeholder: 'Cherche un article interne des Achats', 'aria-label': 'Chercher un article interne', dataset: { champ: 'recherche-reference' } });
  const resultats = h('ul', { class: 'devisbase-resultats-reference', role: 'list', dataset: { zone: 'resultats-reference' } });
  zoneRecherche.append(champRecherche, resultats);
  let minuteur = null;
  let enVol = false;
  let aRelancer = false;
  let dernieres = [];

  function marquerDejaLies() {
    const lies = new Set(liens.map((l) => l.referenceId));
    for (const b of resultats.querySelectorAll('button[data-reference]')) {
      const deja = lies.has(b.dataset.reference);
      b.disabled = deja || introuvable;
      const mention = b.querySelector('[data-role="deja-lie"]');
      if (deja && !mention) b.append(h('span', { class: 'aide', dataset: { role: 'deja-lie' } }, ' (déjà lié)'));
      if (!deja) mention?.remove();
    }
  }

  function dessinerResultats(recus) {
    const refs = favorisEnTete(recus, (x) => estFavori(GENRE_ARTICLE_INTERNE, x.id)); // tes articles internes favoris en haut
    dernieres = refs;
    if (!refs.length) { resultats.replaceChildren(h('li', { class: 'aide', dataset: { etat: 'aucune-reference' } }, MESSAGE_AUCUNE_REFERENCE)); return; }
    resultats.replaceChildren(...refs.map((x) => h('li', {}, h('button', { type: 'button', class: 'devisbase-resultat', dataset: { action: 'choisir-reference', reference: x.id }, onclick: () => choisir(x) },
      h('span', {}, x.favori ? marqueFavori() : null, `${x.nom} · ${libelleUnite(x.uniteReference)}`)))));
    marquerDejaLies();
  }

  async function chercher() {
    if (enVol) { aRelancer = true; return; }
    enVol = true;
    try {
      const r = await D.listerReferences(champRecherche.value);
      if (aRelancer) return;
      if (r?.ok !== true || !Array.isArray(r.references)) { dire(r?.erreurs ? Object.values(r.erreurs).join(' ') : MESSAGE_LECTURE_PRIX_REELS); return; }
      effacer();
      dessinerResultats(r.references.filter((x) => x && typeof x.id === 'string'));
    } catch (e) {
      dire(classerErreurAppel(e).message);
    } finally {
      enVol = false;
      if (aRelancer) { aRelancer = false; chercher(); }
    }
  }
  champRecherche.addEventListener('input', () => { clearTimeout(minuteur); minuteur = setTimeout(chercher, ATTENTE_RECHERCHE); });
  champRecherche.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }); // Entrée n'enregistre pas la fiche

  function ouvrirRecherche() {
    zoneRecherche.hidden = false;
    champRecherche.value = '';
    if (!dernieres.length) resultats.replaceChildren();
    champRecherche.focus();
    chercher();
    if (!favorisConnus()) void chargerFavoris().then((lus) => { if (lus && dernieres.length && !choixEnCours && resultats.isConnected) dessinerResultats(dernieres); });
  }

  async function choisir(x) {
    if (choixEnCours) return; // double clic : un seul lier_reference
    choixEnCours = true;
    for (const b of resultats.querySelectorAll('[data-action="choisir-reference"]')) b.disabled = true;
    try {
      const r = await geste((attendu) => D.lierReference(articleId, x.id, '1', attendu));
      if (r?.ok === true) { zoneRecherche.hidden = true; boutonLier.focus(); }
    } finally {
      choixEnCours = false;
      marquerDejaLies(); // rend les boutons selon les liens (déjà liés grisés)
    }
  }

  dessiner();
  return { element, badgeChamp, charger, attendre: () => file, occupe: () => enRoute > 0 };
}
