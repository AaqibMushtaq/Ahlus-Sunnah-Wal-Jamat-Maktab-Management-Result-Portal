/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4f8',
          100: '#d9e2ec',
          200: '#bcccdc',
          300: '#9fb3c8',
          400: '#627d98',
          500: '#334e68',
          600: '#243b53',
          700: '#102a43',
          800: '#0b1e33',
          900: '#071424',
          950: '#040c17',
        },
        gold: {
          50: '#fdfaf0',
          100: '#f9f0d1',
          200: '#f2dea0',
          300: '#e8c666',
          400: '#dfb03b',
          500: '#c99722',
          600: '#a67617',
          700: '#825715',
          800: '#6b4518',
          900: '#5a3a18',
        },
        cream: {
          50: '#fdfcfa',
          100: '#f8f6f1',
          200: '#f0ece1',
          300: '#e3dcc9',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(11, 30, 51, 0.06), 0 1px 2px rgba(11, 30, 51, 0.04)',
        'card-hover': '0 10px 25px -5px rgba(11, 30, 51, 0.08), 0 8px 10px -6px rgba(11, 30, 51, 0.04)',
        sidebar: '4px 0 24px rgba(4, 12, 23, 0.12)',
      },
    },
  },
  plugins: [],
};
