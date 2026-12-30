// Lets opacity work on theme colors: bg-rust/10.
const tint = (name) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  // Phones keep a tapped element "hovered" until the next tap, so only real pointers get hover styles.
  future: { hoverOnlyWhenSupported: true },
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: tint('paper'),
          raised: tint('paper-raised'),
          dark: tint('paper-dark'),
        },
        ink: {
          DEFAULT: tint('ink'),
          soft: tint('ink-soft'),
          dim: tint('ink-dim'),
        },
        rust: {
          DEFAULT: tint('rust'),
          soft: tint('rust-soft'),
        },
        teal: {
          DEFAULT: tint('teal'),
          soft: tint('teal-soft'),
        },
        amber: {
          DEFAULT: tint('amber'),
          soft: tint('amber-soft'),
        },
        danger: {
          DEFAULT: tint('danger'),
          soft: tint('danger-soft'),
        },
        ok: tint('ok'),
        border: tint('border'),
      },
      fontFamily: {
        serif: ['var(--font-newsreader)', 'Georgia', 'Cambria', 'Times New Roman', 'serif'],
        mono: ['var(--font-jetbrains)', 'JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
