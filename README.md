# slipstream

Share a folder through your web browser. Anyone with the password can upload, download, paste text or screenshots, and organise folders, on your local network or, with one flag, from anywhere over a public HTTPS link.

slipstream is a single program with nothing else to install. It runs on Windows, macOS, Linux and FreeBSD.

![slipstream](docs/screenshot.png)

## Install

**Windows** (PowerShell):

```powershell
irm https://raw.githubusercontent.com/MrTurvey/slipstream/master/install.ps1 | iex
```

**macOS / Linux**:

```sh
curl -fsSL https://raw.githubusercontent.com/MrTurvey/slipstream/master/install.sh | sh
```

Or download the file for your system from [Releases](https://github.com/MrTurvey/slipstream/releases) and run it.

## Quick start

```sh
slipstream                  # share ./slipstream-files on your network
slipstream --tunnel         # same, plus a public https:// link
slipstream ~/Downloads      # share a different folder
```

slipstream prints where to find the share, along with a password and a QR code:

```
  Folder      /home/me/slipstream-files
  Local       http://localhost:3000
  Network     http://192.168.1.20:3000
  Public      https://lock-atlas-moore-talking.trycloudflare.com
  Password    k7qm-29xd-p3tf
  Login link  https://lock-atlas-moore-talking.trycloudflare.com/?key=k7qm-29xd-p3tf
```

Send someone the login link, or let them scan the QR code. Press **Ctrl+C** to stop sharing; the links stop working straight away.

## What you can do

**In the browser**

- **Upload:** drop files or whole folders onto the page. Big uploads survive a dropped connection.
- **Paste:** press Ctrl+V. Text becomes a file you can name; a screenshot is saved as an image.
- **Organise:** create, rename, move and delete files and folders. To move something, drag it onto a folder.
- **Download:** download single files, or a whole folder or a selection as a zip.
- **Preview:** click a file to see an image, video, audio, PDF or text file.

**From the command line**, with `curl`, which comes with Windows 10+, macOS and Linux. The page's **Command line** button shows these with your address filled in.

```sh
curl -u :PASSWORD -T report.pdf https://ADDRESS/f/          # upload
curl -u :PASSWORD -T report.pdf https://ADDRESS/f/folder/   # upload into a folder
curl -u :PASSWORD -OJ https://ADDRESS/f/report.pdf          # download a file
curl -u :PASSWORD -o all.zip https://ADDRESS/f/             # download everything as a zip
```

## Public links

Without `--tunnel`, only devices on your network can connect. To share with anyone, anywhere, choose a tunnel:

| Command | What you get | Needs |
|---|---|---|
| `--tunnel` | A random `*.trycloudflare.com` link from Cloudflare | Nothing: slipstream downloads Cloudflare's `cloudflared` tool on first use. No account. |
| `--tunnel --allow you@example.com` | The same, but visitors must also confirm an email address with a one-time code. `*@company.com` allows a whole domain. | Nothing |
| `--tunnel ssh` | A link from [localhost.run](https://localhost.run). Useful if `cloudflared` can't be downloaded or is blocked. The free service may be slow and changes the address now and then; slipstream prints the new one. | `ssh`, built into Windows 10+, macOS and Linux |
| `--tunnel tailscale` | A permanent `*.ts.net` link | [Tailscale](https://tailscale.com/download) with [Funnel](https://tailscale.com/kb/1223/funnel) turned on |

Cloudflare rejects any single upload over 100 MB. The web page is fine because it uploads in 8 MB pieces, but a large `curl -T` through `--tunnel` will fail. Use the page, or a different tunnel.

## Options

```
-t, --tunnel [provider]  make the share reachable from the internet
                         providers: cloudflare (default), ssh, tailscale
    --allow emails       Cloudflare only: require an email PIN, e.g. a@x.com,*@corp.com
-p, --port n             port to listen on (default 3000, next free port if busy)
    --bind addr          address to listen on (default 0.0.0.0; 127.0.0.1 = this machine only)
    --password text      use this password instead of a random one
                         (or set SLIPSTREAM_PASSWORD)
    --no-auth            no password at all (only on networks you trust)
    --max-size size      largest file accepted, e.g. 500MB or 4GB (default unlimited)
-v, --verbose            log every request and the tunnel's output
    --version            print the version
```

## Security

- Every run makes a new random password unless you set one. Repeated wrong guesses are slowed down.
- Only the shared folder can be reached. Paths with `..` and links that point outside it are blocked.
- Other websites can't use your browser to upload or delete files.
- Uploaded web pages are shown as plain text or downloaded, never run.
- Deleting is permanent. There is no recycle bin.

## Troubleshooting

- **Other devices can't open the page.** Allow slipstream through your firewall when asked, and check that both devices are on the same network. Otherwise use `--tunnel`.
- **macOS says the app can't be opened.** Use the install script, or run `xattr -d com.apple.quarantine ./slipstream`.
- **The Cloudflare tunnel doesn't start.** An old `~/.cloudflared/config.yml` can get in the way. Rename it, or use `--tunnel ssh`.
- **Antivirus flags the download.** This sometimes happens to unsigned programs. You can build slipstream yourself instead (below).

## Building from source

With Go 1.25 or newer:

```sh
go build .              # for this machine
sh scripts/build.sh     # for every platform, into dist/
```

Pushing a tag such as `v2.0.0` builds every platform and publishes a GitHub release.
