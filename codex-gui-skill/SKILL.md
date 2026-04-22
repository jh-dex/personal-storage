---
name: codex-gui-builder
description: Use when the user wants to recreate, install, repair, or update the local Codex GUI dashboard with the same chat UI, permission controls, usage indicators, slash commands, and app-server bridge on any PC. This skill ships the exact GUI template as bundled assets and should be used for requests like "make this GUI on another computer", "set up the Codex GUI", or "restore the same Codex GUI".
---

# Codex GUI Builder

Use this skill to create the same local Codex GUI from the bundled template.

## What This Builds

A Node.js static GUI server that:

- Serves the browser UI from `public/`
- Connects to `codex app-server` over WebSocket
- Provides chat, slash commands, approval controls, sandbox/file-access controls, progress status, token usage, account usage limits, toast feedback, and accessible slash palette behavior
- Defaults to localhost-only operation

The exact app files are in `assets/ai-chat-gui-template/`.

## Requirements

- Node.js 20 or newer
- A running Codex app-server, normally at `ws://127.0.0.1:8790`
- A writable target directory for the GUI project

If Node is missing or too old, tell the user and stop before editing.

## Setup Workflow

1. Choose a target directory.
   - Default: `<current workspace>/ai-chat-gui`
   - If that path already exists, inspect it first and avoid overwriting user changes without asking.

2. Copy the bundled template directory into the target.
   - Source: this skill's `assets/ai-chat-gui-template/`
   - Include dotfiles such as `.env.example` and `.gitignore`.
   - Do not copy logs or machine-specific runtime files.

3. Create or update `.env` only when needed.
   - Start from `.env.example`.
   - Set `PORT=8787` unless occupied.
   - Set `CODEX_APP_SERVER_URL=ws://127.0.0.1:8790` unless the user provides another app-server URL.
   - Set `CODEX_WORKSPACE=<absolute path>` to the workspace the GUI should operate on.
   - Optional: set `CODEX_APPROVAL_POLICY` and `CODEX_SANDBOX` if the user wants startup defaults.

4. Validate the project.
   - Run `node --check server.js`.
   - Run `node --check public/app.js`.
   - Run `npm start` from the GUI directory when the user wants the server started.

5. Report the local URL.
   - Default: `http://127.0.0.1:8787`
   - If the port is changed, report the actual URL.

## Runtime Notes

- The browser talks to the GUI server; the GUI server talks to Codex app-server.
- The GUI's file-access buttons affect turns submitted through this GUI. They do not change the shell sandbox of an unrelated Codex chat session.
- `/diff` only works when `CODEX_WORKSPACE` is a Git repository or when the app-server can resolve Git diff for that workspace. If the workspace is not a Git repo, hide or avoid presenting `/diff` as a primary action.
- `thread/shellCommand` is intentionally routed through the app-server thread and may have different permissions than local terminal commands.

## Preservation Rules

- Preserve the template UI unless the user explicitly requests design changes.
- Keep the server localhost-bound by default.
- Do not add dependencies unless there is a concrete need.
- Do not remove the accessibility behavior in the message log, slash palette, or composer.
- Do not overwrite an existing `.env` without checking its current contents.

## Expected File Tree

```text
ai-chat-gui/
├── .env.example
├── .gitignore
├── package.json
├── server.js
└── public/
    ├── app.js
    ├── apple-touch-icon.png
    ├── favicon.png
    ├── index.html
    └── styles.css
```

## Quick Validation Checklist

- The page loads without console syntax errors.
- `app-server 연결됨` appears when Codex app-server is running.
- Sending a Korean IME message clears the composer after submit.
- `/` opens the slash palette; arrow keys and Enter select commands.
- Permission and usage refresh actions show toast feedback.
- File-access settings are sent with subsequent turns through `sandboxPolicy`.
