# Browser Assistant 🕵️‍♂️✨

A powerful, stealthy, and intelligent browser extension designed for automated page scanning, MCQ solving, and coding assistance. Powered by **Groq** (primary) and **Ollama** (local fallback).

## 🚀 Features

- **Double Analysis**: Dual-mode scanning via **Text** (Backtick) or **Vision** (Backslash).
- **Stealth Mode**: Completely hide the UI during screen sharing with a single key.
- **Minimal Mode**: A tiny, non-intrusive floating indicator for quick answers.
- **Intelligent Fallback**: Seamlessly switches between Groq Cloud and local Ollama if one fails.
- **Code Assistance**: Built-in support for capturing terminal errors and providing corrected code.

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| **` `** (Backtick) | **Text Scan**: Scans page text for MCQs and questions. |
| **`\`** (Backslash) | **Vision Scan**: Takes a screenshot and analyzes errors/images using AI Vision. |
| **`[`** (Left Bracket) | **Toggle Minimal Mode**: Switch between detailed and small icon view. |
| **`]`** (Right Bracket) | **Stealth Mode**: Completely hide/show the UI (Perfect for screen sharing). |

---

## 🛠️ Setup Instructions

### 1. Backend Server (Python)
The backend acts as a proxy to handle API calls securely.

1. **Install Python 3.10+**
2. **Navigate to the server folder**: `cd server`
3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```
4. **Configure Environment**:
   Create a `.env` file in the `server` directory and add your keys:
   ```env
   GROQ_API_KEY=your_groq_key_here
   ```
5. **Run the server**:
   ```bash
   python main.py
   ```

### 2. Chrome Extension (Frontend)
1. Open Chrome and go to `chrome://extensions`.
2. Enable **"Developer mode"** (toggle in top right).
3. Click **"Load unpacked"**.
4. Select the `extension` folder from this project.
5. **Important**: If you change any code, remember to hit the **Refresh/Reload** icon on the extension card.

### 3. Optional: Local AI (Ollama)
If you want to use the local fallback:
1. Install [Ollama](https://ollama.com/).
2. Run `ollama pull llama3`.
3. Keep Ollama running in the background.

---

## 📦 Project Structure
- `extension/`: Chrome extension files (manifest, content script, background script).
- `server/`: FastAPI Python server and prompt logic.

---

## 🛡️ Stealth & Privacy
The assistant UI is natively hidden from Chrome's "Share a Tab" feature. Use **Stealth Mode (`]`)** to hide it manually when sharing your entire screen.

---

*Built with ❤️ for Saarthi AI.*
