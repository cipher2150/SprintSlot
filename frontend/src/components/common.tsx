import type { ReactNode } from 'react'
import Box from '@mui/material/Box'
import Chip from '@mui/material/Chip'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import type { Project } from '../api/client'
import { projectSx } from '../theme'

export function ProjectChip({ project }: { project?: Project }) {
  if (!project) return null
  return <Chip size="small" label={project.name} sx={projectSx(project.color)} />
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
      <Typography variant="h6" component="p" gutterBottom>
        {title}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: action ? 2 : 0 }}>
        {text}
      </Typography>
      {action}
    </Paper>
  )
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, mb: 3 }}>
      <Typography variant="h4" component="h1" sx={{ fontWeight: 700, flexGrow: 1 }}>
        {title}
      </Typography>
      {children}
    </Box>
  )
}
