"""Extract candidate product objects adjacent to printed SKU labels, for review.
Never emits a full page or auto-publishes candidates. Usage: BOT.pdf QDB.pdf WMS.json
"""
import hashlib,json,math,re,sys,textwrap
from collections import defaultdict
from pathlib import Path
import pdfplumber
import pypdfium2 as pdfium
from PIL import Image,ImageDraw,ImageFont

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'tmp/product-object-review'
OUT.mkdir(parents=True,exist_ok=True)
def key(s):return str(s).lstrip('0') or '0'
def is_refill(name):return bool(re.search(r'(^REF|\bREF\b|\bREFIL\b)',name.upper()))
def distance(code,box):
    x0,y0,x1,y1=code;a,b,c,d=box
    return math.hypot(max(a-x1,x0-c,0),max(b-y1,y0-d,0))

def main():
    files=dict(zip(('boticario','qdb'),map(Path,sys.argv[1:3])))
    snapshot=json.loads(Path(sys.argv[3]).read_text(encoding='utf-8'))
    names={key(r['sku']):r['product_name'] for r in snapshot}
    all_candidates=[];rejected=[]
    for brand,path in files.items():
        doc=pdfium.PdfDocument(path);textdoc=pdfplumber.open(path)
        source_hash=hashlib.sha256(path.read_bytes()).hexdigest()
        for pi,page in enumerate(doc):
            width,height=page.get_size();words=textdoc.pages[pi].extract_words()
            labels=[]
            for word in words:
                printed=word['text'].strip('()[]•.,:;')
                if re.fullmatch(r'\d{5}',printed) and key(printed) in names:
                    labels.append({'sku':key(printed),'printed':printed,'box':[word['x0'],word['top'],word['x1'],word['bottom']]})
            objects=[]
            for oi,obj in enumerate(page.get_objects()):
                if obj.type!=3:continue
                try:
                    left,bottom,right,top=obj.get_bounds();box=[left,height-top,right,height-bottom]
                    w=right-left;h=top-bottom
                    # Reject page backgrounds, promotional panels, icons and tiny swatches.
                    if w<width*.025 or h<height*(.12 if brand=='qdb' else .061) or w*h>width*height*.12 or w>width*.63 or h>height*.65:continue
                    objects.append({'object':obj,'index':oi,'box':box,'w':w,'h':h})
                except Exception:continue
            assigned=defaultdict(list)
            for label in labels:
                cb=label['box'];cx=(cb[0]+cb[2])/2;cy=(cb[1]+cb[3])/2
                choices=[]
                for obj in objects:
                    a,b,c,d=obj['box'];gap=distance(cb,obj['box'])
                    side=(b-height*.01<=cy<=d+height*.01) and (0<=cb[0]-c<=width*.07 or 0<=a-cb[2]<=width*.045)
                    below=(a-width*.015<=cx<=c+width*.015) and (0<=cb[1]-d<=height*.045)
                    above=(a<=cx<=c) and (0<=b-cb[3]<=height*.012)
                    if not(side or below or above) or gap>width*.08:continue
                    center=math.hypot(cx-(a+c)/2,cy-(b+d)/2)
                    score=gap/width+.04*center/width
                    choices.append((score,obj))
                choices.sort(key=lambda row:row[0])
                if not choices:continue
                if len(choices)>1 and choices[1][0]-choices[0][0]<.009:continue
                score,obj=choices[0]
                assigned[obj['index']].append((label,score,obj))
            for oi,entries in assigned.items():
                unique={e[0]['sku'] for e in entries}
                if len(unique)>1:
                    non_ref=[s for s in unique if not is_refill(names[s])]
                    if len(non_ref)==1 and all(is_refill(names[s]) for s in unique if s!=non_ref[0]):
                        entries=[e for e in entries if e[0]['sku']==non_ref[0]]
                    else:
                        rejected.append({'brand':brand,'page':pi+1,'object':oi,'reason':'multiple_skus','skus':sorted(unique)})
                        continue
                label,score,obj=min(entries,key=lambda e:e[1])
                try:
                    image=obj['object'].get_bitmap(render=True).to_pil().convert('RGBA')
                    if image.width<32 or image.height<40:continue
                    # Crop transparent borders of the object itself, never the complete page.
                    bbox=image.getchannel('A').getbbox()
                    if not bbox:continue
                    image=image.crop(bbox);image.thumbnail((360,480))
                    name=f'{brand}-{pi+1}-{oi}-{label["sku"]}.webp'
                    image.save(OUT/name,'WEBP',quality=86,method=6)
                    data=(OUT/name).read_bytes()
                    if len(data)>80000:continue
                    all_candidates.append({'sku':label['sku'],'description':names[label['sku']],'brand':brand,'source_document':path.name,'source_sha256':source_hash,'source_page':pi+1,'printed_code':label['printed'],'object_index':oi,'object_box':obj['box'],'code_box':label['box'],'score':round(score,6),'file':name,'content_sha256':hashlib.sha256(data).hexdigest(),'native_size':[image.width,image.height],'review_status':'PENDING'})
                except Exception as exc:rejected.append({'brand':brand,'page':pi+1,'object':oi,'reason':str(exc)[:100]})
            textdoc.pages[pi].flush_cache()
            if (pi+1)%25==0:print(brand,pi+1,'candidates',len(all_candidates),flush=True)
        textdoc.close()
    # A shared photograph must not silently be assigned to different SKU variants.
    by_hash=defaultdict(set)
    for row in all_candidates:by_hash[row['content_sha256']].add(row['sku'])
    by_sku=defaultdict(list)
    for row in all_candidates:
        if len(by_hash[row['content_sha256']])>1:rejected.append({'sku':row['sku'],'reason':'same_image_different_skus'});continue
        by_sku[row['sku']].append(row)
    candidates=[min(rows,key=lambda r:(r['score'],-r['native_size'][0]*r['native_size'][1])) for rows in by_sku.values()]
    candidates.sort(key=lambda r:(r['brand'],r['source_page'],r['object_index']))
    (OUT/'candidates.json').write_text(json.dumps(candidates,ensure_ascii=False,indent=2),encoding='utf-8')
    (OUT/'rejected.json').write_text(json.dumps(rejected,ensure_ascii=False,indent=2),encoding='utf-8')
    font=ImageFont.truetype(r'C:\Windows\Fonts\arial.ttf',14)
    for start in range(0,len(candidates),40):
        rows=candidates[start:start+40];sheet=Image.new('RGB',(1200,2500),'#eeeeee');draw=ImageDraw.Draw(sheet)
        for j,row in enumerate(rows):
            x=(j%5)*240;y=(j//5)*310
            draw.text((x+5,y+3),f'{start+j}: {row["sku"]} • p{row["source_page"]}',fill='black',font=font)
            text='\n'.join(textwrap.wrap(row['description'],29)[:3]);draw.multiline_text((x+5,y+24),text,fill='black',font=font)
            im=Image.open(OUT/row['file']).convert('RGBA');im.thumbnail((215,210));sheet.paste(im,(x+(240-im.width)//2,y+90),im)
        sheet.save(OUT/f'sheet-{start//40+1:02d}.jpg',quality=92)
    print(json.dumps({'unique_candidates':len(candidates),'rejected':len(rejected)}),flush=True)

if __name__=='__main__':main()
