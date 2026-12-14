<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>Local tools on your desktop. Your own server when you need it.</p>

**English** · [简体中文](README.zh-CN.md)

[Download AnyPath](https://anypath.org/#downloads) · [Documentation](https://docs.anypath.org/) · [Plugin marketplace](https://plugins.anypath.org/)
</div>

Keep notes offline, send a download to your computer from your phone, or collect reports from your own scripts. Start with local tools and connect a self-hosted workspace when you want to share data between devices.

Native clients starting with 1.0.1 bundle all pages and switch workspaces in one window. The default image retains the browser UI. Use the Docker `api` target only for native clients on 1.0.1 or later. Back up plugin data in older remote pages before upgrading. Web sessions and browser storage are separate from native profiles.

![Workspace overview with example downloads and reports](docs/screenshots/overview.png)

## Try it in two minutes

1. [Install AnyPath](https://anypath.org/download) on Windows 10 or 11 (x64, WebView2).
2. Open **插件中心** (Plugin Center), install **随手记** (Notes) and write a note. No account is required. Local notes stay on this device.
3. To connect a workspace, use its HTTPS address or scan an invitation. Check the domain before signing in. The download site does not host your workspace.

The interface and detailed guides are currently in Chinese. Screenshots show the Web UI with sample data.

## What runs where

| Task | What you need |
| --- | --- |
| Notes, counter, calculator | A local workspace and the corresponding plugin |
| Start a PikPak download from a phone | A self-hosted workspace, a paired Windows device and rclone |
| Read files or check progress on Android, macOS or Linux | A browser connected to your workspace |
| Import dashboard records | A script or AI tool with a dedicated write token |
| Sync folders in one or both directions | Desktop File Sync plugin or standalone Syncthing on each peer |

![Plugin Center in dark mode](docs/screenshots/plugins.png)

## Run a temporary workspace

Use Bash, Go 1.26+, Node.js 22.18+, Python 3, rclone, OpenSSL and curl. Run these commands at the repository root.

```sh
npm ci
npm --prefix web ci
ANYPATH_SQLITE=1 npm run dev
```

Open [local tools](http://127.0.0.1:8080/?local=1) or sign in at [the test workspace](http://127.0.0.1:8080/) with the temporary credentials printed in the terminal. The demo uses a simulated cloud drive. Stopping it removes the temporary server data.

For a persistent service, follow the [deployment guide](docs/setup.md). Keep administrator credentials, the device key and the record ingestion key separate.

To host open registration with one workspace per e-mail account, run the server in account mode. Set `ACCOUNTS_DATABASE` and the SMTP variables described in [the platform guide](docs/platform.md#官方账号空间).

## Extend AnyPath

Starting with 1.0.2, six signed plugins provide cloud files, local files, download tasks, records, sync instructions and Windows shortcut settings. Manage them per workspace in Plugin Center.

Start with the [plugin template](https://github.com/anypath-org/plugin-template) or [example manifests](examples/plugins/). The host checks the signature and requested permissions before installation. Verify the publisher fingerprint through a trusted channel. See the [SDK guide](docs/platform.md#开发插件).

## Updates and licensing

AnyPath for Windows x64 checks [the official feed](https://releases.anypath.org/updates/windows/latest.json) independently of your workspace. Installation requires a verified update signature and your confirmation. The installer does not carry a Windows Authenticode signature.

[Contributing](CONTRIBUTING.md) · [Release process](docs/releasing.md) · [License](LICENSE) · [Third-party notices and license scope](NOTICE)
