// Écran « Prévisionnel » (PR 8) : la fenêtre « Ajouter les documents d'octobre » (dessin 3-depot-apres). Plusieurs fichiers d'un coup (PDF ou Excel, 10 Mo au plus chacun) ; la liste « À ajouter / Déjà là » dit ce qu'il faut
// pour le mois ; chaque fichier choisi reçoit un rôle deviné d'après son nom (la personne le change). Rien ne part sans « Envoyer » ; un refus du serveur laisse la fenêtre ouverte avec sa phrase (comme « Ajouter une facture »).
// Les fichiers déjà envoyés sortent de la liste : un nouvel essai ne les renvoie pas. Le nom d'un fichier n'est jamais posé comme du HTML.
import { h, icone } from '../../os/ui.js';
import { fenetreAction } from '../achatscommun/fenetre-action.js';
import { enBase64 } from './depot.js';
import { avecConfirmationMoisValide } from './documents.js';
import { TEXTES, TAILLE_MAX_OCTETS, attendus, demandeDeRole, devinerRole, libelleRole, messageErreurFenetre, noteEnvoi, rolesDuMois, tailleLisibleMo } from './logique.js';

/** « 0,2 Mo » ; « moins de 0,1 Mo » pour un petit fichier (jamais « 0 Mo »). */
const taille = (octets) => (octets < 52429 ? 'moins de 0,1 Mo' : tailleLisibleMo(octets));

/** Contrôle d'un fichier choisi (sans le lire) : un message ou null. PDF ou Excel seulement, ni vide ni trop gros. */
export function verifierDocument(f) {
  if (!/\.(pdf|xlsx)$/i.test(f?.name ?? '')) return 'Ce fichier n’est ni un PDF ni un fichier Excel (.xlsx).';
  if (!f.size) return 'Ce fichier est vide.';
  if (f.size > TAILLE_MAX_OCTETS) return `Ce fichier fait ${tailleLisibleMo(f.size)} : c’est trop gros (maximum ${tailleLisibleMo(TAILLE_MAX_OCTETS)}).`;
  return null;
}

/** Ouvre la fenêtre. Rend { envoyes: vrai si au moins un document est parti, ancien: la réponse du serveur si le fichier du prévisionnel semble ancien (l'écran pose la question, comme avant) }. `rep` : l'état du mois (la liste « À ajouter / Déjà là » en vient). `notes` : ce que le serveur a fait de chaque document (déjà là, doublon, autre mois, non calculé), à dire après l'envoi. */
export async function ouvrirAjoutDocuments({ rep, donnees }) {
  const mois = rep.mois;
  const fichiers = [];   // { id, fichier, role, probleme }
  let numero = 0;
  let envoyes = 0;
  let ancien = null;
  const notes = [];
  let derniereBalance = 0;   // rang (1, 2…) de la dernière note de balance : « non calculée » ne se dit que pour elle (une balance de plus peut compléter la précédente)
  let majBoutonRef = () => {};
  let enEnvoi = false;   // pendant l'envoi la liste ne se change pas : un fichier ajouté serait abandonné à la fermeture
  const liste = h('ul', { class: 'previsionnel-ajout-fichiers', dataset: { role: 'fichiers-choisis' } });
  const attendu = h('ul', { class: 'previsionnel-ajout-attendus', dataset: { role: 'attendus' } });
  const entree = h('input', { type: 'file', multiple: true, accept: '.pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', class: 'champ', dataset: { champ: 'documents-previsionnel' }, 'aria-label': 'Choisir les documents' });
  const aucun = h('p', { class: 'aide', dataset: { role: 'aucun-fichier' } }, TEXTES.aucunFichierChoisi);

  function dessiner() {
    entree.disabled = enEnvoi;
    attendu.replaceChildren(...attendus(rep).map((a) => h('li', { dataset: { attendu: a.id, etat: a.present ? 'deja-la' : 'a-ajouter' } }, h('span', {}, a.libelle), h('span', { class: 'previsionnel-ajout-pastille' }, a.present ? TEXTES.dejaLa : TEXTES.aAjouter))));
    aucun.hidden = fichiers.length > 0;
    liste.replaceChildren(...fichiers.map((x) => h('li', { class: 'previsionnel-ajout-fichier', dataset: { fichier: x.id } },
      h('span', { class: 'previsionnel-ajout-nom' }, `${x.fichier.name} · ${taille(x.fichier.size)}`),
      x.probleme ? h('span', { class: 'erreur', role: 'alert', dataset: { erreur: 'fichier' } }, x.probleme) : h('select', { class: 'champ', disabled: enEnvoi, 'aria-label': `Rôle de ${x.fichier.name}`, dataset: { champ: 'role-document' }, onchange: (e) => { x.role = e.target.value; majBoutonRef(); } },
        ...rolesDuMois(mois).map(([valeur, nom]) => h('option', { value: valeur, selected: valeur === x.role }, libelleRole(valeur, mois) || nom))),
      h('button', { type: 'button', class: 'bouton-icone', disabled: enEnvoi, title: 'Enlever ce fichier', 'aria-label': `Enlever ${x.fichier.name}`, dataset: { action: 'enlever-fichier' }, onclick: () => { fichiers.splice(fichiers.indexOf(x), 1); dessiner(); majBoutonRef(); } }, icone('x', { taille: 16 })))));
  }
  entree.addEventListener('change', () => {
    const n = ++numero;
    for (const f of [...(entree.files ?? [])]) {
      const role = devinerRole(f.name, rep.fichier?.nom);
      fichiers.push({ id: `${n}-${fichiers.length}`, fichier: f, role: role === 'balance_precedente' ? 'balance' : role, probleme: verifierDocument(f) });
    }
    entree.value = '';
    dessiner(); majBoutonRef();
  });
  dessiner();

  const r = await fenetreAction({
    titre: TEXTES.ajouterFenetre(mois), classe: 'dialogue-formulaire previsionnel-dialogue-ajout', libelle: TEXTES.envoyer,
    contenu: (majBouton) => { majBoutonRef = majBouton; return [h('p', {}, TEXTES.consigneAjout(rep.fichier?.nom)), entree, aucun, liste, h('p', { class: 'aide' }, TEXTES.roleSeChange), attendu]; },
    pret: () => fichiers.length > 0 && fichiers.every((x) => !x.probleme),
    messageErreur: messageErreurFenetre,
    executer: async () => {
      enEnvoi = true; dessiner();
      try {
        return await envoyer();
      } finally { enEnvoi = false; dessiner(); }
    },
  });
  async function envoyer() {
    // Les documents d'abord, le fichier du prévisionnel en dernier : s'il semble ancien, rien d'autre n'est perdu et l'écran pose la question.
    // Les balances par mois croissant (celle du mois d'avant d'abord : la suivante se calcule alors tout de suite), les bulletins, puis le fichier du prévisionnel.
    const rang = (x) => (x.role === 'fichier' ? 2 : x.role === 'bulletin' ? 1 : 0);
    for (const x of [...fichiers].sort((a, b) => rang(a) - rang(b) || (rang(a) === 0 ? (demandeDeRole(a.role, mois).mois - demandeDeRole(b.role, mois).mois) : 0))) {
      const nom = x.fichier.name;
      const contenu = await enBase64(x.fichier);
      try {
        if (x.role === 'fichier') {
          const rep2 = await donnees.deposerFichier({ nom, contenu });
          if (rep2?.ancien_fichier === true) { ancien = { nom, contenu, mois: rep2.mois ?? [] }; fichiers.splice(fichiers.indexOf(x), 1); continue; }
        } else {
          const d = demandeDeRole(x.role, mois);
          const rd = await avecConfirmationMoisValide(rep.annee, (confirme) => donnees.deposerDocument({ genre: d.genre, nom, contenu, annee: rep.annee, mois: d.mois, confirme }));
          if (rd === null) throw new Error('envoi annulé : le mois validé n’a pas été modifié');
          const note = noteEnvoi(nom, rd);
          if (note) notes.push({ note, sansCalcul: rd?.lecture === 'sans_calcul', balance: d.genre === 'balance' });
          if (d.genre === 'balance') derniereBalance = note ? notes.length : notes.length + 1;
        }
      } catch (e) {
        throw new Error(`${nom} : ${messageErreurFenetre(e) ?? e?.message ?? 'envoi impossible'}`);   // la fenêtre reste ouverte avec ce message
      }
      envoyes += 1;
      fichiers.splice(fichiers.indexOf(x), 1);
    }
    return envoyes;
  }
  return { envoyes: !!r?.ok || envoyes > 0, ancien: r?.ok ? ancien : null, notes: notes.filter((n, i) => !n.sansCalcul || i + 1 >= derniereBalance).map((n) => n.note) };
}
