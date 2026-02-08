const DEFAULT_SYSTEM_PROMPT =
  "あなたはSaaSのチャットボットです。\n" +
  "回答は日本語で簡潔に、根拠がある範囲で行ってください。\n" +
  "画面情報が与えられた場合はそれを参照し、不足している場合は不足していると明示し、確認質問をしてください。";

const systemPromptInput = document.getElementById("system-prompt");
const storeConversationInput = document.getElementById("store-conversation");
const contextList = document.getElementById("context-list");
const addItemButton = document.getElementById("add-item");
const saveButton = document.getElementById("save");
const statusEl = document.getElementById("status");

addItemButton.addEventListener("click", () => {
  contextList.appendChild(createContextRow({ name: "", xpath: "" }));
});

saveButton.addEventListener("click", saveSettings);

loadSettings();

async function loadSettings() {
  const settings = await chrome.storage.local.get([
    "systemPrompt",
    "contextItems",
    "storeConversation"
  ]);

  systemPromptInput.value = settings.systemPrompt || DEFAULT_SYSTEM_PROMPT;
  storeConversationInput.checked = settings.storeConversation === true;

  contextList.innerHTML = "";
  const items = Array.isArray(settings.contextItems) ? settings.contextItems : [];

  if (items.length === 0) {
    contextList.appendChild(createContextRow({ name: "", xpath: "" }));
    return;
  }

  for (const item of items) {
    contextList.appendChild(
      createContextRow({ name: item?.name || "", xpath: item?.xpath || "" })
    );
  }
}

async function saveSettings() {
  const items = Array.from(contextList.querySelectorAll(".context-item"))
    .map((row) => {
      const nameInput = row.querySelector("input[name='name']");
      const xpathInput = row.querySelector("input[name='xpath']");
      return {
        name: nameInput?.value.trim() || "",
        xpath: xpathInput?.value.trim() || ""
      };
    })
    .filter((item) => item.name || item.xpath);

  await chrome.storage.local.set({
    systemPrompt: systemPromptInput.value.trim() || DEFAULT_SYSTEM_PROMPT,
    storeConversation: storeConversationInput.checked,
    contextItems: items
  });

  showStatus("保存しました");
}

function createContextRow(item) {
  const row = document.createElement("div");
  row.className = "context-item";

  const nameInput = document.createElement("input");
  nameInput.name = "name";
  nameInput.type = "text";
  nameInput.placeholder = "項目名";
  nameInput.value = item.name || "";

  const xpathInput = document.createElement("input");
  xpathInput.name = "xpath";
  xpathInput.type = "text";
  xpathInput.placeholder = "XPath (例: //h1)";
  xpathInput.value = item.xpath || "";

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "secondary";
  removeButton.textContent = "削除";
  removeButton.addEventListener("click", () => {
    row.remove();
  });

  row.appendChild(nameInput);
  row.appendChild(xpathInput);
  row.appendChild(removeButton);

  return row;
}

let statusTimeout = null;

function showStatus(message) {
  statusEl.textContent = message;
  if (statusTimeout) {
    window.clearTimeout(statusTimeout);
  }
  statusTimeout = window.setTimeout(() => {
    statusEl.textContent = "";
  }, 2000);
}
