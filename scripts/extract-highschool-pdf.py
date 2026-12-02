import json
from pathlib import Path
from PyPDF2 import PdfReader

ROOT = Path(__file__).resolve().parents[1]
PDF = ROOT.parent / "高中知识点大全.pdf"
OUT = ROOT / "scripts" / "evidence"
OUT.mkdir(parents=True, exist_ok=True)

reader = PdfReader(str(PDF))
pages = []
for index, page in enumerate(reader.pages, start=1):
    text = page.extract_text() or ""
    pages.append({"page": index, "text": text})

payload = {
    "source": str(PDF),
    "pageCount": len(pages),
    "metadata": {key: str(value) for key, value in (reader.metadata or {}).items()},
    "pages": pages,
}
(OUT / "high-school-pdf-pages.json").write_text(
    json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
)
(OUT / "high-school-pdf-text.txt").write_text(
    "\n\n".join(f"===== PDF PAGE {row['page']} =====\n{row['text']}" for row in pages),
    encoding="utf-8",
)
print(json.dumps({
    "pageCount": len(pages),
    "characters": sum(len(row["text"]) for row in pages),
    "emptyPages": [row["page"] for row in pages if not row["text"].strip()],
    "metadata": payload["metadata"],
}, ensure_ascii=False, indent=2))
