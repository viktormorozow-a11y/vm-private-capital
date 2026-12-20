const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const choices=['dark','light','aurora','ice','emerald'];
const labels=['Classic Dark','Classic Light','Aurora','Ice Blue','Emerald'];
const controller=html.match(/<script id="vmFiveThemeScript">([\s\S]*?)<\/script>/)[1];
const stylesheet=html.match(/<style id="vmFiveThemeStyles">([\s\S]*?)<\/style>/)[1];
function fixture({base='dark',saved,denied=false,missing=false,mobile=false}={}){
  const ids=['vmThemeSelect','vmMobileThemeSelect','themeToggleBtn','mobileThemeBtn'];
  const nodes=Object.fromEntries(ids.map((id,i)=>[id,{
    hidden:i<2,value:'',handlers:{},
    addEventListener(type,fn){this.handlers[type]=fn},
    choose(value){this.value=value;this.handlers.change?.()}
  }]));
  if(missing)delete nodes.vmMobileThemeSelect;
  const root={dataset:{theme:base}};
  const writes=[],reads=[],chartCalls=[];
  const storage={
    getItem(key){reads.push(key);if(denied)throw Error('disabled');return saved},
    setItem(key,value){if(denied)throw Error('disabled');writes.push([key,value])}
  };
  const ctx=vm.createContext({
    document:{documentElement:root,getElementById:id=>nodes[id]||null},
    localStorage:storage,requestAnimationFrame:fn=>fn(),
    rerenderVisibleCharts:()=>chartCalls.push('desktop'),
    mobilePhoneMode:mobile,renderMobileApp:()=>chartCalls.push('mobile'),
    updateThemeToggle:()=>{},
    persistState(){throw Error('financial save is forbidden')},
    scheduleCloudSave(){throw Error('cloud save is forbidden')},
    state:Object.freeze({settings:Object.freeze({theme:base})})
  });
  vm.runInContext(controller,ctx);
  return{root,nodes,writes,reads,chartCalls};
}
function assertTheme(f,theme){
  assert.equal(f.root.dataset.theme,theme==='light'?'light':'dark');
  assert.equal(f.root.dataset.vmGlass,['light','dark'].includes(theme)?undefined:theme);
  assert.equal(f.nodes.vmThemeSelect.value,theme);
  assert.equal(f.nodes.vmMobileThemeSelect.value,theme);
}
for(const base of ['dark','light'])test('preserves legacy '+base,()=>{
  const f=fixture({base});
  assertTheme(f,base);assert.deepEqual(f.writes,[]);assert.deepEqual(f.chartCalls,[]);
  for(const id of ['vmThemeSelect','vmMobileThemeSelect'])assert.equal(f.nodes[id].hidden,false);
  for(const id of ['themeToggleBtn','mobileThemeBtn'])assert.equal(f.nodes[id].hidden,true);
});
for(const from of choices)for(const to of choices)test(from+' → '+to+' via either selector',()=>{
  for(const id of ['vmThemeSelect','vmMobileThemeSelect']){
    const f=fixture({saved:from,mobile:id==='vmMobileThemeSelect'});
    assertTheme(f,from);assert.deepEqual(f.writes,[]);
    const prior=f.chartCalls.length;
    f.nodes[id].choose(to);assertTheme(f,to);
    assert.deepEqual(f.writes,[['vm_wealth_appearance_v1',to]]);
    const calls=f.chartCalls.slice(prior);
    assert.deepEqual(calls,(from==='light')!==(to==='light')?(id==='vmMobileThemeSelect'?['desktop','mobile']:['desktop']):[]);
    assertTheme(fixture({saved:to}),to);
  }
});
test('invalid saved preference falls back to original light or dark',()=>{
  for(const base of ['dark','light'])assertTheme(fixture({base,saved:'unknown'}),base);
});
test('unknown user input is rejected without changing either selector',()=>{
  const f=fixture({saved:'ice'});f.nodes.vmThemeSelect.choose('invalid');assertTheme(f,'ice');assert.deepEqual(f.writes,[]);
});
test('storage access denied does not break selecting a theme',()=>{
  const f=fixture({base:'light',denied:true});assertTheme(f,'light');
  f.nodes.vmMobileThemeSelect.choose('emerald');assertTheme(f,'emerald');assert.deepEqual(f.writes,[]);
});
test('incomplete markup retains old controls and no preference writes',()=>{
  const f=fixture({missing:true});assert.equal(f.nodes.themeToggleBtn.hidden,false);assert.equal(f.nodes.mobileThemeBtn.hidden,false);
  assert.equal(f.nodes.vmThemeSelect.hidden,true);assert.deepEqual(f.writes,[]);
});
test('both native selectors offer precisely the same five named options',()=>{
  for(const id of ['vmThemeSelect','vmMobileThemeSelect']){
    const match=html.match(new RegExp('<select id="'+id+'"[^>]*>(.*?)</select>'));
    assert.ok(match);assert.match(match[0],/aria-label="Тема оформления"/);
    const options=[...match[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)];
    assert.deepEqual(options.map(x=>x[1]),choices);
    assert.deepEqual(options.map(x=>x[2]),labels);
  }
});
test('glass palettes are all explicitly scoped to the dark base only',()=>{
  for(const theme of ['aurora','ice','emerald'])assert.ok(stylesheet.includes('[data-vm-glass="'+theme+'"]'));
  const allRules=stylesheet.split('}').filter(x=>x.includes('[data-vm-glass='));
  for(const rule of allRules)assert.match(rule,/html\[data-theme="dark"\]/);
});
test('controller cannot write to financial account state or cloud save',()=>{
  assert.doesNotMatch(controller,/\b(?:persistState|scheduleCloudSave|applyTheme|supabaseClient|state\.settings)\s*[(.]/);
  assert.match(controller,/localStorage\.setItem\(storageKey,theme\)/);
});
test('all inline application scripts are syntactically valid',()=>{
  // The original HTML includes a generated printable HTML template; inline
  // scripts are extracted as they would be parsed in the actual document.
  for(const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g))if(match[1].trim())new vm.Script(match[1]);
});
test('removing the four additions recovers the exact original HTML blob',()=>{
  const original=html
    .replace(/<style id="vmFiveThemeStyles">[\s\S]*?<\/style>\n/,'')
    .replace(/<script id="vmFiveThemeScript">[\s\S]*?<\/script>\n/,'')
    .replace(/<select id="vmThemeSelect"[^>]*>[\s\S]*?<\/select>/,'')
    .replace(/<select id="vmMobileThemeSelect"[^>]*>[\s\S]*?<\/select>/,'');
  const bytes=Buffer.from(original,'utf8');
  const hash=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(hash,'33d99efd0ee0cda161e26c8da3c5056ee1a586c1');
});
