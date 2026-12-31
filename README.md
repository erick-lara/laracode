<h1 align="center">Laracode</h1>

<p align="center">Run your coding agents from one place, alone or as a team.</p>

> [!IMPORTANT]
> Laracode is an unofficial fork based on the [T3 Code source code](https://github.com/pingdotgg/t3code).
> It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

Laracode runs coding agents such as Claude Code and Codex on your computer and gives them one interface. It uses the agent subscription or API key you already have.

## What Laracode adds

- **Visual agent flows.** On the **Workflows** page you draw a flow: each box is an agent, and each line passes its result on.
- **Branches.** One result can go to several agents at once, such as front end and back end, and join again later.
- **Reviewers.** Each branch can have its own reviewer, which sends the work back until it passes.
- **Live runs.** Watch each step while the flow runs.

Turn it on in **Settings → Labs → Workflows**. See the [workflows guide](./docs/user/workflows.md).

## Install

On a Mac, in Terminal:

```sh
curl -fsSL https://raw.githubusercontent.com/erick-lara/laracode/main/scripts/install-laracode.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/erick-lara/laracode/main/scripts/install-laracode.ps1 | iex
```

Both download the newest [release](https://github.com/erick-lara/laracode/releases). Run the same command again to update. The app does not update itself, and the builds are not signed.

Then open **Settings → Providers**, sign in to one agent, open a folder and start a [new thread](./docs/user/thread-sidebar.md).

### Run from source

```bash
git clone https://github.com/erick-lara/laracode laracode
cd laracode
vp i
vp run dev
```

On Windows, run `git config --global core.longpaths true` before you clone. The [development guide](./docs/operations/00_development.md#first-checkout) lists the tools you need.

### Next to T3 Code

Laracode has its own app ID, install folder and data folder (`~/.laracode`), so both can be on the same computer. Two things are still shared with T3 Code:

- The command is still named `t3`. Do not run `t3 update`: it downloads the official T3 Code release.
- The phone app and T3 Connect are T3 Code's own services.

Usage data is off by default. If you turn it on, it goes to T3 Code's team.

## Documentation

[User guides](./docs/user/README.md#documentation-index) · [Permissions](./docs/user/permission-modes.md) · [Source control](./docs/user/source-control.md) · [FAQ](./docs/user/faq.md) · [Working on the code](./docs/README.md#working-on-laracode)

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

The source code is under the [MIT License](./LICENSE), with the original copyright notice kept. The license does not cover T3 Code's name, logos or icons. See [TRADEMARK.md](./TRADEMARK.md).
