# Keroppi Photo Booth

Take two sets of four photos and download the combined strip as a PNG.

## Run locally

Requires Python 3.10 or later. From the repository directory, run:

```powershell
py server.py
```

Open http://localhost:8000 and allow camera access. Select **Take left side** and then **Take right side** to use the same camera for both halves.

## Use two devices

1. Deploy `server.py` on a host that runs Python and serves the booth over HTTPS. A static host alone cannot run the room API.
2. On the HTTPS site, select **Take left side** and take your four photos. Select **Create invite link**, then **Copy link** and send it to your partner.
3. Your partner opens the link, sees your four photos, and selects **Take my half**. Both devices can download the completed strip after their photos sync.

The server defaults to `127.0.0.1:8000`. Set `BOOTH_HOST=0.0.0.0` if the host needs to expose the HTTP port behind its HTTPS proxy, and set `PORT` as required by the host. Run a single server instance and set `BOOTH_DATABASE` to a writable SQLite path on a persistent volume if rooms should survive a deployment.

Keep the invite link private. The first device to open it takes the second slot. Keep the room tab open to keep access to your slot, including if you reload it. Online photos are stored by the booth server, and room access expires after 24 hours. Expired rooms are cleaned up when the server starts or when a new room is created. In one-device mode, photos stay in the browser until downloaded.

## Choose a Spotify song

Find a song on Spotify, copy its song link, and paste it into **Booth soundtrack**. Select **Load song**, then press Play in the Spotify player. Use **Open song in Spotify** if the player only offers a preview.
