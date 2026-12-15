// Code partagé des modules Achats : la feuille de style commune (pastilles, fenêtres, cadres), ajoutée au premier usage (index.html reste inchangé).
// (Anciennement dans fenetre-iban.js, retiré le 12/12/2026 avec la fenêtre « J'ai vérifié / J'ai appelé » des IBAN.)

/** Feuille de style commune des Achats, ajoutée au premier usage. */
export function feuilleCommune() {
  if (typeof document === 'undefined' || document.querySelector('link[data-achatscommun]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatscommun.css', import.meta.url).href;
  l.dataset.achatscommun = '1';
  document.head.append(l);
}
