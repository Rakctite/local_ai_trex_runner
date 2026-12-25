const $ = selector => document.querySelector(selector);
const video = $('video');
const map = $('#map');
const ctx = map.getContext('2d', {willReadFrequently:true});
const statusText = message => $('#status').textContent = message;
const coords = point => point ? Math.round(point.x) + ', ' + Math.round(point.y) : '—';
let region = [.007, .092, .122, .109];
let player, goal, drag, writer, port, run;
let lastFrame = 0;
let lastDetection = 0;
let selecting = false;

function update() {
  $('#position').value = coords(player);
  $('#target').value = coords(goal);
  $('#go').disabled = !writer || !goal || !player || selecting || !!run;
  $('#ask').disabled = $('#go').disabled;
  updateSkills();
}

function stop(message) {
  run?.controller.abort();
  if (run && writer) writer.write(keyPacket(0)).catch(() => statusText('키 해제 실패'));
  run = null;
  statusText(message);
  update();
}

function resetFeed() {
  player = null;
  lastFrame = lastDetection = 0;
  ctx.clearRect(0,0,map.width,map.height);
  stop('영상 연결 대기 중');
}

function reset() {
  resetFeed();
  clearSkills();
  goal = null;
  saveLocations(null);
  stop('목적지를 선택하세요.');
}

function renderFrame() {
  video.requestVideoFrameCallback(renderFrame);
  if (!video.videoWidth || video.paused) return;
  const [x,y,w,h] = region;
  const height = Math.round(map.width * h * video.videoHeight / (w * video.videoWidth));
  if (map.height !== height) map.height = height;
  ctx.drawImage(video,x*video.videoWidth,y*video.videoHeight,w*video.videoWidth,h*video.videoHeight,0,0,map.width,height);
  const detected = findPlayer(ctx.getImageData(0,0,map.width,height));
  lastFrame = performance.now();
  if (detected) lastDetection = lastFrame;
  const grace = run?.released ? 800 : 140;
  if (detected || lastFrame-lastDetection > grace) player = detected;
  if (run && player) run.peak = Math.min(run.peak, player.y);
  if (player) {
    ctx.strokeStyle = '#65ffbd';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(player.x,player.y,17,0,2*Math.PI);
    ctx.stroke();
  }
  if (!run) drawSkills();
  if (goal) {
    ctx.strokeStyle = '#58e0ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(goal.x-14,goal.y);
    ctx.lineTo(goal.x+14,goal.y);
    ctx.moveTo(goal.x,goal.y-14);
    ctx.lineTo(goal.x,goal.y+14);
    ctx.stroke();
  }
  update();
  if (run && !player) stop('마커를 놓쳐 정지했습니다.');
}

async function connect() {
  resetFeed();
  $('#connect').disabled = true;
  $('#crop').disabled = true;
  video.srcObject?.getTracks().forEach(track => track.stop());
  let stream;
  try {
    const open = id => navigator.mediaDevices.getUserMedia({audio:false,video:{
      width:{ideal:1920},height:{ideal:1080},...(id ? {deviceId:{exact:id}} : {})
    }});
    let id = $('#device').value;
    const devices = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');
    const preferred = list => list.find(d=>/USB3 PLUS Video/i.test(d.label))?.deviceId;
    id ||= preferred(await devices());
    stream = await open(id);
    const list = await devices();
    id ||= preferred(list);
    if (id && stream.getVideoTracks()[0].getSettings().deviceId !== id) {
      stream.getTracks().forEach(track=>track.stop());
      stream = await open(id);
    }
    const track = stream.getVideoTracks()[0];
    $('#device').replaceChildren(...list.map(d=>new Option(d.label,d.deviceId)));
    $('#device').value = track.getSettings().deviceId;
    video.srcObject = stream;
    await video.play();
    video.style.aspectRatio = video.videoWidth + '/' + video.videoHeight;
    $('#feed').textContent = track.label + ' · ' + video.videoWidth + ' × ' + video.videoHeight;
    $('#crop').disabled = false;
    track.onended = () => { resetFeed(); $('#feed').textContent = '영상 연결 끊김'; };
  } catch (error) {
    stream?.getTracks().forEach(track=>track.stop());
    $('#feed').textContent = '카메라 앱을 닫고 영상 권한을 확인하세요. ' + error.name;
  } finally {
    $('#connect').disabled = false;
  }
}
$('#connect').onclick = connect;
$('#device').onchange = connect;
video.requestVideoFrameCallback(renderFrame);

function point(event) {
  const rect = video.getBoundingClientRect();
  const clamp = n => Math.min(1,Math.max(0,n));
  return {x:clamp((event.clientX-rect.left)/rect.width),y:clamp((event.clientY-rect.top)/rect.height)};
}
$('#crop').onclick = () => {
  selecting = !selecting;
  drag = null;
  $('#box').hidden = true;
  video.style.cursor = selecting ? 'crosshair' : '';
  $('#crop').textContent = selecting ? '선택 취소' : '미니맵 영역 지정';
  stop(selecting ? '영상에서 미니맵의 흰 테두리 안쪽을 드래그하세요.' : '목적지를 선택하세요.');
};
video.onpointerdown = event => {
  if (!selecting) return;
  video.setPointerCapture(event.pointerId);
  drag = point(event);
};
function rectangle(event) {
  const end = point(event);
  return [Math.min(drag.x,end.x),Math.min(drag.y,end.y),Math.abs(end.x-drag.x),Math.abs(end.y-drag.y)];
}
video.onpointermove = event => {
  if (!drag) return;
  const [left,top,width,height] = rectangle(event).map(n=>n*100+'%');
  $('#box').hidden = false;
  Object.assign($('#box').style,{left,top,width,height});
};
video.onpointerup = event => {
  if (!drag) return;
  const next = rectangle(event);
  drag = null;
  $('#box').hidden = true;
  if (next[2]<.02 || next[3]<.02 || next[3]>next[2]*3) return;
  region = next;
  $('#crop').click();
  reset();
};
map.onclick = event => {
  if (!lastFrame || selecting || !video.srcObject) return;
  const point = {x:event.offsetX*map.width/map.clientWidth,y:event.offsetY*map.height/map.clientHeight};
  if (setSkillPoint(point)) return;
  goal = point;
  saveLocations(point);
  $('#progress').textContent = '';
  stop('목적지를 지정했습니다.');
};
$('#reset').onclick = reset;

function keyPacket(key, modifier = 0) {
  const packet = Uint8Array.of(0x57,0xab,0,2,8,modifier,0,key,0,0,0,0,0,0);
  packet[13] = packet.reduce((sum,byte)=>sum+byte,0);
  return packet;
}
async function verifyKeyboard(device) {
  const reader = device.readable.getReader();
  const output = device.writable.getWriter();
  const timer = setTimeout(() => reader.cancel().catch(() => {}), 900);
  const buffer = [];
  try {
    await output.write(keyPacket(0));
    while (true) {
      const {value, done} = await reader.read();
      if (done) throw new Error('CH9329 응답 없음 · 통신 속도를 확인하세요.');
      buffer.push(...value);
      while (buffer.length >= 7) {
        const packet = buffer.slice(0,7);
        const checksum = packet.slice(0,6).reduce((sum, byte) => sum + byte, 0) & 255;
        if (packet[0] === 87 && packet[1] === 171 && packet[2] === 0 &&
            packet[3] === 130 && packet[4] === 1 && packet[6] === checksum) {
          if (packet[5] !== 0) throw new Error('키보드 오류 코드 ' + packet[5]);
          return;
        }
        buffer.shift();
      }
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
    output.releaseLock();
  }
}
$('#serial').onclick = async () => {
  if (!navigator.serial) return stop('Chrome 또는 Edge에서 열어 주세요.');
  $('#serial').disabled = true;
  $('#baud').disabled = true;
  try {
    const known = (await navigator.serial.getPorts()).filter(p => p.getInfo().usbVendorId === 0x1a86);
    port = known.length === 1 ? known[0] : await navigator.serial.requestPort();
    await port.open({baudRate:Number($('#baud').value)});
    await verifyKeyboard(port);
    writer = port.writable.getWriter();
    port.ondisconnect = () => {
      writer = null;
      $('#serial').disabled = $('#baud').disabled = false;
      $('#serial').textContent = 'CH340 연결';
      stop('시리얼 연결이 끊겼습니다.');
    };
    $('#serial').textContent = 'CH9329 확인됨';
    $('#baud').disabled = true;
    stop('키보드 응답 확인 · ' + $('#baud').value + ' bps');
  } catch (error) {
    if (port?.readable) await port.close().catch(() => {});
    $('#baud').disabled = false;
    $('#serial').disabled = false;
    stop('포트 연결 실패 · '+error.message);
  }
};

const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
window.onkeydown = event => { if (event.key==='Escape') $('#stop').click(); };
window.onblur = () => { if (run) stop('브라우저 포커스가 바뀌어 정지했습니다.'); };
window.onpagehide = () => {
  run = null;
  writer?.write(keyPacket(0)).catch(()=>{});
};
setInterval(()=>{
  if (player && performance.now()-lastFrame>350) {
    player = null;
    stop('영상 수신 대기 중');
  }
},150);


