const ROOT_ID = "salesbot-root";
const MAX_ITEM_CHARS = 1200;
const MAX_TOTAL_CHARS = 4000;

if (!document.getElementById(ROOT_ID)) {
  initializeSalesBot();
}

function initializeSalesBot() {
  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.classList.add("sb-collapsed");

  root.innerHTML = `
    <div class="sb-panel" role="complementary" aria-label="SalesBot chat">
      <div class="sb-resizer" title="ドラッグして幅を変更"></div>
      <div class="sb-header">
        <div class="sb-title">SalesBot</div>
        <div class="sb-actions">
          <button class="sb-icon-btn" data-action="settings" title="設定">⚙</button>
          <button class="sb-icon-btn" data-action="minimize" title="折りたたむ">—</button>
        </div>
      </div>
      <div class="sb-messages" role="log" aria-live="polite"></div>
      <div class="sb-input">
        <textarea class="sb-textarea" rows="2" placeholder="メッセージを入力"></textarea>
        <button class="sb-send" type="button">送信</button>
      </div>
      <div class="sb-footer-note">Enterで送信 / Shift+Enterで改行</div>
    </div>
    <button class="sb-tab" type="button">SalesBot</button>
  `;

  document.documentElement.appendChild(root);

  const panel = root.querySelector(".sb-panel");
  const resizer = root.querySelector(".sb-resizer");
  const messagesEl = root.querySelector(".sb-messages");
  const textarea = root.querySelector(".sb-textarea");
  const sendButton = root.querySelector(".sb-send");
  const tabButton = root.querySelector(".sb-tab");

  const history = [];
  let isSending = false;
  let isComposing = false;

  loadPanelWidth(root);

  root.addEventListener("click", (event) => {
    const action = event.target?.getAttribute?.("data-action");
    if (!action) return;
    if (action === "minimize") {
      togglePanel(root, true);
    }
    if (action === "settings") {
      chrome.runtime.sendMessage({ type: "OPEN_OPTIONS" });
    }
  });

  tabButton.addEventListener("click", () => {
    togglePanel(root, false);
    textarea.focus();
  });

  sendButton.addEventListener("click", () => {
    sendMessage();
  });

  textarea.addEventListener("compositionstart", () => {
    isComposing = true;
  });

  textarea.addEventListener("compositionend", () => {
    isComposing = false;
  });

  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      if (isComposing || event.isComposing || event.keyCode === 229) {
        return;
      }
      event.preventDefault();
      sendMessage();
    }
  });

  textarea.addEventListener("input", () => {
    autoResize(textarea);
  });

  setupResizer(root, resizer);

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "TOGGLE_PANEL") {
      togglePanel(root);
    }
  });

  function togglePanel(targetRoot, forceCollapse) {
    const shouldCollapse =
      typeof forceCollapse === "boolean"
        ? forceCollapse
        : !targetRoot.classList.contains("sb-collapsed");

    if (shouldCollapse) {
      targetRoot.classList.add("sb-collapsed");
    } else {
      targetRoot.classList.remove("sb-collapsed");
    }
  }

  function autoResize(element) {
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }

  async function sendMessage() {
    if (isSending) return;
    const text = textarea.value.trim();
    if (!text) return;

    appendMessage(text, "sb-user");
    history.push({ role: "user", content: text });

    textarea.value = "";
    autoResize(textarea);

    const loadingEl = appendMessage("回答を生成中...", "sb-system");
    isSending = true;
    sendButton.disabled = true;

    const { contextItems } = await chrome.storage.local.get("contextItems");
    const contextText = buildContextText(contextItems || []);
    const requestHistory = history.slice(-10);

    try {
      const response = await sendRuntimeMessage({
        type: "OPENAI_REQUEST",
        payload: {
          userMessage: text,
          contextText,
          history: requestHistory
        }
      });

      loadingEl.remove();

      if (!response?.ok) {
        appendMessage(response?.error || "エラーが発生しました。", "sb-system");
        return;
      }

      const reply = response.text || "(応答が空でした)";
      appendMessage(reply, "sb-assistant");
      history.push({ role: "assistant", content: reply });
    } catch (error) {
      loadingEl.remove();
      appendMessage("通信に失敗しました。", "sb-system");
    } finally {
      isSending = false;
      sendButton.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  function appendMessage(text, className) {
    const bubble = document.createElement("div");
    bubble.className = `sb-message ${className}`;
    bubble.textContent = text;
    messagesEl.appendChild(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return bubble;
  }

  function buildContextText(items) {
    if (!Array.isArray(items) || items.length === 0) return "";

    let total = 0;
    const lines = [];

    for (const item of items) {
      const name = (item?.name || "項目").trim() || "項目";
      const xpath = (item?.xpath || "").trim();

      if (!xpath) {
        lines.push(`${name}: (XPath未設定)`);
        continue;
      }

      let value = resolveXPath(xpath);
      if (!value) {
        lines.push(`${name}: (取得できませんでした)`);
        continue;
      }

      value = value.trim();
      if (value.length > MAX_ITEM_CHARS) {
        value = `${value.slice(0, MAX_ITEM_CHARS)}...`;
      }

      if (total + value.length > MAX_TOTAL_CHARS) {
        const available = Math.max(0, MAX_TOTAL_CHARS - total);
        value = `${value.slice(0, available)}...`;
      }

      total += value.length;
      lines.push(`${name}: ${value}`);

      if (total >= MAX_TOTAL_CHARS) break;
    }

    return lines.join("\n");
  }

  function resolveXPath(xpath) {
    try {
      const result = document.evaluate(
        xpath,
        document,
        null,
        XPathResult.ANY_TYPE,
        null
      );

      switch (result.resultType) {
        case XPathResult.STRING_TYPE:
          return result.stringValue;
        case XPathResult.NUMBER_TYPE:
          return String(result.numberValue);
        case XPathResult.BOOLEAN_TYPE:
          return String(result.booleanValue);
        case XPathResult.UNORDERED_NODE_ITERATOR_TYPE:
        case XPathResult.ORDERED_NODE_ITERATOR_TYPE: {
          const values = [];
          let node = result.iterateNext();
          while (node) {
            values.push(extractNodeValue(node));
            node = result.iterateNext();
          }
          return values.filter(Boolean).join(" / ");
        }
        case XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE:
        case XPathResult.ORDERED_NODE_SNAPSHOT_TYPE: {
          const values = [];
          for (let i = 0; i < result.snapshotLength; i += 1) {
            values.push(extractNodeValue(result.snapshotItem(i)));
          }
          return values.filter(Boolean).join(" / ");
        }
        default:
          return "";
      }
    } catch (error) {
      return "";
    }
  }

  function extractNodeValue(node) {
    if (!node) return "";
    if (node.nodeType === Node.ATTRIBUTE_NODE) {
      return node.value || "";
    }
    return node.textContent || "";
  }
}

async function loadPanelWidth(root) {
  const { panelWidth } = await chrome.storage.local.get("panelWidth");
  if (Number.isFinite(panelWidth)) {
    root.style.setProperty("--sb-width", `${panelWidth}px`);
  }
}

function setupResizer(root, resizer) {
  if (!resizer) return;
  let startX = 0;
  let startWidth = 0;
  let isDragging = false;

  const onMouseMove = (event) => {
    if (!isDragging) return;
    const delta = startX - event.clientX;
    const maxWidth = Math.min(window.innerWidth * 0.6, 720);
    const newWidth = clamp(startWidth + delta, 280, maxWidth);
    root.style.setProperty("--sb-width", `${newWidth}px`);
  };

  const onMouseUp = async () => {
    if (!isDragging) return;
    isDragging = false;
    document.removeEventListener("mousemove", onMouseMove);
    document.removeEventListener("mouseup", onMouseUp);

    const width = parseInt(
      getComputedStyle(root).getPropertyValue("--sb-width"),
      10
    );
    if (Number.isFinite(width)) {
      await chrome.storage.local.set({ panelWidth: width });
    }
  };

  resizer.addEventListener("mousedown", (event) => {
    isDragging = true;
    startX = event.clientX;
    startWidth = parseInt(
      getComputedStyle(root).getPropertyValue("--sb-width"),
      10
    );
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  });
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(response);
    });
  });
}
