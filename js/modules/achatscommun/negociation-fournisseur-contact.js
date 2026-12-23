// Code partagé des modules Achats (Négociations, PR 2b, 07/12/2026) : la PARTIE PURE de « Contacter le fournisseur » groupé et de « Préparer l'appel » (fiche du fournisseur).
// Aucun DOM, aucun réseau, aucun calcul : le texte d'un article vient de `texteContact` (le même modèle que la fenêtre d'un seul article), les chiffres de l'appel de `modeleFournisseur`.
import { texteContact, TEXTES_CONTACT } from './a-negocier.js';
import { phraseNegociees, TEXTES } from './negociation-fournisseur.js';
import { texteMessage } from './negociation-message.js';

export const TEXTES_ENCART = Object.freeze({
  appel: 'Préparer l’appel',
  ficheInterne: 'Fiche interne, à ne pas envoyer au fournisseur',
  preparation: 'Préparation du texte…',
  copier: 'Copier',
  copie: 'Texte copié',
  copieImpossible: 'Copie impossible ici : copie le texte sélectionné avec Cmd+C.',
  annuler: 'Annuler',
  fermer: 'Fermer',
  envoi: 'Enregistrement…',
  noteLibelle: 'Note pour les articles contactés (facultative)',
  noteArticle: 'Note pour cet article (facultative)',
  enregistrer: 'Enregistrer',
  aucunArticle: TEXTES.videANegocier,
  aucunCoche: 'Coche au moins un article.',
  autres: 'Autres fournisseurs de ces articles',
});

/** La dépense d'un des autres fournisseurs, en toutes lettres (texte copié). */
export const depenseAutre = (a, modele) => (a.depense ? `${a.depense}${modele.periode ? ` sur ${modele.periode} mois` : ''}` : a.nonLue ? 'dépense non lue' : 'aucune dépense sur la période');

/** « ✓ C'est fait, je l'ai contacté (2 articles) » : le nombre d'articles cochés. */
export const libelleFait = (n) => `${TEXTES_CONTACT.fait} (${n} article${n > 1 ? 's' : ''})`;

const QUESTION = 'Pouvons-nous en parler ?';

/** Les phrases d'UN article dans le texte de contact : celles de `texteContact`, sans la salutation, la question ni la signature. */
function phrasesArticle(l, hausse) {
  const lignes = texteContact(l, { hausse }).split('\n');
  return lignes.slice(1, lignes.indexOf('Cordialement,'))
    .map((x) => (x.endsWith(QUESTION) ? x.slice(0, -QUESTION.length).trim() : x)).filter(Boolean);
}

/**
 * UN seul texte qui reprend tous les articles marqués. `articles` : [{ ligne (négociation + discussion jointes), hausse }]. Un seul article : le texte d'aujourd'hui, mot pour mot.
 * NGmsg (19/12/2026) : avec `avoirs` (le modèle de `modeleAvoirs` pour ces articles) et, par article, `id` (la décision) et `factures` ({ avant, apres }), c'est le message de négociation précis
 * (facture avant et après, retour au prix d'avant, demande d'avoir : negociation-message.js). Sans `avoirs` (la fenêtre d'un seul article), le texte d'avant ne change pas.
 */
export function texteContactGroupe(articles, { entreprise = '', avoirs } = {}) {
  if (avoirs !== undefined) return texteMessage(articles, { entreprise, avoirs });
  if (articles.length === 1) return texteContact(articles[0].ligne, { entreprise, hausse: articles[0].hausse });
  const societe = String(entreprise ?? '').trim();
  return ['Bonjour,', '', ...articles.flatMap((a) => [...phrasesArticle(a.ligne, a.hausse), '']), QUESTION, 'Cordialement,', ...(societe ? [societe] : [])].join('\n');
}

/** « 3 sur 4 enregistrés, 1 non enregistré : Sable 0/4 : <raison> » : le résultat est dit article par article, jamais un échec passé sous silence. */
export function bilanEnvois(total, refus, { note = false } = {}) {
  const ok = total - refus.length;
  const s = ok > 1 ? 's' : '';
  const debut = `${ok} sur ${total} ${note ? `note${s} enregistrée${s}` : `enregistré${s}`}`;
  if (!refus.length) return `${debut}.`;
  return `${debut}, ${refus.length} non enregistré${refus.length > 1 ? 's' : ''} : ${refus.map((r) => `${r.nom} : ${r.raison}`).join(' ; ')}`;
}

const montant = (m) => m?.texte ?? m?.raison ?? TEXTES.sansRaison;

/**
 * La fiche d'appel en texte simple (« Copier pour moi ») ; une donnée manquante est dite en toutes lettres. `montantsDe(décision)` : { avoir, enjeu }, chacun { texte } ou { raison }, lus dans les
 * carnets (negociation-carnets-ecran.js). Étape 4 des hausses (22/12/2026) : plus de prix moyen, de quantité sur un an ni de surcoût sur un an.
 */
export function texteAppel(modele, { nom = '', montantsDe = () => ({}) } = {}) {
  const lignes = [TEXTES_ENCART.ficheInterne, `${TEXTES_ENCART.appel}${nom ? ` · ${nom}` : ''}`];
  for (const r of modele.aNegocier) {
    const m = montantsDe(r.id) ?? {};
    lignes.push('', r.nom,
      `Dernier prix : ${r.dernier.prix ? `${r.dernier.prix} ${r.dernier.quand}`.trim() : TEXTES.prixInconnu}`,
      `Avoir demandé : ${montant(m.avoir)}`,
      `Enjeu par an (estimation) : ${montant(m.enjeu)}`,
      `Moins cher ailleurs : ${r.moinsCher.dernier.texte}`);
  }
  const deja = phraseNegociees(modele);
  if (deja) lignes.push('', `Déjà négocié chez ce fournisseur : ${deja}`);
  if (modele.autres.length) lignes.push('', `${TEXTES_ENCART.autres} :`, ...modele.autres.map((a) => `${a.nom} : ${depenseAutre(a, modele)}`));
  return lignes.join('\n');
}
