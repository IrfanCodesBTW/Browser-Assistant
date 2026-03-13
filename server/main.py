import os
import uvicorn
import json
import asyncio
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from groq import Groq
import ollama

# Load environment variables
load_dotenv()

# Setup Groq
api_key_groq = os.getenv("GROQ_API_KEY")
client_groq = Groq(api_key=api_key_groq) if api_key_groq and api_key_groq != "your_groq_api_key_here" else None

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class PageContent(BaseModel):
    text: str
    url: str
    practice_type: str = "auto" # default to auto discovery

class VisionContent(BaseModel):
    image: str # Base64 data URL
    url: str

async def try_groq(prompt):
    if not client_groq:
        raise Exception("Groq client not configured")
    
    chat_completion = client_groq.chat.completions.create(
        messages=[{"role": "user", "content": prompt}],
        model="llama-3.3-70b-versatile",
    )
    return chat_completion.choices[0].message.content

async def try_ollama(prompt):
    # This assumes Ollama is running locally
    try:
        response = ollama.chat(model='llama3', messages=[
          {
            'role': 'user',
            'content': prompt,
          },
        ])
        return response['message']['content']
    except Exception as e:
        raise Exception(f"Ollama error: {str(e)}")

@app.post("/solve")
async def solve_questions(content: PageContent):
    type_instruction = ""
    if content.practice_type == "mcq":
        type_instruction = """
        IMPORTANT: This is an MCQ PRACTICE session. 
        - Even if you see code, the goal is to provide ONLY the correct MCQ option letter and text.
        - Treat everything as an MCQ unless it is clearly a pure coding implementation task with no options.
        """
    elif content.practice_type == "code":
        type_instruction = """
        IMPORTANT: This is a CODING PRACTICE session. 
        - Provide ONLY a clean, optimized code solution for the given requirements.
        - Ignore any multiple-choice options if present; focus on the implementation.
        """
    else:
        type_instruction = """
        Context Detection Required:
        - If there are multiple-choice options (A, B, C, D) or radio buttons mentioned, treat it as an MCQ.
        - If it is a logic/programming question asking for output, treat it as an MCQ.
        - If it is an implementation task with no options, treat it as a coding problem.
        """

    prompt = f"""
    Analyze the following text from a webpage: {content.url}
    
    Context Intelligence: {type_instruction}
    
    Task: 
    1. Identify the primary task (MCQ vs Code implementation) based on the context above.
    2. If MCQ: 
       - Carefully extract the question and ALL available options.
       - Identify the mathematically or logically correct answer.
       - Map the answer to the specific option letter (A, B, C, D...) provided in the text.
    3. If Coding: 
       - Provide a clean, production-ready solution.
    
    Format the output STRICTLY as a JSON list of objects: 
    [{{"type": "mcq", "question": "...", "answer": "Option X: Content"}}, 
     {{"type": "code", "title": "...", "language": "python", "code": "..."}}]
    
    CRITICAL (Accuracy & JSON Safety): 
    - Verify that the 'answer' field for MCQs contains both the Option Letter and the text.
    - Provide ONLY the JSON list. 
    - The "code" field MUST be a valid JSON string with escaped newlines (\\n).
    - No triple quotes or actual newlines inside the JSON values.
    
    Text Content:
    {content.text}
    """

    errors = []

    # 1. Try Groq
    try:
        print("Attempting Groq...")
        result = await try_groq(prompt)
        print(f"Groq raw response: {result[:100]}...")
        cleaned = clean_json(result)
        if cleaned != "[]":
            return {"results": cleaned, "provider": "groq"}
    except Exception as e:
        errors.append(f"Groq failed: {str(e)}")
        print(errors[-1])

    # 2. Try Ollama (Local)
    try:
        print("Attempting Ollama (Fallback)...")
        result = await try_ollama(prompt)
        print(f"Ollama raw response: {result[:100]}...")
        cleaned = clean_json(result)
        if cleaned != "[]":
            return {"results": cleaned, "provider": "ollama"}
    except Exception as e:
        errors.append(f"Ollama failed: {str(e)}")
        print(errors[-1])

    raise HTTPException(status_code=500, detail={"errors": errors, "message": "All providers failed"})

@app.post("/solve-vision")
async def solve_vision(content: VisionContent):
    # Extract base64 part if it's a data URL
    image_data = content.image
    if "," in image_data:
        image_data = image_data.split(",")[1]

    prompt = """
    Analyze this screenshot from a webpage. 
    1. Identify any MCQ questions or coding problems/errors visible.
    2. If there are test case errors, explain why they are failing and provide the corrected code.
    3. If there are MCQs, identify the correct option.
    
    Format the output STRICTLY as a JSON list of objects: 
    [{"type": "mcq", "question": "...", "answer": "Option X: Content"}, 
     {"type": "code", "title": "Correction/Solution", "language": "python", "code": "..."}]
    
    Provide ONLY the JSON list.
    """

    try:
        print("Attempting Groq Vision...")
        if not client_groq:
            raise Exception("Groq client not configured")
        
        # Groq Vision call
        completion = client_groq.chat.completions.create(
            model="llama-3.2-11b-vision-preview",
            messages=[
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": prompt},
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:image/png;base64,{image_data}",
                            },
                        },
                    ],
                }
            ],
            max_tokens=1024,
        )
        result = completion.choices[0].message.content
        print(f"Groq Vision response received")
        cleaned = clean_json(result)
        return {"results": cleaned, "provider": "groq-vision"}
    except Exception as e:
        print(f"Groq Vision failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

def clean_json(text):
    import re
    if not text:
        return "[]"
        
    # 1. Basic Cleaning: Remove preamble/postamble
    match = re.search(r'\[\s*\{.*\}\s*\]', text, re.DOTALL)
    if match:
        json_str = match.group(0)
    else:
        json_str = text.strip()
        json_str = re.sub(r'^```json\s*', '', json_str, flags=re.MULTILINE)
        json_str = re.sub(r'^```\s*', '', json_str, flags=re.MULTILINE)
        json_str = re.sub(r'\s*```$', '', json_str, flags=re.MULTILINE)

    # 2. Repair Step: AI often forgets to escape newlines inside strings
    def repair_json(s):
        # This replaces actual newlines inside quotes with \n
        # It looks for " followed by content and a real newline, which is invalid JSON
        lines = s.splitlines()
        if len(lines) <= 1: return s
        
        # Simple heuristic: if a line ends with a comma or open bracket, it's likely a structure line
        # If it's inside a code block, we need to escape it.
        # A more robust way: use regex to fix unescaped newlines in values
        fixed = re.sub(r'(?<=[:\s])"(.*?)"(?=[\s,\]}])', 
                       lambda m: m.group(0).replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t'), 
                       s, flags=re.DOTALL)
        return fixed

    try:
        # First attempt (Standard)
        parsed = json.loads(json_str)
    except Exception:
        try:
            # Second attempt: Try repairing unescaped characters
            repaired = repair_json(json_str)
            parsed = json.loads(repaired)
        except Exception as e:
            print(f"JSON Parsing failed even after repair: {e}")
            # If all else fails, return a dummy object if we can see a single result
            return "[]"
        
    if not isinstance(parsed, list):
        parsed = [parsed]
    return json.dumps(parsed)

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
