const OPENAI_ENDPOINT = "https://api.openai.com/v1/responses";
const OPENAI_API_KEY =
  "sk-xxxxx";
const OPENAI_MODEL = "gpt-5-nano-2025-08-07";

const DEFAULT_SETTINGS = {
  model: OPENAI_MODEL,
  systemPrompt:
    "あなたはSaaSのチャットボットです。\n" +
    "回答は日本語で簡潔に、根拠がある範囲で行ってください。\n" +
    "画面情報が与えられた場合はそれを参照し、不足している場合は不足していると明示し、確認質問をしてください。",
  contextItems: [],
  panelWidth: 360,
  storeConversation: false
};

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const toSet = {};
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (stored[key] === undefined) {
      toSet[key] = value;
    }
  }
  if (Object.keys(toSet).length > 0) {
    await chrome.storage.local.set(toSet);
  }
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" }, () => {
    void chrome.runtime.lastError;
  });
});

chrome.commands.onCommand.addListener((command) => {
  if (command !== "toggle-chat") return;
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id) return;
    chrome.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" }, () => {
      void chrome.runtime.lastError;
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return;

  if (message.type === "OPEN_OPTIONS") {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === "OPENAI_REQUEST") {
    handleOpenAIRequest(message.payload)
      .then((result) => sendResponse(result))
      .catch((error) => {
        sendResponse({ ok: false, error: error?.message || "OpenAI API request failed." });
      });
    return true;
  }
});

async function handleOpenAIRequest(payload) {
  const { userMessage, contextText, history } = payload || {};

  const settings = await chrome.storage.local.get(["systemPrompt", "storeConversation"]);

  const input = [];
  const systemPrompt = settings.systemPrompt || DEFAULT_SETTINGS.systemPrompt;
  if (systemPrompt) {
    input.push({ role: "developer", content: systemPrompt });
  }
  if (contextText) {
    input.push({
      role: "developer",
      content: `現在の画面から取得した情報（必要に応じて参照）:\n${contextText}`
    });
  }
  if (Array.isArray(history)) {
    for (const item of history) {
      if (item && typeof item.role === "string" && typeof item.content === "string") {
        input.push({ role: item.role, content: item.content });
      }
    }
  }
  if (typeof userMessage === "string") {
    input.push({ role: "user", content: userMessage });
  }

  const response = await fetch(OPENAI_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      input,
      store: settings.storeConversation === true ? true : false
    })
  });

  let data;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }

  if (!response.ok) {
    return {
      ok: false,
      error:
        data?.error?.message ||
        `OpenAI API error: ${response.status} ${response.statusText}`
    };
  }

  const text = extractOutputText(data);
  return { ok: true, text, raw: data };
}

function extractOutputText(data) {
  if (!data) return "";
  if (typeof data.output_text === "string") return data.output_text;

  const output = Array.isArray(data.output) ? data.output : [];
  const parts = [];

  for (const item of output) {
    if (item?.type === "message") {
      const content = Array.isArray(item.content) ? item.content : [];
      for (const entry of content) {
        if (entry?.type === "output_text" && typeof entry.text === "string") {
          parts.push(entry.text);
        }
      }
    }
  }

  return parts.join("\n").trim();
}
