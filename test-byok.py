"""Browser regression with mock SSE only. Run: python -X utf8 test-byok.py"""
import base64
import json
import struct
import zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

SITE = Path(__file__).with_name('index.html').resolve().as_uri()


def pixel_png():
    def chunk(kind, data):
        body = kind + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00')) + chunk(b'IEND', b''))


PNG = pixel_png()
PNG_B64 = base64.b64encode(PNG).decode()
PNG_URL = 'data:image/png;base64,' + PNG_B64
PROFILES = [
    ('DeepSeek','chat-demo','https://api.deepseek.com','deepseek-flash',['off','low','high','max']),
    ('MiniMax','minimax-preview','https://api.minimax.cn','MiniMax-M4',['low','medium','high','max']),
    ('Kimi','kimi-byok','https://api.moonshot.cn','kimi-k3.1-pro',['low','high','max']),
]
URL = 'https://example.org/news'
QUERY = '测试站点天气'


def anthropic(ds, search, answer, pause=False):
    yield dict(type='message_start',message=dict(role='assistant',content=[]))
    blocks = [dict(type='thinking',thinking='')]
    if search:
        call = dict(type='server_tool_use',id='s1',name='web_search',input={})
        data = dict(type='web_search_tool_result',tool_use_id='s1',
                    content=[dict(type='web_search_result',url=URL,title='示例新闻',page_age=None)])
        if ds:
            call.update(kind='search',name='deepseek_web_search',input=dict(action='search',queries=[QUERY]))
            data['kind']='search'
        blocks.extend([call,data])
    if not pause:
        blocks.append(dict(type='text',text=''))
    for i,b in enumerate(blocks):
        yield dict(type='content_block_start',index=i,content_block=b)
        if b['type']=='thinking':
            yield dict(type='content_block_delta',index=i,delta=dict(type='thinking_delta',thinking='思考过程'))
            yield dict(type='content_block_delta',index=i,delta=dict(type='signature_delta',signature='mock-signature'))
        if b['type']=='server_tool_use' and not ds:
            for chunk in ['{"query":',json.dumps(QUERY)+'}']:
                yield dict(type='content_block_delta',index=i,delta=dict(type='input_json_delta',partial_json=chunk))
        if b['type']=='text':
            yield dict(type='content_block_delta',index=i,delta=dict(type='text_delta',text=answer))
        yield dict(type='content_block_stop',index=i)
    yield dict(type='message_delta',delta=dict(stop_reason='pause_turn' if pause else 'end_turn'))
    yield dict(type='message_stop')


def kimi(search,answer):
    output=[]
    if search:
        item=dict(type='web_search_call',id='web1',status='completed',
                  action=dict(type='search',query=QUERY,sources=[dict(type='url',title='示例新闻',url=URL),
                                                              dict(type='url',url='javascript:alert(1)')]))
        output.append(item)
        yield dict(type='response.output_item.done',item=item,output_index=0)
    yield dict(type='response.reasoning_summary_text.delta',output_index=len(output),delta='思考过程')
    output.append(dict(type='reasoning',summary=[dict(type='summary_text',text='思考过程')]))
    for part in [answer[:2],answer[2:]]:
        yield dict(type='response.output_text.delta',output_index=len(output),delta=part)
    output.append(dict(type='message',content=[dict(type='output_text',text=answer)]))
    yield dict(type='response.completed',response=dict(output=output))


def run(browser):
    context=browser.new_context(locale='zh-CN',service_workers='block')
    page=context.new_page()
    page.set_default_timeout(5000)
    errors=[]
    calls=[]
    page.on('pageerror',lambda ex:errors.append(str(ex)))

    def mock(route):
        r=route.request
        if r.url.startswith('file:'):
            return route.continue_()
        try:
            assert r.url.startswith(origin+'/'),r.url
            if r.method=='GET':
                assert r.url==origin+('/models' if ds else '/v1/models')
                assert r.headers.get('authorization')=='Bearer '+key
                return route.fulfill(json={'data':[{'id':model}]})
            if ds and r.url==origin+'/anthropic/v1/files':
                assert r.headers.get('x-api-key')==key
                assert b'pixel.png' in (r.post_data_buffer or b'')
                return route.fulfill(json={'id':'file_pixel'})
            assert r.url==origin+('/v1/responses' if is_kimi else '/anthropic/v1/messages')
            if ds:
                assert r.headers.get('x-api-key')==key
            else:
                assert r.headers.get('authorization')=='Bearer '+key and 'x-api-key' not in r.headers
            body=r.post_data_json
            calls.append(body)
            assert body['model']==model and body['stream']
            summary=body.get('instructions',body.get('system','')).startswith('Summarize')
            search=any(t.get('type') in ('web_search','deepseek_web_search','web_search_20250305')
                       for t in body.get('tools',[]))
            target='压缩摘要' if summary else (name+'跨模型回复' if '继续跨模型对话' in json.dumps(body,ensure_ascii=False) else name+'回答'+str(len(calls)))
            if is_kimi:
                events=kimi(search,target)
            else:
                events=anthropic(ds,search,target,not ds and len(calls)==2)
            data=''.join('event: '+e['type']+'\ndata: '+json.dumps(e,ensure_ascii=False)+'\n\n' for e in events)
            return route.fulfill(content_type='text/event-stream; charset=utf-8',body=data)
        except Exception as e:
            errors.append(repr(e))
            return route.abort()

    page.route('**/*',mock)
    page.add_init_script("""if (!localStorage.getItem('fixture-seeded')) {
        localStorage.setItem('chat-demo:global-memory','📌 旧偏好');
        localStorage.setItem('minimax-preview:global-memory','📌 旧偏好');
        localStorage.setItem('kimi-byok:global-memory','另一条');
        localStorage.setItem('fixture-seeded','yes');
    }""")
    shared = '📌 旧偏好\n另一条'
    def button(label):
        return page.get_by_role('button',name=label,exact=True)
    def send(value):
        page.locator('main textarea').fill(value)
        page.wait_for_function("""() => document.querySelector('main button[aria-label="发送"]')?.getAttribute('aria-disabled') === 'false'""")
        button('发送').click()
    def see(text):
        page.get_by_text(text,exact=True).first.wait_for()
    try:
        for pos,(name,db,origin,model,levels) in enumerate(PROFILES):
            ds=name=='DeepSeek'
            is_kimi=name=='Kimi'
            key='test-'+name
            calls.clear()
            if pos==0:
                page.goto(SITE+'?provider=deepseek')
            else:
                previous=PROFILES[pos-1][0]
                page.locator('main').get_by_role('button',name=name,exact=True).click()
                page.wait_for_url(SITE+'?provider='+name.lower())
            field=page.locator('input[type=password]')
            field.fill(key)
            field.press('Enter')
            field.wait_for(state='hidden')
            if button('关闭').is_visible():
                button('关闭').click()
            if pos:
                page.get_by_text(previous+'回答'+str(last_answer),exact=True).first.wait_for()
                page.get_by_role('button',name='开启新对话').first.click()
            assert page.locator('input[type=range]').get_attribute('max')==str(len(levels)-1)
            assert button('上传文件').is_visible()
            if not ds:
                assert page.locator('input[type=file]').get_attribute('accept')=='image/*'
            assert button('智能搜索').get_attribute('aria-pressed')=='false'
            send('/remember 记忆-'+name)
            shared += '\n记忆-'+name
            assert page.evaluate("localStorage.getItem('byok:global-memory')")==shared
            assert page.evaluate('k=>localStorage.getItem(k)',db+':global-memory')==('另一条' if is_kimi else '📌 旧偏好')
            assert not calls
            for j,level in enumerate(levels):
                if j:
                    page.get_by_role('slider').press('ArrowRight')
                if j in (1,2):
                    button('智能搜索').click()
                if j==2:
                    page.locator('input[type=file]').set_input_files(
                        [dict(name='pixel.png',mimeType='image/png',buffer=PNG)])
                    page.locator('img[alt="pixel.png"]').wait_for()
                prior=len(calls)
                send(name+' 问题'+str(j)+('原始材料'*130 if not j else ''))
                expected=prior+(2 if name=='MiniMax' and j==1 else 1)
                see(name+'回答'+str(expected))
                body=calls[prior]
                assert body.get('reasoning',body.get('output_config',{})).get('effort','off')==level
                prompt=body.get('instructions',body.get('system',''))
                assert '旧偏好' in prompt and '📌' not in prompt
                assert '记忆-'+name in prompt and '另一条' not in prompt
                page.locator('details.recall summary').last.wait_for()
                if not ds:
                    assert not {'safety_check','title','thinking'} & set(body)
                    assert 'latest_reminder' not in str(body)
                if j==1:
                    tool='deepseek_web_search' if ds else 'web_search' if is_kimi else 'web_search_20250305'
                    assert any(t['type']==tool for t in body['tools'])
                    if is_kimi:
                        assert body['include']==['web_search_call.action.sources']
                    if name=='MiniMax':
                        raw=calls[-1]['messages'][-1]['content']
                        assert raw[1]['input']['query']==QUERY and raw[2]['content'][0]['url']==URL

                    text=page.locator('body').inner_text()
                    if not ds:
                        assert QUERY in text,text[-500:]
                    assert 'javascript:' not in text
                    page.get_by_text('1 个网页',exact=False).first.click()
                    page.get_by_text('示例新闻',exact=False).first.wait_for()
                    page.keyboard.press('Escape')
                    page.locator('main textarea').click()
                else:
                    assert not any('search' in t['type'] for t in body.get('tools',[]))
                if j==2:
                    assert name+'回答1' in str(body)
                    if name=='MiniMax':
                        assert 'mock-signature' in str(body)
                    if ds:
                        assert 'file_pixel' in json.dumps(body)
                    elif name=='MiniMax':
                        raw=body['messages'][-1]['content']
                        assert dict(type='image',source=dict(type='base64',media_type='image/png',data=PNG_B64)) in raw
                        assert any(b.get('type')=='text' and '问题2' in b.get('text','') for b in raw)
                        assert 'data:image' not in json.dumps(body)
                    else:
                        raw=body['input'][-1]['content']
                        assert isinstance(raw,list)
                        assert dict(type='input_image',image_url=PNG_URL) in raw
                        assert any(b.get('type')=='input_text' and '问题2' in b.get('text','') for b in raw)
            if name=='MiniMax':
                slider=page.get_by_role('slider')
                box=slider.bounding_box()
                y=box['y']+box['height']/2
                page.mouse.move(box['x']+box['width']-3,y)
                page.mouse.down()
                page.mouse.move(box['x']+3,y,steps=8)
                page.mouse.up()
                assert slider.input_value()=='0'
                page.mouse.move(box['x']+3,y)
                page.mouse.down()
                page.mouse.move(box['x']+box['width']-3,y,steps=8)
                page.mouse.up()
                assert slider.input_value()==str(len(levels)-1)
            send('/compress')
            page.get_by_text('上下文已压缩',exact=False).first.wait_for()
            assert not calls[-1].get('tools')
            nxt=len(calls)+1
            send('继续')
            see(name+'回答'+str(nxt))
            assert '压缩摘要' in str(calls[-1]) and '原始材料' not in str(calls[-1])
            if ds:
                assert 'file_pixel' in json.dumps(calls[-1])
            else:
                assert PNG_B64 in json.dumps(calls[-1])
            assert not errors,errors
            last_answer=nxt
            print('PASS',name,'auth, image upload, efforts, search on/off, SSE, memory, summary, multi-turn')
        assert 'byok-shared-history' in page.evaluate('indexedDB.databases().then(d=>d.map(x=>x.name))')
        assert page.evaluate("""async()=>{
          const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('byok-shared-history');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
          try{return await new Promise((resolve,reject)=>{const r=db.transaction('sessions').objectStore('sessions').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}
        }""")==3
        page.locator('main').get_by_role('button',name='DeepSeek',exact=True).click()
        page.wait_for_url(SITE+'?provider=deepseek')
        page.locator('main textarea').wait_for()
        assert page.evaluate("localStorage.getItem('chat-demo:api-key')")=='test-DeepSeek'
        assert not page.locator('input[type=password]').count()
        see('Kimi回答'+str(last_answer))
        name,db,origin,model,levels=PROFILES[0]
        ds=True
        is_kimi=False
        key='test-DeepSeek'
        calls.clear()
        send('换成 DeepSeek 继续')
        see('DeepSeek回答1')
        assert 'Kimi回答'+str(last_answer) in str(calls[-1])
        assert 'file_pixel' in str(calls[-1])
        assert PNG_URL not in str(calls[-1])
        # Switch back from DS to each provider in the same chat.
        for target in (1,2):
            name,db,origin,model,levels=PROFILES[target]
            ds=False
            is_kimi=target==2
            key='test-'+name
            calls.clear()
            page.locator('main').get_by_role('button',name=name,exact=True).click()
            page.wait_for_url(SITE+'?provider='+name.lower())
            see('DeepSeek回答1')
            send('继续跨模型对话')
            see(name+'跨模型回复')
            serialized=json.dumps(calls[-1],ensure_ascii=False)
            assert 'DeepSeek回答1' in serialized
            assert PNG_B64 in serialized
            assert 'file_pixel' not in serialized and 'deepseek_web_search' not in serialized
        assert not errors,errors
        for width in (360,390,820,1280):
            page.set_viewport_size(dict(width=width,height=800))
            page.wait_for_timeout(220)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            rect=button('发送').bounding_box()
            assert rect and rect['x']+rect['width']<=width
        print('PASS shared history, active chat, cross-provider image context, credentials and layout')
        def editor(tab):
            tab.get_by_role('button',name='设置',exact=True).click()
            tab.get_by_role('tab',name='通用设置').click()
            field=tab.locator('#global-memory')
            field.wait_for()
            return field
        first=editor(page)
        assert first.input_value()==shared
        other=page.context.new_page()
        other.set_default_timeout(5000)
        other.route('**/*',lambda r: r.continue_() if r.request.url.startswith('file:') else r.abort())
        other.goto(SITE+'?provider=kimi')
        second=editor(other)
        assert second.input_value()==shared
        first.fill('更新后的偏好')
        button('保存记忆').click()
        other.wait_for_function("document.querySelector('#global-memory').value==='更新后的偏好'")
        second.fill('')
        other.get_by_role('button',name='保存记忆').click()
        page.wait_for_function("document.querySelector('#global-memory').value===''")
        page.goto(SITE+'?provider=minimax')
        assert editor(page).input_value()==''
        assert page.evaluate("localStorage.getItem('chat-demo:global-memory')")=='📌 旧偏好'
        assert not errors,errors
        print('PASS shared memory migration, deduplication, cross-tab edits, clear and reload')

        page.goto(SITE+'?provider=minimax')
        page.set_viewport_size(dict(width=390,height=844))
        page.wait_for_timeout(220)
        slider=page.get_by_role('slider')
        slider.wait_for()
        slider.scroll_into_view_if_needed()
        slider.focus()
        slider.press('Home')
        assert slider.input_value()=='0'
        box=slider.bounding_box()
        assert box and box['width']>=72
        cdp=context.new_cdp_session(page)
        cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':1})
        x0,x1=box['x']+9,box['x']+box['width']-9
        y=box['y']+box['height']/2
        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x0,'y':y,'id':1}]})
        for step in range(1,6):
            cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x0+(x1-x0)*step/5,'y':y,'id':1}]})
        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        assert slider.input_value()=='3',slider.input_value()
        page.reload()
        slider=page.get_by_role('slider')
        slider.wait_for()
        assert slider.input_value()=='3'
        assert not errors,errors
        print('PASS continuous slider drag with mouse and touch, persisted level')
    except Exception:
        print(page.locator('body').inner_text()[-550:],errors)
        raise


def migration(browser):
    page=browser.new_page(locale='zh-CN')
    page.set_default_timeout(6000)
    page.route('**/*',lambda r:r.continue_() if r.request.url.startswith('file:') else r.abort())
    # Seed the original databases before loading the updated application.
    page.goto(SITE.replace('index.html','deepseek.html'))
    page.evaluate("""async profiles=>{
      for(const [name,dbName,origin,model] of profiles){
        localStorage.setItem(dbName+':api-key','test-'+name);
        const db=await new Promise((resolve,reject)=>{
          const r=indexedDB.open(dbName,11);
          r.onupgradeneeded=()=>{
            for(const store of ['sessions','sessionSummaries','files','sessionsStaging','filesStaging'])
              r.result.createObjectStore(store,{keyPath:'id'});
            r.transaction.objectStore('sessionSummaries').createIndex('fileIds','fileIds',{multiEntry:true});
          };
          r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
        });
        const done=new Promise((resolve,reject)=>{
          const tx=db.transaction(['sessions','sessionSummaries','files'],'readwrite');
          const time=Date.now();
          const user={id:'u',role:'user',content:'旧问题 '+name,createdAt:time,parentId:null,selectedChildId:'a',
            files:[{id:'identical-file',name:'old.png',isImage:true,size:1,mimeType:'image/png',serverId:'legacy-file'}]};
          const assistant={id:'a',role:'assistant',model,createdAt:time,parentId:'u',selectedChildId:null,
            status:'done',stopReason:'end_turn',blocks:[{type:'text',text:'旧答案 '+name}]};
          const title='旧会话 '+name;
          tx.objectStore('sessions').put({id:'identical-chat',title,createdAt:time,updatedAt:time,rootMessageId:'u',messages:[user,assistant]});
          tx.objectStore('sessionSummaries').put({id:'identical-chat',title,createdAt:time,updatedAt:time,fileIds:['identical-file']});
          tx.objectStore('files').put({id:'identical-file',blob:new Blob([name],{type:'image/png'})});
          tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
        });
        await done;db.close();
      }
    }""",PROFILES)
    page.goto(SITE+'?provider=deepseek')
    for name,*_ in PROFILES:
        page.get_by_text('旧会话 '+name,exact=True).first.wait_for()
    page.get_by_text('旧会话 MiniMax',exact=True).first.click()
    page.get_by_text('旧答案 MiniMax',exact=True).first.wait_for()
    page.locator('main').get_by_role('button',name='Kimi',exact=True).click()
    page.wait_for_url(SITE+'?provider=kimi')
    page.get_by_text('旧答案 MiniMax',exact=True).first.wait_for()
    assert page.evaluate("""async()=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(BYOK.historyDB);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
      const get=store=>new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
      try{
        const [sessions,files,markers]=await Promise.all(['sessions','files','migrations'].map(get));
        const contents=await Promise.all(files.map(f=>f.blob.text()));
        return sessions.length===3 && new Set(sessions.map(s=>s.id)).size===3 &&
          sessions.every(s=>files.some(f=>f.id===s.messages[0].files[0].id)) &&
          contents.sort().join(',')==='DeepSeek,Kimi,MiniMax' && markers.length===3;
      }finally{db.close()}
    }""")
    page.reload()
    page.get_by_text('旧答案 MiniMax',exact=True).first.wait_for()
    for name,*_ in PROFILES:
        page.get_by_text('旧会话 '+name,exact=True).first.wait_for()
    assert page.evaluate("""async()=>{
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(BYOK.historyDB);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
      try{return await new Promise((resolve,reject)=>{const r=db.transaction('sessions').objectStore('sessions').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}
    }""")==3
    page.close()
    print('PASS migration of three old databases, colliding IDs, image blobs, reload and selection')


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome')
        try:
            run(browser)
            migration(browser)
        finally:
            browser.close()
