// Apenas referências já aprovadas pelo renderizador. Nunca salvar frames da câmera.
let collector;
export function attachPhotoCache(instance) { collector = instance; }
export function photoContext(sku, source) {
  const scope = collector?.scope();
  if (!scope) return null;
  const key = `${source}:${sku}`;
  const {store} = collector;
  const current = () => scope === collector.scope();
  return {
    async read() {
      try {
        const row = await store.photo(scope,key);
        if (current() && row?.blob && (Date.now()-row.at < 3600000 || !navigator.onLine)) return row;
      } catch { /* A consulta original continua disponível. */ }
      return null;
    },
    forget: () => store.forget(scope,key).catch(() => {}),
    async save(img, row) {
      try {
        const canvas = document.createElement('canvas');
        const ratio = Math.min(1,384/Math.max(img.naturalWidth,img.naturalHeight));
        canvas.width = Math.max(1,Math.round(img.naturalWidth*ratio));
        canvas.height = Math.max(1,Math.round(img.naturalHeight*ratio));
        canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',0.85));
        if (current() && blob?.type === 'image/webp' && blob.size <= 262144) {
          await store.savePhoto(scope,key,{blob,url:row.image_url,source:row.source_url});
        }
      } catch { /* CORS, quota ou formato: manter a imagem original. */ }
    }
  };
}

export function showPhoto(img, row, context, cached) {
  if (cached?.url === row.image_url && cached.blob instanceof Blob && cached.blob.type === 'image/webp') {
    img.loading = 'eager';
    const url = URL.createObjectURL(cached.blob);
    const release = () => URL.revokeObjectURL(url);
    img.addEventListener('load', release, {once:true});
    img.addEventListener('error', release, {once:true});
    img.src = url;
    return;
  }
  if (context) {
    // A política do app permite imagens da CDN, não fetch contra a CDN.
    img.crossOrigin = 'anonymous';
    img.addEventListener('error', event => {
      event.stopImmediatePropagation();
      img.removeAttribute('crossorigin');
      img.src = row.image_url;
    }, {capture:true,once:true});
    img.addEventListener('load', () => void context.save(img,row), {once:true});
  }
  img.src = row.image_url;
}
