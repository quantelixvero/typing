const STORAGE_KEY = "drx_learning_state_v1";

const defaultState = {
  theme: "light",
  language: "bn-BD",
  voiceSpeed: 1,
  history: []
};

let state = loadState();
let isLoading = false;
let latestAnswer = "";
let recognition = null;

const els = {
  body: document.body,
  themeToggle: document.getElementById("themeToggle"),
  languageSelect: document.getElementById("languageSelect"),
  voiceSpeedInput: document.getElementById("voiceSpeedInput"),
  questionInput: document.getElementById("questionInput"),
  micBtn: document.getElementById("micBtn"),
  sendBtn: document.getElementById("sendBtn"),
  speakAnswerBtn: document.getElementById("speakAnswerBtn"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  micStatus: document.getElementById("micStatus"),
  answerOutput: document.getElementById("answerOutput"),
  historyContainer: document.getElementById("historyContainer")
};

bootstrap();

function bootstrap() {
  renderSettings();
  applyTheme();
  bindEvents();
  renderHistory();
  setupSpeechRecognition();
}

function bindEvents() {
  els.themeToggle.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    persistState();
    applyTheme();
  });

  els.languageSelect.addEventListener("change", () => {
    state.language = els.languageSelect.value;
    persistState();
  });

  els.voiceSpeedInput.addEventListener("input", () => {
    state.voiceSpeed = Number(els.voiceSpeedInput.value);
    persistState();
  });

  els.micBtn.addEventListener("click", toggleVoiceTyping);
  els.sendBtn.addEventListener("click", askQuestion);

  els.questionInput.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      askQuestion();
    }
  });

  els.speakAnswerBtn.addEventListener("click", () => {
    if (!latestAnswer) {
      return;
    }
    speakText(latestAnswer);
  });

  els.clearHistoryBtn.addEventListener("click", () => {
    if (!state.history.length) {
      return;
    }
    const ok = window.confirm("Clear all history?");
    if (!ok) {
      return;
    }
    state.history = [];
    persistState();
    latestAnswer = "";
    els.answerOutput.textContent = "Your answer will appear here.";
    renderHistory();
  });
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...defaultState };
    }

    const parsed = JSON.parse(raw);
    const next = { ...defaultState, ...parsed };

    if (!["light", "dark"].includes(next.theme)) {
      next.theme = defaultState.theme;
    }
    if (!["bn-BD", "en-US"].includes(next.language)) {
      next.language = defaultState.language;
    }
    if (typeof next.voiceSpeed !== "number") {
      next.voiceSpeed = defaultState.voiceSpeed;
    }
    if (!Array.isArray(next.history)) {
      next.history = [];
    }

    return next;
  } catch {
    return { ...defaultState };
  }
}

function persistState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function renderSettings() {
  els.languageSelect.value = state.language;
  els.voiceSpeedInput.value = String(state.voiceSpeed);
}

function applyTheme() {
  els.body.setAttribute("data-theme", state.theme);
  els.themeToggle.textContent = state.theme === "dark" ? "White Mode" : "Dark Mode";
}

function setupSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    els.micBtn.disabled = true;
    els.micStatus.textContent = "Voice typing is not supported in this browser.";
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    els.micStatus.textContent = "Listening...";
    els.micBtn.textContent = "Stop Voice Typing";
    els.micBtn.dataset.listening = "true";
  };

  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || "";
    if (!transcript) {
      return;
    }
    const current = els.questionInput.value.trim();
    els.questionInput.value = current ? `${current} ${transcript}` : transcript;
  };

  recognition.onerror = (event) => {
    els.micStatus.textContent = `Mic error: ${event.error || "unknown"}`;
  };

  recognition.onend = () => {
    els.micStatus.textContent = "Mic is idle.";
    els.micBtn.textContent = "Start Voice Typing";
    els.micBtn.dataset.listening = "false";
  };
}

function toggleVoiceTyping() {
  if (!recognition) {
    return;
  }

  try {
    if (els.micBtn.dataset.listening === "true") {
      recognition.stop();
      return;
    }
    recognition.lang = state.language;
    recognition.start();
  } catch {
    els.micStatus.textContent = "Unable to start mic right now.";
  }
}

async function askQuestion() {
  const question = els.questionInput.value.trim();
  if (!question || isLoading) {
    return;
  }

  isLoading = true;
  els.sendBtn.disabled = true;
  els.answerOutput.textContent = "Generating answer...";

  try {
    const response = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        language: state.language
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || "Failed to generate answer.");
    }

    const answer = String(payload.answer || "No answer returned.").trim();
    latestAnswer = answer;
    els.answerOutput.textContent = answer;

    state.history.unshift({
      id: createId(),
      question,
      answer,
      language: payload.language || state.language,
      createdAt: payload.createdAt || new Date().toISOString()
    });
    persistState();
    renderHistory();
  } catch (error) {
    els.answerOutput.textContent = error.message || "Could not generate answer.";
  } finally {
    isLoading = false;
    els.sendBtn.disabled = false;
  }
}

function renderHistory() {
  els.historyContainer.innerHTML = "";

  if (!state.history.length) {
    els.historyContainer.appendChild(createEmptyNode("No history yet."));
    return;
  }

  for (const record of state.history) {
    const item = document.createElement("article");
    item.className = "history-item";

    const time = document.createElement("p");
    time.className = "history-time";
    time.textContent = formatDate(record.createdAt);

    const q = document.createElement("p");
    q.className = "history-q";
    q.textContent = `Q: ${record.question}`;

    const a = document.createElement("p");
    a.className = "history-a";
    a.textContent = `A: ${trimText(record.answer, 280)}`;

    const actions = document.createElement("div");
    actions.className = "history-actions";

    const speakBtn = document.createElement("button");
    speakBtn.className = "ghost-btn";
    speakBtn.textContent = "Speak";
    speakBtn.addEventListener("click", () => {
      speakText(record.answer, record.language);
      latestAnswer = record.answer;
      els.answerOutput.textContent = record.answer;
    });

    const copyBtn = document.createElement("button");
    copyBtn.className = "ghost-btn";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", () => copyText(record.answer));

    actions.appendChild(speakBtn);
    actions.appendChild(copyBtn);

    item.appendChild(time);
    item.appendChild(q);
    item.appendChild(a);
    item.appendChild(actions);
    els.historyContainer.appendChild(item);
  }
}

function speakText(text, langOverride) {
  if (!text || !window.speechSynthesis) {
    return;
  }

  window.speechSynthesis.cancel();

  const lang = langOverride || state.language;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = state.voiceSpeed;

  const voices = window.speechSynthesis.getVoices();
  const prefix = lang.split("-")[0].toLowerCase();
  const voice = voices.find((v) =>
    String(v.lang || "").toLowerCase().startsWith(prefix)
  );
  if (voice) {
    utterance.voice = voice;
  }

  window.speechSynthesis.speak(utterance);
}

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
    return;
  }
  const tmp = document.createElement("textarea");
  tmp.value = text;
  document.body.appendChild(tmp);
  tmp.select();
  document.execCommand("copy");
  tmp.remove();
}

function createId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function createEmptyNode(text) {
  const div = document.createElement("div");
  div.className = "empty-state";
  div.textContent = text;
  return div;
}

function trimText(text, maxLen) {
  if (text.length <= maxLen) {
    return text;
  }
  return `${text.slice(0, maxLen)}...`;
}

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }
  return date.toLocaleString();
}

window.speechSynthesis.onvoiceschanged = () => {};
