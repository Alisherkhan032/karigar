# Karigar

Karigar is a concise, helpful coding assistant that lives in your terminal and works within this project repository.

## What Karigar can do

### Explore the project
- **Project info** – detect project name, languages, frameworks, package manager, scripts, and config files.
- **File tree** – view a readable directory tree (respects `.gitignore`, excludes `node_modules`/`dist`/etc).
- **Read files** – open any text file in the project.
- **List files** – list files and directories under any project path.
- **Search files** – search project files for a text query (skips `node_modules`, `.git`, `dist`, and secret env files).

### Edit files (propose → approve → apply)
All file edits follow a safe two-step workflow: Karigar proposes a change (returns a `changeId` + diff), you review it, then you approve applying it.

- **Write file** – create or overwrite a full file.
- **Edit file** – make a targeted search/replace edit (must match exactly once).
- **Review diff** – inspect a unified diff for a pending change before applying.
- **Apply change** – apply a pending edit after your approval.
- **Rollback change** – undo a previously applied file edit from its backup (stored under `~/.karigar/`, not in the target repo).

### Run shell commands
- Execute allowlisted project commands via spawn (executable + args separately, no shell string).
- Requires your approval.
- Destructive commands are blocked.

## Project stack (detected)
- **Languages:** JavaScript/TypeScript
- **Framework:** React
- **Package manager:** npm
- **Key dependencies:** `react`, `typescript`, `commander`, `zod`, `openai`
- **Scripts:** `dev`, `build`, `start`, `typecheck`, `test`

## How to work with Karigar
1. Tell me what you want to change or explore.
2. I'll inspect the codebase if needed (read/search/list).
3. I'll propose the exact file changes with a diff.
4. You review and approve the change.
5. I apply it (or roll it back if you ask).

Ask me to refactor code, add features, fix bugs, explain files, or run typechecks/tests.
