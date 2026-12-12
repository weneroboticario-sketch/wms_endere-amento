"""Compare printed PDF codes with an explicit WMS catalog snapshot.

Usage: python scripts/build-catalog-page-references.py BOTICARIO.pdf QDB.pdf WMS_PRODUCTS.json
Produces page references, never claims that an unreviewed page is an isolated product photo.
"""
import csv
import hashlib
import io
import json
import re
import sys
from collections import defaultdict
from pathlib import Path
import pypdfium2 as pdfium
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
def key(code): return str(code).lstrip('0') or '0'

def main():
    if len(sys.argv)!=4: raise SystemExit(__doc__)
    files = dict(zip(('boticario','qdb'),map(Path,sys.argv[1:3])))
    snapshot=json.loads(Path(sys.argv[3]).read_text(encoding='utf-8'))
    products=defaultdict(list)
    for row in snapshot: products[key(row['sku'])].append(row)
    sources={}; found=defaultdict(list); page_code_counts={}
    for brand,path in files.items():
        reader=PdfReader(path)
        sources[brand]={'document':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'pages':len(reader.pages),'label':'O Boticário' if brand=='boticario' else 'Quem Disse, Berenice?'}
        for i,p in enumerate(reader.pages):
            text=p.extract_text() or ''
            codes=list(dict.fromkeys(re.findall(r'(?<!\d)\d{5}(?!\d)',text)))
            page_code_counts[(brand,i+1)]=len(codes)
            for code in codes: found[key(code)].append((brand,i+1,code))
    manifest={'version':1,'cycle':'2026-17','comparison_date':'2026-12-12','sources':sources,'products':{}}
    comparison=[]; selected=set(); missing=[]; conflicts=[]
    for sku,refs in sorted(found.items()):
        rows=products.get(sku,[])
        names={r['product_name'].strip().upper() for r in rows}
        status='MATCHED' if len(names)==1 else 'CONFLICT' if names else 'NOT_FOUND'
        if status=='MATCHED':
            name=rows[0]['product_name']; preferred='qdb' if ('QDB' in name.upper() or 'BERENICE' in name.upper()) else 'boticario'
            chosen=min(refs,key=lambda r:(r[0]!=preferred,page_code_counts[(r[0],r[1])],r[1]))
            manifest['products'][sku]=list(chosen); selected.add(chosen[:2])
        elif status=='CONFLICT': conflicts.append(sku)
        else: missing.append(sku)
        comparison.append({'printed_code':refs[0][2],'wms_key':sku,'wms_skus':';'.join(r['sku'] for r in rows),'product_name':rows[0]['product_name'] if rows else '', 'status':status,'boticario_pages':';'.join(str(r[1]) for r in refs if r[0]=='boticario'),'qdb_pages':';'.join(str(r[1]) for r in refs if r[0]=='qdb')})
    # Each original page is exported once, irrespective of how many codes it has.
    total=0
    for brand,path in files.items():
        doc=pdfium.PdfDocument(path)
        out=ROOT/f'public/images/catalogs/2026-17/pages/{brand}';out.mkdir(parents=True,exist_ok=True)
        for b,num in sorted(selected):
            if b!=brand:continue
            page=doc[num-1];scale=min(720/page.get_width(),1280/page.get_height())
            image=page.render(scale=scale).to_pil().convert('RGB')
            quality=78
            while True:
                buf=io.BytesIO();image.save(buf,'WEBP',quality=quality,method=6)
                data=buf.getvalue()
                if len(data)<=80000:break
                quality-=6
                if quality<30:raise ValueError(f'Page exceeds size limit: {brand} {num}')
            (out/f'{num}.webp').write_bytes(data);total+=len(data)
    (ROOT/'public/data/catalog-product-pages.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')
    with (ROOT/'docs/catalog-code-comparison-20261212.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=list(comparison[0]),delimiter=';');writer.writeheader();writer.writerows(comparison)
    stats={'codes_in_pdfs':len(found),'matched':len(manifest['products']),'not_found':missing,'conflicting':conflicts,'reference_pages':len(selected),'image_bytes':total}
    (ROOT/'tmp/catalog-images/comparison-stats.json').write_text(json.dumps(stats,indent=2),encoding='utf-8')
    print(json.dumps(stats),flush=True)

if __name__=='__main__':main()
