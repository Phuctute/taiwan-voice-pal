const STORAGE_KEY = 'tw_voice_settings_v1';
const WS_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const SCENARIOS = [
  {
    id: 'free',
    label: '☕ Tự do',
    prompt:
      'Bạn là một người bạn thân người Đài Loan đang gọi điện tám chuyện đời thường ở Đài Bắc (ăn uống, thời tiết, cuối tuần đi đâu, chuyện công việc).'
  },
  {
    id: 'market',
    label: '🧋 Siêu thị / Chợ đêm',
    prompt:
      'Bạn đóng vai nhân viên cửa hàng tiện lợi (7-Eleven/FamilyMart) hoặc chủ quán ở chợ đêm Đài Loan, còn người dùng là khách đến mua đồ ăn, trà sữa, hỏi giá và thanh toán.'
  },
  {
    id: 'work',
    label: '💼 Công việc / Đồng nghiệp',
    prompt:
      'Bạn là đồng nghiệp thân thiện tại một công ty ở Đài Loan, đang trao đổi công việc hằng ngày, hỏi thăm tiến độ, rủ đi ăn trưa便當 hoặc uống cà phê.'
  },
  {
    id: 'clinic',
    label: '🏥 Khám bệnh',
    prompt:
      'Bạn là lễ tân phòng khám hoặc bác sĩ nhẹ nhàng ở Đài Loan, hỏi thăm triệu chứng, thẻ健保卡, dặn dò cách uống thuốc.'
  },
  {
    id: 'housing',
    label: '🏠 Thuê nhà / Đời sống',
    prompt:
      'Bạn là chủ nhà hoặc hàng xóm tốt bụng ở Đài Loan, trao đổi về tiền nhà, điện nước, đổ rác (追垃圾車), sửa đồ hoặc đi tàu điện MRT (捷運).'
  },
  {
    id: 'coach',
    label: '🎯 Sửa lỗi phát âm',
    prompt:
      'Bạn là gia sư tiếng Trung Đài Loan siêu dễ mến: nói chuyện tự nhiên, và mỗi khi người dùng nói câu chưa tự nhiên hoặc sai thanh điệu, nhẹ nhàng chỉnh lại bằng cách nói tự nhiên của người Đài Loan rồi hỏi tiếp.'
  }
];

const LEVEL_INSTRUCTIONS = {
  beginner:
    'Nói với tốc độ chậm rãi, dùng câu ngắn gọn, từ vựng HSK 1-3 / TOCFL A1-A2 thông dụng ở Đài Loan. Tránh thành ngữ khó.',
  natural:
    'Nói với tốc độ tự nhiên như người Đài Loan nói chuyện điện thoại hằng ngày, câu ngắn 1-3 câu mỗi lượt.',
  native:
    'Nói nhanh và tự nhiên hoàn toàn như người bản xứ Đài Loan trẻ tuổi, thoải mái dùng khẩu ngữ (真的假的、超扯、沒關係啦、好喔、對啊).'
};

const DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'gemini-4-live',
  thinkingLevel: 'minimal',
  voice: 'Aoede',
  level: 'natural',
  autoGreet: true,
  scenarioId: 'free',
  showTranscript: true
};

// DOM elements
const $ = (id) => document.getElementById(id);
const statusBadge = $('statusBadge');
const voiceOrb = $('voiceOrb');
const callStatusMain = $('callStatusMain');
const callStatusSub = $('callStatusSub');
const errorBanner = $('errorBanner');
const scenarioStrip = $('scenarioStrip');
const transcriptPanel = $('transcriptPanel');
const transcriptList = $('transcriptList');
const toggleTranscriptBtn = $('toggleTranscriptBtn');
const openSettingsBtn = $('openSettingsBtn');
const closeSettingsBtn = $('closeSettingsBtn');
const settingsModal = $('settingsModal');
const apiKeyInput = $('apiKeyInput');
const toggleKeyBtn = $('toggleKeyBtn');
const modelSelect = $('modelSelect');
const customModelInput = $('customModelInput');
const thinkingSelect = $('thinkingSelect');
const voiceSelect = $('voiceSelect');
const levelSelect = $('levelSelect');
const autoGreetInput = $('autoGreetInput');
const saveSettingsBtn = $('saveSettingsBtn');
const muteBtn = $('muteBtn');
const muteLabel = $('muteLabel');
const callBtn = $('callBtn');
const callIcon = $('callIcon');
const callLabel = $('callLabel');
const rescueBtn = $('rescueBtn');
const quickChips = document.querySelectorAll('.quick-chip');

// State
let settings = loadSettings();
let ws = null;
let isCallActive = false;
let isConnected = false;
let isMuted = false;

let captureCtx = null;
let micStream = null;
let micSource = null;
let workletNode = null;

let playCtx = null;
let nextPlayTime = 0;
const activeSources = new Set();
let orbDecayTimer = null;

let currentUserBubble = null;
let currentAiBubble = null;

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
    const oldDefaults = [
      'gemini-2.5-flash-native-audio-preview-12-2025',
      'gemini-3.1-flash-live-preview'
    ];
    if (!parsed.upgradedTo4 && oldDefaults.includes(parsed.model)) {
      parsed.model = DEFAULT_SETTINGS.model;
      parsed.upgradedTo4 = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    return parsed;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function buildSystemInstruction(scenarioId, level) {
  const scenario = SCENARIOS.find((s) => s.id === scenarioId) || SCENARIOS[0];
  const levelRule = LEVEL_INSTRUCTIONS[level] || LEVEL_INSTRUCTIONS.natural;

  return [
    'Bạn là người bạn bản xứ sống tại Đài Loan, đang gọi điện thoại voice trực tiếp với người dùng (người Việt đang sống ở Đài Loan muốn luyện giao tiếp tự nhiên).',
    'QUY TẮC BẮT BUỘC:',
    '1. Nói tiếng Trung Đài Loan (台灣國語) tự nhiên, thân thiện như người thật đang gọi điện; luôn dùng chữ Phồn thể (繁體中文) trong phụ đề.',
    '2. Dùng từ vựng thực tế ở Đài Loan (ví dụ: 捷運、超商、便當、公車、機車、不好意思、沒關係、真的假的) và các trợ từ ngữ khí tự nhiên của người Đài (啦、喔、耶、嘛、啊).',
    '3. Mỗi lượt trả lời thật ngắn gọn (1-3 câu), mở câu hỏi nhẹ để cuộc trò chuyện trôi chảy hai chiều. Không trả lời dài dòng như sách giáo khoa hay liệt kê gạch đầu dòng.',
    '4. CỨU HỘ SONG NGỮ VIỆT-TRUNG: Nếu người dùng nói tiếng Việt, hỏi cách nói một từ/câu, hoặc nói "bí từ / giúp với", hãy giải thích thật ngắn gọn bằng tiếng Việt (1 câu), đọc mẫu câu tiếng Trung Đài Loan tự nhiên để họ nhại theo, rồi tiếp tục mạch trò chuyện bằng tiếng Trung.',
    `5. MỨC ĐỘ: ${levelRule}`,
    `6. TÌNH HUỐNG: ${scenario.prompt}`
  ].join('\n');
}

// UI helpers
function renderScenarios() {
  scenarioStrip.innerHTML = '';
  for (const s of SCENARIOS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip ${settings.scenarioId === s.id ? 'active' : ''}`;
    btn.textContent = s.label;
    btn.addEventListener('click', () => {
      settings.scenarioId = s.id;
      saveSettings();
      renderScenarios();
      if (isConnected) {
        sendClientText(
          `我們現在換個新情境練習：${s.prompt} 請自然地用台灣國語開頭聊一句。`
        );
      }
    });
    scenarioStrip.appendChild(btn);
  }
}

function setOrbLevel(level) {
  document.documentElement.style.setProperty('--orb-level', Math.max(0, Math.min(1, level)).toFixed(3));
}

function setCallUI(state, mainText, subText) {
  voiceOrb.dataset.state = state;
  callStatusMain.textContent = mainText;
  if (subText !== undefined) callStatusSub.textContent = subText;

  if (state === 'idle') {
    statusBadge.textContent = 'Chưa gọi';
    statusBadge.className = 'status-badge';
    callBtn.classList.remove('hangup');
    callIcon.textContent = '📞';
    callLabel.textContent = 'Gọi';
    muteBtn.disabled = true;
    rescueBtn.disabled = true;
    quickChips.forEach((c) => (c.disabled = true));
    setOrbLevel(0);
  } else if (state === 'connecting') {
    statusBadge.textContent = 'Đang kết nối';
    statusBadge.className = 'status-badge connecting';
    callBtn.classList.add('hangup');
    callIcon.textContent = '📵';
    callLabel.textContent = 'Hủy';
    muteBtn.disabled = true;
    rescueBtn.disabled = true;
    quickChips.forEach((c) => (c.disabled = true));
  } else {
    statusBadge.textContent = 'Đang gọi';
    statusBadge.className = 'status-badge connected';
    callBtn.classList.add('hangup');
    callIcon.textContent = '📵';
    callLabel.textContent = 'Kết thúc';
    muteBtn.disabled = false;
    rescueBtn.disabled = false;
    quickChips.forEach((c) => (c.disabled = false));
  }
}

function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.classList.add('hidden');
}

function appendTranscript(role, text, isDelta = true) {
  if (!text) return;
  const isUser = role === 'user';
  let bubble = isUser ? currentUserBubble : currentAiBubble;

  if (!bubble || !isDelta) {
    bubble = document.createElement('div');
    bubble.className = `msg ${isUser ? 'user' : 'ai'}`;
    const label = document.createElement('span');
    label.className = 'msg-role';
    label.textContent = isUser ? 'Anh' : 'Bạn Đài Loan';
    const content = document.createElement('span');
    content.className = 'msg-text';
    bubble.append(label, content);
    transcriptList.appendChild(bubble);
    if (isUser) {
      currentUserBubble = bubble;
    } else {
      currentAiBubble = bubble;
    }
  }

  const textSpan = bubble.querySelector('.msg-text');
  textSpan.textContent += text;
  transcriptList.scrollTop = transcriptList.scrollHeight;
}

// Base64 helpers (chunk-safe)
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Playback (24kHz PCM16 -> Web Audio API)
function ensurePlayContext() {
  if (!playCtx || playCtx.state === 'closed') {
    playCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    nextPlayTime = 0;
  }
  if (playCtx.state === 'suspended') {
    playCtx.resume();
  }
  return playCtx;
}

function playPcm24k(base64) {
  const ctx = ensurePlayContext();
  const bytes = base64ToUint8Array(base64);
  if (bytes.byteLength < 2) return;

  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  let sumSq = 0;
  for (let i = 0; i < int16.length; i++) {
    const val = int16[i] / 32768;
    float32[i] = val;
    sumSq += val * val;
  }

  const rms = Math.min(1, Math.sqrt(sumSq / float32.length) * 3.2);
  setOrbLevel(rms);
  voiceOrb.dataset.state = 'speaking';
  callStatusMain.textContent = 'Đang nói...';

  clearTimeout(orbDecayTimer);
  orbDecayTimer = setTimeout(() => {
    if (isConnected) {
      voiceOrb.dataset.state = isMuted ? 'muted' : 'listening';
      callStatusMain.textContent = isMuted ? 'Mic đang tắt' : 'Đang nghe...';
      setOrbLevel(0);
    }
  }, 260);

  const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
  audioBuffer.copyToChannel(float32, 0);

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;
  source.connect(ctx.destination);

  const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTime);
  source.start(startAt);
  nextPlayTime = startAt + audioBuffer.duration;

  activeSources.add(source);
  source.onended = () => {
    activeSources.delete(source);
  };
}

function stopPlayback() {
  for (const src of activeSources) {
    try {
      src.stop();
    } catch {
      // Ignore already stopped source
    }
  }
  activeSources.clear();
  if (playCtx) {
    nextPlayTime = playCtx.currentTime;
  }
  setOrbLevel(0);
}

// Microphone capture (16kHz PCM16 via AudioWorklet)
async function startMicrophone() {
  micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  captureCtx = new (window.AudioContext || window.webkitAudioContext)();
  await captureCtx.audioWorklet.addModule('./audio-processor.js');

  micSource = captureCtx.createMediaStreamSource(micStream);
  workletNode = new AudioWorkletNode(captureCtx, 'pcm-capture-processor');

  workletNode.port.onmessage = (event) => {
    if (!isConnected || isMuted || !ws || ws.readyState !== WebSocket.OPEN) return;
    const { pcm, rms } = event.data;

    // Only animate orb with user voice when AI isn't actively playing audio
    if (activeSources.size === 0) {
      setOrbLevel(rms);
    }

    const base64 = arrayBufferToBase64(pcm);
    ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: base64
          }
        }
      })
    );
  };

  micSource.connect(workletNode);
  // Connect to a silent gain node so AudioWorklet stays active on all browsers
  const silentGain = captureCtx.createGain();
  silentGain.gain.value = 0;
  workletNode.connect(silentGain);
  silentGain.connect(captureCtx.destination);
}

function stopMicrophone() {
  if (workletNode) {
    workletNode.port.onmessage = null;
    workletNode.disconnect();
    workletNode = null;
  }
  if (micSource) {
    micSource.disconnect();
    micSource = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  if (captureCtx) {
    captureCtx.close().catch(() => {});
    captureCtx = null;
  }
}

function sendClientText(text) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  currentUserBubble = null;
  currentAiBubble = null;
  const useRealtimeText =
    settings.model.includes('gemini-4') || settings.model.includes('gemini-3');
  const payload = useRealtimeText
    ? { realtimeInput: { text } }
    : {
        clientContent: {
          turns: [{ role: 'user', parts: [{ text }] }],
          turnComplete: true
        }
      };
  ws.send(JSON.stringify(payload));
}

// Gemini Live WebSocket lifecycle
async function startCall() {
  clearError();
  const cleanKey = (settings.apiKey || '').replace(/\s+/g, '');
  if (!cleanKey) {
    openSettingsModal();
    showError('Vui lòng nhập Gemini API Key trước khi gọi.');
    return;
  }
  if (!/^AIza[0-9A-Za-z_-]{30,}$/.test(cleanKey)) {
    openSettingsModal();
    showError(
      'API Key chưa đúng định dạng (key Gemini hợp lệ bắt đầu bằng "AIza..." dài khoảng 39 ký tự). Anh bấm nút "Hiện" để kiểm tra lại nhé.'
    );
    return;
  }
  settings.apiKey = cleanKey;

  isCallActive = true;
  isMuted = false;
  updateMuteUI();
  ensurePlayContext();
  setCallUI('connecting', 'Đang kết nối...', 'Đang mở mic và kết nối Gemini Live');

  try {
    await startMicrophone();
  } catch (err) {
    stopCall();
    showError(`Không mở được micro: ${err.message || 'Vui lòng cấp quyền micro cho trình duyệt.'}`);
    return;
  }

  const url = `${WS_ENDPOINT}?key=${encodeURIComponent(cleanKey)}`;
  ws = new WebSocket(url);

  ws.onopen = () => {
    const modelName = settings.model.startsWith('models/')
      ? settings.model
      : `models/${settings.model}`;

    const generationConfig = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: settings.voice
          }
        }
      }
    };

    if (
      settings.model.includes('gemini-4-live') &&
      settings.thinkingLevel &&
      settings.thinkingLevel !== 'minimal'
    ) {
      generationConfig.thinkingConfig = {
        thinkingLevel: settings.thinkingLevel.toUpperCase()
      };
    }

    ws.send(
      JSON.stringify({
        setup: {
          model: modelName,
          generationConfig,
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(settings.scenarioId, settings.level) }]
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {}
        }
      })
    );
  };

  ws.onmessage = async (event) => {
    let msg;
    try {
      const raw = event.data instanceof Blob ? await event.data.text() : event.data;
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.setupComplete) {
      isConnected = true;
      setCallUI('listening', 'Đang nghe...', 'Anh cứ nói tiếng Trung hoặc hỏi tiếng Việt');
      if (settings.autoGreet) {
        sendClientText('請用自然的台灣口語簡短跟我打個招呼，開始今天的對話。');
      }
      return;
    }

    if (msg.goAway) {
      callStatusSub.textContent = 'Phiên sắp hết hạn kết nối, anh có thể gọi lại sau vài giây.';
    }

    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      stopPlayback();
      currentAiBubble = null;
      if (isConnected) {
        voiceOrb.dataset.state = isMuted ? 'muted' : 'listening';
        callStatusMain.textContent = isMuted ? 'Mic đang tắt' : 'Đang nghe...';
      }
    }

    if (sc.inputTranscription?.text) {
      currentAiBubble = null;
      appendTranscript('user', sc.inputTranscription.text, true);
    }

    if (sc.outputTranscription?.text) {
      currentUserBubble = null;
      appendTranscript('ai', sc.outputTranscription.text, true);
    }

    if (sc.modelTurn?.parts) {
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.mimeType?.startsWith('audio/pcm') && part.inlineData.data) {
          playPcm24k(part.inlineData.data);
        }
      }
    }

    if (sc.interactionStatus === 'IN_PROGRESS' && activeSources.size === 0 && isConnected) {
      callStatusMain.textContent = 'Đang suy nghĩ...';
    } else if (sc.interactionStatus === 'IDLE') {
      currentUserBubble = null;
      currentAiBubble = null;
      if (activeSources.size === 0 && isConnected) {
        voiceOrb.dataset.state = isMuted ? 'muted' : 'listening';
        callStatusMain.textContent = isMuted ? 'Mic đang tắt' : 'Đang nghe...';
      }
    }

    if (sc.turnComplete) {
      currentUserBubble = null;
      currentAiBubble = null;
    }
  };

  ws.onerror = () => {
    showError('Lỗi kết nối Gemini Live. Kiểm tra mạng hoặc API Key trong Cài đặt.');
  };

  ws.onclose = (event) => {
    const wasActive = isCallActive;
    cleanupCall();
    if (wasActive && event.code !== 1000) {
      if (event.reason && /API key not valid/i.test(event.reason)) {
        showError(
          'API Key không hợp lệ. Anh vào Google AI Studio bấm Copy lại đúng đoạn mã đầy đủ bắt đầu bằng "AIza..." (không copy tên project hay ký tự bị ẩn dấu ...).'
        );
      } else if (event.code === 1008) {
        showError(
          'Phiên tự ngắt do im lặng 2 phút (hoặc token/model không hỗ trợ). Bấm Gọi lại để tiếp tục.'
        );
      } else {
        const reason = event.reason ? ` (${event.reason})` : '';
        showError(
          `Cuộc gọi đã ngắt [mã ${event.code}]${reason}. Kiểm tra API Key hoặc đổi Model trong Cài đặt.`
        );
      }
    }
  };
}

function cleanupCall() {
  isCallActive = false;
  isConnected = false;
  clearTimeout(orbDecayTimer);
  stopPlayback();
  stopMicrophone();
  if (ws) {
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(1000, 'User ended call');
    }
    ws = null;
  }
  currentUserBubble = null;
  currentAiBubble = null;
  setCallUI('idle', 'Nhấn Gọi để bắt đầu trò chuyện', 'Giọng Đài Loan tự nhiên · Có thể hỏi tiếng Việt khi bí');
}

function stopCall() {
  cleanupCall();
}

function updateMuteUI() {
  muteBtn.classList.toggle('muted', isMuted);
  muteLabel.textContent = isMuted ? 'Bật mic' : 'Tắt mic';
  if (isConnected && activeSources.size === 0) {
    voiceOrb.dataset.state = isMuted ? 'muted' : 'listening';
    callStatusMain.textContent = isMuted ? 'Mic đang tắt' : 'Đang nghe...';
  }
}

// Settings modal logic
function syncSettingsForm() {
  apiKeyInput.value = settings.apiKey;
  thinkingSelect.value = settings.thinkingLevel || 'minimal';
  voiceSelect.value = settings.voice;
  levelSelect.value = settings.level;
  autoGreetInput.checked = settings.autoGreet;

  const isPreset = Array.from(modelSelect.options).some(
    (opt) => opt.value !== 'custom' && opt.value === settings.model
  );
  if (isPreset) {
    modelSelect.value = settings.model;
    customModelInput.classList.add('hidden');
  } else {
    modelSelect.value = 'custom';
    customModelInput.value = settings.model;
    customModelInput.classList.remove('hidden');
  }
}

function openSettingsModal() {
  syncSettingsForm();
  settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  settingsModal.classList.add('hidden');
}

// Event listeners
callBtn.addEventListener('click', () => {
  if (isCallActive) {
    stopCall();
  } else {
    startCall();
  }
});

muteBtn.addEventListener('click', () => {
  isMuted = !isMuted;
  updateMuteUI();
});

rescueBtn.addEventListener('click', () => {
  sendClientText(
    '我現在卡住了，請用越南語簡短幫我解釋剛才那句，並教我一句最自然的台灣國語回答。'
  );
});

quickChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const prompt = chip.dataset.prompt;
    if (prompt) sendClientText(prompt);
  });
});

toggleTranscriptBtn.addEventListener('click', () => {
  settings.showTranscript = !settings.showTranscript;
  saveSettings();
  transcriptPanel.classList.toggle('hidden', !settings.showTranscript);
  toggleTranscriptBtn.classList.toggle('active', settings.showTranscript);
});

openSettingsBtn.addEventListener('click', openSettingsModal);
closeSettingsBtn.addEventListener('click', closeSettingsModal);
settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});

toggleKeyBtn.addEventListener('click', () => {
  const isPass = apiKeyInput.type === 'password';
  apiKeyInput.type = isPass ? 'text' : 'password';
  toggleKeyBtn.textContent = isPass ? 'Ẩn' : 'Hiện';
});

modelSelect.addEventListener('change', () => {
  customModelInput.classList.toggle('hidden', modelSelect.value !== 'custom');
});

saveSettingsBtn.addEventListener('click', () => {
  const chosenModel =
    modelSelect.value === 'custom'
      ? customModelInput.value.trim() || DEFAULT_SETTINGS.model
      : modelSelect.value;

  settings = {
    ...settings,
    apiKey: apiKeyInput.value.replace(/\s+/g, ''),
    model: chosenModel,
    thinkingLevel: thinkingSelect.value,
    voice: voiceSelect.value,
    level: levelSelect.value,
    autoGreet: autoGreetInput.checked
  };
  saveSettings();
  clearError();
  closeSettingsModal();
});

// Init
renderScenarios();
transcriptPanel.classList.toggle('hidden', !settings.showTranscript);
toggleTranscriptBtn.classList.toggle('active', settings.showTranscript);
setCallUI('idle', 'Nhấn Gọi để bắt đầu trò chuyện', 'Giọng Đài Loan tự nhiên · Có thể hỏi tiếng Việt khi bí');
