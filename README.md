# Local RAG Chatbot

This is a local Retrieval-Augmented Generation (RAG) application. It allows you to upload a PDF and chat with it using a **purely local Python model**.

## Prerequisites

1.  **Python 3.11+**
2.  **No external tools needed!** (Runs entirely in python).

## Setup & Run

1.  **Install Dependencies** (if you haven't):
    ```bash
    python3 -m venv venv
    source venv/bin/activate
    pip install -r requirements.txt
    ```

2.  **Run the Server**:
    ```bash
    # Make sure you are in the virtual environment
    source venv/bin/activate
    python3 -m uvicorn main:app --host 0.0.0.0 --port 8080 --reload
    ```
    *Note: The first time you ask a question, it will download the model (~3.5GB). It might take a few minutes depending on your internet.*

3.  **Open the App**:
    *   Go to [http://localhost:8080](http://localhost:8080)

## Features
*   **Privacy First**: Everything runs locally.
*   **Model**: Using `bigscience/bloomz-1b7` which is excellent for multilingual (Spanish) instructions.
