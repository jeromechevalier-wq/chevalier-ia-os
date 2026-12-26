// « + Nouveau › Article » de Devis (25/12/2026) : la fenêtre « Ajouter un article » du catalogue, ouverte là où l'on est.
import { toast } from '../../os/ui.js';
import { attendreQue } from '../../os/deploiement.js';
import { direAjout } from '../../os/apres-creation.js';
import * as D from './donnees.js';
import { ouvrirCreationArticle } from './bordereau.js';

let ouverte = false; // jamais deux fenêtres à la fois
export async function creerArticleDepuisLeMenu() {
  if (ouverte) return;
  ouverte = true;
  try {
    // Les familles et les réglages d'abord : la fenêtre les lit à l'ouverture.
    if (!await attendreQue(() => D.estPret(), D.surChangement)) { toast('Le catalogue n’est pas encore lu. Réessaie dans un instant.', { type: 'erreur' }); return; }
    if (await ouvrirCreationArticle()) direAjout('Article ajouté', 'devis/bordereau');
  } finally { ouverte = false; }
}
