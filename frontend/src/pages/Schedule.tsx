import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import Alert from '@mui/material/Alert'
import AlertTitle from '@mui/material/AlertTitle'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import LinearProgress from '@mui/material/LinearProgress'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Slider from '@mui/material/Slider'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import useMediaQuery from '@mui/material/useMediaQuery'
import type { Theme } from '@mui/material/styles'
import { api, type Task, type Weights } from '../api/client'
import { useBlockedDates, useProjects, useSchedule, useSettings, useTasks } from '../api/hooks'
import Agenda from '../components/Agenda'
import { EmptyState, PageHeader } from '../components/common'
import TaskDialog from '../components/TaskDialog'
import TaskDrawer from '../components/TaskDrawer'
import Timeline from '../components/Timeline'
import { day, hours } from '../format'

const SLIDERS: { key: keyof Weights; label: string; hint: string }[] = [
  { key: 'urgency', label: 'Urgency', hint: 'Calendar days until the deadline' },
  { key: 'importance', label: 'Importance', hint: 'Task priority 1–5' },
  { key: 'slack', label: 'Tightness', hint: 'Working hours of slack in the dependency chain' },
]

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return debounced
}

function Kpi({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" sx={{ fontWeight: 700, color: danger ? 'error.main' : 'text.primary' }}>
        {value}
      </Typography>
    </Paper>
  )
}

const kpiGrid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 2, mb: 3 }

export default function Schedule() {
  const desktop = useMediaQuery((theme: Theme) => theme.breakpoints.up('md'))
  const settings = useSettings()
  const projects = useProjects()
  const tasks = useTasks()
  const blocked = useBlockedDates()
  const [draft, setDraft] = useState<Weights | null>(null)
  const schedule = useSchedule(useDebounced(draft, 300))
  const [selected, setSelected] = useState<number | null>(null)
  const [editing, setEditing] = useState<Task | null>(null)
  const [projectFilter, setProjectFilter] = useState<number | ''>('')
  const saveDefault = useMutation({
    mutationFn: (w: Weights) =>
      api('/settings/', {
        method: 'PATCH',
        body: { weight_urgency: w.urgency, weight_importance: w.importance, weight_slack: w.slack },
      }),
    onSuccess: () => setDraft(null),
  })

  if (schedule.isError && !schedule.data) {
    return (
      <EmptyState
        title="Couldn't load your schedule"
        text={schedule.error.message}
        action={<Button onClick={() => schedule.refetch()}>Try again</Button>}
      />
    )
  }
  if (!schedule.data || !settings.data || !projects.data || !blocked.data) {
    return (
      <>
        <Skeleton variant="text" width={220} height={56} sx={{ mb: 2 }} />
        <Box sx={kpiGrid}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} variant="rounded" height={84} />
          ))}
        </Box>
        <Skeleton variant="rounded" height={160} sx={{ mb: 3 }} />
        <Skeleton variant="rounded" height={420} />
      </>
    )
  }

  const plan = schedule.data
  const saved = {
    urgency: settings.data.weight_urgency,
    importance: settings.data.weight_importance,
    slack: settings.data.weight_slack,
  }
  const weights = draft ?? saved
  const projectMap = new Map(projects.data.map((p) => [p.id, p]))
  const visible = plan.tasks.filter((t) => projectFilter === '' || t.project_id === projectFilter)
  const atRisk = plan.tasks.filter((t) => t.at_risk)
  const today = plan.meta.now.slice(0, 10)
  const { summary, meta } = plan

  const setWeight = (key: keyof Weights, value: number) => {
    const next = { ...weights, [key]: value }
    if (next.urgency + next.importance + next.slack > 0) setDraft(next)
  }

  return (
    <>
      <PageHeader title="Schedule">
        <Chip
          variant="outlined"
          color={meta.cache === 'hit' ? 'success' : 'default'}
          label={`cache ${meta.cache.toUpperCase()} · ${Math.round(meta.ms)} ms · ${meta.count} tasks`}
        />
        <TextField
          select
          size="small"
          label="Show project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value === '' ? '' : Number(e.target.value))}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="">All projects</MenuItem>
          {projects.data.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.name}
            </MenuItem>
          ))}
        </TextField>
      </PageHeader>

      <Box sx={kpiGrid}>
        <Kpi label="Planned / available" value={`${hours(summary.planned_hours)} / ${hours(summary.available_hours)}`} />
        <Kpi label="Utilization" value={`${Math.round(summary.utilization * 100)}%`} />
        <Kpi label="At risk" value={String(summary.at_risk_count)} danger={summary.at_risk_count > 0} />
        <Kpi label="Projected finish" value={summary.finish_date ? day(summary.finish_date) : '—'} />
      </Box>

      <Paper variant="outlined" sx={{ p: 2, mb: 3 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, columnGap: 4, rowGap: 1 }}>
          {SLIDERS.map((s) => (
            <Box key={s.key}>
              <Typography id={`weight-${s.key}`} variant="body2" sx={{ fontWeight: 600 }}>
                {s.label}: {weights[s.key]}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {s.hint}
              </Typography>
              <Slider
                aria-labelledby={`weight-${s.key}`}
                min={0}
                max={10}
                step={1}
                marks
                valueLabelDisplay="auto"
                value={weights[s.key]}
                onChange={(_, value) => setWeight(s.key, value as number)}
              />
            </Box>
          ))}
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', '& button': { whiteSpace: 'nowrap' } }}>
          <Button disabled={!draft} onClick={() => setDraft(null)}>
            Reset
          </Button>
          <Button variant="outlined" disabled={!draft} loading={saveDefault.isPending} onClick={() => draft && saveDefault.mutate(draft)}>
            Save as default
          </Button>
          <Typography variant="caption" color="text.secondary">
            At least one weight stays above 0.
          </Typography>
        </Stack>
      </Paper>

      {atRisk.length > 0 && (
        <Alert severity="error" sx={{ mb: 3 }}>
          <AlertTitle>At risk ({atRisk.length})</AlertTitle>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {atRisk.map((t) => (
              <li key={t.id}>
                <strong>{t.title}</strong>: {t.explanation[t.explanation.length - 1]}
              </li>
            ))}
          </Box>
        </Alert>
      )}

      <Box sx={{ height: 4, mb: 1 }}>{schedule.isFetching && <LinearProgress aria-label="Updating plan" />}</Box>
      {plan.tasks.length === 0 ? (
        <EmptyState
          title="Nothing to schedule"
          text="You have no open tasks. Add one and it will appear here."
          action={
            <Button variant="contained" component={Link} to="/tasks">
              Add a task
            </Button>
          }
        />
      ) : desktop ? (
        <Timeline
          tasks={visible}
          settings={settings.data}
          blocked={blocked.data}
          projects={projectMap}
          today={today}
          onSelect={setSelected}
        />
      ) : (
        <Agenda tasks={visible} projects={projectMap} onSelect={setSelected} />
      )}

      <TaskDrawer
        plan={plan.tasks.find((t) => t.id === selected)}
        tasks={tasks.data ?? []}
        projects={projectMap}
        onClose={() => setSelected(null)}
        onEdit={(task) => {
          setSelected(null)
          setEditing(task)
        }}
      />
      {editing && (
        <TaskDialog task={editing} tasks={tasks.data ?? []} projects={projects.data} onClose={() => setEditing(null)} />
      )}
    </>
  )
}
