// Module « Échéances » : ce que chaque action lit ou fait dans la transaction ouverte. Le SQL est constant : les valeurs passent en paramètres $n.
// Aucune règle métier ici : la base (migration 211) calcule les états et refuse ; ce fichier appelle ses fonctions et range la réponse.
import { correspondSaisie, normaliserNom } from '../../partage/recherche-texte.js';
import { refus } from './echeances-erreurs.js';

export const MAX_FICHES = 2000;
const MAX_CIBLES = 100;
const MAX_FOURNISSEURS = 2000; // l'écran filtre lui-même les fournisseurs : une liste coupée en cacherait et ferait créer des doublons

const une = async (cx, sql, valeurs = []) => (await cx.interroger(sql, valeurs)).rows[0] ?? null;
const toutes = async (cx, sql, valeurs = []) => (await cx.interroger(sql, valeurs)).rows;
const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);
/** Appelle une fonction du module et rend son objet ({ id } ou { inchange }). Le nom de la fonction est toujours écrit dans ce fichier. */
const appeler = async (cx, sql, valeurs) => (await une(cx, sql, valeurs)).r ?? {};

export const SQL_INSTALLE = 'select to_regprocedure(\'public.echeances_socle()\') is not null as installe';
export const SQL_LISTES_MANQUENT = 'select public.echeances_listes_manquent() as manquent';
export const SQL_POSER_LISTES = 'select public.echeances_poser_listes_de_depart() as r';

// ———————————————————— les lectures

const SQL_ETAT = 'select e.id, e.document_id, e.document_nom, e.duree_mois, e.famille_id, e.famille_nom, e.cible_sorte, e.cible_id, e.cible_nom, e.date_fin::text as date_fin,'
  + ' e.sans_fin, e.rappel_jours, e.etat, e.jours, e.a_traiter, e.nb_fichiers, e.test, e.note, e.en_cours from public.v_echeances_etats e';

export function ficheRendue(l) {
  return {
    id: l.id, document: { id: l.document_id, nom: l.document_nom, duree_mois: l.duree_mois ?? null }, famille: { id: l.famille_id, nom: l.famille_nom },
    concerne: { sorte: l.cible_sorte, id: l.cible_id ?? null, nom: l.cible_nom ?? null }, date_fin: l.date_fin ?? null, sans_fin: l.sans_fin === true,
    rappel_jours: l.rappel_jours, etat: l.etat, jours: l.jours ?? null, a_traiter: l.a_traiter === true, nb_fichiers: l.nb_fichiers, test: l.test === true,
  };
}

async function aucuneFiche(cx) {
  return (await une(cx, 'select not exists (select 1 from public.echeances_fiches) as aucune')).aucune === true;
}

export async function lireListe(cx, { retirees }) {
  const lignes = await toutes(cx, `${SQL_ETAT} where e.en_cours or ($1::boolean and e.etat = 'retiree') order by e.date_fin nulls last, e.ordre limit $2::int`, [retirees, MAX_FICHES + 1]);
  const manquants = await toutes(cx, 'select m.sorte, m.document_id, m.document_nom, m.famille_id, m.famille_nom, m.personne_id, m.personne_nom from public.v_echeances_manquants m'
    + ' order by m.famille_ordre, m.document_ordre, m.personne_nom, m.personne_id limit $1::int', [MAX_FICHES]);
  return {
    aucune_fiche: await aucuneFiche(cx),
    fiches: lignes.slice(0, MAX_FICHES).map(ficheRendue),
    manquants: manquants.map((m) => ({ document: { id: m.document_id, nom: m.document_nom }, famille: { id: m.famille_id, nom: m.famille_nom }, concerne: { sorte: m.sorte, id: m.personne_id ?? null, nom: m.personne_nom ?? null } })),
    tronque: lignes.length > MAX_FICHES,
  };
}

export async function lireFiche(cx, { fiche_id }) {
  const l = await une(cx, `${SQL_ETAT} where e.id = $1::uuid`, [fiche_id]);
  if (!l) throw refus('fiche_introuvable');
  const fichiers = await toutes(cx, 'select f.id, f.nom, f.cree_le, (f.retire_le is not null) as retire from public.echeances_fichiers f where f.fiche_id = $1::uuid order by f.ordre', [fiche_id]);
  // Les fiches précédentes du même document pour la même cible ; « remplacée le » = la date de la suivante.
  const historique = await toutes(cx,
    'with moi as (select f.document_id, f.personne_id, f.objet_id, f.fournisseur_id from public.echeances_fiches f where f.id = $1::uuid),'
    + ' suite as (select f.id, f.date_fin, f.cree_le, lead(f.cree_le) over (order by f.ordre) as remplace_le, f.ordre from public.echeances_fiches f, moi m'
    + '   where f.document_id = m.document_id and f.personne_id is not distinct from m.personne_id and f.objet_id is not distinct from m.objet_id'
    + '     and f.fournisseur_id is not distinct from m.fournisseur_id and f.retire_le is null)'
    + ' select s.id, s.date_fin::text as date_fin, s.remplace_le, (select count(*)::int from public.echeances_fichiers x where x.fiche_id = s.id and x.retire_le is null) as nb_fichiers'
    + ' from suite s where s.remplace_le is not null and s.id <> $1::uuid order by s.ordre desc', [fiche_id]);
  return {
    ...ficheRendue(l), note: l.note ?? null,
    fichiers: fichiers.map((f) => ({ id: f.id, nom: f.nom, ajoute_le: iso(f.cree_le), retire: f.retire === true })),
    historique: historique.map((h) => ({ id: h.id, date_fin: h.date_fin ?? null, nb_fichiers: h.nb_fichiers, remplace_le: iso(h.remplace_le) })),
  };
}

export async function lireCatalogue(cx) {
  const familles = await toutes(cx, 'select f.id, f.nom, f.active, f.fournie, f.code from public.echeances_familles f order by f.ordre, f.nom, f.id');
  const documents = await toutes(cx, 'select d.id, d.famille_id, d.nom, d.sorte, d.rappel_jours, d.duree_mois, d.actif, d.fourni, d.attendu_pour_tous,'
    + ' (select count(*)::int from public.echeances_fiches x where x.document_id = d.id and x.retire_le is null) as nb_usages'
    + ' from public.echeances_documents d order by d.ordre, d.nom, d.id');
  return {
    familles: familles.map((f) => ({
      id: f.id, nom: f.nom, active: f.active === true, fournie: f.fournie === true, sans_note: f.code === 'sante',
      documents: documents.filter((d) => d.famille_id === f.id).map((d) => ({
        id: d.id, nom: d.nom, sorte: d.sorte, rappel_jours: d.rappel_jours, duree_mois: d.duree_mois ?? null, actif: d.actif === true, fourni: d.fourni === true,
        attendu_pour_tous: d.attendu_pour_tous === true, nb_usages: d.nb_usages,
      })),
    })),
  };
}

/** Recherche avant création (S10) : les cibles qui existent déjà, comparées par la règle commune des recherches. */
export async function chercherCible(cx, { sorte, texte, tous = false }, { ecran = false } = {}) {
  let lignes = [];
  if (sorte === 'salarie') {
    lignes = await toutes(cx, 'select s.personne_id as id, s.nom, s.poste as detail from public.v_echeances_salaries s order by s.nom, s.personne_id');
  } else if (sorte === 'vehicule_engin' || sorte === 'materiel_local') {
    lignes = await toutes(cx, 'select o.id, o.nom, coalesce(o.plaque, o.type) as detail from public.echeances_objets o where o.actif and (o.type in (\'vehicule\', \'engin\')) = $1::boolean order by o.nom, o.id', [sorte === 'vehicule_engin']);
  } else if (sorte === 'sous_traitant') {
    lignes = await toutes(cx, 'select f.id, f.nom, f.siren as detail, f.sous_traitant from public.fournisseurs f where f.archive_le is null order by f.nom, f.id');
  }
  // Le nom exact passe devant : la coupe ne doit jamais le cacher (sinon l'écran proposerait de le recréer).
  const exact = normaliserNom(texte);
  const exactDAbord = (liste) => [...liste].sort((a, b) => Number(normaliserNom(b.nom) === exact) - Number(normaliserNom(a.nom) === exact));
  const trouves = exactDAbord(lignes.filter((l) => correspondSaisie(texte, [l.nom, l.detail])));
  // La limite large (sauf demande « tous » de l'assistant, E5 : retrouver un fournisseur par son identifiant) et les archivés sont réservés à la voie écran. Des archivés : les seuls noms qui correspondent au texte tapé (l'écran ne propose pas de les recréer).
  const max = sorte === 'sous_traitant' && (ecran || tous) ? MAX_FOURNISSEURS : MAX_CIBLES;
  let archives = null;
  if (ecran && sorte === 'sous_traitant') {
    archives = !texte.trim() ? [] : (await toutes(cx, 'select f.nom from public.fournisseurs f where f.archive_le is not null order by f.nom, f.id'))
      .filter((l) => correspondSaisie(texte, [l.nom]));
    archives = exactDAbord(archives).slice(0, MAX_CIBLES).map((l) => l.nom);
  }
  return { ...(archives ? { archives } : {}), cibles: trouves.slice(0, max).map((l) => ({ id: l.id, nom: l.nom, detail: l.detail ?? null, ...(sorte === 'sous_traitant' ? { sous_traitant: l.sous_traitant === true } : {}) })) };
}

export async function lireObjets(cx) {
  const lignes = await toutes(cx, 'select o.id, o.nom, o.type, o.plaque, o.actif, o.prochaine_date_fin::text as date_fin, o.prochaine_document, o.a_traiter from public.v_echeances_objets o order by o.nom, o.id');
  return {
    objets: lignes.map((o) => ({
      id: o.id, nom: o.nom, type: o.type, plaque: o.plaque ?? null, actif: o.actif === true,
      prochaine: o.date_fin ? { date_fin: o.date_fin, document: o.prochaine_document } : null, a_traiter: o.a_traiter ?? [],
    })),
  };
}

export async function compteur(cx) {
  const n = (await une(cx, 'select count(*)::int as n from public.v_echeances_etats e where e.a_traiter')).n;
  return { a_traiter: n, aucune_fiche: await aucuneFiche(cx) };
}

const SQL_SALARIES = 'select s.personne_id, s.nom, s.poste, s.dossier, s.nb_attendus, s.nb_a_jour, s.manquants, s.a_renouveler from public.v_echeances_salaries s';
const salarieRendu = (s) => ({ personne_id: s.personne_id, nom: s.nom, poste: s.poste, dossier: s.dossier, nb_attendus: s.nb_attendus, nb_a_jour: s.nb_a_jour, manquants: s.manquants ?? [], a_renouveler: s.a_renouveler ?? [] });

export async function lireSalaries(cx) {
  return { salaries: (await toutes(cx, `${SQL_SALARIES} order by s.nom, s.personne_id`)).map(salarieRendu) };
}

export async function lireDossierSalarie(cx, { personne_id }) {
  const s = await une(cx, `${SQL_SALARIES} where s.personne_id = $1::uuid`, [personne_id]);
  if (!s) throw refus('personne_introuvable');
  const lignes = await toutes(cx,
    'select fa.id as famille_id, fa.nom as famille_nom, d.id as document_id, d.nom as document_nom, (d.attendu_pour_tous and d.actif and fa.active) as attendu,'
    + ' coalesce((select n.actif from public.echeances_non_concernes n where n.document_id = d.id and n.personne_id = $1::uuid order by n.ordre desc limit 1), false) as non_concerne,'
    + ' e.id as fiche_id, e.date_fin::text as date_fin, e.sans_fin, e.etat, e.jours, e.a_traiter, e.nb_fichiers'
    + ' from public.echeances_documents d join public.echeances_familles fa on fa.id = d.famille_id'
    + ' left join public.v_echeances_etats e on e.document_id = d.id and e.personne_id = $1::uuid and e.en_cours'
    + ' where d.sorte = \'salarie\' and (e.id is not null or (d.attendu_pour_tous and d.actif and fa.active))'
    + ' order by fa.ordre, d.ordre, d.nom', [personne_id]);
  const familles = [];
  for (const l of lignes) {
    let f = familles.find((x) => x.id === l.famille_id);
    if (!f) { f = { id: l.famille_id, nom: l.famille_nom, documents: [] }; familles.push(f); }
    f.documents.push({
      id: l.document_id, nom: l.document_nom, attendu: l.attendu === true, non_concerne: l.non_concerne === true,
      fiche: l.fiche_id ? { id: l.fiche_id, date_fin: l.date_fin ?? null, sans_fin: l.sans_fin === true, etat: l.etat, jours: l.jours ?? null, a_traiter: l.a_traiter === true, nb_fichiers: l.nb_fichiers } : null,
    });
  }
  return { ...salarieRendu(s), familles };
}

export async function alerteFournisseur(cx, { fournisseur_id, avec_fiches: avecFiches = false }) {
  const f = await une(cx, 'select f.sous_traitant from public.fournisseurs f where f.id = $1::uuid', [fournisseur_id]);
  if (!f) throw refus('fournisseur_introuvable');
  const lignes = await toutes(cx, 'select v.document_nom, v.date_fin::text as date_fin, e.id as fiche_id, e.jours from public.v_echeances_sous_traitants v'
    + ' join public.v_echeances_etats e on e.fournisseur_id = v.fournisseur_id and e.document_id = v.document_id and e.en_cours where v.fournisseur_id = $1::uuid order by v.date_fin, v.document_nom', [fournisseur_id]);
  // Le bloc de la fiche fournisseur : les échéances en cours de CE fournisseur seulement (rien n'est posé ni lu d'autre).
  const fiches = avecFiches ? await toutes(cx, `${SQL_ETAT} where e.en_cours and e.cible_sorte = 'sous_traitant' and e.cible_id = $1::uuid order by e.date_fin nulls last, e.ordre limit $2::int`, [fournisseur_id, MAX_FICHES]) : null;
  return { ...(fiches ? { fiches: fiches.map(ficheRendue) } : {}), sous_traitant: f.sous_traitant === true, expires: lignes.map((l) => ({ document: l.document_nom, date_fin: l.date_fin, fiche_id: l.fiche_id, jours: l.jours })) };
}

export async function lireReglages(cx) {
  const r = await une(cx, 'select r.courriel_actif, r.courriel_adresses from public.echeances_reglages r order by r.ordre desc limit 1');
  const e = await une(cx, 'select max(x.envoye_le) as dernier from public.echeances_envois x');
  return { courriel_actif: r?.courriel_actif === true, adresses: r?.courriel_adresses ?? [], dernier_envoi_le: iso(e?.dernier) };
}

/** S8 bis : les lignes des tables, jamais le contenu des fichiers, jamais les traces d'ouverture. */
export const TABLES_EXPORTEES = Object.freeze(['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets', 'echeances_non_concernes',
  'echeances_dossiers', 'echeances_reglages', 'echeances_envois', 'echeances_changements']);
export async function exporter(cx) {
  const sortie = {};
  for (const t of TABLES_EXPORTEES) {
    sortie[t] = (await toutes(cx, `select to_jsonb(t) - 'espace_id' as ligne from public.${t} t order by t.cree_le, t.id`)).map((r) => r.ligne);
  }
  return sortie;
}

// ———————————————————— les gestes (chacun rend { resultat, recapitulatif })

const fiche = async (cx, id) => {
  const l = await une(cx, `${SQL_ETAT} where e.id = $1::uuid`, [id]);
  if (!l) return null;
  const f = ficheRendue(l);
  return { document: f.document.nom, concerne: f.concerne.nom, date_fin: f.date_fin, sans_fin: f.sans_fin, rappel_jours: f.rappel_jours, etat: f.etat, note: l.note ?? null };
};
const nomDe = async (cx, sql, id) => (id ? (await une(cx, sql, [id]))?.nom ?? null : null);
const SQL_NOM_DOCUMENT = 'select d.nom from public.echeances_documents d where d.id = $1::uuid';
const SQL_NOM_FAMILLE = 'select f.nom from public.echeances_familles f where f.id = $1::uuid';
const SQL_NOM_CIBLE = 'select coalesce((select p.nom from public.crmsql_personnes p where p.id = $1::uuid), (select o.nom from public.echeances_objets o where o.id = $1::uuid),'
  + ' (select f.nom from public.fournisseurs f where f.id = $1::uuid)) as nom';
const FICHIER = 'select f.nom, f.fiche_id from public.echeances_fichiers f where f.id = $1::uuid';

export const GESTES = Object.freeze({
  async echeances_ajouter(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_ajouter($1::uuid, $2::uuid, $3::date, $4::boolean, $5::int, $6::text, $7::boolean) as r',
      [d.document_id, d.cible_id, d.date_fin, d.sans_fin, d.rappel_jours, d.note, d.test]);
    return { resultat, recapitulatif: await fiche(cx, resultat.id) };
  },
  async echeances_modifier(cx, d) {
    const avant = await fiche(cx, d.fiche_id);
    const resultat = await appeler(cx, 'select public.echeances_modifier($1::uuid, $2::jsonb) as r', [d.fiche_id, JSON.stringify(d.champs)]);
    return { resultat, recapitulatif: { avant, apres: await fiche(cx, d.fiche_id) } };
  },
  async echeances_renouveler(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_renouveler($1::uuid, $2::date, $3::boolean, $4::int, $5::text) as r', [d.fiche_id, d.date_fin, d.sans_fin, d.rappel_jours, d.note]);
    return { resultat, recapitulatif: { avant: await fiche(cx, d.fiche_id), apres: await fiche(cx, resultat.id) } };
  },
  async echeances_retirer(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_retirer($1::uuid) as r', [d.fiche_id]);
    return { resultat, recapitulatif: await fiche(cx, d.fiche_id) };
  },
  async echeances_remettre(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_remettre($1::uuid) as r', [d.fiche_id]);
    return { resultat, recapitulatif: await fiche(cx, d.fiche_id) };
  },
  async echeances_retirer_fichier(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_retirer_fichier($1::uuid) as r', [d.fichier_id]);
    const f = await une(cx, FICHIER, [d.fichier_id]);
    return { resultat, recapitulatif: { nom: f?.nom ?? null, echeance: await fiche(cx, f?.fiche_id) } };
  },
  async echeances_remettre_fichier(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_remettre_fichier($1::uuid) as r', [d.fichier_id]);
    const f = await une(cx, FICHIER, [d.fichier_id]);
    return { resultat, recapitulatif: { nom: f?.nom ?? null, echeance: await fiche(cx, f?.fiche_id) } };
  },
  async echeances_creer_famille(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_creer_famille($1::text) as r', [d.nom]);
    return { resultat, recapitulatif: { famille: d.nom } };
  },
  async echeances_creer_document(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_creer_document($1::uuid, $2::text, $3::text, $4::int, $5::int, $6::boolean) as r',
      [d.famille_id, d.nom, d.sorte, d.rappel_jours, d.duree_mois, d.attendu_pour_tous]);
    return { resultat, recapitulatif: { famille: await nomDe(cx, SQL_NOM_FAMILLE, d.famille_id), document: d.nom, sorte: d.sorte, rappel_jours: d.rappel_jours ?? 30, duree_mois: d.duree_mois, attendu_pour_tous: d.attendu_pour_tous } };
  },
  async echeances_regler_document(cx, d) {
    const document = await nomDe(cx, SQL_NOM_DOCUMENT, d.document_id);
    const resultat = await appeler(cx, 'select public.echeances_regler_document($1::uuid, $2::jsonb) as r', [d.document_id, JSON.stringify(d.champs)]);
    return { resultat, recapitulatif: { document, changements: d.champs } };
  },
  async echeances_activer(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_activer($1::text, $2::uuid, $3::boolean) as r', [d.genre, d.id, d.actif]);
    return { resultat, recapitulatif: { genre: d.genre, nom: await nomDe(cx, d.genre === 'famille' ? SQL_NOM_FAMILLE : SQL_NOM_DOCUMENT, d.id), actif: d.actif } };
  },
  async echeances_creer_objet(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_creer_objet($1::text, $2::text, $3::text) as r', [d.nom, d.type, d.plaque]);
    return { resultat, recapitulatif: { nom: d.nom, type: d.type, plaque: d.plaque } };
  },
  async echeances_regler_objet(cx, d) {
    const nom = await nomDe(cx, 'select o.nom from public.echeances_objets o where o.id = $1::uuid', d.objet_id);
    const resultat = await appeler(cx, 'select public.echeances_regler_objet($1::uuid, $2::jsonb) as r', [d.objet_id, JSON.stringify(d.champs)]);
    return { resultat, recapitulatif: { nom, changements: d.champs } };
  },
  async echeances_poser_non_concerne(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_poser_non_concerne($1::uuid, $2::uuid) as r', [d.document_id, d.cible_id]);
    return { resultat, recapitulatif: { document: await nomDe(cx, SQL_NOM_DOCUMENT, d.document_id), concerne: await nomDe(cx, SQL_NOM_CIBLE, d.cible_id) } };
  },
  async echeances_remettre_concerne(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_remettre_concerne($1::uuid, $2::uuid) as r', [d.document_id, d.cible_id]);
    return { resultat, recapitulatif: { document: await nomDe(cx, SQL_NOM_DOCUMENT, d.document_id), concerne: await nomDe(cx, SQL_NOM_CIBLE, d.cible_id) } };
  },
  async echeances_regler_dossier(cx, d) {
    const champs = {};
    if (d.poste !== null) champs.poste = d.poste;
    if (d.dossier !== null) champs.dossier = d.dossier;
    const resultat = await appeler(cx, 'select public.echeances_regler_dossier($1::uuid, $2::jsonb) as r', [d.personne_id, JSON.stringify(champs)]);
    return { resultat, recapitulatif: { personne: await nomDe(cx, SQL_NOM_CIBLE, d.personne_id), ...champs } };
  },
  async echeances_regler_courriel(cx, d) {
    const resultat = await appeler(cx, 'select public.echeances_regler_courriel($1::boolean, $2::text[]) as r', [d.actif, d.adresses]);
    return { resultat, recapitulatif: { actif: d.actif, adresses: d.adresses } };
  },
});

/** La ligne d'un fichier joint (le serveur a, ou aura, rangé le PDF à ce chemin). */
export async function ajouterFichier(cx, { fiche_id, chemin, nom, taille, empreinte }) {
  const resultat = await appeler(cx, 'select public.echeances_ajouter_fichier($1::uuid, $2::text, $3::text, $4::int, $5::text) as r', [fiche_id, chemin, nom, taille, empreinte]);
  return { resultat, recapitulatif: { nom, echeance: await fiche(cx, fiche_id) } };
}

/** S8 : la trace d'ouverture ; rend le chemin et le nom à lire APRÈS la validation de la transaction. */
export async function noterOuverture(cx, { fichier_id }) {
  await appeler(cx, 'select public.echeances_noter_ouverture($1::uuid) as r', [fichier_id]);
  return une(cx, 'select f.chemin, f.nom, (f.retire_le is not null) as retire from public.echeances_fichiers f where f.id = $1::uuid', [fichier_id]);
}
