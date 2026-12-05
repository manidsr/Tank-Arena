# Put Tank Arena online for the first time

You will use two windows. **PowerShell on your Windows PC** sends the game files. **The VPS terminal** runs the game. The examples assume a fresh Ubuntu Server 24.04 or 22.04 VPS at `45.94.214.40`. If your dashboard lists another operating system, keep that installation and get the commands for its version before step 4.

## 1. Find your login in the provider dashboard

Sign in to the website where you bought the VPS. Open **Servers** or **Instances**, select **45.94.214.40**, and check that its status is **Running**. Under **Access**, **SSH**, or the welcome email, find the operating system, SSH username, SSH port, and login method. SSH means a terminal connection from your PC to the VPS. The username might be `root` or `ubuntu`. The port is often `22`. Use the values your provider gives you.

If the dashboard asks for an SSH public key and you have never made one, open PowerShell and run these lines. Choose a passphrase when prompted. If the filename already exists, keep your existing key.

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\tank_arena"
Get-Content "$env:USERPROFILE\.ssh\tank_arena.pub"
```

Paste the single line beginning with `ssh-ed25519` into the provider's **SSH public key** field and apply it to this instance. Some providers only apply dashboard keys during initial provisioning. For an existing VPS, use its supplied login or web console. Keep your private key and password on your PC.

## 2. Upload the game from Windows

Open **Start → PowerShell**. Paste this block. It prompts for your actual username, port and, if applicable, the full path to your private key. For the key created above, that path is typically `C:\Users\ManiDsr\.ssh\tank_arena`. For a password login or an existing default SSH key, press Enter at the key prompt.

```powershell
Set-Location 'C:\Users\ManiDsr\Desktop\Diep-feature-full-tank-roster'
$arenaUser = Read-Host 'VPS username'
$arenaPort = Read-Host 'SSH port (press Enter for 22)'
if (!$arenaPort) { $arenaPort = '22' }
$arenaKey = Read-Host 'Full key path (press Enter for password or default key)'
$arenaAuth = @()
if ($arenaKey) { $arenaAuth = @('-i', $arenaKey) }
scp @arenaAuth -P $arenaPort .\dist\Tank-Arena-vps.tar.gz "${arenaUser}@45.94.214.40:Tank-Arena-vps.tar.gz"
```

On first connection, compare the displayed host fingerprint with the one in your provider's dashboard or console. Type `yes` if they match. If asked for a password, type it and press Enter. The terminal hides the characters. A successful transfer shows **100%**.

## 3. Connect and open the bundle

In the **same PowerShell window**, run this line. After login, commands in this window run on the VPS. [Microsoft's Windows SSH guide](https://learn.microsoft.com/en-us/windows/terminal/tutorials/ssh)

```powershell
ssh @arenaAuth -p $arenaPort "$arenaUser@45.94.214.40"
```

In the **VPS terminal**, paste these lines. The first prints the installed operating system. The remaining lines unpack the game into a dedicated folder in your account.

```sh
cat /etc/os-release
mkdir -p ~/tank-arena
cd ~/tank-arena
tar -xzf ~/Tank-Arena-vps.tar.gz
ls compose.yaml deploy/Caddyfile
```

You should see both filenames. If you see “No such file”, check that step 2 reached 100% and that you used the same username in both steps.

## 4. Install Docker on the VPS

Docker runs the game and its web front end. From `~/tank-arena`, run the installer included in the bundle. It uses Docker's signed Ubuntu repository and enables the service at boot. If you logged in as `root`, you can omit `sudo` throughout this guide. [Docker's Ubuntu installation guide](https://docs.docker.com/engine/install/ubuntu/)

```sh
sudo bash deploy/install-docker-ubuntu.sh
```

Continue when it reports that Docker and Compose are ready. If it reports an existing conflicting package or an unsupported OS, record the message before making further changes.

## 5. Allow players to connect

In your **provider dashboard**, open the firewall or security group attached to this VPS. Add inbound **TCP 80** and **TCP 8080** from **Anywhere / IPv4** (`0.0.0.0/0`). Keep your existing SSH rule for your login port. Port 80 serves the website and APK. Port 8080 carries the game and its multiplayer traffic. Port 3000 stays inside Docker.

If the VPS also uses Ubuntu's firewall, run `sudo ufw status` in the VPS terminal. If it says **active**, run these two commands. An inactive or absent UFW needs no action for this step. [Ubuntu firewall guide](https://ubuntu.com/server/docs/how-to/security/firewalls/)

```sh
sudo ufw allow 80/tcp
sudo ufw allow 8080/tcp
```

## 6. Start the game

In the **VPS terminal**, run the following. The first build downloads the software and may take a few minutes.

```sh
cd ~/tank-arena
sudo docker compose up -d --build
sudo docker compose ps
```

Look for **game** and **proxy** with status **Up**. Both public ports must reach the VPS.

## 7. Test from outside the VPS

On your **Windows PC**, open **http://45.94.214.40** to download the APK or launch the game. Open **http://45.94.214.40:8080/api/info** in a browser. A page of text containing `ffaPlayers` and `limits` confirms the web request reached the game. Then open **http://45.94.214.40:8080** and join public FFA. Seeing your tank move verifies the multiplayer connection too.

For a private match, choose **Create room**. Copy the code from the waiting screen. Ask a friend on a different network to open the same website or the updated Android app, choose **Join by code**, and enter it. Choose a mode and player limit, and have everyone press **Ready**. The match starts five seconds later. You can close the SSH window after testing. The services run in the background.

## If a step fails

| What you see | What to check |
|---|---|
| SSH times out | Check the IP, provider's SSH port, running status and inbound SSH rule. Use the provider's web console if available. |
| SSH says “Permission denied” | Confirm the username, login method and key assigned to this specific VPS. |
| “Address already in use” at startup | Run `sudo ss -ltnp` on the VPS to identify the service on the port reported in the error before changing it. |
| Browser timeout | Check inbound TCP ports 80 and 8080 and the proxy logs below. |
| Website opens but play fails | Check the game logs below, refresh the browser, and install the updated APK if testing on Android. |

Run these from `~/tank-arena` on the VPS. They show service status and recent messages. You can share the error and the step number for help.

```sh
sudo docker compose ps
sudo docker compose logs --tail=60 proxy game
```

For a future game update, upload the new bundle, unpack it in the same folder and repeat step 6. Schedule the update between matches because restarting the game clears live rooms and tanks.
