const rounded = point => ({x:Math.round(point.x),y:Math.round(point.y)});
const arrived = (from,to) => Math.abs(from.x-to.x)<=7 && Math.abs(from.y-to.y)<=12;

// Level-ground distances and apex heights on the 512 px minimap.
const jumps = [
  {ms:80, distance:86, rise:25, up:83},
  {ms:150, distance:95, rise:28, up:89},
  {ms:220, distance:98, rise:31, up:92}
];
function reachLimits() {
  const longest = jumps.at(-1);
  return {horizontal:longest.distance, diagonalRise:longest.rise, verticalRise:longest.up};
}

// Look for a horizontal ledge below the marker center. Sample both sides
// of the projected landing so a single icon or a platform edge won't qualify.
function hasLedge(x,y) {
  const left = Math.round(x)-14;
  const top = Math.round(y);
  if (left<0 || left+29>map.width || top<0 || top+29>map.height) return false;
  const pixels = ctx.getImageData(left,top,29,29).data;
  for (let row=6; row<=22; row++) {
    let bright=0, dark=0;
    for (let col=0; col<29; col++) {
      const i=(row*29+col)*4;
      const offset=6*29*4;
      const delta = pixels[i+1]-(pixels[i+1-offset]+pixels[i+1+offset])/2;
      if (delta>13) bright++;
      if (delta< -13) dark++;
    }
    if (Math.max(bright,dark)>=22) return true;
  }
  return false;
}

function horizontalJump(from,to,direction,history) {
  const sign = direction==='right'?1:-1;
  const ahead = sign*(to.x-from.x);
  if (ahead<81) return null;
  const falls = history.filter(h=>h.command.action==='doubleJump' &&
    h.command.direction===direction && Math.abs(h.from.y-from.y)<=12 &&
    (h.end.y-h.from.y>12 || Math.abs(h.end.x-h.from.x)<20));
  if (falls.some(h=>Math.abs(h.from.x-from.x)<22)) return null;
  // Use the 86 px jump around the target. Reserve longer jumps for
  // intermediate landings with visible support and room for timing error.
  for (const jump of jumps) {
    const x = from.x+sign*jump.distance;
    if (x<8 || x>map.width-8 || jump.distance>ahead+5) continue;
    if (falls.some(h=>Math.abs(h.from.x+sign*(jumps.find(j=>j.ms===h.command.ms)?.distance ?? 86)-x)<14)) continue;
    const nearGoal = jump===jumps[0] && Math.abs(from.y-to.y)<=12 && Math.abs(ahead-jump.distance)<=5;
    if (nearGoal || (hasLedge(x,from.y) && hasLedge(x-sign*8,from.y))) {
      return {action:'doubleJump',direction,ms:jump.ms};
    }
  }
  return null;
}

// One platform tier on the current map, not a measured peak height.
const lowUpTarget = 50;
function movementOptions(from,to,limits,history) {
  const dx = to.x-from.x;
  const dy = to.y-from.y;
  const options = {};
  const sameLevel = Math.abs(dy)<=12;
  for (const direction of ['left','right']) {
    const sign = direction==='right'?1:-1;
    const ahead = sign*dx;
    const space = sign>0 ? map.width-from.x : from.x;
    if (space<8 || (sameLevel && ahead<=0)) continue;
    const distance = ahead>91 ? Math.min(24,ahead-86) : ahead>7 ? ahead : 24;
    const ms = Math.round(distance*19);
    options['walk_'+direction] = {action:'walk',direction,ms};
    const jump = horizontalJump(from,to,direction,history);
    if (jump) options['jump_'+direction] = jump;
  }
  if (dy < -12 && from.y>25) {
    const lowTried = history.some(h=>h.command.action==='lowUpJump' &&
      Math.abs(h.from.x-from.x)<=10 && Math.abs(h.from.y-from.y)<=10);
    if (-dy<=lowUpTarget && !lowTried) options.jump_low = lowUpCommand();
    const jump = jumps.find(j=>j.up-3>=-dy) || jumps.at(-1);
    options.jump_up = {action:'upJump',ms:jump.ms};
  }
  if (dy>12 && !history.some(h=>h.command.action==='downJump' &&
      Math.abs(h.from.x-from.x)<=10 && Math.abs(h.from.y-from.y)<=10)) {
    options.jump_down = downCommand();
  }
  if (-dy>limits.verticalRise-3 && !history.some(h=>h.command.action==='ropeConnect' &&
      Math.abs(h.from.x-from.x)<=10 && Math.abs(h.from.y-from.y)<=10)) {
    options.rope_connect = ropeCommand();
  }
  for (const previous of history) {
    if (Math.hypot(previous.from.x-from.x,previous.from.y-from.y)>10) continue;
    const failed = Math.hypot(previous.end.x-previous.from.x,previous.end.y-previous.from.y)<6;
    const repeated = history.filter(h=>h.command.action===previous.command.action &&
      h.command.direction===previous.command.direction && Math.hypot(h.from.x-from.x,h.from.y-from.y)<=10).length>=2;
    if (!failed && !repeated) continue;
    for (const [name,command] of Object.entries(options)) {
      if (command.action===previous.command.action && command.direction===previous.command.direction) delete options[name];
    }
  }
  options.stop = null;
  return options;
}

function reachable(command,from,landing,limits) {
  if (command.action==='walk') return true;
  if (!Number.isFinite(landing.x) || !Number.isFinite(landing.y) ||
      landing.x<0 || landing.x>=map.width || landing.y<0 || landing.y>=map.height) return false;
  const rise = from.y-landing.y;
  const dx = landing.x-from.x;
  if (command.action==='downJump') return Math.abs(dx)<=10 && rise < -10;
  if (command.action==='ropeConnect') return Math.abs(dx)<=10 && rise>10;
  if (command.action==='lowUpJump') return Math.abs(dx)<=10 && rise>10 && rise<=lowUpTarget;
  if (command.action==='upJump') return Math.abs(dx)<=10 && rise>10 && rise<=limits.verticalRise-3;
  const forward = command.direction==='right'?dx:-dx;
  const jump = jumps.find(j=>j.ms===command.ms);
  return Math.abs(forward-jump.distance)<=6 && rise>=-12 && rise<=jump.rise-3;
}

async function chooseMovement(from,to,history,signal) {
  const url = new URL($('#endpoint').value);
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname) || !['http:','https:'].includes(url.protocol))
    throw Error('로컬 서버 주소를 입력하세요.');
  const limits = reachLimits();
  const options = movementOptions(from,to,limits,history);
  const samples = records.filter(r=>r.height===map.height && String(r.region)===String(region)
    && r.end.x>50 && r.end.x<map.width-50).slice(-12)
    .map(({action,direction,ms,dx,dy,rise})=>({action,direction,ms,dx,dy,rise}));
  const state = {player:rounded(from),goal:rounded(to),width:map.width,height:map.height,jumps,
    dx:Math.round(to.x-from.x),dy:Math.round(to.y-from.y),options,history:history.slice(-4),samples,
    maxJumpX:limits.horizontal,maxJumpRise:limits.diagonalRise-3,maxUpRise:limits.verticalRise-3};
  const prompt = [
    'Navigate a side-view platform game. Choose one option key. Yellow dot inside mint ring is player. Cyan cross is goal.',
    'Coordinates increase right and down. Green horizontal lines are platforms. Ignore icons. Use the image to predict landing.',
    'Walking moves 0.053 px/ms. Use the supplied jump limits. Up jump moves at most 10px horizontally.',
    'Prefer jump_low for a nearby platform directly overhead to avoid overshooting one tier.',
    'For a goal higher than maxUpRise, rope_connect pulls you to the highest platform directly overhead. Align horizontally first.',
    'Report landingX and landingY in image pixels at player center just above the NEXT visible platform. For walking or stop use 0,0.',
    'For distant goals use intermediate platforms. Walk under a reachable platform before jumping up. Use jump_down to drop through a platform. If blocked, reposition first.',
    'Never jump toward empty air. Avoid failed moves. Stop if no safe progress is possible.'
  ].join(' ');
  const body = {model:$('#model').value,temperature:0,max_tokens:48,stream:false,
    response_format:{type:'json_schema',json_schema:{name:'move',strict:true,schema:{
      type:'object',properties:{choice:{type:'string',enum:Object.keys(options)},landingX:{type:'integer'},landingY:{type:'integer'}},
      required:['choice','landingX','landingY'],additionalProperties:false
    }}},
    messages:[{role:'system',content:prompt},{role:'user',content:[
      {type:'image_url',image_url:{url:map.toDataURL('image/png')}},
      {type:'text',text:JSON.stringify(state)}
    ]}]};
  const allowed = body.response_format.json_schema.schema.properties.choice;
  while (allowed.enum.length>1) {
    const response = await fetch(url,{method:'POST',redirect:'error',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if (!response.ok) throw Error('모델 HTTP '+response.status+' · '+(await response.text()).slice(0,120));
    const {choice,landingX,landingY} = JSON.parse((await response.json()).choices[0].message.content);
    if (!allowed.enum.includes(choice)) throw Error('모델이 지원하지 않는 동작을 선택했습니다.');
    const command = options[choice];
    if (!command || reachable(command,from,{x:landingX,y:landingY},limits)) return command;
    allowed.enum = allowed.enum.filter(name=>name!==choice);
    delete options[choice];
    body.messages[1].content[1].text = JSON.stringify({...state,rejected:choice,reason:'Landing outside jump limits. Choose a different route.'});
    statusText('점프 범위 초과 · 다른 경로를 찾고 있습니다.');
  }
  return null;
}

function straightMove(from,to,history) {
  if (Math.abs(to.y-from.y)>12) return null;
  const direction = to.x>from.x ? 'right' : 'left';
  const limits = reachLimits();
  const choices = movementOptions(from,to,limits,history);
  const jump = choices['jump_'+direction];
  return jump || choices['walk_'+direction] || null;
}

function upwardMove(from,to,history) {
  if (from.y-to.y<=12) return null;
  // A failed vertical jump needs a new takeoff point, not another alignment
  // to the same column. Let the vision model route around that gap.
  const blocked = history.some(h=>h.command.action==='upJump' &&
    Math.abs(h.from.y-from.y)<=10 && h.from.y-h.end.y<11);
  if (blocked) return null;
  const dx = to.x-from.x;
  if (Math.abs(dx)<=9) {
    const choices = movementOptions(from,to,reachLimits(),history);
    return choices.rope_connect || choices.jump_low || choices.jump_up || null;
  }
  const choices = movementOptions(from,to,reachLimits(),history);
  const direction = dx>0?'right':'left';
  return choices['jump_'+direction] || choices['walk_'+direction] || null;
}

function downwardMove(from,to,history) {
  if (to.y-from.y<=12) return null;
  const options = movementOptions(from,to,reachLimits(),history);
  if (!options.jump_down) return null;
  if (Math.abs(to.x-from.x)<=10) return options.jump_down;
  const direction = to.x>from.x?'right':'left';
  return options['jump_'+direction] || options['walk_'+direction] || null;
}

async function navigate({perform,check}) {
  const destination = {...goal};
  const history = [];
  let best = Infinity;
  let stalled = 0;
  const signal = run.controller.signal;
  for (let step=1; step<=16; step++) {
    check();
    const from = player;
    if (arrived(from,destination)) return '목적지 도착 · '+coords(from);
    best = Math.min(best,Math.hypot(from.x-destination.x,from.y-destination.y));
    $('#progress').textContent = step+' / 16 · '+coords(from)+' → '+coords(destination);
    const direct = straightMove(from,destination,history) || upwardMove(from,destination,history)
      || downwardMove(from,destination,history);
    if (!direct) statusText('Qwen3-VL이 미니맵을 확인하고 있습니다.');
    const command = direct || await chooseMovement(from,destination,history,
      AbortSignal.any([signal,AbortSignal.timeout(45000)]));
    check();
    if (Math.hypot(player.x-from.x,player.y-from.y)>5) continue;
    if (!command) return '모델이 이동을 중지했습니다.';
    // Vertical jumps need the full landing observation window.
    const fast = direct && ['walk','doubleJump'].includes(command.action);
    const result = await perform(command,fast ? destination : null);
    history.push({from:rounded(from),command,end:rounded(result.end)});
    $('#progress').textContent = step+'회 이동 · '+coords(result.end)+' → '+coords(destination);
    if (arrived(result.end,destination)) return '목적지 도착 · '+coords(result.end);
    const distance = Math.hypot(result.end.x-destination.x,result.end.y-destination.y);
    stalled = distance<best-2 ? 0 : stalled+1;
    if (stalled>=4) return '4회 연속 목적지에 가까워지지 않아 정지했습니다.';
  }
  return '16회 판단 한도에 도달했습니다.';
}

$('#ask').onclick = ()=>execute(navigate).catch(error=>{
  if (error instanceof TypeError && error.message.includes('fetch'))
    return statusText('모델 연결 실패 · start-qwen.cmd 실행 후 다시 시도하세요.');
  report(error);
});
