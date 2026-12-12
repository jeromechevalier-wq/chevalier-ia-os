// Code partagé des modules Achats (Négociations, PR 2b, 07/12/2026) : dans la fiche du fournisseur, les deux boutons « Contacter le fournisseur » (UN pour tous les articles marqués) et
// « Préparer l'appel », et leur ENCART sous les boutons (jamais une nouvelle fenêtre). Contact : le texte à copier, « Annuler » ou « C'est fait » (UN appel de la porte existante
// `noter_contact_decision` PAR article COCHÉ, le résultat dit article par article), puis une note facultative recopiée sur chaque article contacté (`noter_suivi_decision`). Le texte n'est pas gardé.
// Appel : lecture seule, les chiffres du cadre. L'état de l'encart vit ici : le cadre peut se relire et se redessiner sans le fermer ni perdre la saisie.
import { h, icone, valeurManquante, toast } from '../../os/ui.js';
import { jjmm } from './qui-quand.js';
import { TEXTES as TEXTES_NEGOCIER, TEXTES_CONTACT, corpsContact, corpsSuivi, lignesTexte } from './a-negocier.js';
import { enteteMoyen, phraseNegociees } from './negociation-fournisseur.js';
import { etatDeLigne, ligneContact } from './negociation-fournisseur-suivi.js';
import { TEXTES_ENCART, texteContactGroupe, texteAppel, bilanEnvois, libelleFait, depenseAutre } from './negociation-fournisseur-contact.js';

const bouton = (classe, action, contenu, onclick, plus = {}) => h('button', { type: 'button', class: `bouton ${classe} bouton-petit`, dataset: { action }, onclick, ...plus }, contenu);

/** Les articles ouverts du cadre avec leur état lu (`d` null : état illisible, l'article ne peut pas être contacté). */
const articlesDe = ({ modele, lignes, discussions, raisonSansLigne = '' }) => modele.aNegocier.map((r) => {
  const ligne = lignes.get(r.id);
  const { d, raison } = ligne ? etatDeLigne(discussions, ligne) : { d: null, raison: raisonSansLigne };
  return { id: r.id, nom: r.nom, ligne, d, raison };
});

/** « Copier » en haut à droite ; copie refusée par le navigateur : `zone()` rend le champ du texte, qui est alors sélectionné. */
function enteteEncart(titre, texte, zone, message) {
  return h('div', { class: 'nf-encart-tete' }, h('p', { class: 'nf-legende-titre' }, titre),
    bouton('bouton-secondaire', 'copier-texte', [icone('copy', { taille: 16 }), TEXTES_ENCART.copier], async () => {
      try {
        await navigator.clipboard.writeText(texte());
        message.textContent = '';
        toast(TEXTES_ENCART.copie);
      } catch {
        const z = zone();
        z.focus();
        z.select();
        message.textContent = TEXTES_ENCART.copieImpossible;
      }
    }));
}
const messageCopie = () => h('p', { class: 'cs-note', role: 'status', dataset: { role: 'copie-impossible' } });

/** Un appel par article, l'un après l'autre ; rend { reussis, refus: [{ article, nom, raison }] }. */
async function unParArticle(articles, ecrire) {
  const reussis = [];
  const refus = [];
  for (const a of articles) {
    try { await ecrire(a); reussis.push(a); } catch (e) { refus.push({ article: a, nom: a.nom, raison: e?.message || 'impossible' }); }
  }
  return { reussis, refus };
}

/**
 * Rend le curseur au champ de l'encart après un redessin (le cadre ou l'onglet qui le porte se relit : le champ est recréé ou déplacé). On retient le champ et la sélection ; un clic
 * ailleurs ou la touche Tab font oublier : le curseur n'est jamais repris à la personne.
 */
function garderCurseur(element, vivant) {
  let memoire = null;
  const observateur = new MutationObserver(() => {
    if (!vivant()) { oublier(); return; }
    const champ = memoire && element.querySelector(memoire.selecteur);
    if (!champ?.isConnected || champ.disabled || champ.hidden || document.activeElement === champ) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const { debut, fin } = memoire;
    champ.focus({ preventScroll: true });
    champ.setSelectionRange(debut, fin);
  });
  const ailleurs = (ev) => { if (!ev.target.matches?.('textarea') || !element.contains(ev.target)) oublier(); };
  function oublier() {
    memoire = null;
    observateur.disconnect();
    document.removeEventListener('pointerdown', ailleurs, true);
  }
  const noter = (ev) => {
    const c = ev.target;
    if (!c.matches('textarea')) return;
    const selecteur = c.dataset.champ ? `[data-champ="${c.dataset.champ}"]` : `[data-role="${c.dataset.role}"]`;
    if (!memoire) {
      observateur.observe(document.body, { childList: true, subtree: true });
      document.addEventListener('pointerdown', ailleurs, true);
    }
    memoire = { selecteur, debut: c.selectionStart, fin: c.selectionEnd };
  };
  for (const type of ['focusin', 'focusout', 'input', 'keyup', 'pointerup', 'select']) element.addEventListener(type, noter);
  element.addEventListener('keydown', (ev) => { if (ev.key === 'Tab') oublier(); });
}

let numeroEncart = 0; // plusieurs encarts à l'écran (deux cartes) : un identifiant de champ chacun

/**
 * Crée la zone des deux boutons et de leur encart : { dessiner(lecture) → element }. `lecture` : { modele, lignes, discussions, nom }. `gestes` : ceux du cadre ; `vivant()` : l'écran est encore là ;
 * `apresEcriture()` : recompte et relecture du cadre.
 * `unSeul` (carte d'un article, 07/12/2026) : un seul article, donc ni case à cocher ni « Préparer l'appel » ; `dessiner(lecture, { avant, apres })` pose `avant` dans la rangée du
 * bouton et `apres` sous elle tant que l'encart est fermé.
 */
export function creerEncartNegociation({ gestes, vivant = () => true, apresEcriture, unSeul = false }) {
  const element = h('div', { class: 'nf-contact', dataset: { role: 'contact-groupe' } });
  garderCurseur(element, vivant);
  const idNote = `nf-note-globale-${++numeroEncart}`;
  let p = null; // la dernière lecture
  let autour = {}; // `avant` et `apres` de la carte
  let ouvert = null; // null | { type: 'contact' | 'appel', phase, … }

  const fermer = () => { ouvert = null; peindre(); };

  async function ouvrirContact() {
    const articles = articlesDe(p).filter((a) => a.d);
    if (!articles.length) return;
    const mien = { type: 'contact', phase: 'preparation', articles, texte: '', note: '', bilan: '', refus: false };
    ouvert = mien;
    peindre();
    const [entreprise, lus] = await Promise.all([gestes.lireNomEntreprise(), Promise.all(articles.map(async (a) => {
      const [agence, hausse] = await Promise.all([gestes.lireAgence(a.d.facture_origine_id), a.d.facture_origine_id ? null : gestes.lireHausse(a.ligne.article_fournisseur_id)]);
      return { ...a, agence, hausse };
    }))]);
    if (ouvert !== mien || !vivant()) return;
    Object.assign(mien, { phase: 'texte', articles: lus, entreprise, coches: new Set(lus.map((a) => a.id)) });
    mien.texte = texteDe(mien);
    peindre();
  }

  const cochesDe = (o) => o.articles.filter((a) => o.coches.has(a.id));
  /** Le texte des seuls articles cochés ; aucun : vide. */
  const texteDe = (o) => {
    const choisis = cochesDe(o);
    return choisis.length ? texteContactGroupe(choisis.map((a) => ({ ligne: ligneContact(a.ligne, a.d), hausse: a.hausse })), { entreprise: o.entreprise }) : '';
  };

  async function fait() {
    const mien = ouvert;
    if (mien?.phase !== 'texte') return;
    const choisis = cochesDe(mien);
    if (!choisis.length) return;
    Object.assign(mien, { phase: 'envoi', bilan: '' });
    peindre();
    const { reussis, refus } = await unParArticle(choisis, (a) => gestes.contacter(corpsContact(a.id)));
    Object.assign(mien, { phase: reussis.length ? 'note' : 'texte', contactes: reussis, bilan: bilanEnvois(choisis.length, refus), refus: refus.length > 0 });
    if (!vivant()) return;
    peindre();
    await apresEcriture();
  }

  async function enregistrerNote() {
    const mien = ouvert;
    if (mien?.phase !== 'note' || !mien.note.trim()) return;
    const { note } = mien;
    const total = mien.contactes.length;
    mien.phase = 'envoi-note';
    peindre();
    const { refus } = await unParArticle(mien.contactes, (a) => gestes.noterSuivi(corpsSuivi({ decisionId: a.id, note })));
    if (refus.length) Object.assign(mien, { phase: 'note', contactes: refus.map((r) => r.article), bilan: bilanEnvois(total, refus, { note: true }), refus: true });
    else if (ouvert === mien) ouvert = null;
    if (!vivant()) return;
    if (!refus.length) toast(TEXTES_NEGOCIER.noteEnregistree);
    peindre();
    await apresEcriture();
  }

  function encartContact() {
    const o = ouvert;
    const bilan = o.bilan ? h('p', { class: o.refus ? 'cs-erreur' : 'nf-bilan', role: o.refus ? 'alert' : 'status', dataset: { role: 'bilan-contact' } }, o.bilan) : null;
    if (o.phase === 'preparation') {
      return [h('p', { class: 'nf-lecture', role: 'status' }, TEXTES_ENCART.preparation), h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'annuler-contact', TEXTES_ENCART.annuler, fermer))];
    }
    if (o.phase === 'note' || o.phase === 'envoi-note') {
      const envoi = o.phase === 'envoi-note';
      const champ = h('textarea', { class: 'champ', rows: 2, id: idNote, disabled: envoi, dataset: { champ: 'note-globale' } });
      champ.value = o.note;
      const enregistrer = bouton('bouton-principal', 'enregistrer-note-globale', TEXTES_ENCART.enregistrer, () => { void enregistrerNote(); }, { disabled: envoi || !o.note.trim() });
      champ.addEventListener('input', () => { o.note = champ.value; enregistrer.disabled = !champ.value.trim(); });
      return [bilan, h('label', { class: 'nf-sous', for: idNote }, unSeul ? TEXTES_ENCART.noteArticle : TEXTES_ENCART.noteLibelle), champ,
        h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'fermer-encart', TEXTES_ENCART.fermer, fermer, { disabled: envoi }), enregistrer)];
    }
    const envoi = o.phase === 'envoi';
    const zone = h('textarea', { class: 'champ ct-texte-suggere', rows: lignesTexte(o.texte), 'aria-label': TEXTES_CONTACT.libelleTexte, disabled: envoi, dataset: { role: 'texte-contact' } });
    zone.value = o.texte;
    zone.addEventListener('input', () => { o.texte = zone.value; });
    const message = messageCopie();
    const tete = enteteEncart(TEXTES_CONTACT.libelleTexte, () => o.texte, () => zone, message);
    const copier = tete.querySelector('[data-action="copier-texte"]');
    const valider = bouton('bouton-principal', 'contact-fait', '', () => { void fait(); });
    /** Boutons selon les cases : « Copier » et « C'est fait » inactifs sans aucun article coché. */
    const regler = () => {
      const n = cochesDe(o).length;
      valider.textContent = envoi ? TEXTES_ENCART.envoi : unSeul ? TEXTES_CONTACT.fait : libelleFait(n);
      for (const b of [copier, valider]) {
        b.disabled = envoi || n === 0;
        b.title = n === 0 ? TEXTES_ENCART.aucunCoche : '';
      }
    };
    regler();
    const caseDe = (a) => {
      const c = h('input', { type: 'checkbox', disabled: envoi, dataset: { role: 'case-article' } });
      c.checked = o.coches.has(a.id);
      c.addEventListener('change', () => {
        if (c.checked) o.coches.add(a.id); else o.coches.delete(a.id);
        o.texte = texteDe(o);
        zone.value = o.texte;
        zone.rows = lignesTexte(o.texte);
        message.textContent = '';
        regler();
      });
      return c;
    };
    return [
      tete,
      h('ul', { class: `nf-encart-articles${unSeul ? '' : ' nf-encart-coches'}`, dataset: { role: 'articles-contactes' } }, o.articles.map((a) => h('li', { dataset: { decision: a.id } },
        unSeul ? h('b', {}, a.nom) : h('label', {}, caseDe(a), h('b', {}, a.nom)), ' · agence : ',
        a.agence?.texte ?? valeurManquante(a.agence?.raison ?? TEXTES_CONTACT.agenceIllisible, 'Agence'),
        a.d.etat === 'en_discussion' ? [' · Déjà contacté le ', jjmm(a.d.contacte_le) || valeurManquante('Date du contact non lue.', 'Date du contact')] : null))),
      zone, message,
      h('p', { class: 'ct-rien-envoye', role: 'note' }, TEXTES_CONTACT.rienEnvoye),
      bilan,
      h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'annuler-contact', TEXTES_ENCART.annuler, fermer, { disabled: envoi }), valider),
    ];
  }

  function encartAppel() {
    const m = p.modele;
    const titre = `${TEXTES_ENCART.appel}${p.nom ? ` · ${p.nom}` : ''}`;
    const zone = h('textarea', { class: 'champ', rows: 12, readOnly: true, hidden: true, 'aria-label': titre, dataset: { role: 'texte-appel' } });
    zone.value = texteAppel(m, { nom: p.nom });
    const o = ouvert;
    if (o.montre) zone.hidden = false;
    const message = messageCopie();
    const valeur = (v, pourquoi, libelle) => v ?? valeurManquante(pourquoi, libelle);
    const surcout = (x, libelle) => x.montant ?? valeurManquante(x.raison ?? 'Pas assez de données pour le calculer.', libelle);
    const deja = phraseNegociees(m);
    return [
      enteteEncart(titre, () => zone.value, () => { o.montre = true; zone.hidden = false; return zone; }, message),
      h('p', { class: 'cs-erreur', role: 'note', dataset: { role: 'fiche-interne' } }, h('span', { 'aria-hidden': 'true' }, '⚠'), ' ', TEXTES_ENCART.ficheInterne),
      h('ul', { class: 'nf-encart-articles' }, m.aNegocier.map((r) => h('li', { dataset: { role: 'appel-article', decision: r.id } },
        h('b', {}, r.nom),
        h('div', {}, 'Dernier prix : ', valeur(r.dernier.prix, 'Aucun achat de cet article n’a été retrouvé.', 'Dernier prix'), r.dernier.prix ? ` ${r.dernier.quand}` : null,
          ` · ${enteteMoyen(m.mois)} : `, valeur(r.moyen.prix, 'Pas assez d’achats sur la période pour le calculer.', 'Prix moyen')),
        h('div', {}, 'Moins cher ailleurs : ', r.moinsCher.dernier.texte, ' · Quantité sur un an : ', valeur(r.quantiteAn, 'Pas assez d’achats pour la calculer.', 'Quantité sur un an')),
        h('div', {}, 'Surcoût sur un an : au dernier prix ', surcout(r.surcout.dernier, 'Surcoût au dernier prix'), ' · au prix moyen ', surcout(r.surcout.moyen, 'Surcoût au prix moyen'))))),
      deja ? h('p', { class: 'cs-note', dataset: { role: 'appel-deja' } }, `Déjà négocié chez ce fournisseur : ${deja}`) : null,
      m.autres?.length ? h('div', { dataset: { role: 'appel-autres' } }, h('p', { class: 'nf-legende-titre' }, `${TEXTES_ENCART.autres} :`),
        h('ul', { class: 'nf-encart-articles' }, m.autres.map((a) => h('li', { title: a.nomComplet && a.nomComplet !== a.nom ? a.nomComplet : null }, h('b', {}, a.nom), ' : ',
          !a.depense && a.nonLue ? valeurManquante(m.lettresFiables ? 'Dépense non lue : ce fournisseur n’a pas pu être identifié.' : 'Dépense non lue : les dépenses des fournisseurs n’ont pas pu être lues.', `Dépense de ${a.nom}`) : depenseAutre(a, m))))) : null,
      message, zone,
      h('div', { class: 'nf-encart-actions' }, bouton('bouton-secondaire', 'fermer-encart', TEXTES_ENCART.fermer, fermer)),
    ];
  }

  function peindre() {
    const articles = articlesDe(p);
    const sansArticle = articles.length === 0;
    const contactables = articles.some((a) => a.d);
    const raison = sansArticle ? TEXTES_ENCART.aucunArticle : contactables ? '' : articles[0].raison;
    if (ouvert?.type === 'appel' && sansArticle) ouvert = null;
    const contenu = ouvert ? (ouvert.type === 'contact' ? encartContact() : encartAppel()) : null;
    element.replaceChildren(
      h('div', { class: 'nf-contact-boutons' },
        ...(autour.avant ?? []),
        bouton('bouton-principal', 'contacter-groupe', TEXTES_CONTACT.bouton, () => { void ouvrirContact(); }, { disabled: !contactables || ouvert?.type === 'contact', title: raison || null }),
        unSeul ? null : bouton('bouton-secondaire', 'preparer-appel', TEXTES_ENCART.appel, () => { ouvert = { type: 'appel' }; peindre(); }, { disabled: sansArticle || ouvert !== null, title: sansArticle ? TEXTES_ENCART.aucunArticle : null }),
        // Sans aucun article, la phrase du cadre juste au-dessus dit déjà la raison : elle n'est pas écrite deux fois.
        raison && !sansArticle ? h('span', { class: 'cs-note', dataset: { role: 'raison-contact' } }, raison) : null),
      ...(ouvert ? [] : autour.apres ?? []),
      ...(contenu ? [h('div', { class: 'nf-encart', dataset: { role: `encart-${ouvert.type}`, phase: ouvert.phase ?? '' } }, contenu.filter(Boolean))] : []));
  }

  return { dessiner: (lecture, plus = {}) => { p = lecture; autour = plus; peindre(); return element; } };
}
