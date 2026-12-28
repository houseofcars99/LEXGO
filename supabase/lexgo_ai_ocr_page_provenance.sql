alter table public.ai_case_source_pages add column if not exists ocr_method text not null default 'text'
 check (ocr_method in ('text','tesseract','unreadable'));
alter table public.ai_case_source_pages add column if not exists ocr_confidence numeric(5,2)
 check (ocr_confidence is null or (ocr_confidence between 0 and 100));
comment on column public.ai_case_source_pages.ocr_method is
 'text: original text layer; tesseract: browser OCR pl+en; unreadable: human review required';
