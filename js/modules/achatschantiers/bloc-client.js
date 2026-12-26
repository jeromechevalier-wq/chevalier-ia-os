// Le bloc « Client » de la fiche chantier : les lignes (avec leurs stylos) et les deux boutons du pied. La logique pure est dans achatscommun/chantier-client-logique.js.
// Une saisie n'écrit que ce qu'elle a changé ; le chantier passe par ses actions métier, la fiche par les personnes et organisations (achatscommun/chantier-client.js).
import { h, icone, valeurManquante } from '../../os/ui.js';
import { ligneDeFiche } from '../../os/case-fiche/logique.js';
import { creerDonnees } from '../achatscommun/chantiers-donnees.js';
import { BULLES_CLIENT, TEXTES_CLIENT, blocClient, champsDuClient, phraseEchec } from '../achatscommun/chantier-client-logique.js';
import { appelerRepertoire, creerCaseClient, lireFiche } from '../achatscommun/chantier-client.js';

/** Les refus après lesquels la fiche chantier doit être relue (l'état affiché n'est plus le bon). */
const A_RELIRE = new Set(['fiche_archivee', 'fiche_introuvable', 'organisation_introuvable', 'chantier_contact_invalide', 'chantier_archive', 'chantier_introuvable']);
const COLONNE = { 'client-tel': 'telephone', 'client-mail': 'email', 'contact-tel': 'telephone', 'contact-mail': 'email' };
const AUCUNE_FICHE = BULLES_CLIENT.sansClient;

/**
 * `lecture` : celle de lireFicheClient ('lue' ou 'panne'). `relire()` relit et redessine la fiche ; `erreur(phrase)` écrit en haut de la page ; `focus(cle)` rend le focus au stylo ;
 * `saisir(cle)` ouvre la saisie d'une ligne ; `direSousSaisie(cle, phrase)` la rouvre après relecture avec la phrase dessous (faux : la ligne n'a plus de saisie). Rend { lignes, pied, enregistrer(cle, valeur) }.
 */
export function creerBlocClient({ chantier, lecture, modifiable, client, actions, relire, erreur, focus, saisir, direSousSaisie = async () => false, occupe = () => false }) {
  const vue = blocClient({ chantier, lecture, modifiable });
  const f = lecture.ligne ?? null;
  const idDe = (cle) => (cle.startsWith('contact') ? { genre: 'personne', id: f.contact_personne_id } : { genre: f.genre, id: f.genre === 'organisation' ? f.organisation_id : f.personne_id });
  const fiches = new Map(); // par ligne : ce qui a été lu à l'ouverture de sa saisie
  const d = () => creerDonnees({ client: client(), actions: actions() });
  let caseOuverte = null;

  const valeur = (l) => {
    if (l.texte === null) return l.bulle ? valeurManquante(l.bulle, l.libelle) : valeurManquante(AUCUNE_FICHE, l.libelle);
    const texte = l.lien ? h('a', { class: 'fc-lien', href: l.lien }, l.texte) : h('span', {}, l.texte);
    return l.sous ? h('span', {}, texte, h('span', { class: 'aide fc-sous' }, l.sous)) : texte;
  };

  function ligne(l) {
    const rendue = { cle: l.cle, libelle: l.libelle, valeur: valeur(l), manque: null };
    if (l.cle === 'client' && l.texte === null) rendue.valeur = valeurManquante('Client non renseigné : saisis-le avec son stylo.', l.libelle);
    if (l.stylo === 'coordonnee') {
      const colonne = COLONNE[l.cle];
      Object.assign(rendue, {
        modifiable: true, saisie: '', aideSaisie: l.cle.startsWith('contact') ? TEXTES_CLIENT.vautContact : TEXTES_CLIENT.vautClient,
        ouvrir: async () => {
          erreur(null);
          const { genre, id } = idDe(l.cle);
          try {
            const fiche = await lireFiche(genre, id);
            fiches.set(l.cle, { genre, id, modifie_le: fiche.modifie_le, valeur: String(fiche[colonne] ?? '').trim() });
            rendue.saisie = String(fiche[colonne] ?? '');
            return true;
          } catch (e) { erreur(e.message); return false; }
        },
      });
    } else if (l.stylo === 'case') {
      const contact = l.cle === 'contact';
      let depart = { choix: null, texteDepart: '' };
      Object.assign(rendue, {
        modifiable: true, sansStylo: l.sansStylo,
        ouvrir: async () => {
          erreur(null);
          const nom = String((contact ? f?.contact_nom : f?.nom ?? chantier.client) ?? '').trim();
          depart = { choix: null, texteDepart: nom };
          if (f && (contact ? f.contact_personne_id && nom : true)) {
            const { genre, id } = idDe(l.cle);
            // Fiche illisible ou archivée : le nom reste en texte, rien n'est choisi — « Enregistrer » sans rien toucher n'envoie rien.
            try { const choix = ligneDeFiche(await lireFiche(genre, id)); if (choix) depart = { choix, texteDepart: '' }; } catch (e) { console.warn('Fiche du client non lue', e?.message); }
          }
          return true;
        },
        editeur: () => {
          caseOuverte = creerCaseClient({
            ...depart, ...(contact ? { organisationId: f.organisation_id } : {}),
            relancer: () => caseOuverte.element.closest('.af-fiche-ligne')?.querySelector('[data-action="enregistrer-fiche"]')?.click(),
          });
          const c = caseOuverte;
          return { element: c.element, focus: c.focus, valeur: () => c };
        },
      });
    }
    return rendue;
  }

  /** Un refus qui change ce qu'on voit : la fiche est relue, et la phrase dite sous la saisie (en haut de la page quand la ligne n'en a plus). */
  async function relireEtDire(cle, phrase) {
    await relire();
    if (!(await direSousSaisie(cle, phrase))) erreur(phrase);
  }

  /** Écrit le chantier ; rend false quand le refus a fait relire la fiche (la phrase est déjà dite). */
  async function ecrireChantier(cle, champs, prefixe = '') {
    try { await d().modifierChantier(chantier.id, champs); return true; } catch (e) {
      const phrase = prefixe ? `${prefixe} ${e?.message ?? ''}`.trim() : e?.message;
      if (!A_RELIRE.has(e?.code)) throw new Error(phrase);
      await relireEtDire(cle, phrase);
      return false;
    }
  }

  /** « Enregistrer » d'une ligne du bloc. Rend false : la saisie reste ouverte. */
  async function enregistrer(cle, saisi) {
    erreur(null);
    if (cle === 'client' || cle === 'contact') {
      const r = await saisi.resoudre();
      if (r.sorte === 'arret') return false;
      if (r.sorte === 'rien') { await relire(); focus(cle); return true; }
      const champs = cle === 'contact' ? { contact_personne_id: r.sorte === 'retirer' ? null : r.choix.id } : champsDuClient(r.sorte, r.choix, f?.genre ?? null);
      if (!(await ecrireChantier(cle, champs, r.creee ? 'La fiche est créée, mais pas reliée :' : ''))) return true;
    } else {
      const lue = fiches.get(cle);
      const colonne = COLONNE[cle];
      const texte = String(saisi ?? '').trim();
      if (texte === lue.valeur) { await relire(); focus(cle); return true; } // rien n'a changé : aucun appel aux personnes et organisations
      try {
        await appelerRepertoire({ action: 'modifier_fiche', genre: lue.genre, id: lue.id, champs: { [colonne]: texte || null }, modifie_le: lue.modifie_le });
      } catch (e) {
        const code = e?.details?.code;
        if (code === 'modifie_entre_temps') {
          const fiche = await lireFiche(lue.genre, lue.id);
          lue.modifie_le = fiche.modifie_le;
          lue.valeur = String(fiche[colonne] ?? '').trim();
          throw new Error(`Modifié ailleurs entre-temps : la fiche dit maintenant « ${fiche[colonne] ?? 'rien'} ». Enregistre à nouveau pour garder ta saisie.`);
        }
        if (!A_RELIRE.has(code)) throw new Error(phraseEchec(e));
        await relireEtDire(cle, phraseEchec(e));
        return true;
      }
    }
    await relire();
    focus(cle);
    return true;
  }

  let retrait = false;
  const bouton = (action, nom, texte, agir) => h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action }, onclick: agir }, nom ? icone(nom, { taille: 14 }) : null, texte);
  const pied = [
    vue.phrase ? h('p', { class: 'aide', role: 'status', dataset: { role: 'client-illisible' } }, vue.phrase) : null,
    vue.relier ? bouton('relier-fiche', 'search', TEXTES_CLIENT.relier, () => saisir('client')) : null,
    vue.retirerContact ? bouton('retirer-contact', null, TEXTES_CLIENT.retirerContact, async (ev) => {
      if (retrait || occupe()) return; // un double clic n'envoie qu'une demande
      retrait = true;
      const b = ev.currentTarget;
      b.disabled = true;
      erreur(null);
      try { if (await ecrireChantier('contact', { contact_personne_id: null })) { await relire(); focus('contact'); } } catch (e) { erreur(e.message); }
      retrait = false;
      b.disabled = false;
    }) : null,
  ].filter(Boolean);

  return { lignes: vue.lignes.map(ligne), pied: pied.length ? h('div', { class: 'fc-client-pied' }, pied) : null, enregistrer };
}
