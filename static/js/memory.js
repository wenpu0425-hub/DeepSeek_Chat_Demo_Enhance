// Runs entirely in a dedicated worker. The vocabulary, weights and WASM are static site assets.
const BYOKMemory = (() => {
  'use strict';
  function inferenceWorker() {
    let vocab, session;
    const cache = new Map();
    const blobs={model:[],wasm:[]};
    function tokens(text) {
      const ids=[101];
      const units=text.match(/\p{Script=Han}|[\p{L}\p{M}\p{N}]+|[^\s\p{C}]/gu)||[];
      for (const word of units) {
        if (ids.length>=191) break;
        if (vocab.has(word)) { ids.push(vocab.get(word)); continue; }
        const pieces=[];
        let start=0;
        if (word.length<=100) while (start<word.length) {
          let end=word.length;
          while (end>start) {
            const key=(start?'##':'')+word.slice(start,end);
            if (vocab.has(key)) { pieces.push(vocab.get(key)); break; }
            end--;
          }
          if (end===start) break;
          start=end;
        }
        ids.push(...(start===word.length?pieces:[100]));
      }
      return ids.slice(0,191).concat(102);
    }
    async function embed(text) {
      const ids=tokens(text), feeds={};
      for (const name of session.inputNames) {
        const values=name==='input_ids'?ids:Array(ids.length).fill(name==='attention_mask'?1:0);
        feeds[name]=new ort.Tensor('int64',BigInt64Array.from(values,BigInt),[1,ids.length]);
      }
      const outputs=await session.run(feeds);
      const tensor=outputs.last_hidden_state||outputs[session.outputNames[0]];
      const vec=tensor.data.slice(0,512); // BGE uses the CLS token.
      const norm=Math.hypot(...vec);
      if (!norm || vec.length!==512) throw Error('Invalid embedding');
      return vec.map(n=>n/norm);
    }
    async function handle({type,name,base64,words,lines,query,id}) {
      if (type==='part') {
        const str=atob(base64);
        const data=new Uint8Array(str.length);
        for (let i=0;i<data.length;i++) data[i]=str.charCodeAt(i);
        blobs[name].push(data);
      } else if (type==='init') {
        vocab=new Map(words.map((w,i)=>[w,i]));
        const wasm=URL.createObjectURL(new Blob(blobs.wasm,{type:'application/wasm'}));
        const bytes=await new Blob(blobs.model).arrayBuffer();
        blobs.model.length=blobs.wasm.length=0;
        ort.env.wasm.numThreads=1;
        ort.env.wasm.proxy=false;
        ort.env.wasm.wasmPaths={'ort-wasm-simd.wasm':wasm};
        try {
          session=await ort.InferenceSession.create(new Uint8Array(bytes),{
            executionProviders:['wasm'],graphOptimizationLevel:'all',enableCpuMemArena:false
          });
          await embed('记忆');
          postMessage({type:'ready'});
        } finally { URL.revokeObjectURL(wasm); }
      } else {
        const keep=new Set(lines);
        for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
        for (const line of lines) if (!cache.has(line)) cache.set(line,await embed(line));
        if (!query) return;
        const vec=await embed('为这个句子生成表示以用于检索相关文章：'+query);
        const scores=lines.map(line=>cache.get(line).reduce((sum,x,i)=>sum+x*vec[i],0));
        postMessage({type:'scores',id,scores});
      }
    }
    let queue=Promise.resolve();
    self.onmessage=e=>{
      queue=queue.then(()=>handle(e.data)).catch(err=>postMessage({type:'error',message:err.message}));
    };
  }
  const zh=()=>!document.documentElement.lang.startsWith('en');
  const split=text=>[...new Set(text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
  const pinned=/^(?:\[常驻\]|\[pin\]|📌)\s*/i;
  function entries(text) {
    const fixed=new Set(), optional=new Set();
    for(const raw of split(text)) {
      const line=raw.replace(pinned,'').trim();
      if (line) (pinned.test(raw)?fixed:optional).add(line);
    }
    return {fixed:[...fixed],lines:[...optional].filter(l=>!fixed.has(l))};
  }

  const events=new EventTarget(),jobs=new Map();
  let worker=null, serial=0, phase='idle', progress=0, task=null, receive;
  function status(value,percent=0) {
    phase=value;
    progress=percent;
    events.dispatchEvent(new Event('change'));
  }
  function part(data) { receive?.(data); }
  const base=new URL('../memory/',document.currentScript.src);
  function script(file) {
    return new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      tag.src=new URL(file,base).href;
      let result;
      receive=data=>{ result=data; };
      const timer=setTimeout(()=>finish(false),30000);
      function finish(ok) {
        clearTimeout(timer);
        tag.remove();
        receive=null;
        ok?resolve(result):reject(Error('Cannot load '+file));
      }
      tag.onload=()=>finish(true);
      tag.onerror=()=>finish(false);
      document.head.appendChild(tag);
    });
  }
  // Served pages use Cache Storage. Local file previews use script tags without a server.
  async function chunk(file,hash,cache) {
    if (location.protocol==='file:') return script(file);
    const url=new URL(file,base);
    const key=url.href+'?rev='+hash.slice(0,16);
    const hit=await cache?.match(key).catch(()=>null);
    const r=hit || await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(40000)});
    if (!r.ok) throw Error('Asset '+r.status);
    const data=await r.arrayBuffer();
    if (crypto.subtle) {
      const digest=await crypto.subtle.digest('SHA-256',data);
      const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      if (hex!==hash) {
        await cache?.delete(key).catch(()=>{});
        throw Error('Asset checksum mismatch');
      }
    }
    if (!hit && cache) await cache.put(key,new Response(data)).catch(()=>{});
    const s=new TextDecoder().decode(data);
    if (!s.startsWith('BYOKMemory.part("') || !s.endsWith('");\n')) throw Error('Invalid model part');
    return s.slice('BYOKMemory.part("'.length,-4);
  }
  function fail(err) {
    console.warn('Local embedding unavailable:',err?.message||'WebAssembly unavailable');
    worker?.terminate();
    worker=null;
    for (const finish of jobs.values()) finish(null);
    jobs.clear();
    status('fallback');
  }
  function warm(text) {
    if (phase==='ready') worker.postMessage({type:'warm',lines:entries(text).lines});
  }
  async function load() {
    if (!globalThis.Worker || !globalThis.WebAssembly || !globalThis.BigInt64Array) throw Error('Unsupported browser');
    status('loading');
    if (!globalThis.BYOKEngine) await script('engine.js');
    const {runtime,vocab,parts}=globalThis.BYOKEngine;
    const blob=new Blob([runtime,'\n;(',inferenceWorker.toString(),')();'],{type:'text/javascript'});
    const url=URL.createObjectURL(blob);
    try { worker=new Worker(url); } finally { URL.revokeObjectURL(url); }
    const current=worker;
    let ready,failed;
    const initialized=new Promise((resolve,reject)=>{ready=resolve;failed=reject;});
    initialized.catch(()=>{});
    function workerError(err) {
      if (worker!==current) return;
      if (phase==='ready') fail(err);
      else failed(err);
    }
    worker.onerror=workerError;
    worker.onmessage=({data})=>{
      if (data.type==='ready') ready();
      if (data.type==='scores') jobs.get(data.id)?.(data.scores);
      if (data.type==='error') workerError(Error(data.message));
    };
    let cache;
    if (location.protocol!=='file:' && globalThis.caches) cache=await caches.open('byok-bge-zh-v1').catch(()=>null);
    for (let i=0;i<parts.length;i++) {
      const [file,hash]=parts[i];
      const base64=await chunk(file,hash,cache);
      if (!base64) throw Error('Empty model part');
      worker.postMessage({type:'part',name:file.split('-')[0],base64});
      status('loading',Math.round(95*(i+1)/parts.length));
    }
    worker.postMessage({type:'init',words:vocab});
    const timer=setTimeout(()=>failed(Error('Initialization timeout')),25000);
    try { await initialized; } finally { clearTimeout(timer); }
    status('ready',100);
    warm(BYOK.readMemory());
  }
  function start(force=false) {
    if (phase==='ready' || phase==='loading' || (phase==='fallback' && !force)) return task;
    if (!force && navigator.connection?.saveData) {status('limited');return;}
    task=load().catch(fail);
    return task;
  }
  function prepare(text) {
    if (phase==='ready') warm(text);
    else if (entries(text).lines.length) start();
  }
  function score(query,lines,signal) {
    return new Promise(resolve=>{
      const id=++serial;
      const abort=()=>finish(null);
      const timer=setTimeout(abort,1350);
      function finish(scores) {
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        jobs.delete(id);
        resolve(scores);
      }
      jobs.set(id,finish);
      signal?.addEventListener('abort',abort,{once:true});
      worker.postMessage({type:'query',id,query,lines});
    });
  }

  const stop=new Set('一个 一下 什么 怎么 怎样 如何 请问 帮我 可以 能否 今天 时候 最近 自己 这个 那个 关于 问题 我的 我想 想要 觉得 现在 喜欢 有没有 我是 给我 一些 需要 为什么 还是 一个 请你 使用 了解 我的 你的 他的 她的 的是 的话 学习 正在 不要 一般'.split(' '));
  function terms(text) {
    const out=new Set();
    // Keep mixed terms such as "用Python写" as a distinct Latin token, even offline.
    const normalized=text.normalize('NFKC').toLowerCase().replace(/(\p{Script=Han}+)/gu,' $1 ');
    for (const match of normalized.match(/[\p{L}\p{N}]+/gu)||[]) {
      if (!/\p{Script=Han}/u.test(match)) {
        if (match.length>1 && !/^(of|an|is|to|in|the|my|you|and|for|how|what|do|can|are|this|me|on|with|please|it)$/.test(match)) out.add(match);
      } else for(let i=0;i<match.length-1;i++) {
        const pair=match.slice(i,i+2);
        if (!stop.has(pair) && !/[的了呢吗吧我你他她]/.test(pair)) out.add(pair);
      }
    }
    return out;
  }
  // History contains stable references, never an extra plaintext copy of a memory.
  function ref(line) {
    let a=2166136261,b=5381;
    for(let i=0;i<line.length;i++) {
      const n=line.charCodeAt(i);
      a=Math.imul(a^n,16777619); b=Math.imul(b,33)^n;
    }
    return (a>>>0).toString(36)+'-'+(b>>>0).toString(36);
  }
  async function match(text,query,signal) {
    const {fixed,lines}=entries(text);
    if (!fixed.length && !lines.length) return {text:'',hit:null};
    query=(query||'').trim();
    if (query.length>800) query=query.slice(0,100)+' '+query.slice(-600);
    let scores=null;
    if (query && lines.length && !signal?.aborted) {
      start();
      if (phase==='ready') {
        try { scores=await score(query,lines,signal); } catch (e) { fail(e); }
      }
    }
    const tokens=terms(query);
    const median=scores?.length>=4?[...scores].sort((a,b)=>a-b)[Math.floor(scores.length/2)]:1;
    const ranked=lines.map((line,i)=>{
      const matches=[...terms(line)].filter(t=>tokens.has(t)).length;
      const semantic=scores?.[i]??0;
      return {line,rank:semantic+Math.min(matches,3)*0.08,matches,semantic};
    }).filter(x=>x.matches>0 || x.semantic>=0.49 || (x.semantic>=0.43 && x.semantic>median+0.16))
      .sort((a,b)=>b.rank-a.rank);
    const best=ranked[0]?.rank||0;
    const hits=ranked.filter(x=>x.rank>=best-0.14 || x.matches>=2).slice(0,4).map(x=>x.line);
    const all=fixed.concat(hits);
    const mode=!lines.length?'fixed':scores?'semantic':'keyword';
    return {text:all.join('\n'),hit:{refs:all.map(ref),fixed:fixed.length,mode}};
  }
  function detail(jsx,hit,memory) {
    if (!hit || !Array.isArray(hit.refs)) return null;
    const lang=zh(), count=hit.refs.length;
    const {fixed,lines}=entries(memory);
    const lookup=new Map([...fixed,...lines].map(x=>[ref(x),x]));
    const label=lang?'已命中 '+count+' 条记忆':count+(count===1?' memory matched':' memories matched');
    const mode=hit.mode==='semantic'?(lang?'本地语义':'Local semantic'):
      hit.mode==='fixed'?(lang?'常驻':'Pinned'):(lang?'关键词':'Keywords');
    const icon=jsx('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true,
      children:jsx('path',{d:'M12 3 2.5 8 12 13l9.5-5L12 3ZM3 12l9 5 9-5M3 16l9 5 9-5'})},'icon');
    return jsx('details',{className:'recall',children:[
      jsx('summary',{children:[icon,jsx('span',{children:label},'count'),jsx('span',{className:'recall-mode',children:mode},'mode')]},'toggle'),
      count?jsx('ul',{children:hit.refs.map((id,i)=>jsx('li',{children:[
        i<hit.fixed?jsx('strong',{children:lang?'常驻':'Pinned'},'pin'):null,
        lookup.get(id) || (lang?'这条记忆已修改或移除':'This memory was edited or removed')
      ]},id))},'hits'):jsx('p',{children:lang?'本轮未附加全局记忆。':'No memory was added to this request.'},'none')
    ]});
  }
  function Panel({jsx,react,value,edit}) {
    const [,refresh]=react.useState(0);
    react.useEffect(()=>{
      const notify=()=>refresh(x=>x+1);
      events.addEventListener('change',notify);
      return ()=>events.removeEventListener('change',notify);
    },[]);
    const lang=zh(), failed=phase==='fallback', limited=phase==='limited';
    const caption=phase==='ready'?(lang?'语义匹配已就绪':'Ready for semantic matching'):
      phase==='loading'?(lang?'加载本地模型 '+progress+'% · 暂用关键词':'Loading '+progress+'% · Using keywords'):
      failed||limited?(lang?'当前使用关键词匹配':'Using keyword matching'):
      (lang?'有按需记忆时加载本地模型':'Loads when needed');
    function pinLine() {
      const field=document.getElementById('global-memory');
      const cursor=field.selectionStart;
      const start=cursor===0?0:value.lastIndexOf('\n',cursor-1)+1;
      const end=value.indexOf('\n',cursor);
      const current=value.slice(start,end<0?undefined:end);
      const next=pinned.test(current)?current.replace(pinned,''):'📌 '+current;
      const result=value.slice(0,start)+next+value.slice(start+current.length);
      if (result.length>Math.max(8000,value.length)) return;
      edit(result);
      requestAnimationFrame(()=>{
        field.focus({preventScroll:true});
        const to=start+next.length;
        field.setSelectionRange(to,to);
      });
    }
    return jsx('div',{className:'memory-panel',children:[
      jsx('div',{className:'memory-actions',children:[
        jsx('button',{type:'button',onMouseDown:e=>e.preventDefault(),onClick:pinLine,children:lang?'切换当前行常驻':'Toggle pin on line'},'pin'),
        jsx('span',{children:value.length+' / 8000'},'count')
      ]},'actions'),
      jsx('div',{className:'memory-state',children:[
        jsx('span',{'data-phase':phase,children:caption},'status'),
        (failed||limited)?jsx('button',{type:'button',onClick:()=>start(true),children:lang?'加载模型':'Load model'},'retry'):null
      ]},'state')
    ]});
  }
  window.addEventListener('storage',e=>{ if (e.key===BYOK.memoryKey || !e.key) prepare(BYOK.readMemory()); });
  window.addEventListener('pageshow',()=>prepare(BYOK.readMemory()));
  return {part,match,detail,Panel,prepare,start,get phase(){return phase;}};
})();
