// Module Échéances : les PDF (contenu en base64 pour l'envoi, octets pour la lecture).
export const PDF_MAX = 10 * 1024 * 1024;

export async function enBase64(f) {
  const octets = new Uint8Array(await f.arrayBuffer());
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
}
export const octetsDeBase64 = (texte) => Uint8Array.from(atob(texte), (c) => c.charCodeAt(0));
