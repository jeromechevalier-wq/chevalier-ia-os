// Connecteur « à clé » d'un logiciel de chantier, en LECTURE seule (rentabilité, L3-B). La partie commune (../tiers-copie.js) ne sait rien de lui : elle ne voit que son interface
// { code, appels, fenetreMaxJours, tester(), lireChantiers(), lireTaches(ref), lireHeures(du, au), traduireStatut(texte), traduireRefus(reponse) }.
// Règles : TROIS appels de lecture et pas un de plus (un test le verrouille) ; l'adresse et la clé viennent du réglage (secret), jamais du code ; tout est en POST, la clé dans le corps ; les réponses sont
// lues comme des données (jamais d'eval) ; une lecture ne vaut « réussie » que si la réponse le dit : toute autre forme est un échec. Le transport (nouveaux essais, délais, taille, redirection) est injecté.
import { ErreurAppel, ajouterJours } from '../tiers-outils.js';

export const CODE_CHANTIER_CLE = 'chantier_cle';
export const APPELS = Object.freeze(['get-chantiers-list', 'get-taches-by-chantier-id', 'get-lignes-heures']);
export const CHANTIERS_PAR_PAGE = 200;
export const PAGES_MAX = 10;
/** Une tranche d'heures : 29 jours au plus, demandée avec un jour de marge de chaque côté (31 jours au plus par appel). */
export const FENETRE_MAX_JOURS = 29;
const STATUTS = new Map([['à venir', 'en_preparation'], ['en cours', 'en_cours'], ['terminé', 'termine'], ['archivé', 'archive']]);
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Un même identifiant deux fois (pages qui se chevauchent) : la base refuserait toute la liste ; le dernier état vu reste. */
const uniques = (liste) => [...new Map(liste.map((x) => [x.ref, x])).values()];

/** Des montants arrivent avec une virgule décimale (JSON invalide) : réparés avant lecture. */
export const reparerJson = (texte) => String(texte).replace(/(:\s*-?\d+),(\d+)(?=\s*[,}\]\n])/g, '$1.$2');

const texte = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
/** AAAA-MM-JJ d'une date reçue (AAAA-MM-JJ…), vide si absente ou illisible. */
function dateIso(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texte(v));
  return m && dateValide(m[1], m[2], m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : '';
}
function dateValide(a, m, j) {
  const d = new Date(Date.UTC(Number(a), Number(m) - 1, Number(j)));
  return d.getUTCFullYear() === Number(a) && d.getUTCMonth() === Number(m) - 1 && d.getUTCDate() === Number(j);
}
/** JJ/MM/AAAA → AAAA-MM-JJ, null si illisible. */
export function dateDesHeures(v) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texte(v));
  return m && dateValide(m[3], m[2], m[1]) ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
/** Un nombre (éventuellement écrit « 12,5 »), arrondi au centième ; undefined si absent, null si illisible. */
export function nombre(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN);
  return Number.isFinite(n) ? Math.round((n + Math.sign(n) * 1e-9) * 100) / 100 : null;
}

export function traduireStatut(statut) {
  return STATUTS.get(texte(statut).toLowerCase()) ?? 'inconnu';
}

/** La réponse non réussie → { raison, message } (le message reçu, nettoyé ensuite par la partie commune). Une réponse vide : clé refusée OU chose introuvable, on ne devine pas lequel. */
export function traduireRefus(corps) {
  const r = objet(corps?.response) ? corps.response : corps;
  const vide = !objet(corps) || Object.keys(corps).every((k) => k === 'status') || (objet(corps.response) && Object.keys(corps.response).length === 0);
  if (vide) return { raison: 'cle_refusee_ou_introuvable', message: '' };
  const message = texte(r?.error) || texte(r?.message) || texte(corps?.message);
  if (r?.success === false || message) return { raison: 'refus_du_logiciel', message };
  return { raison: 'reponse_illisible', message: '' };
}

/** `appeler(nom, url, corps, params)` → { statut, texte, essais } ou lève ErreurAppel. */
export function creerConnecteurCle({ adresse, cle, appeler }) {
  const base = `${String(adresse).replace(/\/+$/, '')}/`;

  async function lire(nom, params, accepter) {
    if (!APPELS.includes(nom)) throw new ErreurAppel('autre', { appel: nom });
    const r = await appeler(nom, `${base}${nom}`, { ...params, api_token: cle }, params);
    const echec = (raison, message = '') => new ErreurAppel(raison, { appel: nom, params, statut: r.statut, message, essais: r.essais });
    let corps;
    try { corps = JSON.parse(reparerJson(r.texte.trim() || '{}')); } catch { throw echec('reponse_illisible'); }
    const lu = accepter(corps);
    if (lu === undefined) {
      const refus = traduireRefus(corps);
      throw echec(refus.raison, refus.message);
    }
    if (lu === null) throw echec('reponse_illisible');
    return lu;
  }

  // La liste des chantiers n'arrive PAS dans la même enveloppe que les autres réponses : tout est à la racine.
  const listeChantiers = (corps) => {
    if (!objet(corps) || !Array.isArray(corps.chantiers) || corps.success === false) return undefined;
    if (corps.status !== undefined && !['success', 'ok', '200'].includes(String(corps.status).toLowerCase())) return undefined;
    return corps.chantiers;
  };
  const enveloppe = (cleListe, siAbsente) => (corps) => {
    const r = corps?.response;
    if (!objet(r) || r.success !== true) return undefined;
    if (r[cleListe] === undefined && siAbsente !== undefined) return siAbsente;
    return Array.isArray(r[cleListe]) ? r[cleListe] : null;
  };

  function chantier(c) {
    const ref = texte(c?.chantier_id);
    if (!ref) return null;
    const vendu = nombre(c.montant_vendu);
    return {
      ref, nom: texte(c.chantier_nom), client: texte(c.client_nom), statut_origine: texte(c.statut), statut: traduireStatut(c.statut),
      date_debut: dateIso(c.date_debut), date_fin: dateIso(c.date_fin), cree_le: dateIso(c.date_creation), vendu_ht: vendu > 0 ? vendu : '',
    };
  }

  /** Toutes les pages ; `complet` seulement si toutes ont été lues, sans doublon. Une page en échec garde les précédentes (`erreur`) ; `note` : ce qu'il faut montrer dans l'historique. */
  async function lireChantiers() {
    const chantiers = [];
    const rendre = (fini, erreur, coupee = false) => {
      const liste = uniques(chantiers);
      // Le même chantier sur deux pages : la liste a bougé pendant la lecture, un autre a pu passer entre les pages.
      const doublon = liste.length < chantiers.length;
      const note = coupee ? `plus de ${PAGES_MAX * CHANTIERS_PAR_PAGE} chantiers (ou juste autant) : la liste est coupée, à regarder`
        : (doublon ? 'un même chantier reçu deux fois : liste des chantiers tenue pour incomplète' : null);
      return { chantiers: liste, complet: fini && !doublon, erreur, note };
    };
    for (let page = 0; page < PAGES_MAX; page += 1) {
      const params = { limit: CHANTIERS_PAR_PAGE, offset: page * CHANTIERS_PAR_PAGE };
      try {
        const lus = await lire('get-chantiers-list', params, listeChantiers);
        const propres = lus.map(chantier);
        if (propres.includes(null)) throw new ErreurAppel('reponse_illisible', { appel: 'get-chantiers-list', params });
        chantiers.push(...propres);
        if (lus.length < CHANTIERS_PAR_PAGE) return rendre(true, null);
      } catch (e) {
        if (!(e instanceof ErreurAppel)) throw e;
        return rendre(false, e);
      }
    }
    return rendre(false, null, true);
  }

  /** Un seul appel de lecture : une page d'UN chantier. */
  async function tester() {
    await lire('get-chantiers-list', { limit: 1, offset: 0 }, listeChantiers);
  }

  async function lireTaches(ref) {
    const params = { chantier_id: ref };
    const lues = await lire('get-taches-by-chantier-id', params, enveloppe('taches', []));
    return uniques(lues.map((t) => {
      const id = texte(t?.tache_id);
      if (!id) throw new ErreurAppel('reponse_illisible', { appel: 'get-taches-by-chantier-id', params });
      const heures = nombre(t.heures_estimee);
      return {
        ref: id, chantier_ref: ref, nom: texte(t.tache_nom), statut_origine: texte(t.statut),
        debut_prevu: dateIso(t.date_debut_estimee), fin_prevue: dateIso(t.date_fin_estimee), debut_reel: dateIso(t.date_debut_reelle), fin_reelle: dateIso(t.date_fin_reelle),
        heures_estimees: heures >= 0 ? heures : '',
      };
    }));
  }

  /**
   * Les lignes dont la DATE ÉCRITE est dans [du, au]. Leur filtre est décalé d'un jour : on demande un jour de plus de chaque côté, sans supposer le sens du décalage, et on jette la marge
   * (un jour n'est donc pris que dans l'appel de sa tranche : jamais deux fois). Aucun dédoublonnage : deux lignes identiques sont deux lignes.
   */
  async function lireHeures(du, au) {
    const params = { date_debut: ajouterJours(du, -1), date_fin: ajouterJours(au, 1) };
    const lues = await lire('get-lignes-heures', params, enveloppe('lignes_heures'));
    const lignes = [];
    for (const l of lues) {
      const illisible = () => new ErreurAppel('reponse_illisible', { appel: 'get-lignes-heures', params });
      const jour = dateDesHeures(l?.date);
      if (!jour) throw illisible();
      if (jour < du || jour > au) continue;
      const heures = nombre(l.heures);
      const cout = nombre(l.cout);
      // Un nombre illisible fait échouer la fenêtre. Sans personne ou négative : la partie commune écarte la ligne et la compte.
      if (heures === null || heures === undefined || cout === null) throw illisible();
      lignes.push({
        jour, chantier_ref: texte(l.chantier_id), personne_ref: texte(l.ouvrier_id), personne_nom: texte(l.ouvrier), tache_ref: texte(l.tache_id), heures, cout_ht: cout ?? 0,
      });
    }
    return { lignes, du, au };
  }

  return { code: CODE_CHANTIER_CLE, appels: APPELS, fenetreMaxJours: FENETRE_MAX_JOURS, tester, lireChantiers, lireTaches, lireHeures, traduireStatut, traduireRefus };
}
