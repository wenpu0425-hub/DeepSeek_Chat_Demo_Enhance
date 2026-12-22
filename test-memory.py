"""Real WASM and local assets, synthetic chat SSE. No external services."""
from pathlib import Path
import json
import runpy
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
PROFILE = runpy.run_path(str(ROOT/'test-byok.py'))
HOST = 'https://byok.test/'
MEM = '📌 用中文简短回答\n我是东南大学的学生\n我正在学习日语\n我的科研方向是语义通信\n我用 Premiere 剪辑视频\n我家里养了一只猫\n我对花生过敏'


def exercise(browser, mode, screenshot=None):
    ctx=browser.new_context(locale='zh-CN', viewport={'width':390,'height':800}, is_mobile=True,
                            has_touch=True, device_scale_factor=1, service_workers='block')
    page=ctx.new_page()
    page.set_default_timeout(6500)
    page.add_init_script("""if (!localStorage.getItem('chat-demo:api-key')) {
      localStorage.setItem('chat-demo:api-key','fake-key');
      localStorage.setItem('byok:global-memory',%s);
    }""" % json.dumps(MEM))
    errors,requests,parts=[],[],[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda m:print(m.text[:120]) if 'embedding unavailable' in m.text else None)
    def intercept(route):
        req=route.request
        resource=urlsplit(req.url).path
        if req.url.startswith('file:'):
            return route.continue_()
        if req.url.startswith(HOST):
            if '/memory/' in resource and resource!='/static/memory/engine.js':
                parts.append(resource)
                if mode=='failure':
                    return route.abort()
            target=(ROOT/resource.lstrip('/')).resolve()
            if ROOT not in target.parents or not target.is_file():
                return route.fulfill(status=404,body='')
            return route.fulfill(path=target)
        if req.url=='https://api.deepseek.com/anthropic/v1/messages':
            requests.append(req.post_data_json)
            events=PROFILE['anthropic'](True,False,'可以。我们先看一个简短的例子。')
            data=''.join('event: '+e['type']+'\ndata: '+json.dumps(e,ensure_ascii=False)+'\n\n' for e in events)
            return route.fulfill(content_type='text/event-stream',body=data)
        errors.append('Unexpected request '+req.url[:100])
        return route.abort()
    page.route('**/*',intercept)
    def wait_model():
        phase='fallback' if mode=='failure' else 'ready'
        page.wait_for_function('p=>BYOKMemory.phase===p',arg=phase,timeout=60000)
    try:
        page.goto((ROOT/'index.html').as_uri() if mode=='file' else HOST+'index.html')
        wait_model()
        if mode=='cache':
            assert len(parts)==12,parts
            page.reload()
            wait_model()
            assert len(parts)==12,'Model downloaded twice'
        box=page.locator('main textarea')
        send=page.get_by_role('button',name='发送',exact=True)
        for w in [320,360,375,390,430]:
            page.set_viewport_size(dict(width=w,height=760))
            page.wait_for_timeout(180)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            for selector in ['.byok-group','.functionRow-ed6f47','.toggles-ed6f47']:
                elem=page.locator('main '+selector).first
                assert elem.evaluate('e=>e.scrollWidth<=e.clientWidth+1'),(w,selector)
            r=send.bounding_box()
            assert r and r['x']+r['width']<=w and r['height']>=38
        page.set_viewport_size(dict(width=390,height=800))
        box.tap()
        box.fill('换行验证')
        box.press('Enter')
        assert '\n' in box.input_value() and not requests
        box.fill('日语怎么入门？' if mode=='failure' else '帮我翻译这段日文')
        send.tap()
        page.locator('details.recall summary').first.tap()
        hits=page.locator('details.recall[open] li').all_text_contents()
        assert len(hits)==2 and '我正在学习日语' in hits and '用中文简短回答' in hits[0],hits
        prompt=requests[-1]['system']
        assert '我正在学习日语' in prompt and '用中文简短回答' in prompt
        assert all(x not in prompt for x in ['花生','研究','语义通信','东南大学','剪辑视频','养了一只猫'])
        assert ('关键词' if mode=='failure' else '本地语义') in page.locator('.recall-mode').first.inner_text()
        page.get_by_text('可以。我们先看一个简短的例子。',exact=True).first.wait_for()
        if screenshot:
            screenshot(page)
        page.locator('details.recall summary').first.tap()
        assert not page.locator('details.recall[open]').count()
        box.tap()
        page.set_viewport_size(dict(width=390,height=430))
        box.fill('明天南京会下雨吗')
        send.tap()
        page.locator('details.recall').nth(1).wait_for()
        assert '用中文简短回答' in requests[-1]['system'] and '学习日语' not in requests[-1]['system']
        assert not errors,errors
        print('PASS',mode,'parts',len(parts),'viewport, native touch, semantic/keyword selection, details and follow-up')
    except Exception:
        print('TEST',mode,errors,parts,page.locator('body').inner_text()[-420:])
        raise
    finally:
        ctx.close()


if __name__=='__main__':
    with sync_playwright() as pw:
        chrome=pw.chromium.launch(channel='chrome')
        try:
            for mode in ('file','cache','failure'):
                exercise(chrome,mode)
        finally:
            chrome.close()
