// Module Achats « Factures », page d'une facture (« À négocier », PR 2, 03/12/2026, spec v2 § 4) : les BANDEAUX « plus cher que le prix de référence », un par ARTICLE, sous le titre
// et sur toute la largeur de la page :
//   - rouge  : une ligne (ou plusieurs du même article) dépasse le prix de référence : « Accepter la hausse du prix » et « À négocier » (toujours les deux, quelle que soit l'origine du prix) ;
//   - orange : l'article est en négociation (à négocier, en négociation) ou sa négociation s'est terminée sans nouveau prix ; la facture n'est jamais bloquée ;
//   - orange avec un triangle (étape 8 des hausses, dessin validé le 21/12/2026) : « Au-dessus du prix convenu de 100,00 € : 40,00 € », quand le prix de référence vient d'une négociation réussie ;
//     posé SOUS la ligne quand le tableau « Les lignes » est à l'écran, sinon en haut de la page avec le nom de l'article (jamais caché par une étape ouverte) ;
//   - un accord noté mais la facture sonne encore : le bandeau rouge, avec la pastille de l'accord.
// Ce fichier ne lit rien et n'écrit rien : il dessine ce que la logique commune décide (achatscommun/a-negocier.js) et appelle les gestes fournis par la page.
// Base sans 052 ou lecture de l'état en panne : le bandeau reste utilisable, l'état de la négociation s'écrit « – » suivi d'un ⓘ qui dit pourquoi.
import { h, icone, iconeInfo, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { adresseNegociationsFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { formater } from '../achatscommun/formats-prix.js';
import { avoirDe } from '../achatscommun/negociation-carnets-ecran.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import {
  TEXTES, estConvenuDepasse, titreConvenu, bulleConvenu, bandeauxFacture, petitsBandeaux, articleAvecReference, titreAlarme, phraseAlarme, phraseSuivie, pastilleEtat, phraseDeja, peutMettreANegocier, peutNoterResultat, peutChanger, negociationEnCoursOuverte, direPasBloquee, ligneEtatNegociation, noteSuiviVisible, RAISONS_ETAT,
} from '../achatscommun/a-negocier.js';

/** Le cadre « Lettre utilisée : » (lettre, nom entier, dépense « 38 400 € HT »). Sans lettre connue : rien (la phrase porte alors le nom entier). */
function cadreLettre(x, lettre) {
  if (!lettre?.lettre) return null;
  return h('div', { class: 'ct-lettre-cadre', dataset: { role: 'lettre-utilisee' } }, h('p', { class: 'ct-lettre-titre' }, TEXTES.lettreUtilisee),
    h('div', { class: 'ct-lettre-item' }, h('span', { class: 'cg-lettre' }, lettre.lettre), h('span', { class: 'ct-lettre-nom' }, x.fournisseur),
      lettre.depense !== null && lettre.depense !== undefined ? h('span', { class: 'ct-lettre-depense' }, `${formater(Math.round(lettre.depense), 'euros0')} HT`) : null));
}

/**
 * Les bandeaux de la facture. `prix` : { depassements, discussions, lecture, panne } (listes rendues sûres ; `lecture` : état de la lecture de v_discussions : 'ok' | 'absente' | 'panne' ;
 * `panne` : la lecture des lignes a échoué) ; `factureId` : la facture de la page ; `statut` : son statut ; `enCours` : le premier contrôle tourne encore (une seule ligne) ;
 * `lettres` : Map fournisseur → { lettre, depense } ; `moi` : l'adresse de la personne connectée ; `occupe` : une écriture est en cours (boutons éteints) ; `erreur` : la phrase d'un refus de
 * la porte, `erreurArticle` l'article du geste refusé (la phrase suit son bandeau) ; `gestes` : { aNegocier(alarme), accepter(alarme), noterResultat(bandeau) } ; `lignesVisibles` : les identifiants des
 * lignes du tableau à l'écran (vide : pas de tableau). `prix.avoirs` : { lecture, lignes } (lireAvoirsDecisions), ou absent.
 * Rend { haut, sous } : l'élément du haut de la page (ou null), et une Map ligne → bandeau à poser sous cette ligne.
 */
export function dessinerBandeauxPrix({ prix, enCours = false, factureId = '', fournisseurFacture = '', statut, lettres = new Map(), moi = '', occupe = false, erreur = '', erreurArticle = null, lignesVisibles = new Set(), gestes }) {
  const sous = new Map();
  const articleEnErreur = erreurArticle === null || erreurArticle === undefined ? null : String(erreurArticle); // en texte, comme `dataset.article` : sinon la phrase se lirait deux fois
  if (!prix && enCours) {
    feuilleCommune();
    return { sous, haut: h('div', { class: 'ct-bandeaux ct-controle-en-cours', role: 'status', dataset: { role: 'controle-prix-en-cours' } },
      h('p', { class: 'aide' }, icone('clock', { taille: 14 }), ' ', TEXTES.controleEnCours)) };
  }
  if (!prix) return { sous, haut: null };
  feuilleCommune();
  const liste = bandeauxFacture(prix.depassements ?? [], prix.discussions ?? [], factureId);
  const petits = petitsBandeaux(prix.discussionsFacture ?? [], liste, prix.negociationsFacture ?? []);
  const petitsPanne = prix.lectureFacture === 'panne';
  if (!liste.length && !petits.length && !petitsPanne && !prix.panne && !erreur) return { sous, haut: null };
  const lettreDe = (x) => lettres.get(x.fournisseur_id) ?? null;
  const bouton = (libelle, action, nomIcone, surClic, article) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe, dataset: { action, article }, onclick: surClic },
    nomIcone ? icone(nomIcone, { taille: 16 }) : null, libelle);
  const lienBouton = (libelle, action, surClic, article) => h('button', { type: 'button', class: 'ct-lien', disabled: occupe, dataset: { action, article }, onclick: surClic }, libelle);
  // N5 : « Fiche du fournisseur » (l'ancien « Voir dans les négociations » menait à l'écran retiré) ; sans fournisseur relié : « – ⓘ » qui dit pourquoi (la ligne ne disparaît pas).
  const lienNegociations = (fournisseurId) => ((fournisseurId || fournisseurFacture) ? h('a', { class: 'ct-lien', href: lien(adresseNegociationsFournisseur(fournisseurId || fournisseurFacture)), dataset: { action: 'negociations-fournisseur' } }, TEXTES.negociationsFournisseur)
    : h('span', { class: 'aide', dataset: { role: 'fiche-absente' } }, `${TEXTES.ficheFournisseur} : `, valeurManquante('Le fournisseur de cet article n’a pas de fiche reliée.', TEXTES.ficheFournisseur)));
  const pastille = (d, unite = '') => { const p = pastilleEtat(d, moi, factureId, { unite }); return [h('span', { class: `ct-pastille ct-pastille-${p.classe}`, dataset: { role: 'pastille-negociation', etat: p.etat } }, p.libelle),
    p.detail ? h('span', { class: 'ct-pastille-detail', dataset: { role: 'detail-negociation' } }, p.detail) : null]; };
  const etatLigne = ligneEtatNegociation(prix.lecture ?? 'ok');
  /** La note de suivi (053) : UNE ligne grise « Note : … » sous la pastille, 3 lignes au plus ; le texte entier se lit en ouvrant « Noter le résultat ». Rien dès qu'un résultat existe. */
  const ligneNote = (d) => { const n = noteSuiviVisible(d); return n ? h('p', { class: 'ct-bandeau-note', title: n, dataset: { role: 'bandeau-note' } }, `Note : ${n}`) : null; };

  /** « Avoir demandé : 200,00 € HT » d'une négociation ouverte (le total de son carnet, comme dans l'écran Négociations) ; inconnu : « – ⓘ ». */
  const carnets = prix.avoirs ? { lecture: prix.avoirs.lecture, parDecision: new Map(prix.avoirs.lignes.map((c) => [String(c.decision_id), c])), lignes: new Map() } : null;
  const ligneAvoir = (d) => {
    if (!carnets || !negociationEnCoursOuverte(d)) return null;
    const m = avoirDe(carnets, d.decision_id);
    return h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'avoir-demande' } }, m.valeur !== null && m.valeur <= 0 ? m.texte : [`${TEXTES.avoirDemande} : `, m.texte === null ? valeurManquante(m.raison, TEXTES.avoirDemande) : `${m.texte} HT`],
      m.aCote ? [' ', iconeInfo(m.aCote, TEXTES.avoirDemande)] : null);
  };
  const phraseErreur = () => h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'prix' } }, erreur);

  const blocs = liste.map((b) => {
    const { alarme: a, discussion: d } = b;
    const base = { class: `ct-bandeau ct-bandeau-${b.genre}`, dataset: { role: 'bandeau-prix', genre: b.genre, article: b.cle, ...(b.variante ? { variante: b.variante } : {}), ...(d ? { etat: d.etat } : {}) } };
    const l = lettreDe(a);
    const accepter = bouton(negociationEnCoursOuverte(d) ? TEXTES.boutonCloreAuPrix : TEXTES.accepterPrix, 'accepter-prix', null, () => gestes.accepter(a), b.cle);
    const aNegocier = peutMettreANegocier(b) ? bouton(TEXTES.aNegocier, 'a-negocier', 'flag', () => gestes.aNegocier(a), b.cle) : null;
    const ligneEtat = () => (etatLigne.type === 'rien' ? null : h('p', { class: 'ct-bandeau-aide', dataset: { role: 'etat-negociation' } }, `${TEXTES.etatLabel} : `,
      etatLigne.type === 'chargement' ? '…' : valeurManquante(etatLigne.texte, TEXTES.etatLabel)));
    const lignePastille = () => (d ? h('p', { class: 'ct-bandeau-ligne-pastille' }, pastille(d, b.alarme?.unite_prix), peutChanger(b) ? lienBouton(TEXTES.changer, 'changer-resultat', () => gestes.noterResultat(b), b.cle) : null) : null);
    if (estConvenuDepasse(b)) {
      const ligneId = String(a.ligne.ligne_id), sousLaLigne = lignesVisibles.has(ligneId);
      const bloc = h('section', { ...base, class: 'ct-bandeau ct-bandeau-orange', role: 'alert', dataset: { ...base.dataset, forme: 'convenu', place: sousLaLigne ? 'ligne' : 'haut' } },
        h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone('triangle-alert', { taille: 18 })),
        h('div', { class: 'ct-bandeau-corps' },
          h('p', { class: 'ct-bandeau-titre' }, h('span', { dataset: { role: 'bandeau-titre' } }, titreConvenu(a, { avecNom: !sousLaLigne })), ' ', iconeInfo(bulleConvenu(a), 'Prix convenu')),
          lignePastille(),
          ligneEtat(),
          h('div', { class: 'ct-bandeau-actions' }, h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', disabled: occupe, dataset: { action: 'a-negocier', article: b.cle }, onclick: () => gestes.aNegocier(a) }, icone('flag', { taille: 16 }), TEXTES.aNegocier), accepter),
          sousLaLigne && erreur && articleEnErreur === String(b.cle) ? phraseErreur() : null));
      if (!sousLaLigne) return bloc;
      sous.set(ligneId, bloc);
      return null;
    }
    if (b.genre === 'rouge') {
      return h('section', { ...base, role: 'alert' },
        h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone('triangle-alert', { taille: 18 })),
        h('div', { class: 'ct-bandeau-corps' },
          h('p', { class: 'ct-bandeau-titre', dataset: { role: 'bandeau-titre' } }, titreAlarme(a)),
          h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'bandeau-phrase' } }, phraseAlarme(a, { lettre: l?.lettre ?? '', moi })),
          lignePastille(),
          ligneNote(d),
          ligneEtat(),
          cadreLettre(a, l),
          h('div', { class: 'ct-bandeau-actions' }, accepter, aNegocier)));
    }
    // Orange : la négociation est ouverte (ici ou ailleurs) ou terminée sans nouveau prix.
    const phrase = b.variante === 'ailleurs' ? phraseDeja(d) : b.variante === 'refus' ? TEXTES.refuseeAide : d.etat === 'en_discussion' ? TEXTES.contacte : TEXTES.misDeCote;
    return h('section', { ...base, role: 'status' },
      h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone('clock', { taille: 18 })),
      h('div', { class: 'ct-bandeau-corps' },
        h('p', { class: 'ct-bandeau-ligne-pastille' }, pastille(d, b.alarme?.unite_prix), peutChanger(b) ? lienBouton(TEXTES.changer, 'changer-resultat', () => gestes.noterResultat(b), b.cle) : null, lienNegociations(a?.fournisseur_id)),
        ligneNote(d),
        h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'bandeau-phrase' } }, phraseSuivie(a, { lettre: l?.lettre ?? '' })),
        ligneAvoir(d),
        h('p', { class: 'ct-bandeau-aide', dataset: { role: 'bandeau-aide' } }, phrase),
        direPasBloquee(statut) ? h('p', { class: 'ct-bandeau-aide', dataset: { role: 'pas-bloquee' } }, TEXTES.pasBloquee) : null,
        cadreLettre(a, l),
        h('div', { class: 'ct-bandeau-actions' }, peutNoterResultat(b) ? bouton(TEXTES.noterResultat, 'noter-resultat', 'handshake', () => gestes.noterResultat(b), b.cle) : null, accepter, aNegocier)));
  });
  // Petit bandeau : l'article ne sonne plus, mais la négociation née de cette facture reste visible (pastille, « changer » tant que la ligne n'est pas terminée, lien).
  const blocsPetits = petits.map((p) => {
    const d = p.discussion;
    const article = p.article ? { designation: p.article.designation, reference_fournisseur: p.article.reference_fournisseur, fournisseur: p.article.fournisseur, unite_prix: p.article.unite_prix } : null;
    const lettre = p.article?.fournisseur_id ? lettres.get(p.article.fournisseur_id) : null;
    const b = { cle: p.cle, genre: 'petit', variante: null, alarme: article, discussion: d };
    const ouvert = d.etat === 'a_negocier' || d.etat === 'en_discussion';
    return h('section', { class: `ct-bandeau ct-bandeau-petit ct-bandeau-${ouvert ? 'orange' : 'neutre'}`, role: 'status', dataset: { role: 'bandeau-negociation', article: p.cle, etat: d.etat } },
      h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone(ouvert ? 'clock' : 'handshake', { taille: 18 })),
      h('div', { class: 'ct-bandeau-corps' },
        article ? h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'bandeau-phrase' } }, `${articleAvecReference(article)}${lettre?.lettre || article.fournisseur ? ` · ${lettre?.lettre ? `chez ${lettre.lettre}` : article.fournisseur}` : ''}`) : null,
        h('p', { class: 'ct-bandeau-ligne-pastille' }, pastille(d, b.alarme?.unite_prix), peutChanger(b) ? lienBouton(TEXTES.changer, 'changer-resultat', () => gestes.noterResultat(b), p.cle) : null, lienNegociations(p.article?.fournisseur_id)),
        ligneAvoir(d),
        ligneNote(d)));
  });
  const erreurEnHaut = erreur && ![...sous.values()].some((x) => x.dataset.article === articleEnErreur) ? phraseErreur() : null;
  if (!blocs.some(Boolean) && !petits.length && !petitsPanne && !prix.panne && !erreurEnHaut) return { sous, haut: null };
  return { sous, haut: h('div', { class: 'ct-bandeaux', dataset: { role: 'bandeaux-prix' } },
    prix.panne ? h('p', { class: 'aide ct-controle-impossible', role: 'status', dataset: { role: 'controle-prix-impossible' } }, icone('info', { taille: 14 }), ' ', TEXTES.controleImpossible) : null,
    blocs,
    blocsPetits,
    petitsPanne ? h('p', { class: 'aide', dataset: { role: 'negociations-facture' } }, `${TEXTES.negociationsFacture} : `, valeurManquante(RAISONS_ETAT.panne, TEXTES.negociationsFacture)) : null,
    erreurEnHaut) };
}
