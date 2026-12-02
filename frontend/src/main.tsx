import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import App from './App'
import { ApiError, notifyError } from './api/client'
import { theme } from './theme'

const announce = (error: Error) => {
  if (!(error instanceof ApiError && error.status === 401)) notifyError(error.message)
}

const queryClient: QueryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
  queryCache: new QueryCache({ onError: announce }),
  // Every write can change the plan, so any successful mutation refreshes every query (schedule and today included).
  mutationCache: new MutationCache({ onError: announce, onSuccess: () => queryClient.invalidateQueries() }),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
