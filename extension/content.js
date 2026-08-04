// Browser Assistant v2.0 — Content Script
// Intelligent DOM extraction, streaming responses, state machine UI, session memory

(function () {
    console.log("Browser Assistant v2.0 loaded.");

    // ─── Configuration ───────────────────────────────────────────────
    const API_BASE = "http://localhost:8000";

    // ─── State Machine ───────────────────────────────────────────────
    const STATE = {
        IDLE: "idle",
        SCANNING: "scanning",
        STREAMING: "streaming",
        RESULTS: "results",
        ERROR: "error",
    };

    let currentState = STATE.IDLE;
    let selectedMode = "auto"; // 'auto', 'mcq', 'code'
    let isMinimalMode = false;
    let isHidden = false;
    let isCollapsed = true;
    let lastResultSummary = "";
    let currentResults = [];
    let currentProvider = "";
    let streamBuffer = "";
    let focusedResultIndex = -1;

    // ─── Session Memory ──────────────────────────────────────────────
    const sessionMemory = {
        history: [], // { url, question, answer, correct: null }
        getContext(url) {
            const relevant = this.history.filter(
                (h) => h.url === url && h.correct === false
            );
            if (relevant.length === 0) return null;
            const last = relevant[relevant.length - 1];
            return last.answer;
        },
        addEntry(url, question, answer) {
            this.history.push({ url, question, answer, correct: null });
            // Keep only last 20 entries
            if (this.history.length > 20) this.history.shift();
        },
        markWrong(index) {
            if (this.history[index]) this.history[index].correct = false;
        },
    };

    // ─── Create Root Container ───────────────────────────────────────
    const root = document.createElement("div");
    root.id = "gemini-assistant-root";
    document.body.appendChild(root);

    // ─── Theme Detection ─────────────────────────────────────────────
    function detectTheme() {
        const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        // Also check page background color
        const bg = window.getComputedStyle(document.body).backgroundColor;
        const match = bg.match(/\d+/g);
        if (match) {
            const [r, g, b] = match.map(Number);
            const brightness = (r * 299 + g * 587 + b * 114) / 1000;
            return brightness < 128 ? "dark" : "light";
        }
        return isDark ? "dark" : "light";
    }

    function applyTheme() {
        const theme = detectTheme();
        root.setAttribute("data-theme", theme);
    }

    applyTheme();
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);

    // ─── Intelligent Content Extraction ──────────────────────────────
    function extractQuestionContent() {
        // Priority 1: Find question containers near radio/checkbox inputs
        const formElements = document.querySelectorAll(
            'form, [role="radiogroup"], [role="group"]'
        );
        if (formElements.length > 0) {
            const extracted = extractFromForms(formElements);
            if (extracted && extracted.length > 50) return extracted;
        }

        // Priority 2: Find structured question blocks by class/id patterns
        const questionSelectors = [
            ".question",
            ".problem-statement",
            ".problem-description",
            ".quiz-question",
            ".question-body",
            ".question-content",
            ".challenge-body",
            ".task-statement",
            '[class*="question"]',
            '[class*="problem"]',
            '[class*="challenge"]',
            '[id*="question"]',
            '[id*="problem"]',
            ".coding-area",
            ".editor-container",
            "main",
            'article',
            '[role="main"]',
        ];

        for (const selector of questionSelectors) {
            const blocks = document.querySelectorAll(selector);
            if (blocks.length > 0) {
                const text = Array.from(blocks)
                    .map((b) => b.innerText)
                    .join("\n\n---\n\n");
                if (text.trim().length > 30) {
                    return intelligentTruncate(text, 4000);
                }
            }
        }

        // Priority 3: Intelligent truncation of body text
        // Remove noise: nav, footer, header, sidebar, ads
        const noiseSelectors = [
            "nav", "footer", "header", ".sidebar", ".navbar",
            ".footer", ".header", ".ad", ".advertisement",
            '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
            ".cookie-banner", "#cookie-banner", ".toast", ".notification",
            "script", "style", "noscript",
        ];

        const clone = document.body.cloneNode(true);
        noiseSelectors.forEach((sel) => {
            clone.querySelectorAll(sel).forEach((el) => el.remove());
        });

        return intelligentTruncate(clone.innerText, 4000);
    }

    function extractFromForms(formElements) {
        const parts = [];
        formElements.forEach((form) => {
            // Get the form and its parent context
            const parent = form.closest(
                ".question, .quiz-item, .problem, section, article"
            ) || form.parentElement;
            if (parent) {
                parts.push(parent.innerText);
            } else {
                parts.push(form.innerText);
            }
        });
        return parts.join("\n\n---\n\n");
    }

    function intelligentTruncate(text, maxLength) {
        if (text.length <= maxLength) return text;

        // Remove excessive whitespace
        text = text.replace(/\n{3,}/g, "\n\n").replace(/ {2,}/g, " ");

        // If still too long, take first and last portions
        const headSize = Math.floor(maxLength * 0.7);
        const tailSize = Math.floor(maxLength * 0.25);
        return (
            text.substring(0, headSize) +
            "\n\n[...content truncated...]\n\n" +
            text.substring(text.length - tailSize)
        );
    }

    // ─── Practice Type Detection ─────────────────────────────────────
    function detectPracticeType() {
        if (selectedMode !== "auto") return selectedMode;

        const hasRadios = document.querySelectorAll(
            'input[type="radio"], input[type="checkbox"]'
        ).length > 0;
        if (hasRadios) return "mcq";

        const sampleText = document.body.innerText.substring(0, 2000).toUpperCase();
        const title = document.title.toUpperCase();

        const mcqKeywords = ["MCQ", "QUIZ", "EXAM", "MULTIPLE CHOICE", "SELECT THE CORRECT"];
        const codeKeywords = ["CODING PRACTICE", "IMPLEMENT", "WRITE A FUNCTION", "WRITE A PROGRAM"];

        if (mcqKeywords.some((k) => sampleText.includes(k) || title.includes(k)))
            return "mcq";
        if (codeKeywords.some((k) => sampleText.includes(k) || title.includes(k)))
            return "code";

        return "auto";
    }

    // ─── Proactive Error Detection ───────────────────────────────────
    const errorObserver = new MutationObserver((mutations) => {
        if (currentState !== STATE.IDLE) return;

        for (const mutation of mutations) {
            const text = (mutation.target.textContent || "").toLowerCase();
            if (
                /wrong answer|test.*fail|runtime error|compilation error|time limit exceeded/i.test(
                    text
                )
            ) {
                showProactiveHint();
                errorObserver.disconnect();
                // Reconnect after 10 seconds to avoid spam
                setTimeout(() => {
                    errorObserver.observe(document.body, {
                        childList: true,
                        subtree: true,
                    });
                }, 10000);
                break;
            }
        }
    });
    errorObserver.observe(document.body, { childList: true, subtree: true });

    function showProactiveHint() {
        if (isHidden) return;
        const hint = document.createElement("div");
        hint.className = "assistant-proactive-hint";
        hint.innerHTML = `
            <span class="hint-icon">⚡</span>
            <span>Error detected! Press <kbd>\`</kbd> to analyze</span>
            <button class="hint-dismiss" id="hint-dismiss-btn">×</button>
        `;
        root.appendChild(hint);

        // Auto-dismiss after 6 seconds
        const timeout = setTimeout(() => hint.remove(), 6000);
        
        // Wait a tick for the element to be in the DOM
        requestAnimationFrame(() => {
            const dismissBtn = document.getElementById("hint-dismiss-btn");
            if (dismissBtn) {
                dismissBtn.onclick = () => {
                    clearTimeout(timeout);
                    hint.remove();
                };
            }
        });
    }

    // ─── Keyboard Shortcuts ──────────────────────────────────────────
    let lastKeyTime = 0;

    window.addEventListener("keydown", (e) => {
        const active = document.activeElement;
        if (
            active &&
            (active.tagName === "INPUT" ||
                active.tagName === "TEXTAREA" ||
                active.isContentEditable)
        ) {
            return;
        }

        // Debounce (300ms)
        const now = Date.now();
        if (now - lastKeyTime < 300) return;
        lastKeyTime = now;

        const key = e.key;

        if (key === "`") {
            e.preventDefault();
            isHidden = false;
            root.style.display = "block";
            scanPage();
        } else if (key === "\\") {
            e.preventDefault();
            isHidden = false;
            root.style.display = "block";
            visionScan();
        } else if (key === "[") {
            e.preventDefault();
            isMinimalMode = !isMinimalMode;
            render();
        } else if (key === "]") {
            e.preventDefault();
            isHidden = !isHidden;
            root.style.display = isHidden ? "none" : "block";
        } else if (key === "Escape") {
            e.preventDefault();
            if (!isCollapsed) {
                isCollapsed = true;
                render();
            }
        } else if (key === "ArrowDown" && currentState === STATE.RESULTS && !isCollapsed) {
            e.preventDefault();
            focusedResultIndex = Math.min(focusedResultIndex + 1, currentResults.length - 1);
            highlightFocusedResult();
        } else if (key === "ArrowUp" && currentState === STATE.RESULTS && !isCollapsed) {
            e.preventDefault();
            focusedResultIndex = Math.max(focusedResultIndex - 1, 0);
            highlightFocusedResult();
        } else if (key === "c" && e.ctrlKey && currentState === STATE.RESULTS) {
            if (focusedResultIndex >= 0 && currentResults[focusedResultIndex]) {
                e.preventDefault();
                const r = currentResults[focusedResultIndex];
                const text = r.type === "code" ? r.code : r.answer;
                navigator.clipboard.writeText(text || "");
            }
        }
    });

    function highlightFocusedResult() {
        const items = root.querySelectorAll(".result-item");
        items.forEach((item, i) => {
            item.classList.toggle("focused", i === focusedResultIndex);
        });
    }

    // ─── Core Scan Functions ─────────────────────────────────────────
    async function scanPage() {
        setState(STATE.SCANNING);

        const pageText = extractQuestionContent();
        const pageUrl = window.location.href;
        const practiceType = detectPracticeType();
        const previousAnswer = sessionMemory.getContext(pageUrl);

        console.log(`[Assistant] Scan: mode=${practiceType}, text=${pageText.length} chars`);

        try {
            // Use standard endpoint (streaming disabled until backend streaming is stable)
            await scanStandard(pageText, pageUrl, practiceType);
        } catch (error) {
            console.error("[Assistant] Scan error:", error);
            setState(STATE.ERROR, error.message);
        }
    }

    async function scanWithStreaming(text, url, practiceType, previousAnswer) {
        setState(STATE.STREAMING);
        streamBuffer = "";

        try {
            const body = { text, url, practice_type: practiceType };
            if (previousAnswer) {
                body.previous_answer = previousAnswer;
            }

            const response = await fetch(`${API_BASE}/solve-stream`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });

            if (!response.ok) {
                // Fallback to standard if stream fails
                await scanStandard(text, url, practiceType);
                return;
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split("\n");

                for (const line of lines) {
                    if (line.startsWith("data: ")) {
                        const data = line.substring(6).trim();
                        if (!data) continue;

                        try {
                            const parsed = JSON.parse(data);
                            if (parsed.error) {
                                throw new Error(parsed.error);
                            }
                            if (parsed.done) {
                                currentProvider = parsed.provider || "unknown";
                                // Parse the accumulated buffer
                                const results = parseStreamedResults(streamBuffer);
                                currentResults = results;
                                setState(STATE.RESULTS);
                                return;
                            }
                            if (parsed.chunk) {
                                streamBuffer += parsed.chunk;
                                updateStreamingUI(streamBuffer);
                            }
                        } catch (parseErr) {
                            // Ignore individual parse errors in stream
                        }
                    }
                }
            }

            // Stream ended without a done signal
            if (streamBuffer) {
                const results = parseStreamedResults(streamBuffer);
                currentResults = results;
                setState(STATE.RESULTS);
            }
        } catch (error) {
            console.log("[Assistant] Streaming failed, falling back to standard:", error.message);
            await scanStandard(text, url, practiceType);
        }
    }

    async function scanStandard(text, url, practiceType) {
        setState(STATE.SCANNING);

        const response = await fetch(`${API_BASE}/solve`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, url, practice_type: practiceType }),
        });

        if (!response.ok) throw new Error("Server error: " + response.status);

        const data = await response.json();
        const results = JSON.parse(data.results);
        currentProvider = data.provider || "unknown";
        currentResults = results;

        // Save to session memory
        if (results.length > 0) {
            const r = results[0];
            sessionMemory.addEntry(url, r.question || r.title || "", r.answer || "");
        }

        setState(STATE.RESULTS);
    }

    async function visionScan() {
        setState(STATE.SCANNING);

        try {
            const response = await chrome.runtime.sendMessage({ action: "captureVisibleTab" });
            if (response.error) throw new Error(response.error);

            const res = await fetch(`${API_BASE}/solve-vision`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    image: response.dataUrl,
                    url: window.location.href,
                }),
            });

            if (!res.ok) throw new Error("Vision server error: " + res.status);

            const data = await res.json();
            const results = JSON.parse(data.results);
            currentProvider = data.provider || "unknown";
            currentResults = results;
            setState(STATE.RESULTS);
        } catch (error) {
            console.error("[Assistant] Vision error:", error);
            setState(STATE.ERROR, error.message);
        }
    }

    async function retryScan() {
        // Mark last answer as wrong in session memory
        if (sessionMemory.history.length > 0) {
            sessionMemory.markWrong(sessionMemory.history.length - 1);
        }
        scanPage();
    }

    // ─── Stream Parsing ──────────────────────────────────────────────
    function parseStreamedResults(buffer) {
        try {
            // Try to extract JSON from the streamed text
            const match = buffer.match(/\[\s*\{[\s\S]*\}\s*\]/);
            if (match) {
                return JSON.parse(match[0]);
            }
            // Try parsing entire buffer
            return JSON.parse(buffer);
        } catch {
            return [{ type: "mcq", question: "Result", answer: buffer, confidence: 50 }];
        }
    }

    // ─── State Management ────────────────────────────────────────────
    function setState(newState, errorMsg = null) {
        currentState = newState;
        if (newState === STATE.ERROR) {
            currentResults = [];
            lastResultSummary = "ERR";
        }
        render(errorMsg);
    }

    // ─── Streaming UI Update ─────────────────────────────────────────
    function updateStreamingUI(text) {
        const streamEl = document.getElementById("stream-output");
        if (streamEl) {
            // Show last 500 chars of the stream
            const display = text.length > 500 ? "..." + text.substring(text.length - 500) : text;
            streamEl.textContent = display;
            streamEl.scrollTop = streamEl.scrollHeight;
        }
    }

    // ─── Render ──────────────────────────────────────────────────────
    function render(errorMsg = null) {
        // Minimal mode
        if (isMinimalMode && isCollapsed) {
            renderMinimal();
            return;
        }

        // Collapsed
        if (isCollapsed) {
            renderCollapsed();
            return;
        }

        // Full panel
        renderFull(errorMsg);
    }

    function renderMinimal() {
        let content = "";
        let stateClass = "";

        switch (currentState) {
            case STATE.SCANNING:
            case STATE.STREAMING:
                content = "⟳";
                stateClass = "state-scanning";
                break;
            case STATE.ERROR:
                content = "!";
                stateClass = "state-error";
                break;
            case STATE.RESULTS:
                if (currentResults.length > 0) {
                    const first = currentResults[0];
                    if (first.type === "mcq") {
                        content = extractOptionLetter(first.answer);
                    } else {
                        content = "✓";
                    }
                    stateClass = "state-success";
                } else {
                    content = "—";
                }
                break;
            default:
                content = "";
        }

        root.innerHTML = `
            <div class="assistant-dot ${stateClass}" id="assistant-trigger" title="Browser Assistant">
                <span class="dot-content">${content}</span>
                <span class="dot-badge">MIN</span>
            </div>
        `;
        document.getElementById("assistant-trigger").onclick = () => {
            isCollapsed = false;
            isMinimalMode = false;
            render();
        };
    }

    function renderCollapsed() {
        let content = "";
        let stateClass = "";

        switch (currentState) {
            case STATE.SCANNING:
            case STATE.STREAMING:
                content = "⟳";
                stateClass = "state-scanning";
                break;
            case STATE.ERROR:
                content = "!";
                stateClass = "state-error";
                break;
            case STATE.RESULTS:
                if (currentResults.length > 0) {
                    const first = currentResults[0];
                    if (first.type === "mcq") {
                        content = extractOptionLetter(first.answer);
                    } else {
                        content = "✓";
                    }
                    stateClass = "state-success";
                }
                break;
            default:
                content = "";
        }

        root.innerHTML = `
            <div class="assistant-dot ${stateClass} ${content ? 'has-content' : ''}" 
                 id="assistant-trigger" title="Click to expand">
                <span class="dot-content">${content}</span>
            </div>
        `;
        document.getElementById("assistant-trigger").onclick = () => {
            isCollapsed = false;
            render();
        };
    }

    function renderFull(errorMsg = null) {
        const theme = root.getAttribute("data-theme") || "dark";

        root.innerHTML = `
            <div class="assistant-panel" data-state="${currentState}">
                <div class="panel-header">
                    <div class="header-left">
                        <div class="header-logo">⚡</div>
                        <h3 class="header-title">Assistant</h3>
                        <span class="header-version">v2</span>
                    </div>
                    <div class="header-actions">
                        <button class="icon-btn" id="btn-minimal" title="Minimal mode">─</button>
                        <button class="icon-btn" id="btn-close" title="Close">×</button>
                    </div>
                </div>

                <div class="panel-body">
                    <div class="mode-switcher">
                        <button class="mode-btn ${selectedMode === "auto" ? "active" : ""}" id="mode-auto">AUTO</button>
                        <button class="mode-btn ${selectedMode === "mcq" ? "active" : ""}" id="mode-mcq">MCQ</button>
                        <button class="mode-btn ${selectedMode === "code" ? "active" : ""}" id="mode-code">CODE</button>
                    </div>

                    <div class="scan-actions">
                        <button class="scan-btn primary" id="btn-scan" ${currentState === STATE.SCANNING || currentState === STATE.STREAMING ? 'disabled' : ''}>
                            ${currentState === STATE.SCANNING ? '<span class="spinner"></span> Analyzing...' : 
                              currentState === STATE.STREAMING ? '<span class="spinner"></span> Streaming...' : 
                              '⚡ Scan Page'}
                        </button>
                        <button class="scan-btn secondary" id="btn-vision" ${currentState === STATE.SCANNING || currentState === STATE.STREAMING ? 'disabled' : ''} title="Vision Scan">
                            📸
                        </button>
                    </div>

                    <div class="results-area" id="results-area">
                        ${renderResultsContent(errorMsg)}
                    </div>
                </div>

                <div class="panel-footer">
                    <span class="footer-hint">
                        <kbd>\`</kbd> scan &nbsp; <kbd>\\</kbd> vision &nbsp; <kbd>Esc</kbd> close
                    </span>
                </div>
            </div>
        `;

        // Bind events
        document.getElementById("btn-close").onclick = () => {
            isCollapsed = true;
            render();
        };
        document.getElementById("btn-minimal").onclick = () => {
            isMinimalMode = true;
            isCollapsed = true;
            render();
        };
        document.getElementById("mode-auto").onclick = () => setMode("auto");
        document.getElementById("mode-mcq").onclick = () => setMode("mcq");
        document.getElementById("mode-code").onclick = () => setMode("code");
        document.getElementById("btn-scan").onclick = scanPage;
        document.getElementById("btn-vision").onclick = visionScan;

        // Retry buttons
        const retryBtn = document.getElementById("btn-retry");
        if (retryBtn) retryBtn.onclick = retryScan;

        const retryErrBtn = document.getElementById("btn-retry-error");
        if (retryErrBtn) retryErrBtn.onclick = scanPage;

        // Copy buttons
        document.querySelectorAll(".copy-btn").forEach((btn) => {
            btn.onclick = () => {
                const idx = parseInt(btn.dataset.index);
                const r = currentResults[idx];
                const text = r.type === "code" ? (r.code || r.answer || "") : (r.answer || "");
                copyToClipboard(text, btn);
            };
        });

        // Explain toggle buttons
        document.querySelectorAll(".explain-btn").forEach((btn) => {
            btn.onclick = () => {
                const detail = btn.parentElement.querySelector(".explain-detail");
                if (detail) {
                    const isVisible = detail.style.display !== "none";
                    detail.style.display = isVisible ? "none" : "block";
                    btn.textContent = isVisible ? "Explain" : "Hide";
                }
            };
        });
    }

    function renderResultsContent(errorMsg) {
        switch (currentState) {
            case STATE.IDLE:
                return `<div class="empty-state">
                    <div class="empty-icon">🔍</div>
                    <div class="empty-text">Press <kbd>\`</kbd> or click Scan to analyze this page</div>
                </div>`;

            case STATE.SCANNING:
                return `<div class="scanning-state">
                    <div class="scan-animation">
                        <div class="scan-ring"></div>
                        <div class="scan-ring delay-1"></div>
                        <div class="scan-ring delay-2"></div>
                    </div>
                    <div class="scan-text">Extracting & analyzing content...</div>
                </div>`;

            case STATE.STREAMING:
                return `<div class="streaming-state">
                    <div class="stream-header">
                        <span class="stream-dot"></span> Receiving response...
                    </div>
                    <pre class="stream-output" id="stream-output">${escapeHtml(streamBuffer || "Waiting for tokens...")}</pre>
                </div>`;

            case STATE.ERROR:
                return `<div class="error-state">
                    <div class="error-icon">⚠️</div>
                    <div class="error-text">${escapeHtml(errorMsg || "Something went wrong")}</div>
                    <button class="retry-btn" id="btn-retry-error">Retry</button>
                </div>`;

            case STATE.RESULTS:
                if (!currentResults || currentResults.length === 0) {
                    return `<div class="empty-state">
                        <div class="empty-icon">🤷</div>
                        <div class="empty-text">No questions or problems found on this page.</div>
                    </div>`;
                }
                return renderResults();

            default:
                return "";
        }
    }

    function renderResults() {
        let html = "";

        if (currentProvider) {
            html += `<div class="provider-badge">${currentProvider.toUpperCase()}</div>`;
        }

        currentResults.forEach((res, i) => {
            const confidence = res.confidence || null;
            const confidenceBadge = confidence
                ? `<span class="confidence-badge ${confidence >= 90 ? 'high' : confidence >= 70 ? 'medium' : 'low'}">${confidence}%</span>`
                : "";

            if (res.type === "code") {
                const code = res.code || res.answer || "";
                html += `
                    <div class="result-item result-code" data-index="${i}">
                        <div class="result-header">
                            <span class="result-label">📝 ${escapeHtml(res.title || "Solution")}</span>
                            <div class="result-actions">
                                ${confidenceBadge}
                                <span class="lang-badge">${escapeHtml(res.language || "code")}</span>
                                <button class="copy-btn" data-index="${i}" title="Copy code">📋</button>
                            </div>
                        </div>
                        <pre class="code-block">${escapeHtml(code)}</pre>
                    </div>`;
            } else {
                html += `
                    <div class="result-item result-mcq" data-index="${i}">
                        <div class="result-header">
                            <span class="result-label">❓ MCQ</span>
                            <div class="result-actions">
                                ${confidenceBadge}
                                <button class="copy-btn" data-index="${i}" title="Copy answer">📋</button>
                            </div>
                        </div>
                        <div class="question-text">${escapeHtml(res.question || "Question")}</div>
                        <div class="answer-text">${escapeHtml(res.answer || "No answer")}</div>
                        <div class="result-footer">
                            <button class="explain-btn" title="Show explanation">Explain</button>
                            <div class="explain-detail" style="display:none">
                                ${escapeHtml(res.explanation || "The model selected this answer based on its analysis of the options provided.")}
                            </div>
                        </div>
                    </div>`;
            }
        });

        // Retry button
        html += `<button class="retry-btn" id="btn-retry">🔄 Wrong answer? Retry with context</button>`;

        return html;
    }

    // ─── Helpers ─────────────────────────────────────────────────────
    function setMode(mode) {
        selectedMode = mode;
        render();
    }

    function extractOptionLetter(answer) {
        if (!answer) return "?";
        const m =
            answer.match(/^Option\s*([A-E])/i) ||
            answer.match(/\(([A-E])\)/i) ||
            answer.match(/^([A-E])[:\s.-]/i);
        if (m) return m[1].toUpperCase();

        const first = answer.trim().charAt(0).toUpperCase();
        if (["A", "B", "C", "D", "E"].includes(first)) return first;
        return "✓";
    }

    function escapeHtml(text) {
        const div = document.createElement("div");
        div.textContent = text;
        return div.innerHTML;
    }

    async function copyToClipboard(text, btn) {
        try {
            await navigator.clipboard.writeText(text);
            const orig = btn.textContent;
            btn.textContent = "✅";
            btn.classList.add("copied");
            setTimeout(() => {
                btn.textContent = orig;
                btn.classList.remove("copied");
            }, 1500);
        } catch (err) {
            console.error("[Assistant] Copy failed:", err);
        }
    }

    // ─── Initial Render ──────────────────────────────────────────────
    render();
})();
