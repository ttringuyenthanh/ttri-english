'use strict';
(() => {
  // ================= DỮ LIỆU =================
  const VOCAB = RAW_VOCAB.map(([w, pos, vi, ex, exVi, topic]) => ({ id: w, w, pos, vi, ex, exVi, topic }));
  const VBY = Object.fromEntries(VOCAB.map(v => [v.id, v]));
  const PHRASES = RAW_PHRASES.map(([cat, sit, en, vi], i) => ({ id: i, cat, sit, en, vi }));
  const DIALOGUES = RAW_DIALOGUES;
  const TOPIC = { office: 'Văn phòng', street: 'Đường phố', casual: 'Thông dụng' };
  const INTERVAL = [0, 1, 2, 4, 7, 15, 30]; // số ngày đến lần ôn tiếp theo theo "hộp" (Leitner)
  const KEY = 'phut-tieng-anh.v1';
  const TTS = 'speechSynthesis' in window;
  const TABS = ['today', 'vocab', 'talk', 'progress'];
  const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

  // ================= TIỆN ÍCH =================
  const pad = n => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const fmtVN = s => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const fmtTime = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function roundRobin(list, key, n) {
    const g = {}; list.forEach(x => (g[x[key]] = g[x[key]] || []).push(x));
    const ks = Object.keys(g), out = []; let i = 0;
    while (out.length < n && ks.some(k => g[k].length)) { const k = ks[i++ % ks.length]; if (g[k].length) out.push(g[k].shift()); }
    return out;
  }

  // ================= LƯU TRỮ =================
  const DEFAULT = { mode: 5, rate: 0.9, voice: '', words: {}, phrasesSeen: [], dialogueIdx: 0, history: {}, streak: 0, lastDone: null, lesson: null };
  const fresh = () => JSON.parse(JSON.stringify(DEFAULT));
  let S = load();
  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); return Object.assign(fresh(), s || {}); }
    catch (e) { return fresh(); }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* bộ nhớ đầy hoặc bị chặn */ } }

  // Trạng thái giao diện (không lưu)
  const ui = { tab: 'today', card: 0, flipped: false, quiz: null, practiceResult: null, hideVi: false,
    vf: 'all', vq: '', talk: 'phrases', pcat: 'street', dcat: 'all', open: null };

  // ================= PHÁT ÂM =================
  let voices = [];
  function loadVoices() { if (!TTS) return; voices = speechSynthesis.getVoices().filter(v => /^en([-_]|$)/i.test(v.lang)); }
  if (TTS) { loadVoices(); speechSynthesis.onvoiceschanged = () => { loadVoices(); if (ui.tab === 'progress') render(); }; }
  function pickVoice(alt) {
    if (!voices.length) return null;
    const main = voices.find(x => x.name === S.voice) || voices.find(x => /en[-_]US/i.test(x.lang)) || voices[0];
    if (!alt) return main;
    return voices.find(x => x !== main && /en[-_](US|GB)/i.test(x.lang)) || main;
  }
  function speak(text, alt) {
    return new Promise(res => {
      if (!TTS || !text) return res();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(alt);
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
      u.rate = S.rate;
      if (alt) u.pitch = 0.85;
      u.onend = u.onerror = () => res();
      speechSynthesis.speak(u);
    });
  }
  function say(text) { if (!TTS) return; playToken++; speechSynthesis.cancel(); speak(text); }
  let playToken = 0;
  async function playDialogue(d) {
    if (!TTS) return;
    const tok = ++playToken; speechSynthesis.cancel();
    for (let i = 0; i < d.lines.length; i++) {
      if (tok !== playToken) return;
      markLine(d.id, i);
      await speak(d.lines[i][1], i % 2 === 1);
      await new Promise(r => setTimeout(r, 250));
    }
    if (tok === playToken) markLine(d.id, -1);
  }
  function markLine(did, i) {
    document.querySelectorAll(`[data-dlg="${did}"] .line`).forEach((el, k) => el.classList.toggle('speaking', k === i));
  }
  function stopAudio() { playToken++; if (TTS) speechSynthesis.cancel(); }

  // ================= BÀI HỌC HÔM NAY =================
  function getLesson() {
    const t = ymd(), L = S.lesson;
    if (L && L.date === t && (L.done || L.step > 0 || L.mode === S.mode)) return L;
    return buildLesson();
  }
  function buildLesson() {
    const t = ymd(), big = S.mode === 10;
    const nNew = big ? 10 : 5, nRev = big ? 10 : 5, nPh = big ? 5 : 3;
    const due = VOCAB.filter(v => S.words[v.id] && S.words[v.id].due <= t)
      .sort((a, b) => S.words[a.id].due.localeCompare(S.words[b.id].due)).slice(0, nRev);
    const neu = roundRobin(VOCAB.filter(v => !S.words[v.id]), 'topic', nNew);
    if (PHRASES.every(p => S.phrasesSeen.includes(p.id))) S.phrasesSeen = [];
    const ph = roundRobin(PHRASES.filter(p => !S.phrasesSeen.includes(p.id)), 'cat', nPh);
    const dlg = DIALOGUES[S.dialogueIdx % DIALOGUES.length];
    S.lesson = { date: t, mode: S.mode, newIds: neu.map(v => v.id), reviewIds: due.map(v => v.id),
      phraseIds: ph.map(p => p.id), dialogueId: dlg.id, step: 0, done: false, started: null };
    save();
    return S.lesson;
  }
  const cardIds = L => (L.newIds.length ? L.newIds : L.reviewIds).filter(id => VBY[id]);

  function completeLesson(L) {
    const t = ymd();
    if (L.done) return;
    L.done = true; L.step = 4;
    L.timeSpent = L.started ? Date.now() - L.started : 0;
    if (S.lastDone !== t) {
      S.streak = S.lastDone === addDays(t, -1) ? S.streak + 1 : 1;
      S.lastDone = t;
    }
    S.history[t] = 1;
    L.phraseIds.forEach(id => { if (!S.phrasesSeen.includes(id)) S.phrasesSeen.push(id); });
    S.dialogueIdx++;
    save();
  }
  function currentStreak() {
    const t = ymd();
    return (S.lastDone === t || S.lastDone === addDays(t, -1)) ? S.streak : 0;
  }

  // ================= KIỂM TRA =================
  function distractors(item, field, pool, n = 3) {
    const others = shuffle(pool.filter(x => x.id !== item.id && x[field] !== item[field]));
    const same = others.filter(x => (x.topic || x.cat) === (item.topic || item.cat));
    const out = [];
    for (const x of same.concat(others)) { if (out.length >= n) break; if (!out.includes(x[field])) out.push(x[field]); }
    return out;
  }
  function qWord(v, type) {
    const base = { key: 'w:' + v.id, speak: v.w, ref: v };
    if (type === 'en2vi') return { ...base, label: 'Chọn nghĩa đúng của từ', prompt: v.w, answer: v.vi, options: shuffle([v.vi, ...distractors(v, 'vi', VOCAB)]) };
    if (type === 'vi2en') return { ...base, label: 'Từ tiếng Anh nào có nghĩa là', prompt: v.vi, answer: v.w, options: shuffle([v.w, ...distractors(v, 'w', VOCAB)]) };
    return { ...base, audio: true, label: 'Nghe và chọn từ bạn nghe được', prompt: '', answer: v.w, options: shuffle([v.w, ...distractors(v, 'w', VOCAB)]) };
  }
  function qPhrase(p) {
    return { key: 'p:' + p.id, speak: p.en, refP: p, label: 'Câu tiếng Anh nào có nghĩa là', prompt: p.vi, answer: p.en,
      options: shuffle([p.en, ...distractors(p, 'en', PHRASES)]) };
  }
  function makeQuiz(wordIds, phraseIds, practice) {
    const types = TTS ? ['en2vi', 'vi2en', 'listen'] : ['en2vi', 'vi2en'];
    const list = shuffle(wordIds.filter(id => VBY[id])).map((id, i) => qWord(VBY[id], types[i % types.length]));
    phraseIds.forEach(pid => PHRASES[pid] && list.push(qPhrase(PHRASES[pid])));
    const qs = shuffle(list);
    return { list: qs, i: 0, answered: null, first: {}, score: 0, total: qs.length, practice };
  }
  function answer(idx) {
    const q = ui.quiz; if (!q || q.answered) return;
    const cur = q.list[q.i]; const ok = cur.options[idx] === cur.answer;
    q.answered = { idx, ok };
    if (!(cur.key in q.first)) { q.first[cur.key] = ok; if (ok) q.score++; }
    if (!ok && !cur.again) q.list.push({ ...cur, again: true, played: false, options: shuffle(cur.options) });
    render();
    say(cur.speak);
  }
  function nextQuestion() {
    const q = ui.quiz; if (!q || !q.answered) return;
    q.i++; q.answered = null;
    if (q.i >= q.list.length) finishQuiz(); else render();
  }
  function finishQuiz() {
    const q = ui.quiz;
    if (q.practice) { ui.practiceResult = { score: q.score, total: q.total }; ui.quiz = null; render(); return; }
    const t = ymd(), L = getLesson();
    Object.entries(q.first).forEach(([k, ok]) => {
      if (!k.startsWith('w:')) return;
      const id = k.slice(2);
      const rec = S.words[id] || { box: 0, first: t };
      rec.box = ok ? Math.min(rec.box + 1, INTERVAL.length - 1) : 1;
      rec.due = addDays(t, INTERVAL[rec.box]);
      rec.last = t;
      S.words[id] = rec;
    });
    L.score = q.score; L.total = q.total;
    ui.quiz = null;
    completeLesson(L);
    render();
  }

  // ================= GIAO DIỆN: HÔM NAY =================
  function renderToday() {
    const L = getLesson();
    if (ui.quiz && ui.quiz.practice) return `<p class="eyebrow">Luyện tập thêm · không tính vào lịch ôn</p>${renderQuiz()}`;
    if (L.done) return renderDone(L);
    if (L.step === 0) return renderIntro(L);
    const head = lessonHead(L);
    if (L.step === 1) return head + renderCards(L);
    if (L.step === 2) return head + renderTalkStep(L);
    if (!ui.quiz) ui.quiz = makeQuiz(L.newIds.concat(L.reviewIds), L.phraseIds.slice(0, 2), false);
    return head + renderQuiz();
  }

  function weekStrip() {
    const t = ymd(); let html = '';
    for (let k = 6; k >= 0; k--) {
      const d = addDays(t, -k), wd = parse(d).getDay();
      html += `<span><i class="${S.history[d] ? 'on' : ''} ${d === t ? 'today' : ''}"></i>${wd === 0 ? 'CN' : 'T' + (wd + 1)}</span>`;
    }
    return `<div class="week">${html}</div>`;
  }

  function renderIntro(L) {
    const d = new Date(), streak = currentStreak();
    const dlg = DIALOGUES.find(x => x.id === L.dialogueId);
    const nothingNew = !L.newIds.length;
    return `
      <section class="card hero">
        <div class="row between">
          <p class="eyebrow" style="margin:0">${WEEKDAY[d.getDay()]}, ${fmtVN(ymd(d))}</p>
          <div class="mode" role="group" aria-label="Thời lượng">
            <button class="${S.mode === 5 ? 'active' : ''}" data-act="mode" data-m="5">5 phút</button>
            <button class="${S.mode === 10 ? 'active' : ''}" data-act="mode" data-m="10">10 phút</button>
          </div>
        </div>
        <h1 style="margin-top:14px">Bài học hôm nay</h1>
        <p class="muted">${nothingNew ? 'Bạn đã học hết từ mới trong bộ dữ liệu — hôm nay tập trung ôn tập.' : 'Học từ mới, luyện mẫu câu, nghe một đoạn hội thoại rồi kiểm tra nhanh.'}</p>
        <ul class="plan">
          <li><b>${L.newIds.length}</b>từ mới</li>
          <li><b>${L.reviewIds.length}</b>từ cần ôn</li>
          <li><b>${L.phraseIds.length}</b>mẫu câu</li>
          <li><b>1</b>hội thoại · <span class="tag ${dlg.cat}">${TOPIC[dlg.cat]}</span></li>
        </ul>
        <button class="btn primary big" data-act="start">Bắt đầu học →</button>
      </section>
      <section class="card streak-card">
        <div class="flame">${streak ? '🔥' : '🌱'}</div>
        <div>
          <b>${streak ? `${streak} ngày liên tiếp` : 'Bắt đầu chuỗi ngày học của bạn'}</b>
          ${weekStrip()}
        </div>
      </section>
      ${!TTS ? '<p class="footer-note">Trình duyệt này không hỗ trợ đọc phát âm. Hãy thử Chrome, Edge hoặc Safari.</p>' : ''}`;
  }

  function lessonHead(L) {
    const steps = ['Từ mới', 'Giao tiếp', 'Kiểm tra'];
    return `<div class="lesson-head">
      <div class="steps">${steps.map((s, i) => `<span class="${i + 1 < L.step ? 'done' : i + 1 === L.step ? 'active' : ''}">${i + 1}. ${s}</span>`).join('')}</div>
      <span class="timer">⏱ <b id="timer">${fmtTime(Date.now() - (L.started || Date.now()))}</b> / ${L.mode}:00</span>
    </div>`;
  }

  function renderCards(L) {
    const ids = cardIds(L);
    if (!ids.length) return `<div class="card center"><p>Hôm nay không có từ cần học. Chuyển sang phần giao tiếp nhé!</p>
      <button class="btn primary big" data-act="goto" data-step="2">Tiếp tục →</button></div>`;
    ui.card = Math.min(ui.card, ids.length - 1);
    const v = VBY[ids[ui.card]], last = ui.card === ids.length - 1;
    const label = L.newIds.length ? 'Từ mới' : 'Ôn lại';
    return `
      <p class="eyebrow">${label} · chạm thẻ để lật</p>
      <div class="flash ${ui.flipped ? 'flipped' : ''}" data-act="flip" role="button" tabindex="0" aria-label="Lật thẻ">
        <div class="inner">
          <div class="face front">
            <span class="tag ${v.topic}">${TOPIC[v.topic]}</span><span class="count">${ui.card + 1}/${ids.length}</span>
            <h2>${esc(v.w)}</h2><p class="pos">${esc(v.pos)}</p>
            <p class="hint">Đoán nghĩa trước, rồi chạm để kiểm tra</p>
          </div>
          <div class="face back">
            <span class="tag ${v.topic}">${TOPIC[v.topic]}</span><span class="count">${ui.card + 1}/${ids.length}</span>
            <h3>${esc(v.vi)}</h3>
            <p class="ex">${esc(v.ex)}</p>
            <p class="exvi">${esc(v.exVi)}</p>
          </div>
        </div>
      </div>
      ${TTS ? `<div class="flash-actions">
        <button class="btn" data-act="speak" data-text="${esc(v.w)}">🔊 Nghe từ</button>
        <button class="btn" data-act="speak" data-text="${esc(v.ex)}">🔊 Nghe câu ví dụ</button>
      </div>` : ''}
      <div class="row between">
        <button class="btn" data-act="card" data-d="-1" ${ui.card === 0 ? 'disabled' : ''}>← Trước</button>
        ${last ? `<button class="btn primary" data-act="goto" data-step="2">Sang phần giao tiếp →</button>`
               : `<button class="btn primary" data-act="card" data-d="1">Tiếp →</button>`}
      </div>`;
  }

  function phraseRow(p, showSit) {
    return `<div class="phrase">
      ${TTS ? `<button class="icon-btn" data-act="speak" data-text="${esc(p.en)}" aria-label="Nghe">🔊</button>` : ''}
      <div><p class="en">${esc(p.en)}</p><p class="vi">${esc(p.vi)}</p>
      ${showSit ? `<span class="tag ${p.cat}" style="margin-top:6px">${TOPIC[p.cat]} · ${esc(p.sit)}</span>` : ''}</div>
    </div>`;
  }

  function dialogueBlock(d) {
    return `<div class="row" style="margin-top:12px">
        ${TTS ? `<button class="btn primary" data-act="play" data-id="${d.id}">▶ Nghe cả đoạn</button>
                 <button class="btn" data-act="stop">■ Dừng</button>` : ''}
        <button class="btn ghost" data-act="toggle-vi">${ui.hideVi ? 'Hiện' : 'Ẩn'} tiếng Việt</button>
      </div>
      <div class="dlg ${ui.hideVi ? 'hide-vi' : ''}" data-dlg="${d.id}">
        ${d.lines.map(([who, en, vi], i) => `
          <div class="line ${i % 2 ? 'b' : 'a'}">
            ${TTS ? `<button class="icon-btn" data-act="speak" data-text="${esc(en)}" aria-label="Nghe">🔊</button>` : ''}
            <div class="bubble"><span class="who">${esc(who)}</span><p class="en">${esc(en)}</p><p class="vi">${esc(vi)}</p></div>
          </div>`).join('')}
      </div>`;
  }

  function renderTalkStep(L) {
    const d = DIALOGUES.find(x => x.id === L.dialogueId);
    return `
      <section class="card">
        <h2>Mẫu câu hôm nay</h2>
        <p class="muted small">Nghe và nói to theo mỗi câu 2–3 lần.</p>
        ${L.phraseIds.map(id => phraseRow(PHRASES[id], true)).join('')}
      </section>
      <section class="card">
        <div class="row between"><h2 style="margin:0">Hội thoại: ${esc(d.title)}</h2><span class="tag ${d.cat}">${TOPIC[d.cat]}</span></div>
        <p class="muted small" style="margin-top:6px">Mẹo: nghe một lượt, sau đó ẩn tiếng Việt và thử đọc vai B.</p>
        ${dialogueBlock(d)}
      </section>
      <button class="btn primary big" data-act="goto" data-step="3">Làm bài kiểm tra nhanh →</button>`;
  }

  function renderQuiz() {
    const q = ui.quiz;
    if (!q.list.length) return `<div class="card center"><p>Chưa có câu hỏi nào.</p></div>`;
    const cur = q.list[q.i], a = q.answered;
    const pct = Math.round((q.i / q.list.length) * 100);
    const opts = cur.options.map((o, i) => {
      let cls = '';
      if (a) { if (o === cur.answer) cls = 'correct'; else if (i === a.idx) cls = 'wrong'; }
      return `<button class="opt ${cls}" data-act="answer" data-i="${i}" ${a ? 'disabled' : ''}><span class="k">${i + 1}</span>${esc(o)}</button>`;
    }).join('');
    let fb = '';
    if (a) {
      const detail = cur.ref
        ? `<b>${esc(cur.ref.w)}</b> — ${esc(cur.ref.vi)}<br><span class="small">${esc(cur.ref.ex)}</span>`
        : `<b>${esc(cur.refP.en)}</b><br><span class="small">${esc(cur.refP.vi)}</span>`;
      fb = `<div class="feedback ${a.ok ? 'ok' : 'bad'}">
          <div class="title">${a.ok ? '✓ Chính xác!' : '✗ Chưa đúng — câu này sẽ được hỏi lại'}</div>${detail}
        </div>
        <button class="btn primary big" style="margin-top:14px" data-act="qnext">${q.i === q.list.length - 1 ? 'Xem kết quả' : 'Câu tiếp →'}</button>`;
    }
    return `<section class="card">
      <div class="row between small muted"><span>Câu ${q.i + 1}/${q.list.length}</span><span>✓ ${q.score}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <p class="qtype">${cur.label}${cur.prompt ? ':' : ''}</p>
      ${cur.audio ? `<button class="listen-big" data-act="speak" data-text="${esc(cur.speak)}" aria-label="Nghe lại">🔊</button>`
                  : `<h2 class="prompt">${esc(cur.prompt)}</h2>`}
      <div class="options">${opts}</div>
      ${fb}
    </section>`;
  }

  function renderDone(L) {
    const mins = L.timeSpent ? Math.max(1, Math.round(L.timeSpent / 60000)) : '–';
    const pr = ui.practiceResult;
    const learned = Object.keys(S.words).filter(id => VBY[id]).length;
    return `
      <section class="card">
        <div class="done-emoji">🎉</div>
        <h1 class="center">Xong bài hôm nay!</h1>
        <p class="center muted">Quay lại vào ngày mai để giữ chuỗi ngày học nhé.</p>
        <div class="stats">
          <div class="stat"><b>${L.total ? `${L.score}/${L.total}` : '–'}</b><span>câu đúng lần đầu</span></div>
          <div class="stat"><b>${mins} phút</b><span>thời gian học</span></div>
          <div class="stat"><b>🔥 ${currentStreak()}</b><span>ngày liên tiếp</span></div>
          <div class="stat"><b>${learned}/${VOCAB.length}</b><span>từ đã học</span></div>
        </div>
        ${pr ? `<p class="center"><b>Luyện thêm:</b> đúng ${pr.score}/${pr.total} câu.</p>` : ''}
        <div class="row" style="justify-content:center">
          <button class="btn primary" data-act="practice">💪 Luyện thêm 10 từ</button>
          <a class="btn" href="#talk" style="text-decoration:none">Xem thêm hội thoại</a>
        </div>
      </section>
      <section class="card streak-card"><div class="flame">🔥</div><div><b>Tuần này</b>${weekStrip()}</div></section>`;
  }

  // ================= GIAO DIỆN: TỪ VỰNG =================
  function wordStatus(v) {
    const r = S.words[v.id];
    if (!r) return ['new', 'Chưa học'];
    if (r.box >= 4) return ['mastered', 'Đã thuộc'];
    return ['learning', 'Đang học'];
  }
  function renderVocab() {
    const learned = VOCAB.filter(v => S.words[v.id]).length;
    const filters = [['all', 'Tất cả'], ['office', 'Văn phòng'], ['street', 'Đường phố'], ['learning', 'Đang học'], ['mastered', 'Đã thuộc'], ['new', 'Chưa học']];
    return `
      <div class="page-head"><h1>Từ vựng</h1><p class="muted">${VOCAB.length} từ · đã học ${learned}</p></div>
      <input id="vq" class="search" type="search" placeholder="Tìm từ tiếng Anh hoặc nghĩa tiếng Việt…" value="${esc(ui.vq)}">
      <div class="chips">${filters.map(([k, n]) => `<button class="chip ${ui.vf === k ? 'active' : ''}" data-act="vf" data-v="${k}">${n}</button>`).join('')}</div>
      <section class="card" id="vlist">${vocabList()}</section>`;
  }
  function vocabList() {
    const q = ui.vq.trim().toLowerCase();
    const list = VOCAB.filter(v => {
      if (ui.vf === 'office' || ui.vf === 'street') { if (v.topic !== ui.vf) return false; }
      else if (ui.vf !== 'all' && wordStatus(v)[0] !== ui.vf) return false;
      return !q || v.w.toLowerCase().includes(q) || v.vi.toLowerCase().includes(q);
    });
    if (!list.length) return `<p class="empty">Không có từ nào phù hợp.</p>`;
    return list.map(v => {
      const [cls, txt] = wordStatus(v);
      return `<div class="vitem">
        ${TTS ? `<button class="icon-btn" data-act="speak" data-text="${esc(v.w)}" aria-label="Nghe">🔊</button>` : ''}
        <div class="main">
          <div><span class="w">${esc(v.w)}</span><span class="pos">${esc(v.pos)}</span> — ${esc(v.vi)}</div>
          <p class="ex">${esc(v.ex)}</p><p class="exvi">${esc(v.exVi)}</p>
        </div>
        <span class="dot ${cls}">${txt}</span>
      </div>`;
    }).join('');
  }

  // ================= GIAO DIỆN: GIAO TIẾP =================
  function renderTalk() {
    const seg = `<div class="seg">
      <button class="${ui.talk === 'phrases' ? 'active' : ''}" data-act="talk" data-v="phrases">Mẫu câu</button>
      <button class="${ui.talk === 'dialogues' ? 'active' : ''}" data-act="talk" data-v="dialogues">Hội thoại</button>
    </div>`;
    let body;
    if (ui.talk === 'phrases') {
      const cats = ['street', 'office', 'casual'];
      const list = PHRASES.filter(p => p.cat === ui.pcat);
      const groups = {}; list.forEach(p => (groups[p.sit] = groups[p.sit] || []).push(p));
      body = `<div class="chips">${cats.map(c => `<button class="chip ${ui.pcat === c ? 'active' : ''}" data-act="pcat" data-v="${c}">${TOPIC[c]}</button>`).join('')}</div>
        <section class="card">${Object.entries(groups).map(([sit, ps]) => `<p class="group-title">${esc(sit)}</p>${ps.map(p => phraseRow(p, false)).join('')}`).join('')}</section>`;
    } else {
      const cats = [['all', 'Tất cả'], ['street', 'Đường phố'], ['office', 'Văn phòng']];
      const list = DIALOGUES.filter(d => ui.dcat === 'all' || d.cat === ui.dcat);
      body = `<div class="chips">${cats.map(([k, n]) => `<button class="chip ${ui.dcat === k ? 'active' : ''}" data-act="dcat" data-v="${k}">${n}</button>`).join('')}</div>
        ${list.map(d => `<section class="card">
          <div class="row between dlg-item" data-act="open" data-id="${d.id}">
            <div><h3>${esc(d.title)}</h3><span class="muted small">${d.lines.length} câu</span></div>
            <div class="row"><span class="tag ${d.cat}">${TOPIC[d.cat]}</span><span class="muted">${ui.open === d.id ? '▲' : '▼'}</span></div>
          </div>
          ${ui.open === d.id ? dialogueBlock(d) : ''}
        </section>`).join('')}`;
    }
    return `<div class="page-head"><h1>Giao tiếp</h1><p class="muted">Câu nói dùng ngay ngoài đường và ở văn phòng</p></div>${seg}${body}`;
  }

  // ================= GIAO DIỆN: TIẾN ĐỘ =================
  function renderProgress() {
    const t = ymd();
    const ids = Object.keys(S.words).filter(id => VBY[id]);
    const mastered = ids.filter(id => S.words[id].box >= 4).length;
    const due = ids.filter(id => S.words[id].due <= t).length;
    const days = Object.keys(S.history).length;
    const offset = (parse(t).getDay() + 6) % 7; // thứ Hai = 0
    const start = addDays(t, -(28 + offset));
    let cells = '';
    for (let k = 0; k < 35; k++) {
      const d = addDays(start, k), future = d > t;
      cells += `<i class="${S.history[d] ? 'on' : ''} ${future ? 'future' : ''} ${d === t ? 'today' : ''}" title="${fmtVN(d)}">${parse(d).getDate()}</i>`;
    }
    const voiceOpts = voices.map(v => `<option value="${esc(v.name)}" ${v.name === S.voice ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    return `
      <div class="page-head"><h1>Tiến độ</h1><p class="muted">Dữ liệu lưu trên trình duyệt của bạn</p></div>
      <div class="stats on-bg">
        <div class="stat"><b>🔥 ${currentStreak()}</b><span>ngày liên tiếp</span></div>
        <div class="stat"><b>${days}</b><span>ngày đã học</span></div>
        <div class="stat"><b>${ids.length}/${VOCAB.length}</b><span>từ đã học</span></div>
        <div class="stat"><b>${mastered}</b><span>từ đã thuộc</span></div>
        <div class="stat"><b>${due}</b><span>từ cần ôn hôm nay</span></div>
      </div>
      <section class="card">
        <h2>5 tuần gần nhất</h2>
        <div class="cal-head">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(x => `<span>${x}</span>`).join('')}</div>
        <div class="cal">${cells}</div>
      </section>
      <section class="card">
        <h2>Cài đặt</h2>
        <div class="setting"><label>Thời lượng mỗi ngày</label>
          <div class="mode"><button class="${S.mode === 5 ? 'active' : ''}" data-act="mode" data-m="5">5 phút</button><button class="${S.mode === 10 ? 'active' : ''}" data-act="mode" data-m="10">10 phút</button></div>
        </div>
        ${TTS ? `
        <div class="setting"><label for="rate">Tốc độ đọc: <span id="rateVal">${S.rate.toFixed(1)}×</span></label>
          <input id="rate" type="range" min="0.6" max="1.2" step="0.1" value="${S.rate}"></div>
        <div class="setting"><label for="voice">Giọng đọc</label>
          <div class="row"><select id="voice"><option value="">Mặc định</option>${voiceOpts}</select>
          <button class="btn" data-act="speak" data-text="Hello! Nice to meet you.">Nghe thử</button></div>
        </div>` : '<p class="muted">Trình duyệt này không hỗ trợ đọc phát âm.</p>'}
      </section>
      <section class="card">
        <h2>Dữ liệu</h2>
        <p class="muted small">Tiến độ chỉ nằm trên trình duyệt này. Xuất ra file để chuyển sang máy khác.</p>
        <div class="row">
          <button class="btn" data-act="export">⬇ Xuất tiến độ</button>
          <button class="btn" data-act="import">⬆ Nhập tiến độ</button>
          <button class="btn danger" data-act="reset">Xóa toàn bộ tiến độ</button>
          <input id="importFile" type="file" accept="application/json,.json" hidden>
        </div>
      </section>
      <p class="footer-note">Mỗi ngày một chút — đều đặn quan trọng hơn học nhiều.</p>`;
  }

  // ================= RENDER & SỰ KIỆN =================
  const view = document.getElementById('view');
  const RENDER = { today: renderToday, vocab: renderVocab, talk: renderTalk, progress: renderProgress };
  function render() {
    document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === ui.tab));
    view.innerHTML = RENDER[ui.tab]();
    // Tự đọc câu hỏi nghe
    if (ui.tab === 'today' && ui.quiz && !ui.quiz.answered) {
      const cur = ui.quiz.list[ui.quiz.i];
      if (cur && cur.audio && !cur.played) { cur.played = true; setTimeout(() => say(cur.speak), 250); }
    }
  }
  function setTab(tab) {
    if (!TABS.includes(tab)) tab = 'today';
    if (tab !== ui.tab) stopAudio();
    ui.tab = tab; render(); window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => setTab(location.hash.slice(1)));

  const ACT = {
    mode(el) {
      S.mode = Number(el.dataset.m);
      const L = S.lesson;
      if (L && !L.done && L.step === 0) S.lesson = null;
      save(); render();
    },
    start() {
      const L = getLesson();
      L.step = 1; L.started = Date.now(); ui.card = 0; ui.flipped = false; save(); render();
      const ids = cardIds(L); if (ids.length) say(VBY[ids[0]].w);
    },
    flip() {
      ui.flipped = !ui.flipped;
      const f = document.querySelector('.flash'); if (f) f.classList.toggle('flipped', ui.flipped);
    },
    card(el) {
      const L = getLesson(), ids = cardIds(L);
      ui.card = Math.max(0, Math.min(ids.length - 1, ui.card + Number(el.dataset.d)));
      ui.flipped = false; render(); say(VBY[ids[ui.card]].w);
    },
    goto(el) {
      stopAudio();
      const L = getLesson(); L.step = Number(el.dataset.step);
      if (L.step === 3) ui.quiz = makeQuiz(L.newIds.concat(L.reviewIds), L.phraseIds.slice(0, 2), false);
      save(); render(); window.scrollTo(0, 0);
    },
    speak(el) { say(el.dataset.text); },
    play(el) { playDialogue(DIALOGUES.find(d => d.id === el.dataset.id)); },
    stop() { stopAudio(); document.querySelectorAll('.line.speaking').forEach(x => x.classList.remove('speaking')); },
    'toggle-vi'() { ui.hideVi = !ui.hideVi; stopAudio(); render(); },
    answer(el) { answer(Number(el.dataset.i)); },
    qnext() { nextQuestion(); window.scrollTo(0, 0); },
    practice() {
      const ids = shuffle(Object.keys(S.words).filter(id => VBY[id])).slice(0, 10);
      if (ids.length < 4) { alert('Học thêm vài bài để có đủ từ luyện tập nhé!'); return; }
      ui.practiceResult = null; ui.quiz = makeQuiz(ids, [], true); render(); window.scrollTo(0, 0);
    },
    vf(el) { ui.vf = el.dataset.v; render(); },
    talk(el) { stopAudio(); ui.talk = el.dataset.v; render(); },
    pcat(el) { ui.pcat = el.dataset.v; render(); },
    dcat(el) { ui.dcat = el.dataset.v; render(); },
    open(el) { stopAudio(); ui.open = ui.open === el.dataset.id ? null : el.dataset.id; render(); },
    export() {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `tien-do-tieng-anh-${ymd()}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    import() { document.getElementById('importFile').click(); },
    reset() {
      if (!confirm('Xóa toàn bộ tiến độ học? Thao tác này không hoàn tác được.')) return;
      S = fresh(); ui.quiz = null; ui.practiceResult = null; save(); render();
    }
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el, e); }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'vq') { ui.vq = e.target.value; const box = document.getElementById('vlist'); if (box) box.innerHTML = vocabList(); }
    if (e.target.id === 'rate') { S.rate = Number(e.target.value); document.getElementById('rateVal').textContent = S.rate.toFixed(1) + '×'; save(); }
  });

  document.addEventListener('change', e => {
    if (e.target.id === 'voice') { S.voice = e.target.value; save(); say('Hello! Nice to meet you.'); }
    if (e.target.id === 'importFile' && e.target.files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          if (!data || typeof data.words !== 'object') throw new Error('bad');
          S = Object.assign(fresh(), data); save(); render(); alert('Đã nhập tiến độ thành công!');
        } catch (err) { alert('File không hợp lệ.'); }
      };
      reader.readAsText(e.target.files[0]);
    }
  });

  // Phím tắt: Space/Enter lật thẻ, ← → chuyển thẻ, 1–4 chọn đáp án, Enter câu tiếp
  document.addEventListener('keydown', e => {
    if (ui.tab !== 'today' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const L = S.lesson;
    if (ui.quiz) {
      const q = ui.quiz;
      if (!q.answered && /^[1-4]$/.test(e.key)) { const i = Number(e.key) - 1; if (q.list[q.i] && i < q.list[q.i].options.length) answer(i); }
      else if (q.answered && e.key === 'Enter') { e.preventDefault(); nextQuestion(); }
    } else if (L && L.step === 1 && !L.done) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); ACT.flip(); }
      else if (e.key === 'ArrowRight' && ui.card < cardIds(L).length - 1) ACT.card({ dataset: { d: 1 } });
      else if (e.key === 'ArrowLeft' && ui.card > 0) ACT.card({ dataset: { d: -1 } });
    }
  });

  // Đồng hồ trong bài học
  setInterval(() => {
    const el = document.getElementById('timer');
    if (el && S.lesson && S.lesson.started) el.textContent = fmtTime(Date.now() - S.lesson.started);
  }, 1000);

  // Sang ngày mới khi tab vẫn mở → làm mới bài học
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S.lesson && S.lesson.date !== ymd()) { ui.quiz = null; render(); }
  });

  setTab(location.hash.slice(1) || 'today');
})();
