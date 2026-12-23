// Share conversations and global memory. Keep credentials provider-specific.
const BYOK = (() => {
  'use strict';
  const providers = {
    deepseek: {label:'DeepSeek', model:'deepseek-flash', db:'chat-demo', levels:['off','low','high','max'],
      origin:'https://api.deepseek.com', models:'/models', billing:'https://platform.deepseek.com/top_up'},
    minimax: {label:'MiniMax', model:'MiniMax-M4', db:'minimax-preview', levels:['low','medium','high','max'],
      origin:'https://api.minimax.cn', models:'/v1/models', billing:'https://platform.minimaxi.com/'},
    kimi: {label:'Kimi', model:'kimi-k3.1-pro', db:'kimi-byok', levels:['low','high','max'],
      origin:'https://api.moonshot.cn', models:'/v1/models', billing:'https://platform.kimi.com/'}
  };
  const requested = new URL(location.href).searchParams.get('provider');
  let saved;
  try { saved = localStorage.getItem('byok:provider'); } catch {}
  const id = [requested, saved, 'deepseek'].find(k => Object.hasOwn(providers, k));
  const config = providers[id];
  const historyDB = 'byok-shared-history';
  const historyStores = ['sessions','sessionSummaries','files','sessionsStaging','filesStaging','migrations'];
  const selectionKey = 'byok:active-chat';
  let historyReady;

  function dbRequest(request) {
    return new Promise((resolve,reject)=>{
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  function transactionDone(tx) {
    return new Promise((resolve,reject)=>{
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || Error('History transaction aborted'));
      tx.onerror=()=>reject(tx.error);
    });
  }
  function openLegacy(name) {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open(name);
      let absent=false;
      // Missing databases must not turn into empty legacy databases.
      request.onupgradeneeded=()=>{absent=true;request.transaction.abort();};
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>absent?resolve(null):reject(request.error);
      request.onblocked=()=>reject(Error('Close the old chat page and retry'));
    });
  }
  async function migrateProvider(db,key,provider) {
    if (await dbRequest(db.transaction('migrations').objectStore('migrations').get(key))) return;
    const legacy=await openLegacy(provider.db);
    let sessions=[],files=[];
    if (legacy) {
      try {
        if (legacy.objectStoreNames.contains('sessions')) {
          const stores=['sessions'];
          if (legacy.objectStoreNames.contains('files')) stores.push('files');
          const tx=legacy.transaction(stores), done=transactionDone(tx);
          [sessions,files]=await Promise.all([
            dbRequest(tx.objectStore('sessions').getAll()),
            stores.includes('files')?dbRequest(tx.objectStore('files').getAll()):[],
            done
          ]);
        }
      } finally { legacy.close(); }
    }
    const prefix='legacy:'+key+':';
    const tx=db.transaction(['sessions','sessionSummaries','files','migrations'],'readwrite');
    const done=transactionDone(tx), marker=tx.objectStore('migrations');
    // The marker and migrated records commit together, even if two tabs start at once.
    try {
      if (!await dbRequest(marker.get(key))) {
        for (const file of files) tx.objectStore('files').put({...file,id:prefix+file.id});
        for (const session of sessions) {
          const migrated={...session,id:prefix+session.id,messages:session.messages.map(message=>{
            if(message.role==='assistant') return {...message,model:message.model || provider.model};
            if(message.role!=='user') return message;
            return {...message,files:(message.files||[]).map(file=>({...file,id:prefix+file.id,serverProvider:key}))};
          })};
          tx.objectStore('sessions').put(migrated);
          tx.objectStore('sessionSummaries').put({
            id:migrated.id,title:migrated.title,createdAt:migrated.createdAt,updatedAt:migrated.updatedAt,
            fileIds:[...new Set(migrated.messages.flatMap(message=>message.role==='user'?message.files.map(file=>file.id):[]))]
          });
        }
        marker.put({id:key});
      }
    } catch(error) {
      tx.abort();
      await done.catch(()=>{});
      throw error;
    }
    await done;
  }
  async function initializeHistory() {
    const request=indexedDB.open(historyDB,11);
    request.onupgradeneeded=()=>{
      const db=request.result;
      for (const name of historyStores) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name,{keyPath:'id'});
      }
      const summary=request.transaction.objectStore('sessionSummaries');
      if (!summary.indexNames.contains('fileIds')) summary.createIndex('fileIds','fileIds',{multiEntry:true});
    };
    const db=await dbRequest(request);
    try {
      for (const [key,provider] of Object.entries(providers)) await migrateProvider(db,key,provider);
    } finally { db.close(); }
  }
  function ensureHistory() {
    return historyReady??=initializeHistory().catch(error=>{historyReady=null;throw error;});
  }
  function activeChat() {
    try { return sessionStorage.getItem(selectionKey); } catch { return null; }
  }
  function rememberChat(chat) {
    try {
      if(chat) sessionStorage.setItem(selectionKey,chat);
      else sessionStorage.removeItem(selectionKey);
    } catch {}
  }
  const memoryKey = 'byok:global-memory';
  function readMemory() {
    try {
      const saved = localStorage.getItem(memoryKey);
      if (saved !== null) return saved; // An explicit clear must survive reload.
      const old = Object.values(providers).map(p =>
        (localStorage.getItem(p.db + ':global-memory') || '').trim()).filter(Boolean);
      const merged = [...new Set(old)].join('\n');
      // Leave every legacy entry intact, even if the merged value exceeds 8000.
      if (merged) {
        try { localStorage.setItem(memoryKey, merged); } catch {}
      }
      return merged;
    } catch { return ''; }
  }
  function syncMemory(store) {
    const refresh = () => store.setState({globalMemory:readMemory()});
    window.addEventListener('storage', e => {
      if (e.key === memoryKey || e.key === null) refresh();
    });
    window.addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  }
  const ds = id === 'deepseek';
  const mm = id === 'minimax';
  const modelName = ds ? 'DeepSeek Flash' : mm ? 'MiniMax M4' : 'Kimi K3.1 Pro';
  document.title = modelName + ' · BYOK';
  const cn = () => document.documentElement.lang !== 'en' && !document.documentElement.lang.startsWith('en-');
  const imageExt = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',
    bmp:'image/bmp',heic:'image/heic',heif:'image/heif'};
  const mmMimes = ['image/jpeg','image/png','image/gif','image/webp'];
  const kimiMimes = [...mmMimes,'image/bmp','image/heic','image/heif'];
  const maxImageBytes = 10 * 1024 * 1024;
  function imageMime(file) {
    let type = String(file.type || '').toLowerCase();
    if (type === 'image/jpg') type = 'image/jpeg';
    if (!type) type = imageExt[String(file.name || '').split('.').pop().toLowerCase()] || '';
    return type;
  }
  function checkFiles(files, notify) {
    if (ds) return files;
    const zh = cn(), allowed = mm ? mmMimes : kimiMimes, list = Array.from(files || []);
    if (!list.length) return null;
    for (const file of list) {
      const mime = imageMime(file);
      if (!String(file.type || '').startsWith('image/') && !mime) {
        notify(zh ? '仅支持上传图片文件' : 'Only image files can be uploaded');
        return null;
      }
      if (!allowed.includes(mime)) {
        notify(zh ? (mm ? 'MiniMax 仅支持 JPEG、PNG、GIF、WebP 图片' : 'Kimi 仅支持 JPEG、PNG、GIF、WebP、BMP、HEIC、HEIF 图片')
          : (mm ? 'MiniMax supports JPEG, PNG, GIF and WebP images only' : 'Kimi supports JPEG, PNG, GIF, WebP, BMP, HEIC and HEIF images only'));
        return null;
      }
      if (!file.size) {
        notify(zh ? '图片文件为空' : 'The image file is empty');
        return null;
      }
      if (file.size > maxImageBytes) {
        notify(zh ? '单张图片不能超过 10 MB' : 'Each image must be 10 MB or smaller');
        return null;
      }
    }
    return list.map(file => {
      const mime = imageMime(file);
      return file.type === mime ? file
        : new File([file], file.name || ('image.' + (mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1])),
          {type:mime,lastModified:file.lastModified});
    });
  }
  function canUseFile(file) {
    if (ds) return true;
    if (!file.isImage || file.size>maxImageBytes) return false;
    const mime=imageMime({name:file.name,type:file.mimeType});
    return (mm?mmMimes:kimiMimes).includes(mime);
  }
  function canReuseFile(file) {
    return !!file.serverId && canUseFile(file) &&
      (ds ? !file.serverId.startsWith('data:') && (!file.serverProvider || file.serverProvider===id)
          : /^data:image\/[a-z0-9.+-]+;base64,/i.test(file.serverId));
  }
  function attachmentBlocks(files) {
    return files.flatMap(file=>{
      if (!canReuseFile(file)) return [];
      return ds?[{type:file.isImage?'image':'document',source:{type:'file',file_id:file.serverId}}]
        :[{type:'image',source:{type:'url',url:file.serverId}}];
    });
  }
  function attachmentNotes(files) {
    return files.filter(file=>!canReuseFile(file)).map(file=>
      (cn()?'[历史附件未能传给当前模型：':'[Previous attachment unavailable to this model: ')+file.name+']').join('\n');
  }
  function upload(file, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason || new Error('已取消')); return; }
      const reader = new FileReader();
      const cleanup = () => signal?.removeEventListener('abort', abort);
      const abort = () => { reader.abort(); reject(signal.reason || new Error('已取消')); };
      signal?.addEventListener('abort', abort, {once:true});
      reader.onerror = () => { cleanup(); reject(new Error(cn() ? '读取图片失败' : 'Could not read the image')); };
      reader.onabort = () => { cleanup(); reject(signal?.reason || new Error('已取消')); };
      reader.onload = () => {
        cleanup();
        const url = String(reader.result || '');
        if (!/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) {
          reject(new Error(cn() ? '图片格式不受支持' : 'Unsupported image format'));
          return;
        }
        resolve(url);
      };
      reader.readAsDataURL(file);
    });
  }
  function slider(levels, set) {
    return function onPointerDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const el = e.currentTarget, rect = el.getBoundingClientRect();
      if (!rect.width) return;
      e.preventDefault();
      el.focus({preventScroll:true});
      const pad = Math.min(9, rect.width / 2);
      let last;
      const apply = ev => {
        const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left - pad) / (rect.width - pad * 2)));
        const index = Math.round(ratio * (levels.length - 1));
        el.value = String(index);
        if (levels[index] !== last) { last = levels[index]; set(levels[index]); }
      };
      apply(e);
      const move = ev => apply(ev);
      const end = () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
      };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
    };
  }
  function picker(jsx, busy, dirty, flush, settings) {
    const zh = cn();
    async function switchTo(next) {
      if (busy() || document.querySelector('[aria-busy="true"]')) {
        alert(zh ? '请等待当前任务完成，或先停止生成。' : 'Finish or stop the current request first.');
        return;
      }
      if ((dirty() || document.querySelector('input[type=password]')?.value) &&
          !confirm(zh ? '切换模型会丢弃未提交的输入。继续切换吗？' : 'Discard unsent input and switch?')) return;
      if (!await flush()) {
        alert(zh?'对话尚未保存，请稍后再切换模型。':'Conversation has not been saved. Please try again.');
        return;
      }
      const url = new URL(location.href);
      url.searchParams.set('provider', next);
      try { localStorage.setItem('byok:provider', next); } catch {}
      location.assign(url.href);
    }
    return jsx('div', {className:'byok-pick' + (settings ? ' byok-settings' : ''), children:[
      jsx('div', {role:'group','aria-label':zh?'切换模型':'Switch model',className:'byok-group',
        children:Object.entries(providers).map(([key, p]) => jsx('button', {
          type:'button', 'aria-pressed':key===id, title:p.model, onClick:()=>key!==id && switchTo(key),
          children:p.label
        }, key))}, 'tabs'),
      jsx('span',{className:'byok-model',children:settings
        ? (zh?'三家共享对话和记忆，密钥各自独立':'Shared chats and memory · Separate keys')
        : modelName},'label')
    ]});
  }
  const verifyURL = config.origin + config.models;
  const endpoint = config.origin + (id === 'kimi' ? '/v1/responses' : '/anthropic/v1/messages');
  function send(url, opts) {
    if (url !== verifyURL && url !== endpoint && !(ds && [
      '/anthropic/v1/files','/v1/tools/asr','/v1/tools/tts'
    ].some(path => url === config.origin + path))) throw Error('当前模型不支持此操作');
    return fetch(url,{...opts,credentials:'omit',redirect:'error'});
  }
  function imageURL(block) {
    const source = block.source || {};
    return source.type === 'base64' ? 'data:' + source.media_type + ';base64,' + source.data : source.url || '';
  }
  function mmContent(blocks) {
    return blocks.map(block => {
      if (block.type !== 'image') return block;
      const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(imageURL(block));
      if (!match) throw Error('图片数据无效，请重新上传');
      return {type:'image',source:{type:'base64',media_type:match[1],data:match[2]}};
    });
  }
  function kimiContent(role, blocks) {
    if (!blocks.some(b=>b.type==='image'))
      return blocks.filter(b=>b.type==='text').map(b=>b.text).join('\n');
    return blocks.filter(b=>b.type==='text'||b.type==='image').map(b=>
      b.type==='image' ? {type:'input_image',image_url:imageURL(b)}
        : {type:role==='assistant'?'output_text':'input_text',text:b.text});
  }
  function payload(t) {
    let imageChars = 0;
    const history = t.messages.filter(m=>m.role !== 'latest_reminder').map(({role,content}) => {
      if (role !== 'assistant' && role !== 'user') throw Error('无法识别消息角色');
      const blocks = typeof content === 'string' ? [{type:'text',text:content}] : content;
      if (blocks.some(b=>!['text','thinking','image'].includes(b.type))) throw Error('当前模型仅支持文本和图片');
      if (role === 'assistant' && blocks.some(b=>b.type==='image')) throw Error('图片只能由用户发送');
      for (const block of blocks) if (block.type === 'image') {
        const url = imageURL(block);
        if (!/^data:image\/(?:jpeg|png|gif|webp|bmp|heic|heif);base64,/i.test(url))
          throw Error('图片数据无效，请重新上传');
        if (mm && !/^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(url))
          throw Error('MiniMax 仅支持 JPEG、PNG、GIF、WebP 图片');
        imageChars += url.length;
        if (imageChars > 64 * 1024 * 1024) throw Error('图片总量过大，请压缩或减少图片后重试');
      }
      return {role,content:mm ? mmContent(blocks) : kimiContent(role,blocks)};
    });
    const search = t.tools?.some(tool=>tool.name==='deepseek_web_search');
    const effort = config.levels.includes(t.output_config?.effort) ? t.output_config.effort : 'low';
    const limit = t.max_tokens ? 4096 : 16384;
    const shared = {model:config.model,stream:true};
    if (mm) return {...shared,system:t.system,messages:history,max_tokens:limit,output_config:{effort},
      ...(search ? {tools:[{type:'web_search_20250305',name:'web_search'}]} : {})};
    return {...shared,instructions:t.system,input:history,max_output_tokens:limit,reasoning:{effort},
      ...(search ? {tools:[{type:'web_search'}],include:['web_search_call.action.sources']} : {})};
  }
  // The original renderer groups search calls and results by id and kind.
  function searchBlock(key, query) {
    return {type:'server_tool_use',kind:'search',name:'deepseek_web_search',id:key,
      input:{action:'search',queries:query?[query]:[]}};
  }
  function resultsBlock(key, sources, failed) {
    const content = [];
    for (const src of Array.isArray(sources) ? sources : []) {
      let url;
      try { url=new URL(src.url); } catch { continue; }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      content.push({type:'web_search_result',url:url.href,title:src.title || url.hostname,
        snippet:String(src.snippet || src.content || '').slice(0,500),page_age:src.page_age || null});
    }
    if (failed) content.push({type:'web_search_tool_result_error',error_code:'search_failed'});
    return {type:'web_search_tool_result',kind:'search',tool_use_id:key,content};
  }
  function* block(index, content_block) {
    yield {type:'content_block_start',index,content_block};
    yield {type:'content_block_stop',index};
  }
  function* finish(reason='end_turn') {
    yield {type:'message_delta',delta:{stop_reason:reason}};
    yield {type:'message_stop'};
  }
  async function* stream(key,t,signal,{request,read,ApiError,decode}) {
    const body = payload(t);
    async function* events() {
      const r = await request(endpoint,{method:'POST',signal,headers:{
        Authorization:'Bearer '+key, 'Content-Type':'application/json', Accept:'text/event-stream'
      },body:JSON.stringify(body)});
      if (!r.body || !r.headers.get('content-type')?.includes('text/event-stream')) {
        const err=await r.json().catch(()=>null);
        throw new ApiError('protocol',err?.error?.message || err?.base_resp?.status_msg || '接口未返回流式响应');
      }
      for await (const {data,event} of read(r.body,signal)) {
        if (data==='[DONE]') break;
        let item;
        try { item=JSON.parse(data); } catch { throw new ApiError('protocol','无法解析流式响应'); }
        if (item.error || event==='error' || item.type==='error' || item.type==='response.failed')
          throw new ApiError('stream',item.error?.message || item.response?.error?.message || item.message || '请求失败');
        yield item;
      }
    }
    if (!mm) {
      yield* kimiEvents(events(),ApiError);
      return;
    }
    // Only a pause_turn requires replaying the raw tool blocks. Bound automatic retries.
    for (let turn=0;turn<2;turn++) {
      const raw=[],partial=new Map(), started=new Set();
      let reason, stopped=false;
      for await (const e of events()) {
        const idx=e.index;
        if (e.type==='content_block_start') {
          const b=raw[idx]={...e.content_block};
          if (b.type==='server_tool_use') continue;
          if (b.type==='web_search_tool_result') {
            const source=b.content;
            const failed=!Array.isArray(source) || source.some(x=>x.type==='web_search_tool_result_error');
            if (!started.has(b.tool_use_id)) yield* block(idx,searchBlock(b.tool_use_id,''));
            yield* block(idx,resultsBlock(b.tool_use_id,source,failed));
            continue;
          }
        } else if (e.type==='content_block_delta') {
          const b=raw[idx],d=e.delta;
          if (d.type==='input_json_delta') {
            partial.set(idx,(partial.get(idx)||'')+d.partial_json);
            continue;
          }
          if (b) for (const field of ['text','thinking','signature'])
            if (typeof d[field]==='string') b[field]=(b[field]||'')+d[field];
        } else if (e.type==='content_block_stop') {
          const b=raw[idx];
          if (b?.type==='server_tool_use') {
            if (partial.get(idx)) b.input=JSON.parse(partial.get(idx));
            started.add(b.id);
            yield* block(idx,searchBlock(b.id,b.input?.query));
            continue;
          }
          if (b?.type==='web_search_tool_result') continue;
        } else if (e.type==='message_delta') {
          reason=e.delta?.stop_reason ?? reason;
          continue;
        } else if (e.type==='message_stop') { stopped=true; break; }
        const parsed=decode(e);
        if (parsed) yield parsed;
      }
      if (!stopped) throw new ApiError('interrupted','流式响应中断');
      if (reason!=='pause_turn') {
        yield* finish(reason);
        return;
      }
      body.messages.push({role:'assistant',content:raw.filter(Boolean)});
    }
    throw new ApiError('stream','搜索达到本轮上限，请缩小问题范围后重试。');
  }

  async function* kimiEvents(events,ApiError) {
    let seq=0,active, hasText=false;
    const searches=new Map(), sent=new Set();
    function* close() {
      if (active) yield {type:'content_block_stop', index:active.index};
      active=null;
    }
    function* append(pos,kind,value) {
      if (!value) return;
      if (active?.key!==pos+kind) {
        yield* close();
        active={key:pos+kind,index:seq++};
        yield {type:'content_block_start',index:active.index,content_block:{type:kind,[kind]:''}};
      }
      sent.add(pos+kind);
      if (kind==='text') hasText=true;
      yield {type:'content_block_delta',index:active.index,delta:{type:kind+'_delta',[kind]:value}};
    }
    function* emitItem(pos,item,final) {
      if (!item) return;
      if (item.type==='web_search_call') {
        const key=item.id || 'kimi-'+pos;
        const state=searches.get(key);
        if (state==='done') return;
        yield* close();
        if (!state) {
          yield* block(seq++,searchBlock(key,item.action?.query));
          searches.set(key,'started');
        }
        const sources=item.action?.sources;
        if (sources?.length || final || item.status==='failed') {
          yield* block(seq++,resultsBlock(key,sources,item.status==='failed'));
          searches.set(key,'done');
        }
      } else if (final) {
        const kind=item.type==='reasoning'?'thinking':'text';
        const parts=item.summary?.length ? item.summary : item.content;
        if (!sent.has(pos+kind) && Array.isArray(parts))
          yield* append(pos,kind,parts.map(p=>p.text||'').join(''));
      }
    }
    yield {type:'message_start',message:{}};
    for await (const e of events) {
      const pos=e.output_index??0;
      switch(e.type) {
        case 'response.output_item.added':
          if (e.item?.type==='web_search_call' && e.item.action?.query) yield* emitItem(pos,e.item,false);
          break;
        case 'response.output_item.done':
          yield* emitItem(pos,e.item,e.item?.type!=='web_search_call');
          break;
        case 'response.reasoning_summary_text.delta':
        case 'response.reasoning_text.delta':
          yield* append(pos,'thinking',e.delta); break;
        case 'response.output_text.delta':
        case 'response.refusal.delta':
          yield* append(pos,'text',e.delta); break;
        case 'response.completed':
        case 'response.incomplete': {
          const r=e.response??{};
          for (const [i,item] of (r.output||[]).entries()) yield* emitItem(i,item,true);
          if (!hasText && r.output_text) yield* append(pos,'text',r.output_text);
          for (const [key,status] of searches) if (status!=='done') yield* block(seq++,resultsBlock(key,[]));
          yield* close();
          if (!hasText) throw new ApiError('stream',r.error?.message || '未收到回答正文，请调低思考强度后重试。');
          yield* finish(e.type==='response.incomplete'?'max_tokens':'end_turn');
          return;
        }
      }
    }
    throw new ApiError('interrupted','流式响应中断');
  }
  return Object.freeze({id,ds,mm,config,modelName,picker,send,verifyURL,stream,memoryKey,readMemory,syncMemory,checkFiles,upload,slider,
    historyDB,ensureHistory,activeChat,rememberChat,canUseFile,canReuseFile,attachmentBlocks,attachmentNotes});
})();
