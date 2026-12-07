// Module Achats « Tableau de bord 2 » (négociation des hausses, PR B1, 01/12/2026) : la LOGIQUE PURE de la fenêtre « Résultat de la négociation » (contrôles avant l'envoi,
// corps envoyé à la porte, ligne des prix d'avant). Aucun réseau, aucun écran : testée par node (tests/tableauachats-negociations.test.js). L'écriture est dans fenetre-resultat.js.
import { formater } from '../achatscommun/formats-prix.js';
import { jjmm, prixEnvoye, memePrix } from './hausses-logique.js';
import { libelleMoyenCourt } from './negociations-logique.js';
import { libelleUniteAchat } from '../achatscommun/unite-achat.js';

export const TEXTE_PAS_UNE_BAISSE = 'Ce n’est pas une baisse : choisis « Refusé ».';
export const TEXTE_DATE_PASSEE = 'La date de fin est déjà passée.';
export const TEXTE_PRIX_MANQUANT = 'Écris le prix obtenu.';
export const TEXTE_RESULTAT_MANQUANT = 'Choisis le résultat de la négociation.';
// Partie 2 (02/12/2026) : la phrase entière est revenue (Factures signale une facture plus chère que le prix négocié : bandeau rouge). Montré seulement avec « J'ai obtenu un prix ».
export const TEXTE_PRINCIPE = 'Le prix obtenu devient le prix négocié. Si une facture arrive plus chère, Factures te le signale.';
/** Sous « Date de fin (facultatif) » : depuis la règle unique du 02/12/2026, la date de fin est une information affichée, elle ne déclenche plus rien. */
export const TEXTE_DATE_FIN_INFORMATION = 'Pour mémoire seulement : après cette date, le prix de référence ne change pas tout seul et les alertes continuent.';

const nombreSaisi = (v) => { const s = String(v ?? '').trim().replace(/[\s  ]/g, '').replace(',', '.'); if (s === '') return null; const n = Number(s); return Number.isFinite(n) ? n : null; };

/**
 * Les contrôles AVANT l'envoi (les mêmes que la base, qui reste seule juge) : rend le texte de l'erreur, ou null si tout va bien.
 * `prixDecision` : le prix de la décision (celui à battre) ; `aujourdhui` : le jour de Paris (AAAA-MM-JJ).
 */
export function erreurResultat({ resultat, prix, dateFin, prixDecision, aujourdhui }) {
  if (resultat !== 'obtenu' && resultat !== 'refuse') return TEXTE_RESULTAT_MANQUANT;
  if (resultat === 'refuse') return null;
  const n = nombreSaisi(prix);
  if (n === null) return TEXTE_PRIX_MANQUANT;
  if (n <= 0 || (Number.isFinite(prixDecision) && (n > prixDecision || memePrix(n, prixDecision)))) return TEXTE_PAS_UNE_BAISSE;
  if (dateFin && dateFin < aujourdhui) return TEXTE_DATE_PASSEE;
  return null;
}

/** Le corps envoyé à la porte (jamais d'identité). Refusé : ni prix ni date de fin. Note vide : rien. */
export function corpsResultat({ decisionId, resultat, prix, dateFin, note }) {
  const corps = { decision_id: decisionId, resultat };
  if (resultat === 'obtenu') { corps.prix_obtenu = prixEnvoye(nombreSaisi(prix)); if (dateFin) corps.date_fin = dateFin; }
  const n = String(note ?? '').trim();
  if (n) corps.note = n;
  return corps;
}

/** La ligne « Dernier prix : 105,00 € le 18/11 · prix moyen sur 12 mois : 101,00 € / palette » (une donnée manquante est dite). */
export function lignePrixAvant(ligne) {
  const unite = libelleUniteAchat(ligne.unite_prix) ? ` / ${libelleUniteAchat(ligne.unite_prix)}` : '';
  const dernier = ligne.prix_avant !== null && ligne.prix_avant !== undefined ? `Dernier prix : ${formater(ligne.prix_avant, 'prix')}${ligne.date_avant ? ` le ${jjmm(ligne.date_avant)}` : ''}${unite}` : 'Dernier prix : inconnu';
  const moyen = ligne.prix_moyen_avant !== null && ligne.prix_moyen_avant !== undefined ? `${libelleMoyenCourt(ligne.mois_couverts_avant)} : ${formater(ligne.prix_moyen_avant, 'prix')}${unite}` : 'prix moyen inconnu';
  return `${dernier} · ${moyen}`;
}

