// La dictée gratuite du navigateur (la voix part chez l'éditeur du navigateur, le son n'est pas gardé). Rien d'autre : ni page, ni réseau à nous.

const joindre = (a, b) => (a && b ? `${a} ${b}` : a || b);

/**
 * Le texte entendu depuis le début. Certains navigateurs (Chrome Android) répètent tout ce qui précède dans chaque nouveau morceau :
 * un morceau qui commence par le texte déjà là le remplace au lieu de s'y ajouter.
 */
export function texteEntendu(resultats) {
  let t = '';
  for (const r of Array.from(resultats ?? [])) {
    const morceau = String(r?.[0]?.transcript ?? '').trim();
    t = t && morceau.toLowerCase().startsWith(t.toLowerCase()) ? morceau : joindre(t, morceau);
  }
  return t;
}

/** Ajoute ce qui vient d'être dicté au texte déjà dans le champ. */
export function ajouterDicte(base, entendu) {
  const avant = String(base ?? '').trimEnd();
  if (!entendu) return String(base ?? '');
  return joindre(avant, avant ? entendu : entendu.charAt(0).toUpperCase() + entendu.slice(1));
}

export function messageDictee(code, { iconeIphone = false } = {}) {
  if (iconeIphone && (code === 'service-not-allowed' || code === 'absente')) return 'La dictée ne marche pas depuis l’icône sur iPhone : ouvre la page dans Safari, ou tape ton texte.';
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Le micro est bloqué : autorise-le dans les réglages.';
  if (code === 'network') return 'La dictée a besoin du réseau : tape ton texte.';
  if (code === 'absente') return 'La dictée n’existe pas dans ce navigateur : tape ton texte.';
  return 'Je n’ai pas compris : redis-le, ou tape ton texte.';
}

/** La page est-elle ouverte depuis l'icône d'un iPhone ou d'un iPad ? */
export const depuisIconeIphone = () => globalThis.navigator?.standalone === true;

/**
 * Une dictée à la fois. `surTexte(entendu)` à chaque morceau, `surFin()` quand elle s'arrête (seule ou non), `surErreur(message)`.
 * `demarrer()` rend faux (et dit pourquoi) si le navigateur ne sait pas faire. `arreter()` attend les derniers mots.
 */
export function creerDictee({ surTexte, surFin = () => {}, surErreur = () => {} }) {
  let reco = null;
  let fini = Promise.resolve();
  const dire = (code) => surErreur(messageDictee(code, { iconeIphone: depuisIconeIphone() }));
  return {
    get active() { return reco !== null; },
    demarrer() {
      if (reco) return true;
      const Reconnaissance = window.SpeechRecognition ?? window.webkitSpeechRecognition;
      if (!Reconnaissance) { dire('absente'); return false; }
      const r = new Reconnaissance();
      r.lang = 'fr-FR';
      r.continuous = true;
      r.interimResults = true;
      let entendu = '';
      let erreur = false;
      let terminer;
      fini = new Promise((ok) => { terminer = ok; });
      const fin = () => {
        if (reco !== r) return;
        reco = null;
        if (!entendu && !erreur) dire('no-speech');
        terminer();
        surFin();
      };
      r.onresult = (e) => { if (reco !== r) return; entendu = texteEntendu(e.results); surTexte(entendu); };
      r.onerror = (e) => { if (e?.error === 'aborted') return; erreur = true; dire(e?.error); };
      r.onend = fin;
      r.fin = fin;
      reco = r;
      try { r.start(); } catch { reco = null; dire('not-allowed'); terminer(); return false; }
      return true;
    },
    arreter() {
      const r = reco;
      if (!r) return Promise.resolve();
      try { r.stop(); } catch { r.fin(); }
      const attente = setTimeout(() => r.fin(), 3000); // un navigateur qui ne dit jamais « fini »
      return fini.then(() => clearTimeout(attente));
    },
    abandonner() {
      const r = reco;
      reco = null;
      try { r?.abort(); } catch { /* déjà arrêtée */ }
    },
  };
}
