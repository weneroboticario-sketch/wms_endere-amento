// O dialog nativo mantém o foco, Escape e os eventos de fechamento já existentes.
export function openDetailPanel(dialog) {
  dialog.showModal();
  if (!window.matchMedia('(max-width: 760px)').matches) return;

  const history = window.history;
  const key = window.performance.now();
  history.pushState({ ...history.state, wmsDetail: key }, '');
  function back() {
    if (dialog.open) dialog.close();
  }
  window.addEventListener('popstate', back, { once: true });
  dialog.addEventListener('close', () => {
    window.removeEventListener('popstate', back);
    if (history.state?.wmsDetail === key) history.back();
  }, { once: true });
}
