import { staleStockSources } from "./stock-freshness.js";

export function operationalControlSignals({ warehouse, replenishments, conferences, batches, now }) {
  const requests = replenishments.filter(row => row.warehouseCode === warehouse && !row.isDeleted);
  const urgent = requests.filter(row => row.status === "PENDENTE" && row.prioridade === "CLIENTE").length;
  const separated = requests.filter(row => row.status === "SEPARADO" && !row.cancellationRequestedAt).length;
  const incoming = conferences.filter(row => row.warehouseCode === warehouse).length;
  const stale = staleStockSources(batches, warehouse, now).map(source =>
    source.sourceType === "CAPTACAO" ? "Captação" : "Loja"
  );

  return [
    { key: "cliente", title: "Pedidos de cliente na fila", count: urgent, screen: "reposicao", filter: "PENDENTE", detail: "Revisar a prioridade da separação" },
    { key: "conferencia", title: "Conferências XML em aberto", count: incoming, screen: "transferencias", detail: "Abrir Transferências" },
    { key: "reposicao", title: "Reposições separadas", count: separated, screen: "reposicao", filter: "SEPARADO", detail: "Conferir pedidos prontos para conclusão" },
    { key: "importacao", title: "Bases com importação atrasada", count: stale.length, screen: "baseEstoque", detail: stale.join(" e ") + " · última carga há mais de 4 horas" }
  ].filter(signal => signal.count > 0);
}
