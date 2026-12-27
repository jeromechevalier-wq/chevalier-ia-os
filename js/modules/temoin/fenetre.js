// Module témoin : la fenêtre « Ajouter une fiche témoin ». La fenêtre commune qui écrit (`fenetreAction`) : elle reste OUVERTE si le serveur refuse (sa phrase est dite, la saisie
// gardée) et ne se ferme que si l'écriture a réussi. Toute écriture passe par donnees.js.
import { h } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { dateFr } from '../../os/formats-communs.js';
import { donnees } from './donnees.js';
import { NOM_MAX, validerSaisie, saisieRemplie } from './logique.js';

/** Un champ étiqueté. */
function champ(cle, libelle, entree) {
  return { entree, element: h('label', { class: 'bloc-champ', dataset: { champ: cle } }, h('span', { class: 'etiquette' }, libelle), entree) };
}

/** Le jour d'aujourd'hui, heure de Paris (AAAA-MM-JJ). */
const aujourdhui = (maintenant = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(maintenant);

/** Ouvre la fenêtre. Rend l'identifiant de la fiche créée, ou null si la fenêtre est fermée sans enregistrer. */
export async function fenetreFicheTemoin() {
  const champs = {
    nom: champ('nom', 'Nom', h('input', { type: 'text', class: 'champ', maxlength: String(NOM_MAX), autocomplete: 'off', placeholder: 'Exemple : Fiche d’essai', dataset: { cle: 'nom' } })),
    jour: champ('jour', 'Date', h('input', { type: 'text', class: 'champ', inputmode: 'numeric', placeholder: 'jj/mm/aaaa', autocomplete: 'off', value: dateFr(aujourdhui()), dataset: { cle: 'jour' } })),
    montant: champ('montant', 'Montant (€)', h('input', { type: 'text', class: 'champ', inputmode: 'decimal', placeholder: 'Exemple : 150,50', autocomplete: 'off', dataset: { cle: 'montant' } })),
  };
  const saisie = () => Object.fromEntries(Object.entries(champs).map(([cle, c]) => [cle, c.entree.value]));

  const r = await fenetreAction({
    titre: 'Ajouter une fiche témoin',
    libelle: 'Enregistrer',
    pret: () => saisieRemplie(saisie()),
    contenu: (majBouton) => {
      for (const c of Object.values(champs)) c.entree.addEventListener('input', majBouton);
      return h('div', { class: 'pile' }, champs.nom.element, champs.jour.element, champs.montant.element);
    },
    apres: () => champs.nom.entree.focus(),
    executer: async () => {
      // Une saisie refusée par l'écran ou par le serveur : la fenêtre reste ouverte et dit la phrase ; le champ en cause reprend le focus.
      const v = validerSaisie(saisie());
      if (!v.ok) { champs[v.champ].entree.focus(); throw new Error(v.texte); }
      return donnees.ajouter(v.champs);
    },
  });
  return r?.ok ? r.resultat : null;
}
