<div align="center">
  <img src="web/src/anypath.svg" width="76" alt="AnyPath">
  <h1>AnyPath</h1>
  <p>Link your computers, phones and servers, and add the features you need as plugins.</p>

**English** · [简体中文](README.zh-CN.md)

[Download](https://anypath.org/en#downloads) · [Documentation](https://docs.anypath.org/en) · [Plugin marketplace](https://plugins.anypath.org/en)
</div>

Devices signed in to the same account form an encrypted private network that connects directly when it can and through a relay when it cannot. Files, cloud drives, a terminal, screenshots, mail and more are separately signed plugins: install only what you use. Sign in with an official account or run the same server yourself.

The interface follows the system language, English or Chinese. You can also choose one in the settings.

![Home page with devices and installed features](docs/screenshots/en/overview.png)

## Get started

1. [Download the client](https://anypath.org/en#downloads) for Windows, macOS, Linux or Android ARM64.
2. Register an official account by e-mail, or choose Switch space on the sign-in page and enter the address of your own server.
3. Open Plugins → Discover and install the plugins you want.

Other devices signed in to the account appear on the home page. Headless Linux servers join with the [device program](https://docs.anypath.org/en#server).

## Official plugins

| Files | Terminal |
| --- | --- |
| ![Photos on a home server, opened from another computer](docs/screenshots/en/files.png) | ![Terminal with two servers and a split view](docs/screenshots/en/terminal.png) |
| **Cloud resources** | **Model prices** |
| ![Load of a cloud server](docs/screenshots/en/clouds.png) | ![List of model prices](docs/screenshots/en/models.png) |

| Plugin | What it does | Runs on | Version |
| --- | --- | --- | --- |
| Files | Browse and transfer folders shared by your devices, sync a folder to this computer | All platforms; sharing and syncing on computers and servers | 2.5.0 |
| Drives | Use PikPak, S3, SMB and WebDAV, download new files automatically | Computers and servers | 1.5.0 |
| Proxy launcher | Start chosen apps through an HTTP proxy | Windows x64, macOS | 1.1.1 |
| Currency | Convert into several currencies at once | All platforms | 1.1.0 |
| Key remapping | Global hotkeys and key replacement | Windows | 1.1.0 |
| Terminal | Local shells and SSH with tabs, splits and file transfer | Computers | 1.7.1 |
| Screenshot | Region, window, full-screen and scrolling captures with annotation | Windows x64, macOS arm64 (trial) | 1.5.1 |
| Launcher | Find and open apps with a shortcut or its own icon, see their size and uninstall them | Windows x64, macOS arm64 | 1.3.0 |
| Menu Bar | Hide and show icons in the menu bar | macOS arm64 | 1.1.0 |
| Stickers | Keep your own pictures, find them with a shortcut and copy them into a chat | Windows x64, macOS arm64 | 1.0.0 |
| Mail | Several IMAP accounts with new-mail notifications | Computers | 1.1.1 |
| Cloud resources | Servers, metrics and costs on Alibaba Cloud and Google Cloud, read-only | Computers | 1.7.1 |
| Domains | Check availability and compare registrar prices | Computers | 1.1.2 |
| Model prices | Official LLM prices, provider offers and cost estimates | All platforms | 1.1.0 |
| RSS reader | Follow sites and blogs, read state synced across devices | All platforms; an online computer or server fetches the feeds | 1.4.2 |
| Port forwarding | Open web pages and services of your other devices without exposing them | Computers and servers | 1.1.1 |
| Network tools | Compare proxy and direct routes, latency, DNS and speed | Computers | 1.4.0 |
| Authenticator | Two-step verification codes, with encrypted backup and sync | Computers, Android | 1.1.0 |
| Developer tools | JSON, timestamps, encodings, regular expressions and QR codes | All platforms | 1.1.1 |
| Pomodoro | One timer across your devices, with hotkeys and reminders on computers | All platforms | 1.1.0 |

These versions need client 1.0.13 or later; update older clients first.

![The Plugins page in dark mode](docs/screenshots/en/plugins.png)

## Host your own space

You need a server with a public IPv4 address, two domain names and Docker Compose; follow the [deployment guide](docs/setup.md). Mail is optional: with it people can register by e-mail, without it you add accounts on the server with `anypath-server account add`.

To try it on your own machine, use Bash, Go 1.26+, Node.js 22.18+, pnpm 10 (`corepack enable`), Python 3, OpenSSL and curl, and run at the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm run dev
```

Sign in at <http://127.0.0.1:8080/> with the temporary account printed in the terminal. Its data is removed when you stop it.

## Write a plugin

Build the page with HTML, CSS and JavaScript, sign it with your own key and import it on the Plugins page; the client does not have to be rebuilt. Plugins run in an isolated frame, and the user confirms each clipboard or file request. Native plugins, which bring their own programs, are accepted only from the official publisher.

Start with the [plugin template](https://github.com/anypath-org/plugin-template) and the [SDK guide](docs/platform.md#开发插件). The official plugins live in [plugins](https://github.com/anypath-org/plugins), their signed packages in [registry](https://github.com/anypath-org/registry).

## Updates and signatures

Clients check `releases.anypath.org`, verify the signature and ask before installing. Switching spaces never changes the update source. The Linux DEB only announces new versions; install them by hand.

Windows installers carry no Authenticode signature, and macOS builds are ad-hoc signed and not notarized by Apple, so the system may warn on first launch. Compare downloads with the SHA-256 list on the download page.

[Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Release process](docs/releasing.md) · [Security](SECURITY.md) · [License](LICENSE) · [License scope](NOTICE)
