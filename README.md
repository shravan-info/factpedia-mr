# Factpedia – मराठी ज्ञानकोश

Factpedia is a free Marathi-language encyclopedia with reference-based articles about history, geography, science, technology, India, Maharashtra, and the wider world.

**Live site:** https://factpedia-mr.pages.dev/

## Project
- Static site generated from Markdown articles in `content/`.
- Fast local article search using a generated search index.
- Responsive article reading experience, table of contents, reading settings, and PWA support.
- Search-engine metadata, structured data, canonical URLs, and XML sitemap are generated during the build.

## Build
```bash
npm install
node build.js
```

The generated website is written to `dist/`.
