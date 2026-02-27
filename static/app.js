/* ===== Premium Toast System ===== */
function showToast(msg, duration = 3000) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(20px) scale(0.9)';
    setTimeout(() => toast.remove(), 400);
  }, duration);
}

/* ===== Global State ===== */
let currentVoiceId = null;
let currentStoryId = null;
let stories = [];
let voices = [];
let ws = null;
let audioCtx = null;
let nextPlayTime = 0;
let isPlaying = false;

/* ===== Navigation & Animations ===== */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const targetScreen = btn.dataset.screen;
    
    // UI Update
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    document.querySelectorAll('.screen').forEach(s => {
      s.classList.remove('active');
      setTimeout(() => s.classList.add('hidden'), 300);
    });
    
    setTimeout(() => {
      const screen = document.getElementById(`screen-${targetScreen}`);
      screen.classList.remove('hidden');
      setTimeout(() => screen.classList.add('active'), 50);
    }, 300);

    // Initial Data Loading
    if (targetScreen === 'stories') loadStories();
    if (targetScreen === 'player') { loadVoicesSelect(); loadStoriesSelect(); }
    if (targetScreen === 'batch') { loadVoicesSelect(); loadBatchStories(); }
    if (targetScreen === 'voice') loadVoiceList();
  });
});

function navigateTo(screenName) {
  const btn = document.querySelector(`.nav-btn[data-screen="${screenName}"]`);
  if (btn) btn.click();
}

/* ===== Voice Registration (Screen 1) ===== */
let recorderAudioCtx = null;
let recorderSource = null;
let pcmBuffers = [];
let recordBlob = null;
let recordInterval = null;
let recordStart = 0;

const refScripts = [
  "옛날 아주 먼 옛날, 깊은 숲속에 작은 마을이 있었습니다. 마을 사람들은 매일 아침 새소리를 들으며 하루를 시작했습니다.",
  "하늘 위에 하얗고 포동포동한 구름이 둥둥 떠다니고 있었습니다. 바람이 불면 구름은 우아하게 모양을 바꾸곤 했지요.",
  "넓은 들판 한가운데 허수아비 하나가 서 있었습니다. 바람이 불 때마다 긴 팔을 휘저으며 참새들을 쫓아냈지만, 사실 마음속으로는 친구가 간절히 필요했습니다.",
  "모든 것이 회색빛인 마을에 리안이라는 아이가 살았습니다. 리안은 강가에서 반짝이는 조약돌을 주워 모으고, 나뭇가지로 흙바닥에 그림을 그리곤 했습니다.",
];
let currentScriptIdx = 0;

document.getElementById('btn-change-script').addEventListener('click', () => {
  currentScriptIdx = (currentScriptIdx + 1) % refScripts.length;
  const text = refScripts[currentScriptIdx];
  document.getElementById('script-text').textContent = text;
  document.getElementById('ref-text').value = text;
});

// Set initial ref_text
document.getElementById('ref-text').value = refScripts[0];

const btnRecord = document.getElementById('btn-record');
const btnUpload = document.getElementById('btn-upload');
const recordStatus = document.getElementById('record-status');
const recordTimer = document.getElementById('record-timer');

btnRecord.addEventListener('click', async () => {
  if (!btnRecord.classList.contains('recording-active')) {
    await startRecording();
  } else {
    stopRecording();
  }
});

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    pcmBuffers = [];
    recorderAudioCtx = new AudioContext({ sampleRate: 16000 });
    recorderSource = recorderAudioCtx.createMediaStreamSource(stream);

    const processor = recorderAudioCtx.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (e) => {
      const data = e.inputBuffer.getChannelData(0);
      pcmBuffers.push(new Float32Array(data));
    };
    recorderSource.connect(processor);
    processor.connect(recorderAudioCtx.destination);

    document.getElementById('record-container').classList.add('recording');
    btnRecord.classList.add('recording-active');
    recordStatus.textContent = '목소리를 듣고 있어요...';
    recordTimer.classList.remove('hidden');
    recordStart = Date.now();
    recordInterval = setInterval(() => {
      recordTimer.textContent = ((Date.now() - recordStart) / 1000).toFixed(1) + 's';
    }, 100);

    btnRecord._processor = processor;
    btnRecord._stream = stream;
  } catch (err) {
    showToast('마이크를 사용할 수 없습니다: ' + err.message);
  }
}

function stopRecording() {
  clearInterval(recordInterval);
  document.getElementById('record-container').classList.remove('recording');
  btnRecord.classList.remove('recording-active');

  if (btnRecord._processor) {
    btnRecord._processor.disconnect();
    recorderSource.disconnect();
  }
  if (btnRecord._stream) {
    btnRecord._stream.getTracks().forEach(t => t.stop());
  }

  const totalLength = pcmBuffers.reduce((sum, b) => sum + b.length, 0);
  const pcm = new Float32Array(totalLength);
  let offset = 0;
  for (const buf of pcmBuffers) {
    pcm.set(buf, offset);
    offset += buf.length;
  }

  recordBlob = encodeWAV(pcm, recorderAudioCtx.sampleRate);
  recorderAudioCtx.close();

  recordStatus.textContent = `녹음 완료 (${(totalLength / 16000).toFixed(1)}초)`;
  btnUpload.disabled = false;
  showToast('녹음이 완료되었습니다!');
}

function encodeWAV(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

// File upload removed from UI
/*
document.getElementById('file-upload').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  recordBlob = file;
  recordStatus.textContent = `파일 업로드 대기: ${file.name}`;
  btnUpload.disabled = false;
});
*/

btnUpload.addEventListener('click', async () => {
  if (!recordBlob) return;
  btnUpload.disabled = true;
  const resultEl = document.getElementById('upload-result');
  resultEl.classList.remove('hidden', 'error');
  resultEl.textContent = 'AI가 목소리를 분석 중입니다... (약 5초 소요)';

  const formData = new FormData();
  formData.append('audio', recordBlob, 'recording.wav');
  formData.append('ref_text', document.getElementById('ref-text').value);

  try {
    const res = await fetch('/api/voices', { method: 'POST', body: formData });
    const data = await res.json();
    if (res.ok) {
      showToast('목소리가 성공적으로 등록되었습니다!');
      currentVoiceId = data.voice_id;
      loadVoiceList();
      resultEl.classList.add('hidden');
    } else {
      resultEl.classList.add('error');
      resultEl.textContent = '등록 실패: ' + (data.detail || '알 수 없는 오류');
    }
  } catch (err) {
    showToast('서버 연결에 실패했습니다.');
  }
  btnUpload.disabled = false;
});

async function loadVoiceList() {
  try {
    const res = await fetch('/api/voices');
    voices = await res.json();
    const list = document.getElementById('voice-list');
    
    if (voices.length === 0) {
      list.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 3rem; color: var(--text-muted);">등록된 목소리가 없습니다. 첫 번째 목소리를 등록해보세요!</div>`;
      return;
    }

    list.innerHTML = voices.map(v =>
      `<div class="voice-card${currentVoiceId === v.voice_id ? ' selected' : ''}" data-id="${v.voice_id}">
        <div class="voice-info">
          <div class="voice-id">${v.voice_id}</div>
          <div class="voice-text">${v.ref_text || '녹음된 텍스트가 없습니다'}</div>
        </div>
        <button class="btn-delete" title="삭제" onclick="event.stopPropagation(); window.handleDeleteVoice('${v.voice_id}')">
          <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
        </button>
      </div>`
    ).join('');
    
    list.querySelectorAll('.voice-card').forEach(el => {
      el.addEventListener('click', () => {
        currentVoiceId = el.dataset.id;
        list.querySelectorAll('.voice-card').forEach(e => e.classList.remove('selected'));
        el.classList.add('selected');
        showToast(`목소리 선택: ${currentVoiceId}`);
      });
    });
  } catch (err) {
    console.error('Failed to load voices:', err);
  }
}

window.handleDeleteVoice = async function(voiceId) {
  if (!confirm('정말 이 목소리를 삭제할까요?')) return;
  try {
    const res = await fetch(`/api/voices/${voiceId}`, { method: 'DELETE' });
    if (res.ok) {
      if (currentVoiceId === voiceId) currentVoiceId = null;
      loadVoiceList();
      showToast('삭제되었습니다.');
    }
  } catch (err) {
    showToast('삭제 중 오류 발생');
  }
}

/* ===== Story Selection (Screen 2) ===== */
async function loadStories() {
  try {
    const res = await fetch('/api/stories');
    stories = await res.json();
    const grid = document.getElementById('story-list');
    grid.innerHTML = stories.map(s =>
      `<div class="card-item${currentStoryId === s.id ? ' selected' : ''}" data-id="${s.id}">
        <div style="font-size: 2rem; margin-bottom: 1rem;">📖</div>
        <h4 style="font-family: 'Noto Serif KR', serif; font-size: 1.2rem; margin-bottom: 0.5rem;">${s.title}</h4>
        <div class="meta">${s.sentence_count}개의 페이지</div>
      </div>`
    ).join('');

    grid.querySelectorAll('.card-item').forEach(card => {
      card.addEventListener('click', () => selectStory(card.dataset.id));
    });
  } catch (err) {
    console.error(err);
  }
}

async function selectStory(storyId) {
  document.querySelectorAll('#story-list .card-item').forEach(c => c.classList.remove('selected'));
  document.querySelector(`#story-list .card-item[data-id="${storyId}"]`)?.classList.add('selected');

  try {
    const res = await fetch(`/api/stories/${storyId}`);
    const story = await res.json();
    currentStoryId = storyId;

    document.getElementById('preview-title').textContent = story.title;
    document.getElementById('preview-body').textContent = story.body;
    document.getElementById('story-preview').classList.remove('hidden');
    document.getElementById('story-preview').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    showToast('동화를 불러올 수 없습니다.');
  }
}

document.getElementById('btn-listen').addEventListener('click', () => {
  if (!currentVoiceId) {
    showToast('먼저 목소리를 등록하거나 선택해주세요.');
    navigateTo('voice');
    return;
  }
  navigateTo('player');
  setTimeout(() => {
    document.getElementById('player-voice').value = currentVoiceId;
    document.getElementById('player-story').value = currentStoryId;
    document.getElementById('btn-play').click();
  }, 600);
});

/* ===== Real-time Player (Screen 3) ===== */
async function loadVoicesSelect() {
  try {
    const res = await fetch('/api/voices');
    voices = await res.json();
    const selects = [document.getElementById('player-voice'), document.getElementById('batch-voice')];
    selects.forEach(sel => {
      if (!sel) return;
      sel.innerHTML = voices.map(v =>
        `<option value="${v.voice_id}">${v.voice_id} (${v.ref_text ? v.ref_text.substring(0, 15) + '...' : '학습된 목소리'})</option>`
      ).join('');
      if (currentVoiceId) sel.value = currentVoiceId;
    });
  } catch (err) {}
}

async function loadStoriesSelect() {
  try {
    const res = await fetch('/api/stories');
    stories = await res.json();
    const sel = document.getElementById('player-story');
    sel.innerHTML = stories.map(s => `<option value="${s.id}">${s.title}</option>`).join('');
    if (currentStoryId) sel.value = currentStoryId;
  } catch (err) {}
}

document.getElementById('btn-play').addEventListener('click', () => {
  const vId = document.getElementById('player-voice').value;
  const sId = document.getElementById('player-story').value;
  if (!vId || !sId) {
    showToast('목소리와 동화를 선택해주세요.');
    return;
  }
  startWebSocketPlayback(vId, sId);
});

document.getElementById('btn-stop').addEventListener('click', stopPlayback);

function startWebSocketPlayback(voiceId, storyId) {
  stopPlayback();
  isPlaying = true;

  document.getElementById('btn-play').disabled = true;
  document.getElementById('btn-stop').disabled = false;
  document.getElementById('player-info').classList.remove('hidden');
  document.getElementById('player-progress').style.width = '0%';
  document.getElementById('player-sentence').textContent = 'AI가 동화책을 펼치고 있습니다...';

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const currentWs = new WebSocket(`${proto}//${location.host}/ws/narrate`);
  ws = currentWs;

  audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  
  nextPlayTime = 0;
  let sampleRate = 24000;
  const currentAudioCtx = audioCtx;
  const pendingMetadata = []; // Metadata queue for synchronization

  currentWs.onopen = () => currentWs.send(JSON.stringify({ voice_id: voiceId, story_id: storyId }));

  currentWs.onmessage = (event) => {
    if (typeof event.data === 'string') {
      const msg = JSON.parse(event.data);
      if (msg.type === 'meta') {
        document.getElementById('player-title').textContent = msg.title;
      } else if (msg.type === 'progress') {
        // Queue metadata instead of updating UI immediately
        pendingMetadata.push({
          current: msg.current,
          total: msg.total,
          sentence: msg.sentence
        });
      } else if (msg.type === 'done') {
        showToast('동화 낭독이 끝났습니다.');
        // isPlaying state will be cleared after final chunk finishes
      }
    } else {
      if (currentAudioCtx.state === 'closed') return;
      event.data.arrayBuffer().then(buf => {
        if (currentAudioCtx.state === 'closed') return;
        
        // Get metadata for this audio chunk
        const meta = pendingMetadata.shift();
        if (!meta) return;

        const int16 = new Int16Array(buf);
        const float32 = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

        const audioBuffer = currentAudioCtx.createBuffer(1, float32.length, sampleRate);
        audioBuffer.getChannelData(0).set(float32);
        const source = currentAudioCtx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(currentAudioCtx.destination);

        const now = currentAudioCtx.currentTime;
        if (nextPlayTime < now) nextPlayTime = now;
        
        const scheduledTime = nextPlayTime;
        source.start(scheduledTime);
        
        // --- Synchronization Logic ---
        // Schedule UI update to match the exact start time of this audio chunk
        const delayMs = (scheduledTime - now) * 1000;
        setTimeout(() => {
          if (!isPlaying) return;
          const pct = (meta.current / meta.total * 100).toFixed(0);
          document.getElementById('player-progress').style.width = pct + '%';
          document.getElementById('player-progress-text').textContent = `${meta.current} / ${meta.total}`;
          document.getElementById('player-sentence').textContent = meta.sentence;
          
          // Last sentence handling
          if (meta.current === meta.total) {
            setTimeout(() => {
              document.getElementById('btn-play').disabled = false;
              document.getElementById('btn-stop').disabled = true;
              isPlaying = false;
            }, audioBuffer.duration * 1000);
          }
        }, delayMs);

        nextPlayTime += audioBuffer.duration;
      });
    }
  };

  currentWs.onerror = () => showToast('연결 오류가 발생했습니다.');
}

function stopPlayback() {
  isPlaying = false;
  if (ws) { try { ws.close(); } catch(e) {} ws = null; }
  if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
  document.getElementById('btn-play').disabled = false;
  document.getElementById('btn-stop').disabled = true;
}

/* ===== Batch Generation (Screen 4) ===== */
async function loadBatchStories() {
  try {
    const res = await fetch('/api/stories');
    stories = await res.json();
    const list = document.getElementById('batch-story-list');
    list.innerHTML = stories.map(s =>
      `<div class="check-item" style="display: flex; align-items: center; gap: 0.75rem; background: white; padding: 1rem; border-radius: 12px; border: 1px solid #f1f5f9;">
        <input type="checkbox" class="batch-check" value="${s.id}" checked style="width: 20px; height: 20px; accent-color: var(--primary);">
        <label style="font-weight: 600;">${s.title}</label>
      </div>`
    ).join('');
  } catch (err) {}
}

document.getElementById('batch-select-all').addEventListener('change', (e) => {
  document.querySelectorAll('.batch-check').forEach(cb => { cb.checked = e.target.checked; });
});

document.getElementById('btn-batch').addEventListener('click', async () => {
  const vId = document.getElementById('batch-voice').value;
  const sIds = Array.from(document.querySelectorAll('.batch-check:checked')).map(cb => cb.value);
  
  if (!vId || !sIds.length) {
    showToast('목소리와 동화를 선택해주세요.');
    return;
  }

  document.getElementById('btn-batch').disabled = true;
  document.getElementById('batch-progress').classList.remove('hidden');
  document.getElementById('batch-done').classList.add('hidden');

  const itemsEl = document.getElementById('batch-items');
  itemsEl.innerHTML = sIds.map(sid => {
    const story = stories.find(s => s.id === sid);
    return `<div id="batch-item-${sid}" style="display: flex; justify-content: space-between; align-items: center; background: #fff; padding: 1rem; border-radius: 12px; border: 1px solid #f1f5f9;">
      <div style="font-weight: bold;">${story?.title || sid}</div>
      <div class="status-badge" style="padding: 0.25rem 0.75rem; border-radius: 50px; font-size: 0.8rem; background: #f1f5f9; font-weight: 800;">대기 중</div>
      <div class="progress-text" style="font-size: 0.85rem; color: var(--text-muted); min-width: 60px; text-align: right;">-</div>
      <div class="download-area"></div>
    </div>`;
  }).join('');

  try {
    const res = await fetch('/api/batch/narrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voice_id: vId, story_ids: sIds }),
    });
    const data = await res.json();
    const batchId = data.batch_id;

    const evtSource = new EventSource(`/api/batch/${batchId}/progress`);
    evtSource.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'batch_done') {
        evtSource.close();
        document.getElementById('batch-done').classList.remove('hidden');
        document.getElementById('batch-done').innerHTML = `<div style="background: #f0fdf4; color: #166534; padding: 1rem; border-radius: 12px; font-weight: bold; text-align: center;">전체 생성 완료! (총 ${msg.total_elapsed_sec}초)</div>`;
        document.getElementById('btn-batch').disabled = false;
        showToast('모든 파일 생성이 완료되었습니다!');
        return;
      }

      const el = document.getElementById(`batch-item-${msg.story_id}`);
      if (!el) return;
      const badge = el.querySelector('.status-badge');
      if (msg.status === 'generating') {
        badge.textContent = '생성 중'; badge.style.background = '#fef3c7'; badge.style.color = '#92400e';
        el.querySelector('.progress-text').textContent = `${msg.current_sentence} / ${msg.total_sentences}`;
      } else if (msg.status === 'done') {
        badge.textContent = '완료'; badge.style.background = '#d1fae5'; badge.style.color = '#065f46';
        el.querySelector('.download-area').innerHTML = `<a href="/api/batch/${batchId}/files/${msg.story_id}.wav" download style="color: var(--primary); font-weight: 800; text-decoration: none; font-size: 0.9rem;">다운로드</a>`;
      }
    };
  } catch (err) {
    showToast('생성 요청 실패');
    document.getElementById('btn-batch').disabled = false;
  }
});

/* ===== Init ===== */
loadVoiceList();
