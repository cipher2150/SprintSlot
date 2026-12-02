import { createTheme, type Theme } from '@mui/material/styles'

// Light variants carry white text (contrast >= 4.5:1); dark variants carry near-black text.
export const PROJECT_COLORS = {
  indigo: { light: '#4F46E5', dark: '#A5B4FC' },
  teal: { light: '#0F766E', dark: '#5EEAD4' },
  amber: { light: '#B45309', dark: '#FCD34D' },
  rose: { light: '#BE123C', dark: '#FDA4AF' },
  sky: { light: '#0369A1', dark: '#7DD3FC' },
  lime: { light: '#4D7C0F', dark: '#BEF264' },
  violet: { light: '#6D28D9', dark: '#C4B5FD' },
  orange: { light: '#C2410C', dark: '#FDBA74' },
} as const

export type ProjectColor = keyof typeof PROJECT_COLORS
export const PROJECT_COLOR_KEYS = Object.keys(PROJECT_COLORS) as ProjectColor[]

export const projectSx = (color: ProjectColor) => (theme: Theme) => ({
  bgcolor: PROJECT_COLORS[color].light,
  color: '#FFFFFF',
  ...theme.applyStyles('dark', { bgcolor: PROJECT_COLORS[color].dark, color: '#0B1020' }),
})

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: { palette: { primary: { main: '#4F46E5' }, background: { default: '#F6F7FB' } } },
    dark: { palette: { primary: { main: '#818CF8' }, background: { default: '#0B1020', paper: '#131A33' } } },
  },
  typography: {
    fontFamily: '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    button: { textTransform: 'none', fontWeight: 600 },
  },
  spacing: 8,
  shape: { borderRadius: 10 },
})
