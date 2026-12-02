import type { ProjectColor } from '../theme'

export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:8000').replace(/\/+$/, '')
const TOKEN_KEY = 'sprintslot.token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token: string | null) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY)

export type Project = { id: number; name: string; color: ProjectColor }
export type Task = {
  id: number
  project: number
  title: string
  notes: string
  duration_hours: number
  deadline: string | null
  priority: number
  status: 'todo' | 'done'
  dependencies: number[]
  created_at: string
  updated_at: string
}
export type Settings = {
  timezone: string
  day_start: string
  weekly_hours: number[]
  weight_urgency: number
  weight_importance: number
  weight_slack: number
}
export type BlockedDate = { id: number; date: string; reason: string }
export type Weights = { urgency: number; importance: number; slack: number }
export type ScoreComponent = { value: number; points: number; max_points: number }
export type Block = { date: string; start: string; end: string }
export type PlanTask = {
  id: number
  title: string
  project_id: number
  start: string | null
  end: string | null
  blocks: Block[]
  score: number
  components: { urgency: ScoreComponent; importance: ScoreComponent; tightness: ScoreComponent }
  es: number
  ls: number | null
  slack_hours: number | null
  at_risk: boolean
  lateness_hours: number | null
  unscheduled: boolean
  explanation: string[]
}
export type Meta = { cache: 'hit' | 'miss'; ms: number; count: number; weights: Weights; now: string }
export type Plan = {
  tasks: PlanTask[]
  summary: {
    planned_hours: number
    available_hours: number
    utilization: number
    at_risk_count: number
    finish_date: string | null
  }
  meta: Meta
}
export type TodayBlock = {
  task_id: number
  title: string
  project: Project
  status: 'todo' | 'done'
  at_risk: boolean
  start: string
  end: string
}
export type Today = { date: string; blocks: TodayBlock[]; meta: Meta }
type Page<T> = { count: number; next: string | null; results: T[] }

export type FieldErrors = Record<string, string[]>

export class ApiError extends Error {
  status: number
  fields: FieldErrors

  constructor(status: number, body: unknown) {
    const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
    const fields: FieldErrors = {}
    for (const [key, value] of Object.entries(data)) fields[key] = Array.isArray(value) ? value.map(String) : [String(value)]
    const general = fields.detail?.[0] ?? fields.non_field_errors?.[0]
    super(general ?? (Object.keys(fields).length ? 'Please check the highlighted fields.' : `Request failed (${status})`))
    this.status = status
    this.fields = fields
  }
}

// Every query and mutation error is announced through this bus; <ErrorSnackbar> listens.
export const errorBus = new EventTarget()
export const notifyError = (message: string) => errorBus.dispatchEvent(new CustomEvent('error', { detail: message }))

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_URL}/api${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Token ${token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (res.status === 401) {
    setToken(null)
    window.location.assign('/')
  }
  const data = res.status === 204 ? undefined : await res.json().catch(() => undefined)
  if (!res.ok) throw new ApiError(res.status, data)
  return data as T
}

export async function fetchAllTasks() {
  const all: Task[] = []
  for (let page = 1; ; page++) {
    const res = await api<Page<Task>>(`/tasks/?page_size=500&page=${page}`)
    all.push(...res.results)
    if (!res.next) return all
  }
}

export const save = <T>(resource: string, body: object, id?: number) =>
  api<T>(id ? `/${resource}/${id}/` : `/${resource}/`, { method: id ? 'PATCH' : 'POST', body })

export const remove = (resource: string, id: number) => api<void>(`/${resource}/${id}/`, { method: 'DELETE' })

export const createGuest = () =>
  api<{ token: string }>('/auth/guest/', {
    method: 'POST',
    body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
  })
