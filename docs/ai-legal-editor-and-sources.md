# LEXGO AI — research, file import, rich editing, approved style

## Scope and rollout (2026-12-27)

- UI: `src/LegalResearchPanel.jsx` authenticated search in SAOS and ELI, plus metadata-only verification of cited identifiers in generated text.
- Backend: `supabase/functions/lexgo-legal/index.ts`, authenticated Supabase Edge Function with membership checks, bounded requests to fixed official repositories. No model/API tokens charged by this function.
- AI: `supabase/functions/lexgo-ai/index.ts` fetches live metadata of explicit ELI IDs and SAOS URLs selected by the user at the beginning of each agent stage. It does not claim that existence of a source establishes the legal proposition.
- Document import: `src/AiDocumentImporter.jsx` extracts selectable text from PDF (PDF.js) and DOCX (Mammoth) locally in the browser. Bytes are not uploaded to external services for extraction. Users inspect extracted text before they accept transmission to OpenAI via existing consent flow.
- Rich editor: `src/AiDraftEditor.jsx` uses constrained HTML with DOMPurify and allows bold, italic, underline, headings, lists, and alignment, with Word export via `docx`. Edited HTML and plaintext are persisted to `ai_edited_drafts`, keeping the original AI draft unchanged.
- Style learning: `ai_style_samples` stores only explicitly approved, anonymized text excerpts. Active styles are private to the author + tenant. Only a few active samples are passed to the drafting agent as stylistic examples; they are not used to fine-tune models. Users can disable or delete individual samples.

## Trusted reference verification

**ELI** official Sejm API: `https://api.sejm.gov.pl/eli/acts/{DU|MP}/{year}/{position}`.
**SAOS** official project API: `https://www.saos.org.pl/api/search/judgments` and `https://www.saos.org.pl/api/judgments/{id}`.

The UI displays a green source indicator only when metadata was returned. It never asserts that the text of the claim is legally correct, that citations refer to the current wording of statutes, or that a Supreme Court thesis covers a particular case without human review.

**CBOSA/NSA/WSA**: Official search link is provided. Live bulk ingest/automated verification is **not implemented**. On Dec 23 2026 NSA published an anonymized downloadable JSON corpus with weekly increments; evaluate official reuse terms and incremental ingest before integration. Do not scrape or over-query CBOSA.

## File support and known limitations

- PDF: text layer only, capped at 160 pages per PDF and 25 MB per file. Image-only pages are reported as requiring OCR.
- DOCX: extracted text; formatting/tables/images may be lost at extraction. No macro execution.
- Up to eight files selected at a time; aggregated material capped at 120,000 characters, with truncation clearly indicated. No promise of analysis of entire several-hundred-page file.
- The model sees source text up to 120,000 characters and may still omit details; human review is mandatory.
- Edit: standard rich-text, NOT Word page-perfect conversion. Import of DOCX formatting, live references, complex tables, footnotes, embedded images, and change tracking remain out of scope.
- Export: Word DOCX with editable paragraphs, headings, lists, and basic formatting. User must review layout and content before filing.
- Style: explicit consent is required to send snippets to future model calls; only anonymized snippets should be used.
- AI remains in Alpha — only fictional/test cases until confidentiality, GDPR/processor terms, security and retention reviews have passed.

## Security

- `ai_writing_styles`, `ai_style_samples`, `ai_edited_drafts` have RLS, user matching, and tenant matching. Anonymous `SELECT` is disallowed.
- Legal Edge Function authenticates JWT and validates membership before requesting public sources. Only fixed hosts are fetched and responses are size/time constrained.
- No arbitrary URL fetch or web browsing tool for the model. Imported user documents are untrusted prompt data.
- The previously deployed AI prepaid wallet still reserves funds **before** model calls, including longer document and retrieval context.
- No billing credits are granted automatically.

## Next verification and production release gates

1. Test with two isolated tenant accounts and two lawyers; confirm style samples/edited drafts cannot cross organizations.
2. Upload sample searchable Polish PDF and DOCX, then a scanned PDF: searchable ones must extract; scanned must show OCR warning.
3. Search explicit Dz.U. position and known SAOS exact case number, inspect provider links, verify unavailable/error paths.
4. Save formatted draft and open exported DOCX in Microsoft Word and LibreOffice; inspect headings, lists, spacing, Polish diacritics, and editing.
5. Approve an anonymized sample, run subsequent paid TEST workflow, verify text/style and budget debit; disable sample, verify it no longer influences AI.
6. Reconcile package-lock against package.json before introducing npm ci based builds (Vercel's default install and build have passed; lockfile is from before new dependencies).
