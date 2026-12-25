// MCP1-B (19/12/2026) : la déclaration de la liste « factures d'achat » pour le module commun parametres-liste.js. Fichier sans import de base/, partage/ ni coeur/
// (mcp/ est copié chez les clients) : les constantes de l'écran sont RECOPIÉES et un test (tests/mcp-achats-liste-pilotable.test.js, B17) vérifie qu'elles sont égales.
import { creerParametresListe, refuser } from './parametres-liste.js';

/** Les tris de l'écran des Factures (CRITERES_TRI de js/modules/achatsfactures/logique.js, sauf « controles » : le MCP ne calcule rien) et le sens pris quand on choisit la colonne. */
export const TRIS_FACTURES_OUTIL = Object.freeze(['date', 'fournisseur', 'montant', 'numero', 'chantier', 'statut', 'decision']);
export const SENS_NATUREL_FACTURES = Object.freeze({ date: 'desc', fournisseur: 'asc', montant: 'desc', numero: 'asc', chantier: 'asc', statut: 'asc', decision: 'desc' });
export const STATUTS_FACTURES_OUTIL = Object.freeze(['a_valider', 'acceptee', 'refusee']);
/** Les mots compris en plus pour le filtre (« comptée » est le mot affiché ; la base garde acceptee). À part : la liste ci-dessus doit rester celle de l'écran. */
export const ALIAS_STATUT_FACTURES = Object.freeze({ comptee: 'acceptee' });
const STATUTS_ANNONCES = ['a_valider', 'comptee', 'acceptee', 'refusee'];
/** Les champs de la réponse d'aujourd'hui (jamais l'analyse brute du PDF, le chemin du fichier ni les alertes figées). */
export const CHAMPS_FACTURES = Object.freeze(['id', 'fournisseur', 'numero', 'dateFacture', 'montantHt', 'montantTtc', 'statut', 'etatAffiche', 'etatExplication', 'typeDocument', 'chantier',
  'lecture', 'creeLe', 'dateDecision', 'decidePar', 'test', 'corrigee', 'motifType', 'originalId', 'originalNumero', 'saisieALaMain', 'aReclamer']);
export const EXEMPLE_FACTURES = '{ "date_du": "2026-11-01", "date_au": "2026-11-30", "montant_min": 500, "tri": "montant", "sens": "desc" }';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PARAMETRES_FACTURES = creerParametresListe({
  tris: TRIS_FACTURES_OUTIL, sensNaturel: SENS_NATUREL_FACTURES,
  champDate: 'Date de la facture', champMontant: 'Montant TTC (un avoir est négatif)',
  champsAutorises: CHAMPS_FACTURES, champsParDefaut: CHAMPS_FACTURES, limiteDefaut: 50, limiteMax: 100, exemple: EXEMPLE_FACTURES,
  specifiques: ['statut', 'fournisseur', 'chantierId', 'sans_chantier'],
  controlesSpecifiques(a, r) {
    const statut = a.statut === 'comptee' ? ALIAS_STATUT_FACTURES.comptee : a.statut;
    if ('statut' in a && !STATUTS_FACTURES_OUTIL.includes(statut)) refuser('statut', a.statut, STATUTS_ANNONCES, '{ "statut": "a_valider" }');
    if ('fournisseur' in a && (typeof a.fournisseur !== 'string' || a.fournisseur.length < 1 || a.fournisseur.length > 80)) refuser('fournisseur', a.fournisseur, 'un texte de 2 à 80 caractères (contenu dans le nom)', '{ "fournisseur": "bois" }');
    if ('chantierId' in a && (typeof a.chantierId !== 'string' || !UUID.test(a.chantierId))) refuser('chantierId', a.chantierId, 'un identifiant (uuid) donné par lister_chantiers_achat', '{ "chantierId": "00000000-0000-4000-8000-000000000101" }');
    if ('sans_chantier' in a) {
      if (typeof a.sans_chantier !== 'boolean') refuser('sans_chantier', a.sans_chantier, ['true', 'false'], '{ "sans_chantier": true }');
      if (a.sans_chantier === true && 'chantierId' in a) refuser('sans_chantier', a.sans_chantier, 'à ne pas mélanger avec chantierId (un chantier précis OU aucun chantier)', '{ "sans_chantier": true }');
    }
    r.statut = statut ?? null; r.fournisseur = a.fournisseur ?? null; r.chantierId = a.chantierId ?? null; r.sansChantier = a.sans_chantier === true;
  },
});
