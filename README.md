<p align="center">
  <img src="assets/banner.png" alt="PS5 Native KFC Store (14.23–14.42)" width="100%">
</p>

# PS5 Native KFC Store (14.23–14.42)

A **PS5 firmware 14.23–14.42** A Payload that replaces the official PlayStation Store interface with your own self-hosted game catalog from a PC, Mac, Linux box, or NAS.

> **Disclaimer:** Source code and tools only. No games, PKGs, artwork, or Sony firmware are included or distributed. Only host content you are authorized to use.

![Latest tab in the original PlayStation Store](backend/docs/screenshots/latest.png)

## Highlights

- **PS5 14.23–14.42 (ElNino) support:** Built against `ps5-payload-dev/sdk` HEAD with `clang-18` / `lld-18` `crt1.o` (`0x1400`–`0x1442` kernel offsets, `KERNEL_OFFSET_VMSPACE_VM_PMAP = 0x2e8`).
- **Native PS5 Media Tab App (`KFCS00001` — *KFC Store*):** Automatically installs a **KFC Store** shortcut in your PS5 **Media** tab (also reachable from any PC/phone at `http://<PS5-IP>:4179/`). Add, edit, delete, test, and **live-switch between saved Store servers with no PS5 reboot needed** — **no FTP needed**.
- **Passwordless open-download mode:** Leave the password blank during backend setup to allow anyone on your LAN to browse & download immediately with zero login wall.
- **Live loading & wait notifications:** Instant PS5 notifications from the second you send `NativeStore.elf` (*Loading... Please wait* → *Injecting...* → *Hook armed. Loading catalog...* → *Ready! Open PlayStation Store now.*).
- **Full LAN download speeds:** `1000 Mb/s` default limit (up to `10000 Mb/s` uncapped) + fixed Windows `15.6 ms` timer pacing bottleneck (~12 MB/s cap).

---

## Step 1: Set Up the Backend (Choose Your OS)

Download the latest files from [Releases](https://github.com/ElNino-Devs/ps5-native-kfc-store-14xx/releases).

### Windows
1. Download **`native-store-public-v0.2.0.zip`** and extract it anywhere (e.g. Desktop or `C:\NativeStore`).
2. Double-click **`start-store.cmd`**.
   - Downloads portable Node.js and installs server dependencies automatically (no admin rights needed).
3. Your browser opens the setup page automatically:
   - **Admin password:** Leave blank for passwordless open mode, or set a password to lock `/admin`.
   - **Package folders:** Pick the folders containing your PS4/PS5 `.pkg` files (subfolders are scanned automatically).
   - **Server address:** Click your PC's LAN IP button (e.g. `http://192.168.1.50:4178`).
4. Click **Create my Store** and keep the `start-store.cmd` window open.
   - *Firewall tip:* If Windows Defender prompts for network access, click **Allow** (or allow inbound TCP port **`4178`** on your private network).

### Linux (Desktop)
Requires **Node.js 22.13 or newer**.
```bash
# Install Node.js 22 (Ubuntu/Debian example)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# Extract and start
tar -xzf native-store-public-v0.2.0.tar.gz
cd native-store-public-v0.2.0
node start.js --open
```
Open the one-time setup link printed in the terminal, select your PKG folders and LAN IP, leave the password blank for open mode (or set one), and click **Create my Store**.
- *Firewall tip:* Allow TCP port **`4178`** if `ufw`/`firewalld` is active (`sudo ufw allow 4178/tcp`).

### Linux (Headless Server / NAS / SSH)
The first-time setup page binds to `127.0.0.1` on a temporary port for safety. Over SSH, forward that port to your local browser:
```bash
# On the server:
tar -xzf native-store-public-v0.2.0.tar.gz
cd native-store-public-v0.2.0
node start.js
# Note the port printed in the setup URL (e.g. http://127.0.0.1:41234/...)

# From your PC in another terminal (replace 41234 with the printed port):
ssh -L 41234:127.0.0.1:41234 user@your-server-ip
```
Open the printed `http://127.0.0.1:<port>/...` link in your PC browser, finish setup with your server's LAN IP (or public `https://` reverse-proxy URL), and keep `node start.js` running (e.g. inside `tmux`, `screen`, or a `systemd` service).

### macOS
Requires **Node.js 22.13 or newer** (via [Homebrew](https://brew.sh/) or [nodejs.org](https://nodejs.org/)).
```bash
brew install node@22
tar -xzf native-store-public-v0.2.0.tar.gz
cd native-store-public-v0.2.0
node start.js --open
```
Complete the setup page that opens in Safari/Chrome and keep the Terminal window open while using the Store. Allow incoming connections if the macOS Firewall prompts.

---

## Step 2: Load `NativeStore.elf` on Your PS5 (14.23–14.42)

1. Start from a **fresh PS5 boot** with the PlayStation Store closed.
2. Run **ElNino** + **`elfldr`** (port `9021`).
3. Download **`NativeStore.elf`** from [Releases](https://github.com/ElNino-Devs/ps5-native-kfc-store-14xx/releases) and send it to `<PS5-IP>:9021`.
   - You'll immediately see: **`KFC Store: Loading... Please wait (~15s).`**
   - `NativeStore.elf` installs the **KFC Store** shortcut in the PS5 **Media** tab, injects into `SceShellUI`, and exits cleanly (so it won't stay listed under Active Payloads — that's normal).
4. **First time only:** Open **KFC Store** in the PS5 **Media** tab (or open `http://<PS5-IP>:4179/` from your PC/phone), type a name and your server's LAN IP (e.g. `192.168.1.50` — `http://` and `:4178` are added automatically), and press **Save & Use**.
5. Wait for **`KFC Store: Ready! Open PlayStation Store now.`**
6. Open the **PlayStation Store** — your self-hosted catalog will load inside the native Store UI!

---

## Managing Sources & Speeds

- **On your PS5 (or any LAN browser):** Open **KFC Store** in the **Media** tab (or `http://<PS5-IP>:4179/`) anytime to add, edit, delete, health-test, or **live-switch** between multiple Store servers. Switching reloads the helper live with **no PS5 reboot needed** — just wait for **`New source ready!`** and reopen PlayStation Store.
- **On your backend:** Open **`http://<your-server-IP>:4178/admin`** to rescan PKG folders, edit the Store layout, approve consoles, monitor live transfers, or change per-console speeds (`1000 Mb/s` default, `10000 Mb/s` = uncapped).

---

## Troubleshooting

- **Using nexHEN?** Stock nexHEN hooks `JSJavaScriptExecutor.RunScript` and conflicts with Native Store. Set `inject_shellui=false` under `[general.debug]` in `/data/nexHEN/config.ini` and reboot.
- **Store stays stock/blank?** Wait for **`Ready! Open PlayStation Store now.`** before opening Store. If you opened Store too early, log out and back into your PS5 user (or reboot and reload `NativeStore.elf` before opening Store).
- **Check logs over FTP:**
  - `/data/HomebrewTabRuntime/launcher-stage.txt`
  - `/data/HomebrewTabRuntime/status.txt`
  - `/data/KfcStoreProbe/runtime-family-visual.txt`

---

## Building from Source

GitHub Actions builds `NativeStore.elf`, `StoreRnpsProbe.elf`, and the backend archives automatically on Ubuntu 24.04 via [`.github/workflows/build-14xx.yml`](.github/workflows/build-14xx.yml).

## Credits & License

- Huge thanks to our beloved king [BreadJS](https://github.com/BreadJS) for [PR #1](https://github.com/KacperFR/ps5-native-kfc-store-14xx/pull/1) and [PR #2](https://github.com/KacperFR/ps5-native-kfc-store-14xx/pull/2): better console access, download management, and Store editing, plus the app database corruption fix. Much appreciated! 👑🍞
- Original project by [Movinggun](https://github.com/Movinggun/ps5-native-kfc-store)
- Built with [PS5 Payload SDK](https://github.com/ps5-payload-dev/sdk), [OnionHEN](https://github.com/aydencharles/onionHEN) (`286de65`), [Jansson](https://github.com/akheron/jansson), [libsodium](https://github.com/jedisct1/libsodium), and [cJSON](https://github.com/DaveGamble/cJSON)
- Released under [GPL-3.0](LICENSE)
