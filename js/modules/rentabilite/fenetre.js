// Fenêtre « Modifier le vendu ». Aucun appel réseau ici : `enregistrer(montant)` est donné par l'écran et LÈVE une erreur (la phrase du serveur) si le geste est refusé : la fenêtre reste alors ouverte.
import { h, dialogue } from '../../os/ui.js';
import { TEXTES, lireMontant, montantPourChamp } from './fiche-logique.js';

/** @param {{ vendu: number | string | null, enregistrer: (montant: number) => Promise<void> }} p Renvoie true si le geste est passé, false si la fenêtre est fermée sans rien faire. */
export async function fenetreVendu({ vendu, enregistrer }) {
  let enCours = false;
  let bouton = null;
  const probleme = h('p', { id: 'rentabilite-probleme', class: 'rentabilite-avis rentabilite-erreur', role: 'status', dataset: { role: 'vendu-probleme' } }, TEXTES.montantInvalide);
  const refus = h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert', hidden: true, dataset: { role: 'vendu-refus' } });
  const maj = () => {
    const invalide = lireMontant(champ.value) === null;
    probleme.hidden = !invalide;
    champ.setAttribute('aria-invalid', String(invalide));
    if (!bouton) return;
    const bloque = enCours || invalide;
    bouton.disabled = bloque;
    bouton.classList.toggle('bouton-principal', !bloque);
    bouton.classList.toggle('bouton-secondaire', bloque);
  };
  const champ = h('input', { class: 'champ', type: 'text', inputMode: 'decimal', autocomplete: 'off', value: montantPourChamp(vendu), 'aria-describedby': 'rentabilite-probleme', dataset: { champ: 'vendu' }, oninput: () => { refus.hidden = true; maj(); } });
  const formulaire = h('form', { class: 'rentabilite-formulaire', dataset: { role: 'formulaire-vendu' }, onsubmit: (e) => { e.preventDefault(); if (bouton && !bouton.disabled) bouton.click(); } },
    h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, TEXTES.champVendu), champ),
    h('p', { class: 'aide' }, TEXTES.aideVendu), probleme, refus);

  const r = await dialogue({
    titre: TEXTES.modifierVendu,
    classe: 'dialogue-formulaire',
    contenu: formulaire,
    peutFermer: () => !enCours,
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: 'Enregistrer', valeur: true, style: 'principal', avantFermeture: async () => {
        const montant = lireMontant(champ.value);
        if (enCours || montant === null) return false;
        enCours = true; refus.hidden = true; maj();
        try { await enregistrer(montant); return true; } catch (e) {
          refus.textContent = e instanceof Error && e.message ? e.message : TEXTES.erreurGeste;
          refus.hidden = false;
          return false;
        } finally { enCours = false; maj(); }
      } },
    ],
    auMontage: ({ boutons }) => { bouton = boutons[1]; bouton.dataset.action = 'enregistrer-vendu'; maj(); },
  });
  return r === true;
}
