import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogContentText from '@mui/material/DialogContentText'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import EditIcon from '@mui/icons-material/EditOutlined'
import { DataGrid, type GridColDef } from '@mui/x-data-grid'
import { remove, type Task } from '../api/client'
import { useProjects, useSchedule, useTasks } from '../api/hooks'
import TaskDialog from '../components/TaskDialog'
import { EmptyState, PageHeader, ProjectChip } from '../components/common'
import { day, hours } from '../format'

export default function Tasks() {
  const tasks = useTasks()
  const projects = useProjects()
  const schedule = useSchedule(null)
  const [editing, setEditing] = useState<Task | null | undefined>(undefined) // undefined = closed, null = new
  const [deleting, setDeleting] = useState<Task | null>(null)
  const del = useMutation({ mutationFn: (id: number) => remove('tasks', id), onSuccess: () => setDeleting(null) })

  const projectMap = new Map((projects.data ?? []).map((p) => [p.id, p]))
  const atRisk = new Set(schedule.data?.tasks.filter((t) => t.at_risk).map((t) => t.id))

  const columns: GridColDef<Task>[] = [
    { field: 'title', headerName: 'Title', flex: 1, minWidth: 200 },
    {
      field: 'project',
      headerName: 'Project',
      width: 170,
      valueGetter: (_, row) => projectMap.get(row.project)?.name,
      renderCell: ({ row }) => <ProjectChip project={projectMap.get(row.project)} />,
    },
    { field: 'duration_hours', headerName: 'Duration', width: 100, valueFormatter: (v: number) => hours(v) },
    { field: 'deadline', headerName: 'Deadline', width: 120, valueFormatter: (v: string | null) => (v ? day(v) : '—') },
    { field: 'priority', headerName: 'Priority', width: 90, type: 'number' },
    { field: 'deps', headerName: 'Deps', width: 80, type: 'number', valueGetter: (_, row) => row.dependencies.length },
    {
      field: 'status',
      headerName: 'Status',
      width: 100,
      renderCell: ({ value }) => (
        <Chip size="small" label={value === 'done' ? 'Done' : 'To do'} color={value === 'done' ? 'success' : 'default'} />
      ),
    },
    {
      field: 'risk',
      headerName: 'Risk',
      width: 100,
      valueGetter: (_, row) => atRisk.has(row.id),
      renderCell: ({ value }) => (value ? <Chip size="small" color="error" label="At risk" /> : null),
    },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 110,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <>
          <IconButton aria-label={`Edit ${row.title}`} onClick={() => setEditing(row)}>
            <EditIcon />
          </IconButton>
          <IconButton aria-label={`Delete ${row.title}`} onClick={() => setDeleting(row)}>
            <DeleteIcon />
          </IconButton>
        </>
      ),
    },
  ]

  const noProjects = projects.data?.length === 0
  return (
    <>
      <PageHeader title="Tasks">
        <Button variant="contained" disabled={!projects.data?.length} onClick={() => setEditing(null)}>
          Add task
        </Button>
      </PageHeader>

      {noProjects ? (
        <EmptyState
          title="Create a project first"
          text="Every task belongs to a project."
          action={
            <Button variant="contained" component={Link} to="/settings">
              Go to settings
            </Button>
          }
        />
      ) : tasks.data?.length === 0 ? (
        <EmptyState
          title="No tasks yet"
          text="Add your first task and SprintSlot will place it in your free hours."
          action={
            <Button variant="contained" onClick={() => setEditing(null)}>
              Add your first task
            </Button>
          }
        />
      ) : (
        <Box sx={{ height: 'calc(100vh - 200px)', minHeight: 420 }}>
          <DataGrid
            rows={tasks.data ?? []}
            columns={columns}
            loading={tasks.isPending || projects.isPending}
            disableRowSelectionOnClick
            initialState={{ pagination: { paginationModel: { pageSize: 50 } } }}
            pageSizeOptions={[25, 50, 100]}
          />
        </Box>
      )}

      {editing !== undefined && projects.data && (
        <TaskDialog task={editing} tasks={tasks.data ?? []} projects={projects.data} onClose={() => setEditing(undefined)} />
      )}
      <Dialog open={Boolean(deleting)} onClose={() => setDeleting(null)}>
        <DialogTitle>Delete task?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            “{deleting?.title}” will be deleted, and tasks that depend on it will no longer wait for it.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleting(null)}>Cancel</Button>
          <Button color="error" variant="contained" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
