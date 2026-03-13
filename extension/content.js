// Browser Assistant Content Script

(function () {
    console.log("Browser Assistant loaded.");

    // Create container
    const root = document.createElement('div');
    root.id = 'gemini-assistant-root';
    document.body.appendChild(root);

    let isCollapsed = true;
    let selectedMode = 'auto'; // 'auto', 'mcq', 'code'
    let isMinimalMode = false;
    let lastResultSummary = "";
    let isHidden = false; // Stealth Mode state

    // Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
        // Don't trigger if user is typing in an input field
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
            return;
        }

        const key = e.key; // use original key case for special chars
        if (key === '`') {
            console.log("Shortcut triggered: Scan (Text)");
            e.preventDefault();
            isHidden = false;
            root.style.display = 'block';
            scanPage();
        } else if (key === '\\') {
            console.log("Shortcut triggered: Scan (Vision)");
            e.preventDefault();
            isHidden = false;
            root.style.display = 'block';
            visionScan();
        } else if (key === '[') {
            isMinimalMode = !isMinimalMode;
            console.log("Shortcut triggered: Toggle Minimal Mode", isMinimalMode);
            e.preventDefault();
            render();
        } else if (key === ']') {
            isHidden = !isHidden;
            root.style.display = isHidden ? 'none' : 'block';
            console.log("Shortcut triggered: Stealth Mode", isHidden);
            e.preventDefault();
        }
    });

    async function visionScan() {
        const resultsContainer = document.getElementById('gemini-results');
        if (resultsContainer) {
            resultsContainer.innerHTML = '<div class="gemini-loading">Capturing Screen...</div>';
        } else {
            lastResultSummary = "WAIT";
            render();
        }

        try {
            // Request screenshot from background script
            const response = await chrome.runtime.sendMessage({ action: "captureVisibleTab" });
            if (response.error) throw new Error(response.error);

            if (resultsContainer) {
                resultsContainer.innerHTML = '<div class="gemini-loading">Analyzing Image...</div>';
            }

            const pageUrl = window.location.href;
            const res = await fetch('http://localhost:8000/solve-vision', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image: response.dataUrl, // base64
                    url: pageUrl
                })
            });

            if (!res.ok) throw new Error('Failed to connect to vision server');
            const data = await res.json();
            const results = JSON.parse(data.results);
            displayResults(results, data.provider);
        } catch (error) {
            console.error("Vision scan error:", error);
            if (resultsContainer) {
                resultsContainer.innerHTML = `<div style="color: #ff5f56; padding: 10px;">Vision Error: ${error.message}</div>`;
            } else {
                lastResultSummary = "ERR";
                render();
            }
        }
    }

    function render() {
        if (isCollapsed) {
            const content = lastResultSummary || "";
            root.innerHTML = `
                <div class="gemini-tab collapsed ${content ? 'has-answer' : ''}" id="gemini-trigger" data-content="${content}">
                    ${isMinimalMode ? '<div class="gemini-mode-indicator">MIN</div>' : ''}
                </div>
            `;
            document.getElementById('gemini-trigger').onclick = () => {
                isCollapsed = false;
                lastResultSummary = ""; // Clear minimal display on open
                render();
            };
        } else {
            root.innerHTML = `
                <div class="gemini-tab">
                    <div class="gemini-header">
                        <h3 class="gemini-title">Gemini Assistant</h3>
                        <button class="gemini-close" id="gemini-close-btn">&times;</button>
                    </div>
                    <div class="content">
                        <div class="gemini-mode-switcher">
                            <button class="mode-btn ${selectedMode === 'auto' ? 'active' : ''}" id="mode-auto">AUTO</button>
                            <button class="mode-btn ${selectedMode === 'mcq' ? 'active' : ''}" id="mode-mcq">MCQ</button>
                            <button class="mode-btn ${selectedMode === 'code' ? 'active' : ''}" id="mode-code">CODE</button>
                        </div>
                        <button class="gemini-btn" id="gemini-scan-btn">Scan for Answers</button>
                        <div class="gemini-body" id="gemini-results">
                            <div style="text-align: center; color: #888;">No results yet.</div>
                        </div>
                    </div>
                </div>
            `;

            document.getElementById('gemini-close-btn').onclick = () => {
                isCollapsed = true;
                render();
            };

            document.getElementById('mode-auto').onclick = () => setMode('auto');
            document.getElementById('mode-mcq').onclick = () => setMode('mcq');
            document.getElementById('mode-code').onclick = () => setMode('code');

            document.getElementById('gemini-scan-btn').onclick = scanPage;
        }
    }

    function setMode(mode) {
        selectedMode = mode;
        render();
    }

    function detectPracticeType() {
        // If user manually selected a mode, use it
        if (selectedMode !== 'auto') return selectedMode;

        // clue 1: DOM clues (radio/checkbox = MCQ)
        const hasInputs = document.querySelectorAll('input[type="radio"], input[type="checkbox"]').length > 0;
        if (hasInputs) return "mcq";

        // clue 2: Headers/Title
        const upperText = document.body.innerText.substring(0, 1500).toUpperCase();
        if (upperText.includes("MCQ PRACTICE")) return "mcq";
        if (upperText.includes("CODING PRACTICE")) return "code";
        if (upperText.includes("QUIZ") || upperText.includes("EXAM")) return "mcq";
        if (upperText.includes("MCQ")) return "mcq";
        if (upperText.includes("CODING")) return "code";

        // Check title as fallback
        const title = document.title.toUpperCase();
        if (title.includes("MCQ")) return "mcq";
        if (title.includes("CODING")) return "code";

        return "auto";
    }

    async function scanPage() {
        const resultsContainer = document.getElementById('gemini-results');
        if (resultsContainer) {
            resultsContainer.innerHTML = '<div class="gemini-loading">Thinking...</div>';
        } else {
            // If collapsed, show thinking state on the logo
            lastResultSummary = "WAIT";
            render();
        }

        const pageText = document.body.innerText;
        const pageUrl = window.location.href;
        const practiceType = detectPracticeType();

        console.log("Scanning... Mode:", practiceType);

        try {
            const response = await fetch('http://localhost:8000/solve', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    text: pageText,
                    url: pageUrl,
                    practice_type: practiceType
                })
            });

            if (!response.ok) throw new Error('Failed to connect to backend server');

            const data = await response.json();
            console.log("Assistant response data:", data);
            const results = JSON.parse(data.results);
            const provider = data.provider || 'unknown';

            displayResults(results, provider);
        } catch (error) {
            console.error("Assistant scan error:", error);
            if (resultsContainer) {
                resultsContainer.innerHTML = `<div style="color: #ff5f56; padding: 10px;">Error: ${error.message}</div>`;
            } else {
                lastResultSummary = "ERR";
                render();
            }
        }
    }

    function displayResults(results, provider) {
        console.log("Displaying results:", results);
        const resultsContainer = document.getElementById('gemini-results');

        // Handle Minimal Mode (Always update logo)
        if (isMinimalMode) {
            if (results && results.length > 0) {
                const first = results[0];
                if (first.type === 'mcq') {
                    // Refined regex for extracting the option letter
                    const match = (first.answer || "").match(/^Option\s*([A-E])/i) ||
                        (first.answer || "").match(/\(([A-E])\)/i) ||
                        (first.answer || "").match(/^([A-E])[:\s.-]/i) ||
                        (first.answer || "").match(/[A-E]/i); // Final fallback to first letter found

                    lastResultSummary = match ? match[1].toUpperCase() : (match ? match[0].toUpperCase() : "");

                    if (!lastResultSummary && first.answer) {
                        const firstChar = first.answer.trim().charAt(0).toUpperCase();
                        if (['A', 'B', 'C', 'D', 'E'].includes(firstChar)) {
                            lastResultSummary = firstChar;
                        }
                    }
                    if (!lastResultSummary) lastResultSummary = "Ans";
                } else {
                    lastResultSummary = "OK";
                }
            } else {
                lastResultSummary = "None";
            }
            render();
            return;
        }

        // If NOT in Minimal Mode and we have results, UNCOLLAPSE and show them
        if (results && results.length > 0) {
            isCollapsed = false;
            render();
            // Now that it's rendered and uncollapsed, resultsContainer exists
            const newContainer = document.getElementById('gemini-results');
            if (newContainer) {
                renderFullResults(newContainer, results, provider);
            }
        } else {
            if (resultsContainer) {
                resultsContainer.innerHTML = '<div style="text-align: center; color: #888;">No results found.</div>';
            } else {
                lastResultSummary = "None";
                render();
            }
        }
    }

    function renderFullResults(container, results, provider) {
        container.innerHTML = `<div class="gemini-provider-badge">PROVIDER: ${provider.toUpperCase()}</div>`;

        results.forEach((res, index) => {
            if (res.type === 'code') {
                const codeContent = res.code || (res.answer ? res.answer : "");
                if (!codeContent) return;

                const codeBox = document.createElement('div');
                codeBox.className = 'gemini-code-container';
                codeBox.innerHTML = `
                    <div class="gemini-code-header">
                        <span>${res.title || 'Solution'} (${res.language || 'code'})</span>
                        <button class="gemini-copy-btn" id="copy-btn-${index}">Copy</button>
                    </div>
                    <pre class="gemini-code-block">${escapeHtml(codeContent)}</pre>
                `;
                container.appendChild(codeBox);

                document.getElementById(`copy-btn-${index}`).onclick = () => {
                    copyToClipboard(codeContent, `copy-btn-${index}`);
                };
            } else {
                const item = document.createElement('div');
                item.className = 'gemini-answer';
                item.innerHTML = `
                    <div class="gemini-question-text">${res.question || 'Question'}</div>
                    <div class="gemini-answer-text">${res.answer || 'No answer found'}</div>
                `;
                container.appendChild(item);
            }
        });
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    async function copyToClipboard(text, btnId) {
        try {
            await navigator.clipboard.writeText(text);
            const btn = document.getElementById(btnId);
            const originalText = btn.innerText;
            btn.innerText = 'Copied!';
            btn.classList.add('copied');
            setTimeout(() => {
                btn.innerText = originalText;
                btn.classList.remove('copied');
            }, 2000);
        } catch (err) {
            console.error('Failed to copy: ', err);
        }
    }

    render();
})();
