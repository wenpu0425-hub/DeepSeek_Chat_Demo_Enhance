// Adapt the exact upstream static bundle. No npm dependencies or runtime eval.
// node build-byok.cjs checks patches, --write creates a missing byok.js, --check verifies it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {Script} = require('node:vm');
const dir = path.join(__dirname,'static','js');
const src = fs.readFileSync(path.join(dir,'main.7c4ddc9d.js'));
if (crypto.createHash('sha256').update(src).digest('hex') !==
    '56eafda4b08ff26725aa9f7c320bbff134a76b346e01e7e55188904540a7ca19')
  throw Error('Review the upstream changes before rebuilding.');
let js=src.toString('utf8');
function change(before,after) {
  if (!js.includes(before) || js.indexOf(before)!==js.lastIndexOf(before)) throw Error('Expected unique: '+before);
  js=js.replace(before,()=>after);
}
function wrap(start,end) {
  const from=js.indexOf(start), to=js.indexOf(end,from+start.length);
  if (from<0 || to<0 || to-from>1500) throw Error('Unexpected controls: '+start);
  const segment=js.slice(from,to);
  change(segment, 'BYOK.ds?'+segment.slice(0,-1)+':null,');
}
// Bind every operation to the same immutable provider, including key validation.
change('n=await fetch(e,t)', 'n=await BYOK.send(e,t)');
change('await b(`${m}/models`','await b(BYOK.verifyURL');
change('async function*S(e,t,n){let r=await b(', 'async function*S(e,t,n){if(!BYOK.ds){yield* BYOK.stream(e,t,n,{request:b,read:h,decode:d,ApiError:v});return}let r=await b(');
change('let ef="deepseek-flash",ep="该助手为DeepSeek，由深度求索公司创造。"',
       'let ef=BYOK.config.model,ep=BYOK.ds?"该助手为DeepSeek，由深度求索公司创造。":"你是 "+BYOK.modelName+" 助手。"');
change('ek(e)?.title||eg.add(s)', 'ek(e)?.title||(BYOK.ds?eg.add(s):eP(e,p=>({...p,title:n.question.content.trim().slice(0,32)})))');
// Foreign reasoning, tool IDs, signatures and citations are not valid on another provider.
change('l.push(es(t),eo(n))','l.push(es(t),n.model===ef&&BYOK.ds?eo(n):{role:"assistant",content:eo(n,!0,!0).content.filter(b=>b.type==="text"||BYOK.mm&&n.model===ef&&b.type==="thinking")})');
change('s(n.latestReminder),l.push','s(n.model===ef?n.latestReminder:null),l.push');
change('let et=e=>e.flatMap(e=>{let{serverId:t,isImage:n}=e;return t?[{type:n?"image":"document",source:{type:"file",file_id:t}}]:[]}),','let et=BYOK.attachmentBlocks,');
change('let{content:t,files:n}=e,r=et(n);return','let{content:t,files:n}=e,r=et(n),note=BYOK.attachmentNotes(n);if(note)t=[t,note].filter(Boolean).join("\\n");return');
change('(t.content||0!==et(t.files).length)','(t.content||t.files.length>0)');
change('if(t.serverId)return t.serverId;let n=F.getState().tasks[t.id]','if(!BYOK.canUseFile(t))return null;if(BYOK.canReuseFile(t))return t.serverId;let n=F.getState().tasks[t.id]');
change('t.serverId||a.has(t.id)||c.has(t.id)||c.set(t.id,t)','BYOK.canReuseFile(t)||!BYOK.canUseFile(t)||a.has(t.id)||c.has(t.id)||c.set(t.id,t)');
change('{...e,serverId:t.get(e.id)??null}','{...e,serverId:t.get(e.id)??null,serverProvider:BYOK.id}');
change('return{id:t,serverId:n,name:r,size:i,isImage:a,mimeType:l}','return{id:t,serverId:n,serverProvider:BYOK.id,name:r,size:i,isImage:a,mimeType:l}');
// Continue-generation uses the original provider's partial response. Regeneration uses the current one.
change('r&&ea(n)?','r&&n.model===ef&&ea(n)?');
change('let s={...l,status:"pending",error:void 0};ez(e,s)','let s=l.model===ef?{...l,status:"pending",error:void 0}:{...l,...eH(),id:l.id};ez(e,s)');
change('t((await (0,g.QM)(e,l,w(r,i),a)).id)','t(BYOK.ds?(await (0,g.QM)(e,l,w(r,i),a)).id:await BYOK.upload(l,a))');
change('href:"https://platform.deepseek.com/top_up"','href:BYOK.config.billing');
// The migration runs before opening the shared database through the upstream wrapper.
change('F=()=>_??=(function(e,{blocked:t,upgrade:n,blocking:r,terminated:i}={})','F=()=>_??=BYOK.ensureHistory().then(()=>(function(e,{blocked:t,upgrade:n,blocking:r,terminated:i}={})');
change('("chat-demo",{upgrade','(BYOK.historyDB,{upgrade');
change('multiEntry:!0})}}).catch(e=>{throw _=null,e})','multiEntry:!0})}})).catch(e=>{throw _=null,e})');
change('e===eT&&ex({ready:!0,sessions:eb(t)})','e===eT&&(ex({ready:!0,sessions:eb(t)}),t.some(e=>e.id===BYOK.activeChat())&&eZ(BYOK.activeChat()))');
change('eO=()=>{let e=()=>','eO=()=>{let unsubscribe=ev.subscribe((state,prev)=>{if(state.activeId!==prev.activeId)BYOK.rememberChat(state.activeId)});let e=()=>');
change('()=>{document.removeEventListener("visibilitychange",t),window.removeEventListener("pagehide",e)}','()=>{unsubscribe(),document.removeEventListener("visibilitychange",t),window.removeEventListener("pagehide",e)}');
const settings=js.slice(js.indexOf('let l="chat-demo:api-key"'),js.indexOf('}},5725(e)'));
change(settings,settings.replaceAll('"chat-demo:', 'BYOK.config.db+":'));
// Keep the existing editor and /remember command on the same shared key.
change('f=BYOK.config.db+":global-memory"', 'f=BYOK.memoryKey');
change('globalMemory:(m(f)??"").slice(0,8e3)', 'globalMemory:BYOK.readMemory()');
change('localStorage.getItem(f)??""', 'BYOK.readMemory()');
// Select only for normal chat, never for /compress. Preserve cancellation and retries.
change('a=u.t0.getState().globalMemory.trim(),l=a?ep+"\\n\\n以下是用户保存的全局记忆，请在相关时参考：\\n"+a:ep,s=new AbortController',
       'recall,l=ep,s=new AbortController');
change('f=!1;let h=a.prefix?a.prefix.latestReminder:Y(u.t0.getState());o={...o,latestReminder:h}',
       'f=!1;recall??=await BYOKMemory.match(BYOK.readMemory(),a.question.content,s.signal);s.signal.throwIfAborted();l=recall.text?ep+"\\n\\n以下是本轮相关的用户记忆，请在相关时参考：\\n"+recall.text:ep;let h=a.prefix?a.prefix.latestReminder:Y(u.t0.getState());o={...o,latestReminder:h,memoryHit:recall.hit}');
change('localStorage.setItem(f,n),x.setState({globalMemory:n}),!0',
       'localStorage.setItem(f,n),x.setState({globalMemory:n}),BYOKMemory.prepare(n),!0');
change('className:lN.iU,children:[g?null:', 'className:lN.iU,children:[BYOKMemory.detail(a.jsx,n.memoryHit,(0,u.t0)(e=>e.globalMemory)),g?null:');
change('(0,a.jsx)("p",{id:"global-memory-help"', '(0,a.jsx)(BYOKMemory.Panel,{jsx:a.jsx,react:s,value:n??t,edit:r}),(0,a.jsx)("p",{id:"global-memory-help"');
change('onKeyDown:e=>{"Enter"!==e.key||e.shiftKey||e.nativeEvent.isComposing||(e.preventDefault(),R())}',
       'onKeyDown:e=>{"Enter"!==e.key||e.shiftKey||e.nativeEvent.isComposing||matchMedia("(pointer: coarse)").matches&&!e.ctrlKey&&!e.metaKey||(e.preventDefault(),R())}');
change('x.setState({siderCollapsed:e})}},5725(e)', 'x.setState({siderCollapsed:e})};BYOK.syncMemory(x)},5725(e)');
change('globalMemoryHelp:"保存在此浏览器，每次聊天请求都会发送。', 'globalMemoryHelp:"三家共享，每行一条。📌 开头的内容每轮发送，其余由本机匹配，最多选 4 条。首次加载约 46 MB。');
change('globalMemoryHelp:"Stored in this browser and sent with every chat request.', 'globalMemoryHelp:"Shared across providers. One entry per line. Lines starting with 📌 are always sent, plus up to 4 local matches. Initial download is about 46 MB.');
change('rows:4,maxLength:8e3,value:n??t', 'rows:4,maxLength:Math.max(8e3,t.length),value:n??t');
change('children:e("globalMemoryHelp")', 'children:[e("globalMemoryHelp"),(n??t).length>8e3?("zh-CN"===u.t0.getState().locale?" 合并后的记忆超过 8000 字符，请精简后保存。":" Merged memory exceeds 8000 characters. Shorten it to save changes."):""]');
change('let r=["off","low","high","max"]','let r=BYOK.config.levels');
change('thinkingLevel:(0,a.rf)(y)?y:"true"===m(BYOK.config.db+":thinking")?"high":"off"',
       'thinkingLevel:(0,a.rf)(y)?y:BYOK.ds&&"true"===m(BYOK.config.db+":thinking")?"high":BYOK.config.levels[0]');
change('min:0,max:3,step:1,value:tY.vh.indexOf(h)','min:0,max:tY.vh.length-1,step:1,value:tY.vh.indexOf(h)');
change('onChange:e=>(0,u.hF)(tY.vh[e.currentTarget.valueAsNumber])',
       'onChange:e=>(0,u.hF)(tY.vh[e.currentTarget.valueAsNumber]),onPointerDown:BYOK.slider(tY.vh,v=>(0,u.hF)(v))');
// Keep the original renderer but expose the actual query after the search completes.
change('children:e}),(0,a.jsx)(tZ,{sources:n.results})','children:!BYOK.ds&&n.queries.length?e+" · "+n.queries.join(" / "):e}),(0,a.jsx)(tZ,{sources:n.results})');
change('appName:"API 使用 demo"','appName:"BYOK Chat"');
change('appName:"API usage demo"','appName:"BYOK Chat"');
change('apiKeyPlaceholder:"请输入 API Key"', 'apiKeyPlaceholder:"请输入 "+BYOK.config.label+" API Key"');
change('apiKeyPlaceholder:"Enter API Key"', 'apiKeyPlaceholder:"Enter "+BYOK.config.label+" API Key"');
change('apiKeyStart:"输入 API Key 开始使用"','apiKeyStart:BYOK.modelName+" · 国内站 API Key"');
change('apiKeyStart:"Enter an API Key to get started"','apiKeyStart:BYOK.modelName+" · China API key"');
change('(0,a.jsx)("span",{className:nx.F0,children:n("search")})',
       'BYOK.ds?(0,a.jsx)("span",{className:nx.F0,children:n("search")}):null');
change('deactivatedSearchTooltip:"按需搜索网页"','deactivatedSearchTooltip:BYOK.ds?"按需搜索网页":"按需联网，搜索费 0.03 元/次，另计模型用量"');
change('deactivatedSearchTooltip:"Search the web when necessary"','deactivatedSearchTooltip:BYOK.ds?"Search when needed":"CNY 0.03 per search plus model usage"');
const pick='BYOK.picker(a.jsx,()=>ev.getState().importingHistory||Object.keys(ev.getState().streaming).length>0||eL.size>0,()=>Array.from(H.getState().drafts.values()).some(q=>q.text||q.attachments.length),async()=>{eR();for(let i=0;i<100&&ej.size;i++)await new Promise(resolve=>setTimeout(resolve,50));BYOK.rememberChat(ey().activeId);return !ej.size&&!Object.keys(ey().streaming).length},';
change('children:[(0,a.jsx)(nk,{items:l,onRetry:L,onRemove:E})','children:['+pick+'false),(0,a.jsx)(nk,{items:l,onRetry:L,onRemove:E})');
change('children:[(0,a.jsx)(l5,{editor:i})','children:['+pick+'true),(0,a.jsx)(l5,{editor:i})');
// No DS voice clips or settings can leak into other providers. Images work on all three.
wrap('(0,a.jsx)(nL,{status:T.status','(0,a.jsx)(tO,{size:"m",tone:"primary",icon:(0,a.jsx)(tl,{})');
change('hidden:!0,accept:x,onChange','hidden:!0,accept:BYOK.ds?x:"image/*",onChange');
change('let _=e=>{if(0===e.length||ev.getState().importingHistory||!t8())return;',
       'let _=e=>{if(0===e.length||ev.getState().importingHistory||!t8())return;if(!BYOK.ds&&!(e=BYOK.checkFiles(e,nl)))return;');
change('lc=e=>{let{messageId:t,text:n}=e','lc=e=>{if(!BYOK.ds)return null;let{messageId:t,text:n}=e');
change('(0,a.jsx)(sa,{}),(0,a.jsx)(sr,{}),(0,a.jsx)(se,{})','BYOK.ds?(0,a.jsx)(sa,{}):null,BYOK.ds?(0,a.jsx)(sr,{}):null,(0,a.jsx)(se,{})');
change('(0,a.jsx)(sd,{historyImport:l,disabled:p})','BYOK.ds?(0,a.jsx)(sd,{historyImport:l,disabled:p}):null');
const target=path.join(dir,process.argv[2]==='--stage'?'byok.next.js':'byok.js');
new Script(js);
new Script(fs.readFileSync(path.join(dir,'providers.js'),'utf8'));
new Script(fs.readFileSync(path.join(dir,'memory.js'),'utf8'));
console.log(target, Buffer.byteLength(js),'bytes',fs.existsSync(target)?'exists':'new');
if (['--write','--stage'].includes(process.argv[2])) fs.writeFileSync(target,js,{flag:'wx'});
if (process.argv[2]==='--check' && fs.readFileSync(target,'utf8')!==js) throw Error('Bundle differs');
