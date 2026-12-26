// « Heures de la semaine » (rentabilite/heures, L2-B), mode autonome seulement : une grille ordinaire avec des champs. Une ligne = une personne sur un chantier, une case
// par jour. « Enregistrer la semaine » envoie les seules cases changées puis relit la grille. Un refus du serveur garde tout ce qui est tapé.
import { h, icone, iconeInfo, remplir, dialogue, toast, ecrirePreference } from '../../os/ui.js';
import { naviguer, lien, ajouterGardeSortie } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces } from '../../os/acces-base.js';
import { enteteListe } from '../crm/barre-liste.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { DUREE_MESSAGE } from '../achatscommun/dates.js';
import { telechargerCsv } from '../achatscommun/telecharger-csv.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { ouvrirListe, fermerListe, caseChoix } from '../regles/liste-choix.js';
import { correspondSaisie } from '../crm/recherche-texte.js';
import { creerDonnees, vueAbsenteDeLaBase } from './donnees.js';
import { ONGLETS, TEXTES_LISTE, compteursOnglets } from './liste-logique.js';
import { euros, heures as heuresFr } from './fiche-logique.js';
import { ID_TAUX } from './taux-logique.js';
import {
  TEXTES_HEURES as T, aDesChangements, aDesHeures, aUneErreur, casesChangees, decaler, estFinDeSemaine, etatCase, heuresCsv, inserer, joursDe, lignesDeLaSemaine, lireChantier, lireOuvrier,
  lireSaisie, lundiDe, nomFichierHeures, nomJour, nouvelleLigne, phraseNonRecopiees, recopier, tauxFr, titreSemaine, totaux, cle,
} from './heures-logique.js';

const jourDeParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const heureDeParis = () => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date());

export function rendreHeures(conteneur) {
  feuilleCommune(); // la liste de choix
  let vivant = true;
  let etat = 'chargement'; // chargement | acces | erreur | pas-installe | ok
  let etatAcces = 'chargement';
  let lundi = lundiDe(jourDeParis());
  let jours = joursDe(lundi);
  let lignes = [];
  let avant = []; // les lignes de la semaine d'avant
  let ouvriers = new Map();
  let chantiers = new Map();
  let compteurs = null;
  let refus = '';
  let note = ''; // lignes non recopiées
  let enregistreA = '';
  let enCours = false;
  let numeroLecture = 0;
  let majChiffres = () => {};
  const donnees = creerDonnees({ client: clientBase, actions: actionsBase });
  const lecteur = compteLecteur();

  const boutonExport = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: true, dataset: { action: 'exporter-heures' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  const titre = h('div', { class: 'rentabilite-titre' }, h('h1', {}, TEXTES_LISTE.titre), h('span', { class: 'rentabilite-sous-titre' }, TEXTES_LISTE.sousTitre));
  const zoneOnglets = h('div', { class: 'onglets', role: 'tablist', 'aria-label': 'Chantiers et heures' });
  const zone = h('div', { class: 'rentabilite-liste-zone', dataset: { role: 'rentabilite-heures-zone' } });
  conteneur.replaceChildren(h('div', { class: 'page page-liste page-rentabilite', dataset: { role: 'rentabilite-heures' } }, enteteListe({ titre, actions: [boutonExport] }), zoneOnglets, zone));

  const retirerGarde = ajouterGardeSortie(() => vivant && etat === 'ok' && aDesChangements(lignes, jours), { message: T.quitter, enregistrer: () => enregistrer() });

  const tauxDe = (personne) => ouvriers.get(personne)?.taux ?? null;
  const nomPersonne = (l) => ouvriers.get(l.personne_id)?.nom || l.personne;
  const nomChantier = (l) => chantiers.get(l.chantier_id)?.libelle ?? 'Chantier';
  /** La mention qui met la ligne en lecture, ou null. */
  const mention = (l) => {
    const c = chantiers.get(l.chantier_id);
    if (!c) return 'introuvable';
    if (c.ferme) return c.ferme;
    if (!ouvriers.has(l.personne_id)) return 'plus salarié';
    return null;
  };
  const recopiable = (l) => !mention(l) && tauxDe(l.personne_id) !== null;

  async function charger(silencieux = false) {
    const numero = ++numeroLecture;
    const perimee = () => !vivant || numero !== numeroLecture;
    const finir = (e) => { etat = e; dessiner(); };
    if (!silencieux) finir('chargement');
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (perimee()) return;
    etatAcces = acces;
    if (acces !== 'connecte') { finir('acces'); return; }
    const debut = decaler(lundi, -7);
    const semaine = lundi;
    try {
      const mode = await donnees.lireMode();
      if (perimee()) return;
      // Cet écran n'existe qu'en mode autonome.
      if (mode === 'relie') { naviguer('rentabilite/liste', { remplacer: true }); return; }
      const [personnes, listeChantiers, cases] = await Promise.all([donnees.lireOuvriers(), donnees.lireChantiers(), donnees.lireSemaine(debut, decaler(semaine, 6))]);
      if (perimee()) return;
      ouvriers = new Map(personnes.map(lireOuvrier).map((o) => [o.id, o]));
      chantiers = new Map(listeChantiers.lignes.map(lireChantier).map((c) => [c.id, c]));
      compteurs = compteursOnglets(listeChantiers.lignes);
      lignes = lignesDeLaSemaine(cases, jours);
      avant = lignesDeLaSemaine(cases, joursDe(debut));
    } catch (e) {
      if (perimee()) return;
      if (vueAbsenteDeLaBase(e) || e?.codeServeur === 'fonction_refusee') { finir('pas-installe'); return; }
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; finir('acces'); return; }
      console.warn('Rentabilité : heures non lues', e?.code ?? e?.message);
      finir('erreur');
      return;
    }
    finir('ok');
  }

  /** Envoie les cases changées. Rend true si c'est enregistré. */
  async function enregistrer() {
    if (enCours || aUneErreur(lignes, jours)) return false;
    const cases = casesChangees(lignes, jours);
    if (!cases.length) return true;
    // Pendant l'envoi et la relecture, l'écran est figé : rien de tapé ne peut se perdre.
    enCours = true; zone.inert = true; refus = ''; note = ''; majChiffres();
    const liberer = () => { enCours = false; zone.inert = false; dessiner(); };
    try {
      await donnees.enregistrerSemaine(lundi, cases);
    } catch (e) {
      if (!vivant) return false;
      refus = e instanceof Error && e.message ? e.message : T.erreur;
      liberer();
      return false;
    }
    if (!vivant) return true;
    // Ce qui vient d'être envoyé est la base : la garde de sortie ne doit plus rien retenir, même si la relecture échoue.
    for (const l of lignes) for (const j of jours) { const c = etatCase(l, j, tauxDe(l.personne_id)); if (c.changee) l.enregistre[j] = { heures: c.valeur, cout: c.cout }; }
    enregistreA = heureDeParis();
    await charger(true);
    if (vivant) liberer();
    return true;
  }

  async function changerSemaine(n) {
    if (enCours) return;
    if (etat === 'ok' && aDesChangements(lignes, jours)) {
      const choix = await dialogue({ titre: T.changerTitre, contenu: h('p', {}, T.changerTexte),
        boutons: [{ libelle: T.annuler, valeur: 'annuler' }, { libelle: T.nonEnregistrer, valeur: 'non' }, { libelle: 'Enregistrer', valeur: 'oui', style: 'principal', desactive: aUneErreur(lignes, jours) }] });
      if (!vivant || (choix !== 'oui' && choix !== 'non')) return;
      if (choix === 'oui' && !(await enregistrer())) return;
    }
    lundi = decaler(lundi, 7 * n);
    jours = joursDe(lundi);
    lignes = []; refus = ''; note = ''; enregistreA = '';
    await charger();
  }

  function exporter() {
    telechargerCsv(nomFichierHeures(lundi), heuresCsv(lignes, jours, nomPersonne, nomChantier));
    toast(T.exporte, { duree: DUREE_MESSAGE });
  }

  // ------------------------------------------------------------ ajouter une ligne
  const chantiersLibres = (personne, sauf = null) => [...chantiers.values()].filter((c) => !c.ferme && (c.id === sauf || !lignes.some((l) => l.cle === cle(personne, c.id))))
    .sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr', { numeric: true }));

  function choisirChantier(ancre, personne, choisir, sauf = null) {
    ouvrirListe(ancre, { libelle: T.choisirChantier, recherche: { texte: T.chercherChantier, role: 'chercher-chantier' }, aucun: T.introuvable,
      entrees: (s) => chantiersLibres(personne, sauf).filter((c) => correspondSaisie(s, [c.libelle])).map((c) => ({ texte: c.libelle, role: 'entree-chantier', choisir: () => choisir(c.id) })) });
  }
  function choisirPersonne(ancre, liste) {
    const sansTaux = liste.some((o) => o.taux === null);
    ouvrirListe(ancre, { libelle: T.choisirPersonne, recherche: { texte: T.chercherPersonne, role: 'chercher-personne' }, aucun: T.introuvable,
      entrees: (s) => liste.filter((o) => correspondSaisie(s, [o.nom])).map((o) => ({ texte: o.nom, role: 'entree-personne', ferme: o.taux === null, marque: o.taux === null ? T.pasDeTaux : null,
        choisir: () => choisirChantier(ancre, o.id, (chantier) => { lignes = inserer(lignes, nouvelleLigne(o.id, chantier, o.nom)); dessiner(); }) })),
      pied: sansTaux ? h('p', { class: 'rentabilite-sans-taux', dataset: { role: 'sans-taux' } }, T.pasDeTaux, ' ', iconeInfo(T.bulleSansTaux, T.pasDeTaux), ' ',
        h('a', { href: lien(`reglages/rentabilite/${ID_TAUX}`), dataset: { action: 'ouvrir-reglages' }, onclick: () => fermerListe() }, T.ouvrirReglages)) : null });
  }

  function boutonAjout(texte, action, liste, raisonVide) {
    const ancre = h('span', { class: 'etape-case-zone' });
    const bouton = h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', 'aria-haspopup': 'dialog', disabled: !liste.length, title: liste.length ? null : raisonVide, dataset: { action }, onclick: () => choisirPersonne(ancre, liste) }, texte);
    ancre.append(bouton);
    return liste.length ? ancre : h('span', {}, ancre, ' ', iconeInfo(raisonVide, texte));
  }

  // ------------------------------------------------------------ dessin
  const boutonReessayer = () => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, icone('refresh-cw', { taille: 16 }), 'Réessayer');
  const etatPlein = (role, message, action = null) => h('div', { class: 'etat-vide carte-section', role: action ? 'alert' : 'status', dataset: { etat: role } }, h('p', {}, message), action);

  function dessinerOnglets() {
    zoneOnglets.hidden = !compteurs;
    remplir(zoneOnglets, ONGLETS.map((o) => h('button', { type: 'button', role: 'tab', class: 'onglet rentabilite-onglet', 'aria-selected': 'false', dataset: { onglet: o.id },
      onclick: () => { localiser(o.id); } }, o.libelle, ' ', h('span', { class: 'compteur' }, String(compteurs?.[o.id] ?? '')))),
    h('button', { type: 'button', role: 'tab', class: 'onglet rentabilite-onglet actif', 'aria-selected': 'true', dataset: { onglet: 'heures' } }, T.onglet));
  }
  function localiser(onglet) {
    ecrirePreference('onglet.rentabilite', onglet);
    naviguer('rentabilite/liste');
  }

  /** La grille. Les champs ne sont jamais redessinés pendant la frappe : `majChiffres` met à jour les totaux, les coûts et les boutons. */
  function grille(barre) {
    const coutsLigne = [];
    const totauxLigne = [];
    const champs = [];
    const figes = []; // champs en lecture quoi qu'il arrive (compte lecteur, ligne fermée)
    const corps = h('tbody', {}, lignes.map((l, i) => {
      const lecture = mention(l);
      const premiere = i === 0 || lignes[i - 1].personne_id !== l.personne_id;
      const taux = tauxDe(l.personne_id);
      const libre = !lecteur && !lecture && !jours.some((j) => l.enregistre[j]);
      const caseChantier = libre ? caseChoix({ style: 'ici', texte: nomChantier(l), role: 'case-chantier', surOuvrir: (ancre) => choisirChantier(ancre, l.personne_id, (chantier) => {
        Object.assign(l, { chantier_id: chantier, cle: cle(l.personne_id, chantier) });
        dessiner();
      }, l.chantier_id) }) : h('span', { title: nomChantier(l) }, nomChantier(l));
      totauxLigne.push(h('td', { class: 'montant rentabilite-fort', dataset: { role: 'total-ligne' } }));
      coutsLigne.push(h('td', { class: 'montant', dataset: { role: 'cout-ligne' } }));
      return h('tr', { class: premiere ? 'rentabilite-premiere' : '', dataset: { ligne: l.cle, personne: l.personne_id, chantier: l.chantier_id } },
        h('td', { dataset: { role: 'personne' } }, premiere ? [h('strong', { class: 'rentabilite-nom' }, nomPersonne(l)), taux === null ? null : h('span', { class: 'rentabilite-numero' }, tauxFr(taux))] : null),
        h('td', { dataset: { role: 'chantier' } }, caseChantier, lecture ? [' ', h('span', { class: 'rentabilite-pastille', dataset: { role: 'mention' } }, lecture)] : null),
        jours.map((j) => {
          const champ = h('input', { class: 'rentabilite-case', type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: '·', value: l.saisie[j] ?? '', readOnly: lecteur || Boolean(lecture) || enCours,
            'aria-label': `${nomPersonne(l)}, ${nomChantier(l)}, ${nomJour(j)}`, dataset: { jour: j },
            oninput: () => { l.saisie[j] = champ.value; refus = ''; majChiffres(); },
            onkeydown: (e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              champs[champs.indexOf(champ) + 1]?.focus();
            },
            onfocus: () => champ.select() });
          champs.push(champ);
          figes.push(lecteur || Boolean(lecture));
          return h('td', { class: `rentabilite-jour-case${estFinDeSemaine(j) ? ' rentabilite-fin' : ''}` }, champ);
        }),
        totauxLigne[i], coutsLigne[i]);
    }));
    const totauxJour = jours.map((j) => h('td', { class: `rentabilite-jour-case${estFinDeSemaine(j) ? ' rentabilite-fin' : ''}`, dataset: { totalJour: j } }));
    const totalHeures = h('td', { class: 'montant', dataset: { role: 'total-heures' } });
    const totalCout = h('td', { class: 'montant', dataset: { role: 'total-cout' } });
    const table = h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau rentabilite-tableau rentabilite-grille', dataset: { role: 'grille' } },
      h('colgroup', {}, h('col', { class: 'rentabilite-col-personne' }), h('col', { class: 'rentabilite-col-chantier' }), jours.map(() => h('col', { class: 'rentabilite-col-jour' })), h('col', { class: 'rentabilite-col-total' }), h('col', { class: 'rentabilite-col-cout' })),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, T.personne), h('th', { scope: 'col' }, T.chantier),
        jours.map((j) => h('th', { scope: 'col', class: `rentabilite-jour-case${estFinDeSemaine(j) ? ' rentabilite-fin' : ''}` }, nomJour(j))),
        h('th', { scope: 'col', class: 'montant' }, T.total), h('th', { scope: 'col', class: 'montant' }, T.cout))),
      corps,
      h('tfoot', {}, h('tr', {}, h('td', { colSpan: 2 }, T.totalSemaine), totauxJour, totalHeures, totalCout))));
    const erreurSaisie = h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert', dataset: { role: 'saisie-invalide' } }, T.saisieInvalide);

    majChiffres = () => {
      const t = totaux(lignes, jours, tauxDe);
      t.parLigne.forEach((x, i) => {
        if (!totauxLigne[i]) return;
        totauxLigne[i].textContent = heuresFr(x.heures);
        coutsLigne[i].textContent = euros(x.cout);
      });
      jours.forEach((j, i) => { totauxJour[i].textContent = heuresFr(t.parJour[j]); });
      totalHeures.textContent = heuresFr(t.heures);
      totalCout.textContent = euros(t.cout);
      champs.forEach((champ, i) => {
        champ.readOnly = figes[i] || enCours;
        champ.classList.toggle('rentabilite-case-refusee', lireSaisie(champ.value) === null);
      });
      const erreur = aUneErreur(lignes, jours);
      erreurSaisie.hidden = !erreur;
      barre.maj(erreur);
    };
    return [table, erreurSaisie];
  }

  function barreSemaine() {
    const bloque = aDesHeures(lignes, jours) ? T.dejaDesHeures : !avant.length ? T.avantVide : '';
    const boutonRecopier = lecteur ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: Boolean(bloque), title: bloque || null, dataset: { action: 'recopier' }, onclick: () => {
      const r = recopier(lignes, avant, jours, recopiable);
      lignes = r.lignes;
      note = r.laissees ? phraseNonRecopiees(r.laissees) : '';
      dessiner();
    } }, T.recopier);
    const raison = lecteur ? null : h('span', {});
    const enregistre = h('span', { class: 'aide', role: 'status', dataset: { role: 'enregistre-a' } });
    const boutonEnregistrer = lecteur ? null : h('button', { type: 'button', class: 'bouton bouton-principal', delaiOccupe: 60000, dataset: { action: 'enregistrer-semaine' }, onclick: () => enregistrer() }, T.enregistrer);
    const fleche = (n, nom, nomIcone) => h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', 'aria-label': nom, title: nom, dataset: { action: n < 0 ? 'semaine-avant' : 'semaine-apres' }, onclick: () => { void changerSemaine(n); } }, icone(nomIcone, { taille: 16 }));
    const element = h('div', { class: 'rentabilite-barre-semaine' },
      fleche(-1, T.precedente, 'chevron-left'), h('strong', { class: 'rentabilite-semaine', dataset: { role: 'semaine' } }, titreSemaine(lundi)), fleche(1, T.suivante, 'chevron-right'),
      boutonRecopier, raison, h('span', { class: 'rentabilite-pousse' }), enregistre, boutonEnregistrer);
    return { element, maj(erreur) {
      enregistre.textContent = enregistreA ? `${T.enregistreA}${enregistreA}` : '';
      if (!boutonEnregistrer) return;
      const pret = !enCours && !erreur && casesChangees(lignes, jours).length > 0;
      boutonEnregistrer.disabled = !pret;
      boutonEnregistrer.classList.toggle('bouton-principal', pret);
      boutonEnregistrer.classList.toggle('bouton-secondaire', !pret);
      const cause = aDesHeures(lignes, jours) ? T.dejaDesHeures : !avant.length ? T.avantVide : '';
      boutonRecopier.disabled = Boolean(cause);
      boutonRecopier.title = cause;
      if (raison.dataset.cause !== cause) { raison.dataset.cause = cause; remplir(raison, cause ? iconeInfo(cause, T.recopier) : null); }
    } };
  }

  function dessiner() {
    if (!vivant) return;
    fermerListe();
    majChiffres = () => {};
    boutonExport.disabled = true;
    boutonExport.title = T.rienAExporter;
    dessinerOnglets();
    if (etat === 'chargement') { remplir(zone, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT))); return; }
    if (etat === 'acces') { remplir(zone, etatPlein('acces', texteAcces(etatAcces), boutonReessayer())); return; }
    if (etat === 'erreur') { remplir(zone, etatPlein('erreur', T.erreur, boutonReessayer())); return; }
    if (etat === 'pas-installe') { remplir(zone, etatPlein('pas-installe', T.pasInstalle)); return; }
    const enregistrees = lignes.some((l) => jours.some((j) => (l.enregistre[j]?.heures ?? 0) > 0));
    boutonExport.disabled = !enregistrees;
    boutonExport.title = enregistrees ? 'Télécharger les heures enregistrées de la semaine (fichier pour tableur)' : T.rienAExporter;
    const barre = barreSemaine();
    if (!ouvriers.size && !lignes.length) {
      remplir(zone, barre.element, etatPlein('aucun-salarie', T.aucunSalarie, h('a', { class: 'bouton bouton-secondaire', href: lien(`reglages/rentabilite/${ID_TAUX}`) }, T.ouvrirReglages)));
      barre.maj(false);
      return;
    }
    const dansLaGrille = new Set(lignes.map((l) => l.personne_id));
    const tous = [...ouvriers.values()];
    const ajouts = lecteur ? null : h('div', { class: 'rentabilite-ajouts' },
      boutonAjout(T.ajouterChantier, 'ajouter-chantier', tous.filter((o) => dansLaGrille.has(o.id)), T.personneDabord),
      boutonAjout(T.ajouterPersonne, 'ajouter-personne', tous.filter((o) => !dansLaGrille.has(o.id)), T.rienAAjouter));
    remplir(zone,
      barre.element,
      refus ? h('p', { class: 'rentabilite-avis rentabilite-erreur', role: 'alert', dataset: { role: 'refus' } }, refus) : null,
      note ? h('p', { class: 'rentabilite-avis', role: 'status', dataset: { role: 'non-recopiees' } }, note) : null,
      ...grille(barre),
      aDesHeures(lignes, jours) ? null : h('p', { class: 'aide', role: 'status', dataset: { role: 'semaine-vide' } }, T.semaineVide),
      ajouts,
      h('p', { class: 'aide' }, T.explication));
    majChiffres();
  }

  void charger();
  return () => { vivant = false; fermerListe(); retirerGarde(); };
}
