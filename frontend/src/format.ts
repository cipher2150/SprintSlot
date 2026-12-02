import dayjs from 'dayjs'

// The API sends ISO datetimes already in the user's timezone, so wall-clock values are read straight from the string.

/** Minutes since midnight; an end at the next midnight counts as 24:00. */
export const minutesOf = (iso: string, date: string) =>
  iso.slice(0, 10) === date ? Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) : 24 * 60

export const clock = (iso: string) => iso.slice(11, 16)
export const hours = (h: number) => `${Number(h.toFixed(2))} h`
export const day = (date: string) => dayjs(date).format('ddd D MMM')
