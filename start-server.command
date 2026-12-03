#!/bin/bash
cd "$(dirname "$0")"
echo "🚀 Server starting at http://localhost:8080"
echo "📌 Press Ctrl+C to stop"
echo ""
open http://localhost:8080
python3 server.py
