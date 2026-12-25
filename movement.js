const actions = ['walk','doubleJump','upJump','lowUpJump','downJump','ropeConnect'];
const arrows = {left:0x50, right:0x4f};
const ropeCommand = () => ({action:'ropeConnect',ms:80});
const downCommand = () => ({action:'downJump',ms:80});
const lowUpCommand = () => ({action:'lowUpJump',ms:400});
const historyKey = 'runner.measurements.86-95-98.v1';
const records = JSON.parse(localStorage.getItem(historyKey) || '[]');
let busy = false;

function refreshResults() {
  const jump = $('#action').value !== 'walk';
  const rope = $('#action').value === 'ropeConnect';
  const down = $('#action').value === 'downJump';
  const low = $('#action').value === 'lowUpJump';
  $('#direction').disabled = rope || down || low || $('#action').value === 'upJump';
  $('#series').hidden = rope || down || low;
  $('#ms').disabled = rope || down || low;
  $('#timing').textContent = jump ? 'Alt 사이 간격' : '방향키 유지';
  $('#ms').max = jump ? 500 : 2000;
  $('#schedule').textContent = jump ? '간격 80 / 150 / 220 ms' : '유지 150 / 300 / 500 ms';
  if (low) {
    $('#ms').value = lowUpCommand().ms;
    $('#schedule').textContent = 'Alt를 뗀 뒤 400ms 후 ↑ + Alt를 누릅니다.';
  }
  if (rope) {
    $('#timing').textContent = 'A키 유지';
    $('#ms').value = ropeCommand().ms;
    $('#schedule').textContent = '머리 위 가장 높은 발판으로 이동합니다.';
  }
  if (down) {
    $('#timing').textContent = 'Alt 유지';
    $('#ms').value = downCommand().ms;
    $('#schedule').textContent = '↓를 누른 상태에서 Alt를 한 번 누릅니다.';
  }
  $('#results').textContent = ['동작 · ms · ΔX · ΔY · 최고 상승(px)', ...records.slice(-12).reverse().map(r =>
    [r.action,r.direction,r.ms,r.dx,r.dy,r.rise].join(' '))].join('\n');
}
$('#action').onchange = () => {
  $('#ms').value = $('#action').value === 'walk' ? 300 : 150;
  refreshResults();
};
refreshResults();

function validate({action,direction,ms}) {
  if (!actions.includes(action) || !Number.isInteger(ms) || ms < 40 || ms > (action==='walk'?2000:500))
    throw Error('걷기 40~2000 ms, 점프 간격 40~500 ms 범위로 지정하세요.');
  if (['walk','doubleJump'].includes(action) && !Object.hasOwn(arrows,direction)) throw Error('방향 오류');
}

async function execute(task) {
  if (busy || !writer || !player || selecting || video.paused || performance.now()-lastFrame>300)
    throw Error('영상, 마커, 키보드 연결 및 실행 상태를 확인하세요.');
  busy = true;
  const connection = writer;
  const token = {peak:player.y,controller:new AbortController()};
  run = token;
  update();
  function check() {
    if (run !== token) throw Error('중단됨');
    if (performance.now()-lastFrame>300 || video.paused) throw Error('캡처 영상 수신 중단');
    if (!player) throw Error('미니맵 마커 인식 중단');
  }
  async function hold(key,modifier,ms,until,canWait = true) {
    if (token.released) await recoverMarker();
    token.released = !key && !modifier && canWait;
    check();
    await connection.write(keyPacket(key,modifier));
    const end = performance.now()+ms;
    while (performance.now()<end) {
      check();
      if (until?.()) break;
      await wait(Math.min(15,end-performance.now()));
    }
    check();
    if (token.released) await recoverMarker();
  }
  async function recoverMarker() {
    while (performance.now()-lastDetection>140) {
      check();
      await wait(20);
    }
  }
  async function perform(command,destination = null) {
    validate(command);
    check();
    const {action,ms}=command;
    const direction = action==='downJump' ? 'down' : (['upJump','lowUpJump','ropeConnect'].includes(action) ? 'up' : command.direction);
    const key = direction==='up' ? 0 : arrows[direction];
    const start = player;
    token.peak = start.y;
    statusText(action+' · '+direction+' · '+ms+' ms');
    if (action==='downJump') {
      statusText('아래점프 · ↓ + Alt');
      await hold(0x51,false,60);
      await hold(0x51,0x04,ms);
      await hold(0x51,false,50);
    } else if (action==='ropeConnect') {
      statusText('로프 커넥트 · A');
      await hold(0x04,false,ms);
    } else if (action==='walk') {
      const sign = direction==='right' ? 1 : -1;
      await hold(key,false,ms,destination ? ()=>
        sign*(destination.x-player.x)<=5 || Math.abs(player.y-start.y)>12 : undefined);
    } else {
      await hold(key,0x04,60);
      await hold(key,false,ms,undefined,false);
      await hold(key || 0x52,0x04,75);
      if (action==='doubleJump') {
        // Keep the direction held for 220 ms after releasing the second Alt.
        await hold(key,0,50);
        await hold(key,0x01,80);
        await hold(key,0,90);
      }
    }
    const fast = destination !== null;
    const settleMs = action==='walk' ? 300 : action==='ropeConnect' ? 1200 : 950;
    await hold(0,false,fast ? (action==='walk'?60:170) : settleMs);
    let anchor = player;
    let stable = performance.now();
    const deadline = stable+(action==='ropeConnect'?3500:1600);
    while (performance.now()-stable<(fast?110:220) ||
           (fast && action==='doubleJump' && Math.abs(player.y-start.y)>8 && performance.now()-stable<320)) {
      await wait(25);
      check();
      if (performance.now()>deadline) throw Error('착지 위치 불안정 · 측정 제외');
      if (Math.hypot(player.x-anchor.x,player.y-anchor.y)>2) {
        anchor = player;
        stable = performance.now();
      }
    }
    await recoverMarker();
    const record = {action,direction,ms,start,end:player,dx:Math.round(player.x-start.x),
      dy:Math.round(player.y-start.y),rise:Math.round(start.y-token.peak),
      region:[...region],height:map.height,at:Date.now()};
    if (fast) return record;
    records.push(record);
    localStorage.setItem(historyKey,JSON.stringify(records.slice(-200)));
    refreshResults();
    return record;
  }
  try {
    const result = await task({perform,hold,check});
    check();
    statusText(typeof result === 'string' ? result : '실행 완료');
    return result;
  } finally {
    try { await connection.write(keyPacket(0)); }
    finally { run=null; busy=false; update(); }
  }
}

function report(error) {
  if (error.name!=='AbortError' && error.message!=='중단됨') statusText(error.message);
}
function commandFromUI(ms) {
  if ($('#action').value==='lowUpJump') return lowUpCommand();
  if ($('#action').value==='downJump') return downCommand();
  if ($('#action').value==='ropeConnect') return ropeCommand();
  return {action:$('#action').value,direction:$('#direction').value,ms};
}
const invoke = command => execute(({perform})=>perform(command));
window.runnerTools = {
  walk:(direction,ms)=>invoke({action:'walk',direction,ms}),
  doubleJump:(direction,ms)=>invoke({action:'doubleJump',direction,ms}),
  upJump:ms=>invoke({action:'upJump',ms}),
  lowUpJump:()=>invoke(lowUpCommand()),
  downJump:()=>invoke(downCommand()),
  ropeConnect:()=>invoke(ropeCommand()),
  stop:()=>stop('정지했습니다.'),
  measurements:()=>structuredClone(records)
};
$('#trial').onclick = ()=>invoke(commandFromUI(Number($('#ms').value))).catch(report);
$('#series').onclick = ()=>{
  const commands = ($('#action').value==='walk' ? [150,300,500] : [80,150,220]).map(commandFromUI);
  execute(async ({perform})=>{
    for (const command of commands) {
      if (command.action!=='upJump' && (command.direction==='right'?512-player.x:player.x)<50)
        throw Error('지도 가장자리에서 측정을 멈췄습니다.');
      await perform(command);
    }
  }).catch(report);
};
$('#stop').onclick = window.runnerTools.stop;
$('#go').onclick = ()=>execute(async ({hold})=>{
  if (!goal) throw Error('목적지를 선택하세요.');
  const start = player;
  const sign = Math.sign(goal.x-player.x);
  const began = performance.now();
  statusText('이동 중');
  if (Math.abs(player.y-goal.y)>13) throw Error('다른 층입니다.');
  if (Math.abs(goal.x-player.x)<=7) return;
  await hold(sign>0?arrows.right:arrows.left,false,8000,()=>{
    if (Math.abs(player.y-goal.y)>13 || Math.abs(player.y-start.y)>13) throw Error('다른 층입니다.');
    if (performance.now()-began>1000 && Math.abs(player.x-start.x)<2) throw Error('위치 변화 없음');
    return sign*(goal.x-player.x)<=7;
  });
  await hold(0,false,250);
  if (Math.abs(player.x-goal.x)>8) throw Error('목적지 오차 '+Math.round(goal.x-player.x)+' px');
}).catch(report);



