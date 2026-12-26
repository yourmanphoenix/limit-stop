# limit-stop

Tells Claude to save its work and stop before your usage limit runs out. Off by default: it does nothing until you switch it on for a project.

It is a reminder that Claude reads, not a hard lock.

## Install

In a Claude Code terminal session:

```
/plugin install limit-stop --marketplace yourmanphoenix/limit-stop
```

## Switch it on or off

- `/limit-stop on`: both limits count.
- `/limit-stop off`: only the 5-hour stop is lifted. The weekly one still counts.
- `/limit-stop off all`: nothing counts.
- `/limit-stop`: says what counts right now.

It counts for the project you are in and takes effect right away. Where an app does not run plug-in code, use the skill `/limit-stop:switch` with the same words, and Claude switches it for you.

By hand: an empty file named `.limit-stop-on` in the project's folder means on, no such file means off. While an empty file named `.limit-stop-5h-off` is there too, the 5-hour stop is lifted. The folder is the one the Claude session was started in, or in a claude.ai project the shared folder `/mnt/project-files/`. Files in a parent folder do not count.

## When it stops

- half of the 5-hour limit is used
- the weekly limit is used faster than one seventh per day: 14.3% on day 1, 28.6% on day 2, up to 100% on day 7. What a day leaves over carries on to the next. A day starts at the clock time of the weekly reset.

Claude is asked to save its work, say where it stands, and start nothing new until the given time. It is reminded again on every tenth tool call. If you tell Claude to carry on, it may.

## Settings

Optional. Put a file named `.limit-stop.json` in the same folder as the switch:

```json
{
  "stopAt": 50,
  "weeklyShare": true,
  "nightFrom": 20,
  "nightTo": 7,
  "timeZone": "Europe/Berlin"
}
```

- `stopAt`: percent of the 5-hour limit, above 0 and up to 100. Default 50.
- `weeklyShare`: `false` ignores the weekly limit. Default `true`.
- `nightFrom`, `nightTo`, `timeZone`: between these full hours the whole 5-hour limit may be used. The weekly share still counts. All three are needed; without them there is no night.

A value that makes no sense is ignored and its default counts.

## Privacy

It uses the usage numbers that Claude Code itself reports. It has no network access, collects nothing, and touches only the three files named above.

## Contact

Phoenix, yourmanphoenix@gmail.com
