// Le tableau de bord des achats (A1) et les dépenses (A2) sur « /assistant » : lecture seule, les chiffres de l'écran. N'importe que les fichiers de ce dossier et zod.
import { z } from 'zod';
import { ErreurAssistant } from './erreurs.js';
import { bornes, PERIODES } from './periodes.js';
import { designer, reponseSous } from './noms.js';
import { jourAParis } from './qui-suis-je.js';

export const REGROUPEMENTS = Object.freeze(['fournisseur', 'mois', 'categorie', 'chantier']);
// Par mois : les mêmes modules que la case « Achats » du tableau de bord.
const MODULES_DU_REGROUPEMENT = Object.freeze({ fournisseur: ['achatsfournisseurs'], mois: ['tableauachats', 'achatsfactures'], categorie: ['tableauachats'], chantier: ['achatschantiers'] });
const RAISONS_COUT = Object.freeze({ absente: 'Pas encore installé dans cet espace.', panne: 'Non lu pour l’instant.', trop: 'Trop long à lire : à voir à l’écran.', sans_carnet: 'Pas encore de calcul.' });
const DIX = 10;

// Les noms venus des factures sortent sous « fournisseur » : ils sont rendus avec les textes lus.
const parNom = (liste) => liste.slice(0, DIX).map(({ nom, nb, montant }) => ({ fournisseur: nom, ...(nb === undefined ? {} : { nb }), montantHt: montant }));
const euros = (n) => (n === null ? null : Math.round(n * 100) / 100);

function cases({ aControler, achats, rangees, budgets, hausses }) {
  const taux = (t) => ({ etat: t.etat, partPct: t.pct, mesurees: t.mesurees, restantes: { nb: t.restantes.nb, montantHt: euros(t.restantes.montant) } });
  return {
    ...(aControler ? { a_controler: { nb: aControler.nb, sur: aControler.sur, montantHt: euros(aControler.montant), plusAncienneJours: aControler.plusAncienneJours, parFournisseur: parNom(aControler.parFournisseur) } } : {}),
    ...(achats ? {
      achats: {
        mois: achats.mois.slice(0, 7), arreteAu: achats.arreteAu, totalHt: euros(achats.total), dontAControlerHt: euros(achats.aControler), nbFactures: achats.nb,
        memeMoisAnPasseHt: euros(achats.anPasse), variationPct: achats.variation, cumulHt: euros(achats.cumul.total), cumulAnPasseHt: euros(achats.cumul.avant), parFournisseur: parNom(achats.parFournisseur),
      },
    } : {}),
    ...(rangees ? { rangees: { mois: rangees.mois.slice(0, 7), nbFactures: rangees.nbFactures, chantiers: taux(rangees.chantier), bonsDeLivraison: taux(rangees.bons) } } : {}),
    ...(budgets ? {
      budgets: {
        chantiers: budgets.lignes.slice(0, 20).map((l) => ({ id: l.id, nomChantier: l.nom, budgetHt: l.budget, depenseHt: euros(l.depense), attenteHt: euros(l.attente), partPct: l.pct })),
        total: budgets.lignes.length, nbA90PctOuPlus: budgets.nbPlus90, nbSansBudget: budgets.nbSansBudget,
        sansChantier: budgets.sansChantier ? { nb: budgets.sansChantier.nb, montantHt: euros(budgets.sansChantier.montant) } : null,
      },
    } : {}),
    hausses: {
      aDecider: hausses.aDecider, depuis: hausses.depart, coutHt: euros(hausses.total), cetteAnneeHt: euros(hausses.cetteAnnee), ...(hausses.total === null ? { raisonCout: RAISONS_COUT[hausses.raison] ?? RAISONS_COUT.panne } : {}),
      negociations: hausses.negociations, parFournisseur: parNom(hausses.parFournisseur),
    },
  };
}

export const tableau_de_bord_achats = {
  nom: 'tableau_de_bord_achats',
  module: 'tableauachats',
  parametres: {},
  description: [
    'Fait : donne le point des achats, comme l’écran « Tableau de bord ».',
    'Rend : à contrôler, achats HT du dernier mois complet et de l’année, factures rangées, budgets des chantiers, hausses de prix et négociations (selon les modules allumés).',
    'Avant : rien.',
    'Confirmation : aucune.',
    'Après : lister_factures_achat, hausses_prix ou lire_chantier pour le détail.',
    'Ne fait pas : pas de choix de période, pas la ligne « comptes » (à l’écran) ; aucune modification.',
  ].join('\n'),
  async executer({ email, lire, maintenant, modules }) {
    const r = await lire.tableau(email, { jour: jourAParis(maintenant), factures: modules.includes('achatsfactures'), chantiers: modules.includes('achatschantiers') });
    const donnees = cases(r);
    const alertes = donnees.budgets?.nbA90PctOuPlus ? [`${donnees.budgets.nbA90PctOuPlus} chantier(s) à 90 % du budget d’achats ou plus.`] : [];
    return { resume: donnees.a_controler ? `${donnees.a_controler.nb} facture(s) à contrôler.` : 'Voici le point des achats.', donnees, alertes, suite: ['lister_factures_achat', 'hausses_prix', 'lire_chantier'] };
  },
};

export const depenses_achats = {
  nom: 'depenses_achats',
  module: ['tableauachats', 'achatsfournisseurs', 'achatschantiers'],
  parametres: {
    regrouper_par: z.enum(REGROUPEMENTS).optional().describe('fournisseur (défaut), mois (12 derniers mois complets), categorie (un mois) ou chantier (depuis son début).'),
    periode: z.string().max(20).optional().describe(`Par fournisseur : ${PERIODES.join(', ')} ou AAAA-MM (défaut cette_annee). Par catégorie : mois_dernier ou AAAA-MM.`),
    date_du: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Par fournisseur : à partir de ce jour (AAAA-MM-JJ).'),
    date_au: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('Par fournisseur : jusqu’à ce jour (AAAA-MM-JJ).'),
    fournisseur: z.string().min(2).max(80).optional().describe('Par fournisseur : un seul, désigné par son nom.'),
  },
  description: [
    'Fait : additionne les dépenses d’achat, comme les écrans.',
    'Rend : totaux HT par fournisseur sur une période, par mois, par catégorie pour un mois, ou par chantier depuis son début (compté, en attente, budget).',
    'Avant : rien ; un fournisseur se donne par son nom.',
    'Confirmation : aucune.',
    'Après : lire_fournisseur ou lire_chantier pour une fiche.',
    'Ne fait pas : par chantier, pas de choix de période (lire_chantier donne les mois) ; aucune modification.',
  ].join('\n'),
  async executer({ args, email, lire, maintenant, modules }) {
    const { regrouper_par: par = 'fournisseur', periode, date_du: du, date_au: au, fournisseur } = args;
    const allumes = new Set(modules);
    if (!MODULES_DU_REGROUPEMENT[par].every((m) => allumes.has(m))) throw new ErreurAssistant('Ce regroupement n’est pas allumé pour toi dans cet espace.', 'module');
    if (par !== 'fournisseur' && (du || au || fournisseur || ((par === 'mois' || par === 'chantier') && periode))) throw new ErreurAssistant('Ces réglages ne valent que pour le regroupement par fournisseur.', 'parametre');
    const jour = jourAParis(maintenant);
    // Les chiffres de la liste des Chantiers : depuis le début de chaque chantier, les archivés à part (comme l'écran), aucune somme refaite.
    if (par === 'chantier') {
      const { lignes, incomplet } = await lire.chantiers(email);
      const actifs = lignes.filter((c) => !c.archive).sort((x, y) => (y.compteHt ?? -Infinity) - (x.compteHt ?? -Infinity));
      const coupe = incomplet || actifs.length > 100;
      return {
        resume: 'Achats HT par chantier, depuis le début de chacun.',
        donnees: { groupes: actifs.slice(0, 100), incomplet: coupe },
        alertes: ['Chantiers non archivés seulement ; la période ne s’applique pas.', ...(coupe ? ['Liste coupée : voir lister_chantiers.'] : [])],
        suite: ['lire_chantier', ...(coupe ? ['lister_chantiers'] : [])],
      };
    }
    if (par === 'categorie') {
      const mois = periode === 'mois_dernier' ? bornes(periode, jour).du.slice(0, 7) : periode;
      if (mois && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) throw new ErreurAssistant('Par catégorie, la période est un mois : AAAA-MM ou mois_dernier.', 'periode');
      const { message, avertissement, phrases = [], ...donnees } = await lire.depensesCategories(email, { mois, maintenant });
      return { resume: message ?? 'Achats HT par catégorie.', donnees, alertes: phrases };
    }
    if (par === 'mois') {
      const r = await lire.depensesMois(email, { jour });
      return {
        resume: 'Achats HT des 12 derniers mois complets.',
        donnees: {
          arreteAu: r.arreteAu, mois: r.serie.map((m) => ({ mois: m.mois.slice(0, 7), totalHt: euros(m.total), dontAControlerHt: euros(m.aControler), memeMoisAnPasseHt: euros(m.avant) })),
          cumulHt: euros(r.cumul.total), cumulAnPasseHt: euros(r.cumul.avant),
        },
        alertes: ['Toutes les factures sauf les rejetées, comme le tableau de bord.'],
      };
    }
    if (periode && (du || au)) throw new ErreurAssistant('Donne « periode » ou date_du et date_au, pas les deux.', 'periode');
    const b = du || au ? { du: du ?? null, au: au ?? null } : bornes(periode ?? 'cette_annee', jour);
    let choisi = null;
    if (fournisseur) {
      const f = await designer(lire, email, 'fournisseurs', fournisseur, modules);
      if (f.reponse) return reponseSous(f.reponse, 'nomFournisseur');
      choisi = f.trouve;
    }
    const r = await lire.depensesFournisseurs(email, { maintenant, criteres: { periodeDe: b.du ?? '', periodeA: b.au ?? '' } });
    const groupes = r.groupes.filter((g) => (choisi ? String(g.id) === String(choisi.id) : g.totalHt !== 0)).sort((x, y) => (y.totalHt ?? -Infinity) - (x.totalHt ?? -Infinity));
    const total = groupes.some((g) => g.totalHt === null) ? null : groupes.reduce((s, g) => s + Math.round(g.totalHt * 100), 0) / 100;
    return {
      resume: `${groupes.length} fournisseur(s), du ${b.du ?? 'début'} au ${b.au ?? 'dernier jour'}.`,
      donnees: { periode: b, groupes: groupes.slice(0, 100).map(({ nom, ...g }) => ({ ...g, nomFournisseur: nom })), totalHt: total, incomplet: groupes.length > 100 },
      alertes: [
        'Factures comptées seulement, avoirs déduits ; celles sans fiche fournisseur ne sont pas comptées.',
        ...(total === null ? ['Un montant manque sur une facture : total non calculable.'] : []),
        ...(r.nonComptees ? [`${r.nonComptees} facture(s) sans date lisible ou datées après la période ne sont pas comptées.`] : []),
      ],
      suite: ['lire_fournisseur'],
    };
  },
};
