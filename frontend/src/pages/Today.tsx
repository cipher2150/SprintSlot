import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { save } from '../api/client'
import { useToday } from '../api/hooks'
import { EmptyState, PageHeader, ProjectChip } from '../components/common'
import { clock, day } from '../format'

export default function Today() {
  const today = useToday()
  const done = useMutation({ mutationFn: (id: number) => save('tasks', { status: 'done' }, id) })

  if (!today.data) {
    return (
      <>
        <PageHeader title="Today" />
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rounded" height={64} sx={{ mb: 1 }} />
        ))}
      </>
    )
  }

  const { blocks, date } = today.data
  return (
    <>
      <PageHeader title={`Today · ${day(date)}`} />
      {blocks.length === 0 ? (
        <EmptyState
          title="Nothing planned for today"
          text="Today's free hours are used up or there is no open work. Add a task or check tomorrow on the schedule."
          action={
            <Button variant="contained" component={Link} to="/tasks">
              Add a task
            </Button>
          }
        />
      ) : (
        <Paper variant="outlined">
          <List>
            {blocks.map((b) => {
              const labelId = `today-${b.task_id}`
              const pending = done.isPending && done.variables === b.task_id
              return (
                <ListItem key={`${b.task_id}-${b.start}`}>
                  <ListItemIcon>
                    <Checkbox
                      edge="start"
                      checked={pending}
                      disabled={done.isPending}
                      onChange={() => done.mutate(b.task_id)}
                      slotProps={{ input: { 'aria-labelledby': labelId } }}
                    />
                  </ListItemIcon>
                  <ListItemText
                    id={labelId}
                    primary={`${clock(b.start)}–${clock(b.end)}  ${b.title}`}
                    slotProps={{ secondary: { component: 'div' } }}
                    secondary={
                      <Stack component="span" direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
                        <ProjectChip project={b.project} />
                        {b.at_risk && <WarningAmberIcon color="error" fontSize="small" titleAccess="At risk" />}
                      </Stack>
                    }
                  />
                </ListItem>
              )
            })}
          </List>
        </Paper>
      )}
    </>
  )
}
