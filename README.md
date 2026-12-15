<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>Local tools on your desktop. Your own server when you need it.</p>

**English** · [简体中文](README.zh-CN.md)

[Download AnyPath](https://anypath.org/#downloads) · [Documentation](https://docs.anypath.org/) · [Plugin marketplace](https://plugins.anypath.org/)
</div>

Link your computers, phones and servers into one private device network and read the folders each device shares from any of the others. Features ship as signed plugins. Start with local tools, then sign in or connect a self-hosted workspace when you need more than one device.

Native clients starting with 1.0.1 bundle all pages and switch workspaces in one window. The default image retains the browser UI. Use the Docker `api` target only for native clients on 1.0.1 or later. Back up plugin data in older remote pages before upgrading. Web sessions and browser storage are separate from native profiles.

![Workspace overview (screenshot of an earlier version)](docs/screenshots/overview.png)

## Try it in two minutes

1. [Install AnyPath](https://anypath.org/download) on Windows 10 or 11 (x64, WebView2).
2. To connect a workspace, use its HTTPS address or scan an invitation. Check the domain before signing in. The download site does not host your workspace.

The interface and detailed guides are currently in Chinese. Screenshots show an earlier Web UI; the downloads and reports in them were removed with the withdrawn plugins.

## What runs where

> The official plugins are being redesigned one at a time. As of 1.0.10-beta.6 the PikPak, Local Files, Downloads, Dashboard and File Sync plugins and the code behind them are gone, including cloud downloads in the device program and download routing, pairing and record ingestion on the server.

| Task | What you need |
| --- | --- |
| Read shared folders across your devices | An official account with every device signed in; servers run `anypath-agent` |
| Global key remapping on Windows | The Windows client and the key remapping plugin |
| Run your own page or script plugin | Any workspace; import the signed package in Plugin Center |
| Keep sign-in on your own server | A self-hosted workspace with an administrator account |

![Plugin Center in dark mode](docs/screenshots/plugins.png)

## Run a temporary workspace

Use Bash, Go 1.26+, Node.js 22.18+, Python 3, OpenSSL and curl. Run these commands at the repository root.

```sh
npm ci
npm --prefix web ci
npm run dev
```

Open [local tools](http://127.0.0.1:8080/?local=1) or sign in at [the test workspace](http://127.0.0.1:8080/) with the temporary credentials printed in the terminal. Stopping it removes the temporary files.

For a persistent service, follow the [deployment guide](docs/setup.md). Keep administrator credentials and device credentials separate.

To host open registration with one workspace per e-mail account, run the server in account mode. Set `ACCOUNTS_DATABASE` and the SMTP variables described in [the platform guide](docs/platform.md#官方账号空间).

## Extend AnyPath

Features are delivered as independently signed plugins that you manage per workspace in Plugin Center. Windows key remapping is the only official plugin at the moment; the others were withdrawn and removed pending a redesign.

Start with the [plugin template](https://github.com/anypath-org/plugin-template) or [example manifests](examples/plugins/). The host checks the signature and requested permissions before installation. Verify the publisher fingerprint through a trusted channel. See the [SDK guide](docs/platform.md#开发插件).

## Updates and licensing

AnyPath for Windows x64 checks [the official feed](https://releases.anypath.org/updates/windows/latest.json) independently of your workspace. Installation requires a verified update signature and your confirmation. The installer does not carry a Windows Authenticode signature.

[Contributing](CONTRIBUTING.md) · [Release process](docs/releasing.md) · [License](LICENSE) · [Third-party notices and license scope](NOTICE)
