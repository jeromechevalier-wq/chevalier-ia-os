// Faux serveur `visitesBase` (fonction appelable) : données inventées, en mémoire. Aucune vraie base : ce que la base garantit est prouvé par outils/base/tests/214_visites.sql.
import { deflateSync, crc32 } from 'node:zlib';
import { JEROME } from './outils.js';

const ENTETES = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
export const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Une petite image unie (PNG fabriqué ici). */
export function png(r, v, b, l = 40, h = 30) {
  const bloc = (type, data) => {
    const corps = Buffer.concat([Buffer.from(type), data]);
    const n = Buffer.alloc(4); n.writeUInt32BE(data.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(corps) >>> 0);
    return Buffer.concat([n, corps, c]);
  };
  const tete = Buffer.alloc(13); tete.writeUInt32BE(l, 0); tete.writeUInt32BE(h, 4); tete[8] = 8; tete[9] = 2;
  const ligne = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: l }, () => [r, v, b]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), bloc('IHDR', tete), bloc('IDAT', deflateSync(Buffer.concat(Array(h).fill(ligne)))), bloc('IEND', Buffer.alloc(0))]).toString('base64');
}

export const NOM_PDF = '2026-12-25 Compte rendu de visite 2 - Société Exemple.pdf';

const moisEnCours = (j) => `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()).slice(0, 7)}-${String(j).padStart(2, '0')}`;

export const visite = (n, x = {}) => ({
  visite_id: uid(n), jour: moisEnCours(1), numero: 1, faite_par: JEROME, etat: 'a_relire', demande_id: uid(500 + n), demande_etat: 'en_cours',
  client_genre: 'organisation', client_id: uid(700 + n), client_nom: `Client ${n}`, adresse: `${n} rue du Test, Ville`, nb_textes: 1, nb_photos: 3, nb_localisations: 0, ...x,
});
export const element = (n, genre, x = {}) => ({ element_id: uid(900 + n), genre, texte: null, latitude: null, longitude: null, le: '2026-12-25T09:00:00.000Z', auteur: JEROME, ...x });
export const ELEMENTS = () => [
  element(1, 'photo'), element(2, 'photo'), element(3, 'photo'), element(4, 'texte', { texte: 'Le mur nord de la cuisine est humide sur deux mètres. Prévoir un traitement avant la pose du carrelage.' }),
  element(5, 'photo'), element(6, 'localisation', { latitude: 1, longitude: 2 }), element(7, 'photo'), element(8, 'texte', { texte: 'La fenêtre est à remplacer : mesurer avant de commander.' }),
];

const COULEURS = [[143, 138, 128], [164, 155, 143], [185, 180, 166]];

/**
 * `etat` : { visites, elements, panne: { <action>: true | { code, message, status } }, photoEnPanne: Set, retard: { <action>: ms } } (modifiable en cours de test).
 * `origines` : texte d'origine par element_id (la base le garde au premier changement, migration 218). `pdf` : appels à `visitesPdf`.
 * Rend { appels, etat }.
 */
export async function poserFauxVisites(page, options = {}) {
  const etat = { visites: [], elements: ELEMENTS(), clients: [], demandes: {}, retraitEnPanne: new Set(), retard: {}, panne: {}, photoEnPanne: new Set(), origines: {}, pdf: [], ...options };
  const corrige = (e) => etat.origines[e.element_id] !== undefined && etat.origines[e.element_id] !== e.texte;
  await page.route('**/visitesPdf', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    etat.pdf.push(route.request().postDataJSON()?.data ?? {});
    const panne = etat.panne.pdf;
    if (panne) return route.fulfill({ status: 400, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: panne.message, details: { code: panne.code } } }) });
    if (etat.retard?.pdf) await new Promise((r) => setTimeout(r, etat.retard.pdf));
    return route.fulfill({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, nom: NOM_PDF, lien: 'https://base.exemple.test/storage/v1/object/sign/visites/essai/x.pdf?token=t' } }) });
  });
  await page.route('https://base.exemple.test/**', (route) => route.fulfill({ status: 200, headers: ENTETES, contentType: 'application/pdf', body: '%PDF-essai' }));
  const appels = [];
  etat.fiches = [];
  await page.route('**/crmsqlBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    const rendre = (status, corps) => route.fulfill({ status, headers: ENTETES, contentType: 'application/json', body: JSON.stringify(corps) });
    if (c.action === 'choix_avec_qui') return rendre(200, { result: { etiquettes: [{ id: uid(801), code: 'client_particulier' }, { id: uid(802), code: 'client_entreprise' }], fournisseurs: [], organisations: [], personnes: [] } });
    etat.fiches.push(c);
    const deja = etat.clients.find((x) => x.nom.toLowerCase() === String(c.nom).toLowerCase());
    if (deja && !c.confirmer_doublon) return rendre(409, { error: { status: 'ALREADY_EXISTS', message: 'Une fiche porte déjà ce nom : c’est peut-être la même.', details: { code: 'doublon_nom', fiche_existante: { genre: deja.genre, id: deja.id, nom: deja.nom, archivee: false } } } });
    const fiche = { genre: c.action === 'creer_personne' ? 'personne' : 'organisation', id: uid(850 + etat.fiches.length), nom: c.nom, ville: null };
    etat.clients.push(fiche);
    return rendre(200, { result: { id: fiche.id, fiche } });
  });
  await page.route('**/visitesBase', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: ENTETES });
    const c = route.request().postDataJSON()?.data ?? {};
    appels.push(c);
    const ok = (d) => route.fulfill({ status: 200, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, ...d } }) });
    const refus = (status, http, message, code) => route.fulfill({ status: http, headers: ENTETES, contentType: 'application/json', body: JSON.stringify({ error: { status, message, ...(code ? { details: { code } } : {}) } }) });
    if (etat.retard[c.action]) await new Promise((r) => { setTimeout(r, etat.retard[c.action]); });
    if (c.action === 'envoyer' && etat.panneEnvoi?.(c)) return refus('INTERNAL', 500, 'INTERNAL');
    const panne = etat.panne[c.action];
    if (panne) return panne === true ? refus('INTERNAL', 500, 'panne') : refus(panne.status ?? 'FAILED_PRECONDITION', 400, panne.message, panne.code);
    const trouve = () => etat.visites.find((v) => v.visite_id === c.visite_id);
    switch (c.action) {
      case 'lister_visites': {
        const toutes = etat.visites.filter((v) => (!c.jour_debut || v.jour >= c.jour_debut) && (!c.jour_fin || v.jour <= c.jour_fin));
        const debut = c.decalage ?? 0;
        return ok({ visites: toutes.slice(debut, debut + (c.limite ?? 50)), total: toutes.length });
      }
      case 'lire_visite': return trouve() ? ok({ visite: { ...trouve() }, elements: etat.elements.map((e) => ({ ...e, ...(corrige(e) ? { corrige: true } : {}) })) }) : refus('NOT_FOUND', 404, 'Visite introuvable.', 'visite_introuvable');
      case 'lire_photo': {
        if (etat.photoEnPanne.has(c.element_id)) return refus('UNAVAILABLE', 503, 'panne');
        const n = Number(c.element_id.slice(-3));
        return ok({ type_mime: 'image/png', photo: png(...COULEURS[n % 3]) });
      }
      case 'corriger_texte': {
        const e = etat.elements.find((x) => x.element_id === c.element_id);
        if (c.texte_avant !== undefined && c.texte_avant !== e.texte) return refus('FAILED_PRECONDITION', 400, 'Ce texte a changé entre-temps : rien n’a été écrit.', 'texte_change');
        etat.origines[c.element_id] ??= e.texte;
        e.texte = c.texte;
        return ok({ element_id: c.element_id });
      }
      case 'lire_texte_origine': { const e = etat.elements.find((x) => x.element_id === c.element_id); return ok({ texte: e.texte, texte_origine: etat.origines[c.element_id] ?? null }); }
      case 'marquer_relue': trouve().etat = 'relue'; return ok({ visite_id: c.visite_id });
      case 'modifier_demande': {
        for (const v of etat.visites.filter((x) => x.demande_id === c.demande_id)) { if (c.adresse !== undefined) v.adresse = c.adresse || null; if (c.etat) v.demande_etat = c.etat; }
        return ok({ demande_id: c.demande_id });
      }
      case 'retirer_element': { if (etat.retraitEnPanne.has(c.element_id)) return refus('INTERNAL', 500, 'panne'); etat.elements = etat.elements.filter((e) => e.element_id !== c.element_id); return ok({ element_id: c.element_id }); }
      case 'lister_clients': return ok({ clients: etat.clients.filter((x) => (!c.client_id || x.id === c.client_id) && (!c.texte || x.nom.toLowerCase().includes(c.texte.toLowerCase()))).slice(0, c.limite ?? 20) });
      case 'envoyer': {
        // Comme la base : un renvoi du même élément n'écrit rien de plus ; la visite est créée au premier élément.
        const deja = etat.elements.some((e) => e.element_id === c.element_id);
        if (!trouve()) etat.visites.push({ visite_id: c.visite_id, jour: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()), numero: (etat.demandes[c.client_id] ?? []).find((d) => d.demande_id === c.demande_id)?.nb_visites + 1 || 1,
          faite_par: JEROME, etat: 'a_relire', demande_id: c.demande_id, demande_etat: 'en_cours', client_genre: c.client_genre, client_id: c.client_id, client_nom: etat.clients.find((x) => x.id === c.client_id)?.nom ?? 'Client', adresse: c.adresse ?? null, nb_textes: 0, nb_photos: 0, nb_localisations: 0 });
        if (!deja) etat.elements.push({ element_id: c.element_id, genre: c.genre, texte: c.texte ?? null, latitude: c.latitude ?? null, longitude: c.longitude ?? null, le: new Date().toISOString(), auteur: JEROME });
        return ok({ deja, visite_id: c.visite_id, demande_id: trouve().demande_id, numero: trouve().numero });
      }
      case 'lister_demandes': return ok({ demandes: etat.demandes[c.client_id] ?? [] });
      case 'changer_demande': {
        // Le faux serveur ne recompte pas : il pose un numéro inventé (« rendu par la base »), pour voir que l'écran relit.
        const cible = etat.clients.find((x) => x.id === c.client_id);
        const dem = (etat.demandes[c.client_id] ?? []).find((x) => x.demande_id === c.demande_id);
        Object.assign(trouve(), { client_genre: c.client_genre, client_id: c.client_id, ...(cible ? { client_nom: cible.nom } : {}), demande_id: c.demande_id, adresse: dem?.adresse ?? null, numero: (dem?.nb_visites ?? 0) + 1 });
        return ok({ visite_id: c.visite_id });
      }
      default: return refus('INVALID_ARGUMENT', 400, 'Demande invalide.', 'demande_invalide');
    }
  });
  return { appels, etat };
}
