import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  api,
  fetchAllTasks,
  type BlockedDate,
  type Plan,
  type Project,
  type Settings,
  type Today,
  type Weights,
} from './client'

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/projects/') })
export const useTasks = () => useQuery({ queryKey: ['tasks'], queryFn: fetchAllTasks })
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api<Settings>('/settings/') })
export const useBlockedDates = () =>
  useQuery({ queryKey: ['blocked-dates'], queryFn: () => api<BlockedDate[]>('/blocked-dates/') })
export const useToday = () => useQuery({ queryKey: ['today'], queryFn: () => api<Today>('/schedule/today/') })

export const useSchedule = (weights: Weights | null) =>
  useQuery({
    queryKey: ['schedule', weights],
    queryFn: () =>
      api<Plan>(weights ? `/schedule/?${new URLSearchParams(Object.entries(weights).map(([k, v]) => [k, String(v)]))}` : '/schedule/'),
    placeholderData: keepPreviousData, // keep the previous plan on screen while slider changes refetch
  })
