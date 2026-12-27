// Rapprochement des bons de livraison, lot 1 (23/12/2026) : l'étape « 2 · Bons de livraison » de la fiche d'une facture. Logique pure (ni page, ni réseau).
// AUCUNE règle de rapprochement ici : la base (vues v_bl_facture et v_bl_rapprochement, migration 157) dit ce qui est lié, proposé, attendu, et pourquoi ;
// ce fichier range les bons en quatre groupes, compte et prépare le corps des gestes.
import { titreBon } from './lignes-facture.js';
import { pourcentDeSommes, centimes } from './logique.js';
import { correspondSaisie } from '../crm/recherche-texte.js';
import { MOTS_LIEN_PAS_DE_BL, MOTS_LIEN_PAS_DE_BL_AUTO } from '../regles/textes.js';

/** Les raisons de la base qui parlent d'un BL PRÉSENT mais pas proposé (même numéro, un doute) : à regarder, jamais validées en groupe. */
const DOUTES = Object.freeze(['fournisseur_different', 'fournisseur_non_lu', 'bl_posterieur']);
export const GROUPES_BL = Object.freeze(['regarder', 'valider', 'attendus', 'valides']);

export const MOTS_BL = Object.freeze({
  titre: 'Bons de livraison',
  groupes: Object.freeze({ regarder: 'À regarder', valider: 'Retrouvés, à valider', attendus: 'Pas encore reçus', valides: 'Validés' }),
  hors: 'Une facture rejetée, archivée ou de test ne se rapproche pas de ses bons de livraison.',
  chargement: 'Lecture des bons de livraison…',
  erreur: 'Les bons de livraison de cette facture n’ont pas pu être lus.',
  reessayer: 'Réessayer',
  voir: 'Voir le BL', valider: 'Valider', refuser: 'Refuser', defaire: 'Défaire', reprendre: 'Reprendre', chercher: 'Chercher…', fermer: 'Fermer', annuler: 'Annuler',
  forcer: 'Lier quand même…', forcerOui: 'Lier quand même', forcerTitre: 'Lier ce BL quand même ?',
  cestLui: 'C’est lui', corrigerOui: 'Corriger et lier',
  valide: 'validé', pasRecu: 'pas reçu', enCours: 'Enregistrement…',
  montantNonLu: 'Le montant des lignes de ce bon n’a pas pu être calculé sur cette facture.',
  retour: 'Retour de marchandise : vérifie que le scan est bien le bon de retour, pas le BL de la livraison.',
  retourOk: 'Retour de marchandise : le scan est bien un bon de retour. Regarde-le avant de valider.',
  retourScanLivraison: 'La facture cite un retour, mais le scan est un bon de livraison.',
  livraisonScanRetour: 'La facture cite une livraison, mais le scan est un bon de retour.',
  aExpliquer: 'Dis pourquoi c’est normal dans l’étape « Contrôles », ou défais ce lien.',
  types: Object.freeze({ livraison: 'Bon de livraison', retour: 'Bon de retour' }), luType: 'Type',
  typeInconnu: 'Livraison ou retour : la lecture de la facture ne le dit pas. Regarde le scan avant de valider.',
  horsFacture: 'Ce bon n’est plus sur la facture.',
  sansFactureTitre: 'BL reçus sans facture, du même fournisseur d’abord :',
  sansFactureChargement: 'Recherche des BL reçus sans facture…',
  sansFactureVide: 'Tous les BL reçus sont déjà sur une facture.',
  sansFactureErreur: 'Les BL reçus sans facture n’ont pas pu être lus.',
  numeroNonLu: 'Le numéro de ce BL n’a pas été lu.',
  geste: 'Le geste n’a pas pu être enregistré. Réessaie.',
  lectureIa: 'Ce que l’IA avait lu reste gardé.',
  lu: 'Ce qui a été lu sur le BL', luNumero: 'Numéro', luFournisseur: 'Fournisseur', luDate: 'Date', nonLu: 'Pas lu sur ce BL.',
  ecrit: 'Écrit à la main', ecritSurBl: 'Écrit à la main sur le BL', choisir: 'Choisir',
  revenir: '← Retour à la facture', facture: 'Facture', telecharger: 'Télécharger', nAffichePas: 'Ce fichier ne s’affiche pas ici.',
  // Rapprochement des BL, PR 2 (26/12/2026) : la liste « BL » de chaque ligne.
  automatique: 'automatique',
  colLigne: 'Ligne · Total HT', colBl: 'BL', caseNom: 'BL de la ligne', pasDeBl: 'Aucun BL', utiliser: 'Utiliser BL', aChoisir: 'À choisir', premiereFois: 'première fois', chercherBl: 'Chercher un BL', aucunTrouve: 'Aucun BL ne correspond.',
  revenirLu: 'Revenir au numéro lu', enleverChoix: 'Enlever ce choix', recusChargement: 'Recherche des BL reçus sans facture…', recusErreur: 'Les BL reçus sans facture n’ont pas pu être lus.',
  aValider: 'à valider', aRegarder: 'à regarder', ecartTotal: 'Écart avec le total HT', aucuneLigne: 'Aucune ligne lue', sansPourcent: 'Aucun montant : le pourcentage ne peut pas être calculé.',
  montantLigneNonLu: 'Le montant de cette ligne n’a pas été lu.',
  // Tableau unique (27/12/2026) : l'étape ajoute ses cases au tableau « Les lignes ».
  deplier: 'Déplier', replier: 'Replier', horsLignes: 'Hors des lignes', autresBons: 'Autres bons de cette facture',
  blIllisible: 'Ce BL n’a pas pu être ouvert. Réessaie.', numeroCorrige: 'Le numéro du BL est corrigé, mais le lien n’est pas fait.',
});

const propre = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
const entier = (v) => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isSafeInteger(n) ? n : null; };
/** « 2026-11-12 » (ou une date avec l'heure) → « 12/11/2026 », sinon null. */
export const dateDuBl = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : null; };

/**
 * Livraison ou retour (179) : ce que la facture cite (`retour`, `inconnu`) face au type lu sur le scan. Rend la phrase à montrer, ou null : une livraison citée, et un scan qui n'est pas un retour.
 * Un retour cité est toujours à regarder, même si le scan est bien un bon de retour.
 */
export function aVerifierType({ retour = false, inconnu = false }, typeBl) {
  if (retour) return typeBl === 'retour' ? MOTS_BL.retourOk : typeBl === 'livraison' ? MOTS_BL.retourScanLivraison : MOTS_BL.retour;
  if (inconnu) return MOTS_BL.typeInconnu;
  return typeBl === 'retour' ? MOTS_BL.livraisonScanRetour : null;
}

/** Le groupe d'une rangée de v_bl_rapprochement. Une alerte ou un doute passe AVANT tout : un bon à regarder n'est jamais dans le bouton de groupe.
 *  `explique` : « facturé deux fois ? » a reçu son explication dans les Contrôles : un bon validé qui n'a que cette alerte est rangé avec les validés. */
export function groupeDuBon(r, aVerifier = false, explique = false) {
  if (r.sens === 'lie') return (r.alerte && !explique) || r.raison ? 'regarder' : 'valides';
  if (r.sens === 'propose') return r.alerte || aVerifier ? 'regarder' : 'valider';
  return DOUTES.includes(r.raison) && r.bl_recu_id ? 'regarder' : 'attendus';
}

/**
 * Les bons de la facture rangés : { regarder, valider, attendus, valides }, chacun dans l'ordre de la facture.
 * `bons` : les bons lus sur la facture (bonsDe) ; `lignes` : les lignes qui collent à la lecture (sans celles ajoutées à la main), dans l'ordre.
 * `avoir` : la facture est un avoir. Un bon de retour (type « AV », ou bon d'un avoir) proposé est À REGARDER : la base ne sait pas encore si le scan est un BL ou un bon de retour.
 * `explique` : voir groupeDuBon. `avis` : la phrase sur le type (aVerifierType), pour un bon proposé.
 * Chaque bon : { cle, numero, bon, titre, montant (null : non calculable), nbLignes, rangee }. Un numéro présent deux fois sur la facture = UN bon (somme des deux blocs).
 */
export function rangerBons(rangees, bons, lignes, { avoir = false, explique = false, endroits = null } = {}) {
  const parNumero = new Map();
  (bons ?? []).forEach((b, i) => { const n = String(b.numero); parNumero.set(n, [...(parNumero.get(n) ?? []), { b, i }]); });
  const groupes = { regarder: [], valider: [], attendus: [], valides: [] };
  const liste = (rangees ?? []).filter((r) => r?.bon_numero).map((r) => {
    const numero = String(r.bon_numero);
    const blocs = parNumero.get(numero) ?? [];
    // Avec la vue par ligne (222), elle fait foi : une ligne passée sur un autre bon, ou « Aucun BL », n'est plus dans celui-ci.
    const choisies = endroits ? endroits.filter((e) => e.rangee === 'ligne' && String(e.numero) === numero) : null;
    const dedans = choisies ?? blocs.flatMap(({ b }) => (lignes ?? []).slice(b.premiere_ligne - 1, b.derniere_ligne));
    const aLaMain = !blocs.length && Boolean(choisies?.some((e) => e.origine === 'choisi')); // choisi dans la liste, sans bloc lu : ce n'est pas un « type inconnu »
    const montants = dedans.map((l) => (l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '' ? NaN : Math.round(Number(l.montant_ht) * 100)));
    const bon = blocs[0]?.b ?? null;
    const blocRetour = blocs.find(({ b }) => b.type === 'AV')?.b ?? null; // UN bloc « AV » suffit, même si le numéro est aussi celui d'une livraison
    const retour = avoir || blocRetour !== null;
    const inconnu = !retour && !aLaMain && (!blocs.length || blocs.some(({ b }) => !b.type)); // bon non retrouvé dans la lecture, ou sans type : on ne sait pas si c'est un retour
    const nomme = blocRetour ?? bon;
    return { cle: `bon:${numero}`, numero, bon, titre: nomme?.type && nomme.type !== 'BL' ? titreBon(nomme) : `${retour ? 'Retour' : 'BL'} ${numero}`, retour, inconnu, avis: r.sens === 'propose' ? aVerifierType({ retour, inconnu }, r.type_bl) : null, explique, rang: blocs[0]?.i ?? Infinity,
      montant: montants.length && montants.every(Number.isFinite) ? montants.reduce((t, m) => t + m, 0) / 100 : null, nbLignes: dedans.length, rangee: r };
  });
  liste.sort((a, b) => (a.rang === b.rang ? a.numero.localeCompare(b.numero, 'fr', { numeric: true }) : a.rang - b.rang));
  for (const x of liste) groupes[groupeDuBon(x.rangee, x.avis !== null, explique)].push(x);
  return groupes;
}

/**
 * Le bouton de l'étape, d'après v_bl_facture : { pct, complet, raison } ; `pct` null : rien à faire, `raison` dit pourquoi. Arrondi en dessous, jamais 100 tant qu'un bon manque.
 * `complet` (la coche) : tout est validé ET rien n'est à regarder.
 */
export function etatDuBouton(compte, groupes, endroits = null) {
  if (!compte) return { pct: null, complet: false, raison: MOTS_BL.hors };
  // 222 : la part du montant HT des lignes faites (LA règle de la liste des factures). Sans la vue par ligne : le compte des bons, comme avant.
  if (endroits?.length) {
    const r = sommesBl(endroits);
    return r.pct === null ? { pct: null, complet: false, raison: MOTS_BL.sansPourcent } : { pct: r.pct, complet: r.pct === 100 && !(groupes?.regarder?.length), raison: null };
  }
  const cites = entier(compte.cites) ?? 0;
  const recus = entier(compte.recus) ?? 0;
  if (!cites) return { pct: null, complet: false, raison: compte.raison_texte || 'Cette facture ne cite aucun bon de livraison.' };
  const pct = recus >= cites ? 100 : Math.min(99, Math.floor((recus * 100) / cites));
  return { pct, complet: pct === 100 && !(groupes?.regarder?.length), raison: null };
}

/** « Reste : 11 bons à valider ou à regarder · 5 pas reçus », ou null s'il ne reste rien. */
export function phraseResteBons(groupes, aChoisir = 0) {
  const lignes = aChoisir ? `BL à choisir sur ${pluriel(aChoisir, 'ligne', 'lignes')}` : null;
  const bons = resteDesBons(groupes);
  if (!bons) return lignes ? `Reste : ${lignes}` : null;
  return lignes ? `${bons} · ${lignes}` : bons;
}
function resteDesBons(groupes) {
  const aFaire = groupes.regarder.length + groupes.valider.length;
  const attendus = groupes.attendus.length;
  if (!aFaire && !attendus) return null;
  if (!aFaire) return `Reste : ${pluriel(attendus, 'bon pas reçu', 'bons pas reçus')}`;
  return `Reste : ${pluriel(aFaire, 'bon', 'bons')} à valider ou à regarder${attendus ? ` · ${attendus} pas ${attendus > 1 ? 'reçus' : 'reçu'}` : ''}`;
}
export const phraseValiderTous = (n) => (n > 1 ? `Valider les ${n} retrouvés` : 'Valider le bon retrouvé');
export const phraseValides = (n) => pluriel(n, 'bon validé', 'bons validés');
export const phraseEchecPartiel = (faits, total) => `${phraseValides(faits)} sur ${total}, puis un refus :`;

/** La ligne grise sous un bon. */
export function detailDuBon({ rangee: r, nbLignes, retour = false }) {
  const recu = r.type_bl === 'retour' ? 'bon de retour reçu' : retour ? 'scan reçu' : 'BL reçu';
  const date = dateDuBl(r.date_bon);
  const lignes = nbLignes ? pluriel(nbLignes, 'ligne', 'lignes') : null;
  if (r.sens === 'cite_sans_recu' && !DOUTES.includes(r.raison)) return [lignes ? `${lignes} de la facture` : null, r.geste_vu === 'refuse' ? `Refusé : BL ${r.numero_bl ?? 'sans numéro lu'}` : null].filter(Boolean).join(' · ');
  return [r.bon_cite === false ? MOTS_BL.horsFacture : lignes, date ? `${recu}, daté du ${date}` : `${recu}, date non lue`, r.sens === 'propose' ? 'même numéro, même fournisseur' : null].filter(Boolean).join(' · ');
}

/** Le corps d'un geste sur la paire (facture, bon, BL). `ordre_vu` absent : aucun geste avant. */
export function corpsPaire(factureId, r) {
  const ordre = entier(r.ordre_vu);
  return { facture_id: factureId, bon_numero: String(r.bon_numero), bl_recu_id: r.bl_recu_id, ...(ordre === null ? {} : { ordre_vu: ordre }) };
}
/** Le corps de « Valider » : la paire, et le numéro du BL tel qu'il est affiché. `force` seulement après « Lier quand même ». */
export const corpsValider = (factureId, r, force = false) => ({ ...corpsPaire(factureId, r), ...(r.numero_bl ? { numero_bl_vu: r.numero_bl } : {}), ...(force ? { force: true } : {}) });
export function corpsCorriger(bl, numero) {
  const ordre = entier(bl.ordre_vu);
  return { bl_recu_id: bl.bl_recu_id, numero, ...(ordre === null ? {} : { ordre_vu: ordre }) };
}

/** Les BL reçus sans facture : ceux dont le fournisseur lu porte le même nom d'abord (tri d'affichage seulement), puis les plus récents. */
export function trierSansFacture(rangees, nomsFournisseur) {
  const noms = new Set((nomsFournisseur ?? []).map(propre).filter(Boolean));
  const meme = (r) => (noms.has(propre(r.fournisseur_bl)) ? 0 : 1);
  return [...(rangees ?? [])].sort((a, b) => meme(a) - meme(b) || String(b.recu_le ?? '').localeCompare(String(a.recu_le ?? '')));
}

// ------------------------------------------------------------------ PR 2 (26/12/2026, migration 222) : le BL de chaque ligne (vue v_bl_endroits)
// La base dit le numéro en vigueur et « fait » ; rien n'est décidé ici.
const nombreOuNul = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Le pourcentage du rond : le même calcul que la colonne « BL » de la liste (v_bl_factures_avancement, puis pourcentDeSommes). */
export function sommesBl(endroits) {
  const avec = endroits.filter((e) => centimes(e.montant_ht) !== null);
  const somme = (liste) => liste.reduce((t, e) => t + centimes(e.montant_ht), 0);
  return pourcentDeSommes({ nombre: endroits.length, reste: endroits.filter((e) => !e.fait).length, montants: avec.length, total: somme(avec), fait: somme(avec.filter((e) => e.fait)) });
}

/** Ce qui est écrit à côté du montant d'une ligne pas faite, d'après le rapprochement déjà lu : { texte, ton } ou null. */
function etatDeLaLigne(e, rangees) {
  if (!e.numero || e.fait) return null;
  const r = (rangees ?? []).find((x) => String(x.bon_numero) === String(e.numero));
  if (!r || r.sens === 'lie') return null;
  if (r.sens === 'propose') return { texte: MOTS_BL.aValider, ton: 'attention' };
  return DOUTES.includes(r.raison) && r.bl_recu_id ? { texte: MOTS_BL.aRegarder, ton: 'attention' } : { texte: MOTS_BL.pasRecu, ton: 'retard' };
}

/** 225 : les liens que l'étoile attend (etoile-lien.js), un par ligne sans numéro lu ; `habitudes` : la vue v_bl_habitudes_facture, null : base sans 225. */
export function liensDesPasDeBl(habitudes, { automatique = false } = {}) {
  if (!Array.isArray(habitudes)) return null;
  return habitudes.map((h) => ({ endroit: String(h.ligne_id), cle: `pas-de-bl:${h.cle}`, texte_lu: h.designation || 'ligne sans désignation', mots: automatique ? MOTS_LIEN_PAS_DE_BL_AUTO : MOTS_LIEN_PAS_DE_BL,
    lien_id: h.lien_id ?? null, choix_id: h.lien_id ? 'pas_de_bl' : null, mode_ia: h.mode_ia ?? null, validations_de_suite: Number(h.validations_de_suite ?? 0), retenable: true }));
}

/** Une rangée par ligne de la facture (et l'écart avec le total, ou la facture sans ligne), dans l'ordre de la facture. `lignes` : les lignes lues de la fiche (désignation).
 *  `habitudes` (225) : « Aucun BL » proposé (`propose`) ou « première fois » (`premiere`), seulement sur une ligne sans numéro et sans choix ; `retenable` : la ligne a son étoile. */
export function lignesBl(endroits, rangees, lignes, habitudes = null) {
  const parLigne = new Map((habitudes ?? []).map((h) => [String(h.ligne_id), h]));
  const parId = new Map((lignes ?? []).filter((l) => l.id).map((l) => [String(l.id), l]));
  return [...(endroits ?? [])].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)).map((e) => {
    const ligne = e.ligne_id ? parId.get(String(e.ligne_id)) ?? null : null;
    const titre = e.rangee === 'reste' ? MOTS_BL.ecartTotal : e.rangee === 'toute_la_facture' ? MOTS_BL.aucuneLigne : ligne?.designation || null;
    const choix = e.choix && e.choix !== 'defaut' ? e.choix : null;
    const h = e.ligne_id && !e.numero && !e.bon_lu ? parLigne.get(String(e.ligne_id)) ?? null : null;
    const etat = choix ? null : h?.etat ?? null;
    return { cle: e.ligne_id ? String(e.ligne_id) : e.rangee, rangee: e.rangee, ligneId: e.ligne_id ?? null, ligne, titre, montant: nombreOuNul(e.montant_ht),
      numero: e.numero ?? null, bonLu: e.bon_lu ?? null, choix, posee: choix === 'pas_de_bl' && e.pose_par === 'regle', ordre: entier(e.ordre_vu), etat: etatDeLaLigne(e, rangees), retenable: h !== null, automatique: h?.mode_ia === 'auto', propose: etat === 'propose', premiere: etat === 'premiere_fois' };
  });
}

/** Les lignes d'un bon entier, comme la base les prend (choisir_bl_bon) : { nb, ordre } ; `ordre` : le plus grand « ordre vu », ou null. */
export function lignesDuBonEntier(endroits, numero) {
  const l = (endroits ?? []).filter((e) => e.rangee === 'ligne' && (String(e.numero) === numero || (e.choix === 'pas_de_bl' && String(e.bon_lu) === numero)));
  const ordres = l.map((e) => entier(e.ordre_vu)).filter((v) => v !== null);
  return { nb: l.length, ordre: ordres.length ? Math.max(...ordres) : null };
}

/** Les bons cités que TOUTES leurs lignes ont quittés en « Aucun BL » : ils ne sont plus dans les groupes, l'écran garde « Défaire ». */
export function bonsSansBl(endroits, rangees) {
  const presents = new Set((rangees ?? []).map((r) => String(r.bon_numero)));
  return [...new Set((endroits ?? []).filter((e) => e.choix === 'pas_de_bl' && e.bon_lu).map((e) => String(e.bon_lu)))].filter((n) => !presents.has(n));
}

/**
 * La liste d'une ligne, après « Aucun BL » : les bons de la facture, puis les BL reçus sans facture du même fournisseur (SIREN, sinon nom mis au propre), puis ceux dont le
 * fournisseur n'est pas lu. Un BL reçu sans numéro lu n'est pas proposé. `recus` : les rangées « recu_sans_cite » (avec `siren` quand il est connu).
 */
export function choixDeBons({ endroits, rangees, recus }, { noms = [], sirens = [] } = {}) {
  const facture = [...new Set([...(endroits ?? []).flatMap((e) => [e.bon_lu, e.numero]), ...(rangees ?? []).map((r) => r.bon_numero)].filter(Boolean).map(String))]
    .sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
  const nomsSurs = new Set(noms.map(propre).filter(Boolean));
  const sirensSurs = new Set(sirens.filter(Boolean).map(String));
  const vus = new Set(facture);
  const meme = [];
  const nonLu = [];
  for (const r of recus ?? []) {
    const numero = String(r.numero_bl ?? '').trim();
    if (!numero || vus.has(numero)) continue;
    const inconnu = !r.siren && !propre(r.fournisseur_bl);
    if (!inconnu && !(r.siren && sirensSurs.has(String(r.siren))) && !nomsSurs.has(propre(r.fournisseur_bl))) continue;
    vus.add(numero);
    (inconnu ? nonLu : meme).push({ numero, recuLe: r.recu_le ?? null });
  }
  return { facture, meme, nonLu };
}

/** La recherche de la liste : sur le numéro, sans casse ni ponctuation. */
export const numeroCorrespond = (numero, saisie) => correspondSaisie(saisie, [`BL ${numero}`], { colle: 'tout' });

/** 227 : le numéro tapé à la main, à proposer en « Utiliser BL … » ; null s'il est déjà dans la liste ou n'a pas la forme d'un numéro (la même que la base). */
export function numeroBlSaisi(saisie, proposes = []) {
  const numero = String(saisie ?? '').trim().replace(/^bl\b[\s.:n°-]*/i, '');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ./_-]{0,39}$/u.test(numero) || !/\d/.test(numero)) return null;
  const cle = (v) => String(v).toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  return proposes.some((p) => cle(p) === cle(numero)) ? null : numero;
}

// ------------------------------------------------------------------ T57 (23/12/2026, migration 180) : ce qui est écrit au stylo sur le BL
// AUCUNE règle de chantier ici : la base dit le chantier proposé, ou pourquoi il n'y en a pas. Un indice : seule la personne choisit.
/** Pourquoi un texte au stylo ne propose aucun chantier (codes de v_bl_ecritures_main) ; code inconnu : rien n'est ajouté. */
export const RAISONS_ECRITURE = Object.freeze({ inconnu: 'aucun chantier de ce nom', ambigu: 'plusieurs chantiers de ce nom', ferme: 'chantier fermé', depot: 'pas un chantier', incertain: 'lecture incertaine' });
/** « devant R-12 · Sac de colle », ou null quand le texte vaut pour tout le bon. */
export const devantLigne = (e) => { const l = [e.ligne_reference, e.ligne_designation].filter(Boolean).join(' · '); return l ? `devant ${l}` : null; };
/**
 * Les textes d'un BL rangés sur les lignes de SON bon : { bon: [texte…], parLigne: Map(identifiant de ligne → [texte…]) }. Une ligne visée est retrouvée par sa référence exacte, sinon par sa
 * désignation exacte (sans casse, accents ni ponctuation), et seulement si UNE ligne du bon colle ; sinon le texte reste sous le bon, `horsLigne` : il ne vaut pas pour tout le bon.
 */
export function rangerEcritures(ecritures, lignes) {
  const bon = [];
  const parLigne = new Map();
  const seule = (champ, v) => { const t = propre(v); const l = t ? (lignes ?? []).filter((x) => x.id && propre(x[champ]) === t) : []; return l.length === 1 ? l[0] : null; };
  for (const e of ecritures ?? []) {
    if (!devantLigne(e)) { bon.push(e); continue; }
    const l = seule('reference_fournisseur', e.ligne_reference) ?? seule('designation', e.ligne_designation);
    if (l) parLigne.set(String(l.id), [...(parLigne.get(String(l.id)) ?? []), e]);
    else bon.push({ ...e, horsLigne: true });
  }
  return { bon, parLigne };
}

/** Le lecteur de la fiche affiche les PDF ; le reste (photo…) se télécharge. Sans type connu, on se fie à la fin du nom. */
export const blAffichable = (bl) => (bl?.type_mime ? bl.type_mime === 'application/pdf' : /\.pdf$/i.test(String(bl?.nom_fichier ?? bl?.fichier_path ?? '')));
