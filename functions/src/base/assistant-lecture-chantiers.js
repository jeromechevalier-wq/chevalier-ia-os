// « /assistant », PR 4 (26/12/2026) : les lectures des chantiers (A42, A43) et des bons de livraison d'une facture (A18). Lecture seule : tout passe par la
// `transaction` « lecture seule » et le `lecteur` de assistant-lecture.js (liste de vues fermée, colonnes nommées). Les chiffres du budget sont ceux de la base
// (v_td_chantiers), les calculs de la fiche ceux de l'écran (functions/partage/achats-fiche-logique.js, copié par scripts/preparer-fonctions.js).
import { facturesReliees, depensesParMois, resteSiAccepte, motNiveau, STATUT_A_VALIDER } from '../../partage/achats-fiche-logique.js';
import { correspondSaisie } from '../../partage/recherche-texte.js';
import { ErreurAssistant } from '../mcp/assistant/erreurs.js';

export const MESSAGE_PAS_INSTALLE = 'Ce n’est pas encore installé dans cet espace.';
export const MESSAGE_CHANTIER_INTROUVABLE = 'Chantier introuvable.';
const LIMITE = 1000;

const COLONNES_TD = ['chantier_id', 'chantier', 'client', 'statut', 'statut_fr', 'archive', 'budget_ht', 'budget_renseigne', 'accepte_ht', 'en_attente_ht', 'reste_ht', 'pct_budget_consomme', 'niveau'];
const COLONNES_STATUTS = ['chantier_id', 'statut', 'statut_fr'];
const COLONNES_CHANTIER = ['id', 'nom', 'code', 'client', 'statut', 'archive', 'adresse', 'budget_ht', 'date_debut', 'date_fin_prevue', 'date_fin_reelle'];
const COLONNES_FACTURES = ['facture_id', 'numero', 'fournisseur_affiche', 'statut', 'montant_ht', 'date_facture', 'date_ref', 'mois'];
const COLONNES_COMPTE = ['facture_id', 'cites', 'recus', 'raison_texte'];
const COLONNES_RAPPROCHEMENT = ['sens', 'facture_id', 'bon_numero', 'bl_recu_id', 'bon_cite', 'fournisseur_bl', 'date_bon', 'recu_le', 'numero_bl', 'raison_texte', 'alerte_texte', 'autre_facture_numero'];
const COLONNES_ECRITURES = ['bl_recu_id', 'rang', 'texte', 'ligne_reference', 'ligne_designation', 'chantier_propose_id', 'raison'];
const ETATS_BON = Object.freeze({ lie: 'validé', propose: 'retrouvé, à valider', cite_sans_recu: 'pas encore reçu' });

const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function creerLecturesChantiersEtBons({ transaction, lecteur }) {
  const exiger = (lire, vue, colonne) => { if (!lire.aColonne(vue, colonne)) throw new ErreurAssistant(MESSAGE_PAS_INSTALLE, 'pas_installe'); };

  /** Les chiffres d'un chantier tels que l'écran les montre : sans budget saisi, ni budget, ni reste, ni part (vides, jamais 0). */
  function chiffres(x, statut) {
    const aBudget = x.budget_renseigne === true;
    return {
      id: x.chantier_id, nomChantier: x.chantier, clientChantier: x.client ?? null, statut: statut?.statut ?? x.statut, statutEnClair: statut?.statut_fr ?? x.statut_fr ?? null, archive: x.archive === true,
      budgetHt: aBudget ? nombre(x.budget_ht) : null, compteHt: nombre(x.accepte_ht), enAttenteHt: nombre(x.en_attente_ht), resteHt: aBudget ? nombre(x.reste_ht) : null,
      partDuBudgetPct: aBudget ? nombre(x.pct_budget_consomme) : null, niveau: aBudget ? (motNiveau(x.niveau) || null) : 'Budget non renseigné',
    };
  }
  async function lireChiffres(lire, filtres = []) {
    exiger(lire, 'v_td_chantiers', 'chantier_id');
    const td = await lire('v_td_chantiers', { colonnes: COLONNES_TD, filtres, tri: ['chantier', 'chantier_id'] });
    const statuts = lire.aColonne('v_chantiers_statut', 'chantier_id') ? await lire('v_chantiers_statut', { colonnes: COLONNES_STATUTS, filtres, tri: ['chantier_id'] }) : [];
    const parId = new Map(statuts.filter((s) => s.statut).map((s) => [String(s.chantier_id), s]));
    return { lignes: td.map((x) => chiffres(x, parId.get(String(x.chantier_id)))), incomplet: td.length >= LIMITE };
  }

  /** `texte` : partie du nom ou du client, comparée comme la recherche de l'écran. */
  const chantiers = (email, texte = '') => transaction(email, 'lister_chantiers', async (cx, cat) => {
    const r = await lireChiffres(lecteur(cx, cat));
    return texte ? { ...r, lignes: r.lignes.filter((c) => correspondSaisie(texte, [c.nomChantier, c.clientChantier])) } : r;
  });

  const chantier = (email, id, { avecFactures = false } = {}) => transaction(email, 'lire_chantier', async (cx, cat) => {
    const lire = lecteur(cx, cat);
    const parChantier = [['chantier_id', `eq.${id}`]];
    const { lignes: [resume] } = await lireChiffres(lire, parChantier);
    if (!resume) throw new ErreurAssistant(MESSAGE_CHANTIER_INTROUVABLE, 'introuvable');
    const [d] = await lire('chantiers', { colonnes: COLONNES_CHANTIER, filtres: [['id', `eq.${id}`]], tri: ['id'] });
    const rendu = {
      chantier: {
        ...resume, codeChantier: d?.code ?? null, adresseDuChantier: d?.adresse ?? null,
        dateDebut: d?.date_debut ?? null, dateFinPrevue: d?.date_fin_prevue ?? null, dateFinReelle: d?.date_fin_reelle ?? null,
      },
      resteSiAttenteCompteeHt: resteSiAccepte({ budget_renseigne: resume.budgetHt !== null, reste_ht: resume.resteHt, en_attente_ht: resume.enAttenteHt }),
    };
    if (!avecFactures) return rendu;
    // La vue des parts d'abord (la part d'une facture partagée), sinon la vue des factures : le même repli que l'écran.
    const parts = lire.aColonne('v_td_factures_chantiers', 'facture_id');
    const vue = parts ? 'v_td_factures_chantiers' : 'v_td_factures';
    exiger(lire, vue, 'facture_id');
    const lues = await lire(vue, {
      colonnes: parts ? [...COLONNES_FACTURES, 'montant_facture_ht'] : COLONNES_FACTURES,
      filtres: [...parChantier, ['statut', 'in.(a_valider,acceptee)']], tri: ['date_ref.desc', 'facture_id'],
    });
    const reliees = facturesReliees(parts ? lues : lues.map((l) => ({ ...l, montant_facture_ht: l.montant_ht })));
    const incomplet = lues.length >= LIMITE;
    return {
      ...rendu,
      factures: reliees.slice(0, 100).map((f) => ({
        id: f.id, numero: f.numero || null, fournisseur: f.fournisseur, etat: f.statut === STATUT_A_VALIDER ? 'à valider' : 'comptée',
        montantHt: f.montant, montantFactureHt: f.total, date: f.date || null,
      })),
      nombreDeFactures: incomplet ? null : reliees.length,
      // Jamais une somme sur une lecture coupée.
      depensesParMois: incomplet ? null : depensesParMois(reliees).map((m) => ({ mois: m.mois, totalHt: m.total })),
      facturesIncomplet: incomplet || reliees.length > 100,
    };
  });

  /** Les bons de livraison d'UNE facture : toujours filtrés par elle. `avecChantiers` : nommer le chantier proposé par ce qui est écrit à la main. */
  const bons = (email, factureId, { avecChantiers = false } = {}) => transaction(email, 'lister_bons_livraison', async (cx, cat) => {
    const lire = lecteur(cx, cat);
    exiger(lire, 'v_bl_facture', 'facture_id');
    exiger(lire, 'v_bl_rapprochement', 'facture_id');
    const filtres = [['facture_id', `eq.${factureId}`]];
    const [compte] = await lire('v_bl_facture', { colonnes: COLONNES_COMPTE, filtres, tri: ['facture_id'] });
    const rangees = await lire('v_bl_rapprochement', { colonnes: COLONNES_RAPPROCHEMENT, filtres, tri: ['bon_numero'] });
    const ids = [...new Set(rangees.map((r) => r.bl_recu_id).filter(Boolean))].slice(0, 100);
    const parBl = `in.(${ids.join(',')})`;
    const types = ids.length && lire.aColonne('v_bl_types', 'bl_recu_id') ? await lire('v_bl_types', { colonnes: ['bl_recu_id', 'type_bon'], filtres: [['bl_recu_id', parBl]], tri: ['bl_recu_id'] }) : [];
    const ecritures = ids.length && lire.aColonne('v_bl_ecritures_main', 'bl_recu_id')
      ? await lire('v_bl_ecritures_main', { colonnes: COLONNES_ECRITURES, filtres: [['bl_recu_id', parBl]], tri: ['bl_recu_id', 'rang'] }) : [];
    const proposes = avecChantiers ? [...new Set(ecritures.map((e) => e.chantier_propose_id).filter(Boolean))] : [];
    const noms = new Map(proposes.length ? (await lire('chantiers', { colonnes: ['id', 'nom'], filtres: [['id', `in.(${proposes.join(',')})`]], tri: ['id'] })).map((c) => [String(c.id), c.nom]) : []);
    const typeDe = new Map(types.map((t) => [String(t.bl_recu_id), t.type_bon]));
    return {
      compte: compte ? { cites: nombre(compte.cites), recus: nombre(compte.recus), raisonTexte: compte.raison_texte ?? null } : null,
      bons: rangees.map((r) => ({
        numeroBon: r.bon_numero, etat: ETATS_BON[r.sens] ?? null, citeSurLaFacture: r.bon_cite !== false,
        typeBon: typeDe.get(String(r.bl_recu_id)) ?? null, numero: r.numero_bl ?? null, fournisseur: r.fournisseur_bl ?? null, dateDuBon: r.date_bon ?? null, recuLe: r.recu_le ?? null,
        raisonTexte: r.raison_texte ?? null, alerteTexte: r.alerte_texte ?? null, autreNumero: r.autre_facture_numero ?? null,
        ecrituresAMain: ecritures.filter((e) => e.bl_recu_id === r.bl_recu_id).map((e) => ({
          texteManuscrit: e.texte, ligneReference: e.ligne_reference ?? null, ligneDesignation: e.ligne_designation ?? null,
          chantier: noms.get(String(e.chantier_propose_id)) ?? null, raison: e.raison ?? null,
        })),
      })),
      incomplet: rangees.length >= LIMITE || new Set(rangees.map((r) => r.bl_recu_id).filter(Boolean)).size > ids.length,
    };
  });

  return Object.freeze({ chantiers, chantier, bons });
}
