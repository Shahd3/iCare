"""Retrieval-augmented medication Q&A (the replacement for the symptom checker).

Pipeline, one module per stage (run from the api/ folder):
    fetch_labels    python -m rag.fetch_labels    download official drug labels from openFDA
    chunking        python -m rag.chunking        split labels into small, searchable pieces
    embeddings      python -m rag.embeddings      turn every chunk into a vector
    drugs           find which medicines a question names (generic, brand, Arabic)
    search          python -m rag.search "..."    hybrid retrieval: drug filter + embeddings + BM25
    eval_retrieval  python -m rag.eval_retrieval  measure how often retrieval finds the answer
    llm             the Groq client: JSON replies, retries, model fallback
    rewrite         turn follow-ups and Arabic questions into standalone English search questions
    eval_conversation  python -m rag.eval_conversation  retrieval on follow-ups and Arabic, with/without rewriting
    safety          emergencies (overdose, severe reaction, self-harm) detected in code
    generate        python -m rag.generate "..."  answer from the retrieved text with an LLM (Groq)
    eval_answers    python -m rag.eval_answers    grade the answers: code checks + an LLM judge
"""
