// Module « Visites » : le PDF du compte rendu (fonction appelable `visitesPdf`). Les DROITS ne sont pas refaits ici : la visite est lue par le MÊME service que `visitesBase`
// (compte, module, réserve au titulaire, jeton d'espace), action `lire_pour_pdf`, AVANT tout accès au stockage. Puis, hors de la transaction : photos lues et réduites,
// HTML (visites-pdf-document.js), PDF par le Chromium du devis, rangé sous visites/<espace>/<visite>/ et rendu par un lien signé de 10 minutes (jamais dans la réponse).
// Jamais un PDF amputé : une photo illisible ou un compte rendu trop lourd donne un refus clair. Journal : action et statut seulement (celui du service).
// Clients de la plateforme : absent (pas de Cloud SQL).
import { jetonLien, DUREE_LIEN_MAX_S } from './porte-base.js';
import { encoderChemin } from './porte-requetes.js';
import { ErreurVisites, ACTION_PDF, MESSAGE_DEMANDE_INVALIDE, MESSAGE_LIEN_IMPOSSIBLE } from './visites-base.js';
import { lirePersonnesEcran } from '../coeur/config.js';
import { compteRenduHtml, nomFichierCompteRendu, piedDuCompteRendu } from './visites-pdf-document.js';

/** Au-delà : refus (mesuré avec de vrais passages, voir la PR ; 30 photos est le critère). */
export const PDF_PHOTOS_MAX = 40;
/** Nom de RANGEMENT, le même pour toutes les visites : rien sur le client dans l'adresse ; le nom lisible n'est que dans `nom` de la réponse. */
export const NOM_RANGEMENT_PDF = 'compte-rendu.pdf';
export const COTE_PHOTO_PDF = 1600; // plus long côté, en points d'image, d'une photo mise dans le PDF
const QUALITE_JPEG = 80;
const DELAI_PDF_MS = 150_000;

export const MESSAGE_PDF_TROP_LOURD = `Ce compte rendu a trop de photos pour un PDF (${PDF_PHOTOS_MAX} au plus) : le PDF n'est pas fait.`;
export const MESSAGE_PDF_PHOTO = 'Une photo n\'a pas pu être lue : le PDF n\'est pas fait.';
export const MESSAGE_PDF_ECHEC = 'Le PDF n\'a pas pu être fabriqué. Réessaie.';

export const cheminPdfVisite = (espace, visiteId) => `visites/${espace}/${visiteId}/${NOM_RANGEMENT_PDF}`;

/** La photo réduite en JPEG (orientation de l'appareil appliquée), pour un PDF léger. */
export async function reduirePhoto(contenu) {
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const image = await loadImage(contenu);
  const echelle = Math.min(1, COTE_PHOTO_PDF / Math.max(image.width, image.height));
  const largeur = Math.max(1, Math.round(image.width * echelle));
  const hauteur = Math.max(1, Math.round(image.height * echelle));
  const toile = createCanvas(largeur, hauteur);
  const trait = toile.getContext('2d');
  trait.fillStyle = 'white'; // une image transparente sur fond blanc
  trait.fillRect(0, 0, largeur, hauteur);
  trait.drawImage(image, 0, 0, largeur, hauteur);
  return toile.toBuffer('image/jpeg', QUALITE_JPEG);
}

const LOGO_PDF = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;
const logoPdf = (v) => (typeof v === 'string' && v.length <= 1_500_000 && LOGO_PDF.test(v) ? v : null);
const texte = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * En-tête du PDF : « Mon entreprise » du Devis (même si le module Devis est éteint) s'il est rempli, sinon le nom et le logo de l'espace ; ce qui manque n'est pas écrit.
 * `donnees.document(collection, id)` : Firestore. Et les noms de l'espace pour « Faite par » (sinon l'e-mail).
 */
export function creerLecteurEnteteVisites({ donnees }) {
  return async (email) => {
    const [reglages, publique, personnes] = await Promise.all([
      donnees.document('devis_parametres', 'reglages'), donnees.document('reglages_maison', 'public'), lirePersonnesEcran(donnees),
    ]);
    const entreprise = [reglages?.entreprise, reglages?.emetteur].find((x) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length) ?? {};
    const a = entreprise.adresse;
    const adresse = typeof a === 'string' ? [texte(a)] : [texte(a?.ligne1), [texte(a?.codePostal), texte(a?.ville)].filter(Boolean).join(' ')];
    const e = String(email ?? '').trim().toLowerCase();
    const personne = personnes.find((p) => texte(p?.email).toLowerCase() === e);
    return {
      emetteur: {
        nom: texte(entreprise.nom) || texte(publique?.nom_espace), adresse: adresse.filter(Boolean),
        logo: logoPdf(entreprise.logo) ?? logoPdf(publique?.logo),
      },
      faitePar: texte(personne?.nom) || e,
    };
  };
}

const base = (brute) => {
  try { const u = new URL(String(brute ?? '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; }
};

/**
 * `service` : creerVisitesBase({ ..., actions: [ACTION_PDF] }). Le reste est injecté : lireConfiguration, lireConnexion (adresse de la base), stockage { lire, ecrire },
 * lireEntete(email), convertir(html, options), reduire(contenu), maintenant. `executer(appelant, demande)` : même forme que le service (creerAppelVisitesBase s'en sert tel quel).
 */
export function creerVisitesPdf({ service, lireConfiguration, lireConnexion, stockage, lireEntete, convertir, reduire = reduirePhoto, journal = () => {}, maintenant = Date.now }) {
  async function executer(appelant, demande) {
    const d = demande !== null && typeof demande === 'object' && !Array.isArray(demande) ? demande : {};
    // L'écran envoie `visite_id` seul (et `action` n'existe pas dans cette fonction).
    if (Object.keys(d).some((k) => k !== 'visite_id')) throw new ErreurVisites('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
    const lue = await service.executer(appelant, { action: ACTION_PDF, visite_id: d.visite_id }); // TOUS les contrôles sont là
    const debut = maintenant();
    const refuser = (code, message) => { journal({ action: 'pdf', statut: 'refus', code, dureeMs: maintenant() - debut }); return new ErreurVisites(code, message); };
    const { visite, elements, client } = lue;
    const photos = elements.filter((e) => e.genre === 'photo');
    if (photos.length > PDF_PHOTOS_MAX) throw refuser('pdf_trop_lourd', MESSAGE_PDF_TROP_LOURD);
    const config = await lireConfiguration();
    const adresse = base((await lireConnexion().catch(() => null))?.adresseBase);
    if (!adresse) throw refuser('lien_impossible', MESSAGE_LIEN_IMPOSSIBLE);
    const images = new Map();
    for (const p of photos) { // une à la fois : la mémoire ne garde que les images réduites
      try {
        const fichier = await stockage.lire(config.bucket, p.chemin);
        if (!fichier) throw new Error('absente');
        images.set(p.element_id, `data:image/jpeg;base64,${(await reduire(fichier.contenu)).toString('base64')}`);
      } catch { throw refuser('pdf_photo', MESSAGE_PDF_PHOTO); }
    }
    const nom = nomFichierCompteRendu(visite);
    const chemin = cheminPdfVisite(config.espace, visite.visite_id);
    // Même message pour les trois ; le code dit au journal où ça a échoué.
    const etape = async (code, faire) => { try { return await faire(); } catch { throw refuser(code, MESSAGE_PDF_ECHEC); } };
    const { emetteur, faitePar } = await etape('pdf_entete', () => lireEntete(visite.faite_par));
    const { pdf } = await etape('pdf_rendu', () => convertir(compteRenduHtml({ visite, elements, images, client, emetteur, faitePar }), { pied: piedDuCompteRendu(nom), delaiMs: DELAI_PDF_MS }));
    if (lue.a_blanc === true) return { ok: true, nom, a_blanc: true };
    await etape('pdf_rangement', () => stockage.ecrire(config.bucket, chemin, pdf, { contentType: 'application/pdf', remplacer: true }));
    const expiration = Math.floor(maintenant() / 1000) + DUREE_LIEN_MAX_S;
    journal({ action: 'pdf', statut: 'ok', dureeMs: maintenant() - debut });
    return { ok: true, nom, lien: `${adresse.origin}/storage/v1/object/sign/${encoderChemin(chemin)}?token=${jetonLien(config.cle_liens, chemin, expiration)}` };
  }
  return { executer };
}
