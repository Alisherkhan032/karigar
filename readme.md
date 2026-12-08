# Karigar

Karigar is a terminal coding assistant. You run it inside a project, describe what you want, and it reads the repo, edits files, and runs a short list of shell commands through [OpenRouter](https://openrouter.ai/).

It finds the project on its own: `--root` if you pass one, otherwise the nearest `.git` directory, otherwise the nearest `package.json`, `pyproject.toml`, `Cargo.toml`, or `go.mod`, otherwise the current directory. File backups go in `~/.karigar/`, not in the project.

## Install from GitHub Releases

Download the binary for your OS from the [Releases](https://github.com/Alisherkhan032/kaarigar/releases) page (asset names below). No Node.js install is required for the binary.

| Platform | Asset |
| --- | --- |
| macOS Apple Silicon | `karigar-darwin-arm64` |
| macOS Intel | `karigar-darwin-x64` |
| Linux x64 | `karigar-linux-x64` |
| Windows x64 | `karigar-windows-x64.exe` |

### macOS / Linux

```bash
chmod +x karigar-darwin-arm64   # or the file you downloaded
sudo mv karigar-darwin-arm64 /usr/local/bin/karigar
```

Or keep it somewhere on your `PATH` under the name `karigar`.

macOS may warn that the binary is unsigned. In **System Settings → Privacy & Security**, allow it, or clear the quarantine flag:

```bash
xattr -d com.apple.quarantine /usr/local/bin/karigar
```

### Windows

Rename `karigar-windows-x64.exe` to `karigar.exe` and put it in a folder on your user `PATH` (for example `C:\Users\<you>\bin`).

### Configure API key

```bash
mkdir -p ~/.karigar
cp .env.example ~/.karigar/.env   # or download .env.example from this repo
```

Edit `~/.karigar/.env`:

```bash
OPENROUTER_API_KEY=sk-or-v1-...
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
MODEL=openai/gpt-4o-mini
```

A `.env` in the project directory you are working in overrides these values. When developing Karigar from this git checkout, a `.env` in the repo root also works and overrides `~/.karigar/.env`.

Check the install:

```bash
karigar --version
```

## Use it

`cd` into the project you want to work on, then:

```bash
karigar
```

Same thing, explicit subcommand:

```bash
karigar chat
```

Point at a project without `cd`:

```bash
karigar --root ~/projects/my-app
```

On Windows, quote the path if it has spaces:

```powershell
karigar --root "C:\Users\you\projects\my app"
```

Plain scrolling chat, without the full-screen UI:

```bash
karigar --plain
```

In the full-screen UI: type a request and press Enter. `↑` `↓` scroll the transcript. `/` lists modes. `Ctrl+C`, or the words `exit` / `quit`, leaves. While it is working, `Ctrl+C` cancels that turn.

In `--plain` mode the prompt is `You>`. `exit` or `quit` leaves. `Ctrl+C` cancels the current turn.

### What to ask

Anything you would ask a coding assistant that can see this repo: explain a file, find a bug, add a function, run the typecheck. It stays inside the discovered project root.

### Modes

| Command | What it does |
| --- | --- |
| `/agent` | Default. File edits are written immediately. Shell commands and rollback still ask `y/n`. |
| `/plan` | Read and plan only. It will not edit files or run commands. |

`plan` and `agent` without the slash work too.

### What it can do

- Project summary (name, languages, frameworks, package manager, scripts).
- Directory tree and file search. Skips `node_modules`, `.git`, `dist`, and secret env files. The tree also respects `.gitignore`.
- Read, write, and edit files. Edits are backed up under `~/.karigar/` so a later rollback can restore them. Rollback always asks. Apply and rollback both refuse if the file changed out from under the proposal.
- Shell commands, but only bare names on an allowlist (`git`, `npm`, `node`, `tsc`, and similar). Paths to executables are rejected. Destructive patterns (`sudo`, `rm -rf`, force-push, and similar) are blocked. Every command still needs `y/n`.

## Develop from source

Needs [Node.js](https://nodejs.org/) 22+ and npm.

```bash
git clone https://github.com/Alisherkhan032/kaarigar.git
cd kaarigar
npm install
cp .env.example .env   # or use ~/.karigar/.env
npm run build
npm link               # optional: karigar on PATH from this checkout
```

```bash
npm run dev
```

Extra flags go after `--`:

```bash
npm run dev -- --root ~/projects/other --plain
```

| Script | |
| --- | --- |
| `npm run dev` | Run from source |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run build:binaries` | Build release binaries with Bun into `dist/release/` |
| `npm start` | Run the TypeScript build |
| `npm run typecheck` | Typecheck, no emit |
| `npm run lint` | Lint + format check (Biome; warnings fail) |
| `npm run lint:fix` | Auto-fix lint/format where safe |
| `npm test` | Tests |

Husky runs `npm run lint` and `npm run build` on every commit; either failure blocks the commit.

## Releases (maintainers)

Version bumps and GitHub Releases are driven by [Release Please](https://github.com/googleapis/release-please). Prefer [Conventional Commits](https://www.conventionalcommits.org/) on `main` (`feat:`, `fix:`, `perf:`, …).

1. Push commits to `main`.
2. Merge the Release Please PR when it appears (it bumps the version and updates `CHANGELOG.md`).
3. That merge creates the GitHub Release; CI builds the platform binaries and attaches them.

Local binary smoke check (requires [Bun](https://bun.sh/)):

```bash
npm run build:binaries
./dist/release/karigar-darwin-arm64 --version   # on Apple Silicon Mac
```

## Configuration

| Variable | Required | Default |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | yes | |
| `OPENROUTER_BASE_URL` | yes | `https://openrouter.ai/api/v1` in `.env.example` |
| `MODEL` | yes | |
| `AGENT_MAX_ITERATIONS` | | `10` |
| `TOOL_TIMEOUT_MS` | | `30000` |
| `AGENT_IDENTICAL_FAILURE_LIMIT` | | `3` |
| `PROVIDER_MAX_RETRIES` | | `3` |
| `PROVIDER_RETRY_BASE_MS` | | `500` |

Provider calls retry transient failures (429, 5xx, network). Auth and validation errors do not. Tool failures are reported back to the model and are not retried automatically.
