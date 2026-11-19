// Popup health check and server connection settings
const el = document.getElementById('server-status');
const serverUrlInput = document.getElementById('server-url') as HTMLInputElement | null;
const apiTokenInput = document.getElementById('api-token') as HTMLInputElement | null;
const saveConnection = document.getElementById('save-connection') as HTMLButtonElement | null;
const connectionStatus = document.getElementById('connection-status');
const connectionTarget = document.getElementById('connection-target');
let healthRevision = 0;

type HealthResponse = {
    ok?: boolean;
    status?: number;
    data?: { status?: string; groq_configured?: boolean; detail?: string };
    error?: string;
};
type SettingsResponse = { ok?: boolean; baseUrl?: string; hasToken?: boolean; error?: string };

function setTarget(text: string) {
    if (connectionTarget) connectionTarget.textContent = text;
}

async function checkServerHealth() {
    const revision = ++healthRevision;
    el.textContent = 'Checking…';
    el.className = '';
    const send = (path: string, method: string) =>
        chrome.runtime.sendMessage<AssistantMessage, HealthResponse>({ action: 'apiRequest', path, method });
    const settings = await chrome.runtime.sendMessage<AssistantMessage, SettingsResponse>({ action: 'apiSettings' })
        .catch(() => null);
    if (revision !== healthRevision) return;
    const baseUrl = settings?.baseUrl || 'the configured server';
    try {
        const response = await send('/health', 'GET');
        if (revision !== healthRevision) return;
        if (!response) throw new Error('The extension worker did not answer.');
        if (response.error) {
            el.textContent = 'offline';
            el.className = 'offline';
            setTarget(response.error);
            return;
        }
        if (!response.ok) {
            const path = (() => { try { return new URL(baseUrl).pathname; } catch { return '/'; } })();
            const wrongPath = path && path !== '/';
            el.textContent = wrongPath ? 'offline (URL has a path)'
                : response.status === 401 ? 'token rejected' : `offline (HTTP ${response.status})`;
            el.className = 'offline';
            setTarget(wrongPath
                ? `Tried ${baseUrl} — use the base URL only, without ${path}.`
                : `Tried ${baseUrl} — ${response.data?.detail || `HTTP ${response.status}`}`);
            return;
        }
        if (response.data?.status !== 'ok') {
            el.textContent = 'offline';
            el.className = 'offline';
            setTarget(`Tried ${baseUrl} — it answered, but not like the Browser Assistant API.`);
            return;
        }
        // /health is public so hosting platforms can probe it, so a deployed
        // server needs one authenticated request to prove the token works.
        if (settings?.hasToken) {
            const probe = await send('/history', 'GET');
            if (revision !== healthRevision) return;
            if (probe?.status === 401) {
                el.textContent = 'token rejected';
                el.className = 'offline';
                setTarget(`Tried ${baseUrl} — the access token was refused.`);
                return;
            }
            setTarget(`Using ${baseUrl} with an access token.`);
        } else {
            setTarget(/^https?:\/\/(localhost|127\.0\.0\.1)/.test(baseUrl)
                ? `Using ${baseUrl} (local server, no token).`
                : `Using ${baseUrl} — no access token saved, scans will be rejected.`);
        }
        const data = response.data || {};
        el.textContent = data.groq_configured ? 'online (Groq ✓)' : 'online (no Groq key)';
        el.className = 'online';
    } catch (error) {
        if (revision !== healthRevision) return;
        el.textContent = 'offline';
        el.className = 'offline';
        setTarget(`Tried ${baseUrl} — ${error instanceof Error ? error.message : 'unknown error'}`);
    }
}

if (serverUrlInput && apiTokenInput && saveConnection) {
    void chrome.storage.local.get(['assistantServerUrl', 'assistantApiToken']).then(stored => {
        serverUrlInput.value = typeof stored.assistantServerUrl === 'string' ? stored.assistantServerUrl : '';
        apiTokenInput.value = typeof stored.assistantApiToken === 'string' ? stored.assistantApiToken : '';
    }).catch(() => {});
    saveConnection.addEventListener('click', () => {
        // Paste-friendly: URLs and tokens never contain whitespace, so drop it
        // rather than letting a wrapped line break the connection.
        const url = serverUrlInput.value.replace(/\s+/g, '').replace(/\/+$/, '');
        const token = apiTokenInput.value.replace(/\s+/g, '');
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
