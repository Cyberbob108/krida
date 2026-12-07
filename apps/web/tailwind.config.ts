import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        mitraa: {
          primary: '#514AD7',
          violet: '#6C63FF',
          glow: '#737AFF',
          soft: '#9095FF',
          tint: '#EDEBFF',
          surface: '#F6F7FB',
          dark: '#06002C',
          cosmos: '#010028',
          nebula: '#0E0036',
          ink: '#1A1A2E',
          muted: '#6B6B75',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'system-ui', 'sans-serif'],
        display: ['Outfit', 'Inter', 'sans-serif'],
        mono: ['Space Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        mitraa: '0 16px 40px -4px rgba(81, 74, 215, 0.22)',
        glow: '0 0 28px rgba(108, 99, 255, 0.35)',
      },
    },
  },
  plugins: [],
} satisfies Config;
