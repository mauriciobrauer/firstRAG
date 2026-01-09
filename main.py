import uvicorn
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List
import numpy as np
from sentence_transformers import SentenceTransformer
from transformers import pipeline
import pypdf
import io
import requests
import os

app = FastAPI(title="Local RAG Chatbot")

# Enable CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global Models (Singleton pattern to save RAM)
embedding_model = None
generation_model = None

def get_embedding_model():
    global embedding_model
    if embedding_model is None:
        embedding_model = SentenceTransformer('all-MiniLM-L6-v2')
    return embedding_model

def get_generation_model():
    global generation_model
    if generation_model is None:
        print("Loading local generation model (Qwen/Qwen2.5-1.5B-Instruct)...")
        # trust_remote_code=True is often needed for newer architectures, though Qwen2.5 is standard supported in new transformers
        generation_model = pipeline(
            "text-generation", 
            model="Qwen/Qwen2.5-1.5B-Instruct",
            trust_remote_code=True
        )
        print("Local model loaded.")
    return generation_model

class KnowledgeBase:
    def __init__(self, name):
        self.name = name
        self.chunks = []
        self.embeddings = None
        self.documents = []

# In-memory store for KBs
kbs = {} 

class CreateKBRequest(BaseModel):
    name: str

@app.post("/kb/create")
async def create_kb(request: CreateKBRequest):
    if request.name in kbs:
        raise HTTPException(status_code=400, detail="Knowledge Base already exists")
    kbs[request.name] = KnowledgeBase(request.name)
    return {"message": f"Created Knowledge Base: {request.name}", "name": request.name}

@app.get("/kb/list")
async def list_kbs():
    return [
        {
            "name": name, 
            "documents": kb.documents, 
            "chunks": len(kb.chunks)
        } 
        for name, kb in kbs.items()
    ]

@app.delete("/kb/{name}")
async def delete_kb(name: str):
    if name in kbs:
        del kbs[name]
    return {"message": "Deleted"}

class ChatRequest(BaseModel):
    message: str

class ChatResponse(BaseModel):
    response: str
    debug_info: dict | None = None

def extract_text_from_pdf(file_bytes):
    reader = pypdf.PdfReader(io.BytesIO(file_bytes))
    text = ""
    for page in reader.pages:
        text += page.extract_text() + "\n"
    return text

def chunk_text(text, chunk_size=500, overlap=50):
    chunks = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunks.append(text[start:end])
        start += (chunk_size - overlap)
    return chunks

@app.post("/kb/{name}/upload")
async def upload_pdf(name: str, file: UploadFile = File(...)):
    if name not in kbs:
         raise HTTPException(status_code=404, detail="KB not found")
    
    kb = kbs[name]

    if not file.filename.endswith('.pdf'):
        raise HTTPException(status_code=400, detail="Only PDF files allowed")
    
    # Ensure embedding model is loaded globally
    model = get_embedding_model()

    try:
        content = await file.read()
        text = extract_text_from_pdf(content)
    except Exception as e:
        print(f"Error reading PDF {file.filename}: {e}")
        raise HTTPException(status_code=400, detail=f"Could not parse PDF. It might be corrupted or encrypted. Error: {str(e)}")
    
    new_chunks = chunk_text(text)
    
    if not new_chunks:
         raise HTTPException(status_code=400, detail="No text found in PDF")

    # Generate embeddings for new chunks
    new_embeddings = model.encode(new_chunks)
    new_embeddings_np = np.array(new_embeddings)
    
    # Update State
    kb.chunks.extend(new_chunks)
    
    if kb.embeddings is None:
        kb.embeddings = new_embeddings_np
    else:
        kb.embeddings = np.concatenate([kb.embeddings, new_embeddings_np], axis=0)
    
    kb.documents.append(file.filename)
    
    return {
        "message": f"Added {file.filename} to {name}.", 
        "filename": file.filename,
        "total_documents": len(kb.documents),
        "total_chunks": len(kb.chunks)
    }

@app.get("/kb/{name}/status")
async def get_status(name: str):
    if name not in kbs:
        return {"status": "not_found"}
    kb = kbs[name]
    return {
        "status": "active",
        "chunks_count": len(kb.chunks),
        "documents": kb.documents,
        "model_loaded": generation_model is not None,
        "ollama_connected": True 
    }

@app.post("/kb/{name}/chat", response_model=ChatResponse)
async def chat(name: str, request: ChatRequest):
    if name not in kbs:
         raise HTTPException(status_code=404, detail="KB not found")
    kb = kbs[name]

    # Ensure models are loaded
    model = get_embedding_model()
    generator = get_generation_model()

    if not kb.chunks or kb.embeddings is None:
        raise HTTPException(status_code=400, detail="Please upload a PDF first.")
    
    # Encode query
    query_embedding = model.encode([request.message])[0]
    
    # Cosine Similarity
    scores = np.dot(kb.embeddings, query_embedding) / (
        np.linalg.norm(kb.embeddings, axis=1) * np.linalg.norm(query_embedding)
    )
    
    # Top 3 chunks
    top_k_indices = np.argsort(scores)[-3:][::-1]
    top_chunks = [kb.chunks[i] for i in top_k_indices]
    top_scores = [float(scores[i]) for i in top_k_indices]
    
    retrieved_context = "\n".join(top_chunks)
    
    # Prompt for Qwen (ChatML format)
    # Qwen instruction tuning uses specific system/user/assistant tags
    prompt = f"""<|im_start|>system
Eres un asistente útil y preciso. Responde siempre en Español.
Responde a la pregunta basándote en el contexto proporcionado.
IMPORTANTE:
- Responde directamente como si fuera un hecho absoluto.
- NUNCA digas "según el contexto", "en el texto" o frases similares.
- Si la respuesta no está en el contexto, di "No lo sé".
<|im_end|>
<|im_start|>user
Contexto:
{retrieved_context}

Pregunta: {request.message}
<|im_end|>
<|im_start|>assistant
"""
    
    debug_data = {
        "retrieved_chunks": top_chunks,
        "similarity_scores": top_scores,
        "full_prompt_sent_to_llm": prompt
    }
    
    # Generate response locally
    try:
        print(f"\n--- DEBUG PROMPT ---\n{prompt}\n--------------------")
        
        # Max new tokens 200 for full answer. Qwen handles stopping well.
        result = generator(prompt, max_new_tokens=200, do_sample=False, return_full_text=False)
        print(f"--- DEBUG RAW RESULT ---\n{result}\n------------------------")
        
        answer = result[0]['generated_text'].strip()
        
        debug_data["raw_pipeline_response"] = result
        debug_data["model_config"] = {
            "model": "Qwen/Qwen2.5-1.5B-Instruct",
            "max_new_tokens": 200,
            "do_sample": False
        }
        
        return {
            "response": answer,
            "debug_info": debug_data
        }
        
    except Exception as e:
        return {
            "response": f"Error generating response: {str(e)}",
             "debug_info": debug_data
        }

# Mount static files (Frontend)
app.mount("/", StaticFiles(directory="static", html=True), name="static")

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
