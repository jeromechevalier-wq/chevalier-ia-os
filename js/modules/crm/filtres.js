// Barre de recherche et de filtres des listes (personnes, organisations, affaires) : champ de recherche,
// fenêtre de filtres combinables, pastilles supprimables, filtres enregistrés.
import { h, icone, remplir, dialogue, demanderTexte, ouvrirMenu, toast, champIntelligent } from '../../os/ui.js';
import { champRecherche as champDeRecherche } from './barre-liste.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { groupeContient, groupeIntervalle, groupeOuiNon, amenerGroupe } from '../../os/filtres-colonnes.js';
import * as D from './donnees.js';
import * as L from './logique.js';

function unique(valeurs) {
  return [...new Set(valeurs.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
}

/** Groupe « Tests » de la fenêtre « Filtres », le même pour les cinq listes qui portent le repère `test` (Personnes, Organisations, Affaires, Projets, Devis). */
export const controleTests = () => ({ cle: 'tests', libelle: 'Tests', type: 'choix', options: L.OPTIONS_FILTRE_TESTS.map((o) => ({ valeur: o.valeur, libelle: o.libelle })) });

/** Contrôles de la fenêtre de filtres, selon la liste. */
function controles(liste) {
  const cases = (cle, libelle, options) => ({ cle, libelle, type: 'cases', options });
  const oui = (cle, libelle) => ({ cle, libelle, type: 'oui' });
  const etiquettes = D.etat.etiquettes.map((e) => ({ valeur: e.id, libelle: e.nom }));
  // Source = la liste des Réglages, rien d'autre (L2). Ville = texte libre, regroupé par clé normalisée (L3).
  const sources = unique(D.etat.sources);
  const villes = (valeurs) => L.regrouperVilles(valeurs).map((v) => ({ valeur: v.cle, libelle: v.libelle }));
  const noyau = D.estNoyau(); // Devis seul : ni étiquettes ni sources (leurs listes, dans crm_parametres, ne sont pas lues)
  if (liste === 'personnes') {
    return [
      ...(noyau ? [] : [cases('etiquettes', 'Étiquettes', etiquettes)]),
      { cle: 'organisations', libelle: 'Organisations', type: 'organisations' },
      ...(noyau ? [] : [cases('sources', 'Source', sources.map((s) => ({ valeur: s, libelle: s })))]),
      cases('villes', 'Ville', villes(D.etat.personnes.map((p) => p.ville))),
      oui('archives', 'Archivées seulement'),
      controleTests(),
    ];
  }
  if (liste === 'organisations') {
    return [
      ...(noyau ? [] : [cases('etiquettes', 'Étiquettes', etiquettes)]),
      cases('secteurs', 'Secteur', unique([...D.etat.secteurs, ...D.etat.organisations.map((o) => o.secteur)]).map((v) => ({ valeur: v, libelle: v }))),
      cases('villes', 'Ville', villes(D.etat.organisations.map((o) => o.ville))),
      oui('archives', 'Archivées seulement'),
      controleTests(),
    ];
  }
  return [
    cases('etapes', 'Étape', L.etapesActives(D.etat.config).map((e) => ({ valeur: e.id, libelle: e.libelle }))),
    cases('statuts', 'Statut', L.STATUTS.map((s) => ({ valeur: s.id, libelle: s.libelle }))),
    cases('priorites', 'Priorité', L.PRIORITES.map((p) => ({ valeur: p.id, libelle: p.libelle }))),
    cases('offres', 'Offre', D.etat.offres.filter((o) => o.actif !== false).map((o) => ({ valeur: o.id, libelle: o.nom }))),
    cases('sources', 'Source', sources.map((s) => ({ valeur: s, libelle: s }))),
    oui('enRetard', 'En retard'),
    oui('sansAction', 'Sans action prévue'),
    oui('semaine', 'À relancer cette semaine'),
    controleTests(),
  ];
}

/**
 * Fenêtre « Filtres » COMMUNE (Personnes, Organisations, Affaires, Projets, historique des fiches) : cases à cocher par groupe, « Tout effacer », « Appliquer ».
 * controles : [{ cle, libelle, type: 'cases' (options [{ valeur, libelle }]) | 'oui' | 'choix' | 'organisations' | 'contient' | 'montant' | 'date' | 'ouinon' }] ;
 * Types ajoutés le 29/11/2026 (A39, « vue table », js/os/filtres-colonnes.js) : 'contient' (critère = texte), 'montant' et 'date' (critère = { de, a }, bornes facultatives),
 * 'ouinon' (critère = '' pour Tous, 'oui' ou 'non'). Aucune liste du CRM ne s'en sert encore : les groupes existants ne changent pas.
 * Un groupe 'cases' peut être un arbre (`arbre: true`) : chaque option porte alors `niveau` (0 = ligne principale, 1 = retrait) et peut porter `note` (petite mention grise sous le libellé) et `parent` (valeur de sa ligne principale : quand celle-ci est cochée, la sous-ligne s'affiche cochée et grisée, non modifiable) ;
 * la liste défile dans la fenêtre, l'en-tête « Filtres » et les boutons restent visibles. Les autres groupes ne changent pas.
 * Règle du 29/11/2026 (A38) : aucune boîte qui défile DANS la fenêtre (chaque groupe s'affiche en entier, seule la fenêtre défile). Un groupe 'cases' de 8 valeurs ou moins : cases en ligne ;
 * de plus de 8 (hors arbre) : liste déroulante à cases « Toutes ▾ » avec « Rechercher » (js/os/liste-a-cases.js). Chaque groupe porte `data-groupe` = sa clé.
 * Un nouveau type de groupe s'ajoute par une branche de plus sur `ctl.type`.
 * criteres : les critères complets (chaque clé 'cases' est un tableau de valeurs cochées) ; effacer() : critères après « Tout effacer ».
 * groupe : clé d'un groupe sur lequel ouvrir la fenêtre (il est amené en vue et, s'il est une liste déroulante à cases, déjà ouvert) ; facultatif.
 * Renvoie les nouveaux critères, ou null si on ferme sans choisir.
 */
export async function fenetreFiltres({ controles: ctls, criteres, effacer, groupe = null }) {
  const c = { ...criteres };
  for (const ctl of ctls) if (ctl.type === 'cases') c[ctl.cle] = [...(c[ctl.cle] || [])];
  const corps = h('div', { class: 'pile filtres-corps' });
  let organisationsChoisies = [...(c.organisations || [])];
  let avecOrganisations = false;
  let selecteurOrgs = null;
  for (const ctl of ctls) {
    if (ctl.type === 'cases') {
      if (!ctl.options.length) continue;
      if (!ctl.arbre && enListeDeroulante(ctl.options.length)) {
        const liste = listeACases({ libelle: ctl.libelle, cle: ctl.cle, options: ctl.options.map((o) => ({ valeur: o.valeur, libelle: o.libelle })), choisis: c[ctl.cle],
          surChange: (valeurs) => { c[ctl.cle] = valeurs; } });
        corps.append(h('fieldset', { class: 'groupe-cases', dataset: { groupe: ctl.cle } }, h('legend', { class: 'etiquette' }, ctl.libelle), liste.element));
        continue;
      }
      // Arbre : une ligne de premier niveau cochée prend toutes ses sous-lignes (affichées cochées et grisées, non modifiables) ; on ne garde alors que la ligne parente dans les critères.
      if (ctl.arbre) {
        const parents = new Set(ctl.options.filter((o) => !o.parent).map((o) => o.valeur));
        c[ctl.cle] = c[ctl.cle].filter((v) => {
          const o = ctl.options.find((x) => x.valeur === v);
          return !(o?.parent && c[ctl.cle].includes(o.parent) && parents.has(o.parent));
        });
      }
      const cases = [];
      const majSousLignes = () => { for (const { o, entree } of cases) if (o.parent) { const prise = c[ctl.cle].includes(o.parent); entree.disabled = prise; entree.checked = prise || c[ctl.cle].includes(o.valeur); if (prise) entree.setAttribute('aria-disabled', 'true'); else entree.removeAttribute('aria-disabled'); entree.closest('label').classList.toggle('case-grisee', prise); } };
      corps.append(h('fieldset', { class: 'groupe-cases', dataset: { groupe: ctl.cle } }, h('legend', { class: 'etiquette' }, ctl.libelle),
        h('div', { class: ctl.arbre ? 'cases cases-arbre' : 'cases' }, ctl.options.map((o) => {
          const entree = h('input', { type: 'checkbox', checked: c[ctl.cle].includes(o.valeur), dataset: { cle: ctl.cle, valeur: o.valeur },
            onchange: (e) => {
              if (e.target.checked) c[ctl.cle] = [...c[ctl.cle], o.valeur];
              else c[ctl.cle] = c[ctl.cle].filter((v) => v !== o.valeur);
              if (ctl.arbre && e.target.checked) c[ctl.cle] = c[ctl.cle].filter((v) => ctl.options.find((x) => x.valeur === v)?.parent !== o.valeur); // la famille prend tout : plus de sous-famille seule
              majSousLignes();
            } });
          cases.push({ o, entree });
          return h('label', { class: ctl.arbre ? `case case-arbre case-niveau-${o.niveau ? 1 : 0}` : 'case', dataset: ctl.arbre ? { niveau: String(o.niveau ? 1 : 0) } : {} },
            entree, o.note ? h('span', { class: 'case-texte' }, h('span', {}, o.libelle), h('span', { class: 'case-note' }, o.note)) : o.libelle);
        }))));
      majSousLignes();
    } else if (ctl.type === 'oui') {
      corps.append(h('label', { class: 'case case-seule' }, h('input', { type: 'checkbox', checked: !!c[ctl.cle], dataset: { cle: ctl.cle }, onchange: (e) => { c[ctl.cle] = e.target.checked; } }), ctl.libelle));
    } else if (ctl.type === 'choix') {
      corps.append(h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, ctl.libelle),
        h('select', { class: 'champ', dataset: { cle: ctl.cle }, onchange: (e) => { c[ctl.cle] = e.target.value; } }, ctl.options.map((o) => h('option', { value: o.valeur, selected: c[ctl.cle] === o.valeur }, o.libelle)))));
    } else if (ctl.type === 'organisations') {
      avecOrganisations = true;
      const valeur = organisationsChoisies.map((id) => D.organisation(id)).filter(Boolean).map((o) => ({ id: o.id, libelle: o.nom }));
      selecteurOrgs = champIntelligent({
        etiquette: 'Organisations', placeholder: 'Choisir des organisations', icone: 'building-2', multiple: true, valeur,
        fournir: (saisie) => L.rechercherSuggestions(saisie, D.etat.organisations.filter((o) => !o.archive).map((o) => ({ id: o.id, libelle: o.nom })), {}),
        surChoix: (liste2) => { organisationsChoisies = liste2.map((x) => x.id); },
      });
      corps.append(h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, ctl.libelle), selecteurOrgs.element));
    } else if (ctl.type === 'contient') {
      corps.append(groupeContient({ cle: ctl.cle, libelle: ctl.libelle, valeur: c[ctl.cle] ?? '', surChange: (v) => { c[ctl.cle] = v; } }));
    } else if (ctl.type === 'montant' || ctl.type === 'date') {
      const v = c[ctl.cle] ?? {};
      corps.append(groupeIntervalle({ type: ctl.type, cle: ctl.cle, libelle: ctl.libelle, de: v.de ?? '', a: v.a ?? '', surChange: (x) => { c[ctl.cle] = x; } }));
    } else if (ctl.type === 'ouinon') {
      corps.append(groupeOuiNon({ cle: ctl.cle, libelle: ctl.libelle, valeur: c[ctl.cle] ?? '', surChange: (v) => { c[ctl.cle] = v; } }));
    }
  }
  const r = await dialogue({
    titre: 'Filtres',
    classe: `dialogue-formulaire dialogue-filtres${ctls.some((ctl) => ctl.arbre && ctl.options?.length) ? ' dialogue-filtres-defile' : ''}`,
    contenu: corps,
    boutons: [
      { libelle: 'Tout effacer', valeur: 'effacer' },
      { libelle: 'Appliquer', valeur: 'appliquer', style: 'principal' },
    ],
    auMontage: groupe ? () => amenerGroupe(corps, groupe) : undefined,
  });
  if (r === 'effacer') return effacer();
  if (r === 'appliquer') return avecOrganisations ? { ...c, organisations: organisationsChoisies } : c;
  return null;
}

function ouvrirFenetreFiltres(liste, criteres) {
  const c = L.criteresComplets(liste, criteres);
  if (liste !== 'affaires') c.villes = [...new Set((c.villes || []).map(L.cleVille))]; // les cases Ville portent la clé normalisée (une ancienne valeur « Manosque » coche la case « manosque »)
  return fenetreFiltres({ controles: controles(liste), criteres: c, effacer: () => ({ ...L.criteresComplets(liste, { recherche: c.recherche }) }) });
}

/**
 * Bouton « Filtres » commun à toutes les listes et à l'historique des fiches : icône entonnoir, texte « Filtres », pastille de compte
 * quand des filtres sont posés. `majCompte(n)` met la pastille à jour ; `petit` donne la version compacte (titre d'un bloc).
 */
export function boutonFiltres({ auClic, petit = false }) {
  const element = h('button', { type: 'button', class: `bouton bouton-secondaire${petit ? ' bouton-petit' : ''}`, 'data-action': 'filtres', onclick: auClic });
  function majCompte(n = 0) {
    remplir(element, icone('funnel', { taille: 16 }), 'Filtres', n ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
  }
  majCompte(0);
  return { element, majCompte };
}

/**
 * Barre de filtres d'une liste.
 * options : { liste, lireCriteres(), ecrireCriteres(c), contexte() (pour les libellés des pastilles), vues (élément : boutons de vue, après les filtres enregistrés) }
 * Renvoie { element, rafraichir() }.
 */
export function barreFiltres({ liste, lireCriteres, ecrireCriteres, contexte = () => ({}), placeholder = 'Rechercher', vues = null }) {
  const { champ: champRecherche, element: boiteRecherche } = champDeRecherche({ placeholder, valeur: lireCriteres().recherche || '',
    surSaisie: (v) => ecrireCriteres({ ...L.criteresComplets(liste, lireCriteres()), recherche: v }) });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  const boutonFiltres_ = boutonFiltres({ auClic: async () => {
    const r = await ouvrirFenetreFiltres(liste, lireCriteres());
    if (r) ecrireCriteres(r);
  } });
  const boutonF = boutonFiltres_.element;
  const boutonEnregistres = h('button', { type: 'button', class: 'bouton bouton-secondaire', 'data-action': 'filtres-enregistres', 'aria-label': 'Filtres enregistrés',
    onclick: (e) => {
      const saved = D.etat.filtres.filter((f) => (f.liste || 'affaires') === liste);
      ouvrirMenu(e.currentTarget, [
        ...saved.map((f) => ({ libelle: f.nom, icone: 'bookmark', action: () => ecrireCriteres(L.criteresComplets(liste, f.criteres)) })),
        { libelle: 'Enregistrer ce filtre…', icone: 'bookmark-plus', desactive: !L.criteresActifs(liste, lireCriteres()), action: enregistrer },
      ]);
    } }, icone('bookmark', { taille: 16 }));
  async function enregistrer() {
    const nom = await demanderTexte('Enregistrer ce filtre', { libelle: 'Nom du filtre' });
    if (!nom) return;
    const id = `${L.normaliser(nom).replace(/[^a-z0-9]+/g, '_')}_${L.idAleatoire().slice(0, 4)}`;
    await D.enregistrerFiltres([...D.etat.filtres, { id, nom, liste, criteres: L.criteresComplets(liste, lireCriteres()), ordre: D.etat.filtres.length + 1 }]);
    toast('Filtre enregistré');
  }
  function rafraichir() {
    const c = lireCriteres();
    if (champRecherche.value !== (c.recherche || '') && document.activeElement !== champRecherche) champRecherche.value = c.recherche || '';
    const actifs = L.pastillesFiltres(liste, c, { ...contexte(), villes: liste === 'affaires' ? [] : L.regrouperVilles(liste === 'organisations' ? D.etat.organisations.map((o) => o.ville) : D.etat.personnes.map((p) => p.ville)) }).filter((p) => p.cle !== 'recherche');
    boutonFiltres_.majCompte(actifs.length);
    remplir(zonePastilles,
      actifs.map((p) => h('span', { class: 'pastille-filtre' }, p.libelle,
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => ecrireCriteres(L.retirerCritere(liste, c, p.cle, p.valeur)) }, icone('x', { taille: 12 })))),
      actifs.length > 1 || (actifs.length && c.recherche) ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => ecrireCriteres(L.criteresComplets(liste, {})) }, 'Tout effacer') : null);
  }
  const element = h('div', { class: 'barre-filtres' },
    h('div', { class: 'barre-filtres-ligne' }, boiteRecherche, boutonF, boutonEnregistres, vues),
    zonePastilles);
  rafraichir();
  return { element, rafraichir };
}

