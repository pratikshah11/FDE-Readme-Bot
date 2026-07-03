# README Bot

An AI-powered application designed to analyze workflow workspaces and automatically generate comprehensive, business-focused documentation.

## Overview

README Bot uses the Vercel AI SDK to scan a target directory, understand the code and workflow structure, and output a detailed Markdown README with an accompanying Mermaid diagram.

**The primary goal of this tool is to help Forward Deployed Engineers (FDEs) rapidly gain an understanding of a customer's system, their underlying business processes, and to assess how complex a deployment could look.**

It distinguishes between source-backed facts and AI-inferred assumptions, allowing engineers to quickly understand complex integrations and business rules.

## Getting Started

1. Navigate to the `readme-bot` directory:
   ```bash
   cd readme-bot
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Set up your environment variables:
   Copy `.env.example` to `.env.local` and add your OpenAI API key.
   ```bash
   cp .env.example .env.local
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```

5. Open your browser to `http://localhost:3000`.

## Features
- **Automated Workflow Documentation:** Generates a structured README based on the code.
- **Interactive Chat Interface:** Ask the agent questions about the specific workspace.
- **Source Attribution:** Directly references files and line numbers for generated claims.
- **Mermaid Flowcharts:** Automatically generates process diagrams.

## Sample Workspace
A sample workflow directory is provided in the `sample-workspace` folder to test the application.
