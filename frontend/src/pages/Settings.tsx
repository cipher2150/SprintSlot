import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import FormHelperText from '@mui/material/FormHelperText'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemText from '@mui/material/ListItemText'
import MenuItem from '@mui/material/MenuItem'
import Paper from '@mui/material/Paper'
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import { ApiError, api, remove, save, type Project, type Settings } from '../api/client'
import { useBlockedDates, useProjects, useSettings } from '../api/hooks'
import { PageHeader } from '../components/common'
import { day } from '../format'
import { PROJECT_COLORS, PROJECT_COLOR_KEYS, type ProjectColor } from '../theme'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const TIMEZONES = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])]

const fieldErrors = (error: Error | null) => (error instanceof ApiError ? error.fields : {})

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Paper variant="outlined" component="section" sx={{ p: 3, mb: 3 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  )
}

function HoursForm({ settings }: { settings: Settings }) {
  const [form, setForm] = useState({
    timezone: settings.timezone,
    day_start: settings.day_start.slice(0, 5),
    weekly_hours: settings.weekly_hours,
  })
  const submit = useMutation({ mutationFn: () => api<Settings>('/settings/', { method: 'PATCH', body: form }) })
  const errors = fieldErrors(submit.error)
  const setHours = (i: number, value: number) =>
    setForm((f) => ({ ...f, weekly_hours: f.weekly_hours.map((h, j) => (j === i ? value : h)) }))

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    submit.mutate()
  }

  return (
    <Box component="form" onSubmit={onSubmit}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3 }}>
        <Autocomplete
          options={TIMEZONES}
          value={form.timezone}
          disableClearable
          onChange={(_, timezone) => setForm((f) => ({ ...f, timezone }))}
          sx={{ flex: 2 }}
          renderInput={(params) => (
            <TextField {...params} label="Timezone" error={Boolean(errors.timezone)} helperText={errors.timezone?.[0]} />
          )}
        />
        <TextField
          label="Day starts at"
          type="time"
          value={form.day_start}
          onChange={(e) => setForm((f) => ({ ...f, day_start: e.target.value }))}
          slotProps={{ htmlInput: { step: 900 }, inputLabel: { shrink: true } }}
          error={Boolean(errors.day_start)}
          helperText={errors.day_start?.[0] ?? 'Multiples of 15 minutes'}
          sx={{ flex: 1 }}
        />
      </Stack>
      <Typography id="hours-label" variant="subtitle2" sx={{ mb: 1 }}>
        Free hours per weekday
      </Typography>
      <Box
        role="group"
        aria-labelledby="hours-label"
        sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(4, 1fr)', md: 'repeat(7, 1fr)' }, gap: 2 }}
      >
        {WEEKDAYS.map((name, i) => (
          <Box key={name}>
            <TextField
              label={name}
              type="number"
              fullWidth
              value={form.weekly_hours[i]}
              onChange={(e) => setHours(i, Number(e.target.value))}
              slotProps={{ htmlInput: { step: 0.25, min: 0, max: 16 } }}
            />
            <LinearProgress
              variant="determinate"
              value={(Math.min(form.weekly_hours[i], 16) / 16) * 100}
              aria-hidden
              sx={{ mt: 1, height: 6, borderRadius: 3 }}
            />
          </Box>
        ))}
      </Box>
      {errors.weekly_hours && <FormHelperText error>{errors.weekly_hours[0]}</FormHelperText>}
      {errors.non_field_errors && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {errors.non_field_errors[0]}
        </Alert>
      )}
      <Button type="submit" variant="contained" loading={submit.isPending} sx={{ mt: 3 }}>
        Save working hours
      </Button>
    </Box>
  )
}

function BlockedDates() {
  const blocked = useBlockedDates()
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  const add = useMutation({
    mutationFn: () => save('blocked-dates', { date, reason }),
    onSuccess: () => {
      setDate('')
      setReason('')
    },
  })
  const del = useMutation({ mutationFn: (id: number) => remove('blocked-dates', id) })
  const errors = fieldErrors(add.error)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }

  return (
    <>
      <Stack component="form" onSubmit={onSubmit} direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
        <TextField
          label="Date"
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          error={Boolean(errors.date)}
          helperText={errors.date?.[0]}
        />
        <TextField label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} sx={{ flex: 1 }} {...(errors.reason ? { error: true, helperText: errors.reason[0] } : {})} />
        <Button type="submit" variant="outlined" loading={add.isPending}>
          Block date
        </Button>
      </Stack>
      {!blocked.data ? (
        <Skeleton variant="rounded" height={48} />
      ) : blocked.data.length === 0 ? (
        <Typography color="text.secondary">No blocked dates. Every weekday uses its hours above.</Typography>
      ) : (
        <List dense>
          {blocked.data.map((b) => (
            <ListItem
              key={b.id}
              divider
              secondaryAction={
                <IconButton edge="end" aria-label={`Unblock ${day(b.date)}`} onClick={() => del.mutate(b.id)}>
                  <DeleteIcon />
                </IconButton>
              }
            >
              <ListItemText primary={day(b.date)} secondary={b.reason || null} />
            </ListItem>
          ))}
        </List>
      )}
    </>
  )
}

function ColorSelect({ value, onChange }: { value: ProjectColor; onChange: (c: ProjectColor) => void }) {
  return (
    <TextField select label="Color" value={value} onChange={(e) => onChange(e.target.value as ProjectColor)} sx={{ minWidth: 150 }}>
      {PROJECT_COLOR_KEYS.map((c) => (
        <MenuItem key={c} value={c}>
          <Box
            component="span"
            sx={(theme) => ({
              width: 14,
              height: 14,
              borderRadius: '50%',
              mr: 1,
              display: 'inline-block',
              verticalAlign: 'middle',
              bgcolor: PROJECT_COLORS[c].light,
              ...theme.applyStyles('dark', { bgcolor: PROJECT_COLORS[c].dark }),
            })}
          />
          {c}
        </MenuItem>
      ))}
    </TextField>
  )
}

function ProjectRow({ project }: { project: Project }) {
  const [name, setName] = useState(project.name)
  const update = useMutation({ mutationFn: (body: Partial<Project>) => save('projects', body, project.id) })
  const del = useMutation({ mutationFn: () => remove('projects', project.id) })
  const errors = fieldErrors(update.error)

  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-start' } }}>
      <TextField
        label="Project name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== project.name && update.mutate({ name })}
        error={Boolean(errors.name)}
        helperText={errors.name?.[0]}
        sx={{ flex: 1 }}
      />
      <ColorSelect value={project.color} onChange={(color) => update.mutate({ color })} />
      <IconButton aria-label={`Delete project ${project.name}`} onClick={() => del.mutate()} sx={{ alignSelf: 'center' }}>
        <DeleteIcon />
      </IconButton>
    </Stack>
  )
}

function Projects() {
  const projects = useProjects()
  const [name, setName] = useState('')
  const [color, setColor] = useState<ProjectColor>('indigo')
  const add = useMutation({ mutationFn: () => save('projects', { name, color }), onSuccess: () => setName('') })
  const errors = fieldErrors(add.error)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate()
  }

  return (
    <Stack spacing={2}>
      {!projects.data ? (
        <Skeleton variant="rounded" height={56} />
      ) : (
        projects.data.map((p) => <ProjectRow key={`${p.id}-${p.name}`} project={p} />)
      )}
      <Stack component="form" onSubmit={onSubmit} direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ pt: 1 }}>
        <TextField
          label="New project"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={Boolean(errors.name)}
          helperText={errors.name?.[0]}
          sx={{ flex: 1 }}
        />
        <ColorSelect value={color} onChange={setColor} />
        <Button type="submit" variant="outlined" loading={add.isPending}>
          Add project
        </Button>
      </Stack>
    </Stack>
  )
}

export default function SettingsPage() {
  const settings = useSettings()
  return (
    <>
      <PageHeader title="Settings" />
      <Section title="Working hours">
        {settings.data ? <HoursForm settings={settings.data} /> : <Skeleton variant="rounded" height={200} />}
      </Section>
      <Section title="Blocked dates">
        <BlockedDates />
      </Section>
      <Section title="Projects">
        <Projects />
      </Section>
    </>
  )
}
