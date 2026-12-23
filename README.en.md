# DeepSeek Chat Demo Enhanced · BYOK Chat

[Open the app](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/) · [简体中文](README.md) · [Deployment and tests in Chinese](BYOK.md)

This update to the [official DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) extension adds MiniMax and Kimi at the existing site address. Bring your own API key. Your browser connects directly to the selected provider. No backend is required.

## Quick start

1. Open the app or download the full project, extract it and open `index.html`.
2. Choose a provider above the message box or under **Settings → Data**. Enter an API key for that provider’s mainland China endpoint.
3. Drag the reasoning slider to choose a level and enable search if needed. On touchscreens, Enter inserts a new line. Tap Send to submit.

| Model | Reasoning levels | Web search | Image upload |
| --- | --- | --- | --- |
| DeepSeek Flash | Off / Low / High / Max | Yes | Yes |
| MiniMax M4 | Low / Medium / High / Max | Yes | Yes |
| Kimi K3.1 Pro | Low / High / Max | Yes | Yes |

The reasoning slider supports mouse and touch dragging; dragging right raises the level. All three providers accept images in the message box. MiniMax supports JPEG, PNG, GIF and WebP; Kimi also supports BMP, HEIC and HEIF. Images for MiniMax and Kimi must be 10 MB or smaller. With search enabled, the model decides when to search. Select the page count in a reply to see sources. Providers may bill search and model usage separately. Voice input, other files and ZIP history import remain DeepSeek-only.

## Memory and long conversations

All three providers share one memory list and one chat list. API keys remain provider-specific. Switching providers restores the current conversation so you can continue with the new model. Save any unsent drafts first. Relevant conversation context is sent to the newly selected provider.

Write one entry per line under **Settings → General → Global memory**, or send commands like these in chat.

```text
/remember 📌 Keep answers short
/remember I am learning Japanese
```

- **Pinned entries** start with 📌 and accompany every chat request. Your browser selects up to four other entries for the current question. Expand the memory count above a reply to see which entries were selected.
- **Semantic matching** runs locally with a Chinese embedding model. The first use of unpinned memory loads about 46 MB of assets. Keyword matching takes over during loading, after a timeout or on unsupported browsers. Pin essential instructions.
- **Conversation compression** uses `/compress` to ask the selected model to summarize older messages. Later requests include the summary and recent messages. The full transcript stays visible.

## Upgrading

On the same site and browser profile, the first launch merges existing memory lists, chats and attachments and leaves the originals intact. **Review your conversation and shared memory before continuing with a new provider.** The [original DeepSeek-only version](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/deepseek.html) remains available with its own legacy database.

API keys are stored in plaintext in browser `localStorage`. Scripts on the same origin can read them. Use trusted devices and sites. Data does not sync automatically across devices. When deploying, include the entire `static/` directory and the licenses. Never commit API keys.

## License

[MIT](LICENSE), with the original DeepSeek copyright notice. See also the [model and runtime licenses](static/memory/LICENSES.txt).
