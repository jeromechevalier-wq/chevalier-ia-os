// Module Échéances : les fenêtres « Ajouter / Renouveler une échéance », « Créer un nouveau document » et « Véhicule ou matériel ». Toute écriture passe par donnees.js.
import { h, icone, dialogue, champIntelligent, toast, remplir } from '../../os/ui.js';
import { modeTestAllume } from '../../os/mode-test.js';
import { verifierAcces, actionsBase } from '../../os/acces-base.js';
import { creerGestesFournisseur } from '../achatscommun/nouveau-fournisseur.js';
import { fenetreNouveauFournisseur } from '../achatscommun/fenetre-fournisseur.js';
import { groupesSousTraitants } from './sur-fournisseur-logique.js';
import { enBase64, PDF_MAX } from './fichiers.js';
import { correspondSaisie, normaliserNom } from '../crm/recherche-texte.js';
import { donnees, messageRefus } from './donnees.js';
import { SORTES, TYPES_OBJETS, RAPPELS, lireDateFr, dateFr, ajouterMois, rappelTexte, nomConcerne } from './logique.js';
import { champ, direErreur } from './commun.js';
import { fenetreSalarieNeuf } from './salaries-creer.js';

const ATTENTE_RECHERCHE = 300; // ms sans frappe avant de demander au serveur
const TEXTE_DATE = 'Cette date n’est pas valide (jj/mm/aaaa).';
const CHAMP_DU_REFUS = { date_fin_obligatoire: 'date', date_invalide: 'date', rappel_invalide: 'rappel', note_interdite: 'note', note_trop_longue: 'note',
  cible_invalide: 'concerne', cible_introuvable: 'concerne', cible_inactive: 'concerne' };

export const champDate = (valeur = '', libelle = 'Date de fin') => h('input', { type: 'text', class: 'champ', inputmode: 'numeric', placeholder: 'jj/mm/aaaa', autocomplete: 'off', value: dateFr(valeur), 'aria-label': libelle, dataset: { cle: 'date_fin' } });

export function choixRappel(valeur = null, selonDocument = 'Selon le document') {
  const nombres = valeur !== null && !RAPPELS.includes(valeur) ? [...RAPPELS, valeur].sort((a, b) => a - b) : RAPPELS;
  const s = h('select', { class: 'champ', 'aria-label': 'Me le rappeler', dataset: { cle: 'rappel' } }, h('option', { value: '' }, selonDocument),
    nombres.map((n) => h('option', { value: String(n) }, rappelTexte(n))));
  s.value = valeur === null ? '' : String(valeur);
  return s;
}

/** Le bouton principal d'une fenêtre : gris tant que `pret` est faux, jaune ensuite. */
function etatBouton(bouton, pret) {
  if (!bouton) return;
  bouton.disabled = !pret;
  bouton.classList.toggle('bouton-principal', pret);
  bouton.classList.toggle('bouton-secondaire', !pret);
}

const aplatir = (catalogue) => catalogue.familles.flatMap((f) => f.documents.map((d) => ({ ...d, famille: f, libelle: d.nom, allume: f.active && d.actif })));
const proposition = (d) => ({ id: d.id, libelle: d.nom, sousTitre: d.famille.nom, doc: d });

/** Zone « Fichiers (facultatif) » : notre bouton, le choix natif caché, la liste avec une croix. */
function zoneFichiers(sante) {
  const choisis = [];
  const liste = h('ul', { class: 'ech-fichiers-choisis', dataset: { role: 'fichiers-choisis' } });
  const vide = h('span', { class: 'aide' }, 'Aucun fichier choisi');
  const dessiner = () => {
    vide.hidden = choisis.length > 0;
    remplir(liste, choisis.map((f, i) => h('li', {}, h('span', {}, f.name),
      h('button', { type: 'button', class: 'bouton-icone', 'aria-label': `Enlever ${f.name}`, onclick: () => { choisis.splice(i, 1); dessiner(); } }, icone('x', { taille: 14 })))));
  };
  const entree = h('input', { type: 'file', accept: '.pdf,application/pdf', multiple: true, class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true', dataset: { champ: 'fichiers' },
    onchange: (e) => { choisis.push(...e.target.files); e.target.value = ''; dessiner(); } });
  const aide = h('p', { class: 'aide', dataset: { role: 'aide-sante' }, hidden: !sante }, 'Ne dépose jamais un document médical : seulement l’attestation remise à l’employeur.');
  const element = h('div', { class: 'bloc-champ', dataset: { champ: 'fichiers' } }, h('span', { class: 'etiquette' }, 'Fichiers (facultatif)'),
    h('div', { class: 'ech-fichiers-choix' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'choisir-fichiers' }, onclick: () => entree.click() }, icone('paperclip', { taille: 16 }), 'Choisir des fichiers'), vide, entree),
    liste, aide);
  dessiner();
  return { element, choisis, direSante: (oui) => { aide.hidden = !oui; } };
}

/** Envoie les fichiers un par un (l'échéance est déjà enregistrée). */
export async function envoyerFichiers(ficheId, fichiers) {
  for (const f of fichiers) {
    if (!/\.pdf$/i.test(f.name) || f.size > PDF_MAX) { toast('Ce fichier n’est pas accepté : PDF seulement, 10 Mo au plus.', { type: 'erreur', duree: 8000 }); continue; }
    try { await donnees.joindre(ficheId, f.name, await enBase64(f)); } catch (e) {
      const refuse = e?.codeServeur === 'fichier_refuse' || e?.codeServeur === 'fichier_trop_gros';
      toast(refuse ? 'Ce fichier n’est pas accepté : PDF seulement, 10 Mo au plus.' : 'L’échéance est enregistrée, mais le fichier n’a pas pu être envoyé. Réessaie.', { type: 'erreur', duree: 8000 });
    }
  }
}

/** Véhicule ou matériel neuf, depuis « Concerne » ou la page. Rend { id, libelle } ou null. */
export async function fenetreObjetNeuf({ sorte = null, nom = '' } = {}) {
  const types = sorte === 'vehicule_engin' ? ['vehicule', 'engin'] : sorte === 'materiel_local' ? ['equipement', 'local'] : Object.keys(TYPES_OBJETS);
  const nomEntree = h('input', { type: 'text', class: 'champ', maxlength: '120', value: nom, 'aria-label': 'Nom', autocomplete: 'off', dataset: { cle: 'nom' } });
  const type = h('select', { class: 'champ', 'aria-label': 'Type', dataset: { cle: 'type' } }, types.map((t) => h('option', { value: t }, TYPES_OBJETS[t])));
  const plaque = h('input', { type: 'text', class: 'champ', maxlength: '20', 'aria-label': 'Plaque', autocomplete: 'off', dataset: { cle: 'plaque' } });
  const cNom = champ('Nom', nomEntree, { role: 'nom' });
  const cPlaque = champ('Plaque (facultatif)', plaque, { role: 'plaque' });
  const majPlaque = () => { cPlaque.element.hidden = type.value !== 'vehicule'; };
  type.addEventListener('change', majPlaque);
  majPlaque();
  let cree = null;
  const r = await dialogue({
    titre: 'Créer un véhicule ou un matériel', classe: 'dialogue-formulaire', contenu: h('div', { class: 'pile' }, cNom.element, champ('Type', type).element, cPlaque.element),
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Créer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      cNom.dire(''); cPlaque.dire('');
      if (!nomEntree.value.trim()) { cNom.dire('Donne un nom.'); return false; }
      try {
        const rep = await donnees.creerObjet({ nom: nomEntree.value.trim(), type: type.value, plaque: type.value === 'vehicule' ? (plaque.value.trim() || null) : null });
        cree = { id: rep.id, libelle: nomEntree.value.trim() };
      } catch (e) { (e?.codeServeur === 'plaque_sans_vehicule' ? cPlaque : cNom).dire(messageRefus(e)); return false; }
      return true;
    } }],
  });
  return r === 'ok' ? cree : null;
}

/** « + Créer » d'un sous-traitant : la fenêtre commune « Nouveau fournisseur ». Rend { id, nom, neuf } ou null ; SIREN déjà connu : on peut choisir ce fournisseur. */
export async function fenetreSousTraitantNeuf() {
  let existant = null;
  const r = await fenetreNouveauFournisseur({ gestes: creerGestesFournisseur({ actions: actionsBase() }), ouvrirExistant: (id) => { existant = id; }, libelleExistant: 'Choisir ce fournisseur' });
  if (existant) return { id: existant, neuf: false };
  return r ? { id: r.fournisseur_id, nom: r.saisie.nom.trim(), neuf: true } : null;
}

/** Coche « Sous-traitant » sans jamais faire échouer le geste en cours. */
async function cocher(id, dejaDits) {
  try { await donnees.cocherSousTraitant(id, true); return true; } catch {
    if (!dejaDits.has(id)) toast('La case « Sous-traitant » n’a pas pu être cochée. Coche-la sur la fiche du fournisseur.', { type: 'erreur', duree: 8000 });
    dejaDits.add(id); // un échec à la création puis à l'enregistrement : un seul message
    return false;
  }
}

/** « Créer un nouveau document » : famille (ou nouvelle famille), nom, ce qu'il concerne, rappel. Rend le document créé { id, nom, sorte, famille, rappel_jours } ou null. */
export async function fenetreDocument({ catalogue, nom = '', familleId = null }) {
  const familles = catalogue.familles.filter((f) => f.active);
  const NOUVELLE = '+';
  const famille = h('select', { class: 'champ', 'aria-label': 'Famille', dataset: { cle: 'famille' } },
    familles.map((f) => h('option', { value: f.id }, f.nom)), h('option', { value: NOUVELLE }, '+ Famille'));
  famille.value = familleId ?? familles[0]?.id ?? NOUVELLE;
  const nomFamille = h('input', { type: 'text', class: 'champ', maxlength: '100', 'aria-label': 'Nom de la famille', autocomplete: 'off', dataset: { cle: 'nom-famille' } });
  const nomEntree = h('input', { type: 'text', class: 'champ', maxlength: '200', 'aria-label': 'Nom', autocomplete: 'off', value: nom, dataset: { cle: 'nom' } });
  const radios = Object.entries(SORTES).map(([v, t]) => h('label', { class: 'case' }, h('input', { type: 'radio', name: 'ech-sorte', value: v }), t));
  const rappel = h('input', { type: 'text', class: 'champ', inputmode: 'numeric', value: '30', 'aria-label': 'Rappel, en jours avant la fin', dataset: { cle: 'rappel' } });
  const cFam = champ('Famille', famille, { role: 'famille' });
  const cNouv = champ('Nom de la famille', nomFamille, { role: 'nom-famille' });
  const cNom = champ('Nom', nomEntree, { role: 'nom' });
  const cRappel = champ('Rappel (jours avant la fin)', rappel, { role: 'rappel' });
  const majorite = () => {
    const docs = familles.find((f) => f.id === famille.value)?.documents ?? [];
    const comptes = docs.reduce((c, d) => ({ ...c, [d.sorte]: (c[d.sorte] ?? 0) + 1 }), {});
    const sorte = Object.entries(comptes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'entreprise';
    for (const r of radios) r.firstChild.checked = r.firstChild.value === sorte;
  };
  const majFamille = () => { cNouv.element.hidden = famille.value !== NOUVELLE; majorite(); };
  famille.addEventListener('change', majFamille);
  majFamille();
  let cree = null;
  let familleCreee = null; // { nom, id } : le document refusé après elle, « Créer » la reprend au lieu de se heurter à son propre nom
  const r = await dialogue({
    titre: 'Créer un nouveau document', classe: 'dialogue-formulaire',
    contenu: h('div', { class: 'pile' }, cFam.element, cNouv.element, cNom.element,
      h('fieldset', { class: 'bloc-champ ech-concerne' }, h('legend', { class: 'etiquette' }, 'Ce document concerne :'), h('div', { class: 'cases' }, radios)), cRappel.element),
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Créer', valeur: 'ok', style: 'principal', avantFermeture: async () => {
      [cFam, cNouv, cNom, cRappel].forEach((c) => c.dire(''));
      if (!nomEntree.value.trim()) { cNom.dire('Donne un nom.'); return false; }
      if (famille.value === NOUVELLE && !nomFamille.value.trim()) { cNouv.dire('Donne un nom.'); return false; }
      if (!/^\d{1,3}$/.test(rappel.value.trim()) || Number(rappel.value) > 730) { cRappel.dire('Le rappel doit être entre 0 et 730 jours.'); return false; }
      const sorte = radios.find((x) => x.firstChild.checked)?.firstChild.value ?? 'entreprise';
      try {
        let idFamille = famille.value;
        let nomDeFamille = familles.find((f) => f.id === idFamille)?.nom;
        if (idFamille === NOUVELLE) {
          nomDeFamille = nomFamille.value.trim();
          if (familleCreee?.nom !== nomDeFamille) familleCreee = { nom: nomDeFamille, id: (await donnees.creerFamille(nomDeFamille)).id };
          idFamille = familleCreee.id;
        }
        const jours = Number(rappel.value);
        const rep = await donnees.creerDocument({ famille_id: idFamille, nom: nomEntree.value.trim(), sorte, rappel_jours: jours, duree_mois: null, attendu_pour_tous: false });
        cree = { id: rep.id, nom: nomEntree.value.trim(), sorte, rappel_jours: jours, duree_mois: null, actif: true, famille: { id: idFamille, nom: nomDeFamille, active: true, sans_note: Boolean(familles.find((f) => f.id === idFamille)?.sans_note) } };
      } catch (e) { (e?.codeServeur === 'famille_existe' ? cNouv : cNom).dire(messageRefus(e)); return false; }
      return true;
    } }],
  });
  return r === 'ok' ? cree : null;
}

// La fenêtre attend le serveur avant de s'afficher : un second clic pendant ce temps n'en ouvre pas une autre.
let preparation = false;

/**
 * « Ajouter une échéance » (ou « Renouveler » avec `renouveler` = la fiche). `prerempli` : { documentId, cible: { id, nom } }.
 * Rend l'identifiant de l'échéance enregistrée, ou null.
 */
export async function fenetreEcheance({ prerempli = {}, renouveler = null } = {}) {
  if (preparation) return null;
  preparation = true;
  let catalogue;
  try { await verifierAcces(); catalogue = await donnees.catalogue(); } catch (e) { direErreur(e); return null; } // « + Nouveau » depuis un autre écran : la connexion d'abord
  finally { preparation = false; }
  const tous = () => aplatir(catalogue).filter((d) => !prerempli.cible?.sorte || d.sorte === prerempli.cible.sorte);
  let doc = null;
  let cible = null;
  let boutonOk = null;
  let enregistree = null;
  const caseDite = new Set(); // les fournisseurs dont on a déjà dit que la case n'a pas pu être cochée
  const test = modeTestAllume();

  const zoneDoc = h('div', {});
  const famille = h('p', { class: 'aide', hidden: true, dataset: { role: 'famille-choisie' } });
  const zoneCible = h('div', {});
  const cDoc = champ('Document', zoneDoc, { role: 'document' });
  const cCible = champ(null, zoneCible, { role: 'concerne' });
  const fichiers = zoneFichiers(false);
  const dateEntree = champDate('', 'Date de fin');
  const sansFin = h('input', { type: 'checkbox', dataset: { cle: 'sans_fin' }, onchange: () => { dateEntree.disabled = sansFin.checked; if (sansFin.checked) dateEntree.value = ''; } });
  const cDate = champ('Date de fin', dateEntree, { role: 'date' });
  cDate.element.append(h('p', { class: 'aide' }, 'Saisie par toi : rien n’est lu dans le PDF.'), h('label', { class: 'case' }, sansFin, 'Sans date de fin'));
  const zoneRappel = h('div', {});
  const cRappel = champ('Me le rappeler', zoneRappel, { role: 'rappel' });
  const note = h('textarea', { class: 'champ', maxlength: '300', 'aria-label': 'Note', rows: '2', dataset: { cle: 'note' } });
  const cNote = champ('Note (facultatif)', note, { role: 'note' });
  let rappel = choixRappel();
  zoneRappel.append(rappel);

  const pret = () => etatBouton(boutonOk, Boolean(renouveler) || Boolean(doc && (doc.sorte === 'entreprise' || cible)));

  function majSelonDocument() {
    const sante = Boolean(doc?.famille?.sans_note);
    fichiers.direSante(sante);
    cNote.element.hidden = sante;
    famille.hidden = !doc;
    famille.textContent = doc ? `Famille : ${doc.famille.nom}` : '';
    const selon = doc ? `Selon le document (${rappelTexte(doc.rappel_jours)})` : 'Selon le document';
    const neuf = choixRappel(rappel.value === '' ? null : Number(rappel.value), selon);
    rappel.replaceWith(neuf);
    rappel = neuf;
  }

  async function majCible() {
    cible = null;
    remplir(zoneCible);
    cCible.dire('');
    cCible.element.hidden = !doc || doc.sorte === 'entreprise';
    if (!doc || doc.sorte === 'entreprise') { pret(); return; }
    const sorte = doc.sorte;
    const sousTraitant = sorte === 'sous_traitant';
    let cibles = [];
    try { cibles = (await donnees.cibles(sorte)).cibles; } catch (e) { cCible.dire(messageRefus(e)); }
    if (doc?.sorte !== sorte) return;
    const garde = (saisie) => (c) => correspondSaisie(saisie, [c.nom, c.detail]);
    const creer = async (texte) => {
      const nom = texte === '…' ? '' : texte;
      if (sousTraitant) {
        const st = await fenetreSousTraitantNeuf();
        if (!st) return null;
        const connu = cibles.find((c) => c.id === st.id);
        let nomChoisi = connu?.nom ?? st.nom;
        if (!nomChoisi) { // fiche absente de la liste lue : relue ; la liste ne contient pas les fiches archivées
          let lues;
          try { lues = (await donnees.cibles(sorte)).cibles; } catch (e) { toast(messageRefus(e), { type: 'erreur', duree: 8000 }); return null; }
          nomChoisi = lues.find((c) => c.id === st.id)?.nom;
          if (!nomChoisi) { toast('La fiche de ce fournisseur est archivée : il ne peut pas être choisi ici.', { type: 'erreur', duree: 8000 }); return null; }
        }
        const coche = st.neuf && !test ? await cocher(st.id, caseDite) : connu?.sous_traitant === true; // mode test : la vraie fiche n’est jamais cochée
        cibles = [...cibles.filter((c) => c.id !== st.id), { id: st.id, nom: nomChoisi, detail: connu?.detail ?? null, sous_traitant: coche }];
        return { id: st.id, libelle: nomChoisi };
      }
      const neuf = sorte === 'salarie' ? await fenetreSalarieNeuf({ nom }) : await fenetreObjetNeuf({ sorte, nom });
      if (neuf) cibles = [...cibles, { id: neuf.id, nom: neuf.libelle, detail: null }];
      return neuf;
    };
    // Sous-traitant : le serveur dit, pour le texte tapé, si un fournisseur archivé porte ce nom (alors pas de « + Créer »). Nom → true, false, 'panne', ou null tant qu'on attend.
    // La question part après une courte pause dans la frappe ; en panne, pas de « + Créer » (un autre texte puis le même refait la question).
    const archives = new Map();
    let minuterie = null;
    let aPartir = null; // le nom dont la question n'est pas encore partie
    const archive = (saisie) => {
      const nom = normaliserNom(saisie);
      if (!sousTraitant || !nom) return false;
      for (const [autre, reponse] of archives) if (autre !== nom && reponse === 'panne') archives.delete(autre);
      if (!archives.has(nom)) {
        clearTimeout(minuterie);
        if (aPartir !== null) archives.delete(aPartir);
        archives.set(nom, null);
        aPartir = nom;
        const retenir = (reponse) => {
          archives.set(nom, reponse);
          const entree = champCible.element.querySelector('input');
          if (document.activeElement === entree && normaliserNom(entree.value) === nom) entree.dispatchEvent(new Event('input')); // la liste ouverte se redessine
        };
        minuterie = setTimeout(() => {
          aPartir = null;
          donnees.cibles(sorte, saisie.trim()).then((lu) => retenir((lu.archives ?? []).some((x) => normaliserNom(x) === nom)), () => retenir('panne'));
        }, ATTENTE_RECHERCHE);
      }
      return archives.get(nom);
    };
    const messageVide = (saisie) => {
      const a = archive(saisie);
      if (a === 'panne') return h('span', { class: 'ech-texte-manque' }, 'La recherche n’a pas marché : réessaie.');
      return a ? 'Ce fournisseur est archivé.' : a === null ? 'Recherche…' : 'Aucun pour l’instant.';
    };
    const champCible = champIntelligent({
      etiquette: SORTES[sorte], placeholder: 'Tape son nom…', ouvrirAuFocus: true,
      fournir: (saisie) => ({
        ...(sousTraitant ? { groupes: groupesSousTraitants(cibles, garde(saisie)) } : { resultats: cibles.filter(garde(saisie)).map((c) => ({ id: c.id, libelle: c.nom, sousTitre: c.detail ?? undefined })) }),
        // Sous-traitant : rien de tapé, archivé, pas encore su ou recherche en panne = pas de « + Créer ». Les autres : toujours proposé.
        creer: !sousTraitant ? saisie.trim() || '…' : saisie.trim() && archive(saisie) === false ? saisie.trim() : undefined,
      }),
      surCreation: creer, creerToujours: !sousTraitant, messageVide,
      surChoix: (c) => { cible = c ? { ...c, sousTraitant: sousTraitant && cibles.find((x) => x.id === c.id)?.sous_traitant === true } : null; pret(); },
    });
    remplir(zoneCible, h('span', { class: 'etiquette' }, SORTES[sorte]), champCible.element);
    if (prerempli.cible && !cible && (prerempli.cible.sorte ?? sorte) === sorte) champCible.definir({ id: prerempli.cible.id, libelle: prerempli.cible.nom });
    pret();
  }

  function choisirDocument(d) { doc = d; majSelonDocument(); void majCible(); }
  let champDoc = null;

  if (renouveler) {
    doc = tous().find((d) => d.id === renouveler.document.id) ?? null;
    zoneDoc.append(h('p', { class: 'ech-fige', dataset: { role: 'document-fige' } }, icone('lock', { taille: 14 }), renouveler.document.nom));
    famille.hidden = false;
    famille.textContent = `Famille : ${renouveler.famille.nom}`;
    remplir(zoneCible, h('span', { class: 'etiquette' }, SORTES[renouveler.concerne.sorte]), h('p', { class: 'ech-fige', dataset: { role: 'concerne-fige' } }, icone('lock', { taille: 14 }), nomConcerne(renouveler.concerne)));
    cCible.element.hidden = renouveler.concerne.sorte === 'entreprise';
    const sante = !doc || Boolean(doc.famille?.sans_note); // document introuvable au catalogue : la note est cachée
    fichiers.direSante(sante);
    cNote.element.hidden = sante;
    if (!renouveler.sans_fin && renouveler.document.duree_mois) dateEntree.value = dateFr(ajouterMois(renouveler.date_fin, renouveler.document.duree_mois));
    sansFin.checked = renouveler.sans_fin;
    dateEntree.disabled = sansFin.checked;
    const r = choixRappel(renouveler.rappel_jours, 'Selon le document');
    rappel.replaceWith(r);
    rappel = r;
  } else {
    champDoc = champIntelligent({
      etiquette: 'Document', placeholder: 'Tape le nom du document…', ouvrirAuFocus: true, creerToujours: true,
      fournir: (saisie) => {
        const liste = tous();
        const s = saisie.trim();
        const trouve = (d) => correspondSaisie(s, [d.nom, d.famille.nom]);
        const groupes = s
          ? [{ titre: null, resultats: liste.filter((d) => d.allume && trouve(d)).map(proposition) }, { titre: 'Désactivés : en choisir un l’active', resultats: liste.filter((d) => !d.allume && trouve(d)).map(proposition) }]
          : [{ titre: 'Les plus fréquents', resultats: [...liste.filter((d) => d.allume)].sort((a, b) => b.nb_usages - a.nb_usages).slice(0, 8).map(proposition) }];
        return { groupes, creer: s || '…' };
      },
      surCreation: async (texte) => {
        const neuf = await fenetreDocument({ catalogue, nom: texte === '…' ? '' : texte });
        if (!neuf) return null;
        let relu = true;
        try { catalogue = await donnees.catalogue(); } catch { relu = false; } // le document créé est déjà connu
        const d = tous().find((x) => x.id === neuf.id) ?? neuf;
        // Catalogue non relu : on ne sait pas si c'est de la santé, la note est cachée.
        return { id: neuf.id, libelle: neuf.nom, doc: relu ? d : { ...d, famille: { ...d.famille, sans_note: true } } };
      },
      messageVide: () => 'Aucun résultat',
      surChoix: (c) => choisirDocument(c?.doc ?? null),
    });
    zoneDoc.append(champDoc.element);
    cCible.element.hidden = true;
  }

  async function enregistrer() {
    [cDoc, cCible, cDate, cRappel, cNote].forEach((c) => c.dire(''));
    const date = lireDateFr(dateEntree.value);
    if (date === null) { cDate.dire(TEXTE_DATE); return false; }
    const commun = { date_fin: sansFin.checked ? null : (date || null), sans_fin: sansFin.checked, rappel_jours: rappel.value === '' ? null : Number(rappel.value), note: cNote.element.hidden ? null : (note.value.trim() || null) };
    try {
      const r = renouveler
        ? await donnees.renouveler({ fiche_id: renouveler.id, ...commun })
        : await donnees.ajouter({ document_id: doc.id, cible_id: doc.sorte === 'entreprise' ? null : cible.id, ...commun, test });
      enregistree = r.id;
      if (!renouveler && !test && doc.sorte === 'sous_traitant' && !cible.sousTraitant) await cocher(cible.id, caseDite);
    } catch (e) {
      const ou = { date: cDate, rappel: cRappel, note: cNote, concerne: cCible }[CHAMP_DU_REFUS[e?.codeServeur]] ?? cDoc;
      (ou.element.hidden ? cDate : ou).dire(messageRefus(e));
      return false;
    }
    await envoyerFichiers(enregistree, fichiers.choisis);
    return true;
  }

  const contenu = h('div', { class: 'pile ech-formulaire' }, cDoc.element, famille, cCible.element, fichiers.element, cDate.element, cRappel.element, cNote.element);
  const r = await dialogue({
    titre: renouveler ? 'Renouveler' : 'Ajouter une échéance', classe: 'dialogue-formulaire dialogue-echeance', contenu,
    boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: 'ok', style: 'principal', avantFermeture: enregistrer }],
    auMontage: ({ boutons }) => {
      boutonOk = boutons[1];
      if (!renouveler && prerempli.documentId) {
        const d = tous().find((x) => x.id === prerempli.documentId);
        if (d) {
          champDoc.definir({ id: d.id, libelle: d.nom, doc: d });
          // Document déjà choisi : sa liste ne doit pas s'ouvrir par-dessus la fenêtre ; on passe à la date.
          setTimeout(() => { champDoc.fermer(); dateEntree.focus(); }, 0);
        }
      }
      pret();
    },
  });
  if (r !== 'ok') return null;
  if (test) toast('Enregistrée en mode test [TEST].');
  return enregistree;
}
