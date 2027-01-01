type DateInput = string | Date

function formatter(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', ...options })
}

const dateFormat = formatter({ month: 'long', day: 'numeric', year: 'numeric' })
const fullDateFormat = formatter({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const shortDateFormat = formatter({ month: 'short', day: 'numeric', year: 'numeric' })
const monthFormat = formatter({ month: 'short' })
const dayFormat = formatter({ day: 'numeric' })
const yearFormat = formatter({ year: 'numeric' })
const timeFormat = formatter({ hour: 'numeric', minute: '2-digit', hour12: true })
const clockFormat = formatter({
  year: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function parseManilaDate(value: DateInput) {
  if (value instanceof Date) return value
  // Keep calendar dates on the supplied day without parsing in the host time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number)
    return new Date(Date.UTC(year, month - 1, day, 12))
  }
  return new Date(value)
}

export function formatManilaDate(value: DateInput) {
  return dateFormat.format(parseManilaDate(value))
}

export function formatManilaFullDate(value: DateInput) {
  return fullDateFormat.format(parseManilaDate(value))
}

export function formatManilaMonthShort(value: DateInput) {
  return monthFormat.format(parseManilaDate(value))
}

export function formatManilaDay(value: DateInput, padded = false) {
  const day = dayFormat.format(parseManilaDate(value))
  return padded ? day.padStart(2, '0') : day
}

export function formatManilaYear(value: DateInput) {
  return yearFormat.format(parseManilaDate(value))
}

export function formatManilaTime(value: DateInput) {
  return timeFormat.format(parseManilaDate(value)).replace(/\s+/g, ' ')
}

export function formatManilaShortDateTime(value: DateInput) {
  const date = parseManilaDate(value)
  return `${shortDateFormat.format(date)} • ${formatManilaTime(date)}`
}

export function formatManilaLongDateTime(value: DateInput) {
  const date = parseManilaDate(value)
  return `${formatManilaDate(date)} • ${formatManilaTime(date)}`
}

export function getManilaClockParts(date = new Date()) {
  const parts = Object.fromEntries(clockFormat.formatToParts(date).map(({ type, value }) => [type, value]))
  return {
    year: Number(parts.year),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    dayOfWeek: weekdays.indexOf(parts.weekday),
  }
}

export function getManilaYear() {
  return Number(formatManilaYear(new Date()))
}
