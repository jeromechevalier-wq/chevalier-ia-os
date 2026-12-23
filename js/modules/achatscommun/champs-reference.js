// Code partagé des modules Achats (machine à calculer les hausses, étape 3) : les deux cases « Date de référence » et « Prix de référence », leurs aides, la facture proposée et les deux
// montants (dessins MH3 validés le 22/12/2026). Dans la fenêtre « Ouvrir la négociation » aujourd'hui, sous chaque article de l'écran de négociation ensuite : ce fichier ne dessine AUCUN bouton
// et n'écrit rien. `suggerer(corps)` (lecture seule) est donné par la page ; `surEtat(etat)` est rappelé à chaque changement (pour allumer ou éteindre le bouton de l'appelant).
// Quitter une case (ou Entrée) lance la proposition ; taper l'éteint tout de suite. Les euros viennent de la base : rien n'est calculé ici, sauf l'écart par unité redit dans la bulle (enjeu-mots.js).
import { h, remplir, iconeInfo, valeurManquante } from '../../os/ui.js';
import { feuilleCommune } from './feuille-commune.js';
import { formater, nombre } from './formats-prix.js';
import { francais, numeroFacture } from './a-negocier.js';
import { libelleUniteAchat } from './unite-achat.js';
import { MOTS_COUT_HAUSSES, raisonCarnet } from './cout-hausses-mots.js';
import { jourCourt } from './jour-court.js';
import { FORMULE_ENJEU, PHRASE_ESTIMATION, expliquerEnjeu, precisionReference } from './enjeu-mots.js';
import { creerEtatReference, poserDate, poserPrix, noterFrappe, lancerDemande, corpsProposition, demanderPrixDeLaBase, recevoirProposition, recevoirRefus, convenuDe, ecarterConvenu } from './reference-negociation.js';

export const TEXTES_CHAMPS = Object.freeze({
  date: 'Date de référence', prix: 'Prix de référence (€ HT)', aideDate: 'Achats comptés à partir de ce jour.', tape: 'tapé', recherche: 'Recherche des achats…',
  avoir: 'Avoir demandé', enjeu: 'Enjeu par an (estimation)', pasDAvoir: 'Pas d’avoir demandé',
  avoirInconnu: 'Pas assez de données : le montant n’a pas pu être calculé.',
  enjeuInconnu: 'Pas assez de données : il faut un prix de référence et au moins un achat sur les 12 derniers mois, dans l’unité de la facture.',
});

const uniteDe = (u) => { const mot = libelleUniteAchat(u); return mot === 'unité' ? '' : mot; };
/** « 104,00 € l’unité », « 1,18 € / kg » ; `format` : prix4 quand deux prix ne se distinguent qu'au-delà du centime. */
const prixUnite = (v, unite, format = 'prix') => `${formater(v, format)}${uniteDe(unite) ? ` / ${uniteDe(unite)}` : ' l’unité'}`;
const prixOuManque = (v, unite) => (nombre(v) === null ? valeurManquante('Prix de la facture non lu.', 'Prix de la facture') : prixUnite(nombre(v), unite));

/** La bulle de l'enjeu dans cette fenêtre : le prix de référence, le prix d'aujourd'hui, la quantité et la multiplication (enjeu-mots.js, les mêmes mots que l'écran de négociation). */
const bulleProposition = (p, enjeu) => (expliquerEnjeu({ prixAvant: p.prix_reference, quantite: p.quantite_12_mois, enjeu, unite: p.unite, nomAvant: 'Prix de référence',
  precisionAvant: precisionReference({ origine: p.origine_reference, date: p.reference_date }) })?.lignes ?? [`Ce que la hausse coûte par an : ${FORMULE_ENJEU}.`, PHRASE_ESTIMATION]).join('\n');

let compteur = 0;
/** Rend { racine, etat }. `proposition` : la première réponse de la base, déjà lue par l'appelant ; `prixConvenu` : { prix, le }, ou null. */
export function champsReference({ articleId, proposition, prixConvenu = null, suggerer, surEtat = () => {} }) {
  feuilleCommune();
  const etat = creerEtatReference({ articleId, proposition, prixConvenu });
  const id = `ref-neg-${++compteur}`;
  const valides = { date: '', prix: '' }; // le texte de chaque case la dernière fois qu'elle a été quittée ou remplie
  const annonce = h('p', { class: 'neg-ref-annonce', dataset: { role: 'reference-annonce' } });
  const facture = h('p', { class: 'neg-ref-facture', dataset: { role: 'facture-proposee' } });
  const aides = { date: h('p', { class: 'neg-ref-aide', id: `${id}-aide-date`, dataset: { role: 'aide-date' } }), prix: h('p', { class: 'neg-ref-aide', id: `${id}-aide-prix`, dataset: { role: 'aide-prix' } }) };
  const tape = h('span', { class: 'neg-ref-tape', dataset: { role: 'prix-tape' } }, TEXTES_CHAMPS.tape);
  const montants = h('div', { class: 'neg-ref-montants', role: 'status', dataset: { role: 'reference-montants' } });
  const autre = h('p', { class: 'erreur', role: 'alert', dataset: { role: 'reference-erreur' } });

  const saisie = (cle, props) => h('input', {
    class: 'champ neg-ref-case', type: 'text', autocomplete: 'off', id: `${id}-${cle}`, 'aria-describedby': `${id}-aide-${cle}`, dataset: { champ: `${cle}-reference` }, ...props,
    oninput: () => { noterFrappe(etat, cle, cases[cle].value !== valides[cle]); surEtat(etat); },
    onblur: () => quitter(cle),
    // Entrée vaut « quitter la case », jamais « Ouvrir ».
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); quitter(cle); } },
  });
  const cases = {};
  cases.date = saisie('date', { placeholder: 'JJ/MM/AA' });
  cases.prix = saisie('prix', { inputMode: 'decimal' });

  function quitter(cle) {
    if (!racine.isConnected) return; // la fenêtre se ferme (Échap, croix) : rien ne part
    if (cases[cle].value === valides[cle] && !etat.erreurs.autre) { if (etat.frappe[cle]) { noterFrappe(etat, cle, false); surEtat(etat); } return; }
    valides[cle] = cases[cle].value;
    if ((cle === 'date' ? poserDate : poserPrix)(etat, cases[cle].value)) void proposer(); else dessiner();
  }

  async function proposer() {
    const numero = lancerDemande(etat);
    dessiner();
    try {
      let p = null;
      const dabord = demanderPrixDeLaBase(etat), tapee = etat.prixTape !== null;
      if (dabord) {
        p = await suggerer(corpsProposition(etat, { avecPrix: false }));
        if (ecarterConvenu(etat, numero, p)) p = await suggerer(corpsProposition(etat, { avecPrix: false }));
        if (!recevoirProposition(etat, numero, p, { suite: tapee && p?.cas === 'proposition' })) return;
      }
      if (tapee && (!dabord || p?.cas === 'proposition')) {
        p = await suggerer(corpsProposition(etat));
        if (!recevoirProposition(etat, numero, p, { tape: true })) return;
      }
    } catch (e) { if (!recevoirRefus(etat, numero, e)) return; }
    dessiner();
  }

  /** Remet dans une case ce que l'état dit, sauf si la personne est en train d'y taper ou si sa saisie est refusée. */
  function remettre(cle, texte) {
    if (etat.frappe[cle] || etat.erreurs[cle]) return;
    if (cases[cle].value !== texte) cases[cle].value = texte;
    valides[cle] = texte;
  }
  function aide(cle, erreur, texte) {
    aides[cle].textContent = erreur || texte || '';
    aides[cle].classList.toggle('neg-ref-aide-erreur', Boolean(erreur));
    cases[cle].setAttribute('aria-invalid', String(Boolean(erreur)));
  }
  const ligne = (role, titre, ...valeur) => h('p', { dataset: { role } }, `${titre} : `, ...valeur);

  function dessinerMontants(p, sansPrix) {
    montants.hidden = false;
    if (etat.enRecherche) { remplir(montants, h('p', { class: 'neg-ref-aide', dataset: { role: 'recherche' } }, TEXTES_CHAMPS.recherche)); return; }
    const bloque = etat.erreurs.date || etat.erreurs.prix;
    montants.hidden = !p && !bloque;
    if (montants.hidden) { remplir(montants); return; }
    if (!p) { remplir(montants, ligne('avoir-demande', TEXTES_CHAMPS.avoir, valeurManquante(bloque, TEXTES_CHAMPS.avoir)), ligne('enjeu-an', TEXTES_CHAMPS.enjeu, valeurManquante(bloque, TEXTES_CHAMPS.enjeu))); return; }
    const total = nombre(p.total_euros), enjeu = nombre(p.enjeu_an);
    const raison = raisonCarnet({ etat: p.etat, date_reference: p.date_reference, reference_date: p.reference_date, total_euros: p.total_euros, nb_hors_unite: p.nb_hors_unite, unite_normalisee: p.unite });
    remplir(montants,
      total !== null && total < 0 && !sansPrix ? h('p', { dataset: { role: 'avoir-demande' } }, TEXTES_CHAMPS.pasDAvoir)
        : ligne('avoir-demande', TEXTES_CHAMPS.avoir, ...(total === null || sansPrix ? [valeurManquante(raison || TEXTES_CHAMPS.avoirInconnu, TEXTES_CHAMPS.avoir)]
          : [h('strong', {}, `${formater(total, 'euros2')} HT`), ' ', raison ? iconeInfo(raison, TEXTES_CHAMPS.avoir) : null])),
      ligne('enjeu-an', TEXTES_CHAMPS.enjeu, ...(enjeu === null || sansPrix ? [valeurManquante(sansPrix ? raison : TEXTES_CHAMPS.enjeuInconnu, TEXTES_CHAMPS.enjeu)]
        : [h('strong', {}, enjeu === 0 ? formater(0, 'euros0') : Math.abs(enjeu) < 1 ? 'moins de 1 €' : `≈ ${formater(enjeu, 'euros0')}`), ' ', iconeInfo(bulleProposition(p, enjeu), TEXTES_CHAMPS.enjeu, { garderLignes: true })])));
  }

  function dessiner() {
    const p = etat.proposition;
    const sansPrix = Boolean(p) && etat.prixTape === null && (p.etat === 'sans_prix' || nombre(p.prix_reference) === null);
    remettre('date', jourCourt(etat.date));
    if (!etat.enRecherche) remettre('prix', etat.prixTape !== null ? francais(etat.prixTape) : francais(etat.prixPropose));
    const nouveau = nombre(p?.facture_prix);
    const hausse = Boolean(p) && !etat.dateTouchee && etat.prixPropose !== null && nouveau !== null && nouveau > etat.prixPropose;
    // Deux prix qui s'écriraient pareil à 2 décimales gardent leurs 4 décimales (jamais « 0,34 € → 0,34 € »).
    const format = hausse && formater(nouveau, 'prix') === formater(etat.prixPropose, 'prix') ? 'prix4' : 'prix';
    aide('date', etat.erreurs.date, TEXTES_CHAMPS.aideDate);
    aide('prix', etat.erreurs.prix || (sansPrix ? raisonCarnet({ etat: 'sans_prix', date_reference: etat.date }) : null),
      etat.prixTape !== null ? (etat.prixPropose !== null ? `Vide la case pour revenir à ${formater(etat.prixPropose, 'prix')}.` : '')
        : p && convenuDe(etat) ? `Prix convenu${etat.prixConvenu.le ? ` le ${jourCourt(etat.prixConvenu.le)}` : ''}.`
          : p && etat.prixProposeDu ? `Prix de l’achat du ${jourCourt(etat.prixProposeDu)}.` : '');
    tape.hidden = etat.prixTape === null;
    autre.hidden = !etat.erreurs.autre; autre.textContent = etat.erreurs.autre ?? '';
    dessinerMontants(p, sansPrix);
    surEtat(etat);
    if (etat.enRecherche && etat.factureId) return; // seul le prix change : la facture affichée reste la même, sa ligne ne clignote pas
    annonce.hidden = !hausse && !(etat.aucuneHausse && !p);
    remplir(annonce, hausse ? ['Hausse vue sur la facture ', h('strong', {}, numeroFacture(p.facture_numero)), ` du ${jourCourt(p.facture_date) || '–'} : `, h('strong', {}, `${formater(etat.prixPropose, format)} → ${formater(nouveau, format)}`),
      uniteDe(p.unite) ? ` / ${uniteDe(p.unite)}.` : ' l’unité.'] : annonce.hidden ? null : MOTS_COUT_HAUSSES.aucune_hausse);
    facture.hidden = !p || hausse;
    remplir(facture, facture.hidden ? null : ['Facture proposée : ', h('strong', {}, numeroFacture(p.facture_numero)), ` du ${jourCourt(p.facture_date) || '–'} (`, prixOuManque(p.facture_prix, p.unite), ').']);
  }

  const bloc = (cle, titre, ...suite) => h('div', { class: 'neg-ref-champ' }, h('label', { class: 'etiquette', for: `${id}-${cle}` }, titre), h('div', { class: 'neg-ref-saisie' }, cases[cle], ...suite), aides[cle]);
  const racine = h('div', { class: 'neg-ref', dataset: { role: 'champs-reference' } }, annonce,
    h('div', { class: 'neg-ref-cases' }, bloc('date', TEXTES_CHAMPS.date), bloc('prix', TEXTES_CHAMPS.prix, tape)), facture, montants, autre);
  dessiner();
  return { racine, etat };
}
