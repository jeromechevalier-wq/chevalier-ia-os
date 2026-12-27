// Réglages > « Lecture IA » (PR R-C2, 16/12/2026) : la LOGIQUE PURE de l'écran « Taux de réussite de la lecture IA » (aucun réseau, aucun document).
// Le chiffre affiché est TOUJOURS celui que rend le serveur (`taux_reussite_pct`, `niveau`, `compteurs`, statuts) : ce fichier ne recalcule rien, il met en forme.
// Couleur jamais seule : chaque repère a un MOT et un SYMBOLE (✓ bon, ● à surveiller, ▲ trop bas). Aucun prénom, aucun nom de fournisseur écrit ici.
// Vérifié par tests/lecture-ia-logique.test.js.
import { dateFr as dateFrCommune } from './formats-communs.js';

/** Les repères de réussite (même mots que la légende et que l'assistant) : `classe` sert seulement à la couleur. */
export const NIVEAUX = Object.freeze({
  vert: Object.freeze({ mot: 'bon', symbole: '✓', classe: 'li-vert' }),
  orange: Object.freeze({ mot: 'à surveiller', symbole: '●', classe: 'li-orange' }),
  rouge: Object.freeze({ mot: 'trop bas', symbole: '▲', classe: 'li-rouge' }),
});
export const LEGENDE = '✓ bon 95 % et plus · ● à surveiller 90 à 95 % · ▲ trop bas moins de 90 % · – ⓘ moins de 5 lectures';
export const TITRE = 'Taux de réussite de la lecture IA';

/** Les périodes proposées (mois civils, le mois en cours compris). 3 mois = la période par défaut du serveur (rien n'est envoyé). */
export const PERIODES = Object.freeze([
  Object.freeze({ mois: 1, libelle: '1 mois' }), Object.freeze({ mois: 3, libelle: '3 derniers mois' }),
  Object.freeze({ mois: 6, libelle: '6 mois' }), Object.freeze({ mois: 12, libelle: '12 mois' }),
]);
export const POURQUOI = Object.freeze([
  Object.freeze({ code: 'ia_trompee', libelle: 'L’IA s’est trompée' }), Object.freeze({ code: 'autre', libelle: 'Autre' }), Object.freeze({ code: 'toutes', libelle: 'Toutes' }),
]);

/** Les textes fixes de l'écran (cas vides, erreurs). Les textes « donnée manquante » viennent du serveur (`message`) quand il les rend. */
export const TEXTES = Object.freeze({
  aucune_correction: 'Aucune correction sur cette période.',
  aucune_erreur: 'Aucune erreur connue pour l’instant.',
  rien_a_regarder: 'Aucun écart à regarder : tout est traité.',
  aucun_traite: 'Aucun écart traité sur cette période.',
  lecture_impossible: 'La lecture n’a pas pu être faite.',
  supabase: 'Pas de mesure ici : la lecture des factures de cet espace ne passe pas par la porte de la base.',
  liste_coupee: 'Liste coupée à 200 écarts : resserre la période.',
  cas_coupes: 'Liste coupée : seuls les 200 cas les plus récents sont montrés.',
  fournisseur_inconnu: 'Fournisseur non reconnu sur ce document.',
  tous_fournisseurs_inconnu: 'tous les fournisseurs (le fournisseur n’a pas été reconnu)',
  ecart_hors_lecture: 'Cet écart n’est pas dans les corrections des 12 derniers mois.',
  rattaches_illisibles: 'Les écarts rattachés n’ont pas pu être lus : réessaie avec « Actualiser ».',
  pas_assez: 'Pas assez de données',
  aide_en_ligne: 'Le jour où le correctif tourne pour de vrai, pas le jour de la fusion. Sans date, l’erreur reste « ouverte ».',
});

/** La route d'une facture d'achat, pour « Voir » d'un écart rattaché (la fiche d'une erreur ne rend pas l'adresse) : la même que `ouvrir.route` du serveur. */
export const ROUTE_FACTURE = 'achatsfactures/examiner';

/** « 99,6 % » : toujours une décimale (94 → « 94,0 % »), virgule française. Rien d'autre qu'un nombre fini : null. */
export function texteTaux(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return null;
  return `${pct.toFixed(1).replace('.', ',')} %`;
}

/** Le repère d'un niveau rendu par le serveur ; 'insuffisant' ou inconnu : null (la case montre « – ⓘ »). */
export const repere = (niveau) => (Object.hasOwn(NIVEAUX, niveau) ? NIVEAUX[niveau] : null);

/** Une valeur du serveur est-elle une « donnée manquante » ({ valeur: null, raison, message }) ? */
export const estManquant = (v) => v !== null && typeof v === 'object' && v.valeur === null && typeof v.raison === 'string';

/** Coupe un nom long avec « … » (le nom complet va dans `title`). */
export function couperNom(nom, max = 34) {
  const t = String(nom ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Le nom d'un fournisseur d'une ligne du serveur : son libellé, sinon null (fournisseur non reconnu, ou fiche sans nom). */
export const nomEntite = (entite) => (entite && !estManquant(entite) && typeof entite.libelle === 'string' && entite.libelle.trim() ? entite.libelle.trim() : null);

/**
 * Le tableau « par fournisseur » : les fournisseurs du plus grand nombre d'écarts au plus petit, puis par nom ; un fournisseur non reconnu en dernier.
 * Dans un fournisseur, l'ordre des champs du serveur est gardé. Rien n'est retiré. Rend un NOUVEAU tableau.
 */
export function trierParFournisseur(lignes) {
  const cle = (l) => (estManquant(l.entite) ? '\u0000inconnu' : String(l.entite?.id ?? ''));
  const groupes = new Map();
  lignes.forEach((l, i) => {
    const k = cle(l);
    if (!groupes.has(k)) groupes.set(k, { inconnu: estManquant(l.entite), nom: nomEntite(l.entite) ?? '', total: 0, lignes: [] });
    const g = groupes.get(k);
    g.total += Number.isInteger(l.nb_ecarts) ? l.nb_ecarts : 0;
    g.lignes.push({ l, i });
  });
  return [...groupes.values()]
    .sort((a, b) => (a.inconnu - b.inconnu) || (b.total - a.total) || a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }))
    .flatMap((g) => g.lignes.sort((x, y) => x.i - y.i).map((x) => x.l));
}

/** « jj/mm » d'un jour `AAAA-MM-JJ` (lu tel quel) ou d'un instant ISO (jour de Paris). Rien de lisible : null. */
export function jourMois(v) {
  if (typeof v !== 'string' || !v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[3]}/${m[2]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' });
}

/** « jj/mm/aaaa » saisi → « AAAA-MM-JJ » (une date qui existe) ; vide → null ; illisible → undefined. */
export function lireJourSaisi(t) {
  const s = String(t ?? '').trim();
  if (!s) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!m) return undefined;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : undefined;
}
/** « AAAA-MM-JJ » → « jj/mm/aaaa » (pour pré-remplir). */
export const jourSaisi = (iso) => (typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? dateFrCommune(iso) : '');

/** Le décalage de Paris (minutes) à un instant : même méthode que le serveur (ecarts-lecture-taux.js), heure d'été comprise. */
function decalageParis(ms) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
  const g = (t) => Number(p.find((x) => x.type === t).value);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(ms / 1000) * 1000) / 60000);
}
function debutMoisParis(annee, mois0) {
  const naif = Date.UTC(annee, mois0, 1);
  let t = naif - decalageParis(naif) * 60000;
  t = naif - decalageParis(t) * 60000;
  return t;
}
/**
 * La période envoyée au serveur pour `mois` mois civils de Paris (le mois en cours compris) : { du, au } en ISO. 3 mois : {} (le serveur prend sa période par défaut,
 * la même que l'assistant).
 */
export function periodePour(mois, maintenantMs = Date.now()) {
  if (mois === 3) return {};
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric' }).formatToParts(new Date(maintenantMs));
  const annee = Number(p.find((x) => x.type === 'year').value);
  const mois0 = Number(p.find((x) => x.type === 'month').value) - 1;
  return { du: new Date(debutMoisParis(annee, mois0 - (mois - 1))).toISOString(), au: new Date(debutMoisParis(annee, mois0 + 1)).toISOString() };
}

/** Les gestes d'acquittement d'un écart : mot, symbole et texte « … le jj/mm ». `remis_a_regarder` n'est jamais affiché comme un état. */
export const GESTES = Object.freeze({
  resolu: Object.freeze({ bouton: 'Résolu', symbole: '✓' }),
  ignore: Object.freeze({ bouton: 'Ignoré', symbole: '–' }),
  pris_en_compte: Object.freeze({ bouton: 'Pris en compte', symbole: '◆' }),
});
/** « ✓ Résolu le 14/12 » (le suivi d'un écart traité, sans rattachement). */
export function texteSuivi(suivi) {
  const g = suivi && Object.hasOwn(GESTES, suivi.geste) ? GESTES[suivi.geste] : null;
  if (!g) return null;
  const j = jourMois(suivi.le);
  return `${g.symbole} ${g.bouton}${j ? ` le ${j}` : ''}`;
}

/** Pourquoi un écart ne compte pas dans le taux (codes de la vue du serveur), en peu de mots : « ne compte pas : … ». */
const RAISONS = Object.freeze({
  facture_de_test: 'facture de test',
  non_en_vigueur: 'correction annulée ensuite',
  valeur_lue_inconnue: 'valeur lue inconnue',
  ligne_ajoutee: 'ligne ajoutée à la main',
  cause_autre: '« Autre »',
  date_de_lecture_inconnue: 'date de lecture inconnue',
});
export const texteNonCompte = (code) => (typeof code === 'string' && code ? `ne compte pas : ${RAISONS[code] ?? code.replace(/_/g, ' ')}` : null);

/** « à l'écran » / « par l'assistant » d'après le « par où » de la correction ; inconnu : null. */
export function texteParOu(parOu) {
  if (parOu === 'ecran') return 'à l’écran';
  if (typeof parOu === 'string' && parOu.startsWith('assistant')) return 'par l’assistant';
  return null;
}

/** La petite référence d'un écart (8 premiers caractères), la même que voit l'assistant. */
export const reference = (id) => `réf. ${String(id ?? '').slice(0, 8)}`;

/** Le statut d'une erreur connue (objet `statut` du serveur : { code, mot, symbole }) : « ▲ Revenue (1 fois) », « – Ignorée »… Le mot vient du serveur. */
export function texteStatut(erreur) {
  const s = erreur?.statut;
  if (!s || typeof s.mot !== 'string') return '';
  const fois = s.code === 'reapparue' && Number.isInteger(erreur.nb_recidives) && erreur.nb_recidives > 0 ? ` (${erreur.nb_recidives} fois)` : '';
  return `${s.symbole ?? ''} ${s.mot}${fois}`.trim();
}

/** Le bandeau rouge : une ligne par erreur de l'alerte (3 au plus, puis « et N autres »). `erreurs` = la liste du registre (pour le libellé et les dates). */
export function lignesBandeau(alerte, erreurs = []) {
  const numeros = Array.isArray(alerte?.numeros) ? alerte.numeros : [];
  const parNumero = new Map(erreurs.map((e) => [e.numero, e]));
  const lignes = numeros.slice(0, 3).map((n) => {
    const e = parNumero.get(n);
    const date = e && typeof e.mis_en_ligne_le === 'string' ? jourMois(e.mis_en_ligne_le) : null;
    const cas = e && Number.isInteger(e.nb_cas_apres_correctif) ? e.nb_cas_apres_correctif : null;
    const debut = `▲ E${n}${e?.libelle ? ` « ${e.libelle} »` : ''} est revenue${date ? ` après sa correction du ${date}` : ''}`;
    const suite = cas !== null && date ? ` : ${cas} cas lu${cas > 1 ? 's' : ''} après le ${date}.` : '.';
    return { numero: n, texte: `${debut}${suite}` };
  });
  return { lignes, autres: Math.max(numeros.length - lignes.length, 0) };
}

/**
 * La frise d'une erreur (fiche du serveur : { erreur, cycles, gestes }), du plus ancien au plus récent. Chaque étape : { symbole, texte, manque?, noterDate? }.
 * `manque` : un « – ⓘ » à poser avec sa bulle (texte du serveur) ; `noterDate` : le correctif en vigueur n'a pas de date de mise en ligne (bouton « Noter la date »).
 */
export function frise(fiche) {
  const e = fiche?.erreur ?? {};
  const gestes = Array.isArray(fiche?.gestes) ? fiche.gestes : [];
  const cycles = Array.isArray(fiche?.cycles) ? fiche.cycles : [];
  const etapes = [{ symbole: '●', texte: `Détectée le ${jourMois(e.detectee_le) ?? '–'} · ${Number(e.nb_cas ?? 0)} cas`, geste: 'detectee' }];
  const dernierCorrectif = gestes.map((g, i) => ({ g, i })).filter(({ g }) => g.geste === 'correctif_note').at(-1)?.i ?? -1;
  let revenues = 0;
  gestes.forEach((g, i) => {
    const j = jourMois(g.quand) ?? '–';
    const phrase = g.description ? ` · « ${g.description} »` : '';
    if (g.geste === 'correctif_note') {
      const ref = g.correctif_ref ? ` · ${g.correctif_ref}` : '';
      if (g.mis_en_ligne_le) etapes.push({ symbole: '✓', texte: `Corrigée, en ligne le ${jourMois(g.mis_en_ligne_le)}${ref}${phrase}`, geste: g.geste });
      else {
        // Le « – ⓘ » et « Noter la date » ne valent que pour le correctif en vigueur, quand le SERVEUR dit que sa date manque (son message, jamais un texte inventé).
        const manqueDate = i === dernierCorrectif && estManquant(e.mis_en_ligne_le) ? e.mis_en_ligne_le : null;
        etapes.push({ symbole: '✓', texte: `Correctif noté le ${j}${ref}${phrase}${manqueDate ? ' · En ligne le :' : ''}`, geste: g.geste,
          ...(manqueDate ? { manque: manqueDate.message, noterDate: manqueDate.raison === 'mise_en_ligne_inconnue' } : {}) });
      }
    } else if (g.geste === 'reapparue') {
      const c = cycles[revenues];
      revenues += 1;
      const n = c && Number.isInteger(c.nb_cas_reapparus) ? c.nb_cas_reapparus : null;
      const apres = c && typeof c.mis_en_ligne_le === 'string' ? jourMois(c.mis_en_ligne_le) : null;
      etapes.push({ symbole: '▲', texte: `Revenue le ${j}${n !== null && apres ? ` · ${n} cas lu${n > 1 ? 's' : ''} après le ${apres}` : ''}`, geste: g.geste });
    } else if (g.geste === 'pris_en_compte') etapes.push({ symbole: '◆', texte: `Prise en compte le ${j}${phrase}`, geste: g.geste });
    else if (g.geste === 'classee_sans_suite') etapes.push({ symbole: '–', texte: `Ignorée le ${j}${phrase}`, geste: g.geste });
    else if (g.geste === 'rouverte') etapes.push({ symbole: '↺', texte: `Rouverte le ${j}${phrase}`, geste: g.geste });
  });
  return etapes;
}

/** L'erreur peut-elle être « prise en compte » ? Rend null si oui, sinon la raison (bouton grisé avec sa raison, jamais caché). */
export function raisonPasPriseEnCompte(erreur) {
  const code = erreur?.statut?.code;
  if (code === 'corrigee') return 'Cette erreur est corrigée : rien à prendre en compte.';
  if (code === 'classee_sans_suite') return 'Cette erreur est ignorée : rouvre-la d’abord.';
  if (erreur?.prise_en_compte_le) return 'Déjà prise en compte.';
  return null;
}
/** L'erreur peut-elle être rouverte ? (ignorée, ou un correctif noté) */
export const peutRouvrir = (erreur) => erreur?.statut?.code === 'classee_sans_suite' || (erreur?.correctif && !estManquant(erreur.correctif));
