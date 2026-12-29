// Connecteur d'ENVOI d'un logiciel de chantier par son connecteur d'assistant (MCP). Même interface que envoi-factice.js. Seul endroit qui connaît ses outils et ses champs.
// LISTE FERMÉE de trois outils : un qui écrit (l'import d'une facture), deux qui relisent. Tout autre nom lève avant tout appel réseau (le jeton, lui, donne tous les droits du compte).
// Aucune adresse ni nom d'éditeur ici (l'adresse vient du réglage de l'espace). Un seul appel d'écriture, jamais repris ; jamais « forcer le doublon » ; jamais de fichier.
import { ErreurAppel, ajouterJours } from '../tiers-outils.js';

export const CODE_ENVOI_MCP = 'chantier_mcp';
export const OUTIL_ECRIRE = 'import-facture';
export const OUTIL_DETAIL = 'get-achat-affecte';
export const OUTIL_LISTE = 'list-achats-affectes';
export const OUTILS = Object.freeze([OUTIL_ECRIRE, OUTIL_DETAIL, OUTIL_LISTE]);
/** Nos huit codes ↔ leurs huit mots (table fermée, testée dans les deux sens). */
export const CATEGORIES_LA_BAS = Object.freeze({
  materiaux: 'Matériaux', fournitures: 'Fournitures', outils: 'Outils', equipements: 'Équipements', engins: 'Engins', locations: 'Locations', sous_traitants: 'Sous-traitants', autres: 'Autres',
});
const CODE_DE = new Map(Object.entries(CATEGORIES_LA_BAS).map(([code, mot]) => [mot.toLowerCase(), code]));
export const PAGE = 100;
export const PAGES_MAX = 5;

const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;
const centimes = (n) => Math.round(Number(n) * 100);
const simple = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Les achats lus là-bas, dans notre forme. Un champ absent = réponse illisible (jamais lu comme zéro). */
function versPartLue(a) {
  if (!a || typeof a !== 'object' || typeof a.chantier_id !== 'string' || !Number.isFinite(Number(a.prix_total)) || a.prix_total === null || a.prix_total === '') {
    throw new ErreurAppel('reponse_illisible', { appel: OUTIL_DETAIL });
  }
  return { cible_ref: a.chantier_id || null, montant_ht: Number(a.prix_total), tache: a.tache_id ? String(a.tache_id) : null, categorie: CODE_DE.get(String(a.categorie ?? '').toLowerCase()) ?? null };
}

/** null si tout correspond, au centime, chantier + tâche + catégorie ; sinon la phrase de l'écart. */
export function comparerParts(attendu, trouve) {
  const par = (parts, cle) => {
    const m = new Map();
    for (const p of parts) m.set(cle(p), (m.get(cle(p)) ?? 0) + centimes(p.montant_ht));
    return m;
  };
  const egales = (cle) => {
    const a = par(attendu, cle);
    const t = par(trouve, cle);
    return a.size === t.size && [...a].every(([k, v]) => t.get(k) === v);
  };
  const total = (parts) => parts.reduce((s, p) => s + centimes(p.montant_ht), 0) / 100;
  if (total(attendu) !== total(trouve)) return `Montant : attendu ${euros(total(attendu))}, trouvé ${euros(total(trouve))}.`;
  if (!egales((p) => p.cible_ref ?? '')) return 'Chantier : l’achat n’est pas rangé sur le chantier attendu.';
  if (!egales((p) => `${p.cible_ref ?? ''}|${p.tache_ref ?? p.tache ?? ''}`)) return 'Tâche : l’achat n’est pas rangé sur la tâche attendue.';
  if (!egales((p) => `${p.cible_ref ?? ''}|${p.categorie ?? ''}`)) return 'Catégorie : l’achat n’a pas la catégorie attendue.';
  return null;
}

export const PHRASES_REFUS = Object.freeze({
  doublon: 'Ce numéro existe déjà chez ce fournisseur dans le logiciel de chantier : rien n’a été créé.',
  chantier_termine: 'Ce chantier est terminé dans le logiciel de chantier : l’envoi est refusé.',
  stock_quantite: 'Une part « Stock » a une quantité nulle ou négative : le logiciel de chantier ne la prend pas.',
});
export function codeRefus(message) {
  const m = simple(message);
  if (/doublon|dejaimport|dejaexist/.test(m)) return 'doublon';
  if (/chantier.*(termine|archive)/.test(m)) return 'chantier_termine';
  return 'autre';
}

/** Vrai seulement si le logiciel dit CLAIREMENT que l'achat demandé n'existe pas. Une autre erreur (droits, panne, « chantier introuvable »…) ne prouve rien. */
export function ditIntrouvable(message) {
  const m = String(message ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim();
  return /^((erreur|error) ?: ?)?(introuvable|not[ _]found) ?\.?$/.test(m)
    || /\bachat([ _]affecte)?( [\w-]*\d[\w-]*)? (est )?(introuvable|inexistant|n'existe pas|not found)\b/.test(m);
}

/** `appelerOutil` : le transport (transport-mcp.js) ; `jeton()` : un accès en cours de validité ; `jeton(true)` : renouvelé après un refus. */
export function creerConnecteurMcp({ appelerOutil, jeton, limites = {} }) {
  const l = Object.freeze({ facturesParLot: 50, lignesParFacture: 200, pauseMs: 500, delaiEcritureMs: 30_000, delaiRelectureMs: 20_000, ...limites });

  async function outil(nom, args, acces, delaiMs) {
    if (!OUTILS.includes(nom)) throw new ErreurAppel('autre', { appel: String(nom) });
    return appelerOutil(nom, args, acces, delaiMs);
  }
  /** Une lecture : un accès refusé est renouvelé une fois (jamais pour une écriture). */
  async function lire(nom, args) {
    let r;
    try { r = await outil(nom, args, await jeton(), l.delaiRelectureMs); } catch (e) {
      if (e?.raison !== 'cle_refusee_ou_introuvable') throw e;
      r = await outil(nom, args, await jeton(true), l.delaiRelectureMs);
    }
    return r;
  }

  async function detail(id) {
    const r = await lire(OUTIL_DETAIL, { achat_affecte: id });
    const message = r.donnees?.error;
    if (r.erreur || (typeof message === 'string' && message)) {
      if (ditIntrouvable(message || r.texte)) return null;
      // Toute autre erreur : on ne sait pas. Jamais « introuvable », qui finirait par offrir de renvoyer un achat qui existe.
      throw new ErreurAppel('reponse_illisible', { appel: OUTIL_DETAIL, message: String(message || r.texte || '').slice(0, 300) });
    }
    if (!r.donnees || !('achat_affecte' in r.donnees)) throw new ErreurAppel('reponse_illisible', { appel: OUTIL_DETAIL });
    return r.donnees.achat_affecte;
  }

  /** Sans identifiants (pas de réponse à l'écriture) : la liste de chaque chantier, de la veille au lendemain de la facture, au numéro envoyé. */
  async function chercher(charge, numero) {
    const du = ajouterJours(charge.date_facture, -1);
    const au = ajouterJours(charge.date_facture, 1);
    const trouves = [];
    let doute = false;
    for (const chantier of new Set(charge.lignes.filter((x) => x.chantier).map((x) => x.chantier))) {
      for (let page = 0; ; page += 1) {
        if (page >= PAGES_MAX) throw new ErreurAppel('reponse_illisible', { appel: OUTIL_LISTE });
        const r = await lire(OUTIL_LISTE, { date_debut: du, date_fin: au, chantier, limit: PAGE, offset: page * PAGE });
        const liste = r.donnees?.achats_affectes;
        if (r.erreur || !Array.isArray(liste)) throw new ErreurAppel('reponse_illisible', { appel: OUTIL_LISTE });
        for (const a of liste) {
          if (String(a.id_facture ?? '') === numero && (!a.fournisseur || simple(a.fournisseur) === simple(charge.fournisseur))) trouves.push(a);
          else if (charge.lignes.some((x) => x.chantier === chantier && simple(x.designation) === simple(a.designation) && centimes(x.montant) === centimes(a.prix_total))) doute = true;
        }
        if (liste.length < PAGE) break;
      }
    }
    // Une ligne identique sous un autre numéro : on ne sait pas. Ni « retrouvé », ni « introuvable » (qui offrirait de renvoyer).
    if (!trouves.length && doute) throw new ErreurAppel('reponse_illisible', { appel: OUTIL_LISTE, message: 'un achat ressemblant existe sous un autre numéro' });
    return trouves;
  }

  return {
    code: CODE_ENVOI_MCP,
    libelles: Object.freeze({ logiciel: 'le logiciel de chantier' }),
    limites: l,
    numeroter: (numero, nbDejaVerifies) => (nbDejaVerifies > 0 ? `${numero}-${nbDejaVerifies + 1}` : numero),
    fabriquer: (e) => ({
      fournisseur: e.fournisseur_nom, numero_facture: e.numero_envoye, date_facture: e.date_objet, regroupement: 'ligne', sans_fichier: true,
      montant_ht_facture: e.parts.reduce((s, p) => s + centimes(p.montant_ht), 0) / 100,
      lignes: e.parts.map((p) => ({
        designation: p.designation, quantite: p.quantite, montant: p.montant_ht, categorie: CATEGORIES_LA_BAS[p.categorie],
        ...(p.cible_ref ? { chantier: p.cible_ref, ...(p.tache_ref ? { tache: p.tache_ref } : {}) } : { stock: { quantite: p.quantite } }),
      })),
    }),
    async ecrire(charge, confirmation) {
      if (charge.lignes.some((x) => x.stock && !(x.stock.quantite > 0))) return { refus: { code: 'stock_quantite', message: 'stock' } };
      // L'accès est pris AVANT l'appel : un renouvellement en échec n'a rien envoyé.
      const r = await outil(OUTIL_ECRIRE, { ...charge, confirmation_utilisateur: confirmation }, await jeton(), l.delaiEcritureMs);
      const message = r.donnees?.error;
      if (typeof message === 'string' && message) return { refus: { code: codeRefus(message), message } };
      const crees = r.donnees?.achats_affectes;
      if (r.erreur || !Array.isArray(crees)) throw new ErreurAppel('reponse_illisible', { appel: OUTIL_ECRIRE, message: r.texte });
      return {
        ids: crees.map((a) => a?.achat_affecte_id).filter((x) => typeof x === 'string' && x),
        ecart_total: Number(r.donnees.ecart_facture ?? 0) || 0,
        nb_stock: Array.isArray(r.donnees.entrees_stock) ? r.donnees.entrees_stock.length : 0,
      };
    },
    /** Les parts « Stock » n'ont aucun outil de relecture là-bas : elles sont prises sur la réponse de l'import (autant d'entrées en stock que de lignes), jamais sans elle. */
    async relire({ charge, ids = [], numero, nbStock }) {
      const stock = charge.lignes.filter((x) => x.stock);
      let lus = [];
      if (ids.length) {
        for (const id of ids) {
          const a = await detail(id);
          if (a) lus.push(a);
        }
      } else if (charge.lignes.some((x) => x.chantier)) {
        lus = await chercher(charge, numero);
      }
      if (!ids.length && !lus.length && stock.length && nbStock === undefined) {
        // Pas de réponse à l'import et une part en stock : on ne peut pas savoir si elle est arrivée.
        throw new ErreurAppel('reponse_illisible', { appel: OUTIL_LISTE, message: 'une part en stock ne se relit pas' });
      }
      const enStock = stock.length && nbStock >= stock.length
        ? stock.map((x) => ({ cible_ref: null, montant_ht: x.montant, tache: null, categorie: CODE_DE.get(x.categorie.toLowerCase()) })) : [];
      if (!lus.length && !enStock.length) return { trouve: false };
      return { trouve: true, parts: [...lus.map(versPartLue), ...enStock] };
    },
    comparer: comparerParts,
    traduireRefus: ({ code, message }) => PHRASES_REFUS[code] ?? `Le logiciel de chantier refuse : ${String(message ?? '').slice(0, 300)}`,
  };
}
