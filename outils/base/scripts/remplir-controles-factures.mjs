// 138 (statut des contrôles des factures, A1a) : REMPLIR le statut de chaque facture à valider. TITULAIRE SEUL : la porte vérifie son identité et refuse toute autre personne.
// À lancer après l'installation de la migration 138 dans la base de l'espace (sauvegarde et répétition à blanc faites AVANT, comme pour toute migration).
// Aucune facture n'est modifiée : seules les lignes de `factures_controles` sont créées ou mises à jour. Rejouable : un second passage ne change rien (« inchangées »).
//
// Ce que fait le script, dans l'ordre :
//   1. ESSAI : POST /action/controles_remplir { essai: true } (transaction en lecture seule : rien ne peut s'écrire) → nombre de factures à valider et répartition des états ;
//   2. il affiche ces nombres et demande de taper OUI ;
//   3. REMPLISSAGE : POST /action/controles_remplir { essai: false } → lignes créées, changées, inchangées, demandes de la file closes.
// Comptages à faire avant / après (dans la base) : factures à valider = lignes de factures_controles ; répartition = celle de l'essai.
//
// Utilisation (aucune valeur n'est écrite ici ni affichée par le script) :
//   PORTE_URL=<adresse de la porte de la maison> ORIGINE=<adresse du site de la maison> JETON_FICHIER=<fichier privé, droits 600, avec le jeton de connexion du titulaire> \
//   node outils/base/scripts/remplir-controles-factures.mjs
// Le jeton de connexion expire au bout d'une heure : le relire juste avant.
import fs from 'node:fs';
import readline from 'node:readline/promises';

const { PORTE_URL, ORIGINE, JETON_FICHIER } = process.env;
if (!PORTE_URL || !ORIGINE || !JETON_FICHIER) {
  console.error('Il manque PORTE_URL, ORIGINE ou JETON_FICHIER (voir l\'en-tête de ce fichier).');
  process.exit(2);
}
const jeton = fs.readFileSync(JETON_FICHIER, 'utf8').trim();

async function remplir(essai) {
  const r = await fetch(new URL('/action/controles_remplir', PORTE_URL), {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}`, Origin: ORIGINE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ essai }),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    console.error(`Refus (${r.status}) : ${json?.message ?? json?.code ?? 'réponse illisible'}`);
    process.exit(1);
  }
  return json;
}

const repartition = (r) => `${r.anomalie} anomalie(s), ${r.a_verifier} à vérifier, ${r.non_controle} non contrôlée(s), ${r.aucun} sans alerte`;
const essai = await remplir(true);
console.log(`Essai : ${essai.factures} facture(s) à valider recevraient un statut (${repartition(essai)}) ; ${essai.retirees} statut(s) de factures décidées seraient retirés. Rien n'a été écrit.`);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const reponse = await rl.question('Tape OUI pour remplir le statut : ');
rl.close();
if (reponse.trim() !== 'OUI') { console.log('Rien n\'a été fait.'); process.exit(0); }
const fait = await remplir(false);
console.log(`Fait : ${fait.factures} facture(s) (${repartition(fait)}) ; ${fait.creees} ligne(s) créée(s), ${fait.changees} changée(s), ${fait.inchangees} inchangée(s), ${fait.retirees} retirée(s) (factures décidées) ; `
  + `${fait.demandes_closes} demande(s) de la file close(s).`);
