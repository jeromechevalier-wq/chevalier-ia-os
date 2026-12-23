// RELEVÉ DE FACTURES (23/12/2026), pour TOUS les fournisseurs : le récapitulatif du mois, où chaque ligne est une facture, n'est pas une facture (rien à saisir). Fonctions pures, aucun fournisseur nommé.
// Règle prudente : une vraie facture n'est JAMAIS classée relevé. Il faut TOUTES les preuves imprimées à la fois ; s'il en manque une, on rend false et la lecture d'avant continue :
//   1. le titre « Relevé » sur CHAQUE page (une page sans texte, ou d'un autre papier dans le même fichier : pas un relevé) ;
//   2. des lignes qui sont des factures ou des avoirs : un numéro, une date, un montant, jamais deux fois le même numéro ;
//   3. la somme de ces lignes, au centime, imprimée ailleurs sur le papier ;
//   4. rien de ce qui fait une facture : titre « Facture », total HT, taux ou montant de TVA, quantité, prix unitaire, désignation.
// Appelé seulement à l'ARRIVÉE d'une facture (option `releves` de lireFacture) : les relectures du stock ne changent pas.

const net = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
/** « R E L E V E » → « RELEVE » : une cellule écrite lettre par lettre est recollée (une seule chaîne si les mots n'ont pas de barre entre eux). */
const recoller = (c) => (/^(?:[A-Z] )+[A-Z]$/.test(c) ? c.replace(/ /g, '') : c);
const NUMERO = '(?=[A-Z0-9/-]*\\d{4})[A-Z0-9][A-Z0-9/-]{3,29}';
const DATE = /(?<![\d,.])(0?[1-9]|[12]\d|3[01])([/. -])(0?[1-9]|1[0-2])\2(20\d\d|\d\d)(?![\d,])/;
const RE_TITRE = new RegExp(`^RELEVE(?: ?(?:DE|DES|DE VOS|DE NOS) ?FACTURES?| DE FIN DE MOIS| DE COMPTE| MENSUEL)?(?: (?:N ?[°ºO]?\\.? ?:? ?)?${NUMERO})?(?: (?:DU|AU) ${DATE.source}.*)?$`);
const RE_MONTANT = /(?<![\d,.])-? ?(?:\d{1,3}(?:[ .]\d{3})+|\d+),\d{1,2}(?![\d,.%])(?: ?-(?![\d]))?/g;
/** Ce qui n'est imprimé que sur une vraie facture (ou dit que le papier en est une) : une seule de ces marques, et ce n'est pas un relevé. */
const RE_MARQUES = new RegExp([
  '\\b(?:TOTAL|MONTANT|NET|BASE|PRIX|VALEUR|MT|PU)S? ?(?:NET ?)?H\\.? ?T\\b', '\\bHORS TAXES?\\b', '\\bTAUX\\b.{0,12}\\bT\\.? ?V\\.? ?A\\b', '\\b(?:TOTAL|MONTANT|MT|CODE)S? (?:DE LA )?T\\.? ?V\\.? ?A\\b', '\\bT\\.? ?V\\.? ?A\\.? ?(?:A )?:? ?\\d{1,2}(?:[.,]\\d+)? ?%',
  '\\b(?:QUANTITES?|QTES?|DESIGNATIONS?)\\b', '\\bPRIX UN', '\\bP\\.? ?U\\b', '\\b(?:VALANT|VAUT|TIENT LIEU DE|TENANT LIEU DE) FACTURE\\b',
].join('|'));
/** Le titre d'une facture : « Facture », « Facture n° … », « Avoir … » écrits seuls dans leur cellule. */
const RE_TITRE_FACTURE = new RegExp(`^(?:FACTURE|AVOIR)(?: D ?['’]?ACOMPTE| RECAPITULATIVE| DE SITUATION)?(?: ?(?:N ?[°ºO]?\\.? ?:? ?)?(?:${NUMERO})?)?(?: DU .*)?$`);
/** Une rangée plus longue n'est pas celle d'un relevé (et borne le temps des recherches ci-dessus). */
const RANGEE_MAX = 1000;
const RE_COLONNES = /\bN ?[°ºO]?\.? ?(?:DE |DES )?(?:FACTURES?|PIECES?)\b/;
const RE_AUTRE_LIGNE = /\bB\.? ?L\b|\bBONS?\b|\bCOMMANDES?\b|\bLIVRAISONS?\b|\bPRELEVEMENT|\bVIREMENT|\bCHEQUE|\bREGLEMENT/;

const valeur = (t) => { const moins = t.includes('-'); const n = Math.round(Number(t.replace(/[ .-]/g, '').replace(',', '.')) * 100); return moins ? -n : n; };
const montants = (r) => (r.match(RE_MONTANT) ?? []).map(valeur);

/** Le texte est le titre d'un relevé de factures (« Relevé », « RELEVE DE FACTURES », « Relevé n° … du … »), jamais « relevé de compteur » ni « relevé d'identité bancaire ». */
export const estTitreDeReleve = (texte) => {
  const t = net(texte);
  return RE_TITRE.test(recoller(t)) || RE_TITRE.test(t.split(' | ').map(recoller).join(' '));
};

/** Une rangée qui est UNE facture du relevé : { numero, montants (en centimes), avoir } ; null sinon. `colonnes` : le tableau a une colonne « N° de facture ». */
function ligneDeFacture(rangee, colonnes) {
  // Les cellules « du », « - » et la date sont parfois séparées : la date et le numéro se cherchent dans la rangée sans barres.
  const plat = rangee.replace(/ \| /g, '  ');
  const date = DATE.exec(plat);
  if (!date || RE_AUTRE_LIGNE.test(plat) || !(colonnes || /\b(?:FACTURE|AVOIR)\b/.test(plat))) return null;
  // Les montants : après la date et le numéro retirés, pour ne jamais coller un bout de date à un montant.
  const reste = `${plat.slice(0, date.index)}  |  ${plat.slice(date.index + date[0].length)}`;
  const sommes = montants(reste);
  if (!sommes.length) return null;
  const numeros = [...reste.replace(RE_MONTANT, ' | ').matchAll(new RegExp(`(?<![A-Z0-9/-])${NUMERO}(?![A-Z0-9/-])`, 'g'))].map((m) => m[0]);
  if (!numeros.length) return null;
  // Le plus long : un code d'agence ou de compte peut précéder le numéro de la facture.
  return { numero: numeros.reduce((a, b) => (b.length > a.length ? b : a)), montants: sommes, avoir: /\bAVOIR\b/.test(plat) };
}

/** Les pages d'un PDF texte (rangées de `lirePdf`) ne sont QU'UN relevé de factures. */
export function estReleveDeFactures(pages) {
  if (!Array.isArray(pages) || !pages.length) return false;
  const factures = [];
  const ailleurs = new Map();   // montants imprimés hors des lignes de factures → vrai si leur rangée dit « total », « à payer » ou « solde »
  for (const page of pages) {
    if (!Array.isArray(page) || page.some((r) => String(r).length > RANGEE_MAX)) return false;
    const rangs = page.map((r) => net(r).split(' | ').map(recoller).join(' | ')).filter(Boolean);
    let titre = false; let colonnes = false;
    for (const r of rangs) {
      if (RE_MARQUES.test(r.replace(/ \| /g, ' '))) return false;
      if (!titre && (estTitreDeReleve(r) || r.split(' | ').some(estTitreDeReleve))) { titre = true; continue; }
      const entete = RE_COLONNES.test(r) && /\b(?:MONTANT|DEBIT|SOLDE)\b/.test(r);
      if (entete) { colonnes = true; continue; }
      const f = titre ? ligneDeFacture(r, colonnes) : null;
      if (f) { factures.push(f); continue; }
      if (r.split(' | ').some((c) => RE_TITRE_FACTURE.test(c))) return false;
      for (const m of montants(r)) ailleurs.set(m, ailleurs.get(m) || /\bTOTAL|\bPAYER\b|\bSOLDE\b/.test(r));
    }
    if (!titre) return false;
  }
  if (!factures.length || new Set(factures.map((f) => f.numero)).size !== factures.length) return false;
  const somme = (choisir) => factures.reduce((t, f) => t + choisir(f), 0);
  const premier = somme((f) => f.montants[0]);
  const signe = somme((f) => (f.avoir ? -Math.abs(f.montants[0]) : f.montants[0]));   // un avoir imprimé sans signe moins (colonne « crédit »)
  const solde = somme((f) => f.montants.at(-1));
  return [premier, signe, solde].some((s) => (s === 0 ? ailleurs.get(0) === true : ailleurs.has(s)));
}

/** Phrase ajoutée à la consigne d'un PDF SCANNÉ à son arrivée (il n'a pas de texte : seul le modèle qui voit la page peut lire les preuves ; le code les juge ensuite). NON ESSAYÉE avec le vrai service. */
export const CONSIGNE_RELEVE = 'Ajoute la clé "releve_factures" : null pour une facture ou un avoir, et dans tous les autres cas ou au moindre doute. SEULEMENT si le papier est un relevé de factures (titre « Relevé » imprimé, et chaque ligne du tableau est une facture déjà émise, avec son numéro, sa date et son montant) : '
  + '{"titre":le titre exactement comme il est imprimé,"toutes_les_pages":true seulement si TOUTES les pages du fichier sont ce relevé,"factures":[{"numero":texte,"date":"AAAA-MM-JJ","montant":nombre,"solde":nombre ou null}],"total":le total imprimé, nombre ou null}. Ne calcule rien.';

const nombre = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : null);

/** La réponse de l'IA sur un scan prouve un relevé de factures : les mêmes preuves que pour un PDF texte, jugées par le code. */
export function releveProuveParLaReponse(json) {
  const r = json?.releve_factures;
  if (!r || typeof r !== 'object' || r.toutes_les_pages !== true || typeof r.titre !== 'string' || r.titre.length > 200 || !estTitreDeReleve(r.titre)) return false;
  if (!Array.isArray(r.factures) || !r.factures.length) return false;
  if (nombre(json.total_ht) !== null || nombre(json.total_tva)) return false;   // un total HT (même sans TVA : autoliquidation) ou une TVA : une facture
  const lues = r.factures.map((f) => ({ numero: net(f?.numero).slice(0, 60), date: /^\d{4}-\d\d-\d\d$/.test(f?.date ?? ''), montant: nombre(f?.montant), solde: nombre(f?.solde) }));
  if (lues.some((f) => !new RegExp(`^${NUMERO}$`).test(f.numero) || !f.date || f.montant === null) || new Set(lues.map((f) => f.numero)).size !== lues.length) return false;
  const total = nombre(r.total);
  const soldes = lues.every((f) => f.solde !== null) ? lues.reduce((t, f) => t + f.solde, 0) : null;
  if (total === null || (lues.reduce((t, f) => t + f.montant, 0) !== total && soldes !== total)) return false;
  // Les lignes lues à côté, s'il y en a, sont ces mêmes factures : une seule ligne d'article, et ce n'est pas un relevé.
  if ([json.lignes, json.frais_pied].some((v) => v !== undefined && v !== null && !Array.isArray(v)) || json.frais_pied?.length) return false;
  return (json.lignes ?? []).every((l) => { const t = net(`${l?.designation ?? ''} ${l?.reference ?? ''}`); return lues.some((f) => t.includes(f.numero)); });
}
