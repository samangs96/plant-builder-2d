# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

> **Status:** application to the SignPath Foundation is in progress. Until it is approved,
> releases are **not signed** and are marked as Beta. This page describes how signing works
> once it is set up.

## What is signed

Only the Windows release builds of Plant Builder 2D (`PlantBuilder2D.exe` and the release zip)
that are built by the GitHub Actions workflow
[`.github/workflows/build.yml`](.github/workflows/build.yml) from the source code in this
repository. Nothing that is built on a personal computer is signed.

Product name in the file metadata: `Plant Builder 2D`. Product version: the version in
`winapp/package.json`, the same for every file of one build.

## Team roles

| Role | Members |
|---|---|
| Committers and reviewers | [Saman (@samangs96)](https://github.com/samangs96) |
| Approvers | [Saman (@samangs96)](https://github.com/samangs96) |

- **Committers** may change the source code in this repository.
- **Reviewers** check every change from outside the team (pull requests) before it is merged.
- **Approvers** check each signing request by hand and approve it in SignPath before anything is
  signed. Every release needs this manual approval.

All team members use multi-factor authentication for GitHub and for SignPath.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it.

In detail: Plant Builder 2D has no telemetry, no analytics and no automatic update check. It only
opens network connections that the user sets up in the app (OPC UA, Beckhoff ADS, Modbus TCP,
S7-PLCSIM Advanced) to the address the user enters. Plants are saved only on the user's own
computer. Links in the help open in the user's web browser only when the user clicks them.

## Reporting a problem

If you find a signed file from this project that you think was not built from this repository,
or any other security problem, please open an
[issue](https://github.com/samangs96/plant-builder-2d/issues) or see [SECURITY.md](SECURITY.md).
