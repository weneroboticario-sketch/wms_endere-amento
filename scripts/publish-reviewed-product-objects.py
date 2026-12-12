"""Publish only exact, individually reviewed PDF image objects.
Usage: python scripts/publish-reviewed-product-objects.py CANDIDATES.json REVIEW.json
"""
import csv,hashlib,json,re,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]

def main():
    plan=Path(sys.argv[1]);rows=json.loads(plan.read_text(encoding='utf-8'))
    review=json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'))
    approved={r['content_sha256']:r for r in review['approved']}
    manifest_path=ROOT/'public/data/catalog-product-images.json'
    manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
    published=0
    for row in rows:
        approval=approved.get(row['content_sha256'])
        if not approval:continue
        for field in ('sku','source_sha256','source_page','object_index'):
            if row[field]!=approval[field]:raise ValueError('Review does not match extraction: '+row['sku'])
        data=(plan.parent/row['file']).read_bytes()
        if hashlib.sha256(data).hexdigest()!=row['content_sha256'] or len(data)>80000:raise ValueError('Image changed after review')
        sku=row['sku'];destination=ROOT/f'public/images/catalogs/2026-17/{sku}.webp';shutil.copyfile(plan.parent/row['file'],destination)
        kind='REFILL' if re.search(r'(^REF|\bREF\b|\bREFIL\b)',row['description'].upper()) else 'KIT' if re.search(r'\b(KIT|ESTJ|COMB|PMPCK)\b',row['description'].upper()) else 'PRODUCT'
        manifest['products'][sku]={k:row[k] for k in ('brand','source_document','source_sha256','source_page','printed_code','object_index','object_box','code_box','content_sha256')}
        manifest['products'][sku].update(image_url=f'/images/catalogs/2026-17/{sku}.webp',review_status='VERIFIED',kind=kind,extraction_method='PDF_IMAGE_OBJECT')
        published+=1
    if published!=len(approved):raise ValueError('Not all approvals resolved')
    manifest_path.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    comparison=json.loads((ROOT/'public/data/catalog-product-pages.json').read_text(encoding='utf-8'))
    pending=[sku for sku in comparison['products'] if sku not in manifest['products']]
    with (ROOT/'docs/catalog-image-pending-20261212.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer=csv.writer(f,delimiter=';');writer.writerow(('sku','brand','pdf_page','printed_code','status'))
        for sku in sorted(pending):writer.writerow((sku,*comparison['products'][sku],'REVIEW_REQUIRED'))
    print(json.dumps({'reviewed_objects':published,'product_images':len(manifest['products']),'pending':len(pending),'image_bytes':sum(p.stat().st_size for p in (ROOT/'public/images/catalogs/2026-17').glob('*.webp'))}))

if __name__=='__main__':main()
