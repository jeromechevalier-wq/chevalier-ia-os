// Faux réseau du module Trésorerie (PR 3) pour les essais dans le navigateur : la porte `tresorerie_lire_tableau`, posée par le crochet de test `window.__accesBase` (émulateurs seulement).
// Les réponses sont CALCULÉES ICI, dans Node, par les vraies règles du serveur (functions/src/base/tresorerie-onglets.js) à partir de lignes brutes inventées : l'écran reçoit donc exactement
// ce que le serveur rend. Aucune vraie base, aucune vraie identité. Données inventées (« Société A », 100 / 1 000 €).
import { ecrireDocument } from './outils.js';
import { construireTableau, construireRecherche, VUES } from '../../functions/src/base/tresorerie-onglets.js';
import { construirePrevision } from '../../functions/src/base/tresorerie-prevision.js';
import { centimesEnTexte } from '../../functions/src/base/tresorerie-ecritures.js';
import { enCentimes, complementsDepuis, construireHistoriqueGlobal, etatsDefaire } from '../../functions/src/base/tresorerie-base.js';
import { construireCourriel, enteteRubrique, libelleLigne, montantLigne, phrasesSolde, phraseDelegation } from '../../functions/src/base/tresorerie-courriel-contenu.js';
import { fabriquerClasseurTresorerie, nomFichierExcel, nomFichierSauvegarde, TYPE_XLSX } from '../../functions/src/base/tresorerie-excel.js';

export const AUJOURDHUI = '2026-12-15';
/** T1a : les lignes brutes inventées des cinq lectures de la sauvegarde complète (forme rendue par la base). */
export const SAUVEGARDE = () => ({
  retirees: [{ nom: 'Société A', numero: 'A-9', date_piece: '2026-11-02', montant: '100.00', signe: -1, commentaire_retrait: 'doublon', retrait_auto: false, retiree_le: '2026-12-10' }],
  historique: [{ quand: '2026-12-15 10:30', qui: 'alice@exemple.test', par_ou: 'ecran', action: 'changer_date', societe: 'Société A', numero: 'A-1', avant: { date_saisie: '2027-01-15' }, apres: { date_saisie: '2027-01-20' } }],
  societes: [{ nom: 'Société A', sens: 'fournisseur', famille: 'normal', salaires: false, fournisseur: null, archivee_le: null }],
  repetitions: [{ societe: 'Société A', sens: 'fournisseur', periodicite: 'mois', jour: 15, montant: '100.00', montant_prochain: null, moyen: 'prelevement', avoir: false, prochaine_le: '2027-01-15', arretee_le: null, archivee_le: null }],
  soldes: [{ date_solde: '2026-12-08', montant: '1000.00', qui: 'alice@exemple.test', saisi_le: '2026-12-08 09:00' }],
});
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });

let n = 0;
/** Une ligne brute (forme de la vue, montants en centimes). Par défaut : 100 € à payer le 20/12/2026. */
export const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01',
    montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};

/** Le jeu du dessin : un peu de tout, en décembre 2026 (aujourd'hui = 15/12/2026). */
export const LIGNES = () => [
  ligne({ nom: 'Société A', numero: 'FA-101', date_echeance: '2026-09-30', date_saisie: '2026-09-30', montant_signe: -10000 }),
  ligne({ nom: 'Société B', numero: 'FA-202', date_echeance: '2026-12-20', date_saisie: '2026-12-20', urgent: true, montant_signe: -100000 }),
  ligne({ nom: 'Société C', numero: 'COT-12', famille: 'cotisations', date_echeance: '2026-12-25', date_saisie: '2026-12-25', moyen: 'prelevement' }),
  ligne({ nom: 'Société D', numero: 'TVA-11', famille: 'tva', date_echeance: '2026-12-26', date_saisie: '2026-12-26', moyen: 'prelevement' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-77', montant_signe: 100000, date_echeance: '2026-12-27', date_saisie: '2026-12-27' }),
  ligne({ nom: 'Société F', numero: 'FA-303', delegation: true, date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
  ligne({ nom: 'Société G', numero: 'FA-404', date_echeance: '2026-12-02', date_saisie: '2026-12-02', regle_le: '2026-12-03' }),
  ligne({ nom: 'Société H', numero: null, date_echeance: null, date_saisie: null, montant_signe: null, moyen: null }),
  ligne({ nom: 'Société A', numero: 'FA-505', date_echeance: '2026-09-15', date_saisie: '2026-09-15', regle_le: '2026-12-05', moyen: 'cheque' }),
];

// ————— PR 6 : la Prévision. La réponse est fabriquée par le VRAI code du serveur (construirePrevision) à partir de lignes brutes « comme les vues de la base les rendent » ; les chiffres des vues
// (solde calculé, à payer, à recevoir, cumul par semaine) sont recalculés ICI par un miroir en Node (les vraies vues sont prouvées sur une vraie base par outils/base/tester-tresorerie-prevision.mjs).
const ajouterJours = (jour, n) => { const d = new Date(`${jour}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lundiDe = (jour) => { const d = new Date(`${jour}T00:00:00Z`); return ajouterJours(jour, -((d.getUTCDay() + 6) % 7)); };
const finDuMois = (jour) => { const d = new Date(`${jour.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10); };
const t = (c) => (c === null ? null : centimesEnTexte(c));

/**
 * Les trois lectures brutes d'une prévision. `saisie` : { montant (centimes), date, saisi_jour } ou null. `lignes` : les lignes brutes du tableau (forme de `ligne()`) ; une ligne réglée depuis la saisie est celle dont
 * `regle_le` est APRÈS `saisi_jour`. Chiffres mis en forme comme la base (texte « 123.45 »).
 */
/** Miroir de la formule de la base (migration 084) : le dernier jour où les dépenses qui reviennent sont créées = 1er du mois + 3 mois − 1 jour. */
export function finRepetitions(aujourdhui) {
  const [a, m] = aujourdhui.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + 3, 0)).toISOString().slice(0, 10);
}
export function previsionBrute(lignes, { saisie, aujourdhui = AUJOURDHUI } = {}) {
  const fin = finDuMois(aujourdhui);
  const lundi = lundiDe(aujourdhui);
  const nonRegle = (l) => !l.regle_le && !l.delegation && l.montant_signe !== null;
  const aPayer = (l) => nonRegle(l) && l.montant_signe < 0;
  const aRecevoir = (l) => nonRegle(l) && l.montant_signe > 0;
  const depuis = (l) => saisie && l.regle_le && l.regle_le > saisie.saisi_jour && l.montant_signe !== null;
  const somme = (liste, f = (l) => l.montant_signe) => liste.reduce((x, l) => x + f(l), 0);
  const payeDepuis = saisie ? somme(lignes.filter((l) => depuis(l) && l.montant_signe < 0), (l) => -l.montant_signe) : null;
  const recuDepuis = saisie ? somme(lignes.filter((l) => depuis(l) && l.montant_signe > 0)) : null;
  const aPayerFin = somme(lignes.filter((l) => aPayer(l) && (!l.date_echeance || l.date_echeance <= fin)), (l) => -l.montant_signe);
  const aRecevoirFin = somme(lignes.filter((l) => aRecevoir(l) && l.date_echeance && l.date_echeance <= fin));
  const solde = saisie ? saisie.montant - payeDepuis + recuDepuis : null;
  const resume = {
    solde_saisi: saisie ? t(saisie.montant) : null, date_solde: saisie ? saisie.date : null, saisi_jour: saisie ? saisie.saisi_jour : null, paye_depuis: t(payeDepuis), recu_depuis: t(recuDepuis), solde_calcule: t(solde),
    a_payer_fin_mois: t(aPayerFin), nb_sans_date: lignes.filter((l) => aPayer(l) && !l.date_echeance).length, a_recevoir_fin_mois: t(aRecevoirFin),
    dont_en_retard: t(somme(lignes.filter((l) => aRecevoir(l) && l.date_echeance && l.date_echeance < aujourdhui))), va_rester: saisie ? t(solde - aPayerFin + aRecevoirFin) : null, fin_mois: fin,
    fin_repetitions: finRepetitions(aujourdhui),
  };
  const semaines = [];
  let cumul = solde;
  for (let n = 0; saisie && n < 5; n += 1) {
    const debut = ajouterJours(lundi, n * 7);
    const finS = ajouterJours(debut, 6);
    const dans = (l) => (n === 0 ? l.date_echeance && l.date_echeance <= finS : l.date_echeance && l.date_echeance >= debut && l.date_echeance <= finS);
    const ap = somme(lignes.filter((l) => aPayer(l) && (n === 0 ? !l.date_echeance || l.date_echeance <= finS : dans(l))), (l) => -l.montant_signe);
    const ar = somme(lignes.filter((l) => aRecevoir(l) && dans(l)));
    cumul += ar - ap;
    semaines.push({ rang: n, debut, fin: finS, a_payer: t(ap), a_recevoir: t(ar), solde_fin: t(cumul) });
  }
  const brutes = lignes.filter((l) => l.montant_signe !== null && (nonRegle(l) || depuis(l))).sort((a, b) => (a.date_echeance ?? '').localeCompare(b.date_echeance ?? '') || (a.nom ?? '').localeCompare(b.nom ?? '', 'fr')).map((l) => ({
    echeance_id: l.echeance_id, nom: l.nom, numero: l.numero, montant_signe: t(l.montant_signe), date_echeance: l.date_echeance, est_regle: Boolean(l.regle_le), delegation: l.delegation, urgent: l.urgent, a_confirmer: l.a_confirmer, origine: l.origine, depuis_saisie: Boolean(depuis(l)),
  }));
  return { aujourdhui, resume, semaines, lignes: brutes };
}
/** La réponse de la porte `tresorerie_lire_prevision` pour ces lignes et cette saisie. */
export const previsionDe = (lignes, options = {}) => construirePrevision(previsionBrute(lignes, options), enCentimes);

/** Ce que rend la porte `tresorerie_lire_fenetre` : les sociétés des fiches et les factures (montant positif en centimes, `solde` = déjà payée), classées par nom puis échéance. */
export function fenetreDe(lignes, aujourdhui) {
  const echeances = lignes.map((l) => ({
    echeance_id: l.echeance_id, ligne_id: l.ligne_id, societe_id: l.societe_id === null ? null : (l.nom ? `s-${l.nom}` : null), origine: l.origine, nom: l.nom, sens: l.sens, famille: l.famille, salaires: false, numero: l.numero, date_piece: l.date_piece,
    montant: l.montant_signe === null ? null : Math.abs(l.montant_signe), montant_piece: l.montant_signe === null ? null : lignes.filter((x) => x.ligne_id === l.ligne_id).reduce((somme, x) => somme + Math.abs(x.montant_signe ?? 0), 0), montant_signe: l.montant_signe, avoir: l.avoir, date_lue: l.date_lue,
    date_saisie: l.date_saisie, date_echeance: l.date_echeance, regle_le: l.regle_le, moyen: l.moyen, delegation: l.delegation, delegation_payee_le: l.delegation_payee_le, urgent: l.urgent, a_confirmer: l.a_confirmer,
    rang: l.rang, nb_parts: l.nb_parts, sans_montant: l.montant_signe === null, solde: l.regle_le !== null, note: l.note ?? null,
    // D2c : le type de la fiche (lecture seule dans « Modifier une facture ») ; le serveur dit pourquoi il manque (ancien modèle = une société, sinon la fiche n'a pas de type).
    type: l.type ?? null, type_raison: l.type ? null : (l.societe_id === null ? 'sans_type' : 'ancien_modele'),
    // 199 : une ligne payée en écart (`ecart_paye` posé par l'essai) : comme le serveur, l'écart et le montant noté au paiement.
    ...(l.ecart_paye && l.regle_le ? { ecart_paye: l.ecart_paye, montant_paye: Math.abs(l.montant_signe) } : {}),
    // 200 : la même facture sur deux lignes (`meme_payee` posé par l'essai), comme le serveur.
    ...(l.meme_payee ? { meme_payee: l.meme_payee } : {}),
  })).sort((a, b) => (a.nom ?? '').localeCompare(b.nom ?? '', 'fr') || String(a.date_echeance).localeCompare(String(b.date_echeance)));
  const vus = new Map();
  for (const e of echeances) if (e.societe_id && !vus.has(e.societe_id)) vus.set(e.societe_id, { id: e.societe_id, nom: e.nom, sens: e.sens, famille: e.famille, salaires: false });
  return { aujourdhui, societes: [...vus.values()], echeances };
}

// ————— H1 (17/12/2026) : l'écran « Historique » —————
// Le faux serveur de la porte `tresorerie_lire_historique_global` tourne dans NODE (page.exposeFunction) : la réponse est construite par la VRAIE fonction du serveur
// (construireHistoriqueGlobal), et `tresorerie_defaire` rejoue la VRAIE règle (etatsDefaire, la même que la base 083). Dates au jour RÉEL du test, heure de Paris.
const PARIS_JOUR_HEURE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
/** « AAAA-MM-JJ HH:MM » à Paris, `jours` jours avant maintenant (0 = aujourd'hui), à l'heure `heure` (« 16:05 ») si elle est donnée. */
export function quandParis(jours = 0, heure = null) {
  const t = PARIS_JOUR_HEURE.format(new Date(Date.now() - jours * 86_400_000)).replace(',', '');
  return heure ? `${t.slice(0, 10)} ${heure}` : t;
}
export const jourParis = (jours = 0) => quandParis(jours).slice(0, 10);
let ordreHistorique = 0;
/** Une entrée brute de l'historique (forme des lectures du serveur). Par défaut : « Ligne créée » sur une ligne de 100 € de « Société A », aujourd'hui, à l'écran. */
export const entreeHistorique = (sur = {}) => {
  ordreHistorique += 1;
  const ligneId = 'ligne_id' in sur ? sur.ligne_id : 'L1';
  return {
    id: `h${ordreHistorique}`, ordre: String(ordreHistorique), action: 'creer_ligne', qui: 'gestion@exemple.test', par_ou: 'ecran', quand: quandParis(0, '09:00'), avant: null, apres: null, annule_id: null,
    ligne_id: ligneId, echeance_id: null, societe_id: null, solde_id: null, repetition_id: null, societe: ligneId ? 'Société A' : null, numero: ligneId ? 'F-2026-100' : null, montant: ligneId ? '100.00' : null,
    signe: -1, origine: ligneId ? 'saisie' : null, retiree: false, defait_action: null, defait_avant: null, defait_apres: null, echeance_ouvrir: ligneId ? `e-${ligneId}` : null, ...sur,
  };
};
/** Le moteur : `traiter(nom, corps)` → { statut, corps }. `rows` : les entrées brutes (n'importe quel ordre). */
export function moteurHistorique(rowsDepart, { refusDefaire = null } = {}) {
  const rows = rowsDepart.map((r) => ({ ...r }));
  const tri = (liste) => [...liste].sort((a, b) => Number(b.ordre) - Number(a.ordre));
  return {
    rows,
    traiter(nom, corps) {
      if (nom === 'tresorerie_lire_historique_global') {
        const limite = corps.limite ?? 100;
        const page = tri(rows).filter((r) => r.quand.slice(0, 10) >= corps.du && r.quand.slice(0, 10) <= corps.au && (!corps.avant || Number(r.ordre) < Number(corps.avant))).slice(0, limite + 1);
        const ids = new Set(page.slice(0, limite).map((r) => r.ligne_id).filter(Boolean));
        const lignes = tri(rows).filter((r) => ids.has(r.ligne_id)).map((r) => ({ id: r.id, ligne_id: r.ligne_id, action: r.action, annule_id: r.annule_id }));
        return { statut: 200, corps: construireHistoriqueGlobal({ aujourdhui: jourParis(0), rows: page, lignes }, { limite }) };
      }
      if (nom === 'tresorerie_defaire') {
        const cible = rows.find((r) => r.id === corps.historique_id);
        const deLaLigne = cible?.ligne_id ? tri(rows.filter((r) => r.ligne_id === cible.ligne_id)) : [];
        if (refusDefaire) return { statut: refusDefaire.statut, corps: { code: refusDefaire.code, message: refusDefaire.message } };
        if (!cible || !etatsDefaire(deLaLigne).get(cible.id)?.defaisable) return { statut: 409, corps: { code: 'defaire_impossible', message: 'Ce changement ne peut pas être défait.' } };
        const ordre = Math.max(...rows.map((r) => Number(r.ordre))) + 1;
        rows.push({ ...cible, id: `d${ordre}`, ordre: String(ordre), action: 'defaire', annule_id: cible.id, quand: quandParis(0), qui: 'gestion@exemple.test', par_ou: 'ecran', avant: null, apres: null,
          defait_action: cible.action, defait_avant: cible.avant, defait_apres: cible.apres });
        return { statut: 200, corps: { ok: true } };
      }
      return { statut: 404, corps: { code: 'introuvable', message: 'Introuvable.' } };
    },
  };
}

/**
 * `options` : { lignes, aujourdhui, refus: { statut, code, message } (la porte refuse), enAttente (toute lecture ne rend rien tant que `window.__liberer()` n'est pas appelé),
 * retarde: ['2026-11'] (une lecture de ce mois reste en attente jusqu'à `window.__liberer()` : la vraie course entre deux clics), sansMois: ['2026-11'] (ce mois n'existe plus : le serveur répond `demande_invalide`),
 * refusExcel: { statut, code, message } (la porte de l'Excel refuse), excelEnAttente (l'export ne rend rien tant que `window.__libererExcel()` n'est pas appelé), saisieExcel (un solde saisi pour la Prévision du fichier),
 * sansConnexion (la fiche de connexion à la base n'est pas écrite : « connexion non réglée »), vue : 'mois' par défaut }.
 * T2 : doublonsPossibles (les paires du bandeau, vide par défaut : aucun bandeau), doublonsPlus (« 200 doublons possibles ou plus »), doublonsPasInstalles (migration 101 absente : installee false), refusDoublons ({ statut, code, message }).
 * À poser AVANT `connecter`. `window.__appels` : tous les appels (chemin, méthode, corps) ; une écriture serait vue ici.
 */
export async function poserFauxTresorerie(page, options = {}) {
  // D2b : le faux répertoire (case « avec qui ») est posé avec le faux de la Trésorerie ; ses demandes se lisent dans `page.__crmsql.appels` ; `options.crmsql` règle son comportement.
  page.__crmsql = await poserFauxCrmsql(page, options.crmsql ?? {});
  // H1 : `historiqueGlobal` (entrées brutes), `refusHistorique` ({ statut, code, message }), `porteHistoriqueAbsente` (404 action_inconnue), `refusDefaire` (la porte refuse « Défaire »).
  if (options.historiqueGlobal) {
    const moteur = moteurHistorique(options.historiqueGlobal, { refusDefaire: options.refusDefaireHistorique ?? null });
    await page.exposeFunction('__fauxHistoriqueGlobal', (nom, corps) => moteur.traiter(nom, corps));
  }
  if (!options.sansConnexion) await ecrireDocument('base_parametres/connexion', FICHE());
  const lignes = options.lignes ?? LIGNES();
  const aujourdhui = options.aujourdhui ?? AUJOURDHUI;
  const reponses = {};
  const f = fabriquerClasseurTresorerie({ lignes, prevision: options.prevision ?? previsionDe(lignes, { saisie: options.saisieExcel ?? null, aujourdhui }), aujourdhui });
  const excel = { nom: nomFichierExcel(aujourdhui), mime: TYPE_XLSX, contenu: f.octets.toString('base64'), nb_mois: f.mois };
  // T1a : la sauvegarde complète (`complet: true`), fabriquée par le VRAI fabricant avec les cinq onglets de plus ; `refusSauvegarde` = la porte refuse la seule sauvegarde complète.
  const fc = fabriquerClasseurTresorerie({ lignes, prevision: options.prevision ?? previsionDe(lignes, { saisie: options.saisieExcel ?? null, aujourdhui }), aujourdhui, complements: complementsDepuis(options.sauvegarde ?? SAUVEGARDE()) });
  const excelComplet = { nom: nomFichierSauvegarde(aujourdhui), mime: TYPE_XLSX, contenu: fc.octets.toString('base64'), nb_mois: fc.mois };
  // PR 9 : l'aperçu de l'e-mail du lundi, fabriqué par le VRAI code du serveur (mêmes phrases que la porte).
  // T1b : `sauvegardeApercu` = l'état de la copie de nuit ({ lien, derniere_jour, lue } ou null) ; absent : l'aperçu n'en dit rien (comme avant).
  const c = construireCourriel({ lignes, prevision: options.prevision ?? previsionDe(lignes, { saisie: options.saisieExcel ?? null, aujourdhui }), aujourdhui, lien: '', sauvegarde: options.sauvegardeApercu });
  const apercuCourriel = {
    ok: true, objet: c.objet, aujourdhui: c.aujourdhui,
    rubriques: c.rubriques.map((r) => ({ id: r.id, entete: enteteRubrique(r), vide: r.vide, nb: r.nb, lignes: r.lignes.map((l) => ({ libelle: libelleLigne(l, r.id), montant: montantLigne(l.montant), montant_absent: l.montant === null })) })),
    delegation: c.delegation.nb > 0 ? phraseDelegation(c.delegation) : null,
    solde: { saisi: c.solde.saisi, phrases: phrasesSolde(c.solde) },
    sauvegarde: c.sauvegarde,
  };
  const mois = construireTableau(lignes, { aujourdhui }).onglets.map((o) => o.mois);
  for (const m of mois) if (!(options.sansMois ?? []).includes(m)) reponses[`${m}|mois`] = construireTableau(lignes, { aujourdhui, mois: m });
  reponses['|mois'] = construireTableau(lignes, { aujourdhui });
  // Toutes les vues « tous les mois » de VUES (B, 16/12/2026), sous « |vue » ; la page les recopie aussi sous « mois|vue » (l'écran peut envoyer le mois avec une vue qui l'ignore).
  for (const vue of VUES.filter((v) => v !== 'mois')) reponses[`|${vue}`] = construireTableau(lignes, { aujourdhui, vue });
  await page.addInitScript(({ reponses: pre, opts }) => {
    // Recopie dans la page (pas de données en double à transmettre) : chaque vue « tous les mois » est aussi servie sous « <mois>|<vue> », pour chaque onglet.
    const moisConnus = Object.keys(pre).filter((k) => k.endsWith('|mois') && k !== '|mois').map((k) => k.slice(0, -'|mois'.length));
    for (const k of Object.keys(pre).filter((x) => x.startsWith('|') && x !== '|mois')) for (const m of moisConnus) pre[`${m}${k}`] = pre[k];
    window.__appels = [];
    window.__lectures = 0;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const pref = window.__fauxPreferences?.traiter(u, init);   // PR C : « Mes vues » (tests/e2e/_faux-preferences.js, posé avant ce faux réseau)
      if (pref) return pref;
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname, corps });
      if (u.pathname === '/action/tresorerie_lire_tableau' && init.method === 'POST') {
        window.__lectures += 1;
        if (opts.refus) return rep({ code: opts.refus.code, message: opts.refus.message }, opts.refus.statut);
        if (opts.enAttente || (corps?.vue === 'mois' && corps?.mois && opts.retarde.includes(corps.mois))) await new Promise((suite) => { window.__liberer = suite; });
        const vue = corps?.vue ?? 'mois';
        const r = pre[`${vue === 'mois' ? (corps?.mois ?? '') : ''}|${vue}`];   // une vue « tous les mois » ignore le mois, comme le serveur
        // T60 : `window.__sansCleEcart` = la réponse d'un serveur d'avant la 199 (aucune clé `ecart_paye` sur les lignes).
        // 200 : après « Reporter le paiement ici », la ligne en trop n'est plus au tableau et le couple a disparu (comme une vraie relecture).
        if (r && window.__reporte) return rep({ ...r, lignes: r.lignes.filter((l) => l.meme_payee?.role !== 'payee').map((l) => ({ ...l, meme_payee: null })), copie: opts.copie, ok: true });
        if (r && window.__sansCleEcart) return rep({ ...r, lignes: r.lignes.map(({ ecart_paye, ...l }) => l), copie: opts.copie, ok: true });
        return r ? rep({ ...r, copie: opts.copieTableau === undefined ? opts.copie : opts.copieTableau, ok: true }) : rep({ code: 'demande_invalide', message: 'Demande invalide.' }, 400);
      }
      if (u.pathname === '/action/tresorerie_lire_tous_les_mois' && init.method === 'POST') {   // la recherche dans les autres mois
        window.__lecturesTous = (window.__lecturesTous ?? 0) + 1;
        const rang = window.__lecturesTous;
        if (opts.tousRefus) return rep({ code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.' }, 503);
        // `tousEnAttente` : chaque lecture attend `window.__libererTous[rang - 1]()` ; `tousPremiereVide` : la PREMIÈRE réponse est vide (pour reconnaître une réponse dépassée).
        if (opts.tousEnAttente) await new Promise((suite) => { (window.__libererTous ??= [])[rang - 1] = suite; });
        return rep({ ...opts.tous, ...(opts.tousPremiereVide && rang === 1 ? { lignes: [] } : {}), ok: true });
      }
      if (u.pathname === '/action/tresorerie_lire_prevision' && init.method === 'POST') {
        window.__lecturesPrevision = (window.__lecturesPrevision ?? 0) + 1;
        if (opts.refusPrevision) return rep({ code: opts.refusPrevision.code, message: opts.refusPrevision.message }, opts.refusPrevision.statut);
        if (opts.previsionEnAttente) await new Promise((suite) => { window.__libererPrevision = suite; });
        if (window.__lenteurPrevision) await new Promise((suite) => setTimeout(suite, window.__lenteurPrevision));   // relecture lente (test « relecture lente » de T-PR6.6)
        return rep({ ...(window.__previsionApresSaisie && opts.previsionApres ? opts.previsionApres : opts.prevision), ok: true });
      }
      if (u.pathname === '/action/tresorerie_exporter_excel' && init.method === 'POST') {   // PR 7 : le fichier est fabriqué dans Node par le VRAI fabricant du serveur (opts.excel)
        window.__exports = (window.__exports ?? 0) + 1;
        if (opts.refusExcel) return rep({ code: opts.refusExcel.code, message: opts.refusExcel.message }, opts.refusExcel.statut);
        if (opts.excelEnAttente) await new Promise((suite) => { window.__libererExcel = suite; });
        if (corps?.complet === true) return opts.refusSauvegarde ? rep({ code: opts.refusSauvegarde.code, message: opts.refusSauvegarde.message }, opts.refusSauvegarde.statut) : rep({ ...opts.excelComplet, ok: true });
        return rep({ ...opts.excel, ok: true });
      }
      if (u.pathname === '/action/tresorerie_lire_copie' && init.method === 'POST') {   // PR 8 : la dernière copie de nuit (opts.copie) ; opts.refusCopie = le serveur refuse
        window.__lecturesCopie = (window.__lecturesCopie ?? 0) + 1;
        if (opts.refusCopie) return rep({ code: opts.refusCopie.code, message: opts.refusCopie.message }, opts.refusCopie.statut);
        return rep({ ok: true, ...opts.copie });
      }
      if (u.pathname === '/action/tresorerie_lire_courriel' && init.method === 'POST') {   // PR 9 : l'état des réglages de l'e-mail du lundi (opts.courriel) ; opts.refusCourriel = le serveur refuse
        window.__lecturesCourriel = (window.__lecturesCourriel ?? 0) + 1;
        if (opts.refusCourriel) return rep({ code: opts.refusCourriel.code, message: opts.refusCourriel.message }, opts.refusCourriel.statut);
        return rep({ ok: true, ...opts.courriel });
      }
      if (u.pathname === '/action/tresorerie_apercu_courriel' && init.method === 'POST') {
        window.__apercus = (window.__apercus ?? 0) + 1;
        if (opts.refusApercu) return rep({ code: opts.refusApercu.code, message: opts.refusApercu.message }, opts.refusApercu.statut);
        return rep(opts.apercuCourriel);
      }
      if (u.pathname.startsWith('/action/tresorerie_reprise_') && init.method === 'POST') {   // PR 10 : la reprise du classeur (opts.reprise : { reprises, apercu, phrase_confirmation, refus, refusEcriture })
        const nom = u.pathname.slice('/action/'.length);
        window.__reprises = [...(window.__reprises ?? []), { nom, corps }];
        const r = opts.reprise;
        if (r.refus) return rep({ code: r.refus.code, message: r.refus.message }, r.refus.statut);
        if (nom === 'tresorerie_reprise_lire') return rep({ ok: true, reprises: window.__repriseFaite ? [...r.reprises, r.nouvelle] : r.reprises });
        if (nom === 'tresorerie_reprise_apercu') return rep({ ok: true, apercu: r.apercu, phrase_confirmation: r.phrase_confirmation, identifiant: r.identifiant, totaux_fichier: corps.lot.totaux });
        if (r.refusEcriture) return rep({ code: r.refusEcriture.code, message: r.refusEcriture.message }, r.refusEcriture.statut);
        if (nom === 'tresorerie_reprise_appliquer') { if (corps.confirmation !== r.phrase_confirmation) return rep({ code: 'confirmation_obligatoire', message: 'Phrase fausse.' }, 400); window.__repriseFaite = true; return rep({ ok: true, reprise: r.apercu }); }
        if (nom === 'tresorerie_reprise_annuler') return rep({ ok: true, annulation: { lot: corps.lot, retirees: 2, touchees: 1, deja_retirees: 0 } });
      }
      if (u.pathname === '/action/tresorerie_saisir_solde' && init.method === 'POST') {
        window.__saisies = [...(window.__saisies ?? []), corps];
        if (opts.delaiEcriture) await new Promise((r) => setTimeout(r, opts.delaiEcriture));
        if (opts.refusSaisie) return rep({ code: opts.refusSaisie.code, message: opts.refusSaisie.message }, opts.refusSaisie.statut);
        window.__previsionApresSaisie = true;
        return rep({ ok: true, id: 'solde1', avertissements: [] });
      }
      if (u.pathname === '/action/tresorerie_lire_doublons' && init.method === 'POST') {   // T2 : les doublons possibles (opts.doublonsPossibles) ; une paire reliée ou séparée n'est plus rendue
        window.__lecturesDoublons = (window.__lecturesDoublons ?? 0) + 1;
        if (opts.doublonsPasInstalles) return rep({ ok: true, installee: false, plus: false, paires: [] });   // migration 101 absente : une réponse normale, sans paire
        if (opts.refusDoublons) return rep({ code: opts.refusDoublons.code, message: opts.refusDoublons.message }, opts.refusDoublons.statut);
        const faites = window.__doublonsFaits ?? [];
        const retirees = window.__doublonsRetirees ?? [];   // une ligne reliée est retirée : TOUTES ses paires disparaissent, comme dans la vraie recherche
        return rep({ ok: true, installee: true, plus: opts.doublonsPlus, paires: opts.doublonsPossibles.filter((p) => !faites.includes(`${p.achats.ligne_id}|${p.autre.ligne_id}`) && !retirees.includes(p.autre.ligne_id)) });
      }
      if ((u.pathname === '/action/tresorerie_lire_historique_global' || (u.pathname === '/action/tresorerie_defaire' && opts.historiqueGlobal)) && init.method === 'POST') {   // H1 : moteur dans Node
        const nom = u.pathname.slice('/action/'.length);
        if (nom === 'tresorerie_lire_historique_global') {
          window.__lecturesHistorique = [...(window.__lecturesHistorique ?? []), corps];
          if (opts.porteHistoriqueAbsente) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
          if (opts.refusHistorique && !window.__historiqueRepare) return rep({ code: opts.refusHistorique.code, message: opts.refusHistorique.message }, opts.refusHistorique.statut);
          if (!opts.historiqueGlobal) return rep({ ok: true, aujourdhui: '', entrees: [], curseur: null, fini: true });
        } else window.__defaires = [...(window.__defaires ?? []), corps];
        const r = await window.__fauxHistoriqueGlobal(nom, corps);
        return rep(r.corps, r.statut);
      }
      if (u.pathname.startsWith('/action/tresorerie_') && init.method === 'POST') {
        const nom = u.pathname.slice('/action/'.length);
        if (nom === 'tresorerie_lire_fenetre') return rep({ ...opts.fenetre, ok: true });
        if (nom === 'tresorerie_lire_historique') return rep({ ok: true, entrees: opts.historique, tronque: false });
        if (nom === 'tresorerie_lire_retirees') return rep({ ok: true, lignes: opts.retirees, tronque: false });
        if (nom === 'tresorerie_chercher_doublon') return rep({ ok: true, doublons: opts.doublons });
        if ((nom === 'tresorerie_lire_societes' || nom === 'tresorerie_lire_repetitions') && opts.refusLecture) return rep({ code: opts.refusLecture.code, message: opts.refusLecture.message }, opts.refusLecture.statut);
        if (nom === 'tresorerie_lire_societes') return rep({ ok: true, societes: opts.societes, fournisseurs_libres: opts.fournisseursLibres });
        if (nom === 'tresorerie_lire_repetitions') return rep({ ok: true, aujourdhui: opts.aujourdhui, societes: opts.societesCourtes, repetitions: opts.repetitions });
        if (opts.reseauEcriture) { window.__ecritures = [...(window.__ecritures ?? []), { nom, corps, perdue: true }]; throw new TypeError('Failed to fetch'); }   // D2b : la réponse d'une écriture se perd (réseau coupé)
        if (opts.delaiEcriture) await new Promise((r) => setTimeout(r, opts.delaiEcriture));
        // `refusEcriture.unefois` (D2b) : seule la PREMIÈRE écriture est refusée (« Créer quand même » passe ensuite) ; `details` : le détail du refus (fiche déjà existante).
        if (opts.refusEcriture && !(opts.refusEcriture.unefois && window.__refusFait)) { window.__refusFait = true; const re = opts.refusEcriture; return rep({ code: re.code, message: re.message, ...(re.details ? { details: re.details } : {}) }, re.statut); }
        if (nom === 'tresorerie_delegation' && opts.refusDelegation) { window.__ecritures = [...(window.__ecritures ?? []), { nom, corps, refusee: true }]; return rep({ code: 'refus', message: 'Refusé.' }, 409); }   // AD5 : la délégation échoue après la création
        if (nom === 'tresorerie_reporter_paiement') window.__reporte = true;
        if (nom === 'tresorerie_relier') window.__doublonsRetirees = [...(window.__doublonsRetirees ?? []), corps.ligne_autre_id];
        if (nom === 'tresorerie_pas_doublon') window.__doublonsFaits = [...(window.__doublonsFaits ?? []), `${corps.ligne_a_id}|${corps.ligne_b_id}`];
        window.__previsionApresSaisie = true;   // une écriture du tableau : la prévision relue est la version « après » du jeu d'essai
        window.__ecritures = [...(window.__ecritures ?? []), { nom, corps }];   // l'écriture est notée ici ; le tableau relu reste celui du jeu d'essai
        return rep({ ok: true, id: 'x', ...(nom === 'tresorerie_ajouter_ligne' || nom === 'tresorerie_ajouter_mouvement' ? { echeance_id: 'e-cree' } : {}), creees: opts.creees, avertissements: opts.avertissements });   // AD5 : la création rend l'échéance créée, comme la vraie porte
      }
      return rep({ code: 'introuvable', message: 'Introuvable.' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { reponses, opts: {
    copie: options.copie ?? { derniere: null, echec: null, nb_copies: 0 }, copieTableau: 'copieTableau' in options ? options.copieTableau : undefined, refusCopie: options.refusCopie ?? null,
    excel, excelComplet, refusSauvegarde: options.refusSauvegarde ?? null, refusExcel: options.refusExcel ?? null, excelEnAttente: options.excelEnAttente === true,
    historiqueGlobal: Boolean(options.historiqueGlobal), refusHistorique: options.refusHistorique ?? null, porteHistoriqueAbsente: options.porteHistoriqueAbsente === true,
    refus: options.refus ?? null, enAttente: options.enAttente === true, retarde: options.retarde ?? [], fenetre: fenetreDe(lignes, aujourdhui), historique: options.historique ?? [], retirees: options.retirees ?? [],
    doublons: options.doublons ?? [], doublonsPossibles: options.doublonsPossibles ?? [], doublonsPlus: options.doublonsPlus === true, doublonsPasInstalles: options.doublonsPasInstalles === true, refusDoublons: options.refusDoublons ?? null, societes: options.societes ?? [], fournisseursLibres: options.fournisseursLibres ?? [], repetitions: options.repetitions ?? [], creees: options.creees ?? 0, aujourdhui,
    societesCourtes: (options.societes ?? []).map((x) => ({ id: x.id, nom: x.nom, sens: x.sens })), refusEcriture: options.refusEcriture ?? null, reseauEcriture: options.reseauEcriture === true, delaiEcriture: options.delaiEcriture ?? 0, refusDelegation: options.refusDelegation === true, prevision: options.prevision ?? null, previsionApres: options.previsionApres ?? null, refusPrevision: options.refusPrevision ?? null, previsionEnAttente: options.previsionEnAttente === true, refusSaisie: options.refusSaisie ?? null, refusLecture: options.refusLecture ?? null, avertissements: options.avertissements ?? [],
    courriel: options.courriel ?? { destinataires: 0, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: false }, refusCourriel: options.refusCourriel ?? null, refusApercu: options.refusApercu ?? null, apercuCourriel, reprise: options.reprise ?? { reprises: [], apercu: null, phrase_confirmation: '', identifiant: '', refus: null, refusEcriture: null, nouvelle: null },
    tous: construireRecherche(lignes, { aujourdhui }), tousRefus: options.tousRefus === true, tousEnAttente: options.tousEnAttente === true, tousPremiereVide: options.tousPremiereVide === true,
  } });
  return reponses;
}

// ————— D2b (19/12/2026) : le faux « répertoire » (fonction appelable `crmsqlBase`) pour la case « avec qui » ; données inventées, aucun vrai nom.
const ENTETES_CRMSQL = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
// D2c (19/12/2026) : les CINQ types de fiche (un seul type par fiche) ; le serveur rend, pour chaque ligne, son `type` ({ code, nom, couleur } ou null) ; filtre `etiquette_code`.
const TYPE = (code, nom, couleur) => ({ id: `et-${code}`, nom, couleur, code });
const T_PART = TYPE('client_particulier', 'Client particulier', '#3fbf7f');
const T_ENTR = TYPE('client_entreprise', 'Client entreprise', '#8a9bb4');
const T_FOUR = TYPE('fournisseur', 'Fournisseur', '#fd6455');
const T_SALA = TYPE('salarie', 'Salarié', '#ecbc06');
const T_ORGA = TYPE('organisme', 'Organisme', '#b98ee0');
export const ETIQUETTES_ESSAI = () => [T_PART, T_ENTR, T_FOUR, T_SALA, T_ORGA].map((t) => ({ ...t }));
export const REPONSE_CHOIX = () => ({
  ok: true,
  fournisseurs: [{ id: 'f1', nom: 'Fournisseur Essai A', nom_court: null, siren: null }, { id: 'f2', nom: 'Fournisseur Essai B', nom_court: null, siren: null }],
  organisations: [{ id: 'o1', nom: 'Organisation Essai A', siren: null, etiquettes: [{ ...T_ORGA }], type: { ...T_ORGA } },
    { id: 'o2', nom: 'Organisation Essai B', siren: null, etiquettes: [{ ...T_ENTR }], type: { ...T_ENTR } }],
  personnes: [{ id: 'p1', nom: 'Personne Essai A', organisation: { id: 'o1', nom: 'Organisation Essai A', archivee: false }, etiquettes: [{ ...T_SALA }], type: { ...T_SALA } },
    { id: 'p2', nom: 'Personne Essai B', organisation: null, etiquettes: [{ ...T_PART }], type: { ...T_PART } }],
  etiquettes: ETIQUETTES_ESSAI(), plus: { fournisseurs: false, organisations: false, personnes: false },
});
/**
 * Pose le faux `crmsqlBase` dans la page. options : { choix (réponse de choix_avec_qui, par défaut REPONSE_CHOIX), vide (liste vide), erreur (la lecture échoue), retardChoix(texte) → ms, fiche (réponse de lire_fiche) }.
 * Rend { appels } : les demandes reçues (tableau vivant).
 */
export async function poserFauxCrmsql(page, options = {}) {
  const appels = [];
  await page.route('**/crmsqlBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES_CRMSQL });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const ok = (donnees) => route.fulfill({ status: 200, headers: ENTETES_CRMSQL, contentType: 'application/json', body: JSON.stringify({ result: donnees }) });
    if (c.action === 'choix_avec_qui') {
      const ms = options.retardChoix?.(c.texte ?? '');
      if (ms) await new Promise((r) => setTimeout(r, ms));
      if (options.erreur) return route.fulfill({ status: 500, headers: ENTETES_CRMSQL, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INTERNAL', message: 'panne' } }) });
      const base = options.vide ? { ...REPONSE_CHOIX(), fournisseurs: [], organisations: [], personnes: [] } : (options.choix ?? REPONSE_CHOIX());
      const t = String(c.texte ?? '').toLowerCase();
      const code = c.etiquette_code ?? null;
      const filtre = (l) => !t || l.nom.toLowerCase().includes(t);
      const duType = (l) => !code || l.type?.code === code;   // le serveur filtre sur le type (D2c) ; les fournisseurs des Achats n'existent que sans filtre ou avec « fournisseur »
      return ok({ ...base, fournisseurs: (!code || code === 'fournisseur') ? base.fournisseurs.filter(filtre) : [], organisations: base.organisations.filter(filtre).filter(duType), personnes: base.personnes.filter(filtre).filter(duType) });
    }
    if (c.action === 'lire_fiche') return ok(options.fiche ?? { ok: true, fiche: { genre: c.genre, id: c.id, nom: 'Organisation Essai A', siren: null, organisation: null, etiquettes: [{ ...T_ORGA }], type: { ...T_ORGA }, archivee: false } });
    return route.fulfill({ status: 400, headers: ENTETES_CRMSQL, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'inconnue' } }) });
  });
  return { appels };
}
