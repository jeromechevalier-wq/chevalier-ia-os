// Recherche globale (barre du haut) du module Devis : un résultat ouvre l'éditeur du brouillon (devis/editeur/<id>) ou la visualisation d'un devis finalisé (devis/voir/<id>).
// Rôle distinct du champ de la liste des devis : la barre du haut OUVRE un résultat, le champ de la liste FILTRE la liste.
import * as CRM from '../crm/donnees.js';
import * as D from './donnees.js';
import { rechercherSuggestions, estTest, libelleAvecTest } from '../crm/logique.js';

/** Client (organisation, sinon personne) et affaire d'un devis, lus dans le CRM. */
function nomsDuDevis(d) {
  const aff = d.affaireId ? CRM.affaire(d.affaireId) : null;
  const org = (d.organisationId && CRM.organisation(d.organisationId)) || (aff?.organisationId && CRM.organisation(aff.organisationId)) || null;
  const pers = (d.personneId && CRM.personne(d.personneId)) || (aff?.personneId && CRM.personne(aff.personneId)) || null;
  return { client: org?.nom || pers?.nom || '', affaire: aff?.titre || '' };
}

/** { groupes: [{ titre: 'Devis', resultats }] } : numéro, nom du client et affaire (2 lettres au moins). Ni devis archivés, ni anciennes versions remplacées. */
export function rechercherDevis(saisie, { tout = false } = {}) {
  const elements = D.etat.devis.filter((d) => d.archive !== true && d.statut !== 'remplace').map((d) => {
    const n = nomsDuDevis(d);
    return { id: d.id, libelle: libelleAvecTest(d.numero || String(d.nom ?? '').trim() || 'Brouillon', d.test), sousTitre: [d.numero ? String(d.nom ?? '').trim() : '', n.client, n.affaire].filter(Boolean).join(' · '), extra: [d.nom, n.client, n.affaire].filter(Boolean).concat(estTest(d) ? ['test'] : []), chemin: d.statut === 'brouillon' ? `devis/editeur/${d.id}` : `devis/voir/${d.id}` };
  });
  const resultats = rechercherSuggestions(saisie, elements, tout ? { max: Infinity } : {}).resultats;
  return { groupes: resultats.length || tout ? [{ titre: 'Devis', resultats }] : [] };
}
