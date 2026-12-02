import { useMutation } from '@tanstack/react-query'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import Drawer from '@mui/material/Drawer'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import CloseIcon from '@mui/icons-material/Close'
import { save, type PlanTask, type Project, type Task } from '../api/client'
import { hours } from '../format'
import { ProjectChip } from './common'

type Props = {
  plan?: PlanTask
  tasks: Task[]
  projects: Map<number, Project>
  onClose: () => void
  onEdit: (task: Task) => void
}

const LABELS = { urgency: 'Urgency', importance: 'Importance', tightness: 'Tightness' } as const

export default function TaskDrawer({ plan, tasks, projects, onClose, onEdit }: Props) {
  const markDone = useMutation({
    mutationFn: (id: number) => save('tasks', { status: 'done' }, id),
    onSuccess: onClose,
  })
  const task = tasks.find((t) => t.id === plan?.id)
  const title = (id: number) => tasks.find((t) => t.id === id)?.title ?? `#${id}`
  const chipGroups: [string, number[]][] = [
    ['Depends on', task?.dependencies ?? []],
    ['Blocks', tasks.filter((t) => plan && t.dependencies.includes(plan.id)).map((t) => t.id)],
  ]

  return (
    <Drawer anchor="right" open={Boolean(plan)} onClose={onClose}>
      {plan && (
        <Box sx={{ width: { xs: '100vw', sm: 420 }, p: 3 }} role="region" aria-label={`Details for ${plan.title}`}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mb: 1 }}>
            <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
              {plan.title}
            </Typography>
            <IconButton aria-label="Close details" onClick={onClose}>
              <CloseIcon />
            </IconButton>
          </Box>
          <Stack direction="row" spacing={1} sx={{ mb: 3 }}>
            <ProjectChip project={projects.get(plan.project_id)} />
            {plan.at_risk && <Chip size="small" color="error" label="At risk" />}
          </Stack>

          <Typography variant="overline" component="h3">
            Score {plan.score.toFixed(1)}
          </Typography>
          <Stack spacing={1.5} sx={{ mb: 3 }}>
            {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((key) => {
              const c = plan.components[key]
              const id = `score-${key}`
              return (
                <Box key={key}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography variant="body2" id={id}>
                      {LABELS[key]}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {c.points.toFixed(1)} / {c.max_points}
                    </Typography>
                  </Box>
                  <LinearProgress
                    variant="determinate"
                    value={c.max_points ? (100 * c.points) / c.max_points : 0}
                    aria-labelledby={id}
                    sx={{ height: 8, borderRadius: 4 }}
                  />
                </Box>
              )
            })}
          </Stack>

          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1, mb: 3, textAlign: 'center' }}>
            {[
              ['Earliest start', hours(plan.es)],
              ['Latest start', plan.ls === null ? '∞' : hours(plan.ls)],
              ['Slack', plan.slack_hours === null ? '∞' : hours(plan.slack_hours)],
            ].map(([label, value]) => (
              <Box key={label} sx={{ p: 1, borderRadius: 1, bgcolor: 'action.hover' }}>
                <Typography variant="caption" color="text.secondary">
                  {label}
                </Typography>
                <Typography sx={{ fontWeight: 600 }}>{value}</Typography>
              </Box>
            ))}
          </Box>

          {chipGroups.map(([label, ids]) => (
            <Box key={label} sx={{ mb: 2 }}>
              <Typography variant="overline" component="h3">
                {label}
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                {ids.length ? (
                  ids.map((id) => <Chip key={id} size="small" variant="outlined" label={title(id)} />)
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    Nothing
                  </Typography>
                )}
              </Box>
            </Box>
          ))}

          <Divider sx={{ my: 2 }} />
          <Typography variant="overline" component="h3">
            Why here
          </Typography>
          <Box component="ul" sx={{ pl: 2.5, mt: 0, mb: 3 }}>
            {plan.explanation.map((line) => (
              <Typography component="li" variant="body2" key={line} sx={{ mb: 0.5 }}>
                {line}
              </Typography>
            ))}
          </Box>

          <Stack direction="row" spacing={1}>
            <Button variant="contained" loading={markDone.isPending} onClick={() => markDone.mutate(plan.id)}>
              Mark done
            </Button>
            <Button variant="outlined" disabled={!task} onClick={() => task && onEdit(task)}>
              Edit
            </Button>
          </Stack>
        </Box>
      )}
    </Drawer>
  )
}
