// Connecteur « à clé » d'un logiciel de chantier, (rentabilité) : lectures pour la copie, et UNE écriture, la création d'un chantier. La partie commune (../tiers-copie.js) ne sait rien de lui : elle ne voit que son interface
// { code, appels, fenetreMaxJours, tester(), lireChantiers(), creerChantier(demande), lireTaches(ref), lireHeures(du, au), lireAchats(du, au), traduireStatut(texte), traduireRefus(reponse) }.
// Règles : QUATRE appels de lecture et UN d'écriture, pas un de plus ; l'écriture part à un seul essai (un test le verrouille) ; l'adresse et la clé viennent du réglage (secret), jamais du code ; tout est en POST, la clé dans le corps ; les réponses sont
// lues comme des données (jamais d'eval) ; une lecture ne vaut « réussie » que si la réponse a une forme connue ET porte tous les champs lus (un champ absent ou mal nommé n'est jamais lu comme 0 ou vide).
// Formes vues en réel : les listes sont à la racine ; une période sans heures répond « refus » avec un message précis (la seule forme de refus qui vaut « aucune ligne ») ; une clé fausse répond `response: {}`.
// L'ancienne forme (`response.success === true` et la liste dedans) reste acceptée. Le transport (nouveaux essais, délais, taille, redirection) est injecté.
import { ErreurAppel, ajouterJours } from '../tiers-outils.js';

export const CODE_CHANTIER_CLE = 'chantier_cle';
export const APPELS = Object.freeze(['get-chantiers-list', 'get-taches-by-chantier-id', 'get-lignes-heures', 'get-achats-affectes-list', 'create-chantier-external']);
/** Les appels qui ÉCRIVENT là-bas : jamais de nouvel essai, ni sur coupure, ni sur délai, ni sur erreur 5xx. */
export const APPELS_ECRITURE = Object.freeze(['create-chantier-external']);
export const CHANTIERS_PAR_PAGE = 200;
export const PAGES_MAX = 10;
/** Une tranche d'heures (et d'achats) : 29 jours au plus, demandée avec un jour de marge de chaque côté (31 jours au plus par appel). */
export const FENETRE_MAX_JOURS = 29;
/** Le SEUL message qui veut dire « aucune ligne » (mot pour mot). Tout autre refus reste un échec. */
export const MESSAGE_AUCUNE_HEURE = 'Aucune ligne d\'heures trouvée pour cette plage de date';
const CHAMPS_CHANTIER = ['chantier_id', 'chantier_nom', 'client_nom', 'statut', 'date_debut', 'date_fin', 'date_creation', 'montant_vendu'];
const CHAMPS_TACHE = ['tache_id', 'tache_nom', 'statut', 'date_debut_estimee', 'date_fin_estimee', 'date_debut_reelle', 'date_fin_reelle', 'heures_estimee'];
const CHAMPS_HEURES = ['date', 'heures', 'cout', 'ouvrier_id', 'ouvrier', 'chantier_id', 'tache_id'];
const CHAMPS_ACHAT = ['achat_affecte_id', 'chantier_id', 'tache_id', 'date', 'date_validation', 'categorie', 'designation', 'prix_unitaire', 'quantite', 'prix_total'];
const STATUTS = new Map([['à venir', 'en_preparation'], ['en cours', 'en_cours'], ['terminé', 'termine'], ['archivé', 'archive']]);
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const porte = (v, champs) => objet(v) && champs.every((c) => Object.hasOwn(v, c));

/** Un même identifiant deux fois (pages qui se chevauchent) : la base refuserait toute la liste ; le dernier état vu reste. */
const uniques = (liste) => [...new Map(liste.map((x) => [x.ref, x])).values()];

/** Des montants arrivent avec une virgule décimale (JSON invalide) : réparés avant lecture. Les textes (désignations, noms) sont sautés entiers : jamais modifiés. */
export const reparerJson = (texte) => String(texte).replace(/("[^"\\]*(?:\\.[^"\\]*)*")|(:\s*-?\d+),(\d+)(?=\s*[,}\]\n])/g, (tout, chaine, entier, decimales) => chaine ?? `${entier}.${decimales}`);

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
/** Comme dateIso, mais une date écrite et illisible rend null (et non vide). */
const dateOuVide = (v) => (v === '' || v === null ? '' : dateIso(v) || null);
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

/** Comme `nombre`, mais SANS arrondi (achats : quantités et prix gardés tels qu'ils arrivent, avoirs négatifs compris). */
export function nombreExact(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN);
  return Number.isFinite(n) ? n : null;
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
    const lu = accepter(corps, r);
    if (lu === undefined) {
      const refus = traduireRefus(corps);
      throw echec(refus.raison, refus.message);
    }
    if (lu === null) throw echec('reponse_illisible');
    return lu;
  }

  // La forme réelle : la liste à la racine, sans enveloppe (`status` absent ou « success »).
  const listeRacine = (cleListe) => (corps) => {
    if (!objet(corps) || corps.response !== undefined || !Array.isArray(corps[cleListe]) || corps.success === false) return undefined;
    if (corps.status !== undefined && !['success', 'ok', '200'].includes(String(corps.status).toLowerCase())) return undefined;
    return corps[cleListe];
  };
  const listeChantiers = listeRacine('chantiers');
  // Tâches et heures : la racine, ou l'ancienne enveloppe (réussite dite ET liste présente : une liste absente n'est pas « vide »).
  const liste = (cleListe) => (corps) => {
    const r = corps?.response;
    if (r === undefined) return listeRacine(cleListe)(corps);
    if (!objet(r) || r.success !== true) return undefined;
    return Array.isArray(r[cleListe]) ? r[cleListe] : null;
  };

  function chantier(c) {
    if (!porte(c, CHAMPS_CHANTIER)) return null;
    const ref = texte(c.chantier_id);
    const vendu = nombre(c.montant_vendu);
    const [debut, fin, cree] = [c.date_debut, c.date_fin, c.date_creation].map(dateOuVide);
    if (!ref || vendu === null || [debut, fin, cree].includes(null)) return null;
    return {
      ref, nom: texte(c.chantier_nom), client: texte(c.client_nom), statut_origine: texte(c.statut), statut: traduireStatut(c.statut),
      date_debut: debut, date_fin: fin, cree_le: cree, vendu_ht: vendu > 0 ? vendu : '',
      // Facultative (223) : la clé n'est posée que si leur réponse la porte (vide = vide là-bas ; absente = pas lue, la nôtre reste).
      ...(Object.hasOwn(c, 'adresse') ? { adresse: texte(c.adresse) } : {}),
    };
  }

  /**
   * UN appel, UN essai. Rend { issue: 'accepte', ref } | { issue: 'refuse', statut, message } | { issue: 'inconnu', raison, statut, message } : ne lève jamais.
   * « refuse » seulement quand le refus est lu chez eux ; tout le reste (coupure, délai, 5xx, réponse vide ou illisible) est « inconnu ».
   */
  async function creerChantier(d) {
    const nom = 'create-chantier-external';
    const params = {
      nom: d.nom, client: d.client, date_debut_estimee: d.date_debut, date_fin_estimee: d.date_fin, external_id: d.externe,
      ...(d.adresse ? { adresse_chantier_geographique: d.adresse } : {}), ...(d.vendu_ht > 0 ? { montant_vendu: d.vendu_ht } : {}),
    };
    const inconnu = (raison, statut = null, message = '') => ({ issue: 'inconnu', appel: nom, raison, statut, message });
    let r;
    try { r = await appeler(nom, `${base}${nom}`, { ...params, api_token: cle }, { external_id: d.externe }, { unSeulEssai: APPELS_ECRITURE.includes(nom) }); } catch (e) {
      if (!(e instanceof ErreurAppel)) return inconnu(e?.raison ?? 'autre');
      return [400, 401, 403].includes(e.statut) ? { issue: 'refuse', appel: nom, statut: e.statut, message: e.recu } : inconnu(e.raison, e.statut, e.recu);
    }
    let corps;
    try { corps = JSON.parse(reparerJson(r.texte.trim() || '{}')); } catch { return inconnu('reponse_illisible', r.statut); }
    const reponse = objet(corps?.response) ? corps.response : corps;
    if (reponse?.success === false) {
      const message = texte(reponse.error) || texte(reponse.message) || texte(corps.message);
      return message ? { issue: 'refuse', appel: nom, statut: r.statut, message } : inconnu('cle_refusee_ou_introuvable', r.statut);
    }
    const ref = texte(reponse?.chantier_id) || texte(corps?.chantier_id);
    return reponse?.success === true && ref ? { issue: 'accepte', ref } : inconnu('reponse_illisible', r.statut);
  }

  /** Toutes les pages ; `complet` seulement si toutes ont été lues, sans doublon. Une page en échec garde les précédentes (`erreur`) ; `note` : ce qu'il faut montrer dans l'historique. */
  async function lireChantiers() {
    const chantiers = [];
    // Leur identifiant → le nôtre, À PART : la ligne rangée par la copie refuse toute clé inconnue.
    const externes = new Map();
    const rendre = (fini, erreur, coupee = false) => {
      const liste = uniques(chantiers);
      // Le même chantier sur deux pages : la liste a bougé pendant la lecture, un autre a pu passer entre les pages.
      const doublon = liste.length < chantiers.length;
      const note = coupee ? `plus de ${PAGES_MAX * CHANTIERS_PAR_PAGE} chantiers (ou juste autant) : la liste est coupée, à regarder`
        : (doublon ? 'un même chantier reçu deux fois : liste des chantiers tenue pour incomplète' : null);
      return { chantiers: liste, externes, complet: fini && !doublon, erreur, note };
    };
    for (let page = 0; page < PAGES_MAX; page += 1) {
      const params = { limit: CHANTIERS_PAR_PAGE, offset: page * CHANTIERS_PAR_PAGE };
      try {
        const lus = await lire('get-chantiers-list', params, listeChantiers);
        const propres = lus.map(chantier);
        if (propres.includes(null)) throw new ErreurAppel('reponse_illisible', { appel: 'get-chantiers-list', params });
        chantiers.push(...propres);
        for (const c of lus) if (texte(c.external_id)) externes.set(texte(c.chantier_id), texte(c.external_id));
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
    const lues = await lire('get-taches-by-chantier-id', params, liste('taches'));
    return uniques(lues.map((t) => {
      const illisible = () => new ErreurAppel('reponse_illisible', { appel: 'get-taches-by-chantier-id', params });
      if (!porte(t, CHAMPS_TACHE)) throw illisible();
      const id = texte(t.tache_id);
      const heures = nombre(t.heures_estimee);
      const [debutPrevu, finPrevue, debutReel, finReelle] = [t.date_debut_estimee, t.date_fin_estimee, t.date_debut_reelle, t.date_fin_reelle].map(dateOuVide);
      if (!id || heures === null || [debutPrevu, finPrevue, debutReel, finReelle].includes(null)) throw illisible();
      return {
        ref: id, chantier_ref: ref, nom: texte(t.tache_nom), statut_origine: texte(t.statut),
        debut_prevu: debutPrevu, fin_prevue: finPrevue, debut_reel: debutReel, fin_reelle: finReelle,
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
    let recu = null;
    const lues = await lire('get-lignes-heures', params, (corps, r) => {
      recu = { statut: r.statut, essais: r.essais };
      const refus = corps?.response;
      if (r.statut === 200 && objet(refus) && refus.success === false && refus.error === MESSAGE_AUCUNE_HEURE && corps.lignes_heures === undefined) {
        return { appel: 'get-lignes-heures', params, statut: r.statut, message: refus.error, essais: r.essais };
      }
      return liste('lignes_heures')(corps);
    });
    // « Aucune ligne » (le message) : dit à part, la partie commune décide si elle y croit.
    if (!Array.isArray(lues)) return { lignes: [], du, au, aucune: lues };
    const lignes = [];
    for (const l of lues) {
      const illisible = () => new ErreurAppel('reponse_illisible', { appel: 'get-lignes-heures', params });
      if (!porte(l, CHAMPS_HEURES)) throw illisible();
      const jour = dateDesHeures(l.date);
      if (!jour) throw illisible();
      if (jour < du || jour > au) continue;
      const heures = nombre(l.heures);
      const cout = nombre(l.cout);
      // Un nombre illisible fait échouer la fenêtre. Sans personne ou négative : la partie commune écarte la ligne et la compte.
      if (heures === null || heures === undefined || cout === null || cout === undefined) throw illisible();
      lignes.push({
        jour, chantier_ref: texte(l.chantier_id), personne_ref: texte(l.ouvrier_id), personne_nom: texte(l.ouvrier), tache_ref: texte(l.tache_id), heures, cout_ht: cout,
      });
    }
    // Aucune ligne UTILE (liste vide, ou seulement des jours de marge) : même traitement que les achats.
    if (!lignes.length) return { lignes, du, au, aucune: { appel: 'get-lignes-heures', params, message: '', ...recu } };
    return { lignes, du, au };
  }

  /**
   * Les achats affectés dont la date de VALIDATION est dans [du, au] : leur filtre porte sur elle. Même marge d'un jour de chaque côté que les heures, jetée : un achat n'est pris que dans sa tranche.
   * La liste est à la racine ; une période sans achat rend une liste vide. Un champ absent ou illisible rend la réponse illisible.
   */
  async function lireAchats(du, au) {
    const params = { date_debut: ajouterJours(du, -1), date_fin: ajouterJours(au, 1) };
    let recu = null;
    const lus = await lire('get-achats-affectes-list', params, (corps, r) => {
      recu = { statut: r.statut, essais: r.essais };
      return liste('achats_affectes')(corps);
    });
    const lignes = [];
    const vus = new Map();   // identifiant → ce qui a été lu : le même deux fois avec un autre contenu = on ne sait pas lequel croire
    for (const a of lus) {
      const illisible = () => new ErreurAppel('reponse_illisible', { appel: 'get-achats-affectes-list', params });
      if (!porte(a, CHAMPS_ACHAT)) throw illisible();
      const valide = dateDesHeures(a.date_validation);
      const date = a.date === '' || a.date === null ? '' : dateDesHeures(a.date);
      const ref = texte(a.achat_affecte_id);
      const total = nombreExact(a.prix_total);
      const quantite = nombreExact(a.quantite);
      const unitaire = nombreExact(a.prix_unitaire);
      if (!ref || !valide || date === null || total === null || total === undefined || quantite === null || unitaire === null) throw illisible();
      const ligne = {
        ref, chantier_ref: texte(a.chantier_id), tache_ref: texte(a.tache_id), categorie: texte(a.categorie), designation: texte(a.designation),
        quantite: quantite ?? '', prix_unitaire: unitaire ?? '', total_ht: total, date_achat: date, date_validation: valide,
      };
      // Contrôlé AVANT d'écarter la marge : un identifiant reçu avec deux dates de validation est aussi une contradiction.
      const contenu = JSON.stringify(ligne);
      if (vus.has(ref)) {
        if (vus.get(ref) !== contenu) throw illisible();
        continue;
      }
      vus.set(ref, contenu);
      if (valide >= du && valide <= au) lignes.push(ligne);
    }
    // Aucune ligne UTILE (liste vide, ou seulement des jours de marge) : dit à part, la partie commune décide si elle y croit.
    if (!lignes.length) return { lignes, du, au, aucune: { appel: 'get-achats-affectes-list', params, message: '', ...recu } };
    return { lignes, du, au };
  }

  return { code: CODE_CHANTIER_CLE, appels: APPELS, fenetreMaxJours: FENETRE_MAX_JOURS, tester, lireChantiers, creerChantier, lireTaches, lireHeures, lireAchats, traduireStatut, traduireRefus };
}
