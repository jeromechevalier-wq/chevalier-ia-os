// Lectures HTTP du site public et du serveur public de la démo (brief A4, C2 du 28/11/2026) : seulement des GET, comme un lecteur de page.
// Aucun navigateur, aucun JavaScript de la page exécuté, aucun envoi au serveur public : la seule adresse du serveur public lue est /api/health.
// L'adresse de l'API lue dans la page est masquée (avec son hôte) dès sa lecture.
import { ErreurRobot } from '../commun/journal.js';
import { adresseCatalogue, adressePage, adresseSante, verifierCatalogue, verifierPage, verifierSante } from './regles.js';

export const DELAI_LECTURE_MS = 20_000;

async function lire(fetch, adresse, { suivre = true, delaiMs = DELAI_LECTURE_MS } = {}) {
  try {
    const r = await fetch(adresse, { method: 'GET', redirect: suivre ? 'follow' : 'error', signal: AbortSignal.timeout(delaiMs), headers: { Accept: '*/*' } });
    return { statut: r.status, texte: await r.text() };
  } catch {
    return { statut: 0, texte: '' };
  }
}
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

/** Page publique du métier : 200 et repères (demo-chat, turnstile, meta demo-api). Rend { ok, cause?, api? }. */
export async function lirePage({ fetch, base, metier, journal }) {
  const { statut, texte } = await lire(fetch, adressePage(base, metier));
  const v = verifierPage(statut, texte);
  if (v.api) journal.masquer(v.api);
  return v;
}

/** Santé du serveur public : le SEUL appel au serveur public. */
export async function lireSante({ fetch, api }) {
  if (!api) throw new ErreurRobot('E_PAGE');
  const { statut, texte } = await lire(fetch, adresseSante(api), { suivre: false });
  return verifierSante(statut, json(texte));
}

/** Catalogue publié du métier. Rend { ok, cause?, nombre?, catalogue? }. */
export async function lireCatalogue({ fetch, base, metier }) {
  const { statut, texte } = await lire(fetch, adresseCatalogue(base, metier));
  const catalogue = json(texte);
  const v = verifierCatalogue(statut, catalogue);
  return v.ok ? { ...v, catalogue } : v;
}
