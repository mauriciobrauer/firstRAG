const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const chatInterface = document.getElementById('chat-interface');
const statusMsg = document.getElementById('status-msg');
const docNameObj = document.getElementById('doc-name');
const uploadScreen = document.getElementById('upload-screen');

// Dashboard Elements
const dashboardScreen = document.getElementById('dashboard-screen');
const kbGrid = document.getElementById('kb-grid');
const createModal = document.getElementById('create-modal');
const newKbNameInput = document.getElementById('new-kb-name');
const currentKbTitle = document.getElementById('current-kb-title');

let currentKbName = null;

// --- Dashboard Logic ---

async function loadDashboard() {
    try {
        const res = await fetch('/kb/list');
        const kbs = await res.json();
        renderDashboard(kbs);
    } catch (e) {
        console.error("Failed to load KBs", e);
    }
}

function renderDashboard(kbs) {
    // Clear grid but keep "Create" card
    kbGrid.innerHTML = `
        <div class="kb-card add-card" onclick="openCreateModal()">
            <div class="kb-icon"><ion-icon name="add-circle-outline"></ion-icon></div>
            <div class="kb-title">Create New</div>
        </div>
    `;

    kbs.forEach(kb => {
        const card = document.createElement('div');
        card.className = 'kb-card';
        card.innerHTML = `
            <div onclick="selectKb('${kb.name}')">
                <div class="kb-icon"><ion-icon name="folder-open-outline"></ion-icon></div>
                <div class="kb-title">${kb.name}</div>
                <div class="kb-stats">${kb.documents.length} docs &bull; ${kb.chunks} chunks</div>
            </div>
            <div class="delete-btn" onclick="deleteKb('${kb.name}', event)">
                <ion-icon name="trash-outline"></ion-icon>
            </div>
        `;
        // Insert before the last element (Create Card)
        kbGrid.insertBefore(card, kbGrid.lastElementChild);
    });
}

function openCreateModal() {
    createModal.classList.remove('hidden');
    newKbNameInput.focus();
}

function closeCreateModal() {
    createModal.classList.add('hidden');
    newKbNameInput.value = '';
}

async function createKB() {
    const name = newKbNameInput.value.trim();
    if (!name) return;

    try {
        const res = await fetch('/kb/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: name })
        });

        if (res.ok) {
            closeCreateModal();
            loadDashboard();
        } else {
            alert("Error creating KB (Name might be taken)");
        }
    } catch (e) {
        alert("Server error");
    }
}

async function deleteKb(name, event) {
    if (event) event.stopPropagation();
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;

    await fetch(`/kb/${name}`, { method: 'DELETE' });
    loadDashboard();
}

function selectKb(name) {
    currentKbName = name;
    currentKbTitle.innerText = name;

    // Switch view
    dashboardScreen.classList.add('hidden');
    uploadScreen.classList.remove('hidden');

    // Reset upload state UI
    statusMsg.innerText = "";
    fileListContainer.classList.add('hidden');
    fileListContainer.innerHTML = "";
    actionButtons.classList.add('hidden');

    // Load existing files for this KB
    fetch(`/kb/${name}/status`).then(r => r.json()).then(data => {
        if (data.documents && data.documents.length > 0) {
            data.documents.forEach(doc => addToFileList(doc));
            fileListContainer.classList.remove('hidden');
            actionButtons.classList.remove('hidden');
        }
    });
}

function goToDashboard() {
    uploadScreen.classList.add('hidden');
    chatInterface.classList.add('hidden'); // Also hide chat if active
    dashboardScreen.classList.remove('hidden');
    currentKbName = null;
    loadDashboard();
}

// Initial Load
loadDashboard();


// --- Upload & Chat Logic ---

// Upload Logic
dropZone.addEventListener('click', () => fileInput.click());

dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
});

dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('dragover');
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) {
        handleFile(e.dataTransfer.files[0]);
    }
});

fileInput.addEventListener('change', (e) => {
    if (e.target.files.length) {
        handleFile(e.target.files[0]);
    }
});

const fileListContainer = document.getElementById('file-list-container');
const actionButtons = document.getElementById('action-buttons');

async function handleFile(file) {
    if (!currentKbName) return;

    if (file.type !== 'application/pdf') {
        statusMsg.innerText = "Error: Only PDF files are allowed.";
        return;
    }

    statusMsg.innerText = "Processing PDF... Please wait.";
    statusMsg.classList.add('loading-dots');

    const formData = new FormData();
    formData.append('file', file);

    try {
        const res = await fetch(`/kb/${currentKbName}/upload`, {
            method: 'POST',
            body: formData
        });

        const data = await res.json();

        if (res.ok) {
            statusMsg.innerText = "Success! File added.";
            statusMsg.classList.remove('loading-dots');

            // Add to list
            addToFileList(file.name);

            // Show buttons
            fileListContainer.classList.remove('hidden');
            actionButtons.classList.remove('hidden');

        } else {
            statusMsg.innerText = data.detail || "Upload failed.";
        }
    } catch (err) {
        statusMsg.innerText = "Error connecting to server.";
        console.error(err);
    }
}

function addToFileList(filename) {
    const item = document.createElement('div');
    item.className = 'file-item';
    item.innerHTML = `
        <span><ion-icon name="document-text"></ion-icon> ${filename}</span>
        <ion-icon name="checkmark-circle" style="color: #00b894;"></ion-icon>
    `;
    fileListContainer.appendChild(item);
}

async function resetKB() {
    if (!confirm("Are you sure? This will clear all uploaded documents.")) return;

    await fetch('/reset', { method: 'POST' });
    fileListContainer.innerHTML = '';
    fileListContainer.classList.add('hidden');
    actionButtons.classList.add('hidden');
    statusMsg.innerText = "Knowledge base cleared.";
}

function startChat() {
    uploadScreen.classList.add('hidden');
    chatInterface.style.display = 'flex'; // Turn on flex
    chatInterface.classList.remove('hidden');
    // Update doc name to show "Knowledge Base" (multiple files)
    docNameObj.innerText = "Knowledge Base";
}

// Chat Logic
const messagesContainer = document.getElementById('messages-container');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');

function appendMessage(text, type) {
    const div = document.createElement('div');
    div.className = `message ${type}`;
    div.innerText = text;
    messagesContainer.appendChild(div);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}


// Debug Logic
const debugConsole = document.getElementById('debug-console');
const debugContent = document.getElementById('debug-content');

async function sendMessage() {
    const text = userInput.value.trim();
    if (!text) return;

    appendMessage(text, 'user');
    userInput.value = '';

    // Add loading placeholder
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'message bot loading-dots';
    loadingDiv.innerText = 'Thinking';
    messagesContainer.appendChild(loadingDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    try {
        if (!currentKbName) throw new Error("No KB selected");

        const res = await fetch(`/kb/${currentKbName}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: text })
        });

        const data = await res.json();

        // Remove loading
        messagesContainer.removeChild(loadingDiv);

        appendMessage(data.response, 'bot');

        // Show Debug Info
        if (data.debug_info) {
            debugConsole.classList.remove('hidden');
            debugContent.innerHTML = JSON.stringify(data.debug_info, null, 2);
            // Auto scroll debug to bottom or top? Let's keep it at top
            debugConsole.scrollTop = 0;
        }

    } catch (err) {
        if (messagesContainer.contains(loadingDiv)) {
            messagesContainer.removeChild(loadingDiv);
        }
        appendMessage("Error: Could not reach server.", 'bot');
        console.error(err);
    }
}

sendBtn.addEventListener('click', sendMessage);
userInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
});
