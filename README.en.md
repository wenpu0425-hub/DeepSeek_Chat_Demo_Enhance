# DeepSeek Chat Demo Enhanced · BYOK Chat

[Open the app](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/) · [简体中文](README.md) · [Deployment and tests in Chinese](BYOK.md)

This update to the [official DeepSeek Chat Demo](https://github.com/deepseek-ai/chat-demo) extension adds MiniMax and Kimi at the existing site address. Bring your own API key. Your browser connects directly to the selected provider. No backend is required.

## Quick start

1. Open the app or download the full project, extract it and open `index.html`.
2. Choose a provider above the message box or under **Settings → Data**. Enter an API key for that provider’s mainland China endpoint.
3. Choose a reasoning level and enable search if needed. On touchscreens, Enter inserts a new line. Tap Send to submit.

| Model | Reasoning levels | Web search |
| --- | --- | --- |
| DeepSeek Flash | Off / Low / High / Max | Yes |
| MiniMax M4 | Low / Medium / High / Max | Yes |
| Kimi K3.1 Pro | Low / High / Max | Yes |

With search enabled, the model decides when to search. Select the page count in a reply to see sources. Providers may bill search and model usage separately. Attachments, voice features and ZIP history import are available only in DeepSeek mode.

## Memory and long conversations

All three providers share one memory list. API keys and chat histories stay separate. Switching providers reloads the page, so save any unsent drafts first.

Write one entry per line under **Settings → General → Global memory**, or send commands like these in chat.

```text
/remember 📌 Keep answers short
/remember I am learning Japanese
```

- **Pinned entries** start with 📌 and accompany every chat request. Your browser selects up to four other entries for the current question. Expand the memory count above a reply to see which entries were selected.
- **Semantic matching** runs locally with a Chinese embedding model. The first use of unpinned memory loads about 46 MB of assets. Keyword matching takes over during loading, after a timeout or on unsupported browsers. Pin essential instructions.
- **Conversation compression** uses `/compress` to ask the selected model to summarize older messages. Later requests include the summary and recent messages. The full transcript stays visible.

## Upgrading

On the same site and browser profile, the first launch merges existing memory lists and leaves the originals intact. **Review the shared list before using a new provider.** Selected entries are sent to that provider. The [original DeepSeek-only version](https://wenpu0425-hub.github.io/DeepSeek_Chat_Demo_Enhance/deepseek.html) remains available.

API keys are stored in plaintext in browser `localStorage`. Scripts on the same origin can read them. Use trusted devices and sites. Data does not sync automatically across devices. When deploying, include the entire `static/` directory and the licenses. Never commit API keys.

## License

[MIT](LICENSE), with the original DeepSeek copyright notice. See also the [model and runtime licenses](static/memory/LICENSES.txt).
