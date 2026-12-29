// Gera o ícone do Apollo (um sol nascendo sobre o horizonte, em fundo creme) a partir de um
// desenho só: assets/icon.svg e os PNGs dos instaladores do computador, e o ícone adaptativo
// do Android (fundo + desenho + versão monocromática para os ícones temáticos).
// Determinístico (mesma saída sempre). Requer rsvg-convert para os PNGs.
//   node scripts/make-icon.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const FUNDO = '#FFE7C2', SOL = '#E8781E', TINTA = '#1F2430';

/** O desenho num quadro de 100×100: raios, meio sol, horizonte e uma linha de reflexo. */
const f = (n) => Number(n.toFixed(1));
const RAIOS = [20, 55, 90, 125, 160].map((g) => {
  const a = (g * Math.PI) / 180;
  return [f(50 + 29 * Math.cos(a)), f(62 - 29 * Math.sin(a)), f(50 + 39 * Math.cos(a)), f(62 - 39 * Math.sin(a))];
});
const traços = [
  ...RAIOS.map(([x1, y1, x2, y2]) => ({ d: `M${x1},${y1}L${x2},${y2}`, cor: SOL, w: 5, alfa: 1 })),
  { d: 'M18,64L82,64', cor: TINTA, w: 5, alfa: 1 },
  { d: 'M32,75L68,75', cor: TINTA, w: 4, alfa: 0.45 },
];
const MEIO_SOL = 'M28,62A22,22 0 0 1 72,62Z';

// ------------------------------------------------------------------ computador

const S = 512, k = S / 100;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">
  <rect width="${S}" height="${S}" rx="${22 * k}" fill="${FUNDO}"/>
  <g transform="scale(${k})" stroke-linecap="round" fill="none">
${traços.map((t) => `    <path d="${t.d}" stroke="${t.cor}" stroke-width="${t.w}"${t.alfa < 1 ? ` stroke-opacity="${t.alfa}"` : ''}/>`).join('\n')}
    <path d="${MEIO_SOL}" fill="${SOL}"/>
  </g>
</svg>
`;
fs.mkdirSync('assets', { recursive: true });
fs.writeFileSync('assets/icon.svg', svg);
for (const size of [512, 256, 128, 64, 32, 16]) {
  execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), 'assets/icon.svg', '-o', `assets/icon-${size}.png`]);
}
fs.copyFileSync('assets/icon-512.png', 'assets/icon.png');

// ------------------------------------------------------------------ Android

// Ícone adaptativo: quadro de 108dp, o sistema recorta a forma (círculo, gota…) e só os 66dp
// do meio são garantidos. O desenho (que ocupa ~78 de 100) vai em 72dp, centrado.
const RES = 'android/app/src/main/res';
const camada = (mono) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por scripts/make-icon.mjs: não editar à mão. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <group android:translateX="18" android:translateY="18" android:scaleX="0.72" android:scaleY="0.72">
${traços.map((t) => `        <path android:pathData="${t.d}" android:strokeColor="${mono ? '#FFFFFF' : t.cor}" android:strokeWidth="${t.w}" android:strokeLineCap="round"${t.alfa < 1 ? ` android:strokeAlpha="${t.alfa}"` : ''} />`).join('\n')}
        <path android:pathData="${MEIO_SOL}" android:fillColor="${mono ? '#FFFFFF' : SOL}" />
    </group>
</vector>
`;
fs.mkdirSync(`${RES}/mipmap-anydpi-v26`, { recursive: true });
fs.writeFileSync(`${RES}/drawable/ic_launcher_foreground.xml`, camada(false));
fs.writeFileSync(`${RES}/drawable/ic_launcher_monochrome.xml`, camada(true));
fs.writeFileSync(`${RES}/values/ic_launcher.xml`, `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por scripts/make-icon.mjs: não editar à mão. -->
<resources>
    <color name="ic_launcher_background">${FUNDO}</color>
</resources>
`);
fs.writeFileSync(`${RES}/mipmap-anydpi-v26/ic_launcher.xml`, `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por scripts/make-icon.mjs: não editar à mão. -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`);
console.log('ícone gerado em assets/ e no Android');
