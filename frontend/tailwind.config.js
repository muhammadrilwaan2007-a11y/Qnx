/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0C0E',
        slatebase: '#101214',
        elevated: '#17191C',
        ivory: '#F0EDE5',
        stone: '#92948F',
        muted: '#626560',
        burnt: '#F56835',
        sage: '#B6C8A7',
        amber: '#D9A441',
        critical: '#FF493D',
        silver: '#888B90',
        hairline: '#292C2E',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
