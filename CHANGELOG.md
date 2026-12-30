# Changelog

All notable changes to this project will be documented in this file.

## [0.2.0] - 2026-12-30

### 🚀 Features

- *(stir)* Adds /stir:user-check to turn the user checks off or on
- *(stir)* Warns when git does not ignore the marker of /stir:user-check off
- *(hooks)* Refuses to start the test writer and the implementer outside auto mode
- *(stir)* Asks for auto mode before the run starts
- *(stirctl)* Keeps the state of the checkout in state.json, in a directory git ignores
- *(hooks)* Refuses to resume the test writer and the implementer outside auto mode
- *(hooks)* Refuses to load the stir skill outside auto mode

### 🐛 Bug Fixes

- *(hooks)* Lets the stop after an accepted handback through
- *(hooks)* Keeps the user check hook silent during a batch on an invalid configuration
- *(hooks)* Leaves the agents of the project named like those of stir alone
- *(hooks)* Checks the start of an agent under every spelling of its type
- *(stir)* Says that resuming an agent checks the permission mode

### ⚙️ Miscellaneous Tasks

- Claude rules change

## [0.1.0] - 2026-12-22

### 🚀 Features

- Prototype the stir plugin: stirctl, gate, implementer, reviewer and skill
- Inject the configuration into the skills, add /stir:setup, preload the excuse skill
- Read .claude/stir.local.json instead of .claude/stir.json when it exists
- Make the repository a plugin marketplace
- Protect the tests at BLOCKED, re-baseline on the tests only, review tests first, guide setup on project hooks
- Test suite and CI checks
- Run start checks before committing the tests, refuse an implementer off the baseline
- Test lists, a test writer and batches
- *(setup)* Elixir test writer checks compile and load with warnings as errors
- *(setup)* Warnings as errors by default in Elixir
- *(setup)* TypeScript and more Elixir examples
- *(stir)* Write the test list inside the stir run
- *(stir)* Find test lists by their spec, name them by judgment
- *(stirctl)* User checks, run when Claude ends a turn outside a batch
- *(skills)* Explain how to install excuse-cli in setup
- *(setup)* Keep stir out of git with a local config and an ignored test list directory
- *(stir)* Stop only for decisions, asked with AskUserQuestion
- *(stir)* Tell the user the list and the batches before the first batch, questions after
- *(stir)* Ask the spec gaps and the batches at the start, then run on its own
- *(stir)* A Fixtures section in the test list, made by the test writer
- *(stirctl)* --branch takes the whole branch name, the skill follows the naming rules of the project
- *(stir)* Excuse is optional, strongly recommended
- *(stirctl)* --branch refuses a branch that exists
- *(stir)* A run builds the defined parts of the spec, the open ones wait for a later run
- *(setup)* The test lists are working documents in .stir, ignored by git
- *(setup)* Read the excuse skill before any step that touches excuse
- *(stir)* Commits the specs on the run branch before any code
- *(stir)* Reads the documentation of the external APIs and libraries a spec wraps for the test list
- *(stir)* Weighs each case against what the spec asks of the product, minimal first
- *(stir)* Holds the guarantees of the spec, weighs the other cases as trade-offs
- Recommend better checks for Elixir test writers
- *(stir)* Asks the user plain, terse questions about the functional effects of a choice
- Supports sub-projects with one excuse file each
- *(stir)* Asks questions about the run plainly, saying why they are asked

### 🐛 Bug Fixes

- Give the subagents a shell, guard git with a hook, call stirctl by its plugin path
- *(implementer)* Leave the checks to the gate, keep running the tests while working
- *(just)* Add the marketplace when a config directory does not have it yet
- *(start)* Say the test listing is not available when no command lists the tests
- *(config)* Ask politely to rename a former key
- *(stirctl)* User checks review fixes
- *(stirctl)* Record a failing user check with the files it left
- *(checks)* Capture the stderr of every command of a check, list the tests from stdout only
- *(stir)* Apply the review of the skill
- *(setup)* Leaves out the compiler warnings check when libdev.check runs

### 🚜 Refactor

- *(config)* Rename checks to implementerChecks
- *(stirctl)* Rename the start command to baseline
- *(stirctl)* Removes the unused --once-per-tree flag of user-check

### 📚 Documentation

- *(skills)* Keep excuse files unprotected, check excuses in the orchestrator, guide setup questions
- *(stir)* Let the subagents run in the background again
- *(stir)* Check the working tree before starting the item, then drive git for the whole flow
- *(eval)* Runs 4 to 7, the mutex and jsv test beds
- *(setup)* Migrate hooks that skip a batch by hand to the user checks
- *(setup)* Move the guidance on existing Stop hooks to the user checks section
- *(setup)* Propose libdev.check with --failures-only, without the tests and hex audit
- *(setup)* Drop the notes on old libdev versions
- *(setup)* Propose libdev.check with --tool-output failures, from libdev 0.7.0
- *(eval)* Run 8, a short check of the mutex metadata refactor
- Add the README
- *(skills)* Rewording skills

### ⚙️ Miscellaneous Tasks

- Add a justfile to validate and reinstall the plugin
- Set max reviews to 5 by default
- Trunk-based development on main
- Run the checks on pushes to main; quote the plugin root in the hooks
- Configure dependabot for npm and github-actions
- Skills formatting
- Drop plugin version

