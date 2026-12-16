// 104 : LANCER L'ORDRE EN BLOC « Traitée » (moteur de règles, PR R1). JÉRÔME SEUL : la porte vérifie son identité en premier et refuse toute autre personne.
// À lancer DANS LA MÊME SÉANCE que l'installation de la migration 104 (sinon les anciennes factures acceptées s'affichent « À traiter » entre-temps).
//
// Ce que fait le script, dans l'ordre :
//   1. ESSAI : POST /action/regles_bloc_essayer (transaction en lecture seule : rien ne peut s'écrire) → nombre de factures concernées et empreinte ;
//   2. il affiche le nombre et demande de taper OUI ;
//   3. ORDRE : POST /action/regles_bloc_marquer avec la MÊME empreinte (si quelque chose a changé entre-temps, la porte refuse : « L'essai ne correspond plus ») ;
//   4. il affiche le numéro du lot (à garder : il sert à tout annuler).
// Annuler un lot : node outils/base/scripts/104-ordre-en-bloc.mjs --annuler <lot_id>
//
// Utilisation (aucune valeur n'est écrite ici ni affichée par le script) :
//   PORTE_URL=<adresse de la porte de la maison> ORIGINE=<adresse du site de la maison> JETON_FICHIER=<fichier privé, droits 600, avec le jeton de connexion de Jérôme> \
//   node outils/base/scripts/104-ordre-en-bloc.mjs --avant AAAA-MM-JJ [--fournisseur <uuid>]
//   node outils/base/scripts/104-ordre-en-bloc.mjs --toutes-restantes [--fournisseur <uuid>]
// `--avant` : les factures acceptées AVANT ce jour (date passée, heure de Paris).
// `--toutes-restantes` (migration 109, décision de Jérôme du 16/12/2026, fin du test d'une migration de client) : TOUTES les factures qui restent (acceptées ou à valider),
//   même sans BL ni chantier ; les refusées restent « Rejetée », les factures de test et celles déjà « Traitée » ne sont pas touchées. Une facture arrivée entre l'essai
//   et le OUI fait refuser l'ordre (refaire l'essai). Seules les factures dont l'AGENCE est choisie passent « Traitée » ; les autres sont exclues et comptées à part.
//   `--avant` et `--toutes-restantes` ne vont pas ensemble.
// Le jeton de connexion expire au bout d'une heure : le relire juste avant.
import fs from 'node:fs';
import readline from 'node:readline/promises';

const args = process.argv.slice(2);
const option = (nom) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };
const { PORTE_URL, ORIGINE, JETON_FICHIER } = process.env;
if (!PORTE_URL || !ORIGINE || !JETON_FICHIER) {
  console.error('Il manque PORTE_URL, ORIGINE ou JETON_FICHIER (voir l\'en-tête de ce fichier).');
  process.exit(2);
}
const jeton = fs.readFileSync(JETON_FICHIER, 'utf8').trim();

async function action(nom, corps) {
  const r = await fetch(new URL(`/action/${nom}`, PORTE_URL), {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}`, Origin: ORIGINE, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    console.error(`Refus (${r.status}) : ${json?.message ?? json?.code ?? 'réponse illisible'}`);
    process.exit(1);
  }
  return json;
}

const lot = option('--annuler');
if (lot) {
  const r = await action('regles_bloc_annuler', { lot_id: lot });
  console.log(`Lot annulé : ${r.nombre} facture(s) reviennent à leur état d'avant.`);
  process.exit(0);
}
const avant = option('--avant');
const restantes = args.includes('--toutes-restantes');
const fournisseur = option('--fournisseur');
if (avant && restantes) { console.error('Un seul filtre à la fois : --avant OU --toutes-restantes.'); process.exit(2); }
if (!avant && !restantes) { console.error('Donne --avant AAAA-MM-JJ ou --toutes-restantes.'); process.exit(2); }
const filtre = { ...(restantes ? { toutes_restantes: true } : { acceptee_avant: avant }), ...(fournisseur ? { fournisseur_id: fournisseur } : {}) };

const essai = await action('regles_bloc_essayer', filtre);
const quoi = restantes
  ? `facture(s) restante(s) (${essai.acceptees} acceptée(s), ${essai.a_valider} à valider)`
  : `facture(s) acceptée(s) avant le ${avant}`;
console.log(`Essai : ${essai.nombre} ${quoi}${fournisseur ? ' (ce fournisseur)' : ''} passeraient en « Traitée ». Rien n'a été écrit.`);
if (restantes) console.log(`Exclues : ${essai.sans_agence} facture(s) sans agence choisie (elles restent comme elles sont).`);
if (essai.nombre === 0) process.exit(0);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const reponse = await rl.question('Tape OUI pour lancer l\'ordre : ');
rl.close();
if (reponse.trim() !== 'OUI') { console.log('Rien n\'a été fait.'); process.exit(0); }
const ordre = await action('regles_bloc_marquer', { ...filtre, empreinte: essai.empreinte });
console.log(`Fait : ${ordre.nombre} facture(s) marquée(s) « Traitée ». Numéro du lot (pour annuler) : ${ordre.lot_id}`);
