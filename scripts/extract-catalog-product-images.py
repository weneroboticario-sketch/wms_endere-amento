"""Reproduce visually reviewed crops; never infer SKU from a fixed page layout.

Usage: python scripts/extract-catalog-product-images.py BOTICARIO.pdf QDB.pdf
Rectangles below are per-document review annotations, not a recognition algorithm.
"""
import hashlib
import json
import re
import sys
from pathlib import Path
import pypdfium2 as pdfium
from pypdf import PdfReader
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SPECS = [
    ('boticario',9,'95166',[68,243,176,447]),
    ('boticario',9,'87951',[168,160,290,398]),
    ('boticario',9,'97183',[269,300,474,450]),
    ('boticario',80,'88295',[139,178,339,538]),
    ('boticario',81,'47950',[165,19,245,158]),
    ('boticario',81,'54457',[249,19,329,159]),
    ('boticario',81,'46898',[165,162,245,300]),
    ('boticario',81,'51874',[248,162,330,301]),
    ('boticario',81,'58348',[165,303,245,443]),
    ('boticario',81,'58644',[248,303,332,445]),
    ('boticario',86,'81330',[207,288,428,587]),
    ('boticario',88,'50732',[89,121,246,370]),
    ('boticario',88,'49766',[271,46,376,206]),
    ('boticario',88,'50418',[269,402,379,565]),
    ('qdb',77,'90703',[76,632,448,1425]),
    ('qdb',77,'90702',[439,432,733,1425]),
    ('qdb',77,'87223',[713,784,947,1425]),
    ('qdb',77,'83965',[708,1463,871,1827]),
    ('qdb',78,'79484',[76,347,479,990]),
    ('qdb',78,'79489',[355,323,974,1418]),
    ('qdb',79,'50568',[199,351,430,1081]),
    ('qdb',79,'87480',[410,901,1054,1409]),
    ('qdb',80,'56052',[113,795,340,1425]),
    ('qdb',80,'50016',[311,426,680,1427]),
    ('qdb',80,'59766',[578,621,966,1427]),
    ('qdb',81,'56470',[582,1515,828,1805]),
    ('qdb',91,'51888',[120,367,563,1289]),
    ('qdb',91,'51892',[588,701,960,1382]),
    ('qdb',92,'53422',[73,832,657,1278]),
    ('qdb',92,'74186',[430,418,960,830]),
]

def main():
    files = dict(zip(('boticario','qdb'), map(Path,sys.argv[1:])))
    if len(files)!=2: raise SystemExit(__doc__)
    docs = {b:pdfium.PdfDocument(p) for b,p in files.items()}
    readers = {b:PdfReader(p) for b,p in files.items()}
    hashes = {b:hashlib.sha256(p.read_bytes()).hexdigest() for b,p in files.items()}
    out = ROOT/'public/images/catalogs/2026-17';out.mkdir(parents=True,exist_ok=True)
    manifest = {'version':1,'cycle':'2026-17','products':{}}
    sheet = Image.new('RGB',(1000,1800),'white'); draw=ImageDraw.Draw(sheet)
    for i,(brand,page,sku,rect) in enumerate(SPECS):
        text = readers[brand].pages[page-1].extract_text() or ''
        if not re.search(r'(?<!\d)'+sku+r'(?!\d)',text):raise ValueError(f'SKU absent from source: {sku}')
        p = docs[brand][page-1];bitmap=p.render(scale=2 if brand=='boticario' else 1)
        scale = 2 if brand=='boticario' else 1
        crop = bitmap.to_pil().convert('RGB').crop(tuple(v*scale for v in rect))
        crop.thumbnail((360,480))
        dest=out/f'{sku}.webp';crop.save(dest,'WEBP',quality=82,method=6)
        if dest.stat().st_size>80000:raise ValueError(f'Image too large: {sku}')
        manifest['products'][sku]={'image_url':f'/images/catalogs/2026-17/{sku}.webp','brand':brand,'source_document':files[brand].name,'source_sha256':hashes[brand],'source_page':page,'crop':rect,'review_status':'VERIFIED','kind':'REFILL' if sku=='87223' else 'KIT' if sku=='56470' else 'PRODUCT'}
        thumb=crop.copy();thumb.thumbnail((145,240));x=(i%5)*200;y=(i//5)*300
        sheet.paste(thumb,(x+20,y+28));draw.text((x+5,y+5),f'{sku} | {brand} p{page}',fill='black')
    (ROOT/'public/data/catalog-product-images.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    review=ROOT/'tmp/catalog-images';review.mkdir(parents=True,exist_ok=True);sheet.save(review/'reviewed-crops.jpg')
    print(json.dumps({'products':len(SPECS),'bytes':sum(p.stat().st_size for p in out.glob('*.webp'))}))

if __name__=='__main__':main()
