import colors from "tailwindcss/colors";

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
        // Brand palette: ink, paper, black and white
        "ink": "#0f1011",
        "paper": "#f4f4f2",
        "secondary-fixed-dim": "#d4d4d8",
        "secondary-container": "#3a3b3d",
        "on-error": "#690005",
        "on-primary-fixed-variant": "#3a3b3d",
        "outline": "#8c8c89",
        "on-tertiary-fixed": "#0f1011",
        "on-secondary-fixed-variant": "#3a3b3d",
        "tertiary-fixed": "#f4f4f2",
        "on-secondary": "#0f1011",
        "surface-container-high": "#2a2a2c",
        "on-primary": "#0f1011",
        "surface-dim": "#0f1011",
        "surface-container-highest": "#353437",
        "primary": "#f4f4f2",
        "inverse-surface": "#f4f4f2",
        "primary-container": "#ffffff",
        "primary-fixed-dim": "#f4f4f2",
        "tertiary": "#d4d4d8",
        "on-error-container": "#ffdad6",
        "on-secondary-container": "#f4f4f2",
        "on-background": "#f4f4f2",
        "surface-container-low": "#1c1b1d",
        "inverse-primary": "#3a3b3d",
        "surface-tint": "#f4f4f2",
        "tertiary-fixed-dim": "#d4d4d8",
        "secondary": "#d4d4d8",
        "on-surface-variant": "#b5b5b1",
        "on-tertiary-container": "#0f1011",
        "error": "#ffb4ab",
        "secondary-fixed": "#f4f4f2",
        "on-primary-container": "#0f1011",
        "error-container": "#93000a",
        "primary-fixed": "#ffffff",
        "on-secondary-fixed": "#0f1011",
        "surface-container": "#201f22",
        "tertiary-container": "#d4d4d8",
        "on-surface": "#f4f4f2",
        "on-primary-fixed": "#0f1011",
        "on-tertiary-fixed-variant": "#3a3b3d",
        "surface-bright": "#39393b",
        "surface-container-lowest": "#0e0e10",
        "surface": "#0f1011",
        "inverse-on-surface": "#313032",
        "on-tertiary": "#0f1011",
        "surface-variant": "#353437",
        "background": "#0f1011",
        "outline-variant": "#4a4b4d",
        // Older pages still name these hues; the brand has no accent colour
        purple: colors.neutral,
        violet: colors.neutral,
        fuchsia: colors.neutral,
        pink: colors.neutral,
        indigo: colors.neutral,
        orange: colors.neutral
      },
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
