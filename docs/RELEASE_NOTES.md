# Browser Assistant 2.9.29

- New **Shift + 3** shortcut ticks the correct answer for the question currently on screen and stops: the verified option(s) stay selected, and no Submit, Next, Continue or Proceed control is ever clicked.
- QA Control gains a **Select answer only** button with the same behavior, next to **Solve this question**.
- The popup lists Shift + 3, and the separate panel window accepts Shift + 3 and the mirrored button.
- Shift + 3 reuses the Shift + 4 safety rails: journal, coding, batch, start-practice and final-quiz pages are refused with a clear notice.

# Browser Assistant 2.9.28

- New **Shift + 4** shortcut answers only the question currently on screen: it ticks the verified option(s) and clicks Submit once, then stops. It never opens the next question, never clicks Next, Continue, Proceed or Start Practice, and never submits the final quiz.
- QA Control gains a **Solve this question** button with the same behavior, plus the shortcut hint next to the Alt + A hint.
- The popup lists Shift + 4 under keyboard shortcuts, and the separate panel window accepts Shift + 4 and the mirrored button.
- The one-question run reports an unconfirmed submission instead of advancing and leaves an already-submitted question's Next control untouched.

# Browser Assistant 2.9.27

- A blocked question illustration now explains itself: when Chrome withholds the extension's site access, the panel names the image host and the setting to change (`chrome://extensions` → Browser Assistant → Details → Site access → "On all sites") instead of only logging "Failed to fetch".
- A download failure after access is granted is reported as "could not be downloaded from <host>", so a network fault is no longer confused with a permission problem.

# Browser Assistant 2.9.26

- The API answers CORS preflight requests and returns the matching headers, so a browser that preflights the access token connects instead of failing with an unexplained network error.

# Browser Assistant 2.9.25

- The popup now says why a connection failed: the URL it tried, the HTTP status, or the token rejection.
- Pasted URLs and tokens lose stray whitespace instead of silently falling back to localhost.
- A remote server with no token is called out before it produces 401 errors.
- A wrong address that answers with some other web page is reported as not the Browser Assistant API, and a Server URL with a path is flagged.

# Browser Assistant 2.9.23

- Scans now accept answers on pages that print the option letter inside the option text, such as "C) 13".
- The model receives each option once instead of "A. A) 11".
- The Render deployment, configurable server URL and access token from 2.9.22 are unchanged.

# Browser Assistant 2.9.22

- The backend can run on Render, so the extension no longer needs a local server: `render.yaml` deploys `server/Dockerfile`, the process binds Render's `$PORT`, and the request guard accepts Render's hostname.
- The popup has a Connection card with Server URL and Access token, so one build works against localhost or a deployment.
- A deployed backend can require `ASSISTANT_API_TOKEN`; health probes stay public and everything else needs the header.
- A five-minute keep-alive workflow keeps a free Render instance warm.

# Browser Assistant 2.9.21

- The interface is transparent and monochrome: every surface lost its fill, gradient, blur, shadow and colour, so the page shows through and borders, type and spacing carry the structure.
- The panel reads the page behind it and switches between black text on light pages and white text on dark pages.
- Correct answers are highlighted in green, with a lighter green on dark pages.
- Panel shortcuts are now Control + Shift (⌃⇧O/X/S/M) and also work as Chrome commands; reassign them at `chrome://extensions/shortcuts`.

## Browser Assistant 2.9.20

- Alt+A can start a waiting run on the CCBP classroom quiz lobby. The extension waits for the instructor and continues when the first question appears.

## Browser Assistant 2.9.19

- Foundation of Data Science is available for Reflective Journal, with all ten modules from the supplied syllabus and a manual subject option.

## Browser Assistant 2.9.18

- QA Control recognizes Reflective Journal pages on www.sidus.net. The launcher opens the portal on that address.

## Browser Assistant 2.9.17

- Aurora Journal now uses sidus.net for the launcher, shortcuts, and countdown.
- Stack empty() ordering is solved locally from the displayed steps. Other ordering questions are cross-checked with different step numbering, and the resulting sequence is mapped back to the page.

## Browser Assistant 2.9.16

- The Docker image includes the backend launcher required by its startup command.

## Browser Assistant 2.9.15

- Alt+A starts supported automation directly, including Aurora Reflective Journal. When there is one identifiable ongoing journal, the shortcut opens it from Assessments with the floating panel closed.

## Browser Assistant 2.9.14

- Alt+A starts Batch Coding directly on the CCBP Coding Problem Set and leaves a closed floating panel closed.

## Browser Assistant 2.9.13

- On the CCBP course instructions page, Alt+A uses the visible Start Practice button and continues when the questions load. The shortcut does not open a confirmation dialog or the floating panel.

## Browser Assistant 2.9.12

- Alt+A starts MCQ automation directly on CCBP practice and practice review pages. The shortcut leaves the panel closed if it was closed.

## Browser Assistant 2.9.11

- A Chrome extension loaded from the local workspace automatically reloads after a completed build. Active runs finish first, and the webpage stays open.
- The panel displays its loaded build in the header and identifies a different running backend version.
- Drag-and-drop shows a backend restart message when the running server predates ordering verification.
- Starting the local backend with the existing Python command now watches completed builds. It keeps the terminal open and drains active requests before restarting the server worker.
- Pseudocode questions on review routes use the full snippet. Recognized linked-list constructor, merge-branch, and loop-count questions are checked against the code locally.

## Browser Assistant 2.9.10

- The six-step sorted linked-list merge exercise uses a local rule and maps each step to its displayed number.
- Other ordering exercises retry a disagreement and verify that the result contains each displayed step once.
- Restart the backend after updating to enable the new ordering verification.

## Browser Assistant 2.9.9

- Phrase sets are detected when the portal renders directions separately and puts keywords in individual inline elements.
- MCQ solving uses the visible prompt associated with the current options and excludes unrelated coding question wrappers.
- Big-O answers match their displayed options when only backticks or operator spacing differ.

## Browser Assistant 2.9.8

- Continue through numbered reading comprehension, person matching, and sentence gaps with one Submit per passage.
- Fill sentence transformations after verifying the answer uses two to five words and includes the given word.
- Restart the matching backend after updating the extension to enable phrase verification.

## Browser Assistant 2.9.7

- Reading sets with one-word text boxes now continue in the same run as multiple-choice reading sets.
- The extension verifies each word using the shared passage and checks every field before clicking Submit.
- Update and restart the backend along with the extension to enable one-word verification.

## Browser Assistant 2.9.6

- Reading sets with a shared passage and Submit button now match each numbered blank to its own options.
- The extension verifies the complete set before selecting answers. It checks the selections together before submitting and waits for the next passage.
- Install the matching extension and backend versions together to enable linked-answer verification.

## Browser Assistant 2.9.5

- Text scans accept a primary answer when independent verification returns unparseable responses. Linked reading sets in 2.9.6 require agreement on each blank.

## Browser Assistant 2.9.4

- **Alt+A direct automation:** starts, pauses, and resumes the supported run without changing the visibility, position, size, or selected tab of the floating or separate panel. The shortcut is ignored while typing in inputs, textareas, and supported code editors.
- **Automation history:** records direct run type, page, timestamps, totals, completed count, failed count, and final status in a dedicated SQLite table. Scan history remains separate.
- **Linked blanks:** a reading passage or form containing multiple answer groups and one Submit button is handled as individual verified answers, then submitted only after every group has been selected.

## Browser Assistant 2.9.3

- The floating panel, popup, journal controls, countdown, and practice quiz use a layered glass theme with blue and teal lighting.
- Solid primary buttons, recessed fields, and visible keyboard focus make controls easier to distinguish.
- Text stays opaque across scan results, history, status messages, and disabled controls.

## Browser Assistant 2.9.2

- Text Scan reconnects when the backend starts after the page loads.
- The local practice quiz sends each option letter once so valid answers match their displayed options.
- Vision Scan includes illustrations inside recognized answer buttons.
- Concurrent Groq requests preserve their backup-key order.
- Missing journal files affect journal generation while other backend routes stay available.
- The Windows setup instructions use one Python environment for dependency installation and backend startup.

## Browser Assistant 2.9.1

## Separate panel edition

This local edition adds an optional browser window for the assistant controls, explicit tab binding, and viewport clamping when the floating panel changes size. See [Separate Panel Window](SEPARATE_PANEL.md) for setup and recording preview steps.

This rollback restores the Browser Assistant v2.8.26 implementation after the v2.9.0 release. Update the extension and backend together.

# Browser Assistant 2.8.26

- Remove the n8n WhatsApp journal reminder and its setup form. The upgrade clears previously saved webhook settings.

- Press **Alt+A** to start, pause or resume automation. The previous **Alt+Shift+A** remains supported, including when a code editor has focus.

- CCBP Online IDE automation opens `app.js` and pastes the reviewed solution in the editor. Grading starts only after the saved file matches the pasted code and passes a syntax check. If the editor blocks the paste or the save cannot be confirmed, the extension reports the issue for review.

- Add repository instructions for pushing, tagging, and verifying a GitHub Release for every completed update.

- Read rendered numeric matrix rows and verify RREF pivot-count choices locally, including matrices with zero rows. Update the Chrome extension and restart the local backend to use both changes.

- See other active journal countdowns while writing the current journal. The toolbar shows the soonest timer and the popup lists all active timers.

- View the last active journal's estimated time remaining at the bottom left of other websites where Chrome allows Browser Assistant to run.

- The draft screen can restore the last observed countdown after an immediate reload. A temporary zero while the portal clock loads leaves the saved countdown available.

- Pin Browser Assistant in Chrome to see the journal's approximate time remaining across tabs. Open the icon for the countdown in minutes and seconds.

- Show draft recovery instructions when Aurora displays its unsaved-draft notice. Refresh the countdown from the portal clock when it reappears.

- The Guidelines page restores the last observed countdown for that journal after a reload. Elsewhere on Aurora, QA Control displays the last journal countdown.

- View the last journal countdown in QA Control on Aurora's Assessments page.

- Keep the journal countdown available after a reload. Open the Browser Assistant toolbar popup from any tab to see the last journal's estimated time remaining.

- Removed Lab Report from the extension and local backend.
- Verify the supported Row Parallelism question using the input and weight dimensions.

- Single-choice Text Scan and QA Control compare answers using the displayed option list. One additional blind solve can resolve a disagreement when two answers identify the same choice.

- Text and Vision scans calculate supported 2×2 inverse and matrix multiplication dimension questions from complete page text. Automation can use the result when exactly one displayed option matches.

- A question that cannot be verified no longer ends the run. On supported CCBP practice pages, an available Skip control defers the question and automation continues. On pages without a supported Skip control, review and advance manually to resume the same run.
- The progress counter shows deferred questions separately from completed answers.

- Text and Vision verification recognize equivalent LaTeX and bracket notation for numeric matrices. A different sign, cell order, or option label still fails verification.
- An incomplete independent Text Scan verification gets one retry using the original question and options.

- Vision verification now checks the requested chart series, legend, and calculation. A malformed response or disagreement gets one extra independent solve, and results require two matching answers.
- Vision rate limits now show the provider cooldown. Short waits can retry while the same question remains open.
- Restart the backend after upgrading so the new verification logic takes effect.

- Install the compiled Chrome extension and local Python backend with `npm install browser-assistant`. See the [npm setup and upgrade instructions](https://github.com/JaswanthCodeHub/browser-assistant/blob/main/README.md#install-and-update-with-npm).
- Future GitHub release tags publish matching versions to npm after the release checks pass.

The extension and backend ZIPs with SHA-256 checksums are also available. Follow the [GitHub installation instructions](https://github.com/JaswanthCodeHub/browser-assistant/blob/main/README.md#install-from-github).

See the [changelog](https://github.com/JaswanthCodeHub/browser-assistant/blob/main/CHANGELOG.md) for earlier changes.
