// Outils communs de la copie d'un logiciel relié (rentabilité, L3-B) : erreur d'appel, dates, transport HTTP borné, nettoyage des secrets. Aucun nom d'appel, de champ ni de logiciel ici.

export const DELAI_APPEL_MS = 20_000;
export const PAUSE_ENTRE_APPELS_MS = 200;
export const APPELS_MAX = 300;
export const ESSAIS_MAX = 3; // 1 + 2 nouveaux essais (coupure, délai dépassé, erreur 5xx seulement)
export const TAILLE_REPONSE_MAX = 10 * 1024 * 1024;
export const MESSAGE_COUPE_A = 500;

export class ErreurAppel extends Error {
  constructor(raison, { appel = null, params = null, statut = null, message = '', essais = 1 } = {}) {
    super(raison);
    this.name = 'ErreurAppel';
    Object.assign(this, { raison, appel, params, statut, recu: message, essais });
  }
}
/** Le temps ou le nombre d'appels est épuisé : la copie s'arrête proprement. */
export class ErreurBudget extends Error {
  constructor(raison) { super(raison); this.name = 'ErreurBudget'; this.raison = raison; }
}

/** Dates « AAAA-MM-JJ », calculées en UTC (jamais de décalage d'heure). */
export const ajouterJours = (jour, n) => new Date(Date.parse(`${jour}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export function ajouterMois(jour, n) {
  const [a, m] = jour.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 10);
}
export const jourDeParis = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** Remplace la clé, l'adresse et son hôte par « […] » puis coupe le texte. Appliqué à TOUT texte reçu avant de le ranger. */
export function creerNettoyeur({ cle, adresse }, noms = []) {
  // `noms` : le nom du logiciel (réglage), à retirer des messages rangés.
  const secrets = [cle, adresse, String(adresse).replace(/\/+$/, ''), ...noms];
  try { secrets.push(new URL(adresse).host); } catch { /* adresse déjà contrôlée */ }
  const motifs = secrets.filter((s) => typeof s === 'string' && s.length > 2).sort((a, b) => b.length - a.length)
    .map((s) => new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'));
  return (texte) => motifs.reduce((t, m) => t.replace(m, '[…]'), String(texte ?? '')).slice(0, MESSAGE_COUPE_A);
}

/** Lit le corps en refusant au-delà de 10 Mo. */
async function lireBorne(reponse) {
  const trop = () => new ErreurAppel('reponse_illisible');
  if (Number(reponse.headers?.get?.('content-length')) > TAILLE_REPONSE_MAX) throw trop();
  if (!reponse.body?.getReader) {
    const t = await reponse.text();
    if (Buffer.byteLength(t) > TAILLE_REPONSE_MAX) throw trop();
    return t;
  }
  const lecteur = reponse.body.getReader();
  const morceaux = [];
  let taille = 0;
  for (;;) {
    const { done, value } = await lecteur.read();
    if (done) break;
    taille += value.byteLength;
    if (taille > TAILLE_REPONSE_MAX) { await lecteur.cancel(); throw trop(); }
    morceaux.push(value);
  }
  return Buffer.concat(morceaux).toString('utf8');
}

/**
 * Le transport d'UNE copie : un appel après l'autre, 200 ms entre deux, 300 au plus, 20 s au plus chacun, jusqu'à `echeance` (ms). Jamais de redirection suivie.
 * Le corps envoyé (avec la clé) n'est ni gardé ni journalisé. `repetes` : les appels réussis après un nouvel essai.
 */
export function creerTransport({ fetch, maintenant = Date.now, attendre = (ms) => new Promise((r) => setTimeout(r, ms)), echeance }) {
  let nbAppels = 0;
  const repetes = [];
  let dernier = false;

  async function unEssai(url, corps) {
    const reste = echeance - maintenant();
    if (reste <= 0) throw new ErreurBudget('delai_depasse');
    if (nbAppels >= APPELS_MAX) throw new ErreurBudget('trop_d_appels');
    if (dernier) await attendre(PAUSE_ENTRE_APPELS_MS);
    dernier = true;
    nbAppels += 1;
    const signal = AbortSignal.timeout(Math.max(1, Math.min(DELAI_APPEL_MS, reste)));
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps), redirect: 'error', signal });
    if (r.status >= 300 && r.status < 400) throw new ErreurAppel('reponse_illisible', { statut: r.status });
    return { statut: r.status, texte: await lireBorne(r) };
  }

  async function appeler(nom, url, corps, params, { unSeulEssai = false } = {}) {
    for (let essais = 1; ; essais += 1) {
      const ou = { appel: nom, params, essais };
      let r;
      let raison;
      try {
        r = await unEssai(url, corps);
      } catch (e) {
        if (e instanceof ErreurBudget) throw e;
        if (e instanceof ErreurAppel) throw new ErreurAppel(e.raison, { ...ou, statut: e.statut });
        if (/redirect/i.test(`${e?.message} ${e?.cause?.message}`)) throw new ErreurAppel('reponse_illisible', ou);
        raison = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'delai_depasse' : 'injoignable';
      }
      if (r && r.statut >= 500) raison = 'injoignable';
      if (!raison) {
        if (r.statut >= 200 && r.statut < 300) {
          if (essais > 1) repetes.push({ appel: nom, params, essais });
          return { ...r, essais };
        }
        // Un refus n'est jamais réessayé.
        const refus = r.statut === 429 ? 'trop_d_appels' : (r.statut === 401 || r.statut === 403 ? 'cle_refusee_ou_introuvable' : 'refus_du_logiciel');
        throw new ErreurAppel(refus, { ...ou, statut: r.statut, message: r.texte });
      }
      if (unSeulEssai || essais >= ESSAIS_MAX) throw new ErreurAppel(raison, { ...ou, statut: r?.statut ?? null });
    }
  }

  return { appeler, repetes, get nbAppels() { return nbAppels; } };
}
