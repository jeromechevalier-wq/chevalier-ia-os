// Messages de console dus à l'émulateur lui-même, pas à l'appli (lus par l'afterEach de outils.js, essayés par tests/console-emulateur.test.js).

/**
 * 400 sur une session DÉJÀ ouverte du canal temps réel de l'émulateur Firestore (Listen ou Write) : l'émulateur « perd » la session qu'il vient de donner (« SID »).
 * Reproduit le 27/12/2026 sans l'appli ni navigateur : sous forte charge, ouverture puis lecture immédiate de la même session répond 400 (1 fois sur environ 7 300 ouvertures).
 * Le SDK rouvre alors une session tout seul ; les vérifications du parcours restent là pour le prouver. Les erreurs de l'appli (droits, requête) arrivent DANS le flux, en 200.
 * Restent signalés : un 400 à l'ouverture (sans SID), tout autre code, toute autre adresse.
 */
export const ERREUR_SESSION_EMULATEUR = /^Failed to load resource: the server responded with a status of 400 \(Bad Request\) \(http:\/\/127\.0\.0\.1:\d+\/google\.firestore\.v1\.Firestore\/(Listen|Write)\/channel\?\S*&SID=[\w%.-]+&\S*\)$/;
