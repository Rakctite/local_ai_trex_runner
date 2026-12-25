const slots = ['야누스 1','야누스 2','야누스 3','파운틴'];
slots.push('이동 1','이동 2','이동 3','이동 4');
const points = slots.map(()=>null);
let lastRoute = null;
const visits = new WeakMap();
let editing = -1;
const locationKey = 'runner.locations.v1';
let savedGoal = null;

function saveLocations(destination = savedGoal) {
  savedGoal = destination;
  const laps = $('#laps').valueAsNumber;
  try {
    localStorage.setItem(locationKey,JSON.stringify({
      region,points,goal:savedGoal,laps:Number.isSafeInteger(laps) && laps>0 ? laps : 1,
      lastIndex:lastRoute ? points.indexOf(lastRoute) : -1
    }));
  } catch {
    $('#hint').textContent = '브라우저에 위치를 저장할 수 없습니다.';
  }
}

function restoreLocations() {
  try {
    const raw = localStorage.getItem(locationKey);
    // Import the slots visible in the pre-storage session on first launch.
    const saved = raw===null ? {
      points:[{x:106,y:158},{x:254,y:155},{x:411,y:158},null,
        {x:94,y:155},{x:221,y:154},{x:321,y:152},{x:429,y:155}],
      laps:4,lastIndex:7,region
    } : JSON.parse(raw);
    const validPoint = p=>Number.isFinite(p?.x) && Number.isFinite(p?.y) &&
      p.x>=0 && p.x<=map.width && p.y>=0;
    const [x,y,w,h] = saved.region;
    if (![x,y,w,h].every(Number.isFinite) || x<0 || y<0 || w<.02 || h<.02 ||
        x+w>1.00001 || y+h>1.00001 || h>w*3 || !Array.isArray(saved.points)) return;
    region = [x,y,w,h];
    points.forEach((_,i)=>{points[i]=validPoint(saved.points[i]) ? saved.points[i] : null;});
    if (saved.lastIndex>=4 && saved.lastIndex<points.length) lastRoute = points[saved.lastIndex];
    if (Number.isSafeInteger(saved.laps) && saved.laps>0) $('#laps').value=saved.laps;
    goal = savedGoal = validPoint(saved.goal) ? saved.goal : null;
    if (raw===null) saveLocations();
  } catch {
    statusText('저장된 위치를 읽을 수 없습니다.');
  }
}
const slotButtons = slots.map((label,index)=>{
  const button = document.createElement('button');
  button.append(label,document.createElement('small'));
  button.onclick = ()=>{
    editing = editing===index ? -1 : index;
    refreshSlots();
  };
  $(index<4?'#slots':'#routes').append(button);
  return button;
});

function refreshSlots() {
  slotButtons.forEach((button,index)=>{
    button.setAttribute('aria-pressed',String(editing===index));
    button.lastChild.textContent = coords(points[index]);
  });
  $('#hint').textContent = editing<0
    ? '슬롯을 선택한 뒤 지도를 클릭하세요. 야누스 1부터 연속 지정할 수 있습니다.'
    : slots[editing]+' 위치를 클릭하세요. 같은 슬롯을 다시 누르면 취소합니다.';
  updateSkills();
}

function updateSkills() {
  const unavailable = busy || !writer || !player || selecting || editing>=0;
  $('#janus').disabled = unavailable || !points.slice(0,3).every(Boolean);
  $('#fountain').disabled = unavailable || !points[3];
  const routes = points.slice(4).filter(Boolean);
  const laps = $('#laps').valueAsNumber;
  const total = routes.length*laps;
  const valid = Number.isSafeInteger(laps) && laps>0 && Number.isSafeInteger(total);
  const blocked = unavailable || !routes.some(p=>!lastRoute || !arrived(p,lastRoute));
  $('#once').disabled = blocked;
  $('#patrol').disabled = blocked || !valid || (routes.length===1 && laps>1);
  const plan = !valid ? '바퀴 수는 1 이상의 정수로 입력하세요.' :
    routes.length===1 && laps>1 ? '여러 바퀴를 돌려면 위치가 2곳 이상 필요합니다.' :
    '한 바퀴 '+routes.length+'회 · 총 '+total+'회 이동';
  if ($('#routePlan').textContent!==plan) $('#routePlan').textContent = plan;
  $('#clearRoutes').disabled = busy;
  $('#laps').disabled = busy;
  for (const button of slotButtons) button.disabled = busy || selecting;
}

function clearSkills() {
  lastRoute = null;
  $('#routeStatus').textContent = '이동 위치를 선택하고 미니맵을 클릭하세요.';
  points.fill(null);
  editing = -1;
  $('#castStatus').textContent = '';
  refreshSlots();
}

function setSkillPoint(point) {
  if (editing<0) return false;
  if (busy) return true;
  if (editing<3 && points.slice(0,3).some((p,i)=>p && i!==editing && arrived(p,point))) {
    statusText('다른 야누스 위치와 겹칩니다. 다른 곳을 선택하세요.');
    return true;
  }
  if (editing>=4 && points.some((p,i)=>i>=4 && i!==editing && p && arrived(p,point))) {
    statusText('다른 이동 위치와 겹칩니다.');
    return true;
  }
  points[editing] = point;
  saveLocations();
  if (editing<4) $('#castStatus').textContent = '';
  else $('#routeStatus').textContent = '직전 위치를 제외하고 적게 방문한 곳을 우선합니다.';
  statusText(slots[editing]+' 위치 지정 · '+coords(point));
  editing = editing<2 && !points[editing+1] ? editing+1 : -1;
  refreshSlots();
  return true;
}

function drawSkills() {
  ctx.save();
  ctx.font = 'bold 16px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  points.forEach((p,i)=>{
    if (!p) return;
    ctx.fillStyle = i>=4 ? '#ffcf81' : i===3 ? '#73dcff' : '#d6baff';
    ctx.beginPath();
    ctx.arc(p.x,p.y,12,0,Math.PI*2);
    ctx.fill();
    ctx.fillStyle = '#101727';
    ctx.fillText(i>=4?'R'+(i-3):i===3?'F':String(i+1),p.x,p.y);
  });
  ctx.restore();
}

class RouteError extends Error {}

async function visitPoint(controls,point) {
  controls.check();
  goal = point;
  const frame = lastFrame;
  while (lastFrame===frame) {
    await wait(20);
    controls.check();
  }
  const result = await navigate(controls);
  controls.check();
  if (!arrived(player,point)) throw new RouteError(result);
  await controls.hold(0,0,180);
  if (!arrived(player,point) || performance.now()-lastDetection>120)
    throw new RouteError('지정 위치를 벗어났습니다.');
}

async function installSkills(indices,key) {
  const route = indices.map(i=>points[i]);
  if (editing>=0 || route.some(p=>!p)) throw Error('설치할 위치를 먼저 지정하세요.');
  return execute(async controls=>{
    const previous = goal;
    const label = indices.length===3 ? '야누스' : '파운틴';
    let sent = 0;
    try {
      for (const point of route) {
        $('#castStatus').textContent = label+' '+(sent+1)+' / '+route.length+' · 이동 중';
        await visitPoint(controls,point);
        statusText(label+' · '+(key===0x4e?'PgDn':'End'));
        await controls.hold(key,false,90);
        sent++;
        await controls.hold(0,false,750);
        if (sent===route.length) readTimers();
      }
      return label+' '+sent+'곳 키 입력 완료';
    } finally {
      $('#castStatus').textContent = label+' · 키 입력 '+sent+' / '+route.length;
      goal = previous;
      $('#progress').textContent = '';
    }
  });
}

$('#laps').oninput = ()=>{
  updateSkills();
  if ($('#laps').validity.valid && $('#laps').value) saveLocations();
};
$('#clearRoutes').onclick = ()=>{
  points.fill(null,4);
  lastRoute = null;
  saveLocations();
  if (editing>=4) editing = -1;
  $('#routeStatus').textContent = '이동 위치를 지웠습니다.';
  refreshSlots();
};

function chooseRoute(routes) {
  const candidates = routes.filter(p=>!lastRoute || !arrived(p,lastRoute));
  const weight = p=>1/(1+(visits.get(p) || 0));
  let draw = Math.random()*candidates.reduce((sum,p)=>sum+weight(p),0);
  for (const point of candidates) {
    draw -= weight(point);
    if (draw<0) return point;
  }
  return candidates.at(-1);
}

async function randomAttack(laps=false) {
  const routes = points.slice(4).filter(Boolean);
  const total = laps===false ? 1 : laps===true ? Infinity : routes.length*laps;
  if (typeof laps!=='boolean' && (!Number.isSafeInteger(laps) || laps<1 || !Number.isSafeInteger(total)))
    throw Error('바퀴 수는 1 이상의 정수로 입력하세요.');
  if (editing>=0 || !routes.length || (total>1 && routes.length<2))
    throw Error('반복 이동은 2곳 이상 지정하세요.');
  return execute(async controls=>{
    const previous = goal;
    const status = $('#routeStatus');
    let target;
    let completed = 0;
    const failed = new Set();
    let retries = 0;
    let failures = 0;
    const totalText = Number.isFinite(total) ? ' / '+total : '';
    try {
      do {
        target = chooseRoute(routes.filter(point=>!failed.has(point)));
        if (!target && failed.size) {
          if (retries>=1) throw new RouteError('모든 후보 지점에 두 차례 도착하지 못했습니다.');
          retries++;
          failed.clear();
          target = chooseRoute(routes);
        }
        if (!target) return '직전 위치 외에 다른 이동 위치를 지정하세요.';
        const progress = Number.isFinite(total) ? (completed+1)+' / '+total+'회' : (completed+1)+'회';
        const name = progress+' · '+slots[points.indexOf(target)];
        status.textContent = name+' · 이동 중';
        try {
          await visitPoint(controls,target);
        } catch (error) {
          if (!(error instanceof RouteError)) throw error;
          controls.check();
          failures++;
          failed.add(target);
          status.textContent = name+' · 이동 실패, 경로 재선택';
          await controls.hold(0,0,350);
          continue;
        }
        failed.clear();
        retries = 0;
        lastRoute = target;
        saveLocations();
        visits.set(target,(visits.get(target) || 0)+1);
        const end = performance.now()+5000;
        while (performance.now()<end) {
          controls.check();
          if (!arrived(player,target)) throw Error('공격 위치를 벗어나 정지했습니다.');
          const left = end-performance.now();
          if (left<=0) break;
          status.textContent = name+' · Ctrl 공격 '+Math.ceil(left/1000)+'초';
          await controls.hold(0,0x01,Math.min(80,left));
          await controls.hold(0,0,Math.max(0,Math.min(120,end-performance.now())));
        }
        completed++;
      } while (completed<total);
      return '랜덤 이동 및 공격 완료';
    } finally {
      if (goal===target) goal = previous;
      status.textContent = '공격 완료 '+completed+totalText+'회 · 이동 실패 '+failures+'회'+(lastRoute?' · 직전 위치 '+coords(lastRoute):'');
      $('#progress').textContent = '';
    }
  });
}
runnerTools.randomAttack = randomAttack;
$('#patrol').onclick = ()=>randomAttack($('#laps').valueAsNumber).catch(report);
$('#once').onclick = ()=>randomAttack().catch(report);
runnerTools.installJanus = ()=>installSkills([0,1,2],0x4e);
runnerTools.installFountain = ()=>installSkills([3],0x4d);
$('#janus').onclick = ()=>runnerTools.installJanus().catch(report);
$('#fountain').onclick = ()=>runnerTools.installFountain().catch(report);
restoreLocations();
refreshSlots();
update();
