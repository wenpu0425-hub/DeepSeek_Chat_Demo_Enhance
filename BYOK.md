# BYOK Chat 三平台版

打开 `index.html`，在输入框上方或「设置 → 数据管理」选择平台，填写该平台的国内站 API Key。无需运行构建工具。发布静态站时须保留 `static` 目录和原许可证。

| 模型 | 思考档位 | 智能搜索 |
| --- | --- | --- |
| DS Flash | Off / Low / High / Max | DS 原生联网工具 |
| MiniMax M4 | Low / Medium / High / Max | Messages 服务端搜索 |
| Kimi K3.1 Pro | Low / High / Max | Responses 服务端搜索 |

思考强度滑杆支持鼠标和触屏拖动，向右拖动会调高档位。三家均可在输入框上传图片：MiniMax 支持 JPEG、PNG、GIF、WebP，Kimi 另支持 BMP、HEIC、HEIF；MiniMax 和 Kimi 单张图片不超过 10 MB。

打开「智能搜索」后，模型按需检索。点击回答中的网页数量查看来源。搜索和模型调用可能分别计费。MiniMax 返回 `pause_turn` 时页面最多自动追加一次请求。平台未触发搜索时，回答不会显示搜索记录。

## 记忆命中

三家在同一浏览器、同一站点内共享记忆。手机和电脑各自保存，设备间不自动同步。打开「设置 → 通用设置 → 全局记忆」，每行写一条。也可以在输入框发 `/remember 我正在学习日语`。

- 常驻记忆每轮都发给当前平台。把光标放到目标行，点「切换当前行常驻」再保存，或写成 `📌 用中文简短回答`。
- 普通记忆按当前问题在本机匹配，最多取 4 条。点回答上方的「已命中」查看实际选中的记忆。没有配置记忆时不显示。历史只记录引用，原文编辑或移除后，旧回答中会显示变更提示。已经出现在聊天正文或摘要里的信息可能仍保留在上下文里。
- 有普通记忆时，页面从本站加载中文 BGE 小型模型和 ONNX Runtime，静态文件共约 46 MB。可在设置查看进度。HTTPS 下浏览器会尝试缓存模型分块，清理站点数据或存储空间不足时可能重新下载。省流量模式下可点「加载模型」手动启动。
- 模型加载中、不可用或匹配超时会自动用关键词。语义匹配也会误选或漏选，重要约束建议设为常驻。手机触屏键盘回车换行，点发送按钮提交。

## 存储与隐私
- 首次使用统一版时按 DS、MiniMax、Kimi 的顺序合并旧记忆，整份相同的只保留一份。旧存储不改动。合并超过 8000 字符时保留全文，修改或追加前请先精简到限额内。单平台旧入口仍使用自己的旧记忆。
- 三家共享聊天列表，密钥及思考、搜索偏好按平台分别保存。切换时恢复当前对话，发送消息时将相关历史上下文交给新选中的平台。处理未发送草稿后再切换，生成过程中请先按停止。
- 首次升级会将原三套聊天数据库及附件一次性迁入共享数据库，原记录保留。切换模型时会转换兼容的图片，无法传给新模型的历史附件会在上下文中注明。导入 ZIP 或删除全部对话会影响整个共享列表。旧 DS 单平台入口 `deepseek.html` 仍使用其原独立数据库。
- 用 `/compress` 压缩较早的对话，调用当前平台模型，不开启搜索。浏览器可能按文件路径区分本地文件存储。
- 密钥以明文保存在浏览器 localStorage。同源脚本可以读到这些数据。请在可信设备和站点使用个人密钥，不要将密钥写入代码或提交到仓库。
- 语音、非图片附件和历史 ZIP 导入保留在 DS 模式。三家均可导出历史。

## 开发与验证

`static/js/providers.js` 负责平台选择、请求限制、图片校验与读取、滑杆拖动、流式事件转换与搜索结果。原始静态包 `static/js/main.7c4ddc9d.js` 保持原样。`build-byok.cjs` 将原包适配为 `static/js/byok.js`，上游文件哈希与预期不符时停止。

- `node build-byok.cjs` 只在内存中预演生成。
- `node build-byok.cjs --check` 检查生成文件是否一致。
- `node build-byok.cjs --write` 只在目标文件不存在时创建。
- `python -X utf8 test-byok.py` 需要 Python Playwright 和 Chrome。测试使用模拟响应，外部请求被拦截。不能代替有效密钥的实际计费调用。
- `python -X utf8 test-memory.py` 用移动端模拟、真实本地向量计算和模拟聊天验证选取、提示、缓存与失败回退。
- `static/js/memory.js` 使用独立 Web Worker 和单线程 WASM。发布必须带上 `static/memory/`。资源来自 [BGE-small-zh-v1.5 量化版](https://huggingface.co/Xenova/bge-small-zh-v1.5) 和 [ONNX Runtime Web](https://www.npmjs.com/package/onnxruntime-web/v/1.17.3)，许可见 `static/memory/LICENSES.txt`。`pack-memory.py` 仅用于复现资源，正常使用无需运行。

接口资料可查阅 [DS](https://api-docs.deepseek.com/zh-cn/)、[MiniMax 服务端工具](https://platform.minimaxi.com/docs/guides/server-tools) 和 [Kimi Responses](https://platform.kimi.com/docs/api/responses)。
