import type { EngineInterface, Register } from 'claude-code'

// Off by default. The plug-in runs only in a project whose folder holds this file.
const SWITCH_FILE = '.limit-stop-on'
// While this file is there too, only the weekly limit counts.
const FIVE_HOUR_OFF_FILE = '.limit-stop-5h-off'
// Where a cloud thread finds the folder of the project it belongs to.
const CLOUD_PROJECT = '/mnt/project-files'

// Optional settings, in the same folder. Without it, DEFAULTS count.
const SETTINGS_FILE = '.limit-stop.json'

type Settings = {
  // Percent of the 5-hour limit at which Claude is told to stop.
  stopAt: number
  // Whether the weekly limit is shared out, one seventh per day.
  weeklyShare: boolean
  // From nightFrom to nightTo o'clock the whole 5-hour limit may be used.
  nightFrom?: number
  nightTo?: number
  timeZone: string
}

const DEFAULTS: Settings = { stopAt: 50, weeklyShare: true, timeZone: 'UTC' }

// After the first notice, repeat it on every Nth tool call.
const REPEAT_EVERY = 10

// The weekly limit is shared out evenly: one part of this many per day.
const DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

function minuteOfDay(now: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)

  return get('hour') * 60 + get('minute')
}

function isHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 24
}

function isTimeZone(value: unknown): value is string {
  try {
    return typeof value === 'string' && Boolean(new Intl.DateTimeFormat('en-GB', { timeZone: value }))
  } catch {
    return false
  }
}

// A value that makes no sense is left out, so its default counts.
function parseSettings(text: string): Settings {
  let raw: any
  try {
    raw = JSON.parse(text)
  } catch {
    return DEFAULTS
  }
  if (raw === null || typeof raw !== 'object') return DEFAULTS

  const hasStop = typeof raw.stopAt === 'number' && raw.stopAt > 0 && raw.stopAt <= 100
  const hasNight = isHour(raw.nightFrom) && isHour(raw.nightTo) && isTimeZone(raw.timeZone)

  return {
    ...DEFAULTS,
    ...(hasStop && { stopAt: raw.stopAt }),
    ...(typeof raw.weeklyShare === 'boolean' && { weeklyShare: raw.weeklyShare }),
    ...(hasNight && { nightFrom: raw.nightFrom, nightTo: raw.nightTo, timeZone: raw.timeZone }),
  }
}

async function projectFiles($: EngineInterface, name: string): Promise<string[]> {
  const folders = [await $.session.root(), await $.session.cwd(), CLOUD_PROJECT]

  return [...new Set(folders)].map(folder => `${folder}/${name}`)
}

async function readSettings($: EngineInterface): Promise<Settings> {
  for (const file of await projectFiles($, SETTINGS_FILE)) {
    if (await $.fs.exists(file)) return parseSettings(await $.fs.read(file))
  }

  return DEFAULTS
}

function describe(s: Settings, isFiveHourOff: boolean): string {
  const night = s.nightFrom === undefined ? '' : ` except from ${s.nightFrom}:00 to ${s.nightTo}:00 (${s.timeZone})`
  const week = 'at one seventh of the weekly limit per day'
  if (isFiveHourOff) {
    return s.weeklyShare ? `Limit stop is off for the 5-hour limit. It still stops ${week}.` : 'Limit stop is off for this project.'
  }

  return `Limit stop is on for this project. It stops at ${s.stopAt}% of the 5-hour limit${night}${s.weeklyShare ? `, and ${week}` : ''}.`
}

async function findFile($: EngineInterface, name: string): Promise<string | undefined> {
  for (const file of await projectFiles($, name)) {
    if (await $.fs.exists(file)) return file
  }

  return undefined
}

async function removeAll($: EngineInterface, name: string): Promise<void> {
  for (const file of await projectFiles($, name)) {
    if (await $.fs.exists(file)) await $.fs.remove(file)
  }
}

async function create($: EngineInterface, name: string): Promise<void> {
  const isCloud = await $.fs.exists(CLOUD_PROJECT)
  const folder = isCloud ? CLOUD_PROJECT : await $.session.root()
  await $.fs.write(`${folder}/${name}`, '')
}

async function setSwitch($: EngineInterface, word: string): Promise<void> {
  if (word === 'on') {
    await create($, SWITCH_FILE)
    await removeAll($, FIVE_HOUR_OFF_FILE)
  } else if (word === 'off all') {
    await removeAll($, SWITCH_FILE)
    await removeAll($, FIVE_HOUR_OFF_FILE)
  } else if ((await findFile($, SWITCH_FILE)) !== undefined) {
    await create($, FIVE_HOUR_OFF_FILE)
  }
}

async function notice($: EngineInterface): Promise<string | undefined> {
  if ((await findFile($, SWITCH_FILE)) === undefined) return undefined
  const isFiveHourOff = (await findFile($, FIVE_HOUR_OFF_FILE)) !== undefined

  const { rateLimits } = await $.session.usage()
  const now = await $.clock.now()
  const { stopAt, weeklyShare, nightFrom, nightTo, timeZone } = await readSettings($)
  let isNight = false
  let nightAt = Infinity
  if (nightFrom !== undefined && nightTo !== undefined) {
    const minute = minuteOfDay(now, timeZone)
    const from = nightFrom * 60
    const to = nightTo * 60
    isNight = from <= to ? minute >= from && minute < to : minute >= from || minute < to
    const wait = (from - minute + 24 * 60) % (24 * 60)
    nightAt = (Math.floor(now / 60000) + wait) * 60000
  }
  const reasons: string[] = []
  let resumeAt = 0

  for (const w of rateLimits) {
    const resetsAt = w.resetsAt === undefined ? NaN : Date.parse(w.resetsAt)
    if (resetsAt <= now) continue

    if (w.kind === 'five_hour' && !isFiveHourOff && !isNight && w.percentUsed >= stopAt) {
      reasons.push(`${w.percentUsed}% of the 5-hour limit is used (stop at ${stopAt}%)`)
      resumeAt = Math.max(resumeAt, Math.min(resetsAt || Infinity, nightAt))
    }

    if (w.kind === 'seven_day' && weeklyShare && !Number.isNaN(resetsAt)) {
      const start = resetsAt - DAYS * DAY_MS
      const day = Math.min(DAYS, Math.max(1, Math.floor((now - start) / DAY_MS) + 1))
      const allowed = (day / DAYS) * 100
      if (w.percentUsed >= allowed) {
        const daysSpent = Math.min(DAYS, Math.floor((w.percentUsed * DAYS) / 100))
        reasons.push(
          `${w.percentUsed}% of the weekly limit is used (day ${day} of ${DAYS}, stop at ${allowed.toFixed(1)}%)`,
        )
        resumeAt = Math.max(resumeAt, start + daysSpent * DAY_MS)
      }
    }
  }

  if (reasons.length === 0) {
    return undefined
  }

  return (
    `Usage limit: ${reasons.join(' and ')}. The user asked for work to stop here. ` +
    `Work may continue at ${resumeAt > 0 && Number.isFinite(resumeAt) ? new Date(resumeAt).toISOString() : 'the next reset, time unknown'}. ` +
    `Save the current work so it can be continued, tell the user in one short message where it stands, and start nothing new until then. ` +
    `If a reminder tool is available, set one for just after that time to continue. ` +
    `Still answer the user's own messages briefly. If the user has said to carry on past the limit, follow that instead.`
  )
}

export const register: Register = on => {
  let calls = 0

  on('prompt.submit', async ($, e, next) => {
    const text = await notice($)
    return next(text ? { ...e, context: [...(e.context ?? []), text] } : e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined) return ran

    const text = await notice($)
    if (!text) {
      calls = 0
      return ran
    }

    calls += 1
    if (calls % REPEAT_EVERY !== 1) return ran

    return { ...ran, context: [...(ran.context ?? []), text] }
  }).catch(($, e, next) => next(e))

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'limit-stop',
      description: 'Switch the usage limit stop on or off for this project',
      argumentHint: '[on|off|off all]',
    })

    return next(e)
  })

  on('command.run', { command: 'limit-stop' }, async ($, e) => {
    const word = e.args.trim().toLowerCase().replace(/\s+/g, ' ')
    const isKnown = word === 'on' || word === 'off' || word === 'off all'
    if (isKnown) {
      try {
        await setSwitch($, word)
      } catch {
        return { text: 'The limit stop could not be switched. Nothing may have changed.' }
      }
    }

    const isOn = (await findFile($, SWITCH_FILE)) !== undefined
    const isFiveHourOff = (await findFile($, FIVE_HOUR_OFF_FILE)) !== undefined
    const state = isOn ? describe(await readSettings($), isFiveHourOff) : 'Limit stop is off for this project.'
    const hint = isKnown ? '' : ' Use /limit-stop on, /limit-stop off (5-hour limit only) or /limit-stop off all.'

    return { text: `${state}${hint}` }
  })
}
