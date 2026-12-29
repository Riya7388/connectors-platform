import colors from "tailwindcss/colors";

const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const status = (name) => ({ 300: token(name), 400: token(name), 500: token(name) });

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // Fixed colours, the same in both modes
        "ink": "#0f1011",
        "paper": "#f4f4f2",
        // Everything below changes with light and dark mode; the values live in src/index.css
        "fg": token("fg"),
        "primary": token("fg"),
        "primary-container": token("fg"),
        "primary-fixed": token("fg"),
        "primary-fixed-dim": token("fg"),
        "surface-tint": token("fg"),
        "on-surface": token("fg"),
        "on-background": token("fg"),
        "on-secondary-container": token("fg"),
        "inverse-surface": token("fg"),
        "on-fg": token("on-fg"),
        "on-primary": token("on-fg"),
        "on-primary-container": token("on-fg"),
        "on-primary-fixed": token("on-fg"),
        "on-secondary": token("on-fg"),
        "on-tertiary": token("on-fg"),
        "on-tertiary-container": token("on-fg"),
        "inverse-on-surface": token("on-fg"),
        "soft": token("soft"),
        "secondary": token("soft"),
        "tertiary": token("soft"),
        "secondary-fixed-dim": token("soft"),
        "tertiary-container": token("soft"),
        "muted": token("muted"),
        "on-surface-variant": token("muted"),
        "faint": token("faint"),
        "outline": token("faint"),
        "background": token("background"),
        "surface": token("background"),
        "surface-dim": token("background"),
        "surface-container-lowest": token("background"),
        "card": token("card"),
        "surface-container-low": token("card"),
        "inset": token("inset"),
        "surface-container": token("inset"),
        "raised": token("raised"),
        "surface-container-high": token("raised"),
        "secondary-container": token("raised"),
        "surface-bright": token("raised"),
        "surface-container-highest": token("raised-more"),
        "surface-variant": token("raised-more"),
        "raised-more": token("raised-more"),
        "line": token("line"),
        "outline-variant": token("line"),
        "error": token("error"),
        "on-error-container": token("error"),
        "error-container": token("error-container"),
        // Older pages still name these hues; the brand has no accent colour
        purple: colors.neutral,
        violet: colors.neutral,
        fuchsia: colors.neutral,
        pink: colors.neutral,
        indigo: colors.neutral,
        orange: colors.neutral
      },
      // Status text darkens in light mode so it stays readable on white
      textColor: Object.fromEntries([
        ...["green", "emerald", "teal"].map((name) => [name, status("good")]),
        ...["amber", "yellow"].map((name) => [name, status("warn")]),
        ...["red", "rose"].map((name) => [name, status("bad")]),
        ...["blue", "sky", "cyan"].map((name) => [name, status("info")]),
        ...["zinc", "gray", "neutral", "purple", "violet", "fuchsia", "pink", "indigo", "orange"].map((name) => [name, {
          300: token("soft"), 400: token("muted"), 500: token("faint"),
        }]),
      ]),
      borderRadius: {
        "DEFAULT": "1rem",
        "lg": "2rem",
        "xl": "3rem",
        "full": "9999px"
      },
      spacing: {
        "lg": "48px",
        "md": "24px",
        "gutter": "24px",
        "base": "8px",
        "margin-mobile": "16px",
        "xl": "80px",
        "xs": "4px",
        "sm": "12px",
        "margin-desktop": "64px"
      },
      fontFamily: {
        // The older pages ask for poppins and inter by name; the whole site now uses one typeface
        sans: ["Switzer", "Helvetica Neue", "Arial", "sans-serif"],
        poppins: ["Switzer", "Helvetica Neue", "Arial", "sans-serif"],
        inter: ["Switzer", "Helvetica Neue", "Arial", "sans-serif"]
      }
    },
  },
  plugins: [],
}
