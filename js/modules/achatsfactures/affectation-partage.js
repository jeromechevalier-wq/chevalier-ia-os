// AF3b-2 (16/12/2026) : la fenêtre « Partager « <désignation> » en quantités » de l'étape « Chantiers » (dessin validé : maquette-affectation-v2-4a, second cerveau).
// Une part = une quantité + où elle va (Aucun chantier, Stock, un chantier ouvert ; pas de partage dans un partage). La dernière part suit le reste tant qu'on ne l'a pas
// tapée. La fenêtre ne se ferme QUE par « Valider le partage » ou « Annuler » (ni clic à côté, ni Échap, ni croix). Aucun montant ici : les montants des parts viennent
// de la vue v_affectation_lignes après l'enregistrement (au centime, la base fait l'arrondi). Rien n'est écrit ici : `executer(parts)` est fourni par l'étape.
import { h, dialogue } from '../../os/ui.js';
import { MOTS_OU, MOTS_ETAPE, phraseTitrePartage, phraseAidePartage, phrasePart, phraseTotalPartage, phraseManquePartage, phraseTropPartage } from './affectation-mots.js';
import { partsDeDepart, remplirDerniere, ajouterPart, retirerPart, verifierPartage, lireQuantite, partsPourLaPorte, PARTS_MAX_ECRAN } from './affectation-logique.js';

const fmt = (n) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 6 });
const MESSAGE_GESTE = 'Le partage n’a pas pu être enregistré. Réessaie.';

/**
 * Ouvre la fenêtre. `designation` : le nom de la ligne ; `quantite` (nombre > 0) et `unite` (texte ou vide) ; `partsPosees` : le partage déjà posé (Modifier) ou null ;
 * `destination` : le code de la destination actuelle de la ligne ('aucun' | 'stock' | 'chantier:<id>') ; `chantiers` : [{ id, libelle }] ouverts ;
 * `executer(parts)` : enregistre (lève une erreur avec la phrase de la porte : la fenêtre reste ouverte). Rend true si le partage est enregistré, sinon null.
 */
export function fenetrePartage({ designation, quantite, unite, partsPosees = null, destination = null, chantiers = [], executer }) {
  const options = [['aucun', MOTS_OU.aucun], ['stock', MOTS_OU.stock], ...chantiers.map((c) => [`chantier:${c.id}`, c.libelle])];
  const uniteTexte = String(unite ?? '').trim() || MOTS_ETAPE.unites;
  let parts = partsDeDepart({ quantite, partsPosees, destination, permises: options.map(([v]) => v) });
  let occupe = false;
  let boutonValider = null;
  const lignes = h('div', { class: 'etape-partage-parts', dataset: { role: 'parts-partage' } });
  const total = h('p', { class: 'etape-partage-total', role: 'status', dataset: { role: 'total-partage' } });
  const raison = h('p', { class: 'aide etape-partage-raison', dataset: { role: 'raison-partage' } });
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fenetre' } });
  const ajouter = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'ajouter-part' }, onclick: () => { parts = ajouterPart(parts, quantite); dessiner(); } }, MOTS_ETAPE.ajouterPart);

  // Pendant l'enregistrement, rien ne bouge : champs, « ✕ », « + Ajouter une part », « Annuler » et « Valider le partage » sont grisés.
  let boutonAnnuler = null;
  const majOccupe = () => {
    for (const el of lignes.querySelectorAll('input, select, button')) el.disabled = occupe;
    if (boutonAnnuler) boutonAnnuler.disabled = occupe;
  };
  function majTotal() {
    const v = verifierPartage(parts, quantite);
    total.textContent = phraseTotalPartage(fmt(v.somme), fmt(quantite), uniteTexte, v.ok);
    total.classList.toggle('juste', v.ok);
    const r = v.raison;
    raison.textContent = !r ? '' : typeof r === 'string' ? MOTS_ETAPE[r] : r.manque !== undefined ? phraseManquePartage(fmt(r.manque), fmt(quantite), uniteTexte) : phraseTropPartage(fmt(r.trop), fmt(quantite), uniteTexte);
    raison.hidden = !r;
    if (boutonValider) boutonValider.disabled = occupe || !v.ok;
    ajouter.disabled = occupe || parts.length >= PARTS_MAX_ECRAN;
    majOccupe();
  }

  function dessiner() {
    const derniere = parts.length - 1;
    lignes.replaceChildren(...parts.map((p, i) => {
      const champ = h('input', { type: 'text', inputmode: 'decimal', class: 'champ etape-partage-qte', value: fmt(p.quantite), 'aria-label': `${MOTS_ETAPE.quantitePart} (${phrasePart(i + 1)})`, dataset: { role: 'quantite-part', i: String(i) } });
      champ.addEventListener('input', () => {
        const n = lireQuantite(champ.value);
        parts[i] = { ...parts[i], quantite: n ?? 0, touchee: i === derniere ? true : parts[i].touchee };
        if (i === derniere) champ.closest('[data-role="part-partage"]')?.querySelector('[data-role="le-reste"]')?.replaceChildren();
        else {
          parts = remplirDerniere(parts, quantite);
          const dernierChamp = lignes.querySelector(`[data-role="quantite-part"][data-i="${derniere}"]`);
          if (dernierChamp && !parts[derniere].touchee) dernierChamp.value = fmt(parts[derniere].quantite);
        }
        majTotal();
      });
      const choix = h('select', { class: 'champ etape-partage-ou', 'aria-label': `${MOTS_ETAPE.destinationPart} (${phrasePart(i + 1)})`, dataset: { role: 'destination-part', i: String(i) } },
        h('option', { value: '' }, MOTS_OU.a_choisir), ...options.map(([v, t]) => h('option', { value: v }, t)));
      choix.value = p.destination;
      choix.addEventListener('change', () => { parts[i] = { ...parts[i], destination: choix.value }; majTotal(); });
      return h('div', { class: 'etape-partage-part', dataset: { role: 'part-partage' } },
        h('span', { class: 'etape-partage-num' }, phrasePart(i + 1)), champ, h('span', { class: 'etape-partage-unite' }, String(unite ?? '').trim()), choix,
        h('button', { type: 'button', class: 'bouton-icone etape-partage-retirer', 'aria-label': `${MOTS_ETAPE.retirerPart} (${phrasePart(i + 1)})`, title: MOTS_ETAPE.retirerPart,
          dataset: { action: 'retirer-part' }, onclick: () => { parts = retirerPart(parts, i, quantite); dessiner(); } }, '✕'),
        h('span', { class: 'aide etape-partage-reste', dataset: { role: 'le-reste' } }, i === derniere && derniere > 0 && !p.touchee ? MOTS_ETAPE.leReste : ''));
    }));
    majTotal();
  }

  const contenu = h('div', { class: 'pile etape-partage' },
    h('p', { class: 'aide' }, phraseAidePartage(`${fmt(quantite)} ${uniteTexte}`)), lignes, h('div', {}, ajouter), total, raison, erreur,
    h('p', { class: 'aide' }, MOTS_ETAPE.fermeturePartage));
  dessiner();
  const p = dialogue({
    titre: phraseTitrePartage(designation),
    classe: 'dialogue-formulaire etape-fenetre-partage',
    contenu,
    peutFermer: () => false, // ni clic à côté, ni Échap, ni croix : seulement « Valider le partage » ou « Annuler »
    boutons: [
      { libelle: MOTS_ETAPE.validerPartage, valeur: true, style: 'principal', avantFermeture: async () => {
        if (occupe || !verifierPartage(parts, quantite).ok) return false;
        occupe = true; erreur.hidden = true; majTotal();
        let ok = false;
        try { ok = (await executer(partsPourLaPorte(parts))) !== false; } catch (e) {
          occupe = false; erreur.textContent = e?.message || MESSAGE_GESTE; erreur.hidden = false; majTotal(); return false;
        }
        // Rien d'enregistré sans refus (un autre geste en cours, facture devenue rejetée) : la fenêtre reste ouverte et le dit.
        if (!ok) { occupe = false; erreur.textContent = MESSAGE_GESTE; erreur.hidden = false; majTotal(); return false; }
        return true;
      } },
      { libelle: MOTS_ETAPE.annuler, valeur: null },
    ],
    auMontage: ({ boutons }) => { boutonValider = boutons[0]; boutonAnnuler = boutons[1]; boutonValider.dataset.action = 'valider-partage'; boutonAnnuler.dataset.action = 'annuler-partage-fenetre'; majTotal(); },
  });
  return p.then((v) => (v === true ? true : null));
}
