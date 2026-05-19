const textInput = document.getElementById("textInput");
const scanBtn = document.getElementById("scanBtn");
const clearBtn = document.getElementById("clearBtn");
const resultsPanel = document.getElementById("resultsPanel");
const resultsContainer = document.getElementById("resultsContainer");
const bookmarksContainer = document.getElementById("bookmarksContainer");
const textPreview = document.getElementById("textPreview");
const wordCountEl = document.getElementById("wordCount");
const readingTimeEl = document.getElementById("readingTime");
const sentenceCountEl = document.getElementById("sentenceCount");
const difficultCountEl = document.getElementById("difficultCount");
const statusPill = document.getElementById("statusPill");
const manualWordInput = document.getElementById("manualWordInput");
const manualSearchBtn = document.getElementById("manualSearchBtn");
const wordCardTemplate = document.getElementById("wordCardTemplate");

const STORAGE_KEYS = {
  bookmarks: "vocabezy-bookmarks",
};

const COMMON_WORDS = new Set([
  "about", "above", "across", "after", "again", "against", "almost", "among", "always", "another",
  "around", "because", "before", "being", "below", "between", "beyond", "brief", "came", "cannot",
  "could", "daily", "during", "early", "either", "enough", "every", "family", "first", "found",
  "general", "going", "great", "group", "having", "however", "important", "interest", "itself",
  "known", "large", "later", "learn", "little", "long", "making", "might", "modern", "money",
  "mother", "mostly", "nature", "number", "often", "other", "people", "perhaps", "person", "place",
  "point", "public", "rather", "really", "school", "should", "small", "social", "something", "sound",
  "state", "still", "study", "system", "their", "there", "these", "thing", "think", "those",
  "though", "through", "today", "under", "until", "using", "value", "water", "where", "which",
  "while", "without", "would", "world", "young", "ability", "action", "answer", "appear", "become",
  "better", "change", "consider", "country", "create", "different", "example", "experience", "government",
  "history", "language", "problem", "question", "result", "service", "student", "towards", "toward",
  "american", "article", "beautiful", "certain", "community", "company", "education", "especially",
  "evidence", "function", "knowledge", "necessary", "possible", "process", "research", "several",
  "sometimes", "technology", "understand", "university", "usually", "whether", "written", "reader",
  "vocabulary", "assistant", "website", "english", "reading", "paragraph", "article", "simple", "basic",
  "basic", "using", "words", "word", "text", "paragraphs", "paste", "large", "amounts", "including",
  "long", "definition", "definitions", "synonyms", "antonyms", "usage", "manual", "search", "support"
]);

const EXTRA_COMMON_SUFFIXES = [
  "ing", "ed", "ly", "er", "est", "ness", "less", "ful", "able", "ible"
];

const wordCache = new Map();
let activeResults = [];
let bookmarks = loadBookmarks();

function loadBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.bookmarks)) || [];
  } catch (error) {
    return [];
  }
}

function saveBookmarks() {
  localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setStatus(message, type = "default") {
  statusPill.textContent = message;
  statusPill.classList.remove("loading", "error");
  if (type === "loading") statusPill.classList.add("loading");
  if (type === "error") statusPill.classList.add("error");
}

function showResultsPanel() {
  resultsPanel.classList.remove("hidden");
}

function hideResultsPanel() {
  resultsPanel.classList.add("hidden");
}

function getTokens(text) {
  return text.match(/[A-Za-z][A-Za-z'-]{2,}/g) || [];
}

function computeStats(text) {
  const words = getTokens(text);
  const sentences = text.split(/[.!?]+/).filter((entry) => entry.trim().length > 0).length;
  wordCountEl.textContent = words.length.toLocaleString();
  readingTimeEl.textContent = words.length === 0 ? "0 min" : `${Math.max(1, Math.ceil(words.length / 220))} min`;
  sentenceCountEl.textContent = sentences.toLocaleString();
}

function scoreWord(word) {
  const suffixBonus = /(tion|sion|ment|ence|ance|ious|tious|ology|arian|esque|itude|arian|acious|ulent)$/i.test(word)
    ? 3
    : 0;
  const lengthBonus = Math.max(0, word.length - 5);
  const rareLetterBonus = /[xzqv]/i.test(word) ? 1.5 : 0;
  return lengthBonus + suffixBonus + rareLetterBonus;
}

function normalizeWord(word) {
  return word.toLowerCase().replace(/^'+|'+$/g, "");
}

function stripCommonSuffix(word) {
  for (const suffix of EXTRA_COMMON_SUFFIXES) {
    if (word.length > suffix.length + 3 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

function isLikelyBasicWord(word) {
  if (COMMON_WORDS.has(word)) return true;

  const baseForm = stripCommonSuffix(word);
  if (COMMON_WORDS.has(baseForm)) return true;

  if (word.length <= 6) return true;
  if (/^[a-z]+(ing|ed|ly|er|est)$/.test(word) && COMMON_WORDS.has(baseForm)) return true;

  return false;
}

function extractCandidateWords(text, limit = 14) {
  const tokens = getTokens(text);
  const seen = new Set();
  const candidates = [];

  for (const rawToken of tokens) {
    const cleanWord = normalizeWord(rawToken);
    if (seen.has(cleanWord)) continue;
    seen.add(cleanWord);

    if (isLikelyBasicWord(cleanWord)) continue;
    if (!/^[a-z'-]+$/.test(cleanWord)) continue;
    if (!/[a-z]{4,}/.test(cleanWord)) continue;

    candidates.push({ word: cleanWord, score: scoreWord(cleanWord) });
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, limit);
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  return response.json();
}

function pickPartOfSpeech(entry) {
  const meaning = entry?.meanings?.[0];
  return meaning?.partOfSpeech || "Meaning available";
}

function buildFallbackDefinition(word, meaningHints) {
  if (meaningHints.length > 0) {
    return `Related meaning: ${meaningHints.join(", ")}.`;
  }

  return `${word} is a less common word from the text, but a full definition was not available from the free dictionary sources.`;
}

function buildWordPayload(word, dictionaryData, synonymsData, antonymsData, meaningData) {
  const firstEntry = dictionaryData?.[0];
  const firstMeaning = firstEntry?.meanings?.[0];
  const firstDefinition = firstMeaning?.definitions?.[0];
  const dictSynonyms = [
    ...(firstDefinition?.synonyms || []),
    ...(firstMeaning?.synonyms || []),
  ];
  const dictAntonyms = [
    ...(firstDefinition?.antonyms || []),
    ...(firstMeaning?.antonyms || []),
  ];
  const externalSynonyms = (synonymsData || []).map((item) => item.word);
  const externalAntonyms = (antonymsData || []).map((item) => item.word);
  const meaningHints = (meaningData || []).map((item) => item.word).slice(0, 3);
  const phonetic = firstEntry?.phonetic || firstEntry?.phonetics?.find((entry) => entry.text)?.text || "Pronunciation unavailable";

  return {
    word,
    phonetic,
    partOfSpeech: pickPartOfSpeech(firstEntry),
    definition: firstDefinition?.definition || buildFallbackDefinition(word, meaningHints),
    example: firstDefinition?.example || `The word "${word}" appeared in your reading selection.`,
    synonyms: uniqueList([...dictSynonyms, ...externalSynonyms]).slice(0, 8),
    antonyms: uniqueList([...dictAntonyms, ...externalAntonyms]).slice(0, 6),
  };
}

function uniqueList(values) {
  return [...new Set(values.filter(Boolean).map((item) => item.toLowerCase()))];
}

async function fetchWordDetails(word) {
  if (wordCache.has(word)) {
    return wordCache.get(word);
  }

  let dictionaryData = null;
  let synonymsData = [];
  let antonymsData = [];
  let meaningData = [];

  try {
    dictionaryData = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
  } catch (error) {
    dictionaryData = null;
  }

  const relationRequests = await Promise.allSettled([
    fetchJson(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(word)}&max=8`),
    fetchJson(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(word)}&max=6`),
    fetchJson(`https://api.datamuse.com/words?ml=${encodeURIComponent(word)}&max=3`),
  ]);

  if (relationRequests[0].status === "fulfilled") synonymsData = relationRequests[0].value;
  if (relationRequests[1].status === "fulfilled") antonymsData = relationRequests[1].value;
  if (relationRequests[2].status === "fulfilled") meaningData = relationRequests[2].value;

  if (!dictionaryData && synonymsData.length === 0 && antonymsData.length === 0 && meaningData.length === 0) {
    throw new Error(`No free dictionary data found for "${word}".`);
  }

  const payload = buildWordPayload(word, dictionaryData, synonymsData, antonymsData, meaningData);
  wordCache.set(word, payload);
  return payload;
}

async function runBatchedFetch(words) {
  const batchSize = 6;
  const results = [];

  for (let index = 0; index < words.length; index += batchSize) {
    const batch = words.slice(index, index + batchSize);
    const settledBatch = await Promise.allSettled(batch.map((item) => fetchWordDetails(item.word)));
    for (const result of settledBatch) {
      if (result.status === "fulfilled") {
        results.push(result.value);
      }
    }
  }

  return results;
}

function renderHighlightedText(text, words) {
  if (!text.trim()) {
    textPreview.innerHTML = `
      <div class="empty-state">
        <h4>No text scanned yet</h4>
        <p>Your highlighted reading passage will appear here after a scan.</p>
      </div>
    `;
    return;
  }

  const uniqueWords = [...new Set(words.map((item) => item.word))].sort((a, b) => b.length - a.length);
  const paragraphs = text.split(/\n\s*\n/).filter((paragraph) => paragraph.trim().length > 0);

  const rendered = paragraphs
    .map((paragraph) => {
      let safeParagraph = escapeHtml(paragraph);
      for (const word of uniqueWords) {
        const pattern = new RegExp(`\\b(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "gi");
        safeParagraph = safeParagraph.replace(pattern, '<span class="highlighted-word">$1</span>');
      }
      safeParagraph = safeParagraph.replace(/\n/g, "<br>");
      return `<p>${safeParagraph}</p>`;
    })
    .join("");

  textPreview.innerHTML = rendered;
}

function renderWordCards(words, container, isBookmarkSection = false) {
  if (words.length === 0) {
    container.innerHTML = `
      <div class="empty-state small">
        <h4>${isBookmarkSection ? "No bookmarks saved" : "No vocabulary cards yet"}</h4>
        <p>${isBookmarkSection ? "Save useful words to build a personal revision list." : "Run a scan or search for a word to populate this section."}</p>
      </div>
    `;
    return;
  }

  container.innerHTML = "";
  const fragment = document.createDocumentFragment();

  for (const entry of words) {
    const clone = wordCardTemplate.content.cloneNode(true);
    const card = clone.querySelector(".word-card");
    const title = clone.querySelector(".word-title");
    const meta = clone.querySelector(".word-meta");
    const bookmarkBtn = clone.querySelector(".bookmark-btn");
    const definition = clone.querySelector(".definition-text");
    const synonyms = clone.querySelector(".synonyms-text");
    const antonyms = clone.querySelector(".antonyms-text");
    const example = clone.querySelector(".example-text");

    title.textContent = entry.word;
    meta.textContent = `${entry.partOfSpeech} • ${entry.phonetic}`;
    definition.textContent = entry.definition;
    synonyms.textContent = entry.synonyms.length ? entry.synonyms.join(", ") : "No synonym data found";
    antonyms.textContent = entry.antonyms.length ? entry.antonyms.join(", ") : "No antonym data found";
    example.textContent = entry.example;

    const isSaved = bookmarks.some((saved) => saved.word === entry.word);
    bookmarkBtn.textContent = isSaved ? "Saved" : "Bookmark";
    bookmarkBtn.classList.toggle("is-saved", isSaved);

    bookmarkBtn.addEventListener("click", () => {
      toggleBookmark(entry);
      renderWordCards(activeResults, resultsContainer, false);
      renderWordCards(bookmarks, bookmarksContainer, true);
    });

    fragment.appendChild(clone);
  }

  container.appendChild(fragment);
}

function toggleBookmark(entry) {
  const existingIndex = bookmarks.findIndex((item) => item.word === entry.word);
  if (existingIndex >= 0) {
    bookmarks.splice(existingIndex, 1);
  } else {
    bookmarks.unshift(entry);
  }
  saveBookmarks();
}

async function handleScan() {
  const text = textInput.value.trim();

  if (!text) {
    setStatus("Paste some text before scanning.", "error");
    renderHighlightedText("", []);
    activeResults = [];
    difficultCountEl.textContent = "0";
    renderWordCards(activeResults, resultsContainer, false);
    hideResultsPanel();
    return;
  }

  computeStats(text);
  setStatus("Scanning text and collecting vocabulary data...", "loading");

  const candidates = extractCandidateWords(text);

  if (candidates.length === 0) {
    activeResults = [];
    difficultCountEl.textContent = "0";
    renderHighlightedText(text, []);
    renderWordCards(activeResults, resultsContainer, false);
    showResultsPanel();
    setStatus("No difficult words were detected in this passage.");
    resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const words = await runBatchedFetch(candidates);
  activeResults = words;
  difficultCountEl.textContent = words.length.toString();
  renderHighlightedText(text, words);
  renderWordCards(activeResults, resultsContainer, false);
  showResultsPanel();
  setStatus(`Scan complete. ${words.length} vocabulary cards generated.`);
  resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function handleManualSearch() {
  const word = manualWordInput.value.trim().toLowerCase();
  if (!word) {
    setStatus("Type a word to search manually.", "error");
    return;
  }

  setStatus(`Searching "${word}"...`, "loading");

  try {
    const result = await fetchWordDetails(word);
    activeResults = [result, ...activeResults.filter((item) => item.word !== word)];
    renderWordCards(activeResults, resultsContainer, false);
    showResultsPanel();
    setStatus(`Manual search complete for "${word}".`);
    resultsPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function clearWorkspace() {
  textInput.value = "";
  manualWordInput.value = "";
  activeResults = [];
  wordCountEl.textContent = "0";
  readingTimeEl.textContent = "0 min";
  sentenceCountEl.textContent = "0";
  difficultCountEl.textContent = "0";
  renderHighlightedText("", []);
  renderWordCards(activeResults, resultsContainer, false);
  hideResultsPanel();
  setStatus("Workspace cleared.");
}

scanBtn.addEventListener("click", async () => {
  try {
    await handleScan();
  } catch (error) {
    setStatus("The scan ran into a network or API issue. Please try again.", "error");
  }
});

manualSearchBtn.addEventListener("click", async () => {
  await handleManualSearch();
});

manualWordInput.addEventListener("keydown", async (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    await handleManualSearch();
  }
});

clearBtn.addEventListener("click", clearWorkspace);

textInput.addEventListener("input", () => {
  computeStats(textInput.value);
});
renderWordCards(bookmarks, bookmarksContainer, true);
computeStats(textInput.value);
hideResultsPanel();
