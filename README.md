# DeepSeek Chat Demo 增强版 · BYOK Chat

[打开在线版](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/) · [English](README.en.md) · [部署与测试](BYOK.md)

基于 [DeepSeek 官方 Chat Demo](https://github.com/deepseek-ai/chat-demo) 的个人增强版。本次更新沿用原项目和网址，在同一页面加入 MiniMax 和 Kimi。使用自己的 API Key，浏览器直接请求所选平台，无需自建后端。

## 快速开始

1. 打开在线版，或下载完整项目，解压后打开 `index.html`。
2. 在输入框上方或「设置 → 数据管理」选择平台，填写对应平台的国内站 API Key。
3. 拖动思考强度滑杆选择档位，按需开启「智能搜索」。手机上回车换行，点发送按钮提交。

| 模型 | 思考强度 | 联网搜索 | 图片上传 |
| --- | --- | --- | --- |
| DeepSeek Flash | Off / Low / High / Max | 支持 | 支持 |
| MiniMax M4 | Low / Medium / High / Max | 支持 | 支持 |
| Kimi K3.1 Pro | Low / High / Max | 支持 | 支持 |

思考强度滑杆支持鼠标和触屏拖动，向右拖动会调高档位。三家均可在输入框上传图片并提问。MiniMax 支持 JPEG、PNG、GIF、WebP，Kimi 另支持 BMP、HEIC、HEIF；MiniMax 和 Kimi 单张图片不超过 10 MB。开启搜索后，模型自行判断是否检索。点击回答中的网页数量查看来源。模型调用和搜索可能分别计费。语音、其他文件和历史 ZIP 导入目前仅在 DeepSeek 模式提供。

## 让模型记住什么

三家共享同一份全局记忆和聊天列表，API Key 按平台分别保存。切换平台后仍可在当前对话中继续聊天，请先处理未发送的草稿。续聊时已有的相关上下文会发送给新选中的平台。

在「设置 → 通用设置 → 全局记忆」中每行写一条，也可以在聊天框发送以下命令。

```text
/remember 📌 请用中文简短回答
/remember 我正在学习日语
```

- **常驻记忆**以 📌 开头，每轮都会发送。其他记忆由浏览器根据当前问题选取，最多 4 条。展开回答上方的「已命中」即可核对。
- **语义匹配**在本机运行。首次使用普通记忆时需加载约 46 MB 的静态资源。加载中、超时或浏览器不支持时自动使用关键词匹配。重要约束建议设为常驻。
- **对话压缩**可通过 `/compress` 调用当前模型生成摘要。后续请求使用摘要和近期原文，完整对话仍可查看。

## 从旧版升级

同一浏览器和站点下，首次打开新版会合并各平台的旧记忆、对话和附件，保留原存储。**使用新平台前，请检查续聊内容和共享记忆中是否有不希望发送给该平台的信息。** 仍可打开 [原 DeepSeek 单平台版](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/deepseek.html)，该入口沿用独立的旧数据库。

密钥以明文存储在浏览器的 `localStorage`，同源脚本可以读取。请只在可信设备和站点使用。手机和电脑不会自动同步。部署时请完整保留 `static/` 和许可证，切勿将密钥写入仓库。

## 许可证

[MIT](LICENSE)，保留上游 DeepSeek 版权声明。另见[本地模型与运行库许可](static/memory/LICENSES.txt)。
