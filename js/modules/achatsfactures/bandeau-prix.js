// Module Achats « Factures », page d'une facture (négociation des hausses, partie 2, 02/12/2026, dessins v2 7b, 8b et 9a validés) : les BANDEAUX
// « plus cher que le prix de référence », un par ARTICLE (règle du 02/12/2026), sous le titre et sur toute la largeur de la page :
//   - rouge  : une ligne (ou plusieurs du même article) dépasse le prix négocié → « Contester » et « Accepter le nouveau prix » ; prix seulement accepté → un seul bouton ;
//   - orange : la contestation est notée (« ⚑ Contestée », puis la pastille du résultat et « changer ») ; la facture n'est jamais bloquée ;
//   - petit  : le nouveau prix a été accepté depuis : la pastille de la contestation seule.
// Ce fichier ne lit rien et n'écrit rien : il dessine ce que la logique commune décide (achatscommun/contestations.js) et appelle les gestes fournis par la page.
// Vue absente (base sans 051) : aucun bandeau, sans erreur. Lecture en panne : une ligne discrète le dit (jamais un bandeau faux, jamais rien du tout).
import { h, icone } from '../../os/ui.js';
import { formater } from '../achatscommun/formats-prix.js';
import { feuilleCommune } from '../achatscommun/fenetre-iban.js';
import {
  TEXTES_CONTESTATION, bandeauxFacture, titreAlarme, phraseAlarme, aideAlarme, peutContester, pastilleContestation, phraseContestee, proposeAccepter, direPasBloquee,
} from '../achatscommun/contestations.js';

/** Le cadre « Lettre utilisée : » (lettre, nom entier, dépense « 38 400 € HT »). Sans lettre connue : rien (la phrase porte alors le nom entier). */
function cadreLettre(x, lettre) {
  if (!lettre?.lettre) return null;
  return h('div', { class: 'ct-lettre-cadre', dataset: { role: 'lettre-utilisee' } }, h('p', { class: 'ct-lettre-titre' }, TEXTES_CONTESTATION.lettreUtilisee),
    h('div', { class: 'ct-lettre-item' }, h('span', { class: 'cg-lettre' }, lettre.lettre), h('span', { class: 'ct-lettre-nom' }, x.fournisseur),
      lettre.depense !== null && lettre.depense !== undefined ? h('span', { class: 'ct-lettre-depense' }, `${formater(Math.round(lettre.depense), 'euros0')} HT`) : null));
}

/**
 * Les bandeaux de la facture. `prix` : { depassements, contestations, panne } (listes rendues sûres ; `panne` : la lecture a échoué) ; `statut` : le statut de la facture ;
 * `enCours` : le premier contrôle de la page tourne encore (une seule ligne : « Contrôle du prix en cours… ») ; `lettres` : Map fournisseur → { lettre, depense } (vide si les dépenses n'ont pas pu être lues : nom entier, pas de lettre inventée) ; `moi` : l'adresse de la personne
 * connectée ; `occupe` : une écriture est en cours (boutons éteints) ; `erreur` : la phrase d'un refus de la porte ; `gestes` : { contester(alarme), accepter(alarme),
 * noterResultat(contestation) }. Rend un élément, ou null s'il n'y a rien à montrer.
 */
export function dessinerBandeauxPrix({ prix, enCours = false, statut, lettres = new Map(), moi = '', occupe = false, erreur = '', gestes }) {
  // R4 : le contrôle tourne encore et rien n'est connu : UNE ligne discrète le dit. N3-A (02/12/2026) : la place d'un bandeau entier n'est plus réservée (sans alarme, le cas
  // courant, la page remontait de 184 px au retour du contrôle) ; elle ne remonte plus que de cette ligne.
  if (!prix && enCours) {
    feuilleCommune();
    return h('div', { class: 'ct-bandeaux ct-controle-en-cours', role: 'status', dataset: { role: 'controle-prix-en-cours' } },
      h('p', { class: 'aide' }, icone('clock', { taille: 14 }), ' ', TEXTES_CONTESTATION.controleEnCours));
  }
  if (!prix) return null;
  feuilleCommune();
  const liste = bandeauxFacture(prix.depassements ?? [], prix.contestations ?? [], statut);
  if (!liste.length && !prix.panne && !erreur) return null;
  const lettreDe = (x) => lettres.get(x.fournisseur_id) ?? null;
  const bouton = (libelle, action, nomIcone, surClic, article) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe, dataset: { action, article }, onclick: surClic },
    nomIcone ? icone(nomIcone, { taille: 16 }) : null, libelle);
  const lien = (libelle, action, surClic, article) => h('button', { type: 'button', class: 'ct-lien', disabled: occupe, dataset: { action, article }, onclick: surClic }, libelle);
  const pastille = (c) => { const p = pastilleContestation(c, moi); return h('span', { class: `ct-pastille ct-pastille-${p.classe}`, dataset: { role: 'pastille-contestation', etat: p.etat } }, p.libelle); };

  const blocs = liste.map((b) => {
    const { alarme: a, contestation: c } = b;
    const base = { class: `ct-bandeau ct-bandeau-${b.genre}`, dataset: { role: 'bandeau-prix', genre: b.genre, article: b.cle, ...(a ? { reference: a.genre } : {}), ...(c ? { etat: c.etat } : {}) } };
    // C6 : pas de bouton « Accepter le nouveau prix » après « Avoir obtenu » (le résultat seul).
    const accepter = proposeAccepter(b) ? bouton(TEXTES_CONTESTATION.accepterPrix, 'accepter-prix', null, () => gestes.accepter(a), b.cle) : null;
    if (b.genre === 'rouge') {
      const l = lettreDe(a);
      return h('section', { ...base, role: 'alert' },
        h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone('triangle-alert', { taille: 18 })),
        h('div', { class: 'ct-bandeau-corps' },
          h('p', { class: 'ct-bandeau-titre', dataset: { role: 'bandeau-titre' } }, titreAlarme(a)),
          h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'bandeau-phrase' } }, phraseAlarme(a, { lettre: l?.lettre ?? '', moi })),
          h('p', { class: 'ct-bandeau-aide', dataset: { role: 'bandeau-aide' } }, aideAlarme(a, statut)),
          cadreLettre(a, l),
          h('div', { class: 'ct-bandeau-actions' }, peutContester(a) ? bouton(TEXTES_CONTESTATION.contester, 'contester', 'triangle-alert', () => gestes.contester(a), b.cle) : null, accepter)));
    }
    const noter = c.etat === 'contestee';
    if (b.genre === 'petit') {
      return h('section', { ...base, role: 'status' }, pastille(c),
        lien(noter ? 'noter le résultat' : TEXTES_CONTESTATION.changer, noter ? 'noter-resultat-contestation' : 'changer-resultat-contestation', () => gestes.noterResultat(c), b.cle));
    }
    const l = lettreDe(c);
    return h('section', { ...base, role: 'status' },
      h('span', { class: 'ct-bandeau-icone', 'aria-hidden': 'true' }, icone('clock', { taille: 18 })),
      h('div', { class: 'ct-bandeau-corps' },
        h('p', { class: 'ct-bandeau-ligne-pastille' }, pastille(c), noter ? null : lien(TEXTES_CONTESTATION.changer, 'changer-resultat-contestation', () => gestes.noterResultat(c), b.cle)),
        h('p', { class: 'ct-bandeau-phrase', dataset: { role: 'bandeau-phrase' } }, phraseContestee(c, { lettre: l?.lettre ?? '' })),
        // C5 : phrase réservée aux factures « à valider » (une facture déjà acceptée ou refusée ne s'accepte plus).
        direPasBloquee(statut) ? h('p', { class: 'ct-bandeau-aide', dataset: { role: 'bandeau-aide' } }, TEXTES_CONTESTATION.pasBloquee) : null,
        cadreLettre(c, l),
        noter || accepter ? h('div', { class: 'ct-bandeau-actions' },
          noter ? bouton(TEXTES_CONTESTATION.noterResultat, 'noter-resultat-contestation', 'handshake', () => gestes.noterResultat(c), b.cle) : null, accepter) : null));
  });
  return h('div', { class: 'ct-bandeaux', dataset: { role: 'bandeaux-prix' } },
    prix.panne ? h('p', { class: 'aide ct-controle-impossible', role: 'status', dataset: { role: 'controle-prix-impossible' } }, icone('info', { taille: 14 }), ' ', TEXTES_CONTESTATION.controleImpossible) : null,
    blocs,
    erreur ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'prix' } }, erreur) : null);
}
