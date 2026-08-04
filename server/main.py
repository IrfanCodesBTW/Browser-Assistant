import os
import sys
import uvicorn
import json
import asyncio
import hashlib
import time
import re
from collections import OrderedDict
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional
from dotenv import load_dotenv
from groq import Groq
import ollama

# Configure standard encoding for Windows terminal support
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except AttributeError:
        pass

# Load environment variables
load_dotenv()

# ─── Configuration ────────────────────────────────────────────────────────────
GROQ_MODEL = "llama-3.3-70b-versatile"
GROQ_VISION_MODEL = "llama-3.2-11b-vision-preview"
OLLAMA_MODEL = "llama3"
CACHE_TTL_SECONDS = 600  # 10 minutes
CACHE_MAX_SIZE = 200
MAX_RETRIES = 2
RATE_LIMIT_WINDOW = 60  # seconds
RATE_LIMIT_MAX_REQUESTS = 30

# ─── Provider Setup ───────────────────────────────────────────────────────────
api_key_groq = os.getenv("GROQ_API_KEY")
client_groq = (
    Groq(api_key=api_key_groq)
    if api_key_groq and api_key_groq != "your_groq_api_key_here"
    else None
)

# ─── App Setup ────────────────────────────────────────────────────────────────
app = FastAPI(title="Browser Assistant API", version="2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── In-Memory Cache ──────────────────────────────────────────────────────────
class LRUCache:
    """Simple LRU cache with TTL support."""

    def __init__(self, max_size=CACHE_MAX_SIZE, ttl=CACHE_TTL_SECONDS):
        self.cache = OrderedDict()
        self.max_size = max_size
        self.ttl = ttl

    def get(self, key):
        if key in self.cache:
            value, timestamp = self.cache[key]
            if time.time() - timestamp < self.ttl:
                self.cache.move_to_end(key)
                return value
            else:
                del self.cache[key]
        return None

    def set(self, key, value):
        if key in self.cache:
            del self.cache[key]
        elif len(self.cache) >= self.max_size:
            self.cache.popitem(last=False)
        self.cache[key] = (value, time.time())


response_cache = LRUCache()

# ─── Rate Limiter ─────────────────────────────────────────────────────────────
class RateLimiter:
    """Simple in-memory rate limiter per IP."""

    def __init__(self, window=RATE_LIMIT_WINDOW, max_requests=RATE_LIMIT_MAX_REQUESTS):
        self.window = window
        self.max_requests = max_requests
        self.requests = {}  # ip -> list of timestamps

    def is_allowed(self, ip: str) -> bool:
        now = time.time()
        if ip not in self.requests:
            self.requests[ip] = []
        # Clean old entries
        self.requests[ip] = [t for t in self.requests[ip] if now - t < self.window]
        if len(self.requests[ip]) >= self.max_requests:
            return False
        self.requests[ip].append(now)
        return True


rate_limiter = RateLimiter()

# ─── Provider Health Tracking ─────────────────────────────────────────────────
provider_health = {
    "groq": {"healthy": client_groq is not None, "last_error": None, "failures": 0},
    "ollama": {"healthy": True, "last_error": None, "failures": 0},
}

def mark_provider_healthy(name):
    provider_health[name]["healthy"] = True
    provider_health[name]["failures"] = 0
    provider_health[name]["last_error"] = None

def mark_provider_failed(name, error):
    provider_health[name]["failures"] += 1
    provider_health[name]["last_error"] = str(error)
    if provider_health[name]["failures"] >= 3:
        provider_health[name]["healthy"] = False

# ─── Request Models ───────────────────────────────────────────────────────────
class PageContent(BaseModel):
    text: str
    url: str
    practice_type: str = "auto"

class VisionContent(BaseModel):
    image: str
    url: str

class RetryRequest(BaseModel):
    text: str
    url: str
    practice_type: str = "auto"
    previous_answer: Optional[str] = None
    feedback: Optional[str] = None

# ─── Provider Functions ───────────────────────────────────────────────────────
async def try_groq(prompt, retries=MAX_RETRIES):
    """Call Groq API with retry logic."""
    if not client_groq:
        raise Exception("Groq client not configured")

    last_error = None
    for attempt in range(retries + 1):
        try:
            chat_completion = client_groq.chat.completions.create(
                messages=[{"role": "user", "content": prompt}],
                model=GROQ_MODEL,
                temperature=0.1,  # Lower temp for more deterministic answers
            )
            result = chat_completion.choices[0].message.content
            mark_provider_healthy("groq")
            return result
        except Exception as e:
            last_error = e
            if attempt < retries:
                await asyncio.sleep(0.5 * (attempt + 1))  # Exponential backoff
    mark_provider_failed("groq", last_error)
    raise Exception(f"Groq failed after {retries + 1} attempts: {str(last_error)}")


async def try_ollama(prompt, retries=MAX_RETRIES):
    """Call Ollama API asynchronously with retry logic."""
    last_error = None
    for attempt in range(retries + 1):
        try:
            # Run synchronous ollama.chat in a thread pool to avoid blocking
            loop = asyncio.get_event_loop()
            response = await loop.run_in_executor(
                None,
                lambda: ollama.chat(
                    model=OLLAMA_MODEL,
                    messages=[{"role": "user", "content": prompt}],
                ),
            )
            result = response["message"]["content"]
            mark_provider_healthy("ollama")
            return result
        except Exception as e:
            last_error = e
            if attempt < retries:
                await asyncio.sleep(0.5 * (attempt + 1))
    mark_provider_failed("ollama", last_error)
    raise Exception(f"Ollama failed after {retries + 1} attempts: {str(last_error)}")


async def try_groq_stream(prompt):
    """Stream response from Groq API."""
    if not client_groq:
        raise Exception("Groq client not configured")

    # Groq's sync client in an async generator needs careful handling
    # We'll run the stream creation in a thread to be safe, though 
    # the iteration itself is what we yield from.
    def get_stream():
        return client_groq.chat.completions.create(
            messages=[{"role": "user", "content": prompt}],
            model=GROQ_MODEL,
            temperature=0.1,
            stream=True,
        )

    loop = asyncio.get_event_loop()
    stream = await loop.run_in_executor(None, get_stream)
    
    for chunk in stream:
        delta = chunk.choices[0].delta.content or ""
        yield delta
    
    mark_provider_healthy("groq")


# ─── Prompt Builder ───────────────────────────────────────────────────────────
def build_prompt(text: str, url: str, practice_type: str, previous_answer: str = None) -> str:
    type_instruction = ""
    if practice_type == "mcq":
        type_instruction = """
        IMPORTANT: This is an MCQ PRACTICE session. 
        - Provide ONLY the correct MCQ option letter and its text.
        - Treat everything as MCQ unless it is clearly a pure coding task with no options.
        """
    elif practice_type == "code":
        type_instruction = """
        IMPORTANT: This is a CODING PRACTICE session. 
        - Provide ONLY a clean, optimized code solution.
        - Ignore any multiple-choice options; focus on implementation.
        """
    else:
        type_instruction = """
        Context Detection:
        - If there are options (A, B, C, D) or radio buttons → MCQ
        - If it asks for output of code → MCQ  
        - If it asks to implement/write code with no options → Coding problem
        """

    retry_context = ""
    if previous_answer:
        retry_context = f"""
        RETRY CONTEXT: The previous answer was "{previous_answer}" but it was INCORRECT.
        Re-analyze carefully and provide a DIFFERENT, correct answer.
        """

    prompt = f"""Analyze this content from: {url}

Context: {type_instruction}
{retry_context}

Task: 
1. Identify the primary task (MCQ vs Code) based on context.
2. If MCQ: 
   - Extract the question and ALL options.
   - Identify the correct answer with confidence.
   - Map to the specific option letter (A, B, C, D...).
   - Include a confidence score (0-100).
3. If Coding: 
   - Provide a clean, production-ready solution.
   - Include a confidence score (0-100).

Format STRICTLY as JSON list:
[{{"type": "mcq", "question": "...", "answer": "Option X: Content", "confidence": 95}}, 
 {{"type": "code", "title": "...", "language": "python", "code": "...", "confidence": 90}}]

CRITICAL: 
- MCQ 'answer' must contain BOTH option letter AND text.
- 'code' must be a valid JSON string with escaped newlines (\\n).
- Provide ONLY the JSON list, no other text.
- Include 'confidence' (0-100) for each answer.

Content:
{text}"""

    return prompt


# ─── Cache Key Generator ──────────────────────────────────────────────────────
def get_cache_key(text: str, url: str, practice_type: str) -> str:
    # Use first 3000 chars to generate cache key (enough to identify unique content)
    content_hash = hashlib.md5(text[:3000].encode()).hexdigest()
    return f"{url}:{practice_type}:{content_hash}"


# ─── Smart Provider Selection ─────────────────────────────────────────────────
async def solve_with_providers(prompt: str) -> tuple:
    """Try providers in parallel, return first valid result with provider name."""
    errors = []
    tasks = {}

    # Launch healthy providers in parallel
    if provider_health["groq"]["healthy"]:
        tasks["groq"] = asyncio.create_task(try_groq(prompt))
    if provider_health["ollama"]["healthy"]:
        tasks["ollama"] = asyncio.create_task(try_ollama(prompt))

    if not tasks:
        # All providers marked unhealthy, try resetting and attempting both
        provider_health["groq"]["healthy"] = client_groq is not None
        provider_health["ollama"]["healthy"] = True
        tasks["groq"] = asyncio.create_task(try_groq(prompt))
        tasks["ollama"] = asyncio.create_task(try_ollama(prompt))

    # Race: return first successful result
    pending = set(tasks.values())
    task_to_name = {v: k for k, v in tasks.items()}

    while pending:
        done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
        for completed_task in done:
            name = task_to_name[completed_task]
            try:
                result = completed_task.result()
                cleaned = clean_json(result)
                if cleaned != "[]":
                    # Cancel remaining tasks
                    for p in pending:
                        p.cancel()
                    return cleaned, name
            except Exception as e:
                errors.append(f"{name}: {str(e)}")

    raise HTTPException(
        status_code=500,
        detail={"errors": errors, "message": "All providers failed. Check server logs."},
    )


# ─── Endpoints ────────────────────────────────────────────────────────────────
@app.post("/solve")
async def solve_questions(content: PageContent, request: Request):
    # Rate limiting
    client_ip = request.client.host
    if not rate_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again in a minute.")

    # Check cache
    cache_key = get_cache_key(content.text, content.url, content.practice_type)
    cached = response_cache.get(cache_key)
    if cached:
        print(f"[CACHE HIT] {content.url[:60]}")
        return {"results": cached, "provider": "cache", "cached": True}

    prompt = build_prompt(content.text, content.url, content.practice_type)

    result, provider = await solve_with_providers(prompt)

    # Cache the result
    response_cache.set(cache_key, result)

    return {"results": result, "provider": provider, "cached": False}


@app.post("/solve-stream")
async def solve_stream(content: PageContent, request: Request):
    """Stream response tokens via Server-Sent Events."""
    client_ip = request.client.host
    if not rate_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Rate limit exceeded.")

    prompt = build_prompt(content.text, content.url, content.practice_type)

    async def event_generator():
        try:
            print(f"[STREAM] Starting stream for {client_ip}")
            if provider_health["groq"]["healthy"] and client_groq:
                async for chunk in try_groq_stream(prompt):
                    yield f"data: {json.dumps({'chunk': chunk})}\n\n"
                yield f"data: {json.dumps({'done': True, 'provider': 'groq'})}\n\n"
            else:
                print(f"[STREAM] Groq unhealthy, falling back to Ollama")
                result = await try_ollama(prompt)
                yield f"data: {json.dumps({'chunk': result})}\n\n"
                yield f"data: {json.dumps({'done': True, 'provider': 'ollama'})}\n\n"
        except Exception as e:
            print(f"[STREAM ERROR] {e}")
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/solve-retry")
async def solve_retry(content: RetryRequest, request: Request):
    """Retry with context about the previous wrong answer."""
    client_ip = request.client.host
    if not rate_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Rate limit exceeded.")

    prompt = build_prompt(
        content.text, content.url, content.practice_type, content.previous_answer
    )

    result, provider = await solve_with_providers(prompt)
    return {"results": result, "provider": provider, "retry": True}


@app.post("/solve-vision")
async def solve_vision(content: VisionContent, request: Request):
    client_ip = request.client.host
    if not rate_limiter.is_allowed(client_ip):
        raise HTTPException(status_code=429, detail="Rate limit exceeded.")

    image_data = content.image
    if "," in image_data:
        image_data = image_data.split(",")[1]

    prompt = """Analyze this screenshot from a webpage.
1. Identify any MCQ questions or coding problems/errors visible.
2. If there are test case errors, explain why they fail and provide corrected code.
3. If there are MCQs, identify the correct option.
4. Include a confidence score (0-100) for each answer.

Format STRICTLY as JSON list:
[{"type": "mcq", "question": "...", "answer": "Option X: Content", "confidence": 90}, 
 {"type": "code", "title": "Correction/Solution", "language": "python", "code": "...", "confidence": 85}]

Provide ONLY the JSON list."""

    errors = []

    # Try Groq Vision
    try:
        if not client_groq:
            raise Exception("Groq client not configured")

        completion = client_groq.chat.completions.create(
            model=GROQ_VISION_MODEL,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:image/png;base64,{image_data}"},
                        },
                    ],
                }
            ],
            max_tokens=2048,
        )
        result = completion.choices[0].message.content
        cleaned = clean_json(result)
        return {"results": cleaned, "provider": "groq-vision"}
    except Exception as e:
        errors.append(f"Groq Vision: {str(e)}")

    # Fallback: send base64 description to Ollama (text-only fallback)
    try:
        fallback_prompt = """I have a screenshot from a coding/quiz webpage but cannot process images directly.
Please respond with an empty JSON array: []"""
        result = await try_ollama(fallback_prompt)
        return {"results": "[]", "provider": "ollama-fallback"}
    except Exception as e:
        errors.append(f"Ollama fallback: {str(e)}")

    raise HTTPException(status_code=500, detail={"errors": errors})


@app.get("/health")
async def health_check():
    """Health check endpoint with provider status."""
    return {
        "status": "ok",
        "providers": {
            name: {
                "healthy": info["healthy"],
                "failures": info["failures"],
                "last_error": info["last_error"],
            }
            for name, info in provider_health.items()
        },
        "cache_size": len(response_cache.cache),
    }


# ─── JSON Cleaner (Improved) ─────────────────────────────────────────────────
def clean_json(text):
    """Robustly extract and parse JSON from LLM output."""
    if not text:
        return "[]"

    # Step 1: Try to extract JSON array from the text
    # Look for the outermost [...] pattern
    bracket_depth = 0
    start_idx = None
    for i, char in enumerate(text):
        if char == "[":
            if bracket_depth == 0:
                start_idx = i
            bracket_depth += 1
        elif char == "]":
            bracket_depth -= 1
            if bracket_depth == 0 and start_idx is not None:
                json_str = text[start_idx : i + 1]
                break
    else:
        # No balanced brackets found, try cleaning markdown
        json_str = text.strip()
        json_str = re.sub(r"^```(?:json)?\s*", "", json_str, flags=re.MULTILINE)
        json_str = re.sub(r"\s*```\s*$", "", json_str, flags=re.MULTILINE)
        json_str = json_str.strip()

    # Step 2: Try parsing directly
    try:
        parsed = json.loads(json_str)
        if not isinstance(parsed, list):
            parsed = [parsed]
        return json.dumps(parsed)
    except Exception:
        pass

    # Step 3: Repair common LLM JSON mistakes
    repaired = json_str
    # Fix unescaped newlines inside string values
    repaired = re.sub(
        r'(?<=[:\s])"(.*?)"(?=[\s,\]}])',
        lambda m: m.group(0).replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t"),
        repaired,
        flags=re.DOTALL,
    )
    # Fix trailing commas
    repaired = re.sub(r",\s*([\]}])", r"\1", repaired)
    # Fix single quotes used as string delimiters  
    # Only do this if no double quotes are found (full single-quote JSON)
    if '"' not in repaired and "'" in repaired:
        repaired = repaired.replace("'", '"')

    try:
        parsed = json.loads(repaired)
        if not isinstance(parsed, list):
            parsed = [parsed]
        return json.dumps(parsed)
    except Exception as e:
        print(f"[JSON PARSE FAILED] {e}")
        print(f"[RAW TEXT] {text[:300]}...")
        return "[]"


# ─── Entry Point ──────────────────────────────────────────────────────────────
if __name__ == "__main__":
    print("🚀 Browser Assistant API v2.0")
    print(f"   Groq: {'✅ Configured' if client_groq else '❌ Not configured'}")
    print(f"   Ollama: Assuming local ({OLLAMA_MODEL})")
    print(f"   Cache TTL: {CACHE_TTL_SECONDS}s | Max: {CACHE_MAX_SIZE}")
    print(f"   Rate Limit: {RATE_LIMIT_MAX_REQUESTS} req/{RATE_LIMIT_WINDOW}s")
    uvicorn.run(app, host="0.0.0.0", port=8000)