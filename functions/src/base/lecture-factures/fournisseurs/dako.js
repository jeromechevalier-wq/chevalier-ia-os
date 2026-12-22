// ======================================================================================================
// CODE SPÉCIFIQUE AU FOURNISSEUR DAKO (menuiseries, vendeur d'un autre pays de l'Union européenne) : ne concerne AUCUNE autre facture.
// Voulu par le propriétaire le 22/12/2026 : un cas très mal fait reçoit un code spécifique, sans généralisation (« Il lui faut un code spécifique. N'essaye pas de généraliser cette facture. »).
// TOUT ce qui touche à ce fournisseur vit ici : la lecture par le code, le bon, la commande, le texte du chantier, ET le repérage des cadres jaunes de ses lignes (`cadresDeLignes`).
// Même cadre que simc.js, denier.js, sylvestre.js, durance.js, dmbp.js, abram.js et wurth.js (un fichier par fournisseur, clairement repéré).
// Ce vendeur n'a PAS de SIREN : il est reconnu par son numéro de TVA d'un autre pays de l'Union européenne (`tvasUe`), imprimé seul sur la rangée « NIF européen: … » (donnée publique).
// Constats sur ses factures (vues le 22/12/2026), valeurs remplacées :
//  - « FACTURE TVA WDT no | 000000/01/2030/WDT | Lieu de facturation : | <ville> », « Date de facturation: | jj.mm.aaaa », « Pour WZ: 000000/XX/01/2030/WZ | Date de vente: | jj.mm.aaaa » (le bon) ;
//  - « Vendeur: », « Acheteur: », puis les deux adresses MÊLÉES rangée par rangée ; « NIF européen: <n° de TVA du vendeur> », « NIP UE <n° de TVA du client> », la banque et l'IBAN du vendeur ;
//  - « Monnaie : EUR | Cours :… » ; tableau « № | Marchandise/Service | Avant | Remise% | Quantité | unité de | Prix | Valeur net », puis « remise | mesure » ;
//  - un PRODUIT sur 4 rangées : 1) « n° | famille | <commande …/DOF> <nom du client final> - | prix avant remise | remise % | quantité | unité | prix | valeur » ; 2) « MAISON <lieu> | po:n » ;
//    3) la désignation ; 4) la fin de la désignation et les dimensions (« W:… H:… ») ;
//  - sous chaque produit : « éco-contribution PMCB | prix | 0,0 | quantité | unité | prix | valeur », puis un code de 7 chiffres seul sur sa rangée ;
//  - « n° | le frais de livraison | prix | 0,0 | quantité | unité | prix | valeur », puis « DT » seul sur la rangée suivante ;
//  - le n° imprimé d'un produit ou des frais de livraison est son rang parmi les lignes (l'éco-contribution prend le rang suivant, sans l'imprimer : 1, 3, 5…) ;
//  - « TOTAL <somme des quantités> | <total> », « Dont éco-contribution PMCB | <somme> », « TOTAL EUR | TVA 0% WDT | <total> », « Total à payer: | <total> EUR | date de paiement : | jj.mm.aaaa » ;
//  - ensuite : une signature (jamais recopiée), la liste « № | Document de paiement | … » des paiements déjà faits (ni lignes, ni bons), le n° de commande seul sur sa rangée, puis
//    « <nom du client final> - MAISON <lieu> » (jamais recopié).
// Le nom du client final n'est recopié NULLE PART (décision du propriétaire). Dans le doute (rangée d'une forme jamais vue, montant qui ne tombe pas juste au centime, autre taux de TVA,
// autre monnaie, autre unité, avoir), le code s'abstient : la lecture de tout le monde prend le relais.
// L'entrée de `lire` : les pages, chacune étant la liste de ses rangées de texte, les cellules séparées par « | » (voir pdf.js).
// ======================================================================================================

const TVA_UE = 'PL7341000714';
const NOM = 'DAKO Spółka z o.o.';
const ECO = 'éco-contribution PMCB';
const LIVRAISON = 'le frais de livraison';
// La seule unité vue sur ses factures ; une autre : pas de supposition.
const UNITES = new Set(['pc']);

const M = '\\d{1,3}(?: \\d{3})*,\\d{2}';
const RE_MONTANT = new RegExp(`^${M}$`);
const RE_REMISE = /^\d{1,2},\d$/;
const RE_TITRE = /^FACTURE TVA WDT no \| (\d{6}\/\d{2}\/\d{4}\/WDT) \| Lieu de facturation : \| [^|]+$/;
const RE_AUTRE_DOCUMENT = /^(?:AVOIR|NOTE DE CR[ÉE]DIT|FACTURE (?:RECTIFICATIVE|CORRECTIVE|D'AVOIR))\b/i;
const RE_DATE = /^Date de facturation: \| (\d{2})\.(\d{2})\.(\d{4})$/;
const RE_BON = /^Pour WZ: (\d{6}\/[A-Z]{1,4}\/\d{2}\/\d{4}\/WZ) \| Date de vente: \| (\d{2})\.(\d{2})\.(\d{4})$/;
const RE_NIF = new RegExp(`^NIF européen: ${TVA_UE}$`);
const RE_TVA_CLIENT = /^NIP UE (FR[0-9A-Z]{2}\d{9})$/;
const RE_IBAN = /^FR\d{2}(?: [0-9A-Z]{4}){5} [0-9A-Z]{3}$/;
// Toute rangée à la forme d'un IBAN, de n'importe quel pays, avec ou sans le mot « IBAN » devant : il ne doit y en avoir qu'UNE dans le document (celle du dessus), sinon on s'abstient.
const RE_IBAN_TOUT_PAYS = /^(?:IBAN ?:? ?)?[A-Z]{2}\d{2}(?: ?[0-9A-Z]{4}){2,7}(?: ?[0-9A-Z]{1,3})?$/;
// Le client : la 1re rangée sous « Acheteur: » est le nom du vendeur ; la dernière rangée du client est son code postal français « 00000 Ville ».
const RE_NOM_VENDEUR = /^DAKO \S/;
const RE_CODE_POSTAL_CLIENT = /^\d{5} \p{L}/u;
const RE_ENTRE_PARENTHESES = /^\(.+\)$/;
// La rue du vendeur (abréviations de son pays : allée, rue, place, quartier) et son code postal « 00-000 Ville » : jamais la forme d'une adresse française.
const RE_RUE = /^(?:al|ul|pl|os)\. \S/i;
const RE_CODE_POSTAL = /^\d{2}-\d{3} \p{L}/u;
// La 1re cellule du titre du tableau est le signe « numéro », qu'un lecteur de PDF peut rendre autrement : une cellule courte, quelle qu'elle soit.
const RE_ENTETE_TABLEAU = /^[^|\s]{1,2} \| Marchandise\/Service \| Avant \| Remise% \| Quantité \| unité de \| Prix \| Valeur net$/;
const RE_ENTETE_SUITE = /^remise \| mesure$/;
const RE_TOTAL = new RegExp(`^TOTAL (${M}) \\| (${M})$`);
const RE_DONT_ECO = new RegExp(`^Dont éco-contribution PMCB \\| (${M})$`);
const RE_TOTAL_EUR = new RegExp(`^TOTAL EUR \\| TVA 0% WDT \\| (${M})$`);
const RE_A_PAYER = new RegExp(`^Total à payer: \\| (${M}) EUR \\| date de paiement : \\| (\\d{2})\\.(\\d{2})\\.(\\d{4})$`);
const RE_COMMANDE = /^(\d{6}\/\d{2}\/\d{4}\/DOF) \S.* -$/;
const RE_CHANTIER = /^MAISON \S/;
const RE_POSTE = /^po:\d{1,3}$/;
const RE_DIMENSIONS = /(?:^| )W:\d{2,5} H:\d{2,5}$/;
const RE_CODE_ECO = /^\d{7}$/;
const RE_SOUS_LIVRAISON = /^DT$/;
const CHANTIER_MAX = 80;

const cellules = (rang) => String(rang ?? '').split('|').map((c) => c.trim()).filter((c) => c !== '');
const nombre = (s) => Number(String(s).replace(/\s/g, '').replace(',', '.'));
const cts = (v) => Math.round(Number(v) * 100);
const iso = (a, m, j) => `${a}-${m}-${j}`;
/** Le jour existe-t-il dans le calendrier (pas de 31.02) ? */
const dateExiste = (a, m, j) => { const d = new Date(Date.UTC(Number(a), Number(m) - 1, Number(j))); return d.getUTCFullYear() === Number(a) && d.getUTCMonth() === Number(m) - 1 && d.getUTCDate() === Number(j); };
/** « 1 000,50 » → 100050 : un nombre imprimé à deux décimales, en centièmes entiers (calculs sans arrondi de virgule flottante). */
const centiemes = (s) => Number(String(s).replace(/[\s,]/g, ''));
/** Arrondi au plus proche (le demi vers le haut) d'une division d'entiers positifs. */
const diviser = (num, den) => Math.floor((2 * num + den) / (2 * den));

/**
 * Les six dernières cellules d'une rangée chiffrée : « prix avant remise | remise % | quantité | unité | prix | valeur ».
 * Rend { avant, remise, quantite, unite, prix, valeur } (textes imprimés), ou null : forme inconnue, unité jamais vue, prix ou valeur à 0,00, ou quantité × prix ≠ valeur au centime.
 */
function chiffres(c) {
  if (c.length !== 6) return null;
  const [avant, remise, quantite, unite, prix, valeur] = c;
  if (!RE_MONTANT.test(avant) || !RE_REMISE.test(remise) || !RE_MONTANT.test(quantite) || !UNITES.has(unite) || !RE_MONTANT.test(prix) || !RE_MONTANT.test(valeur)) return null;
  // Une ligne à 0,00, un prix ou une quantité à zéro : jamais vu, ni article à 0 € ni ligne offerte supposée.
  if (!centiemes(valeur) || !centiemes(prix) || !centiemes(quantite) || !centiemes(avant)) return null;
  const produit = centiemes(quantite) * centiemes(prix);
  if (!Number.isSafeInteger(produit) || diviser(produit, 100) !== centiemes(valeur)) return null;
  return { avant, remise, quantite, unite, prix, valeur };
}
/** Sans remise : « 0,0 » imprimé ET prix avant remise = prix. */
const sansRemise = (x) => x.remise === '0,0' && x.avant === x.prix;

/**
 * Le tableau des lignes, dans l'ordre imprimé, ou null (une seule rangée d'une forme jamais vue : rien n'est deviné).
 * `textes` : le texte de TOUTES les rangées du PDF, dans l'ordre. Rend { blocs, debut, fin } ; `fin` est l'indice de la rangée « TOTAL <quantités> | <total> » ; un bloc :
 * { sorte: 'produit' | 'eco' | 'livraison', rangees: [indices dans `textes`], cadre (les rangées à entourer, [] pour une éco-contribution), avant, remise, quantite, unite, prix, valeur,
 *   et pour un produit : commande, chantier, designation }.
 * Preuve par le rang : le n° imprimé d'un produit ou des frais de livraison est son rang parmi les lignes (l'éco-contribution prend un rang sans l'imprimer).
 */
function tableau(textes) {
  const debuts = textes.map((t, i) => (RE_ENTETE_TABLEAU.test(t) ? i : -1)).filter((i) => i >= 0);
  if (debuts.length !== 1 || !RE_ENTETE_SUITE.test(textes[debuts[0] + 1] ?? '')) return null;
  const debut = debuts[0] + 2;
  const fin = textes.findIndex((t, i) => i >= debut && RE_TOTAL.test(t));
  if (fin < 0) return null;
  const blocs = [];
  let i = debut;
  while (i < fin) {
    const c = cellules(textes[i]);
    // Un PRODUIT : 9 cellules, puis « MAISON <lieu> | po:n », puis la désignation (une cellule), puis sa fin avec les dimensions (une cellule).
    if (c.length === 9 && /^\d{1,3}$/.test(c[0])) {
      const x = chiffres(c.slice(3));
      const commande = RE_COMMANDE.exec(c[2]);
      const c2 = cellules(textes[i + 1]);
      const c3 = cellules(textes[i + 2]);
      const c4 = cellules(textes[i + 3]);
      if (!x || !commande || Number(c[0]) !== blocs.length + 1 || i + 3 >= fin) return null;
      if (c2.length !== 2 || !RE_CHANTIER.test(c2[0]) || c2[0].length > CHANTIER_MAX || !RE_POSTE.test(c2[1])) return null;
      // La désignation : deux rangées d'UNE cellule chacune (une suite coupée en plusieurs cellules : forme jamais vue), la seconde finit par les dimensions, la première non.
      if (c3.length !== 1 || c4.length !== 1 || !/\p{L}/u.test(c3[0]) || RE_DIMENSIONS.test(c3[0]) || !RE_DIMENSIONS.test(c4[0])) return null;
      blocs.push({ sorte: 'produit', rangees: [i, i + 1, i + 2, i + 3], cadre: [i, i + 1, i + 2, i + 3], ...x, commande: commande[1], chantier: c2[0], designation: `${c3[0]} ${c4[0]}` });
      i += 4;
      continue;
    }
    // Une ÉCO-CONTRIBUTION : juste sous un produit, sans remise, suivie de son code de 7 chiffres seul sur sa rangée (jamais dans sa désignation).
    if (c.length === 7 && c[0] === ECO) {
      const x = chiffres(c.slice(1));
      const code = cellules(textes[i + 1]);
      if (!x || !sansRemise(x) || blocs.at(-1)?.sorte !== 'produit' || i + 1 >= fin || code.length !== 1 || !RE_CODE_ECO.test(code[0])) return null;
      blocs.push({ sorte: 'eco', rangees: [i, i + 1], cadre: [], ...x });
      i += 2;
      continue;
    }
    // Les FRAIS DE LIVRAISON : 8 cellules, ce libellé exact, sans remise ; « DT » seul sur la rangée suivante n'entre pas dans la désignation.
    if (c.length === 8 && /^\d{1,3}$/.test(c[0]) && c[1] === LIVRAISON) {
      const x = chiffres(c.slice(2));
      if (!x || !sansRemise(x) || Number(c[0]) !== blocs.length + 1) return null;
      const suite = i + 1 < fin && RE_SOUS_LIVRAISON.test(textes[i + 1]) ? [i + 1] : [];
      blocs.push({ sorte: 'livraison', rangees: [i, ...suite], cadre: [i, ...suite], ...x });
      i += 1 + suite.length;
      continue;
    }
    return null;
  }
  // Hors du tableau, aucune rangée n'a la forme d'une ligne (un second tableau, une page de plus : jamais vu).
  const formeDeLigne = (t) => { const c = cellules(t); return (c.length === 7 && c[0] === ECO) || (c.length >= 8 && c.length <= 9 && /^\d{1,3}$/.test(c[0]) && Boolean(chiffres(c.slice(-6)))); };
  if (textes.some((t, k) => (k < debut || k > fin) && formeDeLigne(t))) return null;
  return blocs.length ? { blocs, debut, fin } : null;
}

/** La seule valeur d'une liste, ou null (aucune, ou deux différentes). */
const unique = (valeurs) => { const s = [...new Set(valeurs)]; return s.length === 1 ? s[0] : null; };
/** L'unique rangée qui a cette forme : son résultat, ou null (aucune ou plusieurs). */
const seule = (rangs, re) => { const m = rangs.map((r) => re.exec(r)).filter(Boolean); return m.length === 1 ? m[0] : null; };

/** Le document (toutes ses pages) → ce que `mettreEnForme` attend, ou null (mise en page, vendeur, titre non reconnus, ou lecture qui ne tombe pas juste : la lecture de tout le monde prend le relais). */
function lireDocument(pages) {
  const rangs = pages.flat().map((r) => String(r ?? '').trim());
  // Le titre : une facture « WDT » (livraison dans l'Union européenne) ; un avoir ou une facture rectificative n'a jamais été vu : pas de supposition.
  const titre = RE_TITRE.exec(rangs[0] ?? '');
  if (!titre || rangs.some((r) => RE_AUTRE_DOCUMENT.test(r)) || rangs.filter((r) => /^FACTURE\b/.test(r)).length !== 1) return null;
  const numero = titre[1];
  const date = seule(rangs, RE_DATE);
  const bon = seule(rangs, RE_BON);
  if (!date || !bon || rangs.filter((r) => /^Pour WZ\b/.test(r)).length !== 1) return null;
  const t = tableau(rangs);
  if (!t) return null;
  // Le vendeur : son n° de TVA seul sur la rangée « NIF européen: … », une seule fois, entre « Vendeur: » et le tableau. Le n° « NIP UE … » est celui du CLIENT.
  const iVendeur = rangs.indexOf('Vendeur:');
  const nifs = rangs.map((r, i) => (RE_NIF.test(r) ? i : -1)).filter((i) => i >= 0);
  if (iVendeur < 0 || rangs.indexOf('Acheteur:') < iVendeur || nifs.length !== 1 || nifs[0] < iVendeur || nifs[0] > t.debut) return null;
  const iNif = nifs[0];
  // Montants en euros seulement.
  if (rangs.filter((r) => /^Monnaie : /.test(r)).length !== 1 || !rangs.some((r) => /^Monnaie : EUR(?: \||$)/.test(r))) return null;
  // Les totaux : TVA 0 % seulement (un autre taux : jamais vu) ; le total imprimé trois fois doit être le même ; « Dont éco-contribution » = somme des éco-contributions lues.
  const total = RE_TOTAL.exec(rangs[t.fin]);
  const totalEur = seule(rangs, RE_TOTAL_EUR);
  const aPayer = seule(rangs, RE_A_PAYER);
  if (!totalEur || !aPayer || rangs.filter((r) => /^TOTAL EUR\b/.test(r)).length !== 1 || rangs.filter((r) => /^Total à payer\b/.test(r)).length !== 1) return null;
  const somme = (blocs, champ) => blocs.reduce((s, b) => s + centiemes(b[champ]), 0);
  const ttc = somme(t.blocs, 'valeur');
  if (ttc !== centiemes(total[2]) || ttc !== centiemes(totalEur[1]) || ttc !== centiemes(aPayer[1]) || somme(t.blocs, 'quantite') !== centiemes(total[1])) return null;
  const ecos = t.blocs.filter((b) => b.sorte === 'eco');
  const dontEco = rangs.map((r) => RE_DONT_ECO.exec(r)).filter(Boolean);
  if (rangs.filter((r) => /^Dont éco-contribution\b/.test(r)).length !== dontEco.length || dontEco.length !== (ecos.length ? 1 : 0)) return null;
  if (ecos.length && somme(ecos, 'valeur') !== centiemes(dontEco[0][1])) return null;
  // Le bon : une seule commande et un seul texte de chantier pour tous les produits (plusieurs : jamais vu, on ne choisit pas).
  const produits = t.blocs.filter((b) => b.sorte === 'produit');
  const commande = unique(produits.map((p) => p.commande));
  const chantier = unique(produits.map((p) => p.chantier));
  if (!produits.length || !commande || !chantier) return null;

  const lignes = [];
  const frais = {};
  const catalogue = {};
  for (const b of t.blocs) {
    const quantite = nombre(b.quantite); const prix = nombre(b.prix); const valeur = nombre(b.valeur);
    if (b.sorte === 'produit') {
      const ligne = { reference: null, designation: b.designation.slice(0, 500), quantite, unite: b.unite, prix_unitaire_ht: prix, total_ht: valeur, taux_tva: 0 };
      // Le prix avant remise et la remise % : gardés seulement si prix avant remise × (1 − remise) = prix au centime ; sinon ni l'un ni l'autre (le prix imprimé, lui, est prouvé par la valeur).
      const dixiemes = Number(b.remise.replace(',', ''));
      if (!sansRemise(b) && dixiemes > 0 && diviser(centiemes(b.avant) * (1000 - dixiemes), 1000) === centiemes(b.prix)) {
        ligne.remise_pct = nombre(b.remise);
        catalogue[lignes.length + 1] = nombre(b.avant);
      }
      lignes.push(ligne);
    } else {
      // Éco-contribution et livraison : « hors articles » (le moteur leur retire quantité et prix) ; la quantité et le prix imprimés sont gardés à part, par position, pour l'écran.
      lignes.push({ reference: null, designation: b.sorte === 'eco' ? ECO : LIVRAISON, total_ht: valeur, taux_tva: 0, frais: true });
      frais[lignes.length] = { quantite, prix_unitaire_ht: prix };
    }
  }
  // Le vendeur et le client sont imprimés côte à côte : leurs rangées arrivent mêlées, entre « Acheteur: » et le n° de TVA du vendeur. On ne les sépare que si TOUT est reconnu, sinon on s'abstient
  // (un champ vidé ou mal rangé serait une perte) : la 1re rangée est le nom du vendeur ; sa rue et son code postal, à la forme de son pays, chacun une seule fois, dans l'ordre ;
  // tout le reste est le client, et finit par son code postal français.
  const bloc = rangs.slice(iVendeur + 2, iNif);
  if (rangs[iVendeur + 1] !== 'Acheteur:' || bloc.some((r) => r.includes('|')) || !RE_NOM_VENDEUR.test(bloc[0] ?? '')) return null;
  const rues = bloc.filter((r) => RE_RUE.test(r));
  const codes = bloc.filter((r) => RE_CODE_POSTAL.test(r));
  if (rues.length !== 1 || codes.length !== 1 || bloc.indexOf(rues[0]) > bloc.indexOf(codes[0])) return null;
  const adresse = `${rues[0]}, ${codes[0]}`;
  // Le client : son nom (1re rangée, et les rangées entre parenthèses qui la suivent), puis son adresse (les rangées suivantes, jusqu'au code postal).
  const client = bloc.slice(1).filter((r) => r !== rues[0] && r !== codes[0]);
  if (client.length < 2 || client.some((r) => !r || RE_NOM_VENDEUR.test(r)) || client.filter((r) => RE_CODE_POSTAL_CLIENT.test(r)).length !== 1 || !RE_CODE_POSTAL_CLIENT.test(client.at(-1))) return null;
  let finNom = 1;
  while (finNom < client.length - 1 && RE_ENTRE_PARENTHESES.test(client[finNom])) finNom += 1;
  const nomClient = client.slice(0, finNom).join(' ').slice(0, 200);
  const adresseClient = client.slice(finNom).join(', ').slice(0, 300);
  // Son IBAN : la seule rangée à la forme d'un IBAN de tout le document, française, imprimée sous son n° de TVA, avant le tableau. Absent, d'un autre pays ou en double : on s'abstient
  // (une facture lue sans IBAN ferait taire le contrôle du changement d'IBAN).
  const ibans = rangs.map((r, i) => (RE_IBAN_TOUT_PAYS.test(r) ? i : -1)).filter((i) => i >= 0);
  if (ibans.length !== 1 || !RE_IBAN.test(rangs[ibans[0]]) || ibans[0] < iNif || ibans[0] > t.debut) return null;
  const iban = rangs[ibans[0]];
  // Le n° de TVA du client (« NIP UE … »), une seule fois, entre « Vendeur: » et le tableau ; absent ou en double : on s'abstient.
  const tvasClient = rangs.slice(iVendeur, t.debut).filter((r) => /^NIP UE\b/.test(r));
  const tvaClient = tvasClient.length === 1 ? RE_TVA_CLIENT.exec(tvasClient[0])?.[1] : null;
  if (!tvaClient) return null;
  // Des dates qui existent (une date impossible : on s'abstient).
  if (![[date[3], date[2], date[1]], [bon[4], bon[3], bon[2]], [aPayer[4], aPayer[3], aPayer[2]]].every(([a, m, j]) => dateExiste(a, m, j))) return null;
  const imprimes = { ...(Object.keys(frais).length ? { frais_imprimes: frais } : {}), ...(Object.keys(catalogue).length ? { prix_catalogue: catalogue } : {}) };
  return {
    numero, avoir: false, nonComprises: 0, avertissements: [], imprimes,
    // Un seul bon (« WZ »), sa date de vente ; la commande et le texte du chantier viennent des produits ; toutes les lignes lui appartiennent.
    bons: [{ type: 'BL', numero: bon[1], date: iso(bon[4], bon[3], bon[2]), commande, chantier, premiere_ligne: 1, derniere_ligne: lignes.length }],
    lu: {
      fournisseur: NOM, adresse_fournisseur: adresse, siret: null, fournisseur_tva: TVA_UE, numero,
      date: iso(date[3], date[2], date[1]), echeance: iso(aPayer[4], aPayer[3], aPayer[2]), iban,
      total_ht: ttc / 100, total_tva: 0, total_ttc: ttc / 100,
      // Le client : son nom, son adresse et son n° de TVA (pas de SIRET imprimé).
      destinataire: { nom: nomClient, adresse: adresseClient, siret: null, siren: null, tva: tvaClient },
      // Aucun contact du vendeur n'est imprimé (la personne qui signe la facture n'est jamais recopiée) : « cherché, rien d'écrit ».
      contact_fournisseur: null,
      lignes,
    },
  };
}

/** Les pages d'un PDF → { documents, releve, pagesInconnues }. Un seul document par PDF ; aucun si la mise en page n'est pas reconnue (la lecture de tout le monde prend alors le relais). */
function lire(pages) {
  const doc = Array.isArray(pages) && pages.length ? lireDocument(pages) : null;
  return { documents: doc ? [doc] : [], releve: false, pagesInconnues: [] };
}

/**
 * Point d'entrée « règles de repères du fournisseur » (reperes.js, cadre jaune du bon) : la rangée « Pour WZ: <n°> | Date de vente: | jj.mm.aaaa ».
 * La commande et le texte du chantier de ce bon sont imprimés AILLEURS (dans les produits) : ils ne servent pas à prouver la rangée du bon, et aucun cadre de chantier n'est posé sur elle.
 * Rend { type, numero, jour, mois, commande, chantier, commandeEtChantierAilleurs }, ou null pour toute autre rangée.
 */
function rangeeDeBon(texteRangee) {
  const m = RE_BON.exec(String(texteRangee ?? '').trim());
  return m ? { type: 'BL', numero: m[1], jour: m[2], mois: m[3], commande: null, chantier: null, commandeEtChantierAilleurs: true } : null;
}

/**
 * Point d'entrée « cadres des lignes fournis par la règle du fournisseur » (reperes.js). Ce fichier repère LUI-MÊME les rangées de chaque ligne, et ne rend des cadres que si TOUT est prouvé :
 * autant de lignes dans le tableau que de lignes lues (`lignes`, sans les lignes ajoutées à la main) et, pour chaque rang, dans l'ordre, le même montant HT lu, au centime ; des rangées qui se suivent
 * sur la même page, jamais données deux fois. Un produit reçoit UN cadre qui entoure ses 4 rangées ; les frais de livraison, leur rangée et la rangée du dessous ; une éco-contribution : aucun cadre.
 * Rend Map(position → cadre), ou null (un seul contrôle qui échoue : la règle commune travaille seule, comme avant).
 */
function cadresDeLignes({ rangees, lignes, cadreDeRangee }) {
  if (!Array.isArray(rangees) || !Array.isArray(lignes) || !lignes.length || typeof cadreDeRangee !== 'function') return null;
  const t = tableau(rangees.map((r) => String(r.texte ?? '').trim()));
  if (!t) return null;
  const lues = [...lignes].sort((a, b) => Number(a.position) - Number(b.position));
  if (t.blocs.length !== lues.length || new Set(lues.map((l) => Number(l.position))).size !== lues.length) return null;
  const prises = new Set();
  const sortie = new Map();
  const r4 = (v) => Math.round(v * 10000) / 10000;
  for (const [k, b] of t.blocs.entries()) {
    const l = lues[k];
    if (!Number.isInteger(Number(l.position)) || l.montant_ht === null || l.montant_ht === undefined || l.montant_ht === '' || centiemes(b.valeur) !== cts(l.montant_ht)) return null;
    if (b.rangees.some((i) => prises.has(i) || !rangees[i] || rangees[i].page !== rangees[b.rangees[0]].page)) return null;
    b.rangees.forEach((i) => prises.add(i));
    if (!b.cadre.length) continue;
    const cadres = b.cadre.map((i) => cadreDeRangee(rangees[i]));
    if (cadres.some((c) => !c)) return null;
    const x1 = Math.min(...cadres.map((c) => c.x));
    const y1 = Math.min(...cadres.map((c) => c.y));
    const x2 = Math.max(...cadres.map((c) => c.x + c.largeur));
    const y2 = Math.max(...cadres.map((c) => c.y + c.hauteur));
    sortie.set(Number(l.position), { page: cadres[0].page, x: r4(x1), y: r4(y1), largeur: r4(x2 - x1), hauteur: r4(y2 - y1) });
  }
  return sortie;
}

const REF = 'PR F5';
const DEPUIS = '2026-12-22';
export default Object.freeze({
  id: 'dako',
  nom: 'Dako',
  sirens: Object.freeze([]),    // pas de SIREN : un vendeur d'un autre pays de l'Union européenne (liste VIDE, jamais absente)
  tvasUe: Object.freeze([TVA_UE]),   // reconnu par son n° de TVA d'un autre pays de l'Union européenne (index.js, `reconnaitFournisseur`)
  motsNom: Object.freeze([]),   // jamais par le nom
  entetes: Object.freeze([new RegExp(`^NIF européen: ${TVA_UE}$`, 'm')]),   // son n° de TVA imprimé seul sur la rangée « NIF européen: … »
  lire,
  rangeeDeBon,      // cadre jaune du bon (reperes.js)
  cadresDeLignes,   // cadres jaunes des lignes, repérés par ce fichier (reperes.js les prend tels quels)
  consigne: [
    'Consigne propre à ce fournisseur (Dako) :',
    '- Le vendeur est dans la colonne de gauche (« Vendeur: », « NIF européen: ») ; « Acheteur: » et « NIP UE » sont ceux du CLIENT. Le vendeur n\'a pas de SIRET.',
    '- Un produit est imprimé sur 4 rangées : sa désignation est le texte des rangées 3 et 4 (avec les dimensions « W: H: »), jamais la famille ni le texte de la 1re rangée.',
    '- Le n° « …/DOF » de la 1re rangée est le numéro de commande ; le nom de personne qui le suit n\'est JAMAIS recopié, dans aucun champ ; « MAISON … » est le texte du chantier.',
    '- La référence d\'une ligne est vide (aucun code d\'article n\'est imprimé). Le prix est le prix après remise (colonne « Prix ») ; « Avant remise » est le prix brut.',
    '- Chaque « éco-contribution PMCB » est une ligne à part, juste sous son produit ; le code de 7 chiffres de la rangée suivante n\'entre pas dans sa désignation.',
    '- « Pour WZ: <numéro> » est le bon de livraison (sa date : « Date de vente ») ; la liste « Document de paiement » ne donne ni ligne ni bon.',
  ].join('\n'),
  // Ce que fait ce fichier, dit simplement (lecture seule, Réglages › Lecture IA › « Règles de lecture ») : même cadre que simc.js. AUCUNE logique ne s'en sert.
  regles: Object.freeze([
    { code: 'reconnaissance', nom: 'Reconnaissance', quoi: 'Pas de SIREN (vendeur d\'un autre pays de l\'Union européenne) : reconnu par son n° de TVA, imprimé seul après « NIF européen: » ; jamais par son nom.', depuis: DEPUIS, ref: REF },
    { code: 'lecture_par_code', nom: 'Lecture par le code', quoi: 'Lues par le code, sans IA ; une rangée du tableau d\'une forme jamais vue ou des montants qui ne tombent pas juste au centime : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'nom_fixe', nom: 'Vendeur et client', quoi: 'Le vendeur est toujours écrit de la même façon, avec son n° de TVA ; le n° « NIP UE » est celui du client ; vendeur et client mal séparés : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'iban', nom: 'IBAN', quoi: 'Un seul IBAN, français, sous le n° de TVA du vendeur ; absent, d\'un autre pays ou en double : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'tva_zero', nom: 'TVA à 0 %', quoi: 'Total HT = total TTC, TVA 0 (livraison dans l\'Union européenne) ; un autre taux, une autre monnaie que l\'euro ou un avoir : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'produit_4_rangees', nom: 'Produit sur 4 rangées', quoi: 'Un produit = une ligne : sa désignation est le texte des rangées 3 et 4 (avec les dimensions), sans la famille ; la référence reste vide.', depuis: DEPUIS, ref: REF },
    { code: 'client_final', nom: 'Nom du client final', quoi: 'Le nom de personne imprimé après le numéro de commande n\'est recopié nulle part.', depuis: DEPUIS, ref: REF },
    { code: 'prix_avant_remise', nom: 'Prix avant remise', quoi: 'Le prix rangé est le prix après remise ; le prix d\'avant et la remise % sont gardés seulement si le calcul retombe sur le prix, au centime.', depuis: DEPUIS, ref: REF },
    { code: 'eco_contribution', nom: 'Éco-contribution', quoi: 'Chaque éco-contribution est une ligne à part, juste sous son produit, sans le code imprimé dessous ; leur somme doit faire le « Dont éco-contribution ».', depuis: DEPUIS, ref: REF },
    { code: 'livraison', nom: 'Livraison', quoi: 'La ligne de livraison n\'est pas un article ; sa quantité et son prix imprimés restent visibles ; « DT », dessous, n\'entre pas dans son nom.', depuis: DEPUIS, ref: REF },
    { code: 'rangs', nom: 'Rangs imprimés', quoi: 'Le n° imprimé devant un produit est son rang parmi les lignes (l\'éco-contribution prend le rang suivant) ; un rang qui ne suit pas : lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'totaux', nom: 'Totaux', quoi: 'Somme des lignes = « TOTAL EUR » = « Total à payer », au centime ; somme des quantités = celle du « TOTAL » ; sinon lecture commune.', depuis: DEPUIS, ref: REF },
    { code: 'bon', nom: 'Bon, commande, chantier', quoi: '« Pour WZ: » est le bon (date de vente) ; le n° « …/DOF » est sa commande ; « MAISON … » est le texte du chantier, proposé seulement s\'il est connu.', depuis: DEPUIS, ref: REF },
    { code: 'paiements', nom: 'Paiements déjà faits', quoi: 'La liste « Document de paiement » ne donne ni ligne, ni bon, ni total.', depuis: DEPUIS, ref: REF },
    { code: 'echeance', nom: 'Échéance', quoi: 'L\'échéance est la « date de paiement » imprimée à côté du « Total à payer ».', depuis: DEPUIS, ref: REF },
    { code: 'cadres_lignes', nom: 'Cadres jaunes des lignes', quoi: 'Ce fichier repère lui-même ses lignes : un cadre entoure les 4 rangées d\'un produit ; aucun pour une éco-contribution ; sans preuve, la règle commune.', depuis: DEPUIS, ref: REF },
    { code: 'cadre_bon', nom: 'Cadre jaune du bon', quoi: 'Le bon est surligné sur sa rangée « Pour WZ: » ; sa commande et son chantier sont imprimés ailleurs : aucun cadre de chantier sur cette rangée.', depuis: DEPUIS, ref: REF },
    { code: 'consigne_ia', nom: 'Consigne à l\'IA', quoi: 'Quand l\'IA lit ses factures, elle reçoit une consigne propre : vendeur à gauche, 4 rangées par produit, nom de personne jamais recopié, bon « WZ ».', depuis: DEPUIS, ref: REF },
  ].map(Object.freeze)),
});
