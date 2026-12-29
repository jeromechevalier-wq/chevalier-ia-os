// Tests D : contrôles statiques (manifeste, icônes, service worker, versions, domaines, firebase.json).
import './_fiche-essai.js'; // chantier 0 : fiche reglages_maison des essais (comptes d'avant), branchée en mémoire sur le serveur
import { avecProjet } from './_reglages-maison-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fichiersDeSerie } from './series.js';

const RACINE = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');
const json = (chemin) => JSON.parse(lire(chemin));

/**
 * Décision prise seul (23/11/2026) : exception de test pour le fichier ECharts figé, verrouillée par empreinte.
 * Ce fichier minifié (code d'un tiers, Apache 2.0) contient des adresses http(s) et des mots comme `limit(` : il est écarté des contrôles de texte
 * (D2, D4), mais le test « D2c » échoue si son contenu change (empreinte SHA-256) ou si un autre fichier JavaScript prend sa place dans son dossier.
 */
const FICHIER_ECHARTS = 'assets/vendor/echarts/echarts.esm.min.js';
const EMPREINTE_ECHARTS = '28515f26aa57f87eb1e4ed4eb446927eaf329b5f5e02b4bfd4b0264fea40d1da';

/**
 * Décision prise seul (25/11/2026, PR 8b) : même exception pour la bibliothèque pdf.js (lecteur de PDF de la page Examiner des factures), figée par empreinte.
 * Deux fichiers JavaScript minifiés d'un tiers (Apache 2.0), copiés sans modification depuis le paquet npm officiel « pdfjs-dist@6.4.299 » (renommés de .mjs en .js : tout serveur les sert comme du JavaScript).
 * Ils contiennent des adresses http(s) écrites comme texte : écartés des contrôles de texte (D2, D4), mais le test « D2d » échoue si leur contenu change ou si un autre fichier JavaScript s'ajoute dans leur dossier.
 */
const FICHIERS_PDFJS = {
  'assets/vendor/pdfjs/pdf.min.js': 'bccc24ea711db8e44503629519904a5292d73b9daaa214bbe7cdcc282b0f4259',
  'assets/vendor/pdfjs/pdf.worker.min.js': '145d2dd3ab0c86151011dba95acfa2d5336e2accd59388ea43dbee0efddaaec6',
};
/** Décodeurs d'images en WebAssembly du même paquet (scans CCITT / JBIG2, JPEG 2000, couleurs ICC ; 16/12/2026), verrouillés eux aussi par leur empreinte. */
const FICHIERS_PDFJS_WASM = {
  'assets/vendor/pdfjs/wasm/jbig2.wasm': '466f45c2a61a698152fb5400c27e56ff2ceb73dcb71fde3fc366a502308eaab0',
  'assets/vendor/pdfjs/wasm/openjpeg.wasm': '95e5002597af0824004aa57b1900fe019715db389e37640b1e58395e42f00cc5',
  'assets/vendor/pdfjs/wasm/qcms_bg.wasm': '663d86126d5f5fcb1c61490f94353e2a8375660b8c5498ab3ebab5a34b08800e',
};

/** Même exception pour libheif (photos HEIC, LGPL 3, 25/12/2026) : fichier d'un tiers copié sans modification du paquet npm « libheif-js@1.23.7 », figé par empreinte. */
const FICHIER_LIBHEIF = 'assets/vendor/libheif/libheif.js';
const EMPREINTE_LIBHEIF = 'ec22b8b60ac056c354d476168e5e27e8f7db92250a0b6f607a96e52ff11db926';
const EMPREINTE_LIBHEIF_WASM = '9bf5bc3831018db9c8a44772afe4bdd4580d958564284178de141985606e3ede';

/** Fichiers de l'appli publiée (hors tests, docs, ressources, dépôt). */
function fichiersAppli(dossier = '', liste = []) {
  for (const nom of readdirSync(join(RACINE, dossier))) {
    const rel = join(dossier, nom);
    if (rel.split(sep).join('/') === FICHIER_ECHARTS || rel.split(sep).join('/') === FICHIER_LIBHEIF || Object.hasOwn(FICHIERS_PDFJS, rel.split(sep).join('/'))) continue;
    if (/^(\.|node_modules$|tests$|docs$|wiki$|ressources$|outils$|scripts$|functions$|functions-plateforme$)/.test(nom)) continue;
    if (statSync(join(RACINE, rel)).isDirectory()) fichiersAppli(rel, liste);
    else liste.push(rel);
  }
  return liste;
}

function taillePng(chemin) {
  const b = readFileSync(join(RACINE, chemin));
  assert.equal(b.toString('ascii', 1, 4), 'PNG', `${chemin} n'est pas un PNG`);
  return { largeur: b.readUInt32BE(16), hauteur: b.readUInt32BE(20) };
}

describe('D1 Manifeste, icônes, service worker, versions', () => {
  test('D1 manifest.webmanifest valide (nom, nom court, standalone, couleurs du thème sombre)', () => {
    const m = json('manifest.webmanifest');
    assert.equal(m.name, 'Chevalier IA OS');
    assert.equal(m.short_name, 'Chevalier OS');
    assert.equal(m.display, 'standalone');
    assert.equal(m.theme_color, '#1b1a1e');
    assert.equal(m.background_color, '#1b1a1e');
    assert.ok(m.start_url);
  });
  test('D1 icônes 192, 512, maskable et apple touch présentes aux bonnes tailles', () => {
    const m = json('manifest.webmanifest');
    const tailles = m.icons.map((i) => i.sizes);
    assert.ok(tailles.includes('192x192'));
    assert.ok(tailles.includes('512x512'));
    assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
    for (const i of m.icons) {
      assert.ok(existsSync(join(RACINE, i.src)), i.src);
      const { largeur, hauteur } = taillePng(i.src);
      assert.equal(`${largeur}x${hauteur}`, i.sizes, i.src);
    }
    assert.deepEqual(taillePng('assets/icons/apple-touch-icon.png'), { largeur: 180, hauteur: 180 });
    const html = lire('index.html');
    assert.match(html, /<link rel="apple-touch-icon" href="assets\/icons\/apple-touch-icon.png">/);
    assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
    assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  });
  test('D1 aucun service worker enregistré ni mise en cache de fichiers par l’appli', () => {
    for (const f of fichiersAppli().filter((x) => /\.(js|html)$/.test(x))) {
      const t = lire(f);
      assert.doesNotMatch(t, /serviceWorker\s*\.\s*register|caches\s*\.\s*open|importScripts/, f);
    }
    assert.ok(!existsSync(join(RACINE, 'sw.js')) && !existsSync(join(RACINE, 'service-worker.js')));
  });
  test('D1 versions identiques dans version.json et js/os/version.js (2.62.0)', () => {
    const v = json('version.json').version;
    const m = /VERSION = '([^']+)'/.exec(lire('js/os/version.js'));
    assert.equal(v, '2.62.0');
    assert.equal(m[1], v);
  });
  test('A1 le schéma d\'architecture de la Console n\'écrit que des mots permis (liste blanche, dépôt public, 27/11/2026)', async () => {
    // Tous les textes affichés sont dans schema-textes.js ; schema.js n'écrit aucun texte lui-même (aucune chaîne avec majuscule ou accent).
    const { TEXTES_SCHEMA } = await import(new URL('../js/modules/console/schema-textes.js', import.meta.url));
    const PERMIS = new Set(('architecture schéma d chevalier ia os app est une un maison immeuble avec appartement par client en construction et autre à '
      + 'venir chaque bâtiment a son nuage de données le mcp va droit au n8n tourne sur serveur part firestore tes tiroir espace cloud sql les factures '
      + 'ta tu testes tout ici premier l automatisations téléphone grue pointillés figé détails projets serveurs sont dans second cerveau '
      + 'chantier avenir 1 2 3 autres service réglages vps hostinger commun').split(' ')); // « autres » et « service » : textes fixes du registre de la Console (28/11/2026) ; « réglages », « vps », « hostinger » : retouche AR du 28/11/2026 (VPS Hostinger : décision de Jérôme, exception au garde-fou 5)
    const textes = [];
    const parcourir = (v) => { if (typeof v === 'string') textes.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(parcourir); };
    parcourir(TEXTES_SCHEMA);
    const horsListe = [...new Set(textes.flatMap((t) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter((m) => m && !PERMIS.has(m)))];
    assert.deepEqual(horsListe, [], 'mots hors de la liste blanche du schéma');
    const code = lire('js/modules/console/schema.js').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1'); // commentaires (pas le « // » d'une adresse)
    const chaines = [...code.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).filter((c) => c !== 'xMidYMin meet' && /[A-ZÀ-ÿ]/.test(c)); // seule valeur SVG à majuscules
    assert.deepEqual(chaines, [], 'texte écrit dans schema.js au lieu de schema-textes.js');
  });
  test('D1 portraits réduits (512 px de large au plus)', () => {
    for (const p of ['assets/charles-portrait.png', 'assets/jerome-portrait.png']) {
      assert.ok(taillePng(p).largeur <= 512, p);
    }
  });
});

/** Seules exceptions ClickSend du code de l'appli : deux liens du tableau de bord (aide « SMS entrants » et page de recharge), CHACUN exact et dans le seul fichier des Réglages Rendez-vous (liens affichés, jamais chargés ni appelés). */
const LIENS_CLICKSEND_AUTORISES = Object.freeze({
  'https://dashboard.clicksend.com/messaging-settings/sms/inbound-sms': 'js/modules/rdv/reglages.js',
  'https://dashboard.clicksend.com/portal/billing#add-credit': 'js/modules/rdv/reglages.js',
});
function lienAideClickSendAutorise(url, fichier) {
  return Object.hasOwn(LIENS_CLICKSEND_AUTORISES, url) && LIENS_CLICKSEND_AUTORISES[url] === fichier;
}

describe('D2b les liens ClickSend de Réglages > Rendez-vous ne sont que des liens affichés', () => {
  test('D2b reglages.js : aucun fetch( ni import( ; chaque constante de lien ne sert que dans lienExterne, l’aperçu des alertes ou l’exemple du modèle', () => {
    const source = lire('js/modules/rdv/reglages.js');
    assert.doesNotMatch(source, /\bfetch\s*\(|\bimport\s*\(|XMLHttpRequest|sendBeacon/);
    for (const nom of ['LIEN_RECHARGE_CLICKSEND', 'LIEN_REGLES_SMS_ENTRANTS']) {
      const usages = source.split('\n').filter((l) => l.includes(nom) && !new RegExp(`^(?:const|let) ${nom} =`).test(l.trim()) && !/^\s*\/\//.test(l));
      assert.ok(usages.length > 0, nom);
      for (const l of usages) assert.match(l, /lienExterne\(|lienRecharge: |lien: type === 'alerte-solde-bas'|\{ href: /, `${nom} : ${l.trim().slice(0, 120)}`);
    }
  });
});

describe('D2c exception ECharts figée', () => {
  test('D2c le fichier ECharts est exactement celui verrouillé par son empreinte, et seul ce fichier JavaScript est dans son dossier', () => {
    const octets = readFileSync(join(RACINE, FICHIER_ECHARTS));
    assert.equal(createHash('sha256').update(octets).digest('hex'), EMPREINTE_ECHARTS);
    assert.ok(lire('assets/vendor/echarts/LISEZMOI.txt').includes(EMPREINTE_ECHARTS), 'LISEZMOI.txt doit citer la même empreinte');
    assert.deepEqual(readdirSync(join(RACINE, 'assets/vendor/echarts')).filter((n) => /\.m?js$/.test(n)), ['echarts.esm.min.js']);
    for (const f of ['LICENSE', 'NOTICE', 'LICENSE-d3']) assert.ok(existsSync(join(RACINE, 'assets/vendor/echarts', f)), f);
    assert.ok(!fichiersAppli().includes(FICHIER_ECHARTS));
  });
});

describe('D2d exception pdf.js figée', () => {
  test('D2d les deux fichiers pdf.js sont exactement ceux verrouillés par leur empreinte, seuls fichiers JavaScript de leur dossier, avec licence et note de version', () => {
    for (const [chemin, empreinte] of Object.entries(FICHIERS_PDFJS)) {
      assert.equal(createHash('sha256').update(readFileSync(join(RACINE, chemin))).digest('hex'), empreinte, chemin);
      assert.ok(lire('assets/vendor/pdfjs/LISEZMOI.txt').includes(empreinte), `LISEZMOI.txt doit citer l'empreinte de ${chemin}`);
    }
    assert.deepEqual(readdirSync(join(RACINE, 'assets/vendor/pdfjs')).filter((n) => /\.m?js$/.test(n)).sort(), ['pdf.min.js', 'pdf.worker.min.js']);
    assert.ok(existsSync(join(RACINE, 'assets/vendor/pdfjs/LICENSE')));
    assert.match(lire('assets/vendor/pdfjs/LISEZMOI.txt'), /pdfjs-dist@6\.4\.299/);
    for (const f of fichiersAppli()) assert.ok(!Object.hasOwn(FICHIERS_PDFJS, f), f);
  });
  test('D2d les décodeurs WebAssembly de pdf.js sont exactement ceux verrouillés par leur empreinte, seuls fichiers de code de leur dossier, avec leurs licences', () => {
    for (const [chemin, empreinte] of Object.entries(FICHIERS_PDFJS_WASM)) {
      assert.equal(createHash('sha256').update(readFileSync(join(RACINE, chemin))).digest('hex'), empreinte, chemin);
      assert.ok(lire('assets/vendor/pdfjs/LISEZMOI.txt').includes(empreinte), `LISEZMOI.txt doit citer l'empreinte de ${chemin}`);
    }
    const dossier = readdirSync(join(RACINE, 'assets/vendor/pdfjs/wasm'));
    assert.deepEqual(dossier.filter((n) => !/^LICENSE_/.test(n)).sort(), ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm']);
    for (const l of ['LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_QCMS', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG', 'LICENSE_PDFJS_QCMS']) assert.ok(dossier.includes(l), l);
    // Le lecteur les indique à pdf.js : sans wasmUrl, les scans CCITT / JBIG2 s'ouvrent en page blanche.
    assert.match(lire('js/modules/achatscommun/pdf-lecteur.js'), /getDocument\(\{ url, wasmUrl: DOSSIER_WASM \}\)/);
    assert.match(lire('js/modules/achatscommun/pdf-lecteur.js'), /new URL\('\.\.\/\.\.\/\.\.\/assets\/vendor\/pdfjs\/wasm\/', import\.meta\.url\)/);
  });
});

describe('D2e exception libheif figée', () => {
  test('D2e le fichier libheif est exactement celui verrouillé par son empreinte, seul fichier JavaScript de son dossier, avec ses licences et sa note de version', () => {
    assert.equal(createHash('sha256').update(readFileSync(join(RACINE, FICHIER_LIBHEIF))).digest('hex'), EMPREINTE_LIBHEIF);
    assert.ok(lire('assets/vendor/libheif/LISEZMOI.txt').includes(EMPREINTE_LIBHEIF), 'LISEZMOI.txt doit citer la même empreinte');
    assert.equal(createHash('sha256').update(readFileSync(join(RACINE, 'assets/vendor/libheif/libheif.wasm'))).digest('hex'), EMPREINTE_LIBHEIF_WASM);
    assert.ok(lire('assets/vendor/libheif/LISEZMOI.txt').includes(EMPREINTE_LIBHEIF_WASM), 'LISEZMOI.txt doit citer l’empreinte du WebAssembly');
    assert.match(lire('assets/vendor/libheif/LISEZMOI.txt'), /libheif-js@1\.23\.7/);
    assert.deepEqual(readdirSync(join(RACINE, 'assets/vendor/libheif')).filter((n) => /\.m?js$/.test(n)), ['libheif.js']);
    for (const f of ['LICENSE', 'LICENSE-libheif-js']) assert.ok(existsSync(join(RACINE, 'assets/vendor/libheif', f)), f);
    assert.ok(!fichiersAppli().includes(FICHIER_LIBHEIF));
  });
  test('D2e le chargement de libheif ne vise que les fichiers de l’appli : un seul fetch, adresse depuis import.meta.url et DOSSIER_LIBHEIF, aucun « http »', () => {
    const s = lire('js/os/libheif-chargement.js');
    assert.match(s, /const DOSSIER_LIBHEIF = '\.\.\/\.\.\/assets\/vendor\/libheif\/';/);
    assert.match(s, /const dossier = new URL\(DOSSIER_LIBHEIF, import\.meta\.url\);/);
    assert.equal(s.match(/\bfetch\s*\(/g).length, 1);
    assert.match(s, /fetch\(new URL\('libheif\.wasm', dossier\)\)/);
    assert.match(s, /chargerScript\(new URL\('libheif\.js', dossier\)\.href\)/);
    assert.doesNotMatch(s, /http/i);
  });
});

describe('D2 Aucune ressource externe hors Google', () => {
  test('D2 exception du lien d’aide ClickSend : l’adresse exacte, dans un seul fichier ; ailleurs ou prolongée, elle reste refusée', () => {
    const lien = 'https://dashboard.clicksend.com/messaging-settings/sms/inbound-sms';
    assert.equal(lienAideClickSendAutorise(lien, 'js/modules/rdv/reglages.js'), true);
    assert.equal(lienAideClickSendAutorise(lien, 'js/modules/rdv/fiche.js'), false, 'même lien dans un second fichier');
    assert.equal(lienAideClickSendAutorise(lien, 'js/modules/devis/logique.js'), false);
    assert.equal(lienAideClickSendAutorise('https://rest.clicksend.com/v3/sms/send', 'js/modules/rdv/reglages.js'), false, 'l’API d’envoi, même dans le bon fichier');
    assert.equal(lienAideClickSendAutorise(`${lien}/x`, 'js/modules/rdv/reglages.js'), false, 'lien prolongé');
    assert.equal(lienAideClickSendAutorise('https://dashboard.clicksend.com/', 'js/modules/rdv/reglages.js'), false, 'autre page du tableau de bord');
    // lien de recharge (15/11/2026) : exact, dans le même fichier seulement
    const recharge = 'https://dashboard.clicksend.com/portal/billing#add-credit';
    assert.equal(lienAideClickSendAutorise(recharge, 'js/modules/rdv/reglages.js'), true);
    for (const faux of [recharge.replace('#add-credit', ''), `${recharge}2`, `${recharge}/x`, `${recharge}?a=1`, recharge.replace('https', 'http'), recharge.replace('billing', 'billing2')]) assert.equal(lienAideClickSendAutorise(faux, 'js/modules/rdv/reglages.js'), false, faux);
    for (const f of ['js/modules/rdv/fiche.js', 'js/modules/rdv/logique.js', 'functions/src/coeur/sms-direct.js']) assert.equal(lienAideClickSendAutorise(recharge, f), false, `recharge dans ${f}`);
  });
  test('D2 seules les adresses gstatic.com (SDK Firebase 12.19.0) sont chargées par le code', () => {
    const autorise = /^https:\/\/(www\.gstatic\.com\/firebasejs\/12\.19\.0\/|[a-z0-9.-]*googleapis\.com|apis\.google\.com|accounts\.google\.com|lucide\.dev)/;
    for (const f of fichiersAppli().filter((x) => /\.(js|html|css|webmanifest)$/.test(x))) {
      const t = lire(f);
      for (const [url] of t.matchAll(/https?:\/\/[^\s'"`)<>]+/g)) {
        // Espaces de noms SVG, émulateurs locaux, liens saisis par l'utilisateur (modèle ${url}) : pas des ressources.
        if (url.startsWith('http://www.w3.org/') || url.startsWith('http://127.0.0.1') || url.includes('${')) continue;
        // Adresses écrites en texte (prompts à coller dans Claude Code, exemples et validation des champs GitHub et Dossier, lien vers l'OS) :
        // jamais chargées. Le parcours D2 dans le navigateur vérifie qu'aucune requête ne part vers ces sites.
        if (/^https:\/\/(github\.com\/|drive\.google\.com\/drive\/|chevalier-ia-(os|app)\.web\.app)/.test(url) && /logique\.js$|lanceurs\.js$/.test(f)) continue;
        // Adresse stable du PDF d'un devis écrite dans les Documents de l'affaire (27/10/2026) : les deux sites de l'application, en texte, jamais chargés (devis/pdf.js).
        if (/^https:\/\/chevalier-ia-(os|app)\.web\.app$/.test(url) && /modules\/devis\/pdf\.js$/.test(f)) continue;
        // Page Réglages > Déploiement (25/10/2026) : liens de réparation (mode d'emploi dans docs/ sur GitHub, console Google), affichés comme liens, jamais chargés.
        if (/^https:\/\/(github\.com\/jeromechevalier-wq\/chevalier-ia-os\/blob\/main\/docs\/|console\.cloud\.google\.com\/)/.test(url) && /deploiement\.js$/.test(f)) continue;
        // Module Réseaux sociaux (11/11/2026) : lien « Ouvrir Buffer » (nouvel onglet, rel noopener), jamais chargé.
        if (url === 'https://publish.buffer.com' && f === 'js/modules/reseauxsociaux/logique.js') continue;
        // Module Rendez-vous (15/11/2026) : lien d'aide « Inbound Rules » du tableau de bord ClickSend (nouvel onglet, rel noopener), jamais chargé ni appelé.
        if (lienAideClickSendAutorise(url, f)) continue;
        // Devis 0.2.0 (mot M8 choisi par Jérôme le 29/11/2026) : texte gris d'exemple du champ adresse de la page produit, jamais chargé.
        if (url === 'https://www.fournisseur.fr/produit' && f === 'js/modules/devisbase/fiche-article.js') continue;
        assert.match(url, autorise, `${f} : ${url}`);
      }
      assert.doesNotMatch(t, /fonts\.googleapis\.com|cdn\.jsdelivr|unpkg\.com|cdnjs/, f);
    }
  });
  test('D2 le SDK Firebase est figé en 12.19.0 partout', () => {
    for (const f of fichiersAppli().filter((x) => x.endsWith('.js'))) {
      for (const [, v] of lire(f).matchAll(/firebasejs\/([\d.]+)\//g)) assert.equal(v, '12.19.0', f);
    }
  });
  test('D2 polices servies localement', () => {
    const css = lire('css/tokens.css');
    for (const p of ['poppins-500', 'poppins-700', 'be-vietnam-pro-400', 'be-vietnam-pro-500', 'be-vietnam-pro-600', 'be-vietnam-pro-700']) {
      assert.ok(css.includes(`../assets/fonts/${p}.woff2`), p);
      assert.ok(existsSync(join(RACINE, `assets/fonts/${p}.woff2`)), p);
    }
  });
});

describe('D3 firebase.json, en têtes, indexation', () => {
  const fb = json('firebase.json');
  test('D3 tests/, docs/, wiki/, outils/, scripts/, functions/, README.md (et ressources/) non publiés', () => {
    const ignore = fb.hosting.ignore;
    for (const x of ['tests/**', 'docs/**', 'wiki/**', 'README.md', 'CLAUDE.md', 'ressources/**', 'outils/**', 'scripts/**', 'functions/**', '**/node_modules/**', '**/.*']) assert.ok(ignore.includes(x), x);
  });
  test('D3 en têtes de sécurité présents', () => {
    const tous = fb.hosting.headers.find((h) => h.source === '**').headers;
    const cle = (k) => tous.find((h) => h.key === k)?.value;
    assert.equal(cle('X-Robots-Tag'), 'noindex, nofollow');
    assert.equal(cle('X-Content-Type-Options'), 'nosniff');
    assert.equal(cle('Referrer-Policy'), 'strict-origin-when-cross-origin');
    // Position et micro ouverts à notre seule page depuis la saisie des visites (accord du 25/12/2026) ; la caméra reste fermée (les photos passent par le sélecteur de l'appareil).
    assert.match(cle('Permissions-Policy'), /camera=\(\).*geolocation=\(self\).*microphone=\(self\)/);
  });
  test('D3 Cache-Control : no-cache pour html, js, css, json, manifeste ; cache long pour polices et images', () => {
    const noCache = fb.hosting.headers.find((h) => /html\|js\|css\|json\|webmanifest/.test(h.source));
    assert.equal(noCache.headers.find((h) => h.key === 'Cache-Control').value, 'no-cache');
    const long = fb.hosting.headers.find((h) => /woff2/.test(h.source));
    assert.match(long.source, /png/);
    assert.match(long.headers.find((h) => h.key === 'Cache-Control').value, /max-age=31536000/);
  });
  test('D3 émulateurs Auth 9099 et Firestore 8080, règles déclarées', () => {
    assert.equal(fb.emulators.auth.port, 9099);
    assert.equal(fb.emulators.firestore.port, 8080);
    assert.equal(fb.firestore.rules, 'firestore.rules');
    assert.equal(json('.firebaserc').projects.default, 'chevalier-ia-os');
  });
  test('D3 plateforme clients : alias plateforme, règles « tout refusé » séparées, CRM inchangé et fichiers non publiés', () => {
    const rc = json('.firebaserc');
    assert.equal(rc.projects.default, 'chevalier-ia-os');
    assert.equal(rc.projects.plateforme, 'chevalier-ia-app');
    assert.equal(json('firebase.plateforme.json').firestore.rules, 'firestore.plateforme.rules');
    const r = lire('firestore.plateforme.rules').replace(/\/\/.*$/gm, '');
    assert.match(r, /allow read, write: if false;/);
    assert.ok(!/if\s+(true|request)/.test(r), 'aucune autorisation dans les règles de départ');
    for (const x of ['firestore.plateforme.rules', 'firebase.plateforme.json']) assert.ok(fb.hosting.ignore.includes(x), x);
  });
  test('D3 robots.txt interdit tout et meta robots noindex', () => {
    assert.match(lire('robots.txt'), /User-agent: \*\s+Disallow: \//);
    assert.match(lire('index.html'), /<meta name="robots" content="noindex">/);
  });
  test('D3 firestore.rules identiques à la section 11.4 du cahier des charges 2.0 (étendues à l’étape 4 du serveur MCP)', () => {
    const cahier = lire('docs/cahier-des-charges-v2.0.md');
    const bloc = /\*\*Règles Firestore\*\*[\s\S]*?```\n([\s\S]*?)```/.exec(cahier)[1];
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    assert.equal(norm(lire('firestore.rules')), norm(bloc));
    assert.match(lire('firestore.rules'), /match \/\{collection\}\/\{document=\*\*\}/); // joker : couvre les collections de l'appli, hors celles du serveur
  });
  test('D3 configuration Firebase et comptes autorisés conformes à la section 11.3', () => {
    const cahier = lire('docs/cahier-des-charges-v2.0.md');
    const bloc = /\(`js\/os\/firebase-config\.js`\) :\n\s*```js\n([\s\S]*?)```/.exec(cahier)[1];
    const norm = (t) => t.replace(/\s+/g, ' ').trim();
    assert.equal(norm(lire('js/os/firebase-config.js')), norm(bloc));
  });
  test('D3 arborescence de la section 13 respectée ; fichiers du module CRM de la version 1.0.0 retirés', () => {
    const attendus = [
      'index.html', 'manifest.webmanifest', 'version.json', 'robots.txt', 'firebase.json', '.firebaserc', 'firestore.rules', '.gitignore', 'README.md',
      'css/tokens.css', 'css/os.css', 'css/crm.css', 'js/main.js',
      ...['firebase-config', 'firebase', 'auth', 'router', 'shell', 'modules', 'objectifs', 'celebrations', 'version', 'pwa', 'ui'].map((f) => `js/os/${f}.js`),
      ...['index', 'donnees', 'logique', 'accueil', 'personnes', 'organisations', 'affaires', 'fiche-personne', 'fiche-organisation', 'fiche-affaire', 'activites', 'reglages', 'export', 'lanceurs'].map((f) => `js/modules/crm/${f}.js`),
      'js/os/journal.js', 'js/os/journal-donnees.js', // le Journal est un écran de la coque depuis le 11/11/2026 (js/modules/crm/journal.js n'existe plus)
      'assets/charles-portrait.png', 'assets/jerome-portrait.png', 'docs/cahier-des-charges-v2.0.md', 'docs/pipedrive-reference.md',
      'tests/package.json', 'tests/regles.test.js', 'tests/logique.test.js', '.github/workflows/firebase-hosting.yml',
    ];
    for (const f of attendus) assert.ok(existsSync(join(RACINE, f)), f);
    for (const f of ['fiche', 'kanban', 'liste']) assert.ok(!existsSync(join(RACINE, `js/modules/crm/${f}.js`)), `js/modules/crm/${f}.js (version 1.0.0) doit avoir disparu`);
    assert.ok(readdirSync(join(RACINE, 'assets/fonts')).length >= 6);
    assert.ok(readdirSync(join(RACINE, 'tests/e2e')).some((f) => f.endsWith('.spec.js')));
  });
  test('D3 déploiement GitHub : action officielle, canal live, projet et secret attendus', () => {
    const yml = lire('.github/workflows/firebase-hosting.yml');
    assert.match(yml, /FirebaseExtended\/action-hosting-deploy@[0-9a-f]{40} # v0/);
    assert.doesNotMatch(yml, /repoToken/);
    assert.match(yml, /persist-credentials: false/);
    assert.match(yml, /permissions:\s*\n\s*contents: read\s*\n\s*actions: read/);
    assert.match(yml, /channelId: live/);
    assert.match(yml, /projectId: chevalier-ia-os/);
    assert.match(yml, /secrets\.FIREBASE_SERVICE_ACCOUNT_CHEVALIER_IA_OS/);
    assert.match(yml, /branches:\s*\n\s*- main/);
  });
  test('D3 package.json uniquement dans tests/ et functions/ (aucun à la racine)', () => {
    assert.ok(!existsSync(join(RACINE, 'package.json')));
    assert.ok(existsSync(join(RACINE, 'functions/package.json')));
  });
});

describe('D4 Requêtes Firestore, ancienne collection, règles', () => {
  const sources = () => fichiersAppli().filter((x) => /^js\/.*\.js$/.test(x));

  test('D4 aucune requête composite : pas de orderBy (sauf le tri du journal sur un seul champ), une seule condition where par requête, jamais de plage', () => {
    // Seule exception : la lecture du journal (js/os/journal-donnees.js, lireJournal), un tri sur UN champ sans aucune condition, servi par l'index automatique.
    const FICHIER_JOURNAL = 'js/os/journal-donnees.js';
    const donnees = lire(FICHIER_JOURNAL);
    const debut = donnees.indexOf('export async function lireJournal');
    const journal = donnees.slice(debut, donnees.indexOf('\n}\n', debut));
    // Seconde exception (chantier 14) : l'historique des automatisations (n8n) lit les 300 dernières exécutions, triées sur UN champ, sans condition.
    const FICHIER_AUTOMATISATIONS = 'js/modules/automatisations/donnees.js';
    const requeteWorkflows = "query(collection(db, chemin('executions')), orderBy('startedAt', 'desc'), limit(NB_MAX_EXECUTIONS))";
    const donneesWorkflows = lire(FICHIER_AUTOMATISATIONS);
    assert.ok(donneesWorkflows.includes(requeteWorkflows), 'automatisations : tri sur le seul champ startedAt, avec limite');
    assert.equal((donneesWorkflows.match(/\borderBy\s*\(/g) || []).length, 1);
    assert.ok(debut > 0 && /orderBy\('date', 'desc'\)/.test(journal), 'lireJournal trie sur le seul champ date');
    assert.doesNotMatch(journal, /\bwhere\s*\(/, 'lireJournal : aucune condition en plus du tri');
    // Troisième exception (village rangé par chaque utilisateur, 27/11/2026) : la lecture des maisons est bornée (limit seul, sans tri ni condition : aucun index).
    const FICHIER_VILLAGE = 'js/os/village-donnees.js';
    const requeteVillage = 'query(dossier(), limit(LECTURE_MAX))';
    const donneesVillage = lire(FICHIER_VILLAGE);
    assert.ok(donneesVillage.includes(requeteVillage), 'village : lecture bornée, sans tri ni condition');
    assert.match(donneesVillage, /LECTURE_MAX = 200\b/);
    for (const f of sources()) {
      const t = f === FICHIER_JOURNAL ? donnees.replace(journal, '') : f === FICHIER_AUTOMATISATIONS ? donneesWorkflows.replace(requeteWorkflows, '')
        : f === FICHIER_VILLAGE ? donneesVillage.replace(requeteVillage, '') : lire(f);
      assert.doesNotMatch(t, /\borderBy\s*\(/, `${f} : orderBy`);
      assert.doesNotMatch(t, /\blimit\s*\(/, `${f} : limit`);
      for (const [requete] of t.matchAll(/query\s*\([^;]*?\)\s*,/gs)) {
        const nombre = (requete.match(/\bwhere\s*\(/g) || []).length;
        assert.ok(nombre <= 1, `${f} : requête avec ${nombre} conditions : ${requete.slice(0, 80)}`);
      }
      for (const [, op] of t.matchAll(/where\s*\([^,]+,\s*['"]([^'"]+)['"]/g)) assert.equal(op, '==', `${f} : opérateur ${op}`);
    }
  });

  test('D4 aucun appel à la collection crm_prospects de la version 1.0.0 dans le code publié', () => {
    for (const f of sources()) assert.doesNotMatch(lire(f), /crm_prospects/, f);
  });

  test('D4 les collections lues ou écrites sont celles du cahier', () => {
    const attendues = new Set(['crm_personnes', 'crm_organisations', 'crm_affaires', 'crm_activites', 'crm_notes', 'crm_evenements', 'crm_parametres', 'os_objectifs', 'os_objectifs_saisies', 'os_kpi', 'os_kpi_saisies', 'crm_audit', 'crm_audit_avant', 'projets_projets', 'projets_taches', 'projets_modeles']); // + journal et copies (audit de l'écran) ; projets : module Projets (couverts par le joker des règles)
    const trouvees = new Set();
    for (const f of sources()) for (const [, nom] of lire(f).matchAll(/['"`]((?:crm|os|projets)_[a-z_]+)['"`]/g)) trouvees.add(nom);
    for (const nom of trouvees) assert.ok(attendues.has(nom), `collection inattendue : ${nom}`);
    for (const nom of attendues) assert.ok(trouvees.has(nom), `collection jamais utilisée : ${nom}`);
  });

  test('D4 firestore.rules : un seul joker, réservé aux deux comptes vérifiés, qui exclut explicitement les trois collections du serveur (journal et copies : lus et complétés par l’appli, jamais modifiés ni supprimés)', () => {
    const r = lire('firestore.rules');
    assert.equal((r.match(/match \/\{collection\}\/\{document=\*\*\}/g) || []).length, 1);
    assert.doesNotMatch(r, /match \/\{document=\*\*\}/, 'plus de joker nu : il couvrirait aussi les collections du serveur');
    assert.equal((r.match(/function compteAutorise/g) || []).length, 1);
    assert.match(r, /email_verified == true/);
    // Chantier 0 (25/11/2026) : les comptes ne sont plus écrits dans les règles, ils sont lus dans la fiche reglages_maison/maison (un seul get(), dans une fonction d'aide).
    assert.match(r, /function reglagesMaison\(\) \{\s+return get\(\/databases\/\$\(database\)\/documents\/reglages_maison\/maison\)\.data;\s+\}/);
    assert.equal((r.match(/\bget\(\/databases\//g) || []).length, 1, 'une seule lecture de document dans tout le fichier : celle de reglagesMaison()');
    assert.match(r, /return get\(\/databases\/\$\(database\)\/documents\/reglages_maison\/maison\)\.data;/);
    assert.match(r, /request\.auth\.token\.email in reglagesMaison\(\)\.get\('comptes_autorises', \[\]\)/);
    assert.match(r, /request\.auth\.token\.email in reglagesMaison\(\)\.get\('comptes_jerome_seul', \[\]\)/);
    assert.doesNotMatch(r.replace(/\/\/.*$/gm, ''), /@/, 'aucune adresse e-mail dans les règles');
    assert.match(r, /!\(collection in \['sauvegarde_client', 'console_filet', 'pilotage_parametres', 'crm_audit', 'crm_audit_avant', 'mcp_limites', 'mcp_oauth', 'plateforme_cles', 'tableaudebord_indicateurs', 'tableaudebord_releves', 'tableaudebord_demandes', 'automatisations_propositions', 'devis_devis', 'devis_compteurs', 'devis_articles', 'rdv_messages', 'rdv_parametres', 'crm_actions_lancements', 'devis_vocabulaire', 'documents_stockes', 'devis_habitudes', 'devis_usage_articles', 'reseauxsociaux_mesures', 'base_parametres', 'reglages_maison', 'village_utilisateurs', 'village_gains', 'devisbase_signaux'\]\)/); // + le signal du catalogue de Devis 0.2.0 (28/11/2026, match dédié : lecture seule, tests de règles C13) // + la fiche des réglages de la maison (chantier 0, 25/11/2026 : jamais lue ni écrite par le joker) // + le réglage du module Pilotage (serveur seulement, placé juste après console_filet), les SMS et les réglages du module Rendez-vous (15/11/2026, match dédiés : tests de règles C3), les relevés des posts (12/11/2026), les fiches des fichiers de l'onglet « Documents » (28/10/2026), les devis, leur compteur et le bordereau (24/10/2026), le journal des demandes d'e-mail (25/10/2026) : règles propres, voir devis-regles.test.js
    for (const t of ['tableaudebord_indicateurs', 'tableaudebord_releves', 'tableaudebord_demandes', 'automatisations_propositions']) {
      assert.match(r, new RegExp(`match /${t}/\\{id\\} \\{\\s+allow read: if compteAutorise\\(\\);\\s+allow write: if false;`), `${t} : lecture seule pour l'écran`);
    }
    assert.match(r, /match \/plateforme_cles\/\{id\} \{\s+allow read, write: if false;/); // clés de la porte : fermées à tout navigateur
    // journal : lu par l'appli, ajout seul (à son nom, canal « ecran »), jamais modifié ni supprimé
    assert.match(r, /match \/crm_audit\/\{id\} \{\s+allow read: if compteAutorise\(\);\s+allow create: if compteAutorise\(\)\s+&& request\.resource\.data\.via == 'ecran'\s+&& request\.resource\.data\.acteur == request\.auth\.token\.email;\s+allow update, delete: if false;/);
    assert.match(r, /match \/crm_audit_avant\/\{id\} \{\s+allow read: if compteAutorise\(\);\s+allow create: if compteAutorise\(\) && request\.resource\.data\.expireAt is timestamp;\s+allow update, delete: if false;/);
    assert.match(r, /match \/mcp_limites\/\{id\} \{\s+allow read, write: if false;/);
    assert.match(r, /match \/mcp_oauth\/\{id\} \{\s+allow read, write: if false;/);
    assert.match(r, /match \/sauvegarde_client\/\{id\} \{\s+allow read, write: if false;/); // état de la sauvegarde du client : serveur seulement
  });

  test('D4 aucun secret dans le dépôt (secret OAuth Google, jeton de rafraîchissement ou d’accès, jeton MCP, clé privée)', () => {
    const motifs = [/GOCSPX-[A-Za-z0-9_-]{20,}/, /\b1\/\/0[A-Za-z0-9_-]{30,}/, /ya29\.[A-Za-z0-9_-]{20,}/, /\bcia_[A-Za-z0-9_-]{40,}/, /-----BEGIN (RSA |EC )?PRIVATE KEY-----/];
    const parcourir = (dossier = '', liste = []) => {
      for (const nom of readdirSync(join(RACINE, dossier))) {
        if (nom === 'node_modules' || nom === '.git') continue;
        const rel = join(dossier, nom);
        if (statSync(join(RACINE, rel)).isDirectory()) parcourir(rel, liste);
        else if (/\.(js|html|css|json|md|yml|yaml|rules|webmanifest|txt)$/.test(nom)) liste.push(rel);
      }
      return liste;
    };
    for (const f of parcourir()) {
      const t = lire(f);
      for (const m of motifs) assert.doesNotMatch(t, m, `${f} contient un secret (${m})`);
    }
  });

  test('D4 le code publié (appli) n’utilise ni Cloud Function ni Cloud Storage : le serveur MCP vit dans functions/, jamais publié', () => {
    // Exceptions : le module Devis (quatre fonctions de transition), le module Automatisations (n8n) appelle trois fonctions du serveur (rafraîchir, renommer, décider d'une proposition), et la veille en appelle une seule,
    // `veille` (ajouter un lien collé, lancer un résumé : 2026-10-15), et le tableau de bord en appelle une seule, `tableaudebordSaisir`
    // (saisir une date ou une valeur : le serveur contrôle, écrit et journalise) ; aucun Cloud Storage.
    const AVEC_FONCTIONS = ['js/modules/automatisations/donnees.js', 'js/modules/veille/donnees.js', 'js/modules/reseauxsociaux/donnees.js', 'js/modules/reseauxsociaux/import-actions.js', 'js/modules/tableaudebord/donnees.js', 'js/os/crmsql-appel.js', 'js/os/mon-espace-donnees.js', 'js/modules/devis/donnees.js', 'js/os/deploiement-ecran.js', 'js/os/mode-test-donnees.js', 'js/modules/crm/fichiers-donnees.js', 'js/modules/rdv/donnees.js', 'js/modules/console/donnees.js', 'js/modules/pilotage/donnees.js', 'js/os/base-reglages-donnees.js', 'js/os/village-or.js', 'js/modules/devisbase/donnees.js', 'js/modules/visites/donnees.js'];
    for (const f of fichiersAppli().filter((x) => /\.js$/.test(x))) {
      const t = AVEC_FONCTIONS.includes(f) ? lire(f).replaceAll(/getFunctions|httpsCallable|firebase-functions\.js/g, '') : lire(f);
      assert.doesNotMatch(t, /firebase-functions|firebase-storage|getStorage|httpsCallable/, f);
    }
    // D2b (19/12/2026) : le répertoire des fiches (case « Bénéficiaire / Payeur » de la Trésorerie) : UNE seule fonction appelable, `crmsqlBase`, appelée d'un seul fichier, js/os/crmsql-appel.js (les modules gardent leur liste fermée d'actions).
    const crmsql = lire('js/os/crmsql-appel.js');
    assert.deepEqual([...crmsql.matchAll(/httpsCallable\(getFunctions\(app, 'europe-west9'\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['crmsqlBase']);
    // Visites (26/12/2026, écrans du bureau) : DEUX fonctions appelables d'un seul fichier, `visitesBase` (liste fermée d'actions dans ce fichier) et `visitesPdf` (le PDF d'une visite, PR B).
    assert.deepEqual([...lire('js/modules/visites/donnees.js').matchAll(/httpsCallable\(getFunctions\(app, 'europe-west9'\), '([A-Za-z]+)'[,)]/g)].map((m) => m[1]), ['visitesBase', 'visitesPdf']);
    // Onglet « Documents » (28/10/2026) : trois fonctions seulement, jamais Cloud Storage (le navigateur n'y accède pas) ; leur nom est écrit en dur dans le fichier.
    assert.deepEqual([...lire('js/modules/crm/fichiers-donnees.js').matchAll(/appeler\('([A-Za-z]+)'/g)].map((m) => m[1]).sort(), ['documentDeposer', 'documentLien', 'documentRenommer', 'documentSupprimer']);
    const appels = [...lire('js/modules/automatisations/donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(appels)].sort(), ['automatisationsAdmin', 'automatisationsDecider', 'automatisationsRafraichir', 'automatisationsRenommer']); // Admin : compte de Jérôme seulement (vue de tous les propriétaires) ; Decider : valider, refuser ou relancer une proposition de l'écran « À valider » (le serveur revérifie tout)
    // Module Devis (24/10/2026) : les transitions d'un devis (finaliser, changer de statut, nouvelle version, archiver, supprimer) et l'historique des envois passent par le serveur ; le seul httpsCallable du fichier lit son nom dans une table fixe.
    const donneesDevis = lire('js/modules/devis/donnees.js');
    assert.deepEqual([...donneesDevis.matchAll(/'(devis[A-Za-z]+)'/g)].map((m) => m[1]).sort(), ['devisArchiver', 'devisChangerStatut', 'devisChoisirAffaire', 'devisEnregistrerEnvoi', 'devisFinaliser', 'devisMarquerTest', 'devisModifierDestinataires', 'devisNouvelleVersion', 'devisPdf', 'devisPdfLien', 'devisPreparerEmail', 'devisPreparerEmailEtat', 'devisSupprimer']);
    assert.equal((donneesDevis.match(/httpsCallable\(/g) || []).length, 1, 'un seul appel de fonction dans le fichier');
    // Module Rendez-vous (14/11/2026) : deux fonctions du serveur seulement (l'état du branchement, et l'envoi de SMS demandé par un clic) ; le navigateur ne parle jamais à n8n ni au fournisseur de SMS.
    const donneesRdv = lire('js/modules/rdv/donnees.js');
    assert.deepEqual([...donneesRdv.matchAll(/'(rdv[A-Za-z]+)'/g)].map((m) => m[1]).sort(), ['rdvConnexionSms', 'rdvEnvoyer', 'rdvEtat']);
    assert.equal((donneesRdv.match(/httpsCallable\(/g) || []).length, 1, 'un seul appel de fonction dans le fichier');
    const appelsVeille = [...lire('js/modules/veille/donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(appelsVeille, ['veille']);
    const appelsReseaux = [...lire('js/modules/reseauxsociaux/donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(appelsReseaux, ['reseauxsociauxBuffer']); // Réseaux sociaux (11/11/2026) : lecture de Buffer par le serveur, en lecture seule ; la fonction n'est pas branchée chez les clients (tests/ecarts-fonctions.test.js)
    const appelsTableau = [...lire('js/modules/tableaudebord/donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(appelsTableau, ['tableaudebordSaisir']); // saisir une date ou une valeur à l'écran : le serveur contrôle, écrit et journalise
    assert.deepEqual([...lire('js/modules/reseauxsociaux/import-actions.js').matchAll(/httpsCallable\(getFunctions\(app, 'europe-west9'\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['reseauxsociauxBoite']); // Réseaux sociaux, écran Import (11/11/2026) : l'état de la boîte mail (arrivé ou non + lien), lecture seule côté serveur
    const donneesPilotage = lire('js/modules/pilotage/donnees.js'); // Pilotage (23/11/2026) : une seule fonction du serveur, `pilotageLire` (lecture, et export des réglages) ; l'écran n'appelle jamais `pilotageEnregistrerReglages`
    assert.deepEqual([...donneesPilotage.matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['pilotageLire']);
    assert.doesNotMatch(donneesPilotage, /pilotageEnregistrerReglages/);
    assert.equal((donneesPilotage.match(/httpsCallable\(/g) || []).length, 1, 'un seul appel de fonction dans le fichier');
    const appelsEspace = [...lire('js/os/mon-espace-donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual([...lire('js/os/deploiement-ecran.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['deploiementVerifier']); // Réglages > Déploiement (25/10/2026) : contrôles du serveur, lecture seule
    assert.deepEqual([...lire('js/os/mode-test-donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['modeTestSupprimer']); // Réglages > Mes tests (mode test, PR 4) : aperçu et suppression des éléments de test, par le serveur
    assert.deepEqual([...lire('js/os/base-reglages-donnees.js').matchAll(/httpsCallable\(fonctions\(\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['baseAccorderAcces']); // Réglages > Connexion à la base (24/11/2026) : donner ou retirer l'accès d'un compte, Jérôme seul (le serveur recontrôle l'identité)
    assert.deepEqual(appelsEspace, ['espaceReglages']); // « Mon espace » (2.10.2) : fonction appelée par la coque, pour les éditeurs d'un client
    // Coque : seuls mon-espace-donnees.js (espaceReglages) et deploiement-ecran.js (deploiementVerifier, 25/10/2026, lecture seule) appellent une fonction.
    assert.deepEqual([...lire('js/os/village-or.js').matchAll(/httpsCallable\(getFunctions\(app, 'europe-west9'\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['villageOr']); // Or du village (27/11/2026, étape 6a) : une seule fonction, villageOr (le serveur revérifie et crédite)
    // C15 Devis 0.2.0 (PR 3a, 28/11/2026) : le catalogue ne parle au serveur que par la fonction `devisBase` (lecture : lister_articles, lister_familles), un seul appel dans le fichier.
    const donneesDevisBase = lire('js/modules/devisbase/donnees.js');
    assert.deepEqual([...donneesDevisBase.matchAll(/httpsCallable\(getFunctions\(app, 'europe-west9'\), '([A-Za-z]+)'\)/g)].map((m) => m[1]), ['devisBase']);
    assert.equal((donneesDevisBase.match(/httpsCallable\(/g) || []).length, 1, 'un seul appel de fonction dans le fichier');
    for (const f of fichiersAppli().filter((x) => /^js\/os\/.*\.js$/.test(x) && !['js/os/mon-espace-donnees.js', 'js/os/deploiement-ecran.js', 'js/os/mode-test-donnees.js', 'js/os/base-reglages-donnees.js', 'js/os/village-or.js', 'js/os/crmsql-appel.js'].includes(x))) assert.doesNotMatch(lire(f), /httpsCallable|firebase-functions/, `${f} : seuls mon-espace-donnees.js et deploiement-ecran.js appellent une fonction`);
  });
});

describe('D6 Modules : chaque appel à un module de données existe', () => {
  // Les modules de données importent le SDK Firebase par une adresse web : on ne peut pas les charger ici, on vérifie donc par le texte
  // que chaque `X.nom` utilisé dans les écrans (X = alias d'un `import * as X from './donnees.js'`) est bien exporté par ce module.
  // Comprend aussi `export { a, b };` (le CRM ré-exporte executer, lireJournal et lireCopieJournal de la coque, 11/11/2026).
  const exportes = (chemin) => new Set([
    ...[...lire(chemin).matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]),
    ...[...lire(chemin).matchAll(/^export\s*\{([^}]*)\}\s*;/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean)),
  ]);
  test('D6 les écrans des modules n’appellent que des fonctions exportées par les modules de données qu’ils importent', () => {
    const fichiers = fichiersAppli().filter((x) => /^js\/modules\/.*\.js$/.test(x));
    let verifies = 0;
    for (const f of fichiers) {
      const t = lire(f);
      for (const [, alias, source] of t.matchAll(/import \* as (\w+) from '(\.{1,2}\/[^']*donnees\.js)'/g)) {
        const chemin = join(f, '..', source).replace(/\\/g, '/');
        const attendus = exportes(chemin);
        for (const [, nom] of t.matchAll(new RegExp(`\\b${alias}\\.([A-Za-z_$][\\w$]*)`, 'g'))) {
          assert.ok(attendus.has(nom), `${f} : ${alias}.${nom} n'est pas exporté par ${chemin}`);
          verifies += 1;
        }
      }
    }
    assert.ok(verifies > 200, `trop peu d'appels vérifiés (${verifies})`);
  });
  test('D6 un module de l’OS a toujours demarrer, arreter et afficher (la coquille les appelle à la connexion, à la déconnexion et à chaque route)', () => {
    for (const f of fichiersAppli().filter((x) => /^js\/modules\/[^/]+\/index\.js$/.test(x))) {
      for (const nom of ['demarrer', 'arreter', 'afficher']) assert.ok(exportes(f).has(nom), `${f} : ${nom} manquant`);
    }
  });
});

describe('D5 Serveur MCP (étape 2) : déploiement, versions figées, sécurité', () => {
  const fb = json('firebase.json');
  const pkg = json('functions/package.json');
  const fichiersFonctions = (dossier = 'functions/src', liste = []) => {
    for (const nom of readdirSync(join(RACINE, dossier))) {
      const rel = join(dossier, nom);
      if (statSync(join(RACINE, rel)).isDirectory()) fichiersFonctions(rel, liste);
      else if (nom.endsWith('.js')) liste.push(rel);
    }
    return liste;
  };

  test('D5 Node 22, modules ES, dépendances figées (aucun ^ ni ~) et package-lock.json présent', () => {
    assert.equal(pkg.engines.node, '22');
    assert.equal(pkg.type, 'module');
    assert.ok(existsSync(join(RACINE, 'functions/package-lock.json')));
    for (const [nom, v] of Object.entries(pkg.dependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, `${nom} : ${v}`);
    assert.equal(fb.functions[0].runtime, 'nodejs22');
    assert.equal(fb.functions[0].source, 'functions');
  });
  test('D5 la fonction mcp : Paris, 3 instances au plus, invocation publique, pas de CORS', () => {
    const t = lire('functions/src/index.js');
    assert.match(t, /export const mcp = onRequest/);
    assert.match(t, /region: 'europe-west9'/);
    assert.match(t, /maxInstances: 3/);
    assert.match(t, /invoker: 'public'/);
    assert.match(t, /cors: false/);
  });
  test('D5 la fonction porte : Paris, 3 instances au plus, invocation publique, pas de CORS, compte de service dédié', () => {
    const t = lire('functions/src/index.js');
    const bloc = t.slice(t.indexOf('export const porte = onRequest'));
    assert.match(bloc, /region: 'europe-west9'/);
    assert.match(bloc, /maxInstances: 3/);
    assert.match(bloc, /invoker: 'public'/);
    assert.match(bloc, /cors: false/);
    assert.match(bloc, /serviceAccount: compteDeService\('porte-serveur'\)/); // B1 : adresse complète dans le projet courant ; valeurs exactes de chevalier-ia-os / -app : maison-comptes-de-service.test.js
    assert.match(bloc, /creerGestionnairePorteCrm\(\)/);
  });
  test('D5 la fonction tourne avec un compte de service dédié, jamais avec le compte par défaut du projet', () => {
    const t = lire('functions/src/index.js');
    assert.match(t, /serviceAccount: compteDeService\('mcp-serveur'\)/); // B1 : adresse complète dans le projet courant ; valeurs exactes de chevalier-ia-os / -app : maison-comptes-de-service.test.js
    assert.doesNotMatch(t, /compute@developer|appspot\.gserviceaccount/);
  });
  test('D5 /mcp est réécrit vers le service Cloud Run « mcp » de Paris, et functions/ n’est pas publié', () => {
    const vers = { serviceId: 'mcp', region: 'europe-west9' };
    assert.deepEqual(fb.hosting.rewrites, [
      { source: '/espace/**', destination: '/espace/index.html' }, // lien court d'un client de la plateforme (chantier 5)
      { source: '/mcp', run: vers },
      { source: '/.well-known/oauth-protected-resource', run: vers },
      { source: '/.well-known/oauth-protected-resource/mcp', run: vers },
      { source: '/.well-known/oauth-authorization-server', run: vers },
      { source: '/oauth/**', run: vers },
      { source: '/assistant', run: vers }, // seconde adresse, en lecture seule (26/12/2026)
      { source: '/.well-known/oauth-protected-resource/assistant', run: vers },
      { source: '/.well-known/oauth-authorization-server/assistant', run: vers },
      { source: '/porte', run: { serviceId: 'porte', region: 'europe-west9' } },
      { source: '/depot/**', run: { serviceId: 'depotdocument', region: 'europe-west9' } }, // lien d'envoi temporaire d'un fichier (17/11/2026)
      { source: '/tableau-de-bord', run: { serviceId: 'tableaudebord', region: 'europe-west9' } },
    ]);
    assert.ok(fb.hosting.ignore.includes('functions/**'));
    assert.equal(fb.emulators.functions.port, 5001);
  });
  test('D5 workflow : Node 22, dépendances installées avec npm ci, fonctions déployées AVANT Hosting, identifiants dans un fichier temporaire supprimé', () => {
    const yml = lire('.github/workflows/firebase-hosting.yml');
    assert.match(yml, /node-version: 22/);
    assert.match(yml, /npm ci --prefix functions/);
    assert.match(yml, /firebase-tools@15\.32\.0 deploy --only functions --project chevalier-ia-os --non-interactive --force/);
    assert.ok(yml.indexOf('deploy --only functions') < yml.indexOf('FirebaseExtended/action-hosting-deploy@'), 'fonctions avant Hosting');
    assert.match(yml, /GOOGLE_APPLICATION_CREDENTIALS/);
    assert.match(yml, /trap 'rm -f "\$fichier"' EXIT/);
    assert.match(yml, /umask 077/);
  });
  test('D5 workflow : le secret du compte de service n’est jamais affiché ; seule l’adresse du compte l’est (diagnostic)', () => {
    const yml = lire('.github/workflows/firebase-hosting.yml');
    assert.match(yml, /JSON\.parse\(process\.env\.COMPTE_DE_SERVICE\)\.client_email/);
    assert.doesNotMatch(yml, /(echo|cat|printenv|console\.log\([^)]*)\s*[^\n]*\$\{\{\s*secrets\./);
    assert.doesNotMatch(yml, /private_key/);
  });
  test('D5 workflow « Publier les règles » : manuel seulement, règles Firestore seulement, clé temporaire supprimée, aucun secret affiché', () => {
    const yml = lire('.github/workflows/publier-regles.yml');
    assert.match(yml, /on:\s*\n\s*workflow_dispatch:\s*\n/);
    assert.doesNotMatch(yml, /^\s*(push|schedule|pull_request|workflow_run):/m);
    assert.match(yml, /permissions:\s*\n\s*contents: read/);
    assert.match(yml, /firebase-tools@15\.32\.0 deploy --only firestore:rules --project chevalier-ia-os --non-interactive/);
    assert.doesNotMatch(yml, /--only[^\n]*(functions|hosting)/);
    assert.match(yml, /secrets\.FIREBASE_SERVICE_ACCOUNT_CHEVALIER_IA_OS/);
    assert.match(yml, /GOOGLE_APPLICATION_CREDENTIALS/);
    assert.match(yml, /trap 'rm -f "\$fichier"' EXIT/);
    assert.match(yml, /umask 077/);
    assert.match(yml, /firebaserules\.admin/);
    assert.match(yml, /JSON\.parse\(process\.env\.COMPTE_DE_SERVICE\)\.client_email/);
    assert.doesNotMatch(yml, /private_key/);
    assert.equal(JSON.parse(lire('firebase.json')).firestore.rules, 'firestore.rules');
    assert.ok(existsSync(join(RACINE, 'firestore.rules')));
  });
  test('D5 le jeton n’est jamais lu ailleurs que dans l’en-tête Authorization (ni adresse, ni corps) et seules des empreintes sont comparées', () => {
    const g = lire('functions/src/mcp/gestionnaire.js');
    assert.match(g, /req\.headers\.authorization/);
    assert.doesNotMatch(g, /req\.query|req\.url|searchParams/);
    assert.match(lire('functions/src/securite/jetons.js'), /timingSafeEqual/);
  });
  test('D8 codes de suppression : securite/codes.js ne touche que la collection mcp_codes (jamais les données du CRM, l\'audit, les limites ni OAuth) et n\'écrit nulle part ailleurs', () => {
    const t = lire('functions/src/securite/codes.js');
    assert.deepEqual([...new Set(t.match(/\bC\.\w+/g))], ['C.codes']);
    assert.doesNotMatch(t, /crm_|projets_|mcp_oauth|mcp_limites|plateforme_cles|COLLECTIONS_ECRITES/);
    assert.match(lire('functions/src/coeur/donnees.js'), /codes: 'mcp_codes'/);
    assert.doesNotMatch(t, /firebase-admin|getFirestore|\.collection\(/);
  });
  test('D8 OAuth : seules les routes lisent l’adresse de la requête (jamais pour un jeton) ; le magasin n’a aucune notion de requête ; aucun secret ni jeton dans le code OAuth', () => {
    assert.doesNotMatch(lire('functions/src/oauth/magasin.js'), /\breq\b|\bres\b|headers/);
    assert.doesNotMatch(lire('functions/src/oauth/identite-google.js'), /\breq\b|\bres\b/);
    for (const f of fichiersFonctions().filter((x) => x.includes('/oauth/'))) {
      assert.doesNotMatch(lire(f), /crm_|projets_|COLLECTIONS\b/, `${f} : le code OAuth n’écrit que dans mcp_oauth, jamais dans les données du CRM`);
    }
    assert.match(lire('functions/src/oauth/config.js'), /COLLECTION_OAUTH = 'mcp_oauth'/);
    const routeur = lire('functions/src/oauth/routeur.js');
    assert.doesNotMatch(routeur, /req\.query|req\.headers\.authorization/);
    assert.match(routeur, /req\.headers\.origin/, 'la route du consentement exige l’origine de l’appli');
    for (const f of fichiersFonctions().filter((x) => x.includes('/oauth/'))) {
      assert.doesNotMatch(lire(f), /cia_[A-Za-z0-9_-]{40,}|GOCSPX-|client_secret|-----BEGIN/, f);
    }
  });
  test('D8 OAuth : le téléphone reçoit le profil décidé par Jérôme (complet, 09/10/2026), 30 jours glissants, code de 60 s, accès d’une heure, adresses de retour de Claude seulement', async () => {
    const c = await import('../functions/src/oauth/config.js');
    assert.equal(c.PROFIL_OAUTH, 'complet');
    assert.deepEqual({ ...c.DUREES }, { codeS: 60, accesS: 3600, connexionJours: 30 });
    assert.deepEqual(c.REDIRECTIONS_AUTORISEES, ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']);
    assert.equal(await avecProjet('chevalier-ia-os', () => c.ressource()), 'https://chevalier-ia-os.web.app/mcp'); // chantier 0 : déduite du projet, identique chez Jérôme
  });
  test('D5 le code des fonctions n’enregistre jamais de jeton, d’en-tête ni de paramètre (aucun console.log direct, journal à liste blanche)', () => {
    for (const f of fichiersFonctions()) {
      if (f.endsWith('journaux.js')) continue;
      assert.doesNotMatch(lire(f), /console\.(log|info|error|warn|debug)|logger\./, f);
    }
  });
  test('D5 le code des fonctions ne référence pas l’ancienne collection crm_prospects', () => {
    for (const f of fichiersFonctions()) assert.doesNotMatch(lire(f), /crm_prospects/, f);
  });
  test('D5 le guide sécurité et pannes existe et couvre les interrupteurs d’urgence, les secrets et les versions figées', () => {
    const t = lire('docs/securite-et-pannes.md');
    for (const mot of ["Interrupteurs d'urgence", 'Où sont les secrets', 'Versions figées', 'MCP_JETONS', 'porte dérobée', 'Contrôle trimestriel']) assert.ok(t.includes(mot), mot);
  });
  test('D5 le playbook de déploiement d’un serveur MCP existe et liste API, rôles et erreurs rencontrées', () => {
    const t = lire('docs/playbook-mcp-firebase.md');
    for (const mot of ['eventarc.googleapis.com', 'cloudbilling.googleapis.com', 'Administrateur Cloud Functions', 'Utilisateur du compte de service', '--force', 'Default compute service account', 'Liste de contrôle']) assert.ok(t.includes(mot), mot);
  });
  test('D5 étape 3 : la copie de logique.js est préparée avant chaque déploiement (predeploy), ignorée par git, et le script ne dépend de rien', () => {
    assert.deepEqual(fb.functions[0].predeploy, ['node "$PROJECT_DIR/scripts/preparer-fonctions.js"']);
    assert.match(lire('.gitignore'), /^functions\/partage\/$/m);
    assert.equal(fb.functions[0].ignore, undefined, 'liste d’exclusion par défaut de l’outil (node_modules, .git) : functions/partage/ est bien envoyé au déploiement');
    assert.doesNotMatch(lire('scripts/preparer-fonctions.js'), /^import .* from '(?!node:)/m);
  });
  test('D5 étape 6 : les règles des projets sont copiées aussi, avec leur import du CRM réécrit, et le serveur les utilise', () => {
    const script = lire('scripts/preparer-fonctions.js');
    assert.match(script, /js['"], ['"]modules['"], ['"]projets['"], ['"]logique\.js/);
    assert.match(script, /projets\.js/);
    assert.match(script, /\.\.\/crm\/logique\.js/);
    assert.doesNotMatch(lire('js/modules/projets/logique.js'), /from '(?!\.\.\/crm\/(?:logique|recherche-texte)\.js')[^']*'/, 'les règles des projets n’importent que celles du CRM et la comparaison commune des recherches (copiées avec elles)');
    const metier = lire('functions/src/coeur/metier.js');
    assert.match(metier, /import \* as PL from '\.\.\/\.\.\/partage\/projets\.js'/);
    assert.match(metier, /L\.planChangerEtape\b/);
    assert.match(metier, /L\.planMarquerPerdue\b/);
    assert.doesNotMatch(metier, /AvecExtraction|planExtraireProjet/, 'X2 le serveur ne connaît plus l’extraction de valeur');
  });
  test('X2 aucun fichier de l’application ni du serveur ne mentionne encore l’extraction de valeur (hors anciennes données lues telles quelles)', () => {
    const interdit = /AvecExtraction|planExtraireProjet|extractionActive|extractionDuProjet|extractionDeLAffaire|creerExtraction|extraire_valeur_projet|extractionValeur|NATURES_PROJET|badge-nature/;
    for (const f of [...fichiersAppli().filter((x) => /^js\/.*\.js$/.test(x)), 'functions/src/coeur/metier.js', 'functions/src/coeur/lecture.js', 'functions/src/clients/gestionnaire.js', 'functions/src/mcp/outils/ecriture.js', 'functions/src/mcp/outils/lecture.js', 'css/projets.css']) {
      assert.doesNotMatch(lire(f), interdit, f);
    }
  });
  test('D5 étapes 3 et 4 : les tests des fonctions préparent la copie, puis lancent jetons, protocole, lecture, écriture avec audit et Firestore (émulateur)', () => {
    const scripts = json('tests/package.json').scripts;
    assert.equal(scripts['test:fonctions'], 'npm run preparer && node lancer-serie.js fonctions');
    const fonctions = fichiersDeSerie('fonctions');
    for (const f of ['jetons', 'mcp', 'lecture', 'lecture-firestore', 'ecriture', 'ecriture-firestore', 'ecriture-outils', 'essai-ecriture']) assert.ok(fonctions.includes(`${f}.test.js`), f);
    assert.match(scripts.tous, /test:fonctions/);
  });
  test('D5 outils/creer-jeton.js existe et ne contient aucun jeton', () => {
    assert.ok(existsSync(join(RACINE, 'outils/creer-jeton.js')));
    assert.doesNotMatch(lire('outils/creer-jeton.js'), /cia_[A-Za-z0-9_-]{40,}/);
  });
  test('D6 étape 4 : la fonction branche les plafonds de débit (sans eux, aucun frein) et passe par le moteur d’écriture avec audit', () => {
    const index = lire('functions/src/index.js');
    assert.match(index, /creerLimiteur\(\{ donnees \}\)/);
    assert.match(index, /creerGestionnaire\(\{ magasin, donnees, limiteur, oauth, stockage: stockageDuProjet, sortieEmail: sortieN8nDevis, pilotage: \(\) => assistantPilotage, achats: \(\) => \(\{ \.\.\.assistantAchats, rechercher: rechercheDeLAssistant\(rechercheAchats\) \}\), outilsAchats: OUTILS_ACHATS, courrier: \(\) => assistantCourrier, outilsCourrier: OUTILS_COURRIER, tresorerie: \(\) => serviceTresoreriePorte, outilsTresorerie: OUTILS_TRESORERIE, devisBase: \(\) => serviceDevisBase, outilsDevisBase: OUTILS_DEVISBASE, visites: \(\) => assistantVisites, outilsVisites: OUTILS_VISITES, echeances: \(\) => gestesEcheances, outilsEcheances: OUTILS_ECHEANCES, temoin: \(\) => serviceTemoinPorte, outilsTemoin: OUTILS_TEMOIN, enEssaiGabarit: \(\) => enModeEssai\(\), lienDepot: true \}\)/); // stockage : dépôt de texte de l'onglet Documents (28/10/2026) ; supprimer un brouillon ne touche jamais aux fichiers
    assert.match(index, /creerRouteurOauth\(\{ donnees, verifierIdToken: creerVerificateurIdentite\(\) \}\)/);
    const g = lire('functions/src/mcp/gestionnaire.js');
    assert.match(g, /executerEcritures/);
    assert.match(g, /limiteur\?\.requete/);
    assert.match(g, /limiteur\?\.reserver/);
  });
  test('D6 étape 4 : les outils de suppression et de restauration sont réservés au profil complet, tous les outils d’écriture à ecriture et complet', () => {
    const suppr = lire('functions/src/mcp/outils/suppression.js');
    assert.match(suppr, /const PROFILS = \['complet'\];/);
    const ecr = lire('functions/src/mcp/outils/ecriture.js');
    assert.match(ecr, /const PROFILS = \['ecriture', 'complet'\];/);
    assert.doesNotMatch(ecr, /'lecture'|lecteur/);
    assert.doesNotMatch(lire('functions/src/mcp/outils/lecture.js'), /creer_|modifier_|supprimer_|restaurer/);
  });
  test('D6 étape 4 : les outils et les actions métier n’accèdent jamais directement à Firestore (ni SDK d’administration, ni écriture hors moteur)', () => {
    for (const f of ['functions/src/mcp/outils/ecriture.js', 'functions/src/mcp/outils/suppression.js', 'functions/src/coeur/metier.js']) {
      assert.doesNotMatch(lire(f), /firebase-admin|getFirestore|\.collection\(|\.batch\(|runTransaction|FieldValue|serverTimestamp/, f);
    }
    assert.doesNotMatch(lire('functions/src/coeur/metier.js'), /\.appliquer\(|\.mettreAJour\(/);
  });
  test('D6 le code publié de l’appli n’utilise jamais les compteurs du serveur (mcp_limites) ; le journal et les copies ne sont écrits que par donnees.js et logique.js, par création seulement', () => {
    for (const f of fichiersAppli().filter((x) => /^js\/.*\.js$/.test(x))) {
      const t = lire(f);
      assert.doesNotMatch(t, /mcp_limites|mcp_oauth|plateforme_cles/, f);
      if (!/^js\/(modules\/crm\/(donnees|logique)|os\/journal-donnees)\.js$/.test(f)) assert.doesNotMatch(t, /crm_audit/, `${f} : seuls donnees.js, logique.js et journal-donnees.js (coque) touchent au journal`);
    }
    // jamais de modification ni de suppression du journal par l'appli : les seules écritures sont des créations (types « creer » des plans d'audit)
    const logique = lire('js/modules/crm/logique.js');
    const audit = logique.slice(logique.indexOf('export function construireAudit'));
    assert.doesNotMatch(audit.slice(0, audit.indexOf('// ----------------')), /type: '(modifier|supprimer)'/);
  });
  test('D7 étape 6 : le guide de branchement existe, branche Claude Code avec des guillemets simples et --scope user, et ne contient aucun jeton', () => {
    const t = lire('docs/branchement-mcp.md');
    assert.ok(t.includes("--scope user chevalier-ia-os https://chevalier-ia-os.web.app/mcp --header 'Authorization: Bearer ${CHEVALIER_MCP_TOKEN}'"));
    assert.doesNotMatch(t, /--header "Authorization: Bearer/, 'guillemets doubles : le jeton serait écrit en clair');
    for (const mot of ['Trousseau', 'security add-generic-password', 'Hermes', 'bibliothécaire']) assert.ok(t.includes(mot), mot);
  });
  test('D7 étape 6 : la liste des outils du bibliothécaire donnée pour Hermes est exactement celle du serveur', async () => {
    const { OUTILS, outilsAutorises } = await import('../functions/src/mcp/outils/index.js');
    const bloc = /include: \[([^\]]+)\]/.exec(lire('docs/branchement-mcp.md'))[1].split(',').map((x) => x.trim());
    assert.deepEqual([...bloc].sort(), outilsAutorises('ecriture', OUTILS).map((o) => o.nom).sort());
  });
  test('D8b un numéro de téléphone d\'un tableau ne passe jamais à la ligne (règle css/crm.css)', () => {
    assert.match(lire('css/crm.css'), /\.tableau a\[href\^="tel:"\] \{ white-space: nowrap; \}/);
  });

  test('D6 le texte des règles à coller dans la console, dans le guide audit-ecran.md, est identique à firestore.rules', () => {
    const guide = lire('docs/audit-ecran.md');
    const blocs = [...guide.matchAll(/```\n(rules_version[\s\S]*?)```/g)].map((m) => m[1]);
    assert.equal(blocs.length, 2, 'nouvelles règles puis celles de l’étape 4 (retour arrière, après avoir annulé la version 2.0.2 de l’appli)');
    assert.equal(blocs[0].trim(), lire('firestore.rules').trim());
    assert.match(blocs[1], /match \/crm_audit\/\{id\} \{\s+allow read: if compteAutorise\(\);\s+allow write: if false;/);
    assert.doesNotMatch(blocs[1], /via == 'ecran'/);
  });
});

describe('C Largeur du menu : bornes identiques dans index.html et shell.js', () => {
  test('C1 les bornes 200/420, le défaut 240 et la forme de la valeur (3 chiffres) sont les mêmes dans le script de index.html, js/os/shell.js et css/tokens.css', () => {
    const shell = lire('js/os/shell.js');
    const m = /MENU_LARGEUR = \{ min: (\d+), max: (\d+), defaut: (\d+)/.exec(shell);
    assert.ok(m, 'MENU_LARGEUR introuvable dans shell.js');
    const [, min, max, defaut] = m;
    const index = lire('index.html');
    assert.ok(index.includes('/^\\d{3}$/.test(l)'), 'index.html : forme de la valeur');
    assert.ok(shell.includes('/^\\d{3}$/.test(String(brut))'), 'shell.js : forme de la valeur');
    assert.ok(index.includes(`+l >= ${min} && +l <= ${max}`), `index.html : bornes ${min}-${max}`);
    assert.ok(new RegExp(`--menu-elargi:\\s*${defaut}px`).test(lire('css/tokens.css')), 'css/tokens.css : défaut');
    assert.ok(index.includes("'chevalier-os.menu-largeur'") && shell.includes("'menu-largeur'"), 'même clé');
  });
});

// Source des données du Devis (30/11/2026, décision R1 de Jérôme) : AUCUN chemin d'écriture du champ, ni écran, ni assistant, ni Console, ni n8n, ni script.
// Il ne s'écrit qu'à la main, par l'administrateur (SDK d'administration). Ce verrou échoue si le nom du champ apparaît ailleurs que dans les trois fichiers qui le LISENT.
describe('SD15 verrou : aucun chemin d\'écriture de la source des données du Devis', () => {
  const CHAMP = ['source', 'devis'].join('_'); // écrit en deux morceaux : ce fichier de test n'est pas parcouru, mais on reste prudent
  /** Fichiers d'un dossier, sous-dossiers compris, sans node_modules ni dossiers cachés. Échoue si le dossier est introuvable. */
  const fichiers = (dossier, filtre = () => true) => {
    assert.ok(existsSync(join(RACINE, dossier)) && statSync(join(RACINE, dossier)).isDirectory(), `dossier introuvable : ${dossier}`);
    const liste = [];
    const parcourir = (rel) => {
      for (const nom of readdirSync(join(RACINE, rel))) {
        if (nom === 'node_modules' || nom.startsWith('.')) continue;
        const enfant = join(rel, nom);
        if (statSync(join(RACINE, enfant)).isDirectory()) parcourir(enfant);
        else if (filtre(nom)) liste.push(enfant.split(sep).join('/'));
      }
    };
    parcourir(dossier);
    return liste;
  };
  const citent = (liste) => liste.filter((f) => lire(f).includes(CHAMP)).sort();
  const ECRITURES_SERVEUR = ['.set(', '.update(', '.add(', '.delete(', '.create('];
  const ECRITURES_NAVIGATEUR = ['setDoc', 'updateDoc', 'addDoc', 'writeBatch', 'runTransaction'];
  const EXTENSIONS_SERVEUR = (n) => /\.(js|mjs|cjs)$/.test(n); // PR 2 : .mjs et .cjs compris

  test('SD15 le champ n\'apparaît que dans les fichiers qui le lisent, et aucun d\'eux n\'écrit', () => {
    // (a) serveur : seulement coeur/config.js, sans aucune écriture.
    const serveur = fichiers('functions/src', EXTENSIONS_SERVEUR);
    assert.ok(serveur.some((f) => f.startsWith('functions/src/mcp/')) && serveur.some((f) => f.startsWith('functions/src/console/')), 'mcp/ et console/ sont parcourus');
    assert.deepEqual(citent(serveur), ['functions/src/coeur/config.js']);
    const config = lire('functions/src/coeur/config.js');
    for (const e of ECRITURES_SERVEUR) assert.ok(!config.includes(e), `functions/src/coeur/config.js contient une écriture : ${e}`);
    // (b) écran : seulement js/os/comptes-maison.js et js/os/maison-modules.js, sans écriture ni import de Firebase.
    assert.deepEqual(citent(fichiers('js')), ['js/os/comptes-maison.js', 'js/os/maison-modules.js']);
    for (const f of ['js/os/comptes-maison.js', 'js/os/maison-modules.js']) {
      const texte = lire(f);
      for (const e of ECRITURES_NAVIGATEUR) assert.ok(!texte.includes(e), `${f} contient une écriture : ${e}`);
      assert.ok(!/(from\s*|import\s*\(\s*)['"][^'"]*firebase/i.test(texte), `${f} importe Firebase`);
    }
    // (c) nulle part ailleurs : plateforme des clients, scripts (dont la porte de n8n), outils, workflows GitHub.
    for (const dossier of ['functions-plateforme/src', 'scripts', 'scripts/porte', 'outils', '.github/workflows']) {
      assert.deepEqual(citent(fichiers(dossier)), [], `${dossier} ne doit pas citer le champ`);
    }
  });

  // PR 2 (30/11/2026, suite de la relecture Fable de la PR 856) : SD15 ne cherche que le NOM du champ ; un code qui écrirait toute la fiche `ecran` sans le nommer
  // passerait à côté. Verrou durci : « aucun écrivain de la fiche ».
  const DOSSIERS_ECRIVAINS = ['functions/src', 'functions-plateforme/src', 'scripts', 'outils'];
  const EXTENSIONS = (n) => /\.(js|mjs|cjs)$/.test(n);
  // PR 3 (30/11/2026, suite de la relecture Fable de la PR 859, SC18) : + les méthodes d'écriture de functions/src/coeur/donnees.js (appliquer, mettreAJour, transaction).
  const ECRITURES_FICHE = ['.set(', '.update(', '.add(', '.create(', '.delete(', 'runTransaction', '.batch(', 'writeBatch', 'bulkWriter', 'ecrire(', 'ecrireLot(', 'executerEcritures(', 'majDoc(', 'creerSiAbsent(',
    'appliquer(', 'mettreAJour(', 'transaction('];
  const EXCEPTION_CONSOLE = 'functions/src/console/conformite.js';
  // PR AL (15/12/2026) : la SEULE écriture permise de la fiche `ecran` : la porte des « autres noms » du client, qui ne touche que le champ `identite_destinataire.alias`
  // (un seul `appliquer(`, avec la fiche lue en `attendus`), contrôlée par SM14 (e) ci-dessous et par tests/achats-alias-client-porte.test.js (AL.12).
  const EXCEPTION_ALIAS = 'functions/src/base/alias-client.js';
  // Modules réservés au titulaire (16/12/2026, PR A) : le script lancé à la main (gcloud), qui n'écrit QUE le champ `modules_jerome_seul` (PATCH avec un seul
  // updateMask et la précondition updateTime), contrôlé par SM14 (f) ci-dessous et par tests/modules-jerome-seul-script.test.js (MJ11).
  const EXCEPTION_SCRIPT_RESERVES = 'scripts/modules-jerome-seul.js';
  // C5a (22/12/2026) : le plafond d'IA du rattrapage des repères. Il NOMME « ecran » seulement dans sa ligne de journal (`via: 'ecran'`, la voie de la personne) ; il n'écrit QUE la fiche
  // `maison` (un `update` du seul champ `reperes_ia_plafond_eur`), jamais `ecran` : contrôlé par SM14 (g) ci-dessous et par tests/achatsfactures-reperes-lot.test.js (C5a.2).
  const EXCEPTION_PLAFOND_IA = 'functions/src/base/reperes-plafond-ia.js';
  /** Retire les commentaires de bloc et les lignes de commentaire ; un commentaire en fin d'une ligne de code reste (plus strict, voulu). */
  const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const echapper = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** Identifiants déclarés par `const X = 'reglages_maison'` dans les textes donnés. */
  const identifiantsCollection = (textes) => {
    const ids = new Set();
    for (const t of textes) for (const m of t.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*['"]reglages_maison['"]/g)) ids.add(m[1]);
    return [...ids].sort();
  };
  /** Le code nomme-t-il la collection (texte ou identifiant) ? */
  const nommeLaCollection = (code, ids) => code.includes('reglages_maison') || ids.some((id) => new RegExp(`\\b${echapper(id)}\\b`).test(code));
  /** Le code nomme-t-il la fiche `ecran` de cette collection ? */
  const nommeLaFiche = (code, ids) => nommeLaCollection(code, ids) && (/\becran\b/.test(code) || code.includes('DOCUMENT_ECRAN'));
  /** Tous les `.doc('ecran')` / `.doc("ecran")` / `.doc(DOCUMENT_ECRAN)` sont-ils suivis de `.get()` ? Rend ceux qui ne le sont pas. */
  const docsEcranSansGet = (code) => [...code.matchAll(/\.doc\(\s*(?:['"]ecran['"]|DOCUMENT_ECRAN)\s*\)(?!\s*\.get\(\))/g)].map((m) => m[0]);
  /** Fonction de détection : un code qui nomme la fiche ET l'écrit (opération d'écriture, `.doc(ecran)` sans `.get()`, ou chemin `reglages_maison/ecran`). */
  const ecrivainDeLaFiche = (texte, ids) => {
    const code = sansCommentaires(texte);
    if (!nommeLaFiche(code, ids)) return false;
    return ECRITURES_FICHE.some((e) => code.includes(e)) || docsEcranSansGet(code).length > 0 || code.includes('reglages_maison/ecran');
  };
  const parcoursEcrivains = () => {
    const parDossier = Object.fromEntries(DOSSIERS_ECRIVAINS.map((d) => [d, fichiers(d, EXTENSIONS)]));
    const tous = Object.values(parDossier).flat();
    const codes = Object.fromEntries(tous.map((f) => [f, sansCommentaires(lire(f))]));
    const ids = identifiantsCollection(Object.values(codes));
    return { parDossier, tous, codes, ids };
  };

  test('SM14 verrou durci : aucun écrivain de la fiche ecran (seuls config.js, en lecture, et l\'exception nommée de la Console la nomment)', () => {
    const { parDossier, tous, codes, ids } = parcoursEcrivains();
    // (e) le parcours n'est pas vide
    for (const [d, liste] of Object.entries(parDossier)) assert.ok(liste.length > 0, `aucun fichier trouvé dans ${d}`);
    assert.ok(ids.includes('COLLECTION_REGLAGES_MAISON'), `identifiants trouvés : ${ids.join(', ')}`);
    assert.ok(ids.length >= 4, `identifiants trouvés : ${ids.join(', ')}`);
    const restaurer = codes['functions/src/coeur/restaurer.js'];
    assert.ok(restaurer !== undefined && nommeLaCollection(restaurer, ids) && !nommeLaFiche(restaurer, ids), 'restaurer.js nomme la collection, pas la fiche');
    // (a) la liste exacte des fichiers qui nomment la fiche
    const nomment = tous.filter((f) => nommeLaFiche(codes[f], ids)).sort();
    assert.deepEqual(nomment, [EXCEPTION_ALIAS, EXCEPTION_PLAFOND_IA, 'functions/src/coeur/config.js', EXCEPTION_CONSOLE, EXCEPTION_SCRIPT_RESERVES],
      'un nouveau fichier nomme la fiche ecran : vérifier qu\'il ne l\'écrit pas, puis l\'ajouter ici');
    // (b) config.js n'écrit rien
    const config = codes['functions/src/coeur/config.js'];
    for (const e of ECRITURES_FICHE) assert.ok(!config.includes(e), `functions/src/coeur/config.js contient une écriture : ${e}`);
    // (c) la seule exception : la Console lit la fiche une fois, par .get()
    const conformite = codes[EXCEPTION_CONSOLE];
    assert.equal(conformite.split(".doc('ecran')").length - 1, 1, `${EXCEPTION_CONSOLE} : une seule fois .doc('ecran')`);
    assert.match(conformite, /\.doc\('ecran'\)\s*\.get\(\)/);
    // (e) l'exception des alias (PR AL) : une seule écriture, par le lot de coeur/donnees.js ; la fiche n'est changée que par le champ `identite_destinataire.alias`
    // (update par chemin pointé) ou créée avec ce seul champ quand elle n'existe pas ; aucune autre méthode d'écriture.
    const alias = codes[EXCEPTION_ALIAS];
    assert.equal(alias.split('appliquer(').length - 1, 1, `${EXCEPTION_ALIAS} : un seul appliquer(`);
    for (const e of ECRITURES_FICHE.filter((x) => x !== 'appliquer(')) assert.ok(!alias.includes(e), `${EXCEPTION_ALIAS} contient ${e}`);
    assert.match(alias, /export const CHAMP_ALIAS = 'identite_destinataire\.alias';/);
    assert.match(alias, /\{ type: 'set', collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, donnees: \{ identite_destinataire: \{ alias: apres \} \} \}/);
    assert.match(alias, /\{ type: 'update', collection: COLLECTION_REGLAGES, id: DOCUMENT_ECRAN, donnees: \{ \[CHAMP_ALIAS\]: apres \} \}/);
    assert.equal(alias.split('id: DOCUMENT_ECRAN, donnees:').length - 1, 2, `${EXCEPTION_ALIAS} : deux formes d'écriture de la fiche, pas une de plus`);
    // Lot fermé (relecture Fable 1) : 4 écritures (set ou update de la fiche, journal, copie « avant ») ; aucune suppression ; chaque `collection:` vise la fiche ou le journal ;
    // COLLECTION_REGLAGES 8 fois (définition, relecture, 2 formes d'écriture, journal, copie, garde, relecture du journal) ; aucune autre fiche de la maison nommée.
    const compter = (x) => alias.split(x).length - 1;
    assert.equal(compter('type: '), 4, `${EXCEPTION_ALIAS} : 4 écritures dans le lot`);
    assert.equal(compter('delete'), 0);
    // A1 « Accepter ce nom » (22/12/2026) : + 1, la relecture du journal (lireRetenus reçoit la collection et le document : alias-retenus.js ne nomme pas la fiche). Aucune écriture de plus.
    assert.equal(compter('COLLECTION_REGLAGES'), 8);
    assert.equal(compter("'crm_audit'"), 2);
    assert.equal(compter("'crm_audit_avant'"), 1);
    for (const m of alias.matchAll(/collection: ([^,}\s]+)/g)) assert.ok(['COLLECTION_REGLAGES', "'crm_audit'", "'crm_audit_avant'"].includes(m[1]), `${EXCEPTION_ALIAS} : collection ${m[1]}`);
    for (const autre of ["'maison'", "'identite'", "'public'", "'version'"]) assert.equal(compter(autre), 0, `${EXCEPTION_ALIAS} nomme ${autre}`);
    // (g) l'exception du plafond d'IA (C5a) : « ecran » n'y apparaît qu'une fois, comme valeur de `via` ; un seul appliquer( de trois écritures ; la fiche visée est `maison`, par un update.
    const plafond = codes[EXCEPTION_PLAFOND_IA];
    assert.equal(plafond.match(/\becran\b/g).length, 1, `${EXCEPTION_PLAFOND_IA} : « ecran » une seule fois`);
    assert.match(plafond, /via: 'ecran'/);
    assert.doesNotMatch(plafond, /DOCUMENT_ECRAN|\.doc\(|reglages_maison\/ecran/);
    assert.match(plafond, /export const DOCUMENT_FICHE_MAISON = 'maison';/);
    assert.equal(plafond.split('appliquer(').length - 1, 1, `${EXCEPTION_PLAFOND_IA} : un seul appliquer(`);
    for (const e of ECRITURES_FICHE.filter((x) => x !== 'appliquer(')) assert.ok(!plafond.includes(e), `${EXCEPTION_PLAFOND_IA} contient ${e}`);
    assert.equal(plafond.split('type: ').length - 1, 3, `${EXCEPTION_PLAFOND_IA} : 3 écritures dans le lot`);
    assert.match(plafond, /\{ type: 'update', collection: COLLECTION_FICHE_MAISON, id: DOCUMENT_FICHE_MAISON, donnees: \{ \[CHAMP_PLAFOND_IA\]: apres \} \}/);
    for (const m of plafond.matchAll(/collection: ([^,}\s]+)/g)) assert.ok(['COLLECTION_FICHE_MAISON', "'crm_audit'", "'crm_audit_avant'"].includes(m[1]), `${EXCEPTION_PLAFOND_IA} : collection ${m[1]}`);
    for (const m of plafond.matchAll(/type: '([a-z]+)'/g)) assert.ok(['update', 'set'].includes(m[1]), `${EXCEPTION_PLAFOND_IA} : type ${m[1]}`);
    // (f) l'exception du script des modules réservés : aucune méthode d'écriture du SDK, un seul PATCH, un seul champ dans le masque (CHAMP = 'modules_jerome_seul').
    const script = codes[EXCEPTION_SCRIPT_RESERVES];
    for (const e of ECRITURES_FICHE.filter((x) => x !== 'ecrire(')) assert.ok(!script.includes(e), `${EXCEPTION_SCRIPT_RESERVES} contient ${e}`);
    assert.equal(script.split("method: 'PATCH'").length - 1, 1, `${EXCEPTION_SCRIPT_RESERVES} : un seul PATCH`);
    assert.equal(script.split("'updateMask.fieldPaths'").length - 1, 1);
    assert.match(script, /params\.append\('updateMask\.fieldPaths', CHAMP\);/);
    assert.match(script, /params\.append\('currentDocument\.updateTime', updateTime\);/);
    assert.match(script, /export const CHAMP = 'modules_jerome_seul';/);
    assert.match(script, /const fields = reserves === null \? \{\} : \{ \[CHAMP\]: versValeurFirestore\(reserves\) \};/);
    // Encadrement renforcé (relecture Fable du 16/12) : seules méthodes GET et PATCH ; exactement 2 appels réseau (requete() ; le PATCH vise la fiche « ecran » et rien d'autre ;
    // imports de console-registre.js figés aux deux convertisseurs (aucun écrivain de la Console importé).
    const methodes = [...script.matchAll(/method:\s*([^,}\s]+)/g)].map((m) => m[1]);
    assert.deepEqual(methodes.sort(), ["'GET'", "'PATCH'"], `${EXCEPTION_SCRIPT_RESERVES} : méthodes ${methodes.join(', ')}`);
    assert.equal(script.split('requete(').length - 1, 2, `${EXCEPTION_SCRIPT_RESERVES} : exactement 2 requete(`);
    assert.match(script, /await requete\(`\$\{adresseFiche\(projet, 'ecran'\)\}\?\$\{params\}`, \{ method: 'PATCH',/);
    const imports = [...script.matchAll(/^import .*$/gm)].map((m) => m[0]).filter((l) => l.includes('console-registre'));
    assert.deepEqual(imports, ["import { versValeurFirestore, depuisValeurFirestore } from './console-registre.js';"], `${EXCEPTION_SCRIPT_RESERVES} : imports de console-registre.js figés`);
    assert.equal(script.split('console-registre').length - 1, 1, `${EXCEPTION_SCRIPT_RESERVES} : console-registre importé une seule fois`);
    // (d) partout : .doc(ecran) suivi de .get(), jamais le chemin reglages_maison/ecran dans du code
    for (const f of tous) {
      assert.deepEqual(docsEcranSansGet(codes[f]), [], `${f} : .doc(ecran) sans .get()`);
      assert.ok(!codes[f].includes('reglages_maison/ecran'), `${f} : chemin reglages_maison/ecran dans du code`);
    }
    // Et la fonction de détection ne signale que l'exception nommée (son écrivain de lot sert au relevé de la Console).
    assert.deepEqual(tous.filter((f) => ecrivainDeLaFiche(lire(f), ids)).filter((f) => f !== EXCEPTION_CONSOLE && f !== EXCEPTION_ALIAS && f !== EXCEPTION_SCRIPT_RESERVES && f !== EXCEPTION_PLAFOND_IA), []);   // le plafond d'IA : voir (g), il n'écrit que `maison`
  });

  test('SC18 verrou « aucun écrivain de la fiche » : les méthodes d\'écriture de coeur/donnees.js en font partie (appliquer, mettreAJour, transaction), sans rien retirer', () => {
    for (const e of ['appliquer(', 'mettreAJour(', 'transaction(']) assert.ok(ECRITURES_FICHE.includes(e), e);
    // Ce sont bien les méthodes d'écriture de functions/src/coeur/donnees.js (sinon le verrou viserait des noms qui n'existent pas).
    const donnees = lire('functions/src/coeur/donnees.js');
    for (const m of ['appliquer', 'mettreAJour', 'transaction']) assert.match(donnees, new RegExp(`\\b(async\\s+)?${m}\\s*\\(`), m);
    // Les écritures d'avant restent toutes.
    for (const e of ['.set(', '.update(', '.add(', '.create(', '.delete(', 'runTransaction', '.batch(', 'writeBatch', 'bulkWriter', 'ecrire(', 'ecrireLot(', 'executerEcritures(', 'majDoc(', 'creerSiAbsent(']) assert.ok(ECRITURES_FICHE.includes(e), e);
    // Les deux fichiers qui nomment la fiche n'en contiennent aucune (SM14 reste vert sans autre retouche).
    for (const f of ['functions/src/coeur/config.js', EXCEPTION_CONSOLE]) {
      const code = sansCommentaires(lire(f));
      for (const e of ['appliquer(', 'mettreAJour(', 'transaction(']) assert.ok(!code.includes(e), `${f} contient ${e}`);
    }
  });

  test('SM15 le verrou n\'est pas aveugle (textes fabriqués) ; plus de lireSourceDevisEcran ni de lireSource dans la porte ; SD15 couvre .mjs et .cjs', () => {
    const ids = ['COLLECTION_REGLAGES_MAISON'];
    // Signalés
    assert.equal(ecrivainDeLaFiche("await db.collection('reglages_maison').doc('ecran').set({});", ids), true);
    assert.equal(ecrivainDeLaFiche("import { COLLECTION_REGLAGES_MAISON, DOCUMENT_ECRAN } from './config.js';\nawait db.collection(COLLECTION_REGLAGES_MAISON).doc(DOCUMENT_ECRAN).update({ x: 1 });", ids), true);
    assert.equal(ecrivainDeLaFiche("const lot = writeBatch(db);\nlot.set(db.doc('reglages_maison/ecran'), {});", ids), true);
    // PR 3 (SC18) : les méthodes d'écriture de functions/src/coeur/donnees.js.
    assert.equal(ecrivainDeLaFiche("await donnees.appliquer([{ collection: COLLECTION_REGLAGES_MAISON, id: DOCUMENT_ECRAN, type: 'modifier', patch: {} }]);", ids), true);
    assert.equal(ecrivainDeLaFiche('await donnees.mettreAJour(COLLECTION_REGLAGES_MAISON, DOCUMENT_ECRAN, (f) => f);', ids), true);
    assert.equal(ecrivainDeLaFiche('await donnees.transaction(async (tx) => { tx.lire(COLLECTION_REGLAGES_MAISON, DOCUMENT_ECRAN); });', ids), true);
    // Pas signalés
    assert.equal(ecrivainDeLaFiche("const fiche = await db.collection('reglages_maison').doc('ecran').get();", ids), false);
    assert.equal(ecrivainDeLaFiche("await db.doc('reglages_maison/version').set({ v: 1 });", ids), false);
    assert.equal(ecrivainDeLaFiche('const fiche = await donnees.document(COLLECTION_REGLAGES_MAISON, DOCUMENT_ECRAN);', ids), false); // la lecture de config.js
    // Les commentaires ne comptent pas, sauf en fin d'une ligne de code.
    assert.equal(ecrivainDeLaFiche("// db.collection('reglages_maison').doc('ecran').set({})\nconst x = 1;", ids), false);
    assert.equal(ecrivainDeLaFiche("x.set(1); // reglages_maison ecran", ids), true);
    // Plus aucun lireSourceDevisEcran dans le serveur ; plus de lireSource dans la porte et son branchement (coeur/reseauxsociaux.js a SA propre lireSource : hors périmètre).
    for (const f of fichiers('functions/src', EXTENSIONS)) assert.ok(!lire(f).includes('lireSourceDevisEcran'), `${f} cite encore lireSourceDevisEcran`);
    for (const f of ['functions/src/devisbase-appel.js', 'functions/src/index.js']) assert.ok(!/\blireSource\b/.test(lire(f)), `${f} cite encore lireSource`);
    // SD15 parcourt bien .mjs et .cjs (filtre retouché).
    assert.ok(EXTENSIONS_SERVEUR('a.mjs') && EXTENSIONS_SERVEUR('a.cjs') && EXTENSIONS_SERVEUR('a.js') && !EXTENSIONS_SERVEUR('a.json'));
  });
});
