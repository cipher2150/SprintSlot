import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import FormControl from '@mui/material/FormControl'
import FormHelperText from '@mui/material/FormHelperText'
import FormLabel from '@mui/material/FormLabel'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { ApiError, save, type Project, type Task } from '../api/client'

type Props = { task: Task | null; tasks: Task[]; projects: Project[]; onClose: () => void }

/** The task itself and everything that (transitively) depends on it: picking any of them would create a cycle. */
function downstream(id: number, tasks: Task[]) {
  const out = new Set([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const t of tasks) {
      if (!out.has(t.id) && t.dependencies.some((d) => out.has(d))) {
        out.add(t.id)
        grew = true
      }
    }
  }
  return out
}

export default function TaskDialog({ task, tasks, projects, onClose }: Props) {
  const [form, setForm] = useState({
    title: task?.title ?? '',
    project: task?.project ?? projects[0]?.id ?? '',
    duration_hours: String(task?.duration_hours ?? 1),
    deadline: task?.deadline ?? '',
    priority: task?.priority ?? 3,
    dependencies: task?.dependencies ?? [],
    notes: task?.notes ?? '',
  })
  const submit = useMutation({
    mutationFn: () =>
      save<Task>(
        'tasks',
        { ...form, duration_hours: Number(form.duration_hours), deadline: form.deadline || null },
        task?.id,
      ),
    onSuccess: onClose,
  })
  const errors = submit.error instanceof ApiError ? submit.error.fields : {}
  const fieldProps = (name: string) => ({ error: Boolean(errors[name]), helperText: errors[name]?.[0] })
  const excluded = task ? downstream(task.id, tasks) : new Set<number>()
  const options = tasks.filter((t) => !excluded.has(t.id))
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    submit.mutate()
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" slotProps={{ paper: { component: 'form', onSubmit } }}>
      <DialogTitle>{task ? 'Edit task' : 'New task'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {(errors.detail || errors.non_field_errors) && (
            <Alert severity="error">{(errors.detail ?? errors.non_field_errors)[0]}</Alert>
          )}
          <TextField label="Title" required autoFocus value={form.title} onChange={(e) => set({ title: e.target.value })} {...fieldProps('title')} />
          <TextField select label="Project" required value={form.project} onChange={(e) => set({ project: Number(e.target.value) })} {...fieldProps('project')}>
            {projects.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </TextField>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Duration (hours)"
              type="number"
              required
              fullWidth
              value={form.duration_hours}
              onChange={(e) => set({ duration_hours: e.target.value })}
              slotProps={{ htmlInput: { step: 0.25, min: 0.25, max: 40 } }}
              {...fieldProps('duration_hours')}
            />
            <TextField
              label="Deadline (optional)"
              type="date"
              fullWidth
              value={form.deadline}
              onChange={(e) => set({ deadline: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
              {...fieldProps('deadline')}
            />
          </Stack>
          <FormControl error={Boolean(errors.priority)}>
            <FormLabel id="priority-label">Priority</FormLabel>
            <ToggleButtonGroup
              exclusive
              aria-labelledby="priority-label"
              value={form.priority}
              onChange={(_, value: number | null) => value && set({ priority: value })}
              sx={{ mt: 1 }}
            >
              {[1, 2, 3, 4, 5].map((p) => (
                <ToggleButton key={p} value={p} aria-label={`Priority ${p}`} sx={{ px: 2.5 }}>
                  {p}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
            {errors.priority && <FormHelperText>{errors.priority[0]}</FormHelperText>}
          </FormControl>
          <Autocomplete
            multiple
            options={options}
            getOptionLabel={(t) => t.title}
            value={tasks.filter((t) => form.dependencies.includes(t.id))}
            onChange={(_, value) => set({ dependencies: value.map((t) => t.id) })}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Depends on"
                error={Boolean(errors.dependencies)}
                helperText={errors.dependencies?.[0] ?? 'Tasks that must finish first. Tasks downstream of this one are hidden.'}
              />
            )}
          />
          <TextField label="Notes" multiline minRows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} {...fieldProps('notes')} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="contained" loading={submit.isPending}>
          {task ? 'Save' : 'Add task'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
