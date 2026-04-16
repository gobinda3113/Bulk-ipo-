import tailwindcssAnimate from 'tailwindcss-animate'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 48px -12px rgb(99 102 241 / 0.35)',
        'glow-sm': '0 0 24px -8px rgb(99 102 241 / 0.25)',
      },
      backgroundImage: {
        'grid-fade':
          'linear-gradient(to bottom, rgb(9 9 11 / 0.92), rgb(9 9 11 / 0.98)), radial-gradient(ellipse 80% 50% at 50% -20%, rgb(99 102 241 / 0.15), transparent)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
}
