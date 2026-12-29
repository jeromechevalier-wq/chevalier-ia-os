// Sauvegarde du client : l'e-mail MENSUEL au client (décision du 29/12/2026), au compte Google du réglage (celui qui reçoit la sauvegarde). Ce fichier n'écrit que les textes :
// l'envoi passe par le fichier d'envoi de l'application et par la boîte d'envoi de l'espace (`<ESPACE>_COURRIEL_ENVOI_SMTP`), branchés dans depot.js. Français simple, tutoiement.
// Aucun détail technique ici : il ne va qu'au propriétaire (alertes).

export const lienDossier = (id) => `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
export const PHRASE_RETARD = 'La sauvegarde a pris du retard, on s’en occupe.';

const NOUVEAU_LIEN = 'Demande un nouveau lien « Autoriser » à la personne qui s’occupe de ton logiciel, puis clique dessus.';
const LIBERER = (combien) => `Libère ${combien} dans ton Google Drive (gros fichiers, vieux e-mails avec pièces jointes, photos, puis vide les corbeilles), ou prends plus de place chez Google (Google One).`;
const ON_S_EN_OCCUPE = 'Tu n’as rien à faire : la personne qui s’occupe de ton logiciel est prévenue.';

/** Pourquoi et quoi faire, selon la cause (liste fermée). */
function explication({ cause, place, sautes }) {
  if (cause === 'drive_trop_plein') {
    return {
      pourquoi: [
        'Il n’y a pas assez de place dans ton Google Drive. Rien n’a été envoyé cette fois.',
        `Place prise : ${place.place_prise} sur ${place.place_totale} (Drive, Gmail et Photos réunis).`,
        `Place libre : ${place.place_libre}.`,
        `La sauvegarde aurait pris : ${place.sauvegarde}. Ton Drive aurait alors été rempli à ${place.rempli_apres}, et la limite est de 90 %.`,
      ],
      quoiFaire: LIBERER(`au moins ${place.a_liberer} de place`),
    };
  }
  if (cause === 'drive_plein') return { pourquoi: ['Ton Google Drive est plein.'], quoiFaire: LIBERER('de la place') };
  if (cause === 'accord_retire') return { pourquoi: ['L’accès à ton Google Drive a été retiré, ou il a expiré.'], quoiFaire: NOUVEAU_LIEN };
  if (cause === 'acces_refuse') return { pourquoi: ['Google a refusé l’accès à ton Drive.'], quoiFaire: NOUVEAU_LIEN };
  if (cause === 'fichiers_sautes') return { pourquoi: [`Des fichiers n’ont pas pu être copiés (${sautes}). Elle n’est donc pas complète.`], quoiFaire: ON_S_EN_OCCUPE };
  return { pourquoi: ['Un problème technique l’a arrêtée.'], quoiFaire: ON_S_EN_OCCUPE };
}

const html = (lignes) => lignes.map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/https:\/\/\S+/g, (u) => `<a href="${u}">${u}</a>`)}</p>`).join('\n');

/** { mois: 'AAAA-MM', ok, cause?, place?, sautes?, dossier? (identifiant Drive) } → { objet, texte, html }. `cause: 'retard'` : un envoi coupé, une seule phrase. */
export function composerCourriel(message) {
  const quand = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${message.mois}-15T00:00:00Z`));
  let objet;
  let lignes;
  if (message.ok) {
    objet = `Ta sauvegarde est faite (${quand})`;
    lignes = [
      'Bonjour,',
      `Ta sauvegarde est faite. Elle est dans ton Google Drive : ${lienDossier(message.dossier)}`,
      ...(message.sautes ? [`Attention : des fichiers de plus de 200 Mo n’ont pas été copiés (${message.sautes}).`] : []),
      'Tu n’as rien à faire.',
    ];
  } else if (message.cause === 'retard') {
    objet = `La sauvegarde a pris du retard (${quand})`;
    lignes = ['Bonjour,', PHRASE_RETARD];
  } else {
    const { pourquoi, quoiFaire } = explication(message);
    objet = `Ta sauvegarde n’est pas faite (${quand})`;
    lignes = [
      'Bonjour,',
      'Ta sauvegarde de ce mois n’est pas faite. Voici pourquoi.',
      ...pourquoi,
      `Quoi faire : ${quoiFaire}`,
      'Un nouvel essai a lieu tout seul chaque nuit. Dès qu’il réussit, tu reçois un e-mail avec le lien. Rien n’a été effacé.',
    ];
  }
  return { objet, texte: lignes.join('\n\n'), html: html(lignes) };
}
