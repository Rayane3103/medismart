#!/bin/bash

echo "=== MediSmart Fresh Start Script ==="
echo "This will reset your app to a clean state (no saved data)"
echo ""

# Check if backend is running and stop it
echo "Stopping any running backend servers..."
pkill -f "python.*backend.main" 2>/dev/null || true
pkill -f "uvicorn" 2>/dev/null || true
sleep 2

# Remove database file
echo "Removing database file..."
cd "c:\Users\rayan\Desktop\medismart.logiciel-main\data"
if [ -f "cardiologie.sqlite3" ]; then
    rm -f cardiologie.sqlite3
    echo "✓ Database removed"
else
    echo "✓ No existing database found"
fi

# Remove empty medical_db.db if exists
if [ -f "medical_db.db" ]; then
    rm -f medical_db.db
    echo "✓ Medical database removed"
fi

echo ""
echo "=== Reset Complete ==="
echo "Your app will start with a fresh database."
echo "Run the following commands to start your app:"
echo ""
echo "1. Start backend: npm run api"
echo "2. Start frontend: npm run dev"
echo ""
echo "Or run both at once: npm run dev:full"