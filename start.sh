#!/bin/bash

# ChatBI - Superset Agent Mode Demo
# A natural language sales dashboard analysis tool

set -e

echo "================================================"
echo "  ChatBI - Superset Agent Mode Demo"
echo "================================================"
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
    echo "Error: Node.js is not installed."
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
fi

echo "Node.js version: $(node --version)"
echo ""

# Install dependencies
echo "Installing dependencies..."
npm install

echo ""
echo "================================================"
echo "  Installation complete!"
echo "================================================"
echo ""
echo "Starting ChatBI server..."

# Start the server
npm start