// MCP1-B (19/12/2026) : la « règle des listes » écrite UNE fois. Toute liste offerte par le MCP se trie, se filtre, se pagine d'office : cet outil commun fabrique le socle
// (limite, page, tri, sens, date_du/date_au, montant_min/montant_max, compter, champs), contrôle une demande avec des messages français qui disent quoi corriger (I4),
// découpe une page et résume (nombre, total). Fichier PUR : zod seulement, AUCUN import de base/, partage/ ni coeur/ (le dossier mcp/ est copié chez les clients).
// Un outil déclare `liste: { tris, champDate?, champMontant?, champsAutorises, champsParDefaut, limiteDefaut, limiteMax, exemple, ... }` (voir liste-factures.js).
import { z } from 'zod';

/** Erreur de demande : son nom commence par « Erreur », donc l'assistant la lit telle quelle (mcp/gestionnaire.js). */
export class ErreurParametre extends Error {
  constructor(message, parametre) { super(message); this.name = 'ErreurParametre'; this.parametre = parametre; }
}

/** Les réglages du socle (noms identiques à ceux de l'adresse de l'écran, brief AM3). */
export const REGLAGES_SOCLE = Object.freeze(['limite', 'page', 'tri', 'sens', 'date_du', 'date_au', 'montant_min', 'montant_max', 'compter', 'champs']);
export const PLAFOND_LECTURE = 10_000;   // au-delà, la lecture s'arrête et la réponse le dit (incomplet)
export const ECART_MAX_JOURS = 3660;     // période demandée : 10 ans au plus
export const DATE_MIN = '2000-01-01';
export const DATE_MAX = '2100-12-31';
export const MONTANT_MAX_ABS = 10_000_000;

/** Une valeur reçue, courte et lisible (jamais un texte immense dans un message). */
export function montrer(valeur) {
  let t;
  try { t = typeof valeur === 'string' ? `« ${valeur} »` : JSON.stringify(valeur); } catch { t = String(valeur); }
  if (t === undefined) t = String(valeur);
  return t.length > 40 ? `${t.slice(0, 37)}…` : t;
}

/** I4 : refus qui cite le réglage, la valeur reçue, les valeurs possibles et un exemple. Lève toujours. */
export function refuser(parametre, valeur, autorises, exemple) {
  const possibles = Array.isArray(autorises) ? autorises.join(', ') : String(autorises);
  const nom = String(parametre).length > 40 ? `${String(parametre).slice(0, 37)}…` : parametre;
  throw new ErreurParametre(`Réglage « ${nom} » refusé : valeur reçue ${montrer(valeur)}. Valeurs possibles : ${possibles}. Exemple : ${exemple}.`, parametre);
}

const dateReelle = (t) => {
  if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const [a, m, j] = t.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j;
};
const jours = (t) => Date.UTC(...t.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))) / 86_400_000;

/**
 * Fabrique les outils d'une liste d'après sa déclaration :
 *   { tris: [ids], sensNaturel: { id: 'asc'|'desc' }, champDate?: texte, champMontant?: texte, champsAutorises: [...], champsParDefaut: [...] | null, limiteDefaut, limiteMax,
 *     exemple: texte d'un appel valable, specifiques?: [noms des réglages propres à l'outil], controlesSpecifiques?: (args) => void }
 * Rend { declaration, schema (champs zod du socle, SANS les réglages propres à l'outil), valider(args), cles }.
 */
export function creerParametresListe(declaration) {
  const d = Object.freeze({ champDate: null, champMontant: null, specifiques: [], controlesSpecifiques: null, ...declaration });
  const exemple = d.exemple;
  const cles = [...REGLAGES_SOCLE.filter((c) => (c !== 'date_du' && c !== 'date_au') || d.champDate).filter((c) => (c !== 'montant_min' && c !== 'montant_max') || d.champMontant), ...d.specifiques];

  const schema = {
    limite: z.number().int().min(1).max(d.limiteMax).optional().describe(`Lignes par page (1 à ${d.limiteMax}, défaut ${d.limiteDefaut}).`),
    page: z.number().int().min(1).max(10000).optional().describe('Numéro de page (1 par défaut).'),
    tri: z.string().max(40).optional().describe(`Tri : ${d.tris.join(', ')}.`),
    sens: z.string().max(10).optional().describe('asc ou desc (avec tri ; défaut : le sens habituel de la colonne).'),
    ...(d.champDate ? {
      date_du: z.string().max(20).optional().describe(`${d.champDate}, à partir de ce jour inclus (AAAA-MM-JJ).`),
      date_au: z.string().max(20).optional().describe('Jusqu\'à ce jour inclus (AAAA-MM-JJ).'),
    } : {}),
    ...(d.champMontant ? {
      montant_min: z.union([z.number(), z.string().max(30)]).optional().describe(`${d.champMontant}, au moins (euros, un nombre).`),
      montant_max: z.union([z.number(), z.string().max(30)]).optional().describe('Au plus (euros, un nombre).'),
    } : {}),
    compter: z.boolean().optional().describe('Vrai : renvoie seulement le nombre et le total, sans lister.'),
    champs: z.array(z.string().max(40)).max(40).optional().describe('Champs à rendre (liste légère par défaut).'),
  };

  /** Contrôle une demande et rend les réglages du socle, normalisés. `args` : tout ce que l'outil a reçu (sans l'e-mail). Lève ErreurParametre. */
  function valider(args = {}) {
    if (args === null || typeof args !== 'object' || Array.isArray(args)) refuser('arguments', args, 'un objet de réglages', exemple);
    for (const nom of Object.keys(args)) {
      if (args[nom] === undefined) continue;
      if (!cles.includes(nom)) refuser(nom, args[nom], cles, exemple);
    }
    const a = Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined));
    const r = { limite: d.limiteDefaut, page: 1, tri: null, sens: null, dateDu: null, dateAu: null, montantMin: null, montantMax: null, compter: false, champs: null };

    if ('limite' in a) {
      if (!Number.isInteger(a.limite) || a.limite < 1 || a.limite > d.limiteMax) refuser('limite', a.limite, `un entier de 1 à ${d.limiteMax}`, '{ "limite": 20 }');
      r.limite = a.limite;
    }
    if ('page' in a) {
      if (!Number.isInteger(a.page) || a.page < 1 || a.page > 10000) refuser('page', a.page, 'un entier de 1 à 10000', '{ "page": 2 }');
      r.page = a.page;
    }
    if ('tri' in a) {
      if (typeof a.tri !== 'string' || !d.tris.includes(a.tri)) refuser('tri', a.tri, d.tris, exemple);
      r.tri = a.tri;
    }
    if ('sens' in a) {
      if (r.tri === null) throw new ErreurParametre(`Réglage « sens » refusé : il faut aussi « tri ». Valeurs possibles de tri : ${d.tris.join(', ')}. Exemple : { "tri": "${d.tris[0]}", "sens": "asc" }.`, 'sens');
      if (a.sens !== 'asc' && a.sens !== 'desc') refuser('sens', a.sens, ['asc', 'desc'], `{ "tri": "${r.tri}", "sens": "desc" }`);
      r.sens = a.sens;
    }
    if (d.champDate) {
      for (const [nom, cle] of [['date_du', 'dateDu'], ['date_au', 'dateAu']]) {
        if (!(nom in a)) continue;
        const v = a[nom];
        if (!dateReelle(v) || v < DATE_MIN || v > DATE_MAX) refuser(nom, v, `une vraie date AAAA-MM-JJ entre ${DATE_MIN} et ${DATE_MAX}`, `{ "${nom}": "2026-11-30" }`);
        r[cle] = v;
      }
      if (r.dateDu && r.dateAu) {
        if (r.dateDu > r.dateAu) throw new ErreurParametre(`Réglage « date_du » refusé : ${montrer(r.dateDu)} est après date_au ${montrer(r.dateAu)}. Mets la plus ancienne date dans date_du. Exemple : { "date_du": "2026-11-01", "date_au": "2026-11-30" }.`, 'date_du');
        if (jours(r.dateAu) - jours(r.dateDu) > ECART_MAX_JOURS) throw new ErreurParametre(`Réglage « date_au » refusé : la période de ${montrer(r.dateDu)} à ${montrer(r.dateAu)} dépasse ${ECART_MAX_JOURS} jours (10 ans). Demande une période plus courte. Exemple : { "date_du": "2026-01-01", "date_au": "2026-12-31" }.`, 'date_au');
      }
    }
    if (d.champMontant) {
      for (const [nom, cle] of [['montant_min', 'montantMin'], ['montant_max', 'montantMax']]) {
        if (!(nom in a)) continue;
        const v = a[nom];
        const ok = typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MONTANT_MAX_ABS && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
        if (!ok) refuser(nom, v, `un nombre en euros (pas un texte), au centime, de −${MONTANT_MAX_ABS.toLocaleString('fr-FR')} à ${MONTANT_MAX_ABS.toLocaleString('fr-FR')}`, `{ "${nom}": 500 }`);
        r[cle] = v;
      }
      if (r.montantMin !== null && r.montantMax !== null && r.montantMin > r.montantMax) {
        throw new ErreurParametre(`Réglage « montant_min » refusé : ${montrer(r.montantMin)} est plus grand que montant_max ${montrer(r.montantMax)}. Exemple : { "montant_min": 100, "montant_max": 500 }.`, 'montant_min');
      }
    }
    if ('compter' in a) {
      if (typeof a.compter !== 'boolean') refuser('compter', a.compter, ['true', 'false'], '{ "compter": true }');
      r.compter = a.compter;
    }
    if ('champs' in a) {
      if (!Array.isArray(a.champs) || a.champs.length === 0) refuser('champs', a.champs, d.champsAutorises, `{ "champs": ["${d.champsAutorises[0]}", "${d.champsAutorises[1] ?? d.champsAutorises[0]}"] }`);
      for (const c of a.champs) if (typeof c !== 'string' || !d.champsAutorises.includes(c)) refuser('champs', c, d.champsAutorises, `{ "champs": ["${d.champsAutorises[0]}", "${d.champsAutorises[1] ?? d.champsAutorises[0]}"] }`);
      r.champs = [...new Set(a.champs)];
    }
    if (r.compter) {
      const gene = ['page', 'limite', 'champs'].find((c) => c in a);
      if (gene) throw new ErreurParametre(`Réglage « compter » refusé avec « ${gene} » : compter rend seulement le nombre et le total, sans lister. Retire « ${gene} » ou « compter ». Exemple : { "compter": true }.`, 'compter');
    }
    d.controlesSpecifiques?.(a, r);
    r.demandeAvancee = r.tri !== null || r.dateDu !== null || r.dateAu !== null || r.montantMin !== null || r.montantMax !== null || r.compter;
    return r;
  }

  return Object.freeze({ declaration: d, schema, valider, cles });
}

/** Une page d'une liste déjà triée : { page, lignes, debut, incomplet, pageSuivante }. `page` hors limites : liste vide. Pure. */
export function decouperPage(lignes, limite, page) {
  const debut = (Math.max(1, page) - 1) * limite;
  const morceau = lignes.slice(debut, debut + limite);
  const incomplet = debut + morceau.length < lignes.length;
  return { page, lignes: morceau, debut, incomplet, pageSuivante: incomplet ? page + 1 : null };
}

/** Le nombre et le total (en centimes entiers : jamais d'addition de nombres à virgule) d'une liste. `centimes(ligne)` rend un entier. Pure. */
export function resumer(lignes, centimes = null) {
  return { nombre: lignes.length, ...(centimes ? { centimes: lignes.reduce((s, l) => s + centimes(l), 0) } : {}) };
}

/** Garde les champs demandés (et toujours `id`) ; `champs` null : la ligne telle quelle. Pure. */
export function garderChamps(ligne, champs) {
  if (!champs) return ligne;
  return Object.fromEntries(Object.entries(ligne).filter(([k]) => k === 'id' || champs.includes(k)));
}
