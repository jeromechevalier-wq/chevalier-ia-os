// Moteur de règles « étoile IA » (A10, 22/12/2026) : les SEULS appels de l'écran aux portes du moteur, déjà écrites et testées côté serveur (aucune règle recopiée ici) :
//  - `regles_lire` et `regles_regler` (functions/src/base/regles-ia.js, PR R0) : le réglage d'une case pour un fournisseur ; passer en « automatique » se fait à l'écran
//    seulement, une personne (la porte refuse un assistant et n8n) ;
//  - `regles_cases_fiabilite` (functions/src/base/regles-ia-cases.js, PR R1) : « N suggestions validées sur les M dernières », jamais recalculé dans le navigateur ;
//  - `regles_exporter` (A10) : les trois tables du moteur pour la Sauvegarde des achats (écran seulement).
// `actions` est facultatif : sans lui, la couche des actions est chargée à la demande (os/acces-base.js), comme les gestes de négociation de la fiche fournisseur.
// Une base Supabase (ancienne base de l'espace du titulaire) n'a pas ces portes : « non installé », jamais une erreur.

export const MODULE_ACHATS = 'achatsfactures';
export const CIBLE_FOURNISSEUR = 'fournisseur';
/** Les codes qui veulent dire « pas de réglage dans cette base » (porte absente, Supabase, migration pas jouée). */
const CODES_ABSENT = Object.freeze(['non_installe', 'non_disponible', 'porte_non_branchee', 'module_non_declare', 'action_inconnue', 'pas_installe']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const valeur = (x) => (typeof x === 'function' ? x() : x);
const codeDe = (e) => e?.codeServeur ?? e?.code ?? null;
export const estAbsent = (e) => CODES_ABSENT.includes(codeDe(e));
export const fournisseurValide = (id) => typeof id === 'string' && UUID.test(id);

/** @param {{ actions?: object | (() => object) }} [dep] */
export function creerDonneesRegles({ actions } = {}) {
  async function porte(nom, corps) {
    let a = valeur(actions);
    if (!a) { const m = await import('../../os/acces-base.js'); await m.connexionPrete(); a = m.actionsBase(); }
    return a.appelerActionMetier(nom, corps);
  }

  /**
   * Le réglage d'UNE case pour un fournisseur. Rend { etat: 'ok', mode, parDefaut } ; { etat: 'non_installe' } (base sans la table, Supabase) ; { etat: 'sans_fournisseur' }
   * (fournisseur pas reconnu) ; { etat: 'illisible' } (panne : l'écran dit « – ⓘ » et la personne valide elle-même). Ne lève jamais.
   */
  async function lireReglage(fournisseurId, caseCode = 'chantier') {
    if (!fournisseurValide(fournisseurId)) return { etat: 'sans_fournisseur' };
    try {
      const r = await porte('regles_lire', { module: MODULE_ACHATS, cible_type: CIBLE_FOURNISSEUR, cible_cle: fournisseurId });
      if (r?.installe === false) return { etat: 'non_installe' };
      const l = (r?.reglages ?? []).find((x) => x?.case_code === caseCode);
      return { etat: 'ok', mode: l?.mode ?? r?.defaut ?? 'manuel', parDefaut: l ? Boolean(l.par_defaut) : true };
    } catch (e) {
      if (estAbsent(e)) return { etat: 'non_installe' };
      if (codeDe(e) === 'cible_inconnue') return { etat: 'sans_fournisseur' };
      console.warn('Réglage de l’IA illisible', codeDe(e) ?? e?.message);
      return { etat: 'illisible' };
    }
  }

  /** Change le réglage (`modeAttendu` : celui que l'écran montrait ; différent en base = refus « a changé »). Lève une erreur dont le message se montre tel quel. */
  async function regler(fournisseurId, caseCode, mode, modeAttendu) {
    return porte('regles_regler', { module: MODULE_ACHATS, cible_type: CIBLE_FOURNISSEUR, cible_cle: fournisseurId, case_code: caseCode, mode, mode_attendu: modeAttendu });
  }

  /** La fiabilité (porte R1) : { etat: 'ok', validees, jugees, validees_5, jugees_5 } ou { etat: 'illisible' } ; 0 sur 0 sans les tables. Ne lève jamais. */
  async function lireFiabilite(fournisseurId, caseCode = 'chantier') {
    if (!fournisseurValide(fournisseurId)) return { etat: 'illisible' };
    try {
      const r = await porte('regles_cases_fiabilite', { module: MODULE_ACHATS, case_code: caseCode, fournisseur_id: fournisseurId });
      return { etat: 'ok', validees: Number(r?.validees ?? 0), jugees: Number(r?.jugees ?? 0), validees_5: Number(r?.validees_5 ?? 0), jugees_5: Number(r?.jugees_5 ?? 0) };
    } catch (e) {
      if (estAbsent(e)) return { etat: 'ok', validees: 0, jugees: 0, validees_5: 0, jugees_5: 0 };
      console.warn('Fiabilité de l’IA illisible', codeDe(e) ?? e?.message);
      return { etat: 'illisible' };
    }
  }

  /** Les trois tables du moteur (Sauvegarde des achats) : { installe, reglages, propositions, validations, tronque }. Base sans ces portes : installe false, listes vides. Lève sur une panne. */
  async function exporter() {
    try {
      const r = await porte('regles_exporter', {});
      return { installe: r?.installe !== false, reglages: r?.reglages ?? [], propositions: r?.propositions ?? [], validations: r?.validations ?? [], tronque: Boolean(r?.tronque) };
    } catch (e) {
      if (estAbsent(e)) return { installe: false, reglages: [], propositions: [], validations: [], tronque: false };
      throw e;
    }
  }

  return { lireReglage, regler, lireFiabilite, exporter };
}
