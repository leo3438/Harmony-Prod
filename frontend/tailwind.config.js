/** @type {import('tailwindcss').Config} */

// Les couleurs viennent des variables de src/index.css (thèmes clair et sombre de la maquette).
// color-mix garde les opacités de Tailwind (bg-red-500/20…).
const v = name => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`

// Une couleur de la maquette pour toutes les nuances ; les plus sombres (fonds de badge) prennent sa teinte claire
const scale = (main, tint, hover = main) => ({
  50: v(main), 100: v(main), 200: v(main), 300: v(main), 400: v(main), 500: v(main),
  600: v(hover), 700: v(hover), 800: v(tint), 900: v(tint), 950: v(tint),
})

const acc = scale('acc', 'accT', 'acc2')
const ok = scale('ok', 'okT')
const warn = scale('warn', 'warnT')
const err = scale('err', 'errT')

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    // Arrondis de la maquette, les mêmes partout : 4 px pour les boutons, champs et cartes,
    // 6 px pour les fenêtres, et les pastilles toutes rondes
    borderRadius: {
      none: '0', sm: '2px', DEFAULT: '4px', md: '4px', lg: '4px', xl: '4px', '2xl': '6px', '3xl': '6px', full: '9999px',
    },
    extend: {
      colors: {
        // Anciens gris de l'interface sombre, ramenés aux textes et fonds de la maquette
        gray: {
          50: v('ink'), 100: v('ink'), 200: v('ink'), 300: v('ink2'), 400: v('mut'), 500: v('mut'),
          600: v('faint'), 700: v('ctl'), 750: v('hov2'), 800: v('hov2'), 900: v('hov'), 950: v('bg'),
        },
        white: v('ink'),
        harmony: acc, indigo: acc, violet: acc, purple: acc, blue: acc, sky: acc, cyan: acc, teal: acc, pink: acc,
        emerald: ok, green: ok, lime: ok,
        yellow: warn, amber: warn, orange: warn,
        red: err, rose: err,
        // Noms de la maquette
        bg: v('bg'), side: v('side'), surf: v('surf'), ink: v('ink'), ink2: v('ink2'), mut: v('mut'), faint: v('faint'),
        line: v('line'), line2: v('line2'), ctl: v('ctl'), hov: v('hov'), acc: v('acc'), acc2: v('acc2'), accT: v('accT'),
        on: v('onAcc'), ok: v('ok'), warn: v('warn'), err: v('err'),
        paper: '#ffffff',
      },
      fontFamily: {
        sans: ['IBM Plex Sans', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'monospace'],
      },
    },
  },
  plugins: [],
}
