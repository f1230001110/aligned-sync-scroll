const fs=require('fs'), vm=require('vm'), assert=require('node:assert/strict');
let now=1000, pending=[];
class Plugin {
 constructor(app,saved={}){this.app=app;this.saved=saved;this.commands={};}
 async loadData(){return this.saved;}
 async saveData(s){this.saved={...s};}
 addStatusBarItem(){return this.statusBar={setText:x=>this.status=x,style:{}};}
 registerDomEvent(el,ev,fn){this.domEvents=this.domEvents||{};this.domEvents[ev]=fn;}
 addCommand(c){this.commands[c.id]=c;}
 addSettingTab(){} registerEvent(){}
}
class MarkdownView {} class PluginSettingTab {} class NoOp {}
const mod={exports:{}};
vm.runInNewContext(fs.readFileSync('main.js','utf8'),{module:mod,exports:mod.exports,require:id=>{assert.equal(id,'obsidian');return {Plugin,MarkdownView,PluginSettingTab,Notice:NoOp,Setting:NoOp}},Date:{now:()=>now},getComputedStyle:()=>({paddingTop:'0'})});
const Sync=mod.exports.default;
function flush(){let count=0;while(pending.length){if(++count>50)throw Error('scroll feedback did not stop');const fn=pending.shift();fn();}return count;}
class Scroller {
 constructor(h,v){this.scrollHeight=h;this.clientHeight=v;this._top=0;this.events=new Set();this.queued=false;}
 get scrollTop(){return this._top}
 set scrollTop(y){const t=Math.max(0,Math.min(y,this.scrollHeight-this.clientHeight));if(t===this._top)return;this._top=t;if(!this.queued){this.queued=true;pending.push(()=>{this.queued=false;for(const fn of this.events)fn()});}}
 addEventListener(n,cb){assert.equal(n,'scroll');this.events.add(cb);}
 removeEventListener(n,cb){this.events.delete(cb);}
 scroll(y){this._top=y;for(const fn of this.events)fn();}
 getBoundingClientRect(){return {top:0};}
}
function view(mode,count,px,name){
 const a=new MarkdownView(),sc=new Scroller(count*px,400);
 a.mode=mode;a.getMode=()=>a.mode;a.file={path:name};
 a.scroll=sc;a.cursor=0;
 a.editor={lineCount:()=>count,getCursor:()=>({line:a.cursor}),posToOffset:({line})=>line,cm:{lineBlockAt:offset=>({top:offset*px}),scrollDOM:sc,contentDOM:{}}};
 a.containerEl={querySelector:s=>s==='.markdown-preview-view'?sc:null,querySelectorAll:()=>Array.from({length:count},(_,line)=>({dataset:{line:String(line)},getBoundingClientRect:()=>({top:line*px-sc.scrollTop,bottom:line*px-sc.scrollTop+px})}))};
 return a;
}
function setup(modeA='source',modeB='source',saved={}){
 const A=view(modeA,300,20,'A.md'), B=view(modeB,150,20,'B.md'), listeners={};
 const C=view('source',100,20,'C.md');const workspace={active:A,views:[A,B],iterateAllLeaves:fn=>workspace.views.forEach(v=>fn({view:v})),on:(n,fn)=>{listeners[n]=fn;return fn},onLayoutReady:fn=>{fn();},getActiveViewOfType:()=>workspace.active};
 return {A,B,C,workspace,plugin:new Sync({workspace},saved),listeners};
}
let passes=0, fails=0;
async function check(label,fn){
 pending=[];now=1000;
 try{await fn();flush();console.log('PASS | '+label);passes++}catch(e){console.log('FAIL | '+label+' | '+e.message);fails++}
}
(async()=>{
 for(const [a,b] of [['source','source'],['preview','preview'],['source','preview']]){
  await check(a+'/'+b+' 模擬雙向比例含回聲',async()=>{const{A,B,plugin:p}=setup(a,b);await p.onload();p.commands['toggle-sync-scroll'].callback();A.scroll.scroll(2800);assert.equal(B.scroll.scrollTop,1300);flush();B.scroll.scroll(650);flush();assert.equal(A.scroll.scrollTop,1400);});
 }
 await check('開關、重複 layout 事件及監聽清理',async()=>{const{A,B,plugin:p,listeners}=setup();await p.onload();p.toggleSyncScroll();A.scroll.scroll(2800);flush();p.toggleSyncScroll();A.scroll.scroll(1000);assert.equal(B.scroll.scrollTop,1300);p.toggleSyncScroll();listeners['layout-change']();listeners['active-leaf-change']();assert.equal(A.scroll.events.size,1);A.scroll.scroll(1400);flush();assert.equal(B.scroll.scrollTop,650);p.onunload();assert.equal(A.scroll.events.size,0);assert.equal(B.scroll.events.size,0);});
 await check('起始行 A=100 B=50（0-based 模擬像素）',async()=>{const{A,B,workspace,plugin:p}=setup('source','preview');await p.onload();A.cursor=100;workspace.active=A;assert.equal(p.commands['set-start-line-a'].checkCallback(true),true);p.commands['set-start-line-a'].checkCallback(false);B.scroll.scroll(1000);workspace.active=B;assert.equal(p.commands['set-start-line-b'].checkCallback(true),true);p.commands['set-start-line-b'].checkCallback(false);assert.equal(p.settings.startLineA,100);assert.equal(p.settings.startLineB,50);B.scroll.scroll(0);p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1000);B.scroll.scroll(1000);flush();assert.equal(A.scroll.scrollTop,2000);});
 await check('R1 快速連續捲動三段及雙向回聲',async()=>{const{A,B,plugin:p}=setup();await p.onload();p.toggleSyncScroll();A.scroll.scroll(1400);assert.equal(B.scroll.scrollTop,650);A.scroll.scroll(2800);assert.equal(B.scroll.scrollTop,1300);A.scroll.scroll(4200);assert.equal(B.scroll.scrollTop,1950);flush();assert.equal(A.scroll.scrollTop,4200);B.scroll.scroll(1300);flush();assert.equal(A.scroll.scrollTop,2800);console.log('OBSERVED | A=2800 B=1300 after reverse');});
 await check('R2 保存開啟狀態重載（layoutReady）',async()=>{const{A,B,plugin:p}=setup('source','source',{enabled:true});await p.onload();console.log('OBSERVED | '+p.status+'; listeners='+A.scroll.events.size);assert.equal(A.scroll.events.size,1);A.scroll.scroll(2800);flush();assert.equal(B.scroll.scrollTop,1300);});
 await check('R3 靠近末尾的錨點，頂端及底端雙向',async()=>{const{A,B,plugin:p}=setup();await p.onload();p.settings.startLineA=299;p.settings.startLineB=50;p.toggleSyncScroll();A.scroll.scroll(5600);flush();assert.equal(B.scroll.scrollTop,2600);A.scroll.scroll(0);flush();assert.equal(B.scroll.scrollTop,0);B.scroll.scroll(2600);flush();assert.equal(A.scroll.scrollTop,5600);console.log('OBSERVED | 5600/2600 bottom');});
 await check('R4 模擬閱讀無 editor，恢復後仍可正確同步',async()=>{const{A,B,plugin:p}=setup('preview','source');await p.onload();p.settings.startLineA=100;p.settings.startLineB=50;p.toggleSyncScroll();const ed=A.editor;A.editor=undefined;A.scroll.scroll(2000);flush();A.editor=ed;A.scroll.scroll(2100);flush();assert.equal(B.scroll.scrollTop,1000+100/3600*1600);});
 await check('R4 額外同步函式拋錯一次後可重試',async()=>{const{A,B,plugin:p}=setup();await p.onload();p.toggleSyncScroll();const orig=p.syncScroll;p.syncScroll=()=>{throw Error('injected')};A.scroll.scroll(1400);flush();p.syncScroll=orig;A.scroll.scroll(2800);flush();assert.equal(B.scroll.scrollTop,1300);});
 await check('E1 閱讀模式存在精確 data-line 但 editor 缺失，錨點仍應對齊',async()=>{const{A,B,plugin:p}=setup('preview','source');await p.onload();p.settings.startLineA=100;p.settings.startLineB=50;p.toggleSyncScroll();A.editor=undefined;A.scroll.scroll(2000);flush();console.log('OBSERVED | A anchor=2000 B='+B.scroll.scrollTop+' expected=1000; estimated source anchor='+p.getLineTop(A,A.scroll,100));assert.equal(B.scroll.scrollTop,1000);});
 await check('E2 接近不可置頂的末端錨點，鄰近 1px 不應造成大幅跳動',async()=>{const{A,B,plugin:p}=setup();await p.onload();p.settings.startLineA=299;p.settings.startLineB=50;p.toggleSyncScroll();A.scroll.scroll(5599);flush();const b1=B.scroll.scrollTop;A.scroll.scroll(5600);flush();const b2=B.scroll.scrollTop;console.log('OBSERVED | A 5599→5600, B '+b1+'→'+b2+'; delta='+Math.abs(b2-b1));assert.ok(Math.abs(b2-b1)<20);});
 await check('E3 可置頂的末端錨點不應被尾端混合扭曲',async()=>{const{A,B,plugin:p}=setup();await p.onload();p.settings.startLineA=270;p.settings.startLineB=50;p.toggleSyncScroll();A.scroll.scroll(5400);flush();console.log('OBSERVED | A anchor=5400 B='+B.scroll.scrollTop+' expected=1000');assert.equal(B.scroll.scrollTop,1000);});
 await check('F1 區塊間留白取下方第一個區塊（茶特 DEV-001）',async()=>{const{A,plugin:p}=setup('preview','source');await p.onload();A.containerEl.querySelectorAll=()=>[30,31].map(line=>({dataset:{line:String(line)},getBoundingClientRect:()=>line===30?{top:-40,bottom:-5}:{top:15,bottom:35}}));assert.equal(p.getFirstVisibleLine(A),31);});
 await check('F2 第0行仍可見時不誤選後面行（茶特 DEV-001）',async()=>{const{A,plugin:p}=setup('preview','source');await p.onload();A.containerEl.querySelectorAll=()=>[0,4].map(line=>({dataset:{line:String(line)},getBoundingClientRect:()=>line===0?{top:-10,bottom:30}:{top:30,bottom:50}}));assert.equal(p.getFirstVisibleLine(A),0);});
 await check('G1 閱讀模式 sections 絕對行號（真機 data-line 只有相對行號）',async()=>{const{A,plugin:p}=setup('preview','source');await p.onload();A.previewMode={renderer:{topSpace:32,sections:[{start:{line:0},lines:2,height:44},{start:{line:2},lines:2,height:88},{start:{line:4},lines:3,height:93}]}};A.scroll.scrollTop=32+44+44;assert.equal(p.getFirstVisibleLine(A),3);assert.equal(Math.round(p.getLineTop(A,A.scroll,4)),32+44+88);});
 await check('H1 狀態列可點擊切換',async()=>{const{A,B,plugin:p}=setup();await p.onload();assert.equal(typeof p.domEvents.click,'function');p.domEvents.click();assert.equal(p.settings.enabled,true);A.scroll.scroll(2800);flush();assert.equal(B.scroll.scrollTop,1300);p.domEvents.click();assert.equal(p.settings.enabled,false);});
 await check('H2 三分頁依檔名配對不配錯',async()=>{const{A,B,C,workspace,plugin:p}=setup();await p.onload();workspace.views=[C,A,B];p.settings.filePathA='A.md';p.settings.filePathB='B.md';p.toggleSyncScroll();A.scroll.scroll(2800);flush();assert.equal(B.scroll.scrollTop,1300);assert.equal(C.scroll.scrollTop,0);});
 await check('I1 隱藏分頁不搶配對（使用者真機回報）',async()=>{const{A,B,C,workspace,plugin:p}=setup();await p.onload();C.containerEl.getBoundingClientRect=()=>({width:0,height:0});A.containerEl.getBoundingClientRect=()=>({width:600,height:800});B.containerEl.getBoundingClientRect=()=>({width:600,height:800});workspace.views=[A,C,B];p.toggleSyncScroll();A.scroll.scroll(2800);flush();assert.equal(B.scroll.scrollTop,1300);assert.equal(C.scroll.scrollTop,0);});
 await check('J1 標題對齊依順序',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[0,'一'],[100,'二'],[200,'三']]):H([[0,'甲'],[50,'乙'],[100,'丙']])})};p.settings.mode='heading-order';p.toggleSyncScroll();A.scroll.scroll(3000);flush();assert.equal(B.scroll.scrollTop,1500);});
 await check('J2 標題對齊依文字（自動退回順序）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[0,'一'],[100,'二'],[200,'三']]):H([[0,'甲'],[50,'二'],[100,'丙']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1000);p.settings.mode='heading-auto';A.scroll.scroll(3000);flush();assert.equal(B.scroll.scrollTop,1500);});
 await check('J3 標題文字依編號前綴對齊',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[0,'一、小說背景前提'],[100,'二、末日設定']]):H([[0,'一、末日的起因'],[50,'二、人體實驗的演變']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1000);});
 await check('K1 雙向配對一致（茶特 P1）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,level:1,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[40,'甲'],[120,'乙'],[200,'丙']]):H([[20,'乙'],[80,'甲'],[100,'丙']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(800);flush();const b=B.scroll.scrollTop;B.scroll.scroll(b+2);flush();assert.ok(Math.abs(A.scroll.scrollTop-800)<100,'A jumped to '+A.scroll.scrollTop);});
 await check('K2 頁尾錨點不跳動（茶特 P1）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,level:1,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[10,'一'],[290,'二']]):H([[10,'一'],[30,'二']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(5599);flush();const b1=B.scroll.scrollTop;A.scroll.scroll(5600);flush();assert.ok(Math.abs(B.scroll.scrollTop-b1)<20,'delta '+(B.scroll.scrollTop-b1));});
 await check('L1 全域完整標題優先於編號（茶特 P2）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,level:1,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[100,'1.乙']]):H([[10,'1.甲'],[60,'1.乙']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1200);});
 await check('L2 正文相同優先完整編號（茶特 P2）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,level:1,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[100,'1.2 前言']]):H([[10,'1.1 前言'],[60,'1.2 前言']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1200);});
 await check('L3 中文數字超過十（茶特 P3）',async()=>{const{A,B,plugin:p}=setup();await p.onload();const H=(lines)=>lines.map(([line,text])=>({heading:text,level:1,position:{start:{line}}}));p.app.metadataCache={getFileCache:f=>({headings:f.path==='A.md'?H([[100,'第十一章 甲']]):H([[60,'11.乙']])})};p.settings.mode='heading-text';p.toggleSyncScroll();A.scroll.scroll(2000);flush();assert.equal(B.scroll.scrollTop,1200);});
 await check('L4 含零與〇的章節編號',async()=>{
  const {A,B,plugin:p}=setup();
  await p.onload();
  p.settings.mode='heading-text';
  p.toggleSyncScroll();
  const h=(line,heading)=>({heading,level:1,position:{start:{line}}});
  for(const [cn,n] of [['一百零一',101],['一百〇九',109],['九百零九',909],['一〇一',101]]){
   p.app.metadataCache={getFileCache:f=>({headings:f===A.file?[h(100,'第'+cn+'章 甲')]:[h(30,n+'.乙')]})};
   B.scroll.scroll(0);flush();
   A.scroll.scroll(2000);flush();
   assert.equal(B.scroll.scrollTop,600,cn);
   assert.equal(p.headingKey(cn+'、甲',1),p.headingKey(n+'.甲',1));
  }
 });
 console.log('TOTAL',passes,'PASS',fails,'FAIL');
 if(fails)process.exitCode=1;
})();
