---
name: limit-stop
description: Switch the usage limit stop on or off for this project, or say whether it is on. Use when the user types /limit-stop, "limit stop on" or "limit stop off".
argument-hint: "[on|off]"
---

The user wants to switch the usage limit stop for the current project. What they typed after the command: $ARGUMENTS

The switch is an empty file named `.limit-stop-on`. It belongs in `/mnt/project-files/` if that folder exists (a claude.ai project), otherwise in the folder this session was started in.

- `on`: create the file.
- `off`: delete the file, if it is there.
- Anything else or nothing: change nothing.

Then check whether the file exists and answer in one line: "Limit stop is on for this project." or "Limit stop is off for this project." If the user typed neither `on` nor `off`, add that they can use `/limit-stop on` or `/limit-stop off`.

If you have no access to files here, say that it can't be switched from this chat. Do not claim that it was.
