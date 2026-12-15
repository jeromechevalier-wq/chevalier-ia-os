// Le lecteur de PDF vit désormais dans le dossier commun (achatscommun/pdf-lecteur.js) : le Prévisionnel s'en sert aussi, et aucun module n'en exige un autre (règle du 05/11/2026).
// Ce fichier garde l'ancien chemin (Factures et Courrier l'importent d'ici) : même fonction, même comportement.
export { creerZonePdf } from '../achatscommun/pdf-lecteur.js';
