import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-12-25T14:00:00Z')
const DAY = 24 * 60 * 60 * 1000

// `day`: which day of the weekly window it is now (12 hours into it).
const BERLIN = '{"nightFrom":20,"nightTo":7,"timeZone":"Europe/Berlin"}'
const SETTINGS = '/mnt/project-files/.limit-stop.json'

const setup = (on: any, five: number, week: number, day: number, fiveReset = NOW + 3600000, now = NOW, switches: string[] | null = ['/mnt/project-files/.limit-stop-on'], settings = BERLIN) => {
  on('session.root', () => ({ value: '/work' }))
  on('session.cwd', () => ({ value: '/work/sub' }))
  on('fs.exists', (_: any, e: any) => {
    if (switches === null) throw new Error('refused')
    return { value: switches.includes(e.path) || (settings !== '' && e.path === SETTINGS) }
  })
  on('fs.read', () => ({ value: settings }))
  const weekReset = NOW + (7 - day + 0.5) * DAY
  on('clock.now', () => ({ value: now }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: {}, rateLimits: [
      { kind: 'five_hour', percentUsed: five, resetsAt: new Date(fiveReset).toISOString() },
      { kind: 'seven_day', percentUsed: week, resetsAt: new Date(weekReset).toISOString() },
    ] },
  }))
  on('tool.call', () => ({ result: {} }))
}
const call = async ($: any): Promise<string[]> => (await $.tool.call({ tool: 'Bash', command: 'ls' })).context ?? []

test('below both points: nothing', async ($, on) => {
  setup(on, 49.9, 14.2, 1)
  expect((await call($)).length).toEqual(0)
})
test('5-hour limit at 50%: stop, repeated on every tenth call', async ($, on) => {
  setup(on, 50, 0, 1)
  const seen: number[] = []
  for (let i = 0; i < 11; i++) seen.push((await call($)).length)
  expect(seen).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1])
})
test('5-hour window already reset: nothing', async ($, on) => {
  setup(on, 80, 0, 1, NOW - 1000)
  expect((await call($)).length).toEqual(0)
})
test('day 1, 14.3% of the week: stop until day 2 starts', async ($, on) => {
  setup(on, 0, 14.3, 1)
  const text = (await call($))[0] ?? ''
  expect(text.includes('day 1 of 7, stop at 14.3%')).toEqual(true)
  expect(text.includes(new Date(NOW + 0.5 * DAY).toISOString())).toEqual(true)
})
test('day 3, 39%: nothing', async ($, on) => {
  setup(on, 0, 39, 3)
  expect((await call($)).length).toEqual(0)
})
test('day 2, 45%: two days ahead, so wait until day 4', async ($, on) => {
  setup(on, 0, 45, 2)
  expect(((await call($))[0] ?? '').includes(new Date(NOW + 1.5 * DAY).toISOString())).toEqual(true)
})
test('day 7, 39%: nothing', async ($, on) => {
  setup(on, 0, 39, 7)
  expect((await call($)).length).toEqual(0)
})

// Berlin is UTC+1 in December and UTC+2 in July.
const five = async ($: any, on: any, iso: string, week = 0) => {
  const now = Date.parse(iso)
  setup(on, 80, week, 1, now + 4 * 3600000, now)
  return (await call($))[0] ?? ''
}
test('19:59 Berlin, 80%: stop until 20:00, not until the later reset', async ($, on) => {
  expect((await five($, on, '2026-12-25T18:59:00Z')).includes('continue at 2026-12-25T19:00:00.000Z')).toEqual(true)
})
test('20:00 Berlin, 80%: nothing', async ($, on) => {
  expect(await five($, on, '2026-12-25T19:00:00Z')).toEqual('')
})
test('midnight Berlin, 80%: nothing', async ($, on) => {
  expect(await five($, on, '2026-12-25T23:00:00Z')).toEqual('')
})
test('06:59 Berlin, 80%: nothing', async ($, on) => {
  expect(await five($, on, '2026-12-26T05:59:00Z')).toEqual('')
})
test('07:00 Berlin, 80%: stop', async ($, on) => {
  expect((await five($, on, '2026-12-26T06:00:00Z')).includes('5-hour')).toEqual(true)
})
test('summer time, 20:00 Berlin: nothing', async ($, on) => {
  expect(await five($, on, '2026-07-01T18:00:00Z')).toEqual('')
})
test('at night the weekly share still counts', async ($, on) => {
  setup(on, 80, 20, 1, NOW + 9 * 3600000, NOW + 6 * 3600000)
  const text = (await call($))[0] ?? ''
  expect([text.includes('weekly'), text.includes('5-hour')]).toEqual([true, false])
})

// Over both limits by day, so only the switch decides.
const over = async ($: any, on: any, switches: string[]) => {
  setup(on, 100, 100, 1, NOW + 3600000, NOW, switches)
  const seen: number[] = []
  for (let i = 0; i < 11; i++) seen.push((await call($)).length)
  return seen.reduce((a, b) => a + b, 0)
}
test('no switch: silent, even over both limits', async ($, on) => {
  expect(await over($, on, [])).toEqual(0)
})
test('switched on in another project or a parent folder: silent here', async ($, on) => {
  expect(await over($, on, ['/other/.limit-stop-on', '/.limit-stop-on'])).toEqual(0)
})
test('switched on in the project top folder: speaks', async ($, on) => {
  expect(await over($, on, ['/work/.limit-stop-on'])).toEqual(2)
})
test('switched on in the working folder: speaks', async ($, on) => {
  expect(await over($, on, ['/work/sub/.limit-stop-on'])).toEqual(2)
})
test('switched on in the cloud project folder: speaks', async ($, on) => {
  expect(await over($, on, ['/mnt/project-files/.limit-stop-on'])).toEqual(2)
})
test('the switch cannot be read: silent, and the tool still works', async ($, on) => {
  setup(on, 100, 100, 1, NOW + 3600000, NOW, null)
  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' } as any)
  expect([(ran.context ?? []).length, ran.deny]).toEqual([0, undefined])
})

// A small disk: the command's writes and removes change what exists.
const disk = (on: any, files: string[]) => {
  on('session.root', () => ({ value: '/work' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.exists', (_: any, e: any) => ({ value: files.includes(e.path) }))
  on('fs.write', (_: any, e: any) => { files.push(e.path); return { value: undefined } })
  on('fs.remove', (_: any, e: any) => { files.splice(files.indexOf(e.path), 1); return { value: undefined } })
  return files
}
const CLOUD = '/mnt/project-files/.limit-stop-on'
const RULES = 'It stops at 50% of the 5-hour limit, and at one seventh of the weekly limit per day.'
const HINT = 'Use /limit-stop on, /limit-stop off (5-hour limit only) or /limit-stop off all.'
const half = async ($: any, args: string) =>
  (await $.command.run({ command: 'limit-stop', args })).text

const FIVE_OFF = '/mnt/project-files/.limit-stop-5h-off'
const WEEKLY_ONLY = 'Limit stop is off for the 5-hour limit. It still stops at one seventh of the weekly limit per day.'

test('/limit-stop on, off, on: off lifts only the 5-hour stop', async ($, on) => {
  const files = disk(on, ['/mnt/project-files'])
  expect(await half($, 'on')).toEqual(`Limit stop is on for this project. ${RULES}`)
  expect(files).toEqual(['/mnt/project-files', CLOUD])
  expect(await half($, ' OFF ')).toEqual(WEEKLY_ONLY)
  expect(files).toEqual(['/mnt/project-files', CLOUD, FIVE_OFF])
  expect(await half($, '')).toEqual(`${WEEKLY_ONLY} ${HINT}`)
  await half($, 'on')
  expect(files.includes(FIVE_OFF)).toEqual(false)
  expect(files.includes(CLOUD)).toEqual(true)
})
test('/limit-stop off all: everything off', async ($, on) => {
  const files = disk(on, ['/mnt/project-files', CLOUD, FIVE_OFF])
  expect(await half($, 'off  all')).toEqual('Limit stop is off for this project.')
  expect(files).toEqual(['/mnt/project-files'])
})
test('/limit-stop off where it was never on: stays off, the weekly stop too', async ($, on) => {
  const files = disk(on, ['/mnt/project-files'])
  expect(await half($, 'off')).toEqual('Limit stop is off for this project.')
  expect(files).toEqual(['/mnt/project-files'])
})
test('5-hour stop off: silent at 100% of the 5-hour limit', async ($, on) => {
  setup(on, 100, 10, 1, undefined, undefined, [CLOUD, FIVE_OFF])
  expect((await call($)).length).toEqual(0)
})
test('5-hour stop off: the weekly limit still stops, alone', async ($, on) => {
  setup(on, 100, 20, 1, undefined, undefined, [CLOUD, FIVE_OFF])
  const text = (await call($))[0] ?? ''
  expect([text.includes('weekly'), text.includes('5-hour')]).toEqual([true, false])
})
test('/limit-stop on, on a computer: only the folder the session started in', async ($, on) => {
  const files = disk(on, [])
  await half($, 'on')
  expect(files).toEqual(['/work/.limit-stop-on'])
})
test('/limit-stop with nothing or another word changes nothing', async ($, on) => {
  const files = disk(on, ['/mnt/project-files', CLOUD])
  for (const args of ['', 'offf']) {
    expect(await half($, args)).toEqual(`Limit stop is on for this project. ${RULES} ${HINT}`)
  }
  expect(files).toEqual(['/mnt/project-files', CLOUD])
})

const withSettings = async ($: any, on: any, settings: string, used: number, iso: string, week = 0) => {
  const now = Date.parse(iso)
  setup(on, used, week, 1, now + 4 * 3600000, now, undefined, settings)
  return (await call($))[0] ?? ''
}
const NOON = '2026-12-25T11:00:00Z'
test('settings: stopAt 70 is silent at 69%', async ($, on) => {
  expect(await withSettings($, on, '{"stopAt":70}', 69, NOON)).toEqual('')
})
test('settings: stopAt 70 speaks at 70%', async ($, on) => {
  expect((await withSettings($, on, '{"stopAt":70}', 70, NOON)).includes('stop at 70%')).toEqual(true)
})
test('settings: weeklyShare false ignores the weekly limit', async ($, on) => {
  expect(await withSettings($, on, '{"weeklyShare":false}', 0, NOON, 90)).toEqual('')
})
test('no settings: no night, so it speaks at 23:00', async ($, on) => {
  const text = await withSettings($, on, '', 50, '2026-12-25T23:00:00Z')
  expect(text.includes('continue at 2026-12-26T03:00:00.000Z')).toEqual(true)
})
test('settings: a night within one day, 1 to 6, counts at 05:59', async ($, on) => {
  expect(await withSettings($, on, '{"nightFrom":1,"nightTo":6,"timeZone":"UTC"}', 90, '2026-12-25T05:59:00Z')).toEqual('')
})
test('settings: the same night is over at 06:00', async ($, on) => {
  expect((await withSettings($, on, '{"nightFrom":1,"nightTo":6,"timeZone":"UTC"}', 90, '2026-12-25T06:00:00Z')).includes('5-hour')).toEqual(true)
})
test('broken settings: the defaults count', async ($, on) => {
  expect((await withSettings($, on, '{oops', 50, NOON)).includes('stop at 50%')).toEqual(true)
})
test('senseless values: the defaults count', async ($, on) => {
  const text = await withSettings($, on, '{"stopAt":-5,"nightFrom":0,"nightTo":24,"timeZone":"Mars"}', 50, NOON)
  expect(text.includes('stop at 50%')).toEqual(true)
})
