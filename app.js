const DB_NAME = 'pray-journal-db';
const DB_VERSION = 1;
const ENTRIES_STORE = 'entries';
const META_STORE = 'meta';

let db;
let currentDate = new Date();
let inserts = [];
let seenInsertIds = [];

// ---- IndexedDB ----
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
        db.createObjectStore(ENTRIES_STORE, { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = e => reject(e);
  });
}

async function initDB() {
  db = await openDB();
  await loadSeen();
}

function dateKey(d) {
  return d.toISOString().slice(0, 10);
}

async function saveEntry(date, data) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENTRIES_STORE, 'readwrite');
    const store = tx.objectStore(ENTRIES_STORE);
    store.put({ date: dateKey(date), ...data, updated: Date.now() });
    tx.oncomplete = resolve;
    tx.onerror = reject;
  });
}

async function loadEntry(date) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENTRIES_STORE, 'readonly');
    const store = tx.objectStore(ENTRIES_STORE);
    const req = store.get(dateKey(date));
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = reject;
  });
}

async function getAllDates() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ENTRIES_STORE, 'readonly');
    const store = tx.objectStore(ENTRIES_STORE);
    const req = store.getAllKeys();
    req.onsuccess = () => resolve(req.result.sort().reverse());
    req.onerror = reject;
  });
}

async function exportAll() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([ENTRIES_STORE, META_STORE], 'readonly');
    const entries = [];
    const eReq = tx.objectStore(ENTRIES_STORE).openCursor();
    eReq.onsuccess = e => {
      const cursor = e.target.result;
      if (cursor) {
        entries.push(cursor.value);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve({ entries, seen: seenInsertIds });
    tx.onerror = reject;
  });
}

async function importAll(data) {
  const tx = db.transaction([ENTRIES_STORE, META_STORE], 'readwrite');
  const eStore = tx.objectStore(ENTRIES_STORE);
  (data.entries || []).forEach(ent => eStore.put(ent));
  if (data.seen) {
    seenInsertIds = data.seen;
    await saveSeen();
  }
  return new Promise(resolve => { tx.oncomplete = resolve; });
}

async function loadSeen() {
  return new Promise((resolve) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const req = tx.objectStore(META_STORE).get('seenInserts');
    req.onsuccess = () => {
      seenInsertIds = (req.result && req.result.ids) || [];
      resolve();
    };
  });
}

async function saveSeen() {
  return new Promise((resolve) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put({ key: 'seenInserts', ids: seenInsertIds });
    tx.oncomplete = resolve;
  });
}

function markSeen(id) {
  if (!seenInsertIds.includes(id)) {
    seenInsertIds.push(id);
    saveSeen();
  }
}

// ---- UI helpers ----
function formatDate(d) {
  return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

async function renderJournal() {
  document.getElementById('current-date').textContent = formatDate(currentDate);
  const entry = await loadEntry(currentDate);
  document.getElementById('praise').value = entry?.praise || '';
  document.getElementById('repent').value = entry?.repent || '';
  document.getElementById('ask').value = entry?.ask || '';
  document.getElementById('yield').value = entry?.yield || '';
  renderHistory();
}

async function renderHistory() {
  const dates = await getAllDates();
  const list = document.getElementById('history-list');
  list.innerHTML = dates.map(d => `<div data-date="${d}">${d}</div>`).join('') || '<em>No entries yet</em>';
  list.querySelectorAll('div[data-date]').forEach(el => {
    el.onclick = () => {
      currentDate = new Date(el.dataset.date + 'T12:00:00');
      renderJournal();
    };
  });
}

function switchView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(name).classList.add('active');
  document.querySelectorAll('.nav button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
}

// ---- Inspiration ----
function getDailyInsert() {
  const dayOfYear = Math.floor((currentDate - new Date(currentDate.getFullYear(), 0, 0)) / 86400000);
  const idx = dayOfYear % inserts.length;
  return inserts[idx];
}

function getUnreadOrRandom() {
  const unread = inserts.filter(i => !seenInsertIds.includes(i.id));
  const pool = unread.length ? unread : inserts;
  return pool[Math.floor(Math.random() * pool.length)];
}

function showInspiration(insert) {
  document.getElementById('insp-title').textContent = insert.title;
  document.getElementById('insp-meaning').textContent = insert.meaning;
  document.getElementById('insp-prompt').textContent = insert.prompt;
  document.getElementById('inspiration-card').classList.add('open');
  markSeen(insert.id);
}

// ---- Library ----
function renderLibrary() {
  const list = document.getElementById('library-list');
  list.innerHTML = inserts.map(i => `
    <div class="library-item" data-id="${i.id}">
      <strong>${i.title}</strong>
      <div class="lib-detail" style="display:none;margin-top:0.5rem;color:var(--stone);font-size:0.95rem;">
        <p>${i.meaning}</p>
        <p><em>Prompt:</em> ${i.prompt}</p>
      </div>
    </div>
  `).join('');
  list.querySelectorAll('.library-item').forEach(el => {
    el.onclick = () => {
      const detail = el.querySelector('.lib-detail');
      detail.style.display = detail.style.display === 'none' ? 'block' : 'none';
    };
  });
}

// ---- Scriptures for Stuck ----
const scriptures = [
  {
    title: "When you're anxious",
    verse: "Philippians 4:6 - Be anxious for nothing, but in everything by prayer and supplication, with thanksgiving, let your requests be made known to God.",
    prompt: "Name one specific worry that's been circling in your head, and tell God you're handing it over to Him. Even if you end up needing to hand it over again tomorrow, remind yourself that you already gave it to God … and it would be rude to take it back without asking!"
  },
  {
    title: "When you're grateful",
    verse: "Psalm 107:1 - Oh, give thanks to the LORD, for He is good! For His mercy endures forever.",
    prompt: "Finish the sentence \"Thank You LORD for ____________, because it reminds me that You're good\" out loud or on the page, as many things as you can think of to fill in the blank."
  },
  {
    title: "When you're tired",
    verse: "Matthew 11:28 - “Come to Me, all you who labor and are heavy laden, and I will give you rest.”",
    prompt: "Tell Him honestly where you're worn out. Whether that's work, family, or just life in general, and ask Him to meet you in the exact spot where you're running on empty."
  },
  {
    title: "When you need guidance",
    verse: "Proverbs 3:5-6 - Trust in the LORD with all your heart, And lean not on your own understanding; In all your ways acknowledge Him, And He shall direct your paths.",
    prompt: "Describe the decision in front of you, including the parts you're afraid of getting wrong, and ask God what the next faithful step might be, even if it's a small one."
  },
  {
    title: "Psalm 143:8",
    verse: "Cause me to hear Your lovingkindness in the morning, For in You do I trust; Cause me to know the way in which I should walk, For I lift up my soul to You.",
    prompt: "Before you check your phone in the morning, pray this one in your own words, asking God to point you in the right direction for the day ahead."
  },
  {
    title: "When you're hurting",
    verse: "Psalm 34:18 - The Lord is close to those who are brokenhearted, and He saves those whose spirits are crushed.",
    prompt: "Say what hurts without cleaning it up or explaining it away, and ask Him to stay close to you through it all."
  },
  {
    title: "When you're afraid",
    verse: "Isaiah 41:10 - “Fear not, for I am with you; Be not dismayed, for I am your God. I will strengthen you, Yes, I will help you, I will uphold you with My righteous right hand.”",
    prompt: "Name what scares you, as specifically as you can, give it up to God and ask Him to remind you that you're not facing it alone."
  },
  {
    title: "When you've messed up",
    verse: "1 John 1:9 - If we confess our sins, He is faithful and just to forgive us our sins and to cleanse us from all unrighteousness.",
    prompt: "Be specific about what you're sorry for rather than vague, and then thank Him for forgiving you, even if it takes a minute for that to feel true."
  }
];

function renderScriptures() {
  const container = document.getElementById('scriptures-list');
  const html = scriptures.map((s, i) => `
    <div class="scripture-item">
      <h3 class="serif">${s.title}</h3>
      <p>${s.verse}</p>
      <p><em>${s.prompt}</em></p>
      <button data-copy="${i}">Copy verse</button>
      <button data-drop="${i}">Drop into today's entry</button>
    </div>
  `).join('');
  container.insertAdjacentHTML('beforeend', html);
  container.querySelectorAll('[data-copy]').forEach(btn => {
    btn.onclick = () => {
      const s = scriptures[btn.dataset.copy];
      navigator.clipboard.writeText(s.verse);
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = 'Copy verse', 1500);
    };
  });
  container.querySelectorAll('[data-drop]').forEach(btn => {
    btn.onclick = () => {
      const s = scriptures[btn.dataset.drop];
      const ask = document.getElementById('ask');
      ask.value = (ask.value ? ask.value + '\n\n' : '') + s.verse + '\n' + s.prompt;
      switchView('journal');
      ask.focus();
    };
  });
}

// ---- Event wiring ----
document.querySelectorAll('.nav button').forEach(btn => {
  btn.onclick = () => switchView(btn.dataset.view);
});

document.getElementById('prev-day').onclick = () => {
  currentDate.setDate(currentDate.getDate() - 1);
  renderJournal();
};
document.getElementById('next-day').onclick = () => {
  currentDate.setDate(currentDate.getDate() + 1);
  renderJournal();
};

document.getElementById('save-entry').onclick = async () => {
  const data = {
    praise: document.getElementById('praise').value,
    repent: document.getElementById('repent').value,
    ask: document.getElementById('ask').value,
    yield: document.getElementById('yield').value
  };
  await saveEntry(currentDate, data);
  renderHistory();
  alert('Saved.');
};

document.getElementById('print-btn').onclick = () => window.print();

document.getElementById('export-btn').onclick = async () => {
  const data = await exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pray-journal-${dateKey(new Date())}.json`;
  a.click();
};

document.getElementById('import-file').onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  try {
    const data = JSON.parse(text);
    await importAll(data);
    await renderJournal();
    alert('Imported successfully.');
  } catch (err) {
    alert('Import failed: invalid file.');
  }
};

document.getElementById('inspiration-bubble').onclick = () => {
  const card = document.getElementById('inspiration-card');
  if (card.classList.contains('open')) {
    card.classList.remove('open');
  } else {
    showInspiration(getDailyInsert());
  }
};

document.getElementById('insp-shuffle').onclick = () => showInspiration(getUnreadOrRandom());
document.getElementById('insp-close').onclick = () => document.getElementById('inspiration-card').classList.remove('open');

document.getElementById('insp-drop').onclick = () => {
  const prompt = document.getElementById('insp-prompt').textContent;
  const ask = document.getElementById('ask');
  ask.value = (ask.value ? ask.value + '\n\n' : '') + prompt;
  document.getElementById('inspiration-card').classList.remove('open');
  switchView('journal');
  ask.focus();
};

// ---- Init ----
async function init() {
  await initDB();
  const res = await fetch('inserts.json');
  inserts = await res.json();
  renderLibrary();
  renderScriptures();
  await renderJournal();

  // PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();