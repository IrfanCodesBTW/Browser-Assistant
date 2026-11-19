// Popup health check and server connection settings
const el = document.getElementById('server-status');
const serverUrlInput = document.getElementById('server-url') as HTMLInputElement | null;
const apiTokenInput = document.getElementById('api-token') as HTMLInputElement | null;
const saveConnection = document.getElementById('save-connection') as HTMLButtonElement | null;
const connectionStatus = document.getElementById('connection-status');
let healthRevision = 0;

type HealthResponse = {
    ok?: boolean;
    status?: number;
    data?: { groq_configured?: boolean; detail?: string };
    error?: string;
};

async function checkServerHealth() {
    const revision = ++healthRevision;
    el.textContent = 'Checking…';
    el.className = '';
    const send = (path: string, method: string) =>
        chrome.runtime.sendMessage<AssistantMessage, HealthResponse>({ action: 'apiRequest', path, method });
    try {
        const response = await send('/health', 'GET');
        if (revision !== healthRevision) return;
        if (!response) throw new Error('Server unavailable');
        if (response.error) throw new Error(response.error);
        if (!response.ok) {
            el.textContent = response.status === 401 ? 'token rejected' : 'offline';
            el.className = 'offline';
            return;
        }
        // /health is public so hosting platforms can probe it, so a deployed
        // server needs one authenticated request to prove the token works.
        const stored = await chrome.storage.local.get('assistantApiToken');
        const token = typeof stored.assistantApiToken === 'string' ? stored.assistantApiToken.trim() : '';
        if (token) {
            const probe = await send('/history', 'GET');
            if (revision !== healthRevision) return;
            if (probe?.status === 401) {
                el.textContent = 'token rejected';
                el.className = 'offline';
                return;
            }
        }
        const data = response.data || {};
        el.textContent = data.groq_configured ? 'online (Groq ✓)' : 'online (no Groq key)';
        el.className = 'online';
    } catch {
        if (revision !== healthRevision) return;
        el.textContent = 'offline';
        el.className = 'offline';
    }
}

if (serverUrlInput && apiTokenInput && saveConnection) {
    void chrome.storage.local.get(['assistantServerUrl', 'assistantApiToken']).then(stored => {
        serverUrlInput.value = typeof stored.assistantServerUrl === 'string' ? stored.assistantServerUrl : '';
        apiTokenInput.value = typeof stored.assistantApiToken === 'string' ? stored.assistantApiToken : '';
    }).catch(() => {});
    saveConnection.addEventListener('click', () => {
        const url = serverUrlInput.value.trim().replace(/\/+$/, '');
        const token = apiTokenInput.value.trim();
        serverUrlInput.value = url;
        apiTokenInput.value = token;
        if (connectionStatus) connectionStatus.textContent = 'Saving…';
        void chrome.storage.local.set({ assistantServerUrl: url, assistantApiToken: token })
            .then(async () => {
                if (connectionStatus) connectionStatus.textContent = 'Saved';
                await checkServerHealth();
            })
            .catch(() => { if (connectionStatus) connectionStatus.textContent = 'Could not save'; });
    });
}

void checkServerHealth();

const journalCountdown = document.getElementById('journal-countdown');
let journalTimers: AssistantJournalTimer[] = [];
function showJournalCountdown() {
    const now = Date.now();
    const times = journalTimers.filter(timer => timer.deadline > now).map(timer => {
        const seconds = Math.ceil((timer.deadline - now) / 1000);
        return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    });
    journalCountdown.hidden = !times.length;
    journalCountdown.textContent = times.length ? `Journal time left ≈ ${times.join(' · ')}` : '';
}

const journalTimerStorage = chrome.storage.local;
let journalTimerRevision = 0;
async function refreshPopupJournalTimers() {
    const request = ++journalTimerRevision;
    try {
        const timers = await chrome.runtime.sendMessage<AssistantMessage, AssistantJournalTimer[]>({action: 'journalCountdowns'});
        if (request !== journalTimerRevision) return;
        journalTimers = Array.isArray(timers) ? timers : [];
        showJournalCountdown();
    } catch { /* A closed popup no longer needs an update. */ }
}
journalTimerStorage.onChanged.addListener(changes => {
    if (Object.keys(changes).some(key => key.startsWith('assistantJournalTimer') || key.startsWith('assistantJournalConfirmed:'))) {
        void refreshPopupJournalTimers();
    }
});
void refreshPopupJournalTimers();
setInterval(showJournalCountdown, 1000);

const separatePanelButton = document.querySelector<HTMLButtonElement>('#open-separate-panel');
const separatePanelStatus = document.getElementById('separate-panel-status');
if (separatePanelButton) {
    void chrome.storage.local.get('assistantPanelMode').then(settings => {
        if (settings.assistantPanelMode === 'separate') separatePanelButton.textContent = 'Resume separate panel for this tab';
    }).catch(() => {});
    separatePanelButton.addEventListener('click', async () => {
        separatePanelButton.disabled = true;
        separatePanelStatus.hidden = true;
        try {
            const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
            const result = await chrome.runtime.sendMessage({action: 'panel:open', targetTabId: tab?.id});
            if (!result?.ok) throw Error(result?.error || 'Could not open the separate panel.');
            window.close();
        } catch (error) {
            separatePanelStatus.textContent = error.message;
            separatePanelStatus.hidden = false;
            separatePanelButton.disabled = false;
        }
    });
}
