import { useState } from 'react'
import dayjs from 'dayjs'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import ButtonBase from '@mui/material/ButtonBase'
import IconButton from '@mui/material/IconButton'
import Paper from '@mui/material/Paper'
import Typography from '@mui/material/Typography'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import type { BlockedDate, PlanTask, Project, Settings } from '../api/client'
import { clock, day, minutesOf } from '../format'
import { projectSx } from '../theme'

const PX_PER_MIN = 1
const mondayOf = (date: string) => dayjs(date).subtract((dayjs(date).day() + 6) % 7, 'day').format('YYYY-MM-DD')

type Props = {
  tasks: PlanTask[]
  settings: Settings
  blocked: BlockedDate[]
  projects: Map<number, Project>
  today: string
  onSelect: (id: number) => void
}

export default function Timeline({ tasks, settings, blocked, projects, today, onSelect }: Props) {
  const [weekStart, setWeekStart] = useState(() => mondayOf(today))
  const blockedBy = new Map(blocked.map((b) => [b.date, b.reason]))
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = dayjs(weekStart).add(i, 'day').format('YYYY-MM-DD')
    return { date, hours: blockedBy.has(date) ? 0 : settings.weekly_hours[i] }
  })

  const [startH, startM] = settings.day_start.split(':').map(Number)
  const dayStart = startH * 60 + startM
  const longest = Math.max(...days.map((d) => d.hours))
  const axisStart = Math.floor(dayStart / 60) * 60
  const axisEnd = Math.max(Math.ceil((dayStart + longest * 60) / 60) * 60, axisStart + 60)
  const axisHours = Array.from({ length: (axisEnd - axisStart) / 60 }, (_, i) => axisStart / 60 + i)
  const height = (axisEnd - axisStart) * PX_PER_MIN

  const shift = (weeks: number) => setWeekStart(dayjs(weekStart).add(weeks, 'week').format('YYYY-MM-DD'))

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <IconButton aria-label="Previous week" onClick={() => shift(-1)}>
          <ChevronLeftIcon />
        </IconButton>
        <Button variant="outlined" size="small" onClick={() => setWeekStart(mondayOf(today))}>
          Today
        </Button>
        <IconButton aria-label="Next week" onClick={() => shift(1)}>
          <ChevronRightIcon />
        </IconButton>
        <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 600, ml: 1 }} aria-live="polite">
          {day(weekStart)} – {day(days[6].date)}
        </Typography>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: '48px repeat(7, minmax(0, 1fr))', columnGap: 1 }}>
        <Box />
        {days.map((d) => (
          <Typography
            key={d.date}
            variant="body2"
            sx={{
              textAlign: 'center',
              fontWeight: d.date === today ? 700 : 500,
              color: d.date === today ? 'primary.main' : 'text.secondary',
              pb: 1,
            }}
          >
            {day(d.date)}
          </Typography>
        ))}

        <Box sx={{ position: 'relative', height }} aria-hidden>
          {axisHours.map((h) => (
            <Typography
              key={h}
              variant="caption"
              color="text.secondary"
              sx={{ position: 'absolute', top: (h * 60 - axisStart) * PX_PER_MIN - 8, right: 4 }}
            >
              {String(h % 24).padStart(2, '0')}:00
            </Typography>
          ))}
        </Box>

        {days.map((d) => {
          const workEnd = dayStart + d.hours * 60
          const items = tasks.flatMap((t) => t.blocks.filter((b) => b.date === d.date).map((b) => ({ t, b })))
          return (
            <Box
              key={d.date}
              role="group"
              aria-label={day(d.date)}
              sx={{
                position: 'relative',
                height,
                borderRadius: 1,
                border: 1,
                borderColor: 'divider',
                backgroundImage: (theme) =>
                  `repeating-linear-gradient(to bottom, ${theme.vars?.palette.divider} 0 1px, transparent 1px ${60 * PX_PER_MIN}px)`,
              }}
            >
              {workEnd < axisEnd && (
                <Box
                  sx={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: (d.hours ? workEnd - axisStart : 0) * PX_PER_MIN,
                    bottom: 0,
                    bgcolor: 'action.hover',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {!d.hours && (
                    <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', px: 0.5 }}>
                      {blockedBy.has(d.date) ? `Blocked${blockedBy.get(d.date) ? `: ${blockedBy.get(d.date)}` : ''}` : 'No hours'}
                    </Typography>
                  )}
                </Box>
              )}
              {items.map(({ t, b }) => {
                const start = minutesOf(b.start, d.date)
                const end = minutesOf(b.end, d.date)
                const project = projects.get(t.project_id)
                return (
                  <ButtonBase
                    key={`${t.id}-${b.start}`}
                    onClick={() => onSelect(t.id)}
                    aria-label={`${t.title}, ${day(d.date)} ${clock(b.start)} to ${clock(b.end)}${t.at_risk ? ', at risk' : ''}`}
                    sx={[
                      project ? projectSx(project.color) : {},
                      {
                        position: 'absolute',
                        top: (start - axisStart) * PX_PER_MIN + 1,
                        height: (end - start) * PX_PER_MIN - 2,
                        left: 3,
                        right: 3,
                        borderRadius: 1,
                        px: 0.75,
                        py: 0.25,
                        display: 'block',
                        textAlign: 'left',
                        overflow: 'hidden',
                        border: 2,
                        borderColor: t.at_risk ? 'error.main' : 'transparent',
                        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 1 },
                      },
                    ]}
                  >
                    <Typography variant="caption" component="span" sx={{ display: 'block', fontWeight: 600, lineHeight: 1.2 }} noWrap>
                      {t.title}
                    </Typography>
                    {end - start >= 45 && (
                      <Typography variant="caption" component="span" sx={{ display: 'block', opacity: 0.85 }}>
                        {clock(b.start)}–{clock(b.end)}
                      </Typography>
                    )}
                  </ButtonBase>
                )
              })}
            </Box>
          )
        })}
      </Box>
    </Paper>
  )
}
