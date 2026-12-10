#!/usr/bin/python3
"""Printed-text pilot only. Must run in a locked-down, unprivileged container."""
from pathlib import Path
import re, subprocess, sys
from PIL import Image
from docx import Document
from docx.shared import Inches, Pt

ROOT=Path(sys.argv[1]).resolve()
if ROOT != Path.cwd().resolve(): raise SystemExit("invalid job directory")
NAMES=sys.argv[2:]
if not NAMES or len(NAMES)>20 or any(not re.fullmatch(r"\d{2}\.(pdf|png|jpeg)",v) for v in NAMES):
    raise SystemExit("invalid job manifest")
Image.MAX_IMAGE_PIXELS=12_000_000
def run(args, timeout=30):
    return subprocess.run(args, check=True, timeout=timeout, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL).stdout
def image_text(src):
    with Image.open(src) as pic:
        if pic.width*pic.height>12_000_000: raise ValueError("image too large")
        pic.verify()
    return run(["tesseract",str(src),"stdout","-l","eng"],25).decode("utf-8","replace")
def pdf_pages(src, capacity):
    info=run(["pdfinfo",str(src)],12).decode("utf-8","replace")
    m=re.search(r"^Pages:\s+(\d+)\s*$",info,re.M)
    if not m or not 0<int(m[1])<=capacity: raise ValueError("page limit")
    for n in range(1,int(m[1])+1):
        payload=run(["pdftotext","-layout","-f",str(n),"-l",str(n),str(src),"-"],15)
        text=payload.decode("utf-8","replace").strip("\x0c\n\r ")
        if not text.strip():
            target=ROOT/("page-"+src.stem+"-"+str(n))
            run(["pdftoppm","-f",str(n),"-l",str(n),"-scale-to","1800","-png","-singlefile",str(src),str(target)],20)
            try: text=image_text(target.with_suffix(".png"))
            finally: target.with_suffix(".png").unlink(missing_ok=True)
        yield text
all_pages=[]
for name in NAMES:
    src=ROOT/name
    if len(all_pages)>=20: raise ValueError("page limit")
    if src.suffix==".pdf": all_pages.extend(pdf_pages(src,20-len(all_pages)))
    else: all_pages.append(image_text(src))
    if sum(len(t) for t in all_pages)>400_000: raise ValueError("text limit")
if not any(t.strip() for t in all_pages): raise ValueError("no readable printed text")
doc=Document()
sec=doc.sections[0]
sec.top_margin=sec.bottom_margin=Inches(0.75)
style=doc.styles["Normal"]
style.font.name="DejaVu Sans Mono"
style.font.size=Pt(10)
style.paragraph_format.space_after=Pt(0)
for i,page in enumerate(all_pages):
    if i: doc.add_page_break()
    clean=re.sub(r"[\x00-\x08\x0b-\x1f\ufffe\uffff]", "",page)
    for line in clean.splitlines() or ["[No readable printed text]"]:
        doc.add_paragraph(line)
doc.save(ROOT/"result.docx")
run(["libreoffice","-env:UserInstallation="+(ROOT/"lo-profile").as_uri(),"--headless",
     "--convert-to","pdf","--outdir",str(ROOT),str(ROOT/"result.docx")],40)
if not (ROOT/"result.pdf").is_file(): raise ValueError("PDF export failed")

