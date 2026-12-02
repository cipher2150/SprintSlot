import { useEffect, useState } from 'react'
import Alert from '@mui/material/Alert'
import Snackbar from '@mui/material/Snackbar'
import { errorBus } from '../api/client'

export default function ErrorSnackbar() {
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const show = (e: Event) => setMessage((e as CustomEvent<string>).detail)
    errorBus.addEventListener('error', show)
    return () => errorBus.removeEventListener('error', show)
  }, [])

  const close = () => setMessage(null)
  return (
    <Snackbar open={message !== null} autoHideDuration={6000} onClose={close}>
      <Alert severity="error" variant="filled" onClose={close} sx={{ width: '100%' }}>
        {message}
      </Alert>
    </Snackbar>
  )
}
