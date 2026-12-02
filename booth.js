const $ = (id) => document.getElementById(id);
const poseCount = 4;
const width = 640;
const height = 480;
const camera = $('camera');
const video = $('video');
const fileInput = $('file');
let mine = [];
let friend = [];
let friendOnLeft = false;
let activeCapture;

function render() {
  const frames = [];
  for (let pose = 0; pose < poseCount; pose++) {
    for (const isMine of (friendOnLeft ? [false, true] : [true, false])) {
      const frame = document.createElement('div');
      frame.className = 'frame';
      const photo = (isMine ? mine : friend)[pose];
      const label = (isMine ? 'You' : 'Friend') + ', pose ' + (pose + 1);
      if (photo) {
        const image = new Image();
        image.src = photo;
        image.alt = label;
        frame.append(image);
      } else {
        frame.textContent = isMine ? 'You' : 'Friend';
        frame.setAttribute('aria-label', label);
      }
      frames.push(frame);
    }
  }
  $('frames').replaceChildren(...frames);
  $('start').hidden = mine.length > 0;
  $('results').hidden = mine.length === 0;
  $('share').hidden = friend.length > 0;
  $('download').hidden = friend.length === 0;
}

function showResult() {
  render();
  const strip = $('strip');
  strip.classList.remove('printing');
  if (mine.length && friend.length) {
    void strip.offsetWidth;
    strip.classList.add('printing');
    $('status').textContent = 'Both halves are ready. Download your Christmas photo strip.';
  } else {
    $('status').textContent = mine.length
      ? 'Your half is ready. Send it to your friend, or open theirs here.'
      : 'Your friend’s half is ready. Take your four poses to finish the strip.';
  }
}

function closeCapture() {
  activeCapture?.stream?.getTracks().forEach((track) => track.stop());
  activeCapture = null;
  video.srcObject = null;
  if (camera.open) camera.close();
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $('status').textContent = 'Camera access requires HTTPS or localhost.';
    return;
  }
  const capture = {};
  activeCapture = capture;
  $('shoot').disabled = true;
  $('count').textContent = '';
  $('camera-status').textContent = 'Waiting for camera access…';
  camera.showModal();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }
    });
    if (activeCapture !== capture) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    capture.stream = stream;
    video.srcObject = stream;
    await video.play();
    if (activeCapture !== capture) return;
    $('camera-status').textContent = 'Center yourself in the frame. The booth takes four photos.';
    $('shoot').disabled = false;
  } catch (error) {
    if (activeCapture !== capture) return;
    closeCapture();
    $('status').textContent = error.name === 'NotAllowedError'
      ? 'Allow camera access in your browser, then try again.'
      : 'The camera couldn’t start. Check that it’s connected and available.';
  }
}

function snap() {
  if (!video.videoWidth || video.readyState < 2) throw new Error('Camera unavailable');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, (video.videoWidth - cropWidth) / 2, (video.videoHeight - cropHeight) / 2,
    cropWidth, cropHeight, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', .83);
}

async function takePhotos() {
  const capture = activeCapture;
  if (!capture?.stream || $('shoot').disabled) return;
  $('shoot').disabled = true;
  const photos = [];
  try {
    for (let pose = 1; pose <= poseCount; pose++) {
      $('camera-status').textContent = 'Pose ' + pose + ' of ' + poseCount;
      for (let seconds = 3; seconds > 0; seconds--) {
        if (activeCapture !== capture) return;
        $('count').textContent = seconds;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      if (activeCapture !== capture) return;
      photos.push(snap());
      $('count').textContent = '✦';
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (activeCapture !== capture) return;
    }
    mine = photos;
    closeCapture();
    showResult();
    (friend.length ? $('download') : $('share')).focus();
  } catch {
    closeCapture();
    $('status').textContent = 'The camera stopped during capture. Try taking your poses again.';
  }
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareHalf() {
  const file = new File([JSON.stringify({ version: 1, photos: mine })], 'merry-together.merry',
    { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'My Christmas photobooth half',
        text: 'Open this file using “Open a friend’s half” in Merry Together. ' + new URL('./', location.href) });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  save(file, file.name);
  $('status').textContent = 'Send the .merry file and this booth’s web address to your friend.';
}

async function loadHalf() {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  try {
    if (file.size > 5_000_000) throw new Error('File too large');
    const { version, photos } = JSON.parse(await file.text());
    if (version !== 1 || !Array.isArray(photos) || photos.length !== poseCount ||
        photos.some((photo) => typeof photo !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo))) {
      throw new Error('Invalid booth file');
    }
    await Promise.all(photos.map(decode));
    if (!friend.length) friendOnLeft = mine.length === 0;
    friend = photos;
    showResult();
  } catch {
    $('status').textContent = 'That file couldn’t be opened. Ask your friend for the .merry file from this booth.';
  }
}

async function decode(source) {
  const image = new Image();
  image.src = source;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height) throw new Error('Unexpected photo dimensions');
  return image;
}

async function downloadStrip() {
  const canvas = document.createElement('canvas');
  const photoWidth = 360;
  const photoHeight = 270;
  const margin = 22;
  const gap = 8;
  const top = 84;
  canvas.width = margin * 2 + photoWidth * 2 + gap;
  canvas.height = top + poseCount * (photoHeight + gap) + 55;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff0f5';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textAlign = 'center';
  context.fillStyle = '#254536';
  context.font = 'italic bold 38px Georgia';
  context.fillText('✶  Merry Together  ✶', canvas.width / 2, 56);
  context.font = 'bold 18px system-ui';
  context.fillText('KEROPPI CHRISTMAS PHOTOBOOTH', canvas.width / 2, canvas.height - 24);
  try {
    const columns = friendOnLeft ? [friend, mine] : [mine, friend];
    const images = await Promise.all(columns.flat().map(decode));
    images.forEach((image, index) => {
      const column = Math.floor(index / poseCount);
      const row = index % poseCount;
      context.drawImage(image, margin + column * (photoWidth + gap), top + row * (photoHeight + gap),
        photoWidth, photoHeight);
    });
    canvas.toBlob((blob) => {
      if (blob) save(blob, 'merry-together-photo-strip.png');
      else $('status').textContent = 'The photo strip couldn’t be exported. Try downloading it again.';
    }, 'image/png');
  } catch {
    $('status').textContent = 'The photo strip couldn’t be opened for export.';
  }
}

function spotifyTrackId(value) {
  const uri = /^spotify:track:([A-Za-z0-9]{22})$/.exec(value);
  if (uri) return uri[1];
  const url = new URL(value);
  if (url.origin !== 'https://open.spotify.com') return null;
  return /^\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})\/?$/i.exec(url.pathname)?.[1];
}

$('spotify-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = $('spotify-track');
  const status = $('spotify-status');
  let trackId;
  try {
    trackId = spotifyTrackId(input.value.trim());
  } catch {
    trackId = null;
  }
  if (!trackId) {
    input.setAttribute('aria-invalid', 'true');
    status.textContent = 'Paste the link to an individual song from Spotify.';
    input.focus();
    return;
  }
  input.removeAttribute('aria-invalid');
  const embed = $('spotify-embed');
  const source = 'https://open.spotify.com/embed/track/' + trackId;
  if (embed.src !== source) embed.src = source;
  $('spotify-open').href = 'https://open.spotify.com/track/' + trackId;
  $('spotify-player').hidden = false;
  status.textContent = 'Press Play in the Spotify player to start your song.';
});

$('start').addEventListener('click', startCamera);
$('retake').addEventListener('click', startCamera);
$('open').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', loadHalf);
$('cancel').addEventListener('click', closeCapture);
camera.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeCapture();
});
$('shoot').addEventListener('click', takePhotos);
$('share').addEventListener('click', shareHalf);
$('download').addEventListener('click', downloadStrip);
window.addEventListener('pagehide', closeCapture);
render();
