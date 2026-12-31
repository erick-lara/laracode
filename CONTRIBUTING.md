# Contributing

Laracode is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). Send changes for
Laracode to [erick-lara/laracode](https://github.com/erick-lara/laracode), never to the original
repository. A bug that also happens in T3 Code can be reported there, under
[their rules](https://github.com/pingdotgg/t3code/blob/main/CONTRIBUTING.md).

<a id="one-problem"></a>

## One problem per PR

Fix one problem. Include every change that fix needs across contracts, server, clients, tests, and
docs. Put cleanup, refactors, and a second fix in their own PRs.

<a id="verification"></a>

## Show that it works

Say what was wrong or what is new, how you checked it, and what you saw. Add before and after
screenshots for UI changes. Upload them to the PR instead of committing them.

## Staying close to T3 Code

Internal names such as `@t3tools/*` packages and `T3CODE_*` variables stay as they are. Renaming them
would make every update from the original project conflict. Names people see come from
[`appIdentity.ts`](packages/shared/src/appIdentity.ts).

## Setup

See the [development guide](docs/operations/00_development.md#first-checkout).
