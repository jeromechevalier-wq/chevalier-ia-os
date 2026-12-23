// Module Achats (factures), B6a (22/12/2026) : le LOT de « refaire les cadres ». La logique commune à la porte (écran, assistant) et au lanceur sans écran (outils/base/refaire-cadres-lot.mjs) :
// la portée (une seule à la fois : une facture, une liste, un fournisseur, l'espace entier), le choix des factures (AUCUNE condition d'état, aucun regard sur les cadres déjà posés ni sur
// les passages du rattrapage), l'ordre stable (date de facture décroissante, puis identifiant), la page de 25 factures au plus avec son curseur (`suite`) et `reste`, une facture après
// l'autre (jamais en parallèle), l'arrêt à la première erreur inattendue, les totaux et le rapport.
// Le travail d'UNE facture est injecté (`faire`, voir factures-reperes-refaire.js) : ce fichier n'importe ni la lecture du PDF, ni une IA, ni un secret.
// Ce que rendent les lignes et le rapport : identifiants, mots d'état, nombres. Jamais un numéro, un nom, un libellé ni un montant.
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absent de functions-plateforme/.

export const PAGE_REFAIRE_MAX = 25;
/** L'assistant travaille par pages de 10 (sa réponse reste courte, et l'appel finit loin de la coupure). */
export const PAGE_REFAIRE_ASSISTANT = 10;
/** Le budget de temps d'UN appel de la porte ou de l'assistant (la fonction est coupée à 60 s) : au-delà, le lot rend `suite` (la facture suivante) au lieu d'être coupé en route. */
export const BUDGET_REFAIRE_MS = 40000;
/** Au plus 500 identifiants dans une liste (une liste plus longue : par fournisseur ou par l'espace entier, avec le curseur). */
export const IDS_REFAIRE_MAX = 500;
export const MESSAGE_PORTEE_VIDE = 'Aucune facture dans cette portée.';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Une facture sans date se range après toutes les autres (date de remplacement, jamais montrée). */
const SANS_DATE = '0001-01-01';

/**
 * La portée d'une demande (clés de la porte, en minuscules). Une seule à la fois : { facture_id } | { ids: [...] } | { fournisseur_id } | { tout_l_espace: true }.
 * Rend { portee } ou { erreur } (mot court). Les identifiants sont mis en minuscules ; une liste sans doublon, dans l'ordre donné (l'ordre du lot reste celui de la date).
 */
export function lirePortee(d) {
  const o = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  const donnees = ['facture_id', 'ids', 'fournisseur_id', 'tout_l_espace'].filter((k) => o[k] !== undefined);
  if (donnees.length !== 1) return { erreur: donnees.length ? 'une_seule_portee' : 'portee_absente' };
  const k = donnees[0];
  const id = (v) => (typeof v === 'string' && UUID.test(v.toLowerCase()) ? v.toLowerCase() : null);
  if (k === 'facture_id') { const x = id(o.facture_id); return x ? { portee: { genre: 'facture', ids: [x] } } : { erreur: 'portee_invalide' }; }
  if (k === 'fournisseur_id') { const x = id(o.fournisseur_id); return x ? { portee: { genre: 'fournisseur', fournisseur: x } } : { erreur: 'portee_invalide' }; }
  if (k === 'tout_l_espace') return o.tout_l_espace === true ? { portee: { genre: 'espace' } } : { erreur: 'portee_invalide' };
  if (!Array.isArray(o.ids) || !o.ids.length || o.ids.length > IDS_REFAIRE_MAX) return { erreur: 'portee_invalide' };
  const ids = o.ids.map(id);
  if (ids.some((x) => x === null)) return { erreur: 'portee_invalide' };
  return { portee: { genre: 'liste', ids: [...new Set(ids)] } };
}

/** Le curseur : la date (ou SANS_DATE) et l'identifiant de la DERNIÈRE facture rendue, en clair (aucune donnée de la facture d'autre). */
export function lireSuite(suite) {
  if (suite === undefined || suite === null) return { suite: null };
  if (typeof suite !== 'string') return { erreur: 'suite_invalide' };
  const [date, id] = suite.split('|');
  if (!DATE.test(date ?? '') || !UUID.test(id ?? '')) return { erreur: 'suite_invalide' };
  return { suite: { date, id } };
}
const ecrireSuite = (date, id) => `${date}|${id}`;

// La sélection : la vue `factures` (toutes les factures de l'espace, quel que soit leur état : à traiter, agence choisie, rejetée, archivée, de test). Aucune condition d'état, aucun
// « not exists » sur les cadres ou les passages (critère A1, verrouillé par un test). La date est celle de la vue (corrigée si une personne l'a corrigée), pour l'ordre seulement.
const CLE_ORDRE = `coalesce(f.date_facture, date '${SANS_DATE}')`;
/** $1 = date du curseur (ou null), $2 = identifiant du curseur, puis les paramètres de la portée. */
const APRES = `($1::date is null or ${CLE_ORDRE} < $1::date or (${CLE_ORDRE} = $1::date and f.id > $2::uuid))`;
const FILTRES = Object.freeze({
  facture: 'f.id = any($3::uuid[])',
  liste: 'f.id = any($3::uuid[])',
  // Le fournisseur : le SIREN de la fiche du fournisseur (colonne fournisseur_siren de la vue), OU la fiche reliée à ce fournisseur.
  fournisseur: '(f.fournisseur_id = $3::uuid or (f.fournisseur_siren is not null and f.fournisseur_siren = (select fo.siren from public.fournisseurs fo where fo.id = $3::uuid)))',
  espace: 'true',
});
export const SQL_SELECTION = Object.freeze(Object.fromEntries(Object.entries(FILTRES).map(([genre, filtre]) => [genre, Object.freeze({
  page: `select f.id, to_char(${CLE_ORDRE}, 'YYYY-MM-DD') as cle_date from public.factures f where ${filtre} and ${APRES} order by ${CLE_ORDRE} desc, f.id asc limit $${genre === 'espace' ? 3 : 4}::integer`,
  compte: `select count(*)::integer as n from public.factures f where ${filtre} and ${APRES}`,
})])));

/** Les paramètres d'une requête de sélection, dans l'ordre des `$n`. */
export function parametresSelection(portee, suite, limite = null) {
  const base = [suite?.date ?? null, suite?.id ?? null];
  const propres = portee.genre === 'fournisseur' ? [portee.fournisseur] : portee.genre === 'espace' ? [] : [portee.ids];
  return limite === null ? [...base, ...propres] : [...base, ...propres, limite];
}

/**
 * Choisit UNE page de factures (lecture seule, dans la transaction `cx` de l'appelant). Rend { ids, suite, reste } : `suite` = curseur de la page suivante (null s'il n'y en a pas),
 * `reste` = factures de la portée après cette page.
 */
export async function choisirPage(cx, portee, suite, taille = PAGE_REFAIRE_MAX) {
  const t = Math.min(Math.max(1, Math.trunc(Number(taille)) || PAGE_REFAIRE_MAX), PAGE_REFAIRE_MAX);
  const S = SQL_SELECTION[portee.genre];
  const rows = (await cx.interroger(S.page, parametresSelection(portee, suite, t))).rows ?? [];
  const total = Number((await cx.interroger(S.compte, parametresSelection(portee, suite))).rows?.[0]?.n) || 0;
  const reste = Math.max(0, total - rows.length);
  const der = rows[rows.length - 1];
  return { ids: rows.map((r) => String(r.id)), cles: rows.map((r) => ecrireSuite(String(r.cle_date), String(r.id))), suite: reste > 0 && der ? ecrireSuite(String(der.cle_date), String(der.id)) : null, reste };
}

/** Les mots d'une ligne qui ne sont PAS une écriture faite (refus, rien à faire, PDF sans positions…). Une ligne n'est jamais une erreur du lot. */
export const MOTS_ECRITS = Object.freeze(['rangee']);
export const MOTS_SANS_PDF = Object.freeze(['pdf_sans_positions', 'sans_scan']);
export const MOTS_REFUSES = Object.freeze(['essai_perime', 'facture_changee', 'rien_de_sur', 'pas_dans_l_essai', 'regle_en_panne', 'deja_change']);
/** Une lecture préalable a échoué (panne, délai) : la facture n'est PAS touchée, elle sort « non traitée » avec sa raison (jamais une supposition silencieuse). */
export const MOTS_NON_TRAITES = Object.freeze(['non_traitee']);

/** Des totaux vides (mêmes clés pour le service, le lanceur et le rapport). */
export function totauxVides() {
  return { factures_vues: 0, ecrites: 0, a_ecrire: 0, sans_pdf_lisible: 0, refusees: 0, non_traitees: 0, rien_a_faire: 0, autres: 0, erreurs: 0,
    cadres_avant: 0, gagnes: 0, identiques: 0, deplaces_meme_rangee: 0, deplaces_autre_rangee: 0, perdus: 0, notes: 0, archives: 0, cadres_apres: 0, numeros_a_verifier: 0, champs_gagnes: 0 };
}
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const somme = (o) => (o && typeof o === 'object' ? Object.values(o).reduce((a, v) => a + n(v), 0) : 0);

/** Ajoute le résultat d'UNE facture aux totaux. */
export function compter(totaux, r) {
  totaux.factures_vues += 1;
  const mot = r?.lecture;
  if (MOTS_ECRITS.includes(mot)) totaux.ecrites += 1;
  else if (MOTS_SANS_PDF.includes(mot)) totaux.sans_pdf_lisible += 1;
  else if (MOTS_REFUSES.includes(mot)) totaux.refusees += 1;
  else if (MOTS_NON_TRAITES.includes(mot)) totaux.non_traitees += 1;
  else if (mot === 'rien_a_faire') totaux.rien_a_faire += 1;
  else if (mot === 'essai') totaux[r.a_ecrire === true ? 'a_ecrire' : 'rien_a_faire'] += 1;
  else totaux.autres += 1;
  totaux.cadres_avant += somme(r?.avant);
  for (const k of ['gagnes', 'identiques', 'deplaces_meme_rangee', 'deplaces_autre_rangee', 'perdus', 'notes', 'archives']) totaux[k] += n(r?.[k]);
  totaux.cadres_apres += r?.apres ? somme(r.apres) : somme(r?.avant);
  // C2a : les factures dont le numéro rangé est à vérifier (raison nommée, comptage seulement).
  if (Array.isArray(r?.numero_a_verifier) && r.numero_a_verifier.length) totaux.numeros_a_verifier += 1;
  // CAD : les cadres de date et de totaux gagnés, à part (ils ne sont pas dans `gagnes`, qui compte les lignes et les bons).
  totaux.champs_gagnes += Object.values(r?.champs ?? {}).filter((x) => x === 'gagne').length;
  return totaux;
}

/**
 * UNE page du lot : { cx (lecture seule déjà ouverte) → choisirPage }, puis chaque facture l'une après l'autre par `faire(factureId)`.
 * `choisir()` : async → { ids, suite, reste } ; `faire(factureId)` : async → la ligne de la facture (mot `lecture`, nombres) ; une exception = erreur INATTENDUE : le lot s'arrête et
 * le curseur repart de cette facture (rien n'est sauté). `journal(ligne)` : une ligne pour le terminal (identifiant, mot, nombres).
 * `budgetMs` (porte, assistant : BUDGET_REFAIRE_MS ; le lanceur : sans limite) : une fois dépassé, plus aucune facture n'est commencée ; le lot rend `suite` = la dernière facture FAITE
 * (`arret: 'page'`, `coupe: 'budget'`) : l'appel suivant reprend juste après, rien n'est sauté ni fait deux fois.
 * Rend { lignes, totaux, suite, reste, arret, code?, coupe? }.
 */
export async function refaireLot({ choisir, faire, journal = () => {}, suiteDepart = null, budgetMs = Infinity, maintenant = Date.now }) {
  const debut = maintenant();
  const page = await choisir();
  const totaux = totauxVides();
  const lignes = [];
  if (!page.ids.length) return { lignes, totaux, suite: null, reste: 0, arret: 'vide', phrase: MESSAGE_PORTEE_VIDE };
  // `suiteDepart` (texte du curseur reçu) : si la première facture est en erreur, la reprise repart du même endroit.
  for (const [i, id] of page.ids.entries()) {
    if (i > 0 && maintenant() - debut >= budgetMs) {
      const suite = page.cles?.[i - 1] ?? null;
      return { lignes, totaux, suite, reste: page.reste + page.ids.length - i, arret: suite ? 'page' : 'erreur', coupe: 'budget' };
    }
    let r;
    try {
      r = await faire(id);
    } catch (e) {
      const code = String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40);
      totaux.factures_vues += 1;
      totaux.erreurs += 1;
      lignes.push({ facture_id: id, lecture: 'erreur', code });
      journal(`${id} erreur (${code}) : le lot s'arrête.`);
      // Reprise : la facture en erreur est la PREMIÈRE de la page suivante (le curseur pointe sur celle d'avant, ou sur le départ de cette page) : rien n'est sauté.
      return { lignes, totaux, suite: i > 0 ? (page.cles?.[i - 1] ?? null) : suiteDepart, reprendre_a: id, reste: page.reste + page.ids.length - i, arret: 'erreur', code };
    }
    lignes.push({ ...r, facture_id: id });
    compter(totaux, r);
    journal(ligneTerminal(id, r));
    if (r?.lecture === 'essai' && (n(r.deplaces_meme_rangee) + n(r.deplaces_autre_rangee) + n(r.perdus)) > 0) for (const l of lignesDetail(r.detail)) journal(l);
  }
  return { lignes, totaux, suite: page.suite, reste: page.reste, arret: page.suite ? 'page' : 'fin' };
}

/** Une ligne pour le terminal : identifiant, état, mot, nombres. */
export function ligneTerminal(id, r) {
  const parts = [`${id}`, r?.etat ?? '-', r?.lecture ?? '-'];
  if (r && r.gagnes !== undefined) parts.push(`gagnés ${n(r.gagnes)}`, `identiques ${n(r.identiques)}`, `déplacés ${n(r.deplaces_meme_rangee)}+${n(r.deplaces_autre_rangee)}`, `perdus ${n(r.perdus)}`, `numéro ${r.numero ?? 'aucun'}`);
  if (r?.champs) parts.push(`date et totaux ${Object.entries(r.champs).map(([k, v]) => `${k} ${v}${r.champs_a_verifier?.[k] ? ` (${r.champs_a_verifier[k]})` : ''}`).join(', ')}`);
  if (r && r.notes !== undefined) parts.push(`posés ${n(r.notes)}`, `archivés ${n(r.archives)}`);
  if (r?.raison) parts.push(`raison ${r.raison}`);
  if (Array.isArray(r?.numero_a_verifier) && r.numero_a_verifier.length) parts.push(`numéro à vérifier (${r.numero_a_verifier.join(', ')})`);
  return parts.join(' · ');
}

/**
 * Le rapport d'un lancement (fichier HORS du dépôt) : JSON, une ligne par facture (identifiants, mots, nombres), puis les TOTAUX en dernier.
 * Il sert aussi d'« essai » pour un lancement qui déplace ou retire (lireRapportEssai).
 */
export function texteRapport({ quoi = 'cadres refaits', essai, niveau, lignes_seulement = false, portee, lignes, totaux, arret, reprendre_a = null, lot = null, lot_defait = null, code = null },
  { le = new Date().toISOString() } = {}) {
  const sortie = { quoi, essai: essai === true, niveau, ...(lignes_seulement ? { lignes_seulement: true } : {}), portee: portee?.genre ?? null, lot, ...(lot_defait ? { lot_defait } : {}), le, arret, ...(reprendre_a ? { reprendre_a } : {}), ...(code ? { code } : {}), lignes, totaux };
  return `${JSON.stringify(sortie, null, 1)}\n`;
}

/**
 * Relit le rapport d'un ESSAI : Map facture_id → { gagnes, deplaces, perdus, empreinte? } (les nombres et le détail cadre par cadre que le lancement doit retrouver, sinon « essai_perime »).
 * Rend { attendus } ou { erreur } (rien n'est lancé).
 */
export function lireRapportEssai(texte) {
  let o;
  try { o = JSON.parse(String(texte ?? '')); } catch { return { erreur: 'Le rapport d\'essai est illisible : rien n\'a été lancé.' }; }
  if (!o || o.quoi !== 'cadres refaits' || o.essai !== true || !Array.isArray(o.lignes)) return { erreur: 'Ce fichier n\'est pas le rapport d\'un ESSAI de « refaire les cadres » : rien n\'a été lancé.' };
  const attendus = new Map();
  for (const l of o.lignes) {
    if (!l || typeof l.facture_id !== 'string' || !UUID.test(l.facture_id) || l.lecture !== 'essai') continue;
    attendus.set(l.facture_id, { gagnes: n(l.gagnes), deplaces: n(l.deplaces_meme_rangee) + n(l.deplaces_autre_rangee), perdus: n(l.perdus),
      ...(typeof l.empreinte === 'string' && EMPREINTE.test(l.empreinte) ? { empreinte: l.empreinte } : {}) });
  }
  return { attendus };
}
const EMPREINTE = /^[0-9a-f]{16}$/;

/**
 * Relit le rapport d'un lancement ÉCRIT (pour le DÉFAIRE) : { lot, factures: [{ facture_id, poses, archives_ids }] } (seules les factures écrites, `rangee`, qui portent leurs
 * identifiants), ou { erreur }. Le lot est celui du rapport : chaque ligne doit porter le même.
 */
export function lireRapportLot(texte) {
  let o;
  try { o = JSON.parse(String(texte ?? '')); } catch { return { erreur: 'Le rapport du lot est illisible : rien n\'a été lancé.' }; }
  if (!o || o.quoi !== 'cadres refaits' || o.essai !== false || typeof o.lot !== 'string' || !o.lot || !Array.isArray(o.lignes)) {
    return { erreur: 'Ce fichier n\'est pas le rapport d\'un lancement ÉCRIT de « refaire les cadres » (avec son lot) : rien n\'a été lancé.' };
  }
  const ids = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && UUID.test(x));
  const factures = [];
  for (const l of o.lignes) {
    if (!l || l.lecture !== 'rangee' || typeof l.facture_id !== 'string' || !UUID.test(l.facture_id)) continue;
    if (l.lot !== o.lot || !ids(l.poses) || !ids(l.archives_ids)) return { erreur: `La ligne de ${l.facture_id} ne porte pas les identifiants du lot : rien n'a été lancé.` };
    if (l.poses.length || l.archives_ids.length) factures.push({ facture_id: l.facture_id, poses: l.poses, archives_ids: l.archives_ids });
  }
  return { lot: o.lot, factures };
}

/**
 * La ligne du terminal d'UNE facture défaite (ou de son essai) : les VRAIS nombres de l'écriture (tous les cadres actifs archivés, ceux reposés en copie), puis leur détail.
 * 22/12/2026 : l'ancienne ligne « à archiver 1 · à reposer 0 » cachait que l'écriture archivait les 28 cadres de la facture et en reposait 27.
 */
export function ligneDefaire(id, r) {
  const n = (v) => Number(v) || 0;
  const d = r?.dont_poses_du_lot === undefined ? ''
    : ` (dont ${n(r.dont_poses_du_lot)} posé(s) par le lot) · à reposer en copie, nouveaux identifiants ${n(r.a_reposer)} (dont ${n(r.dont_archives_du_lot)} archivé(s) par le lot, `
      + `${n(r.recrees_a_l_identique)} recréé(s) à l'identique)`;
  return `${id} · ${r?.lecture}${r?.raison ? ` (${r.raison})` : ''} · à archiver ${n(r?.a_archiver)}${d || ` · à reposer ${n(r?.a_reposer)}`}${r?.sans_ligne ? ` · sans ligne ${r.sans_ligne}` : ''}`;
}

/** Le cadre proposé, ligne par ligne, pour le terminal : « nature position · classe · avant → proposé » (page et fractions de page ; aucun texte de la facture). */
export function lignesDetail(detail) {
  const c = (x) => (x ? `p${x.page} (x ${x.x}, y ${x.y}, ${x.largeur} × ${x.hauteur})` : 'aucun');
  return (Array.isArray(detail) ? detail : []).map((d) => `    ${d.nature} ${d.position} · ${d.classe} · ${c(d.avant)} → ${c(d.apres)}`);
}
