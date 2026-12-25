const timerStorage = 'runner.skillTimers.v1';
let timers = JSON.parse(localStorage.getItem(timerStorage) || '{}');
let timerRequest;
const timerNames = ['janus','fountain'];

function showTimers() {
  for (const name of timerNames) {
    const expires = timers[name];
    const seconds = Math.ceil((expires-Date.now())/1000);
    $('#'+name+'Time').textContent = expires ? Math.max(0,seconds)+'초' : '미확인';
  }
}

function timerImage() {
  if (!video.videoWidth || video.paused || performance.now()-lastFrame>350)
    throw Error('영상 연결 후 다시 확인하세요.');
  // Bottom-center icon strip, normalized to the capture rather than the browser window.
  const crop = document.createElement('canvas');
  crop.width = 400;
  crop.height = 240;
  const brush = crop.getContext('2d');
  brush.drawImage(video,video.videoWidth*.449,video.videoHeight*.814,
    video.videoWidth*.058,video.videoHeight*.06,0,0,crop.width,crop.height);
  return crop.toDataURL('image/png');
}

async function readTimers() {
  timerRequest?.abort();
  const request = new AbortController();
  timerRequest = request;
  const note = $('#timerNote');
  try {
    const image = timerImage();
    const captured = Date.now();
    const url = new URL($('#endpoint').value);
    if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol))
      throw Error('로컬 모델 주소를 확인하세요.');
    note.textContent = '하단 아이콘 판독 중…';
    const seconds = {type:'integer',minimum:-1,maximum:999};
    const schema = {type:'object',properties:{janus:seconds,fountain:seconds},
      required:timerNames,additionalProperties:false};
    const response = await fetch(url,{method:'POST',redirect:'error',
      signal:AbortSignal.any([request.signal,AbortSignal.timeout(30000)]),
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model:$('#model').value,temperature:0,stream:false,max_tokens:48,
        response_format:{type:'json_schema',json_schema:{name:'timers',strict:true,schema}},
        messages:[{role:'user',content:[
          {type:'image_url',image_url:{url:image}},
          {type:'text',text:'Read the yellow integer seconds centered on each small square timer icon. janus is dark gray-purple, fountain is bright cyan-blue. If both are visible janus is left and fountain right. Identify a single icon by color. Ignore the game background. Return -1 for each missing, obscured or unreadable icon. Do not guess.'}
        ]}]})});
    if (!response.ok) throw Error('모델 응답 오류 '+response.status);
    const values = JSON.parse((await response.json()).choices[0].message.content);
    if (request.signal.aborted) return;
    const next = {captured};
    for (const name of timerNames) {
      const value = values[name];
      if (Number.isInteger(value) && value>=0 && value<=999) next[name]=captured+value*1000;
    }
    localStorage.setItem(timerStorage,JSON.stringify(next));
    timers = next;
    showTimers();
    note.textContent = timerNames.some(name=>next[name]) ? '화면 확인 · '+new Date(captured).toLocaleTimeString() : '아이콘을 읽지 못했습니다.';
  } catch (error) {
    if (!request.signal.aborted) note.textContent = '판독 실패 · '+error.message+' (기존 기록 유지)';
  } finally {
    if (timerRequest===request) timerRequest=null;
  }
}
$('#readTimers').onclick = readTimers;
if (timers.captured) $('#timerNote').textContent='저장된 기록 · '+new Date(timers.captured).toLocaleString();
showTimers();
setInterval(showTimers,500);
