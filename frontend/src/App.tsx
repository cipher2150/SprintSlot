import { Navigate, Route, Routes } from 'react-router'
import { getToken } from './api/client'
import ErrorSnackbar from './components/ErrorSnackbar'
import Layout from './components/Layout'
import Landing from './pages/Landing'
import Schedule from './pages/Schedule'
import SettingsPage from './pages/Settings'
import Tasks from './pages/Tasks'
import Today from './pages/Today'

export default function App() {
  const signedIn = Boolean(getToken())
  return (
    <>
      <Routes>
        <Route path="/" element={signedIn ? <Navigate to="/schedule" replace /> : <Landing />} />
        <Route element={signedIn ? <Layout /> : <Navigate to="/" replace />}>
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/today" element={<Today />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ErrorSnackbar />
    </>
  )
}
