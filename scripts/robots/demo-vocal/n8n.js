// Appels directs au webhook n8n de la démo (brief A4, corrections C2 à C4 du 28/11/2026).
// Le contenu de l'appel est une COPIE de celui du serveur de la démo (serveur/server.mjs, handleChat), qui n'est dans aucun dépôt :
// un changement futur de ce serveur ne sera pas vu par les tests de ce dépôt.
// Économie : 2 messages au plus par passage ; 3 appels HTTP au plus (une seule nouvelle tentative par passage, tous messages confondus,
// seulement sur coupure réseau ou délai dépassé, jamais sur un code HTTP).
import { ErreurRobot } from '../commun/journal.js';

export const PLAFOND_MESSAGES = 2;
export const PLAFOND_APPELS_HTTP = 3;
export const DELAI_N8N_MS = 45_000;
const NOM_ENTETE = /^[A-Za-z0-9-]{1,80}$/;

/** Le contenu exact envoyé par le serveur de la démo à n8n (catalogue entier à chaque appel). */
export function construireAppelN8n({ premier, sessionId, metierId, catalogue, message }) {
  return {
    type: 'message',
    premier_appel: premier === true,
    session_id: sessionId,
    metier_id: metierId,
    metier: catalogue?.metier,
    catalogue_json: catalogue,
    message: String(message).trim(),
    environnement: 'demonstration',
    envoi_email_autorise: false,
  };
}

/** Copie de `normalize` du serveur de la démo : réponse n8n → { reply, quote, draft }. */
export function normaliser(data) {
  let d = Array.isArray(data) ? (data[0] || {}) : data;
  if (d && d.json && typeof d.json === 'object') d = d.json;
  if (!d || typeof d !== 'object') return { reply: String(d).slice(0, 4000) };
  const text = d.reply ?? d.output ?? d.text ?? d.message;
  return {
    reply: (typeof text === 'string' ? text : 'Réponse traitée.').slice(0, 4000),
    quote: d.quote || d.devis || null,
    draft: d.draft || d.brouillon || null,
  };
}

const estDelai = (e) => e?.name === 'TimeoutError' || e?.name === 'AbortError';

/**
 * Client du webhook : `envoyer(contenu)` → réponse normalisée. Les pannes deviennent ErreurRobot('E_N8N', { cause, statut? })
 * avec cause = 'reseau' | 'delai' | 'http' | 'credit' | 'json'. `nouvellesTentatives` dit si une tentative a été refaite.
 */
export function creerClientN8n({ fetch, adresse, entete, secret, delaiMs = DELAI_N8N_MS }) {
  if (typeof fetch !== 'function' || typeof adresse !== 'string' || !NOM_ENTETE.test(String(entete)) || typeof secret !== 'string' || !secret) {
    throw new ErreurRobot('E_SECRETS');
  }
  let https = false;
  try { https = new URL(adresse).protocol === 'https:'; } catch { https = false; }
  if (!https) throw new ErreurRobot('E_SECRETS');
  const etat = { messages: 0, appels: 0, nouvellesTentatives: 0 };

  async function envoyer(contenu) {
    if (etat.messages >= PLAFOND_MESSAGES) throw new ErreurRobot('E_PLAFOND');
    etat.messages += 1;
    for (;;) {
      if (etat.appels >= PLAFOND_APPELS_HTTP) throw new ErreurRobot('E_PLAFOND');
      etat.appels += 1;
      let statut, texte;
      try {
        const r = await fetch(adresse, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', [entete]: secret },
          body: JSON.stringify(contenu),
          redirect: 'error',
          signal: AbortSignal.timeout(delaiMs),
        });
        statut = r.status;
        texte = await r.text();
      } catch (e) {
        const cause = estDelai(e) ? 'delai' : 'reseau';
        if (etat.nouvellesTentatives < 1 && etat.appels < PLAFOND_APPELS_HTTP) { etat.nouvellesTentatives += 1; continue; }
        throw new ErreurRobot('E_N8N', { cause });
      }
      if (statut < 200 || statut > 299) {
        const credit = statut === 402 || /insufficient|cr[ée]dit|quota/i.test(String(texte ?? '').slice(0, 2000));
        throw new ErreurRobot('E_N8N', { cause: credit ? 'credit' : 'http', statut });
      }
      let json;
      try { json = JSON.parse(texte); } catch { throw new ErreurRobot('E_N8N', { cause: 'json' }); }
      return normaliser(json);
    }
  }

  return {
    envoyer,
    get messages() { return etat.messages; },
    get appels() { return etat.appels; },
    get nouvellesTentatives() { return etat.nouvellesTentatives; },
  };
}
