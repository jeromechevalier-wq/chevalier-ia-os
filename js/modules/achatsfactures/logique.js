// Logique PURE de l'écran « Factures » du module Achats (25/11/2026, PR 8a) : formats, recherche, filtres, tri, regroupement par statut, compteurs, totaux, pastilles de carte,
// vues, archivage (textes). Aucun import, aucun réseau, aucun écran : tout est testé dans tests/achatsfactures-logique.test.js.

// ---------------------------------------------------------------- factures de test (A64, 30/11/2026)
// Mêmes mots et même règle que le filtre « Tests » des fiches du mode test (js/modules/crm/logique.js) : recopiés, car un module Achats n'importe aucun autre module
// (verrou A5) ; tests/achatsfactures-test.test.js vérifie qu'ils restent identiques.
export const estTest = (f) => f?.test === true;
export const OPTIONS_FILTRE_TESTS = Object.freeze([
  { valeur: 'inclure', libelle: 'Tout' },
  { valeur: 'exclure', libelle: 'Sans les tests' },
  { valeur: 'seulement', libelle: 'Seulement les tests' },
]);
export const testsCorrespond = (mode, f) => (mode === 'exclure' ? !estTest(f) : mode === 'seulement' ? estTest(f) : true);
export const libelleFiltreTests = (mode) => OPTIONS_FILTRE_TESTS.find((o) => o.valeur === mode)?.libelle ?? '';
// Recopiée de la logique de l'appli d'origine (liste-factures, factures, archivage, types) : les règles et les messages ne changent pas.

// ---------------------------------------------------------------- formats

/** Minuscules, sans accents ni ligatures courantes : « Électro » et « electro » se valent. */
export const normaliser = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').toLowerCase().trim();

export const estAvoir = (f) => f?.type_document === 'avoir';

/** Les montants de la base sont toujours positifs : le signe vient du seul type du document (un avoir se déduit). Jamais inversé deux fois. */
export const montantSigne = (n, f) => (n === null || n === undefined ? null : estAvoir(f) ? -Math.abs(n) : n);

export const euros = (n) => (n === null || n === undefined ? '—' : n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
/**
 * Règle du 02/12/2026 (« – » suivi d'un ⓘ, docs/consignes-ui.md) : le texte de la bulle des cases sans valeur des écrans Factures. Les fonctions de format (euros, dateFr,
 * dateHeureFr, champOuTiret) rendent toujours « — » quand la valeur manque ; c'est l'écran qui montre « – ⓘ » à la place (achatscommun/donnee-manquante.js).
 */
export const BULLES_FACTURE = Object.freeze({
  nonLu: 'Non lu sur la facture.',
  recue: 'Date de réception inconnue : elle n’est pas enregistrée.',
  delai: 'Aucune facture validée ce mois : pas de délai à calculer.',
});

// ---------------------------------------------------------------- facture venue du Courrier : « Lecture en cours » ou « Pas lue » (décision du propriétaire, 07/12/2026)
// Une pièce triée « Facture » dans Courrier est d'abord rangée VIDE (scan `courriel:courrier`, extraction_erreur « lecture non branchée »), puis lue par l'IA côté serveur (quelques minutes ;
// la routine passe toutes les 2 minutes). Le même chemin sert à « + Facture » par notre moteur. Tant que la lecture n'a rien rendu, la vue `factures` montre ce scan d'origine : c'est lui qui porte la marque ci-dessous. Dès que la
// lecture écrit son scan `lecture:courrier` (lu ou en erreur), il devient le scan affiché et la marque disparaît : l'écran n'a RIEN à lire de plus et rien ne change pour une facture
// lue ou ajoutée par un autre chemin. « En cours » ne dure jamais pour toujours : après DELAI_LECTURE_DIFFEREE_MS, ou si la facture est déjà décidée ou archivée (le serveur ne lit plus
// une facture décidée), l'écran dit « Pas lue ».
export const MARQUE_LECTURE_DIFFEREE = 'lecture non branchée';
/** 8 h : le serveur essaie au plus 3 fois (attentes de 8 minutes, 1 heure puis 6 heures), puis écrit un scan en erreur. NON MESURÉ avec le vrai service. */
export const DELAI_LECTURE_DIFFEREE_MS = 8 * 60 * 60 * 1000;
/** Passé 15 minutes, on ne promet plus « une à deux minutes » : l'essai suivant peut attendre des heures. */
export const DELAI_LECTURE_RETARDEE_MS = 15 * 60 * 1000;
export const TEXTES_LECTURE_DIFFEREE = Object.freeze({
  enCours: 'Lecture en cours',
  pasLue: 'Pas lue',
  bulleEnCours: 'Lecture en cours : le contenu de cette facture arrive en une à deux minutes (un peu plus si beaucoup de factures arrivent ensemble).',
  bulleRetardee: 'Lecture en cours, mais retardée : la lecture sera retentée toute seule dans les prochaines heures.',
  phraseRetardee: 'Lecture en cours, mais retardée : la lecture sera retentée toute seule dans les prochaines heures. Tu peux aussi regarder le PDF.',
  bullePasLue: 'Pas lue : la lecture automatique de cette facture n’a pas abouti. Regarde le PDF et complète-la à la main.',
  bullePasLueDecidee: 'Pas lue : cette facture a été décidée avant d’être lue, elle ne sera plus lue. Le PDF reste consultable.',
  phraseEnCours: 'Lecture en cours : les informations de cette facture arrivent dans une à deux minutes.',
  phrasePasLue: 'Cette facture n’a pas été lue : la lecture automatique n’a pas abouti. Regarde le PDF et complète-la à la main.',
  enAttente: 'En attente',
});
/** La limite du jour des lectures par l'IA est atteinte (11/12/2026) : pourquoi la facture attend. */
export const texteLimiteDuJour = (limite) => `En attente : la limite du jour est atteinte (${limite} factures lues par l’IA). Sa lecture reprend toute seule demain.`;
export const texteBandeauLimite = (limite, nombre) => `Limite du jour atteinte (${limite} factures lues par l’IA) : ${nombre > 1 ? `${nombre} factures attendent, leur lecture reprend` : '1 facture attend, sa lecture reprend'} toute seule demain.`;

const attendSaLecture = (f) => f?.extraction_erreur === MARQUE_LECTURE_DIFFEREE && f.statut === 'a_valider' && !f.archivee_le;

/**
 * Dit pourquoi des factures attendent : demande au serveur (`actions.etatLecture`) SEULEMENT s'il y en a, et pose `lecture_attente` sur elles ({ limite } si la limite du jour est atteinte,
 * { limite: null } si elles sont simplement dans la file). Serveur ancien, panne ou autre base : les factures restent telles quelles. Rend { liste, limite: { limite, nombre } | null }.
 */
export async function marquerAttenteLecture(liste, actions) {
  const rien = { liste, limite: null };
  if (!liste.some(attendSaLecture)) return rien;
  let etat = null;
  try { etat = await (typeof actions === 'function' ? actions() : actions)?.etatLecture?.(); } catch { return rien; }
  if (!Array.isArray(etat?.en_attente)) return rien;
  const attendues = new Set(etat.en_attente);
  const limite = etat.limite_atteinte === true ? etat.limite : null;
  let nombre = 0;
  const marquees = liste.map((f) => {
    if (!attendSaLecture(f) || !attendues.has(f.id)) return f;
    nombre += 1;
    return { ...f, lecture_attente: { limite } };
  });
  return { liste: marquees, limite: limite !== null && nombre ? { limite, nombre } : null };
}

/**
 * L'état de lecture d'une facture venue du Courrier : null (pas concernée : lue, ou arrivée par un autre chemin), sinon { etat: 'en_cours' | 'pas_lue', libelle, bulle, phrase }.
 * Seule la marque du scan d'origine dit « venue du Courrier et pas encore lue » ; sans date d'arrivée on ne peut pas borner l'attente : « Pas lue », jamais « en cours » sans fin.
 */
export function lecturePasFinie(f, maintenant = Date.now()) {
  if (!f || f.extraction_erreur !== MARQUE_LECTURE_DIFFEREE) return null;
  const T = TEXTES_LECTURE_DIFFEREE;
  const decidee = f.statut !== 'a_valider' || !!f.archivee_le;
  const attente = decidee ? null : f.lecture_attente;
  if (attente && attente.limite !== null) { const t = texteLimiteDuJour(attente.limite); return { etat: 'en_attente', libelle: T.enAttente, bulle: t, phrase: t }; }
  const arrivee = Date.parse(f.created_at ?? '');
  // Le serveur dit qu'elle est encore dans la file : jamais « Pas lue », même arrivée depuis longtemps (gros import).
  const enCours = !decidee && (!!attente || (Number.isFinite(arrivee) && maintenant - arrivee < DELAI_LECTURE_DIFFEREE_MS));
  if (enCours && !(maintenant - arrivee < DELAI_LECTURE_RETARDEE_MS)) return { etat: 'en_cours', libelle: T.enCours, bulle: T.bulleRetardee, phrase: T.phraseRetardee };
  return enCours
    ? { etat: 'en_cours', libelle: T.enCours, bulle: T.bulleEnCours, phrase: T.phraseEnCours }
    : { etat: 'pas_lue', libelle: T.pasLue, bulle: decidee ? T.bullePasLueDecidee : T.bullePasLue, phrase: T.phrasePasLue };
}

// ---------------------------------------------------------------- document qui n'est pas une facture (14/12/2026, A13)

/** Textes du cas « ce document ne semble pas être une facture » : une seule ligne grise, jamais une alerte rouge ou orange. L'humain a le dernier mot (accepter, refuser, archiver restent possibles). */
export const TEXTES_NON_FACTURE = Object.freeze({
  libelle: 'Document',
  phrase: 'Ce document ne semble pas être une facture (relevé, devis, bon de livraison…)',
  bulle: 'La lecture n’a trouvé ni numéro, ni montant, ni fournisseur sur ce document : ce peut être un relevé, un devis, un bon de livraison seul, un document administratif ou une publicité. Les contrôles d’une facture ne sont pas faits. Le document reste ici : refuse-le s’il n’est pas à traiter, ou complète les informations s’il s’agit bien d’une facture.',
});

const rempli = (v) => (typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined);

/**
 * « Ce document n'est clairement pas une facture » : la lecture est finie et sans erreur, et elle n'a trouvé NI numéro, NI montant (HT, TVA, TTC), NI fournisseur (nom, SIRET, SIREN, n° de TVA de l'UE) ;
 * aucune ligne n'est lue. Dans le doute, c'est une facture : au moindre indice (un avoir, une ligne, un chiffre corrigé à la main, des lignes illisibles) la réponse est non.
 * `lignes` : les lignes lues quand l'appelant les a (null = lecture des lignes en échec = doute) ; undefined = l'appelant ne les a pas (carte du Kanban), seul `lignes_etat` joue.
 * Fonction pure, la seule définition : l'écran Examiner, la liste, la carte et l'assistant (`lire_facture_achat`) passent par `controlerFacture` ou par cette fonction.
 */
export function documentNonFacture(f, lignes) {
  if (!f || typeof f.extraction !== 'object' || f.extraction === null || f.extraction_erreur) return false;
  if (f.type_document === 'avoir') return false;
  if (f.lignes_etat === 'lues' || f.lignes_etat === 'somme_ecart') return false;
  if (lignes === null || (Array.isArray(lignes) && lignes.length > 0)) return false;
  const x = f.extraction;
  const fx = x.fournisseur && typeof x.fournisseur === 'object' ? x.fournisseur : { nom: x.fournisseur };
  const indices = [f.numero, x.numero, f.montant_ht, f.montant_tva, f.montant_ttc, x.montant_ht, x.montant_tva, x.montant_ttc, x.total_ht, x.total_tva, x.total_ttc,
    f.fournisseur, f.fournisseur_siren, fx.nom, fx.siret, fx.siren, fx.tva_ue];
  return !indices.some(rempli);
}

/** Euros d'une facture ou d'un avoir : un avoir s'affiche en négatif (−100,00 €). */
export const eurosFacture = (n, f) => euros(montantSigne(n, f));

const FUSEAU = 'Europe/Paris';

/** Date sans heure (AAAA-MM-JJ) écrite telle quelle, jamais convertie en fuseau (sinon décalage d'un jour). Un horodatage complet est converti en date de Paris. */
export const dateFr = (valeur) => {
  if (!valeur) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return new Date(valeur).toLocaleDateString('fr-FR', { timeZone: FUSEAU });
};

/** Horodatage (stocké en UTC) affiché en heure de Paris : « 22/11/2026 à 14:32 ». */
export const dateHeureFr = (iso) => {
  if (!iso) return '—';
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}`;
};

/** Date du jour au format AAAA-MM-JJ, en heure de Paris (nom des fichiers exportés). */
export const dateJourFichier = (quand = new Date()) => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: FUSEAU, day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(quand).reduce((a, x) => { a[x.type] = x.value; return a; }, {});
  return `${p.year}-${p.month}-${p.day}`;
};

// ---------------------------------------------------------------- statuts et noms

export const STATUTS = Object.freeze([
  { id: 'a_valider', titre: 'À valider', couleur: 'var(--attention)' },
  { id: 'acceptee', titre: 'Acceptées', couleur: 'var(--succes)' },
  { id: 'refusee', titre: 'Refusées', couleur: 'var(--retard)' },
]);
export const LIBELLE_STATUT = Object.freeze({ a_valider: 'À valider', acceptee: 'Acceptée', refusee: 'Refusée' });

export const SANS_FOURNISSEUR = 'Fournisseur inconnu';
export const SANS_CHANTIER = 'Chantier non affecté';

export const nomFournisseur = (f) => f.fournisseur?.trim() || SANS_FOURNISSEUR;
/**
 * Ce que les écrans AFFICHENT d'une facture : le nom court de sa fiche fournisseur, sinon le nom de la fiche, sinon le nom lu (`fiche_fournisseur` et `nom_court_fournisseur` sont posés par
 * `rattacher`). `nomFournisseur` reste le texte lu sur la facture (document, clés, contrôles, regroupements internes).
 */
export const nomFournisseurAffiche = (f) => f.nom_court_fournisseur?.trim() || f.fiche_fournisseur?.nom?.trim() || nomFournisseur(f);
/** L'infobulle des cellules : le nom lu sur la facture, seulement quand un autre nom est affiché. */
export const titreNomFournisseur = (f) => (f.fournisseur?.trim() && nomFournisseurAffiche(f) !== nomFournisseur(f) ? nomFournisseur(f) : null);
const sansEspaces = (t) => normaliser(t).replace(/\s+/g, ' ').trim();
/** Le nom lu sur la facture quand il DIFFÈRE du nom de sa fiche (casse, accents et espaces ignorés), sinon null : cadre « La facture ». */
export const nomLuDifferent = (f) => (f.fiche_fournisseur?.nom && f.fournisseur?.trim() && sansEspaces(f.fournisseur) !== sansEspaces(f.fiche_fournisseur.nom) ? f.fournisseur.trim() : null);
/** Nom du fournisseur dans le filtre « Fournisseur » (A38, 29/11/2026) : celui de sa FICHE (deux orthographes d'un même fournisseur = une seule ligne), le même que dans la liste ; sans fiche, le nom lu. */
export const nomFiltreFournisseur = (f) => nomFournisseurAffiche(f);
/** Le nom cité par les confirmations d'archivage : celui qui est affiché, ou '' quand il n'y en a aucun. */
export const nomAConfirmer = (f) => (nomFournisseurAffiche(f) === SANS_FOURNISSEUR ? '' : nomFournisseurAffiche(f));
export const nomChantier = (f) => f.chantiers?.nom?.trim() || SANS_CHANTIER;

// ---------------------------------------------------------------- montants (en centimes : jamais d'addition de nombres à virgule)

/** Euros → centimes entiers (null ou valeur non finie = 0). */
export const enCentimes = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 100) : 0);

/** Montant TTC en centimes AVEC son signe : les montants de la base sont toujours positifs, un avoir se déduit (le signe vient du seul type du document). */
export const centimesSignes = (f) => (f.type_document === 'avoir' ? -Math.abs(enCentimes(f.montant_ttc)) : enCentimes(f.montant_ttc));

/** Totaux d'une colonne ou d'une liste : les avoirs sont SOUSTRAITS. */
export function totaux(factures) {
  return { nombre: factures.length, centimes: factures.reduce((s, f) => s + centimesSignes(f), 0) };
}
/** Centimes → « 1 541,40 € » (même format que `euros`). */
export const eurosDeCentimes = (c) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * A64 (règle de la PR 541 pour les têtes de colonnes) : les factures de test ne comptent pas dans la 1re ligne ; elles ont leur propre 2e ligne, seulement s'il y en a.
 * Renvoie { principal: totaux sans les tests, tests: totaux des tests ou null }.
 */
export function totauxAvecTests(factures) {
  const tests = factures.filter(estTest);
  return { principal: totaux(factures.filter((f) => !estTest(f))), tests: tests.length ? totaux(tests) : null };
}
/** 2e ligne d'une tête de colonne : { nombre: « 2 factures », montant: « 100,00 € » ou null à 0 € } ; l'écran met l'étiquette [TEST] entre les deux. */
export function texteTeteTests(t) {
  return { nombre: `${t.nombre} facture${t.nombre > 1 ? 's' : ''}`, montant: t.centimes ? eurosDeCentimes(t.centimes) : null };
}

/** Sous le nom d'une colonne : « 3 factures · 1 541,40 € » (le montant est omis à 0 €). */
export function texteTete(t) {
  const nb = `${t.nombre} facture${t.nombre > 1 ? 's' : ''}`;
  return t.centimes ? `${nb} · ${eurosDeCentimes(t.centimes)}` : nb;
}

// ---------------------------------------------------------------- filtres

// Vue table (A39, règles validées le 29/11/2026) : chaque colonne se filtre selon son type, dans la fenêtre « Filtres », un groupe par colonne, dans l'ordre des colonnes :
// Fournisseur et Chantier (valeurs), N° (contient), Date (du … au …), Montant TTC (de … à …), Statut (valeurs), Décidée le (du … au …), Contrôles (Tous / Oui / Non).
// Les mêmes critères servent au Kanban et à la Liste.
export const CRITERES_VIDES = Object.freeze({
  recherche: '', fournisseurs: [], chantiers: [], du: '', au: '',
  numero: '', montantDe: '', montantA: '', statuts: [], decideeDu: '', decideeAu: '', controles: '',
  tests: '', // A64 : filtre « Tests » (vide ou « inclure » = Tout ; « exclure » = Sans les tests ; « seulement » = Seulement les tests)
});
/** A64 : le filtre « Tests » est-il posé ? (« Tout » ne compte pas.) */
export const filtreTestsPose = (c) => c?.tests === 'exclure' || c?.tests === 'seulement';
/** Le groupe « Tests » : la vue des tests est lue ET il y a une facture de test, ou un choix est déjà posé (il doit rester retirable). */
export const proposerFiltreTests = (testsLus, factures, c) => testsLus && (filtreTestsPose(c) || (factures || []).some((f) => f.test === true));

const plein = (v) => typeof v === 'string' && v.trim() !== '';

/** Nombre de filtres actifs de la fenêtre « Filtres » (la recherche a son propre champ, elle ne compte pas). Un critère absent (ancienne forme) compte pour rien. */
export const nombreFiltres = (c) => (c.fournisseurs?.length ?? 0) + (c.chantiers?.length ?? 0) + (c.statuts?.length ?? 0)
  + [c.du, c.au, c.numero, c.decideeDu, c.decideeAu, c.controles].filter(plein).length
  + [c.montantDe, c.montantA].filter((v) => centimesSaisis(v) !== null).length
  + (filtreTestsPose(c) ? 1 : 0);
export const criteresActifs = (c) => nombreFiltres(c) > 0 || normaliser(c.recherche) !== '';

/** Montant saisi dans le filtre (« 100 », « 100,50 », « 1 000 ») → centimes, ou null s'il ne se lit pas. */
export function centimesSaisis(texte) {
  if (!plein(texte)) return null;
  const n = Number(String(texte).replace(/[\s  ]/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Jour (AAAA-MM-JJ) d'un horodatage, en heure de Paris : sert au filtre « Décidée le ». */
export const jourParis = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : dateJourFichier(d);
};

/** Vrai quand la facture a au moins un point à vérifier d'après sa pastille des contrôles (rouge ou orange). « Non » garde donc aussi les pastilles grises
 * (contrôles non faits ou indisponibles) : son texte dit « aucun point signalé », jamais « rien à vérifier » (relecture Fable du 29/11/2026). */
export const aUnPointAVerifier = (p) => p?.niveau === 'danger';

/** Recherche : chaque mot saisi doit se trouver dans le fournisseur, le numéro ou le chantier (sans casse ni accents, sans exiger l'ordre). */
export function correspondRecherche(f, recherche) {
  const mots = normaliser(recherche).split(/\s+/).filter(Boolean);
  if (!mots.length) return true;
  const texte = normaliser(`${f.fournisseur ?? ''} ${f.fiche_fournisseur?.nom ?? ''} ${f.nom_court_fournisseur ?? ''} ${f.numero ?? ''} ${f.chantiers?.nom ?? ''}`);
  return mots.every((m) => texte.includes(m));
}

/** `contexte.pastilles` : pastille des contrôles de chaque facture (filtre « Contrôles ») ; sans elle, aucune facture n'a de point à vérifier. */
export function filtrer(factures, c, contexte = {}) {
  const de = centimesSaisis(c.montantDe);
  const a = centimesSaisis(c.montantA);
  return factures.filter((f) => {
    if (!correspondRecherche(f, c.recherche)) return false;
    if (c.fournisseurs?.length && !c.fournisseurs.includes(nomFiltreFournisseur(f))) return false;
    if (plein(c.numero) && !normaliser(f.numero ?? '').includes(normaliser(c.numero))) return false;
    if (c.du || c.au) {
      const d = f.date_facture; // AAAA-MM-JJ : la comparaison de textes suffit. Une facture sans date ne passe pas une période.
      if (!d || (c.du && d < c.du) || (c.au && d > c.au)) return false;
    }
    if (c.chantiers?.length && !c.chantiers.includes(nomChantier(f))) return false;
    if (de !== null || a !== null) {
      if (f.montant_ttc === null || f.montant_ttc === undefined) return false; // sans montant, la facture ne passe pas un filtre de montant
      const m = centimesSignes(f); // un avoir compte en négatif, comme dans la colonne
      if ((de !== null && m < de) || (a !== null && m > a)) return false;
    }
    if (c.statuts?.length && !c.statuts.includes(f.statut)) return false;
    if (plein(c.decideeDu) || plein(c.decideeAu)) {
      const j = jourParis(f.date_decision);
      if (!j || (plein(c.decideeDu) && j < c.decideeDu) || (plein(c.decideeAu) && j > c.decideeAu)) return false;
    }
    if (c.controles === 'oui' || c.controles === 'non') {
      const point = aUnPointAVerifier(contexte.pastilles?.[f.id]);
      if (point !== (c.controles === 'oui')) return false;
    }
    if (filtreTestsPose(c) && !testsCorrespond(c.tests, f)) return false;
    return true;
  });
}

/** Colonne du tableau → vrai quand un filtre est posé sur elle (l'entonnoir de l'en-tête est alors en couleur). */
export function colonneFiltree(c, colonne) {
  switch (colonne) {
    case 'fournisseur': return (c.fournisseurs?.length ?? 0) > 0;
    case 'numero': return plein(c.numero);
    case 'date': return plein(c.du) || plein(c.au);
    case 'chantier': return (c.chantiers?.length ?? 0) > 0;
    case 'montant': return centimesSaisis(c.montantDe) !== null || centimesSaisis(c.montantA) !== null;
    case 'statut': return (c.statuts?.length ?? 0) > 0;
    case 'decision': return plein(c.decideeDu) || plein(c.decideeAu);
    case 'controles': return c.controles === 'oui' || c.controles === 'non';
    default: return false;
  }
}

/** Valeurs proposées dans la fenêtre « Filtres » : celles qui existent vraiment, triées sans accents. */
export function valeursDeFiltre(factures) {
  const tri = (a, b) => normaliser(a).localeCompare(normaliser(b), 'fr');
  return {
    fournisseurs: [...new Set(factures.map(nomFiltreFournisseur))].sort(tri),
    chantiers: [...new Set(factures.map(nomChantier))].sort(tri),
  };
}

const eurosSaisis = (texte) => eurosDeCentimes(centimesSaisis(texte));

/** Pastilles des filtres actifs, sous la barre (la recherche n'en a pas : elle est visible dans son champ). Dans l'ordre des colonnes. */
export function pastillesFiltres(c, formaterDate) {
  return [
    ...(c.fournisseurs ?? []).map((v) => ({ cle: 'fournisseur', valeur: v, libelle: `Fournisseur : ${v}` })),
    ...(plein(c.numero) ? [{ cle: 'numero', valeur: c.numero, libelle: `N° contient « ${c.numero.trim()} »` }] : []),
    ...(c.du ? [{ cle: 'du', valeur: c.du, libelle: `Depuis le ${formaterDate(c.du)}` }] : []),
    ...(c.au ? [{ cle: 'au', valeur: c.au, libelle: `Jusqu’au ${formaterDate(c.au)}` }] : []),
    ...(c.chantiers ?? []).map((v) => ({ cle: 'chantier', valeur: v, libelle: `Chantier : ${v}` })),
    ...(centimesSaisis(c.montantDe) !== null ? [{ cle: 'montantDe', valeur: c.montantDe, libelle: `Montant à partir de ${eurosSaisis(c.montantDe)}` }] : []),
    ...(centimesSaisis(c.montantA) !== null ? [{ cle: 'montantA', valeur: c.montantA, libelle: `Montant jusqu’à ${eurosSaisis(c.montantA)}` }] : []),
    ...(c.statuts ?? []).map((v) => ({ cle: 'statut', valeur: v, libelle: `Statut : ${LIBELLE_STATUT[v] ?? v}` })),
    ...(plein(c.decideeDu) ? [{ cle: 'decideeDu', valeur: c.decideeDu, libelle: `Décidée depuis le ${formaterDate(c.decideeDu)}` }] : []),
    ...(plein(c.decideeAu) ? [{ cle: 'decideeAu', valeur: c.decideeAu, libelle: `Décidée jusqu’au ${formaterDate(c.decideeAu)}` }] : []),
    ...(c.controles === 'oui' ? [{ cle: 'controles', valeur: 'oui', libelle: 'Contrôles : un point à vérifier' }] : []),
    ...(c.controles === 'non' ? [{ cle: 'controles', valeur: 'non', libelle: 'Contrôles : aucun point signalé' }] : []),
    ...(filtreTestsPose(c) ? [{ cle: 'tests', valeur: c.tests, libelle: `Tests : ${libelleFiltreTests(c.tests)}` }] : []),
  ];
}
export function retirerCritere(c, p) {
  switch (p.cle) {
    case 'fournisseur': return { ...c, fournisseurs: c.fournisseurs.filter((v) => v !== p.valeur) };
    case 'chantier': return { ...c, chantiers: c.chantiers.filter((v) => v !== p.valeur) };
    case 'statut': return { ...c, statuts: (c.statuts ?? []).filter((v) => v !== p.valeur) };
    case 'du': case 'au': case 'numero': case 'montantDe': case 'montantA': case 'decideeDu': case 'decideeAu': case 'controles': case 'tests': return { ...c, [p.cle]: '' };
    default: return c;
  }
}

// ---------------------------------------------------------------- tri (un seul, partagé entre Kanban et Liste)

/** `sens` : sens pris quand on choisit le critère (Montant et dates : le plus grand / le plus récent d'abord). `menu: false` : critère de colonne seulement. */
export const CRITERES_TRI = Object.freeze([
  { id: 'date', libelle: 'Date de la facture', sens: 'desc' },
  { id: 'fournisseur', libelle: 'Fournisseur', sens: 'asc' },
  { id: 'montant', libelle: 'Montant', sens: 'desc' },
  { id: 'numero', libelle: 'Numéro', sens: 'asc' },
  { id: 'chantier', libelle: 'Chantier', sens: 'asc', menu: false },
  { id: 'statut', libelle: 'Statut', sens: 'asc', menu: false },
  { id: 'decision', libelle: 'Décidée le', sens: 'desc', menu: false },
  { id: 'controles', libelle: 'Contrôles', sens: 'asc', menu: false },
]);
export const TRI_DEFAUT = Object.freeze({ critere: 'date', sens: 'desc' });
const ORDRE_STATUT = { a_valider: 0, acceptee: 1, refusee: 2 };

/** Rang de la pastille des contrôles pour le tri (croissant = les anomalies d'abord) : anomalie, à vérifier, rien de spécial, tout va bien. */
const rangControles = (p) => (!p ? null : p.niveau === 'danger' ? (p.rouge ? 0 : 1) : p.niveau === 'ok' ? 3 : 2);

/** Valeur de tri d'un critère : texte (sans accents), nombre ou null (valeur absente, toujours rangée en dernier quel que soit le sens). */
function cleDeTri(f, critere, contexte) {
  switch (critere) {
    case 'fournisseur': return nomFournisseurAffiche(f) === SANS_FOURNISSEUR ? null : normaliser(nomFournisseurAffiche(f));
    case 'numero': return f.numero?.trim() ? normaliser(f.numero) : null;
    case 'chantier': return f.chantiers?.nom?.trim() ? normaliser(f.chantiers.nom) : null;
    case 'date': return f.date_facture;
    case 'decision': return f.date_decision;
    case 'montant': return f.montant_ttc === null || f.montant_ttc === undefined ? null : centimesSignes(f);
    case 'statut': return ORDRE_STATUT[f.statut];
    case 'controles': return rangControles(contexte.pastilles?.[f.id]);
    default: return null;
  }
}

/** Tri stable : à clé égale, l'ordre d'arrivée est gardé. Ne modifie pas la liste reçue. `contexte.pastilles` : pour trier la colonne « Contrôles ». */
export function trier(factures, tri, contexte = {}) {
  const signe = tri.sens === 'asc' ? 1 : -1;
  return factures
    .map((f, i) => ({ f, i, k: cleDeTri(f, tri.critere, contexte) }))
    .sort((a, b) => {
      if ((a.k === null || a.k === undefined) && (b.k === null || b.k === undefined)) return a.i - b.i;
      if (a.k === null || a.k === undefined) return 1;
      if (b.k === null || b.k === undefined) return -1;
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : String(a.k).localeCompare(String(b.k), 'fr', { numeric: true });
      return c !== 0 ? c * signe : a.i - b.i;
    })
    .map((x) => x.f);
}

/** Clic sur un en-tête de colonne : même critère = on inverse le sens ; autre critère = son sens d'origine. */
export function triApresClicColonne(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere, sens: CRITERES_TRI.find((c) => c.id === critere)?.sens ?? 'asc' };
}

/** Relit un tri mémorisé « critere:sens » ; tout ce qui est inconnu ou abîmé redonne le tri par défaut. */
export function lireTri(texte) {
  const [critere, sens] = (texte ?? '').split(':');
  if (CRITERES_TRI.some((c) => c.id === critere) && (sens === 'asc' || sens === 'desc')) return { critere, sens };
  return { ...TRI_DEFAUT };
}
export const texteTri = (t) => `${t.critere}:${t.sens}`;

// ---------------------------------------------------------------- regroupement par statut (Kanban)

export function regrouper(factures) {
  const g = { a_valider: [], acceptee: [], refusee: [] };
  for (const f of factures) if (g[f.statut]) g[f.statut].push(f);
  return g;
}

// ---------------------------------------------------------------- pastilles de carte

/**
 * Repères visibles sur la carte, sans refaire les contrôles de l'écran Examiner (ils demandent le texte extrait et l'historique du fournisseur).
 * À valider : lecture impossible, informations manquantes, totaux qui ne tombent pas juste (en centimes). Acceptée : « malgré alerte ».
 */
export function pastillesCarte(f) {
  const p = [];
  if (f.statut === 'acceptee' && f.acceptee_malgre_alerte) p.push({ libelle: 'Acceptée malgré alerte', ton: 'attention' });
  if (f.statut === 'a_valider') {
    if (lecturePasFinie(f)) { /* « Lecture en cours » / « Pas lue » : badge posé par l'écran (avec son ⓘ) */ }
    else if (f.extraction_erreur) p.push({ libelle: 'Lecture impossible', ton: 'retard' });
    else if (documentNonFacture(f)) p.push({ libelle: 'Pas une facture ?', ton: 'neutre' }); // un seul repère gris, jamais « Informations manquantes » (même contrôle que l'Examiner)
    else {
      if (!f.fournisseur?.trim() || f.montant_ttc === null || f.montant_ttc === undefined) p.push({ libelle: 'Informations manquantes', ton: 'attention' });
      if (f.montant_ht !== null && f.montant_tva !== null && f.montant_ttc !== null && enCentimes(f.montant_ht) + enCentimes(f.montant_tva) !== enCentimes(f.montant_ttc)) p.push({ libelle: 'Totaux à vérifier', ton: 'retard' });
    }
  }
  return p;
}

// ---------------------------------------------------------------- archivage et vues

export const estArchivee = (f) => !!f.archivee_le;

/** Vue « Kanban » et « Liste » : seulement les factures NON archivées ; vue « Archives » : seulement les archivées. */
export const selonVue = (factures, archives) => factures.filter((f) => estArchivee(f) === archives);

/** Bouton d'archivage d'une facture : jamais pour une facture « à valider » (on n'archive que ce qui est décidé) ; « Désarchiver » si elle l'est déjà. */
export function actionArchivage(f) {
  if (f.statut === 'a_valider') return null;
  return estArchivee(f) ? 'desarchiver' : 'archiver';
}

export const VUES = Object.freeze([['kanban', 'Kanban', 'square-kanban'], ['liste', 'Liste', 'list'], ['archives', 'Archives', 'archive']]);
/** Relit la vue mémorisée : seuls Kanban et Liste se retiennent (Archives n'est jamais la vue par défaut) ; tout le reste redonne le Kanban. */
export const lireVue = (texte) => (texte === 'liste' ? 'liste' : 'kanban');

/** « 13 factures », « 2 factures archivées » ; avec un filtre qui en cache : « 2 sur 13 factures ». `total` = factures de la vue, `visibles` = après filtres. */
export function texteCompteur(total, visibles, archives, filtre) {
  const t = `${total} facture${total > 1 ? 's' : ''}${archives ? ` archivée${total > 1 ? 's' : ''}` : ''}`;
  return filtre ? `${visibles} sur ${t}` : t;
}

export const DUREE_ANNULATION = 8000;
export const DUREE_MESSAGE = 4000;
export const MESSAGE_ERREUR_PAR_DEFAUT = 'Une erreur est survenue, réessaie dans un instant.';
export const MESSAGE_REMIS = 'Remis en place';

export const textesArchivage = (nom) => ({
  titre: 'Archiver cette facture ?',
  message: `${nom ? `« ${nom} » ira` : 'Elle ira'} dans les archives. Tu pourras la désarchiver quand tu veux.`,
  libelleOk: 'Archiver',
  fait: 'Facture archivée',
  desarchive: 'Facture désarchivée',
});

const messageDe = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_ERREUR_PAR_DEFAUT);

/** Archive (après la confirmation, faite par l'écran). Le message du serveur est renvoyé tel quel en cas de refus. L'écran est relu dans tous les cas. */
export async function archiverPuisRelire(faire, relire) {
  let res = { ok: true, annulable: true };
  try { await faire(); } catch (e) { res = { ok: false, message: messageDe(e) }; }
  await relire();
  return res;
}

/** « Annuler » pendant les 8 secondes : remet la facture telle qu'elle était (désarchivage existant). */
export async function annulerArchivage(defaire, relire) {
  try { await defaire(); } catch (e) { return { ok: false, message: `Impossible d’annuler : ${messageDe(e)}` }; }
  await relire();
  return { ok: true };
}

/** Message d'état de la liste quand elle est incomplète ou que les analyses n'ont pas pu être lues (dit à l'écran, jamais en silence). */
export const MESSAGE_LISTE_INCOMPLETE = 'Liste incomplète : les totaux et la recherche ne portent pas sur toutes les factures.';
export const MESSAGE_PEUT_ETRE_ANCIENNE = 'La liste n’a pas pu être relue : elle n’est peut-être pas à jour. Recharge la page pour la rafraîchir.';
export const MESSAGE_ANALYSES_NON_LUES = 'Les contrôles automatiques n’ont pas pu être lus : ouvre chaque facture pour les voir.';
export const MESSAGE_EXAMINER_BIENTOT = 'Examiner : bientôt disponible';

// ------------------------------------------------------------ pile « Valider à la suite » (pile.js, 26/11/2026)
/**
 * Ordre de la pile : les factures à valider dans l'ordre lu (la plus ancienne d'abord), sauf celles « passées » pendant la séance, remises à la fin dans l'ordre où elles ont été passées.
 * Une facture passée qui n'est plus à valider disparaît. `ids` et `passees` : listes d'identifiants. Renvoie une nouvelle liste.
 */
export function ordonnerPile(ids, passees) {
  const presentes = new Set(ids);
  const mises = passees.filter((id) => presentes.has(id));
  const misesSet = new Set(mises);
  return [...ids.filter((id) => !misesSet.has(id)), ...mises];
}

/** « Passer » : la facture va à la fin de la pile de la séance (rien n'est écrit dans la base). Renvoie la nouvelle liste des factures passées. */
export const passerFacture = (passees, id) => [...passees.filter((x) => x !== id), id];

/** Compteur discret de la pile : « 1 restante », « 3 restantes » (la facture affichée comprise) ; « au moins » si la lecture est incomplète. */
export function texteRestantes(n, complete = true) {
  return `${complete ? '' : 'Au moins '}${n} restante${n > 1 ? 's' : ''}`;
}

export const TEXTE_PILE_FINIE = 'Toutes les factures sont traitées';
export const AIDE_PILE_FINIE = 'Il n’y a plus de facture à valider pour l’instant.';

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : tables et colonnes lues par la page d'une facture
// À UN seul endroit, dans ce fichier PUR déjà chargé au démarrage (aucun fichier de plus) : lues par l'écran (donnees.js et donnees-examiner.js les réexportent telles
// quelles) ET par le serveur (lectures-page.js, plan de lectures de l'action `page_facture`, copié par
// scripts/preparer-fonctions.js). Changer une colonne ici la change pour l'écran et pour le serveur en même temps : jamais de copie à la main.
// ——— venues de donnees.js (liste des factures, IBAN reconnus)
export const TABLE_FACTURES = 'factures';
export const TABLE_CHANTIERS = 'chantiers';
export const TABLE_AGENCES = 'etablissements_fournisseur';
export const TABLE_LIGNES = 'lignes_facture';
/** « Même contenu » (13/12/2026) : ce qu'il faut lire des lignes des factures à comparer (référence, quantité, montant), jamais celles de tout l'historique. */
export const COLONNES_LIGNES_CONTENU = ['facture_id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'montant_ht', 'prix_unitaire_ht'];
/** Nombre d'identifiants de factures par requête pour compter les lignes (l'adresse de la requête reste courte). */
export const PAQUET_LIGNES = 80;
export const VUE_IBANS_RECONNUS = 'v_ibans_reconnus';
export const COLONNES_VUE_RECONNUS = ['id', 'fournisseur_siren', 'fournisseur_tva_ue', 'iban_normalise', 'facture_id', 'cree_le', 'cree_par', 'par_ou'];
/** Les factures d'origine des IBAN reconnus : lues par paquets de ce nombre d'identifiants. */
export const PAQUET_ORIGINES_IBAN = 100;
export const COLONNES_ORIGINES_IBAN = ['id', 'statut'];

// ——— venues de donnees-examiner.js (page d'une facture)
export const COLONNES_FACTURE_EXAMINER = ['id', 'chantier_id', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'statut', 'motif_refus', 'date_decision', 'decide_par',
  'fichier_path', 'created_at', 'extraction', 'extraction_erreur', 'alertes_a_la_decision', 'acceptee_malgre_alerte', 'motif_acceptation', 'fournisseur_siren', 'numero_normalise',
  'iban_normalise', 'etablissement_id', 'type_document', 'lignes_etat', 'lignes_somme_ht', 'archivee_le', 'archivee_par'];
export const COLONNES_LIEES = ['id', 'statut', 'numero', 'numero_normalise', 'montant_ttc', 'montant_ht', 'type_document', 'date_facture', 'fournisseur', 'fournisseur_siren', 'iban_normalise', 'etablissement_id', 'date_decision'];
export const COLONNES_CHANTIERS_EXAMINER = ['id', 'nom', 'client', 'adresse', 'statut', 'code', 'archive'];
/** Le nom du chantier d'une facture (jointure refaite par l'écran). */
export const COLONNES_CHANTIER_NOM = ['id', 'nom'];
export const COLONNES_AGENCES_EXAMINER = ['id', 'fournisseur_id', 'siret', 'nom_agence', 'ville', 'actif', 'fusionne_dans'];
export const TABLE_FOURNISSEURS = 'fournisseurs';
export const COLONNES_FOURNISSEURS = ['id', 'siren', 'nom', 'statut'];
export const TABLE_LIGNES_FACTURE = 'lignes_facture';
// Négociation des hausses, partie 2 (02/12/2026) : `id` = l'identifiant de la ligne, pour retrouver celles qui dépassent le prix de référence (prix en rouge).
export const COLONNES_LIGNE = ['id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'unite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva'];
export const VUE_REPRISE = 'v_reprise_reouverture';
export const COLONNES_REPRISE = ['facture_id', 'chantier_id', 'etablissement_id'];
// LF-a / LF-d : l'étiquette « Article » des lignes (natures, rapprochements, noms des articles internes, raison des lignes non reliées).
export const COLONNES_LIGNES_ARTICLES = ['id', 'article_fournisseur_id'];
export const VUE_ARTICLES_NATURE = 'v_articles_nature';
export const COLONNES_ARTICLES_NATURE = ['article_fournisseur_id', 'nature', 'origine', 'raison'];
export const TABLE_RAPPROCHEMENTS = 'rapprochements_articles';
export const COLONNES_RAPPROCHEMENTS = ['article_fournisseur_id', 'article_reference_id'];
export const TABLE_ARTICLES_REFERENCE = 'articles_reference';
export const COLONNES_ARTICLES_REFERENCE = ['id', 'nom'];
export const VUE_LIENS_ARTICLES = 'v_factures_liens_articles';
export const COLONNES_LIENS_ARTICLES = ['facture_id', 'lignes', 'lignes_reliees', 'lignes_non_reliees', 'raison'];
// Spec 10, PR 10d (C8, C9) : l'état calculé de la facture ouverte (vue `factures_etat_ia`, 104 et 109 : le mot est tiré par etatAffiche de etat-ia.js) et son rejet
// (vue `factures_rejets`, 113 : motif, phrase, original d'un doublon, date et auteur ; `original_de` : les factures rejetées comme doublon de celle-ci).
export const VUE_ETAT_IA = 'factures_etat_ia';
export const COLONNES_ETAT_IA = ['facture_id', 'statut', 'cases_attendues', 'cases_decidees', 'marquee_traitee'];
export const VUE_REJETS = 'factures_rejets';
export const COLONNES_REJET = ['facture_id', 'motif_type', 'motif_refus', 'original_id', 'original_numero', 'rejetee_le', 'rejetee_par'];

