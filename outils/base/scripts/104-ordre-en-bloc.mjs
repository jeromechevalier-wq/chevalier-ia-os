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
// `--avant` : les factures acceptées AVANT ce jour (date passée, heure de Paris). Le jeton de connexion expire au bout d'une heure : le relire juste avant.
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
const fournisseur = option('--fournisseur');
if (!avant) { console.error('Donne --avant AAAA-MM-JJ.'); process.exit(2); }
const filtre = { acceptee_avant: avant, ...(fournisseur ? { fournisseur_id: fournisseur } : {}) };

const essai = await action('regles_bloc_essayer', filtre);
console.log(`Essai : ${essai.nombre} facture(s) acceptée(s) avant le ${avant}${fournisseur ? ' (ce fournisseur)' : ''} passeraient en « Traitée ». Rien n'a été écrit.`);
if (essai.nombre === 0) process.exit(0);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const reponse = await rl.question('Tape OUI pour lancer l\'ordre : ');
rl.close();
if (reponse.trim() !== 'OUI') { console.log('Rien n\'a été fait.'); process.exit(0); }
const ordre = await action('regles_bloc_marquer', { ...filtre, empreinte: essai.empreinte });
console.log(`Fait : ${ordre.nombre} facture(s) marquée(s) « Traitée ». Numéro du lot (pour annuler) : ${ordre.lot_id}`);
