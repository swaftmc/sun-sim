// Assembly Exchange local desk. State lives in localStorage.
function exchangeEngine({countries, resources, cards}) {
  const codes=Object.keys(countries), kinds=Object.keys(resources);
  const makeRound=(id,opened=null)=>({id,opened,ended:null,trades:[]});
  const initial=()=>({rounds:[makeRound(1)]});
  function apply(state,event) {
    const r=state.rounds.at(-1);
    switch(event.type) {
      case 'trade': r.trades.push({id:event.id,time:event.time,moves:event.moves});break;
      case 'undo': {const t=r.trades.find(x=>x.id===event.id);if(t)t.voided=event.time;break;}
      case 'end':r.ended=event.time;break;
      case 'resume':r.ended=null;break;
      case 'new':state.rounds.push(makeRound(r.id+1,event.time));break;
    }
    return state;
  }
  function inventory(round) {
    const quantities={},lots={};
    for(const c of codes)quantities[c]=Object.fromEntries(kinds.map(k=>[k,countries[c].facts[k].units]));
    for(const [id,[c,,n]] of Object.entries(cards))lots[id]={[c]:n};
    for(const t of round.trades)if(!t.voided)for(const m of t.moves) {
      const k=cards[m.id][1];lots[m.id][m.from]-=m.n;lots[m.id][m.to]=(lots[m.id][m.to]||0)+m.n;
      quantities[m.from][k]-=m.n;quantities[m.to][k]+=m.n;
    }
    return {quantities,lots};
  }
  function check(offers,inv) {
    if(!Array.isArray(offers)||offers.length!==2)throw Error('Choose two delegations.');
    for(let i=0;i<offers.length;i++) {
      const o=offers[i];
      if(!o||!Object.hasOwn(countries,o.c))throw Error('Choose a country or delegate from the roster.');
      if(i===1&&o.k===null&&o.n===0)continue;
      if(!Object.hasOwn(resources,o.k)||!Number.isSafeInteger(o.n)||o.n<=0)throw Error('Choose a resource and a positive whole number of units.');
      if(o.n>inv.quantities[o.c][o.k])throw Error(countries[o.c].short+' holds only '+inv.quantities[o.c][o.k]+' '+resources[o.k].label+'.');
    }
    if(offers[0].c===offers[1].c)throw Error('Choose two different countries.');
    return offers;
  }
  function movesFor(offers,inv) {
    check(offers,inv);
    const moves=[];
    for(const [index,o] of offers.entries()) {
      if(!o.k)continue;
      let left=o.n;
      const ids=Object.keys(cards).filter(id=>cards[id][1]===o.k&&inv.lots[id][o.c]>0)
        .sort((a,b)=>Number(cards[a][0]===o.c)-Number(cards[b][0]===o.c));
      for(const id of ids) {
        const n=Math.min(left,inv.lots[id][o.c]);moves.push({id,n,from:o.c,to:offers[1-index].c});
        left-=n;if(!left)break;
      }
      if(left)throw Error('The balance changed. Review the trade and try again.');
    }
    return moves;
  }
  function decide(state,command,time) {
    const r=state.rounds.at(-1);
    if(!command||r.id!==command.round)throw Error('The round changed. Review the current round.');
    const type=command.type;
    if((type==='new'||type==='resume')&&!r.ended)throw Error('This round is still open.');
    if(['trade','undo','end'].includes(type)&&r.ended)throw Error('This round has ended.');
    if(type==='trade')return {type,time,id:(r.trades.at(-1)?.id||0)+1,moves:movesFor(command.offers,inventory(r))};
    if(type==='undo') {
      const last=r.trades.filter(t=>!t.voided).at(-1);
      if(!last||last.id!==command.id)throw Error('Check the latest trade before undoing it.');
      return {type,time,id:last.id};
    }
    if(['new','end','resume'].includes(type))return {type,time};
    throw Error('Unknown desk action.');
  }
  return {initial,apply,inventory,check,movesFor,decide};
}

const $=id=>document.getElementById(id);
const {countries,resources,sources,cards}=JSON.parse($('data').textContent);
const codes=Object.keys(countries), kinds=Object.keys(resources);
const alpha=[...codes].sort((a,b)=>countries[a].short.localeCompare(countries[b].short));
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const full=c=>countries[c].short+' · '+countries[c].player;
const short=c=>countries[c].short, label=k=>resources[k].label;
const opening=(c,k)=>countries[c].facts[k].units;
const num=n=>n.toLocaleString('en-US',{maximumFractionDigits:3});
const clean=s=>String(s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[.,]/g,'').replace(/\s+/g,' ');
const who=new Map(),what=new Map();
for(const c of codes)for(const key of [c,'TO-'+c,short(c),countries[c].name,countries[c].player,full(c)])who.set(clean(key),c);
for(const [alias,c] of Object.entries({us:'USA',america:'USA','united states of america':'USA',uk:'GBR',britain:'GBR',drc:'COD','dr congo':'COD','turkiye':'TUR',fsm:'FSM'}))who.set(alias,c);
const aliases={E:['power','electricity'],T:['tech'],D:['military','defense','defence'],W:['workers','worker','labor','labour','workforce'],F:['food'],L:['land','farmland'],C:['credit','credits','cash','trade credit'],G:['goods','manufactured','factory goods','mfg','manufacturing']};
for(const k of kinds)for(const word of [k,label(k),...aliases[k]])what.set(clean(word),k);

const game=exchangeEngine({countries,resources,cards});
const {inventory,check}=game;
const STORE='assembly-exchange-state-v2';
function loadState(){
  try{const s=JSON.parse(localStorage.getItem(STORE)||'null');if(s&&Array.isArray(s.rounds)&&s.rounds.length&&Array.isArray(s.rounds.at(-1).trades))return s;}catch{}
  return game.initial();
}
let state=loadState(), ready=true, busy=false, mode='guided', page='trade';
let ledger=inventory(state.rounds.at(-1)), activeSerial='';
const active=()=>state.rounds.at(-1);
const getRound=id=>state.rounds.find(r=>r.id===Number(id))||active();
const save=()=>{try{localStorage.setItem(STORE,JSON.stringify(state));}catch{}};
const countryOptions=(select,blank)=>select.replaceChildren(...(blank?[new Option(blank,'')]:[]),...alpha.map(c=>new Option(full(c),c)));
const kindOptions=(select,blank)=>select.replaceChildren(...(blank?[new Option(blank,'')]:[]),...kinds.map(k=>new Option(label(k),k)));
function note(text,error=false){$('note').textContent=text;$('note').hidden=!text;$('note').classList.toggle('err',error);}
function net(inv,c,k){return inv.quantities[c][k]-opening(c,k);}
function progress(inv,c){return countries[c].needs.map(([k,want])=>({k,want,have:net(inv,c,k),done:net(inv,c,k)>=want}));}
function score(inv,c){return progress(inv,c).filter(g=>g.done).length;}

function identify(value){
  const raw=String(value||'').trim();
  if(raw.startsWith('https://')||raw.startsWith('http://')){
    try {
      const u=new URL(raw);
      const card=u.searchParams.get('card');
      if(card)return who.get(clean(card));
    } catch {}
    return;
  }
  return who.get(clean(raw));
}
function readCountry(value){const c=identify(value);if(!c)throw Error('Choose a country or delegate from the roster.');return c;}
function amount(s){const n=Number(s);if(!/^\d+$/.test(String(s).trim())||!Number.isSafeInteger(n)||n<1)throw Error('Enter a positive whole number of units.');return n;}
function resource(s){const k=what.get(clean(s));if(!k)throw Error('Use energy, tech, military, manpower, food, land, goods or credits.');return k;}
function offer(s){
  const m=s.match(/^(.+?)\s+(?:(?:gives|sends|offers|trades)\s+)?(\d+)\s+(.+)$/i);
  if(!m)throw Error('Use a name, amount and resource, like “Meet 2 goods”.');
  return {c:readCountry(m[1]),n:amount(m[2]),k:resource(m[3])};
}
function typedDeal(s){
  s=s.trim();
  if(!s)throw Error('Type a deal, or choose Use lists.');
  const toParts=s.split(/\s+to\s+/i);
  if(toParts.length===2){
    const a=offer(toParts[0]);const right=toParts[1].split(/\s+for\s+/i);
    if(right.length>2)throw Error('Enter one resource from each side.');
    const b=readCountry(right[0]);
    return [a,right[1]?offer(right[0]+' '+right[1]):{c:b,k:null,n:0}];
  }
  const pair=s.split(/\s+(?:for|in exchange for)\s+/i);
  if(pair.length!==2)throw Error('Use “for” for a swap, or “to” for a gift.');
  const from=pair[1].match(/^(.+?)\s+from\s+(.+)$/i);
  return [offer(pair[0]),offer(from?from[2]+' '+from[1]:pair[1])];
}
function guidedDeal(){
  const a={c:readCountry($('c0').value),k:resource($('k0').value),n:amount($('n0').value)};
  const b={c:readCountry($('c1').value),k:$('k1').value||null,n:$('k1').value?amount($('n1').value):0};
  return [a,b];
}
function summarize(moves){
  const totals=new Map();
  for(const m of moves){
    const k=cards[m.id][1],key=[m.from,m.to,k].join('.');
    if(!totals.has(key))totals.set(key,{from:m.from,to:m.to,k,n:0});totals.get(key).n+=m.n;
  }
  return [...totals.values()];
}
const unitText=(k,n)=>k==='C'?n+(n===1?' credit':' credits'):n+(n===1?' unit of ':' units of ')+label(k).toLowerCase();
const describe=legs=>legs.map(x=>short(x.from)+' → '+short(x.to)+' · '+unitText(x.k,x.n)).join('   /   ');
const sentenceOf=offers=>offers.filter(o=>o.k).map(o=>short(o.c)+' gives '+unitText(o.k,o.n)).join(' · ');
function currentOffer(){return check(mode==='quick'?typedDeal($('sentence').value):guidedDeal(),ledger);}

function preview(){
  const box=$('preview');box.hidden=true;box.classList.remove('err');$('record').disabled=true;
  for(let i=0;i<2;i++){
    const c=identify($('c'+i).value),k=$('k'+i).value;
    $('stock'+i).textContent=c&&k?'Available · '+ledger.quantities[c][k]+' '+label(k):'';
  }
  if(active().ended)return;
  try{
    const [a,b]=currentOffer();
    box.textContent=b.k?sentenceOf([a,b]):short(a.c)+' gives '+unitText(a.k,a.n)+' to '+short(b.c);
    box.hidden=false;$('record').disabled=!ready||busy;
  }catch(err){
    if(/holds only|different countries|positive whole/.test(err.message)){box.textContent=err.message;box.hidden=false;box.classList.add('err');}
  }
}
function setMode(m,focus=true){
  mode=m;$('quick').hidden=m!=='quick';$('guided').hidden=m!=='guided';
  $('quickTab').hidden=m==='quick'||!!active().ended;$('guidedTab').hidden=m==='guided'||!!active().ended;
  $('quickTab').setAttribute('aria-pressed',String(m==='quick'));$('guidedTab').setAttribute('aria-pressed',String(m==='guided'));
  $('entryHint').textContent=m==='quick'?'Press Enter to record the deal.':'For a gift, choose “Nothing” on the partner’s side.';
  if(focus)$(m==='quick'?'sentence':'c0').focus();preview();
}
function selectPage(p){
  page=p;for(const k of ['trade','needs','results','history'])$(k).hidden=k!==p;
  for(const b of document.querySelectorAll('[data-page]')){if(b.dataset.page===p)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
}
for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>selectPage(b.dataset.page);
$('quickTab').onclick=()=>setMode('quick');$('guidedTab').onclick=()=>setMode('guided');
for(const c of alpha){const o=el('option');o.value=full(c);$('roster').append(o);}
for(let i=0;i<2;i++){
  const leg=el('div');leg.className='leg';
  leg.innerHTML='<div class="legstep">Card 0'+(i+1)+'</div><h3>'+(i?'Partner gives back':'Sender gives')+'</h3><div class="field"><label for="c'+i+'">Country or delegate</label><input id="c'+i+'" list="roster" placeholder="Choose a country" autocomplete="off"></div><div class="legbottom"><div><label for="k'+i+'">Resource</label><select id="k'+i+'"></select></div><div><label for="n'+i+'">Units</label><input id="n'+i+'" min="1" step="1" value="1" type="number" inputmode="numeric"></div></div><small class="stock" id="stock'+i+'"></small>';
  $('legs').append(leg);
  const sel=$('k'+i);sel.replaceChildren(...(i?[new Option('Nothing · gift','')]:[]),...['C',...kinds.filter(k=>k!=='C')].map(k=>new Option(label(k),k)));
  $('k'+i).value=i?'G':'C';
  const input=$('c'+i);
  input.onchange=()=>{const c=identify(input.value);if(c){input.value=full(c);if(!i)chooseWallet(c);}};
  input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const c=identify(input.value);if(c){input.value=full(c);if(!i)chooseWallet(c);$(i?'n0':'c1').focus();preview();}}};
}
$('dealForm').oninput=()=>{note('');$('n1').disabled=!$('k1').value;preview();};
$('dealForm').onchange=()=>{$('n1').disabled=!$('k1').value;preview();};
function exportFile(blob,name){const u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
function csv(rows,name){const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';exportFile(new Blob(['\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),name);}
function tbody(id,rows){$(id).replaceChildren(...rows.map(values=>{const tr=el('tr');values.forEach(v=>{const cell=el('td');if(v instanceof Node)cell.append(v);else{cell.textContent=v;if(typeof v==='number'||/^[+-]?\d+$/.test(v))cell.className='num';}tr.append(cell);});return tr;}));}
function asDate(t){return new Date(t).toLocaleString();}

function renderWallet(){
  const c=$('walletChoice').value,r=countries[c];if(!r)return;
  $('cardCode').textContent='AX / '+c;$('cardName').textContent=short(c);$('cardDelegate').textContent=r.player;
  $('cardMoney').textContent=ledger.quantities[c].C;$('cardQr').src=(window.badges&&window.badges[c])||'';$('cardProject').textContent=r.project;
  const goals=progress(ledger,c).map(g=>{const row=el('div');row.className='miniGoal';row.append(el('span',label(g.k)),el('span',g.done?'Need met':(g.want-g.have)+' more needed'));return row;});
  $('cardGoals').replaceChildren(...goals);
}
function chooseWallet(c){$('walletChoice').value=c;renderWallet();}
function renderNeeds(){
  const c=$('country').value,r=countries[c],wrap=el('div');wrap.className='goals';
  for(const g of progress(ledger,c)){const box=el('div');box.className='goal'+(g.done?' done':'');box.append(el('strong','Gain '+g.want+' '+label(g.k)),el('small',g.done?'Need met':(g.want-g.have)+' more needed'),el('small','Target '+(opening(c,g.k)+g.want)+' · Current '+ledger.quantities[c][g.k]));wrap.append(box);}
  $('goals').replaceChildren(el('h3',r.project),wrap);
  tbody('balanceRows',['C',...kinds.filter(k=>k!=='C')].map(k=>[label(k),r.facts[k].base,r.facts[k].grant,opening(c,k),ledger.quantities[c][k]]));
  tbody('factRows',kinds.filter(k=>k!=='C').map(k=>{const f=r.facts[k],res=resources[k],a=el('a',f.year+' · '+sources[f.source][0]);a.href=sources[f.source][1];a.target='_blank';a.rel='noopener';return [label(k),res.meaning+' · '+(res.unit==='US$'?'$'+num(Math.round(f.raw)):num(f.raw)+' '+res.unit),res.one,a];}));
}
function renderResults(){
  const r=getRound($('resultRound').value),inv=inventory(r);
  const order=[...alpha].sort((a,b)=>score(inv,b)-score(inv,a));
  const all=order.filter(c=>score(inv,c)===2).length,total=order.reduce((v,c)=>v+score(inv,c),0);
  $('resultTitle').textContent=r.ended?'Final results':'Live results';
  $('scoreSummary').textContent=all+' of '+codes.length+' projects complete · '+total+' of '+(codes.length*2)+' needs met.';
  $('debrief').hidden=!r.ended;
  const archived=r.id!==active().id;
  $('resume').hidden=$('newRound').hidden=archived||!r.ended;
  tbody('scores',order.map(c=>[full(c),countries[c].project,progress(inv,c).map(g=>label(g.k)+' · '+(g.done?'met':(g.want-g.have)+' more')).join(' / '),score(inv,c)+' / 2']));
}
function traceReport(round,ids,box){
  box.replaceChildren();const wanted=new Set(ids);
  if(!wanted.size){box.append(el('p','This country started with zero units of this resource.'));return;}
  const inv=inventory(round),held={};for(const id of wanted)for(const [c,n] of Object.entries(inv.lots[id]))if(n)held[c]=(held[c]||0)+n;
  box.append(el('p','Current holders · '+Object.entries(held).map(([c,n])=>short(c)+' '+n).join(', ')));
  const list=el('ul');for(const t of round.trades){if(t.voided)continue;const lines=t.moves.filter(m=>wanted.has(m.id));if(lines.length)list.append(el('li','Trade '+t.id+' · '+describe(summarize(lines))));}
  if(list.children.length)box.append(list);else box.append(el('small','No transfers for these units in this round.'));
}
function traceOld(r){
  const box=$('oldReport');box.replaceChildren();if(!activeSerial)return;
  if(Object.hasOwn(cards,activeSerial))traceReport(r,[activeSerial],box);
  else box.append(el('p','No matching resource lot in this deck.'));
}
function renderHistory(){
  const r=getRound($('historyRound').value),filter=$('filter').value;
  const list=el('ul'),all=r.trades.filter(t=>!filter||t.moves.some(m=>m.from===filter||m.to===filter));
  for(const t of [...all].reverse())list.append(el('li','Trade '+t.id+(t.voided?' · Undone':'')+' · '+describe(summarize(t.moves))+' · '+asDate(t.time)));
  $('logRows').replaceChildren(all.length?list:el('p','No trades recorded for this selection.'));
  const c=$('origin').value,k=$('kind').value;
  traceReport(r,Object.keys(cards).filter(id=>cards[id][0]===c&&cards[id][1]===k),$('traceRows'));traceOld(r);
}
const lastValid=r=>r.trades.filter(t=>!t.voided).at(-1);
function roundPicker(id,force){
  const s=$(id),prior=s.value;s.replaceChildren(...[...state.rounds].reverse().map(r=>new Option('Round '+r.id+(r.ended?' · closed':' · open'),r.id)));s.value=force||!prior?active().id:prior;
}

function render(forceRound=false){
  const r=active();ledger=inventory(r);
  $('roundInfo').textContent='Round '+String(r.id).padStart(2,'0')+' · '+(r.ended?'Closed':'Trading open');
  $('roundInfo').parentElement.classList.toggle('closed',!!r.ended);
  $('finish').textContent=r.ended?'View final results':'End round';$('finish').disabled=!ready||busy;
  $('dealForm').hidden=!!r.ended;$('closedMessage').hidden=!r.ended;
  $('quickTab').hidden=!!r.ended||mode==='quick';$('guidedTab').hidden=!!r.ended||mode==='guided';
  const t=lastValid(r);$('lastArea').hidden=!t;$('undo').hidden=!!r.ended;$('undo').disabled=!ready||busy;
  if(t)$('last').textContent=describe(summarize(t.moves));
  roundPicker('resultRound',forceRound);roundPicker('historyRound',forceRound);
  renderWallet();renderNeeds();renderResults();renderHistory();preview();
  $('newRound').disabled=$('resume').disabled=!ready||busy;
}
for(const id of ['country','filter','origin'])countryOptions($(id),id==='filter'?'All countries':null);
$('walletChoice').replaceChildren(...alpha.map(c=>new Option(short(c),c)));
$('walletChoice').value=$('country').value='FSM';$('origin').value='CHN';kindOptions($('kind'));$('kind').value='G';
$('walletChoice').onchange=renderWallet;$('country').onchange=renderNeeds;
$('viewWallet').onclick=()=>{$('country').value=$('walletChoice').value;renderNeeds();selectPage('needs');};
$('resultRound').onchange=renderResults;
for(const id of ['filter','origin','kind','historyRound'])$(id).onchange=renderHistory;
$('traceOld').onclick=()=>{activeSerial=$('serial').value.trim().toUpperCase();traceOld(getRound($('historyRound').value));};
$('startCsv').onclick=()=>{
  const rows=[['Country','Delegate','Resource','Base units','Game bonus','Opening units','Real-world value','Measure','Unit','Year','Value per game unit','Source','Project','Goal gain']];
  for(const c of codes)for(const k of kinds){
    const co=countries[c],f=co.facts[k],r=resources[k];
    rows.push([co.name,co.player,r.label,f.base,f.grant,f.units,k==='C'?'':f.raw,r.meaning,r.unit,f.year||'',r.scale,k==='C'?'Classroom rule':sources[f.source][1],co.project,co.needs.find(x=>x[0]===k)?.[1]||0]);
  }
  csv(rows,'Delegation-opening-balances.csv');
};
$('scoreCsv').onclick=()=>{const r=getRound($('resultRound').value),inv=inventory(r),rows=[['Round','Status','Country','Student','Project','Resource goal','Gain needed','Current gain','Goal met','Total points']];
  for(const c of codes)for(const g of progress(inv,c))rows.push([r.id,r.ended?'Closed':'Open',countries[c].name,countries[c].player,countries[c].project,label(g.k),g.want,g.have,g.done,score(inv,c)]);
  csv(rows,'Round-'+r.id+'-results.csv');};
$('tradeCsv').onclick=()=>{const r=getRound($('historyRound').value),rows=[['Trade','UTC time','Status','From','To','Resource','Units','Origin','Earlier serial']];for(const t of r.trades)for(const m of t.moves)rows.push([t.id,t.time,t.voided?'Undone':'Recorded',short(m.from),short(m.to),label(cards[m.id][1]),m.n,short(cards[m.id][0]),m.id]);csv(rows,'Round-'+r.id+'-trades.csv');};
function send(type,extra={}){
  if(busy)return false;
  try{
    busy=true;render();
    const event=game.decide(state,{type,round:active().id,...extra},new Date().toISOString());
    game.apply(state,event);save();return true;
  }catch(e){note(e.message,true);return false;}
  finally{busy=false;render();}
}
function resetAmounts(){
  $('sentence').value='';
  for(let i=0;i<2;i++){$('c'+i).value='';$('n'+i).value=1;$('k'+i).value=i?'G':'C';}
  $('n1').disabled=false;preview();
}
$('dealForm').onsubmit=async e=>{
  e.preventDefault();if(!ready||busy||active().ended)return;
  let offers;try{offers=currentOffer();}catch(e){note(e.message,true);return;}
  if(send('trade',{offers})){
    resetAmounts();note('Trade recorded. '+describe(summarize(lastValid(active()).moves))+'.');
    $(mode==='quick'?'sentence':'c0').focus({preventScroll:true});
  }
};
$('undo').onclick=async()=>{const t=lastValid(active());if(t&&send('undo',{id:t.id}))note('Trade '+t.id+' undone. Its balances and project progress have been restored.');};
$('finish').onclick=async()=>{
  if(!active().ended&&!send('end'))return;
  note('');$('resultRound').value=active().id;renderResults();selectPage('results');
};
$('resume').onclick=async()=>{if(send('resume')){selectPage('trade');note('Round '+active().id+' is open again.');}};
$('newRound').onclick=async()=>{if(send('new')){resetAmounts();setMode('guided',false);selectPage('trade');note('Round '+active().id+' is open. Earlier rounds are available in Results and History.');}};
let stream,frame,generation=0,scanLeg=0;
function stopCamera(){
  generation++;if(frame)cancelAnimationFrame(frame);stream?.getTracks().forEach(t=>t.stop());stream=null;
  $('vid').srcObject=null;$('cameraView').hidden=true;
}
$('cam').onclose=stopCamera;$('closeCam').onclick=()=>$('cam').close();window.addEventListener('pagehide',stopCamera);
function scanPrompt(){
  $('camTitle').textContent=scanLeg?'Scan partner’s card':'Scan sender’s card';
  $('camNote').textContent=scanLeg?short(readCountry($('c0').value))+' selected. Now scan a different delegation.':'Scan the delegation that is sending the first item.';
}
function acceptScan(raw){
  const c=identify(raw);
  if(!c){$('camNote').textContent='Unrecognized card. Scan a class card or type its printed code.';return false;}
  if(scanLeg===1&&c===identify($('c0').value)){$('camNote').textContent=short(c)+' is the sender. Scan the partner’s card.';return false;}
  $('c'+scanLeg).value=full(c);$('scanInput').value='';
  if(scanLeg===0){chooseWallet(c);scanLeg=1;scanPrompt();preview();$('scanInput').focus();return false;}
  $('cam').close();preview();$('n0').focus();$('n0').select();return true;
}
$('scanForm').onsubmit=e=>{e.preventDefault();const raw=$('scanInput').value;$('scanInput').value='';acceptScan(raw);};
async function openCamera(){
  if(active().ended)return;
  setMode('guided',false);stopCamera();const gen=generation,dialog=$('cam'),v=$('vid');
  scanLeg=identify($('c0').value)&&!identify($('c1').value)?1:0;
  if(scanLeg===0){$('c0').value='';$('c1').value='';preview();}
  $('scanInput').value='';dialog.showModal();scanPrompt();$('scanInput').focus();
  $('cameraStatus').textContent='Allow the camera to scan QR codes, or scan the stripes with a USB reader.';
  try{
    const incoming=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280}}});
    if(gen!==generation||!dialog.open){incoming.getTracks().forEach(t=>t.stop());return;}
    stream=incoming;v.srcObject=stream;await v.play();if(gen!==generation||!dialog.open)return;
    if(typeof window.jsQR!=='function')throw Error('Decoder unavailable');
    $('cameraView').hidden=false;$('cameraStatus').textContent='Keep the square QR code inside the camera view.';
    const canvas=el('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});let last=0;
    function inspect(at){
      if(gen!==generation||!dialog.open)return;
      if(v.readyState>=2&&at-last>=130&&v.videoWidth>0&&v.videoHeight>0){
        last=at;canvas.width=Math.min(900,v.videoWidth);canvas.height=Math.round(canvas.width*v.videoHeight/v.videoWidth);
        ctx.drawImage(v,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
        const hit=window.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});
        if(hit&&acceptScan(hit.data))return;
      }
      frame=requestAnimationFrame(inspect);
    }
    frame=requestAnimationFrame(inspect);
  }catch{if(gen===generation&&dialog.open){stopCamera();$('cameraStatus').textContent='Camera unavailable. Use a USB reader or type the code beneath the stripes.';}}
}
$('scanPair').onclick=openCamera;
const arriving=identify(new URLSearchParams(location.search).get('card')||'');
if(arriving){$('c0').value=full(arriving);chooseWallet(arriving);note(short(arriving)+' selected as sender. Scan or choose the partner to enter a trade.');}
window.addEventListener('storage',e=>{if(e.key===STORE){state=loadState();render(true);}});
setMode('guided',false);render(true);
