import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemText from '@mui/material/ListItemText'
import ListSubheader from '@mui/material/ListSubheader'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import type { PlanTask, Project } from '../api/client'
import { clock, day } from '../format'
import { ProjectChip } from './common'

type Props = { tasks: PlanTask[]; projects: Map<number, Project>; onSelect: (id: number) => void }

export default function Agenda({ tasks, projects, onSelect }: Props) {
  const items = tasks
    .flatMap((t) => t.blocks.map((b) => ({ t, b })))
    .sort((x, y) => x.b.start.localeCompare(y.b.start))
  const dates = [...new Set(items.map((i) => i.b.date))]

  return (
    <Paper variant="outlined">
      <List disablePadding>
        {dates.map((date) => (
          <li key={date}>
            <List disablePadding>
              <ListSubheader>{day(date)}</ListSubheader>
              {items
                .filter((i) => i.b.date === date)
                .map(({ t, b }) => (
                  <ListItemButton key={`${t.id}-${b.start}`} onClick={() => onSelect(t.id)}>
                    <ListItemText
                      primary={t.title}
                      slotProps={{ secondary: { component: 'div' } }}
                      secondary={
                        <Stack component="span" direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
                          <span>
                            {clock(b.start)}–{clock(b.end)}
                          </span>
                          <ProjectChip project={projects.get(t.project_id)} />
                          {t.at_risk && <WarningAmberIcon color="error" fontSize="small" titleAccess="At risk" />}
                        </Stack>
                      }
                    />
                  </ListItemButton>
                ))}
            </List>
          </li>
        ))}
      </List>
    </Paper>
  )
}
