// Faux serveur d'envoi LOCAL (127.0.0.1 seulement) pour éprouver le fichier d'envoi avec la VRAIE bibliothèque : il coupe ou se tait au moment demandé. Rien ne sort de la machine.
import net from 'node:net';
import { createRequire } from 'node:module';

export const nodemailerReel = createRequire(new URL('../functions/package.json', import.meta.url))('nodemailer');

/**
 * `mode` : 'accepte' | 'coupure_des_354' | 'coupure_apres_contenu' | 'silence_pendant_contenu' | 'silence_apres_contenu' | 'muet' (aucune salutation) | 'auth_refusee' | 'sans_starttls' | 'starttls_muet'.
 * Rend { port, vu: { connexions, contenus, complets }, fermer() }.
 */
export async function fauxSmtp(mode) {
  const vu = { connexions: 0, contenus: 0, complets: 0 };
  const ouvertes = new Set();
  const serveur = net.createServer((s) => {
    vu.connexions += 1; ouvertes.add(s); s.on('close', () => ouvertes.delete(s)); s.on('error', () => {});
    if (mode === 'muet') return;
    let tampon = '';
    let contenu = false;
    let tls = false;
    s.write('220 faux\r\n');
    s.on('data', (bloc) => {
      if (tls) return;
      tampon += bloc.toString('latin1');
      if (contenu) {
        if (!tampon.includes('\r\n.\r\n')) { tampon = tampon.slice(-4); return; }
        vu.complets += 1; contenu = false; tampon = '';
        if (mode === 'coupure_apres_contenu') s.destroy();
        else if (mode !== 'silence_apres_contenu') s.write('250 pris\r\n');
        return;
      }
      for (let fin = tampon.indexOf('\r\n'); fin >= 0; fin = tampon.indexOf('\r\n')) {
        const ligne = tampon.slice(0, fin).toUpperCase(); tampon = tampon.slice(fin + 2);
        if (ligne.startsWith('EHLO')) s.write(`250-faux\r\n${mode === 'starttls_muet' ? '250-STARTTLS\r\n' : ''}250 AUTH PLAIN\r\n`);
        else if (ligne.startsWith('STARTTLS')) { if (mode === 'starttls_muet') { tls = true; s.write('220 allons-y\r\n'); } else s.write('502 non\r\n'); }
        else if (ligne.startsWith('AUTH')) s.write(mode === 'auth_refusee' ? '535 non\r\n' : '235 oui\r\n');
        else if (ligne === 'DATA') {
          contenu = true; vu.contenus += 1; tampon = ''; s.write('354 vas-y\r\n');
          if (mode === 'coupure_des_354') setTimeout(() => s.destroy(), 30);
          else if (mode === 'silence_pendant_contenu') s.pause();
          return;
        } else if (ligne === 'QUIT') s.end('221 salut\r\n');
        else s.write('250 ok\r\n');
      }
    });
  });
  await new Promise((f) => { serveur.listen(0, '127.0.0.1', f); });
  return { port: serveur.address().port, vu, fermer: () => new Promise((f) => { for (const s of ouvertes) s.destroy(); serveur.close(() => f()); }) };
}

/** La vraie bibliothèque, détournée vers le faux serveur avec des délais courts. `enClair` : sans STARTTLS (sinon l'exigence du fichier d'envoi est gardée). */
export const versFauxSmtp = (port, { enClair = true } = {}) => ({
  createTransport: (options) => nodemailerReel.createTransport({ ...options, host: '127.0.0.1', port, secure: false, ...(enClair ? { requireTLS: false, ignoreTLS: true } : {}), connectionTimeout: 4000, greetingTimeout: 700, socketTimeout: 1200 }),
});
