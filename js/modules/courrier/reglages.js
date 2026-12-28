// Réglages du module Courrier (PR 9, 05/12/2026, spec §5.5, dessins v7-2 et v7-6) : trois sections dans la page Réglages > Courrier :
//   1. « Règles du tri » : le tableau « Si l'objet commence par » · « Étiquette » · « Bilan », « Retirer » (après confirmation) et « Ajouter une règle » (porte `courrier_ajouter_regle`) ;
//   2. « E-mails sans pièce jointe » : le compte du mois (heure de Paris) avec son ⓘ ;
//   3. « Étiquettes » : la liste EN LECTURE SEULE (décision de Jérôme du 03/12/2026, D32) : Renommer, Désactiver et + Étiquette sont visibles mais grisés, avec leur bulle ⓘ.
// PAS de bouton « Exporter » ici : exception à la règle « chaque module a son export » (décision de Jérôme du 05/12/2026, notée dans .github/A-FAIRE.md). Les boîtes lues et leur mot de passe
// (spec 9.8) n'ont ni porte ni écran de lecture dans le code : elles ne sont pas dans cette PR.
// L'écran ne décide rien : il affiche ce que les vues rendent et montre les refus de la porte tels quels (textContent, jamais d'HTML : un texte de règle est une saisie).
import { h, icone, remplir, iconeInfo, toast, dialogue } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { verifierAcces } from '../../os/acces-base.js';
import { etiquettesActives, ROUTE_LISTE } from './logique.js';
import { TEXTES_REGLAGES as T, reglesDeLignes, sansPieceDuMois, lignesEtiquettes, messageRegle } from './logique-reglages.js';
import { dessinerAcces, zoneChargement, zoneErreur } from './acces.js';

const section = (id, titre, nomIcone, aide) => h('section', { class: 'carte-section courrier-reglages-section', id, dataset: { role: id } },
  h('h2', {}, icone(nomIcone, { taille: 18 }), titre), aide ? h('p', { class: 'aide' }, aide) : null);

/** Une pastille d'étiquette ; grisée avec « étiquette non active » quand le module qui la reçoit n'est pas allumé. */
function pastille(nom, active) {
  return h('span', { class: `courrier-reglages-etiquette${active ? '' : ' courrier-reglages-inactive'}`, dataset: { role: 'etiquette-regle', active: active ? 'oui' : 'non' } },
    h('span', { class: 'badge badge-calcule' }, nom), active ? null : h('span', { class: 'courrier-reglages-note' }, 'étiquette non active'));
}

/** La fenêtre de confirmation du retrait (texte de §9). Rend vrai si la personne confirme. */
async function confirmerRetrait(numero) {
  const r = await dialogue({
    titre: T.titreRetrait(numero),
    contenu: h('p', {}, T.texteRetrait),
    boutons: [{ libelle: T.annuler, valeur: false, style: 'discret' }, { libelle: T.retirer, valeur: true, style: 'principal' }],
  });
  return r === true;
}

/**
 * Ajoute les trois sections à `page`. `donnees` (donnees.js), `modulesActifs` (étiquettes actives), `carte` (étiquette → modules à allumer, lue dans le registre), `verifier` (accès à la base),
 * `confirmer` et `maintenant` (tests). Rend la fonction d'arrêt.
 */
export function reglagesCourrier(page, { donnees, modulesActifs = null, carte = {}, verifier = verifierAcces, confirmer = confirmerRetrait, maintenant = () => new Date() }) {
  const secRegles = section('reglages-courrier-regles', T.reglesTitre, 'funnel', T.reglesAide);
  const secSansPiece = section('reglages-courrier-sans-piece', T.sansPieceTitre, 'mail');
  const secEtiquettes = section('reglages-courrier-etiquettes', T.etiquettesTitre, 'tag', T.etiquettesAide);
  const zoneRegles = h('div', { class: 'courrier-reglages-zone', dataset: { role: 'zone-regles' } });
  const zoneSansPiece = h('div', { class: 'courrier-reglages-zone', dataset: { role: 'zone-sans-piece' } });
  const zoneEtiquettes = h('div', { class: 'courrier-reglages-zone', dataset: { role: 'zone-etiquettes' } });
  secRegles.append(zoneRegles);
  secSansPiece.append(zoneSansPiece);
  secEtiquettes.append(zoneEtiquettes);
  // « Ouvrir Courrier » : le bouton qu'avait la page avant d'avoir des réglages (js/os/reglages.js ne le montre qu'à un module sans section). `enTete` : rangé au-dessus des sections.
  const ouvrir = h('div', { class: 'courrier-reglages-boutons', dataset: { enTete: 'oui' } },
    h('a', { class: 'bouton bouton-secondaire', href: lien(ROUTE_LISTE), dataset: { role: 'ouvrir-courrier' } }, icone('chevron-right', { taille: 16 }), T.ouvrirCourrier));
  page.append(ouvrir, secRegles, secSansPiece, secEtiquettes);

  let vivant = true;
  let numero = 0;
  let etat = { regles: [], etiquettes: [], actives: [] };
  let formulaire = null; // le formulaire d'ajout ouvert (null : fermé). Le même élément est replacé à chaque redessin : le texte tapé n'est jamais perdu
  let occupe = false; // un seul geste d'écriture à la fois (ajout ou retrait)
  let lecture = 0; // seule la dernière relecture des règles compte : une réponse en retard réafficherait une règle retirée depuis

  // ------------------------------------------------------------------ règles
  function ligneRegle(r) {
    const active = etat.actives.includes(r.etiquette);
    const bilan = r.bilan
      ? h('span', { class: 'courrier-reglages-bilan', dataset: { role: 'bilan' } }, r.bilan)
      : h('span', { class: 'courrier-reglages-bilan courrier-reglages-vide', dataset: { role: 'bilan', etat: 'vide' } }, '–', ' ', iconeInfo(T.bilanVide, 'Bilan de la règle', { roleTexte: 'bulle-bilan' }));
    const retirer = h('button', { type: 'button', class: 'bouton bouton-petit bouton-discret', dataset: { action: 'retirer', regle: String(r.numero) }, 'aria-label': `${T.retirer} la règle n° ${r.numero}`, onclick: () => retirerRegle(r) }, T.retirer);
    return h('tr', { dataset: { role: 'regle', numero: String(r.numero) } },
      h('td', {}, h('span', { class: 'courrier-reglages-debut' }, r.debut)),
      h('td', {}, pastille(r.etiquetteNom, active)),
      h('td', {}, bilan),
      h('td', { class: 'col-actions' }, retirer));
  }

  function formulaireAjout() {
    const champ = h('input', { type: 'text', class: 'champ', id: 'courrier-regle-debut', dataset: { champ: 'debut-objet' }, 'aria-label': T.champDebut, placeholder: 'FA-', autocomplete: 'off', maxlength: '200' });
    const liste = h('select', { class: 'champ', id: 'courrier-regle-etiquette', dataset: { champ: 'etiquette-regle' }, 'aria-label': T.champEtiquette },
      ...etat.etiquettes.filter((e) => etat.actives.includes(e.code)).map((e) => h('option', { value: e.code }, e.libelle)));
    const message = h('p', { class: 'erreur courrier-reglages-message', role: 'alert', dataset: { role: 'message-regle' } });
    const ajouter = h('button', { type: 'button', class: 'bouton bouton-petit', dataset: { action: 'valider-ajout' }, onclick: () => envoyer() }, T.ajouter);
    const annuler = h('button', { type: 'button', class: 'bouton bouton-petit bouton-discret', dataset: { action: 'annuler-ajout' }, onclick: () => { formulaire = null; dessinerRegles(); } }, T.annuler);
    async function envoyer() {
      if (occupe) return;
      occupe = true; ajouter.disabled = true; annuler.disabled = true; message.textContent = '';
      try {
        const rep = await donnees.ajouterRegle(champ.value, liste.value);
        formulaire = null;
        toast(T.regleAjoutee(rep?.numero ?? ''), { type: 'info' });
        occupe = false;
        await rechargerRegles();
      } catch (e) {
        if (!vivant) return;
        message.textContent = messageRegle(e); // le refus de la porte, tel quel (trop court, déjà prise, étiquette non active)
        await rechargerRegles(); // la réponse a pu se perdre alors que la règle est enregistrée : on relit la liste
        occupe = false;
        ajouter.disabled = false; annuler.disabled = false;
      }
    }
    champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); envoyer(); } });
    const ligne = h('div', { class: 'courrier-reglages-ajout', dataset: { role: 'formulaire-regle' } },
      h('label', { class: 'courrier-reglages-champ', for: 'courrier-regle-debut' }, h('span', {}, T.champDebut), champ),
      h('label', { class: 'courrier-reglages-champ', for: 'courrier-regle-etiquette' }, h('span', {}, T.champEtiquette), liste),
      h('div', { class: 'courrier-reglages-boutons' }, ajouter, annuler), message);
    requestAnimationFrame(() => champ.focus());
    return ligne;
  }

  function dessinerRegles() {
    const bouton = h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'ajouter-regle' }, onclick: () => { formulaire = formulaireAjout(); dessinerRegles(); } }, icone('plus', { taille: 16 }), T.ajouterRegle);
    const peutAjouter = etat.actives.length > 0;
    remplir(zoneRegles,
      etat.regles.length
        ? h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-courrier-regles', dataset: { role: 'tableau-regles' } },
          h('thead', {}, h('tr', {}, h('th', {}, T.colSi), h('th', {}, T.colEtiquette), h('th', {}, T.colBilan), h('th', { class: 'col-actions' }, h('span', { class: 'sr-only' }, 'Actions')))),
          h('tbody', {}, etat.regles.map(ligneRegle))))
        : h('p', { class: 'aide', dataset: { role: 'aucune-regle' } }, T.aucuneRegle),
      peutAjouter ? formulaire : null,
      !formulaire ? h('div', { class: 'courrier-reglages-boutons' }, peutAjouter ? bouton : h('p', { class: 'aide', dataset: { role: 'aucune-etiquette-active' } }, T.aucuneEtiquetteActive)) : null);
  }

  async function retirerRegle(r) {
    if (occupe) return;
    if (!(await confirmer(r.numero))) return; // Annuler : rien ne change
    if (occupe || !vivant) return;
    occupe = true;
    try {
      await donnees.retirerRegle(r.id);
      toast(T.regleRetiree(r.numero), { type: 'info' });
    } catch (e) {
      toast(messageRegle(e), { type: 'erreur' });
    } finally { occupe = false; }
    if (vivant) await rechargerRegles();
  }

  async function rechargerRegles() {
    const n = ++lecture;
    try {
      const lignes = await donnees.lireRegles();
      if (!vivant || n !== lecture) return;
      etat.regles = reglesDeLignes(lignes);
      dessinerRegles();
    } catch (e) {
      if (!vivant || n !== lecture) return;
      console.warn('Courrier : règles illisibles', e?.message ?? e);
      remplir(zoneRegles, zoneErreur(T.erreurChargement, () => rechargerRegles(), T.reessayer));
    }
  }

  // ------------------------------------------------------------------ e-mails sans pièce jointe
  function dessinerSansPiece(lignes) {
    const n = sansPieceDuMois(lignes, maintenant());
    remplir(zoneSansPiece, h('p', { class: 'courrier-reglages-sans-piece', dataset: { role: 'sans-piece', nombre: String(n) } },
      n > 0 ? T.sansPieceCompte(n) : T.sansPieceZero, ' ', iconeInfo(T.sansPieceBulle, 'E-mails sans pièce jointe', { roleTexte: 'bulle-sans-piece' })));
  }

  // ------------------------------------------------------------------ étiquettes (lecture seule)
  function dessinerEtiquettes() {
    const lignes = lignesEtiquettes(etat.etiquettes, modulesActifs, carte);
    const grise = (libelle, role) => h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', disabled: true, 'aria-disabled': 'true', dataset: { role } }, libelle);
    const corps = lignes.map((l) => h('tr', { dataset: { role: 'etiquette', code: l.code, active: l.active ? 'oui' : 'non' }, class: l.active ? '' : 'courrier-reglages-inactive' },
      h('td', {}, String(l.rang)),
      h('td', { class: 'courrier-reglages-nom' }, l.nom, l.resteAuCourrier ? [' ', iconeInfo(T.bulleResteAuCourrier, l.nom, { roleTexte: 'bulle-reste-au-courrier' })] : null),
      h('td', {}, l.range ? h('span', { class: `badge ${l.module === 'achats' ? 'badge-calcule' : ''}` }, l.range) : '–'),
      h('td', {}, l.active ? h('span', { class: 'badge badge-succes' }, T.active) : h('span', { class: 'courrier-reglages-note', dataset: { role: 'module-non-active' } }, T.moduleNonActive)),
      h('td', { class: 'col-actions courrier-reglages-actions' }, grise(T.renommer, 'renommer'), ' ', grise(T.desactiver, 'desactiver'), ' ',
        iconeInfo(l.duAchats ? T.bulleAchats : T.bullePlusTard, `Étiquette ${l.nom}`, { roleTexte: 'bulle-etiquette' }))));
    remplir(zoneEtiquettes,
      h('div', { class: 'courrier-reglages-entete' }, h('span', {}), h('span', { class: 'courrier-reglages-plus' }, grise(T.plusEtiquette, 'plus-etiquette'), ' ', iconeInfo(T.bullePlusTard, 'Ajouter une étiquette', { roleTexte: 'bulle-plus' }))),
      h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-courrier-etiquettes', dataset: { role: 'tableau-etiquettes' } },
        h('thead', {}, h('tr', {}, h('th', {}, T.colRang), h('th', {}, T.colNom), h('th', {}, T.colRange), h('th', {}, T.colEtat), h('th', { class: 'col-actions' }, T.colActions))),
        h('tbody', {}, corps))));
  }

  // ------------------------------------------------------------------ chargement
  async function charger({ forcer = false } = {}) {
    const n = ++numero;
    for (const z of [zoneRegles, zoneSansPiece, zoneEtiquettes]) remplir(z, zoneChargement(T.chargement));
    let acces = 'illisible';
    try { acces = (await verifier(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || n !== numero) return;
    if (acces !== 'connecte') {
      for (const z of [zoneSansPiece, zoneEtiquettes]) remplir(z);
      dessinerAcces(zoneRegles, acces, (f) => charger({ forcer: f }));
      return;
    }
    // Trois lectures indépendantes : une panne de l'une n'efface pas les autres (donnée manquante : on le dit, on ne masque pas).
    const [etiquettes, regles, sansPiece] = await Promise.allSettled([donnees.lireEtiquettes(), donnees.lireRegles(), donnees.lireSansPiece()]);
    if (!vivant || n !== numero) return;
    if (etiquettes.status === 'fulfilled') {
      etat.etiquettes = etiquettes.value;
      etat.actives = etiquettesActives(etiquettes.value, modulesActifs, carte).map((e) => e.code);
      dessinerEtiquettes();
    } else { console.warn('Courrier : étiquettes illisibles', etiquettes.reason?.message); remplir(zoneEtiquettes, zoneErreur(T.erreurChargement, () => charger(), T.reessayer)); }
    if (regles.status === 'fulfilled' && etiquettes.status === 'fulfilled') { etat.regles = reglesDeLignes(regles.value); dessinerRegles(); }
    else { console.warn('Courrier : règles illisibles', regles.reason?.message); remplir(zoneRegles, zoneErreur(T.erreurChargement, () => charger(), T.reessayer)); }
    if (sansPiece.status === 'fulfilled') dessinerSansPiece(sansPiece.value);
    else { console.warn('Courrier : e-mails sans pièce illisibles', sansPiece.reason?.message); remplir(zoneSansPiece, zoneErreur(T.erreurChargement, () => charger(), T.reessayer)); }
  }

  charger();
  return () => { vivant = false; numero += 1; };
}
