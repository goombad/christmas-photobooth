const $ = (id) => document.getElementById(id);
const poseCount = 4;
const width = 640;
const height = 480;
const camera = $('camera');
const video = $('video');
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
        frame.setAttribute('aria-label', label);
      }
      frames.push(frame);
    }
  }
  $('frames').replaceChildren(...frames);
  refreshControls();
}

function showResult() {
  render();
  if (mine.length && friend.length) {
    const strip = $('strip');
    strip.classList.remove('printing');
    void strip.offsetWidth;
    strip.classList.add('printing');
  }
}

function closeCapture() {
  activeCapture?.stream?.getTracks().forEach((track) => track.stop());
  activeCapture = null;
  video.srcObject = null;
  if (camera.open) camera.close();
}

async function startCamera(side) {
  if (!navigator.mediaDevices?.getUserMedia) {
    $('status').textContent = 'Camera access requires HTTPS or localhost.';
    return;
  }
  const capture = { side };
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
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        $('flash').animate?.([{ opacity: .9 }, { opacity: 0 }], {
          duration: 270,
          easing: 'ease-out',
        });
      }
      $('count').textContent = '✦';
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (activeCapture !== capture) return;
    }
    closeCapture();
    if (roomId) {
      pendingPhotos = photos;
      await syncPhotos();
    } else {
      if (capture.side === 'right') friend = photos;
      else mine = photos;
      showResult();
      (friend.length ? $('download') : $('second')).focus();
    }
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
  const top = margin;
  canvas.width = margin * 2 + photoWidth * 2 + gap;
  canvas.height = top + poseCount * (photoHeight + gap) + 55;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff0f5';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textAlign = 'center';
  context.fillStyle = '#254536';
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
      if (blob) save(blob, 'keroppi-photo-strip.png');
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

const roomIdPattern = /^[a-f0-9]{32}$/;
const invite = new URL(location.href).searchParams.get('room');
let roomId = null;
let draftRoomId = null;
let token;
let revision = -1;
let joined = false;
let connecting = Boolean(invite);
let uploading = false;
let pendingPhotos = null;
let roomError = '';

function roomToken() {
  if (token) return token;
  try {
    token = sessionStorage.getItem('keroppi-booth-token');
  } catch {}
  if (!roomIdPattern.test(token || '')) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      (byte) => byte.toString(16).padStart(2, '0')).join('');
    try {
      sessionStorage.setItem('keroppi-booth-token', token);
    } catch {}
  }
  return token;
}

async function requestRoom(path, method = 'GET', photos) {
  const headers = { 'X-Booth-Token': roomToken() };
  if (method === 'GET') headers['X-Booth-Revision'] = String(revision);
  if (photos) headers['Content-Type'] = 'application/json';
  const response = await fetch('./api/rooms' + path, {
    method,
    headers,
    body: photos ? JSON.stringify(photos) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || 'Could not reach the booth server.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function refreshControls() {
  const online = Boolean(roomId);
  const ready = mine.length && friend.length;
  $('mode').textContent = online || invite ? 'Two devices' : 'One device';
  $('online').hidden = online || Boolean(invite) || !mine.length || Boolean(friend.length);
  $('online').disabled = connecting;
  $('room').hidden = !online;
  $('local').hidden = !online && !invite;
  $('start').hidden = Boolean(invite) && !online;
  $('start').disabled = connecting || uploading || Boolean(pendingPhotos) || (online && Boolean(roomError));
  $('start').textContent = online
    ? (mine.length ? 'Retake my half' : 'Take my half')
    : (mine.length ? 'Retake left side' : 'Take left side');
  $('second').hidden = online || Boolean(invite) || !mine.length;
  $('second').disabled = connecting;
  $('second').textContent = friend.length ? 'Retake right side' : 'Take right side';
  $('download').hidden = !ready;
  $('retry').hidden = !pendingPhotos;
  $('retry').disabled = uploading || Boolean(roomError);
  $('status').textContent = roomError || (connecting ? 'Connecting to the booth?'
    : uploading ? 'Syncing your photos?'
    : pendingPhotos ? 'Your photos are still here. Retry syncing to send them.'
    : ready ? 'Both halves are ready.'
    : online && !joined ? 'Share the invite link with your friend.'
    : online && mine.length ? 'Waiting for the other device to take its photos.'
    : online && friend.length ? 'The other half is ready. Take your four poses.'
    : online ? 'Both devices are connected. Take your four poses.'
    : mine.length ? 'Take the right side here or send your partner a link.'
    : 'Take four poses for each side using this camera.');
}

function applyRoom(state) {
  if (Number(state.revision) <= revision) return;
  revision = Number(state.revision);
  const changed = JSON.stringify(mine) !== JSON.stringify(state.mine) ||
    JSON.stringify(friend) !== JSON.stringify(state.other);
  mine = state.mine;
  friend = state.other;
  friendOnLeft = state.role === 'guest';
  joined = state.joined;
  if (changed || revision === 0) showResult();
  else render();
}

async function pollRoom() {
  try {
    applyRoom(await requestRoom('/' + roomId));
  } catch (error) {
    if ([403, 404].includes(error.status)) {
      roomError = error.message;
      refreshControls();
      return;
    }
    $('status').textContent = 'Connection interrupted. Trying to reconnect?';
  }
  setTimeout(pollRoom, 2000);
}

async function connectRoom(create) {
  if (create && (connecting || roomId || !mine.length || friend.length)) return;
  connecting = true;
  refreshControls();
  try {
    if (create && !draftRoomId) draftRoomId = (await requestRoom('', 'POST')).id;
    const id = create ? draftRoomId : invite;
    if (!roomIdPattern.test(id)) throw new Error('This invitation link is invalid.');
    const state = create
      ? await requestRoom('/' + id + '/photos', 'PUT', mine)
      : await requestRoom('/' + id + '/join', 'POST');
    roomId = id;
    const link = new URL(location.href);
    link.searchParams.set('room', id);
    history.replaceState(null, '', link);
    $('invite').value = link.href;
    connecting = false;
    applyRoom(state);
    if (create) $('copy').focus();
    setTimeout(pollRoom, 2000);
  } catch (error) {
    connecting = false;
    if (!create) roomError = error.message;
    refreshControls();
    if (create) {
      if ([403, 404].includes(error.status)) draftRoomId = null;
      $('status').textContent = 'Could not make the link. Your photos are still here. Try again.';
    }
  }
}

async function syncPhotos() {
  if (uploading || !pendingPhotos) return;
  uploading = true;
  refreshControls();
  try {
    const state = await requestRoom('/' + roomId + '/photos', 'PUT', pendingPhotos);
    applyRoom(state);
    pendingPhotos = null;
  } catch (error) {
    if ([403, 404].includes(error.status)) roomError = error.message;
  } finally {
    uploading = false;
    refreshControls();
  }
}

$('online').addEventListener('click', () => connectRoom(true));
$('retry').addEventListener('click', syncPhotos);
$('copy').addEventListener('click', async () => {
  const field = $('invite');
  try {
    await navigator.clipboard.writeText(field.value);
    $('invite-status').textContent = 'Link copied.';
  } catch {
    field.focus();
    field.select();
    $('invite-status').textContent = 'Copy the selected link to share it.';
  }
});

$('start').addEventListener('click', () => startCamera('left'));
$('second').addEventListener('click', () => startCamera('right'));
$('cancel').addEventListener('click', closeCapture);
camera.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeCapture();
});
$('shoot').addEventListener('click', takePhotos);
$('download').addEventListener('click', downloadStrip);
window.addEventListener('pagehide', closeCapture);
render();
if (invite) connectRoom(false);
