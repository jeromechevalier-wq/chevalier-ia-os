// Appel de la fonction appelable `crmsqlBase` (le base des fiches des fiches : personnes, organisations, étiquettes) depuis l'application. Un seul endroit pour le mécanisme (Firebase Functions, région
// europe-west9) ; chaque module garde SA liste fermée d'actions (ex. js/modules/tresorerie/donnees-avec-qui.js) et la vérifie avant d'appeler. Le serveur contrôle le compte et la base.
// Les modules Firebase sont chargés à l'appel (et non à l'import) : la logique qui s'en sert reste importable, donc testable, sans réseau.
export async function appelerCrmsql(demande) {
  const [{ getFunctions, httpsCallable }, { app }] = await Promise.all([import('https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js'), import('./firebase.js')]);
  return (await httpsCallable(getFunctions(app, 'europe-west9'), 'crmsqlBase')(demande)).data;
}
