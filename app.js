/* Sailing 101 Study Guide — Engine
   Progress is stored in localStorage, scoped per-browser so multiple people
   on shared/different devices each get their own independent history without
   any login. */

const STORAGE_KEY = "sailing101_progress_v1";
const FORMAT_KEY = "sailing101_answer_format_v1";
const SESSION_SIZE = 15;

// ---------- Persistence ----------

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    console.warn("Could not read saved progress, starting fresh.", e);
    return {};
  }
}

function saveProgress(progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch (e) {
    console.warn("Could not save progress (storage may be full/blocked).", e);
  }
}

let PROGRESS = loadProgress();

// "typed" = fill-in-the-blank questions require typing an answer.
// "mc" = fill-in-the-blank questions are auto-converted to multiple choice
// (matching/diagram questions are already choice-based either way).
function loadAnswerFormat() {
  try {
    return localStorage.getItem(FORMAT_KEY) === "mc" ? "mc" : "typed";
  } catch (e) {
    return "typed";
  }
}

function saveAnswerFormat(fmt) {
  try {
    localStorage.setItem(FORMAT_KEY, fmt);
  } catch (e) {
    console.warn("Could not save answer format preference.", e);
  }
}

let ANSWER_FORMAT = loadAnswerFormat();

function statFor(id) {
  if (!PROGRESS[id]) {
    PROGRESS[id] = { seen: 0, correct: 0, incorrect: 0, streak: 0, box: 0, lastResult: null };
  }
  return PROGRESS[id];
}

function recordResult(id, wasCorrect) {
  const s = statFor(id);
  s.seen += 1;
  if (wasCorrect) {
    s.correct += 1;
    s.streak += 1;
    s.box = Math.min(4, s.box + 1);
  } else {
    s.incorrect += 1;
    s.streak = 0;
    s.box = 0;
  }
  s.lastResult = wasCorrect;
  saveProgress(PROGRESS);
}

function weightFor(id) {
  const s = statFor(id);
  if (s.seen === 0) return 4; // prioritize new material early on
  const missWeight = 1 + s.incorrect * 2.2;
  const masteryDamp = 1 + s.box * 0.9;
  return Math.max(0.4, missWeight / masteryDamp);
}

function masteryLabel(id) {
  const s = statFor(id);
  if (s.seen === 0) return "new";
  if (s.box >= 3) return "mastered";
  if (s.incorrect > 0 && s.box === 0) return "struggling";
  return "learning";
}

// ---------- Question pool helpers ----------

function allQuestions() {
  const out = [];
  SAILING_DATA.chapters.forEach((ch) => {
    ch.questions.forEach((q) => out.push({ ...q, chapterId: ch.id, chapterTitle: ch.title }));
  });
  return out;
}

const ALL_QUESTIONS = allQuestions();
const QUESTION_BY_ID = Object.fromEntries(ALL_QUESTIONS.map((q) => [q.id, q]));

function chapterMastery(chapterId) {
  const qs = ALL_QUESTIONS.filter((q) => q.chapterId === chapterId);
  if (!qs.length) return 0;
  const total = qs.reduce((sum, q) => sum + statFor(q.id).box, 0);
  return Math.round((total / (qs.length * 4)) * 100);
}

function overallMastery() {
  if (!ALL_QUESTIONS.length) return 0;
  const total = ALL_QUESTIONS.reduce((sum, q) => sum + statFor(q.id).box, 0);
  return Math.round((total / (ALL_QUESTIONS.length * 4)) * 100);
}

function missedCount() {
  return ALL_QUESTIONS.filter((q) => statFor(q.id).incorrect > 0 && statFor(q.id).box < 2).length;
}

// ---------- Auto-generated multiple choice for fill-in-blank questions ----------

const BLANK_ANSWER_TEXTS = ALL_QUESTIONS.filter((q) => q.type === "blank").map((q) => ({
  id: q.id,
  chapterId: q.chapterId,
  text: q.answers.map((slot) => slot[0]).join(", "),
}));

// Builds a 4-option multiple-choice version of a fill-in-blank question:
// the real answer plus 3 distractors pulled from other questions' answers
// (same chapter first, so distractors stay topically plausible).
function buildMCForBlank(q) {
  const correctText = q.answers.map((slot) => slot[0]).join(", ");
  const sameChapter = shuffle(
    BLANK_ANSWER_TEXTS.filter((a) => a.chapterId === q.chapterId && a.id !== q.id && a.text !== correctText)
  );
  const others = shuffle(
    BLANK_ANSWER_TEXTS.filter((a) => a.chapterId !== q.chapterId && a.id !== q.id && a.text !== correctText)
  );
  const distractorPool = [...sameChapter, ...others];
  const seen = new Set([correctText.toLowerCase()]);
  const distractors = [];
  for (const cand of distractorPool) {
    const key = cand.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(cand.text);
    if (distractors.length === 3) break;
  }
  const options = shuffle([correctText, ...distractors]);
  return { ...q, options, correct: options.indexOf(correctText) };
}

function weightedSample(pool, n) {
  const items = pool.map((q) => ({ q, w: weightFor(q.id) * (0.75 + Math.random() * 0.5) }));
  items.sort((a, b) => b.w - a.w);
  const picked = items.slice(0, n).map((i) => i.q);
  // shuffle the picked order so heavy-weighted items aren't always first
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalize(str) {
  return (str || "")
    .toLowerCase()
    .trim()
    .replace(/[.,!?"']/g, "")
    .replace(/\s+/g, " ");
}

function blankMatches(userText, acceptedList) {
  const u = normalize(userText);
  if (!u) return false;
  return acceptedList.some((acc) => {
    const a = normalize(acc);
    if (u === a) return true;
    // lenient: accept if the meaningful word is contained either direction
    if (a.length >= 3 && (u.includes(a) || a.includes(u))) return true;
    return false;
  });
}

// ---------- App State ----------

const state = {
  screen: "home", // home | quiz | summary
  session: null,
};

const root = document.getElementById("app");

function go(screen, payload) {
  state.screen = screen;
  if (payload) Object.assign(state, payload);
  render();
}

// ---------- Session builder ----------

function buildSession(mode, chapterId) {
  let pool;
  let label;
  if (mode === "all") {
    pool = ALL_QUESTIONS;
    label = "Adaptive Study — All Chapters";
  } else if (mode === "chapter") {
    pool = ALL_QUESTIONS.filter((q) => q.chapterId === chapterId);
    label = SAILING_DATA.chapters.find((c) => c.id === chapterId).title;
  } else if (mode === "missed") {
    pool = ALL_QUESTIONS.filter((q) => statFor(q.id).incorrect > 0 && statFor(q.id).box < 2);
    label = "Review Missed Questions";
  } else if (mode === "test") {
    pool = chapterId ? ALL_QUESTIONS.filter((q) => q.chapterId === chapterId) : ALL_QUESTIONS;
    label = chapterId ? `Practice Test — ${SAILING_DATA.chapters.find((c) => c.id === chapterId).title}` : "Practice Test — Full Course";
  }

  const size = mode === "test" ? pool.length : Math.min(SESSION_SIZE, pool.length);
  const questions = mode === "test" ? shuffle(pool) : weightedSample(pool, size);

  return {
    mode,
    label,
    questions,
    index: 0,
    correctCount: 0,
    results: [], // {id, correct}
    answered: false,
  };
}

// ---------- Rendering: Home ----------

function renderHome() {
  const overall = overallMastery();
  const missed = missedCount();

  const chapterRows = SAILING_DATA.chapters
    .map((ch) => {
      const m = chapterMastery(ch.id);
      return `
      <div class="chapter-row" data-chapter="${ch.id}">
        <div class="name">${ch.title}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${m}%"></div></div>
        <div class="mastery-num">${m}%</div>
      </div>`;
    })
    .join("");

  root.innerHTML = `
    <header class="top">
      <h1><span class="wave">⛵</span> Sailing 101 Study Guide</h1>
      <div style="display:flex; gap:8px;">
        <a class="pill-btn" href="answer-key.html" style="text-decoration:none;">Answer Key</a>
        <button class="pill-btn" id="reset-btn">Reset Progress</button>
      </div>
    </header>

    <div class="format-toggle-row">
      <span class="format-toggle-label">Answer format for fill-in-the-blank questions:</span>
      <div class="segmented" id="format-toggle">
        <button class="segment ${ANSWER_FORMAT === "typed" ? "active" : ""}" data-fmt="typed">⌨️ Type the Answer</button>
        <button class="segment ${ANSWER_FORMAT === "mc" ? "active" : ""}" data-fmt="mc">🔘 Multiple Choice</button>
      </div>
    </div>

    <div class="summary-card">
      <div style="font-size:0.85rem; opacity:0.85; text-transform:uppercase; letter-spacing:.05em;">Overall Mastery</div>
      <div class="stat-row">
        <div class="stat"><div class="num">${overall}%</div><div class="label">Mastered</div></div>
        <div class="stat"><div class="num">${ALL_QUESTIONS.length}</div><div class="label">Total Questions</div></div>
        <div class="stat"><div class="num">${missed}</div><div class="label">Need Review</div></div>
        <div class="stat"><div class="num">${SAILING_DATA.chapters.length}</div><div class="label">Chapters</div></div>
      </div>
    </div>

    <h2 class="section-title">Study Modes</h2>
    <div class="mode-grid">
      <button class="mode-card" id="mode-all">
        <div class="icon">🎯</div>
        <h3>Adaptive Study</h3>
        <p>Mixed questions from every chapter. Weighted toward things you've missed, with fresh material sprinkled in.</p>
      </button>
      <button class="mode-card ${missed === 0 ? "disabled" : ""}" id="mode-missed" ${missed === 0 ? "disabled" : ""}>
        <div class="icon">🔁</div>
        <h3>Review Missed</h3>
        <p>Focused practice on exactly the questions you've gotten wrong recently.</p>
        <div class="count">${missed} to review</div>
      </button>
      <button class="mode-card" id="mode-test">
        <div class="icon">📝</div>
        <h3>Full Practice Test</h3>
        <p>Every question, once each, in random order — no reinforcement weighting. Good for a real self-check.</p>
      </button>
    </div>

    <h2 class="section-title">Study or Test by Chapter</h2>
    ${chapterRows}

    <p class="footer-note">Progress is saved in this browser only (no account needed) — clearing site data or switching browsers/devices starts fresh.</p>
  `;

  document.getElementById("mode-all").onclick = () => go("quiz", { session: buildSession("all") });
  const missedBtn = document.getElementById("mode-missed");
  if (missedBtn && !missedBtn.disabled) missedBtn.onclick = () => go("quiz", { session: buildSession("missed") });
  document.getElementById("mode-test").onclick = () => go("quiz", { session: buildSession("test") });
  document.getElementById("reset-btn").onclick = () => {
    if (confirm("Reset all saved progress in this browser? This can't be undone.")) {
      PROGRESS = {};
      saveProgress(PROGRESS);
      render();
    }
  };

  document.querySelectorAll(".chapter-row").forEach((row) => {
    row.onclick = () => {
      const chapterId = row.dataset.chapter;
      showChapterMenu(chapterId);
    };
  });

  document.querySelectorAll("#format-toggle .segment").forEach((btn) => {
    btn.onclick = () => {
      ANSWER_FORMAT = btn.dataset.fmt;
      saveAnswerFormat(ANSWER_FORMAT);
      render();
    };
  });
}

function showChapterMenu(chapterId) {
  const ch = SAILING_DATA.chapters.find((c) => c.id === chapterId);
  const doStudy = confirm(`${ch.title}\n\nOK = Adaptive study on this chapter\nCancel = Practice test on this chapter`);
  if (doStudy) {
    go("quiz", { session: buildSession("chapter", chapterId) });
  } else {
    go("quiz", { session: buildSession("test", chapterId) });
  }
}

// ---------- Rendering: Quiz ----------

function currentQuestion() {
  return state.session.questions[state.session.index];
}

function renderQuiz() {
  const s = state.session;
  const q = currentQuestion();
  const total = s.questions.length;
  const pct = Math.round((s.index / total) * 100);
  const missedBefore = statFor(q.id).incorrect > 0;

  root.innerHTML = `
    <header class="top">
      <h1><span class="wave">⛵</span> ${s.label}</h1>
      <button class="pill-btn" id="quit-btn">Exit</button>
    </header>
    <div class="quiz-top">
      <span>Question ${s.index + 1} of ${total}</span>
      <span>Score: ${s.correctCount}/${s.results.length}</span>
    </div>
    <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
    <div class="card" id="question-card">
      <span class="tag ${missedBefore ? "missed" : ""}">${q.chapterTitle}${missedBefore ? " · previously missed" : ""}</span>
      ${q.type === "blank" && ANSWER_FORMAT === "mc" ? '<span class="tag">🔘 multiple choice</span>' : ""}
      <div id="question-body"></div>
    </div>
  `;

  document.getElementById("quit-btn").onclick = () => {
    if (s.results.length === 0 || confirm("Exit this session? Your progress so far will be saved.")) go("home");
  };

  const body = document.getElementById("question-body");
  if (q.type === "blank" && ANSWER_FORMAT === "mc") renderMCQuestion(body, buildMCForBlank(q));
  else if (q.type === "blank") renderBlankQuestion(body, q);
  else if (q.type === "mc") renderMCQuestion(body, q);
  else if (q.type === "match") renderMatchQuestion(body, q);
}

function appendActions(container, onSubmit) {
  const row = document.createElement("div");
  row.className = "actions-row";
  const submitBtn = document.createElement("button");
  submitBtn.className = "btn primary";
  submitBtn.textContent = "Check Answer";
  submitBtn.onclick = onSubmit;
  row.appendChild(submitBtn);
  container.appendChild(row);
  return submitBtn;
}

function proceedButton(container, isCorrectOverall, explain) {
  const banner = document.createElement("div");
  banner.className = "feedback-banner " + (isCorrectOverall ? "correct" : "incorrect");
  banner.innerHTML = `${isCorrectOverall ? "✅ Correct!" : "❌ Not quite."}${explain ? `<div class="explain">${explain}</div>` : ""}`;
  container.appendChild(banner);

  const row = document.createElement("div");
  row.className = "actions-row";
  const nextBtn = document.createElement("button");
  nextBtn.className = "btn primary";
  const s = state.session;
  const isLast = s.index >= s.questions.length - 1;
  nextBtn.textContent = isLast ? "See Results" : "Next Question →";
  nextBtn.onclick = () => {
    if (isLast) {
      go("summary");
    } else {
      s.index += 1;
      render();
    }
  };
  row.appendChild(nextBtn);
  container.appendChild(row);
  nextBtn.focus();
}

function finishQuestion(q, wasCorrect) {
  const s = state.session;
  recordResult(q.id, wasCorrect);
  s.results.push({ id: q.id, correct: wasCorrect });
  if (wasCorrect) s.correctCount += 1;
}

// --- Blank rendering ---

function renderBlankQuestion(container, q) {
  const promptEl = document.createElement("div");
  promptEl.className = "question-prompt";
  const parts = q.prompt.split("___");
  const inputs = [];
  parts.forEach((part, i) => {
    promptEl.appendChild(document.createTextNode(part));
    if (i < parts.length - 1) {
      const input = document.createElement("input");
      input.className = "blank-input";
      input.type = "text";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.size = 10;
      inputs.push(input);
      promptEl.appendChild(input);
    }
  });
  container.appendChild(promptEl);

  const submitBtn = appendActions(container, () => {
    let allCorrect = true;
    inputs.forEach((input, i) => {
      const accepted = q.answers[i] || [];
      const ok = blankMatches(input.value, accepted);
      input.classList.add(ok ? "correct" : "incorrect");
      input.disabled = true;
      if (!ok) allCorrect = false;
    });
    submitBtn.remove();
    const correctText = q.answers.map((a) => a[0]).join(" / ");
    finishQuestion(q, allCorrect);
    proceedButton(container, allCorrect, `Correct answer: <strong>${escapeHtml(correctText)}</strong>`);
  });

  if (inputs[0]) {
    setTimeout(() => inputs[0].focus(), 0);
    inputs.forEach((input, i) => {
      input.onkeydown = (e) => {
        if (e.key === "Enter") {
          if (i < inputs.length - 1) inputs[i + 1].focus();
          else submitBtn.click();
        }
      };
    });
  }
}

// --- Multiple choice rendering ---

function renderMCQuestion(container, q) {
  const promptEl = document.createElement("div");
  promptEl.className = "question-prompt";
  promptEl.textContent = q.prompt;
  container.appendChild(promptEl);

  const optOrder = shuffle(q.options.map((opt, i) => ({ opt, i })));
  const list = document.createElement("div");
  list.className = "options-list";
  let selectedIdx = null;
  const buttons = [];

  optOrder.forEach(({ opt, i }) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.textContent = opt;
    btn.onclick = () => {
      selectedIdx = i;
      buttons.forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
    };
    buttons.push(btn);
    list.appendChild(btn);
  });
  container.appendChild(list);

  const submitBtn = appendActions(container, () => {
    if (selectedIdx === null) {
      alert("Pick an answer first.");
      return;
    }
    buttons.forEach((b, idx) => {
      const originalIdx = optOrder[idx].i;
      b.disabled = true;
      if (originalIdx === q.correct) b.classList.add("correct");
      else if (originalIdx === selectedIdx) b.classList.add("incorrect");
    });
    const wasCorrect = selectedIdx === q.correct;
    submitBtn.remove();
    finishQuestion(q, wasCorrect);
    proceedButton(container, wasCorrect, wasCorrect ? "" : `Correct answer: <strong>${escapeHtml(q.options[q.correct])}</strong>`);
  });
}

// --- Match rendering ---

function renderMatchQuestion(container, q) {
  const promptEl = document.createElement("div");
  promptEl.className = "question-prompt";
  promptEl.textContent = q.prompt;
  container.appendChild(promptEl);

  if (q.image) {
    const wrap = document.createElement("div");
    wrap.className = "diagram-wrap";
    const img = document.createElement("img");
    img.src = q.image;
    img.alt = "Diagram";
    wrap.appendChild(img);
    container.appendChild(wrap);
  }

  const rightOptions = shuffle(q.pairs.map((p) => p.right));
  const rows = [];
  const orderedPairs = shuffle(q.pairs);

  orderedPairs.forEach((pair) => {
    const row = document.createElement("div");
    row.className = "match-row";
    const label = document.createElement("div");
    label.className = "left-label";
    label.textContent = pair.left;
    row.appendChild(label);

    const select = document.createElement("select");
    const blankOpt = document.createElement("option");
    blankOpt.value = "";
    blankOpt.textContent = "— choose —";
    select.appendChild(blankOpt);
    rightOptions.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r;
      opt.textContent = r;
      select.appendChild(opt);
    });
    row.appendChild(select);

    const mark = document.createElement("div");
    mark.className = "mark";
    row.appendChild(mark);

    rows.push({ pair, select, mark, row });
    container.appendChild(row);
  });

  const submitBtn = appendActions(container, () => {
    let allCorrect = true;
    let anyEmpty = false;
    rows.forEach(({ pair, select }) => {
      if (!select.value) anyEmpty = true;
    });
    if (anyEmpty && !confirm("Some items are unmatched. Check answer anyway?")) return;

    rows.forEach(({ pair, select, mark }) => {
      const ok = select.value === pair.right;
      select.disabled = true;
      select.classList.add(ok ? "correct" : "incorrect");
      mark.textContent = ok ? "✅" : "❌";
      if (!ok) {
        allCorrect = false;
        const correctOpt = document.createElement("div");
        correctOpt.style.fontSize = "0.78rem";
        correctOpt.style.color = "var(--muted)";
        correctOpt.textContent = `Correct: ${pair.right}`;
        select.insertAdjacentElement("afterend", correctOpt);
      }
    });
    submitBtn.remove();
    finishQuestion(q, allCorrect);
    proceedButton(container, allCorrect, allCorrect ? "" : "Missed pairs are marked above — this item will resurface for review.");
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------- Rendering: Summary ----------

function renderSummary() {
  const s = state.session;
  const total = s.results.length;
  const pct = total ? Math.round((s.correctCount / total) * 100) : 0;

  const byChapter = {};
  s.results.forEach((r) => {
    const q = QUESTION_BY_ID[r.id];
    byChapter[q.chapterId] = byChapter[q.chapterId] || { title: q.chapterTitle, correct: 0, total: 0 };
    byChapter[q.chapterId].total += 1;
    if (r.correct) byChapter[q.chapterId].correct += 1;
  });

  const chapterRows = Object.values(byChapter)
    .map((c) => {
      const p = Math.round((c.correct / c.total) * 100);
      return `<div class="chapter-row">
        <div class="name">${c.title}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${p}%"></div></div>
        <div class="mastery-num">${c.correct}/${c.total}</div>
      </div>`;
    })
    .join("");

  const resultList = s.results
    .map((r) => {
      const q = QUESTION_BY_ID[r.id];
      return `<div class="result-item ${r.correct ? "ok" : "bad"}">
        <span class="mark">${r.correct ? "✅" : "❌"}</span>
        <span>${escapeHtml(q.prompt.replace(/___/g, "____"))}</span>
      </div>`;
    })
    .join("");

  root.innerHTML = `
    <header class="top">
      <h1><span class="wave">⛵</span> Session Complete</h1>
    </header>
    <div class="summary-card">
      <div style="font-size:0.85rem; opacity:0.85; text-transform:uppercase; letter-spacing:.05em;">${s.label}</div>
      <div class="stat-row">
        <div class="stat"><div class="num">${pct}%</div><div class="label">Score</div></div>
        <div class="stat"><div class="num">${s.correctCount}/${total}</div><div class="label">Correct</div></div>
      </div>
    </div>

    ${chapterRows ? `<h2 class="section-title">By Chapter</h2>${chapterRows}` : ""}

    <h2 class="section-title">Question Review</h2>
    <div class="card"><div class="result-list">${resultList}</div></div>

    <div class="actions-row" style="justify-content:center; gap:14px;">
      <button class="btn ghost" id="home-btn">Back to Dashboard</button>
      <button class="btn primary" id="again-btn">Study Again</button>
    </div>
  `;

  document.getElementById("home-btn").onclick = () => go("home");
  document.getElementById("again-btn").onclick = () => go("quiz", { session: buildSession(s.mode === "test" ? "all" : s.mode, undefined) });
}

// ---------- Main render dispatcher ----------

function render() {
  if (state.screen === "home") renderHome();
  else if (state.screen === "quiz") renderQuiz();
  else if (state.screen === "summary") renderSummary();
  window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
}

render();
