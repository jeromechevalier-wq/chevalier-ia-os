// Saisie des visites sur téléphone et tablette : logique pure (routes, photos, « À continuer », envois). Aucun accès à la page ni au réseau.
import { estIdentifiant } from '../../os/formats-communs.js';

export const COTE_PHOTO_MAX = 2000;
export const PHOTO_MAX_OCTETS = 5 * 1024 * 1024; // le plafond du serveur
export const TEXTE_MAX = 5000;

/** L'écran demandé sous `visites/…`, ou null si l'adresse n'est pas une page de saisie. */
export function routeSaisie(segs = []) {
  const [page, ecran, a, b, ...reste] = segs;
  if (page !== 'saisie' || reste.length) return null;
  if (!ecran) return { ecran: 'accueil' };
  if (ecran === 'client' && !a) return { ecran: 'client' };
  if (ecran === 'demande' && ['personne', 'organisation'].includes(a) && estIdentifiant(b)) return { ecran: 'demande', genre: a, id: b };
  if (ecran === 'visite' && estIdentifiant(a) && !b) return { ecran: 'visite', visiteId: a };
  return null;
}

export function dimensionsReduites(largeur, hauteur, max = COTE_PHOTO_MAX) {
  const k = Math.min(1, max / Math.max(largeur, hauteur));
  return { largeur: Math.round(largeur * k), hauteur: Math.round(hauteur * k) };
}

/**
 * La page « Visites » : les visites du jour commencées par ce compte (serveur), puis celles de l'appareil qui ont quelque chose à envoyer ou un texte à moitié tapé.
 * Une visite qui a un envoi en attente reste là quel que soit son jour : rien ne se perd.
 */
export function aContinuer({ visites = [], contextes = [], attente = [], email = '', jour }) {
  const moi = email.toLowerCase();
  const pasParties = new Set(attente.map((a) => a.visite_id));
  const lignes = visites.filter((v) => v.jour === jour && String(v.faite_par).toLowerCase() === moi).map((v) => ({ ...v, pasParti: pasParties.has(v.visite_id) }));
  const connues = new Set(lignes.map((l) => l.visite_id));
  const ajouter = (l) => { connues.add(l.visite_id); lignes.push(l); };
  for (const c of contextes) {
    if (connues.has(c.visite_id)) continue;
    const pasParti = pasParties.has(c.visite_id);
    if (pasParti || (c.jour === jour && c.texte?.trim())) ajouter({ ...c, pasParti });
  }
  // Un envoi en attente n'est jamais invisible : sans contexte gardé, il a sa copie ; sans copie, il est montré « orphelin ».
  for (const a of attente) {
    if (!connues.has(a.visite_id)) ajouter(a.contexte ? { ...a.contexte, pasParti: true } : { visite_id: a.visite_id, pasParti: true, orphelin: true });
  }
  return lignes;
}

/** Ce qui part au serveur. Chaque envoi porte le client et la demande : le premier qui arrive crée la visite, les suivants s'y rangent. */
export function demandeEnvoi(contexte, element) {
  const { element_id, genre, texte, photo, latitude, longitude } = element;
  return {
    action: 'envoyer', visite_id: contexte.visite_id, element_id, genre,
    client_genre: contexte.client_genre, client_id: contexte.client_id, demande_id: contexte.demande_id, ...(contexte.adresse ? { adresse: contexte.adresse } : {}),
    ...(genre === 'texte' ? { texte } : genre === 'photo' ? { photo } : { latitude, longitude }),
  };
}

/** Une panne (réseau, base indisponible) se renvoie ; un refus du serveur (avec son code) garde sa phrase. */
export const estPasParti = (e) => !e?.details?.code || e.details.code === 'base';

/**
 * Seule une coupure arrête la file (l'ordre est gardé, tout repartira). Une erreur sans code alors que le réseau est là (« internal », compte refusé)
 * peut tenir à l'élément lui-même : les suivants partent, et il peut être abandonné.
 */
export const estCoupure = (e, enLigne = true) => !enLigne || e?.details?.code === 'base' || ['functions/unavailable', 'functions/deadline-exceeded'].includes(e?.code);

const PREFIXE_CONTEXTE = 'chevalier-os.visites.saisie.';
/** La clé d'une visite gardée dans l'appareil ; null sans e-mail : jamais de case commune à plusieurs comptes. */
export const cleContexte = (email, visiteId) => (email ? `${PREFIXE_CONTEXTE}${email}.${visiteId}` : null);
/** La visite d'une clé, seulement si elle est bien à ce compte (une adresse peut être le début d'une autre). */
export function idDeCle(cle, email) {
  const debut = cleContexte(email, '');
  const id = debut && cle?.startsWith(debut) ? cle.slice(debut.length) : null;
  return estIdentifiant(id) ? id : null;
}

/** La copie du contexte emportée par chaque envoi (sans le texte à moitié tapé) : il part même si le reste de l'appareil a été effacé. */
export function instantane(contexte) {
  const { visite_id, client_genre, client_id, client_nom, demande_id, adresse, numero, jour } = contexte;
  return { visite_id, client_genre, client_id, client_nom, demande_id, adresse, numero, jour };
}

/** Ce qui est rangé, puis ce qui attend encore (marqué `attend`), sans doublon. */
export function compteRendu(ranges = [], attente = []) {
  const connus = new Set(ranges.map((e) => e.element_id));
  return [...ranges, ...attente.filter((a) => !connus.has(a.element_id)).map((a) => ({ ...a, attend: true }))];
}
