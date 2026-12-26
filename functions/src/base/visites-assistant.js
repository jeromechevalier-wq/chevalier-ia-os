// Les Visites vues par l'assistant (outils mcp/outils/visites.js et lien des photos) : la même porte que l'écran (base/visites-base.js), avec en plus ce que le service
// ne contrôle pas : la RÉSERVE au titulaire, rejouée à chaque appel et à chaque photo déposée ; la création d'un client (par le répertoire, fonction fermée) ;
// le dépôt d'une photo reçue par le lien. Ni lien, ni nom, ni contenu au journal. Absent chez les clients de la plateforme (pas de Cloud SQL).
import { createHash } from 'node:crypto';
import { voieDeLAssistant } from '../mcp/voie-assistant.js';
import { visitesAllumees, visitesReservees } from '../mcp/outils-maison.js';
import { ErreurVisites, MESSAGE_ACCES_REFUSE, MESSAGE_MODULE_ETEINT, PROFILS_ECRITURE_VISITES } from './visites-base.js';

export const MESSAGE_PHOTO_RETIREE = 'Cette photo a été retirée du compte rendu : elle n\'est pas remise.';
const CODE_CLIENT = Object.freeze({ particulier: 'client_particulier', entreprise: 'client_entreprise' });

/** L'identifiant d'une photo, calculé à partir de la visite et du contenu : la renvoyer n'écrit rien deux fois. */
export function identifiantPhoto(visiteId, octets) {
  const h = createHash('sha256').update(String(visiteId).toLowerCase()).update(octets).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * `service` : creerVisitesBase ; `repertoire` : creerCrmsqlBase ; `lireReglage()` : la fiche reglages_maison/ecran, modules et réserve ; `estTitulaire(email)` : compte titulaire.
 * Fermé par défaut : fiche illisible = refus.
 */
export function creerAssistantVisites({ service, repertoire = null, lireReglage, estTitulaire = null }) {
  async function exiger(appelant) {
    let reglage = null;
    try { reglage = await lireReglage(); } catch { reglage = null; }
    if (!visitesAllumees(reglage)) throw new ErreurVisites('module_eteint', MESSAGE_MODULE_ETEINT);
    if (visitesReservees(reglage)) {
      let titulaire = false;
      try { titulaire = (await estTitulaire?.(String(appelant?.email ?? ''))) === true; } catch { titulaire = false; }
      if (!titulaire) throw new ErreurVisites('acces_refuse', MESSAGE_ACCES_REFUSE);
    }
  }

  async function executer(appelant, demande) {
    await exiger(appelant);
    return service.executer(appelant, demande);
  }

  /** Crée la fiche d'un client, et rien d'autre : type « client particulier » ou « client entreprise », champs en liste fermée. Le compte autorisé est contrôlé par le répertoire. */
  async function creerClient(appelant, saisie, { avantEcriture } = {}) {
    await exiger(appelant);
    if (!PROFILS_ECRITURE_VISITES.includes(appelant?.profil) || !repertoire) throw new ErreurVisites('acces_refuse', MESSAGE_ACCES_REFUSE);
    const code = CODE_CLIENT[saisie.type];
    if (!code) throw new ErreurVisites('demande_invalide', 'Particulier ou entreprise ?');
    const { etiquettes } = await repertoire.executer(appelant, { action: 'chercher_fiches', limite: 1 });
    const etiquette = etiquettes.find((e) => e.code === code);
    if (!etiquette) throw new ErreurVisites('refus_base', 'Le type de fiche « client » est introuvable dans le répertoire.');
    const champs = Object.fromEntries(['telephone', 'email', 'adresse'].filter((c) => saisie[c]).map((c) => [c, saisie[c]]));
    return repertoire.executer({ ...appelant, avantEcriture }, {
      action: saisie.type === 'entreprise' ? 'creer_organisation' : 'creer_personne', nom: saisie.nom, ...champs, etiquettes: [etiquette.id], confirmer_doublon: saisie.creer_quand_meme === true,
    });
  }

  /** Les fiches déjà là qui portent ce nom (pour le récapitulatif ; la base reste juge du doublon). */
  async function fichesProches(appelant, nom) {
    await exiger(appelant);
    if (!repertoire) return [];
    const { fiches } = await repertoire.executer(appelant, { action: 'chercher_fiches', texte: nom, limite: 5 });
    return fiches.map((f) => ({ genre: f.genre, id: f.id, nom: f.nom, type: f.type?.nom ?? null }));
  }

  /** Une photo reçue par le lien (depotdocument). `lien` : ce que le serveur a gardé à la création du lien. Rend { statut, corps, comptee }. */
  async function deposerPhoto({ octets, lien }) {
    const appelant = { voie: voieDeLAssistant(lien.acteur), email: lien.email, profil: lien.profil };
    const elementId = identifiantPhoto(lien.visite_id, octets);
    const refus = (statut, erreur) => ({ statut, corps: { ok: false, erreur }, comptee: false });
    try {
      const r = await executer(appelant, {
        action: 'envoyer', genre: 'photo', visite_id: lien.visite_id, element_id: elementId, client_genre: lien.client_genre, client_id: lien.client_id,
        demande_id: lien.demande_id, adresse: lien.adresse, photo: octets.toString('base64'),
      });
      if (r.deja) {
        const { elements } = await executer(appelant, { action: 'lire_visite', visite_id: lien.visite_id });
        if (!elements.some((e) => e.element_id === elementId)) return refus(409, MESSAGE_PHOTO_RETIREE);
        return { statut: 200, corps: { ok: true, message: 'Photo déjà là.' }, comptee: false };
      }
      return { statut: 200, corps: { ok: true }, comptee: true };
    } catch (e) {
      if (!(e instanceof ErreurVisites)) return refus(500, 'La photo n\'a pas pu être enregistrée. Réessaie.');
      return refus(e.code === 'acces_refuse' || e.code === 'module_eteint' ? 403 : e.code === 'base' ? 503 : 422, e.message);
    }
  }

  return { executer, creerClient, fichesProches, deposerPhoto };
}
