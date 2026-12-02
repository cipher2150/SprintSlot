import { useMutation } from '@tanstack/react-query'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Container from '@mui/material/Container'
import List from '@mui/material/List'
import ListItem from '@mui/material/ListItem'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Typography from '@mui/material/Typography'
import AccountTreeIcon from '@mui/icons-material/AccountTree'
import EventAvailableIcon from '@mui/icons-material/EventAvailable'
import TuneIcon from '@mui/icons-material/Tune'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { createGuest, setToken } from '../api/client'

const FEATURES = [
  { icon: <AccountTreeIcon />, text: 'Respects dependencies and pulls blockers of urgent work forward' },
  { icon: <WarningAmberIcon />, text: 'Flags tasks that will miss their deadline, by how many hours' },
  { icon: <TuneIcon />, text: 'Explains every placement, and re-plans live as you move the weights' },
]

export default function Landing() {
  const start = useMutation({
    mutationFn: createGuest,
    onSuccess: ({ token }) => {
      setToken(token)
      window.location.assign('/schedule')
    },
  })

  return (
    <Container component="main" maxWidth="sm" sx={{ py: { xs: 6, md: 12 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 3 }}>
        <EventAvailableIcon color="primary" fontSize="large" />
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>
          SprintSlot
        </Typography>
      </Box>
      <Typography variant="h5" component="p" sx={{ mb: 3 }}>
        Tell it your tasks and your free hours; it builds the schedule and tells you what will be late.
      </Typography>
      <List sx={{ mb: 3 }}>
        {FEATURES.map((f) => (
          <ListItem key={f.text} disableGutters>
            <ListItemIcon sx={{ color: 'primary.main' }}>{f.icon}</ListItemIcon>
            <ListItemText primary={f.text} />
          </ListItem>
        ))}
      </List>
      <Button size="large" variant="contained" loading={start.isPending} onClick={() => start.mutate()}>
        Try the live demo
      </Button>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
        Creates a private guest account with sample data. No sign-up.
      </Typography>
    </Container>
  )
}
