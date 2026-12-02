# Merry Together

A Christmas photobooth for two people in different places. Each person takes four black-and-white webcam photos. The booth pairs the poses and exports a printable PNG.

## Run locally

```powershell
py -m http.server 8000 --bind 127.0.0.1
```

Open http://localhost:8000 and allow camera access. For use across devices, serve the repository through an HTTPS static host and share its address.

## Make a strip

1. Select **Start my half** and take four poses.
2. Select **Send my half** and send the resulting `.merry` file and booth address to your friend.
3. Your friend selects **Open a friend’s half**, opens the file, and takes their four poses.
4. Select **Download photo strip**. Your friend can send the PNG back to you.

If you already have your friend’s file, open it before or after taking your poses. Camera frames stay in the browser until you download or share them. Save your half or the finished strip before reloading the page.
