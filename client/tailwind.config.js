/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#09090f',
        card: '#111118',
        border: '#1e1e2e',
        accent: '#7c3aed',
        'accent-light': '#8b5cf6',
        positive: '#22c55e',
        negative: '#ef4444',
        muted: '#64748b',
      },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
}
