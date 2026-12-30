---
name: user-check
description: Turn the user checks that stir runs when Claude ends a turn off or on, for every session of this checkout. Without an argument, show whether they are on.
argument-hint: "[off|on]"
disable-model-invocation: true
---

# Switch the user checks

A hook of the stir plugin answers this command before it reaches you. If you are reading
this, the hook did not run, and nothing was switched.

Tell the user so, and that they can switch by hand, in `state.json` in the directory of the
test lists (`testListDir` in the stir configuration, `.stir` by default): `"userChecks":
"off"` turns the user checks off, and removing that key turns them on. Do nothing else.
