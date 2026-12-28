// Dépôt du fichier Excel du prévisionnel (PR 6) : la fenêtre « Déposer le fichier » (la même fenêtre qui écrit que « Ajouter une facture » : `fenetreAction`, qui reste OUVERTE avec la phrase du serveur si le
// fichier est refusé). Le contrôle d'un fichier (nom, taille, « PK ») est recopié ici et non importé des Factures : aucun module n'en exige un autre (règle du 05/11/2026) ; leur comportement est le même.
// Rien n'est écrit ici que par `donnees.deposerFichier` (la porte). L'alerte « ce fichier semble ancien » est dite par l'écran, après la fermeture de la fenêtre (comme le dessin 5-ancien-fichier).
import { h } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { TEXTES, messageErreurFenetre, tailleLisibleMo, verifierMetadonnees, verifierContenuExcel } from './logique.js';

/** Le contenu du fichier en base64 (par morceaux : un fichier de 10 Mo ne tient pas dans un seul appel). */
export async function enBase64(f) {
  const octets = new Uint8Array(await f.arrayBuffer());
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}

/** Contrôle complet d'un fichier choisi : un message, ou null si on peut l'envoyer. */
export async function verifierFichierExcel(f) {
  const m = verifierMetadonnees(f);
  if (m) return m;
  try { return verifierContenuExcel(new Uint8Array(await f.slice(0, 2).arrayBuffer())); } catch { return 'Impossible de lire ce fichier. Choisis-le à nouveau.'; }
}

/**
 * Ouvre la fenêtre. Rend null (fermée sans envoyer) ou { nom, contenu, resultat, ancien } : `resultat` = la réponse du serveur, `ancien` = cette réponse si le serveur dit que le fichier semble ancien
 * (rien n'est alors déposé : l'écran pose la question), sinon null.
 */
export async function ouvrirDepot({ donnees }) {
  let fichier = null;
  let numero = 0;
  let majBoutonRef = () => {};
  const probleme = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'fichier' } });
  const nom = h('p', { class: 'aide', dataset: { role: 'fichier-choisi' } }, TEXTES.aucunChoisi);
  const entree = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', class: 'champ', dataset: { champ: 'fichier-previsionnel' }, 'aria-label': 'Choisir le fichier Excel',
    onchange: async (e) => {
      fichier = null; majBoutonRef();
      const n = ++numero; // la vérification d'un fichier plus ancien (qui finit après coup) est ignorée
      const f = e.target.files?.[0];
      if (!f) { nom.textContent = TEXTES.aucunChoisi; probleme.hidden = true; return; }
      nom.textContent = `${f.name} · ${tailleLisibleMo(f.size)}`;
      const m = await verifierFichierExcel(f);
      if (n !== numero) return;
      probleme.textContent = m ?? ''; probleme.hidden = !m;
      fichier = m ? null : f; majBoutonRef();
    } });
  const r = await fenetreAction({
    titre: TEXTES.titreDepot, libelle: 'Envoyer',
    contenu: (majBouton) => { majBoutonRef = majBouton; return [h('p', {}, TEXTES.consigneDepot), entree, nom, probleme]; },
    pret: () => !!fichier,
    messageErreur: messageErreurFenetre,
    executer: async () => {
      const f = fichier;
      entree.disabled = true;   // pendant l'envoi on ne change pas de fichier : celui choisi alors serait abandonné à la fermeture
      try {
        const contenu = await enBase64(f);
        const reponse = await donnees.deposerFichier({ nom: f.name, contenu });
        return { nom: f.name, contenu, resultat: reponse, ancien: reponse?.ancien_fichier === true ? reponse : null };
      } finally { entree.disabled = false; }
    },
  });
  return r?.ok ? r.resultat : null;
}
