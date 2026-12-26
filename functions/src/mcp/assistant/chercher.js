// « Chercher » sur « /assistant » : la recherche des Achats, seulement les types dont le module est visible. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { saisieValable } from './noms.js';

const MODULE_DU_TYPE = Object.freeze({ fournisseurs: 'achatsfournisseurs', factures: 'achatsfactures', chantiers: 'achatschantiers', articles: 'achatsarticles' });
export const PAR_TYPE = 8;

export const chercher = {
  nom: 'chercher',
  module: Object.values(MODULE_DU_TYPE),
  parametres: { texte: z.string().min(2).max(80).describe('Nom, numéro ou code cherché.') },
  description: [
    'Fait : cherche un nom, un numéro ou un code dans les Achats seulement.',
    'Rend : pour les fournisseurs, factures, chantiers et articles allumés : le nombre trouvé et les 8 premiers.',
    'Avant : rien ; majuscules, accents et points sont ignorés.',
    'Confirmation : aucune.',
    'Après : lire_facture_achat ou une liste avec le nom trouvé.',
    'Ne fait pas : ne cherche pas dans les autres parties de l’application.',
  ].join('\n'),
  async executer({ args, email, lire, modules }) {
    const r = await lire.chercher(email, saisieValable(args.texte));
    const donnees = {};
    const alertes = [];
    for (const [type, module] of Object.entries(MODULE_DU_TYPE)) {
      if (!modules.includes(module)) continue;
      let resultats = r[type].resultats.slice(0, PAR_TYPE);
      // Le nom d'un article vient d'un document : sous « designation », il est rendu avec les textes lus.
      if (type === 'articles') resultats = resultats.map(({ nom, ...reste }) => ({ ...reste, designation: nom }));
      donnees[type] = { total: r[type].total, resultats };
      if (r.erreurs.includes(type)) alertes.push(`La recherche des ${type} n’a pas abouti.`);
      if (r.partiels.includes(type)) alertes.push(`Liste des ${type} trop longue : recherche incomplète.`);
    }
    const total = Object.values(donnees).reduce((s, d) => s + d.total, 0);
    return { resume: `${total} résultat(s).`, donnees, alertes };
  },
};
