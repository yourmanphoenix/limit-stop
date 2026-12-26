---
name: limit-stop
description: Switch the usage limit stop on or off for this project, or say what counts. Use when the user types /limit-stop, "limit stop on" or "limit stop off".
argument-hint: "[on|off|off all]"
---

The user wants to switch the usage limit stop for the current project. What they typed after the command: $ARGUMENTS

It is set by two empty files in the project's folder. That folder is `/mnt/project-files/` if it exists (a claude.ai project), otherwise the folder this session was started in.

- `.limit-stop-on`: the limit stop is on.
- `.limit-stop-5h-off`: while it is on, the 5-hour stop is lifted and only the weekly limit counts.

What to do:

- `on`: create `.limit-stop-on` and delete `.limit-stop-5h-off`.
- `off`: if `.limit-stop-on` exists, keep it and create `.limit-stop-5h-off`. If it does not exist, change nothing.
- `off all`: delete both files.
- Anything else or nothing: change nothing.

Then check which files exist and answer in one line: "Limit stop is on for this project.", "Limit stop is off for the 5-hour limit. The weekly limit still counts." or "Limit stop is off for this project."

If you have no access to files here, say that it can't be switched from this chat. Do not claim that it was.
