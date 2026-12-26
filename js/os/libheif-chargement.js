// Chargement de la bibliothèque libheif (photos HEIC), à la demande, depuis les fichiers de l'appli seulement (assets/vendor/libheif/, jamais un autre site).
// Ici et non dans les modules Achats : eux ne font aucun appel réseau (tests/achats-coquilles.test.js, A5) ; ceci ne charge que des fichiers de l'appli.
const DOSSIER_LIBHEIF = '../../assets/vendor/libheif/';

/** Le fichier de la bibliothèque n'est pas un module : il se charge comme un script (il pose `window.libheif`). */
const chargerScript = (src) => new Promise((ok, ko) => {
  const balise = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => { balise.remove(); ko(new Error('libheif non chargée')); } });
  document.head.append(balise);
});

let libheif = null;
/** La bibliothèque prête à décoder. Un échec (réseau coupé) n'est pas gardé : l'essai suivant recharge. */
export async function chargerLibheif() {
  libheif ??= (async () => {
    const dossier = new URL(DOSSIER_LIBHEIF, import.meta.url);
    await chargerScript(new URL('libheif.js', dossier).href);
    // Son WebAssembly, posé à côté, lui est donné tout chargé (il ne sait pas l'attendre).
    const reponse = await fetch(new URL('libheif.wasm', dossier));
    if (!reponse.ok) throw new Error('libheif non chargée');
    const lib = window.libheif({ wasmBinary: await reponse.arrayBuffer() });
    return lib.ready ? lib.ready : lib;
  })();
  try { return await libheif; } catch (e) { libheif = null; throw e; }
}
