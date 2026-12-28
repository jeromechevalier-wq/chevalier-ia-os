// Module « Visites » (spec du 25/12/2026, PR 1) : le service qui LIT et ÉCRIT les demandes, les visites et les éléments du compte rendu dans la base Cloud SQL d'une maison (migration 214).
// La même porte pour l'écran (à venir) et pour l'assistant (outils mcp/outils/visites.js, décision 48). Même transaction que la porte (creerAccesBase) : l'espace vient du SECRET, l'identité de l'e-mail vérifié.
// Les règles (client, demande, numéro de visite, renvois, cadenas) sont DANS la base : ce service contrôle la forme, range la photo dans le stockage et traduit les refus.
// Garde-fous (tests/visites-service.test.js) : voies fermées (n8n et robots refusés), module éteint = refus AVANT la configuration et la base, listes fermées, SQL constant,
// chemin de fichier fabriqué ICI (jamais reçu), journal sans e-mail, nom, texte ni identifiant.
// Clients de la plateforme : absent (pas de Cloud SQL).
import { creerAccesBase, jetonLien, ConfigurationAbsente, essaiABlancPermis, comptesEssaiABlancPropres, MESSAGE_ESSAI_A_BLANC_REFUSE, DUREE_LIEN_MAX_S } from './porte-base.js';
import { encoderChemin } from './porte-requetes.js';
import { traduireRefusCrmsql } from './crmsql-base.js';
import { visitesAllumees, visitesReservees, visitesReserveMalFormee, MODULE_VISITES_ASSISTANT, CODE_RESERVES_MAL_FORMES } from '../mcp/outils-maison.js';
import { emailDans } from '../securite/reglages-maison.js';

export const MODULE_VISITES = MODULE_VISITES_ASSISTANT;
export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_MODULE_ETEINT = 'Le module « Visites » n\'est pas allumé dans cet espace.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLE = 'Les visites ne sont pas encore installées dans la base.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_PHOTO_REFUSEE = 'Cette photo n\'est pas lisible (JPEG, PNG ou WebP, 5 Mo au plus).';

export const MESSAGE_TEXTE_CHANGE = 'Ce texte a changé entre-temps : rien n\'a été écrit.';
export const MESSAGE_LIEN_IMPOSSIBLE = 'Le lien de la photo n\'a pas pu être fabriqué (adresse de la base non réglée) : ouvre la visite à l\'écran.';

export const ACTIONS_LECTURE_VISITES = Object.freeze(['lister_clients', 'lister_demandes', 'lister_visites', 'lire_visite', 'lire_photo', 'lire_texte_origine']);
export const ACTIONS_ECRITURE_VISITES = Object.freeze(['envoyer', 'corriger_texte', 'retirer_element', 'marquer_relue', 'modifier_demande', 'changer_demande']);
export const ACTIONS_VISITES = Object.freeze([...ACTIONS_LECTURE_VISITES, ...ACTIONS_ECRITURE_VISITES]);
/** La lecture du PDF (chemins des photos, adresse de la fiche du client) : HORS de ACTIONS_VISITES, permise seulement au service créé pour `visitesPdf` (base/visites-pdf.js). */
export const ACTION_PDF = 'lire_pour_pdf';
/** Décision 48 (MCP complet) : ce que l'assistant peut faire. `retirer_element` reste fermé (aucune porte ne remet un élément retiré). */
export const ACTIONS_ASSISTANT_VISITES = Object.freeze([...ACTIONS_LECTURE_VISITES, 'envoyer', 'corriger_texte', 'marquer_relue', 'modifier_demande', 'changer_demande']);
export const PROFILS_ECRITURE_VISITES = Object.freeze(['ecriture', 'complet']);
const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
export const VOIES_VISITES = Object.freeze(['navigateur', ...VOIES_ASSISTANT]);

export const PHOTO_MAX_OCTETS = 5 * 1024 * 1024;
export const TEXTE_MAX = 5000;
export const ADRESSE_MAX = 500;
export const LIMITE_DEFAUT = 50;
export const LIMITE_MAX = 200;

export const CLES_DEMANDE_VISITES = Object.freeze({
  lister_clients: ['texte', 'limite', 'client_id'],
  lister_demandes: ['client_genre', 'client_id'],
  lister_visites: ['texte', 'jour_debut', 'jour_fin', 'limite', 'decalage'],
  lire_visite: ['visite_id'],
  lire_pour_pdf: ['visite_id'],
  lire_photo: ['element_id'],
  lire_texte_origine: ['element_id'],
  envoyer: ['visite_id', 'element_id', 'genre', 'client_genre', 'client_id', 'demande_id', 'adresse', 'texte', 'texte_origine', 'latitude', 'longitude', 'photo'],
  corriger_texte: ['element_id', 'texte', 'texte_avant'],
  retirer_element: ['element_id'],
  marquer_relue: ['visite_id', 'relue'],
  modifier_demande: ['demande_id', 'adresse', 'etat'],
  changer_demande: ['visite_id', 'client_genre', 'client_id', 'demande_id', 'adresse'],
});

export const REFUS_VISITES = Object.freeze({
  qui_obligatoire: { appel: 'permission-denied', message: 'Ton identité n\'a pas pu être vérifiée.' },
  client_introuvable: { appel: 'not-found', message: 'Client introuvable.' },
  demande_introuvable: { appel: 'not-found', message: 'Demande introuvable.' },
  demande_close: { appel: 'failed-precondition', message: 'Cette demande n\'est plus en cours.' },
  visite_introuvable: { appel: 'not-found', message: 'Visite introuvable.' },
  element_introuvable: { appel: 'not-found', message: 'Élément introuvable.' },
  texte_obligatoire: { appel: 'invalid-argument', message: 'Le texte est vide.' },
  texte_trop_long: { appel: 'invalid-argument', message: 'Un des textes est trop long.' },
  envoi_invalide: { appel: 'invalid-argument', message: MESSAGE_DEMANDE_INVALIDE },
  visite_par_ecran: { appel: 'permission-denied', message: 'Cette écriture n\'est pas permise.' },
});

export class ErreurVisites extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurVisites'; this.code = code; }
}

// ———————————————————— le SQL (constant ; valeurs en $n typés ; chaque vue lue est filtrée par l'espace)
const ESPACE = 'public.espace_obligatoire()';
const CHERCHE = (colonne) => `($1::text = '' or position(public.tresorerie_reprise_nom($1::text) in public.tresorerie_reprise_nom(${colonne})) > 0)`;
const CLIENTS = (genre, table, liens, colonne, code) => `select '${genre}'::text as genre, f.id, f.nom, f.ville,`
  // La dernière VISITE, pas la dernière demande : repasser sur une demande ancienne remet le client en tête.
  + ` (select max(v.cree_le) from public.crmsql_affaires d join public.visites v on v.espace_id = d.espace_id and v.demande_id = d.id and v.archive_le is null`
  + ` where d.espace_id = ${ESPACE} and d.${colonne} = f.id) as derniere`
  + ` from public.${table} f where f.espace_id = ${ESPACE} and f.archive_le is null and ${CHERCHE('f.nom')}`
  + ` and exists (select 1 from public.${liens} l join public.crmsql_etiquettes e on e.espace_id = ${ESPACE} and e.id = l.etiquette_id`
  + ` where l.espace_id = ${ESPACE} and l.${colonne} = f.id and l.actif and e.code = '${code}')`;
const COLONNES_VISITE = 'visite_id, jour::text as jour, numero, faite_par, etat, demande_id, demande_etat, client_genre, client_id, client_nom, adresse, nb_textes, nb_photos, nb_localisations';
const FILTRE_VISITES = `from public.v_visites where espace_id = ${ESPACE} and ($1::text = '' or ${CHERCHE('client_nom')} or ${CHERCHE("coalesce(adresse, '')")})`
  + ' and ($2::date is null or jour >= $2::date) and ($3::date is null or jour <= $3::date)';
export const SQL_VISITES = Object.freeze({
  // Les derniers clients visités d'abord, puis par nom. Seules les fiches « client » (décision 38).
  lister_clients: `select genre, id, nom, ville from (${CLIENTS('personne', 'crmsql_personnes', 'crmsql_personnes_etiquettes', 'personne_id', 'client_particulier')} union all `
    + `${CLIENTS('organisation', 'crmsql_organisations', 'crmsql_organisations_etiquettes', 'organisation_id', 'client_entreprise')}) c`
    + ' where ($3::uuid is null or id = $3::uuid) order by derniere desc nulls last, public.tresorerie_reprise_nom(nom), id limit $2::int',
  lister_demandes: `select demande_id, adresse, etat, nb_visites from public.v_visites_demandes where espace_id = ${ESPACE} and client_genre = $1::text and client_id = $2::uuid and etat = 'en_cours' and nb_visites > 0 order by demande_id`,
  lister_visites: `select ${COLONNES_VISITE}, count(*) over ()::int as total ${FILTRE_VISITES} order by jour desc, cree_le desc, visite_id limit $4::int offset $5::int`,
  visite: `select ${COLONNES_VISITE} from public.v_visites where espace_id = ${ESPACE} and visite_id = $1::uuid`,
  elements: 'select e.id as element_id, e.genre, e.texte, (e.texte_origine is not null and e.texte_origine is distinct from e.texte) as corrige, e.latitude::float8 as latitude, e.longitude::float8 as longitude, e.cree_le, e.cree_par as auteur'
    + ` from public.visites_elements e where e.espace_id = ${ESPACE} and e.visite_id = $1::uuid and e.archive_le is null order by e.ordre`,
  photo: `select chemin, type_mime from public.visites_elements where espace_id = ${ESPACE} and id = $1::uuid and genre = 'photo' and archive_le is null`,
  // Le texte d'origine (218) : rien pour un élément retiré ni pour une visite archivée.
  texte_origine: 'select e.texte, e.texte_origine from public.visites_elements e join public.visites v on v.espace_id = e.espace_id and v.id = e.visite_id'
    + ` where e.espace_id = ${ESPACE} and e.id = $1::uuid and e.genre = 'texte' and e.archive_le is null and v.archive_le is null`,
  elements_pdf: 'select e.id as element_id, e.genre, e.texte, e.chemin from public.visites_elements e'
    + ` where e.espace_id = ${ESPACE} and e.visite_id = $1::uuid and e.archive_le is null and e.genre in ('texte', 'photo') order by e.ordre`,
  // L'adresse de la fiche du client, pour le cadre « Client » du PDF.
  adresse_personne: `select adresse, code_postal, ville from public.crmsql_personnes where espace_id = ${ESPACE} and id = $1::uuid`,
  adresse_organisation: `select adresse, code_postal, ville from public.crmsql_organisations where espace_id = ${ESPACE} and id = $1::uuid`,
  ouvrir_ecriture: 'select public.visites_ouvrir_ecriture($1::text)',
  texte_verrouille: `select texte from public.visites_elements where espace_id = ${ESPACE} and id = $1::uuid and genre = 'texte' and archive_le is null for update`,
  envoyer: 'select public.visite_envoyer($1::uuid, $2::text, $3::uuid, $4::uuid, $5::text, $6::uuid, $7::text, $8::text, $9::numeric, $10::numeric, $11::text, $12::text, $13::integer, $14::text) as r',
  corriger_texte: 'select public.visite_corriger_texte($1::uuid, $2::text, $3::text)',
  retirer_element: 'select public.visite_retirer_element($1::uuid, $2::text)',
  marquer_relue: 'select public.visite_marquer_relue($1::uuid, $2::boolean, $3::text)',
  modifier_demande: 'select public.visite_modifier_demande($1::uuid, $2::text, $3::text, $4::text)',
  changer_demande: 'select public.visite_changer_demande($1::uuid, $2::text, $3::uuid, $4::uuid, $5::text, $6::text)',
});

// ———————————————————— la forme de la demande
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalide = () => new ErreurVisites('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
const absent = (v) => v === undefined || v === null;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw invalide(); return v.toLowerCase(); };
const idFacultatif = (v) => (absent(v) ? null : id(v));
const texte = (v, max) => { if (absent(v)) return null; if (typeof v !== 'string' || v.length > max) throw invalide(); return v; };
const entier = (v, min, max, defaut) => { if (absent(v)) return defaut; if (!Number.isInteger(v) || v < min || v > max) throw invalide(); return v; };
const parmi = (v, liste) => { if (!liste.includes(v)) throw invalide(); return v; };
const nombre = (v, max) => { if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > max) throw invalide(); return v; };
const jour = (v) => { if (absent(v)) return null; if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) throw invalide(); return v; };
const clientFacultatif = (d) => (absent(d.client_id) ? { client_genre: null, client_id: null } : { client_genre: parmi(d.client_genre, ['personne', 'organisation']), client_id: id(d.client_id) });

/** La photo reçue en base64 : le format est lu dans les premiers octets, jamais cru sur parole. */
export function photoRecue(base64) {
  const refus = () => new ErreurVisites('photo_refusee', MESSAGE_PHOTO_REFUSEE);
  if (typeof base64 !== 'string' || base64.length === 0 || base64.length > Math.ceil(PHOTO_MAX_OCTETS / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw refus();
  const contenu = Buffer.from(base64, 'base64');
  if (contenu.length === 0 || contenu.length > PHOTO_MAX_OCTETS) throw refus();
  if (contenu.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { contenu, type: 'image/jpeg', extension: 'jpg' };
  if (contenu.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { contenu, type: 'image/png', extension: 'png' };
  if (contenu.toString('latin1', 0, 4) === 'RIFF' && contenu.toString('latin1', 8, 12) === 'WEBP') return { contenu, type: 'image/webp', extension: 'webp' };
  throw refus();
}

/** Contrôle la demande d'une action et rend ses arguments rangés. Aucune connexion n'est ouverte avant. */
export function controlerDemandeVisites(action, d) {
  if (Object.keys(d).some((k) => k !== 'action' && !CLES_DEMANDE_VISITES[action].includes(k))) throw invalide();
  switch (action) {
    case 'lister_clients': return { texte: (texte(d.texte, 100) ?? '').trim(), limite: entier(d.limite, 1, LIMITE_MAX, 20), client_id: idFacultatif(d.client_id) };
    case 'lister_demandes': return { client_genre: parmi(d.client_genre, ['personne', 'organisation']), client_id: id(d.client_id) };
    case 'lister_visites': return { texte: (texte(d.texte, 100) ?? '').trim(), jour_debut: jour(d.jour_debut), jour_fin: jour(d.jour_fin), limite: entier(d.limite, 1, LIMITE_MAX, LIMITE_DEFAUT), decalage: entier(d.decalage, 0, 100_000, 0) };
    case 'lire_visite': case 'lire_pour_pdf': return { visite_id: id(d.visite_id) };
    case 'lire_photo': case 'lire_texte_origine': case 'retirer_element': return { element_id: id(d.element_id) };
    case 'corriger_texte': return { element_id: id(d.element_id), texte: texte(d.texte, TEXTE_MAX), texte_avant: texte(d.texte_avant, TEXTE_MAX) };
    case 'marquer_relue': { if (!absent(d.relue) && typeof d.relue !== 'boolean') throw invalide(); return { visite_id: id(d.visite_id), relue: d.relue !== false }; }
    case 'modifier_demande': {
      const a = { demande_id: id(d.demande_id), adresse: texte(d.adresse, ADRESSE_MAX), etat: absent(d.etat) ? null : parmi(d.etat, ['en_cours', 'acceptee', 'sans_suite']) };
      if (a.adresse === null && a.etat === null) throw invalide();
      return a;
    }
    case 'changer_demande': return { visite_id: id(d.visite_id), client_genre: parmi(d.client_genre, ['personne', 'organisation']), client_id: id(d.client_id), demande_id: id(d.demande_id), adresse: texte(d.adresse, ADRESSE_MAX) };
    case 'envoyer': {
      const genre = parmi(d.genre, ['texte', 'photo', 'localisation']);
      // Un champ d'un autre genre est une erreur de l'appareil : refusé plutôt qu'ignoré.
      if ((genre !== 'texte' && (!absent(d.texte) || !absent(d.texte_origine))) || (genre !== 'photo' && !absent(d.photo)) || (genre !== 'localisation' && (!absent(d.latitude) || !absent(d.longitude)))) throw invalide();
      return {
        visite_id: id(d.visite_id), element_id: id(d.element_id), genre, ...clientFacultatif(d), demande_id: idFacultatif(d.demande_id), adresse: texte(d.adresse, ADRESSE_MAX),
        texte: genre === 'texte' ? texte(d.texte, TEXTE_MAX) : null,
        texte_origine: genre === 'texte' ? texte(d.texte_origine, TEXTE_MAX) : null,
        latitude: genre === 'localisation' ? nombre(d.latitude, 90) : null, longitude: genre === 'localisation' ? nombre(d.longitude, 180) : null,
        photo: genre === 'photo' ? photoRecue(d.photo) : null,
      };
    }
    default: throw invalide();
  }
}

/** Les mêmes espaces retirés que la base (`btrim`) : les espaces seuls, au début et à la fin. */
export const sansEspaces = (v) => String(v ?? '').replace(/^ +| +$/g, '');
const adresseHttps = (brute) => {
  try { const u = new URL(String(brute ?? '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; }
};
const introuvable = () => new ErreurVisites('element_introuvable', REFUS_VISITES.element_introuvable.message);

export const cheminPhoto = (espace, visiteId, elementId, extension) => `visites/${espace}/${visiteId}/${elementId}.${extension}`;
const isoHeure = (v) => (v instanceof Date ? v.toISOString() : (v ?? null));

const PORTES = Object.freeze({
  // Une fiche de plus est lue pour dire que la liste est coupée.
  lister_clients: async (cx, a) => {
    const lignes = (await cx.interroger(SQL_VISITES.lister_clients, [a.texte, a.limite + 1, a.client_id])).rows;
    return { clients: lignes.slice(0, a.limite), ...(lignes.length > a.limite ? { tronque: true } : {}) };
  },
  lister_demandes: async (cx, a) => ({ demandes: (await cx.interroger(SQL_VISITES.lister_demandes, [a.client_genre, a.client_id])).rows }),
  lister_visites: async (cx, a) => {
    const lignes = (await cx.interroger(SQL_VISITES.lister_visites, [a.texte, a.jour_debut, a.jour_fin, a.limite, a.decalage])).rows;
    // Page après la dernière : aucune ligne ne porte le total, il est relu sur la première.
    const premiere = lignes.length || !a.decalage ? lignes : (await cx.interroger(SQL_VISITES.lister_visites, [a.texte, a.jour_debut, a.jour_fin, 1, 0])).rows;
    return { visites: lignes.map(({ total, ...v }) => v), total: premiere[0]?.total ?? 0 };
  },
  lire_visite: async (cx, a) => {
    const visite = (await cx.interroger(SQL_VISITES.visite, [a.visite_id])).rows[0];
    if (!visite) throw new ErreurVisites('visite_introuvable', REFUS_VISITES.visite_introuvable.message);
    const elements = (await cx.interroger(SQL_VISITES.elements, [a.visite_id])).rows.map(({ cree_le: le, corrige, ...e }) => ({ ...e, ...(corrige === true ? { corrige: true } : {}), le: isoHeure(le) }));
    return { visite, elements };
  },
  lire_pour_pdf: async (cx, a) => {
    const visite = (await cx.interroger(SQL_VISITES.visite, [a.visite_id])).rows[0];
    if (!visite) throw new ErreurVisites('visite_introuvable', REFUS_VISITES.visite_introuvable.message);
    const elements = (await cx.interroger(SQL_VISITES.elements_pdf, [a.visite_id])).rows;
    const sql = visite.client_genre === 'personne' ? SQL_VISITES.adresse_personne : SQL_VISITES.adresse_organisation;
    return { visite, elements, client: (await cx.interroger(sql, [visite.client_id])).rows[0] ?? null };
  },
  lire_texte_origine: async (cx, a) => {
    const ligne = (await cx.interroger(SQL_VISITES.texte_origine, [a.element_id])).rows[0];
    if (!ligne) throw introuvable();
    return { texte: ligne.texte, texte_origine: ligne.texte_origine ?? null };
  },
  lire_photo: async (cx, a, { config, stockage, assistant, lireConnexion, maintenant }) => {
    const ligne = (await cx.interroger(SQL_VISITES.photo, [a.element_id])).rows[0];
    // L'assistant ne reçoit pas les octets : un lien signé de 10 minutes, servi par la porte. Jamais journalisé.
    if (assistant) {
      if (!ligne) throw introuvable();
      let connexion = null;
      try { connexion = await lireConnexion?.(); } catch { connexion = null; }
      const base = adresseHttps(connexion?.adresseBase);
      if (!base) throw new ErreurVisites('lien_impossible', MESSAGE_LIEN_IMPOSSIBLE);
      const expiration = Math.floor(maintenant() / 1000) + DUREE_LIEN_MAX_S;
      return {
        type_mime: ligne.type_mime, lienValableMinutes: DUREE_LIEN_MAX_S / 60,
        lien: `${base.origin}/storage/v1/object/sign/${encoderChemin(ligne.chemin)}?token=${jetonLien(config.cle_liens, ligne.chemin, expiration)}`,
      };
    }
    const fichier = ligne ? await stockage.lire(config.bucket, ligne.chemin) : null;
    if (!fichier) throw new ErreurVisites('element_introuvable', REFUS_VISITES.element_introuvable.message);
    return { type_mime: ligne.type_mime, photo: fichier.contenu.toString('base64') };
  },
  envoyer: async (cx, a, { qui, config, stockage, aBlanc }) => {
    const chemin = a.photo ? cheminPhoto(config.espace, a.visite_id, a.element_id, a.photo.extension) : null;
    // Texte remis au propre avant son premier enregistrement : on enregistre d'abord les mots de la personne, puis le texte propre, dans la MÊME transaction.
    const original = a.texte_origine === null || a.texte_origine === undefined ? null : sansEspaces(a.texte_origine);
    const remis = original !== null && original !== sansEspaces(a.texte);
    const r = (await cx.interroger(SQL_VISITES.envoyer, [a.visite_id, a.client_genre, a.client_id, a.demande_id, a.adresse, a.element_id, a.genre, remis ? original : a.texte, a.latitude, a.longitude,
      chemin, a.photo?.type ?? null, a.photo?.contenu.length ?? null, qui])).rows[0].r;
    // « Déjà là » : rien n'est corrigé (un renvoi n'annule jamais une correction plus récente).
    if (remis && !r.deja) {
      await cx.interroger(SQL_VISITES.corriger_texte, [a.element_id, a.texte, qui]);
      const relu = (await cx.interroger(SQL_VISITES.texte_origine, [a.element_id])).rows[0];
      if (relu?.texte_origine !== original) throw new ErreurVisites('original_non_garde', 'Le texte d\'origine n\'a pas pu être gardé : rien n\'a été écrit.');
    }
    // La photo est rangée DANS la transaction, après l'accord de la base : un échec du stockage annule la ligne (jamais de ligne sans fichier).
    if (a.photo && !r.deja && !aBlanc) await stockage.ecrire(config.bucket, chemin, a.photo.contenu, { contentType: a.photo.type, remplacer: true });
    return r;
  },
  corriger_texte: async (cx, a, { qui }) => {
    if (a.texte_avant !== null) {
      // Le verrou des écritures d'abord (même ordre que les fonctions de la base : pas d'interblocage), puis la ligne, relue sous verrou.
      await cx.interroger(SQL_VISITES.ouvrir_ecriture, [qui]);
      const ligne = (await cx.interroger(SQL_VISITES.texte_verrouille, [a.element_id])).rows[0];
      if (!ligne) throw introuvable();
      if (ligne.texte !== a.texte_avant) throw new ErreurVisites('texte_change', MESSAGE_TEXTE_CHANGE);
    }
    await cx.interroger(SQL_VISITES.corriger_texte, [a.element_id, a.texte, qui]);
    return { element_id: a.element_id };
  },
  retirer_element: async (cx, a, { qui }) => { await cx.interroger(SQL_VISITES.retirer_element, [a.element_id, qui]); return { element_id: a.element_id }; },
  marquer_relue: async (cx, a, { qui }) => { await cx.interroger(SQL_VISITES.marquer_relue, [a.visite_id, a.relue, qui]); return { visite_id: a.visite_id }; },
  modifier_demande: async (cx, a, { qui }) => { await cx.interroger(SQL_VISITES.modifier_demande, [a.demande_id, a.adresse, a.etat, qui]); return { demande_id: a.demande_id }; },
  changer_demande: async (cx, a, { qui }) => { await cx.interroger(SQL_VISITES.changer_demande, [a.visite_id, a.client_genre, a.client_id, a.demande_id, a.adresse, qui]); return { visite_id: a.visite_id }; },
});

/**
 * « Les visites sont-elles ouvertes à ce compte ? » : module listé, et, si le répertoire ou les visites sont réservés au titulaire, compte titulaire (comme les Échéances).
 * Fiche illisible : faux (le service refuse). La liste des titulaires n'est lue que s'il y a une réserve ; illisible = non titulaire.
 * Champ des réserves mal formé : réservé, avec une ligne de journal qui ne porte que le code.
 */
export function creerVisitesOuvertes({ lireReglageModules, comptesTitulaires, journal = () => {} }) {
  return async (email) => {
    const reglage = await lireReglageModules();
    if (!visitesAllumees(reglage)) return false;
    if (visitesReserveMalFormee(reglage)) journal({ statut: 'refus_non_titulaires', code: CODE_RESERVES_MAL_FORMES });
    return !visitesReservees(reglage) || (await emailDans(comptesTitulaires, email, 'normalisee')) === true;
  };
}

/**
 * Le service. Tout est injecté : lireConfiguration, ouvrirConnexion, moduleAllume(email) (creerVisitesOuvertes ; FERMÉ par défaut), stockage (photos),
 * estCompteAutorise(email) (voies d'assistant, fermé par défaut), lireConnexion (adresse de la base, pour le lien
 * d'une photo rendu à l'assistant), comptesEssaiABlanc, journal, maintenant. `executer({ voie, email, mentions, profil, aBlanc? }, demande)` : une écriture d'assistant exige le profil.
 */
export function creerVisitesBase({ lireConfiguration, ouvrirConnexion, moduleAllume = null, stockage = null, lireConnexion = null, estCompteAutorise = null, comptesEssaiABlanc = [], journal = () => {}, maintenant = Date.now, actions = ACTIONS_VISITES }) {
  const titulaires = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulaires });
  const oui = async (f) => { try { return typeof f === 'function' && (await f()) === true; } catch { return false; } };

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = demande !== null && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    const action = actions.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const echouer = (code, message) => { noter('refus', code); throw new ErreurVisites(code, message); };
    if (!VOIES_VISITES.includes(appelant?.voie)) echouer('voie_refusee', MESSAGE_ACCES_REFUSE);
    if (!action) echouer('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
    const email = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!email) echouer('acces_refuse', MESSAGE_ACCES_REFUSE);
    if (VOIES_ASSISTANT.includes(appelant.voie)) {
      if (!ACTIONS_ASSISTANT_VISITES.includes(action)) echouer('voie_refusee', MESSAGE_ACCES_REFUSE);
      if (ACTIONS_ECRITURE_VISITES.includes(action) && !PROFILS_ECRITURE_VISITES.includes(appelant.profil)) echouer('acces_refuse', MESSAGE_ACCES_REFUSE);
      // La localisation vient de l'appareil sur place ; une correction d'assistant dit toujours le texte qu'elle remplace.
      if (action === 'envoyer' && d.genre === 'localisation') echouer('voie_refusee', MESSAGE_ACCES_REFUSE);
      if (action === 'corriger_texte' && typeof d.texte_avant !== 'string') echouer('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
      if (!(await oui(estCompteAutorise && (() => estCompteAutorise(email))))) echouer('acces_refuse', MESSAGE_ACCES_REFUSE);
    }
    if (!(await oui(moduleAllume && (() => moduleAllume(email))))) echouer('module_eteint', MESSAGE_MODULE_ETEINT);
    let config;
    try { config = await lireConfiguration(); } catch (e) { echouer(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'pas_branchee_secret', MESSAGE_PAS_BRANCHEE); }
    const aBlanc = appelant.aBlanc === true;
    if (aBlanc && !essaiABlancPermis(config, { voie: appelant.voie, utilisateur: email }, titulaires)) echouer('essai_a_blanc_refuse', MESSAGE_ESSAI_A_BLANC_REFUSE);
    if (appelant.voie === 'navigateur' && (appelant.mentions?.role !== 'authenticated' || appelant.mentions?.espace_base !== config.espace)) echouer('acces_refuse', MESSAGE_ACCES_REFUSE);
    let a;
    try { a = controlerDemandeVisites(action, d); } catch (e) { echouer(e.code, e.message); }
    const identite = { voie: appelant.voie, utilisateur: email, ...(aBlanc ? { aBlanc: true } : {}) };
    let resultat;
    try {
      resultat = await acces.dansTransaction(config, identite, ACTIONS_LECTURE_VISITES.includes(action) || action === ACTION_PDF, (cx) => PORTES[action](cx, a, { qui: email, config, stockage, aBlanc, assistant: VOIES_ASSISTANT.includes(appelant.voie), lireConnexion, maintenant }));
    } catch (e) {
      let t;
      if (e instanceof ErreurVisites) t = { code: e.code, message: e.message, journal: e.code };
      else if (e?.code === 'P0001' && Object.hasOwn(REFUS_VISITES, e.detail)) t = { code: e.detail, message: REFUS_VISITES[e.detail].message, journal: e.detail };
      else {
        t = traduireRefusCrmsql(e);
        if (t.code === 'pas_installe') t = { ...t, message: MESSAGE_PAS_INSTALLE };
      }
      noter(t.code === 'base' ? 'erreur' : 'refus', t.journal);
      throw new ErreurVisites(t.code, t.message);
    }
    noter('ok', aBlanc ? 'a_blanc' : undefined);
    return { ok: true, ...resultat, ...(aBlanc ? { a_blanc: true } : {}) };
  }

  return { executer };
}
